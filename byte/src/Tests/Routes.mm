#include "../Source/Ledges.h"
#include <cassert>
int main(){@autoreleasepool{
    using namespace bytepet;
    [NSApplication sharedApplication];
    auto scr=NSScreen.mainScreen;
    auto bounds=scr.visibleFrame;
    auto s=habitat::observe(NSMaxY(NSScreen.screens.firstObject.frame),true,NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier);
    auto a=routeFor(s,bounds,1,1.5,{180,6},0);
    auto b=routeFor(s,bounds,2,1.5,{180,6},0);
    auto c=routeFor(s,bounds,3,1.5,{180,6},0);
    printf("trusted=%d actual_folders=%zu exposed_stops=%zu real_window_tops=%zu window_grips=%zu\n",s.trusted,s.folders.size(),a.steps.size(),b.steps.size(),c.steps.size());
    auto sim=s;sim.cover.clear();
    auto path=routeFor(sim,bounds,1,1.5,{180,6},0);
    printf("unobstructed_route=%zu\n",path.steps.size());
    if(!path.steps.empty()){
        assert(path.valid(sim,1));auto first=path.bases.front();sim.cover.push_back(first);
        assert(!path.valid(sim,1));
    }
    habitat::Scene blank;
    assert(routeFor(blank,bounds,1,1.5,{120,6},0).steps.empty());
    blank.folders={{NSMinX(bounds)+180,NSMinY(bounds)+155,64,64}};
    auto one=routeFor(blank,bounds,1,1.5,{120,6},0);assert(one.steps.size()==1);
    blank.folders.clear();assert(!one.valid(blank,1));printf("No synthetic fallbacks. OK\n");
}}
