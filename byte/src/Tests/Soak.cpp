#include "../Source/World.hpp"
#include <cstdio>
#include <set>
#include <cassert>
using namespace bytepet;
const char *names[]={"Sit","Smile","Blink","Nuzzle","Wave","Wipe","Yawn","Knead","Loaf","Nap","Sniff","Stretch","Walk","Wiggle","Prepare","Fly","Land","Carry","Hang","Climb","Dizzy","Roll","Pounce","Flower","Star","Bow","Curious","Scare","Sneeze","Sneak","Peek","Mouse","Butterfly","Firefly","Yarn","Feather","ReturnHome","ChaseTail","Stroll","Flop","Doze","Fish","Bonk","Recoil","HighFive","Tickle","Skid"};
static_assert(std::size(names)==Count);
int main(){
    World w(3456);
    std::set<int> seen;
    Kitty kitten;
    double last=0,stall=0;int n=0;
    for(int k=0;k<60*60*60*6;k++){
        w.step(1./60.,{500,222});
        assert(w.pos.x>=35&&w.pos.x<=w.wide-34&&w.pos.y>=w.floor-.01&&w.pos.y<=w.tall);
        seen.insert(w.act);
        if(w.age==0){
            n++;stall=max(stall,w.now-last);last=w.now;
            if(k<60*230)printf("%.1f:%s ",w.now,names[w.act]);
        }
        if(k%1101==0){kitten.paint(w.pose);}
    }
    printf("\nSix hours: %d changes, %zu states, longest %.2fs, catches %d, misses %d.\n",n,seen.size(),stall,w.hitCount,w.missCount);
    assert(stall<35&&n>1400&&w.hitCount>0&&w.missCount>0);
    for(int i=0;i<Count;i++)if(w.mind.times[i])printf("%s=%d ",names[i],w.mind.times[i]);
    puts("");
    for(int i=0;i<150;i++){
        World a(i);a.reset({50.,6.},false);
        a.visit({{{644,56},1,.5},{{644,110},1,.5}});
        for(int j=0;j<1500;j++)a.step(1./60,{0,0});
        assert(!a.visiting()&&a.scale==1);
        a.beginDrag();a.drop({-1510,366});
        for(int j=0;j<180;j++)a.step(1./60,{0,0});
        assert(a.act==Dizzy);
        a.tap(true,false,false,true);assert(a.act==Stretch);
        a.start(Nap);for(int j=0;j<500;j++)a.step(1./60,{12,44});
        assert(a.act==Nap);a.tap(true,false,false);assert(!a.sleep);
    }
    puts("Route, flick, double tap, sleep OK");
}
