-- Gemerkte Abstellzeiten („Zeiten favorisieren“): Standort und Uhrzeit aus der Analyse, je Nutzer
create table public.favorite_times (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  station_id text not null,
  station_name text not null,
  -- typische Ankunft in Minuten ab Mitternacht des Betriebstags (nach Mitternacht > 1440)
  minute integer not null check (minute >= 0 and minute < 2880),
  tolerance integer not null default 30 check (tolerance in (15, 30, 60)),
  created_at timestamptz not null default now(),
  unique (user_id, station_id, minute)
);
alter table public.favorite_times enable row level security;
revoke all on public.favorite_times from anon, authenticated;
grant select, insert, delete on public.favorite_times to authenticated;
create policy favorite_times_own on public.favorite_times for all to authenticated
  using ((select public.is_member()) and user_id = (select auth.uid()))
  with check ((select public.is_member()) and user_id = (select auth.uid()));
