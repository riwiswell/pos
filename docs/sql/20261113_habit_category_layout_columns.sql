-- SUPERSEDED: Legacy manual script superseded by supabase/migrations/20261225050000_notification_and_data_integrity_hardening.sql. This file is intentionally a no-op to avoid reintroducing the obsolete 1/2-column constraint. The tracked migration supports 1, 2 or 3 columns and preserves existing category preferences.
-- Do not execute or reapply this historical SQL file.
DO $$
BEGIN
  RAISE NOTICE 'No changes applied: see supabase/migrations/20261225050000_notification_and_data_integrity_hardening.sql.';
END
$$;
