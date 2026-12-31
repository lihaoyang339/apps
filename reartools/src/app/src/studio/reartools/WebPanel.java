package studio.reartools;

import android.app.Activity;
import android.os.Bundle;
import android.graphics.Color;
import android.view.*;
import android.webkit.*;
import org.json.JSONObject;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Scanner;

/** Displays exactly one self-contained, trusted document. No external navigation or file access. */
abstract class WebPanel extends Activity {
    WebView web;
    boolean ready;
    abstract void handle(JSONObject message) throws Exception;
    abstract void publish();
    abstract void abortPanel();
    final class Port {
        @JavascriptInterface public String role(){return WebPanel.this instanceof RearActivity ? "rear" : "main";}
        @JavascriptInterface public void post(String body){
            if(body == null || body.length()>2048) return;
            runOnUiThread(()->{
                if(isFinishing() || isDestroyed() || web==null) return;
                try{
                    JSONObject m=new JSONObject(body);
                    if("ready".equals(m.getString("type"))) {ready=true; publish();}
                    else if(ready) handle(m);
                } catch(Exception ignored){abortPanel();}
            });
        }
    }
    @Override protected void onCreate(Bundle state){
        super.onCreate(state);
        getWindow().setDecorFitsSystemWindows(false);
    }
    void createPanel(boolean rear){
        try {
            String html;
            try(InputStream in=getAssets().open("index.html");
                Scanner s=new Scanner(in,StandardCharsets.UTF_8.name()).useDelimiter("\\A")){html=s.next();}
            if(rear){
                WindowManager.LayoutParams attr=getWindow().getAttributes();
                attr.layoutInDisplayCutoutMode=WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS;
                getWindow().setAttributes(attr);
            }
            web=new WebView(this);
            web.setBackgroundColor(Color.rgb(10,13,20));
            web.setHorizontalScrollBarEnabled(false);
            web.setVerticalScrollBarEnabled(false);
            web.setOverScrollMode(View.OVER_SCROLL_NEVER);
            WebSettings s=web.getSettings();
            s.setAllowFileAccess(false);s.setAllowContentAccess(false);
            s.setBlockNetworkLoads(true);s.setJavaScriptEnabled(true);
            s.setJavaScriptCanOpenWindowsAutomatically(false);
            s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
            s.setTextZoom(100);s.setDomStorageEnabled(false);
            web.setWebViewClient(new WebViewClient(){
                @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r){return true;}
                @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d){
                    if(v.getParent() instanceof ViewGroup)((ViewGroup)v.getParent()).removeView(v);
                    web=null;v.destroy();abortPanel();return true;
                }
            });
            web.addJavascriptInterface(new Port(),"RearApp");
            if(!rear) web.setOnApplyWindowInsetsListener((view,insets)->{
                android.graphics.Insets i=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
                view.setPadding(i.left,i.top,i.right,i.bottom);
                if(view.getLayoutParams() instanceof ViewGroup.MarginLayoutParams){
                    ViewGroup.MarginLayoutParams l=(ViewGroup.MarginLayoutParams)view.getLayoutParams();
                    if(l.leftMargin!=i.left||l.topMargin!=i.top||l.rightMargin!=i.right||l.bottomMargin!=i.bottom){
                        l.setMargins(i.left,i.top,i.right,i.bottom);view.setLayoutParams(l);
                    }
                    view.setPadding(0,0,0,0);
                }
                return WindowInsets.CONSUMED;
            });
            setContentView(web);
            if(rear){
                WindowInsetsController ctrl=getWindow().getInsetsController();
                if(ctrl!=null){
                    ctrl.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                    ctrl.hide(WindowInsets.Type.systemBars());
                }
            }
            web.loadDataWithBaseURL("https://appassets.androidplatform.net/",html,"text/html","UTF-8",null);
        } catch(Exception ex){abortPanel();}
    }
    void emit(JSONObject message){
        if(web!=null && ready && !isFinishing()&&!isDestroyed())
            web.evaluateJavascript("window.receive("+JSONObject.quote(message.toString())+");",null);
    }
    @Override protected void onDestroy(){
        ready=false;
        if(web!=null){web.removeJavascriptInterface("RearApp");web.destroy();web=null;}
        super.onDestroy();
    }
}
