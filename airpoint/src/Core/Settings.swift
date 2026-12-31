import Foundation

enum InteractionMode: String, Codable, CaseIterable, Identifiable {
    case normal, presentation, media, custom

    var id: String { rawValue }

    var title: String {
        switch self {
        case .normal: return "空间鼠标"
        case .presentation: return "演示"
        case .media: return "媒体控制"
        case .custom: return "自定义快捷键"
        }
    }

    var next: InteractionMode {
        let all = Self.allCases
        return all[(all.firstIndex(of: self)! + 1) % all.count]
    }
}

// Posture ids come from BS Ring, which owns recording and recognising them.
enum RingPosture: String, Codable, CaseIterable, Identifiable {
    case palmDown = "p1", palmUp = "p2", sideways = "p3"

    var id: String { rawValue }

    var title: String {
        switch self {
        case .palmDown: return "掌心朝下"
        case .palmUp: return "掌心朝上"
        case .sideways: return "手侧立"
        }
    }
}

// What a gesture does when the cursor is on no target.
enum OffTargetAction: String, Codable, CaseIterable, Identifiable {
    case none, exit, nextMode, dragToggle, click, doubleClick, rightClick, recenter

    var id: String { rawValue }

    var title: String {
        switch self {
        case .none: return "不做任何事"
        case .exit: return "退出交互模式"
        case .nextMode: return "切换模式"
        case .dragToggle: return "开始拖动"
        case .click: return "在光标处单击"
        case .doubleClick: return "在光标处双击"
        case .rightClick: return "在光标处右键"
        case .recenter: return "回中"
        }
    }
}

enum RecenterStyle: String, Codable, CaseIterable, Identifiable {
    case keepCursor, moveToCenter

    var id: String { rawValue }
    var title: String { self == .keepCursor ? "光标留在原地" : "光标回到屏幕中央" }
}

enum CursorTint: String, Codable, CaseIterable, Identifiable {
    case white, gray, blue

    var id: String { rawValue }

    var title: String {
        switch self {
        case .white: return "白色"
        case .gray: return "浅灰"
        case .blue: return "淡蓝"
        }
    }
}

enum BindingKind: String, Codable, CaseIterable, Identifiable {
    case keyCombo, openApp, previousDesktop, nextDesktop, lockScreen, displaySleep

    var id: String { rawValue }

    var title: String {
        switch self {
        case .keyCombo: return "键盘快捷键"
        case .openApp: return "打开应用"
        case .previousDesktop: return "切到上一个桌面"
        case .nextDesktop: return "切到下一个桌面"
        case .lockScreen: return "锁屏"
        case .displaySleep: return "关闭显示器"
        }
    }
}

struct RingBinding: Codable, Equatable, Identifiable {
    var id = UUID()
    var posture: RingPosture
    var kind: BindingKind
    var keyCode: Int = -1
    var modifiers: UInt64 = 0
    var keyLabel: String = ""
    var appPath: String = ""
}

struct AirPointSettings: Codable, Equatable {
    // Head tracking
    var horizontalSensitivity = 1.0
    var verticalSensitivity = 1.0
    var smoothing = 0.5
    var calibration: HeadCalibration?  // nil until the guided test has run
    var deadbandScale = 1.0  // on top of the measured sway
    var maxSpeed = 3000.0  // points per second
    var snapStrength = 0.6
    var invertVertical = false
    var recenterStyle = RecenterStyle.keepCursor
    var handYield = 0.8  // seconds the head stays out after real mouse or trackpad input

    // Ring
    var guardLevel = 1  // 0 off, 1 normal, 2 strict
    var cooldown = 0.6
    var stableTime = 0.15
    var ringEntry = false
    var dwellEnabled = true
    var dwellOnlyWithoutRing = true  // a working ring makes hover clicks needless and risky
    var dwellTime = 1.0
    var palmDownAction = OffTargetAction.none
    var palmUpAction = OffTargetAction.exit
    var sidewaysAction = OffTargetAction.dragToggle

    // Cursor
    var cursorSize = 10.0
    var cursorTint = CursorTint.white
    var glow = 0.6
    var highlightAnimation = true
    var clickFeedback = true
    var showSnap = true

    var mode = InteractionMode.normal
    var bindings: [RingBinding] = []

    static let unmeasuredDeadband = 0.35

    var yawDeadband: Double { (calibration?.yawDeadband ?? Self.unmeasuredDeadband) * deadbandScale }
    var pitchDeadband: Double { (calibration?.pitchDeadband ?? Self.unmeasuredDeadband) * deadbandScale }

    func offTargetAction(_ posture: RingPosture) -> OffTargetAction {
        switch posture {
        case .palmDown: return palmDownAction
        case .palmUp: return palmUpAction
        case .sideways: return sidewaysAction
        }
    }

    // A saved file from an older version may lack keys: those keep their defaults.
    static func decode(_ data: Data) -> AirPointSettings {
        guard let defaults = try? JSONEncoder().encode(AirPointSettings()),
              var merged = (try? JSONSerialization.jsonObject(with: defaults)) as? [String: Any],
              let saved = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else {
            return AirPointSettings()
        }
        merged.merge(saved) { _, new in new }
        // A calibration in an older shape, or of an older version, is measured again rather than guessed at.
        if let calibration = merged["calibration"] as? [String: Any],
           calibration["version"] as? Int != HeadCalibration.currentVersion {
            merged["calibration"] = nil
        }
        guard let combined = try? JSONSerialization.data(withJSONObject: merged),
              var settings = try? JSONDecoder().decode(AirPointSettings.self, from: combined) else {
            return AirPointSettings()
        }
        settings.calibration = settings.calibration?.refitted
        return settings
    }
}
