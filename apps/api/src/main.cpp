// لقيتها API — entry point: config, CORS, error handling, routes.
#include "app.hpp"

#include <algorithm>
#include <iostream>

using namespace drogon;

namespace {
bool originAllowed(const std::string &origin) {
    const auto &list = app::config().corsOrigins;
    return !origin.empty() && std::find(list.begin(), list.end(), origin) != list.end();
}

void addCors(const HttpRequestPtr &req, const HttpResponsePtr &resp) {
    const std::string &origin = req->getHeader("origin");
    if (!originAllowed(origin)) return;
    resp->addHeader("Access-Control-Allow-Origin", origin);
    resp->addHeader("Vary", "Origin");
    resp->addHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
    resp->addHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    resp->addHeader("Access-Control-Max-Age", "600");
}
}  // namespace

int main() {
    try {
        app::loadConfig();
    } catch (const std::exception &e) {
        std::cerr << e.what() << std::endl;
        return 1;
    }
    app::initDb();

    // Answer CORS preflight requests before routing.
    drogon::app().registerPreRoutingAdvice([](const HttpRequestPtr &req, AdviceCallback &&done, AdviceChainCallback &&next) {
        if (req->method() == Options) {
            auto resp = HttpResponse::newHttpResponse();
            resp->setStatusCode(originAllowed(req->getHeader("origin")) ? k204NoContent : k403Forbidden);
            addCors(req, resp);
            done(resp);
            return;
        }
        next();
    });
    drogon::app().registerPostHandlingAdvice([](const HttpRequestPtr &req, const HttpResponsePtr &resp) {
        addCors(req, resp);
        resp->addHeader("X-Content-Type-Options", "nosniff");
        resp->addHeader("Cache-Control", "no-store");
    });

    // Every ApiError thrown in a handler becomes {success:false, message}.
    drogon::app().setExceptionHandler([](const std::exception &e, const HttpRequestPtr &req,
                                 std::function<void(const HttpResponsePtr &)> &&callback) {
        HttpResponsePtr resp;
        if (const auto *apiErr = dynamic_cast<const app::ApiError *>(&e)) {
            resp = app::errorResponse(apiErr->code, apiErr->what());
        } else {
            LOG_ERROR << req->methodString() << " " << req->path() << " failed: " << e.what();
            resp = app::errorResponse(k500InternalServerError, "حصلت مشكلة غير متوقعة، جرّب تاني");
        }
        addCors(req, resp);
        callback(resp);
    });

    drogon::app().setCustom404Page(app::errorResponse(k404NotFound, "الصفحة دي مش موجودة"));

    drogon::app().registerHandler(
        "/api/v1/health",
        [](HttpRequestPtr) -> Task<HttpResponsePtr> {
            Json::Value data;
            data["status"] = "ok";
            try {
                co_await app::db()->execSqlCoro("select 1");
                data["database"] = "ok";
            } catch (const orm::DrogonDbException &) {
                data["database"] = "unavailable";
            }
            co_return app::ok(data);
        },
        {Get});

    app::registerAuthRoutes();
    app::registerListingRoutes();
    app::registerClaimRoutes();
    app::registerNotificationRoutes();

    LOG_INFO << "لقيتها API listening on port " << app::config().port;
    drogon::app()
        .addListener("0.0.0.0", static_cast<uint16_t>(app::config().port))
        .setThreadNum(2)
        .setUploadPath("/tmp/laqitha-uploads")  // Drogon creates this at startup; /app is read-only for the app user
        .setClientMaxBodySize(64 * 1024)
        .setServerHeaderField("laqitha")
        .run();
}
