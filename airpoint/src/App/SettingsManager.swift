import AppKit
import Combine
import Foundation

final class SettingsManager: ObservableObject {
    @Published var settings: AirPointSettings {
        didSet { if settings != oldValue { scheduleSave() } }
    }

    private static let path = NSHomeDirectory() + "/Library/Application Support/AirPoint/settings.json"
    private var saveWork: DispatchWorkItem?

    init() {
        if let data = FileManager.default.contents(atPath: Self.path) {
            settings = AirPointSettings.decode(data)
        } else {
            settings = AirPointSettings()
        }
    }

    private func scheduleSave() {
        saveWork?.cancel()
        let work = DispatchWorkItem { [weak self] in self?.saveNow() }
        saveWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.4, execute: work)
    }

    func saveNow() {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        guard let data = try? encoder.encode(settings) else { return }
        try? FileManager.default.createDirectory(atPath: (Self.path as NSString).deletingLastPathComponent, withIntermediateDirectories: true)
        try? data.write(to: URL(fileURLWithPath: Self.path), options: .atomic)
    }
}

// What the settings window shows live.
final class AppStatus: ObservableObject {
    @Published var tab = 0
    @Published var active = false
    @Published var paused = ""
    @Published var accessibility = false
    @Published var motionAvailable = false
    @Published var motionPermission = ""
    @Published var airpodsStreaming = false
    @Published var bridgeUp = false
    @Published var ringConnected = false
    @Published var ringSignal = false
    @Published var yaw = 0.0
    @Published var pitch = 0.0
    @Published var roll = 0.0
    @Published var driftYaw = 0.0
    @Published var driftPitch = 0.0
    @Published var rate = 0.0
    @Published var lastGesture = "还没有收到"
    @Published var targetInfo = "无"
    @Published var detectMs = 0
    @Published var scrollMode = false
    @Published var cursorHidden = false
}
