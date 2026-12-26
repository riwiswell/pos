-- SECURITY: sanitized legacy file; no data mutation is performed.
-- This legacy one-time recovery script was sanitized because the original contained private health records and personal identifiers. It is intentionally a no-op and must not be used to reconstruct data. Existing medication and stock records remain in the database; use a private, access-controlled backup for disaster recovery. Never store user-specific doses, schedules, medication names, or identifiers in this public repository.
DO $$
BEGIN
  RAISE NOTICE 'This legacy script has been sanitized and does not modify data.';
END
$$;
