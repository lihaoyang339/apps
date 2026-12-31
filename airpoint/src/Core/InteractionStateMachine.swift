import CoreGraphics
import Foundation

enum InteractionEffect: Equatable {
    case click(CGPoint, Target?)
    case doubleClick(CGPoint)
    case rightClick(CGPoint)
    case mouseDown(CGPoint)
    case mouseUp(CGPoint)
    case nextPage
    case previousPage
    case binding(RingPosture?)
    case exit
    case nextMode
    case recenter
    case notice(String)
}

// Decides what a gesture or a hover means. It only sees the world through its inputs and answers with
// effects, so every rule here runs without hardware.
final class InteractionStateMachine {
    static let dragTimeout = 30.0
    static let pendingClickWindow = 0.35

    private(set) var dragging = false
    private(set) var dwellProgress = 0.0
    private(set) var targetStable = false
    private(set) var lastClickWasDwell = false

    private var hover: Target?
    private var hoverSince = Date.distantPast
    private var dwellSpent: Target?  // clicked by dwell: stays spent until the cursor leaves it
    private var pendingClickUntil = Date.distantPast
    private var dragStartedAt = Date.distantPast

    // BS Ring only reads the hand's posture (it takes ~0.6-1 s) when the answer can matter.
    func wantsPosture(mode: InteractionMode) -> Bool {
        if dragging { return false }
        switch mode {
        case .normal, .media: return !targetStable
        case .presentation, .custom: return true
        }
    }

    func update(now: Date, cursor: CGPoint, hover newHover: Target?, handBusy: Bool,
                mode: InteractionMode, settings: AirPointSettings) -> [InteractionEffect] {
        var effects: [InteractionEffect] = []

        if newHover != hover {
            hover = newHover
            hoverSince = now
            dwellProgress = 0
            if dwellSpent != newHover { dwellSpent = nil }
        }
        targetStable = hover != nil && now.timeIntervalSince(hoverSince) >= settings.stableTime

        if dragging, now.timeIntervalSince(dragStartedAt) > Self.dragTimeout {
            dragging = false
            effects.append(.mouseUp(cursor))
            effects.append(.notice("拖动超时，已自动松开"))
        }

        if now < pendingClickUntil, targetStable, let hover {
            pendingClickUntil = .distantPast
            dwellSpent = hover
            lastClickWasDwell = false
            effects.append(.click(cursor, hover))
        }

        let canDwell = settings.dwellEnabled && !dragging && !handBusy && (mode == .normal || mode == .media)
        if canDwell, let hover, hover.dwellSafe, dwellSpent != hover, targetStable {
            let held = now.timeIntervalSince(hoverSince) - settings.stableTime
            dwellProgress = min(held / max(settings.dwellTime, 0.1), 1)
            if dwellProgress >= 1 {
                dwellSpent = hover
                dwellProgress = 0
                lastClickWasDwell = true
                effects.append(.click(cursor, hover))
            }
        } else {
            dwellProgress = 0
            // Restart the wait, so taking the hand away doesn't finish a dwell at once.
            if handBusy, hover != nil { hoverSince = now }
        }
        return effects
    }

    func ringGesture(now: Date, cursor: CGPoint, posture: RingPosture?, mode: InteractionMode,
                     settings: AirPointSettings) -> [InteractionEffect] {
        // A second confirmation ends a drag, whatever the mode or the target.
        if dragging {
            dragging = false
            return [.mouseUp(cursor), .notice("已松开")]
        }

        switch mode {
        case .presentation:
            return [posture == .palmUp ? .previousPage : .nextPage]
        case .custom:
            return [.binding(posture)]
        case .normal, .media:
            break
        }

        if let hover {
            if targetStable {
                dwellSpent = hover
                dwellProgress = 0
                lastClickWasDwell = false
                return [.click(cursor, hover)]
            }
            // Arrived a moment ago: click as soon as it counts as stable, if it stays.
            pendingClickUntil = now.addingTimeInterval(Self.pendingClickWindow)
            return []
        }

        guard let posture else { return [.notice("这里没有可点的目标")] }
        switch settings.offTargetAction(posture) {
        case .none: return [.notice("这里没有可点的目标")]
        case .exit: return [.exit]
        case .nextMode: return [.nextMode]
        case .recenter: return [.recenter]
        case .click: return [.click(cursor, nil)]
        case .doubleClick: return [.doubleClick(cursor)]
        case .rightClick: return [.rightClick(cursor)]
        case .dragToggle: return startDrag(now: now, cursor: cursor)
        }
    }

    func toggleDrag(now: Date, cursor: CGPoint) -> [InteractionEffect] {
        if dragging {
            dragging = false
            return [.mouseUp(cursor), .notice("已松开")]
        }
        return startDrag(now: now, cursor: cursor)
    }

    private func startDrag(now: Date, cursor: CGPoint) -> [InteractionEffect] {
        dragging = true
        dragStartedAt = now
        return [.mouseDown(cursor), .notice("拖动中：再做一次手势松开")]
    }

    // Any device gone or interaction ended: nothing stays pressed and nothing is left pending.
    func stopAll(cursor: CGPoint) -> [InteractionEffect] {
        var effects: [InteractionEffect] = []
        if dragging {
            dragging = false
            effects.append(.mouseUp(cursor))
        }
        hover = nil
        targetStable = false
        dwellProgress = 0
        dwellSpent = nil
        pendingClickUntil = .distantPast
        return effects
    }
}
