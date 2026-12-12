# AGENTS.md — لقيتها

University lost & found (FOUND items only). Read `docs/architecture.md` first.

## Stack (fixed — do not replace)
- `apps/web`: React + TypeScript + Vite + Tailwind v4 + React Router + native fetch. Auth: `@neon/auth`.
- `apps/api`: C++20 + Drogon (built-in async PostgreSQL client) + CMake + jwt-cpp + GoogleTest.
- Neon: Postgres, Managed Better Auth (Neon Auth), Object Storage (private bucket, presigned URLs).
- Deploy: Vercel (web), Render + Docker (api). No Supabase.

## Rules
1. 100% Arabic RTL UI (`<html lang="ar" dir="rtl">`), friendly Egyptian tone. No English visible strings
   (code, DB names, endpoints, docs stay English). Use logical classes (`ms-`, `pe-`, `start-`, `end-`).
2. All business rules live in C++ (`apps/api/src`). The frontend only calls `lib/api.ts`.
3. Never trust user ids/roles from the client: identity = verified JWT `sub`; email + verified flag come
   from `neon_auth."user"`; roles come from `profiles.role` (not editable by the API role at all).
4. Parameterized SQL only. Use transactions (`beginTx` / `abortTx`) for multi-row state changes.
5. Secrets only in `apps/api/.env` / host env vars. Never in `VITE_*`. Never commit `.env`.
6. Dates/numbers: `ar-EG`, `Africa/Cairo`.
7. Keep it small: no new layers, ORMs, state libraries or UI kits without a clear need.
8. Don't invent the university domain or campus locations (seed locations are placeholders).

## Commands
- Web: `cd apps/web && npm install && npm run dev` (build: `npm run build`).
- API (Docker, compiles + runs unit tests): `cd apps/api && docker build -t laqitha-api .`
- API run: `docker run --rm -p 8080:8080 --env-file apps/api/.env laqitha-api`
- Migrations: `psql "$DIRECT_URL" -f database/migrations/001_init.sql` then `002_app_role.sql`, `database/seed.sql`.
