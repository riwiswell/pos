-- POS: registro deportivo manual, importación histórica y ciclos anuales sin pérdida.
-- Append-only. Importa únicamente cumplimientos identificados en el planificador;
-- no convierte estados PAUSADO ni plantillas vacías en entrenamientos.

CREATE TABLE IF NOT EXISTS public.sport_activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  activity_date date NOT NULL,
  activity_time time,
  sport_type text NOT NULL CHECK (sport_type IN ('walking','cycling','swimming','strength','other')),
  activity_name text NOT NULL CHECK (length(trim(activity_name)) BETWEEN 1 AND 160),
  duration_minutes integer CHECK (duration_minutes IS NULL OR duration_minutes >= 0),
  distance_km numeric(10,2) CHECK (distance_km IS NULL OR distance_km >= 0),
  calories_kcal integer CHECK (calories_kcal IS NULL OR calories_kcal >= 0),
  notes text,
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','historical_habit','strava')),
  source_record_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sport_activities_user_source_record_unique UNIQUE (user_id, source_record_id)
);

CREATE INDEX IF NOT EXISTS sport_activities_user_date_idx
  ON public.sport_activities(user_id, activity_date DESC, activity_time DESC);

DROP TRIGGER IF EXISTS sport_activities_updated_at ON public.sport_activities;
CREATE TRIGGER sport_activities_updated_at
BEFORE UPDATE ON public.sport_activities
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.sport_activities ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.sport_activities FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.sport_activities TO authenticated;
GRANT ALL ON TABLE public.sport_activities TO service_role;

DROP POLICY IF EXISTS sport_activities_select_own ON public.sport_activities;
DROP POLICY IF EXISTS sport_activities_insert_own ON public.sport_activities;
DROP POLICY IF EXISTS sport_activities_update_own ON public.sport_activities;
DROP POLICY IF EXISTS sport_activities_delete_own ON public.sport_activities;
CREATE POLICY sport_activities_select_own ON public.sport_activities
  FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY sport_activities_insert_own ON public.sport_activities
  FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY sport_activities_update_own ON public.sport_activities
  FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY sport_activities_delete_own ON public.sport_activities
  FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);

-- Emit each workout on its actual local calendar date, not the import timestamp.
CREATE OR REPLACE FUNCTION public.emit_sport_activity_life_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  payload jsonb;
  occurred_at timestamptz;
BEGIN
  payload := to_jsonb(NEW) || jsonb_build_object('_operation', TG_OP);
  occurred_at := ((NEW.activity_date + COALESCE(NEW.activity_time, TIME '12:00:00'))
                  AT TIME ZONE 'America/Bogota');

  INSERT INTO public.life_events (
    user_id, event_key, event_type, entity_type, entity_id, event_at, payload
  )
  VALUES (
    NEW.user_id,
    'sport_activities:' || NEW.id::text,
    CASE WHEN TG_OP = 'INSERT' THEN 'recorded' ELSE 'updated' END,
    'sport_activities',
    NEW.id,
    occurred_at,
    payload
  )
  ON CONFLICT (user_id, event_key) DO UPDATE
    SET event_type = EXCLUDED.event_type,
        event_at = EXCLUDED.event_at,
        payload = EXCLUDED.payload;

  RETURN NEW;
END
$$;

REVOKE ALL ON FUNCTION public.emit_sport_activity_life_event() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS sport_activities_life_event ON public.sport_activities;
CREATE TRIGGER sport_activities_life_event
AFTER INSERT OR UPDATE ON public.sport_activities
FOR EACH ROW EXECUTE FUNCTION public.emit_sport_activity_life_event();

-- Life timeline must use the date the activity happened, not the date the
-- database row happened to be inserted. Time is left explicitly unknown when
-- the source stores only a calendar date.
CREATE OR REPLACE FUNCTION public.normalize_life_event_activity_date()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  activity_date date;
  activity_time time;
  exact_timestamp timestamptz;
  date_only boolean := true;
BEGIN
  IF COALESCE(NEW.payload->>'_normalized_activity_date', 'false') = 'true' THEN
    RETURN NEW;
  END IF;

  CASE NEW.entity_type
    WHEN 'habit_logs' THEN
      activity_date := NULLIF(NEW.payload->>'date', '')::date;
    WHEN 'routine_logs' THEN
      activity_date := NULLIF(NEW.payload->>'log_date', '')::date;
    WHEN 'journal_entries' THEN
      activity_date := NULLIF(NEW.payload->>'entry_date', '')::date;
      activity_time := NULLIF(NEW.payload->>'entry_time', '')::time;
      date_only := activity_time IS NULL;
    WHEN 'health_metrics' THEN
      activity_date := NULLIF(NEW.payload->>'metric_date', '')::date;
    WHEN 'work_sessions' THEN
      activity_date := NULLIF(NEW.payload->>'session_date', '')::date;
    WHEN 'learning_sessions' THEN
      activity_date := NULLIF(NEW.payload->>'session_date', '')::date;
    WHEN 'relationship_interactions' THEN
      activity_date := NULLIF(NEW.payload->>'interaction_on', '')::date;
    WHEN 'spiritual_entries' THEN
      activity_date := NULLIF(NEW.payload->>'entry_date', '')::date;
    WHEN 'finance_transactions' THEN
      activity_date := NULLIF(NEW.payload->>'occurred_on', '')::date;
      activity_time := NULLIF(NEW.payload->>'occurred_time', '')::time;
      date_only := activity_time IS NULL;
    WHEN 'nutrition_logs' THEN
      activity_date := NULLIF(NEW.payload->>'log_date', '')::date;
    WHEN 'hydration_entries' THEN
      activity_date := NULLIF(NEW.payload->>'consumed_on', '')::date;
      activity_time := (NULLIF(NEW.payload->>'consumed_at', '')::timestamptz AT TIME ZONE 'America/Bogota')::time;
      date_only := activity_time IS NULL;
    WHEN 'medical_appointments' THEN
      exact_timestamp := NULLIF(NEW.payload->>'appointment_at', '')::timestamptz;
      date_only := false;
    WHEN 'sport_activities' THEN
      activity_date := NULLIF(NEW.payload->>'activity_date', '')::date;
      activity_time := NULLIF(NEW.payload->>'activity_time', '')::time;
      date_only := activity_time IS NULL;
    ELSE
      RETURN NEW;
  END CASE;

  IF exact_timestamp IS NOT NULL THEN
    UPDATE public.life_events
       SET event_at = exact_timestamp,
           payload = payload || jsonb_build_object(
             '_date_only', false,
             '_normalized_activity_date', true
           )
     WHERE id = NEW.id;
  ELSIF activity_date IS NOT NULL THEN
    UPDATE public.life_events
       SET event_at = ((activity_date + COALESCE(activity_time, TIME '12:00:00')) AT TIME ZONE 'America/Bogota'),
           payload = payload || jsonb_build_object(
             '_date_only', date_only,
             '_normalized_activity_date', true
           )
     WHERE id = NEW.id;
  ELSE
    UPDATE public.life_events
       SET payload = payload || jsonb_build_object('_normalized_activity_date', true)
     WHERE id = NEW.id;
  END IF;

  RETURN NEW;
END
$fn$;

REVOKE ALL ON FUNCTION public.normalize_life_event_activity_date() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS life_events_normalize_activity_date ON public.life_events;
CREATE TRIGGER life_events_normalize_activity_date
AFTER INSERT OR UPDATE ON public.life_events
FOR EACH ROW EXECUTE FUNCTION public.normalize_life_event_activity_date();

-- Normalize already-created events too. The function adds an idempotency marker
-- so the nested UPDATE cannot recurse indefinitely.
UPDATE public.life_events
   SET payload = payload
 WHERE entity_type IN (
   'habit_logs','routine_logs','journal_entries','health_metrics',
   'work_sessions','learning_sessions','relationship_interactions',
   'spiritual_entries','finance_transactions','nutrition_logs',
   'hydration_entries','medical_appointments','sport_activities'
 )
   AND COALESCE(payload->>'_normalized_activity_date', 'false') <> 'true';

-- Historical records from POS_Habitos_Historicos_Preparacion.xlsx.
-- The workbook contains records only from 2026-01-01 through 2026-07-28.
-- Exact durations are used only where the habit name explicitly says 10 or 30 min.
-- The 21 "Caminata suave", 2 swimming and 3 functional-training entries keep duration NULL.
-- There are no completed bicycle marks in this source; "PAUSADO" states are not workouts.
INSERT INTO public.sport_activities (
  user_id, activity_date, sport_type, activity_name, duration_minutes,
  source, source_record_id, notes
)
SELECT
  u.id,
  v.activity_date,
  v.sport_type,
  v.activity_name,
  v.duration_minutes,
  'historical_habit',
  v.source_record_id,
  CASE
    WHEN v.duration_minutes IS NULL THEN
      'Importado del planificador 2026. La fuente registra la actividad, pero no su duración ni distancia. ' ||
      'Hábito ' || v.habit_id || '; registro ' || v.source_record_id || '.'
    ELSE
      'Importado del planificador 2026; duración indicada por el nombre del hábito. ' ||
      'Hábito ' || v.habit_id || '; registro ' || v.source_record_id || '.'
  END
FROM auth.users AS u
CROSS JOIN (
  VALUES
  ('2026-01-04'::date, 'walking', 'Caminar 10 min', 10, 'PLAN-00024', 'HAB-015'),
  ('2026-01-10'::date, 'walking', 'Caminar 10 min', 10, 'PLAN-00080', 'HAB-015'),
  ('2026-01-10'::date, 'swimming', 'Nadar', NULL, 'PLAN-00086', 'HAB-016'),
  ('2026-01-17'::date, 'swimming', 'Nadar', NULL, 'PLAN-00130', 'HAB-016'),
  ('2026-01-19'::date, 'walking', 'Caminar 10 min', 10, 'PLAN-00139', 'HAB-015'),
  ('2026-01-25'::date, 'walking', 'Caminar 10 min', 10, 'PLAN-00181', 'HAB-015'),
  ('2026-01-29'::date, 'walking', 'Caminar 10 min', 10, 'PLAN-00214', 'HAB-015'),
  ('2026-02-06'::date, 'walking', 'Caminar 30 min', 30, 'PLAN-00279', 'HAB-025'),
  ('2026-02-10'::date, 'walking', 'Caminar 30 min', 30, 'PLAN-00312', 'HAB-025'),
  ('2026-02-13'::date, 'walking', 'Caminar 30 min', 30, 'PLAN-00338', 'HAB-025'),
  ('2026-02-19'::date, 'walking', 'Caminar 30 min', 30, 'PLAN-00386', 'HAB-025'),
  ('2026-02-21'::date, 'walking', 'Caminar 30 min', 30, 'PLAN-00408', 'HAB-025'),
  ('2026-02-24'::date, 'walking', 'Caminar 30 min', 30, 'PLAN-00438', 'HAB-025'),
  ('2026-02-25'::date, 'walking', 'Caminar 30 min', 30, 'PLAN-00448', 'HAB-025'),
  ('2026-02-28'::date, 'walking', 'Caminar 30 min', 30, 'PLAN-00477', 'HAB-025'),
  ('2026-03-02'::date, 'walking', 'Caminar 30 min', 30, 'PLAN-00497', 'HAB-025'),
  ('2026-03-02'::date, 'strength', 'Ejercicio Funcional', NULL, 'PLAN-00501', 'HAB-017'),
  ('2026-03-07'::date, 'walking', 'Caminar 30 min', 30, 'PLAN-00550', 'HAB-025'),
  ('2026-03-09'::date, 'walking', 'Caminar 30 min', 30, 'PLAN-00565', 'HAB-025'),
  ('2026-03-11'::date, 'walking', 'Caminar 30 min', 30, 'PLAN-00586', 'HAB-025'),
  ('2026-03-12'::date, 'walking', 'Caminar 30 min', 30, 'PLAN-00599', 'HAB-025'),
  ('2026-03-14'::date, 'walking', 'Caminar 30 min', 30, 'PLAN-00619', 'HAB-025'),
  ('2026-03-16'::date, 'walking', 'Caminar 30 min', 30, 'PLAN-00634', 'HAB-025'),
  ('2026-03-20'::date, 'walking', 'Caminar 30 min', 30, 'PLAN-00676', 'HAB-025'),
  ('2026-03-21'::date, 'walking', 'Caminar 30 min', 30, 'PLAN-00684', 'HAB-025'),
  ('2026-03-21'::date, 'strength', 'Ejercicio Funcional', NULL, 'PLAN-00686', 'HAB-017'),
  ('2026-03-22'::date, 'walking', 'Caminar 30 min', 30, 'PLAN-00690', 'HAB-025'),
  ('2026-03-28'::date, 'strength', 'Ejercicio Funcional', NULL, 'PLAN-00733', 'HAB-017'),
  ('2026-04-27'::date, 'walking', 'Caminata suave', NULL, 'PLAN-01027', 'HAB-031'),
  ('2026-04-29'::date, 'walking', 'Caminata suave', NULL, 'PLAN-01046', 'HAB-031'),
  ('2026-05-09'::date, 'walking', 'Caminata suave', NULL, 'PLAN-01143', 'HAB-031'),
  ('2026-05-13'::date, 'walking', 'Caminata suave', NULL, 'PLAN-01182', 'HAB-031'),
  ('2026-05-16'::date, 'walking', 'Caminata suave', NULL, 'PLAN-01213', 'HAB-031'),
  ('2026-05-22'::date, 'walking', 'Caminata suave', NULL, 'PLAN-01267', 'HAB-031'),
  ('2026-06-14'::date, 'walking', 'Caminata suave', NULL, 'PLAN-01504', 'HAB-031'),
  ('2026-06-17'::date, 'walking', 'Caminata suave', NULL, 'PLAN-01526', 'HAB-031'),
  ('2026-06-26'::date, 'walking', 'Caminata suave', NULL, 'PLAN-01582', 'HAB-031'),
  ('2026-06-27'::date, 'walking', 'Caminata suave', NULL, 'PLAN-01589', 'HAB-031'),
  ('2026-06-29'::date, 'walking', 'Caminata suave', NULL, 'PLAN-01610', 'HAB-031'),
  ('2026-07-02'::date, 'walking', 'Caminata suave', NULL, 'PLAN-01643', 'HAB-031'),
  ('2026-07-04'::date, 'walking', 'Caminata suave', NULL, 'PLAN-01668', 'HAB-031'),
  ('2026-07-06'::date, 'walking', 'Caminata suave', NULL, 'PLAN-01686', 'HAB-031'),
  ('2026-07-07'::date, 'walking', 'Caminata suave', NULL, 'PLAN-01696', 'HAB-031'),
  ('2026-07-10'::date, 'walking', 'Caminata suave', NULL, 'PLAN-01728', 'HAB-031'),
  ('2026-07-11'::date, 'walking', 'Caminata suave', NULL, 'PLAN-01736', 'HAB-031'),
  ('2026-07-12'::date, 'walking', 'Caminata suave', NULL, 'PLAN-01747', 'HAB-031'),
  ('2026-07-20'::date, 'walking', 'Caminata suave', NULL, 'PLAN-01796', 'HAB-031'),
  ('2026-07-23'::date, 'walking', 'Caminata suave', NULL, 'PLAN-01818', 'HAB-031'),
  ('2026-07-24'::date, 'walking', 'Caminata suave', NULL, 'PLAN-01830', 'HAB-031')
) AS v(activity_date, sport_type, activity_name, duration_minutes, source_record_id, habit_id)
WHERE u.id = NULLIF(current_setting('pos.owner_user_id', true), '')::uuid
ON CONFLICT (user_id, source_record_id) DO NOTHING;

-- Dreams are persistent goals. Existing dreams become active backlog items;
-- missed deadlines are shown as "En deuda" by the UI, never deleted.
ALTER TABLE public.journal_entries
  ADD COLUMN IF NOT EXISTS target_date date,
  ADD COLUMN IF NOT EXISTS dream_status text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS dream_year integer;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'journal_entries_dream_status_check'
      AND conrelid = 'public.journal_entries'::regclass
  ) THEN
    ALTER TABLE public.journal_entries
      ADD CONSTRAINT journal_entries_dream_status_check
      CHECK (dream_status IN ('active','completed'));
  END IF;
END
$$;

UPDATE public.journal_entries
SET dream_status = CASE WHEN completed_at IS NOT NULL THEN 'completed' ELSE 'active' END,
    dream_year = COALESCE(dream_year, EXTRACT(YEAR FROM entry_date)::integer),
    target_date = COALESCE(
      target_date,
      make_date(EXTRACT(YEAR FROM entry_date)::integer, 12, 31)
    )
WHERE type = 'dream';

CREATE INDEX IF NOT EXISTS journal_entries_user_dream_year_idx
  ON public.journal_entries(user_id, dream_year, target_date)
  WHERE type = 'dream';

COMMENT ON COLUMN public.journal_entries.dream_status IS
  'Persistent Mapa de Sueños status. Active goals remain visible after the target date.';
COMMENT ON COLUMN public.journal_entries.dream_year IS
  'Calendar year associated with this dream; historical records are preserved across annual rollover.';

-- Preserve every reading cycle and all day-progress rows. The new cycle_year
-- lets the app start a fresh annual plan each January without overwriting old cycles.
ALTER TABLE public.bible_reading_cycles
  ADD COLUMN IF NOT EXISTS cycle_year integer;

UPDATE public.bible_reading_cycles
SET cycle_year = EXTRACT(YEAR FROM start_date)::integer
WHERE mode = 'annual_plan' AND cycle_year IS NULL;

CREATE INDEX IF NOT EXISTS bible_reading_cycles_user_book_year_idx
  ON public.bible_reading_cycles(user_id, learning_item_id, cycle_year DESC)
  WHERE mode = 'annual_plan';

COMMENT ON COLUMN public.bible_reading_cycles.cycle_year IS
  'Calendar year of this annual reading plan cycle. Old cycles and their progress remain unchanged.';
