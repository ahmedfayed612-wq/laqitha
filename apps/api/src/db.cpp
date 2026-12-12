// Configuration, database client, JSON responses and small validation helpers.
#include "app.hpp"

#include <algorithm>
#include <cstdlib>
#include <regex>
#include <sstream>

namespace app {

namespace {
Config gConfig;
DbClientPtr gDb;

std::string env(const char *name, bool required = true, const std::string &fallback = "") {
    const char *v = std::getenv(name);
    if (v && *v) return v;
    if (required) throw std::runtime_error(std::string("Missing environment variable: ") + name);
    return fallback;
}

std::vector<std::string> splitList(const std::string &s) {
    std::vector<std::string> out;
    std::stringstream ss(s);
    std::string item;
    while (std::getline(ss, item, ',')) {
        item.erase(0, item.find_first_not_of(" \t"));
        item.erase(item.find_last_not_of(" \t") + 1);
        if (!item.empty()) out.push_back(item);
    }
    return out;
}

// "https://host/path" -> "https://host"
std::string originOf(const std::string &url) {
    auto scheme = url.find("://");
    auto slash = url.find('/', scheme == std::string::npos ? 0 : scheme + 3);
    return slash == std::string::npos ? url : url.substr(0, slash);
}
}  // namespace

const Config &config() { return gConfig; }

void loadConfig() {
    Config c;
    c.databaseUrl = env("DATABASE_URL");
    c.authUrl = env("NEON_AUTH_URL");
    c.authIssuer = originOf(c.authUrl);
    c.jwksUrl = env("NEON_AUTH_JWKS_URL", false, c.authUrl + "/.well-known/jwks.json");
    c.allowedDomains = splitList(env("ALLOWED_EMAIL_DOMAINS"));
    for (auto &d : c.allowedDomains)
        for (auto &ch : d) ch = static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));
    c.storageEndpoint = env("NEON_STORAGE_ENDPOINT");
    while (!c.storageEndpoint.empty() && c.storageEndpoint.back() == '/') c.storageEndpoint.pop_back();
    c.storageHost = c.storageEndpoint.substr(c.storageEndpoint.find("://") + 3);
    c.storageRegion = env("NEON_STORAGE_REGION", false, "eu-central-1");
    c.storageBucket = env("NEON_STORAGE_BUCKET");
    c.storageAccessKey = env("NEON_STORAGE_ACCESS_KEY");
    c.storageSecretKey = env("NEON_STORAGE_SECRET_KEY");
    c.requireEmailVerification = env("REQUIRE_EMAIL_VERIFICATION") != "false";
    c.corsOrigins = splitList(env("CORS_ALLOWED_ORIGINS"));
    c.port = std::stoi(env("PORT", false, "8080"));
    c.production = env("ENVIRONMENT", false, "development") == "production";
    if (c.allowedDomains.empty()) throw std::runtime_error("ALLOWED_EMAIL_DOMAINS is empty");
    gConfig = std::move(c);
}

void initDb() { gDb = drogon::orm::DbClient::newPgClient(gConfig.databaseUrl, 4); }
DbClientPtr db() { return gDb; }

// ---------------------------------------------------------------- responses
HttpResponsePtr ok(const Json::Value &data, const std::string &message, HttpStatusCode code) {
    Json::Value body;
    body["success"] = true;
    body["message"] = message;
    body["data"] = data;
    auto resp = drogon::HttpResponse::newHttpJsonResponse(body);
    resp->setStatusCode(code);
    return resp;
}

HttpResponsePtr errorResponse(HttpStatusCode code, const std::string &message) {
    Json::Value body;
    body["success"] = false;
    body["message"] = message;
    body["data"] = Json::nullValue;
    auto resp = drogon::HttpResponse::newHttpJsonResponse(body);
    resp->setStatusCode(code);
    return resp;
}

ApiError dbError(const drogon::orm::DrogonDbException &e) {
    const auto *sqlErr = dynamic_cast<const drogon::orm::SqlError *>(&e.base());
    std::string state = sqlErr ? sqlErr->sqlState() : "";
    if (state.empty()) {
        // Drogon's PostgreSQL client doesn't always fill sqlState; fall back to the server message.
        const std::string msg = e.base().what();
        auto has = [&](const char *s) { return msg.find(s) != std::string::npos; };
        if (has("duplicate key value")) state = "23505";
        else if (has("violates foreign key constraint")) state = "23503";
        else if (has("violates check constraint")) state = "23514";
        else if (has("invalid input syntax") || has("invalid input value")) state = "22P02";
        else if (has("out of range")) state = "22008";
    }
    if (state == "23505") return {drogon::k409Conflict, "الطلب ده موجود قبل كده"};
    if (state == "23503") return {drogon::k400BadRequest, "في بيانات مش صحيحة (تصنيف أو مكان مش موجود)"};
    if (state == "23514" || state == "22P02" || state == "22007" || state == "22008")
        return {drogon::k400BadRequest, "البيانات المرسلة مش صحيحة"};
    LOG_ERROR << "Database error [" << state << "]: " << e.base().what();
    return {drogon::k500InternalServerError, "حصلت مشكلة في قاعدة البيانات، جرّب تاني بعد شوية"};
}

Task<std::shared_ptr<drogon::orm::Transaction>> beginTx() {
    try {
        co_return co_await gDb->newTransactionCoro();
    } catch (const drogon::orm::DrogonDbException &e) {
        throw dbError(e);
    }
}

void abortTx(const std::shared_ptr<drogon::orm::Transaction> &tx, HttpStatusCode code, const std::string &message) {
    tx->rollback();
    throw ApiError(code, message);
}

// ---------------------------------------------------------------- validation
Json::Value jsonBody(const HttpRequestPtr &req) {
    auto json = req->getJsonObject();
    if (!json || !json->isObject()) throw ApiError(drogon::k400BadRequest, "لازم تبعت البيانات بصيغة JSON صحيحة");
    return *json;
}

size_t utf8Length(const std::string &s) {
    size_t n = 0;
    for (unsigned char ch : s)
        if ((ch & 0xC0) != 0x80) ++n;
    return n;
}

std::string text(const Json::Value &body, const char *key, size_t minLen, size_t maxLen, const std::string &label) {
    const auto &v = body[key];
    std::string s = v.isString() ? v.asString() : "";
    s.erase(0, s.find_first_not_of(" \t\r\n"));
    s.erase(s.find_last_not_of(" \t\r\n") + 1);
    const size_t len = utf8Length(s);
    if (len < minLen)
        throw ApiError(drogon::k400BadRequest, minLen <= 1 ? label + " مطلوب" : label + " قصير أوي");
    if (len > maxLen) throw ApiError(drogon::k400BadRequest, label + " طويل أوي");
    return s;
}

bool isUuid(const std::string &s) {
    static const std::regex re("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$");
    return std::regex_match(s, re);
}

bool isDate(const std::string &s) {
    static const std::regex re("^\\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\\d|3[01])$");
    return std::regex_match(s, re);
}

void requireUuid(const std::string &s) {
    if (!isUuid(s)) throw ApiError(drogon::k404NotFound, "العنصر ده مش موجود");
}

int intParam(const HttpRequestPtr &req, const std::string &name, int fallback, int min, int max) {
    const auto &raw = req->getParameter(name);
    if (raw.empty()) return fallback;
    try {
        return std::clamp(std::stoi(raw), min, max);
    } catch (...) {
        return fallback;
    }
}

Json::Value parseJson(const std::string &s) {
    Json::Value v;
    Json::CharReaderBuilder b;
    std::string errs;
    std::istringstream in(s);
    if (!Json::parseFromStream(b, in, &v, &errs)) return Json::arrayValue;
    return v;
}

}  // namespace app
