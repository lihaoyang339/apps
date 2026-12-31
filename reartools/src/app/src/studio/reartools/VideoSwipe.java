package studio.reartools;

/** A single pointer moving vertically through the video area, in rear display pixels. */
final class VideoSwipe {
    private boolean tracking;
    private float anchorX,anchorY,minTravel;
    void begin(float x,float y,float height) {
        tracking=height>0;
        anchorX=x;anchorY=y;minTravel=.18f*height;
    }
    void cancel(){tracking=false;}
    int finish(float x,float y) {
        if(!tracking)return 0;
        tracking=false;
        float dx=x-anchorX,dy=y-anchorY;
        if(Math.abs(dy)<minTravel || Math.abs(dy)<=1.35f*Math.abs(dx))return 0;
        return dy<0?1:-1;
    }
}
