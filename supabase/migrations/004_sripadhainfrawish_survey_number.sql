-- Sripadha Infrawish — survey number(s) on investor accounts
-- Run once in the Supabase SQL Editor (after 003). Safe to re-run.
-- Free text so one investor can hold several numbers, e.g. "Sy. No. 45/2, 46/1A".

alter table public.sripadhainfrawish_users
  add column if not exists survey_number text
  check (survey_number is null or char_length(survey_number) <= 300);

notify pgrst, 'reload schema';
