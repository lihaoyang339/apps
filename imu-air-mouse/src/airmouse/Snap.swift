import Foundation
import simd

struct SnapSignature: Codable {
    let impulse: Vector
    let peak: Double
    let width: Double

    func matches(_ other: Self) -> Bool {
        let proportion = peak / other.peak
        return (0.50...2.0).contains(proportion)
            && abs(width - other.width) < 0.065
            && simd_dot(impulse, other.impulse) >= 0.68
    }
}

enum TapKind { case single, double }

/// 敲表体识别：只要"加速度突变 + 几乎没有转动 + 前面刚安静过"，不需要任何预先训练。
/// 单击给左键，0.4 秒内再敲一下给右键。
struct TapDetector {
    private var gravity: Vector?
    private var lastTime: Double?
    private var quietFrom: Double?
    private var lastTap = -1.0
    private var suppressUntil = 0.0
    private var lastSeen = 0.0

    var trackingImpulse: Bool { lastSeen < suppressUntil }

    mutating func push(_ sample: ImuSample) -> TapKind? {
        lastSeen = sample.timestamp
        defer { lastTime = sample.timestamp }
        guard let lastTime, let previous = gravity,
              (0.004...0.09).contains(sample.timestamp - lastTime) else {
            gravity = sample.acceleration
            quietFrom = nil
            return nil
        }
        let dt = sample.timestamp - lastTime
        let delta = sample.acceleration - previous
        gravity = previous + delta * (-expm1(-dt / 0.09))
        let peak = simd_length(delta)
        let angular = simd_length(sample.angularRate)

        if peak > 0.16, angular < 90 {
            guard let quiet = quietFrom, sample.timestamp - quiet >= 0.18 else {
                quietFrom = nil
                return nil
            }
            quietFrom = nil
            suppressUntil = sample.timestamp + 0.16
            if lastTap < 0 {
                lastTap = sample.timestamp
                return .single
            }
            let gap = sample.timestamp - lastTap
            if gap < 0.08 { return nil }
            lastTap = sample.timestamp
            return gap < 0.40 ? .double : .single
        }
        if peak < 0.06, angular < 20 {
            if quietFrom == nil { quietFrom = sample.timestamp }
        } else {
            quietFrom = nil
        }
        return nil
    }
}

struct SnapDetector {
    private struct Burst {
        let start: Double
        var lastPulse: Double
        var peak: Vector
    }

    private var gravity: Vector?
    private var lastTime: Double?
    private var quietFrom: Double?
    private var burst: Burst?
    private var nextAllowed = 0.0
    private var noise = 0.012

    mutating func push(_ sample: ImuSample, minimum: Double = 0.038) -> SnapSignature? {
        defer { lastTime = sample.timestamp }
        guard let lastTime, let previous = gravity, (0.005...0.08).contains(sample.timestamp - lastTime) else {
            gravity = sample.acceleration
            quietFrom = nil
            burst = nil
            return nil
        }
        let time = sample.timestamp
        let dt = time - lastTime
        let delta = sample.acceleration - previous
        gravity = previous + delta * (-expm1(-dt / 0.085))
        let peak = simd_length(delta)
        let threshold = max(minimum, noise * 4)
        let angularSpeed = simd_length(sample.angularRate)
        if var current = burst {
            if angularSpeed > 110 || peak > 1.5 {
                burst = nil
                nextAllowed = time + 0.4
                return nil
            }
            if peak > max(threshold * 0.55, simd_length(current.peak) * 0.28) {
                current.lastPulse = time
                if peak > simd_length(current.peak) { current.peak = delta }
            }
            if time - current.start >= 0.19 ||
                (time - current.start >= 0.09 && time - current.lastPulse >= 0.04) {
                burst = nil
                nextAllowed = time + 0.55
                let width = current.lastPulse - current.start
                let amplitude = simd_length(current.peak)
                guard width <= 0.105, amplitude > 0 else { return nil }
                return SnapSignature(impulse: current.peak / amplitude, peak: amplitude, width: width)
            }
            burst = current
            return nil
        }
        if peak > threshold {
            if time >= nextAllowed, angularSpeed < 55, let quietFrom, time - quietFrom >= 0.28 {
                burst = Burst(start: time, lastPulse: time, peak: delta)
            }
            quietFrom = nil
        } else if angularSpeed < 24 {
            if quietFrom == nil { quietFrom = time }
            noise += (peak - noise) * (-expm1(-dt / 0.6))
        } else {
            quietFrom = nil
        }
        return nil
    }

    var trackingImpulse: Bool { burst != nil }
}
