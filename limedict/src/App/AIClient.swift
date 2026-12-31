// AIClient.swift — 流式调用 AI 接口（SSE），边收边推给网页
// 支持两种格式：Anthropic Messages API，以及 OpenAI 兼容接口（DeepSeek / Kimi / OpenAI 等）

import Foundation

enum AIError: LocalizedError {
    case badEndpoint
    case noKey
    case http(Int, String)
    case api(String)

    var errorDescription: String? {
        switch self {
        case .badEndpoint: return "endpoint 地址不对，请检查设置"
        case .noKey: return "还没填 apiKey：点右上角 ⚙ 打开设置，填好保存后直接再问一次即可"
        case .http(let code, let msg): return "请求失败（HTTP \(code)）：\(msg)"
        case .api(let msg): return "接口返回错误：\(msg)"
        }
    }
}

@MainActor
final class AIClient {
    private var task: Task<Void, Never>?
    private let session = URLSession(configuration:.ephemeral)

    func cancel() {
        if task != nil, Local.shared.process != nil { Local.shared.releaseLater() }
        task?.cancel()
        task = nil
    }

    func stream(messages: [[String: String]], config: QAConfig,
                onRoute: @escaping (String,Bool) -> Void,
                onDelta: @escaping (String) -> Void,
                onDone: @escaping () -> Void,
                onError: @escaping (String) -> Void) {
        cancel()
        task = Task { @MainActor in
            do {
                let mode = UserDefaults.standard.string(forKey:"route") ?? "auto"
                let engine = Local.shared
                var delivered = false
                if mode == "cloud" || (mode == "auto" && !engine.offline && !config.apiKey.isEmpty) {
                    onRoute("云端 · " + config.model,false)
                    do {
                        try await self.run(messages:messages,config:config, onDelta: { t in delivered = true; onDelta(t) })
                        if delivered { onDone(); return }
                        throw AIError.api("没有收到内容")
                    } catch {
                        try Task.checkCancellation()
                        guard mode == "auto", !delivered else { throw error }
                        if let e = error as? URLError {
                            guard [.timedOut,.cannotFindHost,.dnsLookupFailed,.cannotConnectToHost,.networkConnectionLost,.notConnectedToInternet,.dataNotAllowed].contains(e.code) else { throw error }
                        } else if case AIError.http(let n,_) = error {
                            guard n == 429 || n >= 500 else { throw error }
                        } else { throw error }
                    }
                }
                onRoute("正在加载本地 9B…",true)
                defer { if !Task.isCancelled || self.task == nil { engine.releaseLater() } }
                let local = try await engine.ready(config)
                try Task.checkCancellation()
                onRoute(engine.cpu ? "本地 9B · CPU" : "本地 9B",true)
                try await self.run(messages:Array(messages.suffix(7)),config:local,onDelta:{ t in delivered = true; onDelta(t) })
                if !delivered { throw AIError.api("本地模型没有返回内容，请缩短问题后重试。") }
                onDone()
            } catch is CancellationError {
                onDone()
            } catch let e as URLError where e.code == .cancelled {
                onDone()
            } catch {
                onError(error.localizedDescription)
            }
        }
    }

    private func run(messages: [[String: String]], config: QAConfig,
                     onDelta: (String) -> Void) async throws {
        guard !config.apiKey.isEmpty else { throw AIError.noKey }
        guard let url = URL(string: config.endpoint) else { throw AIError.badEndpoint }
        let isOpenAI = config.provider.lowercased() == "openai"

        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.timeoutInterval = url.host == "127.0.0.1" ? 150 : 15
        req.setValue("application/json", forHTTPHeaderField: "content-type")
        req.setValue("text/event-stream", forHTTPHeaderField: "accept")

        let localOnly = url.host == "127.0.0.1" && config.model == "lime9b"
        let clean = messages.filter { localOnly || $0["local"] != "1" }.map { ["role":$0["role"] ?? "user","content":$0["content"] ?? ""] }
        var body: [String: Any] = [
            "model": config.model,
            "max_tokens": config.maxTokens,
            "stream": true,
        ]
        if isOpenAI {
            req.setValue("Bearer \(config.apiKey)", forHTTPHeaderField: "authorization")
            var all: [[String: String]] = []
            if !config.systemPrompt.isEmpty { all.append(["role": "system", "content": config.systemPrompt]) }
            body["messages"] = all + clean
        } else {
            req.setValue(config.apiKey, forHTTPHeaderField: "x-api-key")
            req.setValue("2023-06-01", forHTTPHeaderField: "anthropic-version")
            if !config.systemPrompt.isEmpty { body["system"] = config.systemPrompt }
            body["messages"] = clean
        }
        req.httpBody = try JSONSerialization.data(withJSONObject: body)

        let (bytes, response) = try await session.bytes(for: req)

        if let http = response as? HTTPURLResponse, http.statusCode != 200 {
            var text = ""
            for try await line in bytes.lines {
                text += line
                if text.count > 4000 { break }
            }
            throw AIError.http(http.statusCode, AIClient.errorMessage(from: text))
        }

        // SSE：每行形如 `data: {...}`
        for try await line in bytes.lines {
            try Task.checkCancellation()
            guard line.hasPrefix("data:") else { continue }
            let payload = line.dropFirst(5).trimmingCharacters(in: .whitespaces)
            if payload == "[DONE]" { break }
            guard let data = payload.data(using: .utf8),
                  let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { continue }

            if let err = obj["error"] as? [String: Any] {
                throw AIError.api(err["message"] as? String ?? "未知错误")
            }
            if let piece = AIClient.deltaText(obj, openAI: isOpenAI), !piece.isEmpty {
                onDelta(piece)
            }
        }
    }

    private static func deltaText(_ obj: [String: Any], openAI: Bool) -> String? {
        if openAI {
            guard let choices = obj["choices"] as? [[String: Any]],
                  let delta = choices.first?["delta"] as? [String: Any] else { return nil }
            return delta["content"] as? String
        } else {
            guard obj["type"] as? String == "content_block_delta",
                  let delta = obj["delta"] as? [String: Any] else { return nil }
            return delta["text"] as? String
        }
    }

    private static func errorMessage(from text: String) -> String {
        if let data = text.data(using: .utf8),
           let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] {
            if let err = obj["error"] as? [String: Any], let m = err["message"] as? String { return m }
            if let m = obj["message"] as? String { return m }
        }
        return String(text.prefix(300))
    }
}
