-- 020: a fuller Investor Portal.
--   project information, stages and timeline, project updates with photos, total investment per project,
--   payments and documents tied to a project and type, investor queries, and "seen" notifications.
-- Run once in the Supabase SQL Editor. Safe to run again. Nothing existing is changed or removed.

-- 1) Project information and progress (written in Admin -> All projects -> Details & timeline)
alter table public.sripadhainfrawish_projects
  add column if not exists info                jsonb,
  add column if not exists info_updated_at     timestamptz,
  add column if not exists progress            jsonb,
  add column if not exists progress_updated_at timestamptz;

-- 2) Investors: the total investment agreed for each project { "<project id>": amount }, and when they last opened their notifications
alter table public.sripadhainfrawish_users
  add column if not exists investments     jsonb,
  add column if not exists notices_seen_at timestamptz;

-- 3) Payments: which project the payment is for
alter table public.sripadhainfrawish_payments
  add column if not exists project_id uuid references public.sripadhainfrawish_projects(id) on delete set null;

-- 4) Documents: Sale Deed, RTC, JDA, GPA, GST Invoice, ...
alter table public.sripadhainfrawish_documents
  add column if not exists doc_type text check (doc_type is null or char_length(doc_type) between 1 and 60);

-- 5) Project updates: news, milestones and delays, with site photos and a video link
create table if not exists public.sripadhainfrawish_project_updates (
  id          uuid        primary key default gen_random_uuid(),
  env         text        not null default 'production' check (env in ('production','preview','development')),
  project_id  uuid        not null references public.sripadhainfrawish_projects(id) on delete cascade,
  kind        text        not null default 'update' check (kind in ('update','milestone','delay')),
  title       text        not null check (char_length(title) between 1 and 200),
  body        text                 check (body is null or char_length(body) <= 4000),
  photos      jsonb       not null default '[]'::jsonb,      -- paths in the private storage bucket
  video_url   text                 check (video_url is null or char_length(video_url) <= 500),
  happened_on date        not null default current_date,
  created_at  timestamptz not null default now()
);
comment on table public.sripadhainfrawish_project_updates is
  'Project news the admin posts for the investors of a project. Server-only access.';
create index if not exists sripadhainfrawish_project_updates_idx
  on public.sripadhainfrawish_project_updates (project_id, created_at desc);
alter table public.sripadhainfrawish_project_updates enable row level security;   -- no policies: only the server key can read or write

-- 6) Investor support: queries raised from the portal, with the conversation
create table if not exists public.sripadhainfrawish_support_tickets (
  id          uuid        primary key default gen_random_uuid(),
  env         text        not null default 'production' check (env in ('production','preview','development')),
  user_id     uuid        not null references public.sripadhainfrawish_users(id) on delete cascade,
  project_id  uuid                 references public.sripadhainfrawish_projects(id) on delete set null,
  topic       text        not null default 'General' check (char_length(topic) between 1 and 60),
  subject     text        not null check (char_length(subject) between 1 and 200),
  status      text        not null default 'open' check (status in ('open','in_progress','resolved')),
  messages    jsonb       not null default '[]'::jsonb,      -- [{ "by": "investor" | "team", "text": "...", "at": "..." }]
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
comment on table public.sripadhainfrawish_support_tickets is
  'Queries investors raise in the portal, with the replies of the team. Server-only access.';
create index if not exists sripadhainfrawish_support_tickets_user_idx   on public.sripadhainfrawish_support_tickets (user_id, updated_at desc);
create index if not exists sripadhainfrawish_support_tickets_status_idx on public.sripadhainfrawish_support_tickets (env, status, updated_at desc);
alter table public.sripadhainfrawish_support_tickets enable row level security;   -- no policies: only the server key can read or write

notify pgrst, 'reload schema';
