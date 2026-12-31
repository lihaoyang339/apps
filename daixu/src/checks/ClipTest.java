package studio.daixu;

import java.util.Arrays;

public class ClipTest {
    public static void main(String[] args){
        HardClip fx=new HardClip();
        short[] zero=new short[480];
        assert fx.process(zero,zero.length)==0;
        int over=0,maximum=0;
        for(int k=0;k<200;k++){
            short[] input=new short[480];
            for(int i=0;i<240;i++)input[2*i]=(short)(4700*Math.sin(2*Math.PI*311*(240*k+i)/48000));
            int cut=fx.process(input,input.length);
            over+=cut;
            int peak=0;
            for(int n=0;n<480;n+=2){
                assert input[n+1]==0;
                peak=Math.max(peak,Math.abs(input[n]));
            }
            assert peak>1000;
            maximum=Math.max(peak,maximum);
        }
        assert over>30000&&over<48000;
        assert maximum<=HardClip.CEILING;
        for(int i=0;i<256;i++){
            Arrays.fill(zero,i%2==0?Short.MAX_VALUE:Short.MIN_VALUE);
            fx.process(zero,zero.length);
            for(short level:zero)assert Math.abs((int)level)<=HardClip.CEILING;
        }
        System.out.println("PASS: continuous 311 Hz, "+over+"/48000 frames clipped, peak "+maximum+", isolated channels and bounded output");
    }
}
