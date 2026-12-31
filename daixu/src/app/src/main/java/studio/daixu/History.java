package studio.daixu;

import java.util.*;

final class History {
    static final long DAY=24*Logic.HOUR, WINDOW=7*DAY, MINUTE=60_000L;
    static final long UNKNOWN_START=-2L;
    static final class Span {
        final long from,to;
        Span(long a,long b){from=a;to=b;}
        long length(){return to-from;}
        long inside(long a,long b){return Math.max(0,Math.min(to,b)-Math.max(from,a));}
    }
    final ArrayList<Span> entries=new ArrayList<>();
    private final ArrayList<Span> removed=new ArrayList<>();
    long legacy,carry,carryEnd,undoTime,manual,oldCarry,oldEnd,oldStart;
    private final ArrayList<Span> protectedTime=new ArrayList<>();
    boolean automatic;
    private boolean joining;
    static History read(String saved,long total,long before,long end){
        History h=new History();
        if(saved==null){
            h.legacy=total;
            h.carry=Math.min(total,before);
            h.carryEnd=end;
            return h;
        }
        try{
            String[] parts=saved.split(";",-1);
            String[] nums=parts[0].split(",");
            h.legacy=Long.parseLong(nums[0]);h.carry=Long.parseLong(nums[1]);h.carryEnd=Long.parseLong(nums[2]);
            h.undoTime=Long.parseLong(nums[3]);h.manual=Long.parseLong(nums[4]);
            h.oldCarry=Long.parseLong(nums[5]);h.oldEnd=Long.parseLong(nums[6]);h.oldStart=Long.parseLong(nums[7]);
            decode(parts[1],h.entries);decode(parts[2],h.removed);
            if(parts.length>=5){h.automatic=parts[3].equals("1");decode(parts[4],h.protectedTime);}
            if(h.legacy<0||h.legacy+sum(h.entries)>total)throw new IllegalArgumentException();
        }catch(RuntimeException bad){
            // Never turn a corrupt timeline into a new allowance to subtract time.
            return new History();
        }
        return h;
    }
    private static void decode(String text,List<Span> spans){
        if(text.isEmpty())return;
        for(String pair:text.split(",")){
            int p=pair.indexOf(':');
            long a=Long.parseLong(pair.substring(0,p)),b=Long.parseLong(pair.substring(p+1));
            if(a<=0||b<=a)throw new IllegalArgumentException();
            spans.add(new Span(a,b));
        }
    }
    private static void encode(StringBuilder b,List<Span> spans){
        for(Span s:spans)b.append(s.from).append(':').append(s.to).append(',');
    }
    String write(){
        StringBuilder b=new StringBuilder();
        b.append(legacy).append(',').append(carry).append(',').append(carryEnd).append(',')
            .append(undoTime).append(',').append(manual).append(',').append(oldCarry).append(',')
            .append(oldEnd).append(',').append(oldStart).append(';');
        encode(b,entries);b.append(';');encode(b,removed);
        b.append(automatic?";1;":";0;");encode(b,protectedTime);
        return b.toString();
    }
    static long sum(List<Span> spans){
        long value=0;
        for(Span s:spans)value+=s.length();
        return value;
    }
    void trim(long now){
        int drop=Math.max(0,entries.size()-2048);
        while(drop<entries.size()&&entries.get(drop).to<=now-WINDOW)drop++;
        if(drop>0)entries.subList(0,drop).clear();
        if(undoTime>0&&now-undoTime>=WINDOW)clearUndo();
        protectedTime.removeIf(s->s.to<=now-WINDOW);
    }
    void record(long end,long delta,boolean continues){
        if(delta>0){
            int last=entries.size()-1;
            Span tail=last<0?null:entries.get(last);
            if(joining&&tail!=null&&Math.abs(end-delta-tail.to)<80)
                entries.set(last,new Span(tail.from,tail.to+delta));
            else entries.add(new Span(end-delta,end));
        }
        joining=continues;
    }
    long overlap(long a,long b){
        long value=0;
        for(Span s:entries)value+=s.inside(a,b);
        return value;
    }
    List<Span> sessions(){
        ArrayList<Span> list=new ArrayList<>();
        for(Span s:entries){
            int last=list.size()-1;
            if(last>=0&&s.from>=list.get(last).from&&s.from-list.get(last).to<Logic.BREAK)
                list.set(last,new Span(list.get(last).from,Math.max(s.to,list.get(last).to)));
            else list.add(s);
        }
        Collections.reverse(list);return list;
    }
    private void clearUndo(){
        automatic=false;
        removed.clear();manual=undoTime=oldCarry=oldEnd=oldStart=0;
    }
    long refundable(){return manual+sum(removed);}
    long correct(long a,long b,long old,long now,long start){
        if(old<0||old>legacy||old==0&&(b<=a||overlap(a,b)==0))return 0;
        clearUndo();
        undoTime=now;oldCarry=carry;oldEnd=carryEnd;oldStart=start;
        joining=false;
        if(old>0){
            legacy-=old;manual=old;
            long n=Math.min(old,carry);
            carry-=n;carryEnd-=n;
            return old;
        }
        ArrayList<Span> rest=new ArrayList<>();
        for(Span s:entries){
            if(s.inside(a,b)==0){rest.add(s);continue;}
            if(s.from<a)rest.add(new Span(s.from,a));
            removed.add(new Span(Math.max(s.from,a),Math.min(s.to,b)));
            if(s.to>b)rest.add(new Span(b,s.to));
        }
        entries.clear();entries.addAll(rest);
        return sum(removed);
    }
    static ArrayList<Span> union(List<Span> source){
        ArrayList<Span> items=new ArrayList<>(source),out=new ArrayList<>();
        items.sort(Comparator.comparingLong(s->s.from));
        for(Span s:items){
            if(s.from>=s.to)continue;
            int k=out.size()-1;
            if(k<0||out.get(k).to<s.from)out.add(s);
            else out.set(k,new Span(out.get(k).from,Math.max(s.to,out.get(k).to)));
        }
        return out;
    }
    static ArrayList<Span> minus(List<Span> source,List<Span> exclude){
        ArrayList<Span> out=new ArrayList<>(),skip=union(exclude);
        int j=0;
        for(Span s:union(source)){
            long pos=s.from;
            while(j<skip.size()&&skip.get(j).to<=pos)j++;
            for(int k=j;k<skip.size()&&skip.get(k).from<s.to;k++){
                Span n=skip.get(k);
                if(pos<n.from)out.add(new Span(pos,n.from));
                pos=Math.max(pos,n.to);
            }
            if(pos<s.to)out.add(new Span(pos,s.to));
        }
        return out;
    }
    long sync(List<Span> sleep,long now,long start){
        ArrayList<Span> intervals=minus(sleep,protectedTime);
        ArrayList<Span> keep=new ArrayList<>(),cut=new ArrayList<>();
        for(Span s:entries){
            long pos=s.from;
            for(Span z:intervals){
                if(z.to<=pos)continue;
                if(z.from>=s.to)break;
                if(pos<z.from)keep.add(new Span(pos,z.from));
                pos=Math.min(s.to,z.to);
                cut.add(new Span(Math.max(s.from,z.from),pos));
                if(pos==s.to)break;
            }
            if(pos<s.to)keep.add(new Span(pos,s.to));
        }
        if(cut.isEmpty())return 0;
        clearUndo();
        joining=false;automatic=true;
        undoTime=now;oldCarry=carry;oldEnd=carryEnd;oldStart=start;
        removed.addAll(cut);
        entries.clear();entries.addAll(keep);
        return sum(cut);
    }
    long undo(){
        long n=refundable();
        if(n==0)return 0;
        legacy+=manual;carry=oldCarry;carryEnd=oldEnd;
        protectedTime.addAll(removed);
        entries.addAll(removed);
        entries.sort(Comparator.comparingLong(s->s.from));
        clearUndo();joining=false;
        return n;
    }
    // Rebuild the tail after a correction. A removed segment can itself be a full break.
    Span streak(long now){
        long n=carry,end=carryEnd;
        for(Span s:entries){
            if(s.from-end>=Logic.BREAK)n=0;
            n+=s.length();end=s.to;
        }
        if(now-end>=Logic.BREAK||now<end-2000)n=0;
        end=Math.min(end,now);
        return new Span(end-n,end);
    }
    long round(long total,long previous,long start){
        if(total==0)return 0;
        long need=total%Logic.HOUR;
        for(int i=entries.size()-1;i>=0;i--){
            Span s=entries.get(i);
            if(need<s.length())return s.to-need;
            need-=s.length();
            if(need==0)return i>0?entries.get(i-1).to:s.from;
        }
        return previous/Logic.HOUR==total/Logic.HOUR&&start!=0?start:UNKNOWN_START;
    }
}
