-- لقيتها — initial schema.
-- Run with the DIRECT (non-pooled) connection string as the database owner.
-- Identity lives in neon_auth."user" (Neon Managed Better Auth). We only reference its UUID.

begin;

create extension if not exists pgcrypto;

-- Status enums -------------------------------------------------------------
create type user_role      as enum ('student', 'moderator', 'admin');
create type listing_status as enum ('draft', 'published', 'reserved', 'returned', 'archived', 'removed');
create type claim_status   as enum ('pending', 'approved', 'rejected', 'withdrawn', 'completed');
create type report_status  as enum ('open', 'resolved', 'dismissed');

-- Lookup tables (configurable per university) -------------------------------
create table categories (
  slug       text primary key check (slug ~ '^[a-z0-9-]{2,40}$'),
  name       text not null check (length(name) between 2 and 60),
  sort_order int  not null default 0,
  is_active  boolean not null default true
);

create table campus_locations (
  slug       text primary key check (slug ~ '^[a-z0-9-]{2,40}$'),
  name       text not null check (length(name) between 2 and 80),
  sort_order int  not null default 0,
  is_active  boolean not null default true
);

-- Profiles -------------------------------------------------------------------
create table profiles (
  user_id    uuid primary key,                -- = neon_auth."user".id
  full_name  text not null default '' check (length(full_name) <= 100),
  faculty    text not null default '' check (length(faculty) <= 100),
  role       user_role not null default 'student',
  is_active  boolean not null default true,   -- false = suspended
  created_at timestamptz not null default now()
);

-- Listings -------------------------------------------------------------------
create table listings (
  id          uuid primary key default gen_random_uuid(),
  finder_id   uuid not null references profiles(user_id),
  title       text not null check (length(title) between 3 and 80),
  description text not null default '' check (length(description) <= 1000),
  category    text not null references categories(slug),
  location    text not null references campus_locations(slug),
  found_at    date not null,
  image_keys  text[] not null default '{}' check (cardinality(image_keys) <= 4),
  status      listing_status not null default 'draft',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index listings_feed_idx   on listings (status, created_at desc);
create index listings_finder_idx on listings (finder_id, created_at desc);
create index listings_filter_idx on listings (category, location, found_at);
-- Arabic-friendly substring search on title/description.
create extension if not exists pg_trgm;
create index listings_search_idx on listings using gin ((title || ' ' || description) gin_trgm_ops);

-- Claims ---------------------------------------------------------------------
create table claims (
  id                 uuid primary key default gen_random_uuid(),
  listing_id         uuid not null references listings(id),   -- no cascade: history is kept
  claimant_id        uuid not null references profiles(user_id),
  evidence           text not null check (length(evidence) between 20 and 2000),
  status             claim_status not null default 'pending',
  finder_confirmed   boolean not null default false,
  claimant_confirmed boolean not null default false,
  reviewed_at        timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- Only one approved/completed claim per listing (enforced by the database).
create unique index claims_one_winner_idx on claims (listing_id) where status in ('approved', 'completed');
-- A student can have only one open claim on a listing.
create unique index claims_one_open_per_user_idx on claims (listing_id, claimant_id) where status in ('pending', 'approved');
create index claims_claimant_idx on claims (claimant_id, created_at desc);
create index claims_listing_idx  on claims (listing_id, created_at desc);

-- Notifications --------------------------------------------------------------
create table notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references profiles(user_id),
  type       text not null,
  message    text not null,
  listing_id uuid references listings(id),
  claim_id   uuid references claims(id),
  read_at    timestamptz,
  created_at timestamptz not null default now()
);

create index notifications_user_idx on notifications (user_id, created_at desc);

-- Reports --------------------------------------------------------------------
create table reports (
  id          uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references profiles(user_id),
  listing_id  uuid not null references listings(id),
  reason      text not null check (length(reason) between 5 and 500),
  status      report_status not null default 'open',
  created_at  timestamptz not null default now()
);

create index reports_status_idx on reports (status, created_at desc);
create unique index reports_one_open_per_user_idx on reports (listing_id, reporter_id) where status = 'open';

-- Keep updated_at fresh ------------------------------------------------------
create function touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

create trigger listings_touch before update on listings for each row execute function touch_updated_at();
create trigger claims_touch   before update on claims   for each row execute function touch_updated_at();

-- Row Level Security: the API connects as a role without BYPASSRLS. There is
-- no public Data API, so the only client is the C++ backend; RLS here is a
-- second line of defence that blocks every role except the app role and owner.
alter table profiles         enable row level security;
alter table listings         enable row level security;
alter table claims           enable row level security;
alter table notifications    enable row level security;
alter table reports          enable row level security;
alter table categories       enable row level security;
alter table campus_locations enable row level security;

commit;
