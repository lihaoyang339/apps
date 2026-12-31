package studio.daixu;

import android.content.Context;
import android.app.Dialog;
import android.animation.ValueAnimator;
import android.view.animation.DecelerateInterpolator;
import android.content.res.ColorStateList;
import android.graphics.*;
import android.graphics.drawable.*;
import android.view.*;
import android.widget.*;

final class Style {
    static final int BG=0xff0d0f10, SURFACE=0xff191c1e, TEXT=0xfff5f6f2, MUTED=0xffa1a7ab,
        RULE=0xff292d2f, LIME=0xffc2f764, WARM=0xffffc47a;
    static int dp(Context c,float n){return Math.round(c.getResources().getDisplayMetrics().density*n);}
    static GradientDrawable rect(Context c,int color,int r){
        GradientDrawable d=new GradientDrawable();d.setColor(color);d.setCornerRadius(dp(c,r));return d;
    }
    static void press(View v,int color,int radius){
        Context c=v.getContext();v.setBackground(new RippleDrawable(ColorStateList.valueOf(0x306e7677),
            rect(c,color,radius),rect(c,Color.WHITE,radius)));v.setFocusable(true);
    }
    static TextView text(Context c,String t,float size,int color,boolean bold){
        TextView v=new TextView(c);v.setText(t);v.setTextSize(size);v.setTextColor(color);v.setIncludeFontPadding(false);
        v.setLineSpacing(dp(c,2),1);if(bold)v.setTypeface(Typeface.create("sans-serif-medium",Typeface.NORMAL));
        return v;
    }
    static LinearLayout box(Context c,boolean vertical){
        LinearLayout b=new LinearLayout(c);b.setOrientation(vertical?LinearLayout.VERTICAL:LinearLayout.HORIZONTAL);
        b.setGravity(Gravity.CENTER_VERTICAL);return b;
    }
    static void add(LinearLayout dst,View v,int width,int height,int top){
        Context c=dst.getContext();LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(
            width<=0?width:dp(c,width),height<=0?height:dp(c,height));
        p.topMargin=dp(c,top);if(width==0)p.weight=1;dst.addView(v,p);
    }
    static void appear(View v){
        if(!ValueAnimator.areAnimatorsEnabled())return;
        v.animate().cancel();
        v.setAlpha(.45f);v.setTranslationY(dp(v.getContext(),7));
        v.animate().translationY(0).alpha(1).setDuration(190).setInterpolator(new DecelerateInterpolator()).start();
    }
    static void pop(View v){
        if(!ValueAnimator.areAnimatorsEnabled())return;
        v.animate().cancel();v.setScaleX(.94f);v.setScaleY(.94f);
        v.animate().scaleX(1).scaleY(1).setDuration(190).setInterpolator(new DecelerateInterpolator()).start();
    }
    static LinearLayout sheet(Context c,Dialog dialog,String title){
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
        LinearLayout body=box(c,true);
        int p=dp(c,20);body.setPadding(p,dp(c,10),p,p);
        body.setBackground(rect(c,0xff1a1d21,26));
        LinearLayout heading=box(c,false);
        add(heading,text(c,title,19,TEXT,true),0,-2,0);
        TextView close=text(c,"取消",14,MUTED,true);
        close.setGravity(Gravity.CENTER);press(close,Color.TRANSPARENT,16);
        close.setOnClickListener(v->dialog.dismiss());add(heading,close,52,48,0);
        add(body,heading,-1,-2,0);
        return body;
    }
    static void openSheet(Dialog dialog,LinearLayout content){
        Context c=content.getContext();
        ScrollView scroll=new ScrollView(c);scroll.addView(content);
        dialog.setContentView(scroll);
        Window win=dialog.getWindow();win.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
        win.setGravity(Gravity.BOTTOM);win.setDimAmount(.55f);
        dialog.setCanceledOnTouchOutside(true);
        WindowManager.LayoutParams p=win.getAttributes();p.y=dp(c,12);
        p.width=Math.min(c.getResources().getDisplayMetrics().widthPixels-dp(c,24),dp(c,480));
        p.height=WindowManager.LayoutParams.WRAP_CONTENT;
        win.setAttributes(p);dialog.show();appear(content);
    }
    static class Glyph extends View {
        final Paint p=new Paint(Paint.ANTI_ALIAS_FLAG);
        final int mode;
        boolean paused;
        Glyph(Context c,int m){super(c);mode=m;}
        void drawLines(Canvas c,float... a){for(int i=0;i<a.length;i+=4)c.drawLine(a[i],a[i+1],a[i+2],a[i+3],p);}
        @Override public void onDraw(Canvas c){
            float u=Math.min(getWidth(),getHeight())/24f;
            c.translate((getWidth()-24*u)/2,(getHeight()-24*u)/2);c.scale(u,u);
            p.setColor(TEXT);p.setStrokeWidth(1.65f);p.setStrokeCap(Paint.Cap.ROUND);p.setStyle(Paint.Style.STROKE);
            if(mode==0){
                c.drawArc(2,2,22,22,90,307,false,p);
                p.setColor(LIME);p.setStyle(Paint.Style.FILL);c.drawCircle(17.15f,20.55f,1.6f,p);
                Path triangle=new Path();triangle.moveTo(9,7);triangle.lineTo(17,12);triangle.lineTo(9,17);triangle.close();c.drawPath(triangle,p);
            } else if(mode==1){
                drawLines(c,3,7,7,7,13,7,21,7,3,17,12,17,18,17,21,17);
                c.drawCircle(10,7,2.7f,p);c.drawCircle(15,17,2.7f,p);
            } else if(mode==2){
                c.drawCircle(12,12,8.7f,p);p.setStyle(Paint.Style.FILL);c.drawArc(3.3f,3.3f,20.7f,20.7f,90,180,true,p);
            } else if(mode==3){
                c.drawRoundRect(2,8,22,16,3,3,p);p.setStyle(Paint.Style.FILL);c.drawRoundRect(2,8,14,16,3,3,p);
            } else if(mode==4){
                c.drawRoundRect(3,3,16,16,3,3,p);drawLines(c,9,20,18,20,21,17,21,9);c.drawArc(15,14,21,20,0,90,false,p);
            } else if(mode==5){
                p.setStyle(Paint.Style.FILL);p.setColor(LIME);c.drawCircle(12,12,12,p);p.setColor(BG);
                if(!paused){c.drawRoundRect(8,7.5f,10.9f,16.5f,.75f,.75f,p);c.drawRoundRect(13.1f,7.5f,16,16.5f,.75f,.75f,p);}
                else {Path t=new Path();t.moveTo(9,6.8f);t.lineTo(17.5f,12);t.lineTo(9,17.2f);t.close();c.drawPath(t,p);}
            } else if(mode==7){
                Path z=new Path();z.moveTo(12,2);z.lineTo(21.5f,7.5f);z.lineTo(12,13);z.lineTo(2.5f,7.5f);z.close();
                p.setStrokeJoin(Paint.Join.ROUND);c.drawPath(z,p);
                drawLines(c,2.5f,12,12,17.5f,12,17.5f,21.5f,12,2.5f,16.5f,12,22,12,22,21.5f,16.5f);
            } else if(mode==8){
                p.setColor(MUTED);p.setStrokeWidth(2.25f);drawLines(c,8,4,16,12,16,12,8,20);
            } else if(mode==12){
                p.setStrokeWidth(1.8f);
                c.drawRoundRect(5.4f,2,18.6f,22,4,4,p);
                p.setStyle(Paint.Style.FILL);p.setColor(0xff68dde1);
                Path play=new Path();play.moveTo(10,7.6f);play.lineTo(15.8f,11.6f);play.lineTo(10,15.4f);
                play.close();c.drawPath(play,p);p.setColor(TEXT);c.drawRoundRect(10,18,14,19,1,1,p);
            } else if(mode==11){
                p.setStrokeWidth(2.1f);
                drawLines(c,3,10,3,14,7.5f,6,7.5f,18,12,3,12,21,16.5f,8,16.5f,16,21,10,21,14);
            } else if(mode==10){
                p.setColor(0xffff7374);c.drawRoundRect(3.2f,2.7f,20.8f,21.3f,5,5,p);
                Path play=new Path();play.moveTo(10,8.4f);play.lineTo(15.6f,12);play.lineTo(10,15.6f);
                play.close();p.setStyle(Paint.Style.FILL);c.drawPath(play,p);
            } else if(mode==9){
                p.setStrokeWidth(2);drawLines(c,4,12,20,12,4,12,11,5,4,12,11,19);
            } else if(mode==13){
                p.setColor(0xffc8bdff);p.setStrokeWidth(1.85f);
                Path crescent=new Path();crescent.moveTo(11,3);crescent.cubicTo(1,4,1,20,12,21);
                crescent.quadTo(19,21,21,14);crescent.cubicTo(14,17,8,11,11,3);c.drawPath(crescent,p);
                drawLines(c,17,3,17,9,14,6,20,6);
            } else {
                p.setColor(WARM);Path moon=new Path();moon.moveTo(11,3);moon.cubicTo(0,5,1,20,12,21);
                moon.quadTo(19,21,21,14);moon.cubicTo(14,17,8,11,11,3);c.drawPath(moon,p);
            }
        }
    }
    static class Dial extends View {
        final Paint p=new Paint(Paint.ANTI_ALIAS_FLAG);
        float left=1,target=-1;
        int ink=LIME;
        ValueAnimator animator;
        Dial(Context c){super(c);}
        void point(float next,int color){
            if(ink!=color){ink=color;invalidate();}
            if(target==next)return;
            float old=target;target=next;
            if(animator!=null)animator.cancel();
            if(!ValueAnimator.areAnimatorsEnabled()||old<0||Math.abs(left-next)<.001f){
                left=next;invalidate();return;
            }
            animator=ValueAnimator.ofFloat(left,next);
            animator.setDuration(290);animator.setInterpolator(new DecelerateInterpolator());
            animator.addUpdateListener(v->{left=(float)v.getAnimatedValue();invalidate();});
            animator.start();
        }
        @Override public void onDraw(Canvas c){
            float d=Math.min(getWidth()/304f,getHeight()/291f);
            c.translate(getWidth()/2f,getHeight()/2f+4*d);c.scale(d,d);
            p.setStyle(Paint.Style.STROKE);p.setStrokeCap(Paint.Cap.ROUND);p.setStrokeWidth(1);
            c.drawArc(-137,-137,137,137,122,296,false,pWith(0xff262b2e));
            p.setStrokeWidth(1.4f);
            c.drawArc(-137,-137,137,137,122,296*left,false,pWith(0x80000000|(ink&0xffffff)));
            for(int i=0;i<=120;i++){
                double a=Math.toRadians(122+296*i/120.);float x=(float)Math.cos(a),y=(float)Math.sin(a);
                boolean big=i%10==0;
                p.setStrokeWidth(big?2.45f:1.65f);
                p.setColor(i/120f<=left?(big?0xfff1f4ed:0xff9da5a7):0xff34393b);
                c.drawLine(x*131,y*131,x*(big?113:121),y*(big?113:121),p);
            }
            double a=Math.toRadians(122+296*left);float x=(float)Math.cos(a),y=(float)Math.sin(a);
            p.setStrokeWidth(3.2f);p.setColor(ink);c.drawLine(x*138,y*138,x*110,y*110,p);
            p.setStyle(Paint.Style.FILL);c.drawCircle(x*138,y*138,3.6f,p);
        }
        private Paint pWith(int color){p.setColor(color);return p;}
    }
    static class Toggle extends View {
        final Paint p=new Paint(Paint.ANTI_ALIAS_FLAG);
        boolean on;
        final android.animation.ArgbEvaluator colors=new android.animation.ArgbEvaluator();
        float position;
        ValueAnimator slide;
        Toggle(Context c,boolean value){super(c);on=value;position=value?1:0;setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);}
        void change(){
            on=!on;
            if(slide!=null)slide.cancel();
            if(!ValueAnimator.areAnimatorsEnabled()){position=on?1:0;invalidate();return;}
            slide=ValueAnimator.ofFloat(position,on?1:0);
            slide.setDuration(175);slide.setInterpolator(new DecelerateInterpolator());
            slide.addUpdateListener(a->{position=(float)a.getAnimatedValue();invalidate();});
            slide.start();
        }
        @Override public void onDraw(Canvas c){
            float d=getWidth()/44f,cy=getHeight()/2f;
            p.setColor((int)colors.evaluate(position,0xff414649,LIME));c.drawRoundRect(0,cy-13*d,44*d,cy+13*d,13*d,13*d,p);
            p.setColor((int)colors.evaluate(position,TEXT,BG));c.drawCircle((13+18*position)*d,cy,9.5f*d,p);
        }
    }
}
