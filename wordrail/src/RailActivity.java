package app.wordrail.journey;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.provider.Settings;
import android.media.AudioAttributes;
import android.util.Log;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Collections;

public final class RailActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String HOME = "https://" + HOST + "/index.html";
    private static final String TAG = "WordRail";
    private WebView web;
    private Vault vault;
    private String edgePixels = "0,0,0,0";
    private boolean pageLoaded;

    private void publishEdges() {
        if (pageLoaded && web != null) {
            web.evaluateJavascript("window.railEdges?.(" + edgePixels + ")", null);
        }
    }

    private final class DisplayMode {
        private boolean showing;
        private int previousOrientation, previousFlags;
        @JavascriptInterface public void studyLandscape(boolean on) {
            runOnUiThread(() -> {
                if (!on) previousOrientation=ActivityInfo.SCREEN_ORIENTATION_USER_PORTRAIT;
                landscape(on);
            });
        }
        @JavascriptInterface public void landscape(boolean on) {
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed() || on==showing) return;
                showing=on;
                View decor=getWindow().getDecorView();
                if (on) {
                    previousOrientation=getRequestedOrientation();
                    previousFlags=decor.getSystemUiVisibility();
                }
                setRequestedOrientation(on ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE : previousOrientation);
                if (Build.VERSION.SDK_INT>=30) {
                    WindowInsetsController bars=getWindow().getInsetsController();
                    if (bars==null) return;
                    if (on) {
                        bars.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                        bars.hide(WindowInsets.Type.systemBars());
                    } else {
                        bars.show(WindowInsets.Type.systemBars());
                        bars.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_DEFAULT);
                    }
                } else {
                    decor.setSystemUiVisibility(on ? View.SYSTEM_UI_FLAG_FULLSCREEN|View.SYSTEM_UI_FLAG_HIDE_NAVIGATION|
                        View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY : previousFlags);
                }
            });
        }
    }

    private static final class Touch {
        private final Context app;
        private final Vibrator motor;
        private final boolean scaled;
        private final VibrationEffect[] hits = new VibrationEffect[AccentTiming.DELAYS.length];
        private static final AudioAttributes LEGACY = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();

        Touch(Context app) {
            this.app = app;
            Vibrator v;
            if (Build.VERSION.SDK_INT >= 31) {
                VibratorManager manager = app.getSystemService(VibratorManager.class);
                v = manager == null ? null : manager.getDefaultVibrator();
            } else {
                v = (Vibrator)app.getSystemService(Context.VIBRATOR_SERVICE);
            }
            motor = v != null && v.hasVibrator() ? v : null;
            scaled = motor != null && motor.hasAmplitudeControl();
            if (motor == null) return;
            for (int i = 0; i < hits.length; i++) {
                hits[i] = wave(AccentTiming.DELAYS[i], AccentTiming.AMPS[i]);
            }
            Log.i(TAG,"Haptics ready, amplitude control=" + scaled);
        }
        private VibrationEffect wave(long[] time, int[] strength) {
            return scaled ? VibrationEffect.createWaveform(time,strength,-1)
                          : VibrationEffect.createWaveform(time,-1);
        }
        synchronized void play(int pack, int level) {
            if (motor == null || level<0 || level>=hits.length || pack<0 || pack>=6) return;
            try {
                if (Settings.System.getInt(app.getContentResolver(),Settings.System.HAPTIC_FEEDBACK_ENABLED,1)==0) return;
                VibrationEffect effect = hits[level];
                if (Build.VERSION.SDK_INT>=33) {
                    motor.vibrate(effect,new VibrationAttributes.Builder().setUsage(VibrationAttributes.USAGE_TOUCH).build());
                } else motor.vibrate(effect,LEGACY);
            } catch (RuntimeException unavailable) { Log.w(TAG,"Touch feedback unavailable"); }
        }
        synchronized void stop() {
            if (motor==null) return;
            try { motor.cancel(); } catch (RuntimeException ignored) {}
        }
    }

    private static final class Vault {
        private final Touch touch;
        private volatile boolean active = true;
        Vault(Context app) { touch = new Touch(app); }
        @JavascriptInterface public void hit(int pack, int level) {
            if (active && level > 0) touch.play(pack, level);
        }
        @JavascriptInterface public void stopTouch() { touch.stop(); }
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xff101d38);
        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams window = getWindow().getAttributes();
            window.layoutInDisplayCutoutMode = Build.VERSION.SDK_INT >= 30
                ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(window);
        }
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            getWindow().setStatusBarColor(0);
            getWindow().setNavigationBarColor(0);
            getWindow().setNavigationBarContrastEnforced(false);
            getWindow().setStatusBarContrastEnforced(false);
            root.setOnApplyWindowInsetsListener((v, wi) -> {
                // Keep the artwork edge to edge. Only the keyboard resizes the WebView.
                Insets i = wi.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                int keyboard = wi.getInsets(WindowInsets.Type.ime()).bottom;
                v.setPadding(0, 0, 0, keyboard);
                String edges = i.left + "," + i.top + "," + i.right + "," + Math.max(0, i.bottom-keyboard);
                if (!edges.equals(edgePixels)) {
                    edgePixels = edges;
                    publishEdges();
                }
                return WindowInsets.CONSUMED;
            });
        }
        web = new WebView(this);
        web.setBackgroundColor(0xff101d38);
        web.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
        web.setVerticalScrollBarEnabled(false);
        web.setHorizontalScrollBarEnabled(false);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        WebSettings options = web.getSettings();
        options.setJavaScriptEnabled(true);
        options.setDomStorageEnabled(true);
        options.setAllowFileAccess(false);
        options.setAllowContentAccess(false);
        options.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        options.setMediaPlaybackRequiresUserGesture(false);
        options.setGeolocationEnabled(false);
        options.setTextZoom(100);
        options.setSupportZoom(false);
        CookieManager.getInstance().setAcceptCookie(false);
        vault = new Vault(getApplicationContext());
        web.addJavascriptInterface(vault, "RailSave");
        web.addJavascriptInterface(new DisplayMode(), "RailScreen");
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new LocalContent());
        web.loadUrl(HOME);
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0, this::goBack);
        }
    }

    private static WebResourceResponse deny() {
        return new WebResourceResponse("text/plain","UTF-8",404,"Not Found",
            Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }

    private final class LocalContent extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            String path = u.getPath();
            if (!"https".equals(u.getScheme()) || !HOST.equals(u.getHost()) ||
                    !"GET".equals(r.getMethod()) || path == null) return deny();
            String type;
            if (path.equals("/index.html")) type = "text/html";
            else if (path.equals("/journey.js")) type = "application/javascript";
            else if (path.equals("/icon.png")) type = "image/png";
            else if (path.equals("/manifest.webmanifest")) type = "application/manifest+json";
            else if (path.equals("/journey.css")) type = "text/css";
            else if (path.matches("/scene[0-5]-[0-8]\\.webp")) type = "image/webp";
            else if (path.matches("/ui[0-6]\\.wav")) type = "audio/wav";
            else if (path.matches("/(bed([0-9]|1[01345])|score/[0-5]-[1-8])\\.mp3")) type = "audio/mpeg";
            else return deny();
            try {
                return new WebResourceResponse(type, type.startsWith("text/") ||
                    type.equals("application/javascript") ? "UTF-8" : null, getAssets().open(path.substring(1)));
            } catch (IOException missing) { return deny(); }
        }
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
            Uri u = req.getUrl();
            if (HOME.equals(u.toString())) return false;
            if (req.isForMainFrame() && req.hasGesture() && "https".equals(u.getScheme())) {
                try { startActivity(new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE)); }
                catch (ActivityNotFoundException e) {
                    Toast.makeText(RailActivity.this,"没有可用的浏览器",Toast.LENGTH_SHORT).show();
                }
            }
            return true;
        }
        @Override public void onPageFinished(WebView v, String url) {
            if (!HOME.equals(url)) return;
            pageLoaded=true;
            publishEdges();
        }
    }
    private void goBack() {
        web.evaluateJavascript("window.wordRailBack ? wordRailBack() : false", result -> {
            if (!"true".equals(result)) moveTaskToBack(true);
        });
    }
    @Override public void onBackPressed() { goBack(); }
    @Override protected void onPause() {
        web.evaluateJavascript("window.railPause?.(true)", null);
        vault.active=false; vault.stopTouch();
        web.onPause();
        super.onPause();
    }
    @Override protected void onResume() { super.onResume(); vault.active=true; web.onResume(); web.evaluateJavascript("window.railPause?.(false)", null); }
    @Override protected void onDestroy() {
        if (web != null) {
            ((FrameLayout)web.getParent()).removeView(web);
            web.removeJavascriptInterface("RailSave");
            web.removeJavascriptInterface("RailScreen");
            web.destroy();
            vault.stopTouch();
        }
        super.onDestroy();
    }
}
