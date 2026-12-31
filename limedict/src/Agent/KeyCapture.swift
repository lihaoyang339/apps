// KeyCapture.swift — 「不失焦输入」：用 CGEventTap 截获键盘，转给浮窗
//
// 为什么要这样：浮窗不能成为 key window，否则原来的窗口失焦，网页视频会自动暂停。
// 做法：截获期间每个按键都在这里被吃掉（原窗口收不到），翻译成字符后广播给 App，
// 由浮窗里的网页自己把字画进输入框。原窗口全程保持焦点。
//
// 限制：截到的是输入法处理之前的原始按键，所以只能打英文/数字/标点（中文可以用 ⌘V 粘贴）。
// 需要「辅助功能」权限（助手本来就有）。密码框开着「安全输入」时系统不会把按键给我们，这是正常的。

import AppKit
import ApplicationServices

final class KeyCapture {
    static let shared = KeyCapture()

    private var tap: CFMachPort?
    private var source: CFRunLoopSource?
    /// 被我们吃掉了按下事件的键，它们的松开事件也要吃掉，其余的松开放行（避免别的键「卡住」）
    private var swallowed = Set<Int64>()
    private var lastKey = Date()
    private var watchdog: Timer?

    /// 这个组合键放行，不截获（全局快捷键，按了能照常收起浮窗）
    var passThrough: (keyCode: Int64, mods: CGEventFlags)?

    var isOn: Bool { tap != nil }

    func start() {
        guard tap == nil else { return }
        let mask = (1 << CGEventType.keyDown.rawValue) | (1 << CGEventType.keyUp.rawValue)
        guard let t = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .headInsertEventTap,
                                        options: .defaultTap, eventsOfInterest: CGEventMask(mask),
                                        callback: keyCaptureCallback, userInfo: nil) else {
            NSLog("[青柠词典助手] 截获键盘失败（没有辅助功能权限？）")
            send("failed")
            return
        }
        tap = t
        source = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, t, 0)
        CFRunLoopAddSource(CFRunLoopGetMain(), source, .commonModes)
        CGEvent.tapEnable(tap: t, enable: true)
        swallowed.removeAll()
        lastKey = Date()

        // 兜底：App 没了、或者 3 分钟没打字，自动停止，键盘绝不会一直被占着
        watchdog = Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in
            guard let self else { return }
            let appAlive = !NSRunningApplication.runningApplications(withBundleIdentifier: QA.appBundleID).isEmpty
            if !appAlive || Date().timeIntervalSince(self.lastKey) > 180 { self.stop(notify: true) }
        }
        NSLog("[青柠词典助手] 开始截获键盘")
    }

    func stop(notify: Bool) {
        watchdog?.invalidate(); watchdog = nil
        if let t = tap { CGEvent.tapEnable(tap: t, enable: false) }
        if let s = source { CFRunLoopRemoveSource(CFRunLoopGetMain(), s, .commonModes) }
        let wasOn = tap != nil
        tap = nil; source = nil
        if wasOn {
            NSLog("[青柠词典助手] 停止截获键盘")
            if notify { send("stopped") }
        }
    }

    private func send(_ kind: String, _ text: String? = nil) {
        var info: [String: String] = ["kind": kind]
        if let text { info["text"] = text }
        DistributedNotificationCenter.default().postNotificationName(
            QA.captureKeyNotification, object: nil, userInfo: info, deliverImmediately: true)
    }

    fileprivate func handle(_ type: CGEventType, _ event: CGEvent) -> Unmanaged<CGEvent>? {
        // 系统因为超时等原因把 tap 关掉了：重新打开
        if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
            if let t = tap { CGEvent.tapEnable(tap: t, enable: true) }
            return Unmanaged.passUnretained(event)
        }
        let code = event.getIntegerValueField(.keyboardEventKeycode)
        let flags = event.flags
        let cmd = flags.contains(.maskCommand), opt = flags.contains(.maskAlternate)
        let ctrl = flags.contains(.maskControl), shift = flags.contains(.maskShift)

        if type == .keyUp {
            if swallowed.remove(code) != nil { return nil }
            return Unmanaged.passUnretained(event)
        }
        guard type == .keyDown else { return Unmanaged.passUnretained(event) }

        // 全局快捷键放行
        if let p = passThrough, p.keyCode == code {
            let want: CGEventFlags = [.maskCommand, .maskAlternate, .maskControl, .maskShift]
            if flags.intersection(want) == p.mods.intersection(want) { return Unmanaged.passUnretained(event) }
        }

        lastKey = Date()
        // ⌘ 组合：⌘V 粘贴（中文就靠它）、⌘⌫ 清空；其他 ⌘ / ⌃ 组合放行（⌘Tab、截图等照常）
        if cmd {
            switch code {
            case 9:  swallowed.insert(code); send("paste"); return nil       // V
            case 51: swallowed.insert(code); send("clear"); return nil       // ⌫
            case 0:  swallowed.insert(code); return nil                      // A：吃掉，免得全选了网页
            default: return Unmanaged.passUnretained(event)
            }
        }
        if ctrl { return Unmanaged.passUnretained(event) }

        swallowed.insert(code)
        switch code {
        case 36, 76: send(shift ? "newline" : "enter")          // Return / 小键盘 Enter
        case 51:     send(opt ? "wordBackspace" : "backspace")   // ⌫
        case 53:     send("escape")                              // Esc
        case 48, 117, 115, 119, 116, 121, 123, 124, 125, 126:   // Tab、⌦、Home/End/翻页、方向键：吃掉不处理
            break
        default:
            var len = 0
            var chars = [UniChar](repeating: 0, count: 8)
            event.keyboardGetUnicodeString(maxStringLength: 8, actualStringLength: &len, unicodeString: &chars)
            let s = String(utf16CodeUnits: chars, count: len)
            if !s.isEmpty, s.unicodeScalars.allSatisfy({ $0.value >= 0x20 && $0.value != 0x7F }) {
                send("char", s)
            }
        }
        return nil   // 吃掉：原窗口收不到这个键
    }
}

private func keyCaptureCallback(_ proxy: CGEventTapProxy, _ type: CGEventType, _ event: CGEvent,
                                _ userInfo: UnsafeMutableRawPointer?) -> Unmanaged<CGEvent>? {
    KeyCapture.shared.handle(type, event)
}
