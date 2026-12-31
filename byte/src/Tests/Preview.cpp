#include "../Source/World.hpp"
#include <cstdio>
using namespace bytepet;
constexpr int A=320,B=152;
C blend(C a,C b,double ratio){
    C c=0xff000000;
    for(int k:{0,8,16})c|=I(mix((a>>k)&255,(b>>k)&255,ratio))<<k;
    return c;
}
struct Stage{
    C pixels[B][A];
    void rect(int x,int y,int w,int h,C c){
        for(int j=max(y,0);j<min(B,y+h);j++)for(int i=max(x,0);i<min(A,x+w);i++)pixels[j][i]=0xff000000|c;
    }
    void draw(const Grid &g,int x,int y){
        for(int j=0;j<H;j++)for(int i=0;i<W;i++){
            auto c=g.px[W*j+i];if(!c)continue;
            int u=x+i-OX,v=y+j-OY;
            if(u>=0&&u<A&&v>=0&&v<B){
                pixels[v][u]=blend(pixels[v][u],c,(c>>24)/255.);
            }
        }
    }
    void sparkle(int x,int y,int n){
        rect(x-n,y,n*2+1,1,0xffebb3);rect(x,y-n,n?1:0,n*2+1,0xffebb3);rect(x,y,1,1,snow);
    }
    void disk(int x,int y,int radius,C c){
        for(int dy=-radius;dy<=radius;dy++){
            int half=I(sqrt(radius*radius-dy*dy));rect(x-half,y+dy,2*half+1,1,c);
        }
    }
    void cloud(int x,int y,int n){
        for(int i=0;i<n;i++){
            int h=1+I(sin(3.14*i/n)*6+1.65*sin(1.6*i)+1.1*cos(.84*i));
            rect(x+4*i,y-h,5,h+1,0xffdfc8);rect(x+4*i,y-h+2,5,h,0xffc9bf);
        }
        rect(x-7,y+1,4,1,0xffdfc8);rect(x+6,y+4,17,1,0xffdfc8);
    }
    void sky(double t){
        for(int y=0;y<B;y++)rect(0,y,A,1,blend(0x8175b5,0xffacae,ease(y/68.)));
        for(int y=55;y<131;y++)rect(0,y,A,1,blend(0xf2a5b4,0xffdeae,ease((y-55)/48.)));
        disk(240,51,22,0xffc3ae);disk(240,51,19,0xffeab8);disk(240,50,16,0xffefc9);
        cloud(203-I(t*.75),63,19);cloud(20-I(t*.9),44,16);cloud(80-I(t*.55),56,11);cloud(281-I(t*.55),31,14);
        for(int i=0;i<27;i++)sparkle((i*79+23)%A,(i*33+7)%60,(i%7==0?2:i%3?0:1)*(sin(i*1.3+t*2)>-.65));
        std::mt19937 r(65);
        for(int k=0;k<3;k++){
            int x=-5;
            while(x<320){
                int y=74+13*k+r()%19;int w=10+r()%18;
                C c=k==0?0xdb9caa:k==1?0xb58aa8:0x8c79a1;
                rect(x,y,w,135-y,c);
                if(r()%2){rect(x+2,y-3,6,4,c);rect(x+4,y-7,1,5,c);}
                if(r()%2)rect(x-1,y,1+w,1,c);
                for(int i=x+3;i<x+w-2;i+=6)for(int j=y+5;j<129;j+=6)if(r()%4==0)
                    rect(i,j,2,3,r()%2?0xffc59d:0xffd99f);
                x+=w+1;
            }
        }
        rect(0,123,320,29,0x554e7c);rect(0,124,320,7,0xffd499);rect(0,125,320,5,0xf1ac88);
        rect(0,130,320,1,0xcc7b7e);rect(0,132,320,20,0x91607a);
        for(int i=-1;i<=A;i+=34){
            rect(i,124,1,8,0x91607a);rect(i+2,126,13,1,0xffce95);rect(i+16,132,1,8,0x5c476b);
            rect(i+17,133,30,1,0xad7180);rect(i+1,142,1,10,0x5c476b);
        }
        rect(0,141,320,1,0x5c476b);rect(0,142,320,1,0xaf7182);
        for(int s:{-1,1})for(int i=0;i<13;i++){
            int x=(s<0?0:318)-s*(r()%25),y=128-r()%18;
            rect(x,y,2,138-y,0x35466a);
            for(int j=0;j<3;j++)rect(x-4+(j%2)*4,y+j*4,5,3,0x438082);
            disk(x,y,2,i%3?0xffb283:0xf7888a);rect(x,y,1,1,0xffed9f);
        }
    }
    void file(){fwrite(pixels,4,A*B,stdout);}
};
int main(int argc,char **argv){
    const char *mode=argc>1?argv[1]:"demo";
    Stage stage;Kitty k;Trinket tr;Pose p;
    if(!strcmp(mode,"still")){
        stage.sky(.45);
        Act a[]={Curious,Wave,Sit,Flower,Nap};
        for(int i=0;i<5;i++){
            p={};p.act=a[i];p.time=i+1;p.age=1.;p.len=2.;p.variant=.8;p.settle=i==4;
            p.palette=std::array<int,5>{1,3,0,2,0}[i];p.left=i==3||i==4;
            k.paint(p);stage.draw(k,39+60*i,122);
        }
        stage.file();return 0;
    }
    if(!strcmp(mode,"icon")||!strcmp(mode,"status")){
        bool status=mode[0]=='s';p.time=.4;p.blink=0;p.age=.48;
        k.paint(p);
        if(status){
            for(int y=-47;y<-11;y++)for(int x=-20;x<20;x++){auto color=k.get(x,y);fwrite(&color,4,1,stdout);}
        }else{
            for(int y=-57;y<7;y++)for(int x=-36;x<28;x++){
                double dx=max(0.,fabs(x+4.)-16.),dy=max(0.,fabs(y+25.)-16.);
                auto bg=blend(0xffdc9a,0xfc8b7f,(y+57)/64.);
                auto fg=k.get(x,y);
                C c=dx*dx+dy*dy>165?0:blend(bg,fg,(fg>>24)/255.);
                fwrite(&c,4,1,stdout);
            }
        }
        return 0;
    }
    World w(234);w.resize(A,130);w.reset({107.,6},false);w.still(Sit,4);
    if(!strcmp(mode,"interactions")){
        w.reset({130,6},false);w.still(Sit,5);
        Trinket cursor;Vec pointer={64,67};bool show=true;
        for(int i=0;i<780;i++){
            double t=i/60.;
            auto move=[&](double a,double b,Vec dst){if(i>=a&&i<=b)pointer=pointer+(dst-pointer)*min(1.,2./(b-i+1));};
            move(11,41,{122,36});move(120,151,{136,4});move(229,254,{106,19});move(264,288,{51,40});
            move(345,367,{131,27});
            if(i==41||i==151||i==254||i==367||i==585||i==596||i==674)w.press(pointer-w.pos,k.head);
            if(i==102||i==158||i==259||i==589||i==600||i==680)w.release(i==600,i==102?1.01:.09);
            if(i==370)w.beginDrag();
            if(i>=370&&i<437){
                Vec last=w.pos;double f=(i-370)/67.;
                w.pos={130-52*ease(f/.61)+120*ramp(f,.69,1.09),w.floor+51*ease(f/.68)-5*ramp(f,.77,1)};
                w.dragV=(w.pos-last)*60;
                pointer=w.pos+Vec{1,26};
            }
            if(i==437){w.down=false;w.drop({862,-26});}
            move(438,461,{154,30});
            if(i>=548&&i<=585)move(548,585,w.pos+Vec{0,17});
            if(i>=656&&i<=674)move(656,674,w.pos+Vec{6,11});
            move(683,706,{146,32});
            if(i>=712)show=false;
            w.step(1./60,pointer);k.paint(w.pose);
            stage.sky(t);stage.draw(k,I(w.pos.x),124-I(w.pos.y));
            if(show){
                cursor.px.fill(0);cursor.flip=false;
                cursor.stamp(0,0,{"k.......","kwk.....","kwwk....","kwwwk...","kwwwwk..","kwwwwwk.","kwwwkkkk","kwkwk...","kk.kwk..","k..kwk..","....k..."},"kw",{ink,snow});
                int x=I(pointer.x),y=124-I(pointer.y);
                stage.draw(cursor,x,y);
                if(w.down&&!w.grabbed){
                    for(int s:{-1,1}){stage.rect(x+5*s-1,y,3,1,honey);stage.rect(x,y+5*s-1,1,3,honey);}
                }
            }
            if(w.age==0||i==437||i==680)fprintf(stderr,"frame %d act %d x=%.1f y=%.1f\n",i,w.act,w.pos.x,w.pos.y);
            stage.file();
        }
        return 0;
    }
    for(int i=0;i<1212;i++){
        if(i==42)w.start(Curious);
        if(i==159)w.start(Wave);
        if(i==277)w.invite(Butterfly);
        if(i==742)w.start(Nuzzle);
        if(i==877)w.start(Flower);
        if(i==1142)w.start(Loaf);
        w.step(1./60,{1,80});
        k.paint(w.pose);stage.sky(i/60.);
        stage.draw(k,I(w.pos.x),124-I(w.pos.y));
        if(w.toy!=None){tr.paintToy(w.toy,w.now,w.spin,w.style,w.caught);stage.draw(tr,I(w.target.x),124-I(w.target.y));}
        stage.file();
    }
    fprintf(stderr,"Demo contacts = %d, misses = %d\n",w.hitCount,w.missCount);
}
