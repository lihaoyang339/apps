#import <QuartzCore/QuartzCore.h>
#include "../Source/Ledges.h"
#include <cassert>
using namespace bytepet;
static constexpr CGRect area={{0,87},{1920,1118}};
static habitat::Scene single(CGRect r){
    habitat::Scene s;
    s.panes.push_back({r,71,77,0,true});
    s.cover.push_back(r);
    return s;
}
static void checkDock(CGRect box,double unit,int sign){
    auto s=single(box);auto route=windowRoute(s,area,unit,{sign<0?1900./unit:41.,1});
    assert(route.steps.size()==1&&route.hook.id==71);
    auto stop=route.steps.front();assert(stop.mode==2);
    World w(55);w.setDisplayScale(unit);w.resize(1920/unit,1118/unit);
    w.reset({sign<0?1800/unit:70/unit,1},false);w.mount(stop,true);
    int launches=0,landings=0;Kitty k;
    bool jumped=false,landed=false;
    Vec origin=w.pos;
    for(int i=0;i<820;i++){
        w.step(1./60.,{24,50},true);
        assert(w.onWindow()&&w.act!=Walk&&w.act!=Climb&&w.act!=Stroll);
        if(w.act==Prepare)assert(norm(w.pos-origin)<1e-8);
        if(w.act==Fly){
            if(!jumped){launches++;jumped=true;}
            assert(norm(w.dest-stop.p)<1e-7&&norm(w.from-origin)<1e-7);
            double t=w.age,T=w.duration;
            double lift=(stop.p.y-origin.y)/T+4.9*w.unitsPerMeter*T;
            assert(abs(w.pos.y-(origin.y+t*lift-4.9*w.unitsPerMeter*t*t))<1e-7);
            assert(abs(w.pos.x-mix(origin.x,stop.p.x,t/T))<1e-7);
            if(i%3==0)k.paint(w.pose);
        }
        if(w.act==Land&&!landed){landings++;landed=true;}
        if(landed)assert(norm(w.pos-stop.p)<1e-7);
    }
    assert(launches==1&&landings==1&&w.perched()&&fabs(w.pos.y*unit+87-CGRectGetMaxY(box))<.01);
    for(int i=0;i<120;i++){
        auto r=box;r.origin.x+=i*.5;r.origin.y-=i*.2;r.size.width-=.4*i;
        auto scene=single(r);
        auto adjusted=windowRoute(scene,area,unit,{},false,route.hook);
        assert(adjusted.steps.size()==1);
        w.follow(adjusted.steps.front());w.step(1./60.,{0,0},true);
        assert(w.perched()&&fabs(w.pos.y*unit+87-CGRectGetMaxY(r))<.01);
        double ax=(w.pos.x*unit-r.origin.x)/r.size.width;
        assert(fabs(ax-route.hook.along)<.001);
    }
    auto maxed=windowRoute(single(area),area,unit,{},false,route.hook);assert(maxed.steps.front().mode==3);
    w.follow(maxed.steps.front());w.step(.016,{0,0});assert(w.act==Hang);
    assert(fabs(w.pos.y*unit+gripHeight*w.scale*unit-1118)<.01);
    w.follow(stop);w.step(.016,{0,0});assert(w.anchor==2&&w.perched());
    auto lost=single(box);lost.panes[0].id=72;
    assert(windowRoute(lost,area,unit,{},false,route.hook).steps.empty());
    w.goHome();double old=w.pos.y;
    for(int i=0;i<90;i++){w.step(1./60.,{0,0});assert(w.pos.y<=old+.001);old=w.pos.y;}
    assert(w.grounded()&&!w.onWindow());
    Vec a={CGRectGetMidX(box)/unit,(CGRectGetMaxY(box)-87)/unit};
    auto caughtRim=catchWindow(s,area,unit,a+Vec{0,20},a-Vec{0,7},false);
    assert(caughtRim.steps.size()==1);
    w.mount(caughtRim.steps.front(),true,true);
    for(int j=0;j<120;j++)w.step(1./60.,{0,0});
    assert(w.perched()&&norm(w.pos-a)<.001);
    w.press({0,20},{0,-24});w.release(true,.04);
    assert(!w.anchor&&w.held);
    auto grip=gripWindow(s,area,unit,{CGRectGetMaxX(box)/unit,(CGRectGetMidY(box)-87)/unit});
    assert(grip.steps.size()==1&&grip.hook.inward<0);
    w.pos={CGRectGetMaxX(box)/unit,(CGRectGetMidY(box)-87)/unit};
    w.mount(grip.steps.front(),true,false,true);assert(w.act==Fly);
    for(int j=0;j<700;j++)w.step(1./60.,{0,0});assert(w.perched());
    w.beginDrag();assert(!w.anchor&&w.grabbed);w.drop({});
    s.panes.front().depth=1;s.cover.insert(s.cover.begin(),area);
    assert(windowRoute(s,area,unit,{},false,route.hook).steps.empty());
    assert(catchWindow(s,area,unit,a+Vec{0,20},a-Vec{0,7},false).steps.empty());
}
static void checkContact(){
    for(bool left:{false,true})for(Act action:{Land,Loaf,Peek,Knead,Smile,Hang}){
        Kitty k;
        Pose p;p.left=left;p.act=action;p.onPane=true;p.len=3;
        for(int frame=0;frame<180;frame++){
            p.age=frame/60.;p.time=9.+p.age;p.gaze=sin(p.age*4.);
            p.settle=action==Peek||action==Loaf?1.:0.;
            k.paint(p);
            int y=action==Hang?-gripHeight:0;
            int run=0,best=0;
            for(int x=-16;x<=16;x++){
                run=k.get(x,y)==(0xff000000|ink)?run+1:0;
                best=max(best,run);
            }
            assert(best>=5);
        }
    }
    puts("Paw contact on both sides for 2160 rendered frames OK");
}
static void checkMovingPanel(){
    [NSApplication sharedApplication];[NSApp setActivationPolicy:NSApplicationActivationPolicyAccessory];
    CGRect visible=NSScreen.mainScreen.visibleFrame;
    double ceiling=NSMaxY(visible),top=NSMaxY(NSScreen.screens.firstObject.frame);
    NSPanel *panel=[[NSPanel alloc] initWithContentRect:NSMakeRect(NSMidX(visible)-180,ceiling-366,360,300)
        styleMask:NSWindowStyleMaskBorderless|NSWindowStyleMaskNonactivatingPanel backing:NSBackingStoreBuffered defer:NO];
    panel.animationBehavior=NSWindowAnimationBehaviorNone;panel.opaque=NO;panel.hasShadow=NO;panel.backgroundColor=NSColor.clearColor;
    panel.ignoresMouseEvents=YES;panel.hidesOnDeactivate=NO;
    [panel orderFrontRegardless];[panel displayIfNeeded];[CATransaction flush];
    Hook hook{CGWindowID(panel.windowNumber),getpid(),1,.5,false};
    for(int i=0;i<72;i++)@autoreleasepool{
        double rim=ceiling-(i%36)*4;
        [panel setFrameOrigin:NSMakePoint(NSMidX(visible)-180+i,rim-300)];
        [CATransaction flush];
        auto route=movingPane(hook,visible,1.5,top);
        assert(route.steps.size()==1&&CGRectGetMaxY(route.bases.front())==rim);
        auto q=route.steps.front();
        double contact=NSMinY(visible)+(q.p.y+(q.mode==3?gripHeight*q.size:0.))*1.5;
        assert(fabs(contact-rim)<.001);
    }
    [panel orderOut:nil];[CATransaction flush];
    assert(movingPane(hook,visible,1.5,top).steps.empty());
    puts("72 live WindowServer moves with inner and outer contact OK");
}
int main(){@autoreleasepool{
    checkContact();
    checkMovingPanel();
    for(double unit:{1.,1.5,2.,2.5})checkDock({{171,206},{1532,933}},unit,-1);
    for(double unit:{1.,1.5,2.,2.5})for(int sign:{-1,1})checkDock({{170,150},{1550,833}},unit,sign);
    auto empty=habitat::Scene{};
    assert(windowRoute(empty,area,1.5,{110,1}).steps.empty());
    auto r=windowRoute(single(area),area,1.5,{800,1});
    World w(9);w.resize(1280,745);w.mount(r.steps.front(),false);
    for(int i=0;i<900;i++)w.step(1./60.,{0,0});
    assert(w.act==Hang);
    for(int i=0;i<2200;i++)w.step(1./60.,{0,0});
    assert(!w.onWindow()&&w.grounded());
    puts("One ballistic jump, no walk or climb, precise touchdown, 1440 move and resize frames, attachment, drag, release, occlusion and gravity OK");
}}
