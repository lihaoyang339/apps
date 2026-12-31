package studio.daixu;

import android.content.Context;
import android.graphics.*;
import java.io.InputStream;

final class Ribbon {
    static final int VINYL=0,FILM=1,LENS=2,TAPE=3,EARTH=4,GEM=5,SUN=6,COMPASS=7,KOI=8,WATCH=9,NIGHT=10;
    static final String[] NAMES={"黑胶唱片","银幕往事","光圈之眼","磁带倒带","蓝色星球","棱镜折光","日冕","远洋罗盘","锦鲤洄游","机械之心"};
    static final int[] ORDER={VINYL,FILM,EARTH,SUN,KOI,GEM,LENS,TAPE,WATCH,COMPASS};
    static final String[] SIZES={"纤细","标准","加粗"};
    static final float[] HEIGHTS={3.5f,6f,9f};
    static final int[] TINTS={0xffbeacf9,0xffffdfaf,0xff86dfff,0xffff9359,0xff6ec3ff,0xff84ffe5,
        0xffff9d39,0xffffd68f,0xffff8570,0xffecc572,0xffffba72};
    static final int[] INK={0xff1b1531,0xff1a1816,0xff121b27,0xff211619,0xff0f192c,0xff12242d,
        0xff271214,0xff201c13,0xff0a2429,0xff19181b,0xff241a13};
    static final int[] DUST={0xff6a558e,0xff685749,0xff3c607a,0xff723f35,0xff365d85,0xff436d7f,
        0xff994522,0xff77603f,0xff366664,0xff70634e,0xff805b39};
    private static final int[][] BRIGHT={
        {0xff74f9ed,0xffbba5ff,0xffffabf4},
        {0xffe7ba82,0xfffff9dd,0xffffcd9c,0xffefb678},
        {0xff94feff,0xff5eb9ff,0xffd3bdff},
        {0xffffd799,0xffff965a,0xffffbb78},
        {0xff6ab9ff,0xff7fe3ff,0xffd9fff9,0xff68c4ff},
        {0xffb0f8ff,0xff81ffdb,0xffe2c7ff,0xffffc2eb,0xff88ebed},
        {0xfff98728,0xffffce47,0xfffff5ac,0xffff8126},
        {0xffce985b,0xffffeba3,0xffe7b970,0xffffdd94},
        {0xff6bd9da,0xffb6ffe0,0xffffedc7},
        {0xffeeaa54,0xfffef3c2,0xffd49a58,0xfffce7ad},
        {0xffffe295,0xffffb150}};
    static int skin(int id){return id>=0&&id<NAMES.length?id:VINYL;}
    static int size(int id){return id>=0&&id<HEIGHTS.length?id:1;}
    private static final int DARK=0xff101016;
    private final Paint digits=new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint p=new Paint(Paint.ANTI_ALIAS_FLAG|Paint.FILTER_BITMAP_FLAG);
    private final Path path=new Path(),mask=new Path();
    private final RectF dst=new RectF();
    private final LinearGradient[] ramps=new LinearGradient[BRIGHT.length];
    private float lastWidth;
    private int lastMinute=-1;
    private String minutesLabel;
    String warning;
    private static volatile Bitmap sheet;
    private static Rect[] source;
    private static final int[][] CELLS={
        {10,8,415,417},{426,12,822,416},{829,48,1250,366},
        {9,424,414,825},{420,426,828,822},{831,418,1251,831},
        {8,832,415,1243},{417,830,824,1246},{831,834,1241,1240}
    };
    static synchronized void load(InputStream stream){
        if(sheet!=null)return;
        Bitmap atlas=BitmapFactory.decodeStream(stream);
        if(atlas==null)throw new IllegalArgumentException("Unreadable skin atlas");
        source=new Rect[CELLS.length];
        for(int i=0;i<CELLS.length;i++){
            int[] a=CELLS[i];
            source[i]=new Rect(a[0],a[1],a[2],a[3]);
        }
        sheet=atlas;
    }
    Ribbon(Context context){
        if(sheet==null&&context!=null){
            try(InputStream file=context.getAssets().open("objects.png")){load(file);}
            catch(java.io.IOException e){throw new IllegalStateException(e);}
        }
        digits.setTypeface(Typeface.create("sans-serif-medium",Typeface.NORMAL));
        digits.setFontFeatureSettings("tnum");
        digits.setTextAlign(Paint.Align.RIGHT);
    }
    private void rect(Canvas c,float x,float y,float w,float h,int color){
        p.setColor(color);c.drawRect(x,y,x+w,y+h,p);
    }
    private void dot(Canvas c,float x,float y,float radius,int color){
        p.setColor(color);c.drawCircle(x,y,radius,p);
    }
    private void stroke(Canvas c,float x,float y,float a,float b,float width,int color){
        p.setColor(color);p.setStrokeWidth(width);c.drawLine(x,y,a,b,p);
    }
    private void ring(Canvas c,float x,float y,float radius,float thickness,int color){
        p.setStyle(Paint.Style.STROKE);p.setStrokeWidth(thickness);dot(c,x,y,radius,color);
        p.setStyle(Paint.Style.FILL);
    }
    private void tri(Canvas c,float a,float b,float e,float f,float g,float h,int color){
        path.rewind();path.moveTo(a,b);path.lineTo(e,f);path.lineTo(g,h);path.close();
        p.setColor(color);c.drawPath(path,p);
    }
    private static float wave(float t){return (float)Math.sin(t);}
    private void vinyl(Canvas c,float phase){
        c.rotate(phase*32);
        dot(c,0,0,8.2f,DARK);
        ring(c,0,0,6.8f,.7f,0xff776886);ring(c,0,0,5.1f,.5f,0xff626579);
        tri(c,0,0,-6,-3,-4,-5.5f,0xffc0e7fb);tri(c,0,0,6,3,4,5.5f,0xff8875ae);
        dot(c,0,0,3.65f,0xffff90cb);dot(c,0,0,1,DARK);
    }
    void object(Canvas c,int id,float x,float y,float diameter,float phase){
        c.save();c.translate(x,y);
        if(id==VINYL){
            c.scale(diameter/16.4f,diameter/16.4f);vinyl(c,phase);
        }else{
            Rect cell=source[id-1];
            float scale=diameter/Math.max(cell.width(),cell.height());
            float halfW=cell.width()*scale*.5f,halfH=cell.height()*scale*.5f;
            int tint=TINTS[id]&0x00ffffff;
            if(id!=TAPE&&id!=KOI&&id!=GEM){
                dot(c,0,0,diameter*.51f,0xa3090a0c);
                ring(c,0,0,diameter*.498f,.032f*diameter,0x85000000|tint);
            }
            switch(id){
                case FILM:c.rotate(phase*24);break;
                case LENS:c.rotate(19*wave(phase*.85f));break;
                case TAPE:c.rotate(-6+3*wave(phase*1.7f));break;
                case EARTH:c.rotate(phase*3);break;
                case GEM:c.rotate(5*wave(phase*1.25f));break;
                case SUN:c.rotate(phase*6);break;
                case COMPASS:c.rotate(12*wave(phase*.8f)-6);break;
                case KOI:c.rotate(8*wave(phase*1.6f));break;
                case WATCH:c.rotate(-phase*12);break;
            }
            dst.set(-halfW,-halfH,halfW,halfH);
            p.setColor(Color.WHITE);c.drawBitmap(sheet,cell,dst,p);
            if(id==GEM||id==LENS||id==COMPASS){
                float bright=Math.max(0,wave(phase*2.4f));
                float s=diameter*(.03f+.11f*bright);
                c.translate(.21f*diameter,-.22f*diameter);
                tri(c,0,-s,-s*.18f,0,0,s,0xeeffffff);
                tri(c,0,-s,s*.18f,0,0,s,0xeeffffff);
                tri(c,-s,0,0,-s*.17f,s,0,0xeeffffff);
                tri(c,-s,0,0,s*.17f,s,0,0xeeffffff);
            }
        }
        c.restore();
    }
    private void pattern(Canvas c,int id,float l,float right,float y,float h,float u,boolean full,float phase){
        float mid=y+h*.5f;
        int dim=DUST[id];
        switch(id){
            case VINYL:
                for(int i=0;i<=(right-l)/(3.2f*u);i++){
                    float x=l+i*3.2f*u;
                    float amp=h*(.23f+.73f*((i*13+i*i+(((int)(phase/1.1f)%2==0)?4:0))%17)/16f);
                    if(full){
                        rect(c,x,y,.85f*u,h,INK[id]);
                        rect(c,x,y,3.2f*u,(h-amp)/2,INK[id]);
                        rect(c,x,y+(h+amp)/2,3.2f*u,(h-amp)/2,INK[id]);
                    }else rect(c,x,mid-amp*.22f,1.9f*u,amp*.44f,dim);
                }
                break;
            case FILM:
                for(float x=l;x<right;x+=3.5f*u){
                    rect(c,x,y,2.1f*u,.22f*h,full?DARK:dim);
                    rect(c,x,y+.78f*h,2.1f*u,.22f*h,full?DARK:dim);
                }
                for(float x=l;x<right;x+=14*u){
                    rect(c,x,y+.21f*h,.67f*u,.58f*h,full?0xff8c4c25:dim);
                    if(full)rect(c,x+u,y+.24f*h,12.5f*u,.52f*h,0x34ffffff);
                }
                break;
            case LENS:
                for(int i=0;i*2.4f*u<right-l;i++){
                    float x=l+i*2.4f*u;
                    float len=h*(i%10==0?.9f:i%5==0?.66f:.3f);
                    rect(c,x,y+h-len,.74f*u,len,full?0xff16456c:dim);
                    if(i%10==0)tri(c,x-1.3f*u,y,x+1.3f*u,y,x,y+h*.5f,full?0xffff4240:0xff85524e);
                }
                break;
            case TAPE:
                rect(c,l,mid-.38f*u,right-l,.76f*u,full?0xfff5ca79:dim);
                for(int i=0;i*1.55f*u<right-l;i++){
                    float x=l+i*1.55f*u;
                    float v=h*(.1f+.35f*Math.abs(wave(i*.245f+phase)*wave(i*1.3f)));
                    rect(c,x,mid-v,u*.65f,2*v,full?0xffb44b27:dim);
                }
                break;
            case EARTH:
            case KOI:
                for(int k=0;k<3;k++){
                    path.rewind();
                    for(int j=0;j<=1+(right-l)/(1.6f*u);j++){
                        float x=l+j*1.6f*u;
                        float a=y+h*(.5f+.29f*wave(j*.20f+phase*.95f+k*1.3f)+.13f*wave(j*.53f));
                        if(j==0)path.moveTo(x,a);else path.lineTo(x,a);
                    }
                    p.setStyle(Paint.Style.STROKE);p.setStrokeWidth(.65f*u);
                    p.setColor(full?(k==0?0xafffffff:id==EARTH?0x5a0967c3:0x6e1a918b):(k==1?dim:0x333c899b));
                    c.drawPath(path,p);p.setStyle(Paint.Style.FILL);
                }
                if(id==KOI)for(float x=l+u*8;x<right;x+=27*u){
                    p.setColor(full?0xffff6e4e:0xff7f4e44);c.drawOval(x,mid-h*.18f,x+u*2.8f,mid+h*.17f,p);
                }
                break;
            case GEM:
                for(int i=0;i*7*u<right-l;i++){
                    float x=l+i*7*u;
                    tri(c,x,y+h,x+u*(3+wave(i)),y,x+u*7,y+h,full?(i%2==0?0x97ffffff:0x6459a0be):dim);
                    tri(c,x,y,x+2.8f*u,y,x,y+h,full?0x77dc6fe5:0xff212e4d);
                }
                break;
            case SUN:
                for(int i=0;i*2.5f*u<right-l;i++){
                    float x=l+i*2.5f*u;
                    float height=h*(.22f+.69f*Math.abs(wave(i*1.31f+phase)*wave(i*.67f)));
                    if(full)tri(c,x,y+h,x+4*u,y+h,x+3*u,y+h-height,0xccff6523);
                    else dot(c,x,y+height,.58f*u,i%3==0?0xffda7931:dim);
                }
                if(full)rect(c,l,y,right-l,h*.25f,0xaffff3a2);break;
            case COMPASS:
                for(int i=0;i*4*u<right-l;i++){
                    float x=l+i*4*u;
                    if(i%6==0){
                        tri(c,x-2*u,mid,x,y,x+2*u,mid,full?0xff7f3a1e:dim);
                        tri(c,x-2*u,mid,x,y+h,x+2*u,mid,full?0xff261807:dim);
                    }else{
                        float t=i%3==0?.58f:.26f;
                        rect(c,x,mid-h*t/2,.72f*u,h*t,full?0xff703714:dim);
                    }
                }
                break;
            case WATCH:
                for(float x=l;x<right;x+=6*u){
                    stroke(c,x,y+h,x+2*u,y,1.1f*u,full?0xff966538:dim);
                    rect(c,x+2.5f*u,y+.1f*h,1.85f*u,.24f*h,full?0xfffff2bf:dim);
                    rect(c,x+2.5f*u,y+.66f*h,1.85f*u,.24f*h,full?0xffae783d:dim);
                }
                rect(c,l,mid-.36f*u,right-l,.72f*u,full?0x9fffffe1:dim);break;
            case NIGHT:
                for(float x=l;x<right;x+=6*u){
                    if(full)break;
                    rect(c,x,y,3.5f*u,.6f*u,dim);rect(c,x,y+h-.6f*u,3.5f*u,.6f*u,dim);
                }
                break;
        }
    }
    private void track(Canvas c,float w,float top,float u,int id,int size,float fraction,
                       int l,int r,float offset,float phase){
        float h=Math.max(3,Math.round(u*(id==NIGHT?3.5f:HEIGHTS[size])));
        float y0=top+offset,mid=y0+h*.5f;
        float left=Logic.inset(l,mid),end=w-Logic.inset(r,mid),span=end-left;
        if(span<=0)return;
        p.setStyle(Paint.Style.FILL);
        rect(c,0,top,w,h+u*.6f,0xe3090a0d);
        rect(c,0,top,w,h,INK[id]);
        c.save();c.clipRect(0,top,w,top+h);
        if(fraction<1){
            pattern(c,id,left,end,top,h,u,false,phase);
            if(id!=NIGHT){
                rect(c,0,top,w,u*.42f,DUST[id]);
                rect(c,0,top+h-u*.42f,w,u*.42f,DUST[id]);
            }
        }
        if(fraction>0){
            if(lastWidth!=w){java.util.Arrays.fill(ramps,null);lastWidth=w;}
            if(ramps[id]==null)ramps[id]=new LinearGradient(0,0,w,0,BRIGHT[id],null,Shader.TileMode.CLAMP);
            if((1-fraction)*span>=.5f){
                mask.rewind();mask.moveTo(0,top);
                for(int i=0;i<=h;i++)mask.lineTo(Logic.split(w,l,r,mid,y0+i,fraction),top+i);
                mask.lineTo(0,top+h);mask.close();
                c.clipPath(mask);
            }
            p.setColor(Color.WHITE);p.setShader(ramps[id]);
            c.drawRect(0,top,w,top+h,p);p.setShader(null);
            pattern(c,id,left,end,top,h,u,true,phase);
            if(id!=VINYL&&id!=NIGHT){
                rect(c,0,top,w,.45f*u,0x66ffffff);rect(c,0,top+h-.4f*u,w,.4f*u,0x34000000);
            }
        }
        c.restore();
    }
    private void link(Canvas c,float y,float rx,float ry){
        p.setStyle(Paint.Style.STROKE);
        p.setColor(0xff10161d);p.setStrokeWidth(1.8f);
        c.drawOval(-rx,y-ry,rx,y+ry,p);
        p.setColor(0xffa1b0c2);p.setStrokeWidth(1f);
        c.drawOval(-rx,y-ry,rx,y+ry,p);
        p.setColor(0xfff7fdff);p.setStrokeWidth(.52f);
        c.drawArc(-rx,y-ry,rx,y+ry,146,158,false,p);
        p.setStyle(Paint.Style.FILL);
    }
    private void pendant(Canvas c,int skin,float x,float y,float u,float diameter,float phase,float degrees){
        float radius=diameter*.5f/u;
        float length=Logic.chainLength(skin);
        c.save();c.translate(x,y);c.scale(u,u);
        // A single pivot keeps all links and the center of mass at a fixed distance.
        c.rotate(degrees);
        c.save();
        c.translate(0,2);c.scale(1,(length-2)/14);c.translate(0,-2);
        link(c,4.1f,1.6f,2.45f);
        link(c,7.45f,.76f,2.42f);
        link(c,10.75f,1.6f,2.45f);
        link(c,14.25f,2.18f,2.18f);
        c.restore();
        float center=length+radius;
        stroke(c,0,length-1,0,center,2.4f,0xff21242b);
        stroke(c,0,length-1,0,center,1.18f,0xffe2ebf2);
        dot(c,0,length,1.3f,0xff989fa7);
        object(c,skin,0,center,2*radius,phase);
        c.restore();
        c.save();c.translate(x,y);c.scale(u,u);
        dot(c,0,2.05f,2.06f,0xff13161c);dot(c,0,2.05f,1.48f,0xffbdc9d6);
        dot(c,0,2.05f,.91f,TINTS[skin]);dot(c,-.47f,1.49f,.46f,Color.WHITE);
        c.restore();
    }
    void swatch(Canvas c,float w,float height,float u,int id,int size,float fraction,float phase,float angle,boolean card){
        float h=Math.round(HEIGHTS[size]*u);
        float chain=card?u*1.08f:u*.53f;
        float diameter=card?Math.min(height-h-24*chain,54*u):Math.min(height-h-17*chain,13*u);
        float top=card?Math.round(6*u):0;
        track(c,w,top,u,id,size,fraction,0,0,0,phase);
        float safe=Logic.charmClearance(diameter,chain);
        pendant(c,id,Math.max(safe,Math.min(w-safe,w*fraction)),top+h,chain,diameter,phase,angle);
    }
    private float pivotX,pivotY,unit,ball;
    private int style;
    void swing(Canvas c,float phase,float angle){
        pendant(c,style,pivotX,pivotY,unit,ball,phase,angle);
    }
    void overlay(Canvas c,float w,float top,float u,int skin,int weight,float fraction,
                 int l,int r,float offset,float phase,float late,String stamp,int usedMinutes,float angle){
        rails(c,w,top,u,skin,weight,fraction,l,r,offset,phase,late,stamp,usedMinutes);
        swing(c,phase,angle);
    }
    void rails(Canvas c,float w,float top,float u,int skin,int weight,float fraction,
               int l,int r,float offset,float phase,float late,String stamp,int usedMinutes){
        float h=Math.round(u*HEIGHTS[weight]);
        float diameter=(17+weight*4)*u;
        float timeY=offset+top+h*.5f;
        float gap=top+h+Math.round(2*u);
        float base=late>=0?gap+Math.round(3.5f*u):top+h;
        float safe=Logic.charmClearance(diameter,u);
        float x=Logic.split(w,l,r,timeY,timeY,fraction);
        float leftGuard=Math.max(safe,Logic.inset(l,offset+base)+3*u);
        float rightGuard=Math.max(safe,Logic.inset(r,offset+base)+3*u);
        x=Math.max(leftGuard,Math.min(x,w-rightGuard));
        pivotX=x;pivotY=base;unit=u;style=skin;ball=diameter;
        tag(c,w,u,skin,r,offset,base,x,safe,stamp,usedMinutes,5);
        track(c,w,top,u,skin,weight,fraction,l,r,offset,phase);
        if(late>=0)track(c,w,gap,u,NIGHT,0,late,l,r,offset,phase);
    }
    void frameHeader(Canvas c,float w,float u,int skin,int weight,int l,int r,int offset,
                     float late,String stamp,int usedMinutes){
        float rim=ChannelFrame.thickness(u,weight);
        float gap=rim+Math.round(1.8f*u);
        float base=late>=0?gap+Math.round(3.5f*u):rim;
        if(late>=0)track(c,w,gap,u,NIGHT,0,late,l,r,0,0);
        // Anchor beside the front camera. The moving progress point follows the perimeter.
        unit=u;style=skin;ball=(17+weight*4)*u;
        float safe=Logic.charmClearance(ball,u);
        float minX=Math.max(safe+rim,Logic.inset(l,base)+6*u);
        float maxX=w-Math.max(safe+rim,Logic.inset(r,base)+6*u);
        pivotX=Math.max(minX,Math.min(maxX,offset>0?w*.312f:w*.5f));pivotY=base;
        tag(c,w,u,skin,r,0,Math.max(base,offset),pivotX,safe,stamp,usedMinutes,10);
    }
    void recovery(Canvas c,float w,float u,int r,float offset){
        float y=Math.max(offset+u,10*u),right=w-Logic.inset(r,y)-10*u;
        digits.setTextSize(12*u);
        float width=digits.measureText(warning)+16*u;
        p.setColor(0xff240e14);
        c.drawRoundRect(right-width,y,right,y+22*u,11*u,11*u,p);
        digits.setColor(0xffffc4bc);
        c.drawText(warning,right-8*u,y+11*u-(digits.ascent()+digits.descent())*.5f,digits);
    }
    private void tag(Canvas c,float w,float u,int skin,int r,float offset,float base,float x,
                     float safe,String stamp,int usedMinutes,int margin){
        if(stamp!=null){
            float textTop=base,cy=textTop+8.3f*u;
            float xEnd=w-Logic.inset(r,offset+textTop+2*u)-margin*u;
            if(usedMinutes!=lastMinute){
                lastMinute=usedMinutes;minutesLabel=Logic.minuteLabel(usedMinutes);
            }
            digits.setTextSize(u*9.5f);
            float labelWidth=Math.max(digits.measureText("你已浪费：59分"),digits.measureText(minutesLabel));
            if(warning!=null){
                digits.setTextSize(u*11.1f);
                labelWidth=Math.max(labelWidth,digits.measureText(warning));
            }
            digits.setTextSize(u*10.9f);
            float clockWidth=digits.measureText(stamp);
            float width=Math.max(labelWidth+5*u,clockWidth+13*u);
            // Give the swinging charm its full envelope at the start of a new hour.
            if(x+safe>xEnd-width-3*u)xEnd=x-safe-5*u;
            float xStart=xEnd-width;
            float bottom=textTop+(warning==null?28.5f:40)*u;
            path.rewind();path.moveTo(xStart-3*u,base);path.lineTo(w,base);path.lineTo(w,bottom);
            path.lineTo(xStart+5*u,bottom);
            path.quadTo(xStart,bottom,xStart,bottom-5*u);
            path.lineTo(xStart,base+3*u);path.quadTo(xStart,base,xStart-3*u,base);path.close();
            p.setColor(0xff090c10);c.drawPath(path,p);
            float tx=xEnd-clockWidth-8*u;
            tri(c,tx,cy-3*u,tx,cy+3*u,tx+4.8f*u,cy,TINTS[skin]);
            digits.setColor(Color.WHITE);
            c.drawText(stamp,xEnd,cy-(digits.ascent()+digits.descent())*.5f,digits);
            digits.setTextSize(u*9.5f);digits.setColor(0xffe3e7eb);
            c.drawText(minutesLabel,xEnd,cy+12*u-(digits.ascent()+digits.descent())*.5f,digits);
            if(warning!=null){
                digits.setTextSize(11.1f*u);
                digits.setColor(0xffffb284);
                c.drawText(warning,xEnd,cy+23.8f*u-(digits.ascent()+digits.descent())*.5f,digits);
            }
        }
    }
}
