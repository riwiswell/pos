-- Additive source marker for workouts imported from Samsung Health via Android Health Connect.
alter table public.sport_activities add column if not exists source_record_id text;
do $$
declare c record;
begin
  for c in select conname from pg_constraint where conrelid='public.sport_activities'::regclass and contype='c' and pg_get_constraintdef(oid) ilike '%source%'
  loop execute format('alter table public.sport_activities drop constraint %I',c.conname); end loop;
end $$;
alter table public.sport_activities add constraint sport_activities_source_check
  check (source in ('manual','historical_habit','strava','health_connect'));
create unique index if not exists sport_activities_user_source_record_health_idx
  on public.sport_activities(user_id,source_record_id) where source_record_id is not null;
