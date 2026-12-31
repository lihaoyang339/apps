package studio.daixu;

import android.content.*;
import android.app.*;
import android.provider.Settings;
import rikka.shizuku.Shizuku;

public final class Restore extends BroadcastReceiver {
    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("settings", Context.MODE_PRIVATE);
    }
    static boolean usage(Context c) {
        return c.getSystemService(AppOpsManager.class).unsafeCheckOpNoThrow(
                AppOpsManager.OPSTR_GET_USAGE_STATS, android.os.Process.myUid(), c.getPackageName())
                == AppOpsManager.MODE_ALLOWED;
    }
    static boolean overlays(Context c) { return Settings.canDrawOverlays(c); }
    static boolean shizuku() {
        try { return Shizuku.pingBinder() && Shizuku.checkSelfPermission()==0; }
        catch (Exception ignored) { return false; }
    }
    static void begin(Context c) {
        if (!usage(c)) return;
        c.startForegroundService(new Intent(c, Watch.class));
    }
    @Override public void onReceive(Context c, Intent i) {
        if (prefs(c).getBoolean("enabled",false)) {
            try { begin(c); } catch (RuntimeException ignored) { }
        }
    }
}
