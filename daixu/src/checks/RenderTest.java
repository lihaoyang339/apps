package studio.daixu;

import android.graphics.*;

// Android runtime test. Draws only into memory, without using the screen or app data.
public final class RenderTest {
    static final java.util.Set<String> errors=new java.util.LinkedHashSet<>();
    static void check(boolean ok,String error){if(!ok)errors.add(error);}
    static int mean(Bitmap image,int start,int end,int y){
        int sum=0;
        int from=Math.max(0,y-2),to=y+2;
        for(int row=from;row<=to;row++)for(int i=start;i<end;i++){
            int rgb=image.getPixel(i,row);
            sum+=(54*Color.red(rgb)+183*Color.green(rgb)+19*Color.blue(rgb))/256;
        }
        return sum/((end-start)*(to-from+1));
    }
    public static void main(String[] args){
        try{
            // app_process does not initialize system fonts through the normal Activity lifecycle.
            if(android.os.Build.VERSION.SDK_INT>=35)
                Typeface.class.getMethod("setSystemFontMap",android.os.SharedMemory.class).invoke(null,new Object[]{null});
            run(args);
        }catch(Throwable error){
            error.printStackTrace(System.out);
            System.exit(1);
        }
    }
    private static void run(String[] args) throws java.io.IOException{
        try(java.io.FileInputStream file=new java.io.FileInputStream(args[0])){Ribbon.load(file);}
        if(args.length>1){
            if(args[1].equals("motion"))motion();else gallery();
            return;
        }
        Ribbon bar=new Ribbon(null);
        int count=0;
        for(int w:new int[]{1208,2624}){
            int offset=w==1208?144:0;
            Bitmap image=Bitmap.createBitmap(w,192,Bitmap.Config.ARGB_8888);
            Canvas c=new Canvas(image);
            for(int skin=0;skin<Ribbon.NAMES.length;skin++)for(int weight=0;weight<3;weight++){
                int h=Math.round(3*Ribbon.HEIGHTS[weight]);
                int center=h/2;
                for(int used:new int[]{0,1,7,15,30,45,59,60})for(float night:new float[]{-1,0,.5f,1}){
                    image.eraseColor(0x00000000);
                    bar.overlay(c,w,0,3,skin,weight,1-used/60f,172,172,offset,used*.31f,night,Logic.clock(23,59),used+(skin%2==0?60:999960),used%2==0?16f:-16f);
                    int a=mean(image,w/5,w*2/5,center), b=mean(image,w*3/5,w*4/5,center);
                    String tag=Ribbon.NAMES[skin]+" "+weight+" "+w+" "+used+" "+a+"/"+b;
                    if(used==30)check(a-b>52,"contrast "+tag);
                    if(used==0)check(a>92&&b>92,"full "+tag);
                    if(used==60)check(a<100&&b<100,"empty "+tag);
                    check(Color.alpha(image.getPixel(0,center))>235 && Color.alpha(image.getPixel(w-1,center))>235,"gap "+tag);
                    int far=used<=30?w/4:3*w/4;
                    check(Color.alpha(image.getPixel(far,0))>220,"not pinned "+tag);
                    int bottom=night<0?h:h+17;
                    if(night>=0){
                        for(int j=w/2-80;j<=w/2+80;j+=5){
                            check(Color.alpha(image.getPixel(j,h+4))==0,"row gap "+tag);
                            check(Color.alpha(image.getPixel(j,h+9))>220,"night gap "+tag);
                        }
                    }
                    if(used==30){
                        check(Color.alpha(image.getPixel(w/2,bottom+6))>180,"pivot "+tag);
                        boolean present=false;
                        for(int yy=bottom+50;yy<bottom+108;yy+=3)
                            for(int xx=w/2-45;xx<w/2+45;xx+=3)
                                if(Color.alpha(image.getPixel(xx,yy))>180)present=true;
                        check(present,"pendant "+tag);
                    }
                    int textLines=0;boolean last=false;
                    for(int y=bottom+2;y<192;y++){
                        boolean bright=false;
                        for(int x=w-780;x<w;x+=2){
                            int pixel=image.getPixel(x,y);
                            if(Color.green(pixel)>210&&Color.blue(pixel)>207&&Color.red(pixel)>210&&Color.alpha(pixel)>180){bright=true;break;}
                        }
                        if(bright&&!last)textLines++;
                        last=bright;
                        if(y==191)check(!bright,"text cut off "+tag);
                    }
                    check(textLines>=2,"clock/elapsed "+tag);
                    count++;
                }
            }
            image.recycle();
        }
        channels(bar);
        if(!errors.isEmpty())throw new AssertionError(errors.toString());
        System.out.println("PASS "+count+" frames for 10 skins, 3 weights, portrait, landscape, day and night");
    }
    private static void channels(Ribbon bar){
        ChannelFrame edge=new ChannelFrame();
        for(int w:new int[]{1208,2624}){
            int h=w==1208?2624:1208;
            Bitmap img=Bitmap.createBitmap(w,h,Bitmap.Config.ARGB_8888);
            Canvas canvas=new Canvas(img);
            for(int size=0;size<3;size++){
                int k=Math.round(ChannelFrame.thickness(3,size)/2);
                img.eraseColor(0);
                edge.draw(canvas,w,h,3,size,172,172,172,172,1);
                for(int x:new int[]{k,w-1-k}){
                    int color=img.getPixel(x,h/2);
                    check(Color.red(color)>235&&Color.alpha(color)>250,"side "+x);
                }
                for(int y:new int[]{k,h-1-k}){
                    int color=img.getPixel(w/2,y);
                    check(Color.red(color)>235&&Color.alpha(color)>250,"top/bottom "+y);
                }
                int previous=255;
                for(int x:new int[]{19,35,52,70,96}){
                    int a=Color.alpha(img.getPixel(x,h/2));
                    check(a<previous,"fade "+x+"="+a+" vs "+previous);
                    previous=a;
                }
                check(previous==0&&img.getPixel(w/2,h/2)==0,"clear center");
                int corner=Math.round(172-(172-k)*.707107f);
                check(Color.red(img.getPixel(corner,corner))>230,"corner track");
                img.eraseColor(0);
                edge.draw(canvas,w,h,3,size,172,172,172,172,.5f);
                check(Color.red(img.getPixel(w-1-k,h/2))<225,"used side");
                check(Color.red(img.getPixel(k,h/2))>230,"remaining side");
                img.eraseColor(0);
                edge.draw(canvas,w,h,3,size,172,172,172,172,.98f);
                check(Color.red(img.getPixel(210,k))<225,"origin at top left");
                check(Color.red(img.getPixel(w/2,k))>230,"top advances to right");
                check(Color.red(img.getPixel(k,h/2))>230,"left remains bright");
                bar.frameHeader(canvas,w,3,0,size,172,172,w==1208?144:0,.5f,Logic.clock(21,5),999990);
                bar.swing(canvas,0,16);
                check(img.getPixel(w/2,h/2)==0,"night clear center");
            }
            img.recycle();
        }
        System.out.println("PASS Channels: four edges, corners, fading alpha, half-hour split, transparent center");
    }
    private static void title(Canvas c,String s,float x,float y,float size,int color,boolean medium){
        Paint p=new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setTextSize(size);p.setColor(color);p.setTypeface(Typeface.create(medium?"sans-serif-medium":"sans-serif",0));
        c.drawText(s,x,y,p);
    }
    private static void motion(){
        Bitmap image=Bitmap.createBitmap(864,364,Bitmap.Config.ARGB_8888);
        Canvas c=new Canvas(image);
        Ribbon bar=new Ribbon(null);
        Logic.Sway a=new Logic.Sway(new java.util.Random(17)), b=new Logic.Sway(new java.util.Random(94));
        for(int i=0;i<300;i++){
            image.eraseColor(0xff12151a);
            a.sample(i*40L,true);b.sample(i*40L,true);
            title(c,"黑胶唱片",24,39,24,0xfff4f4ee,true);
            title(c,"单条",781,39,21,0xffabaeb9,false);
            bar.overlay(c,864,62,2.35f,Ribbon.VINYL,1,.53333f,0,0,0,a.phase,-1,Logic.clock(15,15),28,a.angle);
            title(c,"光圈之眼",24,213,24,0xfff4f4ee,true);
            title(c,"夜间双条",744,213,21,0xffefc896,false);
            bar.overlay(c,864,236,2.35f,Ribbon.LENS,1,.65f,0,0,0,b.phase,.5f,Logic.clock(21,9),21,b.angle);
            image.compress(Bitmap.CompressFormat.PNG,100,System.out);
        }
    }
    private static void gallery(){
        int width=1640,height=1660;
        Bitmap image=Bitmap.createBitmap(width,height,Bitmap.Config.ARGB_8888);
        Canvas c=new Canvas(image);c.drawColor(0xff0d0f10);
        Paint p=new Paint(Paint.ANTI_ALIAS_FLAG);
        Ribbon bar=new Ribbon(null);
        title(c,"待续",72,100,50,0xffc2f764,true);
        title(c,"时间条皮肤",208,101,50,0xfff5f6f2,true);
        title(c,"本轮开始  下午3:15    /    已用 28 分钟",1016,96,30,0xffa1a7ab,false);
        for(int i=0;i<Ribbon.ORDER.length;i++){
            int skin=Ribbon.ORDER[i];
            int x=72+760*(i%2),y=156+289*(i/2);
            int w=736;
            p.setColor(0xff1a1d1f);c.drawRoundRect(x,y,x+w,y+265,34,34,p);
            p.setShader(new RadialGradient(x+133,y+129,165,(Ribbon.TINTS[skin]&0xffffff)|0x32000000,0x001a1d1f,Shader.TileMode.CLAMP));
            c.drawRoundRect(x,y,x+w,y+265,34,34,p);p.setShader(null);
            bar.object(c,skin,x+130,y+132,170,1f);
            title(c,Ribbon.NAMES[skin],x+258,y+91,37,0xfff5f6f2,true);
            c.save();c.translate(x+258,y+105);
            bar.overlay(c,w-298,0,1.85f,skin,1,32/60f,0,0,0,1,-1,Logic.clock(15,15),28,i%2==0?-10f:10f);c.restore();
        }
        image.compress(Bitmap.CompressFormat.PNG,100,System.out);
    }
}
