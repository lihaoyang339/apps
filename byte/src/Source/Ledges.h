#pragma once
#include "Habitat.h"
#include "World.hpp"
namespace bytepet {
struct Hook {
    CGWindowID id=0;
    int owner=0,inward=0;
    double along=-1;
    bool hang=false;
};
struct Route {
    Hook hook{};
    std::vector<CGRect> bases;
    std::vector<Stop> steps;
    bool valid(const habitat::Scene &scene,int type)const{
        if(type>1&&hook.id){
            return std::any_of(scene.panes.begin(),scene.panes.end(),[&](auto &p){
                return p.id==hook.id&&p.owner==hook.owner;
            });
        }
        const auto &pool=(type==1?scene.folders:scene.windows);
        for(auto base:bases){
            auto same=[&](CGRect q){return CGRectEqualToRect(q,base);};
            if(std::none_of(pool.begin(),pool.end(),same))return false;
            if(type==1&&!habitat::clear(scene,CGRectInset(base,2,2)))return false;
        }
        return !bases.empty();
    }
};
inline bool visiblePart(const habitat::Scene &s,const habitat::Pane &pane,CGRect box){
    for(size_t j=0;j<pane.depth&&j<s.cover.size();++j)
        if(CGRectIntersectsRect(s.cover[j],box))return false;
    return true;
}
// A window is identified by its owner and WindowServer number, never by its title or location.
inline Route onPane(const habitat::Scene &s,const habitat::Pane &pane,CGRect area,
                    double unit,Hook hook){
    auto r=pane.box;
    double x0=CGRectGetMinX(area),y0=CGRectGetMinY(area);
    double left=CGRectGetMinX(r),right=CGRectGetMaxX(r),top=CGRectGetMaxY(r);
    double gap=CGRectGetMaxY(area)-top;
    if(gap<-.5||top<y0+90||!CGRectIntersectsRect(area,r))return {};
    const int sign=hook.inward;
    const double edge=sign>0?left:right;
    const bool hang=hook.hang||gap<49;
    double u=hang?min(unit,1.5):min(unit,std::floor(gap/49.*4.)/4.);
    u=min(u,(top-y0)/80.);
    if(u<.96)return {};
    const double safeL=max(left+34*u,x0+34*u),safeR=min(right-34*u,CGRectGetMaxX(area)-34*u);
    if(safeR<safeL)return {};
    if(hook.along<0){
        double inset=min(r.size.width*.42,(sign>0?104.:82.)*u);
        hook.along=(edge+sign*inset-left)/r.size.width;
    }
    const double x=clamp(left+hook.along*r.size.width,safeL,safeR);
    const double y=hang?top-gripHeight*u:top;
    if(!visiblePart(s,pane,CGRectMake(x-25*u,y,50*u,(hang?gripHeight:37)*u)))return {};
    auto local=[&](double xx,double yy)->Vec{return {(xx-x0)/unit,(yy-y0)/unit};};
    Stop q{local(x,y),hang?3:2,u/unit};
    q.inward=sign;
    hook.id=pane.id;hook.owner=pane.owner;
    Route out;out.hook=hook;out.steps.push_back(q);out.bases.push_back(r);return out;
}
// Read only the bound window during a drag. Full scene scans still check occlusion.
inline Route movingPane(Hook hook,CGRect area,double unit,double screenTop){
    if(!hook.id)return {};
    NSArray *matches=CFBridgingRelease(CGWindowListCopyWindowInfo(kCGWindowListOptionIncludingWindow,hook.id));
    NSDictionary *window=matches.firstObject;
    if([window[(id)kCGWindowOwnerPID] intValue]!=hook.owner||
       ![window[(id)kCGWindowIsOnscreen] boolValue])return {};
    CGRect q={};
    if(!CGRectMakeWithDictionaryRepresentation((__bridge CFDictionaryRef)window[(id)kCGWindowBounds],&q))return {};
    habitat::Pane pane{habitat::fromQuartz(q,screenTop),hook.id,hook.owner,0,true};
    return onPane({},pane,area,unit,hook);
}
inline Route windowRoute(const habitat::Scene &s,CGRect area,double unit,Vec here,bool hang=false,Hook hook={}){
    for(auto &p:s.panes){
        if(hook.id){
            if(p.id==hook.id&&p.owner==hook.owner)return onPane(s,p,area,unit,hook);
            continue;
        }
        if(!p.front||!CGRectIntersectsRect(area,p.box))continue;
        double mouseX=CGRectGetMinX(area)+unit*here.x;
        int sign=mouseX<CGRectGetMidX(p.box)?1:-1;
        if(hang||CGRectGetMaxY(area)-CGRectGetMaxY(p.box)<49)sign=-1;
        for(int side:{sign,-sign}){
            auto out=onPane(s,p,area,unit,{p.id,p.owner,side,-1,hang});
            if(!out.steps.empty())return out;
        }
        return {};
    }
    return {};
}
inline Route catchWindow(const habitat::Scene &s,CGRect area,double unit,Vec before,Vec after,bool manual){
    double ox=CGRectGetMinX(area),oy=CGRectGetMinY(area);
    double high=oy+before.y*unit,low=oy+after.y*unit;
    Route best;double bestY=-1e8;
    for(auto &p:s.panes){
        double left=CGRectGetMinX(p.box),right=CGRectGetMaxX(p.box),y=CGRectGetMaxY(p.box);
        if(y<bestY||y>CGRectGetMaxY(area)-49||y>high+(manual?13*unit:0.)||y<low-(manual?1.:0.))continue;
        double t=high>low?sat((high-y)/(high-low)):1;
        double x=ox+mix(before.x,after.x,t)*unit;
        if(x<left+15||x>right-15||!visiblePart(s,p,CGRectMake(x-10,y-4,20,8)))continue;
        int side=x<CGRectGetMidX(p.box)?1:-1;
        auto dock=onPane(s,p,area,unit,{p.id,p.owner,side,(x-left)/(right-left),false});
        if(!dock.steps.empty()&&dock.steps.front().mode==2){
            best=std::move(dock);bestY=y;
        }
    }
    return best;
}
inline Route gripWindow(const habitat::Scene &s,CGRect area,double unit,Vec pos){
    double x=CGRectGetMinX(area)+pos.x*unit,y=CGRectGetMinY(area)+(pos.y+20)*unit;
    for(auto &p:s.panes){
        if(y<CGRectGetMinY(p.box)||y>CGRectGetMaxY(p.box)+2)continue;
        for(int sign:{1,-1}){
            double edge=sign>0?CGRectGetMinX(p.box):CGRectGetMaxX(p.box);
            if(fabs(x-edge)>24*unit||!visiblePart(s,p,CGRectMake(edge-5,y-8,10,16)))continue;
            auto dock=onPane(s,p,area,unit,{p.id,p.owner,sign,-1,false});
            if(!dock.steps.empty())return dock;
        }
    }
    return {};
}
inline Route routeFor(habitat::Scene const &s,CGRect area,int mode,double scale,Vec here,int salt){
    Route route;
    double ox=CGRectGetMinX(area),oy=CGRectGetMinY(area);
    if(mode==1){
        auto q=habitat::ledges(s,area,true);
        std::sort(q.begin(),q.end(),[&](auto a,auto b){return CGRectGetMaxY(a.base)<CGRectGetMaxY(b.base);});
        if(q.empty())return route;
        for(int i=salt%min(2,int(q.size()));i<int(q.size())&&route.steps.size()<3;i++){
            auto p=q[i];
            double u=min(scale,std::floor(p.height/32.*2)/2);
            if(u<.99)continue;
            double x=CGRectGetMidX(p.base),y=CGRectGetMaxY(p.base)-std::round(p.base.size.height*.11);
            double side=x>CGRectGetMidX(area)?-1:1;
            double rim=p.base.size.width*.45,length=rim+43*u;
            auto runway=CGRectMake(min(x,x+side*length),CGRectGetMinY(p.base),length,p.base.size.height+u*32);
            if(!habitat::clear(s,runway))continue;
            Vec dest{(x-ox)/scale,(y-oy)/scale};
            if(dest.y<10||dest.x<21*u/scale||dest.x>area.size.width/scale-21*u/scale)continue;
            if(!route.steps.empty()&&norm(dest-route.steps.back().p)>230)continue;
            route.steps.push_back({dest,1,u/scale,rim/scale});route.bases.push_back(p.base);
        }
        return route;
    }
    return windowRoute(s,area,scale,here,mode==3);
}
}
