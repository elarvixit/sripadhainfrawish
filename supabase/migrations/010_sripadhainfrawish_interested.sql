-- Sripadha Infrawish — "I'm Interested" quick enquiries (name + mobile) from the Ajna section
-- Run once in the Supabase SQL Editor (after 009). Safe to re-run.
--
-- Lets the enquiries table hold a third type, 'interested', next to 'investor' and 'landowner'.
-- No new table or columns: the quick form uses name, mobile, interest, location and message.

alter table public.sripadhainfrawish_enquiries
  drop constraint if exists sripadhainfrawish_enquiries_type_check;

alter table public.sripadhainfrawish_enquiries
  add constraint sripadhainfrawish_enquiries_type_check
  check (type in ('investor','landowner','interested'));

notify pgrst, 'reload schema';
