#include "../Source/World.hpp"
#include <cassert>
#include <cstdio>
#include <set>
using namespace bytepet;
int main(){
    Vec off{0,0};
    auto tick=[&](World &w,int n){while(n--)w.step(1./60.,off);};
    int throws=0;
    for(int side:{-1,1})for(int speed:{520,750,1120,1600})for(int hz:{30,60,120})for(double y:{World::floor,46.,193.,401.}){
        World w(88);
        w.reset({side<0?148.:652.,y},false);w.beginDrag();
        w.pos={side<0?78.:722.,y};
        w.drop({side*double(speed),60});
        Act order[]={Bonk,Recoil,Land,Dizzy};int n=0;Kitty cat;int lastY=0;
        assert(w.act==(y==w.floor?Skid:Fly));
        for(int f=0;f<3*hz;f++){
            w.step(1./hz,off);
            assert(w.pos.x>=36&&w.pos.x<=w.wide-36&&w.pos.y>=w.floor&&w.pos.y<=w.tall-51);
            double t=(f+1.)/hz;
            assert(abs(w.pos.y-max(w.floor,y-.5*w.acceleration()*t*t))<1e-6);
            if(w.act==Bonk)assert(w.vel.x*side<=0&&w.face==side);
            if(n<4&&w.act==order[n])n++;
            if((w.act==Land||w.act==Dizzy)&&(w.act==Land||w.age<.28)){
                cat.paint(w.pose);int y=I(cat.head.y);
                assert(y>=-18&&y<=-11);
                if(lastY)assert(abs(lastY-y)<=2);
                lastY=y;
                int visible=0;for(auto p:cat.px)if((p>>24)>180)++visible;
                assert(visible>680);
            }
        }
        assert(n==4&&w.act==Dizzy&&w.home.y==w.floor);
        assert(side==1?w.pos.x<w.wide-36:w.pos.x>36);
        w.press({0,17},{0,-17});tick(w,4);w.release(false,.06);tick(w,4);
        w.press({0,17},{0,-17});tick(w,4);w.release(true,.06);
        assert(w.act==Stretch&&w.toy==None&&!w.held);
        throws++;
    }
    for(int side:{-1,1}){
        World w(91);w.reset({390,6},false);w.face=side;
        Vec head{0,-28};
        auto click=[&](Vec p){w.press({p.x*w.face,p.y},head);tick(w,5);assert(w.pose.push>.5);w.release(false,.087);};
        click({7,3});assert(w.act==HighFive&&w.tapSide==1);tick(w,120);
        click({-24,15});assert(w.act==Tickle);tick(w,120);
        click({-7,27});assert(w.act==Nuzzle&&w.tapSide==-1);tick(w,170);
        click({3,10});assert(w.act==Roll);tick(w,260);
        w.press({0,28},head);tick(w,52);assert(w.pose.pressure>.78);w.release(false,.85);assert(w.act==Nuzzle);
        tick(w,150);std::set<Act> actions;
        for(int k=0;k<13;k++){click({3,27});actions.insert(w.story);tick(w,130);}
        assert(actions.size()>=4);click({3,27});w.press({0,28},head);w.release(true,.086);assert(w.toy!=None);
        w.beginDrag();w.drop({0,0});assert(w.act==Land&&!w.held);tick(w,155);
        w.beginDrag();w.drop({side*1350.,0});tick(w,2400);assert(!w.held&&w.act!=Dizzy);
    }
    World w(7);w.resize(1280,745);w.reset({1037,6},false);
    w.visit({{{1241,161},1,2./3.,26.4},{{1241,254},1,2./3.,26.4},{{1169,347},1,2./3.,26.4}});
    int stops=0;bool perched=false;
    for(int k=0;k<1400;k++){
        w.step(1./60.,off);
        if(w.act==Peek&&!perched)stops++;
        perched=w.act==Peek;
        if(stops&&w.anchor)assert(fabs(w.scale-2./3.)<.001);
    }
    assert(stops==3&&w.anchor==0&&w.scale==1);
    printf("%d throws passed. Continuous low landing, opaque sprite, head, paw, belly, tail, hold, double tap, recovery and %d perches OK.\n",throws,stops);
}
