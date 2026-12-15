-- 025: The Google Maps location of a project, pasted by the team in admin.
--   The investor's "Around your project" map is drawn from this point, with the nearest hospitals, schools, colleges, shopping malls and projects.
-- Run once in the Supabase SQL Editor. Safe to run again. Nothing existing is changed or removed.

alter table public.sripadhainfrawish_projects add column if not exists place jsonb;

comment on column public.sripadhainfrawish_projects.place is
  '{ "url": "the link as it was pasted", "ll": [latitude, longitude] }';

notify pgrst, 'reload schema';
