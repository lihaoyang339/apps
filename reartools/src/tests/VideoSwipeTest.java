package studio.reartools;
public class VideoSwipeTest {
    private static void check(boolean bit){if(!bit)throw new AssertionError();}
    public static void main(String[] args){
        VideoSwipe s=new VideoSwipe();
        check(s.finish(1,0)==0);
        for(int i=0;i<100;i++){
            s.begin(520,330,406);
            check(s.finish(550,330+(i%2==0?-145:145))==(i%2==0?1:-1));
            check(s.finish(550,490)==0);
        }
        s.begin(450,340,406);check(s.finish(470,348)==0);
        s.begin(450,340,406);check(s.finish(710,160)==0);
        s.begin(450,340,406);s.cancel();check(s.finish(450,180)==0);
        System.out.println("VideoSwipe PASS");
    }
}
