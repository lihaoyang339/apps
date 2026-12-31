package studio.reartools;

import android.app.KeyguardManager;
import android.app.ActivityManager;
import android.content.*;
import android.os.*;
import android.view.*;
import android.hardware.display.DisplayManager;
import android.util.Log;
import java.lang.ref.WeakReference;
import org.json.*;

/** Owns the whole rear UI. No reference to, or callback contract with, a primary Activity. */
public final class RearActivity extends WebPanel implements DisplayManager.DisplayListener {
    private static WeakReference<RearActivity> current=new WeakReference<>(null);
    private boolean closing,initialised,visible,focused,registered,resumed;
    private String tool="home";
    private final VideoSwipe videoSwipe=new VideoSwipe();
    private final android.graphics.RectF videoBounds=new android.graphics.RectF();
    private boolean ownsVideoContact;
    private DisplayManager displays;
    private final Handler handler=new Handler(Looper.getMainLooper());
    static boolean isVisible(){RearActivity a=current.get();return a!=null&&a.visible&&!a.closing;}
    static void refreshSettings(){RearActivity a=current.get();if(a!=null)a.publish();}
    static JSONObject preferences(Context c,String type)throws JSONException{
        SharedPreferences p=c.getSharedPreferences("touch",MODE_PRIVATE);
        return new JSONObject().put("type",type).put("theme",p.getString("theme","tide"))
            .put("speed",p.getFloat("speed",1)).put("margin",p.getInt("margin",34))
            .put("mirror",p.getBoolean("mirrorX",true)).put("pointer",PointerService.connected());
    }
    @Override protected void onCreate(Bundle state){
        super.onCreate(state);
        if(!targetMatches()){Log.w(LiftService.TAG,"Rejected display fallback");finish();return;}
        current=new WeakReference<>(this);
        displays=getSystemService(DisplayManager.class);
        displays.registerDisplayListener(this,handler);registered=true;
        setTurnScreenOn(true);
        createPanel(true);
    }
    private boolean targetMatches(){
        Display d=LiftService.target(this),actual=getDisplay();
        return d!=null&&actual!=null&&actual.isValid()&&d.getDisplayId()==actual.getDisplayId();
    }
    boolean canUse(){return focused&&canReceive();}
    private boolean canReceive(){
        return resumed&&visible&&!closing&&targetMatches()&&getDisplay().getState()==Display.STATE_ON
            && !getSystemService(KeyguardManager.class).isKeyguardLocked();
    }
    static boolean canPoint(){
        RearActivity a=current.get();return a!=null&&a.canUse()&&(a.tool.equals("pad")||a.tool.equals("video"));
    }
    @Override protected void onStart(){
        super.onStart();if(isFinishing())return;
        visible=true;EdgeService.suspendGrip();publish();
    }
    @Override protected void onResume(){super.onResume();resumed=true;if(!isFinishing())publish();}
    @Override protected void onNewIntent(Intent it){super.onNewIntent(it);setIntent(it);publish();}
    @Override void publish(){
        if(!ready||closing||!visible||!targetMatches())return;
        try{
            boolean first=!initialised;
            emit(preferences(this,first?"config":"update").put("id",getDisplay().getDisplayId()).put("active",canUse()));
            initialised=true;
            if(first){
                Log.i(LiftService.TAG,"rear ready display="+getDisplay().getDisplayId()+" task="+getTaskId());
                handler.postDelayed(()->{
                    if(isFinishing()||isDestroyed())return;
                    boolean primary=false;
                    for(ActivityManager.AppTask task:getSystemService(ActivityManager.class).getAppTasks()){
                        try{
                            android.app.ActivityManager.RecentTaskInfo info=task.getTaskInfo();
                            if(info.topActivity!=null && info.topActivity.getPackageName().equals(getPackageName()) &&
                               !info.topActivity.getClassName().equals(RearActivity.class.getName()))primary=true;
                        }catch(RuntimeException ignored){}
                    }
                    Log.i(LiftService.TAG,"standalone check rear="+visible+" primaryTask="+primary+" display="+getDisplay().getDisplayId()+" focused="+focused);
                },2400);
            }
        }catch(JSONException e){abortPanel();}
    }
    @Override void handle(JSONObject m)throws Exception{
        String type=m.optString("type");
        if(type.equals("exit")){closePanel();return;}
        if(!canUse())return;
        if(type.equals("cancel")){PointerService.clearPad();return;}
        if(type.equals("prefs")){
            getSharedPreferences("touch",MODE_PRIVATE).edit()
                .putString("theme",m.getString("theme")).putBoolean("mirrorX",m.getBoolean("mirror"))
                .putFloat("speed",(float)Math.max(.4,Math.min(2,m.getDouble("speed")))).apply();
            return;
        }
        if(type.equals("tool")){
            String requested=m.optString("tool");
            if(!requested.equals("home")&&!requested.equals("deck")&&!requested.equals("pad")&&!requested.equals("video"))return;
            tool=requested;PointerService.clearPad();videoSwipe.cancel();videoBounds.setEmpty();
            if(tool.equals("video")){
                float w=web.getWidth(), h=web.getHeight();
                float x=(float)m.optDouble("left",0),y=(float)m.optDouble("top",0);
                float r=(float)m.optDouble("right",0),b=(float)m.optDouble("bottom",0);
                if(x>=0&&x<r&&r<=1&&y>=0&&y<b&&b<=1)videoBounds.set(x*w,y*h,r*w,b*h);
            }
        }
        if(type.equals("pointer")&&tool.equals("pad")&&canPoint())PointerService.input(m);
        if(type.equals("swipe")&&videoBounds.isEmpty()&&tool.equals("video")&&canPoint())PointerService.page(m.optInt("direction",0));
        if(web!=null && (type.equals("tool")||m.optBoolean("click")))web.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
    }
    @Override public boolean dispatchTouchEvent(MotionEvent event){
        // A gesture sent to display 0 takes focus. HyperOS delivers the next
        // rear DOWN before onWindowFocusChanged(true). Keep this contact whole.
        // handle() and PointerService still require focus before any output.
        if(!canReceive()
            ||(event.getFlags()&MotionEvent.FLAG_WINDOW_IS_OBSCURED)!=0){
            videoSwipe.cancel();return true;
        }
        final int action=event.getActionMasked();
        if(action==MotionEvent.ACTION_DOWN){
            ownsVideoContact=tool.equals("video")&&videoBounds.contains(event.getX(),event.getY());
            if(ownsVideoContact)videoSwipe.begin(event.getX(),event.getY(),videoBounds.height());
        }
        if(!ownsVideoContact)return super.dispatchTouchEvent(event);
        // The native contact survives display focus hand-off. Never forward it to
        // the WebView as well, so a single swipe cannot be dispatched twice.
        if(event.getPointerCount()!=1||action==MotionEvent.ACTION_CANCEL)videoSwipe.cancel();
        if(action==MotionEvent.ACTION_UP){
            int direction=videoSwipe.finish(event.getX(),event.getY());
            ownsVideoContact=false;
            if(direction!=0&&canUse()&&tool.equals("video"))PointerService.page(direction);
        }else if(action==MotionEvent.ACTION_CANCEL)ownsVideoContact=false;
        return true;
    }
    @Override public void onWindowFocusChanged(boolean f){
        super.onWindowFocusChanged(f);focused=f;if(!f)PointerService.clearPad();publish();
    }
    @Override public void onDisplayChanged(int id){
        if(id!=1)return;
        if(!targetMatches()){closePanel();return;}
        if(!canUse())PointerService.clearPad();
        publish();
    }
    @Override public void onDisplayRemoved(int id){if(id==1)closePanel();}
    @Override public void onDisplayAdded(int id){}
    @Override public void onBackPressed(){closePanel();}
    @Override protected void onPause(){resumed=false;videoSwipe.cancel();PointerService.clearPad();super.onPause();}
    @Override protected void onStop(){
        visible=false;PointerService.clearPad();super.onStop();
    }
    @Override protected void onDestroy(){
        handler.removeCallbacksAndMessages(null);
        if(registered)displays.unregisterDisplayListener(this);
        if(current.get()==this){current.clear();PointerService.clearPad();}
        super.onDestroy();
    }
    @Override void abortPanel(){closePanel();}
    private void closePanel(){
        if(closing)return;closing=true;visible=false;PointerService.clearPad();
        if(web!=null)web.setVisibility(View.GONE);
        if(!isFinishing()){if(isTaskRoot())finishAndRemoveTask();else finish();}
    }
}
