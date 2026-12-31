package studio.reartools;

/** Units are g and monotonic milliseconds. +Z is the front glass facing up.
 * Arm at rest. The back must finish facing up, at reading angle, away from an obstruction. */
final class LiftGesture {
    private long last=-1,rest=-1,moving=-1,settling=-1,blockUntil=-1;
    private boolean armed;
    private double x,y,z,baseZ;
    void reset(){last=rest=moving=settling=-1;armed=false;}
    private void disarm(){armed=false;moving=settling=rest=-1;}
    boolean sample(long now,double ax,double ay,double az,boolean near){
        double g=Math.sqrt(ax*ax+ay*ay+az*az);
        if(!Double.isFinite(g)||g<.44||g>2.05){reset();return false;}
        if(last<0||now-last>550||now<=last){
            reset();x=ax;y=ay;z=az;last=now;return false;
        }
        double k=1-Math.exp(-(now-last)/95.0);
        last=now;
        double dx=ax-x,dy=ay-y,dz=az-z;
        double change=Math.sqrt(dx*dx+dy*dy+dz*dz);
        x+=k*dx;y+=k*dy;z+=k*dz;
        if(now<blockUntil){disarm();return false;}
        if(!armed){
            // A face-down phone can cover its front proximity sensor on the table.
            boolean startPose=z<-.89||z>.16;
            if(startPose && change<.095 && Math.abs(g-1)<.12){
                if(rest<0)rest=now;
                if(now-rest>=400){armed=true;baseZ=z;}
            }else rest=-1;
            return false;
        }
        if(moving<0){
            if(change>.14||Math.abs(z-baseZ)>.14) moving=now;
            return false;
        }
        if(now-moving>2600){disarm();return false;}
        double horizontal=Math.sqrt(x*x+y*y);
        boolean reading=z<-.19 && z>-.973 && horizontal>.30 && Math.abs(z-baseZ)>.095;
        if(!near && reading && Math.abs(g-1)<.17 && change<.18){
            if(settling<0)settling=now;
            if(now-moving>=160 && now-settling>=145){
                disarm();blockUntil=now+3200;return true;
            }
        }else settling=-1;
        return false;
    }
}
