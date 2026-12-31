#include "Surface.h"
#include "Ledges.h"

static NSUserDefaults *pref(){
    static NSUserDefaults *settings=[[NSUserDefaults alloc] initWithSuiteName:@"studio.jackli.ByteDesktop"];
    return settings;
}
static void rememberDemo(bool armed){
    if(armed)[pref() setDouble:NSDate.date.timeIntervalSince1970+900 forKey:@"pixelRequestedDemo"];
    else [pref() removeObjectForKey:@"pixelRequestedDemo"];
}
// The movement model bounds the sprite. AppKit must not shift its clear padding mid-jump.
@interface BytePanel:NSPanel
@end
@implementation BytePanel
-(NSRect)constrainFrameRect:(NSRect)frame toScreen:(NSScreen*)screen{return frame;}
@end
static NSPanel *makePanel(){
    NSPanel *p=[[BytePanel alloc]initWithContentRect:NSMakeRect(0,0,168,138)
        styleMask:NSWindowStyleMaskBorderless|NSWindowStyleMaskNonactivatingPanel
        backing:NSBackingStoreBuffered defer:NO];
    p.opaque=NO;p.hasShadow=NO;p.backgroundColor=NSColor.clearColor;
    p.hidesOnDeactivate=NO;p.ignoresMouseEvents=YES;p.releasedWhenClosed=NO;
    p.level=NSFloatingWindowLevel;p.animationBehavior=NSWindowAnimationBehaviorNone;
    p.collectionBehavior=NSWindowCollectionBehaviorCanJoinAllSpaces|NSWindowCollectionBehaviorStationary|
        NSWindowCollectionBehaviorIgnoresCycle|NSWindowCollectionBehaviorFullScreenNone;
    return p;
}
static NSMenuItem *entry(NSMenu *m,NSString *title,id owner,SEL cmd,int tag=0,bool on=false){
    NSMenuItem *i=[m addItemWithTitle:title action:cmd keyEquivalent:@""];
    i.target=owner;i.tag=tag;i.state=on?NSControlStateValueOn:NSControlStateValueOff;return i;
}
static void gap(NSMenu *m){[m addItem:NSMenuItem.separatorItem];}
static NSScreen *at(NSPoint p){
    for(NSScreen *s in NSScreen.screens)if(NSPointInRect(p,s.frame))return s;
    return NSScreen.mainScreen;
}
static SpriteRows place(NSPanel *panel,NSPoint p,double scale,int support=0,double ceiling=0){
    SpriteRows rows;
    auto r=NSMakeRect(round(p.x-OX*scale),round(p.y-(H-OY)*scale),round(W*scale),round(H*scale));
    if(support==2){
        // The last texel row belongs to the paw. Keep all spare room above it.
        r.origin.y=round(p.y);
        double room=std::floor(ceiling-r.origin.y);
        rows.count=clamp(int(std::floor(room/scale+1e-6)),1,pawEnd);
        rows.first=pawEnd-rows.count;
        r.size.height=round(rows.count*scale);
    }else if(support==3){
        rows.first=OY-gripHeight;
        rows.count=H-rows.first;
        r.size.height=round(rows.count*scale);
        r.origin.y=round(p.y+gripHeight*scale)-r.size.height;
    }
    if(!NSEqualRects(r,panel.frame)){
        if(NSEqualSizes(panel.frame.size,r.size))[panel setFrameOrigin:r.origin];
        else [panel setFrame:r display:NO];
    }
    return rows;
}
@interface ByteApp:NSObject<NSApplicationDelegate,NSMenuDelegate>{
    World w;
    Route track;
    habitat::Scene windowCache;
    bool windowPending,windowLog,cacheBusy,cacheValid;
    double windowAt,cacheAt,followUntil;
    int windowKind;
    Act previousAction;
    Kitty cat;
    Trinket toy;
    NSPanel *main,*object;
    PixelView *art,*prop;
    NSScreen *screen;
    CADisplayLink *link;
    NSStatusItem *status;
    NSMenu *menu;
    NSRect area;
    NSPoint lastClick,clickOffset,dragLast,previous;
    NSMutableSet<NSString*> *focus;
    NSString *note;
    double unit,then,lastScan,scanAt,againAt,dragTime,focusAt,idleCheck,strokesAt,strokeTotal,measurement;
    double hush,pressStart,lastActivity,busyTime,hoverSince,homeX,homeY;
    bool pass,hidden,suspended,focused,scanning,bench,smoke,ignoreFocus,autoVisit,autoFolders,showToy,wasOver;
    int passNo,drive,meterMiss,seq,skips;
    bool demoWaiting,demoInFlight,demoLog;
    double demoScan,demoLogAt;
    int demoStops;
    Act lastDemoAct;
}
@end
@implementation ByteApp
-(Vec)local:(NSPoint)p{return {(p.x-area.origin.x)/unit,(p.y-area.origin.y)/unit};}
-(NSPoint)global:(Vec)p{return NSMakePoint(area.origin.x+p.x*unit,area.origin.y+p.y*unit);}
-(void)chooseScreen:(NSScreen*)s{
    cacheValid=false;screen=s?:NSScreen.mainScreen;area=screen.visibleFrame;
    w.setDisplayScale(unit);w.resize(area.size.width/unit,area.size.height/unit);
}
-(void)save{
    w.save=w.profileChanged=false;
    if(bench||smoke)return;
    [pref() setDouble:w.home.x/w.wide forKey:@"pixelX"];
    [pref() setDouble:0 forKey:@"pixelY"];
    [pref() setObject:screen.deviceDescription[@"NSScreenNumber"] forKey:@"pixelDisplay"];
    [pref() setInteger:w.pets forKey:@"pixelPets"];
    [pref() setDouble:w.mind.trust forKey:@"pixelBond"];
    [pref() setBool:w.storedArrow forKey:@"pixelSecret"];
}
-(void)moveHome{
    w.reset({w.wide*[pref() doubleForKey:@"pixelX"],w.floor},true);
}
-(void)applicationDidFinishLaunching:(NSNotification*)n{
    auto args=NSProcessInfo.processInfo.arguments;
    bench=[args containsObject:@"--measure"];smoke=[args containsObject:@"--smoke"];
    [pref() registerDefaults:@{@"pixelUnit":@1.5,@"pixelX":@.81,@"pixelY":@0,
        @"pixelExplore":@YES,@"pixelVisit":@YES,@"pixelBond":@.13,@"pixelFocus":@[@"com.blackmagic-design.DaVinciResolve",@"com.blackmagic-design.DaVinciResolveAppStore",@"com.lemon.lvpro",@"com.lemon.lvoverseas"]}];
    unit=clamp([pref() doubleForKey:@"pixelUnit"],1.,3.);
    w.color=int([pref() integerForKey:@"pixelScarf"])%4;
    w.pets=int([pref() integerForKey:@"pixelPets"]);
    w.mind.trust=clamp([pref() doubleForKey:@"pixelBond"],.1,1.);
    w.storedArrow=[pref() boolForKey:@"pixelSecret"];w.roam=[pref() boolForKey:@"pixelExplore"];
    w.prank=[pref() boolForKey:@"pixelPrank"];pass=[pref() boolForKey:@"pixelPass"];
    autoVisit=[pref() boolForKey:@"pixelVisit"];autoFolders=[pref() boolForKey:@"pixelFolders"];
    focus=[NSMutableSet setWithArray:[pref() arrayForKey:@"pixelFocus"]];
    auto s=NSScreen.mainScreen;
    for(NSScreen *q in NSScreen.screens)if([q.deviceDescription[@"NSScreenNumber"] isEqual:[pref() objectForKey:@"pixelDisplay"]])s=q;
    [self chooseScreen:s];[self moveHome];
    if(bench){w.reset({.74*w.wide,6},false);w.invite(Butterfly);}
    main=makePanel();object=makePanel();object.level=main.level+1;
    art=[[PixelView alloc]initWithFrame:main.contentView.bounds];main.contentView=art;
    prop=[[PixelView alloc]initWithFrame:object.contentView.bounds];object.contentView=prop;
    if(![art prepare]||![prop prepare]){NSLog(@"Byte: Metal setup failed");exit(6);}
    __weak ByteApp *me=self;art.pointer=^(NSEvent *e){[me input:e];};
    [self daylight];
    w.step(0,[self local:NSEvent.mouseLocation]);[self paint];
    if(!bench){
        status=[NSStatusBar.systemStatusBar statusItemWithLength:NSSquareStatusItemLength];
        auto badge=[NSBundle.mainBundle pathForResource:@"Status" ofType:@"png"];
        NSImage *icon=badge?[[NSImage alloc]initWithContentsOfFile:badge]:nil;
        icon.size=NSMakeSize(20,18);
        status.button.image=icon?:[NSImage imageWithSystemSymbolName:@"pawprint.fill" accessibilityDescription:@"Byte"];
        status.button.toolTip=@"Byte · 像素小猫";status.button.accessibilityLabel=@"Byte";
        menu=[[NSMenu alloc]initWithTitle:@"Byte"];menu.autoenablesItems=NO;menu.delegate=self;
        [self menuNeedsUpdate:menu];status.menu=menu;
    }
    auto center=NSWorkspace.sharedWorkspace.notificationCenter;
    [center addObserver:self selector:@selector(suspend:) name:NSWorkspaceScreensDidSleepNotification object:nil];
    [center addObserver:self selector:@selector(suspend:) name:NSWorkspaceSessionDidResignActiveNotification object:nil];
    [center addObserver:self selector:@selector(resume:) name:NSWorkspaceScreensDidWakeNotification object:nil];
    [center addObserver:self selector:@selector(resume:) name:NSWorkspaceSessionDidBecomeActiveNotification object:nil];
    [center addObserver:self selector:@selector(front:) name:NSWorkspaceDidActivateApplicationNotification object:nil];
    [center addObserver:self selector:@selector(space:) name:NSWorkspaceActiveSpaceDidChangeNotification object:nil];
    [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(screens:) name:NSApplicationDidChangeScreenParametersNotification object:nil];
    link=[main displayLinkWithTarget:self selector:@selector(frame:)];
    link.preferredFrameRateRange=CAFrameRateRangeMake(60,60,60);
    [link addToRunLoop:NSRunLoop.mainRunLoop forMode:NSRunLoopCommonModes];
    againAt=w.mind.rnd(46,112);
    [self front:nil];[self visibility];
    printf("Byte Pixel ready, refresh=%ld, AX=%d, visible=%d\n",(long)screen.maximumFramesPerSecond,AXIsProcessTrusted(),main.isVisible);fflush(stdout);
    if(smoke)[self verify];
    if(!bench&&!smoke){
        if([args containsObject:@"--demo-window"]){
            windowLog=true;windowPending=true;windowKind=2;windowAt=.6;
        }else if([args containsObject:@"--demo-folders"]){
            rememberDemo(true);demoLog=true;[self armFolders];
        }else if([pref() doubleForKey:@"pixelRequestedDemo"]>NSDate.date.timeIntervalSince1970){
            demoWaiting=true;demoScan=.82;note=@"等一个露出的桌面文件夹…";
        }
    }
}
-(void)daylight{
    auto c=[NSCalendar.currentCalendar components:NSCalendarUnitHour fromDate:NSDate.date];
    w.mind.night=(c.hour>=23||c.hour<7)?1:.0;
    w.reduced=NSWorkspace.sharedWorkspace.accessibilityDisplayShouldReduceMotion;
}
-(void)visibility{
    if(hidden||focused||suspended){
        link.paused=YES;[main orderOut:nil];[object orderOut:nil];showToy=false;
        w.down=false;w.grabbed=false;seq++;if(!w.sleep)w.reset(w.home,false);
    }else{
        then=0;link.paused=NO;[main orderFrontRegardless];[self paint];
    }
}
-(void)suspend:(id)n{suspended=true;[self visibility];}
-(void)resume:(id)n{suspended=false;[self daylight];[self front:nil];[self visibility];}
-(void)space:(id)n{seq++;if(w.anchor)w.reset(w.home,false);[self front:nil];}
-(void)front:(id)n{
    auto app=NSWorkspace.sharedWorkspace.frontmostApplication;
    bool next=!bench&&!smoke&&[focus containsObject:app.bundleIdentifier?:@""];
    if(next!=focused){focused=next;[self visibility];}
    if(w.anchor==1&&n&&!demoInFlight)w.goHome();if(!demoWaiting&&!windowPending)note=nil;
}
-(void)screens:(id)n{
    seq++;double x=w.home.x/w.wide;
    [self chooseScreen:[NSScreen.screens containsObject:screen]?screen:NSScreen.mainScreen];
    w.reset({x*w.wide,w.floor},false);[self save];
}
-(void)menuNeedsUpdate:(NSMenu*)target{
    [menu removeAllItems];
    entry(menu,@"回到我这边",self,@selector(call:)).enabled=!focused;
    entry(menu,w.onWindow()?@"从窗沿下来":windowPending?@"取消等待窗口":@"跳上当前窗口",self,@selector(visit:),2).enabled=!hidden&&!focused;
    entry(menu,demoWaiting?@"取消等待文件夹":w.anchor==1?@"跳回原位":@"爬一下桌面文件夹",self,@selector(visit:),1).enabled=!hidden&&!focused;
    entry(menu,@"陪我捉蝴蝶",self,@selector(play:),Butterfly);
    entry(menu,w.sleep?@"轻轻叫醒":@"原地睡觉",self,@selector(nap:));
    entry(menu,hidden?@"恢复显示":@"演示隐藏",self,@selector(hide:));
    gap(menu);
    NSMenu *games=[NSMenu new];games.autoenablesItems=NO;
    entry(menu,@"换个玩法",nil,nil).submenu=games;
    entry(games,@"滚毛线球",self,@selector(play:),Yarn);
    entry(games,@"追小羽毛",self,@selector(play:),Feather);
    entry(games,@"扑萤火虫",self,@selector(play:),Firefly);
    entry(games,@"偷一次鼠标",self,@selector(play:),Mouse);
    entry(games,@"变个小魔术",self,@selector(play:),Flower);
    entry(games,@"打个滚",self,@selector(play:),Roll);
    gap(games);
    entry(games,w.onWindow()?@"从窗沿下来":@"跳到窗沿上",self,@selector(visit:),2);
    entry(games,@"挂在窗口上",self,@selector(visit:),3);
    entry(games,demoWaiting?@"取消等待文件夹":w.anchor==1?@"跳回原位":AXIsProcessTrusted()?@"来一轮文件夹跑酷":@"允许识别真实文件夹…",self,@selector(visit:),1);
    if(note||focused)entry(menu,focused?@"当前应用已开启专注隐藏":note,nil,nil).enabled=NO;
    NSMenu *look=[NSMenu new];look.autoenablesItems=NO;
    entry(menu,@"大小和围巾",nil,nil).submenu=look;
    int j=0;for(NSString *s in @[@"迷你",@"日常",@"大号",@"特大"]){
        int tag=std::array<int,4>{10,15,20,25}[j++];entry(look,s,self,@selector(size:),tag,I(unit*10)==tag);}
    gap(look);j=0;for(NSString *s in @[@"樱桃红",@"薄荷绿",@"葡萄紫",@"蜜柑橙"]){
        entry(look,s,self,@selector(scarf:),j,w.color==j);j++;}
    NSMenu *opt=[NSMenu new];opt.autoenablesItems=NO;
    entry(menu,@"日常偏好",nil,nil).submenu=opt;
    entry(opt,@"偶尔在附近散步、找玩具",self,@selector(toggle:),1,w.roam);
    entry(opt,@"偶尔偷鼠标",self,@selector(toggle:),2,w.prank);
    entry(opt,@"自动去窗沿玩",self,@selector(toggle:),3,autoVisit);
    entry(opt,@"自动爬真实文件夹",self,@selector(toggle:),4,autoFolders);
    entry(opt,@"鼠标穿透",self,@selector(toggle:),5,pass);
    auto app=NSWorkspace.sharedWorkspace.frontmostApplication;
    if(app.bundleIdentifier&&app.processIdentifier!=getpid()){
        NSString *s=[NSString stringWithFormat:@"使用 %@ 时隐藏",app.localizedName];
        entry(opt,s,self,@selector(focus:),0,[focus containsObject:app.bundleIdentifier]).representedObject=app.bundleIdentifier;
    }
    gap(opt);
    entry(opt,@"清除互动和位置记忆",self,@selector(forget:));
    entry(opt,@"Byte 2.0.8  ·  Pixel",nil,nil).enabled=NO;
    gap(menu);entry(menu,@"退出 Byte",NSApp,@selector(terminate:)).keyEquivalent=@"q";
    for(NSMenuItem *i in menu.itemArray)if(i.action==@selector(nap:)||i.action==@selector(play:)||i.submenu==games)i.enabled=!hidden&&!focused;
}
-(void)call:(id)sender{
    windowPending=false;hidden=false;seq++;demoWaiting=demoInFlight=false;rememberDemo(false);
    auto mouse=NSEvent.mouseLocation;
    [self chooseScreen:at(mouse)];Vec q=[self local:mouse];q.x+=(q.x>w.wide*.5?-53:53);q.y-=21;
    q=w.inside(q);w.reset(q,false);w.pos=q;w.drop({});[self save];[self visibility];
}
-(void)play:(NSMenuItem*)item{
    if(w.inMotion())return;
    windowPending=false;seq++;note=nil;demoWaiting=demoInFlight=false;rememberDemo(false);
    if(w.anchor||!w.grounded()){w.goHome();return;}
    if(norm(w.home-w.pos)>1)w.home=w.pos;
    if(item.tag==Flower||item.tag==Roll)w.start(Act(item.tag));else w.invite(Act(item.tag));
}
-(void)nap:(id)i{
    if(w.inMotion())return;
    if(!smoke)rememberDemo(false);windowPending=false;demoWaiting=demoInFlight=false;seq++;
    if(w.anchor||!w.grounded()){w.goHome();return;}
    w.start(w.sleep?Stretch:Nap);
}
-(void)hide:(id)i{hidden=!hidden;[self visibility];}
-(void)size:(NSMenuItem*)i{unit=i.tag/10.;[pref() setDouble:unit forKey:@"pixelUnit"];[self screens:nil];}
-(void)scarf:(NSMenuItem*)i{w.color=int(i.tag);[pref() setInteger:i.tag forKey:@"pixelScarf"];if(w.idle())w.start(Smile);}
-(void)forget:(id)i{
    w.pets=0;w.mind.trust=.13;w.mind.history.clear();w.storedArrow=false;w.reset({.81*w.wide,6});
    [self save];
}
-(void)focus:(NSMenuItem*)i{
    NSString *bid=i.representedObject;
    if([focus containsObject:bid])[focus removeObject:bid];else [focus addObject:bid];
    [pref() setObject:focus.allObjects forKey:@"pixelFocus"];[self front:nil];
}
-(void)askFinder{
    AXIsProcessTrustedWithOptions((__bridge CFDictionaryRef)@{(__bridge NSString*)kAXTrustedCheckOptionPrompt:@YES});
}
-(void)toggle:(NSMenuItem*)i{
    switch(i.tag){
        case 1:w.roam=!w.roam;[pref() setBool:w.roam forKey:@"pixelExplore"];if(!w.roam&&w.toy!=None)w.goHome();break;
        case 2:w.prank=!w.prank;[pref() setBool:w.prank forKey:@"pixelPrank"];break;
        case 3:autoVisit=!autoVisit;[pref() setBool:autoVisit forKey:@"pixelVisit"];break;
        case 4:if(!autoFolders&&!AXIsProcessTrusted()){[self askFinder];return;}
            autoFolders=!autoFolders;[pref() setBool:autoFolders forKey:@"pixelFolders"];break;
        case 5:pass=!pass;[pref() setBool:pass forKey:@"pixelPass"];main.ignoresMouseEvents=YES;break;
    }
    againAt=w.now+w.mind.rnd(11,25);
}
-(void)armFolders{
    windowPending=false;seq++;if(w.anchor)w.goHome();else if(w.sleep)w.reset(w.home,false);
    demoWaiting=true;demoInFlight=false;demoStops=0;demoScan=w.now+.42;demoLogAt=0;
    if(!AXIsProcessTrusted()){
        note=@"等待允许 Byte Pixel 控制设备";[self askFinder];
    }else note=@"等一个露出的桌面文件夹…";
}
-(void)checkDemo{
    if(demoWaiting&&w.now>=demoScan&&!scanning&&!w.down&&!w.grabbed&&!w.held){
        bool trusted=AXIsProcessTrusted();
        demoScan=w.now+(trusted?1.35:1.);
        if(!trusted){
            if(demoLog&&w.now>=demoLogAt){puts("Demo awaiting user authorization");fflush(stdout);demoLogAt=w.now+15;}
            return;
        }
        if(!NSEvent.pressedMouseButtons&&!w.anchor&&w.act!=Land&&w.act!=Dizzy&&w.toy==None)[self scan:1 requested:true];
    }
    if(!demoInFlight)return;
    if(w.act!=lastDemoAct){
        lastDemoAct=w.act;
        if(w.act==Peek&&w.anchor==1){
            ++demoStops;if(demoStops==1)rememberDemo(false);
            if(demoLog){printf("Perched %d/%zu on visible Finder folder, window=%d\n",demoStops,track.steps.size(),main.isVisible);fflush(stdout);}
        }
    }
    if(w.anchor!=1){
        demoInFlight=false;
        if(demoLog){printf("Demo ended, reached=%d/%zu\n",demoStops,track.steps.size());fflush(stdout);}
        if(!demoStops&&!w.grabbed&&!w.sleep){demoWaiting=true;demoScan=w.now+2;}
    }
}
-(void)endVisit:(id)i{seq++;w.goHome();}
-(void)visit:(NSMenuItem*)i{
    if(i.tag==1){
        if(demoWaiting){demoWaiting=false;rememberDemo(false);note=nil;seq++;return;}
        if(w.anchor==1){demoInFlight=false;rememberDemo(false);[self endVisit:i];return;}
        rememberDemo(true);[self armFolders];return;
    }
    demoWaiting=demoInFlight=false;rememberDemo(false);seq++;note=nil;
    if(windowPending){windowPending=false;return;}
    if(w.onWindow()){w.goHome();return;}
    if(w.anchor)w.goHome();
    if(w.sleep||w.act==Dizzy||w.toy!=None)w.reset(w.home,false);
    windowPending=true;windowKind=int(i.tag);windowAt=w.now+.15;
}
-(void)scan:(int)type requested:(bool)requested{
    if(scanning||w.down||hidden||focused||suspended)return;
    if(type==1&&!AXIsProcessTrusted()){if(w.anchor)w.goHome();return;}
    scanning=true;lastScan=w.now;int ticket=seq;
    int pid=NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier;
    double top=NSMaxY(NSScreen.screens.firstObject.frame),factor=unit;CGRect bounds=area;
    Vec origin=w.pos;int salt=int(w.mind.rnd(0,12)),check=w.anchor;
    Hook binding=check>1?track.hook:Hook{};
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY,0),^{
        @autoreleasepool{
            auto scene=habitat::observe(top,type==1,pid);
            auto plan=check>1?windowRoute(scene,bounds,factor,origin,false,binding)
                              :routeFor(scene,bounds,type,factor,origin,salt);
            dispatch_async(dispatch_get_main_queue(),^{
                [self applyScene:scene plan:plan kind:type validate:check requested:requested ticket:ticket];
            });
        }
    });
}
-(void)applyScene:(const habitat::Scene&)scene plan:(const Route&)plan kind:(int)type validate:(int)check requested:(bool)requested ticket:(int)ticket{
    scanning=false;
    if(ticket!=seq||w.grabbed||w.down||hidden||focused||suspended)return;
    if(check){
        if(w.anchor!=check)return;
        if(check==1){if(!track.valid(scene,type))w.goHome();return;}
        if(!w.onWindow())return;
        if(plan.steps.empty()){
            if(windowLog){puts("Support lost. Returning under gravity.");fflush(stdout);}
            w.goHome();return;
        }
        if(!CGRectEqualToRect(track.bases.front(),plan.bases.front())){
            if(windowLog&&followUntil<w.now){puts("Following moved or resized window");fflush(stdout);}
            followUntil=w.now+.4;
        }
        track=plan;w.follow(track.steps.front());return;
    }
    if(!requested&&(!w.idle()||demoWaiting||windowPending))return;
    if(w.inMotion()||!w.grounded()||w.act==Dizzy||w.act==Land||NSEvent.pressedMouseButtons)return;
    if(type==1&&demoWaiting){
        if(demoLog&&(w.now>=demoLogAt||!plan.steps.empty())){
            printf("Finder AX=%d folders=%zu available=%zu\n",scene.trusted,scene.folders.size(),plan.steps.size());fflush(stdout);demoLogAt=w.now+12;
        }
        if(plan.steps.empty()){note=@"请露出桌面文件夹和它的上沿";return;}
        demoWaiting=false;demoInFlight=true;lastDemoAct=Sit;
    }
    if(plan.steps.empty()){
        if(requested&&type>1)note=@"等待一个有可见边缘的前台窗口…";
        return;
    }
    note=nil;track=plan;
    if(type>1){
        windowPending=false;w.mount(track.steps.front(),requested);
        if(windowLog){printf("Bound real window, mode=%d, jump height=%.0f pt\n",w.anchor,unit*(w.ledge.p.y-w.pos.y));fflush(stdout);}
    }else w.visit(track.steps);
    againAt=w.now+w.mind.rnd(124,290);
}
-(void)refreshWindows{
    if(cacheBusy||w.now<cacheAt)return;
    cacheBusy=true;cacheAt=w.now+.1;
    double top=NSMaxY(NSScreen.screens.firstObject.frame);
    int front=NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier;
    auto display=screen;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0),^{
        @autoreleasepool{
            auto scene=habitat::observe(top,false,front);
            dispatch_async(dispatch_get_main_queue(),^{
                cacheBusy=false;
                if(display==screen){windowCache=scene;cacheValid=true;}
            });
        }
    });
}
-(void)settleOn:(const Route&)dock top:(bool)above{
    seq++;windowPending=false;note=nil;track=dock;againAt=w.now+125;
    w.mount(track.steps.front(),true,above,!above);
    if(windowLog){puts(above?"Caught real window top":"Grabbed real window side");fflush(stdout);}
}
-(void)releaseDrag:(Vec)v{
    if(!cacheValid){
        windowCache=habitat::observe(NSMaxY(NSScreen.screens.firstObject.frame),false,
                   NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier);
        cacheValid=true;
    }
    if(norm(v)<w.unitsPerMeter*1.2){
        auto top=catchWindow(windowCache,area,unit,w.pos,w.pos,true);
        if(!top.steps.empty()){[self settleOn:top top:true];return;}
        auto side=gripWindow(windowCache,area,unit,w.pos);
        if(!side.steps.empty()){[self settleOn:side top:false];return;}
    }
    w.drop(v);
}
-(void)input:(NSEvent*)ev{
    if(hidden||focused||pass||w.anchor==1||(w.onWindow()&&!w.perched()))return;
    NSPoint q=NSEvent.mouseLocation;double t=ev.timestamp;
    if(ev.type==NSEventTypeRightMouseDown){
        [self menuNeedsUpdate:menu];[NSMenu popUpContextMenu:menu withEvent:ev forView:art];return;
    }
    if(ev.type==NSEventTypeLeftMouseDown){
        seq++;if(!demoWaiting)note=nil;w.down=true;pressStart=t;lastClick=dragLast=q;dragTime=t;w.dragV={};
        auto base=[self global:w.pos];clickOffset=NSMakePoint(q.x-base.x,q.y-base.y);
        w.press({clickOffset.x/unit,clickOffset.y/unit},cat.head);return;
    }
    if(!w.down)return;
    if(ev.type==NSEventTypeLeftMouseDragged){
        if(!w.grabbed&&hypot(q.x-lastClick.x,q.y-lastClick.y)>4){
            w.beginDrag();cacheAt=0;cacheValid=false;windowPending=false;[self refreshWindows];
        }
        if(!w.grabbed)return;
        if(!NSPointInRect(q,screen.frame))[self chooseScreen:at(q)];
        if(t>dragTime){
            double delta=clamp(t-dragTime,.008,.12);
            Vec d{(q.x-dragLast.x)/(unit*delta),(q.y-dragLast.y)/(unit*delta)};
            w.dragV=w.dragV*.48+d*.52;dragTime=t;dragLast=q;
        }
        w.pos=w.inside([self local:NSMakePoint(q.x-clickOffset.x,q.y-clickOffset.y)]);
    }else if(ev.type==NSEventTypeLeftMouseUp){
        w.down=false;
        if(w.grabbed){
            Vec v=w.dragV;
            if(t-dragTime>.077||hypot(q.x-lastClick.x,q.y-lastClick.y)<22)v={};
            w.pos=w.inside([self local:NSMakePoint(q.x-clickOffset.x,q.y-clickOffset.y)]);
            [self releaseDrag:v];
        }else w.release(ev.clickCount==2,t-pressStart);
        if(demoWaiting)demoScan=w.now+1.2;
        w.quietUntil=w.now+.5;[self save];
    }
}
-(void)sample:(NSPoint)point delta:(double)dt{
    if(bench)return;
    [self samplePointer:point buttons:int(NSEvent.pressedMouseButtons)];
}
-(void)samplePointer:(NSPoint)point buttons:(int)buttons{
    if(w.down){
        if(!(buttons&1)&&CACurrentMediaTime()-max(pressStart,dragTime)>.15){
            w.down=false;if(w.grabbed)[self releaseDrag:Vec{}];
        }
        return;
    }
    bool over=[art inside:[main convertPointFromScreen:point]];
    if(over!=wasOver){hoverSince=w.now;strokeTotal=0;wasOver=over;}
    double move=hypot(point.x-previous.x,point.y-previous.y);
    bool slide=pass||!over||(w.anchor&&!(w.anchor==2&&w.perched()))||buttons||move>75;
    if(main.ignoresMouseEvents!=slide)main.ignoresMouseEvents=slide;
    if(!pass&&over&&!buttons&&w.idle()&&w.now-strokesAt>4){
        if(move<15)strokeTotal+=move;
        if(strokeTotal>43&&w.now-hoverSince>.29){
            w.tap(true,false,false);strokesAt=w.now;strokeTotal=0;
        }
    }
    previous=point;
    bool busy=buttons&&!w.grabbed;
    if(w.onWindow()){
        if(buttons)followUntil=w.now+.15;
        if(w.now<followUntil){
            auto latest=movingPane(track.hook,area,unit,NSMaxY(NSScreen.screens.firstObject.frame));
            if(!latest.steps.empty()&&!CGRectEqualToRect(latest.bases.front(),track.bases.front())){
                track=std::move(latest);
                w.follow(track.steps.front());
            }
        }
        double period=w.now<followUntil?.065:w.perched()?.15:.078;
        if(w.now-lastScan>=period)[self scan:w.anchor requested:false];
    }else if(w.anchor==1){
        if(busy||(!demoInFlight&&NSPointInRect(point,NSInsetRect(track.bases.back(),-7,-7))))w.goHome();
        else if(w.now-lastScan>.65)[self scan:1 requested:false];
    }else if(windowPending){
        if(!scanning&&!busy&&w.now>windowAt&&!w.inMotion()&&w.grounded()&&w.act!=Land){
            windowAt=w.now+.9;[self scan:windowKind requested:true];
        }
    }else if(!demoWaiting&&w.now>againAt&&w.idle()&&!w.reduced&&w.quietUntil<w.now&&!busy&&w.now-w.manualAt>20){
        againAt=w.now+w.mind.rnd(94,203);
        if(autoFolders&&AXIsProcessTrusted()&&(!autoVisit||w.mind.chance(.63)))[self scan:1 requested:false];
        else if(autoVisit)[self scan:2 requested:false];
    }
}
-(void)paint{
    if(w.anchor==1&&main.level!=CGWindowLevelForKey(kCGDesktopIconWindowLevelKey)+1){
        main.level=CGWindowLevelForKey(kCGDesktopIconWindowLevelKey)+1;
    }else if(w.anchor!=1&&main.level!=NSFloatingWindowLevel)main.level=NSFloatingWindowLevel;
    int support=w.onWindow()&&(w.perched()||w.act==Land)?w.anchor:0;
    SpriteRows rows=place(main,[self global:w.pos],unit*w.scale,support,NSMaxY(area));
    cat.paint(w.pose);
    if(![art render:cat rows:rows]&&bench)meterMiss++;
    if(w.toy!=None){
        place(object,[self global:w.target],unit);
        toy.paintToy(w.toy,w.now,w.spin,w.style,w.caught);
        [prop render:toy rows:SpriteRows{}];
        if(!showToy){showToy=true;[object orderFrontRegardless];}
    }else if(showToy){showToy=false;[object orderOut:nil];}
}
-(void)frame:(CADisplayLink*)d{
    if(suspended||hidden||focused)return;
    double t=d.targetTimestamp,dt=then?clamp(t-then,0.,w.held?3.:.064):1./60.;then=t;
    auto q=NSEvent.mouseLocation;
    if(bench){
        if(!measurement)measurement=t;
        if(t-measurement>.35&&!art->stats)art->stats=std::make_shared<Telemetry>();
        if(t-measurement>20.35){
            [link invalidate];auto log=art->stats;
            printf("missed renders=%d\n",meterMiss);
            dispatch_after(dispatch_time(DISPATCH_TIME_NOW,180*NSEC_PER_MSEC),dispatch_get_main_queue(),^{log->report();[NSApp terminate:nil];});
            return;
        }
        if(w.idle()){Act a[]={Yarn,Feather,Firefly,Butterfly};w.invite(a[drive++%4]);}
    }
    if(w.now>idleCheck){[self daylight];idleCheck=w.now+60;}
    [self sample:q delta:dt];
    if(demoWaiting||demoInFlight)[self checkDemo];
    bool falling=w.held&&!w.returning&&!w.impact&&!w.grounded();
    Vec before=w.pos;Vec mouse=bench?Vec{5,230}:[self local:q];
    if(!bench&&(falling||w.grabbed))[self refreshWindows];
    w.step(dt,mouse,!bench&&!w.down&&NSEvent.pressedMouseButtons!=0);
    if(falling&&cacheValid&&!w.impact&&before.y>w.pos.y){
        auto dock=catchWindow(windowCache,area,unit,before,w.pos,false);
        if(!dock.steps.empty()){[self settleOn:dock top:true];w.step(0,mouse);}
    }
    [self paint];
    if(windowLog&&w.onWindow()&&w.act!=previousAction){
        previousAction=w.act;
        if(w.act==Fly)printf("Direct jump: %.3f s at %.1f m/s^2\n",w.duration,w.earthGravity);
        if(w.act==Land)puts("Paws on window");
        if(w.perched()){
            auto r=track.bases.front();
            double y=w.anchor==3?NSMaxY(main.frame):NSMinY(main.frame);
            printf("Perched on real %s, edge error=%.2f pt, visible=%d\n",w.anchor==2?"window top":"inner rim",abs(y-CGRectGetMaxY(r)),main.isVisible);
            windowLog=false;
        }
        fflush(stdout);
    }
    if(w.profileChanged||w.save)[self save];
}
-(void)verify{
    bool ok=main.isVisible&&[menu itemWithTitle:@"回到我这边"]&&main.styleMask&NSWindowStyleMaskNonactivatingPanel;
    ok=ok&&[art inside:NSMakePoint(OX*unit,(H-OY+22)*unit)]&&![art inside:NSMakePoint(1,1)];
    double rim=NSMaxY(area)-66;
    Stop landing{[self local:NSMakePoint(NSMidX(area),rim)],2,min(unit,1.25)/unit,0,1};
    w.mount(landing,true,true);w.step(.016,{0,0});[self paint];
    auto rows=art->visibleRows;
    bool contact=false;
    for(int i=OX-16;i<=OX+16;i++){
        NSPoint foot=NSMakePoint((i+.5)*NSWidth(art.bounds)/W,.5);
        if(cat.px[OY*W+i]==(0xff000000|ink)&&[art inside:foot])contact=true;
    }
    bool aligned=contact&&NSMinY(main.frame)==rim&&NSMaxY(main.frame)<=NSMaxY(area)
        &&rows.first+rows.count==pawEnd&&![art inside:NSMakePoint(NSMidX(art.bounds),-.1)];
    printf("Window at %.1f pt, rendered paw boundary %.1f pt, contact and hit-test: %s\n",
        rim,NSMinY(main.frame),aligned?"OK":"FAILED");
    ok=ok&&aligned;
    w.reset(w.home);w.step(.016,{0,0});[self paint];
    [self hide:nil];ok=ok&&hidden&&!main.isVisible&&!object.isVisible&&link.paused;
    [self hide:nil];ok=ok&&!hidden&&main.isVisible&&!link.paused;
    [self nap:nil];ok=ok&&w.sleep;[self nap:nil];ok=ok&&!w.sleep;
    w.invite();w.step(.016,{0,0});[self paint];ok=ok&&object.isVisible;
    w.reset(w.home);w.step(.016,{0,0});[self paint];ok=ok&&!object.isVisible;
    w.reset({w.wide-48,w.floor},false);w.beginDrag();w.drop({6*w.unitsPerMeter,230});
    for(int j=0;j<120;j++){
        w.step(1./60,{0,0});[self samplePointer:[self global:w.pos+Vec{0,20}] buttons:1];
        ok=ok&&main.isVisible&&main.alphaValue==1&&main.ignoresMouseEvents&&w.grounded();
    }
    ok=ok&&w.act==Dizzy;[self samplePointer:NSZeroPoint buttons:0];
    w.beginDrag();w.pos.y=w.floor+w.unitsPerMeter;w.drop({});
    for(int j=1;j<=28;j++){
        w.step(1./60,{0,0});
        double expected=max(0.,1.-4.9*pow(j/60.,2));
        ok=ok&&abs((w.pos.y-w.floor)/w.unitsPerMeter-expected)<1e-7;
    }
    ok=ok&&w.grounded()&&w.home.y==w.floor;
    printf("Lifecycle, menus, sleep, invitation, hit-test, grounded collision and 1 m fall: %s\n",ok?"OK":"FAILED");fflush(stdout);if(!ok)exit(7);
    [NSApp terminate:nil];
}
-(void)applicationWillTerminate:(NSNotification*)n{
    [link invalidate];[NSWorkspace.sharedWorkspace.notificationCenter removeObserver:self];
    [NSNotificationCenter.defaultCenter removeObserver:self];
}
@end
int main(){@autoreleasepool{
    [NSApplication sharedApplication];[NSApp setActivationPolicy:NSApplicationActivationPolicyAccessory];
    ByteApp *delegate=[ByteApp new];NSApp.delegate=delegate;[NSApp run];
    (void)delegate;
}return 0;}
