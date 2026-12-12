// Unit tests for the pieces of the API that do not need a database.
#include <gtest/gtest.h>
#include <jwt-cpp/jwt.h>

#include "app.hpp"

using namespace app;

TEST(EmailDomain, AcceptsOnlyConfiguredDomains) {
    const std::vector<std::string> domains = {"oust.edu.eg"};
    EXPECT_TRUE(emailDomainAllowed("student@oust.edu.eg", domains));
    EXPECT_TRUE(emailDomainAllowed("Student@OUST.EDU.EG", domains));
    EXPECT_FALSE(emailDomainAllowed("student@gmail.com", domains));
    EXPECT_FALSE(emailDomainAllowed("student@evil-oust.edu.eg", domains));
    EXPECT_FALSE(emailDomainAllowed("student@oust.edu.eg.evil.com", domains));
    EXPECT_FALSE(emailDomainAllowed("oust.edu.eg", domains));
    EXPECT_FALSE(emailDomainAllowed("@oust.edu.eg", domains));
}

TEST(Validation, UuidAndDate) {
    EXPECT_TRUE(isUuid("860dc360-609f-4b7d-9e70-ec93fe6414d3"));
    EXPECT_FALSE(isUuid("860dc360-609f-4b7d-9e70-ec93fe6414d"));
    EXPECT_FALSE(isUuid("'; drop table listings; --"));
    EXPECT_TRUE(isDate("2026-12-12"));
    EXPECT_FALSE(isDate("2026-13-01"));
    EXPECT_FALSE(isDate("12/12/2026"));
}

TEST(Validation, Utf8LengthCountsArabicLetters) {
    EXPECT_EQ(utf8Length("لقيتها"), 6u);
    EXPECT_EQ(utf8Length("abc"), 3u);
}

TEST(Validation, TextRejectsTooShortAndTooLong) {
    Json::Value body;
    body["title"] = "  مح  ";
    EXPECT_THROW(text(body, "title", 3, 80, "الاسم"), ApiError);
    body["title"] = "محفظة جلد";
    EXPECT_EQ(text(body, "title", 3, 80, "الاسم"), "محفظة جلد");
    body["title"] = std::string(81, 'a');
    EXPECT_THROW(text(body, "title", 3, 80, "الاسم"), ApiError);
}

// AWS documentation example: "Example: Authenticating Requests: Using Query Parameters (AWS Signature Version 4)".
TEST(Storage, PresignMatchesAwsSigV4TestVector) {
    PresignInput in;
    in.method = "GET";
    in.host = "examplebucket.s3.amazonaws.com";
    in.path = "/test.txt";
    in.region = "us-east-1";
    in.accessKey = "AKIAIOSFODNN7EXAMPLE";
    in.secretKey = "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY";
    in.now = 1369353600;  // 2013-05-24T00:00:00Z
    in.expiresSeconds = 86400;
    const std::string q = presign(in);
    EXPECT_NE(q.find("X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request"),
              std::string::npos);
    EXPECT_NE(q.find("X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404"),
              std::string::npos);
}

TEST(Storage, UriEncode) {
    EXPECT_EQ(uriEncode("a b/c", false), "a%20b/c");
    EXPECT_EQ(uriEncode("a b/c", true), "a%20b%2Fc");
}

// RFC 8037 Appendix A Ed25519 key pair: sign a token, verify it with the PEM built from the JWK "x".
TEST(Auth, Ed25519JwkConversionVerifiesSignedToken) {
    const std::string x = "11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo";
    const std::string d = "nWGxne_9WmC6hEr0kuwsxERJxWl7MmkZcDusAxyuf2A";
    const std::string rawD = jwt::base::decode<jwt::alphabet::base64url>(jwt::base::pad<jwt::alphabet::base64url>(d));
    static const unsigned char pkcs8Prefix[] = {0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03,
                                                0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20};
    const std::string privPem = "-----BEGIN PRIVATE KEY-----\n" +
                                jwt::base::encode<jwt::alphabet::base64>(
                                    std::string(reinterpret_cast<const char *>(pkcs8Prefix), sizeof pkcs8Prefix) + rawD) +
                                "\n-----END PRIVATE KEY-----\n";
    const std::string pubPem = ed25519PemFromJwkX(x);

    const auto token = jwt::create()
                           .set_issuer("https://auth.example")
                           .set_subject("860dc360-609f-4b7d-9e70-ec93fe6414d3")
                           .set_expires_at(std::chrono::system_clock::now() + std::chrono::minutes(5))
                           .sign(jwt::algorithm::ed25519("", privPem));

    auto verifier = jwt::verify().allow_algorithm(jwt::algorithm::ed25519(pubPem)).with_issuer("https://auth.example");
    EXPECT_NO_THROW(verifier.verify(jwt::decode(token)));

    // A token from another issuer, or a tampered one, must fail.
    auto wrongIssuer = jwt::verify().allow_algorithm(jwt::algorithm::ed25519(pubPem)).with_issuer("https://evil.example");
    EXPECT_ANY_THROW(wrongIssuer.verify(jwt::decode(token)));
    std::string tampered = token;
    tampered[tampered.size() - 5] = tampered[tampered.size() - 5] == 'A' ? 'B' : 'A';
    EXPECT_ANY_THROW(verifier.verify(jwt::decode(tampered)));
}
