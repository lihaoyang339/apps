package studio.reartools;

import android.content.*;
import android.os.*;
import android.provider.Settings;
import android.net.Uri;
import android.view.Display;
import android.util.Log;
import org.json.*;

/** The temporary configuration window is only opened from the app shortcut. */
public final class MainActivity extends WebPanel {
    private boolean visible;
    @Override protected void onCreate(Bundle state){super.onCreate(state);createPanel(false);}
    @Override protected void onStart(){
        super.onStart();visible=true;LiftService.panel=new java.lang.ref.WeakReference<>(this);
    }
    @Override protected void onResume(){super.onResume();RearLaunch.ensureSensor(this);publish();}
    @Override protected void onStop(){
        visible=false;if(LiftService.panel.get()==this)LiftService.panel.clear();super.onStop();
    }
    @Override protected void onDestroy(){super.onDestroy();Log.i(LiftService.TAG,"settings destroyed");}
    @Override public void onBackPressed(){finish();}
    @Override void abortPanel(){finish();}
    private void setLift(boolean on){
        if(!visible)return;
        Intent i=new Intent(this,LiftService.class);
        getSharedPreferences("touch",MODE_PRIVATE).edit().putBoolean("lift",on).apply();
        if(on)RearLaunch.ensureSensor(this);
        else{stopService(i);LiftService.report("抬起唤醒已关闭。");}
    }
    void liftState(){
        if(!visible||!ready)return;
        boolean available=LiftService.target(this)!=null;
        try{emit(new JSONObject().put("type","liftState").put("available",available)
           .put("on",LiftService.running).put("note",available?LiftService.status:"请先确认妙享背屏已开启。"));}
        catch(JSONException ignored){}
    }
    @Override void publish(){
        if(!ready||!visible||isFinishing())return;
        try{
            liftState();emit(RearActivity.preferences(this,"prefs"));
            Display d=LiftService.target(this);
            emit(new JSONObject().put("type","controls").put("found",d!=null)
                .put("edge",EdgeService.summary()).put("pointer",PointerService.connected()));
        }catch(JSONException ignored){}
    }
    @Override void handle(JSONObject m)throws Exception{
        if(!visible || !hasWindowFocus())return;
        switch(m.getString("type")){
            case "lift":setLift(m.getBoolean("on"));break;
            case "tryWake":if(LiftService.current!=null)LiftService.current.requestWake(true);break;
            case "settings":startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:"+getPackageName())));break;
            case "access":startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS));break;
            case "prefs":
                getSharedPreferences("touch",MODE_PRIVATE).edit()
                    .putString("theme",m.getString("theme")).putBoolean("mirrorX",m.getBoolean("mirror"))
                    .putInt("margin",Math.max(32,Math.min(41,m.getInt("margin"))))
                    .putFloat("speed",(float)Math.max(.4,Math.min(2,m.getDouble("speed")))).apply();
                RearActivity.refreshSettings();break;
            case "launch":
                String error=RearLaunch.open(this);
                if(error==null)finish();else RearLaunch.hint(this,error);break;
            case "quit":finish();break;
        }
    }
}
