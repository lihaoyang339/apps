package studio.daixu;

import android.app.Activity;
import android.content.*;
import android.content.res.ColorStateList;
import android.graphics.*;
import android.graphics.drawable.*;
import android.os.*;
import android.view.*;
import android.widget.*;
import static studio.daixu.Style.*;

public final class Skins extends Activity {
    private SharedPreferences pref;
    private int style,size,minutes;
    private long current;
    private final Sample[] cards=new Sample[Ribbon.NAMES.length];
    private final TextView[] sizes=new TextView[Ribbon.SIZES.length];
    private Sample preview;
    private SeekBar slider;
    private ScrollView gallery;
    static final class Sample extends View {
        private final Ribbon renderer;
        private final Logic.Sway sway=new Logic.Sway();
        private final Runnable wake=this::invalidate;
        private final Paint p=new Paint(Paint.ANTI_ALIAS_FLAG);
        private int skin,weight,previewMinutes;
        private float portion;
        private boolean card,detail;
        private String previewTime;
        private Shader glow;
        Sample(Context c){super(c);renderer=new Ribbon(c);}
        void show(int id,int s,float fraction){
            skin=id;weight=s;portion=fraction;invalidate();
        }
        @Override protected void onDetachedFromWindow(){
            removeCallbacks(wake);super.onDetachedFromWindow();
        }
        @Override protected void onSizeChanged(int w,int h,int oldW,int oldH){
            if(card&&w>0&&h>0){
                float d=getResources().getDisplayMetrics().density;
                glow=new RadialGradient(w*.5f,h*.5f-17*d,h*.62f,
                    (Ribbon.TINTS[skin]&0xffffff)|0x3a000000,Color.TRANSPARENT,Shader.TileMode.CLAMP);
            }
        }
        @Override protected void onDraw(Canvas canvas){
            float u=getResources().getDisplayMetrics().density;
            removeCallbacks(wake);
            boolean moving=android.animation.ValueAnimator.areAnimatorsEnabled()&&isShown();
            long delay=sway.sample(SystemClock.uptimeMillis(),moving);
            if(delay>0&&getWindowVisibility()==VISIBLE)postDelayed(wake,delay);
            float phase=sway.phase;
            float w=getWidth(),h=getHeight();
            if(detail){
                renderer.overlay(canvas,w,2*u,u,skin,weight,portion,0,0,0,phase,-1,previewTime,previewMinutes,sway.angle);
            }else if(card){
                int accent=Ribbon.TINTS[skin];
                p.setStyle(Paint.Style.FILL);p.setColor(Color.WHITE);p.setShader(glow);
                canvas.drawRoundRect(0,0,w,h,17*u,17*u,p);p.setShader(null);
                renderer.swatch(canvas,w,h-32*u,u,skin,weight,.5f,phase,sway.angle,true);
                p.setTextSize(14.5f*u);p.setColor(TEXT);p.setTypeface(Typeface.create("sans-serif-medium",0));
                canvas.drawText(Ribbon.NAMES[skin],13*u,h-14*u,p);
                float x=w-21*u,y=h-19*u;
                p.setStrokeWidth(1.3f*u);p.setColor(isSelected()?accent:0xff53585b);
                p.setStyle(isSelected()?Paint.Style.FILL:Paint.Style.STROKE);
                canvas.drawCircle(x,y,8*u,p);
                if(isSelected()){
                    p.setStrokeCap(Paint.Cap.ROUND);p.setStrokeWidth(1.9f*u);p.setColor(BG);
                    canvas.drawLine(x-3.5f*u,y,x-.8f*u,y+2.5f*u,p);
                    canvas.drawLine(x-.8f*u,y+2.5f*u,x+3.6f*u,y-2.7f*u,p);
                    p.setStrokeCap(Paint.Cap.BUTT);
                    p.setColor(accent);p.setStyle(Paint.Style.STROKE);p.setStrokeWidth(1.55f*u);
                    canvas.drawRoundRect(u,u,w-u,h-u,16*u,16*u,p);
                }
            }else renderer.swatch(canvas,w,h,u,skin,weight,portion,phase,sway.angle,false);
        }
    }
    @Override protected void onCreate(Bundle state){
        super.onCreate(state);
        pref=Restore.prefs(this);
        style=Ribbon.skin(pref.getInt("artwork",Ribbon.VINYL));
        size=Ribbon.size(pref.getInt("weight",1));
        current=Watch.alive?Watch.total:pref.getLong("used",0);
        minutes=state==null?60-Logic.roundMinutes(current):state.getInt("minutes",37);
        android.content.res.Configuration config=getResources().getConfiguration();
        boolean wide=config.screenWidthDp>=690&&config.screenWidthDp>config.screenHeightDp;
        LinearLayout base=box(this,true);
        base.setBackgroundColor(BG);
        base.setOnApplyWindowInsetsListener((v,w)->{
            Insets a=w.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
            int margin=dp(this,20);
            v.setPadding(a.left+margin,a.top,a.right+margin,a.bottom);return w;
        });
        setContentView(base);
        LinearLayout header=box(this,false);
        add(header,text(this,"时间条皮肤",23,TEXT,true),0,-2,0);
        TextView done=text(this,"完成",15,LIME,true);
        done.setGravity(Gravity.CENTER);press(done,SURFACE,23);done.setOnClickListener(v->finish());
        add(header,done,72,48,0);add(base,header,-1,wide?50:61,2);
        LinearLayout panel=box(this,!wide);
        panel.setGravity(Gravity.TOP);
        base.addView(panel,new LinearLayout.LayoutParams(-1,0,1));
        LinearLayout controls=box(this,true);
        FrameLayout grid=new FrameLayout(this);
        gallery=new ScrollView(this);gallery.setVerticalScrollBarEnabled(false);
        gallery.addView(grid);
        if(wide){
            ScrollView side=new ScrollView(this);side.setVerticalScrollBarEnabled(false);side.addView(controls);
            add(panel,side,0,-1,0);add(panel,new View(this),22,1,0);add(panel,gallery,0,-1,0);
        }else{
            add(panel,controls,-1,-2,0);
            panel.addView(gallery,new LinearLayout.LayoutParams(-1,0,1));
        }
        LinearLayout weight=box(this,false);
        add(weight,text(this,"粗细",15,TEXT,true),-2,-2,0);add(weight,new View(this),20,1,0);
        LinearLayout options=box(this,false);
        int inset=dp(this,3);options.setPadding(inset,inset,inset,inset);
        options.setBackground(rect(this,0xff191d1f,16));
        for(int i=0;i<sizes.length;i++){
            final int index=i;
            TextView item=text(this,Ribbon.SIZES[i],14,TEXT,true);
            item.setGravity(Gravity.CENTER);item.setOnClickListener(v->{if(size!=index){size=index;save();pop(v);}});
            sizes[i]=item;add(options,item,0,46,0);
        }
        add(weight,options,0,-2,0);add(controls,weight,-1,-2,wide?10:8);
        preview=new Sample(this);preview.detail=true;
        long start=pref.getLong("roundStart",0);
        preview.previewTime=start>0?Logic.localClock(start,java.time.ZoneId.systemDefault()):Logic.clock(15,15);
        add(controls,preview,-1,58,17);
        LinearLayout row=box(this,false);
        add(row,text(this,"拖动预览",13,MUTED,false),-2,-2,0);add(row,new View(this),10,1,0);
        slider=new SeekBar(this);slider.setMax(60);slider.setProgress(minutes);
        slider.setContentDescription("模拟本轮剩余分钟数");
        slider.setPadding(dp(this,10),0,dp(this,10),0);
        slider.setProgressBackgroundTintList(ColorStateList.valueOf(0xff3e4346));
        slider.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener(){
            public void onProgressChanged(SeekBar bar,int value,boolean user){minutes=value;showPreview();}
            public void onStartTrackingTouch(SeekBar bar){}
            public void onStopTrackingTouch(SeekBar bar){}
        });
        add(row,slider,0,48,0);add(controls,row,-1,-2,0);
        int y=dp(this,7),height=dp(this,wide?117:126),gutter=dp(this,10);
        for(int i=0;i<Ribbon.ORDER.length;i++){
            final int id=Ribbon.ORDER[i];
            Sample tile=new Sample(this);
            tile.card=true;tile.show(id,size,.5f);tile.setFocusable(true);
            tile.setContentDescription(Ribbon.NAMES[id]);
            tile.setOnClickListener(v->{if(style!=id){style=id;save();pop(v);}});
            press(tile,0xff191c20,17);
            cards[id]=tile;
            FrameLayout.LayoutParams lp=new FrameLayout.LayoutParams(1,height);
            lp.topMargin=y+(i/2)*(height+gutter);grid.addView(tile,lp);
        }
        grid.setPadding(0,0,0,dp(this,14));
        grid.addOnLayoutChangeListener((view,left,top,right,bottom,ol,ot,or,ob)->{
            int width=(right-left-gutter)/2;
            if(width<=0||cards[0].getLayoutParams().width==width)return;
            for(int i=0;i<Ribbon.ORDER.length;i++){
                Sample tile=cards[Ribbon.ORDER[i]];
                FrameLayout.LayoutParams lp=(FrameLayout.LayoutParams)tile.getLayoutParams();
                lp.width=width;lp.leftMargin=i%2==0?0:width+gutter;tile.setLayoutParams(lp);
            }
        });
        selection();
        appear(panel);
        gallery.post(()->{
            int available=gallery.getHeight();
            if(!wide&&available>0){
                int fit=Math.min(height,(available-y-dp(this,12)-4*gutter)/5);
                if(fit>=dp(this,102)){
                    for(int i=0;i<Ribbon.ORDER.length;i++){
                        Sample tile=cards[Ribbon.ORDER[i]];
                        FrameLayout.LayoutParams lp=(FrameLayout.LayoutParams)tile.getLayoutParams();
                        lp.height=fit;lp.topMargin=y+(i/2)*(fit+gutter);tile.setLayoutParams(lp);
                    }
                }
            }
            gallery.post(()->{
                FrameLayout.LayoutParams lp=(FrameLayout.LayoutParams)cards[style].getLayoutParams();
                int target=state!=null?state.getInt("scroll",0):
                    (lp.topMargin+lp.height<=available?0:Math.max(0,lp.topMargin-y));
                gallery.scrollTo(0,target);
            });
        });
    }
    private void save(){
        pref.edit().putInt("artwork",style).putInt("weight",size).apply();selection();
    }
    private void selection(){
        int tint=Ribbon.TINTS[style];
        slider.setProgressTintList(ColorStateList.valueOf(tint));
        slider.setThumbTintList(ColorStateList.valueOf(tint));
        for(int i=0;i<sizes.length;i++){
            TextView item=sizes[i];item.setTextColor(i==size?TEXT:MUTED);item.setSelected(i==size);
            press(item,i==size?0xff363c3f:Color.TRANSPARENT,13);
        }
        for(int i=0;i<cards.length;i++){
            cards[i].setSelected(style==i);cards[i].setStateDescription(style==i?"已选中":"未选中");
            cards[i].show(i,size,.5f);
        }
        showPreview();
    }
    private void showPreview(){
        preview.previewMinutes=Logic.totalMinutes(Logic.previewElapsed(current,60-minutes));
        preview.show(style,size,minutes/60f);
        preview.setContentDescription(Ribbon.NAMES[style]+"，"+preview.previewTime+" 开始，"+Logic.minuteLabel(preview.previewMinutes));
    }
    @Override protected void onSaveInstanceState(Bundle b){
        b.putInt("minutes",minutes);b.putInt("scroll",gallery.getScrollY());super.onSaveInstanceState(b);
    }
}
