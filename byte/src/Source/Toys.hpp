#pragma once
#include "Acting.hpp"
namespace bytepet {
enum Toy {None,Moth,Ball,Plume,Arrow,Glow};
struct Trinket :Kitty {
    void paintToy(Toy t,double time,double spin,int style,bool sparkle){
        px.fill(0);
        if(t==Moth){
            int f=I((1+sin(time*26))*1.5);
            C b=style?0x61c0dc:0xffa537,c=style?0xa5f9ee:0xffdf7c,d=style?0x587bba:0xd95a42;
            for(int s:{-1,1}){
                if(f<1)stamp(s,-6,{"##","#c#","#b#","#b#","#b#","#b#","#d#","#b#","#b#","##"},"#bcd",{ink,b,c,d},s);
                else{
                    stamp(s,-5+f/2,{"...##","..#cc#",".#cbw#","#cbbb#","#bbb#.","#dd#..","#bbc#.","#bc#..",".##..."},"#bcdw",{ink,b,c,d,white},s);
                    if(f==1){block(s>0?5:-6,-6,2,10,0);line(s*4,-4,s*4,0,ink);}
                }
                line(0,-1,s*2,-4,ink);
            }
            block(0,-2,1,6,ink);
        }else if(t==Ball){
            oval(0,0,7,7,ink);oval(0,0,6,6,cherry);oval(-1,-1,5,5,hot);
            for(int k=-1;k<=1;k++){
                int x=I(4*cos(spin)),y=I(4*sin(spin));
                line(-x-k*y/2,-y+k*x/2,x-k*y/2,y+k*x/2,peach);
            }
            line(-4,2,-1,5,scarlet);dot(-2,-5,white);
            line(-4,6,-9,6,cherry);line(-9,6,-11,4,cherry);line(-11,4,-14,5,cherry);
        }else if(t==Plume){
            stamp(-6,-8,{".........###.",".......##pp#.","......#pwwp#.",".....#ppwpp#.","....#pwwpp#..","....#pwp##...","...#pwp#p#...","...#wwpp#....","..#wwpp#.....","..##wp#......","..#w##.......",".##..........","#............"},"#pw",{ink,0xff9aa8,snow},cos(spin)<0?-1:1);
        }else if(t==Arrow){
            stamp(-4,-7,{"#.........","##........","#w#.......","#ww#......","#www#.....","#wwww#....","#wwwww#...","#wwwwww#..","#wwww####.","#ww#w#....","#w#.#w#...","##..#w#...",".....#w#..","......#..."},"#w",{ink,white});
        }else if(t==Glow){
            int r=I(2*sin(time*5));
            oval(0,0,7+r,7+r,0x38362907);oval(0,0,4,4,0x8f76621b);
            oval(0,0,2,2,gold);oval(0,0,1,1,honey);dot(0,0,snow);
            dot(2,-3,snow);dot(-2,-3,snow);
        }
        if(sparkle){star(-8,5);star(9,-6,true);}
        if(t!=Glow)edge();
    }
};
}
