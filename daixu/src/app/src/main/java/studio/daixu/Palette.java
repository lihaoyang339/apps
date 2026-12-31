package studio.daixu;

import android.content.*;
import android.os.*;
import java.util.concurrent.*;
import rikka.shizuku.Shizuku;

final class Palette {
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private final Shizuku.UserServiceArgs args;
    private volatile IColor remote;
    String verify(String page){
        if(Logic.scope(page)==0)return page;
        IColor dest=remote;
        if(dest==null)return page;
        try{return Logic.verify(page,dest.scope());}
        catch(Exception expired){return "";}
    }
    private volatile int wanted;
    private final RetroAudio audio=new RetroAudio();
    private long lastAudio;
    private volatile boolean pending;
    private void sessions(){
        IColor dest=remote;
        int target=wanted;
        if(pending||dest==null||target==Logic.NORMAL||mode==0||closed)return;
        pending=true;lastAudio=SystemClock.elapsedRealtime();
        worker.execute(()->{
            try{
                int[] ids=dest.sessions(target);
                if(wanted==target)audio.refresh(ids,mode==2);
            }catch(Exception | LinkageError ignored){audio.clear();}
            finally{pending=false;}
        });
    }
    private boolean closed, bound;
    private volatile int mode;
    private long attempted=-15000, renewed=-4000;
    static volatile String status="等待连接";
    private final ServiceConnection conn=new ServiceConnection(){
        public void onServiceConnected(ComponentName n, IBinder b){
            if (closed || b==null) return;
            remote=IColor.Stub.asInterface(b);
            bound=true;
            send(wanted);
        }
        public void onServiceDisconnected(ComponentName n){
            remote=null;
            bound=false;
            if(!closed)worker.execute(audio::clear);
            status="待重连";
        }
    };
    Palette(Context c) {
        args=new Shizuku.UserServiceArgs(new ComponentName(c,ColorWorker.class))
            .processNameSuffix("display").daemon(false).version(10);
    }
    private void send(int target){
        IColor dest=remote;
        if(dest==null || closed) return;
        renewed=SystemClock.elapsedRealtime();
        boolean effect=mode>0&&target!=Logic.NORMAL;
        boolean clip=mode==2&&effect;
        worker.execute(()->{
            try {
                if(target!=Logic.NORMAL&&wanted!=target)return;
                if(!effect)audio.clear();
                boolean ok=dest.apply(target,clip);
                if(ok&&effect&&wanted==target)audio.refresh(dest.sessions(target),clip);
                else audio.clear();
                status=ok ? (target!=Logic.NORMAL?"黑白中":"已就绪") : "切换失败";
            } catch(Exception e){ audio.clear();status="连接中断"; }
        });
    }
    void tick(boolean enabled,int target,int effect){
        boolean changed=mode!=effect;
        mode=effect;
        int prev=wanted;
        wanted=enabled?target:Logic.NORMAL;
        long now=SystemClock.elapsedRealtime();
        if(!enabled&&prev==Logic.NORMAL&&remote==null)return;
        if (remote!=null && !remote.asBinder().isBinderAlive()) { remote=null; bound=false;worker.execute(audio::clear); }
        if (remote==null) {
            if(!Restore.shizuku()){ status="未连接"; return; }
            if(now-attempted>12000) {
                attempted=now;
                try {
                    status="连接中";
                    Shizuku.bindUserService(args,conn);
                    bound=true;
                } catch(Exception e){ status="连接失败"; }
            }
        } else if(prev!=wanted || (wanted!=Logic.NORMAL && (changed||now-renewed>1000))
            || (status.equals("切换失败") && now-renewed>3500)) send(wanted);
        else if(now-lastAudio>=150)sessions();
    }
    void close(){
        if(remote!=null) send(Logic.NORMAL);
        wanted=Logic.NORMAL;closed=true;
        worker.execute(audio::clear);
        worker.execute(()->{
            try { if(bound) Shizuku.unbindUserService(args,conn,true); }
            catch(Exception ignored) {}
        });
        worker.shutdown();
    }
}
