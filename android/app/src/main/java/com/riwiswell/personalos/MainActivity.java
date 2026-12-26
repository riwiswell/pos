package com.riwiswell.personalos;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import java.io.OutputStream;
import java.io.FileOutputStream;
import java.io.File;
import android.provider.MediaStore;
import android.webkit.JavascriptInterface;
import android.util.Base64;
import android.os.Build;
import android.graphics.Bitmap;
import android.content.ContentValues;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

public class MainActivity extends Activity {
    private static final String HOME_URL = "https://pos.riwiswell.workers.dev/";
    private static final int FILE_CHOOSER_REQUEST = 4107;

    private WebView webView;
    private AppUpdater appUpdater;
    private ValueCallback<Uri[]> uploadCallback;
    private volatile boolean trustedPosPageLoaded;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Android 15 enforces edge-to-edge for apps targeting API 35.
        // Keep the immersive full-window background, but reserve system bars
        // and cutouts so the actual POS interface never sits behind them.
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);

        WindowInsetsControllerCompat systemBars =
                WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        systemBars.setAppearanceLightStatusBars(false);
        systemBars.setAppearanceLightNavigationBars(false);

        FrameLayout contentRoot = new FrameLayout(this);
        contentRoot.setBackgroundColor(Color.rgb(8, 13, 24));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.rgb(8, 13, 24));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);

        // Apply insets to the outer container, not to the WebView's own
        // drawing surface. This moves the whole web viewport below the clock,
        // signal, camera cutout and navigation area on all supported Androids.
        ViewCompat.setOnApplyWindowInsetsListener(contentRoot, (view, insets) -> {
            Insets safeArea = insets.getInsets(
                    WindowInsetsCompat.Type.systemBars()
                            | WindowInsetsCompat.Type.displayCutout()
            );
            Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
            view.setPadding(
                    safeArea.left,
                    safeArea.top,
                    safeArea.right,
                    Math.max(safeArea.bottom, ime.bottom)
            );
            return insets;
        });

        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.setAcceptCookie(true);
        cookieManager.setAcceptThirdPartyCookies(webView, true);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setLoadsImagesAutomatically(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);

        // Native file export is exposed only to the trusted POS page and accepts
        // a small allow-list of JSON backup/skin filenames.
        webView.addJavascriptInterface(new PersonalOSDownloadBridge(), "PersonalOSNative");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                trustedPosPageLoaded = isTrustedPosUrl(url);
                super.onPageStarted(view, url, favicon);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return routeUrl(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return routeUrl(Uri.parse(url));
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(
                    WebView view,
                    ValueCallback<Uri[]> filePathCallback,
                    FileChooserParams fileChooserParams
            ) {
                if (uploadCallback != null) uploadCallback.onReceiveValue(null);
                uploadCallback = filePathCallback;

                Intent intent = fileChooserParams.createIntent();
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                try {
                    startActivityForResult(intent, FILE_CHOOSER_REQUEST);
                    return true;
                } catch (ActivityNotFoundException error) {
                    uploadCallback = null;
                    Toast.makeText(
                            MainActivity.this,
                            "No se encontró una aplicación para seleccionar archivos.",
                            Toast.LENGTH_LONG
                    ).show();
                    return false;
                }
            }
        });

        webView.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(
                    String url,
                    String userAgent,
                    String contentDisposition,
                    String mimetype,
                    long contentLength
            ) {
                try {
                    DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
                    String cookies = CookieManager.getInstance().getCookie(url);
                    if (cookies != null) request.addRequestHeader("Cookie", cookies);
                    request.addRequestHeader("User-Agent", userAgent);
                    request.setMimeType(mimetype);
                    request.setTitle("Descarga de Personal OS");
                    request.setDescription("Descargando archivo…");
                    request.setNotificationVisibility(
                            DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED
                    );
                    String fileName = URLUtil.guessFileName(url, contentDisposition, mimetype);
                    request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName);
                    DownloadManager manager = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
                    manager.enqueue(request);
                    Toast.makeText(thisActivity(), "Descarga iniciada.", Toast.LENGTH_SHORT).show();
                } catch (Exception error) {
                    Toast.makeText(
                            MainActivity.this,
                            "No se pudo iniciar la descarga.",
                            Toast.LENGTH_LONG
                    ).show();
                }
            }
        });

        contentRoot.addView(
                webView,
                new FrameLayout.LayoutParams(
                        FrameLayout.LayoutParams.MATCH_PARENT,
                        FrameLayout.LayoutParams.MATCH_PARENT
                )
        );
        setContentView(contentRoot);
        ViewCompat.requestApplyInsets(contentRoot);

        if (savedInstanceState != null) {
            Bundle state = savedInstanceState.getBundle("webview_state");
            if (state != null) {
                webView.restoreState(state);
            } else {
                webView.loadUrl(HOME_URL);
            }
        } else {
            webView.loadUrl(HOME_URL);
        }

        // Check once whenever the user opens the app. Web content still updates
        // directly from the server; this only handles native APK updates.
        if ("direct".equals(BuildConfig.FLAVOR)) {
            appUpdater = new AppUpdater(this);
            appUpdater.checkForUpdate();
            appUpdater.resumePendingInstall();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (appUpdater != null) appUpdater.resumePendingInstall();
    }

    private Activity thisActivity() {
        return this;
    }

    private boolean isTrustedPosUrl(String address) {
        try {
            Uri uri = Uri.parse(address);
            return "https".equalsIgnoreCase(uri.getScheme())
                    && "pos.riwiswell.workers.dev".equalsIgnoreCase(uri.getHost());
        } catch (Exception ignored) {
            return false;
        }
    }

    private final class PersonalOSDownloadBridge {
        @JavascriptInterface
        public boolean downloadBase64File(String fileName, String mimeType, String base64Content) {
            if (!trustedPosPageLoaded
                    || !"application/json".equalsIgnoreCase(mimeType)
                    || !isAllowedBackupFileName(fileName)
                    || base64Content == null
                    || base64Content.length() > 16 * 1024 * 1024) {
                return false;
            }

            final byte[] bytes;
            try {
                bytes = Base64.decode(base64Content, Base64.DEFAULT);
            } catch (IllegalArgumentException error) {
                return false;
            }
            if (bytes.length == 0 || bytes.length > 10 * 1024 * 1024) return false;

            new Thread(() -> {
                try {
                    saveJsonToDownloads(fileName, bytes);
                    runOnUiThread(() -> Toast.makeText(
                            MainActivity.this,
                            "Archivo guardado en Descargas: " + fileName,
                            Toast.LENGTH_LONG
                    ).show());
                } catch (Exception error) {
                    runOnUiThread(() -> Toast.makeText(
                            MainActivity.this,
                            "No se pudo guardar el archivo en Descargas.",
                            Toast.LENGTH_LONG
                    ).show());
                }
            }, "pos-json-download").start();
            return true;
        }

        private boolean isAllowedBackupFileName(String fileName) {
            if ("personal-os-backup.json".equals(fileName)) return true;
            return fileName != null && fileName.matches("[A-Za-z0-9_-]{1,80}\\.posskin\\.json");
        }

        private void saveJsonToDownloads(String fileName, byte[] bytes) throws Exception {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues values = new ContentValues();
                values.put(MediaStore.MediaColumns.DISPLAY_NAME, fileName);
                values.put(MediaStore.MediaColumns.MIME_TYPE, "application/json");
                values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                values.put(MediaStore.MediaColumns.IS_PENDING, 1);

                Uri fileUri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (fileUri == null) throw new IllegalStateException("No se pudo crear el archivo de descarga.");

                try (OutputStream output = getContentResolver().openOutputStream(fileUri, "w")) {
                    if (output == null) throw new IllegalStateException("No se pudo abrir el archivo de descarga.");
                    output.write(bytes);
                    output.flush();
                } catch (Exception error) {
                    getContentResolver().delete(fileUri, null, null);
                    throw error;
                }

                ContentValues completed = new ContentValues();
                completed.put(MediaStore.MediaColumns.IS_PENDING, 0);
                getContentResolver().update(fileUri, completed, null, null);
                return;
            }

            File directory = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
            if (directory == null) throw new IllegalStateException("El almacenamiento de descargas no está disponible.");
            if (!directory.exists() && !directory.mkdirs()) {
                throw new IllegalStateException("No se pudo crear la carpeta de descargas.");
            }
            File outputFile = new File(directory, fileName);
            try (FileOutputStream output = new FileOutputStream(outputFile, false)) {
                output.write(bytes);
                output.flush();
            }
        }
    }

    private boolean routeUrl(Uri uri) {
        String scheme = uri.getScheme() == null ? "" : uri.getScheme();
        if ("https".equalsIgnoreCase(scheme) || "http".equalsIgnoreCase(scheme)) {
            String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase();
            if ("pos.riwiswell.workers.dev".equals(host) || host.endsWith(".supabase.co")) {
                return false;
            }
        }

        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            startActivity(intent);
        } catch (ActivityNotFoundException ignored) {
            Toast.makeText(
                    this,
                    "No hay una aplicación disponible para abrir este enlace.",
                    Toast.LENGTH_SHORT
            ).show();
        }
        return true;
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_CHOOSER_REQUEST) {
            if (uploadCallback == null) return;
            Uri[] results = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
            uploadCallback.onReceiveValue(results);
            uploadCallback = null;
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        Bundle webState = new Bundle();
        if (webView != null) webView.saveState(webState);
        outState.putBundle("webview_state", webState);
        super.onSaveInstanceState(outState);
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        trustedPosPageLoaded = false;
        if (uploadCallback != null) {
            uploadCallback.onReceiveValue(null);
            uploadCallback = null;
        }
        if (webView != null) {
            webView.stopLoading();
            webView.setWebChromeClient(null);
            webView.setWebViewClient(null);
            webView.destroy();
            webView = null;
        }
        if (appUpdater != null) {
            appUpdater.close();
            appUpdater = null;
        }
        super.onDestroy();
    }
}
