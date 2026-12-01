package com.riwiswell.personalos;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Checks the public Personal OS release feed and hands downloaded APK updates
 * to Android's package installer. Android must still show its confirmation UI.
 */
final class AppUpdater {
    private static final String RELEASE_API =
            "https://api.github.com/repos/riwiswell/pos/releases/tags/android-latest";
    private static final String PREFS = "personal_os_updates";
    private static final String PREF_DOWNLOAD_ID = "download_id";
    private static final String PREF_PENDING_INSTALL = "pending_install";
    private static final String PREF_PERMISSION_PROMPTED = "install_permission_prompted";
    private static final int UNKNOWN_SOURCES_REQUEST = 4128;

    private final Activity activity;
    private final SharedPreferences preferences;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final DownloadManager downloadManager;
    private boolean updateDialogShown;
    private boolean receiverRegistered;

    private final BroadcastReceiver downloadReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (!DownloadManager.ACTION_DOWNLOAD_COMPLETE.equals(intent.getAction())) return;
            long completedId = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L);
            long expectedId = preferences.getLong(PREF_DOWNLOAD_ID, -1L);
            if (completedId == expectedId) handleCompletedDownload(completedId);
        }
    };

    AppUpdater(Activity activity) {
        this.activity = activity;
        this.preferences = activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        this.downloadManager = (DownloadManager) activity.getSystemService(Context.DOWNLOAD_SERVICE);

        IntentFilter filter = new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
        if (Build.VERSION.SDK_INT >= 33) {
            activity.registerReceiver(downloadReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            activity.registerReceiver(downloadReceiver, filter);
        }
        receiverRegistered = true;
    }

    void checkForUpdate() {
        ExecutorService executor = Executors.newSingleThreadExecutor();
        executor.execute(() -> {
            try {
                UpdateInfo update = fetchLatestUpdate();
                if (update == null || update.versionCode <= getInstalledVersionCode()) return;
                mainHandler.post(() -> showUpdateDialog(update));
            } catch (Exception ignored) {
                // Updates are best-effort; a temporary network/API failure must
                // never prevent the user from opening POS.
            }
        });
        executor.shutdown();
    }

    void resumePendingInstall() {
        long pendingId = preferences.getLong(PREF_PENDING_INSTALL, -1L);
        if (pendingId <= 0) {
            long downloadId = preferences.getLong(PREF_DOWNLOAD_ID, -1L);
            if (downloadId <= 0) return;

            DownloadManager.Query query = new DownloadManager.Query().setFilterById(downloadId);
            try (android.database.Cursor cursor = downloadManager.query(query)) {
                if (cursor == null || !cursor.moveToFirst()) return;
                int status = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                if (status == DownloadManager.STATUS_SUCCESSFUL) {
                    preferences.edit().putLong(PREF_PENDING_INSTALL, downloadId).apply();
                    pendingId = downloadId;
                } else if (status == DownloadManager.STATUS_FAILED) {
                    preferences.edit().remove(PREF_DOWNLOAD_ID).apply();
                    return;
                } else {
                    return;
                }
            }
        }

        if (Build.VERSION.SDK_INT >= 26
                && !activity.getPackageManager().canRequestPackageInstalls()) {
            // Ask once. When the user returns from Android settings, MainActivity
            // calls this method again and the system installer opens automatically.
            if (!preferences.getBoolean(PREF_PERMISSION_PROMPTED, false)) {
                preferences.edit().putBoolean(PREF_PERMISSION_PROMPTED, true).apply();
                try {
                    Intent settingsIntent = new Intent(
                            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            Uri.parse("package:" + activity.getPackageName()));
                    activity.startActivityForResult(settingsIntent, UNKNOWN_SOURCES_REQUEST);
                    Toast.makeText(activity,
                            "Autoriza a Personal OS a instalar actualizaciones y vuelve a la aplicación.",
                            Toast.LENGTH_LONG).show();
                } catch (Exception error) {
                    Toast.makeText(activity,
                            "Android debe permitir a Personal OS instalar actualizaciones.",
                            Toast.LENGTH_LONG).show();
                }
            }
            return;
        }

        installDownloadedUpdate(pendingId);
    }

    void close() {
        if (receiverRegistered) {
            try {
                activity.unregisterReceiver(downloadReceiver);
            } catch (IllegalArgumentException ignored) {
                // Already unregistered during activity teardown.
            }
            receiverRegistered = false;
        }
    }

    private UpdateInfo fetchLatestUpdate() throws Exception {
        JSONObject release = readJson(RELEASE_API);
        JSONArray assets = release.optJSONArray("assets");
        if (assets == null) return null;

        String metadataUrl = null;
        String apkUrl = null;
        for (int i = 0; i < assets.length(); i++) {
            JSONObject asset = assets.getJSONObject(i);
            String name = asset.optString("name", "");
            if ("latest.json".equalsIgnoreCase(name)) {
                metadataUrl = asset.optString("browser_download_url", null);
            } else if ("PersonalOS.apk".equalsIgnoreCase(name)) {
                apkUrl = asset.optString("browser_download_url", null);
            }
        }
        if (metadataUrl == null || apkUrl == null) return null;

        JSONObject metadata = readJson(metadataUrl);
        long versionCode = metadata.optLong("versionCode", 0L);
        if (versionCode <= 0L) return null;

        String versionName = metadata.optString("versionName", "Nueva versión");
        String resolvedApkUrl = metadata.optString("apkUrl", apkUrl);
        if (resolvedApkUrl == null || !resolvedApkUrl.startsWith("https://")) return null;

        return new UpdateInfo(versionCode, versionName, resolvedApkUrl);
    }

    private JSONObject readJson(String address) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(address).openConnection();
        connection.setRequestMethod("GET");
        connection.setConnectTimeout(10000);
        connection.setReadTimeout(15000);
        connection.setRequestProperty("User-Agent", "PersonalOS-Android");
        connection.setRequestProperty("Accept", "application/vnd.github+json, application/json");
        connection.setInstanceFollowRedirects(true);
        try {
            int status = connection.getResponseCode();
            if (status < 200 || status >= 300) {
                throw new IllegalStateException("Release endpoint returned HTTP " + status);
            }
            try (InputStream stream = connection.getInputStream();
                 BufferedReader reader = new BufferedReader(
                         new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                StringBuilder body = new StringBuilder();
                String line;
                while ((line = reader.readLine()) != null) body.append(line);
                return new JSONObject(body.toString());
            }
        } finally {
            connection.disconnect();
        }
    }

    private long getInstalledVersionCode() {
        try {
            PackageInfo info = activity.getPackageManager().getPackageInfo(activity.getPackageName(), 0);
            if (Build.VERSION.SDK_INT >= 28) return info.getLongVersionCode();
            //noinspection deprecation
            return info.versionCode;
        } catch (Exception ignored) {
            return 1L;
        }
    }

    private void showUpdateDialog(UpdateInfo update) {
        if (activity.isFinishing() || activity.isDestroyed() || updateDialogShown) return;
        updateDialogShown = true;
        new AlertDialog.Builder(activity)
                .setTitle("Actualización disponible")
                .setMessage("Personal OS " + update.versionName
                        + " está disponible. Descargaremos la nueva versión y Android te pedirá confirmar la instalación.")
                .setPositiveButton("Descargar actualización", (dialog, which) -> downloadUpdate(update))
                .setNegativeButton("Más tarde", (dialog, which) -> dialog.dismiss())
                .setOnCancelListener(dialog -> updateDialogShown = false)
                .show();
    }

    private void downloadUpdate(UpdateInfo update) {
        try {
            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(update.apkUrl));
            request.setTitle("Actualización de Personal OS");
            request.setDescription("Descargando " + update.versionName);
            request.setMimeType("application/vnd.android.package-archive");
            request.setNotificationVisibility(
                    DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            request.setAllowedOverMetered(true);
            request.setAllowedOverRoaming(false);
            request.setDestinationInExternalFilesDir(
                    activity, Environment.DIRECTORY_DOWNLOADS, "PersonalOS-update.apk");

            long id = downloadManager.enqueue(request);
            preferences.edit()
                    .putLong(PREF_DOWNLOAD_ID, id)
                    .remove(PREF_PENDING_INSTALL)
                    .apply();
            Toast.makeText(activity, "Descarga iniciada. Android solicitará confirmar la instalación.", Toast.LENGTH_LONG).show();
        } catch (Exception error) {
            Toast.makeText(activity, "No se pudo descargar la actualización.", Toast.LENGTH_LONG).show();
        }
    }

    private void handleCompletedDownload(long downloadId) {
        DownloadManager.Query query = new DownloadManager.Query().setFilterById(downloadId);
        try (android.database.Cursor cursor = downloadManager.query(query)) {
            if (cursor == null || !cursor.moveToFirst()) return;
            int status = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
            if (status == DownloadManager.STATUS_SUCCESSFUL) {
                preferences.edit().putLong(PREF_PENDING_INSTALL, downloadId).apply();
                mainHandler.post(this::resumePendingInstall);
            } else if (status == DownloadManager.STATUS_FAILED) {
                preferences.edit().remove(PREF_DOWNLOAD_ID).remove(PREF_PENDING_INSTALL).apply();
                mainHandler.post(() ->
                        Toast.makeText(activity, "La descarga falló. Puedes volver a intentarlo al abrir POS.", Toast.LENGTH_LONG).show());
            }
        } catch (Exception ignored) {
            // Leave the download available for inspection from Android's Downloads UI.
        }
    }

    private void installDownloadedUpdate(long downloadId) {
        Uri apkUri = downloadManager.getUriForDownloadedFile(downloadId);
        if (apkUri == null) return;

        if (Build.VERSION.SDK_INT >= 26
                && !activity.getPackageManager().canRequestPackageInstalls()) {
            try {
                Intent settingsIntent = new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + activity.getPackageName()));
                activity.startActivityForResult(settingsIntent, UNKNOWN_SOURCES_REQUEST);
                Toast.makeText(activity,
                        "Autoriza a Personal OS a instalar actualizaciones y vuelve a la aplicación.",
                        Toast.LENGTH_LONG).show();
            } catch (Exception error) {
                Toast.makeText(activity,
                        "Android debe permitir la instalación de aplicaciones desde esta fuente.",
                        Toast.LENGTH_LONG).show();
            }
            return;
        }

        Intent installer = new Intent(Intent.ACTION_VIEW);
        installer.setDataAndType(apkUri, "application/vnd.android.package-archive");
        installer.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        installer.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            activity.startActivity(installer);
            preferences.edit()
                    .remove(PREF_PENDING_INSTALL)
                    .remove(PREF_DOWNLOAD_ID)
                    .remove(PREF_PERMISSION_PROMPTED)
                    .apply();
        } catch (Exception error) {
            Toast.makeText(activity,
                    "Android no pudo abrir el instalador. Revisa la descarga e inténtalo de nuevo.",
                    Toast.LENGTH_LONG).show();
        }
    }

    private static final class UpdateInfo {
        final long versionCode;
        final String versionName;
        final String apkUrl;

        UpdateInfo(long versionCode, String versionName, String apkUrl) {
            this.versionCode = versionCode;
            this.versionName = versionName;
            this.apkUrl = apkUrl;
        }
    }
}
