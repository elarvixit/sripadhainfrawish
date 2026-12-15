-- 024: Upcoming projects. Added in the admin page; shown in the home page pop-up, the opportunities on the home page and the investor portal.
-- Run once in the Supabase SQL Editor, after 023. Safe to run again. Nothing existing is changed or removed.

create table if not exists public.sripadhainfrawish_upcoming (
  id          uuid        primary key default gen_random_uuid(),
  env         text        not null default 'production' check (env in ('production','preview','development')),
  slug        text                 check (slug is null or slug in ('ajna','villa')),        -- the two projects designed into the website: they can only be shown or hidden
  name        text        not null check (char_length(name) between 1 and 120),
  kind        text        not null check (char_length(kind) between 1 and 60),
  location    text        not null check (char_length(location) between 1 and 120),
  summary     text        not null check (char_length(summary) between 1 and 300),
  about       text                 check (about is null or char_length(about) <= 4000),
  photo       text                 check (photo is null or char_length(photo) <= 200),     -- path in the private storage bucket
  poster      boolean     not null default false,      -- the picture already carries the project name in its artwork
  impression  boolean     not null default true,       -- write "Artistic impression" on the picture
  shown       boolean     not null default true,
  created_at  timestamptz not null default now(),
  unique (env, slug)
);
comment on table public.sripadhainfrawish_upcoming is
  'Upcoming projects on the website and in the investor portal. Server-only access; /api/upcoming gives out the ones that are shown.';
alter table public.sripadhainfrawish_upcoming enable row level security;   -- no policies: only the server key can read or write

insert into public.sripadhainfrawish_upcoming (env, slug, name, kind, location, summary, created_at)
select e, s.slug, s.name, s.kind, s.location, s.summary, s.made
from unnest(array['production','preview','development']) e
cross join (values
  ('ajna',  'Ajna, farmland reimagined for well-being', 'Farmland', 'Chikkaballapur · Near Isha Adiyogi', 'A wellness-themed farmland community within easy reach of Bengaluru, designed around nature and sustainable living.', timestamptz '2026-01-01'),
  ('villa', 'Upcoming villa project', 'Villas', 'Bengaluru · Coming soon', 'A new villa community by Sripadha Infrawish is on the way. Register your interest to get the project details first.', timestamptz '2026-01-02')
) as s(slug, name, kind, location, summary, made)
on conflict (env, slug) do nothing;

notify pgrst, 'reload schema';
