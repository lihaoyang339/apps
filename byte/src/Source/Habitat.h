#pragma once
#import <AppKit/AppKit.h>
#import <ApplicationServices/ApplicationServices.h>
#include <vector>
#include <algorithm>
#include <cmath>
namespace habitat {
struct Pane {
    CGRect box;
    CGWindowID id;
    int owner;
    size_t depth;
    bool front;
};
struct Scene {
    std::vector<Pane> panes;
    std::vector<CGRect> folders, other, cover, windows;
    bool trusted=false;
};
static id read(AXUIElementRef e, NSString *key) {
    CFTypeRef v=nullptr;
    if(AXUIElementCopyAttributeValue(e,(__bridge CFStringRef)key,&v)) return nil;
    return CFBridgingRelease(v);
}
static CGRect fromQuartz(CGRect r,double top) { r.origin.y=top-CGRectGetMaxY(r); return r; }
static Scene observe(double top,bool needFolders,int front) {
    Scene scene;
    NSArray *windows=CFBridgingRelease(CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly|kCGWindowListExcludeDesktopElements,kCGNullWindowID));
    for(NSDictionary *w in windows){
        int pid=[w[(id)kCGWindowOwnerPID] intValue], level=[w[(id)kCGWindowLayer] intValue];
        if(pid==getpid()||level<0||level>NSFloatingWindowLevel||[w[(id)kCGWindowAlpha] doubleValue]<.03)continue;
        CGRect r={};
        if(!CGRectMakeWithDictionaryRepresentation((__bridge CFDictionaryRef)w[(id)kCGWindowBounds],&r)||r.size.width<12||r.size.height<12)continue;
        r=fromQuartz(r,top);
        if(level==0&&r.size.width>=205&&r.size.height>=126){
            CGWindowID idNumber=[w[(id)kCGWindowNumber] unsignedIntValue];
            if(idNumber)scene.panes.push_back({r,idNumber,pid,scene.cover.size(),pid==front});
            if(pid==front)scene.windows.push_back(r);
        }
        scene.cover.push_back(r);
    }
    if(!needFolders)return scene;
    scene.trusted=AXIsProcessTrusted();
    if(!scene.trusted)return scene;
    pid_t pid=[NSRunningApplication runningApplicationsWithBundleIdentifier:@"com.apple.finder"].firstObject.processIdentifier;
    if(pid<1)return scene;
    auto app=AXUIElementCreateApplication(pid);
    AXUIElementSetMessagingTimeout(app,.22);
    for(id o in read(app,@"AXChildren")){
        auto s=(__bridge AXUIElementRef)o;
        if(![read(s,@"AXSubrole") isEqual:@"AXDesktop"])continue;
        for(id a in read(s,@"AXChildren"))for(id b in read((__bridge AXUIElementRef)a,@"AXChildren")){
            auto c=(__bridge AXUIElementRef)b;
            if(![read(c,@"AXRole") isEqual:@"AXImage"])continue;
            id v=read(c,@"AXFrame");CGRect r={};
            if(!v||CFGetTypeID((__bridge CFTypeRef)v)!=AXValueGetTypeID()||!AXValueGetValue((__bridge AXValueRef)v,kAXValueTypeCGRect,&r))continue;
            r=fromQuartz(r,top);
            NSURL *url=read(c,@"AXURL");
            if([url isKindOfClass:NSURL.class]&&url.isFileURL&&url.hasDirectoryPath&&!url.pathExtension.length&&![url.path hasPrefix:@"/Volumes/"]&&![url.path isEqual:@"/"])scene.folders.push_back(r);
            else scene.other.push_back(r);
        }
    }
    CFRelease(app);return scene;
}
struct Perch{CGRect base;double height;};
static bool clear(const Scene &scene,CGRect r) {
    return std::none_of(scene.cover.begin(),scene.cover.end(),[&](CGRect w){return CGRectIntersectsRect(r,w);});
}
static std::vector<Perch> ledges(const Scene &scene,CGRect screen,bool folder) {
    std::vector<Perch> out;
    for(auto r:folder?scene.folders:scene.windows){
        double h=folder?std::clamp(r.size.width*.83,42.,78.):98.;
        double x=CGRectGetMidX(r),y=CGRectGetMaxY(r);
        if(folder){
            if(!clear(scene,CGRectInset(r,2,2)))continue;
            for(auto &set:{&scene.folders,&scene.other})for(CGRect q:*set){
                if(CGRectGetMinY(q)>y&&fabs(CGRectGetMidX(q)-x)<r.size.width*.9)
                    h=std::min(h,CGRectGetMinY(q)-y-20.);
            }
        }
        h=std::min(h,CGRectGetMaxY(screen)-y-2);
        if(h<30)continue;
        CGRect area=CGRectMake(x-h*.43,y+1,h*.86,h);
        if(CGRectContainsRect(screen,area)&&clear(scene,area))out.push_back({r,h});
    }
    return out;
}
}
