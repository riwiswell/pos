-- Unified manual and imported physical activity records.
-- Safe to run more than once; preserves all existing POS data.
BEGIN;

CREATE TABLE IF NOT EXISTS public.physical_activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  activity_type text NOT NULL CHECK (
    activity_type IN ('walking','running','cycling','swimming','soccer','gym','hiking','other')
  ),
  title text,
  occurred_on date NOT NULL,
  duration_minutes integer NOT NULL CHECK (duration_minutes BETWEEN 1 AND 1440),
  distance_km numeric(10,3) CHECK (distance_km IS NULL OR distance_km >= 0),
  calories_kcal integer CHECK (calories_kcal IS NULL OR calories_kcal >= 0),
  notes text,
  metrics jsonb NOT NULL DEFAULT '{}'::jsonb,
  source text NOT NULL DEFAULT 'manual' CHECK (
    source IN ('manual','strava','samsung_health','health_connect','nike','adidas')
  ),
  external_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS physical_activities_user_date_idx
  ON public.physical_activities (user_id, occurred_on DESC, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS physical_activities_external_source_uidx
  ON public.physical_activities (user_id, source, external_id)
  WHERE external_id IS NOT NULL;

ALTER TABLE public.physical_activities ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.physical_activities TO authenticated;

DROP POLICY IF EXISTS "Users manage their own physical activities" ON public.physical_activities;
CREATE POLICY "Users manage their own physical activities"
  ON public.physical_activities
  FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

COMMENT ON TABLE public.physical_activities IS
  'Unified manual and imported physical activity log. Source of truth for VIDA physical activity goals.';

COMMIT;
