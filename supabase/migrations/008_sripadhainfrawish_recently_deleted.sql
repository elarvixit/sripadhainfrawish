-- Sripadha Infrawish — "Recently deleted": deleting a project or investor in the admin now only
-- hides it (deleted_at is set), so it can be restored. Run once in the Supabase SQL Editor. Safe to re-run.

alter table public.sripadhainfrawish_projects add column if not exists deleted_at timestamptz;
alter table public.sripadhainfrawish_users    add column if not exists deleted_at timestamptz;
