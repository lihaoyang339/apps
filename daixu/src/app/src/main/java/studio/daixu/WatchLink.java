package studio.daixu;

import android.app.*;
import android.content.*;
import android.graphics.*;
import android.health.connect.HealthConnectManager;
import android.os.Bundle;
import android.view.*;
import android.widget.*;
import java.time.ZoneId;
import static studio.daixu.Style.*;

public final class WatchLink extends Activity {
    private static final int IRIS=0xffcec4ff;
    private LinearLayout body;
    private SharedPreferences prefs;
    private String selected;
    private boolean policy,busy;
    private String warning;
    @Override protected void onCreate(Bundle b){
        super.onCreate(b);prefs=Restore.prefs(this);
        policy=Intent.ACTION_VIEW_PERMISSION_USAGE.equals(getIntent().getAction());
        selected=b==null?SleepSync.source(this):b.getString("source","");
        if(!SleepSync.valid(selected))selected=SleepSync.HW;
    }
    @Override protected void onSaveInstanceState(Bundle b){
        super.onSaveInstanceState(b);b.putString("source",selected);
    }
    @Override protected void onResume(){
        super.onResume();
        if(!policy)Watch.enteredSettings();
        show();
    }
    private void paragraph(String text){add(body,text(this,text,14,MUTED,false),-1,-2,10);}
    private void headline(String text){add(body,text(this,text,17,TEXT,true),-1,-2,22);}
    private void button(String label,int shade,int ink,Runnable action){
        TextView item=text(this,label,15,ink,true);item.setGravity(Gravity.CENTER);
        int p=dp(this,12);item.setPadding(p,p,p,p);item.setMinimumHeight(dp(this,51));
        press(item,shade,17);item.setOnClickListener(v->action.run());add(body,item,-1,-2,11);
    }
    private void show(){
        ScrollView scroll=new ScrollView(this);scroll.setVerticalScrollBarEnabled(false);
        body=box(this,true);scroll.addView(body);
        body.setOnApplyWindowInsetsListener((v,in)->{
            Insets p=in.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
            int m=Math.max(dp(this,22),(v.getResources().getDisplayMetrics().widthPixels-dp(this,512))/2);
            v.setPadding(m+p.left,p.top+dp(this,8),m+p.right,p.bottom+dp(this,24));return in;
        });
        LinearLayout header=box(this,false);
        add(header,text(this,policy?"睡眠数据使用说明":"手表睡眠",23,TEXT,true),0,-2,0);
        TextView done=text(this,"完成",15,IRIS,true);done.setGravity(Gravity.CENTER);press(done,SURFACE,22);
        done.setOnClickListener(v->finish());add(header,done,74,48,0);add(body,header,-1,-2,0);
        setContentView(scroll);
        if(policy){privacy();return;}
        boolean read=SleepSync.permission(this,SleepSync.READ),bg=SleepSync.permission(this,SleepSync.BACK);
        boolean bound=SleepSync.valid(selected)&&selected.equals(SleepSync.source(this))&&read;
        paragraph("通过 Health Connect 核对最近 7 天的睡眠和观看时段。只改待续的计时，可撤销最近一次修正。");
        headline("1   选择手表同步的应用");
        for(String pkg:new String[]{SleepSync.HW,SleepSync.MI}){
            boolean on=pkg.equals(selected);
            button(SleepSync.name(pkg)+(on?"   ✓":""),on?0xff333049:SURFACE,on?IRIS:TEXT,()->{
                if(!pkg.equals(selected)){selected=pkg;warning=null;show();}
            });
        }
        if(SleepSync.valid(selected)){
            boolean write=SleepSync.writes(this,selected);
            headline(write?"2   已允许运动健康写入睡眠":"2   允许写入睡眠");
            paragraph(write?"已允许。睡眠会在手表和运动健康同步后更新。":"如果系统显示应用列表，先点「"+SleepSync.name(selected)+"」。只打开「允许写入」下的「睡眠」，再返回这里。");
            if(!write)button("打开"+SleepSync.name(selected)+"的权限",SURFACE,IRIS,()->manage(selected));
            headline(bound?"3   自动核对已开启":"3   允许待续读取并自动扣除");
            if(!bound){
                paragraph("授权后，每次打开待续会核对已同步的记录。待续不会改动手表数据。");
                button(read?"连接并核对":"授权读取睡眠",IRIS,BG,()->{
                    if(read)connect();else requestPermissions(new String[]{SleepSync.READ},92);
                });
                if(!read&&!SleepSync.valid(SleepSync.source(this))&&prefs.getBoolean("healthAsked",false))button("打开待续的系统权限",SURFACE,IRIS,()->manage(getPackageName()));
            }else{
                long t=prefs.getLong("sleepChecked",0);
                String msg=prefs.getString("sleepState","等待首次核对");
                paragraph(busy?"正在核对…":(t>0?Logic.localClock(t,ZoneId.systemDefault())+" · ":"")+msg);
                button(busy?"正在核对…":"立即同步",IRIS,BG,this::sync);
                if(msg.contains("还没有")||msg.contains("未收到")||msg.contains("没有可用")){
                    paragraph("打开运动健康，下拉首页同步手表。若仍无记录，来源可能只共享授权之后的新睡眠。可先使用手动申诉。");
                    button("打开"+SleepSync.name(selected),SURFACE,IRIS,()->{
                        Intent intent=getPackageManager().getLaunchIntentForPackage(selected);
                        if(intent!=null)startActivity(intent);
                        else{warning="没有找到对应的运动健康应用";show();}
                    });
                }
                if(!bg){
                    paragraph("目前在打开待续时核对。可选后台读取，让监测运行时每 15 分钟自动核对。");
                    button("允许后台读取",SURFACE,IRIS,()->requestPermissions(new String[]{SleepSync.BACK},93));
                }else paragraph("已开启后台读取。监测运行且手机亮屏时会定期核对。");
            }
        }
        if(warning!=null)add(body,text(this,warning,14,WARM,false),-1,-2,12);
        if(SleepSync.valid(SleepSync.source(this))){
            button("停止同步 · "+SleepSync.name(SleepSync.source(this)),SURFACE,0xffffa297,()->{
                SleepSync.cancel();prefs.edit().remove("source").remove("sleepChecked").remove("sleepState").apply();
                selected=SleepSync.HW;busy=false;warning=null;show();
            });
            button("管理待续的睡眠权限",SURFACE,MUTED,()->manage(getPackageName()));
        }
        privacy();
    }
    private void manage(String pkg){
        try{startActivity(new Intent(HealthConnectManager.ACTION_MANAGE_HEALTH_PERMISSIONS).putExtra(Intent.EXTRA_PACKAGE_NAME,pkg));}
        catch(RuntimeException failure){
            try{startActivity(new Intent("android.health.connect.action.HEALTH_HOME_SETTINGS"));}
            catch(RuntimeException other){warning="这台手机的系统健康数据入口不可用";show();}
        }
    }
    private void privacy(){
        headline("哪些时间会扣除");
        paragraph("只扣更新后实际记到的重叠部分。优先按睡眠阶段核对，跳过清醒和未知阶段。来源只有起止时间时，按整段睡眠核对。手动录入的睡眠不参与。重复同步不会重复扣除。");
        headline("本机处理");
        paragraph("只请求睡眠读取及可选的后台读取。为覆盖跨夜记录，查询从 8 天前开始，核对最近 7 天。睡眠原始记录只在内存使用。不联网，不写入健康数据。");
        paragraph("观看时段、上次扣除明细和撤销时恢复的重叠时段在本机保留最多 7 天，用于撤销与避免再扣。累计时长单独保存。可停止同步，或在系统健康数据设置中撤销授权。");
    }
    private void connect(){
        if(!SleepSync.valid(selected))return;
        prefs.edit().putString("source",selected).remove("sleepState").remove("sleepChecked").apply();
        warning=null;busy=false;sync();
    }
    private void sync(){
        if(busy)return;
        busy=true;show();
        SleepSync.maybe(this,false,true,()->{
            busy=false;if(!isDestroyed()&&!isFinishing())show();
        });
    }
    @Override public void onRequestPermissionsResult(int code,String[] p,int[] result){
        super.onRequestPermissionsResult(code,p,result);
        if(code==92){
            prefs.edit().putBoolean("healthAsked",true).apply();
            if(SleepSync.permission(this,SleepSync.READ)){connect();return;}
            warning="没有读取权限，可以继续手动申诉。";
        }else if(code==93&&!SleepSync.permission(this,SleepSync.BACK))warning="未开启后台读取，仍可在打开待续时同步。";
        show();
    }
}
