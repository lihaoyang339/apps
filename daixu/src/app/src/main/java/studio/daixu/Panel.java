package studio.daixu;

import android.content.*;
import android.graphics.*;
import android.view.*;
import static studio.daixu.Style.*;
import static android.view.WindowManager.LayoutParams.*;

final class Panel {
    final Context c;
    final WindowManager wm;
    private Bar bar;
    String warning,compact;
    private android.widget.TextView clock;
    private int clockX,clockY;
    private int width,height,offset;
    private boolean composite,border,red;
    private View center;
    private static final int RED_WASH=0x87f40818;
    private android.app.Dialog glass;
    private final Strip[] strips=new Strip[3];
    Panel(Context ctx) {
        c=ctx.createDisplayContext(ctx.getSystemService(android.hardware.display.DisplayManager.class)
            .getDisplay(Display.DEFAULT_DISPLAY)).createWindowContext(TYPE_APPLICATION_OVERLAY,null);
        wm=c.getSystemService(WindowManager.class);
    }
    private void remove(View v){
        if(v!=null)try{wm.removeViewImmediate(v);}catch(RuntimeException ignored){}
    }
    void close(){
        remove(clock);clock=null;
        remove(center);center=null;
        for(int i=0;i<strips.length;i++){
            remove(strips[i]);
            strips[i]=null;
        }
        if(glass!=null){
            try{glass.dismiss();}catch(RuntimeException ignored){}
            glass=null;
        }else remove(bar);
        bar=null;
    }
    private WindowManager.LayoutParams params(String name,int x,int y,int w,int h){
        WindowManager.LayoutParams p=new WindowManager.LayoutParams(w,h,TYPE_APPLICATION_OVERLAY,
            FLAG_NOT_FOCUSABLE|FLAG_NOT_TOUCHABLE|FLAG_LAYOUT_IN_SCREEN|FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT);
        p.layoutInDisplayCutoutMode=LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS;
        p.setFitInsetsTypes(0);
        p.gravity=Gravity.TOP|Gravity.LEFT;
        p.x=x;p.y=y;p.dimAmount=0;
        p.alpha=Math.min(.78f,c.getSystemService(android.hardware.input.InputManager.class).getMaximumObscuringOpacityForTouch());
        p.setTitle(name);
        return p;
    }
    private void mount(WindowManager.LayoutParams p,boolean assist){
        if(!assist){wm.addView(bar,p);return;}
        // Restrict compositing to the top strip. FLAG_BLUR_BEHIND adds a touch-blocking dim layer on Xiaomi.
        glass=new android.app.Dialog(c,R.style.Glass);
        glass.setCancelable(false);
        Window win=glass.getWindow();
        win.setType(TYPE_APPLICATION_OVERLAY);
        win.setDecorFitsSystemWindows(false);
        win.setContentView(bar);
        win.setAttributes(p);
        win.setFlags(FLAG_NOT_FOCUSABLE|FLAG_NOT_TOUCHABLE,
            FLAG_NOT_FOCUSABLE|FLAG_NOT_TOUCHABLE|FLAG_BLUR_BEHIND|FLAG_DIM_BEHIND);
        win.setBackgroundBlurRadius(1);
        glass.show();
    }
    private void strip(int index,String label,int x,int y,int w,int h){
        if(h<=0||w<=0)return;
        Strip piece=new Strip(c,bar,x,y);
        strips[index]=piece;
        if(red)piece.setBackgroundColor(RED_WASH);
        wm.addView(piece,params("DaixuEdge "+label,x,y,w,h));
    }
    private void countdown(WindowMetrics metrics){
        if(bar!=null)close();
        Rect bounds=metrics.getBounds();
        WindowInsets insets=metrics.getWindowInsets();
        Insets safe=insets.getInsetsIgnoringVisibility(WindowInsets.Type.statusBars()|WindowInsets.Type.displayCutout());
        // Tall camera insets leave a narrow strip below the status icons.
        int y=safe.top>=dp(c,44)?safe.top-dp(c,12):safe.top+dp(c,1);
        int radius=radius(insets,RoundedCorner.POSITION_TOP_RIGHT);
        int margin=Math.max(safe.right+dp(c,11),Math.round(Logic.inset(radius,y))+dp(c,5));
        int w=dp(c,81),h=dp(c,18),x=Math.max(0,bounds.width()-margin-w);
        try{
            if(clock==null){
                clock=Style.text(c,compact,12,0xffffd2cd,true);
                clock.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
                clock.setSingleLine();clock.setGravity(Gravity.CENTER);
                clock.setTextSize(android.util.TypedValue.COMPLEX_UNIT_DIP,12);
                clock.setFontFeatureSettings("tnum");
                android.graphics.drawable.GradientDrawable bg=rect(c,0xff280f15,11);
                bg.setStroke(Math.max(1,dp(c,.8f)),0xffec766f);clock.setBackground(bg);
                wm.addView(clock,params("DaixuRecovery",x,y,w,h));
            }else{
                if(!compact.contentEquals(clock.getText()))clock.setText(compact);
                if(clockX!=x||clockY!=y)wm.updateViewLayout(clock,params("DaixuRecovery",x,y,w,h));
            }
            clockX=x;clockY=y;
        }catch(RuntimeException e){close();}
    }
    void update(boolean lines,boolean assist,long used,int seconds,int skin,int size,long began,boolean frame,boolean tint){
        if(!lines&&!assist&&!tint){
            if(compact!=null)countdown(wm.getMaximumWindowMetrics());else close();
            return;
        }
        WindowMetrics metrics=wm.getMaximumWindowMetrics();
        Rect screen=metrics.getBounds();
        WindowInsets insets=metrics.getWindowInsets();
        int top=screen.width()>screen.height()?0:insets.getInsetsIgnoringVisibility(
            WindowInsets.Type.statusBars()|WindowInsets.Type.displayCutout()).top;
        if(bar==null||tint!=red||frame!=border||assist!=composite||width!=screen.width()||height!=screen.height()||top!=offset){
            close();
            width=screen.width();height=screen.height();offset=top;
            bar=new Bar(c);
            int l=bar.l=radius(insets,RoundedCorner.POSITION_TOP_LEFT);
            int r=bar.r=radius(insets,RoundedCorner.POSITION_TOP_RIGHT);
            bar.offset=top;bar.fullHeight=height;bar.fullWidth=width;
            bar.bl=radius(insets,RoundedCorner.POSITION_BOTTOM_LEFT);
            bar.br=radius(insets,RoundedCorner.POSITION_BOTTOM_RIGHT);
            border=bar.frame=frame;
            red=tint;
            if(red)bar.setBackgroundColor(RED_WASH);
            composite=assist;
            int band=dp(c,36);
            int head=frame?Math.max(Math.max(l,r),Math.max(dp(c,64),offset+dp(c,46))):dp(c,64);
            int foot=Math.max(band,Math.max(bar.bl,bar.br));
            try{
                mount(params((frame?"DaixuChannels ":"DaixuTime ")+l+"x"+r,0,frame?0:offset,width,head),assist);
                if(frame){
                    // Each point has at most one non-touchable window, including the red center.
                    strip(0,"left",0,head,band,height-head-foot);
                    strip(1,"right",width-band,head,band,height-head-foot);
                    strip(2,"bottom",0,height-foot,width,foot);
                    if(red&&width>2*band&&height>head+foot){
                        center=new View(c);
                        center.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
                        center.setBackgroundColor(0xfff40818);
                        WindowManager.LayoutParams p=params("DaixuRed",band,head,width-2*band,height-head-foot);
                        p.alpha*=Color.alpha(RED_WASH)/255f;
                        wm.addView(center,p);
                        if(android.animation.ValueAnimator.areAnimatorsEnabled()){
                            fade(bar);fade(center);
                            for(Strip s:strips)if(s!=null)fade(s);
                        }
                    }
                }
            }catch(RuntimeException e){
                android.util.Log.w("Daixu","Cannot mount timer",e);
                close();return;
            }
        }
        if(!java.util.Objects.equals(warning,bar.ribbon.warning)){
            bar.ribbon.warning=warning;
            bar.dirty=true;bar.invalidate();
        }
        float old=bar.left;
        int weight=Ribbon.size(size);
        boolean redraw=bar.size!=weight||bar.visible!=lines;
        bar.set(lines,used,seconds,Ribbon.skin(skin),weight,began);
        if(frame&&(redraw||bar.left!=old))for(Strip s:strips)if(s!=null)s.invalidate();
    }
    private static void fade(View view){
        view.setAlpha(.12f);
        view.animate().alpha(1).setDuration(420).setInterpolator(new android.view.animation.DecelerateInterpolator()).start();
    }
    static final class Strip extends View {
        final int x,y;
        final Bar bar;
        Strip(Context c,Bar b,int x,int y){
            super(c);bar=b;this.x=x;this.y=y;
            setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        }
        @Override protected void onDraw(Canvas canvas){
            if(!bar.visible)return;
            canvas.save();canvas.translate(-x,-y);bar.drawFrame(canvas);canvas.restore();
        }
    }
    private int radius(WindowInsets w,int position){
        RoundedCorner corner=w.getRoundedCorner(position);
        if(corner!=null && corner.getRadius()>0) return corner.getRadius();
        if("M154FF".equals(android.os.Build.MODEL))
            return Math.round(Math.min(width,height)*172f/1208f);
        return 0;
    }
    static final class Bar extends View {
        final Ribbon ribbon;
        int l,r,bl,br,offset,skin,size,usedMinutes,fullWidth,fullHeight;
        boolean frame;
        final ChannelFrame edge=new ChannelFrame();
        final float d;
        float left=1,late=-1;
        boolean visible,dirty=true;
        final RenderNode rails=new RenderNode("Daixu rails");
        final Logic.Sway sway=new Logic.Sway();
        final Runnable wake=this::invalidate;
        long lastStart;
        String stamp;
        java.time.ZoneId zone;
        Bar(Context c){
            super(c);ribbon=new Ribbon(c);
            d=getResources().getDisplayMetrics().density;
            setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        }
        void set(boolean lines,long ms,int sec,int style,int weight,long began){
            float next=Logic.hourLeft(frame?ms/500*500:ms), evening=Logic.nightLeft(sec);
            java.time.ZoneId tz=java.time.ZoneId.systemDefault();
            boolean changed=lastStart!=began||!tz.equals(zone)||(began<0&&late!=evening);
            int minutes=Logic.totalMinutes(began==-1?Restore.prefs(getContext()).getLong("used",0):ms);
            if(minutes==usedMinutes&&next==left&&evening==late&&lines==visible&&style==skin&&size==weight&&!changed)return;
            if(changed){
                lastStart=began;zone=tz;
                stamp=began==History.UNKNOWN_START?"本轮":began<0?Logic.clock(frame?15:21,10):began==0?null:Logic.localClock(began,zone);
            }
            usedMinutes=minutes;
            visible=lines;skin=style;size=weight;
            left=next;late=evening;dirty=true;invalidate();
        }
        private void drawFrame(Canvas canvas){
            edge.draw(canvas,fullWidth,fullHeight,d,size,l,r,br,bl,left);
        }
        private void drawRails(Canvas canvas){
            if(frame){
                ribbon.frameHeader(canvas,getWidth(),d,skin,size,l,r,offset,late,stamp,usedMinutes);
                drawFrame(canvas);
            }else ribbon.rails(canvas,getWidth(),0,d,skin,size,left,l,r,offset,sway.phase,late,stamp,usedMinutes);
        }
        @Override protected void onDraw(Canvas canvas){
            removeCallbacks(wake);
            if(!visible){
                if(ribbon.warning!=null&&frame)ribbon.recovery(canvas,getWidth(),d,r,offset);
                return;
            }
            boolean enabled=android.animation.ValueAnimator.areAnimatorsEnabled()&&isShown();
            long delay=sway.sample(android.os.SystemClock.uptimeMillis(),enabled);
            if(canvas.isHardwareAccelerated()){
                // Only the chain needs smooth animation between progress samples.
                if(dirty||!rails.hasDisplayList()||rails.getWidth()!=getWidth()||rails.getHeight()!=getHeight()){
                    rails.setPosition(0,0,getWidth(),getHeight());
                    Canvas layer=rails.beginRecording();
                    try{drawRails(layer);}
                    finally{rails.endRecording();}
                    dirty=false;
                }
                canvas.drawRenderNode(rails);
            }else drawRails(canvas);
            ribbon.swing(canvas,sway.phase,sway.angle);
            if(delay>0&&getWindowVisibility()==VISIBLE)postDelayed(wake,delay);
        }
        @Override protected void onDetachedFromWindow(){
            removeCallbacks(wake);super.onDetachedFromWindow();
        }
    }
}
