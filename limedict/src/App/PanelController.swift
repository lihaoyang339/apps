// PanelController.swift — 从菜单栏下方滑出的浮窗（NSPanel + 毛玻璃 + WKWebView 网页界面）
// 有道的快捷AI窗口也是「原生窗口 + WKWebView 里的网页」（它用 Tauri 包了一层，这里直接用 Swift）。

import AppKit
import WebKit

/// 永不抢焦点的浮动面板：
/// - styleMask 带 .nonactivatingPanel：点它不会激活本 app，前台 app 保持不变
/// - canBecomeKey 默认 false：不会成为 key window，键盘始终留在下面的窗口
/// - 只有在设置里打开 allowTyping 并点了输入框，才临时接管键盘（allowKey）
final class QuickPanel: NSPanel {
    private var dragStart: (NSPoint,NSRect)?
    override func sendEvent(_ event: NSEvent) {
        let pt = event.locationInWindow
        if event.type == .leftMouseDown {
            if pt.x > frame.width-19 && pt.y < 19 {
                dragStart = (NSEvent.mouseLocation,frame)
                return
            }
            if pt.y > frame.height-43 && pt.x < frame.width-132 && pt.y < frame.height-4 {
                performDrag(with:event)
                return
            }
        }
        if let (start,f) = dragStart {
            if event.type == .leftMouseDragged {
                let m = NSEvent.mouseLocation
                let bounds = screen?.visibleFrame ?? f
                let w = max(minSize.width,min(bounds.maxX-f.minX,f.width+m.x-start.x))
                let h = max(minSize.height,min(f.maxY-bounds.minY,f.height+start.y-m.y))
                setFrame(NSRect(x:f.minX,y:f.maxY-h,width:w,height:h),display:true)
                return
            }
            if event.type == .leftMouseUp { dragStart = nil; return }
        }
        super.sendEvent(event)
    }
    var allowKey = false
    convenience init(size: NSSize) {
        self.init(contentRect: NSRect(origin: .zero, size: size),
                  styleMask: [.borderless, .nonactivatingPanel, .resizable],
                  backing: .buffered, defer: false)
        isFloatingPanel = true
        level = .floating
        // 每个桌面都能出现；不进调度中心（Mission Control）、不进 ⌘` 窗口切换
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .transient, .ignoresCycle]
        hidesOnDeactivate = false
        isOpaque = false
        backgroundColor = .clear
        hasShadow = true
        isMovableByWindowBackground = false
        isReleasedWhenClosed = false
        becomesKeyOnlyIfNeeded = true
        // 请求「不要被截屏 / 录屏 / 屏幕共享捕获」。
        // 注意：macOS 15 起，用 ScreenCaptureKit 的软件（新版 Zoom、Teams、QuickTime 等）可能不遵守它。
        sharingType = .none
    }
    override var canBecomeKey: Bool { allowKey }
    override var canBecomeMain: Bool { false }
}

/// 第一次点击就生效（不用先点一下「激活」窗口再点一下按钮），点击不会让面板失焦
final class FocusWebView: WKWebView {
    override func mouseDown(with event: NSEvent) {
        let pt = convert(event.locationInWindow,from:nil)
        if (isFlipped ? pt.y : bounds.height-pt.y) < 42 && pt.x < bounds.width-132 {
            window?.performDrag(with:event)
        } else { super.mouseDown(with:event) }
    }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
}

@MainActor
final class PanelController: NSObject, NSWindowDelegate, WKScriptMessageHandler, WKNavigationDelegate {
    private let size = NSSize(width: 406, height: 530)   // 小窗口，贴在屏幕最右边
    private var panel: QuickPanel!
    private var webView: WKWebView!
    private let ai = AIClient()

    private let prefs = UserDefaults.standard
    private var remember = false
    private var settingsRequested = false
    private var autoHide: Bool { prefs.object(forKey:"autoHide") as? Bool ?? true }
    private var typingFocus: Bool { prefs.object(forKey:"typingFocus") as? Bool ?? true }
    private var webReady = false
    private var pendingOpen: [String: Any]?
    private var lastHide = Date.distantPast
    private var hideGeneration = 0
    private var idleTimer: Timer?   // 空闲多久没动就清空对话
    private var outsideClickMonitor: Any?   // 点浮窗外面任何地方就收起
    private var capturing = false           // 「不失焦输入」进行中（键盘由助手截获转过来）

    /// 菜单栏图标在屏幕上的位置，由 AppDelegate 提供
    var anchorProvider: (() -> NSRect?)?

    var isVisible: Bool { panel.isVisible && panel.alphaValue > 0.01 }
    /// 用户正在浮窗里打字（只有 allowTyping 打开时才可能）
    var isTyping: Bool { panel.isKeyWindow }

    /// 设置里的 "allowTyping"，默认 true：浮窗里有输入框，点它时才临时接管键盘；设成 false 就完全不接管
    static func typingAllowed() -> Bool {
        guard let data = try? Data(contentsOf: QA.configURL),
              let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return true }
        return obj["allowTyping"] as? Bool ?? true
    }
    var justHidden: Bool { Date().timeIntervalSince(lastHide) < 0.35 }

    override init() {
        super.init()

        panel = QuickPanel(size: size)
        panel.minSize = NSSize(width: 332, height: 310)
        panel.delegate = self
        NSWorkspace.shared.notificationCenter.addObserver(self,selector:#selector(frontChanged(_:)),name:NSWorkspace.didActivateApplicationNotification,object:nil)
        webReady = false

        let frame = NSRect(origin: .zero, size: size)

        // 网页界面（背景透明，透出后面的玻璃）
        let conf = WKWebViewConfiguration()
        conf.userContentController.add(self, name: "qa")
        webView = FocusWebView(frame: frame, configuration: conf)
        webView.setValue(false, forKey: "drawsBackground")
        webView.autoresizingMask = [.width, .height]
        webView.navigationDelegate = self

        // 默认固定浅色主题（黑字），不跟系统深色模式走；设置里 "theme": "auto" 跟随系统，"dark" 固定深色
        let theme = PanelController.configString("theme", default: "light")
        if theme != "auto" {
            panel.appearance = NSAppearance(named: theme == "dark" ? .darkAqua : .aqua)
        }
        panel.contentView = PanelController.makeGlass(frame: frame, content: webView, light: theme != "dark")

        DistributedNotificationCenter.default().addObserver(
            self, selector: #selector(onCaptureKey(_:)), name: QA.captureKeyNotification,
            object: nil, suspensionBehavior: .deliverImmediately)

        if let index = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "web") {
            webView.loadFileURL(index, allowingReadAccessTo: index.deletingLastPathComponent())
        } else {
            NSLog("[青柠词典] 找不到 web/index.html")
        }
    }

    /// macOS 26 起用系统的 Liquid Glass（NSGlassEffectView，透明玻璃）；更早的系统退回毛玻璃。
    /// 运行时按类名查找，所以用旧版 Xcode 也能编译。
    /// 设置里 "glass": "regular"（默认，磨砂 + 白色，字最清楚）或 "clear"（最透明）
    private static func makeGlass(frame: NSRect, content: NSView, light: Bool) -> NSView {
        let radius: CGFloat = 16
        if let cls = NSClassFromString("NSGlassEffectView"),
           let glass = (cls as AnyObject).perform(NSSelectorFromString("new"))?.takeRetainedValue() as? NSView,
           glass.responds(to: NSSelectorFromString("setContentView:")) {
            glass.frame = frame
            glass.autoresizingMask = [.width, .height]
            let clear = configString("glass", default: "regular") == "clear"
            if glass.responds(to: NSSelectorFromString("setCornerRadius:")) {
                glass.setValue(radius, forKey: "cornerRadius")
            }
            if glass.responds(to: NSSelectorFromString("setStyle:")) {
                glass.setValue(clear ? 1 : 0, forKey: "style")   // 0 = regular（磨砂）, 1 = clear（透明）
            }
            // 浅色主题下给玻璃加一层白，挡住后面窗口里的字，黑字更清楚
            if light && !clear && glass.responds(to: NSSelectorFromString("setTintColor:")) {
                glass.setValue(NSColor.white.withAlphaComponent(0.55), forKey: "tintColor")
            }
            glass.setValue(content, forKey: "contentView")
            return glass
        }
        let effect = NSVisualEffectView(frame: frame)
        effect.material = light ? .popover : .hudWindow
        effect.blendingMode = .behindWindow
        effect.state = .active
        effect.maskImage = roundedMask(size: frame.size, radius: radius)
        effect.autoresizingMask = [.width, .height]
        let container = NSView(frame: frame)
        container.autoresizingMask = [.width, .height]
        container.addSubview(effect)
        content.frame = container.bounds
        container.addSubview(content)
        container.wantsLayer = true
        container.layer?.cornerRadius = radius
        container.layer?.masksToBounds = true
        return container
    }

    static func configBool(_ key: String, default def: Bool) -> Bool {
        guard let data = try? Data(contentsOf: QA.configURL),
              let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return def }
        return obj[key] as? Bool ?? def
    }

    static func configString(_ key: String, default def: String) -> String {
        guard let data = try? Data(contentsOf: QA.configURL),
              let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return def }
        return (obj[key] as? String ?? def).lowercased()
    }

    static func configInt(_ key: String, default def: Int) -> Int {
        guard let data = try? Data(contentsOf: QA.configURL),
              let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return def }
        if let n = obj[key] as? Int { return n }
        if let d = obj[key] as? Double { return Int(d) }
        return def
    }

    // 空闲计时：有任何操作就重置；设置里 "autoClearMinutes" 分钟没动（默认 70），清空对话。0 关闭。
    private func resetIdleTimer() {
        idleTimer?.invalidate()
        let minutes = PanelController.configInt("autoClearMinutes", default: 70)
        guard minutes > 0 else { return }
        idleTimer = Timer.scheduledTimer(withTimeInterval: Double(minutes) * 60, repeats: false) { [weak self] _ in
            Task { @MainActor in self?.autoClear() }
        }
    }

    private func autoClear() {
        callJS("QA.clearAll", [:])
        if panel.isVisible { hide() }
    }

    private static func roundedMask(size: NSSize, radius: CGFloat) -> NSImage {
        NSImage(size: size, flipped: false) { rect in
            NSColor.black.setFill()
            NSBezierPath(roundedRect: rect, xRadius: radius, yRadius: radius).fill()
            return true
        }
    }

    // MARK: 显示 / 收起

    func show(text: String, source: String) {
        resetIdleTimer()
        hideGeneration += 1
        if !panel.isVisible {
            remember = false
            panel.setFrame(targetFrame(),display:false)
            remember = true
            panel.allowKey = false
            panel.alphaValue = 1
            panel.orderFrontRegardless()
            panel.makeFirstResponder(webView)
        }
        QA.setFlag(QA.panelVisibleFlagURL, true)
        startOutsideClickMonitor()

        let cfg = QAConfig.load()
        let payload: [String: Any] = [
            "text": text,
            "source": source,
            "hotkey": HotKeyText.symbols(cfg.hotkey),
            "model": cfg.model,
            "hasKey": !cfg.apiKey.isEmpty || prefs.string(forKey:"route") != "cloud",
            "route":prefs.string(forKey:"route") ?? "auto",
            "focus":typingFocus, "autoHide":autoHide, "settings":settingsRequested,
            "zoom":prefs.integer(forKey:"zoom"),
            "allowTyping": PanelController.typingAllowed(),
            "style": AnswerStyle.structured ? "card" : "plain",
        ]
        settingsRequested = false
        if webReady { callJS("QA.open", payload) } else { pendingOpen = payload }
    }

    func hide() {
        guard panel.isVisible else { return }
        stopOutsideClickMonitor()
        stopCapture()
        lastHide = Date()
        panel.allowKey = false
        QA.setFlag(QA.panelVisibleFlagURL, false)

        panel.orderOut(nil)
    }

    func showSettings() {
        settingsRequested = true
        show(text:"",source:"")
    }

    /// 全局鼠标监听：只收到「别的 app」里的点击（点浮窗自己、点菜单栏图标不会触发），
    /// 所以不会误关。鼠标监听不需要辅助功能权限。
    @objc private func frontChanged(_ note: Notification) {
        guard panel.isVisible, let app = note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication,
              app.processIdentifier != ProcessInfo.processInfo.processIdentifier else { return }
        stopCapture()
        if autoHide { hide() }
    }
    private func startOutsideClickMonitor() {
        guard outsideClickMonitor == nil else { return }
        outsideClickMonitor = NSEvent.addGlobalMonitorForEvents(
            matching: [.leftMouseDown, .rightMouseDown, .otherMouseDown]
        ) { [weak self] _ in
            Task { @MainActor in
                guard let self, self.panel.isVisible else { return }
                if NSMouseInRect(NSEvent.mouseLocation, self.panel.frame, false) { return }
                self.stopCapture()
                if self.autoHide { self.hide() }
            }
        }
    }

    private func stopOutsideClickMonitor() {
        if let m = outsideClickMonitor { NSEvent.removeMonitor(m) }
        outsideClickMonitor = nil
    }

    /// 浮窗位置：菜单栏图标正下方；鼠标在别的显示器上就放到那块屏幕的右上角
    private func targetFrame() -> NSRect {
        let mouse = NSEvent.mouseLocation
        let screen = NSScreen.screens.first { NSMouseInRect(mouse, $0.frame, false) }
            ?? NSScreen.main ?? NSScreen.screens[0]
        let vf = screen.visibleFrame

        var f = NSRect(x:vf.maxX-size.width-12,y:vf.maxY-size.height-12,width:size.width,height:size.height)
        if let raw = prefs.string(forKey:"frame."+String(screen.localizedName)) {
            f = NSRectFromString(raw)
        }
        f.size.width = min(vf.width,max(panel.minSize.width,f.width))
        f.size.height = min(vf.height,max(panel.minSize.height,f.height))
        f.origin.x = max(vf.minX,min(f.minX,vf.maxX-f.width))
        f.origin.y = max(vf.minY,min(f.minY,vf.maxY-f.height))
        return f
    }
    func windowDidMove(_ notification: Notification) { saveFrame() }
    func windowDidEndLiveResize(_ notification: Notification) { saveFrame() }
    func windowDidResize(_ notification: Notification) {
        if !panel.inLiveResize { saveFrame() }
    }
    private func saveFrame() {
        if remember, panel.isVisible, let screen = panel.screen {
            prefs.set(NSStringFromRect(panel.frame),forKey:"frame."+screen.localizedName)
        }
    }

    // 用户点回原来的窗口：把键盘还回去（点浮窗外面会由全局点击监听收起浮窗）
    func windowDidResignKey(_ notification: Notification) {
        panel.allowKey = false
    }

    /// 打字时被临时借走键盘的那个 app
    private var borrowedFrom: NSRunningApplication?

    /// 用户点了输入框，想打字：这时才让浮窗接管键盘
    private func takeKeyboardForTyping() {
        guard PanelController.typingAllowed() else { return }
        if let front = NSWorkspace.shared.frontmostApplication,
           front.processIdentifier != ProcessInfo.processInfo.processIdentifier {
            borrowedFrom = front
        }
        panel.allowKey = true
        panel.makeKey()
        panel.makeFirstResponder(webView)
    }

    /// 发送后立刻把键盘还给原来的窗口，浮窗继续显示回答
    private func giveKeyboardBack() {
        guard panel.isKeyWindow else { return }
        panel.allowKey = false
        // 浮窗不再是 key window 时，系统会把键盘还给前台 app 的窗口；
        // 先收再显示是同一帧内完成的，看不出闪烁
        if panel.isVisible { panel.orderOut(nil); panel.orderFrontRegardless() }
        borrowedFrom = nil
    }

    // MARK: 不失焦输入

    private func startCapture() {
        guard PanelController.typingAllowed(), !capturing else { return }
        capturing = true
        DistributedNotificationCenter.default().postNotificationName(
            QA.captureStartNotification, object: nil, userInfo: nil, deliverImmediately: true)
        callJS("QA.capture", ["on": true])
    }

    private func stopCapture() {
        guard capturing else { return }
        capturing = false
        DistributedNotificationCenter.default().postNotificationName(
            QA.captureStopNotification, object: nil, userInfo: nil, deliverImmediately: true)
        callJS("QA.capture", ["on": false])
    }

    /// 助手截到的按键
    @objc private func onCaptureKey(_ note: Notification) {
        guard let info = note.userInfo as? [String: String], let kind = info["kind"] else { return }
        switch kind {
        case "stopped":   // 助手那边自己停了（超时等）
            capturing = false
            callJS("QA.capture", ["on": false])
        case "failed":    // 截获不了（没有辅助功能权限）：退回老办法
            capturing = false
            callJS("QA.capture", ["on": false])
            takeKeyboardForTyping()
        case "escape":
            stopCapture()
        case "paste":
            guard capturing, let t = NSPasteboard.general.string(forType: .string), !t.isEmpty else { return }
            callJS("QA.key", ["kind": "char", "text": t])
        default:
            guard capturing else { return }
            resetIdleTimer()
            callJS("QA.key", ["kind": kind, "text": info["text"] ?? ""])
        }
    }

    static func openSettings() {
        _ = QAConfig.load()
        let textEdit = URL(fileURLWithPath: "/System/Applications/TextEdit.app")
        NSWorkspace.shared.open([QA.configURL], withApplicationAt: textEdit,
                                configuration: NSWorkspace.OpenConfiguration(), completionHandler: nil)
    }

    // MARK: 网页 <-> 原生

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        // 页面加载完会发 {type:"ready"}，这里不用处理
    }

    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        resetIdleTimer()

        switch type {
        case "unfocus":
            stopCapture()
            giveKeyboardBack()
        case "preferences":
            stopCapture()
            if let mode = body["route"] as? String, ["auto","local","cloud"].contains(mode) {
                prefs.set(mode,forKey:"route")
            }
            for k in ["typingFocus","autoHide"] {
                if let value = body[k] as? Bool { prefs.set(value,forKey:k) }
            }
            if let n = body["zoom"] as? Int { prefs.set(min(150,max(85,n)),forKey:"zoom") }
        case "active":
            break   // 鼠标/键盘活动，只用来重置计时

        case "ready":
            webReady = true
            if let p = pendingOpen {
                pendingOpen = nil
                callJS("QA.open", p)
            }

        case "ask":
            let id = body["id"] as? String ?? ""
            let raw = body["messages"] as? [[String: Any]] ?? []
            let messages: [[String: String]] = raw.compactMap { entry in
                guard let role = entry["role"] as? String, let content = entry["content"] as? String else { return nil }
                return ["role": role, "content": content, "local": (entry["local"] as? Bool == true ? "1" : "0")]
            }
            giveKeyboardBack()   // 问题已经发出去了，不再占着键盘
            stopCapture()
            ai.stream(messages: messages, config: AnswerStyle.apply(to: QAConfig.load()),
                      onRoute: { [weak self] label,local in self?.callJS("QA.route",["id":id,"label":label,"local":local]) },
                      onDelta: { [weak self] t in self?.callJS("QA.delta", ["id": id, "text": t]) },
                      onDone: { [weak self] in self?.callJS("QA.done", ["id": id]) },
                      onError: { [weak self] msg in self?.callJS("QA.error", ["id": id, "message": msg]) })

        case "stop":
            ai.cancel()

        case "hide":
            hide()

        case "copy":
            if let text = body["text"] as? String {
                NSPasteboard.general.clearContents()
                NSPasteboard.general.setString(text, forType: .string)
            }

        case "focusInput":
            // 默认用「不失焦输入」；设置里 "typingMode": "focus" 换回老办法（浮窗临时接管键盘，可以打中文，但原窗口会失焦）
            if typingFocus {
                takeKeyboardForTyping()
            } else {
                startCapture()
            }

        case "settings":
            hide()
            PanelController.openSettings()

        default:
            break
        }
    }

    private func callJS(_ fn: String, _ arg: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: arg),
              let json = String(data: data, encoding: .utf8) else { return }
        webView.evaluateJavaScript("\(fn)(\(json))", completionHandler: nil)
    }
}
