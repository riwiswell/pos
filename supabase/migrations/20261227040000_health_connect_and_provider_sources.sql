-- POS Integrations: Health Connect and provider attribution.
-- Additive only: keep existing manual and Strava history intact.

alter table public.sport_activities
  add column if not exists source_provider text;

alter table public.sport_activities
  drop constraint if exists sport_activities_source_check;

alter table public.sport_activities
  add constraint sport_activities_source_check
  check (source in ('manual','historical_habit','strava','health_connect','file_import','google_health'));

create index if not exists sport_activities_user_provider_date_idx
  on public.sport_activities (user_id, source_provider, activity_date desc)
  where source_provider is not null;

alter table public.strava_activities
  add column if not exists device_name text;

create table if not exists public.health_connect_connections (
  user_id uuid primary key references auth.users(id) on delete cascade,
  permission_granted boolean not null default false,
  source_packages text[] not null default '{}',
  last_seen_at timestamptz not null default now(),
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists health_connect_connections_updated_at on public.health_connect_connections;
create trigger health_connect_connections_updated_at
before update on public.health_connect_connections
for each row execute function public.set_updated_at();

alter table public.health_connect_connections enable row level security;
revoke all on table public.health_connect_connections from anon, authenticated;
grant select, insert, update, delete on table public.health_connect_connections to service_role;

comment on column public.sport_activities.source_provider is
  'Verified origin provider for imported records, e.g. samsung_health, garmin, google_fit, nike, adidas.';
comment on column public.strava_activities.device_name is
  'Device/application name reported by Strava for provider attribution.';

-- Google Health API: OAuth states and encrypted, per-user tokens.
create table if not exists public.google_health_oauth_states (
  state text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists google_health_oauth_states_expiry_idx
  on public.google_health_oauth_states (expires_at);

create table if not exists public.google_health_connections (
  user_id uuid primary key references auth.users(id) on delete cascade,
  health_user_id text not null,
  legacy_user_id text,
  scopes text[] not null default '{}',
  access_token_ciphertext text not null,
  refresh_token_ciphertext text not null,
  token_expires_at timestamptz not null,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists google_health_connections_updated_at on public.google_health_connections;
create trigger google_health_connections_updated_at
before update on public.google_health_connections
for each row execute function public.set_updated_at();

alter table public.google_health_oauth_states enable row level security;
alter table public.google_health_connections enable row level security;
revoke all on table public.google_health_oauth_states from anon, authenticated;
revoke all on table public.google_health_connections from anon, authenticated;
grant select, insert, update, delete on table public.google_health_oauth_states to service_role;
grant select, insert, update, delete on table public.google_health_connections to service_role;

comment on table public.google_health_connections is
  'OAuth credentials for the Google Health API. Access and refresh tokens are AES-GCM encrypted by the POS Worker.';
