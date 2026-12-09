package com.agroaplic.pro;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.print.PrintManager;
import android.view.WindowInsets;
import android.webkit.*;
import android.widget.FrameLayout;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

public class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String ORIGIN = "https://" + HOST;
    private static final int LOCATION = 1, BACKUP = 2, IMPORT = 3;
    private WebView web;
    private GeolocationPermissions.Callback pendingLocation;
    private String pendingOrigin;
    private byte[] pendingBackup;
    private ValueCallback<Uri[]> pendingImport;

    @Override public void onCreate(Bundle b) {
        super.onCreate(b);
        web = new WebView(this);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xff17382a);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        getWindow().setStatusBarColor(0xff17382a);
        getWindow().setNavigationBarColor(0xff17382a);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets bars = insets.getInsets(
                    WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                android.graphics.Insets ime = insets.getInsets(WindowInsets.Type.ime());
                v.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime.bottom));
                return WindowInsets.CONSUMED;
            });
        } else {
            root.setFitsSystemWindows(true);
        }
        setContentView(root);
        root.requestApplyInsets();
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setGeolocationEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onGeolocationPermissionsShowPrompt(
                    String origin, GeolocationPermissions.Callback callback) {
                if (!ORIGIN.equals(origin) && !(ORIGIN + "/").equals(origin)) {
                    callback.invoke(origin, false, false);
                } else if (hasLocation()) {
                    callback.invoke(origin, true, false);
                } else {
                    if (pendingLocation != null) pendingLocation.invoke(pendingOrigin, false, false);
                    pendingLocation = callback;
                    pendingOrigin = origin;
                    requestPermissions(new String[] {
                        Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION
                    }, LOCATION);
                }
            }

            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                    FileChooserParams params) {
                if (pendingImport != null) pendingImport.onReceiveValue(null);
                pendingImport = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                // Some Android file providers expose .json backups as generic documents.
                intent.setType("*/*");
                try { startActivityForResult(intent, IMPORT); }
                catch (android.content.ActivityNotFoundException e) {
                    pendingImport = null;
                    callback.onReceiveValue(null);
                    toast("Seletor de arquivos indisponível.");
                }
                return true;
            }
        });
        web.addJavascriptInterface(new AndroidApp(), "AndroidApp");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (!HOST.equals(uri.getHost())) return null;
                String asset = uri.getPath();
                if ("https".equals(uri.getScheme()) && "GET".equals(request.getMethod())) {
                    try {
                        if ("/index.html".equals(asset))
                            return new WebResourceResponse("text/html", "UTF-8", getAssets().open("index.html"));
                        if ("/weather.js".equals(asset))
                            return new WebResourceResponse("text/javascript", "UTF-8", getAssets().open("weather.js"));
                    } catch (IOException ignored) {}
                }
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                    java.util.Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
            }
        });
        web.loadUrl(ORIGIN + "/index.html");
    }

    private boolean hasLocation() {
        return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }
    private void toast(String text) {
        Toast.makeText(this, text, Toast.LENGTH_LONG).show();
    }
    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] grants) {
        super.onRequestPermissionsResult(code, permissions, grants);
        if (code == LOCATION && pendingLocation != null) {
            pendingLocation.invoke(pendingOrigin, hasLocation(), false);
            pendingLocation = null;
            pendingOrigin = null;
        }
    }
    public final class AndroidApp {
        @JavascriptInterface public void print() {
            runOnUiThread(() -> {
                PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                pm.print("AgroAplic Pro Teste", web.createPrintDocumentAdapter("AgroAplic Pro Teste"), null);
            });
        }
        @JavascriptInterface public void exportBackup(String json) {
            if (json == null || json.length() > 16_000_000) {
                runOnUiThread(() -> toast("Backup muito grande para exportar."));
                return;
            }
            final byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
            runOnUiThread(() -> {
                if (pendingBackup != null) return;
                pendingBackup = bytes;
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("application/json");
                intent.putExtra(Intent.EXTRA_TITLE, "agroaplic-teste-backup.json");
                try { startActivityForResult(intent, BACKUP); }
                catch (android.content.ActivityNotFoundException e) {
                    pendingBackup = null;
                    toast("Não consegui abrir o seletor de arquivos.");
                }
            });
        }
    }
    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code == IMPORT && pendingImport != null) {
            ValueCallback<Uri[]> callback = pendingImport;
            pendingImport = null;
            callback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
        }
        if (code == BACKUP) {
            byte[] bytes = pendingBackup;
            pendingBackup = null;
            Uri uri = data == null ? null : data.getData();
            if (result != RESULT_OK || bytes == null || uri == null) return;
            new Thread(() -> {
                boolean done = false;
                try (OutputStream output = getContentResolver().openOutputStream(uri, "wt")) {
                    if (output != null) { output.write(bytes); output.flush(); done = true; }
                } catch (IOException | SecurityException e) { done = false; }
                final boolean ok = done;
                runOnUiThread(() -> toast(ok ? "Backup salvo." : "Não consegui salvar o backup."));
            }).start();
        }
    }
    @Override public void onBackPressed() {
        if (web.canGoBack()) web.goBack(); else super.onBackPressed();
    }
}
