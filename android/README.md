# Personal OS para Android

Este proyecto genera el APK Android de Personal OS como contenedor nativo ligero.

- Identificador: `com.riwiswell.personalos`
- Nombre: `Personal OS`
- Aplicación web: `https://pos.riwiswell.workers.dev`
- SDK objetivo: Android 15 / API 35
- SDK mínimo: Android 7.0 / API 24

La aplicación abre la versión web publicada para conservar la misma cuenta y los datos alojados en el backend actual. JavaScript, almacenamiento DOM, cookies y selección de archivos están habilitados para el inicio de sesión y la carga de fotografías/documentos. Los enlaces externos se abren en el navegador del teléfono.

## Compilación

Desde el repositorio:

```bash
python -m pip install Pillow
python android/scripts/generate_launcher_icon.py
gradle --no-daemon -p android assembleDebug
```

El APK de instalación queda en `android/app/build/outputs/apk/debug/app-debug.apk`.

El workflow `.github/workflows/android-apk.yml` compila y publica el APK cuando los cambios Android llegan a `main`. El enlace público de descarga utiliza la etiqueta `android-latest`.
