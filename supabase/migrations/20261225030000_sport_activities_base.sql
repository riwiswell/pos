-- POS Deportes: tabla base para instalaciones nuevas.
-- En Lovable Cloud donde la tabla ya existe, CREATE TABLE IF NOT EXISTS no altera
-- ni elimina los registros existentes. El siguiente migration amplía disciplinas.

CREATE TABLE IF NOT EXISTS public.sport_activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  activity_date date NOT NULL,
  activity_time time,
  sport_type text NOT NULL CHECK (
    sport_type IN ('football','cycling','running','walking','swimming','strength','other')
  ),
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
