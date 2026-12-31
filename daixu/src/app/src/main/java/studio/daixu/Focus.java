package studio.daixu;

import android.content.ComponentName;
import java.lang.reflect.*;

// Return a scope code only. No unrelated activity names leave the helper process.
final class Focus {
    private final Object tasks;
    private final Method focused;
    private final Field top,screen;
    Focus()throws Exception{
        tasks=Class.forName("android.app.ActivityTaskManager").getMethod("getService").invoke(null);
        focused=Class.forName("android.app.IActivityTaskManager").getMethod("getFocusedRootTaskInfo");
        Class<?> info=focused.getReturnType();
        top=info.getField("topActivity");screen=info.getField("displayId");
    }
    int scope()throws Exception{
        Object info=focused.invoke(tasks);
        if(info==null||screen.getInt(info)!=0)return 0;
        ComponentName name=(ComponentName)top.get(info);
        if(name==null)return 0;
        return Logic.scope(Logic.classify(name.getPackageName(),name.getClassName()));
    }
}
