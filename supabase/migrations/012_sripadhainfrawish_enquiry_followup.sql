-- Sripadha Infrawish — follow-up status and note on each enquiry (Admin → Enquiries)
-- Run once in the Supabase SQL Editor (after 011). Safe to re-run.
--
-- Every enquiry gets a follow-up status (New → Called → Site visit → Converted, or Not interested)
-- and one free-text note, with who wrote it and when. Existing enquiries start as "New".

alter table public.sripadhainfrawish_enquiries
  add column if not exists follow_up_status  text not null default 'new',
  add column if not exists follow_up_note    text,
  add column if not exists follow_up_note_by text,
  add column if not exists follow_up_note_at timestamptz,
  add column if not exists follow_up_at      timestamptz;

alter table public.sripadhainfrawish_enquiries
  drop constraint if exists sripadhainfrawish_enquiries_follow_up_status_check;

alter table public.sripadhainfrawish_enquiries
  add constraint sripadhainfrawish_enquiries_follow_up_status_check
  check (follow_up_status in ('new','called','site_visit','converted','not_interested'));

notify pgrst, 'reload schema';
