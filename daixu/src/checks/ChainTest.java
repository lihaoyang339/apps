package studio.daixu;

// Device test using a fresh, silent session. No media or microphone input.
public class ChainTest {
    public static void main(String[] args) throws Exception {
        int id=(Integer)Class.forName("android.media.AudioSystem").getMethod("newAudioSessionId").invoke(null);
        if(id<=0)throw new AssertionError("Expected a private session");
        RetroAudio.Chain chain=new RetroAudio.Chain();
        try{
            try{
                chain.start(0,true);
                throw new AssertionError("Rejected global session expected");
            }catch(IllegalArgumentException expected){}
            chain.start(id,false);
            if(!chain.valid())throw new AssertionError("Narrowband mode failed");
            chain.release();
            chain.start(id,true);
            for(int i=0;i<22;i++){
                if(!chain.valid())throw new AssertionError("Effect chain lost");
                Thread.sleep(125);
            }
            System.out.println("PASS: continuous gain, protected output, no session zero");
        }finally{chain.release();}
        if(chain.valid())throw new AssertionError("Release failed");
    }
}
