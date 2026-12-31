import Foundation

// The ring recognises its gesture internally and only reports that it happened: there is no peak to
// threshold and no baseline to calibrate here (raw acceleration is under 2 Hz). So false-touch
// protection works on context. BS Ring has already dropped the gesture's repeat signal.
struct GestureRecognitionEngine {
    enum Verdict: Equatable {
        case accept
        case reject(String)
    }

    private var accepted: [Date] = []
    private var pausedUntil = Date.distantPast

    static func handQuiet(level: Int) -> Double { [0, 0.5, 1.0][min(max(level, 0), 2)] }
    static let stormWindow = 20.0
    static let stormCount = 8
    static let stormPause = 10.0

    mutating func judge(now: Date, keyboardIdle: Double, handIdle: Double, settings: AirPointSettings) -> Verdict {
        if now < pausedUntil { return .reject("手势太频繁，暂停中") }
        let quiet = Self.handQuiet(level: settings.guardLevel)
        if keyboardIdle < quiet { return .reject("刚用过键盘") }
        if handIdle < quiet { return .reject("刚用过鼠标或触控板") }
        if let last = accepted.last, now.timeIntervalSince(last) < settings.cooldown {
            return .reject("冷却中")
        }
        accepted.append(now)
        accepted.removeAll { now.timeIntervalSince($0) > Self.stormWindow }
        if settings.guardLevel > 0, accepted.count >= Self.stormCount {
            pausedUntil = now.addingTimeInterval(Self.stormPause)
            accepted.removeAll()
            return .reject("手势太频繁，暂停 \(Int(Self.stormPause)) 秒")
        }
        return .accept
    }
}

enum RingMessage: Equatable {
    case burst(posture: RingPosture?, keyboardIdle: Double)
    case enter
    case status(connected: Bool, hid: Bool)

    static func parse(_ data: Data) -> RingMessage? {
        guard let object = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let type = object["type"] as? String else { return nil }
        switch type {
        case "burst":
            return .burst(posture: (object["posture"] as? String).flatMap(RingPosture.init(rawValue:)),
                          keyboardIdle: object["kb"] as? Double ?? .infinity)
        case "enter":
            return .enter
        case "status":
            return .status(connected: object["connected"] as? Bool ?? false, hid: object["hid"] as? Bool ?? false)
        default:
            return nil
        }
    }
}
