# Personal OS para Android

Personal OS es un contenedor Android nativo para la aplicación web de POS.

- Identificador: `com.riwiswell.personalos`
- Nombre: `Personal OS`
- Aplicación web: `https://pos.riwiswell.workers.dev`
- SDK objetivo: Android 15 / API 35
- SDK mínimo: Android 7.0 / API 24

La aplicación abre la versión web publicada para conservar la misma cuenta y los datos alojados en el backend actual. JavaScript, almacenamiento DOM, cookies y selección de archivos están habilitados para el inicio de sesión y la carga de fotografías/documentos. Los enlaces externos se abren en el navegador del teléfono.

## Actualizaciones

Al abrir la app, `AppUpdater` consulta la publicación pública `android-latest`. Si encuentra un `versionCode` superior, ofrece descargar el APK, lo descarga con Android Download Manager y abre el instalador del sistema. **Android exige que el usuario confirme la instalación** para APK distribuidos fuera de Google Play; no se intenta eludir esa protección.

Las mejoras del sitio web (pantallas, módulos, estilos y lógica web) siguen publicándose en el servidor y aparecen al abrir POS. El actualizador nativo solo se necesita para cambios del contenedor Android.

## Firma permanente de producción (requerida una sola vez)

No se debe usar la firma de depuración de Gradle para publicar versiones: cambia entre los agentes efímeros de CI y Android no podría instalar la siguiente compilación sobre la anterior.

1. Genera una clave privada JKS en un equipo seguro y guarda una copia de respaldo cifrada:
   ```bash
   keytool -genkeypair -v -keystore personalos-release.jks -alias personalos -keyalg RSA -keysize 4096 -validity 10000 -storetype JKS
   ```
2. Convierte el archivo a Base64:
   - macOS/Linux: `base64 -w 0 personalos-release.jks`
   - PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("personalos-release.jks"))`
3. En GitHub, abre **Settings → Secrets and variables → Actions → New repository secret** y crea estos cuatro secretos:
   - `POS_ANDROID_KEYSTORE_BASE64`: contenido Base64 del archivo JKS.
   - `POS_ANDROID_KEYSTORE_PASSWORD`: contraseña del almacén.
   - `POS_ANDROID_KEY_ALIAS`: `personalos` (o el alias elegido).
   - `POS_ANDROID_KEY_PASSWORD`: contraseña de la clave.
4. Conserva la clave JKS y las contraseñas en un gestor seguro. No las subas al repositorio, no las pongas en el código y no las compartas en issues.

El workflow compila una versión de prueba cuando esos secretos no están disponibles, pero **no publica ni reemplaza el APK estable**. Cuando los cuatro secretos están configurados, compila un APK Release firmado, incrementa `versionCode` con el número de ejecución de GitHub Actions y publica `PersonalOS.apk` junto con `latest.json`.

## Migración desde el APK de depuración

Las versiones de depuración anteriores se firmaron con una clave efímera de CI. No es posible firmar la nueva versión con la misma identidad privada. Por eso, la primera instalación del APK Release permanente requiere desinstalar el APK de depuración e instalar una vez el Release. Los datos sincronizados en el backend permanecen; Android puede borrar la sesión local y será necesario iniciar sesión nuevamente. Después de esa transición, las versiones futuras conservarán la firma y podrán instalarse como actualizaciones.

## Compilación local

```bash
python -m pip install Pillow
python android/scripts/generate_launcher_icon.py
gradle --no-daemon -p android assembleDebug
```

El APK de prueba queda en `android/app/build/outputs/apk/debug/app-debug.apk`.
