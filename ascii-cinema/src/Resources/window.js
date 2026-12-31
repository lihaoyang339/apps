// 字符影院 · 原生窗口（JXA + WebKit + 系统毛玻璃）
// 用法：osascript -l JavaScript window.js <界面地址>
ObjC.import('Cocoa');
ObjC.import('WebKit');

var KEEP = [];   // 防止对象被回收

function run(argv) {
  var url = argv[0];
  var app = $.NSApplication.sharedApplication;
  app.setActivationPolicy($.NSApplicationActivationPolicyRegular);

  try {
    buildMenu(app);
    openWindow(app, url);
  } catch (e) {
    // 原生窗口失败时，退回到用浏览器打开（后台服务照常运行，从程序坞退出即可）
    var cur = Application.currentApplication();
    cur.includeStandardAdditions = true;
    cur.openLocation(url);
  }
  app.activateIgnoringOtherApps(true);
  app.run;
}

function item(menu, title, action, key) {
  var it = menu.addItemWithTitleActionKeyEquivalent(title, action, key || '');
  return it;
}

function buildMenu(app) {
  var main = $.NSMenu.alloc.init;
  var appItem = $.NSMenuItem.alloc.init; main.addItem(appItem);
  var appMenu = $.NSMenu.alloc.initWithTitle('字符影院');
  item(appMenu, '隐藏 字符影院', 'hide:', 'h');
  appMenu.addItem($.NSMenuItem.separatorItem);
  item(appMenu, '退出 字符影院', 'terminate:', 'q');
  appItem.setSubmenu(appMenu);

  var editItem = $.NSMenuItem.alloc.init; main.addItem(editItem);
  var edit = $.NSMenu.alloc.initWithTitle('编辑');
  item(edit, '撤销', 'undo:', 'z');
  item(edit, '重做', 'redo:', 'Z');
  edit.addItem($.NSMenuItem.separatorItem);
  item(edit, '剪切', 'cut:', 'x');
  item(edit, '拷贝', 'copy:', 'c');
  item(edit, '粘贴', 'paste:', 'v');
  item(edit, '全选', 'selectAll:', 'a');
  editItem.setSubmenu(edit);

  var winItem = $.NSMenuItem.alloc.init; main.addItem(winItem);
  var wm = $.NSMenu.alloc.initWithTitle('窗口');
  item(wm, '最小化', 'performMiniaturize:', 'm');
  item(wm, '关闭', 'performClose:', 'w');
  item(wm, '进入全屏', 'toggleFullScreen:', 'f');
  winItem.setSubmenu(wm);

  app.setMainMenu(main);
  KEEP.push(main);
}

function openWindow(app, url) {
  // 有标题栏、可关闭、可最小化、可缩放、内容延伸到标题栏下面
  var style = 1 | 2 | 4 | 8 | 32768;
  var win = $.NSWindow.alloc.initWithContentRectStyleMaskBackingDefer($.NSMakeRect(0, 0, 1220, 800), style, 2, false);
  win.setTitlebarAppearsTransparent(true);
  win.setTitleVisibility(1);
  win.setTitle('字符影院');
  win.setMinSize($.NSMakeSize(940, 640));
  win.setReleasedWhenClosed(false);
  try { win.setAppearance($.NSAppearance.appearanceNamed('NSAppearanceNameDarkAqua')); } catch (e) {}

  var bounds = win.contentView.bounds;
  // 系统毛玻璃底（窗口背后的桌面会被模糊透出来）
  var fx = $.NSVisualEffectView.alloc.initWithFrame(bounds);
  fx.setMaterial(13);          // HUD 材质：深色、通透
  fx.setBlendingMode(0);       // 透出窗口背后
  fx.setState(1);              // 始终激活
  fx.setAutoresizingMask(18);
  win.contentView.addSubview(fx);

  var conf = $.WKWebViewConfiguration.alloc.init;
  try { conf.preferences.setValueForKey(true, 'developerExtrasEnabled'); } catch (e) {}
  try { conf.setMediaTypesRequiringUserActionForPlayback(0); } catch (e) {}
  var wv = $.WKWebView.alloc.initWithFrameConfiguration(bounds, conf);
  wv.setValueForKey(false, 'drawsBackground');   // 透明，让毛玻璃透出来
  wv.setAutoresizingMask(18);
  win.contentView.addSubview(wv);
  wv.loadRequest($.NSURLRequest.requestWithURL($.NSURL.URLWithString(url)));

  ObjC.registerSubclass({
    name: 'ACVDelegate',
    protocols: ['NSWindowDelegate', 'NSApplicationDelegate'],
    methods: {
      'windowWillClose:': { types: ['void', ['id']], implementation: function (n) { $.NSApp.terminate(null); } },
      'applicationShouldTerminateAfterLastWindowClosed:': { types: ['bool', ['id']], implementation: function (a) { return true; } },
    },
  });
  var del = $.ACVDelegate.alloc.init;
  win.setDelegate(del);
  app.setDelegate(del);
  KEEP.push(win, fx, wv, conf, del);

  win.center;
  win.makeKeyAndOrderFront(null);
  win.makeFirstResponder(wv);
}
