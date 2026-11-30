-- Sripadha Infrawish — investor portal: projects, investor accounts, project tags, documents
-- Run once in the Supabase SQL Editor (after 002). Safe to re-run.
--
-- Same access model as 002: only the website's server functions (service key) touch these
-- tables and the storage bucket. RLS is on with no policies; anon/authenticated get nothing.
-- `env` keeps preview-link test data apart from the live site ('production').

-- ─── projects ──────────────────────────────────────────────────────────────────
create table if not exists public.sripadhainfrawish_projects (
  id           uuid        primary key default gen_random_uuid(),
  env          text        not null default 'production' check (env in ('production','preview','development')),
  name         text        not null check (char_length(name) between 1 and 150),
  location     text                 check (location    is null or char_length(location)    <= 200),
  status       text        not null default 'upcoming' check (status in ('upcoming','ongoing','completed')),
  description  text                 check (description is null or char_length(description) <= 2000),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists sripadhainfrawish_projects_env_idx on public.sripadhainfrawish_projects (env, created_at desc);

-- ─── investor accounts (sign in with mobile number + password) ─────────────────
-- password_hash is null until the investor replaces the default password on first sign-in.
create table if not exists public.sripadhainfrawish_users (
  id             uuid        primary key default gen_random_uuid(),
  env            text        not null default 'production' check (env in ('production','preview','development')),
  name           text        not null check (char_length(name) between 1 and 150),
  mobile         text        not null check (mobile ~ '^[0-9]{6,15}$'),   -- digits only, e.g. 9876543210
  email          text                 check (email is null or char_length(email) <= 200),
  notes          text                 check (notes is null or char_length(notes) <= 1000),
  active         boolean     not null default true,
  password_salt  text,
  password_hash  text,
  password_set_at timestamptz,
  last_login_at  timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint sripadhainfrawish_users_mobile_unique unique (env, mobile)
);

-- ─── which projects each investor is tagged to ─────────────────────────────────
create table if not exists public.sripadhainfrawish_user_projects (
  user_id     uuid        not null references public.sripadhainfrawish_users(id)    on delete cascade,
  project_id  uuid        not null references public.sripadhainfrawish_projects(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (user_id, project_id)
);
create index if not exists sripadhainfrawish_user_projects_project_idx on public.sripadhainfrawish_user_projects (project_id);

-- ─── documents uploaded by the admin for one investor ──────────────────────────
create table if not exists public.sripadhainfrawish_documents (
  id            uuid        primary key default gen_random_uuid(),
  env           text        not null default 'production' check (env in ('production','preview','development')),
  user_id       uuid        not null references public.sripadhainfrawish_users(id)    on delete cascade,
  project_id    uuid                 references public.sripadhainfrawish_projects(id) on delete set null,
  title         text        not null check (char_length(title) between 1 and 200),
  file_path     text        not null unique,     -- path inside the storage bucket
  file_name     text        not null,
  content_type  text,
  size_bytes    bigint,
  uploaded_at   timestamptz not null default now()
);
create index if not exists sripadhainfrawish_documents_user_idx on public.sripadhainfrawish_documents (user_id, uploaded_at desc);

-- ─── lock down: server (service key) only ──────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['sripadhainfrawish_projects','sripadhainfrawish_users','sripadhainfrawish_user_projects','sripadhainfrawish_documents']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;

-- ─── private file bucket (25 MB per file; PDFs, images, Office documents) ───────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('sripadhainfrawish-documents', 'sripadhainfrawish-documents', false, 26214400, array[
  'application/pdf','image/jpeg','image/png','image/webp',
  'application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- make the new tables visible to the API straight away
notify pgrst, 'reload schema';
