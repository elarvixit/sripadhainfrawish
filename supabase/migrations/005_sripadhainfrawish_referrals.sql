-- Sripadha Infrawish — "Referred By" details on website enquiries
-- Run once in the Supabase SQL Editor (after 004). Safe to re-run.

alter table public.sripadhainfrawish_enquiries
  add column if not exists referred_by     text check (referred_by     is null or char_length(referred_by)     <= 40),
  add column if not exists referrer_name   text check (referrer_name   is null or char_length(referrer_name)   <= 200),
  add column if not exists referrer_mobile text check (referrer_mobile is null or char_length(referrer_mobile) <= 20),
  add column if not exists heard_from      text check (heard_from      is null or char_length(heard_from)      <= 200);

notify pgrst, 'reload schema';
