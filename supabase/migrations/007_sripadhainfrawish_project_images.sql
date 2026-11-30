-- Sripadha Infrawish — a photo for each project (shown on the admin's project cards)
-- Run once in the Supabase SQL Editor. Safe to re-run.
-- The photo itself is stored in the existing private bucket, under <env>/projects/.

alter table public.sripadhainfrawish_projects
  add column if not exists image_path text check (image_path is null or char_length(image_path) <= 200);
