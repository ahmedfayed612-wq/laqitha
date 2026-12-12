// Presigned URLs for the private Neon Object Storage bucket (S3 API, Signature V4).
// Only standard OpenSSL primitives (SHA-256, HMAC-SHA256) are used; this file just
// builds the canonical request that AWS SigV4 defines. Verified against the AWS
// documentation test vector in tests/api_tests.cpp.
#include "app.hpp"

#include <openssl/hmac.h>
#include <openssl/sha.h>

#include <algorithm>
#include <iomanip>
#include <sstream>

namespace app {

namespace {
std::string hex(const unsigned char *data, size_t len) {
    std::ostringstream out;
    for (size_t i = 0; i < len; ++i) out << std::hex << std::setw(2) << std::setfill('0') << int(data[i]);
    return out.str();
}

std::string sha256Hex(const std::string &s) {
    unsigned char digest[SHA256_DIGEST_LENGTH];
    SHA256(reinterpret_cast<const unsigned char *>(s.data()), s.size(), digest);
    return hex(digest, sizeof digest);
}

std::string hmac(const std::string &key, const std::string &msg) {
    unsigned char out[EVP_MAX_MD_SIZE];
    unsigned int len = 0;
    HMAC(EVP_sha256(), key.data(), static_cast<int>(key.size()), reinterpret_cast<const unsigned char *>(msg.data()),
         msg.size(), out, &len);
    return {reinterpret_cast<char *>(out), len};
}

std::string formatTime(std::time_t t, const char *fmt) {
    std::tm tm{};
    gmtime_r(&t, &tm);
    char buf[32];
    std::strftime(buf, sizeof buf, fmt, &tm);
    return buf;
}
}  // namespace

std::string uriEncode(const std::string &s, bool encodeSlash) {
    std::ostringstream out;
    for (unsigned char c : s) {
        if (std::isalnum(c) || c == '-' || c == '_' || c == '.' || c == '~' || (c == '/' && !encodeSlash))
            out << c;
        else
            out << '%' << std::uppercase << std::hex << std::setw(2) << std::setfill('0') << int(c) << std::nouppercase;
    }
    return out.str();
}

std::string presign(const PresignInput &in) {
    const std::string amzDate = formatTime(in.now, "%Y%m%dT%H%M%SZ");
    const std::string day = amzDate.substr(0, 8);
    const std::string scope = day + "/" + in.region + "/s3/aws4_request";

    // Signed headers: host plus any extra ones, sorted by name.
    auto headers = in.signedHeaders;
    headers.emplace_back("host", in.host);
    std::sort(headers.begin(), headers.end());
    std::string canonicalHeaders, signedNames;
    for (const auto &[name, value] : headers) {
        canonicalHeaders += name + ":" + value + "\n";
        signedNames += (signedNames.empty() ? "" : ";") + name;
    }

    std::vector<std::pair<std::string, std::string>> query = {
        {"X-Amz-Algorithm", "AWS4-HMAC-SHA256"},
        {"X-Amz-Credential", in.accessKey + "/" + scope},
        {"X-Amz-Date", amzDate},
        {"X-Amz-Expires", std::to_string(in.expiresSeconds)},
        {"X-Amz-SignedHeaders", signedNames},
    };
    std::sort(query.begin(), query.end());
    std::string canonicalQuery;
    for (const auto &[k, v] : query)
        canonicalQuery += (canonicalQuery.empty() ? "" : "&") + uriEncode(k, true) + "=" + uriEncode(v, true);

    const std::string canonicalRequest = in.method + "\n" + uriEncode(in.path, false) + "\n" + canonicalQuery + "\n" +
                                         canonicalHeaders + "\n" + signedNames + "\nUNSIGNED-PAYLOAD";
    const std::string stringToSign = "AWS4-HMAC-SHA256\n" + amzDate + "\n" + scope + "\n" + sha256Hex(canonicalRequest);

    std::string key = hmac("AWS4" + in.secretKey, day);
    key = hmac(key, in.region);
    key = hmac(key, "s3");
    key = hmac(key, "aws4_request");
    const std::string sig = hmac(key, stringToSign);

    return "?" + canonicalQuery + "&X-Amz-Signature=" +
           hex(reinterpret_cast<const unsigned char *>(sig.data()), sig.size());
}

namespace {
PresignInput base(const std::string &method, const std::string &key, int expires) {
    const auto &c = config();
    PresignInput in;
    in.method = method;
    in.host = c.storageHost;
    in.path = "/" + c.storageBucket + "/" + key;  // Neon requires path-style addressing
    in.region = c.storageRegion;
    in.accessKey = c.storageAccessKey;
    in.secretKey = c.storageSecretKey;
    in.now = std::time(nullptr);
    in.expiresSeconds = expires;
    return in;
}
}  // namespace

std::string uploadUrl(const std::string &key, const std::string &contentType, long long size) {
    auto in = base("PUT", key, 600);
    // Signing these headers makes the browser send exactly the type and size we validated.
    in.signedHeaders = {{"content-length", std::to_string(size)}, {"content-type", contentType}};
    return config().storageEndpoint + uriEncode(in.path, false) + presign(in);
}

std::string imageUrl(const std::string &key) {
    // Round the signing time down to the hour so the URL stays the same for an
    // hour and the browser can cache the image; it is valid for at least 1 hour.
    auto in = base("GET", key, 7200);
    in.now -= in.now % 3600;
    return config().storageEndpoint + uriEncode(in.path, false) + presign(in);
}

Json::Value imageUrls(const std::string &keysJson, bool firstOnly) {
    Json::Value out(Json::arrayValue);
    for (const auto &k : parseJson(keysJson)) {
        if (!k.isString()) continue;
        out.append(imageUrl(k.asString()));
        if (firstOnly) break;
    }
    return out;
}

}  // namespace app
