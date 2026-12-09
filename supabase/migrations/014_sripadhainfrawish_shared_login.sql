-- Sripadha Infrawish — investors who share one login (for example a husband and wife on one mobile number).
-- Run once in the Supabase SQL Editor (after 013). Safe to re-run.
--
-- The mobile number is the login ID, so only one investor can own a number. A second investor with the
-- same number is saved without a mobile of their own and points at the first one through `login_with`.
-- When the first investor signs in, the portal shows both: both names, survey numbers, projects and documents.
-- If the first investor is permanently deleted, the link is cleared and the second one simply has no login.

alter table public.sripadhainfrawish_users
  add column if not exists login_with uuid references public.sripadhainfrawish_users(id) on delete set null;

-- an investor cannot share their own login with themselves
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'sripadhainfrawish_users_login_with_other') then
    alter table public.sripadhainfrawish_users
      add constraint sripadhainfrawish_users_login_with_other check (login_with is null or login_with <> id);
  end if;
end $$;

create index if not exists sripadhainfrawish_users_login_with_idx
  on public.sripadhainfrawish_users (login_with) where login_with is not null;

notify pgrst, 'reload schema';
