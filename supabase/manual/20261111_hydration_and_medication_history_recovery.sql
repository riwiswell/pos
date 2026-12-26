-- SECURITY: sanitized legacy file; no data mutation is performed.
-- This legacy one-time recovery/diagnostic script was sanitized because the original contained private health records and personal identifiers. It is intentionally a no-op. Existing hydration and medication records remain in the database. Use a private, access-controlled backup for disaster recovery; do not commit user-specific health records or identifiers to this public repository.
DO $$
BEGIN
  RAISE NOTICE 'This legacy script has been sanitized and does not modify data.';
END
$$;
