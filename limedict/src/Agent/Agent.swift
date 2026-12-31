// Agent.swift — 常驻后台进程（对应有道的主程序那一半）
// 职责：1) 用 Carbon RegisterEventHotKey 登记全局快捷键（有道用的 DDHotKey 底层也是它）
//       2) 用辅助功能 API 读取选中文字，读不到就模拟 ⌘C 读剪贴板
//       3) 把文字写进 request.json，通过 NSDistributedNotificationCenter 通知 App；App 没运行就把它拉起来
// 由 launchd 的 LaunchAgent 启动并 KeepAlive，所以 App 被退出、Agent 被杀都不影响快捷键。

import AppKit
import Carbon
import ApplicationServices

@main
@MainActor
struct AgentMain {
    static func main() {
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)   // 无 Dock 图标、无菜单栏
        Agent.shared.start()
        app.run()
    }
}

@MainActor
final class Agent: NSObject {
    static let shared = Agent()

    private var hotKeyRef: EventHotKeyRef?
    private var handlerInstalled = false
    private var busy = false
    private var config = QAConfig.load()

    // MARK: 启动

    func start() {
        NSLog("[青柠词典助手] started")
        installHotKeyHandler()
        registerHotKey()

        // 第一次运行时弹出系统的「辅助功能」授权提示（取词和模拟 ⌘C 需要）
        let opts = ["AXTrustedCheckOptionPrompt": true] as CFDictionary
        _ = AXIsProcessTrustedWithOptions(opts)

        DistributedNotificationCenter.default().addObserver(
            self, selector: #selector(onReload(_:)), name: QA.reloadNotification, object: nil)
        DistributedNotificationCenter.default().addObserver(
            self, selector: #selector(onCaptureStart(_:)), name: QA.captureStartNotification,
            object: nil, suspensionBehavior: .deliverImmediately)
        DistributedNotificationCenter.default().addObserver(
            self, selector: #selector(onCaptureStop(_:)), name: QA.captureStopNotification,
            object: nil, suspensionBehavior: .deliverImmediately)

        // 开机/登录后预加载 App 到菜单栏，按快捷键时就是「热启动」，几乎零延迟。
        // 用户主动点过「退出」就不预加载，等下次按快捷键再拉起来。
        if !QA.flag(QA.userQuitFlagURL) && !isAppRunning() {
            launchApp()
        }
    }

    @objc private func onCaptureStart(_ note: Notification) {
        if let parsed = HotKeyParser.parse(config.hotkey) {
            let (code, mods) = parsed
            var f: CGEventFlags = []
            if mods & UInt32(cmdKey) != 0 { f.insert(.maskCommand) }
            if mods & UInt32(optionKey) != 0 { f.insert(.maskAlternate) }
            if mods & UInt32(controlKey) != 0 { f.insert(.maskControl) }
            if mods & UInt32(shiftKey) != 0 { f.insert(.maskShift) }
            KeyCapture.shared.passThrough = (Int64(code), f)
        }
        KeyCapture.shared.start()
    }

    @objc private func onCaptureStop(_ note: Notification) {
        KeyCapture.shared.stop(notify: false)
    }

    @objc private func onReload(_ note: Notification) {
        config = QAConfig.load()
        registerHotKey()
    }

    // MARK: 全局快捷键（Carbon）

    private func installHotKeyHandler() {
        guard !handlerInstalled else { return }
        var spec = EventTypeSpec(eventClass: OSType(kEventClassKeyboard),
                                 eventKind: UInt32(kEventHotKeyPressed))
        let status = InstallEventHandler(GetApplicationEventTarget(), hotKeyCallback, 1, &spec, nil, nil)
        handlerInstalled = (status == noErr)
        if !handlerInstalled { NSLog("[青柠词典助手] InstallEventHandler failed: \(status)") }
    }

    private func registerHotKey() {
        if let ref = hotKeyRef {
            UnregisterEventHotKey(ref)
            hotKeyRef = nil
        }
        guard let parsed = HotKeyParser.parse(config.hotkey) else {
            NSLog("[青柠词典助手] 无法识别快捷键: \(config.hotkey)")
            return
        }
        let (keyCode, mods) = parsed
        let hkID = EventHotKeyID(signature: OSType(0x5458_5431), id: 1)   // 'TXT1'
        let status = RegisterEventHotKey(keyCode, mods, hkID, GetApplicationEventTarget(), 0, &hotKeyRef)
        if status == noErr {
            NSLog("[青柠词典助手] hotkey registered: \(config.hotkey)")
        } else {
            // -9878 = eventHotKeyExistsErr：被别的 app 占用了
            NSLog("[青柠词典助手] RegisterEventHotKey failed (\(status))，快捷键可能已被其他 app 占用: \(config.hotkey)")
        }
    }

    // MARK: 按下快捷键

    func onHotKey() {
        if busy { return }

        // 浮窗正开着 → 这次按键是「收起」，不需要取词
        if isAppRunning() && QA.flag(QA.panelVisibleFlagURL) {
            deliver(text: "", source: "")
            return
        }

        busy = true
        let source = NSWorkspace.shared.frontmostApplication?.localizedName ?? ""
        Task { @MainActor in
            let text = await self.grabSelectedText()
            self.deliver(text: text, source: source)
            self.busy = false
        }
    }

    private func deliver(text: String, source: String) {
        QARequest(text: text, sourceApp: source, time: Date().timeIntervalSince1970).write()
        if isAppRunning() {
            DistributedNotificationCenter.default().postNotificationName(
                QA.toggleNotification, object: nil, userInfo: nil, deliverImmediately: true)
        } else {
            launchApp()   // App 启动后会自己读取刚写的 request.json
        }
    }

    // MARK: 取选中文字

    private func grabSelectedText() async -> String {
        if let t = axSelectedText(), !t.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            return t
        }
        guard config.clipboardFallback, AXIsProcessTrusted() else { return "" }
        return await copyViaClipboard()
    }

    /// 方法一：辅助功能 API，直接问「当前焦点控件里选中了什么」
    private func axSelectedText() -> String? {
        guard AXIsProcessTrusted() else { return nil }
        let system = AXUIElementCreateSystemWide()
        AXUIElementSetMessagingTimeout(system, 0.3)

        var focused: CFTypeRef?
        guard AXUIElementCopyAttributeValue(system, "AXFocusedUIElement" as CFString, &focused) == .success,
              let f = focused, CFGetTypeID(f) == AXUIElementGetTypeID() else { return nil }
        let element = f as! AXUIElement

        var value: CFTypeRef?
        guard AXUIElementCopyAttributeValue(element, "AXSelectedText" as CFString, &value) == .success else {
            return nil
        }
        return value as? String
    }

    /// 方法二：模拟 ⌘C，从剪贴板读，然后把用户原来的剪贴板恢复
    private func copyViaClipboard() async -> String {
        // 等用户松开 ⌥⌘，避免跟我们发的 ⌘C 混在一起（最多等 0.4 秒）
        for _ in 0..<40 {
            let f = CGEventSource.flagsState(.combinedSessionState)
            if !f.contains(.maskCommand) && !f.contains(.maskAlternate)
                && !f.contains(.maskControl) && !f.contains(.maskShift) { break }
            try? await Task.sleep(nanoseconds: 10_000_000)
        }

        let pb = NSPasteboard.general
        let saved = snapshot(pb)
        let before = pb.changeCount

        postCommandC()

        var text = ""
        for _ in 0..<30 {   // 最多等 0.3 秒
            try? await Task.sleep(nanoseconds: 10_000_000)
            if pb.changeCount != before {
                text = pb.string(forType: .string) ?? ""
                break
            }
        }
        if pb.changeCount != before { restore(pb, saved) }
        return text
    }

    private func postCommandC() {
        let src = CGEventSource(stateID: .hidSystemState)
        let keyC = CGKeyCode(8)   // ANSI 键盘上 C 的 keyCode
        let down = CGEvent(keyboardEventSource: src, virtualKey: keyC, keyDown: true)
        let up = CGEvent(keyboardEventSource: src, virtualKey: keyC, keyDown: false)
        down?.flags = .maskCommand
        up?.flags = .maskCommand
        down?.post(tap: .cghidEventTap)
        up?.post(tap: .cghidEventTap)
    }

    private func snapshot(_ pb: NSPasteboard) -> [NSPasteboardItem] {
        (pb.pasteboardItems ?? []).map { item in
            let copy = NSPasteboardItem()
            for type in item.types {
                if let data = item.data(forType: type) { copy.setData(data, forType: type) }
            }
            return copy
        }
    }

    private func restore(_ pb: NSPasteboard, _ items: [NSPasteboardItem]) {
        pb.clearContents()
        if !items.isEmpty { pb.writeObjects(items) }
    }

    // MARK: 拉起 App

    private func isAppRunning() -> Bool {
        !NSRunningApplication.runningApplications(withBundleIdentifier: QA.appBundleID).isEmpty
    }

    private func appURL() -> URL? {
        // 自己在 青柠词典.app/Contents/Helpers/青柠词典助手.app 里，往上三层就是 青柠词典.app（按 bundle id 校验，不依赖文件名）
        let outer = Bundle.main.bundleURL
            .deletingLastPathComponent()   // Helpers
            .deletingLastPathComponent()   // Contents
            .deletingLastPathComponent()   // 青柠词典.app
        if outer.pathExtension == "app",
           Bundle(url: outer)?.bundleIdentifier == QA.appBundleID {
            return outer
        }
        return NSWorkspace.shared.urlForApplication(withBundleIdentifier: QA.appBundleID)
    }

    private func launchApp() {
        guard let url = appURL() else {
            NSLog("[青柠词典助手] 找不到 青柠词典.app")
            return
        }
        let conf = NSWorkspace.OpenConfiguration()
        conf.activates = false          // 不抢前台，浮窗是 non-activating panel
        conf.addsToRecentItems = false
        NSWorkspace.shared.openApplication(at: url, configuration: conf) { _, error in
            if let error { NSLog("[青柠词典助手] launch failed: \(error.localizedDescription)") }
        }
    }
}

// Carbon 的 C 回调：不能捕获上下文，所以通过单例转回主线程处理
private func hotKeyCallback(_ next: EventHandlerCallRef?, _ event: EventRef?,
                            _ userData: UnsafeMutableRawPointer?) -> OSStatus {
    Task { @MainActor in Agent.shared.onHotKey() }
    return OSStatus(noErr)
}

// MARK: - "option+command+z" → (keyCode, Carbon modifiers)

enum HotKeyParser {
    static let keyCodes: [String: UInt32] = [
        "a": 0, "s": 1, "d": 2, "f": 3, "h": 4, "g": 5, "z": 6, "x": 7, "c": 8, "v": 9,
        "b": 11, "q": 12, "w": 13, "e": 14, "r": 15, "y": 16, "t": 17,
        "1": 18, "2": 19, "3": 20, "4": 21, "6": 22, "5": 23, "=": 24, "9": 25, "7": 26,
        "-": 27, "8": 28, "0": 29, "]": 30, "o": 31, "u": 32, "[": 33, "i": 34, "p": 35,
        "l": 37, "j": 38, "'": 39, "k": 40, ";": 41, "\\": 42, ",": 43, "/": 44,
        "n": 45, "m": 46, ".": 47, "space": 49, "`": 50,
    ]

    static func parse(_ s: String) -> (UInt32, UInt32)? {
        var mods: UInt32 = 0
        var key: UInt32?
        let parts = s.lowercased().replacingOccurrences(of: " ", with: "").split(separator: "+")
        for p in parts {
            switch p {
            case "cmd", "command", "⌘": mods |= UInt32(cmdKey)
            case "opt", "option", "alt", "⌥": mods |= UInt32(optionKey)
            case "ctrl", "control", "⌃": mods |= UInt32(controlKey)
            case "shift", "⇧": mods |= UInt32(shiftKey)
            default: key = keyCodes[String(p)]
            }
        }
        guard let k = key, mods != 0 else { return nil }
        return (k, mods)
    }
}
