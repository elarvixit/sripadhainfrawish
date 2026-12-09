-- 016: a payment is made of the stamp duty share and the GST invoice amount; the total (amount) is the two added.
-- Run once in the Supabase SQL Editor. Safe to run again.

alter table public.sripadhainfrawish_payments
  add column if not exists stamp_duty     numeric(14,2) check (stamp_duty is null or stamp_duty >= 0),
  add column if not exists invoice_amount numeric(14,2) check (invoice_amount is null or invoice_amount >= 0);

notify pgrst, 'reload schema';
