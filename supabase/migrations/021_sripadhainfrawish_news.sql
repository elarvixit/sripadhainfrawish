-- 021: News. General news the admin posts for every investor: new projects of other companies, roads, metro, the property market.
--   Each one has a title and any of: text, pictures, a link. It is not tied to a Sripadha Infrawish project.
-- Run once in the Supabase SQL Editor, after 020. Safe to run again. Nothing existing is changed or removed.

create table if not exists public.sripadhainfrawish_news (
  id          uuid        primary key default gen_random_uuid(),
  env         text        not null default 'production' check (env in ('production','preview','development')),
  topic       text        not null default 'General' check (char_length(topic) between 1 and 60),
  title       text        not null check (char_length(title) between 1 and 200),
  body        text                 check (body is null or char_length(body) <= 4000),
  source      text                 check (source is null or char_length(source) <= 100),      -- where the news is from, e.g. a newspaper
  link_url    text                 check (link_url is null or char_length(link_url) <= 500),
  photos      jsonb       not null default '[]'::jsonb,      -- paths in the private storage bucket
  happened_on date        not null default current_date,
  created_at  timestamptz not null default now()
);
comment on table public.sripadhainfrawish_news is
  'General news the admin posts for all investors (not about our own projects). Server-only access.';
create index if not exists sripadhainfrawish_news_idx on public.sripadhainfrawish_news (env, happened_on desc, created_at desc);
alter table public.sripadhainfrawish_news enable row level security;   -- no policies: only the server key can read or write

notify pgrst, 'reload schema';
