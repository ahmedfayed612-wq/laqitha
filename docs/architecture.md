# Architecture

لقيتها is a small three-part system:

```
Browser (React, Arabic RTL)
   │  1. sign up / sign in / email code      ┌──────────────────────────────┐
   ├────────────────────────────────────────▶│ Neon Auth (Managed Better Auth)│
   │  ◀── session + JWT (EdDSA, 15 min) ─────└──────────────────────────────┘
   │
   │  2. REST + "Authorization: Bearer <JWT>"  ┌──────────────────────────┐   SQL (pooled, laqitha_app)
   ├──────────────────────────────────────────▶│ C++ Drogon API (Render)  │──────────────▶ Neon Postgres
   │                                           └──────────────────────────┘
   │  3. PUT/GET image with presigned URL (issued by the API)
   └────────────────────────────────────────────────────────────────────────▶ Neon Object Storage (private)
```

## Request flow (API)
1. `main.cpp` handles CORS, JSON errors (`ApiError` → `{success:false, message}`) and registers routes.
2. Every protected handler calls `requireUser(req)` (`auth.cpp`):
   - verifies the JWT signature with the Neon Auth JWKS (Ed25519, cached, refreshed on unknown `kid`),
     the issuer and expiry;
   - loads `email` + `emailVerified` from `neon_auth."user"` (the trusted source, not the token);
   - rejects unverified emails, domains not in `ALLOWED_EMAIL_DOMAINS`, and suspended profiles;
   - creates the `profiles` row on first visit (role `student`).
3. Handlers run parameterized, asynchronous queries through `sql(...)` (C++20 coroutines on Drogon's
   PostgreSQL client). Multi-step changes use a transaction with `SELECT … FOR UPDATE`.

## Files
| File | What it does |
| --- | --- |
| `apps/api/include/app.hpp` | Shared declarations (config, errors, helpers, routes). |
| `apps/api/src/main.cpp` | Startup, CORS, error handler, `/health`. |
| `apps/api/src/db.cpp` | Env config, DB client, JSON responses, validation helpers. |
| `apps/api/src/auth.cpp` | JWT/JWKS verification, eligibility, `/me`. |
| `apps/api/src/storage.cpp` | S3 SigV4 presigned URLs (OpenSSL SHA-256/HMAC; tested against the AWS vector). |
| `apps/api/src/listings.cpp` | Feed/search, details, drafts, uploads, publish, archive/remove, `/meta`. |
| `apps/api/src/claims.cpp` | Claims, approve/reject, two-sided handover. |
| `apps/api/src/notifications.cpp` | Notifications, reports, admin endpoints. |
| `apps/web/src/lib/api.ts` | The only fetch wrapper (token, JSON, errors, uploads). |
| `apps/web/src/lib/auth.ts` | Neon Auth client, JWT cache, Arabic auth errors. |
| `apps/web/src/App.tsx` | Routes, session state, route guards. |

## Business rules and where they are enforced
| Rule | C++ | Database |
| --- | --- | --- |
| Only verified university students | `requireUser` | — |
| Can't claim own listing | `claims.cpp` submit | — |
| Edit only own listing | `ownedListing()` | — |
| Evidence is private | never selected by listing endpoints; only finder/claimant lists | — |
| Only finder (or staff) reviews | `decision` handler | — |
| One approved claim per listing | status checks under `FOR UPDATE` | partial unique index `claims_one_winner_idx` |
| Approval reserves listing, both confirm handover | transactions in `claims.cpp` | — |
| Returned items can't be claimed | only `published` listings accept claims | — |
| Removing keeps claim history | status change only | no `DELETE` grant, FKs without cascade |
| Users can't change roles | no endpoint writes `role` | column-level grant excludes `profiles.role` |

## Handover coordination
No in-app chat in the MVP. After approval, each side sees the other's university email on the claim
card (only for the approved claim) and is asked to meet in a public place on campus. Both press
"confirm" → claim `completed`, listing `returned`.

## Notifications
Stored in `notifications`; the web app polls `GET /notifications` every 30 s while the tab is visible.

## Database security
- API connects as `laqitha_app` (no `BYPASSRLS`, no `DELETE`, no `UPDATE` on `profiles.role`).
- RLS is enabled on every table with policies only for `laqitha_app`; no public Data API is enabled.
- Migrations run as the owner over the direct connection.
