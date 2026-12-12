// Shared declarations for the لقيتها API.
#pragma once

#include <drogon/drogon.h>
#include <ctime>
#include <stdexcept>
#include <string>
#include <vector>

namespace app {

using drogon::HttpRequestPtr;
using drogon::HttpResponsePtr;
using drogon::HttpStatusCode;
using drogon::Task;
using drogon::orm::DbClientPtr;
using drogon::orm::Result;

// ---------------------------------------------------------------- config
struct Config {
    std::string databaseUrl;
    std::string authUrl;       // NEON_AUTH_URL (full base URL, with path)
    std::string authIssuer;    // origin of authUrl, used as JWT iss/aud
    std::string jwksUrl;
    std::vector<std::string> allowedDomains;
    bool requireEmailVerification = true;  // REQUIRE_EMAIL_VERIFICATION=false turns it off
    std::string storageEndpoint, storageHost, storageRegion, storageBucket;
    std::string storageAccessKey, storageSecretKey;
    std::vector<std::string> corsOrigins;
    int port = 8080;
    bool production = false;
};
const Config &config();
void loadConfig();  // reads environment variables, throws on missing ones
DbClientPtr db();
void initDb();

// ---------------------------------------------------------------- errors & responses
// Throw ApiError anywhere in a handler; main.cpp turns it into a JSON response.
struct ApiError : std::runtime_error {
    HttpStatusCode code;
    ApiError(HttpStatusCode c, const std::string &arabicMessage) : std::runtime_error(arabicMessage), code(c) {}
};

HttpResponsePtr ok(const Json::Value &data = Json::objectValue, const std::string &message = "",
                   HttpStatusCode code = drogon::k200OK);
HttpResponsePtr errorResponse(HttpStatusCode code, const std::string &message);

// Run one parameterized query; database errors become ApiError with an Arabic message.
ApiError dbError(const drogon::orm::DrogonDbException &e);
template <typename... Args>
Task<Result> sql(DbClientPtr client, std::string query, Args... args) {
    try {
        co_return co_await client->execSqlCoro(query, args...);
    } catch (const drogon::orm::DrogonDbException &e) {
        throw dbError(e);
    }
}
Task<std::shared_ptr<drogon::orm::Transaction>> beginTx();
// Roll back the transaction and stop the request with an error.
[[noreturn]] void abortTx(const std::shared_ptr<drogon::orm::Transaction> &tx, HttpStatusCode code,
                          const std::string &message);

// ---------------------------------------------------------------- validation
Json::Value jsonBody(const HttpRequestPtr &req);
std::string text(const Json::Value &body, const char *key, size_t minLen, size_t maxLen, const std::string &label);
bool isUuid(const std::string &s);
bool isDate(const std::string &s);  // YYYY-MM-DD
void requireUuid(const std::string &s);
int intParam(const HttpRequestPtr &req, const std::string &name, int fallback, int min, int max);
size_t utf8Length(const std::string &s);
Json::Value parseJson(const std::string &s);

// ---------------------------------------------------------------- auth
enum class Role { Student, Moderator, Admin };
Role parseRole(const std::string &s);
std::string roleName(Role r);

struct User {
    std::string id, email, fullName, faculty;
    Role role = Role::Student;
    bool isStaff() const { return role != Role::Student; }
};

// Verifies the Bearer token, the verified university email, and suspension.
Task<User> requireUser(HttpRequestPtr req);
Task<User> requireStaff(HttpRequestPtr req);
bool emailDomainAllowed(const std::string &email, const std::vector<std::string> &domains);
std::string ed25519PemFromJwkX(const std::string &xBase64Url);

// ---------------------------------------------------------------- storage (S3 SigV4 presigned URLs)
struct PresignInput {
    std::string method, host, path, region, accessKey, secretKey;
    std::vector<std::pair<std::string, std::string>> signedHeaders;  // besides host, lower-case names
    std::time_t now = 0;
    int expiresSeconds = 600;
};
std::string presign(const PresignInput &in);  // returns "?X-Amz-...&X-Amz-Signature=..." query string
std::string uriEncode(const std::string &s, bool encodeSlash);
std::string uploadUrl(const std::string &key, const std::string &contentType, long long size);
std::string imageUrl(const std::string &key);  // short-lived GET URL
Json::Value imageUrls(const std::string &keysJson, bool firstOnly = false);

// ---------------------------------------------------------------- notifications
Task<void> notify(DbClientPtr client, const std::string &userId, const std::string &type, const std::string &message,
                  const std::string &listingId = "", const std::string &claimId = "");

// ---------------------------------------------------------------- routes
void registerAuthRoutes();
void registerListingRoutes();
void registerClaimRoutes();
void registerNotificationRoutes();  // notifications, reports, admin

}  // namespace app
