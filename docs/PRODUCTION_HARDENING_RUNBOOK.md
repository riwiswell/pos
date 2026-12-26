# POS · Procedimiento seguro de endurecimiento de producción

**Proyecto exclusivo:** Supabase/Lovable original `eutrhjvdyrakrxmjemut`.

**No usar:** `zavxenmtlxmykkcoordr` (proyecto alternativo inactivo).

Este documento es una guía operativa; no ejecuta cambios por sí mismo. La conexión de automatización actual no dispone de permisos sobre la base original, por lo que el SQL debe ejecutarlo el propietario en el SQL Editor de Lovable.

## 1. Antes de ejecutar SQL

1. Confirma en el panel que el proyecto activo sea `eutrhjvdyrakrxmjemut`.
2. Comprueba que exista un respaldo reciente y que se pueda descargar. Conserva el original fuera del proyecto.
3. No ejecutes `supabase db push`, no restaures encima de la base activa y no elimines los buckets `database_export_10_11_26` / `database_export_11_11_26` hasta verificar sus objetos y sus copias externas.
4. Verifica que la migración `20261225040000_sports_manual_and_annual_renewal.sql` ya fue ejecutada y que los 49 registros históricos esperados están presentes. La importación del archivo ya no usa correo personal: filtra con `current_setting('pos.owner_user_id', true)`. Si una instalación nueva necesita importar esos registros, esa importación debe realizarse desde una sesión privada que identifique explícitamente el UUID propietario; no publiques el UUID ni el historial.

## 2. SQL que entrega esta PR

Después de verificar las precondiciones, ejecuta el contenido de:

`supabase/migrations/20261225050000_notification_and_data_integrity_hardening.sql`

El script es aditivo, conserva el historial de trabajos de notificación y no elimina dosis, alarmas, citas ni movimientos. Sus cambios más sensibles son:

- Los avisos pendientes con más de 15 minutos de retraso pasan a `cancelled` y los trabajos en estado `processing` con una concesión caducada pasan a `failed`; se conservan sus filas.
- Las dosis `pending` / `snoozed` de más de 7 días pasan a `unconfirmed`, nunca a `taken` ni a `skipped`. No se contabilizan como consumo ni descuentan inventario.
- Se corrigen columnas faltantes para `updated_at`.
- Se refuerza el acceso de solo lectura al libro de XP desde el cliente.
- Se protege `ai_runs` y se crea un RPC de reserva atómica de IA con máximo fijo de 30 consultas combinadas al día por usuario (America/Bogota).
- Se crean índices B-tree que falten para las columnas iniciales de las claves foráneas públicas, sin duplicar índices equivalentes.

No ejecutes otra vez una migración ya registrada ni ejecutes `supabase db push` para resolver el desfase del registro histórico. Si aparece un error, detente y conserva el mensaje exacto; no intentes reparar con `DROP` / `TRUNCATE` / reset.

## 3. Activar avisos en segundo plano

Solo después de completar y validar el SQL:

1. En Cloudflare Workers → Worker `pos`, agrega `SUPABASE_SECRET_KEY` como secreto privado, o conserva/configura `SUPABASE_SERVICE_ROLE_KEY` si usas la clave legacy. Nunca pongas ese valor en Git, `wrangler.jsonc`, `.env.example` ni en un chat.
2. Mantén `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` y `VAPID_SUBJECT`.
3. Revisa las métricas del Worker: el cron debe dejar de terminar con 0 ms y debe procesar solo trabajos dentro de la ventana reciente.
4. Prueba primero una alarma de pocos minutos y un recordatorio de dosis de prueba. Confirma que se marque `sent` una sola vez. Luego prueba una cancelación y verifica que el trabajo quede `cancelled`.

La nueva cola limita cada ejecución a 10 trabajos, usa reclamación condicional para evitar doble procesamiento y aplica un máximo de 5 reintentos. No actives el Worker antes de la limpieza SQL: el objetivo es que nunca se reenvíen avisos antiguos durante una recuperación.

## 4. Conexiones externas

Para habilitar Steam / Strava se requiere además la migración `20261225015000_external_platform_connections.sql` (solo si no existe ya en el proyecto original) y la versión del Worker que contiene las rutas de integración.

Configura como secretos/variables del Worker, según los servicios que realmente vayas a usar:

- `STRAVA_CLIENT_ID`, `STRAVA_CLIENT_SECRET`, `STRAVA_TOKEN_ENCRYPTION_KEY`.
- `STEAM_SECONDARY_OWNER_EMAIL`, `STEAM_SECONDARY_PROFILE_ID` y opcionalmente `STEAM_SECONDARY_ACCOUNT_LABEL`.
- Para endpoints heredados, `STEAM_PRIMARY_PROFILE_ID` y `STEAM_PRIMARY_ACCOUNT_LABEL`.
- `CHESS_USERNAME` para el perfil de Chess.com.

No publiques estos valores. Strava necesita además el callback `https://pos.riwiswell.workers.dev/api/strava/callback` y que la aplicación propietaria esté habilitada para el nivel de acceso deseado.

## 5. Aplicación Android

El código ahora verifica el digest SHA-256 que GitHub publica para el APK antes de abrir el instalador. Los nuevos releases firmados también publican `latest.json` con número de versión y hash.

El último build comprobado en GitHub Actions detectó que faltaba la firma privada de producción y, por tanto, solo prepara un APK de prueba/debug. Para publicar una actualización directa compatible con la instalación existente, configura en GitHub Actions los secretos `POS_ANDROID_KEYSTORE_BASE64`, `POS_ANDROID_KEYSTORE_PASSWORD`, `POS_ANDROID_KEY_ALIAS` y `POS_ANDROID_KEY_PASSWORD` usando exactamente el keystore de firma que ya utiliza la app instalada. No sustituyas ese keystore por uno nuevo.

La app WebView aún no tiene FCM nativo. Los avisos remotos cuando la aplicación Android está cerrada requieren una integración Firebase/FCM y prueba en dispositivo; Web Push del navegador no sustituye esa integración.

## 6. Pendientes de auditoría que no se deben inventar

- Los kilómetros históricos de bicicleta requieren el archivo fuente que sí contenga distancias. Los archivos inspeccionados no incluían esas cifras; no se siembran ceros ni datos estimados.
- Las 47 FK sin índice se abordan con índices faltantes automáticos; las relaciones entre usuarios requieren primero un inventario de datos cruzados antes de añadir restricciones compuestas.
- Los buckets de respaldo requieren inspección de objetos y verificación de descarga antes de decidir conservarlos o retirarlos.
- La historia anterior de Git sigue siendo pública aunque los archivos actuales se hayan saneado. El secreto de sincronización de la tienda debe rotarse tanto en el emisor como en la base original. Una reescritura de historia pública requeriría coordinación separada con todos los clones y PR abiertos.
