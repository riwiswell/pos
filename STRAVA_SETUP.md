# POS · Strava y conexiones externas

## Base de datos

Ejecutar las migraciones en el proyecto POS original `eutrhjvdyrakrxmjemut`, nunca en el proyecto alternativo:

1. `20261225015000_external_platform_connections.sql`
2. `20261225040000_sports_manual_and_annual_renewal.sql` (ya ejecutada y verificada en la base de producción, según la confirmación del propietario).

La primera crea las tablas privadas para OAuth de Strava y otras conexiones. La segunda crea el historial unificado `sport_activities`, conserva los 49 registros históricos importados y permite registrar actividad manual.



La migración deportiva elimina cualquier correo personal escrito en el SQL. La importación de datos históricos requiere un UUID propietario configurado de forma privada en la sesión SQL mediante `pos.owner_user_id`; nunca sustituyas esto por un correo ni guardes el UUID en el repositorio. En la base original, los 49 registros ya fueron reportados como importados y verificados antes de esta limpieza del código.

## Secretos del Worker de Cloudflare

Configurar los siguientes secretos en el Worker `pos`:

- `STRAVA_CLIENT_ID`
- `STRAVA_CLIENT_SECRET`
- `STRAVA_TOKEN_ENCRYPTION_KEY` — secreto aleatorio, estable y no reutilizable en otro entorno. Cambiarlo impediría descifrar tokens ya almacenados.

El Worker necesita además `SUPABASE_SECRET_KEY` o `SUPABASE_SERVICE_ROLE_KEY` como secreto privado de Cloudflare. En el Worker actual ambas claves están ausentes, por lo que cron, suscripciones push y las rutas privadas de integración se detienen de forma segura. Añade la clave solo después de ejecutar y revisar la migración de endurecimiento descrita en `docs/PRODUCTION_HARDENING_RUNBOOK.md`. No poner ningún secreto en el navegador, en Git ni en `wrangler.jsonc`.

## Steam · biblioteca secundaria (opcional)

La autorización de la biblioteca secundaria ya no contiene el correo del propietario dentro del código público. Si se necesita habilitarla, configura en el Worker de Cloudflare el secreto `STEAM_SECONDARY_OWNER_EMAIL` con el correo que debe estar autorizado. Si el secreto está vacío, POS bloquea esa ruta (comportamiento seguro por defecto).

No guardes ese correo en `.env.example`, en una migración SQL ni en el repositorio. El identificador de Steam de la biblioteca secundaria continúa siendo un dato de configuración del servidor.

Configura también `STEAM_SECONDARY_PROFILE_ID` y, opcionalmente, `STEAM_SECONDARY_ACCOUNT_LABEL` como secretos/variables del Worker. Los endpoints heredados pueden usar `STEAM_PRIMARY_PROFILE_ID` y `STEAM_PRIMARY_ACCOUNT_LABEL`; el perfil de Chess.com se configura con `CHESS_USERNAME`. Ninguno de estos identificadores debe volver a quedar escrito en el código.

## Aplicación Strava

Crear la aplicación en https://www.strava.com/settings/api y establecer el dominio de callback en `pos.riwiswell.workers.dev`. URI exacta:

`https://pos.riwiswell.workers.dev/api/strava/callback`

Strava requiere que la cuenta propietaria/desarrolladora de la aplicación tenga una suscripción activa para crear y usar una aplicación Standard Tier. Los usuarios que conecten su cuenta a POS no necesitan suscribirse individualmente. Las aplicaciones nuevas comienzan en modo de un solo atleta; probar con la cuenta propietaria y solicitar el acceso Standard necesario para otros atletas.

POS solicita lectura de actividades (`activity:read_all`) y no publica ni modifica entrenamientos. Los tokens OAuth se cifran con AES-GCM en el Worker. La sincronización es idempotente: guarda el resumen de Strava y lo refleja en `sport_activities` con un identificador de origen único. Desconectar Strava conserva el historial ya importado.

## Comprobación

Después de configurar los secretos y desplegar:

1. Abrir Vida → Deportes.
2. Conectar Strava y autorizar el permiso de lectura.
3. Confirmar el regreso automático a Vida → Deportes.
4. Sincronizar y comprobar que los recorridos aparecen en el historial con fecha, distancia y duración.
5. Verificar que el objetivo anual de bicicleta y caminata usa esos registros y que repetir la sincronización no duplica actividades.
