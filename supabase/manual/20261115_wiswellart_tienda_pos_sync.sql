-- SECURITY: sanitized legacy script; no data mutation is performed.
-- This legacy setup script contained private user/category/account identifiers and a webhook-secret hash. It has been sanitized and must not be re-run. The existing POS bridge configuration/function in Supabase is not changed by this repository edit. Rotate the shared webhook secret in both the sender and the private configuration before relying on it again.
DO $$
BEGIN
  RAISE NOTICE 'This legacy script has been sanitized and does not modify data.';
END
$$;
