package studio.daixu;

final class Logic {
    static final String BILI = "tv.danmaku.bili";
    static final String WECHAT="com.tencent.mm";
    static final String DOUYIN="com.ss.android.ugc.aweme";
    static final int NORMAL=0, BILI_GRAY=1, CHANNELS_GRAY=2, DOUYIN_GRAY=3;
    static String packageFor(int target){
        return switch(target){
            case BILI_GRAY -> BILI;
            case CHANNELS_GRAY -> WECHAT;
            case DOUYIN_GRAY -> DOUYIN;
            default -> throw new IllegalArgumentException("Unsupported app");
        };
    }
    static boolean channels(String name){
        if(name==null)return false;
        switch(name){
            case "com.tencent.mm.plugin.finder.ui.FinderHomeAffinityUI":
            case "com.tencent.mm.plugin.finder.ui.FinderHomeAnimUI":
            case "com.tencent.mm.plugin.finder.ui.FinderHomeUI":
            case "com.tencent.mm.plugin.finder.ui.FinderFeedDetailUI":
            case "com.tencent.mm.plugin.finder.ui.FinderShareFeedDetailUI":
            case "com.tencent.mm.plugin.finder.ui.FinderShareFeedRelUI":
            case "com.tencent.mm.plugin.finder.ui.FinderPostStreamUI":
            case "com.tencent.mm.plugin.finder.ui.FinderStreamTabUI":
                return true;
            default:return false;
        }
    }
    static int stream(String page,boolean bili,boolean wechat,boolean douyin){
        if(douyin&&DOUYIN.equals(page))return DOUYIN_GRAY;
        if(wechat&&channels(page))return CHANNELS_GRAY;
        if(bili&&story(page))return BILI_GRAY;
        return NORMAL;
    }
    static String classify(String pkg,String name){
        if(name==null||name.isEmpty())return "";
        if((BILI.equals(pkg)||DOUYIN.equals(pkg))&&nonViewing(name))return "";
        if(DOUYIN.equals(pkg))return DOUYIN;
        if(BILI.equals(pkg))return story(name)?name:BILI;
        if(WECHAT.equals(pkg))return channels(name)?name:WECHAT;
        return "";
    }
    private static boolean nonViewing(String name){
        String key=name.toLowerCase(java.util.Locale.ROOT);
        return key.contains(".im.")||key.contains(".chat.")||key.contains(".settings.")
            ||key.endsWith("chatactivity")||key.endsWith("settingsactivity")
            ||key.endsWith("loginactivity")||key.endsWith("payactivity");
    }
    static int scope(String page){
        if(BILI.equals(page))return 1;
        if(story(page))return 2;
        if(channels(page))return 3;
        if(DOUYIN.equals(page))return 4;
        return 0;
    }
    static String verify(String candidate,int focus){
        return focus==-1||scope(candidate)==focus?candidate:"";
    }
    static final long HOUR = 3_600_000L;
    static final long LIMIT=30*60_000L, BREAK=10*60_000L;
    static final long RETURN_GRACE=5_000L;
    static final class Streak {
        long watched,lastViewed;
        private long candidate=-1;
        boolean tracking;
        long credit;
        void interrupt(){
            tracking=false;candidate=-1;credit=0;
        }
        // A tentative return cannot move the saved deadline or write a history fragment.
        boolean sample(boolean visible,long now,long elapsed){
            if(elapsed>2500||elapsed<0)interrupt();
            boolean was=tracking;
            credit=0;
            if(!was&&visible&&candidate<0&&remaining(now)>0)candidate=now;
            if(candidate>=0){
                if(!visible||now-candidate<RETURN_GRACE){
                    if(!visible)candidate=-1;
                    return update(false,false,now,0);
                }
                // A completed break must also separate the two sessions in the journal.
                long deadline=lastViewed+BREAK;
                if(candidate+RETURN_GRACE>=deadline){
                    watched=0;
                    credit=now-deadline;
                }else credit=now-candidate;
                candidate=-1;
            }else if(was)credit=elapsed;
            tracking=visible;
            return update(was||credit>0,visible,now,credit);
        }
        void restore(long saved,long last,long stamp,boolean sameBoot,long now,long wall){
            interrupt();
            watched=Math.max(0,saved);
            // The elapsed clock includes sleep and does not jump with timezone or wall-clock changes.
            lastViewed=sameBoot&&last<=now?last:now-Math.min(BREAK,Math.max(0,wall-stamp));
            if(now-lastViewed>=BREAK)watched=0;
        }
        boolean update(boolean was,boolean visible,long now,long delta){
            long before=watched;
            if(!was&&watched>0&&now-lastViewed>=BREAK)watched=0;
            if(was)watched+=delta;
            if(was||visible&&watched==0)lastViewed=now;
            return (watched>=LIMIT)!=(before>=LIMIT)||(before!=0&&watched==0);
        }
        boolean red(){return watched>=LIMIT;}
        long remaining(long now){return watched==0?0:Math.max(0,BREAK-(now-lastViewed));}
    }
    static int redTarget(String page,int normal,boolean red){
        if(!red)return normal;
        if(BILI.equals(page)||story(page))return BILI_GRAY;
        if(DOUYIN.equals(page))return DOUYIN_GRAY;
        if(channels(page))return CHANNELS_GRAY;
        return NORMAL;
    }
    static long roundStarted(long saved,long before,long after,long wall,boolean counting){
        // Preserve the timestamp across pauses, task switches and process restarts.
        if(after/HOUR>before/HOUR)return wall-after%HOUR;
        if(saved!=0)return saved;
        if(after>0||counting)return wall-after%HOUR;
        return 0;
    }
    static String clock(int h,int m){
        int twelve=h%12;
        return (h<12?"上午":"下午")+(twelve==0?12:twelve)+":"+(m<10?"0":"")+m;
    }
    static String localClock(long epochMillis,java.time.ZoneId zone){
        java.time.ZonedDateTime time=java.time.Instant.ofEpochMilli(epochMillis).atZone(zone);
        return clock(time.getHour(),time.getMinute());
    }
    static boolean story(String name) {
        return name != null && (name.equals("com.bilibili.video.story.StoryVideoActivity")
            || (name.startsWith("com.bilibili.video.story.") && name.endsWith(".StoryVideoActivity")));
    }
    static String countdown(long ms){
        long s=(Math.max(0,ms)+999)/1000;
        long minutes=s/60,seconds=s%60;
        return (minutes<10?"0":"")+minutes+":"+(seconds<10?"0":"")+seconds;
    }
    static String recovery(long remaining,boolean watching){
        if(remaining<=0)return null;
        return (watching?"离开后 ":"解除 ")+countdown(remaining);
    }
    static String warning(boolean visible,long watched){
        if(!visible||watched<LIMIT-120000)return null;
        if(watched>=LIMIT)return recovery(BREAK,true);
        long sec=(LIMIT-watched+999)/1000;
        return "距红屏 "+sec/60+":"+(sec%60<10?"0":"")+sec%60;
    }
    static String minuteLabel(int minutes){
        return "你已浪费："+minutes+"分";
    }
    static int totalMinutes(long used){
        return (int)(used/60_000L);
    }
    static int roundMinutes(long used){
        return totalMinutes(used%HOUR);
    }
    static long previewElapsed(long used,int roundMinute){
        return used-used%HOUR+roundMinute*60_000L;
    }
    static float hourLeft(long used) {
        return 1f - (used % HOUR) / (float)HOUR;
    }
    static float nightLeft(int seconds) {
        if (seconds < 73800) return -1f;
        return Math.max(0,81000-seconds)/7200f;
    }

    // Visible edge of one rounded corner at a given physical scanline.
    static float inset(float r,float y){
        if(r<=0||y>=r) return 0f;
        return r-(float)Math.sqrt(Math.max(0f,y*(2f*r-y)));
    }
    static float chainLength(int skin){
        // A fixed permutation keeps every skin distinct without jittering its links.
        return 15.55f+((skin*7+4)%10)*.1f;
    }

    static final class Sway {
        private final java.util.Random random;
        private long start=-1;
        private int duration,period;
        private float amplitude,phaseBase;
        float angle,phase;
        boolean active;
        Sway(){this(new java.util.Random());}
        Sway(java.util.Random rng){random=rng;}
        private void plan(long now,boolean first){
            start=now+(first?1200+random.nextInt(4001):8000+random.nextInt(16001));
            duration=1600+random.nextInt(1401);
            period=1250+random.nextInt(501);
            amplitude=(random.nextBoolean()?1:-1)*(9+random.nextFloat()*7);
        }
        long sample(long now,boolean enabled){
            if(!enabled){
                angle=0;active=false;phaseBase=phase;start=-1;
                return 0;
            }
            if(start<0)plan(now,true);
            if(now>=start+duration){
                phaseBase+=duration*.001f;
                plan(now,false);
            }
            active=now>=start;
            if(!active){
                angle=0;phase=phaseBase;
                return start-now;
            }
            float elapsed=now-start;
            float p=elapsed/duration;
            float ramp=Math.min(1f,elapsed/110f);
            // Ease into a short impulse and settle with zero angular speed.
            float envelope=ramp*(2-ramp)*(1-p)*(1-p);
            angle=amplitude*envelope*(float)Math.sin(2*Math.PI*elapsed/period);
            phase=phaseBase+duration*.001f*p*p*(3-2*p);
            return 26;
        }
    }
    static float charmClearance(float diameter,float u){
        return .55f*diameter+.29f*(.5f*diameter+18*u)+2*u;
    }
    static float split(float w,float left,float right,float center,float y,float portion){
        float baseL=inset(left,center), baseR=inset(right,center);
        float edgeL=inset(left,y), edgeR=inset(right,y);
        float x=baseL+portion*(w-baseL-baseR);
        // Keep the division vertical in the middle. Follow the arc as it nears either end.
        float span=Math.max(1f,Math.min((w-baseL-baseR)/3f,Math.max(left,right)*.52f));
        float l=Math.max(0f,1-(x-baseL)/span);
        float r=Math.max(0f,1-(w-baseR-x)/span);
        return Math.min(w-edgeR,Math.max(edgeL,x+l*(edgeL-baseL)-r*(edgeR-baseR)));
    }
}
