-- SECURITY: sanitized legacy script; no data mutation is performed.
-- This one-time stock/dose repair contained private medication and dose history. It has been sanitized and must not be re-run. The current medication records and inventory in Supabase are unchanged by this repository edit. Use private, access-controlled backups for recovery.
DO $$
BEGIN
  RAISE NOTICE 'This legacy script has been sanitized and does not modify data.';
END
$$;
