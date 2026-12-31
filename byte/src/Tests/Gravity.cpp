#include "../Source/World.hpp"
#include <cassert>
#include <cstdio>
using namespace bytepet;
int main(){
    Vec away{0,0};int count=0;double worst=0;
    for(double scale:{1.,1.5,2.,2.5,3.})for(double hz:{24.,30.,60.,90.,120.,144.})
    for(double h:{0.,.001,.21,1.,2.9})for(double x:{-8.,-2.,0.,1.4,7.8})
    for(double speed:{-4.,0.,4.}){
        World w(1);
        w.resize(1920./scale,1118./scale);w.setDisplayScale(scale);
        double m=w.unitsPerMeter;
        w.reset({w.wide*.5,w.tall*.6},false);assert(w.grounded());
        w.beginDrag();w.pos.y=w.floor+h*m;w.drop({x*m,speed*m});
        for(int i=1;i<=int(2*hz);i++){
            double before=w.pos.y;
            double t=i/hz;
            w.step(1./hz,away);
            double y=max(0.,h+min(0.,speed)*t-4.9*t*t);
            double err=fabs((w.pos.y-w.floor)/m-y);worst=max(worst,err);
            assert(err<1e-8&&w.pos.y<=before+1e-8);
            assert(w.pos.x>=36&&w.pos.x<=w.wide-36);
            assert(w.home.y==w.floor);
            if(w.grounded())assert(w.vel.y==0);
        }
        assert(w.grounded()&&!w.held&&w.home.x==w.pos.x);
        count++;
    }
    World w(3);w.reset({340,250},false);
    w.beginDrag();w.pos.y=w.floor+w.unitsPerMeter;w.drop({});
    w.step(.375,away);assert(abs(w.pos.y-w.floor-(1-4.9*.375*.375)*w.unitsPerMeter)<1e-7);
    w.step(.2,away);assert(w.grounded()&&!w.held);
    w.beginDrag();w.drop({220,800});
    for(int i=0;i<100;i++){w.step(1./60,away);assert(w.grounded());}
    assert(fabs(w.pos.x-(340+220.*220/(2*.78*w.acceleration())))<1e-7);
    w.visit({{{544,203},1,.68,28}});
    for(int i=0;i<450&&w.act!=Peek;i++)w.step(1./60,away);
    assert(w.act==Peek);
    w.goHome();
    for(int i=0;i<440;i++){
        double y=w.pos.y;
        w.step(1./60,away);assert(w.pos.y<=y+1e-7);
        if(w.act==ReturnHome)assert(w.grounded());
    }
    assert(w.grounded()&&w.scale==1&&norm(w.pos-w.home)<.001);
    printf("%d trajectories, worst error %.3g m. Ground friction, lost support and long frames OK.\n",count,worst);
}
