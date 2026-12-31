package studio.reartools;
public class LiftGestureTest {
    static long now;static int hits;static LiftGesture g;
    static void begin(){g=new LiftGesture();now=0;hits=0;}
    static void feed(int frames,double y,double z,boolean blocked){
        for(int j=0;j<frames;j++){now+=50;if(g.sample(now,0,y,z,blocked))hits++;}
    }
    static void assertN(String tag,int count){if(hits!=count)throw new AssertionError(tag+" "+hits);System.out.println("PASS "+tag);}
    static void rest(boolean faceDown){feed(14,0,faceDown?-1:1,faceDown);}
    static void tilt(){feed(5,.50,-.85,false);feed(20,.81,-.58,false);}
    public static void main(String[] args){
        begin();rest(true);tilt();assertN("lift from face down",1);
        feed(140,.83,-.57,false);assertN("holding still does not retrigger",1);
        rest(true);feed(18,0,-1,true);tilt();assertN("put down and lift again",2);
        begin();rest(false);feed(6,.99,.02,false);tilt();assertN("turn phone toward rear",1);
        begin();rest(false);feed(40,.85,.51,false);assertN("front lift ignored",0);
        begin();rest(true);feed(100,.82,-.56,true);assertN("covered",0);
        begin();rest(true);feed(5,.2,-1.4,false);feed(28,0,-1,false);assertN("table bump",0);
        begin();rest(false);feed(8,1,.04,false);feed(40,0,-1,true);assertN("placed face down",0);
        begin();rest(true);now+=4100;tilt();assertN("stale pose discarded",0);
        begin();rest(true);feed(2,.9,-.5,false);feed(55,0,-1,false);assertN("short tilt",0);
        begin();rest(true);tilt();rest(true);tilt();assertN("cooldown",1);
        begin();rest(true);feed(1,Double.NaN,0,false);tilt();assertN("invalid input",0);
    }
}
