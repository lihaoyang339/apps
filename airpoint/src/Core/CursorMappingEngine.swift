import CoreGraphics
import Foundation

// All displays in global top-left coordinates, the space CGEvent uses.
struct DisplayLayout {
    var frames: [CGRect]

    func clamp(_ point: CGPoint) -> CGPoint {
        if frames.contains(where: { $0.contains(point) }) { return point }
        guard let nearest = frames.min(by: { Self.distance($0, point) < Self.distance($1, point) }) else { return point }
        return CGPoint(x: min(max(point.x, nearest.minX), nearest.maxX - 1),
                       y: min(max(point.y, nearest.minY), nearest.maxY - 1))
    }

    func frame(containing point: CGPoint) -> CGRect {
        frames.first(where: { $0.contains(point) }) ?? frames.first ?? .zero
    }

    private static func distance(_ rect: CGRect, _ point: CGPoint) -> Double {
        let dx = max(rect.minX - point.x, 0, point.x - rect.maxX)
        let dy = max(rect.minY - point.y, 0, point.y - rect.maxY)
        return hypot(dx, dy)
    }
}

// Head direction to screen position: straight ahead is the exact centre, and the same direction always
// lands on the same spot. It passes through every dot of the guided test, since those sit at -1, 0 and 1.
enum CursorMappingEngine {
    static let horizontalHalfRange = 15.0  // degrees from centre to an edge, until the guided test has run
    static let verticalHalfRange = 10.0
    static let edgeFraction = 0.92  // where the test's edge dots sit, as a share of the way to the edge

    // May lie past the screen's edge, so that head motion out there can still be measured.
    static func position(_ angles: HeadAngles, frame: CGRect, settings: AirPointSettings) -> CGPoint {
        let vertical = settings.invertVertical ? -1.0 : 1.0
        let right = angles.right * settings.horizontalSensitivity
        let down = angles.down * vertical * settings.verticalSensitivity
        var x: Double, y: Double
        if let measured = settings.calibration {
            let position = measured.screenPosition(right: right, down: down)
            x = position.u * edgeFraction
            y = position.v * edgeFraction
        } else {
            x = right / horizontalHalfRange
            y = down / verticalHalfRange
        }
        return CGPoint(x: frame.midX + x * frame.width / 2, y: frame.midY + y * frame.height / 2)
    }

    static func map(_ angles: HeadAngles, frame: CGRect, settings: AirPointSettings) -> CGPoint {
        onScreen(position(angles, frame: frame, settings: settings), frame: frame)
    }

    static func onScreen(_ point: CGPoint, frame: CGRect) -> CGPoint {
        CGPoint(x: min(max(point.x, frame.minX), frame.maxX - 1), y: min(max(point.y, frame.minY), frame.maxY - 1))
    }
}

// Aiming and travelling need different gains, and a fixed one fails at both: the test user's head covers the screen in
// about 15 degrees, so a degree is about 55 pt, and a head holding on a button still wanders by a degree.
// Slow motion therefore moves the cursor less, and the difference is kept as an offset from the mapping. Fast
// motion moves it fully and clears that offset, so a real look at the screen's centre still lands on the centre.
struct FineControl {
    var slowSpeed = 3.0  // degrees per second: at or below this the gain is slowGain
    var fastSpeed = 12.0  // at or above this the gain is 1
    var slowGain = 0.3
    var maxOffset = 120.0  // points: past this, slow motion moves at full gain too
    // The head slows down as it arrives. That's still the same move, so it lands where the mapping says.
    var settleTime = 0.3

    // 0 while aiming, 1 while travelling.
    func travel(speed: Double, previous: Double, dt: Double) -> Double {
        let t = min(max((speed - slowSpeed) / (fastSpeed - slowSpeed), 0), 1)
        return max(t * t * (3 - 2 * t), settleTime > 0 ? previous * exp(-dt / settleTime) : 0)
    }
}

// From head direction to where the cursor is drawn: the mapping, then the offset left by the hand,
// then target snapping, then a short glide with a speed limit.
final class HeadPointer {
    private static let glideTimeConstant = 0.05
    private static let offsetFadePerDegree = 0.35  // offset gone over a few degrees of head motion
    private static let lookAheadSeconds = 0.2

    var fine = FineControl()
    private var offset = CGPoint.zero
    private var last: HeadAngles?
    private var lastPosition: CGPoint?
    private var travel = 0.0
    private var goal: CGPoint?
    private(set) var shown: CGPoint?
    private(set) var velocity = CGPoint.zero  // points per second

    // The cursor glides from where it is to where the head points.
    func start(from actual: CGPoint) {
        shown = actual
        offset = .zero
        velocity = .zero
        goal = nil
        last = nil
        lastPosition = nil
        travel = 0
    }

    // The hand moved the cursor. It stays there, without a jump, and works its way back onto the head's
    // direction only as the head moves, so nothing creeps while everything is still.
    func absorb(actual: CGPoint, angles: HeadAngles, frame: CGRect, settings: AirPointSettings) {
        let position = CursorMappingEngine.position(angles, frame: frame, settings: settings)
        offset = CGPoint(x: actual.x - position.x, y: actual.y - position.y)
        shown = actual
        last = angles
        lastPosition = position
        velocity = .zero
        goal = nil
    }

    var lookAhead: CGPoint? {
        shown.map { CGPoint(x: $0.x + velocity.x * Self.lookAheadSeconds, y: $0.y + velocity.y * Self.lookAheadSeconds) }
    }

    func update(_ angles: HeadAngles, dt: Double, frame: CGRect, targets: [Target], current: Target?, snapping: Bool,
                settings: AirPointSettings) -> CGPoint {
        let position = CursorMappingEngine.position(angles, frame: frame, settings: settings)
        var headMoved = true
        travel = fine.travel(speed: angles.speed, previous: travel, dt: dt)
        if let last, let lastPosition {
            let moved = hypot(angles.right - last.right, angles.down - last.down)
            headMoved = moved > 0
            let held = (1 - fine.slowGain) * (1 - travel)
            let absorbed = CGPoint(x: offset.x - (position.x - lastPosition.x) * held, y: offset.y - (position.y - lastPosition.y) * held)
            let size = hypot(absorbed.x, absorbed.y)
            if size <= fine.maxOffset || size < hypot(offset.x, offset.y) { offset = absorbed }
            let keep = max(1 - moved * Self.offsetFadePerDegree * travel, 0)
            offset = hypot(offset.x, offset.y) * keep < 0.5 ? .zero : CGPoint(x: offset.x * keep, y: offset.y * keep)
        }
        last = angles
        lastPosition = position

        // While the head's direction holds, so does the goal, whatever target detection reports in the
        // meantime. Its list changes ten times a second, and a resting cursor mustn't react to that.
        if headMoved || goal == nil {
            var next = CursorMappingEngine.onScreen(CGPoint(x: position.x + offset.x, y: position.y + offset.y), frame: frame)
            if snapping {
                next = TargetAssist(strength: settings.snapStrength).attract(next, velocity: velocity, headSpeed: angles.speed,
                                                                             targets: targets, current: current)
            }
            goal = next
        }
        let goal = self.goal!

        guard let from = shown else {
            shown = goal
            return goal
        }
        let k = 1 - exp(-dt / Self.glideTimeConstant)
        var step = CGPoint(x: (goal.x - from.x) * k, y: (goal.y - from.y) * k)
        let length = hypot(step.x, step.y)
        let limit = settings.maxSpeed * dt
        if length > limit {
            step = CGPoint(x: step.x / length * limit, y: step.y / length * limit)
        }
        // Close enough: land exactly, so the cursor truly stops instead of approaching forever.
        let arrived = hypot(goal.x - from.x, goal.y - from.y) < 0.25
        let next = arrived ? goal : CGPoint(x: from.x + step.x, y: from.y + step.y)
        velocity = CGPoint(x: (next.x - from.x) / dt, y: (next.y - from.y) / dt)
        shown = next
        return next
    }
}
