// Authentication middleware: verifies Neon Auth (Managed Better Auth) JWTs and
// checks that the user has a verified university email and is not suspended.
#include "app.hpp"

#include <jwt-cpp/jwt.h>

#include <chrono>
#include <map>
#include <mutex>

namespace app {

namespace {
// ---------------------------------------------------------------- JWKS cache
std::mutex gKeysMutex;
std::map<std::string, std::string> gKeys;  // kid -> PEM public key
std::chrono::steady_clock::time_point gKeysFetchedAt{};

Task<void> refreshKeys() {
    const auto &url = config().jwksUrl;
    const auto schemeEnd = url.find("://") + 3;
    const auto pathStart = url.find('/', schemeEnd);
    auto client = drogon::HttpClient::newHttpClient(url.substr(0, pathStart));
    auto req = drogon::HttpRequest::newHttpRequest();
    req->setPath(url.substr(pathStart));
    req->addHeader("Accept", "application/json");
    client->setUserAgent("laqitha-api");
    auto resp = co_await client->sendRequestCoro(req, 10);
    if (resp->getStatusCode() != drogon::k200OK)
        throw std::runtime_error("JWKS fetch failed with HTTP " + std::to_string(static_cast<int>(resp->getStatusCode())) +
                                 ": " + std::string(resp->getBody().substr(0, 200)));

    const Json::Value jwks = parseJson(std::string(resp->getBody()));
    std::map<std::string, std::string> keys;
    for (const auto &k : jwks["keys"])
        if (k["kty"].asString() == "OKP" && k["crv"].asString() == "Ed25519")
            keys[k["kid"].asString()] = ed25519PemFromJwkX(k["x"].asString());

    std::lock_guard lock(gKeysMutex);
    gKeys = std::move(keys);
    gKeysFetchedAt = std::chrono::steady_clock::now();
}

Task<std::string> keyFor(const std::string &kid) {
    {
        std::lock_guard lock(gKeysMutex);
        auto it = gKeys.find(kid);
        if (it != gKeys.end()) co_return it->second;
        // Avoid hammering the JWKS endpoint with unknown key ids.
        if (std::chrono::steady_clock::now() - gKeysFetchedAt < std::chrono::seconds(30) && !gKeys.empty())
            co_return std::string();
    }
    try {
        co_await refreshKeys();
    } catch (const std::exception &e) {
        LOG_ERROR << "JWKS refresh failed: " << e.what();
        throw ApiError(drogon::k503ServiceUnavailable, "خدمة تسجيل الدخول مش متاحة دلوقتي، جرّب تاني");
    }
    std::lock_guard lock(gKeysMutex);
    auto it = gKeys.find(kid);
    co_return it == gKeys.end() ? std::string() : it->second;
}

const ApiError kUnauthorized{drogon::k401Unauthorized, "لازم تسجّل دخولك الأول"};

// Returns the verified user id (the `sub` claim).
Task<std::string> verifyToken(const HttpRequestPtr &req) {
    const std::string &header = req->getHeader("authorization");
    if (header.rfind("Bearer ", 0) != 0) throw kUnauthorized;
    const std::string token = header.substr(7);

    std::string kid, sub;
    try {
        const auto decoded = jwt::decode(token);
        if (decoded.get_algorithm() != "EdDSA") throw kUnauthorized;
        kid = decoded.has_key_id() ? decoded.get_key_id() : "";
    } catch (const ApiError &) {
        throw;
    } catch (const std::exception &) {
        throw kUnauthorized;
    }

    const std::string pem = co_await keyFor(kid);
    if (pem.empty()) throw kUnauthorized;

    try {
        const auto decoded = jwt::decode(token);
        jwt::verify()
            .allow_algorithm(jwt::algorithm::ed25519(pem))
            .with_issuer(config().authIssuer)
            .with_audience(config().authIssuer)  // Neon Auth sets aud = iss (the auth origin)
            .leeway(30)
            .verify(decoded);  // checks signature, issuer, exp/nbf/iat
        if (!decoded.has_expires_at()) throw kUnauthorized;
        sub = decoded.get_subject();
    } catch (const ApiError &) {
        throw;
    } catch (const std::exception &) {
        throw kUnauthorized;
    }
    if (!isUuid(sub)) throw kUnauthorized;
    co_return sub;
}

Json::Value userJson(const User &u) {
    Json::Value j;
    j["id"] = u.id;
    j["email"] = u.email;
    j["fullName"] = u.fullName;
    j["faculty"] = u.faculty;
    j["role"] = roleName(u.role);
    return j;
}
}  // namespace

// Ed25519 JWK "x" (raw 32-byte key, base64url) -> PEM SubjectPublicKeyInfo.
std::string ed25519PemFromJwkX(const std::string &xBase64Url) {
    const std::string raw =
        jwt::base::decode<jwt::alphabet::base64url>(jwt::base::pad<jwt::alphabet::base64url>(xBase64Url));
    if (raw.size() != 32) throw std::runtime_error("bad Ed25519 key");
    static const unsigned char prefix[] = {0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00};
    const std::string der = std::string(reinterpret_cast<const char *>(prefix), sizeof prefix) + raw;
    return "-----BEGIN PUBLIC KEY-----\n" + jwt::base::encode<jwt::alphabet::base64>(der) +
           "\n-----END PUBLIC KEY-----\n";
}

bool emailDomainAllowed(const std::string &email, const std::vector<std::string> &domains) {
    const auto at = email.rfind('@');
    if (at == std::string::npos || at == 0) return false;
    std::string domain = email.substr(at + 1);
    for (auto &ch : domain) ch = static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));
    return std::find(domains.begin(), domains.end(), domain) != domains.end();
}

Role parseRole(const std::string &s) {
    if (s == "admin") return Role::Admin;
    if (s == "moderator") return Role::Moderator;
    return Role::Student;
}

std::string roleName(Role r) {
    switch (r) {
        case Role::Admin: return "admin";
        case Role::Moderator: return "moderator";
        default: return "student";
    }
}

Task<User> requireUser(HttpRequestPtr req) {
    const std::string userId = co_await verifyToken(req);

    // Neon Auth's own user table is the trusted source for email + verification.
    auto rows = co_await sql(db(),
                             "select u.email, u.\"emailVerified\" as verified, coalesce(u.name, '') as name, "
                             "p.full_name, p.faculty, p.role::text as role, p.is_active "
                             "from neon_auth.\"user\" u left join profiles p on p.user_id = u.id where u.id = $1::uuid",
                             userId);
    if (rows.empty()) throw kUnauthorized;
    const auto &r = rows[0];

    User u;
    u.id = userId;
    u.email = r["email"].as<std::string>();
    if (config().requireEmailVerification && !r["verified"].as<bool>())
        throw ApiError(drogon::k403Forbidden, "لازم تأكد بريدك الجامعي الأول قبل ما تستخدم لقيتها");
    if (!emailDomainAllowed(u.email, config().allowedDomains))
        throw ApiError(drogon::k403Forbidden, "لقيتها متاحة لطلاب الجامعة بس. سجّل ببريدك الجامعي");

    if (r["role"].isNull()) {  // first visit: create the profile
        u.fullName = r["name"].as<std::string>().substr(0, 100);
        co_await sql(db(), "insert into profiles (user_id, full_name) values ($1::uuid, $2) on conflict do nothing",
                     userId, u.fullName);
        co_return u;
    }
    if (!r["is_active"].as<bool>())
        throw ApiError(drogon::k403Forbidden, "حسابك موقوف. تواصل مع إدارة لقيتها لو شايف إن في غلط");
    u.fullName = r["full_name"].as<std::string>();
    u.faculty = r["faculty"].as<std::string>();
    u.role = parseRole(r["role"].as<std::string>());
    co_return u;
}

Task<User> requireStaff(HttpRequestPtr req) {
    User u = co_await requireUser(req);
    if (!u.isStaff()) throw ApiError(drogon::k403Forbidden, "الصفحة دي للمشرفين بس");
    co_return u;
}

void registerAuthRoutes() {
    using namespace drogon;

    drogon::app().registerHandler(
        "/api/v1/me",
        [](HttpRequestPtr req) -> Task<HttpResponsePtr> {
            const User u = co_await requireUser(req);
            co_return ok(userJson(u));
        },
        {Get});

    drogon::app().registerHandler(
        "/api/v1/me",
        [](HttpRequestPtr req) -> Task<HttpResponsePtr> {
            User u = co_await requireUser(req);
            const auto body = jsonBody(req);
            u.fullName = text(body, "fullName", 2, 100, "الاسم");
            u.faculty = text(body, "faculty", 0, 100, "الكلية");
            co_await sql(db(), "update profiles set full_name = $2, faculty = $3 where user_id = $1::uuid", u.id,
                         u.fullName, u.faculty);
            co_return ok(userJson(u), "تم حفظ بياناتك");
        },
        {Patch});
}

}  // namespace app
