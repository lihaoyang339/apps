#pragma once
#include "Pixel.hpp"
namespace bytepet {
inline void Kitty::paint(Pose p){
    px.fill(0);flip=p.left;scarf=cloth[p.palette%4];
    const auto a=p.act;const double t=p.time,u=p.age,L=max(.05,p.len),v=sat(u/L);
    const double e=bump(v,0,.17,.82,1),w=sin(pi*v),g=sin(t*2.1+.47*sin(t*1.7));
    double tilt=p.tilt,gx=p.gaze,gy=p.up,blink=p.blink,l=p.ear,r=p.ear2,breath=g*.64;
    double tuck=0,bend=0,bob=0,reach=0,fidget=0,spread=0,foot=0;
    double wag=.25*sin(t*1.09+.4*sin(t*.85))+.84*p.flick;
    double tw=.2*sin(t*1.52)+.76*p.flick,wrap=0,show=0;
    double dt=t-clock;bool chain=(dt>0&&dt<.12&&oldLeft==p.left);
    clock=t;oldLeft=p.left;
    if(a==Wiggle||a==Prepare||a==Climb||a==Carry){wag=sin(t*11)*.8;tw=sin(t*10+.6);}
    if(a==Wave||a==Smile||a==Nuzzle||a==Bow){wag=sin(t*5.8)*e;tw=sin(t*5+.7)*e;}
    double phase=p.stride*twopi;
    double squeeze=0,kick=0;
    double pop=p.calm?.42:1.;
    double pressure=p.push*pop, cuddle=ramp(p.pressure,.23,.52);
    double fading=1.-ramp(u,1.35,5.5);
    Look look=Bright;int mouth=0,side=0;
    bool pads=false,headDown=false,sticks=false;
    bool travel=a==Walk||a==Stroll||a==ReturnHome||a==Sneak||a==Mouse;
    int hand=p.variant>.5?1:-1;
    auto zz=[&](int x,int y){stamp(x,y,{"ddddd","yyyyyd","...ydd","..ydd",".ydd","yyyyyd","ddddd"},"yd",{0xfff4d4,shade});};
    bool leap=p.onPane&&a==Fly;
    if(p.calm)breath*=.42;
    switch(a){
        case Smile:look=Happy;tilt=.09*hand*e;bob=-2*w;show=e;wag=1.22*sin(t*7);break;
        case Nuzzle:look=Closed;tilt=hand*(.18+.10*sin(7*u))*e;bend=hand*(3+sin(8*u)*2)*e;
            bob=(1.5+1.5*sin(8*u))*e;l+=.64*e;r+=.47*e;show=e;wrap=.5*e;break;
        case Blink:blink=sin(pi*v);break;
        case Wipe:look=Closed;reach=e;fidget=2+2*sin(9*u);tilt=-hand*.16*w;bob=e*2;mouth=sin(9*u)>.5?3:0;break;
        case Wave:look=v<.42?Wink:Happy;reach=e;pads=true;fidget=sin(13*u)*2.7;tilt=-hand*.13*w;break;
        case Yawn:look=Closed;mouth=e>.45?2:e>.2?1:0;tilt=.085*w;gy=-w;bob=-w*3;l=e;r=e;break;
        case Nap:case Doze:tuck=a==Doze?e:p.settle;look=Closed;headDown=true;wrap=tuck;gx=0;gy=0;
            wag*=.27;l=.65*tuck;r=.72*tuck;tilt=-.06*tuck;break;
        case Loaf:case Peek:tuck=p.settle;l+=.25;wrap=.45*p.settle;look=p.variant<.4?Cozy:Bright;break;
        case Sniff:gx=1;gy=1;bob=3*e+sin(12*u)*e;bend=4*e;tilt=.10*e;tuck=.35*e;break;
        case Curious:bend=2*w*hand;tilt=hand*(.22*w-.07*sin(v*twopi));l+=e*.6;look=Bright;gy=-.4;break;
        case Knead:tuck=.72*e;look=Cozy;foot=e;bob+=cos(10*u)*e;wrap=.4*e;break;
        case Stretch:tuck=.86*e;look=Closed;spread=9*e;tilt=-.08*e;side=1;gy=-.8;bob=1.5*e;break;
        case Wiggle:case Prepare:
            if(p.onPane){tuck=ease(v);look=Bright;gx=.4;gy=-1;l=.35*v;r=.35*v;wag=-.6*v;tw=-.35*v;break;}
            tuck=p.settle;look=Focus;gx=.85;gy=-.4;side=1;spread=3;bob=sin(21*u)*.8;break;
        case Pounce:case Fly:
            if(leap){
                look=Bright;gx=.32;gy=clamp(-p.velocity*.002,-1.,.58);tilt=.075*gy;
                l=.24*w;r=.28*w;wag=-.7*w;tw=.4*w;blink=0;break;
            }
            spread=10;side=1;look=Startled;tilt=clamp(p.velocity*.00024,-.19,.19);gx=.58;
            gy=p.velocity>0?-.6:.3;l=.45;r=.57;bob=1;break;
        case Land:
            if(p.onPane){tuck=.75+.25*ramp(v,0,.34);bob=2.6*w;look=v<.67?Closed:Bright;l=.63*w;r=.68*w;break;}
            if(p.impact>0){
                // Carry the floor silhouette through the first dizzy frame.
                tuck=1;bob=2.6*pop*bump(v,0,.22,.28,.85);
                look=v<.76?Closed:Stunned;mouth=v<.76?0:3;
                l=.77+.21*w;r=.88+.12*w;tilt=.055*w;
                gx*=v;gy*=v;
            }else{
                tuck=1-ramp(v,.16,.88);bob=3.5*bump(v,0,.15,.23,.5)-1.8*bump(v,.38,.6,.65,1);
                look=v<.54?Closed:Bright;l=w;r=w;
            }
            break;
        case Skid:
            tuck=.8;spread=4;side=1;look=Focus;gx=.7;gy=.2;
            l=.82;r=.7;tilt=-.07;wag=-.6;tw=-1.3;break;
        case Bonk:
            squeeze=(.65+.35*sin(pi*v))*p.impact;
            l=1;r=1;look=Closed;mouth=3;gx=.4;gy=0;tilt=.04;sticks=true;
            wag=-.8;tw=-2.7*w;break;
        case Recoil:
            kick=ramp(u,0,.17);l=.84;r=.94;look=u<.085?Closed:Startled;mouth=1;
            gx=.93;gy=-.55;tilt=-.26*sin(pi*sat(u/.45));wag=1.35;tw=-1;sticks=true;break;
        case HighFive:
            hand=p.touchSide>0?1:-1;look=v<.31?Bright:v<.72?Wink:Happy;
            reach=bump(v,.015,.29,.56,.89);pads=true;fidget=1.65*sin(17*u);
            tilt=-hand*.14*w;bob=-3.5*reach;gx=hand*.78;wag=sin(10*u);break;
        case Tickle:
            kick=sin(pi*sat((u-.065)/.4));tuck=.3*bump(u,0,.046,.065,.12);
            look=u<.46?Startled:Shy;mouth=u<.36;tilt=-.22*w;bend=-5*w;
            gx=-.98;gy=.46;wag=-1.2*w;tw=-2.8*w;l=.68*w;r=-.4*w;break;
        case Carry:look=u<.4?Startled:Shy;mouth=u<.6?1:0;bob=-4+sin(5*u);
            tilt=-p.lean*.23;bend=2*p.lean;spread=2;wag=-p.lean*1.45+.4*sin(7*u);gy=.65;break;
        case Hang:look=p.onPane?Bright:Startled;bob=-2;l=.52;r=.58;mouth=p.onPane?0:1;gy=.35;sticks=true;
            tilt=p.onPane?.07*sin(t*2.):0;wag=.68*sin(t*2.6);break;
        case Climb:look=v<.79?Focus:Bright;side=1;gx=.9;gy=-1;tilt=-.21;
            bob=-1+2*abs(sin(phase));sticks=true;break;
        case Dizzy:
            look=u<2.45?Stunned:v>.95?Bright:sin(2.65*u)>.18?Cozy:Closed;
            tilt=(.07+.17*fading)*sin(5.6*u)*pop;tuck=1;mouth=u<3?3:0;
            bob=1.3*sin(3.2*u);l=.77+.18*sin(3*u);r=.88;wrap=.48*(1-fading);break;
        case Bow:tilt=hand*.05*w;look=Love;show=.9*e;break;
        case Sneeze:{double pop=bump(v,.34,.42,.49,.76);l=pop;r=pop;bob=-4*bump(v,0,.29,.35,.44)+7*pop;
            look=v<.54?Closed:Startled;mouth=v>.31&&v<.61?2:0;tilt=.13*w;break;}
        case Scare:look=Startled;l=.9*e;r=.9*e;mouth=1;bob=-3*w;break;
        case Flop:case Roll:tuck=e;wrap=.1;tilt=-.32*e;look=Happy;mouth=3;break;
        case Flower:case Feather:case Firefly:case Star:look=v>.74?Happy:Bright;
            tilt=.12*w*hand;gx=hand*.85;gy=-.85;reach=a==Star?0:bump(v,.34,.48,.58,.8);pads=true;break;
        case Yarn:case Fish:case Butterfly:gx=.8;gy=.6;tuck=.6*e;hand=1;reach=bump(v,.24,.37,.49,.68)*.53;look=Bright;break;
        case ChaseTail:gx=-.8;gy=.5;tilt=-.19*e;bend=-4*e;wrap=e;look=v>.75?Happy:Bright;break;
        default:break;
    }
    if(travel){
        side=1;spread=7;gx=.73;tilt=.046*sin(phase+.4);tuck=a==Sneak?.96:.48;
        bob=-abs(sin(phase))*1.6;wag=sin(phase*.5)*.6;gy=a==Sneak?.48:-.18;
    }
    if(fabs(pressure)>.02){
        bend+=2*p.touchSide*pressure;bob+=3.6*pressure;tilt+=p.touchSide*.145*pressure;
        l+=pressure*(p.touchSide<0?.99:.35);r+=pressure*(p.touchSide>0?.99:.35);
        if(pressure>.26)look=p.touchArea==3?Startled:cuddle>.51?Happy:Closed;
        if(cuddle>0){bend+=cuddle*sin(7*t)*1.9;wag+=cuddle*sin(5*t);wrap=max(wrap,cuddle*.5);}
    }
    bool airborne=a==Pounce||(a==Fly&&!leap),fall=a==Carry;
    tuck=leap?0:max(tuck,p.settle);
    int wig=I((a==Wiggle||(a==Prepare&&!p.onPane))?2.7*sin(19*u):0);
    int by=I(-10+tuck*3+bob*.24+breath*.24),bx=I(-spread*.67)-3*I(tuck)+wig;
    int hx=I(1.6*gx+spread*.87+bend+4*tuck),hy=I(-28+12*tuck+breath+bob);
    if(travel){hx+=3;by-=1;}
    if(leap){hx=2;hy=-27+I(4*w+6*(1-ramp(v,0,.12)));by=-11-I(2*w);bx=-1;}
    if(airborne){hy=-21;hx=13;by=-12;bx=-9;}
    bool roll=(a==Roll||a==Flop)&&e>.44;
    if(roll){hx=12;hy=-15;by=-10;bx=-10;}
    if(a==Hang)hy=-24;
    if(headDown)hy+=I(1*tuck);
    if(a==Climb){hx=1;bx=-3;}
    if(a==Bonk){hx=15+I(4*squeeze);hy=p.grounded?-17:-24;bx=I(3+6*squeeze);by=-10;}
    if(a==Recoil){hx=14-I(12*kick);hy=p.grounded?-16:-24-I(4*kick);bx=6-I(9*kick);by=p.grounded?-9:-12;}
    if(a==Carry){bx=I(-5*p.lean);by=-10;}
    if(a==Tickle)hy-=I(kick*3);
    if(!airborne&&!fall&&!sticks)by+=I(pressure*1.7);
    Vec h{double(hx),double(hy)};
    if(chain&&!airborne&&!leap&&a!=Land&&a!=Carry&&!sticks){
        double speed=(a==Sneeze||a==Wiggle||travel||fabs(pressure)>.02||a==Tickle)?45:22;
        h=h+(head-h)*exp(-speed*dt);
    }
    head=h;hx=I(h.x);hy=I(h.y);
    double extension=travel?5:0;
    if((!fall&&!airborne&&!sticks&&!leap)||(sticks&&p.grounded))oval(bx,1,15+I(spread),1,0x39291d3a);
    double wave=wag*(a==Dizzy?1:5);
    Vec root{double(bx-7),double(by+4)};
    Vec end{-24.+wave-extension,-17.+4*tw+6*tuck};
    if(travel||a==Stretch||a==Wiggle||a==Prepare)end={-29.+4*wag,-29.+3*tw};
    if(leap)end={-23.+5*w,-13.+14*w};
    if(airborne)end={-39.,-15.+5*tw};
    if(fall||sticks)end={-18.+wave,-1.+2*tw};
    if(a==Scare)end={-21.+tw,-34.};
    if(a==Bonk)end={-25.+10*w,-21.-12*w};
    if(a==Recoil)end={-14.-12*kick,-35.+26*kick};
    if(a==Tickle)end={-24.-5*w,-16.-19*w};
    Vec b{double(bx-21),double(by+7)},c{end.x-9,end.y-2};
    if(airborne||travel){b.y=by+2;c.x+=6;}
    if(a==Nap||a==Doze){end={-27.+2*wag,-8.};c={-39.,-4.};}
    if(roll)wrap=0;
    double cover=clamp(wrap*3.,0.,1.);
    Vec fold{-17.+12*wrap+1.3*wag,-4.+tw*.65};
    end=end*(1-cover)+fold*cover;
    b=b*(1-cover)+Vec{double(bx-31),-9.-2*tw}*cover;
    c=c*(1-cover)+Vec{-21.,0.}*cover;
    if(chain){
        tip=tip+(end-tip)*(1.-exp(-(airborne?29.:15.)*dt));
        joint=joint+(b-joint)*(1.-exp(-27.*dt));
        hinge=hinge+(c-hinge)*(1.-exp(-18.*dt));
        wrapped+=(cover-wrapped)*(1.-exp(-18*dt));
    }else{tip=end;joint=b;hinge=c;wrapped=cover;}
    bool inFront=wrapped>.47&&!roll;
    if(!inFront)tail(root,joint,hinge,tip,a==Scare?1.+.36*e:1.);
    int bw=12+I(4*tuck+spread*.44),bh=10-I(tuck*3)+(fall||sticks?4:0);
    if(roll){bw=17;bh=10;}
    if(a==Bonk){bw-=I(3*squeeze);bh+=I(squeeze);}
    if(!fall&&!sticks&&!airborne){bw+=I(2*pressure);bh-=I(1.65*pressure);}
    double steps[4]={0,.5,.57,.07};
    auto pawLift=[&](int side){
        double wave=side*sin(u*10);
        return I(foot*(p.onPane?3.6*max(0.,wave):1.8*(1+wave)));
    };
    auto leg=[&](int i,bool front){
        double cycle=p.stride+steps[i];cycle-=floor(cycle);
        double swing=cycle<.56?.5-cycle/.56:ease((cycle-.56)/.44)-.5;
        double lift=cycle<.56?0:sin(pi*(cycle-.56)/.44);
        int x=(i<2?-14:10)+I(13*swing),y=-3-I(3*lift);
        if(airborne){x=i<2?-25-i*4:21+i*2;y=i<2?-6-i*3:-6+(i-2)*3;}
        int knee=i<2?bx-6:bx+10;
        for(int k=0;k<=7;k++){
            int cx=I(mix(knee,x,k/7.)),cy=I(mix(by,y,k/7.));
            oval(cx,cy,3,3,ink);
        }
        for(int k=0;k<=7;k++)oval(I(mix(knee,x,k/7.)),I(mix(by,y,k/7.)),2,2,front?blue:slate);
        paw(x,y,false,!front);
    };
    if(travel||airborne){leg(1,false);leg(3,false);}
    oval(bx,by,bw+1,bh,ink);oval(bx,by,bw,bh-1,slate);
    oval(bx,by-1,bw-1,bh-3,blue);
    for(int j=0;j<3;j++)block(bx-bw+4+4*j,by-bh+3,2,3+(j%2),slate);
    oval(bx+I(bw*.19),by+1,max(6,bw-4),bh-3,snow);
    if(roll){oval(bx+2,by+1,10,6,warm);oval(bx+1,by,9,5,snow);}
    if(travel||airborne){leg(0,true);leg(2,true);}
    else if(roll){
        for(int i=0;i<4;i++){int x=-24+7*i;int y=-16+I(2*sin(11*u+i*2));paw(x,y,true);}
    }else{
        for(int s:{-1,1}){
            int x=s*6+I(tuck*6+spread),y=-3;
            if(fall||sticks){x=s*8+I(2*sin(8*u+s));y=-2+I(2*sin(t*7+s*2));}
            if(a==Climb){x=7+s*4;y=-4+I(s*5*sin(phase));}
            if(fall){x=bx+s*7+I(2*sin(8*u+s*1.7)-3*p.lean);y=-1+I(2*sin(7*u+s*1.7));}
            if(a==Bonk||a==Recoil){x=bx+s*6;y=p.grounded?-3:-2-I(3*kick*(1+s));}
            if(a==Tickle&&s<0)y-=I(kick*2);
            if(leap){x=I(s*(6+2*w)+3);y=-3-I(3*w);}
            if(reach>.1&&s==hand)continue;
            if(a==Knead)y-=pawLift(s);
            if(a==Stretch){x+=I(5*e);y=-3;}
            if(tuck<.65&&!fall&&!sticks&&a!=Tickle){
                block(x-4,-10,9,7,deep);block(x-3,-11,7,9,snow);
                block(x+2,-11,1,6,warm);
            }
            paw(x,y,fall,false,tuck<.65&&!fall&&!sticks);
        }
    }
    band(hx-2,hy+12-I(tuck*2),-1,t,(airborne||travel)?7:0);
    if(tuck>.6&&!roll&&!sticks&&!airborne){
        oval(bx-6,by+1,8,4,slate);oval(bx-6,by,7,4,blue);
    }
    face(hx,hy,look,tilt,gx,gy,blink,l,r,mouth,side,squeeze);
    if(inFront){
        tail({double(bx-10),double(by-2)},joint,hinge,tip,.96);
    }
    if(tuck>.55&&!roll&&!airborne&&!sticks&&!travel){
        for(int s:{-1,1}){
            if(reach>.1&&s==hand)continue;
            int x=hx+s*6+I((a==Stretch?7:0)*e),y=-3;
            if(a==Knead)y-=pawLift(s);
            if(headDown&&s==-1)continue;
            paw(x,y);
        }
    }
    if(reach>.1){
        int x=I(mix(hand*6,hx+hand*(a==Wipe?9:17)+fidget,reach));
        int y=I(mix(-3,hy+(a==Wipe?5+fidget:6)+.45*fidget,reach));
        for(int z=0;z<2;z++)for(int k=0;k<10;k++){
            double q=k/10.;oval(I(mix(hx+hand*6,x,q)),I(mix(hy+17,y,q)),4-z,4-z,z?snow:ink);
        }
        paw(x,y,pads);
    }
    if(sticks){
        if(a==Hang)for(int s:{-1,1}){
            int shift=I(s*sin(6*u));
            paw(s*11,3-gripHeight+(p.onPane?max(0,shift):shift));
        }
        else for(int s:{-1,1}){
            int x=16-s*2,y=-23+I(s*7*sin(phase));
            if(a==Bonk){x=31;y=-15+s*7;}
            if(a==Recoil){x=I(mix(30,hx+s*13,kick));y=-15+s*5;}
            if(p.grounded&&(a==Bonk||a==Recoil))y+=4;
            for(int pass=0;pass<2;pass++)for(int i=0;i<=10;i++){
                double f=i*.1;oval(I(mix(hx+7,x,f)),I(mix(hy+12,y,f)),3-pass,3-pass,pass?snow:ink);
            }
            paw(x,y,a==Recoil);
        }
    }
    if(cuddle>.2&&!p.calm){
        double j=fmod(p.pressure-.29,1.28);
        if(j>0&&j<1.05)heart(hx+I(p.touchSide*(20+3*sin(3*j))),hy-12-I(j*17),j>.19&&j<.77?2:1);
    }
    if(p.touchAge>=0&&p.touchAge<.39&&!p.calm){
        double j=p.touchAge/.39;
        int x=I(p.touchSide*(17+j*7));
        if(p.touchArea==1)star(hx+x,hy-11-I(j*8),j<.48);
        if(p.touchArea==4)heart(x,-9-I(j*13),1);
        if(p.touchArea==3){star(I(tip.x)-4,I(tip.y)-7-I(8*j),j<.4);}
    }
    if(a==HighFive&&v>.26&&v<.57){
        star(hx+hand*24,hy-I(6*v),v<.48);
        if(v>.34)star(hx+hand*18,hy-6-I(v*5));
    }
    if(a==Bonk&&!p.calm){
        for(int i=0;i<3;i++){
            int x=31-i*6-I(4*v),y=-38-i*2-I(v*(9+i));
            line(x,y,x+2+i,y+3,gold);line(x-1,y,x+1+i,y+3,honey);
        }
        star(9,-43-I(v*5),v<.75);
    }
    if(a==Recoil&&u<.32&&!p.calm)star(hx+14,hy-22-I(u*21),u<.17);
    if(a==Land&&p.impact>0&&v>.08&&v<.84&&!p.calm){
        for(int s:{-1,1})for(int i=0;i<2;i++){
            int x=s*I(14+v*(16+5*i)),y=-3-I(sin(v*pi)*(2+i*5));
            oval(x,y,3-I(v*3),2-I(v*2),i?mist:snow);
        }
    }
    if(show>.18){
        heart(hx+hand*19,hy-13-I(v*9),show>.58?2:1);
        if(v>.38&&v<.86)heart(hx-hand*23,hy-14-I(v*3),1);
    }
    if((a==Nap||a==Doze)&&tuck>.8){
        double j=fmod(t,4.8);if(j<2.7){zz(hx+19+I(1.4*sin(j*3)),hy-13-I(j*5));if(j>1.1)zz(hx+25,hy-10-I(j*3));}
    }
    if(a==Star)for(int i=0;i<3;i++)star(hx-15+i*14,hy-21-I(3*sin(t*5+i)),(int(u*5)%3)==i);
    if(a==Dizzy&&v<.92)for(int i=0;i<(u<4.3?3:2);i++){
        double z=(p.calm?0:2.3*u+2.9*(1-exp(-u)))+i*(u<4.3?2.094:pi);
        star(hx+I(16*sin(z)),hy-22+I(3*cos(z)),cos(z)>.57);
    }
    if(a==Sneeze&&v>.38&&v<.75)for(int i=0;i<3;i++)star(hx+18+I(14*(v-.38)),hy+i*4-4);
    if(a==Curious&&v>.29&&v<.82)stamp(hx+21*hand-3,hy-23,{"..###..",".#yyy#.","#yw#yy#",".##.yy#","...yy#.","..yy#..","..##...",".......","..yy...","..##..."},"#yw",{ink,honey,white});
    if(a==Flower){
        int h=I(e*9);block(hx-2,hy-11-h,2,h,tea);
        if(h>2){oval(hx-5,hy-11-h/2,3,1,light);oval(hx+2,hy-10-h/2,2,1,tea);}
        if(h>6){for(int i=0;i<5;i++)oval(hx-1+I(3*sin(i*1.257)),hy-11-h+I(3*cos(i*1.257)),2,2,rose);
            oval(hx-1,hy-11-h,2,2,gold);dot(hx-1,hy-12-h,honey);}
    }
    if(a==Flop&&v>.35&&v<.76){star(hx-21,hy-10,true);star(hx+18,hy-8);}
    if(a==Fish&&v<.86)stamp(hx+6,hy+9,{"......###.....","##..##mmm##...","#b##mmmmwmb#..",".#bbmmmmm#mb#.","#b##bmmmmmb#..","##..#######..."},"#bmw",{ink,0x4286a1,0x7dd6e2,snow});
    if(p.loot)stamp(hx+2,hy+8,{"#.......","##......","#w#.....","#ww#....","#www#...","#wwww#..","#ww####.","#w#w#...","##.#w#..","#..#w#..","....#..."},"#w",{ink,white});
    edge();
}
}
