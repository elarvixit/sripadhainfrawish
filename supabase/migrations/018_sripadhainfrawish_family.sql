-- 018: family details the investor fills in after their first sign-in.
--   family = { "dob": "1980-05-14", "married": true, "spouse": { "name": "...", "dob": "..." },
--              "children": [ { "name": "...", "dob": "..." } ], "savedAt": "2026-12-11T10:00:00Z" }
-- Until this is run the portal simply does not ask for these details.
-- Run once in the Supabase SQL Editor. Safe to run again.

alter table public.sripadhainfrawish_users
  add column if not exists family jsonb;
