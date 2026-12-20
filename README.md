# لقيتها — Laqitha

A university-only lost & found web app. Students who **find** something on campus post it with photos;
the owner claims it by answering private verification questions; the finder approves, and both sides
confirm the handover. Only verified university emails (`ALLOWED_EMAIL_DOMAINS`) can use it.

The whole interface is Arabic (RTL) with a friendly Egyptian tone.

| Part | Stack | Folder |
| --- | --- | --- |
| Web | React, TypeScript, Vite, Tailwind, React Router, `@neon/auth` | `apps/web` |
| API | C++20, Drogon, CMake, jwt-cpp, GoogleTest | `apps/api` |
| Data | Neon Postgres, Neon Auth (Managed Better Auth), Neon Object Storage | `database` |

- How it fits together and where each rule is enforced: [docs/architecture.md](docs/architecture.md)
- Running locally, admin setup and deployment (Vercel + Render): [docs/setup.md](docs/setup.md)
- Rules for contributors and coding agents: [AGENTS.md](AGENTS.md)

## Screenshots
Taken from the running app with demo accounts and demo items, in [docs/screenshots](docs/screenshots):
sign in and sign up (01–02), home (03), browse and search (04–05), publish form (06), my listings (07),
incoming claims (08), notifications (09), item pages (10–11), claim form (12), my claims (13),
and the mobile layout (14–15).

## API (all under `/api/v1`, JSON `{success, message, data}`)
`GET /health` · `GET|PATCH /me` · `GET /meta` ·
`GET|POST /listings` · `GET|PATCH|DELETE /listings/{id}` · `POST /listings/{id}/upload-url` ·
`POST /listings/{id}/publish` · `POST /listings/{id}/claims` · `GET /claims/incoming` ·
`GET /claims/outgoing` · `POST /claims/{id}/decision` · `POST /claims/{id}/complete` ·
`GET /notifications` · `PATCH /notifications/{id}/read` · `POST /reports` ·
`GET /admin/reports` · `PATCH /admin/reports/{id}` · `GET /admin/listings` · `GET /admin/users` ·
`PATCH /admin/users/{id}` · `POST /admin/lookups/{kind}` · `PATCH /admin/lookups/{kind}/{slug}`
