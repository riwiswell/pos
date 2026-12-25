-- POS: external platform connections.
-- Tokens are server-only. The browser cannot read or write these tables.
-- Apply only to the ORIGINAL POS project (eutrhjvdyrakrxmjemut).

create table if not exists public.steam_oauth_states (
  state text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists steam_oauth_states_expiry_idx
  on public.steam_oauth_states (expires_at);

create table if not exists public.steam_connections (
  user_id uuid primary key references auth.users(id) on delete cascade,
  steam_id text not null unique check (steam_id ~ '^[0-9]{17}$'),
  persona_name text,
  profile_url text not null,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists steam_connections_updated_at on public.steam_connections;
create trigger steam_connections_updated_at
before update on public.steam_connections
for each row execute function public.set_updated_at();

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
  athlete_id text not null unique,
  athlete_name text,
  scopes text[] not null default '{}',
  access_token_ciphertext text not null,
  refresh_token_ciphertext text not null,
  token_expires_at timestamptz not null,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.strava_activities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  activity_id text not null,
  activity_name text not null default '',
  sport_type text not null,
  start_date_local timestamptz not null,
  distance_m double precision not null default 0 check (distance_m >= 0),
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

alter table public.steam_oauth_states enable row level security;
alter table public.steam_connections enable row level security;
alter table public.strava_oauth_states enable row level security;
alter table public.strava_connections enable row level security;
alter table public.strava_activities enable row level security;

revoke all on table public.steam_oauth_states from anon, authenticated;
revoke all on table public.steam_connections from anon, authenticated;
revoke all on table public.strava_oauth_states from anon, authenticated;
revoke all on table public.strava_connections from anon, authenticated;
revoke all on table public.strava_activities from anon, authenticated;

grant select, insert, update, delete on table public.steam_oauth_states to service_role;
grant select, insert, update, delete on table public.steam_connections to service_role;
grant select, insert, update, delete on table public.strava_oauth_states to service_role;
grant select, insert, update, delete on table public.strava_connections to service_role;
grant select, insert, update, delete on table public.strava_activities to service_role;

delete from public.steam_oauth_states where expires_at < now();
delete from public.strava_oauth_states where expires_at < now();

comment on table public.steam_connections is
  'Per-user Steam OpenID profile link. No Steam password or session token is stored.';
comment on table public.strava_connections is
  'Per-user Strava OAuth connection. Access and refresh tokens are AES-GCM encrypted in the POS Worker.';
comment on table public.strava_activities is
  'Minimal imported Strava activity summaries used for personal exercise totals.';
