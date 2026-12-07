-- Sripadha Infrawish — phones that get a notification when a new enquiry or advance payment comes in.
-- Run once in the Supabase SQL Editor (after 012). Safe to re-run.
--
-- A row is added when the admin signs in inside the Android app and removed when they sign out
-- there. `token` is the address Google's notification service (Firebase Cloud Messaging) gave
-- that phone; it is not a password and cannot be used to sign in.
-- This table is reachable only by the website's server functions (service key).
-- RLS is on with no policies, exactly like the other tables.

create table if not exists public.sripadhainfrawish_push_devices (
  id           uuid primary key default gen_random_uuid(),
  env          text not null check (env in ('production','preview','development')),
  token        text not null check (char_length(token) between 20 and 4096),
  admin_email  text not null check (char_length(admin_email) <= 320),
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (env, token)
);

alter table public.sripadhainfrawish_push_devices enable row level security;

notify pgrst, 'reload schema';
