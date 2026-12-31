#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>

static NSString *const home = @"wordrail://study/index.html";

@interface RailApp : NSObject <NSApplicationDelegate, NSWindowDelegate, WKURLSchemeHandler, WKNavigationDelegate, WKScriptMessageHandler>
@property (strong) NSWindow *window;
@property (strong) WKWebView *web;
@end

@implementation RailApp

- (void)webView:(WKWebView *)web startURLSchemeTask:(id<WKURLSchemeTask>)task {
    NSURL *url = task.request.URL;
    NSString *name = url.lastPathComponent;
    NSString *mime = @{@"html":@"text/html", @"css":@"text/css", @"js":@"application/javascript",
        @"webp":@"image/webp", @"png":@"image/png", @"mp3":@"audio/mpeg", @"wav":@"audio/wav"}[name.pathExtension];
    BOOL score = [url.path isEqualToString:[@"/score/" stringByAppendingString:name]];
    BOOL asset = [url.path isEqualToString:[@"/" stringByAppendingString:name]];
    NSData *data = nil;
    if ([url.host isEqualToString:@"study"] && mime && (asset || score) && [task.request.HTTPMethod isEqualToString:@"GET"]) {
        NSString *dir = score ? @"Study/score" : @"Study";
        NSURL *file = [NSBundle.mainBundle URLForResource:name withExtension:nil subdirectory:dir];
        if (file) data = [NSData dataWithContentsOfURL:file options:NSDataReadingMappedIfSafe error:nil];
    }
    if (!data) {
        [task didFailWithError:[NSError errorWithDomain:NSURLErrorDomain code:NSURLErrorFileDoesNotExist userInfo:nil]];
        return;
    }
    // Fetch checks the response status before sending audio to the decoder.
    BOOL utf8 = [mime hasPrefix:@"text/"] || [name.pathExtension isEqual:@"js"];
    NSDictionary *headers = @{@"Content-Type":utf8 ? [mime stringByAppendingString:@"; charset=utf-8"] : mime,
                              @"Content-Length":@(data.length).stringValue};
    [task didReceiveResponse:[[NSHTTPURLResponse alloc] initWithURL:url statusCode:200 HTTPVersion:@"HTTP/1.1" headerFields:headers]];
    [task didReceiveData:data];
    [task didFinish];
}

- (void)webView:(WKWebView *)web stopURLSchemeTask:(id<WKURLSchemeTask>)task {}

- (void)webView:(WKWebView *)web decidePolicyForNavigationAction:(WKNavigationAction *)action decisionHandler:(void (^)(WKNavigationActionPolicy))decision {
    BOOL allow = action.targetFrame.mainFrame && [action.request.URL.absoluteString isEqualToString:home];
    decision(allow ? WKNavigationActionPolicyAllow : WKNavigationActionPolicyCancel);
}

- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message {
    if (!message.frameInfo.mainFrame || ![message.frameInfo.request.URL.absoluteString isEqualToString:home]) return;
    if ([message.name isEqualToString:@"touch"]) {
        NSHapticFeedbackPattern pattern = [message.body isEqual:@5] ? NSHapticFeedbackPatternGeneric : NSHapticFeedbackPatternAlignment;
        [NSHapticFeedbackManager.defaultPerformer performFeedbackPattern:pattern performanceTime:NSHapticFeedbackPerformanceTimeNow];
    } else if ([message.name isEqualToString:@"store"] && [message.body isKindOfClass:NSDictionary.class]) {
        NSString *key = message.body[@"key"], *value = message.body[@"value"];
        if ([@[@"wr.public",@"wr.audio.v1"] containsObject:key] && [value isKindOfClass:NSString.class] && value.length <= 64000)
            [NSUserDefaults.standardUserDefaults setObject:value forKey:key];
    }
}

- (WKUserScript *)bridge {
    NSMutableDictionary *saved = [NSMutableDictionary dictionary];
    for (NSString *key in @[@"wr.public",@"wr.audio.v1"]) {
        NSString *value = [NSUserDefaults.standardUserDefaults stringForKey:key];
        if (value) saved[key] = value;
    }
    NSData *json = [NSJSONSerialization dataWithJSONObject:saved options:0 error:nil];
    NSString *prefs = [[NSString alloc] initWithData:json encoding:NSUTF8StringEncoding];
    NSString *js = [NSString stringWithFormat:
        @"(()=>{const data=%@, native=window.webkit.messageHandlers;"
         "window.railStore={getItem:key=>data[key]||null,setItem(key,value){data[key]=value;native.store.postMessage({key,value})}};"
         "window.RailSave={hit:(_,n)=>native.touch.postMessage(n),stopTouch(){}};})();",prefs];
    return [[WKUserScript alloc] initWithSource:js injectionTime:WKUserScriptInjectionTimeAtDocumentStart forMainFrameOnly:YES];
}

- (void)navigate:(NSMenuItem *)item {
    NSString *command = [NSString stringWithFormat:@"window.macCommand?.('%@')", item.representedObject];
    [self.web evaluateJavaScript:command completionHandler:nil];
}

- (NSMenu *)submenu:(NSString *)title {
    NSMenuItem *root = [NSApp.mainMenu addItemWithTitle:title action:nil keyEquivalent:@""];
    root.submenu = [[NSMenu alloc] initWithTitle:title];
    return root.submenu;
}

- (void)buildMenus {
    NSApp.mainMenu = [NSMenu new];
    NSMenu *app = [self submenu:@"WordRail"];
    [app addItemWithTitle:@"关于 WordRail" action:@selector(orderFrontStandardAboutPanel:) keyEquivalent:@""];
    [app addItem:NSMenuItem.separatorItem];
    [app addItemWithTitle:@"隐藏 WordRail" action:@selector(hide:) keyEquivalent:@"h"];
    [app addItemWithTitle:@"退出 WordRail" action:@selector(terminate:) keyEquivalent:@"q"];
    NSMenu *study = [self submenu:@"练习"];
    for (NSArray *row in @[@[@"选择车站…",@"j",@"route"],@[@"单词测验",@"1",@"quiz"],@[@"翻词卡",@"2",@"flash"],
        @[@"进入或退出复习",@"r",@"review"],@[@"播放或暂停音乐",@"p",@"play"],@[@"声音与触感…",@",",@"mix"],
        @[@"切换车窗风景",@"0",@"scenery"]]) {
        NSMenuItem *item = [study addItemWithTitle:row[0] action:@selector(navigate:) keyEquivalent:row[1]];
        item.target = self;
        item.representedObject = row[2];
    }
    NSMenu *window = [self submenu:@"窗口"];
    [window addItemWithTitle:@"最小化" action:@selector(performMiniaturize:) keyEquivalent:@"m"];
    [window addItemWithTitle:@"缩放" action:@selector(performZoom:) keyEquivalent:@""];
    NSMenuItem *full = [window addItemWithTitle:@"切换全屏幕" action:@selector(toggleFullScreen:) keyEquivalent:@"f"];
    full.keyEquivalentModifierMask = NSEventModifierFlagCommand | NSEventModifierFlagControl;
    [window addItemWithTitle:@"关闭窗口" action:@selector(performClose:) keyEquivalent:@"w"];
    NSApp.windowsMenu = window;
}

- (void)applicationDidFinishLaunching:(NSNotification *)note {
    [self buildMenus];
    WKWebViewConfiguration *config = [WKWebViewConfiguration new];
    [config setURLSchemeHandler:self forURLScheme:@"wordrail"];
    config.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeNone;
    config.websiteDataStore = WKWebsiteDataStore.nonPersistentDataStore;
    for (NSString *name in @[@"store",@"touch"]) [config.userContentController addScriptMessageHandler:self name:name];
    [config.userContentController addUserScript:[self bridge]];

    NSRect screen = NSScreen.mainScreen.visibleFrame;
    NSRect frame = NSMakeRect(0,0,MIN(1280,screen.size.width*.9),MIN(800,screen.size.height*.92));
    NSWindowStyleMask style = NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskMiniaturizable |
        NSWindowStyleMaskResizable | NSWindowStyleMaskFullSizeContentView;
    self.window = [[NSWindow alloc] initWithContentRect:frame styleMask:style backing:NSBackingStoreBuffered defer:NO];
    self.window.delegate = self;
    self.window.releasedWhenClosed = NO;
    self.window.title = @"WordRail · 词轨";
    self.window.titleVisibility = NSWindowTitleHidden;
    self.window.titlebarAppearsTransparent = YES;
    self.window.backgroundColor = [NSColor colorWithRed:.06 green:.12 blue:.21 alpha:1];
    self.window.appearance = [NSAppearance appearanceNamed:NSAppearanceNameDarkAqua];
    self.window.contentMinSize = NSMakeSize(680,520);
    self.window.collectionBehavior = NSWindowCollectionBehaviorFullScreenPrimary;
    self.web = [[WKWebView alloc] initWithFrame:frame configuration:config];
    self.web.navigationDelegate = self;
    self.web.underPageBackgroundColor = self.window.backgroundColor;
    self.window.contentView = self.web;
    [self.window center];
    [self.window setFrameAutosaveName:@"WordRailStudy"];
    [self.window makeKeyAndOrderFront:nil];
    [self.window makeFirstResponder:self.web];
    [self.web loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:home]]];
    [NSApp activateIgnoringOtherApps:YES];
}

- (void)webViewWebContentProcessDidTerminate:(WKWebView *)web {
    [web.configuration.userContentController removeAllUserScripts];
    [web.configuration.userContentController addUserScript:[self bridge]];
    [web reload];
}
- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)app { return YES; }
@end

int main(void) {
    @autoreleasepool {
        NSApplication *app = NSApplication.sharedApplication;
        static RailApp *delegate; delegate = [RailApp new];
        app.delegate = delegate;
        [app setActivationPolicy:NSApplicationActivationPolicyRegular];
        [app run];
    }
    return 0;
}
