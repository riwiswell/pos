-- POS · Notification reliability and data-integrity hardening.
-- Additive: retain notification history, personal records and existing user data.

-- 1) Persist queue attempts/leases and stop old notifications from being replayed.
ALTER TABLE public.notification_jobs
  ADD COLUMN IF NOT EXISTS attempt_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS claimed_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_error text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.notification_jobs'::regclass
      AND conname = 'notification_jobs_attempt_count_nonnegative'
  ) THEN
    ALTER TABLE public.notification_jobs
      ADD CONSTRAINT notification_jobs_attempt_count_nonnegative
      CHECK (attempt_count >= 0);
  END IF;
END
$$;

-- Keep rows for audit; never delete stale queue entries as a cleanup shortcut.
UPDATE public.notification_jobs
   SET status = 'cancelled',
       claimed_at = NULL,
       last_error = COALESCE(last_error, 'Expired before delivery; stale reminders are not replayed.')
 WHERE status = 'pending'
   AND fire_at < now() - interval '15 minutes';

-- A job left in processing has an unknown delivery outcome. Fail closed rather
-- than sending it again and risking a duplicate notification.
UPDATE public.notification_jobs
   SET status = 'failed',
       claimed_at = NULL,
       last_error = COALESCE(last_error, 'Delivery outcome unknown: processing lease expired.')
 WHERE status = 'processing'
   AND claimed_at < now() - interval '10 minutes';

-- Cancel orphaned jobs and duplicate live rows before the Worker is enabled.
UPDATE public.notification_jobs job
   SET status = 'cancelled',
       claimed_at = NULL,
       last_error = COALESCE(last_error, 'Source record no longer exists; job cancelled during hardening.')
 WHERE job.status IN ('pending', 'processing')
   AND (
     (job.source_type = 'alarm' AND NOT EXISTS (
       SELECT 1 FROM public.alarms a WHERE a.id = job.source_id AND a.user_id = job.user_id
     ))
     OR (job.source_type = 'relationship' AND NOT EXISTS (
       SELECT 1 FROM public.relationships r WHERE r.id = job.source_id AND r.user_id = job.user_id
     ))
     OR (job.source_type = 'medical_appointment' AND NOT EXISTS (
       SELECT 1 FROM public.medical_appointments a WHERE a.id = job.source_id AND a.user_id = job.user_id
     ))
     OR (job.source_type = 'medication_dose' AND NOT EXISTS (
       SELECT 1 FROM public.medication_doses d WHERE d.id = job.source_id AND d.user_id = job.user_id
     ))
     OR (job.source_type = 'work_session' AND NOT EXISTS (
       SELECT 1 FROM public.work_sessions w WHERE w.id = job.source_id AND w.user_id = job.user_id
     ))
   );

WITH ranked_live_jobs AS (
  SELECT id,
         row_number() OVER (
           PARTITION BY user_id, source_type, source_id, fire_at
           ORDER BY created_at, id
         ) AS duplicate_number
    FROM public.notification_jobs
   WHERE status IN ('pending', 'processing')
     AND source_id IS NOT NULL
)
UPDATE public.notification_jobs job
   SET status = 'cancelled',
       claimed_at = NULL,
       last_error = COALESCE(last_error, 'Duplicate live reminder; older job retained.')
  FROM ranked_live_jobs duplicate
 WHERE duplicate.id = job.id
   AND duplicate.duplicate_number > 1;

CREATE INDEX IF NOT EXISTS notification_jobs_claim_idx
  ON public.notification_jobs(status, fire_at, claimed_at);

-- 2) Keep cancelled/deleted alarms from leaving a live notification behind.
CREATE OR REPLACE FUNCTION public.sync_alarm_notification_job()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  fire_at timestamptz;
  step_days integer;
BEGIN
  IF TG_OP = 'DELETE' THEN
    UPDATE public.notification_jobs
       SET status = 'cancelled', claimed_at = NULL
     WHERE user_id = OLD.user_id
       AND source_type = 'alarm'
       AND source_id = OLD.id
       AND status IN ('pending', 'processing');
    RETURN OLD;
  END IF;

  UPDATE public.notification_jobs
     SET status = 'cancelled', claimed_at = NULL
   WHERE user_id = NEW.user_id
     AND source_type = 'alarm'
     AND source_id = NEW.id
     AND status IN ('pending', 'processing');

  IF NOT NEW.enabled THEN
    RETURN NEW;
  END IF;

  fire_at := COALESCE(NEW.snoozed_until, NEW.alarm_at);

  IF fire_at <= now()
     AND NEW.repeat_rule IN ('daily', 'weekly')
     AND NEW.snoozed_until IS NULL THEN
    step_days := CASE WHEN NEW.repeat_rule = 'weekly' THEN 7 ELSE 1 END;
    LOOP
      fire_at := fire_at + make_interval(days => step_days);
      EXIT WHEN fire_at > now();
    END LOOP;
  END IF;

  -- One-time alarms already in the past are not replayed.
  IF fire_at <= now() THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.notification_jobs(
    user_id, source_type, source_id, fire_at, title, body, payload, status
  )
  VALUES (
    NEW.user_id,
    'alarm',
    NEW.id,
    fire_at,
    '⏰ ' || NEW.title,
    COALESCE(NULLIF(trim(NEW.description), ''), 'Alarma de Personal OS'),
    jsonb_build_object(
      'alarm_id', NEW.id,
      'repeat_rule', NEW.repeat_rule,
      'snoozed', NEW.snoozed_until IS NOT NULL
    ),
    'pending'
  );

  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS alarms_sync_notification_job ON public.alarms;
CREATE TRIGGER alarms_sync_notification_job
AFTER INSERT OR UPDATE OF alarm_at, repeat_rule, enabled, snoozed_until, title, description
    OR DELETE
ON public.alarms
FOR EACH ROW EXECUTE FUNCTION public.sync_alarm_notification_job();

-- A relationship deletion must cancel its birthday/anniversary/follow-up jobs.
CREATE OR REPLACE FUNCTION public.cancel_deleted_relationship_notifications()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE public.notification_jobs
     SET status = 'cancelled', claimed_at = NULL
   WHERE user_id = OLD.user_id
     AND source_type = 'relationship'
     AND source_id = OLD.id
     AND status IN ('pending', 'processing');
  RETURN OLD;
END
$$;

REVOKE ALL ON FUNCTION public.cancel_deleted_relationship_notifications() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS relationships_cancel_notifications_on_delete ON public.relationships;
CREATE TRIGGER relationships_cancel_notifications_on_delete
AFTER DELETE ON public.relationships
FOR EACH ROW EXECUTE FUNCTION public.cancel_deleted_relationship_notifications();

-- The newer appointment trigger already handles INSERT/UPDATE/DELETE and future
-- reminders. Remove the older duplicate INSERT/UPDATE trigger to avoid double jobs.
DROP TRIGGER IF EXISTS medical_refresh_notifications ON public.medical_appointments;

-- 3) Fix updated_at triggers installed on tables that lacked the column.
ALTER TABLE public.ai_runs
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.finance_external_snapshots
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DROP TRIGGER IF EXISTS ai_runs_updated_at ON public.ai_runs;
CREATE TRIGGER ai_runs_updated_at
BEFORE UPDATE ON public.ai_runs
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS finance_external_snapshots_updated_at ON public.finance_external_snapshots;
CREATE TRIGGER finance_external_snapshots_updated_at
BEFORE UPDATE ON public.finance_external_snapshots
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 4) Restore immutable XP ledgers after the later schema-repair migration
-- accidentally granted authenticated users direct write access again.
ALTER FUNCTION public.emit_life_event() SECURITY DEFINER;
ALTER FUNCTION public.emit_life_event() SET search_path = public, pg_temp;
ALTER FUNCTION public.apply_gamification_for_life_event() SECURITY DEFINER;
ALTER FUNCTION public.apply_gamification_for_life_event() SET search_path = public, pg_temp;

ALTER TABLE public.life_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS life_events_all_own ON public.life_events;
DROP POLICY IF EXISTS life_events_insert ON public.life_events;
DROP POLICY IF EXISTS life_events_update ON public.life_events;
DROP POLICY IF EXISTS life_events_delete ON public.life_events;
DROP POLICY IF EXISTS life_events_select_own ON public.life_events;
CREATE POLICY life_events_select_own ON public.life_events
  FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
REVOKE INSERT, UPDATE, DELETE ON public.life_events FROM authenticated;
GRANT SELECT ON public.life_events TO authenticated;
REVOKE ALL ON public.life_events FROM anon;

ALTER TABLE public.gamification_profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS gamification_profiles_all_own ON public.gamification_profiles;
DROP POLICY IF EXISTS gamification_profiles_select_own ON public.gamification_profiles;
CREATE POLICY gamification_profiles_select_own ON public.gamification_profiles
  FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
REVOKE INSERT, UPDATE, DELETE ON public.gamification_profiles FROM authenticated;
GRANT SELECT ON public.gamification_profiles TO authenticated;
REVOKE ALL ON public.gamification_profiles FROM anon;

ALTER TABLE public.gamification_xp_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS gamification_xp_events_all_own ON public.gamification_xp_events;
DROP POLICY IF EXISTS gamification_xp_events_select_own ON public.gamification_xp_events;
CREATE POLICY gamification_xp_events_select_own ON public.gamification_xp_events
  FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
REVOKE INSERT, UPDATE, DELETE ON public.gamification_xp_events FROM authenticated;
GRANT SELECT ON public.gamification_xp_events TO authenticated;
REVOKE ALL ON public.gamification_xp_events FROM anon;

ALTER TABLE public.gamification_achievements ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS gamification_achievements_all_own ON public.gamification_achievements;
DROP POLICY IF EXISTS gamification_achievements_select_own ON public.gamification_achievements;
CREATE POLICY gamification_achievements_select_own ON public.gamification_achievements
  FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
REVOKE INSERT, UPDATE, DELETE ON public.gamification_achievements FROM authenticated;
GRANT SELECT ON public.gamification_achievements TO authenticated;
REVOKE ALL ON public.gamification_achievements FROM anon;

-- Challenge creation/editing remains available, but client-supplied reward_xp
-- cannot be minted or increased. Trusted backend operations can set rewards.
CREATE OR REPLACE FUNCTION public.guard_client_challenge_reward_xp()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_user = 'authenticated' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.reward_xp := 0;
    ELSE
      NEW.reward_xp := OLD.reward_xp;
    END IF;
  END IF;
  RETURN NEW;
END
$$;

REVOKE ALL ON FUNCTION public.guard_client_challenge_reward_xp() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS gamification_challenges_guard_reward_xp ON public.gamification_challenges;
CREATE TRIGGER gamification_challenges_guard_reward_xp
BEFORE INSERT OR UPDATE OF reward_xp ON public.gamification_challenges
FOR EACH ROW EXECUTE FUNCTION public.guard_client_challenge_reward_xp();

-- 5) Make the owner visible immediately after creating a shared space.
DROP POLICY IF EXISTS personal_shared_spaces_select ON public.personal_shared_spaces;
CREATE POLICY personal_shared_spaces_select ON public.personal_shared_spaces
  FOR SELECT TO authenticated
  USING (owner_id = (SELECT auth.uid()) OR public.personal_shared_is_member(id));

-- Removing an account should cascade its own shared content instead of failing
-- forever on created_by RESTRICT. Space ownership still controls access.
ALTER TABLE public.personal_shared_habits
  DROP CONSTRAINT IF EXISTS personal_shared_habits_created_by_fkey;
ALTER TABLE public.personal_shared_habits
  ADD CONSTRAINT personal_shared_habits_created_by_fkey
  FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE public.personal_shared_goals
  DROP CONSTRAINT IF EXISTS personal_shared_goals_created_by_fkey;
ALTER TABLE public.personal_shared_goals
  ADD CONSTRAINT personal_shared_goals_created_by_fkey
  FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE CASCADE;


-- 6) Close very old unconfirmed doses without falsely marking them taken/skipped.
-- They remain in history as "unconfirmed", do not affect stock/XP, and can later
-- be explicitly corrected by the user. Current/future doses remain actionable.
ALTER TABLE public.medication_doses
  DROP CONSTRAINT IF EXISTS medication_doses_status_check;
ALTER TABLE public.medication_doses
  ADD CONSTRAINT medication_doses_status_check
  CHECK (status IN ('pending','taken','skipped','snoozed','unconfirmed'));

UPDATE public.medication_doses
   SET status = 'unconfirmed',
       snoozed_until = NULL,
       updated_at = now()
 WHERE status IN ('pending','snoozed')
   AND COALESCE(snoozed_until, scheduled_at) < now() - interval '7 days';


-- 7) Add missing leading-column indexes for public foreign keys.
-- This is schema-driven and idempotent: existing PK/unique/secondary indexes
-- are recognized and left untouched. Names are deterministic and <=63 chars.
DO $fk_indexes$
DECLARE
  fk record;
  index_name text;
BEGIN
  FOR fk IN
    SELECT
      c.oid AS constraint_oid,
      c.conname,
      c.conrelid AS table_oid,
      c.conrelid::regclass AS table_ref,
      array_agg(format('%I', a.attname) ORDER BY key_col.ordinality) AS quoted_columns,
      array_agg(key_col.attnum ORDER BY key_col.ordinality) AS key_attnums,
      n.nspname,
      t.relname AS table_name
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    CROSS JOIN LATERAL unnest(c.conkey) WITH ORDINALITY AS key_col(attnum, ordinality)
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = key_col.attnum
    WHERE c.contype = 'f'
      AND n.nspname = 'public'
    GROUP BY c.oid, c.conname, c.conrelid, n.nspname, t.relname
  LOOP
    IF NOT EXISTS (
      SELECT 1
        FROM pg_index i
        JOIN pg_class idx ON idx.oid = i.indexrelid
        JOIN pg_am am ON am.oid = idx.relam
       WHERE i.indrelid = fk.table_oid
         AND i.indisvalid
         AND i.indisready
         AND i.indpred IS NULL
         AND i.indexprs IS NULL
         AND am.amname = 'btree'
         AND i.indnkeyatts >= cardinality(fk.key_attnums)
         AND ARRAY(
           SELECT indexed_col.attnum
             FROM unnest(i.indkey) WITH ORDINALITY AS indexed_col(attnum, ordinality)
            WHERE indexed_col.ordinality <= cardinality(fk.key_attnums)
            ORDER BY indexed_col.ordinality
         ) = fk.key_attnums
    ) THEN
      index_name := left('idx_fk_' || fk.table_name || '_' || fk.conname, 54)
                    || '_' || substr(md5(fk.constraint_oid::text), 1, 8);
      EXECUTE format(
        'CREATE INDEX IF NOT EXISTS %I ON %s USING btree (%s)',
        index_name,
        fk.table_ref,
        array_to_string(fk.quoted_columns, ', ')
      );
    END IF;
  END LOOP;
END
$fk_indexes$;

-- 8) Make the habit-category layout part of the tracked schema.
-- The app supports one, two or three columns. Earlier manual scripts differed
-- on whether three columns were allowed; normalize the constraint without
-- changing category records or their current layout preference.
ALTER TABLE public.habit_categories
  ADD COLUMN IF NOT EXISTS layout_columns smallint DEFAULT 1;

UPDATE public.habit_categories
   SET layout_columns = 1
 WHERE layout_columns IS NULL;

ALTER TABLE public.habit_categories
  ALTER COLUMN layout_columns SET DEFAULT 1,
  ALTER COLUMN layout_columns SET NOT NULL;

ALTER TABLE public.habit_categories
  DROP CONSTRAINT IF EXISTS habit_categories_layout_columns_check;

ALTER TABLE public.habit_categories
  ADD CONSTRAINT habit_categories_layout_columns_check
  CHECK (layout_columns IN (1, 2, 3));

-- 9) Enforce a transaction-safe daily AI quota per authenticated user.

-- The advisory transaction lock prevents concurrent tabs/requests from racing
-- past the daily limit. A failed AI call still consumes one reservation.

-- The advisory transaction lock prevents concurrent tabs/requests from racing
-- past the daily limit. A failed AI call still consumes one reservation.
ALTER TABLE public.ai_runs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ai_runs_all_own ON public.ai_runs;
DROP POLICY IF EXISTS ai_runs_select_own ON public.ai_runs;
CREATE POLICY ai_runs_select_own ON public.ai_runs
  FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
REVOKE INSERT, UPDATE, DELETE ON public.ai_runs FROM authenticated;
GRANT SELECT ON public.ai_runs TO authenticated;
REVOKE ALL ON public.ai_runs FROM anon;

DROP FUNCTION IF EXISTS public.claim_personal_os_ai_run(text, integer);

CREATE OR REPLACE FUNCTION public.claim_personal_os_ai_run(p_kind text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $ai_quota$
DECLARE
  v_user_id uuid := auth.uid();
  v_day_start timestamptz;
  v_count integer;
  v_run_id uuid;
  v_daily_limit constant integer := 30;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_kind IS NULL OR p_kind NOT IN ('chat', 'briefing') THEN
    RAISE EXCEPTION 'Invalid AI run kind';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(v_user_id::text, 0));

  v_day_start := date_trunc('day', now() AT TIME ZONE 'America/Bogota')
                 AT TIME ZONE 'America/Bogota';

  SELECT count(*)::integer
    INTO v_count
    FROM public.ai_runs
   WHERE user_id = v_user_id
     AND run_at >= v_day_start;

  IF v_count >= v_daily_limit THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.ai_runs(user_id, run_at, kind)
  VALUES (v_user_id, now(), p_kind)
  RETURNING id INTO v_run_id;

  RETURN v_run_id;
END
$ai_quota$;

REVOKE ALL ON FUNCTION public.claim_personal_os_ai_run(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_personal_os_ai_run(text) TO authenticated;
