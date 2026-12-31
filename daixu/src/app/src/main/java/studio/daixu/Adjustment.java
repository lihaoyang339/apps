package studio.daixu;

import android.content.SharedPreferences;
import android.os.SystemClock;

final class Adjustment {
    final long total,start,stamp;
    final History history;
    Adjustment(SharedPreferences p){
        stamp=System.currentTimeMillis();
        total=p.getLong("used",0);start=p.getLong("roundStart",0);
        history=History.read(p.getString("timeline",null),total,p.getLong("streak",0),p.getLong("lastViewedWall",0));
        history.trim(stamp);
    }
    long result(long from,long to,long manual,boolean undo){
        return undo?history.refundable():manual>0?Math.min(manual,history.legacy):history.overlap(from,to);
    }
    boolean apply(SharedPreferences prefs,long a,long b,long manual,boolean undo,long expected){
        // The activity and service share the main thread. Reject a stale preview after a switch.
        Watch w=Watch.live;
        if(expected<=0||prefs.getLong("used",0)!=total||w!=null&&(Watch.total!=total||w.tracking()))return false;
        Adjustment copy=new Adjustment(prefs);
        History h=copy.history;
        if(copy.result(a,b,manual,undo)!=expected||h.undoTime!=history.undoTime)return false;
        long now=System.currentTimeMillis(),ref=h.oldStart;
        long amount=undo?h.undo():h.correct(a,b,manual,now,start);
        if(amount!=expected||!undo&&amount>total)return false;
        store(prefs,h,undo?amount:-amount,undo?ref:0,now,w);
        return true;
    }
    long auto(SharedPreferences prefs,java.util.List<History.Span> sleep){
        Watch w=Watch.live;
        if(w!=null&&(w.tracking()||Watch.total!=total))return -1;
        long now=System.currentTimeMillis();
        long n=history.sync(sleep,now,start);
        if(n>0&&n<=total)store(prefs,history,-n,0,now,w);
        return n;
    }
    private void store(SharedPreferences prefs,History h,long delta,long ref,long now,Watch w){
        long next=total+delta;
        long began=h.round(next,total,start);
        if(ref>0&&began==History.UNKNOWN_START)began=ref;
        History.Span tail=h.streak(now);
        long elapsed=SystemClock.elapsedRealtime();
        long last=elapsed-Math.min(Logic.BREAK,Math.max(0,now-tail.to));
        prefs.edit().putLong("used",next).putLong("roundStart",began)
            .putLong("streak",tail.length()).putLong("lastViewed",last)
            .putLong("lastViewedWall",tail.to).putString("timeline",h.write()).apply();
        if(w!=null)w.corrected(h,next,began,tail.length(),last);
    }
}
