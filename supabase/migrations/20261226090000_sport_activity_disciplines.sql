-- Deportes POS: ampliar disciplinas sin reescribir registros históricos.
-- Ejecutable desde el SQL Editor de Lovable Cloud y seguro de repetir.

ALTER TABLE public.sport_activities
  DROP CONSTRAINT IF EXISTS sport_activities_sport_type_check;

ALTER TABLE public.sport_activities
  ADD CONSTRAINT sport_activities_sport_type_check
  CHECK (sport_type IN (
    'football',
    'cycling',
    'running',
    'walking',
    'swimming',
    'strength',
    'other'
  ));

COMMENT ON COLUMN public.sport_activities.sport_type IS
  'Disciplina de la actividad: football, cycling, running, walking, swimming, strength u other.';
