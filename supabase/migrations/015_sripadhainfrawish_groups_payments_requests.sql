-- 015: groups on advance payments, investor payments, and document download requests.
-- Run once in the Supabase SQL Editor. Safe to run again.

-- 1) Advance payments: the admin can put submissions into a named group.
alter table public.sripadhainfrawish_advance_payments
  add column if not exists group_name text check (group_name is null or char_length(group_name) between 1 and 80);

create index if not exists sripadhainfrawish_advance_payments_group_idx
  on public.sripadhainfrawish_advance_payments (env, group_name) where group_name is not null;

-- 2) Payments the admin records for an investor (one row per payment; an investor can have many).
create table if not exists public.sripadhainfrawish_payments (
  id            uuid        primary key default gen_random_uuid(),
  env           text        not null default 'production' check (env in ('production','preview','development')),
  user_id       uuid        not null references public.sripadhainfrawish_users(id) on delete cascade,
  survey_number text        not null check (char_length(survey_number) between 1 and 120),
  paid_on       date        not null,
  mode          text        not null check (mode in ('Cheque','DD','RTGS','NEFT')),
  amount        numeric(14,2)        check (amount is null or amount >= 0),
  reference     text                 check (reference is null or char_length(reference) <= 100),   -- cheque / DD / UTR number
  remarks       text                 check (remarks is null or char_length(remarks) <= 1000),
  created_at    timestamptz not null default now()
);

comment on table public.sripadhainfrawish_payments is
  'Payments recorded by the admin for an investor against a survey number. Server-only access.';

create index if not exists sripadhainfrawish_payments_user_idx   on public.sripadhainfrawish_payments (user_id, paid_on desc);
create index if not exists sripadhainfrawish_payments_survey_idx on public.sripadhainfrawish_payments (env, survey_number);

alter table public.sripadhainfrawish_payments enable row level security;   -- no policies: only the server key can read or write

-- 3) An investor asks to download one of their documents; the admin approves or rejects.
create table if not exists public.sripadhainfrawish_download_requests (
  id           uuid        primary key default gen_random_uuid(),
  env          text        not null default 'production' check (env in ('production','preview','development')),
  user_id      uuid        not null references public.sripadhainfrawish_users(id) on delete cascade,      -- who asked (the login)
  document_id  uuid        not null references public.sripadhainfrawish_documents(id) on delete cascade,
  status       text        not null default 'pending' check (status in ('pending','approved','rejected')),
  requested_at timestamptz not null default now(),
  decided_at   timestamptz,
  unique (user_id, document_id)
);

comment on table public.sripadhainfrawish_download_requests is
  'Investor requests to download a document; a download link is given only while status is approved. Server-only access.';

create index if not exists sripadhainfrawish_download_requests_status_idx
  on public.sripadhainfrawish_download_requests (env, status, requested_at desc);

alter table public.sripadhainfrawish_download_requests enable row level security;   -- no policies: only the server key can read or write

notify pgrst, 'reload schema';
