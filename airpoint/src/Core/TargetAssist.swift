import CoreGraphics
import Foundation

struct Target: Equatable {
    var frame: CGRect
    var role = "AXButton"
    var dwellSafe = true  // false: never clicked by just hovering, e.g. a window's close button
    var ownAction: String?  // set on AirPoint's own controls, which bypass the system entirely

    var center: CGPoint { CGPoint(x: frame.midX, y: frame.midY) }

    func distance(to p: CGPoint) -> Double {
        let dx = max(frame.minX - p.x, 0, p.x - frame.maxX)
        let dy = max(frame.minY - p.y, 0, p.y - frame.maxY)
        return hypot(dx, dy)
    }
}

// Snapping as a function of position, not a push per update: it can't accumulate, so a cursor can never
// creep toward a button while the head rests, and it lets go the moment the head points elsewhere.
struct TargetAssist {
    static let fastHeadSpeed = 60.0  // degrees per second: a sweep across the screen ignores targets

    var strength: Double
    var snapRadius: Double

    // strength 0 turns everything off, 1 is the strongest.
    init(strength: Double = 0.6) {
        self.strength = min(max(strength, 0), 1)
        snapRadius = 60 * self.strength
    }

    // Prefers the target the cursor is heading for, and the one it is already on,
    // so it doesn't hop between neighbouring buttons.
    func pick(cursor: CGPoint, velocity: CGPoint, targets: [Target], current: Target? = nil) -> Target? {
        let speed = hypot(velocity.x, velocity.y)
        var best: Target?
        var bestScore = Double.infinity
        for target in targets {
            let distance = target.distance(to: cursor)
            guard distance <= snapRadius else { continue }
            var score = distance
            if speed > 25, distance > 0 {
                let toX = target.center.x - cursor.x, toY = target.center.y - cursor.y
                let cosine = (toX * velocity.x + toY * velocity.y) / (hypot(toX, toY) * speed)
                score *= 1.5 - 0.5 * cosine
            }
            if target == current { score = score * 0.6 - 2 }
            if score < bestScore {
                bestScore = score
                best = target
            }
        }
        return best
    }

    func attract(_ point: CGPoint, velocity: CGPoint, headSpeed: Double, targets: [Target], current: Target? = nil) -> CGPoint {
        guard snapRadius > 0, headSpeed < Self.fastHeadSpeed,
              let target = pick(cursor: point, velocity: velocity, targets: targets, current: current) else { return point }
        let closeness = 1 - target.distance(to: point) / snapRadius
        let weight = strength * closeness * closeness * (1 - headSpeed / Self.fastHeadSpeed)
        return CGPoint(x: point.x + (target.center.x - point.x) * weight, y: point.y + (target.center.y - point.y) * weight)
    }
}

// Which target is under the cursor. Detection refreshes about ten times a second and can miss a
// beat, so a target just confirmed survives a brief miss while the cursor is still inside it.
struct HoverResolver {
    static let graceAfterMiss = 0.5
    private(set) var hover: Target?
    private var confirmedAt = Date.distantPast

    mutating func resolve(cursor: CGPoint, targets: [Target], now: Date) -> Target? {
        let containing = targets.filter { $0.distance(to: cursor) == 0 }
        if let found = containing.min(by: { $0.frame.width * $0.frame.height < $1.frame.width * $1.frame.height }) {
            hover = found
            confirmedAt = now
        } else if let current = hover,
                  current.distance(to: cursor) > 0 || now.timeIntervalSince(confirmedAt) > Self.graceAfterMiss {
            hover = nil
        }
        return hover
    }
}
