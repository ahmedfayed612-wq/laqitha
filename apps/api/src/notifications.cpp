// Notifications, listing reports, and the small admin/moderation API.
#include "app.hpp"

namespace app {

Task<void> notify(DbClientPtr client, const std::string &userId, const std::string &type, const std::string &message,
                  const std::string &listingId, const std::string &claimId) {
    co_await sql(client,
                 "insert into notifications (user_id, type, message, listing_id, claim_id) "
                 "values ($1::uuid, $2, $3, nullif($4, '')::uuid, nullif($5, '')::uuid)",
                 userId, type, message, listingId, claimId);
}

namespace {
Json::Value rowToJson(const drogon::orm::Row &r) {
    Json::Value j;
    for (const auto &field : r) {
        const std::string name = field.name();
        j[name] = field.isNull() ? Json::Value() : Json::Value(field.as<std::string>());
    }
    return j;
}

const char *lookupTable(const std::string &kind) {
    if (kind == "categories") return "categories";
    if (kind == "locations") return "campus_locations";
    throw ApiError(drogon::k404NotFound, "القائمة دي مش موجودة");
}
}  // namespace

void registerNotificationRoutes() {
    using namespace drogon;

    // ------------------------------------------------------------ notifications
    drogon::app().registerHandler(
        "/api/v1/notifications",
        [](HttpRequestPtr req) -> Task<HttpResponsePtr> {
            const User u = co_await requireUser(req);
            auto rows = co_await sql(db(),
                                     "select id::text, type, message, listing_id::text, claim_id::text, "
                                     "read_at is not null as is_read, created_at::text, "
                                     "count(*) filter (where read_at is null) over() as unread "
                                     "from notifications where user_id = $1::uuid order by created_at desc limit 30",
                                     u.id);
            Json::Value data;
            data["items"] = Json::arrayValue;
            for (const auto &r : rows) {
                Json::Value n = rowToJson(r);
                n["is_read"] = r["is_read"].as<bool>();
                n.removeMember("unread");
                data["items"].append(n);
            }
            // The window count runs before LIMIT, so it counts all unread notifications.
            data["unread"] = rows.empty() ? 0 : rows[0]["unread"].as<int>();
            co_return ok(data);
        },
        {Get});

    // Mark one notification read, or all of them with id "all".
    drogon::app().registerHandler(
        "/api/v1/notifications/{id}/read",
        [](HttpRequestPtr req, std::string id) -> Task<HttpResponsePtr> {
            const User u = co_await requireUser(req);
            if (id == "all") {
                co_await sql(db(), "update notifications set read_at = now() where user_id = $1::uuid and read_at is null",
                             u.id);
            } else {
                requireUuid(id);
                co_await sql(db(),
                             "update notifications set read_at = coalesce(read_at, now()) "
                             "where id = $1::uuid and user_id = $2::uuid",
                             id, u.id);
            }
            co_return ok();
        },
        {Patch});

    // ------------------------------------------------------------ reports
    drogon::app().registerHandler(
        "/api/v1/reports",
        [](HttpRequestPtr req) -> Task<HttpResponsePtr> {
            const User u = co_await requireUser(req);
            const auto body = jsonBody(req);
            const std::string listingId = body["listingId"].asString();
            requireUuid(listingId);
            const std::string reason = text(body, "reason", 5, 500, "سبب البلاغ");
            auto rows = co_await sql(db(),
                                     "insert into reports (reporter_id, listing_id, reason) "
                                     "select $1::uuid, id, $3 from listings where id = $2::uuid returning id::text",
                                     u.id, listingId, reason);
            if (rows.empty()) throw ApiError(k404NotFound, "الإعلان ده مش موجود");
            co_return ok(Json::objectValue, "وصلنا بلاغك وهنراجعه في أقرب وقت", k201Created);
        },
        {Post});

    // ------------------------------------------------------------ admin
    drogon::app().registerHandler(
        "/api/v1/admin/reports",
        [](HttpRequestPtr req) -> Task<HttpResponsePtr> {
            co_await requireStaff(req);
            std::string status = req->getParameter("status");
            if (status != "resolved" && status != "dismissed") status = "open";
            auto rows = co_await sql(db(),
                                     "select r.id::text, r.reason, r.status::text, r.created_at::text, "
                                     "r.listing_id::text, l.title as listing_title, l.status::text as listing_status, "
                                     "coalesce(nullif(p.full_name, ''), 'طالب') as reporter_name "
                                     "from reports r join listings l on l.id = r.listing_id "
                                     "join profiles p on p.user_id = r.reporter_id "
                                     "where r.status = $1::report_status order by r.created_at desc limit 100",
                                     status);
            Json::Value data(Json::arrayValue);
            for (const auto &r : rows) data.append(rowToJson(r));
            co_return ok(data);
        },
        {Get});

    drogon::app().registerHandler(
        "/api/v1/admin/reports/{id}",
        [](HttpRequestPtr req, std::string id) -> Task<HttpResponsePtr> {
            co_await requireStaff(req);
            requireUuid(id);
            const std::string status = jsonBody(req)["status"].asString();
            if (status != "resolved" && status != "dismissed") throw ApiError(k400BadRequest, "الحالة مش صحيحة");
            co_await sql(db(), "update reports set status = $2::report_status where id = $1::uuid", id, status);
            co_return ok(Json::objectValue, "تم تحديث البلاغ");
        },
        {Patch});

    drogon::app().registerHandler(
        "/api/v1/admin/listings",
        [](HttpRequestPtr req) -> Task<HttpResponsePtr> {
            co_await requireStaff(req);
            const int page = intParam(req, "page", 1, 1, 1000);
            auto rows = co_await sql(db(),
                                     "select l.id::text, l.title, l.status::text, l.created_at::text, "
                                     "coalesce(nullif(p.full_name, ''), 'طالب') as finder_name, "
                                     "count(*) over() as total from listings l join profiles p on p.user_id = l.finder_id "
                                     "where ($1 = '' or l.title ilike '%' || $1 || '%') "
                                     "order by l.created_at desc limit 25 offset $2::int",
                                     req->getParameter("q"), std::to_string((page - 1) * 25));
            Json::Value data;
            data["items"] = Json::arrayValue;
            for (const auto &r : rows) data["items"].append(rowToJson(r));
            data["total"] = rows.empty() ? 0 : rows[0]["total"].as<int>();
            co_return ok(data);
        },
        {Get});

    drogon::app().registerHandler(
        "/api/v1/admin/users",
        [](HttpRequestPtr req) -> Task<HttpResponsePtr> {
            co_await requireStaff(req);
            const int page = intParam(req, "page", 1, 1, 1000);
            auto rows = co_await sql(db(),
                                     "select p.user_id::text as id, p.full_name, p.faculty, p.role::text, "
                                     "p.is_active::text, p.created_at::text, u.email, count(*) over() as total "
                                     "from profiles p join neon_auth.\"user\" u on u.id = p.user_id "
                                     "where ($1 = '' or u.email ilike '%' || $1 || '%' or p.full_name ilike '%' || $1 || '%') "
                                     "order by p.created_at desc limit 25 offset $2::int",
                                     req->getParameter("q"), std::to_string((page - 1) * 25));
            Json::Value data;
            data["items"] = Json::arrayValue;
            for (const auto &r : rows) {
                Json::Value j = rowToJson(r);
                j["is_active"] = r["is_active"].as<std::string>() == "true";
                j.removeMember("total");
                data["items"].append(j);
            }
            data["total"] = rows.empty() ? 0 : rows[0]["total"].as<int>();
            co_return ok(data);
        },
        {Get});

    // Suspend / reactivate a student (admins only; roles are never editable here).
    drogon::app().registerHandler(
        "/api/v1/admin/users/{id}",
        [](HttpRequestPtr req, std::string id) -> Task<HttpResponsePtr> {
            const User me = co_await requireStaff(req);
            if (me.role != Role::Admin) throw ApiError(k403Forbidden, "الإجراء ده للأدمن بس");
            requireUuid(id);
            if (id == me.id) throw ApiError(k400BadRequest, "مينفعش توقف حسابك");
            const auto body = jsonBody(req);
            if (!body["isActive"].isBool()) throw ApiError(k400BadRequest, "البيانات المرسلة مش صحيحة");
            auto rows = co_await sql(db(),
                                     "update profiles set is_active = $2 where user_id = $1::uuid and role <> 'admin' "
                                     "returning user_id",
                                     id, body["isActive"].asBool());
            if (rows.empty()) throw ApiError(k404NotFound, "المستخدم ده مش موجود أو أدمن");
            co_return ok(Json::objectValue, body["isActive"].asBool() ? "تم تفعيل الحساب" : "تم إيقاف الحساب");
        },
        {Patch});

    // Add a category / campus location.
    drogon::app().registerHandler(
        "/api/v1/admin/lookups/{kind}",
        [](HttpRequestPtr req, std::string kind) -> Task<HttpResponsePtr> {
            co_await requireStaff(req);
            const char *table = lookupTable(kind);
            const auto body = jsonBody(req);
            const std::string slug = text(body, "slug", 2, 40, "المعرّف");
            const std::string name = text(body, "name", 2, 80, "الاسم");
            co_await sql(db(),
                         std::string("insert into ") + table +
                             " (slug, name, sort_order) values ($1, $2, (select coalesce(max(sort_order), 0) + 1 from " +
                             table + "))",
                         slug, name);
            co_return ok(Json::objectValue, "تمت الإضافة", k201Created);
        },
        {Post});

    // Rename or hide/show a category / campus location.
    drogon::app().registerHandler(
        "/api/v1/admin/lookups/{kind}/{slug}",
        [](HttpRequestPtr req, std::string kind, std::string slug) -> Task<HttpResponsePtr> {
            co_await requireStaff(req);
            const char *table = lookupTable(kind);
            const auto body = jsonBody(req);
            const std::string name = body.isMember("name") ? text(body, "name", 2, 80, "الاسم") : "";
            const std::string active = body["isActive"].isBool() ? (body["isActive"].asBool() ? "1" : "0") : "";
            auto rows = co_await sql(db(),
                                     std::string("update ") + table +
                                         " set name = coalesce(nullif($2, ''), name), "
                                         "is_active = case $3 when '1' then true when '0' then false else is_active end "
                                         "where slug = $1 returning slug",
                                     slug, name, active);
            if (rows.empty()) throw ApiError(k404NotFound, "العنصر ده مش موجود");
            co_return ok(Json::objectValue, "تم الحفظ");
        },
        {Patch});
}

}  // namespace app
