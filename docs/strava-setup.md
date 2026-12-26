# Activar Strava en POS

La interfaz y los endpoints OAuth de Strava están incluidos en POS. Para habilitar la conexión:

1. Crea una aplicación en https://www.strava.com/settings/api (Strava indica que crear una aplicación requiere una suscripción).
2. En **Authorization Callback Domain**, registra `pos.riwiswell.workers.dev`.
3. En el proyecto Supabase ORIGINAL de POS (`eutrhjvdyrakrxmjemut`), ejecuta el SQL de `supabase/migrations/20261226120000_strava_accounts.sql` desde SQL Editor.
4. Configura estos secretos en el Worker `pos`:
   - `STRAVA_CLIENT_ID`
   - `STRAVA_CLIENT_SECRET`
   - `STRAVA_TOKEN_ENCRYPTION_KEY` (genera un valor aleatorio largo; por ejemplo, `openssl rand -base64 48`).
5. En la configuración de la aplicación Strava, aumenta la capacidad de atletas. Las aplicaciones nuevas empiezan en modo de una sola cuenta; se puede solicitar capacidad para 10 y, para superar 10 atletas, Strava exige revisión de la aplicación.

Los tokens de acceso y renovación se cifran con AES-GCM en el Worker. Cada autorización queda vinculada al usuario de POS que inició el flujo. La sincronización es de solo lectura: importa el historial disponible (hasta 5.000 actividades por pasada (puedes continuar en varias pasadas desde Integraciones)) y lo inserta/actualiza en `sport_activities` con `source='strava'`, sin duplicados. Al desconectar, se revoca el permiso y se conserva el historial ya importado.

No guardes Client Secret ni tokens en el código, en el navegador, en commits ni en mensajes públicos.
