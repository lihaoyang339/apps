import Foundation
import Network

@MainActor final class Local {
    static let shared = Local()
    let monitor = NWPathMonitor()
    private(set) var offline = false
    var process: Process?
    var token = ""
    var port = 0
    var idle: Task<Void,Never>?
    var cpu = false
    init() {
        monitor.pathUpdateHandler = { [weak self] path in
            Task { @MainActor in self?.offline = path.status == .unsatisfied }
        }
        monitor.start(queue: DispatchQueue(label:"lime.network"))
    }
    func stop() {
        idle?.cancel()
        if let p = process, p.isRunning { p.terminate() }
        process = nil
    }
    func releaseLater() {
        idle?.cancel()
        idle = Task {
            do { try await Task.sleep(nanoseconds: 300_000_000_000) } catch { return }
            self.stop()
        }
    }
    func start() throws {
        let fm = FileManager.default
        let home = fm.homeDirectoryForCurrentUser
        let engines = home.appendingPathComponent("Library/Application Support/LocModel/engines")
        let bins = ((try? fm.subpathsOfDirectory(atPath: engines.path)) ?? []).filter { $0.hasSuffix("/llama-server") }
        guard let exe = bins.sorted(by: { $0.localizedStandardCompare($1) == .orderedDescending }).first else {
            throw AIError.api("未找到 LocModel 的 llama-server，请检查引擎安装。")
        }
        let model = home.appendingPathComponent("AI-Models/Lime.gguf")
        guard fm.isReadableFile(atPath:model.path) else { throw AIError.api("找不到本地 9B Q6_K 模型，请检查 AI-Models 文件夹。") }
        token = UUID().uuidString
        port = Int.random(in: 49500...64000)
        let p = Process()
        p.executableURL = engines.appendingPathComponent(exe)
        p.arguments = ["-m",model.path,"--host","127.0.0.1","--port",String(port),"--alias","lime9b","-c","8192","-np","1","--reasoning","off","--no-warmup","--api-key",token] + (cpu ? ["--device","none","-ngl","0"] : [])
        p.standardError = FileHandle.nullDevice
        p.standardOutput = FileHandle.nullDevice
        try p.run()
        process = p
    }
    func ready(_ original: QAConfig) async throws -> QAConfig {
        idle?.cancel()
        for _ in 0..<2 {
            try Task.checkCancellation()
            if process?.isRunning != true { try start() }
            let base = "http://127.0.0.1:\(port)"
            let until = Date().addingTimeInterval(90)
            while process?.isRunning == true && Date() < until {
                try Task.checkCancellation()
                var req = URLRequest(url:URL(string:base + "/v1/models")!, cachePolicy:.reloadIgnoringLocalCacheData, timeoutInterval:1)
                req.setValue("Bearer " + token, forHTTPHeaderField:"Authorization")
                if let (data,r) = try? await URLSession.shared.data(for:req),
                   (r as? HTTPURLResponse)?.statusCode == 200,
                   String(decoding:data,as:UTF8.self).contains("lime9b"), process?.isRunning == true {
                    var cfg = original
                    cfg.apiKey = token
                    cfg.endpoint = base + "/v1/chat/completions"
                    cfg.provider = "openai"
                    cfg.model = "lime9b"
                    cfg.maxTokens = min(1200,original.maxTokens)
                    return cfg
                }
                try await Task.sleep(nanoseconds:180_000_000)
            }
            stop()
            if cpu { break }
            cpu = true
        }
        throw AIError.api("本地 9B 启动失败。请关闭重复加载的模型，释放内存后重试。")
    }
}
