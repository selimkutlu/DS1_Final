-- Paste into Supabase → SQL Editor → Run.
create table if not exists notes (
  id uuid primary key default gen_random_uuid(),
  lon double precision not null check (lon between -72 and -71),
  lat double precision not null check (lat between 41 and 42.1),
  body text not null check (char_length(body) between 1 and 280),
  author text check (char_length(author) <= 40),
  tag text not null default 'other' check (tag in ('ramp','shadow','vanishing','slip','beg','good','other','hostile','memory','wish')),
  approved boolean not null default true,   -- set default to false to moderate before notes show
  created_at timestamptz not null default now()
);

alter table notes enable row level security;
drop policy if exists "read approved" on notes;
drop policy if exists "anyone can add" on notes;
create policy "read approved" on notes for select using (approved);
create policy "anyone can add" on notes for insert with check (approved = true or approved is null);

-- live updates
alter publication supabase_realtime add table notes;
