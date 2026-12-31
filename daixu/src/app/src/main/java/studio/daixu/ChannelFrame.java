package studio.daixu;

import android.graphics.*;

// The bright arc is measured along the actual perimeter, including all four corners.
final class ChannelFrame {
    private final Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path outline=new Path(),remaining=new Path();
    private final PathMeasure measure=new PathMeasure();
    private final float[] tip=new float[2];
    private float height,width,unit,thickness;
    private int tl,tr,br,bl;
    private DashPathEffect dots;
    private void shape(float w,float h,float d,float weight,int a,int b,int c,int e){
        if(width==w&&height==h&&unit==d&&thickness==weight&&tl==a&&tr==b&&br==c&&bl==e)return;
        width=w;height=h;unit=d;thickness=weight;tl=a;tr=b;br=c;bl=e;
        float inset=weight/2f,limit=Math.min(w,h)/2;
        float aa=Math.max(0,Math.min(limit,a)-inset),bb=Math.max(0,Math.min(limit,b)-inset);
        float cc=Math.max(0,Math.min(limit,c)-inset),ee=Math.max(0,Math.min(limit,e)-inset);
        float left=inset,right=w-inset,top=inset,bottom=h-inset;
        // Elapsed time starts at the top-left tangent and advances clockwise.
        outline.rewind();outline.moveTo(left+aa,top);
        outline.lineTo(right-bb,top);
        if(bb>0)outline.arcTo(right-2*bb,top,right,top+2*bb,-90,90,false);
        outline.lineTo(right,bottom-cc);
        if(cc>0)outline.arcTo(right-2*cc,bottom-2*cc,right,bottom,0,90,false);
        outline.lineTo(left+ee,bottom);
        if(ee>0)outline.arcTo(left,bottom-2*ee,left+2*ee,bottom,90,90,false);
        outline.lineTo(left,top+aa);
        if(aa>0)outline.arcTo(left,top,left+2*aa,top+2*aa,180,90,false);
        outline.close();
        measure.setPath(outline,true);
        dots=new DashPathEffect(new float[]{3.8f*d,3.4f*d},0);
    }
    private void line(Canvas c,Path path,float stroke,int color){
        paint.setStrokeWidth(stroke);paint.setColor(color);
        c.drawPath(path,paint);
    }
    static float thickness(float d,int size){return Math.max(2,Math.round((2.4f+size*1.1f)*d));}
    void draw(Canvas c,float w,float h,float d,int size,int tl,int tr,int br,int bl,float portion){
        float weight=thickness(d,size);
        shape(w,h,d,weight,tl,tr,br,bl);
        float distance=measure.getLength()*(1-Math.max(0,Math.min(1,portion)));
        remaining.rewind();
        if(portion>=1)remaining.set(outline);
        else if(portion>0)measure.getSegment(distance,measure.getLength(),remaining,true);
        paint.setStyle(Paint.Style.STROKE);paint.setStrokeCap(Paint.Cap.BUTT);
        paint.setStrokeJoin(Paint.Join.ROUND);paint.setPathEffect(null);
        // Nested translucent strokes create a short red falloff, leaving the video center untouched.
        for(int n=16;n>=1;n--){
            int alpha=4+(16-n)*(16-n)/8;
            line(c,outline,weight+2*n*1.7f*d,(alpha<<24)|0xff0d25);
        }
        line(c,outline,weight+1.3f*d,0x96240009);
        line(c,outline,weight,0xff4c0410);
        paint.setPathEffect(dots);
        line(c,outline,weight*.54f,0xffd03640);
        paint.setPathEffect(null);
        if(portion>0){
            line(c,remaining,weight+6*d,0x44ff0420);
            line(c,remaining,weight,0xffff152b);
            line(c,remaining,weight*.34f,0xffff7970);
        }
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(0xffffd3ba);
        float origin=Math.max(weight*.5f,Math.min(Math.min(w,h)/2,tl));
        c.drawRoundRect(origin-d,0,origin+d,weight+1.4f*d,d,d,paint);
        if(portion>0&&measure.getPosTan(distance,tip,null)){
            paint.setStyle(Paint.Style.FILL);
            paint.setColor(0x66ff2640);c.drawCircle(tip[0],tip[1],5.5f*d,paint);
            paint.setColor(0xfffff1da);c.drawCircle(tip[0],tip[1],2.2f*d,paint);
        }
    }
}
