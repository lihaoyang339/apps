package studio.reartools;

import android.app.*;
import android.content.*;
import android.view.Display;
import android.util.Log;
import android.widget.Toast;

final class RearLaunch {
    private RearLaunch(){}
    static String open(Context c){
        Display d=LiftService.target(c);
        if(d==null)return "未找到内置背屏。请先打开小米妙享背屏。";
        if(c.getSystemService(KeyguardManager.class).isKeyguardLocked())return "请先解锁手机。";
        if(d.getState()!=Display.STATE_ON && LiftService.current!=null)LiftService.current.requestWake(true);
        Intent it=new Intent(c,RearActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|
            Intent.FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS|Intent.FLAG_ACTIVITY_NO_ANIMATION);
        try{
            if(!c.getSystemService(ActivityManager.class).isActivityStartAllowedOnDisplay(c,d.getDisplayId(),it))
                return "系统不允许应用在背屏启动。";
            c.startActivity(it,ActivityOptions.makeBasic().setLaunchDisplayId(d.getDisplayId()).toBundle());
            Log.i(LiftService.TAG,"request rear display="+d.getDisplayId());return null;
        }catch(RuntimeException ex){
            Log.w(LiftService.TAG,"Rear start failed "+ex.getClass().getSimpleName());
            return "系统没有允许背屏启动。";
        }
    }
    static void ensureSensor(Context c){
        if(LiftService.running || LiftService.target(c)==null ||
            !c.getSharedPreferences("touch",Context.MODE_PRIVATE).getBoolean("lift",true))return;
        try{c.startForegroundService(new Intent(c,LiftService.class));}
        catch(RuntimeException e){LiftService.report("系统未允许启动抬起唤醒服务。");}
    }
    static void hint(Context c,String why){if(why!=null)Toast.makeText(c,why,Toast.LENGTH_SHORT).show();}
}
