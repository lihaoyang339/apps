import Foundation
import simd

typealias Vector = SIMD3<Double>

enum PageDirection { case previous, next }

struct PageTurn {
    let up: Vector
    let bias: Vector
    private var angle = 0.0
    private var held = false
    private var cooldown = 0.0

    init(gravity: Vector, bias: Vector) {
        up = simd_normalize(gravity)
        self.bias = bias
    }

    mutating func push(_ sample: ImuSample, elapsed: Double) -> PageDirection? {
        guard elapsed > 0, elapsed <= 0.10 else { return nil }
        cooldown = max(0, cooldown - elapsed)
        let rate = sample.angularRate - bias
        let turn = simd_dot(rate, up)
        let offAxis = simd_length(rate - turn * up)
        if held {
            if abs(turn) > 4 && abs(turn) > offAxis {
                angle = min(120, max(-120, angle + turn * elapsed))
            }
            if abs(angle) <= 8 {
                angle = 0
                held = false
                cooldown = 0.25
            }
            return nil
        }
        guard cooldown == 0 else { return nil }
        if abs(turn) > 18 && abs(turn) > 1.35 * offAxis {
            angle += turn * elapsed
        } else {
            angle *= exp(-elapsed / 0.20)
        }
        guard abs(angle) >= 20 else { return nil }
        held = true
        return angle > 0 ? .previous : .next
    }
}

enum RollClickSide { case left, right }

struct RollClick {
    let axis: Vector
    let bias: Vector
    private var angle = 0.0
    private var held = false
    private var lockout = 0.0

    init(axis: Vector, bias: Vector) {
        self.axis = simd_normalize(axis)
        self.bias = bias
    }

    var suppressPointer: Bool { held || abs(angle) > 8 || lockout > 0 }

    mutating func push(_ sample: ImuSample, elapsed: Double) -> RollClickSide? {
        guard elapsed > 0, elapsed < 0.12 else { return nil }
        lockout = max(0, lockout - elapsed)
        let angular = sample.angularRate - bias
        let roll = simd_dot(angular, axis)
        let other = simd_length(angular - roll * axis)
        if abs(roll) > 4, held || abs(angle) > 8 || abs(roll) > 1.3 * other {
            angle = min(120, max(-120, angle + roll * elapsed))
        } else if !held, abs(angle) < 24 {
            angle *= exp(-elapsed / 0.35)
        }
        if held {
            if abs(angle) < 10 { held = false; lockout = 0.18 }
            return nil
        }
        guard lockout == 0, abs(angle) >= 28, abs(roll) > 1.3 * other else { return nil }
        held = true
        return angle < 0 ? .left : .right
    }
}

struct ImuState: Decodable {
    let connected: Bool
    let sensorOk: Bool?
    let timestamp: Double?
    let deviceSampleMs: UInt32?
    let mode: String?
    let target: String?
    let accel: [Double]?
    let gyro: [Double?]?

    func sample(now: Double) -> ImuSample? {
        guard connected, sensorOk != false, let timestamp, timestamp.isFinite,
              now - timestamp < 0.45, timestamp - now < 0.15,
              let accel, accel.count == 3, accel.allSatisfy(\.isFinite),
              let gyro, gyro.count == 3, let gx = gyro[0], let gy = gyro[1], let gz = gyro[2],
              [gx, gy, gz].allSatisfy({ $0.isFinite && abs($0) <= 2_500 }) else { return nil }
        let acceleration = Vector(accel[0], accel[1], accel[2])
        guard simd_length(acceleration) < 8 else { return nil }
        return ImuSample(source: [mode, target].compactMap { $0 }.joined(separator: ":"),
                         timestamp: timestamp, deviceSampleMs: deviceSampleMs,
                         acceleration: acceleration, angularRate: Vector(gx, gy, gz))
    }
}

struct ImuSample {
    let source: String
    let timestamp: Double
    let deviceSampleMs: UInt32?
    let acceleration: Vector
    let angularRate: Vector

    func interval(since previous: Self) -> Double {
        if let deviceSampleMs, let original = previous.deviceSampleMs {
            return Double(Int32(bitPattern: deviceSampleMs &- original)) / 1_000
        }
        return timestamp - previous.timestamp
    }
}

struct StillCalibration {
    let minimumHold: Double
    private var first: ImuSample?
    private var bias = Vector.zero
    private var gravity = Vector.zero
    private(set) var count = 0
    private(set) var progress = 0.0

    init(minimumHold: Double = 0.85) { self.minimumHold = minimumHold }

    mutating func push(_ sample: ImuSample) -> (bias: Vector, gravity: Vector)? {
        let magnitude = simd_length(sample.acceleration)
        guard (0.72...1.28).contains(magnitude), simd_length(sample.angularRate) < 24 else {
            self = Self(minimumHold: minimumHold)
            return nil
        }
        if let first, first.source != sample.source ||
            simd_distance(first.acceleration, sample.acceleration) > 0.075 ||
            simd_distance(first.angularRate, sample.angularRate) > 5 {
            self = Self(minimumHold: minimumHold)
        }
        if first == nil { first = sample }
        bias += sample.angularRate
        gravity += sample.acceleration
        count += 1
        guard let first else { return nil }
        progress = min(1, (sample.timestamp - first.timestamp) / minimumHold)
        guard progress >= 1, count >= 12 else { return nil }
        return (bias / Double(count), gravity / Double(count))
    }
}

struct WristTiltCalibration {
    let gravity: Vector
    let bias: Vector
    private var anchor: (up: Vector, timestamp: Double)?
    private var previousTimestamp: Double?
    private(set) var degrees = 0.0

    init(gravity: Vector, bias: Vector) {
        self.gravity = gravity
        self.bias = bias
    }

    mutating func push(_ sample: ImuSample) -> Vector? {
        if let previousTimestamp, sample.timestamp - previousTimestamp > 0.2 { anchor = nil }
        previousTimestamp = sample.timestamp
        let length = simd_length(sample.acceleration)
        guard length > 0.5 else { anchor = nil; return nil }
        let neutralUp = simd_normalize(gravity)
        let up = sample.acceleration / length
        degrees = acos(max(-1, min(1, simd_dot(neutralUp, up)))) * 180 / .pi
        guard (8...65).contains(degrees), abs(length - simd_length(gravity)) < 0.18,
              simd_length(sample.angularRate - bias) < 10 else {
            anchor = nil
            return nil
        }
        if let anchor, simd_distance(anchor.up, up) <= 0.065 {
            return sample.timestamp - anchor.timestamp >= 0.3
                ? simd_normalize(simd_cross(neutralUp, up)) : nil
        }
        anchor = (up, sample.timestamp)
        return nil
    }
}

struct PointerMotion {
    let downAxis: Vector
    private var bias: Vector
    private var gravity: Vector
    private var smoothed = SIMD2<Double>.zero
    private var stillFor = 0.0
    private var biasSum = Vector.zero
    private var biasCount = 0.0

    init(downAxis: Vector, bias: Vector, gravity: Vector) {
        self.downAxis = downAxis
        self.bias = bias
        self.gravity = gravity
    }

    /// 位移映射：手腕转过多少角度，光标就走多少像素——像推一下真鼠标，松手即停。
    /// 转得越快增益越大（鼠标加速），慢移时增益很小，所以微调也压得住。
    mutating func move(_ sample: ImuSample, elapsed: Double, sensitivity: Double) -> SIMD2<Double> {
        guard elapsed > 0, elapsed <= 0.10 else {
            smoothed = .zero
            stillFor = 0
            biasSum = .zero
            biasCount = 0
            return .zero
        }
        let raw = sample.angularRate
        let rate = raw - bias
        let rotation = -rate * (Double.pi / 180) * elapsed
        let angle = simd_length(rotation)
        if angle > 0.00001 {
            let axis = rotation / angle
            gravity = cos(angle) * gravity + sin(angle) * simd_cross(axis, gravity)
                + (1 - cos(angle)) * simd_dot(axis, gravity) * axis
        }
        let linear = sample.acceleration - gravity
        if simd_length(linear) < 0.12 {
            gravity += linear * (-expm1(-elapsed / 0.5))
        }

        let up = simd_normalize(gravity)
        let pitchAxis = downAxis - simd_dot(downAxis, up) * up
        let yaw = -simd_dot(rate, up)
        let pitch = simd_length(pitchAxis) > 0.25 ? simd_dot(rate, simd_normalize(pitchAxis)) : 0

        // 静止时持续重估零漂。只标定一次的话，温漂会变成"手不动光标也爬"。
        let slow = simd_length(rate) < 7 && simd_length(linear) < 0.10
        if slow {
            stillFor += elapsed
            biasSum += raw
            biasCount += 1
            if stillFor > 0.30, biasCount > 8 {
                bias += (biasSum / biasCount - bias) * min(0.6, elapsed / 0.25)
                biasSum = .zero
                biasCount = 0
            }
        } else {
            stillFor = 0
            biasSum = .zero
            biasCount = 0
        }

        let zone = 2.4
        let shaped = SIMD2(softZone(yaw, zone), softZone(pitch, zone))
        smoothed += (shaped - smoothed) * (-expm1(-elapsed / 0.022))
        if shaped == .zero, simd_length(smoothed) < 0.75 { smoothed = .zero }

        let magnitude = simd_length(smoothed)
        guard magnitude > 0 else { return .zero }
        let gain = 5.5 + 42 * min(1, max(0, (magnitude - 10) / 150))
        return smoothed * (elapsed * gain * sensitivity)
    }

    private func softZone(_ value: Double, _ zone: Double) -> Double {
        let magnitude = max(0, abs(value) - zone)
        return value < 0 ? -magnitude : magnitude
    }
}
