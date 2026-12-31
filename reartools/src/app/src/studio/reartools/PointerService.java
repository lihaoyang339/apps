package studio.reartools;

import android.accessibilityservice.*;
import android.app.KeyguardManager;
import android.content.Context;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.hardware.display.DisplayManager;
import android.view.*;
import android.view.accessibility.AccessibilityEvent;
import android.os.*;
import org.json.JSONObject;

/** User-enabled assistive input device. No accessibility events or window content are requested. */
public final class PointerService extends AccessibilityService {
    private static PointerService instance;
    private View dot;
    private WindowManager wm;
    private WindowManager.LayoutParams layout;
    private final Handler handler=new Handler(Looper.getMainLooper());
    private double scroll;
    private boolean busy;
    static boolean connected(){return instance!=null;}
    static void input(JSONObject m){if(instance!=null && RearActivity.canPoint())instance.update(m);}
    static void page(int direction){
        if(instance!=null && RearActivity.canPoint())instance.swipePage(direction);
    }
    // Video mode has no overlay or click path. Only one vertical gesture per release.
    private void swipePage(int dir){
        if(busy||!safe()||(dir!=1&&dir!=-1))return;
        try{
            Display display=getSystemService(DisplayManager.class).getDisplay(Display.DEFAULT_DISPLAY);
            Context context=createWindowContext(display,WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,null);
            WindowMetrics metrics=context.getSystemService(WindowManager.class).getCurrentWindowMetrics();
            Rect bounds=metrics.getBounds();
            Insets bars=metrics.getWindowInsets().getInsetsIgnoringVisibility(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
            float x=(bars.left+bounds.width()-bars.right)*.5f;
            float height=bounds.height()-bars.top-bars.bottom;
            if(height<=0||x<=0)return;
            float center=bars.top+height*.5f;
            Path stroke=new Path();
            stroke.moveTo(x,center+dir*height*.27f);
            stroke.lineTo(x,center-dir*height*.27f);
            sendStroke(stroke,225);
        }catch(RuntimeException e){clear();}
    }
    private int generation;
    static void clearPad(){if(instance!=null)instance.clear();}
    @Override protected void onServiceConnected(){super.onServiceConnected();instance=this;RearActivity.refreshSettings();}
    @Override public void onAccessibilityEvent(AccessibilityEvent event){}
    private boolean safe(){
        Display d=getSystemService(DisplayManager.class).getDisplay(Display.DEFAULT_DISPLAY);
        return d!=null && d.getState()==Display.STATE_ON && RearActivity.canPoint()
            && !getSystemService(KeyguardManager.class).isKeyguardLocked();
    }
    private static float clamp(float n,float low,float high){return Math.max(low,Math.min(n,high));}
    private void update(JSONObject m){
        if(!safe()){clear();return;}
        try{
            if(wm==null){
                Display d=getSystemService(DisplayManager.class).getDisplay(Display.DEFAULT_DISPLAY);
                Context c=createWindowContext(d,WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,null);
                wm=c.getSystemService(WindowManager.class);
                int size=Math.round(23*c.getResources().getDisplayMetrics().density);
                layout=new WindowManager.LayoutParams(size,size,WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE|WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE|WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                    PixelFormat.TRANSLUCENT);
                layout.setFitInsetsTypes(0);
                layout.gravity=Gravity.LEFT|Gravity.TOP;layout.setTitle("RearPad pointer");
                GradientDrawable circle=new GradientDrawable();circle.setShape(GradientDrawable.OVAL);
                circle.setColor(0x86bfddfc);circle.setStroke(Math.max(2,size/13),0xf4ffffff);
                dot=new View(c);dot.setBackground(circle);wm.addView(dot,layout);
            }
            WindowMetrics metrics=wm.getCurrentWindowMetrics();
            Rect rect=metrics.getBounds();
            Insets bars=metrics.getWindowInsets().getInsetsIgnoringVisibility(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
            float l=bars.left+layout.width/2f,r=rect.width()-bars.right-layout.width/2f;
            float t=bars.top+layout.height/2f,b=rect.height()-bars.bottom-layout.height/2f;
            float x=clamp((float)m.optDouble("x",.5)*rect.width(),l,r);
            float y=clamp((float)m.optDouble("y",.5)*rect.height(),t,b);
            if(!Float.isFinite(x)||!Float.isFinite(y))return;
            layout.x=Math.round(x-layout.width/2f);layout.y=Math.round(y-layout.height/2f);
            wm.updateViewLayout(dot,layout);
            handler.removeCallbacksAndMessages(null);handler.postDelayed(this::clear,2800);
            scroll+=m.optDouble("scroll",0);
            boolean click=m.optBoolean("click",false),finish=m.optBoolean("scrollEnd",false);
            if(click)scroll=0;
            if(!click&&!finish)return;
            double amount=scroll;scroll=0;
            if(busy||!safe()||(!click&&Math.abs(amount)<.025))return;
            Path p=new Path();
            if(click)p.moveTo(x,y);
            else{
                float travel=clamp((float)amount,-.64f,.64f)*(b-t);
                float from=clamp(y,t+Math.max(0,travel),b+Math.min(0,travel));
                p.moveTo(x,from);p.lineTo(x,from-travel);
            }
            sendStroke(p,click?55:220);
        }catch(RuntimeException e){clear();}
    }
    private void sendStroke(Path stroke,int duration){
        if(busy || !safe())return;
        final int id=++generation;
        GestureDescription gesture=new GestureDescription.Builder().setDisplayId(Display.DEFAULT_DISPLAY)
            .addStroke(new GestureDescription.StrokeDescription(stroke,0,duration)).build();
        busy=dispatchGesture(gesture,new GestureResultCallback(){
            @Override public void onCompleted(GestureDescription g){if(id==generation)busy=false;}
            @Override public void onCancelled(GestureDescription g){if(id==generation)busy=false;}
        },handler);
    }
    private void clear(){
        ++generation;
        handler.removeCallbacksAndMessages(null);
        if(dot!=null&&wm!=null)try{wm.removeViewImmediate(dot);}catch(RuntimeException ignored){}
        dot=null;wm=null;scroll=0;busy=false;
    }
    @Override public void onInterrupt(){clear();}
    @Override public void onDestroy(){clear();if(instance==this)instance=null;RearActivity.refreshSettings();super.onDestroy();}
}
