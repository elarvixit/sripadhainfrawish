-- Sripadha Infrawish — website backend (enquiry forms + /admin login)
-- Run once in the Supabase SQL Editor of project ikqlzopfhddygqekgsnu. Safe to re-run.
--
-- Access model: only the website's server functions read or write these tables, using the
-- service_role key (kept in Vercel as SUPABASE_SERVICE_ROLE_KEY). Row Level Security is on
-- with no policies, and anon/authenticated have no grants, so the public API cannot read them.
--
-- `env` separates live data ('production') from preview-link test data ('preview').

create extension if not exists pgcrypto;

-- ─── enquiries from the website forms ──────────────────────────────────────────
create table if not exists public.sripadhainfrawish_enquiries (
  id           uuid        primary key default gen_random_uuid(),
  env          text        not null default 'production' check (env in ('production','preview','development')),
  type         text        not null check (type in ('investor','landowner')),
  name         text        not null check (char_length(name)    between 1 and 200),
  mobile       text        not null check (char_length(mobile)  between 1 and 200),
  email        text                 check (email      is null or char_length(email)      <= 200),
  city         text                 check (city       is null or char_length(city)       <= 200),
  interest     text                 check (interest   is null or char_length(interest)   <= 200),
  "range"      text                 check ("range"    is null or char_length("range")    <= 200),
  location     text                 check (location   is null or char_length(location)   <= 200),
  size         text                 check (size       is null or char_length(size)       <= 200),
  ownership    text                 check (ownership  is null or char_length(ownership)  <= 200),
  discussion   text                 check (discussion is null or char_length(discussion) <= 200),
  message      text                 check (message    is null or char_length(message)    <= 2000),
  consent      boolean     not null default false,
  page         text                 check (page       is null or char_length(page)       <= 300),
  user_agent   text                 check (user_agent is null or char_length(user_agent) <= 300),
  created_at   timestamptz not null default now()
);

comment on table public.sripadhainfrawish_enquiries is
  'Investor and landowner enquiries from sripadhainfrawish.com. Contains personal data; server-only access.';

create index if not exists sripadhainfrawish_enquiries_env_created_idx
  on public.sripadhainfrawish_enquiries (env, created_at desc);

-- ─── admin password (one row per environment) ──────────────────────────────────
-- Empty until the admin signs in with ADMIN_DEFAULT_PASSWORD and sets their own password.
create table if not exists public.sripadhainfrawish_admin_credentials (
  env          text        primary key check (env in ('production','preview','development')),
  algo         text        not null default 'scrypt',
  salt         text        not null,
  hash         text        not null,
  updated_at   timestamptz not null default now()
);

comment on table public.sripadhainfrawish_admin_credentials is
  'scrypt hash of the /admin password per environment. Server-only access.';

-- ─── lock down: server (service_role) only ─────────────────────────────────────
alter table public.sripadhainfrawish_enquiries        enable row level security;
alter table public.sripadhainfrawish_admin_credentials enable row level security;

revoke all on public.sripadhainfrawish_enquiries         from anon, authenticated;
revoke all on public.sripadhainfrawish_admin_credentials from anon, authenticated;

grant select, insert, update, delete on public.sripadhainfrawish_enquiries         to service_role;
grant select, insert, update, delete on public.sripadhainfrawish_admin_credentials to service_role;

-- make the new tables visible to the API straight away
notify pgrst, 'reload schema';
