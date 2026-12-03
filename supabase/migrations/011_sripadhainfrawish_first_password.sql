-- Sripadha Infrawish — keep an investor's first (temporary) password, locked, so the admin can send
-- the login details on WhatsApp from the Investors page.
-- Run once in the Supabase SQL Editor (after 010). Safe to re-run.
--
-- The value is encrypted by the website's server before it is saved (it is never plain text here),
-- and it is wiped as soon as the investor sets their own password. This table is reachable only by
-- the website's server functions (service key). RLS is on with no policies, exactly as before.

alter table public.sripadhainfrawish_users
  add column if not exists temp_password_enc text check (temp_password_enc is null or char_length(temp_password_enc) <= 600);
