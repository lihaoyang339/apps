package studio.daixu;

import android.content.*;
import android.media.*;
import android.os.*;
import android.util.Log;
import java.lang.reflect.Method;
import java.util.Arrays;

// A temporary, session-specific media insert. Never open a default or microphone source.
final class MediaRoute {
    private static final String TAG="DaixuFX";
    private static final String PREFIX="android.media.audiopolicy.";
    private static final int SAMPLE_RATE=48000;
    private final HardClip clip=new HardClip();
    private final int[] ids;
    private AudioManager manager;
    private Object policy;
    private boolean registered;
    private AudioRecord sink;
    private AudioTrack speaker;
    private volatile boolean running;
    private Thread pump;
    private static Object one(Object instance,String method,Class<?> type,Object value)throws Exception{
        return instance.getClass().getMethod(method,type).invoke(instance,value);
    }
    private static Object build(Object b)throws Exception{
        return b.getClass().getMethod("build").invoke(b);
    }
    private static Context serviceContext()throws Exception{
        Class<?> at=Class.forName("android.app.ActivityThread");
        Object current=at.getMethod("currentActivityThread").invoke(null);
        Context system=(Context)at.getMethod("getSystemContext").invoke(current);
        Context shell=system.createPackageContext("com.android.shell",0);
        int uid=android.os.Process.myUid();
        if(uid!=2000||shell.getApplicationInfo().uid!=uid)throw new SecurityException("Unexpected service owner");
        // ContextImpl from the system thread retains the framework op package.
        // Attribute both ends of this pipe to the actual shell UID and its own package.
        return new ContextWrapper(shell){
            final AttributionSource owner=new AttributionSource.Builder(uid).setPackageName(shell.getPackageName()).build();
            @Override public String getOpPackageName(){return shell.getPackageName();}
            @Override public AttributionSource getAttributionSource(){return owner;}
        };
    }
    MediaRoute(int[] sessions){
        ids=sessions.clone();
    }
    boolean matches(int[] sessions){return Arrays.equals(ids,sessions);}
    boolean running(){return running;}
    void open(int uid)throws Exception{
        if(uid<10000||ids.length==0)throw new IllegalArgumentException("Missing target");
        for(int id:ids)if(id<=0)throw new IllegalArgumentException("Not a player session");
        Context c=serviceContext();
        manager=c.getSystemService(AudioManager.class);
        if(manager.getMode()!=AudioManager.MODE_NORMAL)throw new IllegalStateException("Not in media mode");
        Class<?> rules=Class.forName(PREFIX+"AudioMixingRule");
        Class<?> mixType=Class.forName(PREFIX+"AudioMix");
        Class<?> policyType=Class.forName(PREFIX+"AudioPolicy");
        Object rb=Class.forName(PREFIX+"AudioMixingRule$Builder").getConstructor().newInstance();
        one(rb,"setTargetMixRole",int.class,rules.getField("MIX_ROLE_PLAYERS").getInt(null));
        Method add=rb.getClass().getMethod("addMixRule",int.class,Object.class);
        AudioAttributes media=new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).build();
        add.invoke(rb,rules.getField("RULE_MATCH_ATTRIBUTE_USAGE").getInt(null),media);
        add.invoke(rb,rules.getField("RULE_MATCH_UID").getInt(null),uid);
        int sessionRule=rules.getField("RULE_MATCH_AUDIO_SESSION_ID").getInt(null);
        for(int id:ids)add.invoke(rb,sessionRule,id);
        Object mb=Class.forName(PREFIX+"AudioMix$Builder").getConstructor(rules).newInstance(build(rb));
        AudioFormat format=new AudioFormat.Builder().setSampleRate(SAMPLE_RATE)
            .setChannelMask(AudioFormat.CHANNEL_OUT_STEREO).setEncoding(AudioFormat.ENCODING_PCM_16BIT).build();
        one(mb,"setFormat",AudioFormat.class,format);
        one(mb,"setRouteFlags",int.class,mixType.getField("ROUTE_FLAG_LOOP_BACK").getInt(null));
        Object mix=build(mb);
        Object pb=Class.forName(PREFIX+"AudioPolicy$Builder").getConstructor(Context.class).newInstance(c);
        one(pb,"addMix",mixType,mix);
        one(pb,"setLooper",Looper.class,Looper.getMainLooper());
        policy=build(pb);
        int buffer=AudioTrack.getMinBufferSize(SAMPLE_RATE,AudioFormat.CHANNEL_OUT_STEREO,AudioFormat.ENCODING_PCM_16BIT);
        speaker=new AudioTrack.Builder().setContext(c).setAudioAttributes(media).setAudioFormat(format)
            .setBufferSizeInBytes(Math.max(buffer,3840)).setPerformanceMode(AudioTrack.PERFORMANCE_MODE_LOW_LATENCY).build();
        if(speaker.getState()!=AudioTrack.STATE_INITIALIZED)throw new IllegalStateException("No playback output");
        speaker.setStartThresholdInFrames(480);
        int result=(int)one(manager,"registerAudioPolicy",policyType,policy);
        if(result!=0)throw new IllegalStateException("Media route unavailable");
        registered=true;
        sink=(AudioRecord)policyType.getMethod("createAudioRecordSink",mixType,AudioRecord.Builder.class)
            .invoke(policy,mix,new AudioRecord.Builder().setContext(c));
        if(sink==null||sink.getState()!=AudioRecord.STATE_INITIALIZED||sink.getAudioSource()!=MediaRecorder.AudioSource.REMOTE_SUBMIX)
            throw new IllegalStateException("Expected a media submix");
        sink.startRecording();
        if(sink.getRecordingState()!=AudioRecord.RECORDSTATE_RECORDING)throw new IllegalStateException("Route did not start");
        speaker.play();
        running=true;
        pump=new Thread(this::run,"MediaInsert");
        pump.start();
    }
    private void run(){
        short[] samples=new short[480];
        boolean verified=false;
        int cut=0,total=0;
        try{
            android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_AUDIO);
            while(running){
                int n=sink.read(samples,0,samples.length,AudioRecord.READ_BLOCKING);
                if(!running||n<=0||(n&1)!=0)break;
                cut+=clip.process(samples,n);
                total+=n/2;
                int offset=0;
                while(running&&offset<n){
                    int sent=speaker.write(samples,offset,n-offset,AudioTrack.WRITE_BLOCKING);
                    if(sent<=0)return;
                    offset+=sent;
                }
                if(!verified&&total>=SAMPLE_RATE/2){
                    if(cut>0){
                        Log.i(TAG,"Hard clip active, clipped frames "+(100L*cut/total)+"%");
                        verified=true;
                    }
                    cut=total=0;
                }
            }
        }catch(RuntimeException ignored){}
        finally{
            Arrays.fill(samples,(short)0);
            running=false;
        }
    }
    void close(){
        running=false;
        if(sink!=null)try{sink.stop();}catch(RuntimeException ignored){}
        if(speaker!=null)try{speaker.pause();speaker.flush();}catch(RuntimeException ignored){}
        if(registered){
            try{one(manager,"unregisterAudioPolicy",policy.getClass(),policy);}catch(Exception e){Log.w(TAG,"Could not release route",e);}
            registered=false;
        }
        if(pump!=null)try{pump.join(120);}catch(InterruptedException e){Thread.currentThread().interrupt();}
        if(sink!=null)try{sink.release();}catch(RuntimeException ignored){}
        if(speaker!=null)try{speaker.release();}catch(RuntimeException ignored){}
    }
}
