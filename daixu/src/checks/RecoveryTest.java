package studio.daixu;

public class RecoveryTest {
    private static final long BASE=3600_000L, END=BASE+Logic.BREAK;
    private static Logic.Streak away(long spent){
        Logic.Streak s=new Logic.Streak();
        s.restore(spent,BASE,0,true,BASE,0);
        return s;
    }
    public static void main(String[] args){
        assert Logic.recovery(0,false)==null;
        assert "离开后 10:00".equals(Logic.recovery(Logic.BREAK,true));
        assert "解除 09:59".equals(Logic.recovery(599000,false));
        assert "解除 00:01".equals(Logic.recovery(1,false));
        Logic.Streak s=away(Logic.LIMIT);
        for(int i=1;i<=9;i++){
            long entry=BASE+i*60_000;
            s.sample(true,entry,55_001);
            assert !s.tracking&&s.red();
            for(int ms=100;ms<=4900;ms+=100){
                s.sample(true,entry+ms,100);
                assert s.credit==0&&s.lastViewed==BASE&&s.red();
            }
            s.sample(false,entry+4999,99);
            assert s.lastViewed==BASE&&!s.tracking&&s.credit==0;
            assert s.remaining(entry+4999)==END-entry-4999;
        }
        s.sample(false,END,55001);
        assert !s.red()&&s.watched==0;
        s=away(Logic.LIMIT);
        s.sample(true,END-1000,440);
        s.sample(true,END-1,999);
        assert s.red()&&s.remaining(END-1)==1;
        s.sample(true,END,1);
        assert !s.red()&&s.watched==0;
        s.sample(false,END+500,500);
        assert !s.red()&&s.credit==0;
        System.out.println("PASS repeated accidental returns, 4.999s, final second, expiry while open, no extra time");
        for(long lead:new long[]{1000,5000,5001}){
            s=away(Logic.LIMIT);
            History journal=History.read(null,Logic.LIMIT,Logic.LIMIT,BASE);
            long t=END-lead;
            for(int ms=0;ms<=4800;ms+=200)s.sample(true,t+ms,200);
            t+=5100;
            s.sample(true,t,300);
            journal.record(t,s.credit,s.tracking);
            assert s.tracking&&s.red()==(lead>5000);
            assert s.credit==(lead>5000?5100:t-END);
            assert journal.streak(t).length()==s.watched;
        }
        System.out.println("PASS deadline crossing and late polls keep the correct journal boundary");
        for(long spent:new long[]{2000,Logic.LIMIT-1000,Logic.LIMIT+60000}){
            s=away(spent);
            long entry=BASE+200000;
            History log=History.read(null,spent,spent,BASE);
            long sum=0;
            for(int i=0;i<=50;i++){
                long t=entry+i*100;
                s.sample(true,t,100);sum+=s.credit;
                log.record(t,s.credit,s.tracking);
                if(i<50)assert sum==0&&!s.tracking&&s.lastViewed==BASE;
            }
            assert sum==5000&&s.tracking&&s.watched==spent+5000;
            assert s.red()==(spent+5000>=Logic.LIMIT);
            s.sample(false,entry+5800,800);sum+=s.credit;log.record(entry+5800,s.credit,s.tracking);
            assert sum==5800&&s.watched==spent+5800&&s.remaining(entry+5800)==Logic.BREAK;
            assert log.entries.size()==1&&log.entries.get(0).from==entry&&log.entries.get(0).to==entry+5800;
            assert log.streak(entry+5800).length()==s.watched;
        }
        s=away(Logic.LIMIT);
        s.sample(true,BASE+120000,500);
        s.sample(true,BASE+122000,2000);
        s.restore(s.watched,s.lastViewed,0,true,BASE+124000,0);
        assert s.remaining(BASE+124000)==476000;
        s.sample(true,BASE+125000,1000);
        s.sample(true,BASE+140000,15000);
        assert !s.tracking&&s.credit==0&&s.lastViewed==BASE;
        s.sample(false,BASE+140030,30);
        assert s.remaining(BASE+140030)==459970;
        System.out.println("PASS five-second confirmation, full credit once, new 10:00, journal, process restart and suspension");
    }
}
