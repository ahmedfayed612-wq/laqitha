# Setup and deployment

## 1. Neon (one time)
Everything below already exists in the Neon project **laqitha** (`long-surf-78843465`, branch `production`).
To recreate it in another project:

1. Create a Neon project in an AWS region.
2. Enable **Neon Auth**. In Auth settings: Email & password on. Email verification is currently
   **off** (`REQUIRE_EMAIL_VERIFICATION=false`, `VITE_REQUIRE_EMAIL_VERIFICATION=false`) because the
   shared Neon sender doesn't reach university inboxes. After setting up custom SMTP, turn on
   "require email verification" (method: code) in Neon and set both flags to `true`. Add your production web origin to **trusted domains**
   (localhost is allowed by default).
3. Create a **private** Object Storage bucket `listing-images`, and a storage credential with read + write.
4. Create a Postgres role `laqitha_app` (no extra privileges).
5. Run the migrations as the owner with the **direct** connection string:
   ```bash
   psql "$DIRECT_URL" -f database/migrations/001_init.sql
   psql "$DIRECT_URL" -f database/migrations/002_app_role.sql
   psql "$DIRECT_URL" -f database/seed.sql
   ```
   No local `psql`? `docker run --rm -v "$PWD/database:/db" postgres:18-alpine psql "$DIRECT_URL" -f /db/migrations/001_init.sql`
6. **Replace the example campus locations** in `campus_locations` with the real ones (admin page → القوائم, or SQL).

## 2. Environment variables
Copy `.env.example`: the frontend part into `apps/web/.env`, the backend part into `apps/api/.env`.
Secrets (DB passwords, storage keys) go only in `apps/api/.env` or the host's env settings.

## 3. Run locally
```bash
# API (compiles, runs unit tests, then serves on :8080)
cd apps/api && docker build -t laqitha-api . && cd ../..
docker run --rm -p 8080:8080 --env-file apps/api/.env laqitha-api

# Web (http://localhost:5173)
cd apps/web && npm install && npm run dev
```
Check: `curl localhost:8080/api/v1/health` → `{"success":true,...}`.

## 4. Make someone an admin
Roles can't be changed from the app or the API role on purpose. As the database owner:
```sql
update profiles set role = 'admin'
where user_id = (select id from neon_auth."user" where email = 'someone@oust.edu.eg');
```
The person must have signed in once (that creates their profile). Use `moderator` for reviewers
who should handle reports and remove listings but not suspend accounts.

## 5. Deploy
### API → Render
1. New **Web Service** → connect the GitHub repo → **Root directory** `apps/api` → runtime **Docker**.
2. Add every backend variable from `.env.example` (real values) in the Render dashboard.
   Set `CORS_ALLOWED_ORIGINS` to the Vercel URL (comma-separate several) and `ENVIRONMENT=production`.
3. Health check path: `/api/v1/health`.

### Web → Vercel
1. New project → import the repo → **Root directory** `apps/web` (framework Vite, build `npm run build`, output `dist`).
2. Env: `VITE_API_BASE_URL=https://<render-service>.onrender.com/api/v1`, `VITE_NEON_AUTH_URL=...`,
   `VITE_ALLOWED_EMAIL_DOMAINS=oust.edu.eg`.
3. Add the Vercel URL to Neon Auth trusted domains, and to `CORS_ALLOWED_ORIGINS` on Render.

### Before real users
- Neon Auth sends mail from Neon's shared SMTP; configure **custom SMTP** for production.
- The bucket's default CORS allows any origin; restrict it to the web origin if you want.
