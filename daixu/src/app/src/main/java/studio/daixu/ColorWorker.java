package studio.daixu;

import java.util.concurrent.*;
import android.os.SystemClock;

// The caller can only choose between three fixed app layers and normal color.
public final class ColorWorker extends IColor.Stub {
    private final ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor();
    private int active=-1;
    private volatile int[] fallback=new int[0];
    private ScheduledFuture<?> pump;
    private long last;
    private PlayerSessions players;
    private Focus foreground;
    private boolean incompatible;
    @Override public int scope(){
        if(incompatible)return -1;
        try{
            if(foreground==null)foreground=new Focus();
            return foreground.scope();
        }catch(ReflectiveOperationException | LinkageError unsupported){
            if(foreground==null){incompatible=true;return -1;}
            return 0;
        }catch(Exception uncertain){return 0;}
    }
    private MediaRoute route;
    private boolean drive,unavailable;
    private void detach(){
        if(route!=null)route.close();
        route=null;
    }
    @Override public synchronized int[] sessions(int target){
        if(target<=0||target!=active)return new int[0];
        if(drive)return fallback;
        try{
            if(players==null)players=new PlayerSessions();
            return players.sessions(target);
        }catch(Exception|LinkageError e){return new int[0];}
    }
    private synchronized void updateRoute(){
        if(!drive||active<=0)return;
        fallback=refresh(active);
    }
    private int[] refresh(int target){
        try{
            if(players==null)players=new PlayerSessions();
            int[] ids=players.sessions(target);
            if(!drive||unavailable)return ids;
            int[] media=players.routable();
            if(route!=null&&(!route.matches(media)||!route.running())){
                if(!route.running())unavailable=true;
                detach();
            }
            if(media.length==0||unavailable)return ids;
            if(route==null){
                route=new MediaRoute(media);
                try{
                    route.open(players.uid());
                    android.util.Log.i("DaixuFX","Session insert started");
                }catch(Exception|LinkageError failure){
                    detach();unavailable=true;
                    android.util.Log.w("DaixuFX","Using platform processor",failure);
                    return ids;
                }
            }
            return new int[0];
        }catch(Exception|LinkageError e){detach();return new int[0];}
    }
    public ColorWorker(){
        timer.scheduleWithFixedDelay(this::expire,1,1,TimeUnit.SECONDS);
    }
    private synchronized void expire(){
        if(active>0&&SystemClock.elapsedRealtime()-last>3200)change(Logic.NORMAL,false);
    }
    private boolean set(int target,boolean gray){
        String pkg=Logic.packageFor(target);
        try {
            Process p=new ProcessBuilder("/system/bin/cmd","color_display","set-layer-saturation",
                gray?"0":"100","com.android.shell",pkg).redirectErrorStream(true).start();
            if(!p.waitFor(1650,TimeUnit.MILLISECONDS)){
                p.destroyForcibly();
                return false;
            }
            return p.exitValue()==0;
        }catch(Exception e){return false;}
    }
    @Override public boolean apply(int target,boolean hardClip){
        if(target<Logic.NORMAL||target>Logic.DOUYIN_GRAY)return false;
        try{
            return timer.submit(()->change(target,hardClip&&target>0)).get(4,TimeUnit.SECONDS);
        }catch(Exception ignored){return false;}
    }
    private synchronized boolean change(int target,boolean hardClip){
        last=SystemClock.elapsedRealtime();
        if(active==target&&drive==hardClip)return true;
        if(pump!=null)pump.cancel(false);
        pump=null;fallback=new int[0];
        detach();unavailable=false;drive=false;
        players=null;
        if(active==-1){
            set(Logic.BILI_GRAY,false);
            set(Logic.CHANNELS_GRAY,false);
            set(Logic.DOUYIN_GRAY,false);
            active=Logic.NORMAL;
        }else if(active!=target&&active!=Logic.NORMAL){
            if(!set(active,false))return false;
            active=Logic.NORMAL;
        }
        if(target!=active&&target!=Logic.NORMAL&&!set(target,true))return false;
        active=target;
        drive=hardClip;
        if(drive)pump=timer.scheduleWithFixedDelay(this::updateRoute,0,110,TimeUnit.MILLISECONDS);
        return true;
    }
    @Override public void destroy(){
        apply(Logic.NORMAL,false);
        timer.shutdownNow();
        System.exit(0);
    }
}
