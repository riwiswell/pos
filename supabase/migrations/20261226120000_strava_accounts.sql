-- POS Integraciones: conexión OAuth de Strava, con tokens cifrados en el Worker.
-- Ejecutar en el proyecto Supabase ORIGINAL de POS (eutrhjvdyrakrxmjemut).
-- No otorga acceso a anon/authenticated: los datos de conexión solo los lee el servidor.

-- La tabla de Deportes ya existe en instalaciones anteriores. Asegura la clave
-- idempotente que permite importar actividades sin duplicados.
alter table public.sport_activities
  add column if not exists source_record_id text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.sport_activities'::regclass
      and conname = 'sport_activities_user_source_record_unique'
  ) then
    alter table public.sport_activities
      add constraint sport_activities_user_source_record_unique
      unique (user_id, source_record_id);
  end if;
end;
$$;

create table if not exists public.strava_oauth_states (
  state text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists strava_oauth_states_expiry_idx
  on public.strava_oauth_states (expires_at);

create table if not exists public.strava_connections (
  user_id uuid primary key references auth.users(id) on delete cascade,
  athlete_id text not null,
  athlete_name text,
  scopes text[] not null default '{}',
  access_token_ciphertext text not null,
  refresh_token_ciphertext text not null,
  token_expires_at timestamptz not null,
  last_synced_at timestamptz,
  sync_page integer not null default 1 check (sync_page >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.strava_connections
  add column if not exists sync_page integer not null default 1;

create unique index if not exists strava_connections_athlete_idx
  on public.strava_connections (athlete_id);

create table if not exists public.strava_activities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  activity_id text not null,
  activity_name text not null default '',
  sport_type text not null,
  start_date_local timestamptz not null,
  distance_m numeric(12,2) not null default 0 check (distance_m >= 0),
  moving_time_s integer not null default 0 check (moving_time_s >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint strava_activities_user_activity_unique unique (user_id, activity_id)
);
create index if not exists strava_activities_user_date_idx
  on public.strava_activities (user_id, start_date_local);
create index if not exists strava_activities_user_sport_date_idx
  on public.strava_activities (user_id, sport_type, start_date_local);

drop trigger if exists strava_connections_updated_at on public.strava_connections;
create trigger strava_connections_updated_at
before update on public.strava_connections
for each row execute function public.set_updated_at();
drop trigger if exists strava_activities_updated_at on public.strava_activities;
create trigger strava_activities_updated_at
before update on public.strava_activities
for each row execute function public.set_updated_at();

alter table public.strava_oauth_states enable row level security;
alter table public.strava_connections enable row level security;
alter table public.strava_activities enable row level security;
revoke all on table public.strava_oauth_states from anon, authenticated;
revoke all on table public.strava_connections from anon, authenticated;
revoke all on table public.strava_activities from anon, authenticated;
grant select, insert, update, delete on table public.strava_oauth_states to service_role;
grant select, insert, update, delete on table public.strava_connections to service_role;
grant select, insert, update, delete on table public.strava_activities to service_role;

delete from public.strava_oauth_states where expires_at < now();
