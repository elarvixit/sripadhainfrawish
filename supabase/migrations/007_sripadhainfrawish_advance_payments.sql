-- Sripadha Infrawish — "Paid advance? Submit details" form (/advance-payment)
-- Run once in the Supabase SQL Editor (after 006). Safe to re-run.
--
-- Same access model as the enquiries table: only the website's server functions touch it,
-- using the service_role key. RLS is on with no policies, so the public API cannot read it.
-- Contains Aadhaar and PAN numbers: keep it server-only.

create extension if not exists pgcrypto;

create table if not exists public.sripadhainfrawish_advance_payments (
  id             uuid        primary key default gen_random_uuid(),
  env            text        not null default 'production' check (env in ('production','preview','development')),
  project        text        not null default 'Ajna – Chikkaballapur' check (char_length(project) <= 120),
  -- personal details
  full_name      text        not null check (char_length(full_name)     between 1 and 200),
  relation       text        not null check (char_length(relation)      between 1 and 200),  -- S/o, W/o, D/o
  age            int         not null check (age between 18 and 120),
  aadhaar        text        not null check (aadhaar ~ '^[0-9]{12}$'),
  pan            text        not null check (pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  address        text        not null check (char_length(address)       between 1 and 600),
  mobile         text        not null check (mobile ~ '^[0-9]{10}$'),
  investor_type  text        not null check (investor_type in ('Existing Investor','New Investor')),
  referred_by    text        not null check (char_length(referred_by)   between 1 and 200),
  unit_size      text        not null check (unit_size in ('6860','10000','13720')),
  -- advance payment
  bank_account   text        not null check (char_length(bank_account)  between 1 and 300),  -- bank name + account holder
  txn_ref        text        not null check (char_length(txn_ref)       between 1 and 100),
  transfer_date  date        not null,
  amount         text        not null check (char_length(amount)        between 1 and 60),
  remarks        text                 check (remarks is null or char_length(remarks) <= 1000),
  screenshot_path text                check (screenshot_path is null or char_length(screenshot_path) <= 300),  -- in bucket sripadhainfrawish-documents
  -- bookkeeping
  consent        boolean     not null default false,
  sent_to_google boolean     not null default false,
  user_agent     text                 check (user_agent is null or char_length(user_agent) <= 300),
  created_at     timestamptz not null default now()
);

comment on table public.sripadhainfrawish_advance_payments is
  'Advance-payment details submitted at sripadhainfrawish.com/advance-payment. Contains Aadhaar/PAN; server-only access.';

create index if not exists sripadhainfrawish_advance_payments_env_created_idx
  on public.sripadhainfrawish_advance_payments (env, created_at desc);

-- for anyone who ran an earlier copy of this file before the screenshot column existed
alter table public.sripadhainfrawish_advance_payments
  add column if not exists screenshot_path text check (screenshot_path is null or char_length(screenshot_path) <= 300);

alter table public.sripadhainfrawish_advance_payments enable row level security;
revoke all on public.sripadhainfrawish_advance_payments from anon, authenticated;

notify pgrst, 'reload schema';
