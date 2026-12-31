package studio.reartools;

/** Accept a single deliberate left swipe from the right-hand grip. No global gesture listener. */
final class EdgeSwipe {
    private boolean tracking;
    private float x,y,width;
    private long down;
    void start(float x,float y,long ms,float width){this.x=x;this.y=y;this.width=width;down=ms;tracking=width>0;}
    void cancel(){tracking=false;}
    boolean update(float x,float y,long now,int fingers,boolean up){
        if(!tracking)return false;
        float dx=this.x-x,dy=Math.abs(this.y-y);
        if(fingers!=1||now<down||now-down>950||dx<-.024*width||dy>.15*width){cancel();return false;}
        if(!up)return false;
        cancel();return dx>.108*width&&dx>dy*1.65;
    }
}
