package studio.daixu;

import java.util.*;
import static studio.daixu.History.*;

public class HistoryTest {
    static final long t0=System.currentTimeMillis()/DAY*DAY-40*MINUTE;
    static long m(int minutes){return t0+minutes*MINUTE;}
    static Span span(int a,int b){return new Span(m(a),m(b));}
    public static void main(String[] args){
        History h=History.read(null,60*MINUTE,0,0);
        h.record(m(20),20*MINUTE,false);
        h.record(m(38),14*MINUTE,false);
        assert h.sessions().size()==1;
        assert h.overlap(m(1),m(38))==33*MINUTE;
        assert h.streak(m(38)).length()==34*MINUTE;
        assert h.correct(m(1),m(38),0,m(38),m(0))==33*MINUTE;
        assert h.streak(m(38)).length()==0;
        assert h.correct(m(1),m(38),0,m(38),m(0))==0;
        h=History.read(h.write(),61*MINUTE,0,0);
        assert h.refundable()==33*MINUTE;
        h.record(m(42),MINUTE,false);
        assert h.undo()==33*MINUTE;
        assert h.undo()==0&&sum(h.entries)==35*MINUTE;
        assert h.streak(m(42)).length()==35*MINUTE;
        assert h.correct(0,0,61*MINUTE,m(42),0)==0;
        assert h.correct(0,0,16*MINUTE,m(42),0)==16*MINUTE;
        assert h.legacy==44*MINUTE;
        assert h.undo()==16*MINUTE&&h.legacy==60*MINUTE;
        assert h.correct(m(4),m(18),0,m(42),0)==14*MINUTE;
        assert h.streak(m(42)).length()==17*MINUTE;
        assert h.streak(m(52)).length()==0;
        assert h.undo()==14*MINUTE;
        assert h.round(95*MINUTE,95*MINUTE,m(0))==m(0);
        System.out.println("PASS time selection, gap, ongoing streak, old balance, bounded deduction, restart and undo with new usage");
        History watch=History.read(null,0,0,0);
        watch.record(m(60),60*MINUTE,false);
        watch.record(m(75),5*MINUTE,false);
        List<Span> asleep=minus(List.of(span(25,55),span(20,40),span(40,70),span(73,76)),List.of(span(36,44)));
        assert watch.sync(asleep,m(75),m(60))==34*MINUTE;
        assert watch.sync(asleep,m(75),m(60))==0;
        assert watch.round(31*MINUTE,65*MINUTE,m(60))==m(0);
        assert watch.streak(m(75)).length()==3*MINUTE;
        assert watch.automatic&&watch.refundable()==34*MINUTE;
        watch=History.read(watch.write(),31*MINUTE,0,0);
        assert watch.undo()==34*MINUTE;
        watch=History.read(watch.write(),65*MINUTE,0,0);
        assert watch.sync(asleep,m(76),m(60))==0;
        assert watch.sync(List.of(span(10,33)),m(76),m(60))==10*MINUTE;
        assert watch.correct(m(8),m(22),0,m(80),0)==4*MINUTE;
        assert watch.sync(List.of(span(10,33)),m(80),m(60))==0;
        watch.trim(m(80)+WINDOW);
        assert watch.entries.isEmpty()&&watch.refundable()==0;
        System.out.println("PASS overnight overlap, duplicate records, awake periods, re-sync after undo, manual + automatic and expiry");
        Random random=new Random(127);
        for(int n=0;n<2000;n++){
            History tracker=History.read(null,0,0,0);
            List<Span> sleep=new ArrayList<>(),awake=new ArrayList<>();
            boolean[] video=new boolean[300],bed=new boolean[300],excluded=new boolean[300];
            for(int k=0;k<15;k++){
                int a=random.nextInt(290),b=Math.min(300,a+random.nextInt(36));
                for(int j=a;j<b;j++)video[j]=true;
                a=random.nextInt(290);b=Math.min(300,a+random.nextInt(48));
                (k%3==0?awake:sleep).add(span(a,b));
                for(int j=a;j<b;j++)(k%3==0?excluded:bed)[j]=true;
            }
            long overlap=0;
            for(int i=0;i<300;i++)if(video[i]){
                tracker.record(m(i+1),MINUTE,i+1<300&&video[i+1]);
                if(bed[i]&&!excluded[i])overlap+=MINUTE;
            }
            long measured=sum(tracker.entries);
            List<Span> stages=minus(sleep,awake);
            assert tracker.sync(stages,m(300),0)==overlap;
            assert sum(tracker.entries)==measured-overlap;
            assert tracker.sync(stages,m(300),0)==0;
            assert tracker.undo()==overlap&&sum(tracker.entries)==measured;
            assert tracker.sync(stages,m(300),0)==0;
        }
        System.out.println("PASS 2000 randomized timelines with overlapping sleep, awake and video periods");
        assert Logic.warning(false,Logic.LIMIT)==null;
        assert Logic.warning(true,Logic.LIMIT-120001)==null;
        assert Logic.warning(true,Logic.LIMIT-120000).equals("距红屏 2:00");
        assert Logic.warning(true,Logic.LIMIT-1).equals("距红屏 0:01");
        assert Logic.warning(true,Logic.LIMIT).equals("离开后 10:00");
        assert Logic.verify(Logic.DOUYIN,0).isEmpty();
        assert Logic.verify(Logic.BILI,3).isEmpty();
        assert Logic.verify(Logic.BILI,1).equals(Logic.BILI);
        assert Logic.classify(Logic.DOUYIN,"app.im.ChatActivity").isEmpty();
        assert Logic.classify(Logic.BILI,"app.settings.MoreActivity").isEmpty();
        assert Logic.verify("com.tencent.mm.plugin.finder.ui.FinderHomeAffinityUI",0).isEmpty();
        System.out.println("PASS unrelated screens, changed focus, IM, settings, and unverified WeChat feed");
    }
}
