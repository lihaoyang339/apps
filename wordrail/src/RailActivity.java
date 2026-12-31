package app.wordrail.vocabulary;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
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
import android.media.SoundPool;
import android.content.res.AssetFileDescriptor;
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
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.io.IOException;
import java.util.Collections;
import org.json.JSONObject;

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
        private final Context context;
        private final SharedPreferences prefs;
        private final SoundPool pool;
        private final Touch touch;
        private final int[] sounds = new int[7];
        private volatile boolean active = true;
        private final boolean upgrading;
        private final boolean savedBeforeSat;
        private String initialProgress;
        Vault(Context app) {
            context=app;
            touch = new Touch(app);
            prefs = app.getSharedPreferences("rail-study", Context.MODE_PRIVATE);
            String previous = prefs.getString("progress", "");
            initialProgress = previous;
            savedBeforeSat = !previous.isEmpty() && !prefs.contains("before-512")
                    && prefs.edit().putString("before-512", previous).commit();
            upgrading = !previous.isEmpty() && !prefs.contains("before-54");
            if (upgrading) {
                prefs.edit().putString("before-54",previous).commit();
            }
            AudioAttributes attr = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_GAME)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
            pool = new SoundPool.Builder().setMaxStreams(4).setAudioAttributes(attr).build();
            pool.setOnLoadCompleteListener(new SoundPool.OnLoadCompleteListener() {
                int ready = 0;
                @Override public void onLoadComplete(SoundPool sp, int id, int status) {
                    if (status == 0 && ++ready == sounds.length) Log.i(TAG, "Seven UI effects ready");
                    if (status != 0) Log.w(TAG, "UI audio unavailable");
                }
            });
            for (int i=0; i<sounds.length; i++) {
                try (AssetFileDescriptor a=app.getAssets().openFd("ui"+i+".wav")) {
                    sounds[i]=pool.load(a,1);
                } catch (IOException e) { Log.w(TAG,"UI sample not found"); }
            }
        }
        @JavascriptInterface public boolean playUi(int index, double gain, double rate, double pan) {
            if (!active || index<0 || index>=sounds.length || sounds[index]==0) return false;
            float volume=(float)Math.max(0,Math.min(.83,gain));
            float side=(float)Math.max(-.25,Math.min(.25,pan));
            float pitch=(float)Math.max(.65,Math.min(1.35,rate));
            int stream=pool.play(sounds[index],volume*(1-Math.max(side,0f)),volume*(1+Math.min(side,0f)),1,0,pitch);
            if (stream!=0 && index<5 && active) touch.play(0,0);
            return stream!=0;
        }
        @JavascriptInterface public void hit(int pack,int level) {
            if (active && level>0) touch.play(pack,level);
        }
        @JavascriptInterface public void stopTouch() { touch.stop(); }
        @JavascriptInterface public void quietUi() { touch.stop(); pool.autoPause(); }
        void close() { active=false; touch.stop(); pool.release(); }
        @JavascriptInterface public String read() { return prefs.getString("progress", ""); }
        @JavascriptInterface public String readLine(int index) {
            if(index<0 || index>5) return "";
            try (InputStream in=context.getAssets().open("line"+index+".json");
                 ByteArrayOutputStream result=new ByteArrayOutputStream(409600)) {
                byte[] buffer=new byte[16384];
                int n;
                while ((n=in.read(buffer))!=-1) result.write(buffer,0,n);
                return result.toString(StandardCharsets.UTF_8.name());
            } catch (IOException unavailable) { return ""; }
        }
        @JavascriptInterface public boolean store(String text) {
            if (text == null || text.length() > 1048576) return false;
            try {
                JSONObject data = new JSONObject(text);
                if (!data.has("cleared") || data.optJSONObject("log") == null) return false;
                prefs.edit().putString("progress", text).apply();
                return true;
            } catch (Exception invalid) { return false; }
        }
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
        // Serve seekable loops straight from the APK without retaining decoded audio.
        private WebResourceResponse bed(String name, WebResourceRequest req) throws IOException {
            long size;
            try (AssetFileDescriptor f = getAssets().openFd(name)) { size = f.getLength(); }
            java.util.Map<String,String> headers = new java.util.HashMap<>();
            headers.put("Accept-Ranges","bytes");
            String range = "";
            for (java.util.Map.Entry<String,String> h : req.getRequestHeaders().entrySet())
                if ("Range".equalsIgnoreCase(h.getKey())) range = h.getValue();
            java.util.regex.Matcher match = java.util.regex.Pattern.compile("bytes=([0-9]{1,12})-([0-9]{0,12})").matcher(range);
            boolean partial = match.matches();
            long start = partial ? Long.parseLong(match.group(1)) : 0;
            long end = partial && !match.group(2).isEmpty() ? Math.min(size-1, Long.parseLong(match.group(2))) : size-1;
            if (start > end) {
                headers.put("Content-Range","bytes */"+size);
                return new WebResourceResponse("audio/mpeg",null,416,"Range Not Satisfiable",headers,new ByteArrayInputStream(new byte[0]));
            }
            if (partial) headers.put("Content-Range","bytes "+start+"-"+end+"/"+size);
            headers.put("Content-Length",Long.toString(end-start+1));
            InputStream file = getAssets().open(name);
            if (start > 0 && file.skip(start) != start) { file.close(); return deny(); }
            InputStream data = new java.io.FilterInputStream(file) {
                long left = end-start+1;
                @Override public int read() throws IOException {
                    if (left<=0) return -1;
                    int value = super.read();
                    if (value>=0) left--;
                    return value;
                }
                @Override public int read(byte[] buffer,int off,int len) throws IOException {
                    if (len==0) return 0;
                    if (left<=0) return -1;
                    int count = super.read(buffer,off,(int)Math.min(left,len));
                    if (count>0) left-=count;
                    return count;
                }
                @Override public int available() throws IOException {return (int)Math.min(left,super.available());}
                @Override public long skip(long n) throws IOException {
                    long moved = super.skip(Math.min(left,n));
                    left-=moved;
                    return moved;
                }
            };
            return new WebResourceResponse("audio/mpeg",null,partial?206:200,partial?"Partial Content":"OK",headers,data);
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            Uri uri = r.getUrl();
            String path = uri.getPath();
            if (!"https".equals(uri.getScheme()) || path == null || !"GET".equals(r.getMethod())) return deny();
            if (HOST.equals(uri.getHost()) && (path.equals("/index.html") || path.matches("/(?:scene|thumb)[0-5]-[0-8]\\.webp")
                    || path.matches("/bed(?:[0-9]|1[01345])\\.mp3")
                    || path.matches("/(?:voice/[a-z-]{1,42}|score/[0-5]-[1-8])\\.mp3"))) {
                boolean page = path.equals("/index.html");
                try {
                    if (path.startsWith("/bed")) return bed(path.substring(1),r);
                    return new WebResourceResponse(page ? "text/html" : path.endsWith(".mp3") ? "audio/mpeg" : "image/webp", page ? "UTF-8" : null,
                        getAssets().open(path.substring(1)));
                } catch (IOException missing) { return deny(); }
            }
            if (!r.isForMainFrame() && "upload.wikimedia.org".equals(uri.getHost()) &&
                path.startsWith("/wikipedia/commons/") && path.matches("(?i).+\\.(wav|mp3|ogg|oga)")) return null;
            return deny();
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
            if (vault.initialProgress!=null && !vault.initialProgress.isEmpty()) {
                Log.i(TAG, "Local study record unchanged on startup: " + vault.initialProgress.equals(vault.read()));
            }
            vault.initialProgress=null;
            v.evaluateJavascript("(function(){try{return [!!document.querySelector('.home'),order.length,routes.length,docs.size,papers.length,Boolean(localStorage.getItem(storageKey)),Boolean(RailSave.read()),document.documentElement.scrollWidth<=innerWidth+1]}catch(e){return 'error'}})()",
                result -> Log.i(TAG, "Local screen check " + result));
            if (vault.savedBeforeSat) {
                v.evaluateJavascript("(()=>{const old=JSON.parse(localStorage.getItem(storageKey+'-before-sat-512')||'null');"+
                    "const now=JSON.parse(RailSave.read());if(!old||!now)return false;"+
                    "const keep=x=>[x.score,x.best,x.fives,x.fivesEarned,x.owned,x.pack,x.notes,x.log,x.course.passed,"+
                    "x.course.rings,x.course.flags,x.course.pdf.res,x.course.pdf.bad,x.libraries];"+
                    "return JSON.stringify(keep(old))===JSON.stringify(keep(now))})()",
                    result -> Log.i(TAG,"SAT migration: private backup saved, study records match: "+result));
            }
            if (vault.upgrading) {
                v.evaluateJavascript("(()=>{const prior=JSON.parse(localStorage.getItem(storageKey+'-before-54')||'null');"+
                    "if(!prior)return false;const after=JSON.parse(RailSave.read());"+
                    "const pick=x=>[x.score,x.best,x.fives,x.fivesEarned,x.notes,x.log,x.course.passed,x.course.flags,x.course.pdf.res,x.course.pdf.bad];"+
                    "return JSON.stringify(pick(prior))===JSON.stringify(pick(after))})()",
                    result -> Log.i(TAG,"Study progress and balance match pre-update record: "+result));
            }
        }
    }
    private void goBack() {
        web.evaluateJavascript("window.wordRailBack ? wordRailBack() : false", result -> {
            if (!"true".equals(result)) moveTaskToBack(true);
        });
    }
    @Override public void onBackPressed() { goBack(); }
    @Override protected void onPause() {
        web.evaluateJavascript("if(typeof stopSound==='function'){stopSound();voicePlayer?.pause();if(typeof soundscape!=='undefined')soundscape.suspend(true)}", null);
        vault.active=false; vault.quietUi();
        web.onPause();
        super.onPause();
    }
    @Override protected void onResume() { super.onResume(); vault.active=true; web.onResume(); web.evaluateJavascript("if(typeof soundscape!=='undefined')soundscape.suspend(false)", null); }
    @Override protected void onDestroy() {
        if (web != null) {
            ((FrameLayout)web.getParent()).removeView(web);
            web.removeJavascriptInterface("RailSave");
            web.removeJavascriptInterface("RailScreen");
            web.destroy();
            vault.close();
        }
        super.onDestroy();
    }
}
