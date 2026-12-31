#include "../Source/Acting.hpp"
#include <cstdio>
using namespace bytepet;
int main(){
    Act acts[]={Sit,Curious,Nuzzle,Wave,Walk,Nap,Loaf,Stretch,Fly,Carry,Wipe,Flower,Roll,Hang,Dizzy,Scare,Smile,Star,Knead,Climb};
    for(int i=0;i<20;i++){
        Kitty k;Pose p;p.act=acts[i];p.age=1.32;p.len=2.6;p.time=i*1.1;p.stride=.71;p.variant=.76;p.palette=i%4;
        k.paint(p);for(int y=-60;y<6;y++)for(int x=-42;x<42;x++){
            auto pix=k.get(x,y);auto bg=(i/4%2)?0xfff6efe6:0xff25233b;
            if((pix>>24)<225)pix=(pix&&i/4%2==0)?0xffa89da6:bg;fwrite(&pix,4,1,stdout);
        }
    }
}
