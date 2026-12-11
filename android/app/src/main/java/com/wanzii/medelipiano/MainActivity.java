package com.wanzii.medelipiano;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.content.pm.verify.domain.DomainVerificationManager;
import android.content.pm.verify.domain.DomainVerificationUserState;
import android.content.res.AssetManager;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.nfc.NfcAdapter;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.URISyntaxException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;

import javax.net.ssl.HttpsURLConnection;

public class MainActivity extends Activity {
    private static final String WEB_HOST = "appassets.androidplatform.net";
    private static final String START_PAGE = "https://" + WEB_HOST + "/index.html";
    private static final String LINK_HOST = "yun.yodrum.com";
    private static final String LINK_PATH = "/pianoClip/";
    private static final String TAG_SCHEME = "medeli-piano-pilot";
    private static final String TAG_HOST = "connect";
    // Page and chrome match the CSS fallbacks so the system bars blend into the app.
    private static final int PAGE_COLOR = 0xfff7f8f4;
    private static final int CHROME_COLOR = 0xfff1f4ed;
    // Navigation buttons before Android 8.1 can only be white, so keep that bar dark.
    private static final int LEGACY_NAV_COLOR = 0xff20251d;
    private static final Map<String, String> ASSET_HEADERS = java.util.Collections.singletonMap(
            "Content-Security-Policy", "default-src 'self'; script-src 'self' data:; "
                    + "style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; "
                    + "media-src 'self' data: blob:; object-src 'none'; frame-src 'none'; "
                    + "base-uri 'none'; form-action 'none'");

    // The JavascriptInterface runs on a separate thread from the Activity lifecycle.
    private final Object launchLock = new Object();
    private String pendingName = "";
    private boolean bridgeReady;
    private boolean foreground;
    private WebView web;
    private BleMidi ble;
    private UsbMidi usb;
    private NfcAdapter nfc;
    private PendingIntent nfcIntent;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        pendingName = state == null ? pianoName(getIntent()) : state.getString("pendingPiano", "");
        ble = new BleMidi(this, event -> dispatch("__pianoPilotBleEvent", event.toString()));
        usb = new UsbMidi(this, event -> dispatch("__pianoPilotUsbMidiEvent", event.toString()));
        getWindow().setBackgroundDrawable(new ColorDrawable(CHROME_COLOR));
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        web = new WebView(this);
        web.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
        web.setBackgroundColor(PAGE_COLOR);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setBlockNetworkLoads(true);
        web.setWebViewClient(new LocalWebClient());
        web.addJavascriptInterface(new PianoBridge(), "PianoPilotAndroid");
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(CHROME_COLOR);
        root.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));
        applyInsets(root);
        setContentView(root);
        applySystemBars(CHROME_COLOR);
        web.loadUrl(START_PAGE);

        if (getPackageManager().hasSystemFeature(PackageManager.FEATURE_NFC)) {
            nfc = NfcAdapter.getDefaultAdapter(this);
            if (nfc != null) {
                int flags = PendingIntent.FLAG_UPDATE_CURRENT;
                if (Build.VERSION.SDK_INT >= 31) flags |= PendingIntent.FLAG_MUTABLE;
                Intent receive = new Intent(this, PianoActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
                nfcIntent = PendingIntent.getActivity(this, 0, receive, flags);
            }
        }
    }

    private void applyInsets(FrameLayout root) {
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view, windowInsets) -> {
                Insets insets = windowInsets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(insets.left, insets.top, insets.right, insets.bottom);
                return WindowInsets.CONSUMED;
            });
        }
    }

    @SuppressWarnings("deprecation") // Bar colors still matter below Android 15.
    private void applySystemBars(int color) {
        Window window = getWindow();
        boolean light = isLight(color);
        // The window background shows through transparent bars on Android 15+.
        window.setBackgroundDrawable(new ColorDrawable(color));
        window.setStatusBarColor(color);
        window.setNavigationBarColor(Build.VERSION.SDK_INT >= 26 ? color : LEGACY_NAV_COLOR);
        if (Build.VERSION.SDK_INT >= 29) window.setNavigationBarContrastEnforced(false);
        // Theme attributes for light bars are ignored once edge-to-edge is enforced,
        // so the icon and gesture-handle appearance must be set on the window.
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController controller = window.getInsetsController();
            if (controller == null) return;
            int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                    | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            controller.setSystemBarsAppearance(light ? mask : 0, mask);
            return;
        }
        View decor = window.getDecorView();
        int flags = decor.getSystemUiVisibility();
        if (light) flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        else flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        if (Build.VERSION.SDK_INT >= 26) {
            if (light) flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            else flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        }
        decor.setSystemUiVisibility(flags);
    }

    private static boolean isLight(int color) {
        double luminance = linear(Color.red(color) / 255.0) * 0.2126
                + linear(Color.green(color) / 255.0) * 0.7152
                + linear(Color.blue(color) / 255.0) * 0.0722;
        return luminance > 0.5;
    }

    private static double linear(double channel) {
        return channel <= 0.03928 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);
    }

    private static Integer parseHexColor(String hex) {
        return hex != null && hex.matches("#[0-9a-fA-F]{6}") ? Color.parseColor(hex) : null;
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String name = pianoName(intent);
        if (name.isEmpty()) return;
        synchronized (launchLock) {
            pendingName = name;
            if (!bridgeReady) return;
            pendingName = "";
        }
        dispatch("__pianoPilotLaunch", JSONObject.quote(name));
    }

    @Override protected void onResume() {
        super.onResume();
        web.onResume();
        if (nfcIntent != null) {
            IntentFilter[] filters = { nfcFilter("https", LINK_HOST, LINK_PATH), nfcFilter(TAG_SCHEME, TAG_HOST, null) };
            nfc.enableForegroundDispatch(this, nfcIntent, filters, null);
        }
        setForeground(true);
    }

    @Override protected void onPause() {
        if (nfcIntent != null) nfc.disableForegroundDispatch(this);
        super.onPause();
    }

    @Override protected void onStop() {
        setForeground(false);
        web.onPause();
        super.onStop();
        // Legacy aliases can remain enabled after an upgrade. Clear their overrides only
        // after the activity is off-screen, in case this task was opened with a legacy alias.
        LauncherMigration.restoreDefaults(this);
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        synchronized (launchLock) { state.putString("pendingPiano", pendingName); }
    }

    @Override protected void onDestroy() {
        ble.destroy();
        usb.destroy();
        if (nfcIntent != null) nfcIntent.cancel();
        web.removeJavascriptInterface("PianoPilotAndroid");
        ((android.view.ViewGroup) web.getParent()).removeView(web);
        web.destroy();
        web = null;
        super.onDestroy();
    }

    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        ble.onRequestPermissionsResult(requestCode);
    }

    private void setForeground(boolean value) {
        synchronized (launchLock) { foreground = value; }
        dispatch(value ? "__pianoPilotForeground" : "__pianoPilotBackground", "");
    }

    private void dispatch(String function, String json) {
        synchronized (launchLock) { if (!bridgeReady) return; }
        if (web == null) return;
        String argument = json.replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
        web.evaluateJavascript("window." + function + "&&window." + function + "(" + argument + ");", null);
    }

    private static IntentFilter nfcFilter(String scheme, String host, String path) {
        IntentFilter filter = new IntentFilter(NfcAdapter.ACTION_NDEF_DISCOVERED);
        filter.addAction(Intent.ACTION_VIEW);
        filter.addCategory(Intent.CATEGORY_DEFAULT);
        filter.addCategory(Intent.CATEGORY_BROWSABLE);
        filter.addDataScheme(scheme);
        filter.addDataAuthority(host, null);
        if (path != null) filter.addDataPath(path, android.os.PatternMatcher.PATTERN_PREFIX);
        return filter;
    }

    static String pianoName(Intent intent) {
        if (intent == null || !(Intent.ACTION_VIEW.equals(intent.getAction())
                || NfcAdapter.ACTION_NDEF_DISCOVERED.equals(intent.getAction()))) return "";
        Uri uri = intent.getData();
        if (uri == null || !uri.isHierarchical() || uri.getUserInfo() != null) return "";
        String path = uri.getPath();
        boolean official = "https".equals(uri.getScheme()) && LINK_HOST.equals(uri.getHost())
                && (uri.getPort() == -1 || uri.getPort() == 443) && path != null && path.startsWith(LINK_PATH);
        boolean custom = TAG_SCHEME.equals(uri.getScheme()) && TAG_HOST.equals(uri.getEncodedAuthority())
                && (path == null || path.isEmpty() || "/".equals(path));
        if (!official && !custom) return "";
        String name = uri.getQueryParameter("name");
        if (name == null || name.trim().isEmpty() || name.getBytes(StandardCharsets.UTF_8).length > 248) return "";
        for (int i = 0; i < name.length(); i++) if (Character.isISOControl(name.charAt(i))) return "";
        return name;
    }

    private final class PianoBridge {
        @JavascriptInterface public void checkForUpdatesAsync(String requestId) {
            if (requestId == null || !requestId.matches("[a-zA-Z0-9-]{1,80}")) return;
            Thread worker = new Thread(() -> {
                String result = checkForUpdates();
                runOnUiThread(() -> {
                    if (web == null || isFinishing() || isDestroyed()) return;
                    dispatch("__pianoPilotUpdateResult", "{\"id\":" + JSONObject.quote(requestId)
                            + ",\"release\":" + result + "}");
                });
            }, "piano-update-check");
            worker.setDaemon(true);
            worker.start();
        }
        // The async entry point keeps startup checks off the WebView JavaScript thread.
        @JavascriptInterface public String checkForUpdates() {
            HttpsURLConnection connection = null;
            try {
                connection = (HttpsURLConnection) new URL(
                        "https://api.github.com/repos/xwzkj/medeli-piano-pilot/releases/latest").openConnection();
                connection.setConnectTimeout(10000);
                connection.setReadTimeout(10000);
                connection.setInstanceFollowRedirects(false);
                connection.setRequestProperty("Accept", "application/vnd.github+json");
                connection.setRequestProperty("User-Agent", "medeli-piano-pilot-Android");
                int status = connection.getResponseCode();
                if (status == 404) return "{\"error\":\"no-release\"}";
                if (status == 403 || status == 429) return "{\"error\":\"rate-limit\"}";
                if (status != 200) return "{\"error\":\"network\"}";
                try (InputStream input = connection.getInputStream();
                        ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                    byte[] buffer = new byte[8192];
                    int count;
                    while ((count = input.read(buffer)) != -1) {
                        if (output.size() + count > 2 * 1024 * 1024) return "{\"error\":\"network\"}";
                        output.write(buffer, 0, count);
                    }
                    return new JSONObject(new String(output.toByteArray(), StandardCharsets.UTF_8)).toString();
                }
            } catch (IOException | org.json.JSONException | RuntimeException error) {
                return "{\"error\":\"network\"}";
            } finally {
                if (connection != null) connection.disconnect();
            }
        }
        @JavascriptInterface public boolean openReleasePage(String url) {
            if (url == null) return false;
            try {
                URI uri = new URI(url);
                String path = uri.getPath();
                String releases = "/xwzkj/medeli-piano-pilot/releases";
                if (!"https".equals(uri.getScheme()) || !"github.com".equals(uri.getRawAuthority())
                        || uri.getRawUserInfo() != null || uri.getPort() != -1
                        || uri.getRawQuery() != null || uri.getRawFragment() != null || path == null
                        || !(releases.equals(path) || path.startsWith(releases + "/tag/"))) return false;
                // Require literal repository routing; encoded separators cannot change the destination.
                if (!uri.getRawPath().startsWith(releases) || path.indexOf('\\') >= 0) return false;
                for (String segment : path.substring(1).split("/", -1)) {
                    if (segment.isEmpty() || ".".equals(segment) || "..".equals(segment)) return false;
                    for (int i = 0; i < segment.length(); i++) {
                        if (Character.isISOControl(segment.charAt(i))) return false;
                    }
                }
                FutureTask<Boolean> open = new FutureTask<>(() -> {
                    if (isFinishing() || isDestroyed()) return false;
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))
                                .addCategory(Intent.CATEGORY_BROWSABLE));
                        return true;
                    } catch (RuntimeException error) {
                        return false;
                    }
                });
                runOnUiThread(open);
                try {
                    return open.get(5, TimeUnit.SECONDS);
                } catch (InterruptedException error) {
                    Thread.currentThread().interrupt();
                    open.cancel(false);
                    return false;
                } catch (java.util.concurrent.ExecutionException | java.util.concurrent.TimeoutException error) {
                    open.cancel(false);
                    return false;
                }
            } catch (URISyntaxException | RuntimeException error) {
                return false;
            }
        }
        @JavascriptInterface public String getSystemPalette() {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return "null";
            String[] keys = { "a1", "a2", "n1", "n2" };
            String[] names = { "accent1", "accent2", "neutral1", "neutral2" };
            int[] shades = { 0, 10, 50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000 };
            JSONObject palette = new JSONObject();
            try {
                for (int i = 0; i < keys.length; i++) {
                    org.json.JSONArray colors = new org.json.JSONArray();
                    for (int shade : shades) {
                        int id = getResources().getIdentifier("system_" + names[i] + "_" + shade, "color", "android");
                        if (id == 0) return "null";
                        int color = getColor(id);
                        colors.put(String.format(java.util.Locale.ROOT, "#%06x", color & 0xffffff));
                    }
                    palette.put(keys[i], colors);
                }
            } catch (org.json.JSONException | android.content.res.Resources.NotFoundException error) {
                return "null";
            }
            return palette.toString();
        }
        @JavascriptInterface public void setThemeSurface(String pageHex, String chromeHex) {
            Integer page = parseHexColor(pageHex);
            Integer chrome = parseHexColor(chromeHex);
            if (chrome == null) return;
            runOnUiThread(() -> {
                if (web == null) return;
                if (page != null) web.setBackgroundColor(page);
                if (web.getParent() instanceof FrameLayout) {
                    ((FrameLayout) web.getParent()).setBackgroundColor(chrome);
                }
                applySystemBars(chrome);
            });
        }
        @JavascriptInterface public String getLaunch() {
            synchronized (launchLock) {
                bridgeReady = true;
                String launch = "{\"name\":" + JSONObject.quote(pendingName) + ",\"saved\":" + ble.hasSaved()
                        + ",\"foreground\":" + foreground + "}";
                pendingName = "";
                return launch;
            }
        }
        @JavascriptInterface public void start(String id, String mode, String name, String service) {
            runOnUiThread(() -> {
                if (web == null) return;
                usb.cancel(null);
                ble.start(id, mode, name, service);
            });
        }
        @JavascriptInterface public String listUsbMidiPorts() {
            return usb.listPorts();
        }
        @JavascriptInterface public void startUsbMidi(String id, String inputId, String outputId) {
            runOnUiThread(() -> {
                if (web == null) return;
                ble.cancel(null);
                usb.start(id, inputId, outputId);
            });
        }
        @JavascriptInterface public void writeUsbMidi(String id, String writeId, String packet) {
            runOnUiThread(() -> { if (web != null) usb.write(id, writeId, packet); });
        }
        @JavascriptInterface public void cancelUsbMidi(String id) {
            runOnUiThread(() -> { if (web != null) usb.cancel(id); });
        }
        @JavascriptInterface public void selectBluetooth(String id, String address) {
            runOnUiThread(() -> { if (web != null) ble.selectBluetooth(id, address); });
        }
        @JavascriptInterface public void rescanBluetooth(String id) {
            runOnUiThread(() -> { if (web != null) ble.rescanBluetooth(id); });
        }
        @JavascriptInterface public void cancel(String id) {
            runOnUiThread(() -> { if (web != null) ble.cancel(id); });
        }
        @JavascriptInterface public void write(String id, String writeId, String packet) {
            runOnUiThread(() -> { if (web != null) ble.write(id, writeId, packet); });
        }
        @JavascriptInterface public void remember(String id) {
            runOnUiThread(() -> { if (web != null) ble.remember(id); });
        }
        @JavascriptInterface public String getNfcLinkStatus() {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return "unknown";
            try {
                DomainVerificationManager manager = getSystemService(DomainVerificationManager.class);
                if (manager == null) return "unknown";
                DomainVerificationUserState state = manager.getDomainVerificationUserState(getPackageName());
                if (state == null) return "unknown";
                if (!state.isLinkHandlingAllowed()) return "disabled";
                int hostState = state.getHostToStateMap().getOrDefault(LINK_HOST,
                        DomainVerificationUserState.DOMAIN_STATE_NONE);
                return hostState == DomainVerificationUserState.DOMAIN_STATE_SELECTED
                        || hostState == DomainVerificationUserState.DOMAIN_STATE_VERIFIED ? "enabled" : "disabled";
            } catch (PackageManager.NameNotFoundException | RuntimeException error) {
                return "unknown";
            }
        }
        @JavascriptInterface public void openLinkSettings() {
            runOnUiThread(() -> {
                if (web == null) return;
                Uri app = Uri.fromParts("package", getPackageName(), null);
                if (Build.VERSION.SDK_INT >= 31) {
                    try {
                        startActivity(new Intent(Settings.ACTION_APP_OPEN_BY_DEFAULT_SETTINGS, app));
                        return;
                    } catch (ActivityNotFoundException ignored) { /* Use app details on this device. */ }
                }
                startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app));
            });
        }
    }

    private final class LocalWebClient extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return true;
        }

        @Override public boolean shouldOverrideUrlLoading(WebView view, String url) {
            return true;
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            // The bridge is only exposed to this bundled site. Intercept every other request.
            if (!"GET".equals(request.getMethod()) || !"https".equals(uri.getScheme())
                    || !WEB_HOST.equals(uri.getEncodedAuthority())) return missing();
            String path = uri.getPath();
            if (path == null || !path.matches("/[a-zA-Z0-9_./-]+")) return missing();
            for (String part : path.substring(1).split("/", -1)) {
                if (part.isEmpty() || ".".equals(part) || "..".equals(part)) return missing();
            }
            if (request.isForMainFrame() && !"/index.html".equals(path)) return missing();
            int dot = path.lastIndexOf('.');
            String extension = dot < 0 ? "" : path.substring(dot + 1);
            String type = switch (extension) {
                case "html" -> "text/html";
                case "js" -> "text/javascript";
                case "css" -> "text/css";
                case "svg" -> "image/svg+xml";
                case "webp" -> "image/webp";
                case "woff2" -> "font/woff2";
                case "woff" -> "font/woff";
                case "mid" -> "audio/midi";
                case "wav" -> "audio/wav";
                default -> "application/octet-stream";
            };
            String encoding = type.startsWith("text/") || "svg".equals(extension) ? "UTF-8" : null;
            try {
                return new WebResourceResponse(type, encoding, 200, "OK", ASSET_HEADERS,
                        getAssets().open(path.substring(1), AssetManager.ACCESS_STREAMING));
            } catch (IOException missingAsset) {
                return missing();
            }
        }

        private WebResourceResponse missing() {
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", ASSET_HEADERS,
                    new ByteArrayInputStream(new byte[0]));
        }
    }
}
