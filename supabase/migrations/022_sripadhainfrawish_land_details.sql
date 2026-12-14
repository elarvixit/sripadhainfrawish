-- 022: Land registration date, JDA and sharing agreement.
--   Kept for each project, and (only where it is different) for one investor in one project.
--   An investor with 2 projects therefore has separate dates for each project.
-- Run once in the Supabase SQL Editor, after 020 and 021. Safe to run again. Nothing existing is changed or removed.

alter table public.sripadhainfrawish_projects      add column if not exists land jsonb;
alter table public.sripadhainfrawish_user_projects add column if not exists land jsonb;

comment on column public.sripadhainfrawish_projects.land is
  '{ "regDate": "YYYY-MM-DD", "jda": "yes"|"no", "jdaDate": "YYYY-MM-DD", "sharing": "yes"|"no", "sharingDate": "YYYY-MM-DD" }';
comment on column public.sripadhainfrawish_user_projects.land is
  'Same shape as the land column of the project. Only what is different for this investor; anything missing follows the project.';

notify pgrst, 'reload schema';
