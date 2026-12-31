import ApplicationServices
import CoreGraphics
import Foundation

// Finds clickable controls around the cursor with Accessibility hit tests, off the main thread. An app
// that exposes nothing simply yields no targets, and the cursor stays in its plain state: a whole
// window is never mistaken for a button.
final class TargetDetectionEngine {
    private static let clickableRoles: Set<String> = [
        "AXButton", "AXLink", "AXCheckBox", "AXRadioButton", "AXPopUpButton", "AXMenuButton",
        "AXMenuItem", "AXMenuBarItem", "AXComboBox", "AXTextField", "AXSearchField",
        "AXDisclosureTriangle", "AXDockItem", "AXTab", "AXSlider",
    ]
    private static let noDwellSubroles: Set<String> = ["AXCloseButton", "AXMinimizeButton", "AXFullScreenButton", "AXZoomButton"]
    private static let noDwellWords = ["删除", "移除", "退出", "关闭", "清空", "抹掉", "delete", "remove", "quit", "close", "erase"]
    private static let maxArea = 120_000.0  // bigger than this is a panel, not something to aim at
    private static let maxParents = 5
    private static let interval = 0.1

    private let queue = DispatchQueue(label: "airpoint.targets", qos: .userInitiated)
    private let system = AXUIElementCreateSystemWide()
    private let lock = NSLock()
    private var current: [Target] = []
    private var busy = false
    private var lastSample = Date.distantPast
    private var preparedPid: pid_t = 0
    private var lastDuration = 0.0

    init() {
        AXUIElementSetMessagingTimeout(system, 0.08)
    }

    var targets: [Target] {
        lock.lock()
        defer { lock.unlock() }
        return current
    }

    var sampleMilliseconds: Int {
        lock.lock()
        defer { lock.unlock() }
        return Int(lastDuration * 1000)
    }

    func clear() {
        lock.lock()
        current = []
        lock.unlock()
    }

    // lookAhead: where the cursor is about to be, so targets exist before it arrives.
    func update(cursor: CGPoint, lookAhead: CGPoint, radius: Double) {
        lock.lock()
        let due = !busy && Date().timeIntervalSince(lastSample) > Self.interval
        if due { busy = true }
        lock.unlock()
        guard due else { return }

        queue.async { [self] in
            let started = Date()
            let found = sample(cursor: cursor, lookAhead: lookAhead, radius: radius)
            lock.lock()
            current = found
            busy = false
            lastSample = Date()
            lastDuration = lastSample.timeIntervalSince(started)
            lock.unlock()
        }
    }

    func sample(cursor: CGPoint, lookAhead: CGPoint, radius: Double) -> [Target] {
        var found: [Target] = []
        var points = Self.offsets(radii: [radius * 0.5, radius]).map { CGPoint(x: cursor.x + $0.x, y: cursor.y + $0.y) }
        if hypot(lookAhead.x - cursor.x, lookAhead.y - cursor.y) > 10 {
            points += Self.offsets(radii: [radius * 0.5]).map { CGPoint(x: lookAhead.x + $0.x, y: lookAhead.y + $0.y) }
        }
        for point in points {
            guard let target = clickable(at: point) else { continue }
            if !found.contains(where: { $0.frame == target.frame }) { found.append(target) }
        }
        return found
    }

    private static func offsets(radii: [Double]) -> [CGPoint] {
        var points = [CGPoint.zero]
        for radius in radii where radius > 0 {
            for step in 0..<8 {
                let angle = Double(step) * .pi / 4
                points.append(CGPoint(x: cos(angle) * radius, y: sin(angle) * radius))
            }
        }
        return points
    }

    private func clickable(at point: CGPoint) -> Target? {
        var hit: AXUIElement?
        guard AXUIElementCopyElementAtPosition(system, Float(point.x), Float(point.y), &hit) == .success,
              var element = hit else { return nil }
        var pid: pid_t = 0
        guard AXUIElementGetPid(element, &pid) == .success, pid != getpid() else { return nil }
        prepare(pid)
        for _ in 0...Self.maxParents {
            if let role = attribute(element, kAXRoleAttribute) as? String, Self.clickableRoles.contains(role) {
                return target(from: element, role: role)
            }
            guard let parent = attribute(element, kAXParentAttribute) else { return nil }
            element = parent as! AXUIElement
        }
        return nil
    }

    private func target(from element: AXUIElement, role: String) -> Target? {
        if let enabled = attribute(element, kAXEnabledAttribute) as? Bool, !enabled { return nil }
        guard let frame = frame(of: element), frame.width >= 4, frame.height >= 4,
              frame.width * frame.height <= Self.maxArea else { return nil }
        return Target(frame: frame, role: role, dwellSafe: dwellSafe(element, role: role))
    }

    private func dwellSafe(_ element: AXUIElement, role: String) -> Bool {
        if let subrole = attribute(element, kAXSubroleAttribute) as? String, Self.noDwellSubroles.contains(subrole) { return false }
        let title = attribute(element, kAXTitleAttribute) as? String ?? ""
        let description = attribute(element, kAXDescriptionAttribute) as? String ?? ""
        let text = (title + " " + description).lowercased()
        return !Self.noDwellWords.contains { text.contains($0) }
    }

    // Chrome and Electron only build their web content's accessibility tree when asked.
    private func prepare(_ pid: pid_t) {
        guard pid != preparedPid else { return }
        preparedPid = pid
        AXUIElementSetAttributeValue(AXUIElementCreateApplication(pid), "AXManualAccessibility" as CFString, kCFBooleanTrue)
    }

    private func attribute(_ element: AXUIElement, _ name: String) -> CFTypeRef? {
        var value: CFTypeRef?
        return AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success ? value : nil
    }

    private func frame(of element: AXUIElement) -> CGRect? {
        guard let position = attribute(element, kAXPositionAttribute),
              let size = attribute(element, kAXSizeAttribute) else { return nil }
        var origin = CGPoint.zero
        var extent = CGSize.zero
        guard AXValueGetValue(position as! AXValue, .cgPoint, &origin),
              AXValueGetValue(size as! AXValue, .cgSize, &extent) else { return nil }
        return CGRect(origin: origin, size: extent)
    }
}
