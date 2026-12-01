# Personal OS para Android

Personal OS comparte la misma aplicación web y base de datos, pero ofrece dos formas de distribución para Android:

- Identificador: `com.riwiswell.personalos`
- Nombre: `Personal OS`
- Aplicación web: `https://pos.riwiswell.workers.dev`
- SDK objetivo: Android 15 / API 35
- SDK mínimo: Android 7.0 / API 24

La aplicación web permanece en el servidor. Los cambios de pantallas, módulos, estilos y lógica web llegan al abrir POS, sin reconstruir el instalador.

## Dos canales de distribución

### APK directo

La variante `direct` comprueba la publicación pública `android-latest` cada vez que se abre. Si encuentra un `versionCode` superior, avisa, descarga el APK con Android Download Manager y abre el instalador del sistema.

Android exige que el usuario confirme cada instalación de un APK externo. Por tanto, este canal evita buscar y descargar manualmente cada instalador, pero no puede instalar actualizaciones en silencio ni eludir la confirmación de Android.

La variante directa incluye `REQUEST_INSTALL_PACKAGES` únicamente en su manifiesto de producto; este permiso no se incluye en la versión de Google Play.

### Google Play

La variante `play` genera el archivo `PersonalOS-Play.aab`. Se sube a Play Console como App Bundle. Una vez publicada y cuando los usuarios instalan desde Google Play, la tienda gestiona las actualizaciones según la configuración de actualización automática de cada usuario. No necesita el actualizador de APK ni el permiso para instalar paquetes externos.

El workflow prepara el App Bundle, pero no puede publicarlo en una cuenta Play Console que todavía no esté vinculada y autorizada. La primera publicación requiere completar la ficha de tienda, la clasificación de contenido, la sección de seguridad de datos, las pruebas requeridas y el envío inicial desde Play Console.

## Firma permanente (requerida una sola vez)

No se debe usar la firma de depuración de Gradle para publicar versiones: cambia entre los agentes efímeros de CI y Android no podría instalar la siguiente compilación sobre la anterior.

1. Genera una clave JKS en un equipo seguro y guarda una copia de respaldo cifrada:
   ```bash
   keytool -genkeypair -v -keystore personalos-upload.jks -alias personalos -keyalg RSA -keysize 4096 -validity 10000 -storetype JKS
   ```
2. Convierte el archivo a Base64:
   - macOS/Linux: `base64 -w 0 personalos-upload.jks`
   - PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("personalos-upload.jks"))`
3. En GitHub, abre **Settings → Secrets and variables → Actions → New repository secret** y crea estos cuatro secretos:
   - `POS_ANDROID_KEYSTORE_BASE64`: contenido Base64 del archivo JKS.
   - `POS_ANDROID_KEYSTORE_PASSWORD`: contraseña del almacén.
   - `POS_ANDROID_KEY_ALIAS`: `personalos` (o el alias elegido).
   - `POS_ANDROID_KEY_PASSWORD`: contraseña de la clave.
4. Conserva el JKS y las contraseñas en un gestor seguro. No los subas al repositorio ni los compartas en issues.

La misma clave firma el APK directo y actúa como clave de carga para el App Bundle. En Play Console, activa **Play App Signing** y registra esta clave como upload key. Google Play administra la clave final con la que firma los APK que distribuye a los usuarios.

## Publicación automática en Google Play

Para que GitHub publique cada nueva versión en Play Console sin subir el AAB a mano:

1. Crea la ficha de Personal OS en Play Console y realiza la **primera carga manual** del App Bundle para registrar el paquete `com.riwiswell.personalos`. Completa los requisitos de la cuenta y del listado de tienda.
2. Habilita **Google Play Android Developer API** en un proyecto de Google Cloud.
3. Crea una cuenta de servicio y genera una clave JSON.
4. En Play Console, invita el correo de esa cuenta de servicio en **Usuarios y permisos** y dale acceso a Personal OS con permisos para administrar versiones en la pista elegida.
5. En los secretos de GitHub, agrega:
   - `PLAY_SERVICE_ACCOUNT_JSON`: contenido completo del archivo JSON de la cuenta de servicio.
   - `PLAY_TRACK`: `internal` para pruebas iniciales. Cuando la app esté validada y preparada para producción, cambia el valor a `production`.

Cuando `PLAY_SERVICE_ACCOUNT_JSON` está configurado, cada cambio Android que llegue a `main` compila el App Bundle y lo carga a la pista configurada. La pista predeterminada es `internal`; así no se publica de inmediato a todos los usuarios. La primera carga y la configuración de Play Console siguen requiriendo intervención de un administrador.

Cuando esos secretos no estén disponibles, el workflow compila variantes de prueba, pero no publica ni reemplaza el APK público. Con los secretos configurados compila el APK directo firmado, el App Bundle para Play y metadatos de versión. El `versionCode` aumenta con cada ejecución del workflow.

## Migración inicial

El APK de depuración distribuido anteriormente se firmó con una clave temporal de CI. No se puede actualizar sobre él con otra firma. La primera instalación del APK firmado permanente requiere desinstalar el APK de depuración e instalar la nueva versión. Los datos sincronizados en el backend permanecen, aunque Android puede borrar la sesión local y será necesario iniciar sesión nuevamente.

Al pasar del canal APK directo a Google Play puede ser necesaria otra transición: Play App Signing puede usar un certificado de distribución diferente al del APK directo. Conviene elegir Play como canal definitivo para los usuarios que necesiten actualizaciones automáticas administradas por la tienda.

## Compilación local

```bash
python -m pip install Pillow
python android/scripts/generate_launcher_icon.py
gradle --no-daemon -p android assembleDirectDebug bundlePlayDebug
```

Los artefactos de prueba quedan en:

- `android/app/build/outputs/apk/direct/debug/app-direct-debug.apk`
- `android/app/build/outputs/bundle/playDebug/app-play-debug.aab`
