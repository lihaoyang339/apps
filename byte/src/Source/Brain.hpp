#pragma once
#include "Toys.hpp"
#include <deque>
#include <random>
#include <utility>
namespace bytepet {
struct Behavior {
    std::mt19937 gen;
    explicit Behavior(unsigned seed=std::random_device{}()):gen(seed){}
    double rnd(double a=0,double b=1){return a+(b-a)*std::generate_canonical<double,32>(gen);}
    bool chance(double v){return rnd()<v;}
    double energy=.74,trust=.12,curiosity=.38,night=0,arousal=0;
    double blinkAt=2.1,earAt=.82,lookAt=1.8,blinkSpan=.2;
    double gaze=0,up=0,angle=0,want=0,vertical=0,tilt=0;
    int earSide=1,series=0;
    double tailAt=1.4,tailTime=1,tailRate=1,tailSide=1;
    double cool[Count]={};
    std::deque<Act> history;
    int times[Count]={};
    bool recent(Act a){return std::find(history.begin(),history.end(),a)!=history.end();}
    void remember(Act a,double t,double delay){
        history.push_back(a);if(history.size()>5)history.pop_front();cool[a]=t+delay;times[a]++;
    }
    Act choose(double now,bool quiet,bool free,bool canPrank,bool near){
        struct Pick{Act a;double score;double delay;};
        double joy=energy+.55*arousal,rest=1-energy+night*.3,bond=trust*.75;
        Pick options[]={
            {Wipe,1.3+rest,38},{Yawn,.35+rest*2,47},{Knead,1.1+bond,36},
            {Doze,.12+rest*1.55,90},{Curious,.9+curiosity+near*.75,25},{Sniff,1.+near*.5,24},
            {Loaf,1.5+rest,35},{Stretch,.75+rest,36},{ChaseTail,.46+joy*.9,51},
            {Flop,.3+bond,82},{Sneeze,.34,135},{Scare,.18,142},
            {Flower,.31,175},{Star,.17,176},{Fish,.16,210},{Wave,.3+near*(.2+bond),65},
            {Bow,.08+bond*.3,125},{Roll,.5+bond,65},{Smile,.25+near*bond,54},
            {Stroll,free?1.05+joy:0,45},{Butterfly,free?.28+joy*.56:0,124},
            {Yarn,free?.23+joy*.34:0,115},{Feather,free?.25+joy*.3:0,112},
            {Firefly,free?.14+night*.65:0,154},{Mouse,canPrank&&free?.19+.28*arousal:0,170}
        };
        double total=0,delay=0;Act result=Sit;
        for(auto p:options){
            if(recent(p.a)||cool[p.a]>now||p.score<=0)continue;
            if(quiet&&p.a!=Loaf&&p.a!=Knead&&p.a!=Doze&&p.a!=Wipe&&p.a!=Yawn&&p.a!=Sniff)continue;
            double score=p.score/(1.+.09*times[p.a]);
            total+=score;if(rnd()*total<score){result=p.a;delay=p.delay;}
        }
        if(result!=Sit)remember(result,now,delay);
        return result;
    }
    void update(double t,double dt,Pose &p,Vec to,bool attentive){
        curiosity=max(.12,curiosity-dt*.007);arousal=max(0.,arousal-dt*.018);
        energy=clamp(energy+dt*(p.act==Nap||p.act==Doze?.028:.0018),.05,1.);
        if(t>blinkAt+blinkSpan){
            blinkAt=t+(series?.12:rnd(1.95,6.3));series=series?0:chance(.14);
            blinkSpan=rnd(.13,.26)+night*.065;
        }
        if(t>earAt+.46){earAt=t+rnd(1.8,7.1);earSide=chance(.5)?1:-1;}
        if(t>lookAt){want=rnd(-.9,.9);vertical=rnd(-.63,.64);tilt=chance(.33)?rnd(-.085,.085):0;lookAt=t+rnd(1.1,4.9);}
        double k=1-exp(-dt*10);
        gaze+=((attentive?clamp(to.x/38.,-1.,1.):want)-gaze)*k;
        up+=((attentive?clamp(-to.y/34.,-1.,1.):vertical)-up)*k;
        angle+=((attentive?gaze*.075:tilt)-angle)*(1-exp(-dt*4.3));
        p.gaze=gaze*(p.left?-1:1);p.up=up;p.tilt=angle*(p.left?-1:1);
        double blink=sat((t-blinkAt)/blinkSpan);
        p.blink=sin(pi*blink);
        if(t>tailAt+tailTime){
            tailAt=t+rnd(1.2,5.8);tailTime=rnd(.67,1.76);tailRate=chance(.32)?2:1;tailSide=chance(.6)?1:-1;
        }
        double pulse=sat((t-tailAt)/tailTime);
        p.flick=tailSide*sin(twopi*pulse*tailRate)*sin(pi*pulse);
        double a=sat((t-earAt)/.46),f=sin(a*2*pi)*sin(pi*a)*.85;
        p.ear=earSide==1?f:0;p.ear2=earSide<0?f:0;
    }
    Act touch(bool head,bool paw,bool tail,double t){
        curiosity=1;arousal=.92;trust=min(1.,trust+.026);energy=min(1.,energy+.038);
        const std::array<Act,5> a=head?std::array<Act,5>{Nuzzle,Smile,Wipe,Wave,Bow}:
            paw?std::array<Act,5>{HighFive,Knead,Wave,Roll,Nuzzle}:
            tail?std::array<Act,5>{Tickle,ChaseTail,Scare,Curious,Flop}:
            std::array<Act,5>{Roll,Flop,Nuzzle,Knead,Smile};
        Act chosen=a[0];
        int available=0;
        for(Act b:a)if(!recent(b)&&(b!=Bow||trust>.36)){
            if(!available&&b==a[0]){chosen=b;available=1;break;}
            if(rnd()*(++available)<1)chosen=b;
        }
        if(!available)for(Act b:history){
            if(std::find(a.begin(),a.end(),b)!=a.end()&&(b!=Bow||trust>.36)){chosen=b;break;}
        }
        remember(chosen,t,22);return chosen;
    }
};
}
