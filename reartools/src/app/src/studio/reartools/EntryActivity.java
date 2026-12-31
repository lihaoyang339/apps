package studio.reartools;

import android.app.Activity;
import android.os.Bundle;
import android.util.Log;

/** No content view or dependency from the rear task. */
public final class EntryActivity extends Activity {
    @Override protected void onCreate(Bundle state){
        super.onCreate(state);
        RearLaunch.ensureSensor(this);
        RearLaunch.hint(this,RearLaunch.open(this));
        finish();
    }
    @Override protected void onDestroy(){super.onDestroy();Log.i(LiftService.TAG,"launcher destroyed");}
}
