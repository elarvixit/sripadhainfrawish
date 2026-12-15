-- 023: News for everyone, for the investors of chosen projects, or for chosen investors only.
-- Run once in the Supabase SQL Editor, after 021. Safe to run again. Nothing existing is changed or removed.

alter table public.sripadhainfrawish_news add column if not exists audience jsonb;

comment on column public.sripadhainfrawish_news.audience is
  'Who sees it. Empty = every investor. Else { "projects": ["<project id>"], "users": ["<investor id>"] }: the investors of those projects, and those investors.';

notify pgrst, 'reload schema';
