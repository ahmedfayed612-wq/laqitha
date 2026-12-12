// Ownership claims: submit, review (approve/reject), and two-sided handover confirmation.
#include "app.hpp"

namespace app {

namespace {
// The other party's university email is shared only once a claim is approved,
// so the two students can arrange the handover without in-app messaging.
Json::Value claimJson(const drogon::orm::Row &r, bool includeEvidence) {
    Json::Value j;
    j["id"] = r["id"].as<std::string>();
    j["status"] = r["status"].as<std::string>();
    j["listingId"] = r["listing_id"].as<std::string>();
    j["listingTitle"] = r["title"].as<std::string>();
    j["listingStatus"] = r["listing_status"].as<std::string>();
    j["images"] = imageUrls(r["image_keys"].as<std::string>(), true);
    j["otherName"] = r["other_name"].as<std::string>();
    j["finderConfirmed"] = r["finder_confirmed"].as<bool>();
    j["claimantConfirmed"] = r["claimant_confirmed"].as<bool>();
    j["createdAt"] = r["created_at"].as<std::string>();
    const std::string status = j["status"].asString();
    if (status == "approved" || status == "completed") j["otherEmail"] = r["other_email"].as<std::string>();
    if (includeEvidence) j["evidence"] = r["evidence"].as<std::string>();
    return j;
}

// Shared SELECT for claim lists; $1 = current user, "other" is the opposite party.
std::string claimListSql(bool incoming) {
    const std::string other = incoming ? "c.claimant_id" : "l.finder_id";
    return "select c.id::text, c.status::text as status, c.listing_id::text, l.title, l.status::text as listing_status, "
           "array_to_json(l.image_keys)::text as image_keys, c.evidence, c.finder_confirmed, c.claimant_confirmed, "
           "c.created_at::text, coalesce(nullif(p.full_name, ''), 'طالب') as other_name, coalesce(u.email, '') as "
           "other_email from claims c join listings l on l.id = c.listing_id "
           "join profiles p on p.user_id = " + other + " left join neon_auth.\"user\" u on u.id = " + other + " where " +
           (incoming ? "l.finder_id" : "c.claimant_id") + " = $1::uuid order by c.created_at desc limit 100";
}

// Loads and locks a claim together with its listing.
Task<drogon::orm::Row> lockedClaim(const std::shared_ptr<drogon::orm::Transaction> &tx, const std::string &id) {
    requireUuid(id);
    auto rows = co_await sql(tx,
                             "select c.id::text, c.status::text as status, c.claimant_id::text, c.listing_id::text, "
                             "c.finder_confirmed, c.claimant_confirmed, l.finder_id::text, l.title, "
                             "l.status::text as listing_status from claims c join listings l on l.id = c.listing_id "
                             "where c.id = $1::uuid for update of c, l",
                             id);
    if (rows.empty()) abortTx(tx, drogon::k404NotFound, "المطالبة دي مش موجودة");
    co_return rows[0];
}
}  // namespace

void registerClaimRoutes() {
    using namespace drogon;

    // Submit a claim with private evidence.
    drogon::app().registerHandler(
        "/api/v1/listings/{id}/claims",
        [](HttpRequestPtr req, std::string listingId) -> Task<HttpResponsePtr> {
            const User u = co_await requireUser(req);
            requireUuid(listingId);
            const auto body = jsonBody(req);
            const std::string evidence = text(body, "evidence", 20, 2000, "إثبات الملكية");

            auto tx = co_await beginTx();
            auto rows = co_await sql(tx,
                                     "select finder_id::text, status::text as status, title from listings "
                                     "where id = $1::uuid for update",
                                     listingId);
            if (rows.empty()) abortTx(tx, k404NotFound, "الإعلان ده مش موجود");
            const auto &l = rows[0];
            if (l["finder_id"].as<std::string>() == u.id) abortTx(tx, k400BadRequest, "مينفعش تطالب بحاجة إنت اللي لقيتها");
            if (l["status"].as<std::string>() != "published")
                abortTx(tx, k409Conflict, "الحاجة دي مش متاحة للمطالبة دلوقتي");

            auto inserted = co_await sql(tx,
                                         "insert into claims (listing_id, claimant_id, evidence) "
                                         "values ($1::uuid, $2::uuid, $3) returning id::text",
                                         listingId, u.id, evidence);
            const std::string claimId = inserted[0]["id"].as<std::string>();
            co_await notify(tx, l["finder_id"].as<std::string>(), "claim_received",
                            "في حد قدّم مطالبة على «" + l["title"].as<std::string>() + "». راجع الإثبات وقرّر.",
                            listingId, claimId);
            Json::Value data;
            data["id"] = claimId;
            co_return ok(data, "تم إرسال مطالبتك، هنبلغك أول ما صاحب الإعلان يرد", k201Created);
        },
        {Post});

    drogon::app().registerHandler(
        "/api/v1/claims/incoming",
        [](HttpRequestPtr req) -> Task<HttpResponsePtr> {
            const User u = co_await requireUser(req);
            auto rows = co_await sql(db(), claimListSql(true), u.id);
            Json::Value data(Json::arrayValue);
            for (const auto &r : rows) data.append(claimJson(r, true));  // the finder reviews evidence
            co_return ok(data);
        },
        {Get});

    drogon::app().registerHandler(
        "/api/v1/claims/outgoing",
        [](HttpRequestPtr req) -> Task<HttpResponsePtr> {
            const User u = co_await requireUser(req);
            auto rows = co_await sql(db(), claimListSql(false), u.id);
            Json::Value data(Json::arrayValue);
            for (const auto &r : rows) data.append(claimJson(r, true));  // claimants see their own evidence
            co_return ok(data);
        },
        {Get});

    // Finder (or moderator) approves or rejects a pending claim.
    drogon::app().registerHandler(
        "/api/v1/claims/{id}/decision",
        [](HttpRequestPtr req, std::string id) -> Task<HttpResponsePtr> {
            const User u = co_await requireUser(req);
            const std::string decision = jsonBody(req)["decision"].asString();
            if (decision != "approve" && decision != "reject") throw ApiError(k400BadRequest, "القرار لازم يكون قبول أو رفض");

            auto tx = co_await beginTx();
            const auto c = co_await lockedClaim(tx, id);
            const std::string listingId = c["listing_id"].as<std::string>();
            const std::string claimant = c["claimant_id"].as<std::string>();
            const std::string finder = c["finder_id"].as<std::string>();
            const std::string title = c["title"].as<std::string>();
            if (finder != u.id && !u.isStaff()) abortTx(tx, k403Forbidden, "مش مسموحلك تراجع المطالبة دي");
            if (c["status"].as<std::string>() != "pending") abortTx(tx, k409Conflict, "المطالبة دي اتراجعت قبل كده");

            if (decision == "reject") {
                co_await sql(tx, "update claims set status = 'rejected', reviewed_at = now() where id = $1::uuid", id);
                co_await notify(tx, claimant, "claim_rejected",
                                "للأسف مطالبتك على «" + title + "» اترفضت. لو متأكد إنها حاجتك قدّم إثبات أوضح.",
                                listingId, id);
                co_return ok(Json::objectValue, "تم رفض المطالبة");
            }

            if (c["listing_status"].as<std::string>() != "published")
                abortTx(tx, k409Conflict, "الإعلان ده محجوز لمطالبة تانية بالفعل");
            // The partial unique index also guarantees only one approved claim per listing.
            co_await sql(tx, "update claims set status = 'approved', reviewed_at = now() where id = $1::uuid", id);
            co_await sql(tx, "update listings set status = 'reserved' where id = $1::uuid", listingId);
            auto others = co_await sql(tx,
                                       "update claims set status = 'rejected', reviewed_at = now() "
                                       "where listing_id = $1::uuid and status = 'pending' returning id::text, "
                                       "claimant_id::text",
                                       listingId);
            for (const auto &o : others)
                co_await notify(tx, o["claimant_id"].as<std::string>(), "claim_rejected",
                                "صاحب «" + title + "» اختار مطالبة تانية، فمطالبتك اتقفلت.", listingId,
                                o["id"].as<std::string>());
            co_await notify(tx, claimant, "claim_approved",
                            "مبروك! مطالبتك على «" + title + "» اتقبلت. هتلاقي إيميل صاحب الإعلان في مطالباتك عشان تتفقوا على الاستلام.",
                            listingId, id);
            co_await notify(tx, finder, "claim_approved",
                            "وافقت على مطالبة «" + title + "». اتفق مع صاحبها على مكان آمن جوه الجامعة للتسليم.",
                            listingId, id);
            co_return ok(Json::objectValue, "تم قبول المطالبة وحجز الإعلان");
        },
        {Post});

    // Each side confirms the handover; when both have, the item is returned.
    drogon::app().registerHandler(
        "/api/v1/claims/{id}/complete",
        [](HttpRequestPtr req, std::string id) -> Task<HttpResponsePtr> {
            const User u = co_await requireUser(req);
            auto tx = co_await beginTx();
            const auto c = co_await lockedClaim(tx, id);
            const std::string finder = c["finder_id"].as<std::string>();
            const std::string claimant = c["claimant_id"].as<std::string>();
            const bool isFinder = finder == u.id, isClaimant = claimant == u.id;
            if (!isFinder && !isClaimant) abortTx(tx, k403Forbidden, "مش مسموحلك تأكد التسليم ده");
            if (c["status"].as<std::string>() != "approved") abortTx(tx, k409Conflict, "التسليم متاح بعد قبول المطالبة بس");

            const bool finderDone = isFinder || c["finder_confirmed"].as<bool>();
            const bool claimantDone = isClaimant || c["claimant_confirmed"].as<bool>();
            const std::string title = c["title"].as<std::string>();
            const std::string listingId = c["listing_id"].as<std::string>();

            if (finderDone && claimantDone) {
                co_await sql(tx,
                             "update claims set finder_confirmed = true, claimant_confirmed = true, "
                             "status = 'completed' where id = $1::uuid",
                             id);
                co_await sql(tx, "update listings set status = 'returned' where id = $1::uuid", listingId);
                for (const auto &who : {finder, claimant})
                    co_await notify(tx, who, "handover_completed", "تم تسليم «" + title + "» لصاحبها. شكرًا إنك جزء من لقيتها!",
                                    listingId, id);
                co_return ok(Json::objectValue, "تم تأكيد التسليم، الحاجة رجعت لصاحبها");
            }

            co_await sql(tx, "update claims set finder_confirmed = $2, claimant_confirmed = $3 where id = $1::uuid", id,
                         finderDone, claimantDone);
            co_await notify(tx, isFinder ? claimant : finder, "handover_pending",
                            "الطرف التاني أكّد تسليم «" + title + "». أكّد إنت كمان من مطالباتك.", listingId, id);
            co_return ok(Json::objectValue, "تم تسجيل تأكيدك، مستنيين الطرف التاني");
        },
        {Post});
}

}  // namespace app
