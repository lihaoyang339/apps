package studio.daixu;

import android.media.AudioAttributes;
import android.media.AudioPlaybackConfiguration;
import android.os.IBinder;
import java.lang.reflect.Method;
import java.util.*;

// Only active media players from the current short-video app may supply a session.
final class PlayerSessions {
    private final Object audio,packages;
    private final Method configs,uid,session,active,lookup;
    private int targetUid=-1;
    private static Object service(String name,String type) throws Exception {
        Object binder=Class.forName("android.os.ServiceManager").getMethod("getService",String.class).invoke(null,name);
        return Class.forName(type+"$Stub").getMethod("asInterface",IBinder.class).invoke(null,binder);
    }
    PlayerSessions() throws Exception {
        audio=service("audio","android.media.IAudioService");
        packages=service("package","android.content.pm.IPackageManager");
        lookup=Class.forName("android.content.pm.IPackageManager").getMethod("getPackageUid",String.class,long.class,int.class);
        configs=Class.forName("android.media.IAudioService").getMethod("getActivePlaybackConfigurations");
        Class<?> c=AudioPlaybackConfiguration.class;
        uid=c.getMethod("getClientUid");
        session=c.getMethod("getSessionId");
        active=c.getMethod("isActive");
    }
    private int lastTarget;
    private final Set<Integer> allowed=new HashSet<>();
    int uid(){return targetUid;}
    int[] routable(){return allowed.stream().mapToInt(Integer::intValue).sorted().toArray();}
    int[] sessions(int target) throws Exception {
        allowed.clear();
        if(lastTarget!=target){
            select(target);
            lastTarget=target;
        }
        if(targetUid<0)return new int[0];
        java.util.Set<Integer> live=new HashSet<>();
        for(Object player:(List<?>)configs.invoke(audio)){
            if((Integer)uid.invoke(player)!=targetUid||!(Boolean)active.invoke(player))continue;
            AudioAttributes attr=((AudioPlaybackConfiguration)player).getAudioAttributes();
            if(attr==null||attr.getUsage()!=AudioAttributes.USAGE_MEDIA)continue;
            int id=(Integer)session.invoke(player);
            if(id>0){
                live.add(id);
                if(attr.getAllowedCapturePolicy()==AudioAttributes.ALLOW_CAPTURE_BY_ALL)allowed.add(id);
            }
        }
        int[] result=new int[live.size()];
        int i=0;
        for(int id:live)result[i++]=id;
        return result;
    }
    void select(int target) throws Exception {
        targetUid=-1;
        String pkg=Logic.packageFor(target);
        targetUid=(Integer)lookup.invoke(packages,pkg,0L,0);
        if(targetUid<10000)targetUid=-1;
    }
}
