package studio.reartools;

import android.accessibilityservice.AccessibilityService;
import android.app.KeyguardManager;
import android.content.*;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.hardware.display.DisplayManager;
import android.os.*;
import android.view.*;
import android.view.accessibility.AccessibilityEvent;
import android.util.Log;

/** Optional right-edge launcher. Only a visible short handle is touchable, and only on Xiaomi Home. */
public final class EdgeService extends AccessibilityService implements DisplayManager.DisplayListener {
    private static final String HOME="com.xiaomi.subscreencenter";
    private static EdgeService instance;
    private final Handler handler=new Handler(Looper.getMainLooper());
    private final EdgeSwipe gesture=new EdgeSwipe();
    private boolean home,registered;
    private WindowManager wm;
    private View grip;
    private String note="等待原厂背屏首页";
    private final BroadcastReceiver state=new BroadcastReceiver(){
        @Override public void onReceive(Context c,Intent it){
            if(Intent.ACTION_SCREEN_OFF.equals(it.getAction()))removeGrip();
            else refresh();
        }
    };
    static String summary(){return instance==null?"未启用":instance.note;}
    static void suspendGrip(){if(instance!=null){instance.home=false;instance.removeGrip();}}
    @Override protected void onServiceConnected(){
        super.onServiceConnected();instance=this;if(registered)return;
        getSystemService(DisplayManager.class).registerDisplayListener(this,handler);
        IntentFilter filter=new IntentFilter(Intent.ACTION_SCREEN_OFF);
        filter.addAction(Intent.ACTION_USER_PRESENT);filter.addAction(Intent.ACTION_SCREEN_ON);
        registerReceiver(state,filter);registered=true;
    }
    @Override public void onAccessibilityEvent(AccessibilityEvent event){
        if(Build.VERSION.SDK_INT<34||event.getEventType()!=AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED)return;
        if(event.getDisplayId()!=1)return;
        if(getPackageName().contentEquals(String.valueOf(event.getPackageName())))return;
        // Only compare package/class identifiers. No node tree, text or application data.
        home=HOME.contentEquals(String.valueOf(event.getPackageName())) &&
            (HOME+".SubScreenLauncher").contentEquals(String.valueOf(event.getClassName()));
        refresh();
    }
    private boolean allowed(Display d){
        return home && !RearActivity.isVisible() && d!=null && d.getState()==Display.STATE_ON
            && !getSystemService(KeyguardManager.class).isKeyguardLocked();
    }
    private void refresh(){
        Display d=LiftService.target(this);
        if(!allowed(d)){removeGrip();return;}
        if(grip!=null)return;
        try{
            Context context=createWindowContext(d,WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,null);
            wm=context.getSystemService(WindowManager.class);
            int w=wm.getCurrentWindowMetrics().getBounds().width(),h=wm.getCurrentWindowMetrics().getBounds().height();
            if(w<h || context.getDisplay()==null || context.getDisplay().getDisplayId()!=1)return;
            View v=new View(context);v.setContentDescription("向左滑动打开 RearTools");
            int strip=Math.round(w*.061f);
            int tall=Math.round(h*.345f);
            GradientDrawable pill=new GradientDrawable();
            pill.setColor(0xcbe9f4ff);pill.setCornerRadius(200f);
            pill.setStroke(2,0x80253558);
            v.setBackground(new android.graphics.drawable.InsetDrawable(pill,strip*62/100,tall/5,strip*19/100,tall/5));
            v.setOnTouchListener((view,e)->{
                int a=e.getActionMasked();
                if(a==MotionEvent.ACTION_DOWN){gesture.start(e.getRawX(),e.getRawY(),e.getEventTime(),w);view.setAlpha(.7f);}
                else if(a==MotionEvent.ACTION_CANCEL||a==MotionEvent.ACTION_POINTER_DOWN){gesture.cancel();view.setAlpha(1f);}
                else if(a==MotionEvent.ACTION_MOVE||a==MotionEvent.ACTION_UP){
                    if(a==MotionEvent.ACTION_UP)view.setAlpha(1f);
                    if(gesture.update(e.getRawX(),e.getRawY(),e.getEventTime(),e.getPointerCount(),a==MotionEvent.ACTION_UP)&&allowed(d)){
                        v.performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK);
                        handler.post(()->{
                            if(!allowed(d))return;
                            removeGrip();
                            String err=RearLaunch.open(this);
                            if(err!=null){RearLaunch.hint(this,err);refresh();}
                            else handler.postDelayed(this::refresh,1750);
                        });
                    }
                }
                return true;
            });
            WindowManager.LayoutParams p=new WindowManager.LayoutParams(strip,tall,WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
              WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE|WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL|WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,PixelFormat.TRANSLUCENT);
            p.gravity=Gravity.RIGHT|Gravity.CENTER_VERTICAL;
            p.setTitle("RearTools swipe handle");
            wm.addView(v,p);grip=v;note="背屏右侧中部向左滑";Log.i(LiftService.TAG,"rear swipe handle attached");
        }catch(RuntimeException blocked){
            note="系统未允许背屏手势条";removeGrip();
            Log.w(LiftService.TAG,"Edge unavailable: "+blocked.getClass().getSimpleName());
        }
    }
    private void removeGrip(){
        gesture.cancel();
        if(grip!=null && wm!=null)try{wm.removeViewImmediate(grip);}catch(RuntimeException ignored){}
        grip=null;wm=null;
    }
    @Override public void onDisplayAdded(int id){if(id==1)refresh();}
    @Override public void onDisplayRemoved(int id){if(id==1){home=false;removeGrip();}}
    @Override public void onDisplayChanged(int id){if(id==1)refresh();}
    @Override public void onInterrupt(){home=false;removeGrip();}
    @Override public void onDestroy(){
        if(instance==this)instance=null;
        if(registered){unregisterReceiver(state);getSystemService(DisplayManager.class).unregisterDisplayListener(this);}
        handler.removeCallbacksAndMessages(null);removeGrip();super.onDestroy();
    }
}
