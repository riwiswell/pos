# POS external platform integrations

## Current scope

- Steam: user-specific OpenID 2.0 profile linking, public owned-games library and achievement data.
- Strava: user-specific OAuth 2.0 read-only activity sync. The Worker encrypts access and refresh tokens with AES-GCM. Imported activity rows contain only sport type, date, distance and moving time.
- PlayStation Network: not enabled. Sony does not publish a third-party trophy API. POS will not collect PSN passwords or reuse PlayStation App session tokens.
- Nintendo: not enabled. Nintendo does not publish a documented public third-party API for Switch play history. POS will not rely on private endpoints or collect Nintendo passwords.

## Database

Apply supabase/migrations/20261225015000_external_platform_connections.sql to the original POS Supabase project eutrhjvdyrakrxmjemut only. The tables are server-only: RLS is enabled, client-role grants are revoked, and service_role is the only database role granted access.

Do not apply this migration to the unused migration-target project.

## Cloudflare Worker secrets

Steam:
- STEAM_API_KEY (existing server-side Steam Web API key).

Strava:
- STRAVA_CLIENT_ID
- STRAVA_CLIENT_SECRET
- STRAVA_TOKEN_ENCRYPTION_KEY (random secret; keep stable, because changing it makes previously encrypted tokens unreadable).

Create a Strava API application at https://www.strava.com/settings/api. Set its Authorization Callback Domain to the POS Worker host. The exact redirect URI used by POS is:

https://pos.riwiswell.workers.dev/api/strava/callback

Strava starts new applications in single-player mode. The app owner must first connect the account used for testing and request expanded access from the Strava API settings before other POS users can connect. The app must retain only the read scope needed for personal activity totals: activity:read_all.

## Steam linking

Each POS user connects Steam from Ocio → Videojuegos. Steam OpenID returns the public SteamID. POS never receives a Steam password and stores no Steam session token. Game details must be visible to Steam's Web API for automatic library and achievement reads.

## Release sequence

1. Review this PR and pass GitHub quality / database checks.
2. Apply the additive migration manually to the original POS Supabase project.
3. Add the Strava Worker secrets above.
4. Register the exact Strava callback host and connect the owner account for test mode.
5. Deploy the Worker and verify a Steam connection and one Strava sync before enabling the UI for all users.

PlayStation and Nintendo should only be enabled after a stable, consent-based, user-specific integration path is verified.
