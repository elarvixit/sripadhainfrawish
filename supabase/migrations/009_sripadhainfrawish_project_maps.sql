-- Sripadha Infrawish — a map for each project, with survey numbers marked on it.
-- Investors see the map with their own survey number(s) highlighted.
-- Run once in the Supabase SQL Editor. Safe to re-run.

alter table public.sripadhainfrawish_projects
  add column if not exists map_path    text check (map_path is null or char_length(map_path) <= 200),
  add column if not exists map_regions jsonb not null default '[]'::jsonb;
