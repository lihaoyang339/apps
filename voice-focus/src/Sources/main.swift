// SPDX-License-Identifier: GPL-3.0-only

import AppKit
import ApplicationServices
import CoreAudio
import CoreGraphics

private let fnKeyCode: Int64 = 63
private let maximumTraversalCount = 5_000

private struct TextCandidate {
    let element: AXUIElement
    let role: String
    let semanticText: String
    let frame: CGRect?
    let focused: Bool
    let selectedContext: Bool
}

private enum FocusResult {
    case focused
    case alreadyFocused
    case noCandidate
    case failed

    var label: String {
        switch self {
        case .focused: return "已自动聚焦输入框"
        case .alreadyFocused: return "输入框已处于焦点"
        case .noCandidate: return "当前画面中未找到合适输入框"
        case .failed: return "找到输入框，但聚焦失败"
        }
    }
}

private enum AXValueReader {
    static func value(_ element: AXUIElement, _ attribute: String) -> CFTypeRef? {
        var value: CFTypeRef?
        guard AXUIElementCopyAttributeValue(element, attribute as CFString, &value) == .success else {
            return nil
        }
        return value
    }

    static func string(_ element: AXUIElement, _ attribute: String) -> String {
        value(element, attribute) as? String ?? ""
    }

    static func bool(_ element: AXUIElement, _ attribute: String) -> Bool? {
        value(element, attribute) as? Bool
    }

    static func element(_ element: AXUIElement, _ attribute: String) -> AXUIElement? {
        guard let value = value(element, attribute),
              CFGetTypeID(value) == AXUIElementGetTypeID()
        else { return nil }
        return unsafeBitCast(value, to: AXUIElement.self)
    }

    static func elements(_ element: AXUIElement, _ attribute: String) -> [AXUIElement] {
        guard let values = value(element, attribute) as? [CFTypeRef] else { return [] }
        return values.compactMap {
            guard CFGetTypeID($0) == AXUIElementGetTypeID() else { return nil }
            return unsafeBitCast($0, to: AXUIElement.self)
        }
    }

    static func frame(_ element: AXUIElement) -> CGRect? {
        guard let position = value(element, kAXPositionAttribute),
              let size = value(element, kAXSizeAttribute),
              CFGetTypeID(position) == AXValueGetTypeID(),
              CFGetTypeID(size) == AXValueGetTypeID()
        else { return nil }

        var point = CGPoint.zero
        var dimensions = CGSize.zero
        guard AXValueGetValue(position as! AXValue, .cgPoint, &point),
              AXValueGetValue(size as! AXValue, .cgSize, &dimensions)
        else { return nil }
        return CGRect(origin: point, size: dimensions)
    }
}

private enum ComposerFocuser {
    private static let childAttributes: [String] = [
        kAXChildrenAttribute,
        kAXContentsAttribute,
        kAXVisibleChildrenAttribute,
    ]

    private static let excludedTerms = [
        "title", "rename", "api key", "apikey", "token", "password", "passcode",
        "secret", "command palette", "address bar", "approval", "permission",
        "地址和搜索栏", "地址栏", "输入网址", "omnibox", "address and search bar",
        "code editor", "monaco", "标题", "重命名", "密码", "口令", "密钥",
        "令牌", "审批", "权限", "代码编辑器",
    ]

    private static let strongTerms = [
        "composer", "prompt-editor", "prompt_editor", "chat-input", "chat_input",
        "message-input", "message_input", "prompt input", "message input",
        "消息输入", "输入消息", "发送消息",
    ]

    private static let supportingTerms = [
        "message", "prompt", "reply", "chat", "ask claude", "ask anything",
        "ask google", "ask chatgpt", "message chatgpt", "问问 google",
        "和 codex", "codex 一起工作", "提问", "回复", "输入问题",
        "继续输入", "语音输入",
    ]

    private static let allowedTerms = [
        "search", "find", "filter", "settings", "preferences", "terminal",
        "console", "shell", "xterm", "搜索", "查找", "筛选", "设置", "偏好",
        "终端", "控制台",
    ]

    static func focusFrontmost(moveCaretToEnd: Bool) -> FocusResult {
        guard AXIsProcessTrusted(),
              let app = NSWorkspace.shared.frontmostApplication,
              app.processIdentifier != ProcessInfo.processInfo.processIdentifier,
              let bundleIdentifier = app.bundleIdentifier
        else {
            return .noCandidate
        }

        // SayAll itself is a menu-bar process; focusing its hidden UI is never useful.
        if bundleIdentifier == "com.hd838a.RemoteMic" {
            return .noCandidate
        }
        NSLog("AutoVoiceFocus: frontmost bundle=%@ pid=%d", bundleIdentifier, app.processIdentifier)

        let application = AXUIElementCreateApplication(app.processIdentifier)
        AXUIElementSetAttributeValue(
            application,
            "AXManualAccessibility" as CFString,
            kCFBooleanTrue
        )
        AXUIElementSetAttributeValue(
            application,
            "AXEnhancedUserInterface" as CFString,
            kCFBooleanTrue
        )

        var windows = [
            AXValueReader.element(application, kAXFocusedWindowAttribute),
            AXValueReader.element(application, kAXMainWindowAttribute),
        ].compactMap { $0 }
        windows.append(contentsOf: AXValueReader.elements(application, kAXWindowsAttribute))

        var seenWindows: [CFHashCode: [AXUIElement]] = [:]
        for window in windows {
            let hash = CFHash(window)
            if seenWindows[hash]?.contains(where: { CFEqual($0, window) }) == true {
                continue
            }
            seenWindows[hash, default: []].append(window)

            let windowFrame = AXValueReader.frame(window)
            let candidates = collectCandidates(in: window, windowFrame: windowFrame)
            if candidates.isEmpty {
                NSLog(
                    "AutoVoiceFocus: no text candidates window=%@",
                    AXValueReader.string(window, kAXTitleAttribute)
                )
            }
            let ranked = candidates.compactMap { candidate -> (TextCandidate, Int)? in
                guard let score = score(candidate, windowFrame: windowFrame) else { return nil }
                return (candidate, score)
            }.sorted { $0.1 > $1.1 }
            if ranked.isEmpty && !candidates.isEmpty {
                for candidate in candidates {
                    NSLog(
                        "AutoVoiceFocus: rejected role=%@ semantic=%@",
                        candidate.role,
                        candidate.semanticText
                    )
                }
            }

            guard let best = ranked.first else { continue }
            NSLog(
                "AutoVoiceFocus: selected role=%@ semantic=%@ frame=%@",
                best.0.role,
                best.0.semanticText,
                NSStringFromRect(best.0.frame ?? .zero)
            )
            if applyFocus(best.0.element, application: application) {
                if let frame = best.0.frame {
                    postClick(at: CGPoint(x: frame.midX, y: frame.midY))
                }
                if moveCaretToEnd {
                    postCaretToEnd()
                }
                return best.0.focused ? .alreadyFocused : .focused
            }
        }
        return .noCandidate
    }

    private static func collectCandidates(
        in window: AXUIElement,
        windowFrame: CGRect?
    ) -> [TextCandidate] {
        var stack: [(element: AXUIElement, context: String, selected: Bool)] = [
            (
                window,
                semanticText(window),
                AXValueReader.bool(window, kAXSelectedAttribute) ?? false
            )
        ]
        var visited: [CFHashCode: [AXUIElement]] = [CFHash(window): [window]]
        var count = 0
        var output: [TextCandidate] = []

        while let current = stack.popLast(), count < maximumTraversalCount {
            count += 1
            let ownText = semanticText(current.element)
            let context = cleanContext([current.context, ownText].joined(separator: " "))
            let role = AXValueReader.string(current.element, kAXRoleAttribute)
            let selected = current.selected
                || (AXValueReader.bool(current.element, kAXSelectedAttribute) ?? false)

            if role == "AXTextArea" || role == "AXTextField" {
                output.append(
                    TextCandidate(
                        element: current.element,
                        role: role,
                        semanticText: [ownText, context].joined(separator: " "),
                        frame: AXValueReader.frame(current.element),
                        focused: AXValueReader.bool(current.element, kAXFocusedAttribute) ?? false,
                        selectedContext: selected
                    )
                )
            }

            var children: [AXUIElement] = []
            for attribute in childAttributes {
                for child in AXValueReader.elements(current.element, attribute) {
                    let hash = CFHash(child)
                    if visited[hash]?.contains(where: { CFEqual($0, child) }) == true {
                        continue
                    }
                    visited[hash, default: []].append(child)
                    children.append(child)
                }
            }

            children.sort {
                traversalPriority($0, windowFrame: windowFrame)
                    < traversalPriority($1, windowFrame: windowFrame)
            }
            stack.append(contentsOf: children.map {
                (element: $0, context: context, selected: selected)
            })
        }
        return output
    }

    private static func traversalPriority(_ element: AXUIElement, windowFrame: CGRect?) -> Int {
        let role = AXValueReader.string(element, kAXRoleAttribute)
        var priority = role == "AXTextArea" || role == "AXTextField" ? 1_000_000 : 0
        guard let frame = AXValueReader.frame(element),
              let windowFrame,
              windowFrame.width > 0,
              windowFrame.height > 0
        else { return priority }

        if frame.intersects(windowFrame) {
            priority += 100_000
        }
        let vertical = (frame.midY - windowFrame.minY) / windowFrame.height
        priority += Int(max(0, min(1, vertical)) * 10_000)
        return priority
    }

    private static func score(_ candidate: TextCandidate, windowFrame: CGRect?) -> Int? {
        guard AXValueReader.bool(candidate.element, kAXEnabledAttribute) ?? true,
              AXValueReader.bool(candidate.element, kAXHiddenAttribute) != true,
              candidate.role == "AXTextArea" || candidate.role == "AXTextField"
        else { return nil }

        let text = candidate.semanticText.lowercased()
        guard !excludedTerms.contains(where: text.contains) else { return nil }

        let strong = strongTerms.contains(where: text.contains)
        let supporting = supportingTerms.contains(where: text.contains)
        let allowed = allowedTerms.contains(where: text.contains)
        guard candidate.role == "AXTextArea" || strong || supporting || allowed else {
            return nil
        }

        var score = candidate.role == "AXTextArea" ? 55 : 20
        score += strong ? 120 : supporting ? 70 : 80
        if candidate.focused { score += 1_000 }
        if candidate.selectedContext { score += 150 }

        if let frame = candidate.frame {
            if frame.width >= 280 { score += 25 }
            if (24...500).contains(frame.height) { score += 10 }
            if let windowFrame, windowFrame.width > 0, windowFrame.height > 0 {
                if frame.width / windowFrame.width >= 0.45 { score += 30 }
                let vertical = (frame.midY - windowFrame.minY) / windowFrame.height
                if vertical >= 0.55 {
                    score += 25
                } else if vertical <= 0.25 {
                    score -= 15
                }
            }
        }
        return score >= 80 ? score : nil
    }

    private static func applyFocus(_ element: AXUIElement, application: AXUIElement) -> Bool {
        AXUIElementSetAttributeValue(element, kAXFocusedAttribute as CFString, kCFBooleanTrue)
        AXUIElementSetAttributeValue(
            application,
            kAXFocusedUIElementAttribute as CFString,
            element
        )

        if isFocused(element, application: application) {
            return true
        }
        AXUIElementPerformAction(element, kAXPressAction as CFString)
        return isFocused(element, application: application)
    }

    private static func isFocused(_ element: AXUIElement, application: AXUIElement) -> Bool {
        if AXValueReader.bool(element, kAXFocusedAttribute) == true {
            return true
        }
        return AXValueReader.element(application, kAXFocusedUIElementAttribute)
            .map { CFEqual($0, element) } ?? false
    }

    private static func postCaretToEnd() {
        guard let source = CGEventSource(stateID: .hidSystemState) else { return }
        let commandCode: CGKeyCode = 55
        let downCode: CGKeyCode = 125

        func post(_ event: CGEvent?, flags: CGEventFlags = []) {
            guard let event else { return }
            event.flags = flags
            event.post(tap: .cghidEventTap)
        }

        post(CGEvent(keyboardEventSource: source, virtualKey: commandCode, keyDown: true),
             flags: .maskCommand)
        post(CGEvent(keyboardEventSource: source, virtualKey: downCode, keyDown: true))
        post(CGEvent(keyboardEventSource: source, virtualKey: downCode, keyDown: false),
             flags: .maskCommand)
        post(CGEvent(keyboardEventSource: source, virtualKey: commandCode, keyDown: false))
    }

    private static func postClick(at point: CGPoint) {
        guard let source = CGEventSource(stateID: .hidSystemState) else { return }
        let previousLocation = CGEvent(source: nil)?.location
        let move = CGEvent(
            mouseEventSource: source,
            mouseType: .mouseMoved,
            mouseCursorPosition: point,
            mouseButton: .left
        )
        let down = CGEvent(
            mouseEventSource: source,
            mouseType: .leftMouseDown,
            mouseCursorPosition: point,
            mouseButton: .left
        )
        let up = CGEvent(
            mouseEventSource: source,
            mouseType: .leftMouseUp,
            mouseCursorPosition: point,
            mouseButton: .left
        )
        move?.post(tap: .cghidEventTap)
        down?.post(tap: .cghidEventTap)
        up?.post(tap: .cghidEventTap)
        if let previousLocation,
           let restore = CGEvent(
               mouseEventSource: source,
               mouseType: .mouseMoved,
               mouseCursorPosition: previousLocation,
               mouseButton: .left
           ) {
            restore.post(tap: .cghidEventTap)
        }
    }

    private static func semanticText(_ element: AXUIElement) -> String {
        [
            AXValueReader.string(element, kAXIdentifierAttribute),
            AXValueReader.string(element, kAXTitleAttribute),
            AXValueReader.string(element, kAXDescriptionAttribute),
            AXValueReader.string(element, kAXHelpAttribute),
            AXValueReader.string(element, kAXPlaceholderValueAttribute),
        ].filter { !$0.isEmpty }.joined(separator: " ")
    }

    private static func cleanContext(_ value: String) -> String {
        String(value.suffix(512))
    }
}

fileprivate final class AppDelegate: NSObject, NSApplicationDelegate {
    private var statusItem: NSStatusItem?
    private var eventTap: CFMachPort?
    private var runLoopSource: CFRunLoopSource?
    private var enabled = true
    private var moveCaretToEnd = true
    private var fnIsDown = false
    private var lastTriggeredAt: TimeInterval = 0
    private var sayAllOutputWasRunning = false
    private var audioMonitorTimer: Timer?
    private var testTriggerSource: DispatchSourceSignal?
    private let focusLock = NSLock()

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.accessory)
        createStatusItem()
        requestPermissions()
        installEventTap()
        startSayAllAudioMonitor()
        installTestTrigger()
    }

    func applicationWillTerminate(_ notification: Notification) {
        audioMonitorTimer?.invalidate()
        testTriggerSource?.cancel()
        if let source = runLoopSource {
            CFRunLoopRemoveSource(CFRunLoopGetMain(), source, .commonModes)
        }
        if let tap = eventTap {
            CGEvent.tapEnable(tap: tap, enable: false)
        }
    }

    private func createStatusItem() {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        let image = NSImage(
            systemSymbolName: "mic.badge.plus",
            accessibilityDescription: "Auto Voice Focus"
        )
        image?.isTemplate = true
        item.button?.image = image
        item.button?.toolTip = "Auto Voice Focus"

        let menu = NSMenu()
        let enabledItem = NSMenuItem(
            title: "按下语音键时自动聚焦",
            action: #selector(toggleEnabled),
            keyEquivalent: ""
        )
        enabledItem.target = self
        enabledItem.state = .on
        menu.addItem(enabledItem)

        let caretItem = NSMenuItem(
            title: "聚焦后把光标移到末尾",
            action: #selector(toggleCaret),
            keyEquivalent: ""
        )
        caretItem.target = self
        caretItem.state = .on
        menu.addItem(caretItem)
        menu.addItem(.separator())

        let testItem = NSMenuItem(
            title: "立即测试聚焦",
            action: #selector(testFocus),
            keyEquivalent: "f"
        )
        testItem.keyEquivalentModifierMask = [.command, .option]
        testItem.target = self
        menu.addItem(testItem)

        let permissionItem = NSMenuItem(
            title: "打开辅助功能设置…",
            action: #selector(openAccessibilitySettings),
            keyEquivalent: ""
        )
        permissionItem.target = self
        menu.addItem(permissionItem)
        menu.addItem(.separator())

        let quitItem = NSMenuItem(
            title: "退出 Auto Voice Focus",
            action: #selector(NSApplication.terminate(_:)),
            keyEquivalent: "q"
        )
        menu.addItem(quitItem)
        item.menu = menu
        statusItem = item
    }

    private func requestPermissions() {
        let options = [
            kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true
        ] as CFDictionary
        _ = AXIsProcessTrustedWithOptions(options)
        if !CGPreflightListenEventAccess() {
            _ = CGRequestListenEventAccess()
        }
    }

    private func installEventTap() {
        let mask = (1 << CGEventType.keyDown.rawValue)
            | (1 << CGEventType.keyUp.rawValue)
            | (1 << CGEventType.flagsChanged.rawValue)

        let refcon = Unmanaged.passUnretained(self).toOpaque()
        guard let tap = CGEvent.tapCreate(
            tap: .cgSessionEventTap,
            place: .headInsertEventTap,
            options: .listenOnly,
            eventsOfInterest: CGEventMask(mask),
            callback: { _, type, event, context in
                guard let context else {
                    return Unmanaged.passUnretained(event)
                }
                let delegate = Unmanaged<AppDelegate>
                    .fromOpaque(context)
                    .takeUnretainedValue()
                delegate.handle(type: type, event: event)
                return Unmanaged.passUnretained(event)
            },
            userInfo: refcon
        ) else {
            showAlert(
                title: "无法监听语音键",
                message: "请在“系统设置 → 隐私与安全性 → 输入监控”中允许 Auto Voice Focus，然后重新打开应用。"
            )
            return
        }

        let source = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0)
        CFRunLoopAddSource(CFRunLoopGetMain(), source, .commonModes)
        CGEvent.tapEnable(tap: tap, enable: true)
        eventTap = tap
        runLoopSource = source
    }

    private func handle(type: CGEventType, event: CGEvent) {
        if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
            if let tap = eventTap {
                CGEvent.tapEnable(tap: tap, enable: true)
            }
            return
        }

        let fnDown: Bool
        switch type {
        case .flagsChanged:
            fnDown = event.flags.contains(.maskSecondaryFn)
        case .keyDown:
            let keyCode = event.getIntegerValueField(.keyboardEventKeycode)
            fnDown = keyCode == fnKeyCode && event.flags.contains(.maskSecondaryFn)
        case .keyUp:
            let keyCode = event.getIntegerValueField(.keyboardEventKeycode)
            if keyCode == fnKeyCode {
                fnIsDown = false
            }
            return
        default:
            return
        }

        if fnDown && !fnIsDown {
            fnIsDown = true
            triggerFocus()
        } else if !fnDown {
            fnIsDown = false
        }
    }

    private func triggerFocus() {
        guard enabled else { return }
        let now = ProcessInfo.processInfo.systemUptime
        guard now - lastTriggeredAt > 0.6 else { return }
        lastTriggeredAt = now
        guard focusLock.try() else { return }
        defer { focusLock.unlock() }

        let result = ComposerFocuser.focusFrontmost(moveCaretToEnd: moveCaretToEnd)
        if result == .noCandidate || result == .failed {
            NSLog("AutoVoiceFocus: %@", result.label)
        }
    }

    private func startSayAllAudioMonitor() {
        audioMonitorTimer = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) {
            [weak self] _ in
            self?.pollSayAllAudioOutput()
        }
    }

    private func installTestTrigger() {
        signal(SIGUSR1, SIG_IGN)
        let source = DispatchSource.makeSignalSource(signal: SIGUSR1, queue: .main)
        source.setEventHandler { [weak self] in
            self?.triggerFocus()
        }
        source.resume()
        testTriggerSource = source
    }

    private func pollSayAllAudioOutput() {
        guard enabled,
              let sayAll = NSRunningApplication.runningApplications(
                  withBundleIdentifier: "com.hd838a.RemoteMic"
              ).first
        else {
            sayAllOutputWasRunning = false
            return
        }

        let running = Self.audioProcessIsRunningOutput(pid: sayAll.processIdentifier)
        if running && !sayAllOutputWasRunning {
            triggerFocus()
        }
        sayAllOutputWasRunning = running
    }

    private static func audioProcessIsRunningOutput(pid: pid_t) -> Bool {
        guard let processObjects = audioProcessObjectIDs(),
              let processObject = processObjects.first(where: {
                  audioProcessPID($0) == pid
              })
        else { return false }
        return audioProcessUInt32(
            processObject,
            selector: kAudioProcessPropertyIsRunningOutput
        ) == 1
    }

    private static func audioProcessObjectIDs() -> [AudioObjectID]? {
        var address = AudioObjectPropertyAddress(
            mSelector: kAudioHardwarePropertyProcessObjectList,
            mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain
        )
        var size: UInt32 = 0
        guard AudioObjectGetPropertyDataSize(
            AudioObjectID(kAudioObjectSystemObject),
            &address,
            0,
            nil,
            &size
        ) == noErr else { return nil }

        let count = Int(size) / MemoryLayout<AudioObjectID>.size
        guard count > 0 else { return [] }
        var objects = [AudioObjectID](repeating: 0, count: count)
        let status = objects.withUnsafeMutableBytes { buffer in
            AudioObjectGetPropertyData(
                AudioObjectID(kAudioObjectSystemObject),
                &address,
                0,
                nil,
                &size,
                buffer.baseAddress!
            )
        }
        return status == noErr ? objects : nil
    }

    private static func audioProcessPID(_ object: AudioObjectID) -> pid_t? {
        var address = AudioObjectPropertyAddress(
            mSelector: kAudioProcessPropertyPID,
            mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain
        )
        var pid: pid_t = 0
        var size = UInt32(MemoryLayout<pid_t>.size)
        let status = AudioObjectGetPropertyData(
            object,
            &address,
            0,
            nil,
            &size,
            &pid
        )
        return status == noErr ? pid : nil
    }

    private static func audioProcessUInt32(
        _ object: AudioObjectID,
        selector: AudioObjectPropertySelector
    ) -> UInt32? {
        var address = AudioObjectPropertyAddress(
            mSelector: selector,
            mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain
        )
        var value: UInt32 = 0
        var size = UInt32(MemoryLayout<UInt32>.size)
        let status = AudioObjectGetPropertyData(
            object,
            &address,
            0,
            nil,
            &size,
            &value
        )
        return status == noErr ? value : nil
    }

    @objc private func toggleEnabled(_ sender: NSMenuItem) {
        enabled.toggle()
        sender.state = enabled ? .on : .off
        statusItem?.button?.image = NSImage(
            systemSymbolName: enabled ? "mic.badge.plus" : "mic.slash",
            accessibilityDescription: "Auto Voice Focus"
        )
        statusItem?.button?.image?.isTemplate = true
    }

    @objc private func toggleCaret(_ sender: NSMenuItem) {
        moveCaretToEnd.toggle()
        sender.state = moveCaretToEnd ? .on : .off
    }

    @objc private func testFocus() {
        let result = ComposerFocuser.focusFrontmost(moveCaretToEnd: moveCaretToEnd)
        showAlert(title: "Auto Voice Focus", message: result.label)
    }

    @objc private func openAccessibilitySettings() {
        guard let url = URL(
            string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"
        ) else { return }
        NSWorkspace.shared.open(url)
    }

    private func showAlert(title: String, message: String) {
        DispatchQueue.main.async {
            NSApp.activate(ignoringOtherApps: true)
            let alert = NSAlert()
            alert.messageText = title
            alert.informativeText = message
            alert.alertStyle = .informational
            alert.runModal()
        }
    }
}

let application = NSApplication.shared
fileprivate let delegate = AppDelegate()
application.delegate = delegate
application.run()
