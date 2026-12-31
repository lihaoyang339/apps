import AVFoundation
import Combine
import Speech

struct VoiceTaskDraft: Identifiable, Equatable {
    let id = UUID()
    var text: String
    var dueAt: Date?
    var reminder: Date?
}

@MainActor
final class VoiceCapture: ObservableObject {
    enum Phase: Equatable {
        case idle
        case requesting
        case listening
        case finishing
        case unavailable(String)
    }

    @Published private(set) var phase: Phase = .idle
    @Published private(set) var transcript = ""
    @Published private(set) var completedTranscript: String?

    private let engine = AVAudioEngine()
    private var recognizer: SFSpeechRecognizer?
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var silenceWork: DispatchWorkItem?
    private var limitWork: DispatchWorkItem?
    private var finishWork: DispatchWorkItem?
    private var tapInstalled = false
    private var session = UUID()

    var isListening: Bool { phase == .listening }
    var isWorking: Bool { phase == .requesting || phase == .finishing }

    var buttonTitle: String {
        switch phase {
        case .requesting: localized("正在请求权限", "Requesting Permission")
        case .listening: localized("结束并挂上", "Finish and Hang")
        case .finishing: localized("正在整理", "Organizing Tasks")
        case .unavailable: localized("重试语音", "Retry Voice Input")
        case .idle: localized("语音添加", "Add by Voice")
        }
    }

    var statusText: String {
        switch phase {
        case .requesting: localized("正在请求麦克风与语音识别权限…", "Requesting microphone and speech recognition access…")
        case .listening: localized("正在听。说完停一下，会自动整理成任务。", "Listening. Pause when you’re done to turn your speech into tasks.")
        case .finishing: localized("正在拆分任务并挂到晾衣绳上…", "Splitting tasks and adding them to the clothesline…")
        case .unavailable(let message): message
        case .idle: ""
        }
    }

    func toggle() {
        switch phase {
        case .listening: finish()
        case .requesting, .finishing: break
        case .idle, .unavailable: start()
        }
    }

    func start() {
        guard phase != .requesting, phase != .listening, phase != .finishing else { return }
        completedTranscript = nil
        transcript = ""
        let token = UUID()
        session = token
        phase = .requesting
        SFSpeechRecognizer.requestAuthorization { [weak self] status in
            Task { @MainActor in
                guard let self else { return }
                guard self.phase == .requesting, self.session == token else { return }
                guard status == .authorized else {
                    self.fail(localized("语音识别未获授权。请在系统设置中允许 HangNotes 使用语音识别。", "Allow speech recognition for HangNotes in System Settings."))
                    return
                }
                AVCaptureDevice.requestAccess(for: .audio) { granted in
                    Task { @MainActor in
                        guard self.phase == .requesting, self.session == token else { return }
                        guard granted else {
                            self.fail(localized("麦克风未获授权。请在系统设置中允许 HangNotes 使用麦克风。", "Allow microphone access for HangNotes in System Settings."))
                            return
                        }
                        self.beginRecognition()
                    }
                }
            }
        }
    }

    func finish() {
        guard phase == .listening else { return }
        stopAudio()
        let text = transcript.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else {
            phase = .unavailable(localized("没有听清。点「重试语音」再说一次。", "No speech detected. Select Retry Voice Input to try again."))
            return
        }
        phase = .finishing
        let work = DispatchWorkItem { [weak self] in
            guard let self else { return }
            self.completedTranscript = text
            self.phase = .idle
        }
        finishWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.25, execute: work)
    }

    func cancel() {
        session = UUID()
        phase = .idle
        finishWork?.cancel()
        stopAudio()
        transcript = ""
        completedTranscript = nil
    }

    func resetError() {
        if case .unavailable = phase { phase = .idle }
    }

    private func beginRecognition() {
        guard phase == .requesting else { return }
        let selected = SFSpeechRecognizer(locale: Locale(identifier: InterfaceLanguage.current == .english ? "en-US" : "zh-CN"))
        let preferred = SFSpeechRecognizer(locale: Locale(identifier: Locale.preferredLanguages.first ?? "zh-CN"))
        guard let recognizer = selected?.isAvailable == true ? selected : preferred,
              recognizer.isAvailable else {
            fail(localized("当前无法使用语音识别。请稍后重试。", "Speech recognition is unavailable. Try again later."))
            return
        }
        self.recognizer = recognizer

        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        request.taskHint = .dictation
        if #available(macOS 13.0, *), recognizer.supportsOnDeviceRecognition {
            request.requiresOnDeviceRecognition = true
        }
        if #available(macOS 13.0, *) {
            request.addsPunctuation = true
        }
        self.request = request

        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else {
            fail(localized("没有检测到可用的麦克风输入。", "No microphone input was detected."))
            return
        }
        if tapInstalled { input.removeTap(onBus: 0) }
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in
            request.append(buffer)
        }
        tapInstalled = true
        engine.prepare()
        do {
            try engine.start()
        } catch {
            fail(localized("无法启动麦克风。\(error.localizedDescription)", "Could not start the microphone. \(error.localizedDescription)"))
            return
        }

        phase = .listening
        let token = session
        task = recognizer.recognitionTask(with: request) { [weak self] result, error in
            Task { @MainActor in
                guard let self, self.phase == .listening, self.session == token else { return }
                if let result {
                    self.transcript = result.bestTranscription.formattedString
                    self.scheduleSilenceStop()
                    if result.isFinal {
                        self.finish()
                    }
                } else if let error, self.transcript.isEmpty {
                    self.fail(localized("语音识别失败。\(error.localizedDescription)", "Speech recognition failed. \(error.localizedDescription)"))
                }
            }
        }
        scheduleSilenceStop()
        let limit = DispatchWorkItem { [weak self] in
            guard let self, self.phase == .listening else { return }
            self.finish()
        }
        limitWork = limit
        DispatchQueue.main.asyncAfter(deadline: .now() + 45, execute: limit)
    }

    private func scheduleSilenceStop() {
        silenceWork?.cancel()
        let work = DispatchWorkItem { [weak self] in
            guard let self, self.phase == .listening, !self.transcript.isEmpty else { return }
            self.finish()
        }
        silenceWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.8, execute: work)
    }

    private func stopAudio() {
        silenceWork?.cancel()
        silenceWork = nil
        limitWork?.cancel()
        limitWork = nil
        engine.stop()
        if tapInstalled {
            engine.inputNode.removeTap(onBus: 0)
            tapInstalled = false
        }
        request?.endAudio()
        task?.cancel()
        request = nil
        task = nil
        recognizer = nil
    }

    private func fail(_ message: String) {
        finishWork?.cancel()
        stopAudio()
        phase = .unavailable(message)
    }
}

enum VoiceTaskParser {
    private static let cue = try! NSRegularExpression(
        pattern: #"\s*(?:然后|还有|另外|接着|最后|以及|第[一二三四五六七八九十两]+(?:个任务|项任务|件事|(?=[，,、:：\s])))(?:[，,、:\s]*)?"#
    )
    private static let prefix = try! NSRegularExpression(
        pattern: #"^(?:请|帮我|记得|提醒我|通知我|待办(?:事项)?|我需要|我要|需要|先)\s*"#
    )
    private static let ordinal = try! NSRegularExpression(
        pattern: #"^(?:第[一二三四五六七八九十两]+(?:个任务|项任务|件事|(?=[，,、:：\s]))|然后|还有|另外|接着|最后|以及)\s*[:：,，]?\s*"#
    )

    static func parse(_ transcript: String) -> [VoiceTaskDraft] {
        let source = transcript.replacingOccurrences(of: "\r", with: "\n")
        let range = NSRange(source.startIndex..<source.endIndex, in: source)
        let cued = cue.stringByReplacingMatches(in: source, range: range, withTemplate: "\n")
        let separators = CharacterSet(charactersIn: "\n。！？!?；;")
        var items: [VoiceTaskDraft] = []
        for sentence in cued.components(separatedBy: separators) {
            let trimmed = sentence.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !trimmed.isEmpty else { continue }
            if trimmed.contains("提前"), let task = draft(from: trimmed), task.dueAt != nil, task.reminder != nil {
                items.append(task)
                continue
            }
            let commaParts = trimmed.components(separatedBy: CharacterSet(charactersIn: "，,"))
                .compactMap { draft(from: $0) }
            if (commaParts.count >= 3 || commaParts.contains(where: { $0.dueAt != nil || $0.reminder != nil })),
               commaParts.allSatisfy({ $0.text.count <= 24 }) {
                items.append(contentsOf: commaParts)
            } else if let draft = draft(from: trimmed) {
                items.append(draft)
            }
        }
        var seen = Set<String>()
        return items.compactMap { item in
            let value = String(item.text.prefix(240)).trimmingCharacters(in: .whitespacesAndNewlines)
            guard !value.isEmpty else { return nil }
            let dueKey = (item.dueAt ?? item.reminder).map { String(Int($0.timeIntervalSince1970 / 60)) } ?? "none"
            let key = value.lowercased().filter { !$0.isWhitespace } + "|" + dueKey + (item.reminder == nil ? "d" : "r")
            guard seen.insert(key).inserted else { return nil }
            return VoiceTaskDraft(text: value, dueAt: item.dueAt, reminder: item.reminder)
        }.prefix(30).map { $0 }
    }

    private static func draft(from input: String) -> VoiceTaskDraft? {
        let result = single(input)
        let text = clean(result.text)
        guard !text.isEmpty else { return nil }
        return VoiceTaskDraft(text: text, dueAt: result.dueAt, reminder: result.reminder)
    }

    static func single(_ input: String, now: Date = Date()) -> VoiceTaskDraft {
        let original = VoiceTaskDraft(text: input, dueAt: nil)
        guard !input.contains("\n"), input.count < 500,
              !input.contains("://"), !input.hasPrefix("/") else { return original }
        var value = input.trimmingCharacters(in: .whitespacesAndNewlines)
        let replacements = [("明晚上","明天晚上"), ("今晚上","今天晚上"), ("明晚","明天晚上"), ("今晚","今天晚上"), ("明早","明天早上"),
                            ("今早","今天早上"), ("半小时后","30分钟后"),
                            ("tomorrow","明天"), ("today","今天")]
        let lead = try? NSRegularExpression(pattern: #"[，,\s]*提前\s*([0-9]{1,3})\s*(分钟|小时)\s*(?:提醒我|提醒|通知我)\s*$"#)
        if let match = lead?.firstMatch(in: value, range: NSRange(value.startIndex..., in: value)),
           let full = Range(match.range, in: value), let amount = Range(match.range(at: 1), in: value),
           let unit = Range(match.range(at: 2), in: value), let number = Double(value[amount]), number > 0 {
            var task = single(String(value[..<full.lowerBound]), now: now)
            if let due = task.dueAt {
                let alert = due.addingTimeInterval(-number * (value[unit] == "小时" ? 3600 : 60))
                if alert > now { task.reminder = alert; return task }
            }
            return original
        }
        let needsReminder = value.range(of: #"提醒我|通知我|提醒一下|remind me"#, options: [.regularExpression,.caseInsensitive]) != nil
        for (word, replacement) in replacements {
            value = value.replacingOccurrences(of: word, with: replacement, options: .caseInsensitive)
        }
        value = value.replacingOccurrences(of: #"(?i)\b(?:in\s+)(\d+)\s*min(?:ute)?s?\b"#, with: "$1分钟后", options: .regularExpression)
        value = value.replacingOccurrences(of: #"(?i)\bin\s+(\d+)\s*hours?\b"#, with: "$1小时后", options: .regularExpression)
        value = value.replacingOccurrences(of: #"(?i)\b(?:at|by)\s+(?=\d{1,2}:\d{2})"#, with: "", options: .regularExpression)
        let result = DeadlineExtractor.extract(from: value, now: now)
        guard let date = result.deadline, date > now else { return original }
        let task = result.text.replacingOccurrences(of: #"(?i)提醒我|通知我|提醒一下|remind me(?:\s+to)?|^截止[，, ]*"#, with: "", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)
        return VoiceTaskDraft(text: task.isEmpty ? input : task,
                              dueAt: needsReminder ? nil : date, reminder: needsReminder ? date : nil)
    }

    private static func clean(_ input: String) -> String {
        var value = input.trimmingCharacters(in: .whitespacesAndNewlines)
        for regex in [prefix, ordinal] {
            let range = NSRange(value.startIndex..<value.endIndex, in: value)
            value = regex.stringByReplacingMatches(in: value, range: range, withTemplate: "")
        }
        return value.trimmingCharacters(in: CharacterSet.whitespacesAndNewlines.union(.punctuationCharacters))
    }
}

private enum DeadlineExtractor {
    private static let relative = try! NSRegularExpression(
        pattern: #"([0-9一二三四五六七八九十两]+)\s*(小时|天|分钟)\s*(?:后|以后|之后)"#
    )
    private static let dayWord = try! NSRegularExpression(
        pattern: #"(今天|明天|大后天|后天)"#
    )
    private static let weekday = try! NSRegularExpression(
        pattern: #"(本|这|下)?(?:周|星期)([一二三四五六日天])"#
    )
    private static let absoluteDate = try! NSRegularExpression(
        pattern: #"(?:([0-9]{1,2}|[一二三四五六七八九十]{1,3})月)?([0-9]{1,2}|[一二三四五六七八九十]{1,3})[日号]"#
    )
    private static let time = try! NSRegularExpression(
        pattern: #"(凌晨|早上|上午|中午|下午|傍晚|晚上)?\s*([0-9]{1,2}|[一二三四五六七八九十两]{1,3})\s*(?:点|时)(?:\s*(半|[0-9]{1,2}|[一二三四五六七八九十两]{1,3})\s*分?)?"#
    )
    private static let clock = try! NSRegularExpression(
        pattern: #"(?<!\d)([01]?\d|2[0-3])[:：]([0-5]\d)(?!\d)"#
    )
    private static let suffix = try! NSRegularExpression(
        pattern: #"\s*(?:截止(?:时间)?|之前|以前|前)\s*$"#
    )

    struct Result {
        var text: String
        var deadline: Date?
    }

    static func extract(from input: String, now: Date) -> Result {
        let calendar = Calendar.current
        var ranges: [NSRange] = []
        var finalDate: Date?
        let ns = input as NSString

        if let match = relative.firstMatch(in: input, range: NSRange(location: 0, length: ns.length)),
           let amountRange = Range(match.range(at: 1), in: input),
           let unitRange = Range(match.range(at: 2), in: input),
           let amount = number(String(input[amountRange])) {
            let component: Calendar.Component = String(input[unitRange]) == "天" ? .day
                : String(input[unitRange]) == "小时" ? .hour : .minute
            finalDate = calendar.date(byAdding: component, value: amount, to: now)
            ranges.append(match.range)
        } else {
            var day: Date?
            if let match = dayWord.firstMatch(in: input, range: NSRange(location: 0, length: ns.length)),
               let tokenRange = Range(match.range(at: 1), in: input) {
                day = dayDate(String(input[tokenRange]), now: now)
                ranges.append(match.range)
            } else if let match = weekday.firstMatch(in: input, range: NSRange(location: 0, length: ns.length)),
                      let dayRange = Range(match.range(at: 2), in: input) {
                let prefix = Range(match.range(at: 1), in: input).map { String(input[$0]) } ?? ""
                day = weekdayDate(prefix, String(input[dayRange]), now: now)
                ranges.append(match.range)
            } else if let match = absoluteDate.firstMatch(in: input, range: NSRange(location: 0, length: ns.length)),
                      let dayRange = Range(match.range(at: 2), in: input),
                      let dayNumber = number(String(input[dayRange])) {
                let month = Range(match.range(at: 1), in: input)
                    .flatMap { number(String(input[$0])) }
                    ?? Calendar.current.component(.month, from: now)
                day = dateForMonthDay(month: month, day: dayNumber, now: now)
                ranges.append(match.range)
            }

            var hour: Int?
            var minute = 0
            if let match = time.firstMatch(in: input, range: NSRange(location: 0, length: ns.length)),
               let hourRange = Range(match.range(at: 2), in: input),
               let parsedHour = number(String(input[hourRange])) {
                let period = Range(match.range(at: 1), in: input).map { String(input[$0]) } ?? ""
                hour = adjustedHour(parsedHour, period: period)
                if let minuteRange = Range(match.range(at: 3), in: input) {
                    minute = number(String(input[minuteRange])) ?? 0
                }
                ranges.append(match.range)
            } else if let match = clock.firstMatch(in: input, range: NSRange(location: 0, length: ns.length)),
                      let hourRange = Range(match.range(at: 1), in: input),
                      let minuteRange = Range(match.range(at: 2), in: input) {
                hour = number(String(input[hourRange]))
                minute = number(String(input[minuteRange])) ?? 0
                ranges.append(match.range)
            }

            guard (hour ?? 0) < 24, minute < 60 else { return Result(text: input, deadline: nil) }
            if let day {
                var components = calendar.dateComponents([.year, .month, .day], from: day)
                components.hour = hour ?? 23
                components.minute = hour == nil ? 59 : minute
                components.second = 0
                finalDate = calendar.date(from: components)
            } else if let hour {
                let today = calendar.date(bySettingHour: hour, minute: minute, second: 0, of: now) ?? now
                finalDate = today > now ? today : calendar.date(byAdding: .day, value: 1, to: today)
            }
        }

        var text = input
        if !ranges.isEmpty {
            let mutable = NSMutableString(string: input)
            for range in ranges.sorted(by: { $0.location > $1.location }) {
                mutable.deleteCharacters(in: range)
            }
            text = mutable as String
        }
        if finalDate != nil {
            let range = NSRange(text.startIndex..<text.endIndex, in: text)
            text = suffix.stringByReplacingMatches(in: text, range: range, withTemplate: "")
        }
        text = text.replacingOccurrences(of: #"^\s*(?:在|于|之前|以前|前)\s*"#, with: "", options: .regularExpression)
        text = text.replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
        return Result(
            text: text.trimmingCharacters(in: CharacterSet.whitespacesAndNewlines.union(.punctuationCharacters)),
            deadline: finalDate
        )
    }

    private static func dayDate(_ token: String, now: Date) -> Date {
        let offset: Int
        switch token {
        case "明天": offset = 1
        case "后天": offset = 2
        case "大后天": offset = 3
        default: offset = 0
        }
        return Calendar.current.date(byAdding: .day, value: offset, to: now) ?? now
    }

    private static func weekdayDate(_ prefix: String, _ token: String, now: Date) -> Date {
        let calendar = Calendar.current
        let weekdayNumber: Int
        switch token {
        case "一": weekdayNumber = 2
        case "二": weekdayNumber = 3
        case "三": weekdayNumber = 4
        case "四": weekdayNumber = 5
        case "五": weekdayNumber = 6
        case "六": weekdayNumber = 7
        default: weekdayNumber = 1
        }
        let start = calendar.dateInterval(of: .weekOfYear, for: now)?.start ?? now
        let offset = (weekdayNumber - calendar.firstWeekday + 7) % 7
        var result = calendar.date(byAdding: .day, value: offset, to: start) ?? now
        if prefix == "下" {
            result = calendar.date(byAdding: .day, value: 7, to: result) ?? result
        }
        if prefix.isEmpty, result < calendar.startOfDay(for: now) {
            result = calendar.date(byAdding: .day, value: 7, to: result) ?? result
        }
        return result
    }

    private static func dateForMonthDay(month: Int, day: Int, now: Date) -> Date? {
        let calendar = Calendar.current
        var components = calendar.dateComponents([.year], from: now)
        components.month = month
        components.day = day
        guard var result = calendar.date(from: components),
              calendar.component(.month, from: result) == components.month,
              calendar.component(.day, from: result) == day else { return nil }
        if result < calendar.startOfDay(for: now) {
            components.year = (components.year ?? 0) + 1
            result = calendar.date(from: components) ?? result
        }
        return result
    }

    private static func adjustedHour(_ hour: Int, period: String) -> Int {
        switch period {
        case "下午", "傍晚", "晚上":
            return hour < 12 ? hour + 12 : hour
        case "中午":
            return hour < 11 ? hour + 12 : hour
        default:
            return hour
        }
    }

    private static func number(_ token: String) -> Int? {
        if let value = Int(token) { return value }
        if token == "半" { return 30 }
        let digits: [Character: Int] = [
            "零": 0, "〇": 0, "一": 1, "二": 2, "两": 2, "三": 3, "四": 4,
            "五": 5, "六": 6, "七": 7, "八": 8, "九": 9
        ]
        if let value = digits[token.first ?? " "] , token.count == 1 { return value }
        if let ten = token.firstIndex(of: "十") {
            let leading = token[..<ten]
            let trailing = token[token.index(after: ten)...]
            let tens = leading.isEmpty ? 1 : digits[leading.first ?? " "] ?? 0
            let ones = trailing.isEmpty ? 0 : digits[trailing.first ?? " "] ?? 0
            return tens * 10 + ones
        }
        return nil
    }
}
