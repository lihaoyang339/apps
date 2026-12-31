#pragma once
#include <algorithm>
#include <array>
#include <vector>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <initializer_list>
namespace bytepet {
using C=uint32_t;
using std::min;using std::max;using std::clamp;
constexpr double pi=3.141592653589793,twopi=pi*2;
inline int I(double v){return int(std::round(v));}
inline double sat(double v){return clamp(v,0.,1.);}
inline double ease(double v){v=sat(v);return v*v*(3-2*v);}
inline double ramp(double t,double a,double b){return ease((t-a)/(b-a));}
inline double bump(double t,double a,double b,double c,double d){return ramp(t,a,b)*(1-ramp(t,c,d));}
inline double mix(double a,double b,double v){return a+(b-a)*v;}
constexpr int W=112,H=92,OX=56,OY=78;
constexpr int pawEnd=OY+1,gripHeight=44;
constexpr C ink=0x34283d,deep=0x554864,shade=0x74738f,slate=0x9296ae,
    blue=0xb4bfd3,mist=0xd9e1ed,snow=0xfffaf1,white=0xffffff,
    warm=0xf0dbd6,rose=0xf48b98,peach=0xffc4b8,plum=0x9f5267,
    blush=0xffa694,hot=0xee485c,cherry=0xa42d50,scarlet=0xff7374,
    gold=0xffbf49,honey=0xffe58a,brown=0xa15b40,tea=0x52b3a0,light=0x92efd3;
struct Palette{C low,core,hi,glint;};
constexpr Palette cloth[]={{cherry,hot,scarlet,0xffb294},{0x225d6f,0x339b94,0x60d5b0,0xb8ffe2},
    {0x623e87,0x985bc9,0xc793ec,0xf7d3ff},{0xa2482f,0xed802b,0xffbd46,0xffec99}};
struct Vec{double x=0,y=0;};
inline Vec operator+(Vec p,Vec q){return {p.x+q.x,p.y+q.y};}
inline Vec operator-(Vec p,Vec q){return {p.x-q.x,p.y-q.y};}
inline Vec operator*(Vec p,double n){return {p.x*n,p.y*n};}
inline double norm(Vec p){return hypot(p.x,p.y);}
inline Vec cubic(Vec a,Vec b,Vec c,Vec d,double k){
    double j=1-k;return a*(j*j*j)+b*(3*k*j*j)+c*(3*k*k*j)+d*(k*k*k);
}
struct Grid {
    std::array<C,W*H> px{};
    bool flip=false;
    int index(int x,int y) const{return (y+OY)*W+OX+(flip?-x:x);}
    void dot(int x,int y,C c){
        if(unsigned(y+OY)<H&&unsigned(x+OX-1)<W-2)px[index(x,y)]=c?((c>>24)?c:0xff000000|c):0;
    }
    C get(int x,int y)const{return unsigned(y+OY)<H&&unsigned(x+OX-1)<W-2?px[index(x,y)]:0;}
    void span(int a,int b,int y,C c){for(int x=a;x<=b;x++)dot(x,y,c);}
    void block(int x,int y,int w,int h,C c){for(int j=0;j<h;++j)span(x,x+w-1,y+j,c);}
    void line(int x,int y,int u,int v,C c){
        int n=max(1,max(abs(u-x),abs(v-y)));
        for(int i=0;i<=n;i++)dot(x+I((u-x)*1.*i/n),y+I((v-y)*1.*i/n),c);
    }
    void oval(int x,int y,int w,int h,C c){
        if(w<0||h<0)return;
        for(int v=-h;v<=h;v++){
            int b=int((w+.45)*sqrt(1.-(v*v)/((h+.42)*(h+.42))));
            span(x-b,x+b,y+v,c);
        }
    }
    void polygon(std::initializer_list<Vec> points,C c){
        int n=int(points.size());auto p=points.begin();int low=90,hi=-90;
        for(auto q:points){low=min(low,I(q.y));hi=max(hi,I(q.y));}
        for(int y=low;y<=hi;y++){
            int xs[60]={},m=0;
            for(int i=0,j=n-1;i<n;j=i++)if((p[i].y<=y)!=(p[j].y<=y)){
                xs[m++]=I(p[i].x+(y-p[i].y)*(p[j].x-p[i].x)/(p[j].y-p[i].y));
            }
            std::sort(xs,xs+m);
            for(int k=1;k<m;k+=2)span(xs[k-1],xs[k],y,c);
        }
        for(int i=0;i<n;i++)line(I(p[i].x),I(p[i].y),I(p[(i+1)%n].x),I(p[(i+1)%n].y),c);
    }
    void stamp(int x,int y,std::initializer_list<const char*> rows,const char *symbols,std::initializer_list<C> colors,int side=1){
        for(auto row:rows){
            for(int i=0;row[i];i++)if(row[i]!='.'){
                auto s=strchr(symbols,row[i]);if(s)dot(x+i*side,y,colors.begin()[s-symbols]);
            }
            y++;
        }
    }
    void edge(){
        auto before=px;
        for(int y=1;y<H-1;y++)for(int x=1;x<W-1;x++){
            int k=y*W+x;
            if(!before[k]&&((before[k-1]|before[k+1]|before[k-W]|before[k+W])>>24)>220)px[k]=0xa2fff5df;
        }
    }
};
enum Look{Bright,Cozy,Happy,Closed,Startled,Love,Stunned,Wink,Shy,Dream,Focus};
enum Act {Sit,Smile,Blink,Nuzzle,Wave,Wipe,Yawn,Knead,Loaf,Nap,Sniff,Stretch,Walk,Wiggle,Prepare,Fly,Land,Carry,Hang,Climb,Dizzy,Roll,Pounce,Flower,Star,Bow,Curious,Scare,Sneeze,Sneak,Peek,Mouse,Butterfly,Firefly,Yarn,Feather,ReturnHome,ChaseTail,Stroll,Flop,Doze,Fish,Bonk,Recoil,HighFive,Tickle,Skid,Count};
struct Pose{
    double time=0,age=0,len=1,gaze=0,up=0,blink=0,ear=0,ear2=0,stride=0,variant=0,tilt=0,flick=0,settle=0,velocity=0,lean=0;
    double push=0,touchAge=10,touchSide=1,pressure=0,impact=0;
    int touchArea=0;bool onPane=false;
    int palette=0;bool grounded=false,left=false,loot=false,glow=false,calm=false;
    Act act=Sit;
};
struct Kitty:Grid{
    Palette scarf=cloth[0];
    Vec tip{},hinge{},joint{},head{};
    double clock=-10,wrapped=0;
    bool oldLeft=false;
    void star(int x,int y,bool big=false){
        if(big)stamp(x-3,y-3,{"...k...","..kyk..","..kwk..","kywwwyk","..kwk..","..kyk..","...k..."},"kyw",{brown,gold,0xfff4b0});
        else {block(x-1,y,3,1,honey);block(x,y-2,1,5,gold);dot(x,y,white);}
    }
    void heart(int x,int y,int n=2){
        if(n<1)return;
        if(n==1)stamp(x-2,y-2,{".r.r.","rwrro",".rrr.","..o.."},"rwo",{hot,white,cherry});
        else stamp(x-4,y-4,{".##...##.","#pp#.#rr#","#pwr#rrr#","#prrrrrr#",".#rrrrr#.","..#rrr#..","...#r#...","....#...."},"#prw",{cherry,scarlet,hot,white});
    }
    void eyes(int x,int y,Look e,int dir,double blink,double gx,double gy){
        if(e==Wink&&dir<0)e=Happy;
        if(e==Stunned){
            stamp(x-3*dir,y-3,{".#####.","#.....#","#.###.#","#.#.#.#","#...#.#",".###..#",".....#."},"#",{ink},dir);return;
        }
        if(e==Closed||e==Dream||blink>.79){span(x-2,x+2,y+1,ink);dot(x-3,y,ink);dot(x+3,y,ink);return;}
        if(e==Happy){span(x-2,x+2,y,ink);dot(x-3,y+1,ink);dot(x+3,y+1,ink);span(x-1,x+1,y-1,ink);return;}
        if(e==Love){heart(x,y,2);return;}
        if(e==Cozy||blink>.42){
            span(x-3,x+3,y,ink);oval(x,y+1,2,1,ink);span(x-1,x+1,y+2,shade);dot(x-1,y+1,white);return;
        }
        int xx=x+I(1.35*gx),yy=y+I(gy);
        if(e==Startled){oval(xx,yy,4,4,snow);oval(xx,yy-1,3,3,ink);block(xx-1,yy-3,2,2,white);dot(xx+1,yy,blue);return;}
        stamp(xx-3,yy-4,{"..ddd..",".d###d.","d#ww###","##ww###","#######","######d","#a###a#",".abbb#.","..###.."},"#dwab",{0x2a2035,0x47354b,white,0x46838e,0x8cd8d7});
        dot(xx+2,yy+1,white);
        if(e==Focus){line(xx-3*dir,yy-2,xx+3*dir,yy-4,ink);}
        if(e==Shy)dot(xx+3,yy+2,white);
    }
    void face(double hx,double hy,Look e,double angle,double gx,double gy,double eyelid,double ear1,double ear2,int mouth,int side,double squash=0){
        Kitty a;int dx=I(gx*(side?1.2:2.)+side*4.4),dy=I(gy*1.8);
        for(int s:{-1,1}){
            double k=s<0?ear1:ear2;
            double t=I(2*k)-(side==s?4:0),u=I(5*k)+(side==s?2:0);
            auto earPoint=[&](double x,double y)->Vec{return {s*x,y};};
            auto q=earPoint;
            a.polygon({q(4,-8),q(11+t,-17+u),q(14+t,-18+u),q(16+t,-17+u),q(17+t,-13+u),q(17,-4),q(15,2)},ink);
            a.polygon({q(6,-8),q(12+t,-16+u),q(15+t,-16+u),q(16,-8),q(15,-2)},slate);
            a.polygon({q(8,-8),q(13+t,-15+u),q(14+t,-15+u),q(15,-6),q(13,-4)},plum);
            a.polygon({q(9,-7),q(13+t,-13+u),q(14,-9+u*.5),q(14,-5)},rose);
            a.line(s*12,-9+I(u*.5),s*14,-7,peach);
            a.dot(s*(14+I(t)),-16+I(u),mist);
        }
        constexpr int widths[]={6,10,12,14,15,16,16,17,17,18,18,18,18,19,19,18,19,17,16,15,13,11,8,4};
        for(int j=0;j<24;j++){
            int y=j-11,r=widths[j];
            a.span(-r,r,y,ink);
            int w=min(min(r-1,j?widths[j-1]-1:-1),j<23?widths[j+1]-1:-1);
            if(w<0)continue;
            a.span(-w,w,y,j<3?blue:slate);
            if(j>1&&j<19){
                int l=w-2;a.span(-l,l,y,blue);
                int tint=I((y+10)*.09);
                if(l>5)a.span(l-2-tint,l+1,y,slate);
            }
            if(j<5&&j>0)a.span(-w+1,1,y,mist);
            int blaze[]={0,0,0,0,0,0,0,0,1,1,2,2,3,4,5,8,12,17,19,19,19,19,19,19};
            if(blaze[j])a.span(max(-w,dx-blaze[j]),min(w,dx+blaze[j]),y,j>20?warm:snow);
            if(j>=14&&j<19){
                for(int s:{-1,1}){
                    int len=j==14?2:j==15?5:8,center=s*11+dx/2;
                    a.span(max(-w,center-len),min(w,center+len),y,snow);
                }
            }
            if(j>=7&&j<=10&&w>11)for(int s:{-1,1})for(int z=0;z<4-(j-7);z++)a.dot(s*(w-z),y,shade);
        }
        a.stamp(-6,-12,{"...##.##....",".##mm#mm##..","#mmmmmmbbb#.","mmmbbmbbbbb.","..bbbsbbsb..","..bssbbbsb..","...ss...s...","...s........"},"#mbs",{ink,mist,blue,slate});
        for(int s:{-1,1}){
            int x=dx+s*(side&&s==side?5:8),y=dy+2;
            if(e==Shy||e==Happy||e==Love||e==Wink||e==Closed){
                a.oval(dx/2+s*12,5+dy/2,3,1,peach);
                a.dot(dx/2+s*12,5+dy/2,rose);a.dot(dx/2+s*12-2,5+dy/2,rose);
            }else a.span(dx/2+s*12-2,dx/2+s*12+2,5+dy/2,peach);
            if(side&&s==side&&e!=Closed&&e!=Happy&&e!=Dream&&eyelid<.48){
                a.oval(x+1,y-1,2,3,ink);a.block(x,y-3,2,2,white);a.span(x,x+1,y+1,tea);
            }else a.eyes(x,y,e,s,eyelid,gx,gy);
            a.line(s*16,6,s*21,5,deep);a.line(s*16,8,s*20,9,deep);
            if(e!=Closed&&e!=Dream)a.span(x-2,x,y-6,shade);
        }
        int my=dy+5;
        a.span(dx-1,dx+1,my-1,plum);a.dot(dx,my,plum);a.dot(dx,my-1,rose);
        if(mouth==1||e==Startled){a.oval(dx,my+2,1,1,ink);a.dot(dx,my+3,rose);}
        else if(mouth==2){a.oval(dx,my+3,2,2,ink);a.span(dx-1,dx+1,my+4,rose);a.dot(dx,my+5,peach);}
        else{
            for(int s:{-1,1}){a.span(min(dx+s,dx+s*2),max(dx+s,dx+s*2),my+2,deep);a.dot(dx+s*3,my+1,deep);}
            a.dot(dx,my+1,deep);
            if(mouth==3){a.block(dx-1,my+2,3,2,rose);a.dot(dx,my+4,plum);}
        }
        double ca=cos(angle),sa=sin(angle);int x0=I(hx),y0=I(hy);
        for(int y=-26;y<=22;y++)for(int x=-25;x<=25;x++){
            C color=a.get(I((x*ca+y*sa)*(1.+squash*.23)),I((y*ca-x*sa)*(1.-squash*.08)));if(color)dot(x0+x,y0+y,color);
        }
    }
    void paw(int x,int y,bool pad=false,bool back=false,bool merge=false){
        stamp(x-4,y-3,{ "..#####..",".#wwwww#.","#wwwwwww#","#wwwwwww#","#swwwwsw#",".#sssss#.","..#####.."},"#ws",{ink,back?mist:snow,back?blue:warm});
        if(merge){span(x-2,x+2,y-3,snow);span(x-3,x+3,y-2,snow);}
        if(pad){dot(x-2,y-1,rose);dot(x,y-2,rose);dot(x+2,y-1,rose);span(x-1,x+1,y+1,rose);dot(x,y,rose);}
        else {dot(x-1,y+2,slate);dot(x+2,y+2,slate);}
    }
    void tail(Vec a,Vec b,Vec c,Vec d,double width=1.){
        for(int pass=0;pass<2;pass++)for(int i=0;i<=36;i++){
            double t=i/36.;Vec p=cubic(a,b,c,d,t);int x=I(p.x),y=I(p.y),r=I(width*(3.7+sin(t*2.6)))-pass;
            C color=i>29?snow:i>24?shade:i>18?blue:i>13?shade:slate;
            oval(x,y,r,r,pass?color:ink);
            if(pass)span(x-1,x+1,y-r,i>29?white:i>24?slate:i>18?mist:i>13?slate:blue);
        }
    }
    void band(int x,int y,int dir,double t,int stream){
        auto p=scarf;
        int k=I(sin(t*5)*1.1),end=x+dir*(15+stream);
        for(int i=0;i<2;i++){
            int w=i?2:3;
            for(int j=0;j<=11+stream;j++){
                int xx=end-dir*j,yy=y+I((2+k-stream*.4)*double(12+stream-j)/(12+stream)+(.52+.11*stream)*sin(j*.38+t*2.5));
                block(xx,yy-w,1,w*2+1,i?(j<3?p.hi:p.core):ink);
                if(i){dot(xx,yy+w,p.low);dot(xx,yy-w,p.hi);}
            }
        }
        oval(x,y,12,4,ink);oval(x,y,11,3,p.low);oval(x,y-1,11,3,p.core);
        span(x-8,x+8,y-2,p.hi);
        stamp(x-3,y+1,{"..###..",".#yyy#.","#yhwwy#","#yyyyo#",".#ooo#.","..###.."},"#yhwo",{ink,gold,honey,snow,brown});
    }
    void paint(Pose p);
};
}
