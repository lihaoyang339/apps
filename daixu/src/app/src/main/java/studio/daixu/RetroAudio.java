package studio.daixu;

import android.media.audiofx.AudioEffect;
import android.media.audiofx.DynamicsProcessing;
import android.media.audiofx.DynamicsProcessing.*;
import android.os.SystemClock;
import android.util.Log;
import java.util.*;

final class RetroAudio {
    // This is a pre-compressor target. Session output is trimmed and limited separately.
    private static final int DRIVE_MB=7800;
    private static final float TRIM_DB=-16;
    private final Map<Integer,Chain> effects=new HashMap<>();
    private final Map<Integer,Long> failures=new HashMap<>();
    private final Set<Integer> live=new HashSet<>();
    private boolean harsh;

    static Config preset(boolean overdrive){
        float[] hz=overdrive?new float[]{45,90,180,360,760,1400,2800,5400,9200,13500,20000}
            :new float[]{310,480,680,870,1230,1540,1920,2250,3200,20000};
        float[] db=overdrive?new float[]{-9,-2,-1,-1,0,-3,-4,-1,0,-1,-5}
            :new float[]{-56,-29,-11,-3,-8,0,-5,-12,-35,-58};
        Eq eq=new Eq(true,true,hz.length);
        for(int i=0;i<hz.length;i++)eq.setBand(i,new EqBand(true,hz[i],db[i]));
        Mbc comp=new Mbc(true,true,1);
        // No gate, expansion or timed gain changes. Preserve soft syllables.
        comp.setBand(0,overdrive?new MbcBand(true,20000,.7f,46,12,-20,1,-90,1,0,0)
            :new MbcBand(true,20000,1,13,24,-26,0,-90,1,0,0));
        Limiter ceiling=new Limiter(true,true,0,.5f,60,40,-13,0);
        return new Config.Builder(DynamicsProcessing.VARIANT_FAVOR_FREQUENCY_RESOLUTION,2,
            true,hz.length,true,1,false,0,true)
            .setPreferredFrameDuration(10)
            .setInputGainAllChannelsTo(overdrive?TRIM_DB:0)
            .setPreEqAllChannelsTo(eq).setMbcAllChannelsTo(comp)
            .setLimiterAllChannelsTo(ceiling).build();
    }

    static final class Chain {
        private DynamicsProcessing output;
        private android.media.audiofx.LoudnessEnhancer input;
        private boolean protectedOutput(){
            if(output==null||!output.hasControl()||!output.getEnabled())return false;
            int channels=output.getChannelCount();
            if(channels<1||channels>2)return false;
            for(int i=0;i<channels;i++){
                Limiter ceiling=output.getLimiterByChannelIndex(i);
                if(!(output.getInputGainByChannelIndex(i)<=TRIM_DB+.1f&&ceiling.isEnabled()&&ceiling.getRatio()>=30
                    &&ceiling.getThreshold()<=-12.9f&&ceiling.getPostGain()<=0))return false;
            }
            return true;
        }
        boolean valid(){
            try{
                return output!=null&&output.hasControl()&&output.getEnabled()
                    &&(input==null||(input.hasControl()&&input.getEnabled()));
            }catch(RuntimeException ex){return false;}
        }
        private static final UUID ANDROID_DRIVE=UUID.fromString("fa415329-2034-4bea-b5dc-5b381c8d1e2c");
        private static final UUID ANDROID_OUTPUT=UUID.fromString("e0e6539b-1781-7261-676f-6d7573696340");
        void start(int id,boolean overdrive){
            if(id<=0)throw new IllegalArgumentException("A player session is required");
            output=new DynamicsProcessing(0,id,preset(overdrive));
            if(!output.hasControl()||output.setEnabled(true)!=AudioEffect.SUCCESS||!output.getEnabled())
                throw new IllegalStateException("No session effect control");
            if(!overdrive)return;
            // The platform inserts LoudnessEnhancer first and DynamicsProcessing last.
            // Establish output attenuation and limiting before driving the input stage.
            if(!protectedOutput())throw new IllegalStateException("Output guard unavailable");
            input=new android.media.audiofx.LoudnessEnhancer(id);
            if(!input.hasControl()||!ANDROID_DRIVE.equals(input.getDescriptor().uuid)
                    ||!ANDROID_OUTPUT.equals(output.getDescriptor().uuid))
                throw new IllegalStateException("Unverified session processors");
            input.setTargetGain(0);
            if(input.setEnabled(true)!=AudioEffect.SUCCESS||!input.getEnabled()||!protectedOutput())
                throw new IllegalStateException("Insert unavailable");
            input.setTargetGain(DRIVE_MB);
            if(!(Math.abs(input.getTargetGain()-DRIVE_MB)<=1&&protectedOutput()))
                throw new IllegalStateException("Drive not verified");
        }
        void release(){
            if(input!=null){
                try{if(input.hasControl())input.setTargetGain(0);}catch(RuntimeException ignored){}
                stop(input);input=null;
            }
            if(output!=null){stop(output);output=null;}
        }
        private static void stop(AudioEffect fx){
            try{if(fx.hasControl())fx.setEnabled(false);}catch(RuntimeException ignored){}
            try{fx.release();}catch(RuntimeException ignored){}
        }
    }

    void clear(){
        for(Chain fx:effects.values())fx.release();
        effects.clear();failures.clear();live.clear();
    }
    void refresh(int[] ids,boolean strong){
        if(harsh!=strong){clear();harsh=strong;}
        live.clear();
        for(int id:ids)if(id>0)live.add(id);
        Iterator<Map.Entry<Integer,Chain>> it=effects.entrySet().iterator();
        while(it.hasNext()){
            Map.Entry<Integer,Chain> item=it.next();
            if(!live.contains(item.getKey())||!item.getValue().valid()){
                item.getValue().release();it.remove();
            }
        }
        failures.keySet().retainAll(live);
        long now=SystemClock.elapsedRealtime();
        for(int id:live){
            if(effects.containsKey(id)||now<failures.getOrDefault(id,0L))continue;
            Chain fx=new Chain();
            try{
                fx.start(id,harsh);
                effects.put(id,fx);
                failures.remove(id);
                Log.i("DaixuFX",harsh?"Wideband drive verified, trim and limiter active":"Narrowband compressor active");
            }catch(RuntimeException error){
                fx.release();
                failures.put(id,now+4000);
                Log.w("DaixuFX","Effect unavailable",error);
            }
        }
    }
}
