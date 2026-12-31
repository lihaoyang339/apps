package studio.daixu;
import java.util.*;
public class LogicTest {
    public static void main(String[] args){
        assert Logic.clock(0,0).equals("上午12:00");
        assert Logic.clock(3,5).equals("上午3:05");
        assert Logic.clock(12,7).equals("下午12:07");
        assert Logic.clock(15,15).equals("下午3:15");
        assert Logic.clock(23,59).equals("下午11:59");
        System.out.println("PASS: Chinese 12-hour clock including noon, midnight and zero-padded minutes");
        long start=1_800_000_000_000L;
        assert Logic.roundStarted(0,0,0,start,false)==0;
        assert Logic.roundStarted(0,0,0,start,true)==start;
        assert Logic.roundStarted(start,45000,45000,start+86400000,false)==start;
        assert Logic.roundStarted(start,45000,45233,start+86400000,true)==start;
        assert Logic.roundStarted(start,3599980,3600000,start+5000000,false)==start+5000000;
        assert Logic.roundStarted(start,3599980,3600060,start+5000000,true)==start+4999940;
        assert Logic.roundStarted(start,3600000,3600400,start+9999999,true)==start;
        assert Logic.roundStarted(start,7199970,7200150,start+10000000,true)==start+9999850;
        System.out.println("PASS: first activation, pause, restart, midnight and two round boundaries");
        assert Logic.story("com.bilibili.video.story.StoryVideoActivity");
        assert !Logic.story("com.bilibili.ship.theseus.detail.UnitedBizDetailsActivity");
        assert !Logic.story("tv.danmaku.bili.MainActivityV2");
        assert !Logic.story("com.bilibili.video.story.StoryTransparentActivity");
        assert Logic.nightLeft(73799)<0;
        assert Logic.nightLeft(73800)==1;
        assert Logic.nightLeft(77400)==0.5f;
        assert Logic.nightLeft(81000)==0;
        assert Logic.nightLeft(86399)==0;
        assert Logic.minuteLabel(28).equals("你已浪费：28分");
        long combined=(47L+22L)*60_000L;
        assert Logic.minuteLabel(Logic.totalMinutes(combined)).equals("你已浪费：69分");
        assert Logic.roundMinutes(combined)==9;
        assert Math.abs(Logic.hourLeft(combined)-51f/60f)<.00001;
        for(int k=0;k<=2880;k++){
            long ms=k*60000L;
            for(long t:new long[]{ms,ms+59999}){
                assert Logic.totalMinutes(t)==k;
                assert Logic.roundMinutes(t)==k%60;
                assert Logic.previewElapsed(t,Logic.roundMinutes(t))==ms;
                assert Logic.totalMinutes(Logic.previewElapsed(t,20))==k-k%60+20;
            }
            if(k%60==0){
                assert Logic.hourLeft(ms)==1f;
                assert Logic.minuteLabel(Logic.totalMinutes(ms)).equals("你已浪费："+k+"分");
            }
        }
        assert Logic.totalMinutes(1_234_567L*60000L)==1_234_567;
        System.out.println("PASS: combined 47 + 22 = 69 min, 51 min left, cumulative labels through 48 hours");
        assert Logic.hourLeft(3600000)==1;
        assert Logic.hourLeft(1800000)==.5f;
        assert Logic.hourLeft(3600000-10)<.00001;
        assert Logic.hourLeft(3600000*3+900000)==.75f;
        for(String name:new String[]{"FinderHomeAffinityUI","FinderHomeAnimUI","FinderFeedDetailUI","FinderShareFeedRelUI"}){
            String full="com.tencent.mm.plugin.finder.ui."+name;
            assert Logic.channels(Logic.classify(Logic.WECHAT,full));
            assert Logic.stream(full,true,true,true)==Logic.CHANNELS_GRAY;
            assert Logic.stream(full,false,true,true)==Logic.CHANNELS_GRAY;
            assert Logic.stream(full,true,false,true)==Logic.NORMAL;
            assert !Logic.channels(Logic.classify(Logic.BILI,full));
            assert Logic.classify("another.package",full).isEmpty();
        }
        for(String name:new String[]{"com.tencent.mm.ui.LauncherUI","com.tencent.mm.ui.chatting.ChattingUI",
            "com.tencent.mm.plugin.finder.ui.FinderSelfUI","com.tencent.mm.plugin.finder.ui.FinderHomeAffinityUI2"}){
            assert Logic.WECHAT.equals(Logic.classify(Logic.WECHAT,name));
            assert !Logic.channels(name);
        }
        assert Logic.classify(Logic.WECHAT,null).isEmpty();
        String story=Logic.classify(Logic.BILI,"com.bilibili.video.story.StoryVideoActivity");
        assert Logic.stream(story,true,true,true)==Logic.BILI_GRAY;
        assert Logic.stream(story,true,false,true)==Logic.BILI_GRAY;
        assert Logic.stream(story,false,true,true)==Logic.NORMAL;
        for(String page:new String[]{"",Logic.BILI,Logic.WECHAT,"com.bilibili.video.story.StoryTransparentActivity"}){
            assert Logic.stream(page,true,true,true)==Logic.NORMAL;
        }
        System.out.println("PASS: WeChat Channels allowlist, excluding chats, launcher and unrelated packages");
        Set<Float> lengths=new HashSet<>();
        for(int skin=0;skin<10;skin++){
            float length=Logic.chainLength(skin);
            assert length>=15.54f&&length<=16.46f&&lengths.add(length);
            for(int dia:new int[]{17,21,25}){
                double extent=(length+dia*.5)*Math.sin(Math.toRadians(16))+dia*.54;
                assert extent<Logic.charmClearance(dia,1);
                assert length+dia*1.04+9+5.5<64;
            }
        }
        for(String activity:new String[]{"main.MainActivity","detail.ui.DetailActivity","live.LivePlayActivity"}){
            String page=Logic.classify(Logic.DOUYIN,Logic.DOUYIN+"."+activity);
            assert Logic.stream(page,true,true,true)==Logic.DOUYIN_GRAY;
            assert Logic.stream(page,true,true,false)==Logic.NORMAL;
            assert Logic.stream(page,false,false,true)==Logic.DOUYIN_GRAY;
        }
        assert Logic.classify(Logic.DOUYIN+".lite","other").isEmpty();
        assert Logic.packageFor(Logic.DOUYIN_GRAY).equals(Logic.DOUYIN);
        assert Logic.totalMinutes((20+30+19)*60000L)==69;
        System.out.println("PASS: Douyin scope, independent toggle and three-platform total");
        Logic.Sway sway=new Logic.Sway(new Random(93));
        boolean moving=false;
        float phase=0,max=0,min=0;
        int idle=0,runs=0,change=0;
        for(int t=0;t<3600000;t+=20){
            long delay=sway.sample(t,true);
            assert delay>0&&delay<=24000;
            assert Math.abs(sway.angle)<=16;
            if(moving!=sway.active){
                int duration=t-change;
                if(moving){
                    assert duration>=1600&&duration<=3020;
                    assert sway.angle==0;
                }else{
                    if(runs==0)assert duration>=1200&&duration<=5220;
                    else assert duration>=8000&&duration<=24020;
                    runs++;
                }
                change=t;
            }else if(!sway.active){
                idle++;
                assert sway.angle==0&&sway.phase==phase;
            }
            phase=sway.phase;
            moving=sway.active;
            max=Math.max(max,sway.angle);min=Math.min(min,sway.angle);
        }
        assert runs>100&&idle>126000&&max>8&&min< -8;
        assert sway.sample(3600010,false)==0&&!sway.active&&sway.angle==0;
        System.out.println("PASS: 10 distinct chains, one hour of randomized motion, "+runs+" bursts, "+idle/1800+"% still");
        for (float top : new float[]{0,18,21,24,26,60,72,84,144,162}) {
            float w=top<100?2624:1208, mid=top+5.5f;
            for(int y=0;y<=11;y++){
                float side=Logic.inset(172,top+y);
                assert Math.abs(Logic.split(w,172,172,mid,top+y,0)-side)<.01;
                assert Math.abs(Logic.split(w,172,172,mid,top+y,1)-(w-side))<.01;
                assert Math.abs(Logic.split(w,172,172,mid,top+y,.5f)-w/2)<.01;
                float last=-1;
                for(int i=0;i<=3600;i++){
                    float point=Logic.split(w,172,172,mid,top+y,i/3600f);
                    assert point>=last;
                    last=point;
                }
            }
        }
        System.out.println("PASS: corner-aware bar geometry, both orientations, both rows, all 3601 seconds");
        System.out.println("PASS: Bili modes, midnight, 20:30, 21:30, 22:30 and 60-minute rollovers");
    }
}
