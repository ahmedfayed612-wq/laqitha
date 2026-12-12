// Found-item listings: feed, search, details, drafts, image uploads, publishing.
#include "app.hpp"

#include <cctype>
#include <regex>

namespace app {

namespace {
using drogon::Get;
using drogon::Patch;
using drogon::Post;
using drogon::Delete;

const char *kListingColumns =
    "l.id, l.finder_id, l.title, l.description, l.category, c.name as category_name, l.location, "
    "cl.name as location_name, to_char(l.found_at, 'YYYY-MM-DD') as found_at, array_to_json(l.image_keys)::text as "
    "image_keys, l.status::text as status, l.created_at::text as created_at ";
const char *kListingJoins =
    "from listings l join categories c on c.slug = l.category join campus_locations cl on cl.slug = l.location ";

Json::Value listingJson(const drogon::orm::Row &r, bool firstImageOnly) {
    Json::Value j;
    for (const char *col : {"id", "title", "description", "category", "location", "status"})
        j[col] = r[col].as<std::string>();
    j["categoryName"] = r["category_name"].as<std::string>();
    j["locationName"] = r["location_name"].as<std::string>();
    j["foundAt"] = r["found_at"].as<std::string>();
    j["createdAt"] = r["created_at"].as<std::string>();
    j["images"] = imageUrls(r["image_keys"].as<std::string>(), firstImageOnly);
    return j;
}

// Loads a listing the current user owns (or any listing for staff) and locks it.
Task<drogon::orm::Row> ownedListing(DbClientPtr client, const std::string &id, const User &u, bool allowStaff) {
    requireUuid(id);
    auto rows = co_await sql(client,
                             "select id, finder_id::text as finder_id, status::text as status, "
                             "cardinality(image_keys) as image_count from listings where id = $1::uuid for update",
                             id);
    if (rows.empty()) throw ApiError(drogon::k404NotFound, "الإعلان ده مش موجود");
    if (rows[0]["finder_id"].as<std::string>() != u.id && !(allowStaff && u.isStaff()))
        throw ApiError(drogon::k403Forbidden, "مش مسموحلك تعدّل الإعلان ده");
    co_return rows[0];
}

void requireEditable(const std::string &status) {
    if (status != "draft" && status != "published")
        throw ApiError(drogon::k409Conflict, "مينفعش تعدّل الإعلان في حالته الحالية");
}

std::string escapeLike(const std::string &s) {
    std::string out;
    for (char c : s) {
        if (c == '%' || c == '_' || c == '\\') out += '\\';
        out += c;
    }
    return out;
}

// Random image id as a lowercase, dashed UUID (Drogon's getUuid format varies by version).
static std::string newImageId() {
    std::string hex;
    for (char c : drogon::utils::getUuid())
        if (std::isxdigit(static_cast<unsigned char>(c))) hex += static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
    hex.resize(32, '0');
    return hex.substr(0, 8) + "-" + hex.substr(8, 4) + "-" + hex.substr(12, 4) + "-" + hex.substr(16, 4) + "-" + hex.substr(20);
}


// image_keys must be keys we issued for this user + listing: "<user>/<listing>/<uuid>.<ext>"
std::string validatedImageKeys(const Json::Value &keys, const std::string &userId, const std::string &listingId) {
    if (!keys.isArray() || keys.size() > 4) throw ApiError(drogon::k400BadRequest, "مسموح بأربع صور بحد أقصى");
    static const std::regex keyRe("^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\\.(jpg|png|webp)$");
    const std::string prefix = userId + "/" + listingId + "/";
    Json::Value clean(Json::arrayValue);
    for (const auto &k : keys) {
        const std::string s = k.isString() ? k.asString() : "";
        if (s.rfind(prefix, 0) != 0 || !std::regex_match(s, keyRe))
            throw ApiError(drogon::k400BadRequest, "في صورة مش تبع الإعلان ده");
        clean.append(s);
    }
    Json::FastWriter w;
    return w.write(clean);
}

Task<void> rejectPendingClaims(DbClientPtr tx, const std::string &listingId, const std::string &message) {
    auto rows = co_await sql(tx,
                             "update claims set status = 'rejected', reviewed_at = now() where listing_id = $1::uuid "
                             "and status = 'pending' returning id::text, claimant_id::text",
                             listingId);
    for (const auto &r : rows)
        co_await notify(tx, r["claimant_id"].as<std::string>(), "claim_rejected", message, listingId,
                        r["id"].as<std::string>());
}
}  // namespace

void registerListingRoutes() {
    using namespace drogon;

    // Lookups used by forms and filters.
    drogon::app().registerHandler(
        "/api/v1/meta",
        [](HttpRequestPtr req) -> Task<HttpResponsePtr> {
            co_await requireUser(req);
            Json::Value data;
            for (const auto &[key, table] : {std::pair{"categories", "categories"}, {"locations", "campus_locations"}}) {
                auto rows = co_await sql(db(), std::string("select slug, name, is_active from ") + table +
                                                   " order by sort_order, name");
                data[key] = Json::arrayValue;
                for (const auto &r : rows) {
                    Json::Value item;
                    item["slug"] = r["slug"].as<std::string>();
                    item["name"] = r["name"].as<std::string>();
                    item["isActive"] = r["is_active"].as<bool>();
                    data[key].append(item);
                }
            }
            co_return ok(data);
        },
        {Get});

    // Feed + search + filters, newest first, paginated.
    drogon::app().registerHandler(
        "/api/v1/listings",
        [](HttpRequestPtr req) -> Task<HttpResponsePtr> {
            const User u = co_await requireUser(req);
            const int page = intParam(req, "page", 1, 1, 1000);
            const int limit = intParam(req, "limit", 12, 1, 24);
            std::string q = req->getParameter("q");
            if (utf8Length(q) > 80) q = q.substr(0, 80);
            const std::string from = req->getParameter("from"), to = req->getParameter("to");
            if ((!from.empty() && !isDate(from)) || (!to.empty() && !isDate(to)))
                throw ApiError(k400BadRequest, "التاريخ مش صحيح");
            // mine=1 lists the current user's own listings in every status.
            const bool mine = req->getParameter("mine") == "1";

            auto rows = co_await sql(
                db(),
                std::string("select ") + kListingColumns + ", count(*) over() as total " + kListingJoins +
                    "where (($7 = '1' and l.finder_id = $8::uuid) or ($7 <> '1' and l.status in ('published', "
                    "'reserved'))) "
                    "and ($1 = '' or (l.title || ' ' || l.description) ilike '%' || $1 || '%') "
                    "and ($2 = '' or l.category = $2) and ($3 = '' or l.location = $3) "
                    "and (nullif($4, '') is null or l.found_at >= nullif($4, '')::date) "
                    "and (nullif($5, '') is null or l.found_at <= nullif($5, '')::date) "
                    "order by l.created_at desc limit " +
                    std::to_string(limit) + " offset $6::int",
                escapeLike(q), req->getParameter("category"), req->getParameter("location"), from, to,
                std::to_string((page - 1) * limit), std::string(mine ? "1" : "0"), u.id);

            Json::Value data;
            data["items"] = Json::arrayValue;
            for (const auto &r : rows) data["items"].append(listingJson(r, true));
            data["page"] = page;
            data["limit"] = limit;
            data["total"] = rows.empty() ? 0 : rows[0]["total"].as<int>();
            co_return ok(data);
        },
        {Get});

    // Details. Never includes claim evidence.
    drogon::app().registerHandler(
        "/api/v1/listings/{id}",
        [](HttpRequestPtr req, std::string id) -> Task<HttpResponsePtr> {
            const User u = co_await requireUser(req);
            requireUuid(id);
            auto rows = co_await sql(
                db(),
                std::string("select ") + kListingColumns + ", l.finder_id::text as finder, " +
                    "(select status::text from claims where listing_id = l.id and claimant_id = $2::uuid "
                    " order by created_at desc limit 1) as my_claim " +
                    kListingJoins + "where l.id = $1::uuid",
                id, u.id);
            if (rows.empty()) throw ApiError(k404NotFound, "الإعلان ده مش موجود");
            const auto &r = rows[0];
            const bool isOwner = r["finder"].as<std::string>() == u.id;
            const std::string status = r["status"].as<std::string>();
            const bool visible = status == "published" || status == "reserved" || status == "returned";
            if (!visible && !isOwner && !u.isStaff()) throw ApiError(k404NotFound, "الإعلان ده مش موجود");

            Json::Value data = listingJson(r, false);
            data["isOwner"] = isOwner;
            if (isOwner) data["imageKeys"] = parseJson(r["image_keys"].as<std::string>());  // for the edit form
            data["myClaimStatus"] = r["my_claim"].isNull() ? Json::Value() : Json::Value(r["my_claim"].as<std::string>());
            data["canClaim"] = !isOwner && status == "published" &&
                               (r["my_claim"].isNull() || r["my_claim"].as<std::string>() == "rejected" ||
                                r["my_claim"].as<std::string>() == "withdrawn");
            co_return ok(data);
        },
        {Get});

    // Create a draft listing.
    drogon::app().registerHandler(
        "/api/v1/listings",
        [](HttpRequestPtr req) -> Task<HttpResponsePtr> {
            const User u = co_await requireUser(req);
            const auto body = jsonBody(req);
            const std::string title = text(body, "title", 3, 80, "اسم الحاجة");
            const std::string description = text(body, "description", 0, 1000, "الوصف");
            const std::string category = text(body, "category", 1, 40, "التصنيف");
            const std::string location = text(body, "location", 1, 40, "المكان");
            const std::string foundAt = text(body, "foundAt", 1, 10, "تاريخ العثور");
            if (!isDate(foundAt)) throw ApiError(k400BadRequest, "تاريخ العثور مش صحيح");

            auto rows = co_await sql(
                db(),
                "insert into listings (finder_id, title, description, category, location, found_at) "
                "select $1::uuid, $2, $3, $4, $5, $6::date "
                "where $6::date between (now() at time zone 'Africa/Cairo')::date - 365 "
                "and (now() at time zone 'Africa/Cairo')::date returning id::text",
                u.id, title, description, category, location, foundAt);
            if (rows.empty()) throw ApiError(k400BadRequest, "تاريخ العثور لازم يكون خلال السنة اللي فاتت ومش في المستقبل");
            Json::Value data;
            data["id"] = rows[0]["id"].as<std::string>();
            co_return ok(data, "تم حفظ المسودة", k201Created);
        },
        {Post});

    // Edit own draft/published listing (fields and image list).
    drogon::app().registerHandler(
        "/api/v1/listings/{id}",
        [](HttpRequestPtr req, std::string id) -> Task<HttpResponsePtr> {
            const User u = co_await requireUser(req);
            const auto body = jsonBody(req);
            auto tx = co_await beginTx();
            const auto row = co_await ownedListing(tx, id, u, false);
            requireEditable(row["status"].as<std::string>());

            // Fields left out of the body keep their current value (empty string = unchanged).
            auto opt = [&](const char *key, size_t mn, size_t mx, const std::string &label) {
                return body.isMember(key) ? text(body, key, mn, mx, label) : std::string();
            };
            const std::string title = opt("title", 3, 80, "اسم الحاجة");
            const std::string description = body.isMember("description") ? text(body, "description", 0, 1000, "الوصف") : "";
            const std::string category = opt("category", 1, 40, "التصنيف");
            const std::string location = opt("location", 1, 40, "المكان");
            const std::string foundAt = opt("foundAt", 1, 10, "تاريخ العثور");
            if (!foundAt.empty() && !isDate(foundAt)) throw ApiError(k400BadRequest, "تاريخ العثور مش صحيح");
            const std::string keys = body.isMember("imageKeys") ? validatedImageKeys(body["imageKeys"], u.id, id) : "";

            co_await sql(tx,
                         "update listings set title = coalesce(nullif($2, ''), title), "
                         "description = case when $3 then $4 else description end, "
                         "category = coalesce(nullif($5, ''), category), location = coalesce(nullif($6, ''), location), "
                         "found_at = coalesce(nullif($7, '')::date, found_at), "
                         "image_keys = case when $8 = '' then image_keys "
                         "else array(select jsonb_array_elements_text($8::jsonb)) end where id = $1::uuid",
                         id, title, body.isMember("description"), description, category, location, foundAt, keys);
            co_return ok(Json::objectValue, "تم حفظ التعديلات");
        },
        {Patch});

    // Owner archives, staff removes. History (claims) is kept.
    drogon::app().registerHandler(
        "/api/v1/listings/{id}",
        [](HttpRequestPtr req, std::string id) -> Task<HttpResponsePtr> {
            const User u = co_await requireUser(req);
            auto tx = co_await beginTx();
            const auto row = co_await ownedListing(tx, id, u, true);
            const std::string status = row["status"].as<std::string>();
            const bool byOwner = row["finder_id"].as<std::string>() == u.id;
            if (byOwner && status != "draft" && status != "published")
                abortTx(tx, k409Conflict, "مينفعش تشيل الإعلان بعد ما وافقت على مطالبة");
            if (status == "removed" || status == "archived") abortTx(tx, k409Conflict, "الإعلان ده متشال بالفعل");

            co_await sql(tx, "update listings set status = $2::listing_status where id = $1::uuid", id,
                         std::string(byOwner ? "archived" : "removed"));
            co_await rejectPendingClaims(tx, id, "الإعلان اللي قدّمت عليه اتشال، فالمطالبة اتقفلت");
            if (!byOwner)
                co_await notify(tx, row["finder_id"].as<std::string>(), "listing_removed",
                                "إدارة لقيتها شالت إعلان من إعلاناتك لأنه مخالف للقواعد", id);
            co_return ok(Json::objectValue, byOwner ? "تم أرشفة الإعلان" : "تم حذف الإعلان");
        },
        {Delete});

    // Presigned upload URL for one image (browser uploads straight to the bucket).
    drogon::app().registerHandler(
        "/api/v1/listings/{id}/upload-url",
        [](HttpRequestPtr req, std::string id) -> Task<HttpResponsePtr> {
            const User u = co_await requireUser(req);
            const auto body = jsonBody(req);
            const std::string type = body["contentType"].asString();
            const long long size = body["size"].isNumeric() ? body["size"].asInt64() : 0;
            static const std::map<std::string, std::string> kTypes = {
                {"image/jpeg", "jpg"}, {"image/png", "png"}, {"image/webp", "webp"}};
            const auto ext = kTypes.find(type);
            if (ext == kTypes.end()) throw ApiError(k400BadRequest, "الصور المسموحة: JPG أو PNG أو WebP بس");
            if (size <= 0 || size > 5 * 1024 * 1024) throw ApiError(k400BadRequest, "حجم الصورة لازم يكون أقل من ٥ ميجا");

            const auto row = co_await ownedListing(db(), id, u, false);
            requireEditable(row["status"].as<std::string>());
            if (row["image_count"].as<int>() >= 4) throw ApiError(k409Conflict, "الإعلان فيه أربع صور بالفعل");

            const std::string key = u.id + "/" + id + "/" + newImageId() + "." + ext->second;
            Json::Value data;
            data["key"] = key;
            data["uploadUrl"] = uploadUrl(key, type, size);
            data["previewUrl"] = imageUrl(key);
            co_return ok(data);
        },
        {Post});

    // Publish a complete draft.
    drogon::app().registerHandler(
        "/api/v1/listings/{id}/publish",
        [](HttpRequestPtr req, std::string id) -> Task<HttpResponsePtr> {
            const User u = co_await requireUser(req);
            auto tx = co_await beginTx();
            const auto row = co_await ownedListing(tx, id, u, false);
            if (row["status"].as<std::string>() != "draft") abortTx(tx, k409Conflict, "الإعلان ده منشور بالفعل");
            if (row["image_count"].as<int>() < 1) abortTx(tx, k400BadRequest, "ضيف صورة واحدة على الأقل قبل النشر");
            co_await sql(tx, "update listings set status = 'published' where id = $1::uuid", id);
            co_return ok(Json::objectValue, "تم نشر الإعلان بنجاح");
        },
        {Post});
}

}  // namespace app
