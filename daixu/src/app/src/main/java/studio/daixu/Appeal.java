package studio.daixu;

import android.app.*;
import android.content.*;
import android.graphics.*;
import android.os.*;
import android.view.*;
import android.widget.*;
import java.time.*;
import java.util.*;
import static studio.daixu.Style.*;
import static studio.daixu.History.MINUTE;

public final class Appeal extends Activity {
    private final ZoneId zone=ZoneId.systemDefault();
    private SharedPreferences prefs;
    private Adjustment model;
    private LinearLayout body;
    private ScrollView frame;
    private TextView confirm,result,detail,fromLabel,toLabel,amount,rule;
    private SeekBar slider;
    private Sky sky;
    private boolean old;
    private long a,b,manual,next;
    private String notice;
    private boolean resumeLink,finished;
    private int shown=4;
    private final ArrayList<TextView> sessionRows=new ArrayList<>();
    private java.util.List<History.Span> sessions;
    private static final int IRIS=0xffc8bdff,CARD=0xff1a1d23;
    @Override protected void onCreate(Bundle state){
        super.onCreate(state);
        Watch.enteredSettings();
        prefs=Restore.prefs(this);
        reload();
        old=model.history.entries.isEmpty()&&model.history.legacy>=MINUTE;
        if(!sessions.isEmpty())select(sessions.get(0));
        if(state!=null){
            a=state.getLong("a",a);b=state.getLong("b",b);old=state.getBoolean("old",old);
            manual=Math.min(model.history.legacy/MINUTE,state.getLong("min",0))*MINUTE;
            shown=state.getInt("shown",shown);notice=state.getString("notice");
        }
        finished=state!=null&&state.getBoolean("finished");
        build();
        if(state!=null)frame.post(()->frame.scrollTo(0,state.getInt("scroll")));
    }
    @Override protected void onResume(){
        super.onResume();SleepSync.editing=true;
        if(resumeLink||model.total!=prefs.getLong("used",0)){
            resumeLink=false;reload();
            if(model.history.automatic)notice="手表已自动扣除 "+duration(model.history.refundable());
            if(!old&&!sessions.isEmpty())select(sessions.get(0));
            if(old)manual=Math.min(manual,model.history.legacy/MINUTE*MINUTE);
            build();
        }
    }
    @Override protected void onPause(){
        SleepSync.editing=false;super.onPause();
    }
    @Override protected void onSaveInstanceState(Bundle out){
        super.onSaveInstanceState(out);
        out.putBoolean("finished",finished);
        out.putBoolean("old",old);out.putLong("a",a);out.putLong("b",b);
        out.putLong("min",manual/MINUTE);out.putInt("scroll",frame.getScrollY());
        out.putInt("shown",shown);out.putString("notice",notice);
    }
    private void reload(){
        model=new Adjustment(prefs);
        sessions=model.history.sessions();
    }
    private String day(long millis){
        LocalDate date=Instant.ofEpochMilli(millis).atZone(zone).toLocalDate();
        LocalDate now=LocalDate.now(zone);
        return date.equals(now)?"今天":date.equals(now.minusDays(1))?"昨天":date.getMonthValue()+"月"+date.getDayOfMonth()+"日";
    }
    private String at(long ms){return Logic.localClock(ms,zone);}
    static String duration(long ms){
        long seconds=(ms+999)/1000;
        if(seconds<60)return seconds+" 秒";
        return seconds/60+" 分钟"+(seconds%60==0?"":" "+seconds%60+" 秒");
    }
    private String totalLabel(long ms){
        return ms>0&&ms<MINUTE?duration(ms):Logic.totalMinutes(ms)+" 分钟";
    }
    private TextView button(String title,int color,int fill,Runnable action){
        TextView v=text(this,title,14,color,true);v.setGravity(Gravity.CENTER);press(v,fill,15);
        v.setOnClickListener(t->action.run());v.setMinimumHeight(dp(this,48));
        return v;
    }
    private void gap(LinearLayout row,int width){add(row,new View(this),width,1,0);}
    private LinearLayout card(){
        LinearLayout block=box(this,true);block.setBackground(rect(this,CARD,22));
        int m=dp(this,16);block.setPadding(m,m,m,m);add(body,block,-1,-2,14);return block;
    }
    private void switchTo(boolean legacy){
        if(old==legacy)return;
        old=legacy;notice=null;build();
    }
    private void build(){
        LinearLayout root=box(this,true);
        root.setOnApplyWindowInsetsListener((v,in)->{
            Insets p=in.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
            v.setPadding(p.left,p.top,p.right,p.bottom);return in;
        });
        LinearLayout header=box(this,false);
        header.setPadding(dp(this,8),0,dp(this,18),0);
        FrameLayout back=new FrameLayout(this);
        back.addView(new Glyph(this,9),new FrameLayout.LayoutParams(dp(this,22),dp(this,22),Gravity.CENTER));
        back.setContentDescription("返回");press(back,BG,24);back.setOnClickListener(v->finish());
        add(header,back,48,48,0);add(header,text(this,"睡眠申诉",21,TEXT,true),0,-2,0);
        if(model.history.refundable()>0)add(header,button("撤销上次",IRIS,BG,this::undo),86,48,0);
        add(root,header,-1,56,0);
        frame=new ScrollView(this);frame.setVerticalScrollBarEnabled(false);
        body=box(this,true);int side=Math.max(dp(this,20),(getResources().getDisplayMetrics().widthPixels-dp(this,520))/2);
        body.setPadding(side,0,side,dp(this,24));frame.addView(body);
        root.addView(frame,new LinearLayout.LayoutParams(-1,0,1));
        sessionRows.clear();
        sky=new Sky(this);add(body,sky,-1,109,6);
        if(notice!=null){
            TextView note=text(this,notice,14,LIME,true);note.setGravity(Gravity.CENTER);
            note.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
            add(body,note,-1,-2,12);
        }
        if(finished){
            LinearLayout success=card();
            add(success,text(this,"已更新观看记录",18,TEXT,true),-1,-2,0);
            add(success,text(this,"本轮剩余 "+((Logic.HOUR-model.total%Logic.HOUR+59999)/60000)+" 分钟，连看时间也已重新计算。",14,MUTED,false),-1,-2,9);
            add(success,button("完成",BG,IRIS,this::finish),-1,52,18);
            add(success,button("继续核对其他时段",IRIS,CARD,()->{
                finished=false;notice=null;build();
            }),-1,48,5);
            setContentView(root);appear(body);return;
        }
        String source=SleepSync.source(this);
        boolean connected=SleepSync.valid(source)&&SleepSync.permission(this,SleepSync.READ);
        String info=connected?SleepSync.name(source)+" · "+prefs.getString("sleepState","等待同步"):"连接运动健康，自动扣除重叠时间";
        if(model.history.automatic&&connected)info="上次自动扣除 "+duration(model.history.refundable())+" · 可撤销";
        LinearLayout sync=box(this,false);int pad=dp(this,14);sync.setPadding(pad,pad,pad,pad);
        LinearLayout label=box(this,true);
        add(label,text(this,"手表睡眠",16,TEXT,true),-1,-2,0);
        add(label,text(this,info,13,MUTED,false),-1,-2,4);
        add(sync,label,0,-2,0);add(sync,text(this,connected?"管理  ›":"连接  ›",14,IRIS,true),-2,-2,0);
        press(sync,CARD,18);sync.setOnClickListener(v->{resumeLink=true;startActivity(new Intent(this,WatchLink.class));});
        add(body,sync,-1,-2,12);
        if(model.history.legacy>=MINUTE||old){
            LinearLayout tabs=box(this,false);tabs.setBackground(rect(this,CARD,18));
            int p=dp(this,3);tabs.setPadding(p,p,p,p);
            for(int k=0;k<2;k++){
                boolean legacy=k==1,on=old==legacy;
                TextView tab=button(legacy?"旧版补扣":"按时段申诉",on?TEXT:MUTED,on?0xff373943:CARD,()->switchTo(legacy));
                tab.setSelected(on);add(tabs,tab,0,48,0);
            }
            add(body,tabs,-1,-2,14);
        }
        if(old)manualCard();
        else if(sessions.isEmpty()){
            LinearLayout empty=card();
            add(empty,text(this,"还没有可选的观看时段",17,TEXT,true),-1,-2,0);
            add(empty,text(this,model.history.legacy>=MINUTE?"升级前只保存了累计时长，之前睡着多记的时间可用「旧版补扣」修正。":"之后的观看会按时段保留 7 天。睡着后忘记关掉视频，可以在这里修正。",14,MUTED,false),-1,-2,9);
        }else intervalCard();
        if(old||!sessions.isEmpty()){
            result=text(this,"",17,TEXT,true);
            detail=text(this,"",13,MUTED,false);
            rule=text(this,"",13,IRIS,false);
            add(body,result,-1,-2,21);add(body,detail,-1,-2,6);add(body,rule,-1,-2,6);
            confirm=button("确认扣除",BG,IRIS,this::submit);
            confirm.setTextSize(16);
            add(body,confirm,-1,54,15);
            if(!old)listSessions();
            update();
        }
        setContentView(root);
        appear(body);
    }
    private void manualCard(){
        LinearLayout block=card();
        add(block,text(this,"升级前没有分段记录，请填多记的分钟数。",13,MUTED,false),-1,-2,0);
        LinearLayout adjust=box(this,false);
        TextView down=button("−",TEXT,0xff30333d,()->slider.setProgress(slider.getProgress()-1));
        down.setContentDescription("减少一分钟");down.setTextSize(23);add(adjust,down,48,48,0);
        amount=text(this,"",25,TEXT,true);amount.setGravity(Gravity.CENTER);
        amount.setFontFeatureSettings("tnum");add(adjust,amount,0,-2,0);
        TextView up=button("+",TEXT,0xff30333d,()->slider.setProgress(slider.getProgress()+1));
        up.setContentDescription("增加一分钟");up.setTextSize(23);add(adjust,up,48,48,0);
        add(block,adjust,-1,-2,16);
        slider=new SeekBar(this);slider.setContentDescription("多记的分钟数");
        slider.setMax((int)Math.min(Integer.MAX_VALUE,model.history.legacy/MINUTE));
        slider.setProgress((int)(manual/MINUTE));
        slider.setThumbTintList(android.content.res.ColorStateList.valueOf(IRIS));
        slider.setProgressTintList(android.content.res.ColorStateList.valueOf(IRIS));
        slider.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener(){
            public void onProgressChanged(SeekBar bar,int n,boolean user){manual=n*MINUTE;update();}
            public void onStartTrackingTouch(SeekBar bar){}
            public void onStopTrackingTouch(SeekBar bar){}
        });
        add(block,slider,-1,48,1);
        LinearLayout presets=box(this,false);
        for(int m:new int[]{15,30,60,120}){
            if(m>slider.getMax())break;
            if(presets.getChildCount()>0)gap(presets,7);
            add(presets,button(m+" 分",IRIS,0xff292934,()->slider.setProgress(m)),0,48,0);
        }
        if(presets.getChildCount()>0)add(block,presets,-1,-2,0);
        add(block,text(this,"旧版剩余可扣 "+slider.getMax()+" 分钟",12,MUTED,false),-1,-2,12);
    }
    private void intervalCard(){
        LinearLayout block=card();
        add(block,text(this,"选出睡着的时间",16,TEXT,true),-1,-2,0);
        LinearLayout pair=box(this,false);
        fromLabel=button("",IRIS,0xff2b2b39,()->pick(true));
        toLabel=button("",IRIS,0xff2b2b39,()->pick(false));
        add(pair,fromLabel,0,72,0);gap(pair,10);add(pair,toLabel,0,72,0);add(block,pair,-1,-2,13);
        add(block,text(this,"只扣选中时段里记过的时间，自动跳过空档。",13,MUTED,false),-1,-2,12);
    }
    private void select(History.Span s){
        a=s.from/MINUTE*MINUTE;b=((s.to+MINUTE-1)/MINUTE)*MINUTE;
    }
    private void listSessions(){
        add(body,text(this,"最近 7 天",17,TEXT,true),-1,-2,24);
        add(body,text(this,"点选一段记录，再调整入睡和醒来时间。",13,MUTED,false),-1,-2,5);
        for(int i=0;i<Math.min(shown,sessions.size());i++){
            History.Span s=sessions.get(i);
            long stop=((s.to+MINUTE-1)/MINUTE)*MINUTE;
            String range=day(s.from)+"  "+at(s.from)+" – "+(day(stop).equals(day(s.from))?"":day(stop)+" ")+at(stop);
            TextView item=button(range+"\n"+duration(model.history.overlap(s.from,s.to)),TEXT,CARD,()->{
                select(s);update();frame.smoothScrollTo(0,0);
            });
            item.setGravity(Gravity.START|Gravity.CENTER_VERTICAL);
            int p=dp(this,14);item.setPadding(p,p,p,p);
            sessionRows.add(item);add(body,item,-1,-2,9);
        }
        if(shown<sessions.size())add(body,button("更多记录",IRIS,BG,()->{
            int y=frame.getScrollY();shown+=10;build();frame.post(()->frame.scrollTo(0,y));
        }),-1,50,6);
    }
    private void update(){
        if(old)amount.setText(manual/MINUTE+" 分钟");
        else{
            fromLabel.setText("入睡 · "+day(a)+"\n"+at(a));
            toLabel.setText("醒来 · "+day(b)+"\n"+at(b));
            for(int i=0;i<sessionRows.size();i++){
                History.Span s=sessions.get(i);
                TextView row=sessionRows.get(i);
                boolean match=s.inside(a,b)>0;
                row.setSelected(match);row.setTextColor(match?IRIS:TEXT);
                press(row,match?0xff292839:CARD,16);
            }
        }
        next=old?manual:model.history.overlap(a,b);
        boolean valid=next>0&&next<=model.total;
        result.setText(valid?"将扣除 "+duration(next):old?"请选择多记的分钟数":a==b&&notice!=null?"请选择要修正的时段":a>=b?"醒来时间要晚于入睡时间":"选中时段没有观看记录");
        result.setTextColor(valid?TEXT:old?MUTED:WARM);
        detail.setText("累计 "+totalLabel(model.total)+"   →   "+totalLabel(model.total-next));
        if(valid){
            History trial=History.read(model.history.write(),model.total,0,0);
            trial.correct(a,b,old?manual:0,model.stamp,model.start);
            boolean red=trial.streak(System.currentTimeMillis()).length()>=Logic.LIMIT;
            boolean prior=model.history.streak(System.currentTimeMillis()).length()>=Logic.LIMIT;
            rule.setText(red?"修正后连看仍满 30 分钟，红屏规则保留":prior?"修正后将解除本次红屏":"同步修正本轮和连看时间，可撤销上一次");
        }else rule.setText("确认前不会更改记录");
        confirm.setText(valid?"确认扣除 "+duration(next):"确认扣除");
        confirm.setEnabled(valid);confirm.setAlpha(valid?1:.38f);
    }
    private void submit(){
        if(!confirm.isEnabled())return;
        if(old&&(next>=120*MINUTE||next+MINUTE>model.history.legacy)){
            Dialog dialog=new Dialog(this);
            LinearLayout prompt=sheet(this,dialog,next+MINUTE>model.history.legacy?"扣完旧版分钟数？":"确认这笔旧版补扣？");
            add(prompt,text(this,"旧版没有分段明细。这次会扣除 "+duration(next)+"，累计将从 "+totalLabel(model.total)+" 变成 "+totalLabel(model.total-next)+"。",15,TEXT,false),-1,-2,12);
            add(prompt,button("扣除 "+duration(next),BG,IRIS,()->{dialog.dismiss();applyEdit();}),-1,52,21);
            openSheet(dialog,prompt);return;
        }
        applyEdit();
    }
    private void applyEdit(){
        boolean ok=model.apply(prefs,a,b,old?manual:0,false,next);
        finishEdit(ok?"已扣除 "+duration(next):"记录有变化，请重新核对");
    }
    private void undo(){
        long restore=model.history.refundable();
        if(restore<=0)return;
        Dialog dialog=new Dialog(this);
        LinearLayout prompt=sheet(this,dialog,"撤销上次修正？");
        String why=model.history.automatic?"这段时间之后不会再自动扣除。":"期间新看的时间会保留。";
        add(prompt,text(this,"恢复 "+duration(restore)+"，累计将回到 "+Logic.totalMinutes(model.total+restore)+" 分钟。"+why,15,TEXT,false),-1,-2,12);
        add(prompt,button("恢复记录",BG,IRIS,()->{
            dialog.dismiss();
            boolean ok=model.apply(prefs,0,0,0,true,restore);
            finishEdit(ok?"已恢复 "+duration(restore):"记录有变化，请重新核对");
        }),-1,52,21);
        openSheet(dialog,prompt);
    }
    private void finishEdit(String message){
        reload();notice=message;manual=0;
        old=model.history.legacy>=MINUTE&&(old||sessions.isEmpty());
        a=b=0;
        if(!sessions.isEmpty())select(sessions.get(0));
        finished=message.startsWith("已");
        build();
    }
    private NumberPicker wheel(LinearLayout row,int n,String[] names){
        NumberPicker wheel=new NumberPicker(this);
        wheel.setMinValue(0);wheel.setMaxValue(names.length-1);wheel.setDisplayedValues(names);wheel.setValue(n);
        wheel.setDescendantFocusability(ViewGroup.FOCUS_BLOCK_DESCENDANTS);
        wheel.setWrapSelectorWheel(false);
        add(row,wheel,0,154,0);return wheel;
    }
    private void pick(boolean start){
        ZonedDateTime time=Instant.ofEpochMilli(start?a:b).atZone(zone);
        LocalDate today=LocalDate.now(zone);
        String[] days=new String[8],hours=new String[12],minutes=new String[60];
        for(int i=0;i<days.length;i++)days[i]=day(today.minusDays(i).atStartOfDay(zone).toInstant().toEpochMilli());
        for(int i=0;i<12;i++)hours[i]=Integer.toString(i+1);
        for(int i=0;i<60;i++)minutes[i]=String.format(Locale.ROOT,"%02d",i);
        Dialog dialog=new Dialog(this);
        LinearLayout content=sheet(this,dialog,start?"入睡时间":"醒来时间");
        LinearLayout row=box(this,false);
        int dayIndex=(int)Math.max(0,Math.min(7,today.toEpochDay()-time.toLocalDate().toEpochDay()));
        NumberPicker date=wheel(row,dayIndex,days);
        ((LinearLayout.LayoutParams)date.getLayoutParams()).weight=1.65f;
        NumberPicker half=wheel(row,time.getHour()/12,new String[]{"上午","下午"});
        NumberPicker hour=wheel(row,(time.getHour()+11)%12,hours);
        NumberPicker minute=wheel(row,time.getMinute(),minutes);
        minute.setWrapSelectorWheel(true);hour.setWrapSelectorWheel(true);
        add(content,row,-1,-2,0);
        TextView apply=button("确定",BG,IRIS,()->{
            long value=today.minusDays(date.getValue()).atTime((hour.getValue()+1)%12+half.getValue()*12,minute.getValue())
                .atZone(zone).toInstant().toEpochMilli();
            if(start)a=value;else b=value;
            update();dialog.dismiss();
        });
        add(content,apply,-1,52,10);openSheet(dialog,content);
    }
    private final class Sky extends View {
        final Paint p=new Paint(Paint.ANTI_ALIAS_FLAG);
        Sky(Context c){super(c);setContentDescription("累计观看 "+Logic.totalMinutes(model.total)+" 分钟");}
        @Override protected void onDraw(Canvas c){
            float u=getResources().getDisplayMetrics().density,w=getWidth()/u,h=getHeight()/u;
            c.scale(u,u);
            p.setShader(new LinearGradient(0,0,w,h,0xff26243c,0xff171b32,Shader.TileMode.CLAMP));
            c.drawRoundRect(0,0,w,h,21,21,p);p.setShader(null);
            float x=w-64,y=51;
            p.setShader(new RadialGradient(x,y,51,0x555c66ff,0x005c66ff,Shader.TileMode.CLAMP));
            c.drawCircle(x,y,51,p);p.setShader(null);
            for(int i=1;i<=20;i++){
                float xx=w-12-(i*47%125),yy=11+(i*23%86);
                if(Math.hypot(xx-x,yy-y)<28)continue;
                p.setColor(i%3==0?0xffc8baff:0x88a7b7ed);c.drawCircle(xx,yy,i%4==0?1.35f:.72f,p);
            }
            Path moon=new Path();moon.addCircle(x,y,25,Path.Direction.CW);
            Path cut=new Path();cut.addCircle(x+11,y-9,23,Path.Direction.CW);
            moon.op(cut,Path.Op.DIFFERENCE);p.setColor(0xffe0d5ff);c.drawPath(moon,p);
            p.setColor(0xffffe5ae);c.drawRoundRect(x+10,y-6,x+12,y+6,1,1,p);
            c.drawRoundRect(x+5,y-1,x+17,y+1,1,1,p);
            p.setTextSize(13);p.setColor(0xffcbc3e7);c.drawText("累计观看",20,34,p);
            p.setTextSize(34);p.setColor(TEXT);
            boolean shortTime=model.total>0&&model.total<MINUTE;
            String n=String.valueOf(shortTime?(model.total+999)/1000:Logic.totalMinutes(model.total));
            c.drawText(n,19,78,p);
            float unit=27+p.measureText(n);p.setTextSize(14);p.setColor(0xffcbc3e7);c.drawText(shortTime?"秒":"分钟",unit,77,p);
        }
    }
}
