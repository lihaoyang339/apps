import AppKit

// The media mode's controls. They're AirPoint's own, so hit testing and clicks use internal state and
// never touch Accessibility or synthetic mouse events.
final class MediaPanel {
    static let volumeCap = 80  // Jack's volume never goes above 80%

    private enum Item: String, CaseIterable {
        case previous, playPause, next, volume

        var symbol: String {
            switch self {
            case .previous: return "backward.fill"
            case .playPause: return "playpause.fill"
            case .next: return "forward.fill"
            case .volume: return ""
            }
        }
    }

    private static let size = NSSize(width: 420, height: 72)
    private static let buttonWidth: CGFloat = 64
    private static let padding: CGFloat = 10

    private let panel = makeOverlayPanel(frame: NSRect(origin: .zero, size: size))
    private var buttons: [Item: NSImageView] = [:]
    private let barTrack = NSView()
    private let barFill = NSView()
    private let valueLabel = NSTextField(labelWithString: "音量")
    private(set) var visible = false
    private var volume = 0
    var events: SystemEventController?
    var onNotice: ((String) -> Void)?

    init() {
        let content = panel.contentView!
        content.layer?.backgroundColor = NSColor(white: 0.12, alpha: 0.78).cgColor
        content.layer?.cornerRadius = 22
        for (index, item) in [Item.previous, .playPause, .next].enumerated() {
            let view = NSImageView(frame: buttonFrame(index))
            view.image = NSImage(systemSymbolName: item.symbol, accessibilityDescription: item.rawValue)
            view.symbolConfiguration = .init(pointSize: 20, weight: .medium)
            view.contentTintColor = .white
            view.wantsLayer = true
            view.layer?.cornerRadius = 14
            content.addSubview(view)
            buttons[item] = view
        }
        let track = trackFrame
        barTrack.frame = track
        barTrack.wantsLayer = true
        barTrack.layer?.backgroundColor = NSColor(white: 1, alpha: 0.18).cgColor
        barTrack.layer?.cornerRadius = 4
        content.addSubview(barTrack)
        barFill.wantsLayer = true
        barFill.layer?.backgroundColor = NSColor(white: 1, alpha: 0.9).cgColor
        barFill.layer?.cornerRadius = 4
        barTrack.addSubview(barFill)
        valueLabel.frame = NSRect(x: track.minX, y: track.maxY + 6, width: track.width, height: 16)
        valueLabel.textColor = NSColor(white: 1, alpha: 0.85)
        valueLabel.font = .systemFont(ofSize: 12, weight: .medium)
        content.addSubview(valueLabel)
    }

    private func buttonFrame(_ index: Int) -> NSRect {
        NSRect(x: Self.padding + CGFloat(index) * (Self.buttonWidth + 4), y: 10, width: Self.buttonWidth, height: 52)
    }

    private var trackFrame: NSRect {
        let x = Self.padding + 3 * (Self.buttonWidth + 4) + 12
        return NSRect(x: x, y: 22, width: Self.size.width - x - 20, height: 8)
    }

    func show(near cursor: CGPoint) {
        let p = cocoaPoint(cursor)
        let screen = NSScreen.screens.first { $0.frame.contains(p) } ?? NSScreen.main ?? NSScreen.screens[0]
        panel.setFrameOrigin(NSPoint(x: screen.frame.midX - Self.size.width / 2, y: screen.visibleFrame.minY + 60))
        panel.orderFrontRegardless()
        visible = true
        readVolume()
    }

    func hide() {
        panel.orderOut(nil)
        visible = false
    }

    // In global top-left coordinates, like every other target.
    var targets: [Target] {
        guard visible else { return [] }
        var result: [Target] = []
        for (item, view) in buttons {
            result.append(Target(frame: globalFrame(view.frame), role: "AirPoint", dwellSafe: true, ownAction: item.rawValue))
        }
        // Taller than the bar itself, or it would be too thin to aim at with a head.
        result.append(Target(frame: globalFrame(trackFrame.insetBy(dx: 0, dy: -14)), role: "AirPoint", dwellSafe: false,
                             ownAction: Item.volume.rawValue))
        return result
    }

    private func globalFrame(_ local: NSRect) -> CGRect {
        let frame = panel.frame
        let top = (NSScreen.screens.first?.frame.height ?? 0) - (frame.minY + local.maxY)
        return CGRect(x: frame.minX + local.minX, y: top, width: local.width, height: local.height)
    }

    func highlight(_ action: String?) {
        for (item, view) in buttons {
            view.layer?.backgroundColor = item.rawValue == action ? NSColor(white: 1, alpha: 0.16).cgColor : nil
        }
    }

    func perform(_ action: String, cursor: CGPoint) {
        guard let item = Item(rawValue: action) else { return }
        switch item {
        case .previous:
            events?.media(.previous)
            onNotice?("上一首")
        case .next:
            events?.media(.next)
            onNotice?("下一首")
        case .playPause:
            events?.media(.playPause)
            onNotice?("播放 / 暂停")
        case .volume:
            let track = globalFrame(trackFrame)
            let fraction = min(max((cursor.x - track.minX) / track.width, 0), 1)
            setVolume(Int((fraction * Double(Self.volumeCap)).rounded()))
        }
    }

    private func setVolume(_ value: Int) {
        let capped = min(max(value, 0), Self.volumeCap)
        volume = capped
        render()
        onNotice?("音量 \(capped)%")
        DispatchQueue.global(qos: .userInitiated).async {
            Self.osascript("set volume output volume \(capped)")
        }
    }

    private func readVolume() {
        DispatchQueue.global(qos: .userInitiated).async {
            let value = Int(Self.osascript("output volume of (get volume settings)")?
                .trimmingCharacters(in: .whitespacesAndNewlines) ?? "") ?? 0
            DispatchQueue.main.async {
                self.volume = min(value, Self.volumeCap)
                self.render()
            }
        }
    }

    private func render() {
        let track = barTrack.bounds
        barFill.frame = NSRect(x: 0, y: 0, width: track.width * CGFloat(volume) / CGFloat(Self.volumeCap), height: track.height)
        valueLabel.stringValue = "音量 \(volume)%"
    }

    @discardableResult
    private static func osascript(_ script: String) -> String? {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/usr/bin/osascript")
        process.arguments = ["-e", script]
        let pipe = Pipe()
        process.standardOutput = pipe
        process.standardError = FileHandle.nullDevice
        guard (try? process.run()) != nil else { return nil }
        process.waitUntilExit()
        return String(data: pipe.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8)
    }
}
