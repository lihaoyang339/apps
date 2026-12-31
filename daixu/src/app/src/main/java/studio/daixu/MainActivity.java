package studio.daixu;

import android.app.*;
import android.content.*;
import android.graphics.*;
import android.net.Uri;
import android.os.*;
import android.provider.Settings;
import android.view.*;
import android.widget.*;
import java.time.LocalTime;
import java.util.Locale;
import rikka.shizuku.Shizuku;
import static studio.daixu.Style.*;

public class MainActivity extends Activity {
    private final Handler ui=new Handler(Looper.getMainLooper());
    private LinearLayout body;
    private ScrollView content;
    private Panel localPreview;
    private boolean previewGray;
    private final Runnable finishPreview=()->{stopPreview();refresh();};
    private boolean wide;
    private LinearLayout global;
    private TextView status,time,clock,hint,preview,redPreview,washPreview,skinName,micName;
    private static final String[] MIC={"原声","老电话","炸麦"};
    private Skins.Sample sample;
    private Glyph run;
    private Dial dial;
    private SharedPreferences pref;
    private final Shizuku.OnRequestPermissionResultListener reply=(code,result)->{
        if(result!=0) toast("未启用黑白，计时仍可使用");
        refresh();
    };
    private final Runnable beat=new Runnable(){
        public void run(){refresh();ui.postDelayed(this,600);}
    };
    private void toast(String t){Toast.makeText(this,t,Toast.LENGTH_SHORT).show();}
    private static final long MINUTE=60_000L;
    private void space(LinearLayout row,int w){add(row,new View(this),w,1,0);}
    private void divider(){
        View line=new View(this);line.setBackgroundColor(RULE);add(body,line,-1,1,0);
    }
    private void center(FrameLayout root, View v,int size,int offset) {
        FrameLayout.LayoutParams lp=new FrameLayout.LayoutParams(size>0?dp(this,size):-2,size>0?dp(this,size):-2,Gravity.CENTER);
        v.setTranslationY(dp(this,offset));root.addView(v,lp);
    }
    @Override protected void onCreate(Bundle state){
        super.onCreate(state);
        pref=Restore.prefs(this);
        pref.edit().remove("skin").apply();
        ScrollView scroll=content=new ScrollView(this);
        scroll.setBackgroundColor(BG);scroll.setVerticalScrollBarEnabled(false);
        scroll.setOnApplyWindowInsetsListener((v,w)->{
            Insets a=w.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
            v.setPadding(a.left,a.top,a.right,a.bottom);return w;
        });
        android.content.res.Configuration config=getResources().getConfiguration();
        wide=config.screenWidthDp>=690 && config.screenWidthDp>config.screenHeightDp;
        LinearLayout face=box(this,true);
        LinearLayout root=wide?box(this,false):face;
        int edge=dp(this,22);
        root.setPadding(edge,dp(this,wide?5:4),edge,dp(this,wide?5:8));
        if(wide){
            scroll.setFillViewport(true);
            add(root,face,0,-2,0);
            space(root,34);
            body=box(this,true);add(root,body,0,-2,0);
        }else body=face;
        scroll.addView(root);
        setContentView(scroll);
        LinearLayout header=box(this,false);
        add(header,new Glyph(this,0),27,27,0);
        space(header,10);
        TextView logo=text(this,"待续",21,TEXT,true);
        logo.setLetterSpacing(.05f);add(header,logo,0,-2,0);
        LinearLayout appeal=box(this,false);
        appeal.setGravity(Gravity.CENTER);
        add(appeal,new Glyph(this,13),18,18,0);space(appeal,7);
        add(appeal,text(this,"睡眠申诉",14,0xffd3caff,true),-2,-2,0);
        press(appeal,0xff242333,23);
        appeal.setOnClickListener(v->{stopPreview();startActivity(new Intent(this,Appeal.class));});
        add(header,appeal,114,48,0);space(header,10);
        FrameLayout settings=new FrameLayout(this);
        center(settings,new Glyph(this,1),22,0);
        settings.setContentDescription("权限与设置");
        press(settings,SURFACE,24);
        settings.setOnClickListener(v->showSetup());
        add(header,settings,48,48,0);add(face,header,-1,48,0);
        FrameLayout clockFace=new FrameLayout(this);
        dial=new Dial(this);clockFace.addView(dial,new FrameLayout.LayoutParams(-1,-1));
        center(clockFace,text(this,"本轮剩余",14,MUTED,false),0,-40);
        time=text(this,"60:00",51,TEXT,false);
        time.setTypeface(Typeface.create("sans-serif-light",Typeface.NORMAL));
        time.setLetterSpacing(-.035f);time.setFontFeatureSettings("tnum");
        time.setAutoSizeTextTypeUniformWithConfiguration(32,51,1,android.util.TypedValue.COMPLEX_UNIT_SP);
        time.setGravity(Gravity.CENTER);time.setSingleLine();
        FrameLayout.LayoutParams tp=new FrameLayout.LayoutParams(dp(this,179),dp(this,78),Gravity.CENTER);
        clockFace.addView(time,tp);
        status=text(this,"已暂停",13,LIME,true);center(clockFace,status,0,41);
        run=new Glyph(this,5);press(run,BG,40);center(clockFace,run,54,94);
        run.setOnClickListener(v->toggle());
        add(face,clockFace,-1,248,1);
        hint=text(this,"",13,MUTED,false);hint.setGravity(Gravity.CENTER);
        hint.setPadding(0,dp(this,8),0,dp(this,8));hint.setMinimumHeight(dp(this,38));
        hint.setOnClickListener(v->showSetup());add(face,hint,-1,-2,3);
        LinearLayout sleep=box(this,false);
        add(sleep,new Glyph(this,6),18,18,0);space(sleep,10);
        clock=text(this,"睡前倒计时",14,TEXT,true);add(sleep,clock,0,-2,0);
        TextView interval=text(this,"下午8:30 – 10:30",14,WARM,true);interval.setFontFeatureSettings("tnum");
        add(sleep,interval,-2,-2,0);add(body,sleep,-1,34,wide?0:3);
        divider();
        option("gray",2,"B 站短视频效果","竖屏连刷变黑白，关闭仍统计 B 站时间",true);
        divider();
        option("channels",10,"微信视频号","只统计视频号，聊天不计时",true);
        divider();
        option("douyin",12,"抖音","按前台应用计时，部分标签页也会计入",true);
        divider();
        LinearLayout audio=box(this,false);
        add(audio,new Glyph(this,11),22,22,0);space(audio,14);
        add(audio,text(this,"短视频音效",16,TEXT,true),0,-2,0);
        micName=text(this,MIC[mic()],14,WARM,true);
        add(audio,micName,-2,-2,0);space(audio,6);add(audio,new Glyph(this,8),15,15,0);
        press(audio,Color.TRANSPARENT,10);audio.setOnClickListener(v->chooseMic());
        add(body,audio,-1,48,0);
        divider();
        option("bar",3,"时间进度条","每 60 分钟回满，累计时间保留",true);
        divider();
        LinearLayout choose=box(this,false);
        add(choose,new Glyph(this,7),22,22,0);space(choose,14);
        add(choose,text(this,"时间条皮肤",16,TEXT,true),-2,-2,0);
        space(choose,15);
        sample=new Skins.Sample(this);
        add(choose,sample,0,24,0);space(choose,12);
        skinName=text(this,"",13,MUTED,false);
        add(choose,skinName,-2,-2,0);space(choose,4);
        add(choose,new Glyph(this,8),15,15,0);
        press(choose,Color.TRANSPARENT,10);
        choose.setOnClickListener(v->startActivity(new Intent(this,Skins.class)));
        add(body,choose,-1,48,0);
        divider();
        option("everywhere",4,"全局显示","离开后仍显示时间条，暂停计时",false);
        divider();
        LinearLayout actions=box(this,false);
        preview=text(this,"预览双条",14,TEXT,true);preview.setGravity(Gravity.CENTER);
        press(preview,SURFACE,16);preview.setOnClickListener(v->preview(0));
        add(actions,preview,0,50,0);space(actions,8);
        redPreview=text(this,"预览红框",14,0xffff8786,true);redPreview.setGravity(Gravity.CENTER);
        press(redPreview,0xff311d22,16);redPreview.setOnClickListener(v->preview(1));
        add(actions,redPreview,0,50,0);space(actions,8);
        washPreview=text(this,"预览红屏",14,0xffffb5b3,true);washPreview.setGravity(Gravity.CENTER);
        press(washPreview,0xff56222a,16);washPreview.setOnClickListener(v->preview(2));
        add(actions,washPreview,0,50,0);space(actions,8);
        TextView open=text(this,"B 站 ↗",14,TEXT,true);open.setGravity(Gravity.CENTER);
        press(open,SURFACE,16);open.setOnClickListener(v->launch(Logic.BILI));add(actions,open,0,50,0);
        add(body,actions,-1,-2,wide?6:8);
        if(wide)root.setGravity(Gravity.TOP);
        if(state==null)appear(root);
        else content.post(()->content.scrollTo(0,state.getInt("scroll")));
        if(!Restore.usage(this)) ui.post(()->{if(!isFinishing()&&!isDestroyed())showSetup();});
    }
    private void option(String key,int icon,String name,String sub,boolean def){
        LinearLayout row=box(this,false);
        if("everywhere".equals(key))global=row;
        row.setMinimumHeight(dp(this,wide?54:50));row.setPadding(0,dp(this,wide?5:3),0,dp(this,wide?5:3));
        add(row,new Glyph(this,icon),22,22,0);space(row,14);
        LinearLayout words=box(this,true);
        add(words,text(this,name,16,TEXT,true),-1,-2,0);
        add(words,text(this,sub,12,MUTED,false),-1,-2,4);
        add(row,words,0,-2,0);
        space(row,6);
        Toggle sw=new Toggle(this,pref.getBoolean(key,def));
        add(row,sw,44,40,0);
        row.setContentDescription(name);row.setStateDescription(sw.on?"已开启":"已关闭");
        press(row,Color.TRANSPARENT,10);
        row.setOnClickListener(v->{
            sw.change();
            v.performHapticFeedback(sw.on?HapticFeedbackConstants.TOGGLE_ON:HapticFeedbackConstants.TOGGLE_OFF);
            row.setStateDescription(sw.on?"已开启":"已关闭");
            pref.edit().putBoolean(key,sw.on).apply();
            if(sw.on&&!key.equals("gray")&&!Restore.overlays(this))setting(Settings.ACTION_MANAGE_OVERLAY_PERMISSION);
            else if(sw.on&&(key.equals("gray")||key.equals("channels")||key.equals("douyin"))&&!Restore.shizuku())shizuku();
            if(Watch.alive)start();
            refresh();
        });
        add(body,row,-1,-2,0);
    }
    private int mic(){
        return Math.max(0,Math.min(2,pref.getInt("mic",pref.getBoolean("retro",true)?2:0)));
    }
    private void line(Dialog dialog,LinearLayout target,String name,String note,boolean selected,Runnable action){
        LinearLayout row=box(this,false);int p=dp(this,12);
        row.setPadding(p,p,p,p);row.setMinimumHeight(dp(this,59));
        LinearLayout title=box(this,true);
        add(title,text(this,name,16,selected?LIME:TEXT,true),-1,-2,0);
        if(!note.isEmpty())add(title,text(this,note,13,MUTED,false),-1,-2,5);
        add(row,title,0,-2,0);
        if(selected)add(row,text(this,"✓",18,LIME,true),-2,-2,0);
        else add(row,new Glyph(this,8),16,16,0);
        press(row,selected?0xff293025:0xff24272b,15);row.setSelected(selected);
        row.setOnClickListener(v->{dialog.dismiss();action.run();});
        add(target,row,-1,-2,7);
    }
    private void chooseMic(){
        stopPreview();
        Dialog d=new Dialog(this);
        LinearLayout view=sheet(this,d,"短视频音效");
        String[] names={"保留播放器的声音","压窄频段，模拟听筒","持续削波，不调高系统音量"};
        for(int i=0;i<MIC.length;i++){
            int choice=i;
            line(d,view,MIC[i],names[i],choice==mic(),()->{
                pref.edit().putInt("mic",choice).apply();micName.setText(MIC[choice]);pop(micName);
                if(choice>0&&!Restore.shizuku())shizuku();
                if(Watch.alive)start();
            });
        }
        add(view,text(this,"连看满 30 分钟后，红屏期间统一使用炸麦。",13,WARM,false),-1,-2,16);
        openSheet(d,view);
    }
    private void showSetup(){
        stopPreview();
        Dialog d=new Dialog(this);
        LinearLayout view=sheet(this,d,"权限与设置");
        boolean use=Restore.usage(this),overlay=Restore.overlays(this),granted=Restore.shizuku();
        line(d,view,"使用情况访问",use?"已开启 · 判断观看范围":"未开启 · 计时需要此权限",use,
            ()->setting(Settings.ACTION_USAGE_ACCESS_SETTINGS));
        line(d,view,"显示悬浮窗",overlay?"已开启 · 时间条和红屏":"未开启 · 点按去设置",overlay,
            ()->setting(Settings.ACTION_MANAGE_OVERLAY_PERMISSION));
        line(d,view,"Shizuku",granted?"已授权 · 灰度与音效":Shizuku.pingBinder()?"未授权 · 点按连接":"未启动 · 点按打开",granted,this::shizuku);
        line(d,view,"使用说明与隐私","了解计时、红屏和睡眠申诉",false,this::guide);
        openSheet(d,view);
    }
    private void preview(int kind){
        if(!Restore.overlays(this)){setting(Settings.ACTION_MANAGE_OVERLAY_PERMISSION);return;}
        boolean stop=Watch.previewKind==kind&&SystemClock.elapsedRealtime()<Watch.previewUntil;
        stopPreview();
        if(!stop){
            Watch.previewKind=kind;
            Watch.previewUntil=SystemClock.elapsedRealtime()+8500;
            setPreviewGray(kind==2);
            if(!Watch.alive){
                localPreview=new Panel(this);
                localPreview.warning=kind==2?Logic.recovery(Logic.BREAK,true):null;
                long elapsed=Logic.previewElapsed(pref.getLong("used",0),kind==2?30:20);
                localPreview.update(true,false,elapsed,kind==0?77400:43200,
                    pref.getInt("artwork",Ribbon.VINYL),pref.getInt("weight",1),-1L,kind!=0,kind==2);
            }
            ui.postDelayed(finishPreview,8500);
        }
        if(Watch.alive)start();
        refresh();
    }
    private void setPreviewGray(boolean gray){
        if(previewGray==gray)return;
        previewGray=gray;
        ColorMatrix matrix=new ColorMatrix();
        matrix.setSaturation(0);
        content.setRenderEffect(gray?RenderEffect.createColorFilterEffect(new ColorMatrixColorFilter(matrix)):null);
    }
    private void stopPreview(){
        ui.removeCallbacks(finishPreview);
        Watch.previewUntil=0;
        if(localPreview!=null){localPreview.close();localPreview=null;}
        setPreviewGray(false);
    }
    private void refresh(){
        boolean awake=Watch.alive, used=Restore.usage(this), draw=Restore.overlays(this), granted=Restore.shizuku();
        boolean wantGray=pref.getBoolean("gray",true)||pref.getBoolean("channels",true)||pref.getBoolean("douyin",true);
        boolean needs=!used || !granted||!draw;
        boolean bars=pref.getBoolean("bar",true);
        global.setEnabled(bars);global.setAlpha(bars?1:.4f);
        long ms=awake?Watch.total:pref.getLong("used",0);
        long away=Math.max(0,Watch.breakUntil-SystemClock.elapsedRealtime());
        long span=awake?Watch.watched:0;
        boolean recovering=span>=Logic.LIMIT&&away>0;
        int tint=!awake?MUTED:recovering?0xffff8889:needs?WARM:LIME;
        String state=!awake?"已暂停":needs?"部分运行":recovering?"红屏待解除":"监测中";
        status.setText(state+" · 累计 "+(ms>0&&ms<MINUTE?Appeal.duration(ms):Logic.totalMinutes(ms)+" 分钟"));
        status.setTextColor(tint);
        if(run.paused==awake){run.paused=!awake;run.invalidate();}
        run.setContentDescription(awake?"暂停待续":"开启待续");
        String msg;
        boolean setup=needs||awake&&wantGray&&Palette.status.contains("失败");
        if(setup)msg=!used?"允许使用情况访问，开始计时  ›":!draw?"允许显示悬浮窗，恢复时间条  ›":
            !granted?"连接 Shizuku，启用灰度和音效  ›":"影音切换失败，检查权限  ›";
        else if(recovering)msg="倒计时结束后解除红屏 · 误入不足 5 秒不重置";
        else if(awake&&span>=MINUTE&&away>0)msg="连看 "+Logic.totalMinutes(span)+" 分 · 已离开，再过 "+Logic.countdown(away)+" 重置";
        else if(awake&&span>=MINUTE)msg="连看 "+Logic.totalMinutes(span)+" 分钟 · 再看 "+Logic.countdown(Logic.LIMIT-span)+" 触发红屏";
        else msg=awake?"连看 30 分钟叠加红屏，连续离开 10 分钟解除":"点播放键开启监测 · 暂停期间不计时";
        boolean showing=SystemClock.elapsedRealtime()<Watch.previewUntil;
        if(showing)msg="预览中 · 不计时，"+((Watch.previewUntil-SystemClock.elapsedRealtime()+999)/1000)+" 秒后退出";
        hint.setText(msg);hint.setTextColor(showing?WARM:setup?WARM:recovering?0xffff9e9d:MUTED);
        hint.setClickable(setup&&!showing);
        int day=LocalTime.now().toSecondOfDay();
        long sec=(Logic.HOUR-ms%Logic.HOUR+999)/1000;
        time.setText(String.format(Locale.ROOT,"%02d:%02d",sec/60,sec%60));
        dial.point(Logic.hourLeft(ms),tint);
        float late=Logic.nightLeft(day);
        clock.setText(late<0?"睡前倒计时":late==0?"倒计时结束":"睡前还剩 "+(81000-day+59)/60+" 分钟");
        setPreviewGray(showing&&Watch.previewKind==2);
        preview.setText(showing&&Watch.previewKind==0?"结束预览":"预览双条");
        redPreview.setText(showing&&Watch.previewKind==1?"结束预览":"预览红框");
        washPreview.setText(showing&&Watch.previewKind==2?"结束预览":"预览红屏");
    }
    private void start(){
        try{Restore.begin(this);}catch(RuntimeException ex){toast("启动失败，请检查系统后台限制");}
    }
    private void toggle(){
        pop(run);
        run.performHapticFeedback(HapticFeedbackConstants.CONFIRM);
        stopPreview();
        if(Watch.alive){
            pref.edit().putBoolean("enabled",false).apply();
            stopService(new Intent(this,Watch.class));
        } else {
            if(!Restore.usage(this)){setting(Settings.ACTION_USAGE_ACCESS_SETTINGS);return;}
            if(pref.getBoolean("bar",true)&&!Restore.overlays(this)){setting(Settings.ACTION_MANAGE_OVERLAY_PERMISSION);return;}
            pref.edit().putBoolean("enabled",true).apply();start();
            if(!pref.getBoolean("asked",false)&&checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)!=0){
                pref.edit().putBoolean("asked",true).apply();
                requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS},29);
            }
        }
        ui.postDelayed(this::refresh,250);
    }
    private void setting(String intent){
        try{startActivity(new Intent(intent, Uri.parse("package:"+getPackageName())));}
        catch(Exception e){try{startActivity(new Intent(intent));}catch(Exception ex){toast("请在系统设置中查找「待续」");}}
    }
    private void shizuku(){
        if(!Shizuku.pingBinder()||Restore.shizuku()){launch("moe.shizuku.privileged.api");return;}
        try{
            if(Shizuku.shouldShowRequestPermissionRationale())launch("moe.shizuku.privileged.api");
            else Shizuku.requestPermission(18);
        }catch(RuntimeException e){toast("请打开 Shizuku 检查服务");}
    }
    private void launch(String pkg){
        Intent i=getPackageManager().getLaunchIntentForPackage(pkg);
        if(i!=null)startActivity(i);else toast("找不到对应应用，请检查是否已安装");
    }
    private void guide(){
        new AlertDialog.Builder(this).setTitle("使用待续").setMessage(
            "计时范围\nB 站普通页面和竖屏连刷、微信视频号、抖音共用一轮 60 分钟。微信聊天不计时。抖音部分标签页无法单独区分。关闭 B 站短视频效果仍会统计 B 站时间。\n\n连看与红屏\n合计连看满 30 分钟后，画面去色并叠加红色，音效切换为炸麦，普通 B 站视频也生效。离开就撤下效果。离开后右上角显示解除倒计时。连续离开 10 分钟重置连看。期间误入任一观看范围不足 5 秒，倒计时继续，误入时间不计入累计。连续停留满 5 秒才算恢复观看，计入刚才的 5 秒，下次离开重新倒计时。\n\n时间条\n亮色是剩余，深色是已用。右上角显示本轮开始时间和累计分钟，跨小时和跨天保留累计。睡前条从下午8:30 到 10:30，暗色保留到午夜。预览不改记录。\n\n睡眠申诉\n只在本机保留最近 7 天的计时时段。睡着后忘关视频，点首页睡眠申诉修正。旧版只有累计，用旧版补扣。只可撤销上一次修正。可选连接手表，按系统同步的睡眠记录自动扣除重叠时段。\n\n隐私\n不联网、不录屏、不读消息或麦克风。通过使用事件和 Shizuku 核对前台，音效只在内存处理允许的媒体音频，不保存声音或调高系统音量。重启后请检查 Shizuku。")
            .setPositiveButton("知道了",null).show();
    }
    @Override protected void onResume(){
        super.onResume();
        Watch.enteredSettings();
        SleepSync.maybe(this,false,false,null);
        Shizuku.addRequestPermissionResultListener(reply);
        if(!Watch.alive && pref.getBoolean("enabled",false) && Restore.usage(this))start();
        int style=Ribbon.skin(pref.getInt("artwork",Ribbon.VINYL));
        sample.show(style,Ribbon.size(pref.getInt("weight",1)),.61f);
        skinName.setText(Ribbon.NAMES[style]);
        ui.removeCallbacks(beat);beat.run();
    }
    @Override protected void onSaveInstanceState(Bundle b){
        super.onSaveInstanceState(b);b.putInt("scroll",content.getScrollY());
    }
    @Override protected void onPause(){stopPreview();ui.removeCallbacks(beat);Shizuku.removeRequestPermissionResultListener(reply);super.onPause();}
}
