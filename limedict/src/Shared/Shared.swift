// Shared.swift — 两个进程（青柠词典助手 / 青柠词典）共用的配置、路径和通信约定
import Foundation

enum QA {
    static let appBundleID   = "com.jack.limedict"
    static let agentBundleID = "com.jack.limedict.helper"

    /// Agent -> App：「显示/收起浮窗」的跨进程广播（有道用的也是 NSDistributedNotificationCenter）
    static let toggleNotification = Notification.Name("com.jack.limedict.toggle")
    /// App -> Agent：「设置改了，重新登记快捷键」
    static let reloadNotification = Notification.Name("com.jack.limedict.reload")

    /// 「不失焦输入」：App -> Agent 开始 / 停止截获键盘；Agent -> App 截到的按键
    /// 截获期间原来的窗口一直保持焦点（视频不会因为失焦暂停），按键不传给它，而是转给浮窗
    static let captureStartNotification = Notification.Name("com.jack.limedict.capture.start")
    static let captureStopNotification  = Notification.Name("com.jack.limedict.capture.stop")
    /// userInfo["kind"]: char(带 text) / backspace / wordBackspace / clear / enter / newline / paste / escape / stopped / failed
    static let captureKeyNotification   = Notification.Name("com.jack.limedict.capture.key")

    /// ~/.limedict/
    static var configDir: URL {
        FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".limedict", isDirectory: true)
    }
    static var configURL: URL { configDir.appendingPathComponent("config.json") }
    /// Agent 把「选中的文字」写在这里，App 读取（对应有道的 launch.json）
    static var requestURL: URL { configDir.appendingPathComponent("request.json") }
    /// 用户在菜单里点了「退出」时写这个标记；有它时 Agent 开机不预加载 App
    static var userQuitFlagURL: URL { configDir.appendingPathComponent("user-quit.flag") }
    /// 浮窗显示时 App 写这个标记，Agent 据此判断这次按键是「收起」
    static var panelVisibleFlagURL: URL { configDir.appendingPathComponent("panel-visible.flag") }

    static func setFlag(_ url: URL, _ on: Bool) {
        ensureDir()
        if on { FileManager.default.createFile(atPath: url.path, contents: Data()) }
        else { try? FileManager.default.removeItem(at: url) }
    }
    static func flag(_ url: URL) -> Bool { FileManager.default.fileExists(atPath: url.path) }

    static func ensureDir() {
        try? FileManager.default.createDirectory(at: configDir, withIntermediateDirectories: true)
    }
}

// MARK: - 配置

struct QAConfig: Codable {
    var provider: String = "anthropic"          // "anthropic" 或 "openai"(任何 OpenAI 兼容接口，如 DeepSeek / Kimi)
    var endpoint: String = "https://api.anthropic.com/v1/messages"
    var apiKey: String = ""
    var model: String = "claude-haiku-5-5"
    var maxTokens: Int = 2048
    var systemPrompt: String = "你是一个随叫随到的桌面 AI 助手。回答简洁直接，默认用中文；用户给出英文原文时按要求处理。"
    var hotkey: String = "option+z"
    var clipboardFallback: Bool = true          // 读不到选中文字时，模拟 ⌘C 再从剪贴板读

    init() {}

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let d = QAConfig()
        provider          = try c.decodeIfPresent(String.self, forKey: .provider) ?? d.provider
        endpoint          = try c.decodeIfPresent(String.self, forKey: .endpoint) ?? d.endpoint
        apiKey            = try c.decodeIfPresent(String.self, forKey: .apiKey) ?? d.apiKey
        model             = try c.decodeIfPresent(String.self, forKey: .model) ?? d.model
        maxTokens         = try c.decodeIfPresent(Int.self, forKey: .maxTokens) ?? d.maxTokens
        systemPrompt      = try c.decodeIfPresent(String.self, forKey: .systemPrompt) ?? d.systemPrompt
        hotkey            = try c.decodeIfPresent(String.self, forKey: .hotkey) ?? d.hotkey
        clipboardFallback = try c.decodeIfPresent(Bool.self, forKey: .clipboardFallback) ?? d.clipboardFallback
    }

    static func load() -> QAConfig {
        QA.ensureDir()
        if let data = try? Data(contentsOf: QA.configURL),
           let cfg = try? JSONDecoder().decode(QAConfig.self, from: data) {
            return cfg
        }
        let cfg = QAConfig()
        if !FileManager.default.fileExists(atPath: QA.configURL.path) { cfg.save() }
        return cfg
    }

    func save() {
        QA.ensureDir()
        let enc = JSONEncoder()
        enc.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
        if let data = try? enc.encode(self) {
            try? data.write(to: QA.configURL, options: .atomic)
            try? FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: QA.configURL.path)
        }
    }
}

// MARK: - Agent -> App 的请求

struct QARequest: Codable {
    var text: String        // 选中的文字，可能为空
    var sourceApp: String   // 按快捷键时最前面的 app
    var time: Double        // 写入时间，用来判断是不是刚刚发出的请求

    var isFresh: Bool { Date().timeIntervalSince1970 - time < 5 }

    func write() {
        QA.ensureDir()
        if let data = try? JSONEncoder().encode(self) {
            try? data.write(to: QA.requestURL, options: .atomic)
        }
    }

    static func read() -> QARequest? {
        guard let data = try? Data(contentsOf: QA.requestURL) else { return nil }
        return try? JSONDecoder().decode(QARequest.self, from: data)
    }

    static func consume() -> QARequest? {
        let r = read()
        try? FileManager.default.removeItem(at: QA.requestURL)
        return r
    }
}
