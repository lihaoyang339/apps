package studio.daixu;

// Stereo interleaved PCM16 at 48 kHz. No source audio survives the current buffer.
final class HardClip {
    private final float[] dc=new float[2],bass=new float[2],last=new float[2];
    private float envelope;
    static final int CEILING=5400;
    private static final float DRIVE=36f;

    private float shape(float x,int ch){
        dc[ch]+=.0045f*(x-dc[ch]);
        x-=dc[ch];
        bass[ch]+=.026f*(x-bass[ch]);
        float hot=(x+.46f*bass[ch]+.55f*(x-last[ch]))*DRIVE;
        last[ch]=x;
        return .95f*Math.max(-1f,Math.min(1f,hot))+.05f*Math.max(-1f,Math.min(1f,x));
    }
    int process(short[] pcm,int count){
        int cut=0;
        for(int i=0;i+1<count;i+=2){
            float a=pcm[i]/32768f,b=pcm[i+1]/32768f;
            float peak=Math.max(Math.abs(a),Math.abs(b));
            envelope+=((peak>envelope)?.014f:.00028f)*(peak-envelope);
            // Quiet material remains quiet. Never push the system volume or gate syllables.
            float level=CEILING*Math.min(1f,4.6f*envelope);
            float l=shape(a,0),r=shape(b,1);
            if(Math.abs(l)>.94f||Math.abs(r)>.94f)cut++;
            pcm[i]=(short)(l*level);pcm[i+1]=(short)(r*level);
        }
        return cut;
    }
}
