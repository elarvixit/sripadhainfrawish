-- Sripadha Infrawish — investor details that come from the Excel sheet
-- (Investor ID, Aadhaar, PAN, total area, co-investors), and investors without a mobile number.
-- Run once in the Supabase SQL Editor. Safe to re-run.
--
-- Aadhaar and PAN are sensitive: this table is reachable only by the website's server functions
-- (service key). RLS is on with no policies, exactly as before.

alter table public.sripadhainfrawish_users
  add column if not exists investor_code text check (investor_code is null or char_length(investor_code) <= 40),
  add column if not exists aadhaar       text check (aadhaar       is null or aadhaar ~ '^[0-9]{1,16}$'),
  add column if not exists pan           text check (pan           is null or char_length(pan) <= 10),
  add column if not exists total_area    text check (total_area    is null or char_length(total_area) <= 60),
  add column if not exists co_investors  jsonb not null default '[]'::jsonb;

-- one Investor ID per investor (per environment)
create unique index if not exists sripadhainfrawish_users_investor_code_unique
  on public.sripadhainfrawish_users (env, investor_code) where investor_code is not null;

-- an imported investor may have no mobile number yet: they are kept as a record and cannot sign in
alter table public.sripadhainfrawish_users alter column mobile drop not null;
