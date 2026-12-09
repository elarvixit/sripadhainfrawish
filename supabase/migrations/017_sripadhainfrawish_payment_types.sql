-- 017: three kinds of payment, as on the payment details sheet.
--   advance : payment date, paid by (Online / Bank transfer), total amount
--   cheque  : payment date, paid by (Cheque / DD / NEFT / RTGS), cheque / DD / UTR number (required), amount
--   gst     : date, stamp duty share, GST invoice number, GST invoice amount, total amount (= stamp duty + invoice)
-- Run once in the Supabase SQL Editor. Safe to run again. Also adds the 016 columns if 016 was not run.

alter table public.sripadhainfrawish_payments
  add column if not exists stamp_duty     numeric(14,2) check (stamp_duty is null or stamp_duty >= 0),
  add column if not exists invoice_amount numeric(14,2) check (invoice_amount is null or invoice_amount >= 0),
  add column if not exists kind           text check (kind is null or kind in ('advance','cheque','gst')),
  add column if not exists invoice_number text check (invoice_number is null or char_length(invoice_number) <= 60);

-- a GST entry has no "paid by"; advance payments are paid Online or by Bank transfer
alter table public.sripadhainfrawish_payments alter column mode drop not null;
alter table public.sripadhainfrawish_payments drop constraint if exists sripadhainfrawish_payments_mode_check;
alter table public.sripadhainfrawish_payments add constraint sripadhainfrawish_payments_mode_check
  check (mode is null or mode in ('Cheque','DD','RTGS','NEFT','Online','Bank transfer'));

notify pgrst, 'reload schema';
