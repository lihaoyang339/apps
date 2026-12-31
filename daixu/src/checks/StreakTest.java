package studio.daixu;

public class StreakTest {
    private static long play(Logic.Streak s,long t,long duration){
        for(long left=duration;left>0;){
            long step=Math.min(1000,left);
            s.sample(true,t+=step,step);
            left-=step;
        }
        return t;
    }
    public static void main(String[] args){
        Logic.Streak s=new Logic.Streak();
        long t=1234000L, original=71*60_000L;
        final long M=60000L;
        assert !s.red()&&s.watched==0;
        s.sample(true,t,0);
        // Three foreground segments with an interruption under ten minutes.
        t=play(s,t,11*M);
        t=play(s,t,7*M);s.sample(false,t,0);
        s.sample(true,t+=9*M,9*M);
        assert s.watched==18*M;
        t=play(s,t,12*M-1);
        assert s.watched==30*M-1&&!s.red();
        assert s.sample(true,++t,1);
        assert s.red()&&s.watched==30*M;
        assert Logic.redTarget(Logic.BILI,Logic.NORMAL,true)==Logic.BILI_GRAY;
        assert Logic.redTarget(Logic.BILI,Logic.NORMAL,false)==Logic.NORMAL;
        assert Logic.redTarget(Logic.WECHAT,Logic.NORMAL,true)==Logic.NORMAL;
        assert Logic.redTarget(Logic.DOUYIN,Logic.DOUYIN_GRAY,true)==Logic.DOUYIN_GRAY;
        assert Logic.redTarget("",Logic.NORMAL,true)==Logic.NORMAL;
        assert Logic.redTarget("com.tencent.mm.plugin.finder.ui.FinderHomeAffinityUI",Logic.NORMAL,true)==Logic.CHANNELS_GRAY;
        assert Logic.redTarget(Logic.DOUYIN,Logic.NORMAL,true)==Logic.DOUYIN_GRAY;
        assert Logic.redTarget("com.bilibili.video.story.StoryVideoActivity",Logic.NORMAL,true)==Logic.BILI_GRAY;
        s.sample(false,t,0);
        assert s.remaining(t)==10*M;
        s.sample(false,t+=10*M-1,10*M-1);
        assert s.remaining(t)==1&&s.red();
        s.sample(true,t,0);
        assert s.red()&&s.watched==30*M;
        s.sample(false,t+=1000,1000);
        assert !s.red()&&s.remaining(t)==0&&s.credit==0;
        s.sample(true,t,0);
        t=play(s,t,30*M);
        s.sample(false,t,0);
        assert s.red()&&s.remaining(t)==10*M;
        long wall=1800000000000L;
        Logic.Streak restart=new Logic.Streak();
        restart.restore(s.watched,s.lastViewed,wall,true,t+9*M,wall+72*M);
        assert restart.red()&&restart.remaining(t+9*M)==M;
        restart.restore(s.watched,s.lastViewed,wall,false,2000,wall+2*M);
        assert restart.red()&&restart.remaining(2000)==8*M;
        restart.restore(s.watched,s.lastViewed,wall,false,2000,wall+10*M);
        assert !restart.red()&&restart.watched==0;
        assert s.sample(true,t+=10*M,10*M);
        assert s.watched==0&&!s.red();
        assert Logic.totalMinutes(original+30*M+1000)==101;
        t=play(s,t,29*M);s.sample(false,t,0);
        s.sample(false,t+=10*M,10*M);
        assert s.watched==0&&!s.red();
        s.sample(true,t,0);
        for(int k=0;k<4*3600;k++){
            s.sample(true,t+=1000,1000);
            assert s.red()==(k+1>=1800);
        }
        assert Logic.hourLeft(s.watched)==1f&&s.red();
        System.out.println("PASS: 29:59.999 / 30:00, 09:59.999 / 10:00, return, three apps, restart, reboot, 4 hour rollovers");
    }
}
