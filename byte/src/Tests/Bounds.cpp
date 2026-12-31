#include "../Source/World.hpp"
#include <cassert>
#include <cstdio>
using namespace bytepet;
int main(){
    Kitty k;Trinket tr;
    int frames=0,edges=0;
    for(int j=0;j<Count;j++){
        for(int i=0;i<90;i++){
            Pose p;p.act=Act(j);p.stride=i/44.;p.len=1.5;p.age=i/60.;p.time=(j*90+i)/60.;
            p.left=(j%2);p.variant=j%2;p.gaze=sin(i*.22);p.ear=sin(i*.47);p.up=sin(i*.04);p.settle=(p.act==Nap||p.act==Loaf||p.act==Peek);
            k.paint(p);
            int count=0;
            for(int y=0;y<H;y++)for(int x=0;x<W;x++)if(k.px[y*W+x]>>24>170){
                if(x<2||x>=W-2||y==0||y==H-1)edges++;count++;
            }
            frames++;assert(count>510);
            tr.paintToy(Toy(1+i%5),p.time,p.age*2,i%2,i%7==0);
        }
    }
    printf("Checked %d poses and toy frames, clipped pixels %d\n",frames,edges);
    assert(edges==0);
}
