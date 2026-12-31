package studio.daixu;

import android.content.*;
import android.content.pm.PackageManager;
import android.health.connect.*;
import android.health.connect.datatypes.*;
import android.os.*;
import java.time.Instant;
import java.util.*;
import static android.health.connect.datatypes.SleepSessionRecord.StageType.*;
import static studio.daixu.History.Span;

final class SleepSync {
    static final String MI="com.mi.health",HW="com.huawei.health";
    static final String READ=HealthPermissions.READ_SLEEP,BACK=HealthPermissions.READ_HEALTH_DATA_IN_BACKGROUND;
    private static long last;
    private static SleepSync active;
    static boolean editing;
    private final Context app;
    private final SharedPreferences prefs;
    private final String source;
    private final Runnable callback;
    private final long now=System.currentTimeMillis();
    private final ArrayList<Span> asleep=new ArrayList<>(),awake=new ArrayList<>();
    private int pages,supplied;
    private SleepSync(Context c,String source,Runnable done){
        app=c.getApplicationContext();prefs=Restore.prefs(app);this.source=source;callback=done;
    }
    static boolean permission(Context c,String p){
        return c.checkSelfPermission(p)==PackageManager.PERMISSION_GRANTED;
    }
    static boolean valid(String source){return MI.equals(source)||HW.equals(source);}
    static String source(Context c){return Restore.prefs(c).getString("source","");}
    static String name(String s){return MI.equals(s)?"小米运动健康":HW.equals(s)?"华为运动健康":"未连接";}
    static boolean writes(Context c,String pkg){
        return valid(pkg)&&c.getPackageManager().checkPermission(HealthPermissions.WRITE_SLEEP,pkg)==PackageManager.PERMISSION_GRANTED;
    }
    static void maybe(Context c,boolean background,boolean force,Runnable done){
        String pkg=source(c);
        long tick=SystemClock.elapsedRealtime();
        if(!valid(pkg)||!permission(c,READ)||background&&!permission(c,BACK)||editing
             ||!force&&last!=0&&tick-last<(background?900000L:60000L)){
            if(done!=null)done.run();
            return;
        }
        if(active!=null&&!force){if(done!=null)done.run();return;}
        last=tick;active=new SleepSync(c,pkg,done);
        SleepSync job=active;
        new Handler(Looper.getMainLooper()).postDelayed(()->{
            if(active==job)job.finish("同步超时，请重试",false);
        },18000);
        job.page(-1);
    }
    static void cancel(){active=null;last=0;}
    private void page(long token){
        if(active!=this)return;
        if(++pages>20){finish("记录较多，请稍后重试",false);return;}
        try{
            HealthConnectManager manager=app.getSystemService(HealthConnectManager.class);
            if(manager==null){finish("系统健康数据服务不可用",false);return;}
            ReadRecordsRequestUsingFilters.Builder<SleepSessionRecord> q=
                new ReadRecordsRequestUsingFilters.Builder<>(SleepSessionRecord.class)
                .addDataOrigins(new DataOrigin.Builder().setPackageName(source).build())
                .setTimeRangeFilter(new TimeInstantRangeFilter.Builder()
                    .setStartTime(Instant.ofEpochMilli(now-History.WINDOW-History.DAY))
                    .setEndTime(Instant.ofEpochMilli(now)).build()).setPageSize(250);
            if(token!=-1)q.setPageToken(token);
            manager.readRecords(q.build(),app.getMainExecutor(),new OutcomeReceiver<ReadRecordsResponse<SleepSessionRecord>,HealthConnectException>(){
                @Override public void onResult(ReadRecordsResponse<SleepSessionRecord> result){
                    if(active!=SleepSync.this)return;
                    for(SleepSessionRecord r:result.getRecords())add(r);
                    if(result.getNextPageToken()!=-1){page(result.getNextPageToken());return;}
                    finish(null,true);
                }
                @Override public void onError(HealthConnectException e){
                    finish("读取失败，检查系统睡眠权限",false);
                }
            });
        }catch(RuntimeException|LinkageError error){finish("系统未开放睡眠读取",false);}
    }
    private void add(SleepSessionRecord r){
        supplied++;
        if(!source.equals(r.getMetadata().getDataOrigin().getPackageName())||
            r.getMetadata().getRecordingMethod()==Metadata.RECORDING_METHOD_MANUAL_ENTRY)return;
        long start=Math.max(now-History.WINDOW,r.getStartTime().toEpochMilli()),end=r.getEndTime().toEpochMilli();
        if(start>=end||end>now)return;
        if(r.getStages().isEmpty()){asleep.add(new Span(start,end));return;}
        for(SleepSessionRecord.Stage st:r.getStages()){
            long a=Math.max(start,st.getStartTime().toEpochMilli()),b=Math.min(end,st.getEndTime().toEpochMilli());
            if(a>=b)continue;
            switch(st.getType()){
                case STAGE_TYPE_SLEEPING,STAGE_TYPE_SLEEPING_LIGHT,STAGE_TYPE_SLEEPING_DEEP,STAGE_TYPE_SLEEPING_REM
                    -> asleep.add(new Span(a,b));
                default -> awake.add(new Span(a,b));
            }
        }
    }
    private void finish(String message,boolean ok){
        if(active!=this)return;
        active=null;
        if(!source.equals(source(app))||!permission(app,READ)||editing){
            last=0;if(callback!=null)callback.run();return;
        }
        if(ok){
            ArrayList<Span> intervals=History.minus(asleep,awake);
            long n=new Adjustment(prefs).auto(prefs,intervals);
            if(n<0){last=0;message="离开观看页面后再同步";}
            else if(n>0)message="已扣除 "+Appeal.duration(n);
            else if(intervals.isEmpty())message=supplied>0?"没有可用的睡眠时段":writes(app,source)?"未收到运动健康的睡眠记录":"请先允许运动健康写入睡眠";
            else message="已核对睡眠，没有新的重叠";
        }
        prefs.edit().putString("sleepState",message).putLong("sleepChecked",System.currentTimeMillis()).apply();
        if(callback!=null)callback.run();
    }
}
