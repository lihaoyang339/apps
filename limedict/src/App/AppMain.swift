// AppMain.swift — 青柠词典 界面进程（对应有道的「快捷AI助手」）
// 菜单栏图标 + 从菜单栏下方弹出的浮窗。可以随便右键退出：快捷键由 青柠词典助手 负责，按下时会把它重新拉起来。

import AppKit

@main
@MainActor
struct AppMain {
    static let delegate = AppDelegate()

    static func main() {
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)   // 只在菜单栏，没有 Dock 图标
        app.delegate = delegate
        app.run()
    }
}

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate {
    private var statusItem: NSStatusItem?
    private let panel = PanelController()

    func applicationDidFinishLaunching(_ notification: Notification) {
        QA.setFlag(QA.userQuitFlagURL, false)
        QA.setFlag(QA.panelVisibleFlagURL, false)
        _ = QAConfig.load()   // 没有配置文件时生成一份默认的

        DistributedNotificationCenter.default().postNotificationName(
            QA.reloadNotification,object:nil,userInfo:nil,deliverImmediately:true)
        _ = Local.shared
        setupStatusItem()
        panel.anchorProvider = { [weak self] in self?.statusButtonFrame() }

        // 监听 Agent 发来的「显示/收起」广播
        DistributedNotificationCenter.default().addObserver(
            self, selector: #selector(onToggle(_:)), name: QA.toggleNotification,
            object: nil, suspensionBehavior: .deliverImmediately)

        // 如果是被快捷键冷启动的，Agent 已经把请求写好了
        if let req = QARequest.read(), req.isFresh {
            _ = QARequest.consume()
            panel.show(text: req.text, source: req.sourceApp)
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }

    /// 兜底：无论什么原因本 app 被激活（比如从访达双击打开），都立刻把前台还给原来的 app
    func applicationDidBecomeActive(_ notification: Notification) {
        if !panel.isTyping { NSApp.deactivate() }
    }

    func applicationWillTerminate(_ notification: Notification) {
        Local.shared.stop()
        QA.setFlag(QA.panelVisibleFlagURL, false)
    }

    @objc private func onToggle(_ note: Notification) {
        let req = QARequest.consume()
        if panel.isVisible {
            panel.hide()
        } else {
            panel.show(text: req?.text ?? "", source: req?.sourceApp ?? "")
        }
    }

    // MARK: 菜单栏图标

    private func setupStatusItem() {

        
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        statusItem = item
        guard let button = item.button else { return }
        let image = NSImage(systemSymbolName: "character.book.closed", accessibilityDescription: "青柠词典")
        image?.isTemplate = true
        button.image = image
        button.target = self
        button.action = #selector(statusClicked(_:))
        button.sendAction(on: [.leftMouseUp, .rightMouseUp])
    }

    private func statusButtonFrame() -> NSRect? {
        statusItem?.button?.window?.frame
    }

    @objc private func statusClicked(_ sender: Any?) {
        let event = NSApp.currentEvent
        if event?.type == .rightMouseUp || event?.modifierFlags.contains(.control) == true {
            showMenu()
            return
        }
        if panel.isVisible {
            panel.hide()
        } else if !panel.justHidden {   // 点图标导致浮窗失焦收起时，不要马上又弹出来
            panel.show(text: "", source: "")
        }
    }

    private func showMenu() {
        let cfg = QAConfig.load()
        let menu = NSMenu()

        let open = NSMenuItem(title: "打开 青柠词典（\(HotKeyText.symbols(cfg.hotkey))）",
                              action: #selector(menuOpen), keyEquivalent: "")
        open.target = self
        menu.addItem(open)

        let settings = NSMenuItem(title: "青柠设置…", action: #selector(menuSettings), keyEquivalent: ",")
        settings.target = self
        menu.addItem(settings)

        let reload = NSMenuItem(title: "重新加载设置（改了快捷键后点这个）", action: #selector(menuReload), keyEquivalent: "")
        reload.target = self
        menu.addItem(reload)

        menu.addItem(.separator())

        let quit = NSMenuItem(title: "退出 青柠词典（快捷键仍可唤出）", action: #selector(menuQuit), keyEquivalent: "q")
        quit.target = self
        menu.addItem(quit)

        statusItem?.menu = menu
        statusItem?.button?.performClick(nil)
        statusItem?.menu = nil
    }

    @objc private func menuOpen() { panel.show(text: "", source: "") }

    @objc private func menuSettings() { panel.showSettings() }

    @objc private func menuReload() {
        DistributedNotificationCenter.default().postNotificationName(
            QA.reloadNotification, object: nil, userInfo: nil, deliverImmediately: true)
    }

    @objc private func menuQuit() {
        QA.setFlag(QA.userQuitFlagURL, true)
        NSApp.terminate(nil)
    }
}

enum HotKeyText {
    /// "option+command+z" → "⌥⌘Z"
    static func symbols(_ s: String) -> String {
        var mods = "", key = ""
        for p in s.lowercased().replacingOccurrences(of: " ", with: "").split(separator: "+") {
            switch p {
            case "ctrl", "control": mods += "⌃"
            case "opt", "option", "alt": mods += "⌥"
            case "shift": mods += "⇧"
            case "cmd", "command": mods += "⌘"
            case "space": key = "Space"
            default: key = p.uppercased()
            }
        }
        // 按 macOS 习惯排序：⌃⌥⇧⌘
        let order = "⌃⌥⇧⌘"
        let sorted = String(mods.sorted { order.firstIndex(of: $0)! < order.firstIndex(of: $1)! })
        return sorted + key
    }
}
