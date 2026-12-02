-- VIDA: historial privado de objetivos personales.
-- Los días históricos se cargan mediante un SQL separado en el proyecto original de POS.
-- Esta migración NO contiene fechas ni cantidades personales.

create table if not exists public.life_goal_private_history_days (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  goal_key text not null check (goal_key in ('intimacy', 'quality_time_angie')),
  occurred_on date not null,
  source text not null default 'private_historical_import',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint life_goal_private_history_days_user_goal_date_key
    unique (user_id, goal_key, occurred_on)
);

create index if not exists life_goal_private_history_days_user_goal_date_idx
  on public.life_goal_private_history_days (user_id, goal_key, occurred_on);

drop trigger if exists life_goal_private_history_days_updated_at
  on public.life_goal_private_history_days;
create trigger life_goal_private_history_days_updated_at
before update on public.life_goal_private_history_days
for each row execute function public.set_updated_at();

alter table public.life_goal_private_history_days enable row level security;
revoke all on table public.life_goal_private_history_days from anon;
grant select, insert, update, delete on table public.life_goal_private_history_days to authenticated;

drop policy if exists life_goal_private_history_days_select_own on public.life_goal_private_history_days;
drop policy if exists life_goal_private_history_days_insert_own on public.life_goal_private_history_days;
drop policy if exists life_goal_private_history_days_update_own on public.life_goal_private_history_days;
drop policy if exists life_goal_private_history_days_delete_own on public.life_goal_private_history_days;

create policy life_goal_private_history_days_select_own
on public.life_goal_private_history_days for select to authenticated
using ((select auth.uid()) = user_id);

create policy life_goal_private_history_days_insert_own
on public.life_goal_private_history_days for insert to authenticated
with check ((select auth.uid()) = user_id);

create policy life_goal_private_history_days_update_own
on public.life_goal_private_history_days for update to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy life_goal_private_history_days_delete_own
on public.life_goal_private_history_days for delete to authenticated
using ((select auth.uid()) = user_id);

comment on table public.life_goal_private_history_days is
  'Private per-user dates supporting relationship goals; never commit personal day-level history to source control.';
