package studio.reartools;

import android.app.*;
import android.content.*;
import android.os.*;
import android.hardware.*;
import android.hardware.display.DisplayManager;
import android.view.Display;
import android.util.Log;
import java.lang.ref.WeakReference;

/** An explicit, stoppable sensor session. No overlay, simulated input, private API or lock dismissal. */
public final class LiftService extends Service implements SensorEventListener {
    static final String TAG="RearToolsLift",CHANNEL="rear_lift_v2";
    static final String STOP="studio.reartools.STOP_LIFT";
    static boolean running;
    static String status="";
    static WeakReference<MainActivity> panel=new WeakReference<>(null);
    private final Handler ui=new Handler(Looper.getMainLooper());
    private final LiftGesture detector=new LiftGesture();
    private SensorManager sensors;
    private Sensor accel, proximity, trigger;
    private PowerManager.WakeLock pulse;
    private boolean covered, registered,failed;
    private long latest;
    private final TriggerEventListener significant=new TriggerEventListener(){
        @Override public void onTrigger(TriggerEvent e){
            if(!registered)return;
            // The low-power detector only requests fresh accelerometer data.
            // It never wakes a display by itself.
            ui.postDelayed(()->{if(registered && trigger!=null)sensors.requestTriggerSensor(this,trigger);},2800);
        }
    };
    static Display target(Context c){
        if(!"madrid".equalsIgnoreCase(Build.DEVICE)||!"Xiaomi".equalsIgnoreCase(Build.MANUFACTURER))return null;
        Display d=c.getSystemService(DisplayManager.class).getDisplay(1);
        if(d==null || !d.isValid() || d.getDisplayId()==Display.DEFAULT_DISPLAY)return null;
        Display.Mode mode=d.getMode();
        int x=mode.getPhysicalWidth(),y=mode.getPhysicalHeight();
        if(Math.max(x,y)>1150||Math.max(x,y)<800||Math.min(x,y)<480||Math.min(x,y)>700)return null;
        return d;
    }
    static void report(String text){
        status=text;Log.i(TAG,text);
        MainActivity a=panel.get();if(a!=null)a.liftState();
    }
    @Override public IBinder onBind(Intent i){return null;}
    @Override public int onStartCommand(Intent i,int flags,int id){
        if(i==null || STOP.equals(i.getAction())){
            getSharedPreferences("touch",MODE_PRIVATE).edit().putBoolean("lift",false).apply();
            stopSelf();return START_NOT_STICKY;
        }
        NotificationManager nm=getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(CHANNEL,"背屏抬起唤醒",NotificationManager.IMPORTANCE_LOW));
        PendingIntent show=PendingIntent.getActivity(this,1,new Intent(this,MainActivity.class),PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        PendingIntent stop=PendingIntent.getService(this,2,new Intent(this,LiftService.class).setAction(STOP),PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n=new Notification.Builder(this,CHANNEL)
            .setContentTitle("抬起唤醒背屏").setContentText("翻到背面并抬起时请求点亮原厂背屏")
            .setSmallIcon(android.R.drawable.ic_menu_view).setContentIntent(show).setOnlyAlertOnce(true)
            .addAction(new Notification.Action.Builder((android.graphics.drawable.Icon)null,"停止",stop).build())
            .setOngoing(true).build();
        startForeground(82,n);
        if(running)return START_NOT_STICKY;
        Display d=target(this);
        if(d==null){fail("未识别到本机的内置背屏。");return START_NOT_STICKY;}
        sensors=getSystemService(SensorManager.class);
        accel=sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER,true);
        if(accel==null)accel=sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
        proximity=sensors.getDefaultSensor(Sensor.TYPE_PROXIMITY);
        if(accel==null || !sensors.registerListener(this,accel,60000,ui)){
            fail("运动传感器暂不可用。");return START_NOT_STICKY;
        }
        registered=running=true;
        if(proximity!=null)sensors.registerListener(this,proximity,SensorManager.SENSOR_DELAY_NORMAL,ui);
        if(!accel.isWakeUpSensor()){
            trigger=sensors.getDefaultSensor(Sensor.TYPE_MOTION_DETECT);
            if(trigger==null) trigger=sensors.getDefaultSensor(Sensor.TYPE_SIGNIFICANT_MOTION);
            if(trigger!=null)sensors.requestTriggerSensor(significant,trigger);
        }
        Log.i(TAG,"ready display="+d.getDisplayId()+" size="+d.getMode().getPhysicalWidth()+"x"+d.getMode().getPhysicalHeight()
            +" state="+d.getState()+" wakeSensor="+accel.isWakeUpSensor()+" trigger="+(trigger!=null)+" proximity="+(proximity!=null));
        report("已开启 · 将背屏朝上放稳，再拿起并向自己倾斜。");
        return START_NOT_STICKY;
    }
    private void fail(String reason){failed=true;running=false;report(reason);stopSelf();}
    @Override public void onAccuracyChanged(Sensor s,int a){}
    @Override public void onSensorChanged(SensorEvent e){
        if(!running)return;
        if(e.sensor==proximity){covered=e.values[0]<Math.min(5f,proximity.getMaximumRange());return;}
        if(e.sensor!=accel || e.timestamp<=latest)return;
        latest=e.timestamp;
        if(SystemClock.elapsedRealtimeNanos()-e.timestamp>500000000L){detector.reset();return;}
        double g=SensorManager.GRAVITY_EARTH;
        if(detector.sample(e.timestamp/1000000L,e.values[0]/g,e.values[1]/g,e.values[2]/g,covered)){
            if(!RearActivity.isVisible())requestWake(false);
        }
    }
    static LiftService current;
    @Override public void onCreate(){super.onCreate();current=this;}
    private void drop(){
        if(pulse!=null && pulse.isHeld())pulse.release();
        pulse=null;
    }
    @SuppressWarnings("deprecation")
    void requestWake(boolean manual){
        if(!running||(!manual&&RearActivity.isVisible()))return;
        final Display d=target(this);
        if(d==null){fail("背屏不可用，已停止。");return;}
        // Some firmware reports STATE_ON while the rear launcher still shows a dim clock.
        // A state flag alone must not suppress a user's real lift gesture.
        try{
            Context secondary=createDisplayContext(d);
            PowerManager pm=secondary.getSystemService(PowerManager.class);
            if(secondary.getDisplay()==null || secondary.getDisplay().getDisplayId()!=d.getDisplayId() || pm==null){
                report("无法获取背屏电源管理。");return;
            }
            drop();
            // A short request tied to the rear display's context, never a permanent screen lock.
            // No arbitrary Activity is shown on the lock screen.
            pulse=pm.newWakeLock(PowerManager.SCREEN_BRIGHT_WAKE_LOCK|PowerManager.ACQUIRE_CAUSES_WAKEUP,"RearTools:Lift");
            pulse.setReferenceCounted(false);
            int before=d.getState();
            pulse.acquire(2600);
            report("已向背屏发出唤醒请求。");
            ui.postDelayed(()->{
                if(!running)return;
                int after=d.getState();
                Log.i(TAG,"request manual="+manual+" previous="+before+" after="+after);
                if(after==Display.STATE_ON){
                    report("系统报告背屏已亮，请在原厂首页直接试滑。");
                }else report("背屏未进入亮屏状态。可检查系统对本应用的亮屏权限。");
            },650);
        }catch(RuntimeException e){drop();report("系统限制了背屏唤醒。请检查本应用的亮屏权限。");}
    }
    @Override public void onDestroy(){
        running=false;registered=false;ui.removeCallbacksAndMessages(null);
        if(sensors!=null){
            sensors.unregisterListener(this);
            if(trigger!=null)sensors.cancelTriggerSensor(significant,trigger);
        }
        drop();current=null;stopForeground(STOP_FOREGROUND_REMOVE);
        if(!failed)report("抬起唤醒已关闭。");
        super.onDestroy();
    }
}
