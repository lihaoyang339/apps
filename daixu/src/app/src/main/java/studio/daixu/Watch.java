package studio.daixu;

import android.app.*;
import android.app.usage.*;
import android.content.*;
import android.os.*;
import android.media.AudioManager;
import android.media.AudioPlaybackConfiguration;
import java.time.*;
import static android.app.usage.UsageEvents.Event.*;

public final class Watch extends Service {
    private final Handler ui=new Handler(Looper.getMainLooper());
    private HandlerThread events;
    private Handler query;
    private final BroadcastReceiver screen=new BroadcastReceiver(){
        @Override public void onReceive(Context ctx,Intent i){
            if (Intent.ACTION_SCREEN_OFF.equals(i.getAction())) {
                cycle++;
                ui.removeCallbacks(next);
                render("");
            } else pollNow();
        }
    };
    static Watch live;
    private History history;
    private long lastTrim,nextHealth;
    static volatile boolean alive;
    static volatile long total;
    static volatile String current="";
    static volatile long previewUntil;
    static volatile int previewKind;
    static volatile long watched,breakUntil;
    private final Logic.Streak streak=new Logic.Streak();
    private int boot;
    private SharedPreferences prefs;
    private PowerManager power;
    private KeyguardManager lock;
    private Palette palette;
    private AudioManager audio;
    private final AudioManager.AudioPlaybackCallback playback=new AudioManager.AudioPlaybackCallback(){
        @Override public void onPlaybackConfigChanged(java.util.List<AudioPlaybackConfiguration> ignored){
            // A media transition is a cue to re-check managed apps, not proof of a short video.
            if(running&&power.isInteractive()&&!lock.isKeyguardLocked()&&SystemClock.elapsedRealtime()-lastSample>150)pollNow();
        }
    };
    private Panel panel;
    private boolean running;
    private long lastSample,lastSaved;
    private int cycle;
    private String lastQueryPage="",lastPackage="";
    private long roundStart;
    private long previousWall;
    private final Runnable next=this::poll;

    @Override public void onCreate() {
        super.onCreate();
        prefs=Restore.prefs(this);
        panel=new Panel(this);
        palette=new Palette(this);
        power=getSystemService(PowerManager.class);
        lock=getSystemService(KeyguardManager.class);
        audio=getSystemService(AudioManager.class);
        try{audio.registerAudioPlaybackCallback(playback,ui);}catch(RuntimeException ignored){}
        IntentFilter filter=new IntentFilter(Intent.ACTION_SCREEN_ON);
        filter.addAction(Intent.ACTION_SCREEN_OFF);
        filter.addAction(Intent.ACTION_USER_PRESENT);
        filter.addAction(Intent.ACTION_TIME_CHANGED);
        filter.addAction(Intent.ACTION_TIMEZONE_CHANGED);
        registerReceiver(screen,filter,RECEIVER_NOT_EXPORTED);
        events=new HandlerThread("PageEvents");
        events.start();
        query=new Handler(events.getLooper());
        total=prefs.getLong("used",0);
        roundStart=prefs.getLong("roundStart",0);
        boot=android.provider.Settings.Global.getInt(getContentResolver(),android.provider.Settings.Global.BOOT_COUNT,-1);
        streak.restore(prefs.getLong("streak",0),prefs.getLong("lastViewed",0),
            prefs.getLong("lastViewedWall",0),boot>=0&&boot==prefs.getInt("streakBoot",-2),
            SystemClock.elapsedRealtime(),System.currentTimeMillis());
        watched=streak.watched;breakUntil=0;
        history=History.read(prefs.getString("timeline",null),total,watched,prefs.getLong("lastViewedWall",0));
        lastTrim=System.currentTimeMillis();
        history.trim(lastTrim);
        live=this;
        getSystemService(NotificationManager.class).createNotificationChannel(
            new NotificationChannel("watch","运行状态",NotificationManager.IMPORTANCE_LOW));
    }

    @Override public int onStartCommand(Intent i,int flags,int id) {
        if (i!=null && "pause".equals(i.getAction())) prefs.edit().putBoolean("enabled",false).apply();
        if(!prefs.getBoolean("enabled",false) || !Restore.usage(this)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        PendingIntent open=PendingIntent.getActivity(this,0,new Intent(this,MainActivity.class),PendingIntent.FLAG_IMMUTABLE);
        PendingIntent stop=PendingIntent.getService(this,1,new Intent(this,Watch.class).setAction("pause"),PendingIntent.FLAG_IMMUTABLE);
        Notification n=new Notification.Builder(this,"watch").setSmallIcon(R.drawable.mark)
            .setContentTitle("待续正在运行").setContentText("B 站、视频号、抖音 · 点按打开设置")
            .setContentIntent(open).setOngoing(true).setShowWhen(false).setOnlyAlertOnce(true)
            .setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
            .addAction(new Notification.Action.Builder(null,"暂停",stop).build()).build();
        startForeground(18,n);
        running=alive=true;
        pollNow();
        return START_STICKY;
    }
    private void pollNow(){
        cycle++;
        ui.removeCallbacks(next);
        if(running) poll();
    }
    private void poll(){
        int token=cycle;
        if(!power.isInteractive() || lock.isKeyguardLocked()){
            render("");
            if(power.isInteractive()) ui.postDelayed(next,2000);
            return;
        }
        final boolean migrate=total>0 && total<Logic.HOUR && roundStart==0;
        query.post(()->{
            String page="";
            boolean valid=Restore.usage(this);
            if(valid) {
                try { page=palette.verify(foreground()); } catch(RuntimeException ignored){ previousWall=0; }
            }
            final String result=page;
            final long recovered=valid&&migrate?legacyStart():0;
            ui.post(()->{
                if(!running || token!=cycle) return;
                if(roundStart==0 && recovered>0){roundStart=recovered;save();}
                boolean safe=power.isInteractive()&&!lock.isKeyguardLocked()&&
                    (audio==null||audio.getMode()==AudioManager.MODE_NORMAL);
                render(safe?result:"");
                if(!valid){stopSelf();return;}
                ui.postDelayed(next,result.isEmpty()?440:180);
            });
        });
    }
    // Filter managed packages at the OS level and keep only the current page identity.
    private String foreground(){
        long now=System.currentTimeMillis();
        long elapsed=SystemClock.elapsedRealtime();
        boolean reset=previousWall==0 || now<previousWall || now-previousWall>60000;
        long from=reset?now-Math.min(elapsed,86400000L):previousWall-2500;
        if(reset){lastQueryPage="";lastPackage="";}
        UsageEventsQuery q=new UsageEventsQuery.Builder(Math.max(0,from),now+1)
            .setEventTypes(ACTIVITY_RESUMED,ACTIVITY_PAUSED,ACTIVITY_STOPPED)
            .setPackageNames(Logic.BILI,Logic.WECHAT,Logic.DOUYIN).build();
        UsageEvents ev=getSystemService(UsageStatsManager.class).queryEvents(q);
        if(ev==null){previousWall=0; return "";}
        UsageEvents.Event e=new UsageEvents.Event();
        while(ev.hasNextEvent()){
            ev.getNextEvent(e);
            String pkg=e.getPackageName(),name=e.getClassName();
            if(e.getEventType()==ACTIVITY_RESUMED){
                lastPackage=pkg;lastQueryPage=name==null?"":name;
            }else if((e.getEventType()==ACTIVITY_PAUSED||e.getEventType()==ACTIVITY_STOPPED)
                    &&lastPackage.equals(pkg)&&lastQueryPage.equals(name)){
                lastQueryPage="";lastPackage="";
            }
        }
        previousWall=now;
        return Logic.classify(lastPackage,lastQueryPage);
    }
    // Older builds only saved elapsed time. Recover the first overlap once, if available.
    private long legacyStart(){
        try{
            long now=System.currentTimeMillis();
            long installed=getPackageManager().getPackageInfo(getPackageName(),0).firstInstallTime;
            UsageEventsQuery q=new UsageEventsQuery.Builder(Math.max(installed,now-86400000L),now+1)
                .setEventTypes(ACTIVITY_RESUMED,ACTIVITY_PAUSED,FOREGROUND_SERVICE_START,FOREGROUND_SERVICE_STOP)
                .setPackageNames(Logic.BILI,getPackageName()).build();
            UsageEvents history=getSystemService(UsageStatsManager.class).queryEvents(q);
            UsageEvents.Event event=new UsageEvents.Event();
            boolean watching=false,tracking=false;
            while(history!=null&&history.hasNextEvent()){
                history.getNextEvent(event);
                int type=event.getEventType();
                if(getPackageName().equals(event.getPackageName())){
                    if(type==FOREGROUND_SERVICE_START)tracking=true;
                    if(type==FOREGROUND_SERVICE_STOP)tracking=false;
                }else if(Logic.BILI.equals(event.getPackageName())){
                    if(type==ACTIVITY_RESUMED)watching=true;
                    if(type==ACTIVITY_PAUSED)watching=false;
                }
                if(watching&&tracking)return event.getTimeStamp();
            }
        }catch(Exception ignored){}
        return 0;
    }
    private void save(){
        lastSaved=SystemClock.elapsedRealtime();
        long wall=System.currentTimeMillis();
        if(wall-lastTrim>60000||wall<lastTrim){history.trim(wall);lastTrim=wall;}
        prefs.edit().putString("timeline",history.write()).putLong("used",total).putLong("roundStart",roundStart)
            .putLong("streak",streak.watched).putLong("lastViewed",streak.lastViewed)
            .putLong("lastViewedWall",System.currentTimeMillis()-(lastSaved-streak.lastViewed))
            .putInt("streakBoot",boot).apply();
    }
    boolean tracking(){return streak.tracking||Logic.scope(current)>0;}
    void corrected(History revised,long next,long began,long tail,long last){
        history=revised;total=next;roundStart=began;
        streak.interrupt();
        streak.watched=tail;streak.lastViewed=last;
        watched=tail;breakUntil=tail>0?last+Logic.BREAK:0;
        save();pollNow();
    }
    static void enteredSettings(){
        if(live==null||!live.running)return;
        live.render("");live.pollNow();
    }
    private void render(String page){
        long now=SystemClock.elapsedRealtime();
        long before=total;
        boolean wasWatching=streak.tracking;
        boolean channelsEnabled=prefs.getBoolean("channels",true);
        boolean gray=prefs.getBoolean("gray",true);
        boolean douyin=prefs.getBoolean("douyin",true);
        int target=Logic.stream(page,gray,channelsEnabled,douyin);
        boolean visible=target!=Logic.NORMAL||Logic.BILI.equals(page)||Logic.story(page);
        boolean changed=streak.sample(visible,now,now-lastSample);
        total+=streak.credit;
        history.record(System.currentTimeMillis(),streak.credit,streak.tracking);
        watched=streak.watched;
        breakUntil=!streak.tracking&&watched>0?streak.lastViewed+Logic.BREAK:0;
        boolean red=visible&&streak.red();
        target=Logic.redTarget(page,target,red);
        long began=Logic.roundStarted(roundStart,before,total,System.currentTimeMillis(),streak.tracking);
        if(changed||roundStart!=began){roundStart=began;save();}
        current=page;
        boolean draw=Restore.overlays(this);
        palette.tick(red||gray||channelsEnabled||douyin,target,red?2:prefs.getInt("mic",prefs.getBoolean("retro",true)?2:0));
        boolean watch=visible;
        if(visible||Logic.WECHAT.equals(page)||Logic.DOUYIN.equals(page))previewUntil=0;
        boolean demo=power.isInteractive()&&!lock.isKeyguardLocked()&&now<previewUntil&&!visible;
        boolean show=draw && (demo || (prefs.getBoolean("bar",true) &&
            (watch || (!visible && prefs.getBoolean("everywhere",false) && power.isInteractive() && !lock.isKeyguardLocked()))));
        boolean frameDemo=demo&&previewKind!=0;
        boolean tint=draw&&(red||demo&&previewKind==2);
        boolean assist=(target!=Logic.NORMAL || frameDemo) && draw && "M154FF".equals(Build.MODEL) && Restore.shizuku();
        boolean unlocked=power.isInteractive()&&!lock.isKeyguardLocked();
        String recovery=draw&&unlocked&&streak.red()?Logic.recovery(streak.remaining(now),streak.tracking):null;
        panel.warning=demo?(previewKind==2?Logic.recovery(recovery==null?Logic.BREAK:streak.remaining(now),recovery==null):null):
            recovery!=null?recovery:Logic.warning(watch,streak.watched);
        panel.compact=show?null:recovery;
        panel.update(show,assist,demo?Logic.previewElapsed(total,previewKind==2?30:20):total,demo?(frameDemo?43200:77400):LocalTime.now().toSecondOfDay(),
            prefs.getInt("artwork",Ribbon.VINYL),prefs.getInt("weight",1),
            demo?-1L:roundStart,tint||show&&(target!=Logic.NORMAL||frameDemo),tint);
        if(wasWatching!=streak.tracking||streak.tracking&&now-lastSaved>=5000)save();
        lastSample=now;
        if(!visible&&power.isInteractive()&&!lock.isKeyguardLocked()&&now>=nextHealth){
            nextHealth=now+60_000;
            SleepSync.maybe(this,true,false,null);
            if(System.currentTimeMillis()-lastTrim>Logic.HOUR)save();
        }
    }
    @Override public void onDestroy(){
        if(streak.tracking)render("");
        live=null;running=alive=false;previewUntil=0;cycle++;
        ui.removeCallbacksAndMessages(null);
        unregisterReceiver(screen);
        try{audio.unregisterAudioPlaybackCallback(playback);}catch(RuntimeException ignored){}
        events.quitSafely();
        palette.close();
        panel.close();
        current="";
        save();
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }
    @Override public IBinder onBind(Intent i){return null;}
}
