#pragma once
#include "Brain.hpp"
namespace bytepet {
struct Stop {
    Vec p;int mode=0;double size=1,halfWidth=0;
    int inward=0;
};
struct Cue {
    Act act;
    double len;
    Vec destination;
    double size=1;
};
struct World {
    Behavior mind;
    double wide=800,tall=500;
    static constexpr double floor=1.,earthGravity=9.8,pointsPerMeter=300.;
    double unitsPerMeter=pointsPerMeter/1.5;
    double acceleration()const{return earthGravity*unitsPerMeter;}
    void setDisplayScale(double pointsPerUnit){unitsPerMeter=pointsPerMeter/pointsPerUnit;}
    Vec home{230,floor},pos=home,from=home,dest=home,pointer{},prevMouse{},dragV{},dragFrom{},lastDrag{},vel{};
    double now=0,age=0,duration=2,startScale=1,scale=1,targetScale=1,walk=0,previousX=0;
    double variant=.5,settle=0,face=1,activeUntil=0,mouseAt=-100,nearAt=-80,quietUntil=0,boostUntil=0;
    double manualAt=0,visited=0,snoozing=0;
    bool held=false,established=false,sleep=false,awake=true,reduced=false,animated=true,roam=true,prank=false,storedArrow=false,loot=false,avoid=false;
    bool down=false,grabbed=false,save=false,profileChanged=false;
    int color=0,anchor=0,pets=0,aim=0,hitCount=0,missCount=0;
    Act act=Sit,lastChoice=Sit,story=Sit;
    double pressAt=-10,tapAt=-10,tapSide=1,push=0,pushV=0,wokeAt=-10,impact=0,dragLean=0;
    int zone=0;
    bool canPress()const{return !held&&!grabbed&&!anchor&&act!=Pounce&&act!=Fly&&act!=Land&&act!=Dizzy&&!sleep&&act!=Doze;}
    void press(Vec hit,Vec head){
        down=true;pressAt=now;dragV={};
        double x=hit.x*face,y=hit.y;
        tapSide=x>=head.x?1:-1;
        if(x< -17&&y<24&&x<head.x-18)zone=3;
        else if(y<7)zone=2;
        else if(y>max(9.,-head.y-13.))zone=1;
        else zone=4;
        if(canPress())pushV=15;
    }
    void release(bool twice,double elapsed){
        down=false;
        if(now-wokeAt<.5&&twice)return;
        bool soft=canPress()&&!twice&&toy==None;
        if(soft){
            push=max(push,.55);pushV=-6;tapAt=now;
        }
        if(soft&&elapsed>.48){
            pets++;profileChanged=true;activeUntil=now+13;manualAt=now;
            mind.touch(true,false,false,now);start(Nuzzle);variant=tapSide>0?.8:.2;return;
        }
        tap(zone==1,zone==2,zone==3,twice);
        if(soft&&(act==HighFive||act==Nuzzle||act==Wave||act==Smile))variant=tapSide>0?.8:.2;
    }
    Pose pose;
    std::deque<Cue> pending;
    std::vector<Stop> route;
    Stop ledge{};
    bool keepLedge=false;
    double clingUntil=0;
    Toy toy=None;Vec target{},startToy{},swipe{},tool{},bias{};
    double toyAge=0,spin=0,toySign=1,swoop=0,flight=0,experience=0;
    bool caught=false,launched=false;int style=0;
    bool returning=false;
    double fallHeight=0;
    bool grounded()const{return pos.y<=floor+1e-7;}
    bool inMotion()const{return held||grabbed||act==Fly||act==Pounce;}
    double jumpTime(Vec a,Vec b,bool chase)const{
        double high=max(a.y,b.y);
        double extra=chase?clamp(norm(b-a)*.25,18.,34.):clamp(norm(b-a)*.21,8.,72.);
        double top=high+min(extra,max(0.,tall-45-high));
        return max(.05,sqrt(2*(top-a.y)/acceleration())+sqrt(2*(top-b.y)/acceleration()));
    }
    explicit World(unsigned seed=std::random_device{}()):mind(seed){}
    double bound(double x)const{return clamp(x,36.,max(36.,wide-36));}
    Vec inside(Vec q)const{return {bound(q.x),clamp(q.y,floor,max(floor,tall-51))};}
    void resize(double width,double height){wide=max(96.,width);tall=max(76.,height);home={bound(home.x),floor};pos=inside(pos);}
    bool idle()const{return act==Sit&&story==Sit&&!held&&!sleep&&!grabbed;}
    bool atRest()const{return act==Sit||act==Loaf||act==Doze||act==Nap||act==Dizzy;}
    void set(Act a,double len,Vec end,double size=1.){
        act=a;age=0;duration=max(.045,len);from=pos;dest=end;variant=mind.rnd();
        if((a==Fly&&!held)||a==Pounce)duration=jumpTime(pos,end,a==Pounce);
        if(!held)vel={};
        startScale=scale;targetScale=size;previousX=pos.x;
        if((a==Walk||a==Stroll||a==ReturnHome||a==Fly||a==Pounce||a==Sneak||a==Mouse)&&fabs(dest.x-pos.x)>1)
            face=dest.x<pos.x?-1:1;
        if(a==Climb)face=dest.x>=pos.x?1:-1;
    }
    void still(Act a,double len){set(a,len,pos,scale);}
    void clear(){
        pending.clear();toy=None;story=Sit;route.clear();anchor=0;loot=false;held=false;
        sleep=false;launched=false;caught=false;vel={};aim=0;returning=false;impact=0;
    }
    void wait(double extra=0){
        story=Sit;loot=false;scale=1;
        double q=mind.rnd(3.9,10.6)*(now<activeUntil?.56:1)*(now<quietUntil?1.65:1);
        still(Sit,extra+q);
    }
    void reset(Vec q,bool hello=true){
        push=pushV=dragLean=0;tapAt=-10;
        clear();grabbed=down=false;pos=home={bound(q.x),floor};scale=1;face=pos.x>wide*.64?-1:1;
        if(hello){story=Wave;still(Wave,1.74);}else wait();
    }
    void queue(Act a,double len,Vec end={0,0},double z=1){pending.push_back({a,len,end,z});}
    void advance(){
        if(pending.empty()){wait();return;}
        Cue c=pending.front();pending.pop_front();
        set(c.act,c.len,c.destination.y?c.destination:pos,c.size);
    }
    void hop(Vec q,double z=1){
        queue(Prepare,.19,{},scale);
        queue(Fly,0,q,z);
        queue(Land,.23,q,z);
    }
    void goHome(){
        if(held||grabbed)return;
        if(!grounded()){drop({},true);return;}
        clear();story=ReturnHome;
        if(norm(home-pos)<1){pos=home;wait(2.5);return;}
        queue(ReturnHome,clamp(fabs(home.x-pos.x)/88,.34,6.),home);
        queue(Loaf,mind.rnd(2,4));advance();
    }
    void start(Act choice){
        if(inMotion())return;
        if(anchor||!grounded()){goHome();return;}
        clear();lastChoice=story=choice;
        double s=pos.x<wide*.5?1:-1;
        switch(choice){
            case Sit:wait();return;
            case Nap:sleep=true;still(Nap,86400);return;
            case Loaf:still(Loaf,mind.rnd(4.,10.));return;
            case Doze:queue(Yawn,1.65);queue(Doze,mind.rnd(10.,23.));queue(Stretch,2.04);break;
            case Knead:queue(Knead,mind.rnd(2.6,4.3));queue(Loaf,mind.rnd(2,6));break;
            case Stretch:queue(Stretch,mind.rnd(1.6,2.7));if(mind.chance(.55))queue(Wipe,1.67);break;
            case Wipe:queue(Wipe,mind.rnd(1.76,2.86));if(mind.chance(.45))queue(Sniff,1.29);break;
            case Sneeze:queue(Sniff,1.34);queue(Sneeze,.94);queue(Scare,.6);break;
            case ChaseTail:queue(Curious,1.32);queue(ChaseTail,1.82);queue(mind.chance(.42)?Roll:Wipe,1.72);break;
            case Flower:queue(Sniff,1.05);queue(Flower,3.2);queue(Sneeze,1.02);break;
            case HighFive:queue(HighFive,.93);queue(Smile,.79);break;
            case Tickle:queue(Tickle,.73);queue(mind.chance(.55)?ChaseTail:Curious,1.28);break;
            case Wave:queue(Wave,mind.rnd(1.33,1.96));break;
            case Stroll:{
                double dx=mind.rnd(40,99)*(mind.chance(.35)?-s:s);
                if(fabs(bound(pos.x+dx)-pos.x)<20)dx=-dx;
                Vec q{bound(pos.x+dx),pos.y};
                queue(Curious,1.03);queue(Walk,norm(q-pos)/mind.rnd(32,49),q);
                queue(mind.chance(.52)?Sniff:Knead,mind.rnd(1.24,2.43));queue(Loaf,mind.rnd(2.7,8.3));
                queue(ReturnHome,norm(q-home)/mind.rnd(39,52),home);break;}
            case Butterfly:case Feather:case Firefly:case Mouse:case Yarn:
                game(choice);return;
            case Roll:case Flop:queue(choice,choice==Roll?2.25:1.46);queue(mind.chance(.62)?Wipe:Yawn,1.42);break;
            case Fish:queue(Sniff,1.01);queue(Fish,2.4);queue(Wipe,1.6);break;
            case Star:queue(Star,2.52);queue(Bow,1.32);break;
            case Scare:queue(Scare,1.16);queue(Curious,1.5);break;
            default:still(choice,mind.rnd(1.4,2.37));return;
        }
        advance();
    }
    void game(Act choice){
        clear();story=lastChoice=choice;
        toy=choice==Yarn?Ball:choice==Mouse?Arrow:choice==Firefly?Glow:choice==Feather?Plume:Moth;
        toyAge=spin=0;style=mind.chance(.46);mind.energy=max(.06,mind.energy-.14);
        toySign=(pos.x<wide*.5?1.:-1.);
        if(pos.x>190&&pos.x<wide-190)toySign=mind.chance(.5)?1:-1;
        if(toy==Arrow&&fabs(pointer.x-pos.x)>50&&pointer.x>40&&pointer.x<wide-40)toySign=pointer.x>pos.x?1:-1;
        face=toySign;double dist=mind.rnd(69,123);
        Vec q={bound(pos.x+dist*toySign),pos.y};
        tool={bound(q.x+toySign*25),min(tall-13,pos.y+(toy==Ball?7:mind.rnd(12,33)))};
        startToy={bound(pos.x+toySign*mind.rnd(110,191)),min(tall-15.,pos.y+(toy==Ball?7.:mind.rnd(55,95)))};
        if(toy==Arrow&&norm(pointer-startToy)<126)startToy=pointer;
        bias={mind.rnd(-1.,1.),mind.rnd(-1.,1.)};
        target=startToy;
        still(Curious,mind.rnd(.46,.83));
    }
    void gameStep(double dt){
        toyAge+=dt;
        Vec last=target;
        double T=toyAge;
        if(!launched){
            double k=ease(T/1.92);
            target=startToy*(1-k)+tool*k;
            if(toy!=Ball){
                target.x+=12*sin(4.2*T)*(1-.8*k);target.y+=(10*cos(6.6*T)+6*sin(T*3.36))*(1-.72*k);
            }else target.x+=15*sin(4.4*T)*(1.-k);
            if(norm(pointer-target)<19&&now-mouseAt<.16)bias.x=clamp(bias.x+dt*4,-1.,1.8);
        }else{
            double f=(now-swoop)/flight;
            if(caught){
                target=pos+Vec{face*14,10};
                if(f>1.09){toy=None;if(story==Mouse){loot=true;storedArrow=true;}return;}
            }else{
                double k=ease(f/.78);
                target=swipe*(1.-k)+tool*k;
                target.x+=toySign*(12*bias.x*ramp(f,.45,.84)+54*ramp(f,.87,1.54));
                target.y+=toy==Ball?3*sin(f*3.):(12*bias.y*ramp(f,.56,.85)+45*ramp(f,.9,1.55));
                if(act==Pounce&&f>.61&&f<.995){
                    Vec paw=pos+Vec{face*26,4};
                    if(norm(paw-target)<(toy==Ball?12.:9.)){caught=true;hitCount++;}
                }
                if(f>1.55){toy=None;missCount++;return;}
            }
        }
        target.x=clamp(target.x,11.,wide-11.);target.y=clamp(target.y,9.,tall-12);
        spin+=(target.x-last.x)/7.;
    }
    void nextGame(){
        if(act==Curious){
            double k=toySign*mind.rnd(21,36);
            set(Sneak,mind.rnd(.6,.88),{bound(pos.x+k),pos.y});return;
        }
        if(act==Sneak){still(Wiggle,mind.rnd(.36,.67));return;}
        if(act==Wiggle){
            swipe=target;Vec q{bound(swipe.x-toySign*23.),pos.y};
            flight=jumpTime(pos,q,true);
            launched=true;swoop=now;
            set(Pounce,flight,q);
            tool=q+Vec{face*26,toy==Ball?10.:18.};return;
        }
        if(act==Pounce){still(Land,.23);return;}
        if(act==Land){
            still(caught?(story==Yarn?Roll:story==Firefly?Bow:Smile):(story==Feather?Sneeze:Scare),story==Yarn?1.8:1.05);return;
        }
        toy=None;story=ReturnHome;
        queue(caught?(mind.chance(.5)?Wave:Wipe):(mind.chance(.5)?Sniff:Curious),1.46);
        queue(ReturnHome,max(.52,norm(pos-home)/mind.rnd(51,72)),home);
        queue(caught?Loaf:Wipe,2.14);advance();
    }
    bool visiting()const{return anchor!=0;}
    bool onWindow()const{return anchor>=2&&ledge.inward!=0;}
    bool perched()const{return onWindow()&&(act==Loaf||act==Peek||act==Knead||act==Hang||act==Smile);}
    void restOnWindow(){
        pos=ledge.p;scale=ledge.size;
        if(!clingUntil)clingUntil=now+mind.rnd(18,32);
        if(!keepLedge&&now>=clingUntil){goHome();return;}
        if(anchor==3){still(Hang,2.8);return;}
        if(act==Loaf)still(mind.chance(.36)?Knead:Peek,mind.rnd(2.1,3.5));
        else still(Loaf,mind.rnd(4.3,8.7));
    }
    void launchToRim(){
        const Vec q=ledge.p;
        set(Fly,0,q,ledge.size);
        // Solve a single ballistic arc, reserving headroom at the apex.
        double ceiling=tall-46*ledge.size;
        double crest=max(pos.y,q.y);
        double extra=anchor==3?0.:clamp(norm(q-pos)*.105,12.,34.)*ledge.size;
        double apex=crest+clamp(ceiling-crest,0.,extra);
        duration=max(.08,sqrt(2*(apex-pos.y)/acceleration())+sqrt(2*(apex-q.y)/acceleration()));
    }
    void nextLedge(){
        if(act==Prepare){launchToRim();return;}
        if(act==Fly&&anchor==2){pos=ledge.p;scale=ledge.size;still(Land,.19);return;}
        restOnWindow();
    }
    void mount(Stop q,bool keep,bool onTop=false,bool fromSide=false){
        clear();grabbed=down=false;push=pushV=dragLean=0;tapAt=-10;
        ledge=q;anchor=q.mode;story=Peek;keepLedge=keep;clingUntil=0;
        face=abs(q.p.x-pos.x)>1?(q.p.x>pos.x?1:-1):q.inward;
        if(onTop){pos=q.p;scale=q.size;still(Land,.19);return;}
        if(fromSide){launchToRim();return;}
        scale=1;still(Prepare,.16);
    }
    void follow(Stop q){
        if(!onWindow())return;
        auto old=ledge;ledge=q;anchor=q.mode;
        if(act==Prepare)return;
        if(act==Fly){dest=q.p;targetScale=q.size;return;}
        scale=startScale=targetScale=q.size;
        if(old.mode!=q.mode){pos=q.p;still(anchor==3?Hang:Loaf,3.);return;}
        pos=from=dest=q.p;
    }
    void visit(std::vector<Stop> stops){
        if(stops.empty()||inMotion()||!grounded())return;
        if(stops.front().mode>1&&stops.front().inward){mount(stops.front(),false);return;}
        clear();route=std::move(stops);anchor=route.front().mode;story=Peek;
        double before=scale;
        for(auto q:route){
            double s=q.p.x>wide/2?-1:1;
            if(q.mode==1){
                double edge=q.halfWidth>0?q.halfWidth:26*q.size;
                Vec base{q.p.x+s*(edge+15*q.size),max(floor,q.p.y-55*q.size)};
                Vec up{q.p.x+s*(edge+11*q.size),max(floor,q.p.y-22*q.size)};
                queue(Prepare,.24,{},before);
                queue(Fly,0,base,q.size);
                queue(Climb,.84,up,q.size);queue(Fly,0,q.p,q.size);queue(Land,.24,q.p,q.size);
                queue(Peek,mind.rnd(2.,3.05),q.p,q.size);
                before=q.size;
            }else{
                hop(q.p,q.size);queue(q.mode==2?Loaf:Hang,mind.rnd(5.,10.),q.p,q.size);
            }
        }
        advance();
    }
    void tap(bool head,bool paw,bool tail,bool twice=false){
        if(sleep||act==Doze||act==Nap||act==Dizzy){
            wokeAt=now;clear();activeUntil=now+6;start(Stretch);return;
        }
        if(perched()){
            if(twice){goHome();return;}
            if(anchor==2){still(Smile,.86);pets++;profileChanged=true;}
            return;
        }
        if(inMotion()||(act==Land&&impact>0))return;
        if(anchor){goHome();return;}
        if(toy!=None){if(twice)goHome();return;}
        if(twice){invite();return;}
        if(act==Fly||act==Land||act==Pounce||act==Carry)return;
        pets++;profileChanged=true;activeUntil=now+mind.rnd(9,23);
        Act b=mind.touch(head,paw,tail,now);
        if(storedArrow&&head){storedArrow=false;start(Wave);loot=true;}
        else start(b);
        if(norm(pos-home)>3)queue(ReturnHome,max(.5,norm(pos-home)/54),home);
        manualAt=now;
    }

    void invite(Act a=Sit){
        if(inMotion())return;
        if(anchor){goHome();return;}
        if(a==Sit){
            Act choices[]={Butterfly,Yarn,Feather,Firefly};
            do a=choices[int(mind.rnd(0,4))];while(a==lastChoice);
        }
        activeUntil=now+21;manualAt=now;start(a);
    }
    void beginDrag(){
        clear();scale=1;grabbed=true;push=pushV=dragLean=0;tapAt=-10;dragV={};still(Carry,36000);
    }
    void finishDrop(){
        bool back=returning;
        held=false;returning=false;vel={};pos.y=floor;
        if(!back){home=pos;save=true;}
        still(Land,impact?.31:.23);
        if(back){
            story=ReturnHome;
            if(abs(home.x-pos.x)>.01)queue(ReturnHome,clamp(abs(home.x-pos.x)/88,.32,6.),home);
            return;
        }
        if(impact){queue(Dizzy,30.);queue(Stretch,1.47);}
        else if(fallHeight>unitsPerMeter*.8){queue(Scare,.68);queue(Stretch,1.47);}
        else queue(mind.chance(.5)?Smile:Stretch,1.29);
    }
    void drop(Vec speed,bool back=false){
        grabbed=down=false;clear();activeUntil=now+9;manualAt=now;
        returning=back;pos=back?Vec{bound(pos.x),max(floor,pos.y)}:inside(pos);fallHeight=pos.y-floor;
        // Releasing the grab removes support. Only deliberate jumps have a launch impulse.
        vel.x=abs(speed.x)<.32*unitsPerMeter?0:clamp(speed.x,-8.5*unitsPerMeter,8.5*unitsPerMeter);
        vel.y=grounded()?0:clamp(speed.y,-8.5*unitsPerMeter,0.);
        if(vel.x!=0)face=vel.x<0?-1:1;
        if(grounded()&&!vel.x){finishDrop();return;}
        held=true;still(grounded()?Skid:Fly,5.);
    }
    void horizontal(double dt,bool contact){
        // Split at the exact wall time, with Coulomb friction only on the floor.
        double a=contact?.78*acceleration():0.;
        while(dt>1e-10&&abs(vel.x)>1e-9){
            double sign=vel.x>0?1.:-1.,v=abs(vel.x);
            double t=contact?min(dt,v/a):dt;
            double dx=t*(v-.5*a*t);
            double edge=sign>0?wide-36:36,d=max(0.,(edge-pos.x)*sign);
            if(dx+1e-9<d){
                pos.x+=sign*dx;
                vel.x=sign*max(0.,v-a*t);
                break;
            }
            double incoming=sqrt(max(0.,v*v-2*a*d));
            dt-=2*d/(v+incoming);
            pos.x=edge;
            if(incoming>=1.65*unitsPerMeter&&!impact){
                face=sign;impact=clamp(incoming/(7.4*unitsPerMeter),.35,1.);
                still(Bonk,.075+.038*impact);
            }
            vel.x=incoming<.4*unitsPerMeter?0.:-sign*.21*incoming;
        }
        if(abs(vel.x)<1e-7)vel.x=0;
    }
    void gravity(double dt){
        double g=acceleration();
        if(!grounded()){
            double h=pos.y-floor;
            double hit=2*h/(sqrt(vel.y*vel.y+2*g*h)-vel.y);
            double t=min(dt,hit);
            horizontal(t,false);
            pos.y+=t*(vel.y-.5*g*t);vel.y-=g*t;
            dt-=t;
            if(t>=hit||grounded()){
                pos.y=floor;vel.y=0;
                if(act==Fly&&vel.x)still(Skid,1.);
            }
            if(returning)scale=mix(startScale,1.,ease(1.-(pos.y-floor)/max(.00001,fallHeight)));
        }
        if(grounded())horizontal(dt,true);
        if(act==Bonk&&age>=duration)still(Recoil,.12);
        if(grounded()&&!vel.x&&act!=Bonk&&!(act==Recoil&&age<.05))finishDrop();
    }
    void end(){
        if(onWindow()){nextLedge();return;}
        if(story==Butterfly||story==Mouse||story==Firefly||story==Feather||story==Yarn){nextGame();return;}
        if(!pending.empty()){if(act==Dizzy)impact=0;advance();return;}
        if(anchor){goHome();return;}
        if(sleep){still(Nap,86400);return;}
        if(act==Sit){
            bool quiet=now<quietUntil||reduced;
            bool free=!quiet&&roam&&home.y<floor+6;
            Act a=mind.choose(now,quiet,free,prank,now-mouseAt<.35&&norm(pointer-pos)<65);
            start(a);return;
        }
        if(norm(pos-home)>.6){goHome();return;}wait();
    }
    void step(double dt,Vec mouse,bool busy=false){
        if(held&&dt>.08){
            double left=min(dt,3.);
            while(left>.04){step(.04,mouse,busy);left-=.04;}
            step(left,mouse,busy);return;
        }
        dt=clamp(dt,0.,.08);now+=dt;age+=dt;
        bool pressed=down&&canPress();
        int n=max(1,int(ceil(dt*120.)));
        for(int i=0;i<n;i++){
            pushV+=((pressed?.92:0)-push)*475*dt/n-pushV*24*dt/n;
            push+=pushV*dt/n;
        }
        dragLean+=((grabbed?clamp(dragV.x*.0013,-1.,1.):0)-dragLean)*(1.-exp(-12*dt));
        if(grabbed)dragV=dragV*exp(-dt*5.5);
        double travel=norm(pointer-mouse);
        if(travel>.2)mouseAt=now;
        prevMouse=pointer;pointer=mouse;
        bool near=norm(mouse-pos-Vec{0,24})<64;
        if(busy||travel>42)quietUntil=now+mind.rnd(1.7,3.4);
        if(busy&&!grabbed&&(anchor==1||toy!=None||story==Stroll)&&now-manualAt>1)goHome();
        if(!busy&&!grabbed&&!down&&near&&travel>.1&&now-nearAt>18&&idle()&&age>2&&now>quietUntil&&!reduced){
            nearAt=now;mind.curiosity=.94;start(mind.chance(.62)?Curious:Smile);
        }
        if(held)gravity(dt);
        else if(pressed&&toy==None){age-=dt;}
        else if(!grabbed){
            double v=sat(age/duration);double m=v;
            if(act==Walk||act==Stroll||act==Sneak||act==ReturnHome||act==Mouse){
                m=v<.15?v*v/.255:v>.85?1-(1-v)*(1-v)/.255:(v-.075)/.85;
            }
            if(act==Climb&&!onWindow()){
                double step=v*4;
                m=(floorFn(step)+.45*fmod(step,1.)+.55*ease(fmod(step,1.)))/4;
                walk=step*.5;
            }
            pos=from+(dest-from)*m;
            scale=mix(startScale,targetScale,ease(v));
            if(act==Pounce||act==Fly){
                double g=acceleration(),t=v*duration;
                double launch=(dest.y-from.y)/duration+.5*g*duration;
                pos.y=v>=1?dest.y:from.y+t*(launch-.5*g*t);
                vel.y=launch-g*t;
            }
            if(act==Walk||act==Stroll||act==Sneak||act==ReturnHome||act==Mouse)
                walk+=fabs(pos.x-previousX)/23.2;
            previousX=pos.x;
            if(toy!=None)gameStep(dt);
            if(v>=1)end();
        }
        double z=(act==Loaf||act==Nap||act==Peek||act==Dizzy||(act==Land&&impact>0)||act==Wiggle||act==Prepare||(onWindow()&&act==Land))?1:0;
        settle+=clamp(z-settle,-dt*4.6,dt*4.6);
        pose={};pose.time=now;pose.age=age;pose.len=duration;pose.act=act;pose.left=face<0;
        pose.stride=walk;pose.velocity=vel.y;pose.palette=color;
        pose.lean=dragLean;pose.loot=loot;pose.variant=variant;pose.calm=reduced;
        pose.settle=settle;pose.push=push;pose.touchArea=zone;pose.touchSide=tapSide;
        pose.touchAge=now-tapAt;pose.pressure=pressed?now-pressAt:0;pose.impact=impact;pose.grounded=grounded();
        pose.onPane=onWindow();
        Vec goal=toy==None?mouse:target;
        mind.update(now,dt,pose,goal-pos-Vec{0,25},toy!=None||(near&&now-mouseAt<1.6));
    }
    static double floorFn(double v){return std::floor(v);}
};
}
