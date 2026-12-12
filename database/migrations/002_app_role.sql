-- Least-privilege grants for the API role `laqitha_app`.
-- Create the role first (Neon Console > Roles, or the Neon API) — never as admin.
-- Then run this file as the database owner.

begin;

grant usage on schema public to laqitha_app;

-- Lookups: read for everyone, admins manage them through the API.
grant select, insert, update on categories, campus_locations to laqitha_app;

-- Profiles: the API can never change `role` (promotion is done by the owner in SQL).
grant select, insert on profiles to laqitha_app;
grant update (full_name, faculty, is_active) on profiles to laqitha_app;

-- No DELETE anywhere: removing a listing only changes its status, claim history stays.
grant select, insert, update on listings, claims, reports to laqitha_app;
grant select, insert, update on notifications to laqitha_app;

-- Read email + verified flag from Neon Auth (the trusted identity source).
grant usage on schema neon_auth to laqitha_app;
grant select (id, email, "emailVerified", name) on neon_auth."user" to laqitha_app;

-- RLS policies: only the API role (and the owner, who bypasses as table owner) can touch rows.
create policy app_all on profiles         to laqitha_app using (true) with check (true);
create policy app_all on listings         to laqitha_app using (true) with check (true);
create policy app_all on claims           to laqitha_app using (true) with check (true);
create policy app_all on notifications    to laqitha_app using (true) with check (true);
create policy app_all on reports          to laqitha_app using (true) with check (true);
create policy app_all on categories       to laqitha_app using (true) with check (true);
create policy app_all on campus_locations to laqitha_app using (true) with check (true);

commit;
