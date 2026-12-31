import Foundation
import simd

private func det(_ a: SIMD2<Double>, _ b: SIMD2<Double>) -> Double {
    a.x * b.y - a.y * b.x
}

struct ScreenMapping: Codable {
    let right: Vector
    let down: Vector
    let rays: [SIMD2<Double>]
    let leftReach: Double
    let rightReach: Double
    let topReach: Double
    let bottomReach: Double
    static let targets: [SIMD2<Double>] = [
        SIMD2(0, 0), SIMD2(1, 0), SIMD2(1, 1), SIMD2(0, 1), SIMD2(1, 0.5), SIMD2(0, 0.5)
    ]
    private static let rayOrder = [0, 1, 4, 2, 3, 5]

    init?(recorded: [Vector]) {
        guard recorded.count == 6, recorded.allSatisfy({ simd_length($0) > 0.035 }) else { return nil }
        let horizontal = recorded[4] - recorded[5]
        let vertical = recorded[2] + recorded[3] - recorded[0] - recorded[1]
        guard simd_length(horizontal) > 0.07 else { return nil }
        let horizontalAxis = simd_normalize(horizontal)
        let perpendicular = vertical - simd_dot(vertical, horizontalAxis) * horizontalAxis
        guard simd_length(perpendicular) > 0.07 else { return nil }
        let verticalAxis = simd_normalize(perpendicular)
        let projected = recorded.map { SIMD2(simd_dot($0, horizontalAxis), simd_dot($0, verticalAxis)) }
        let ordered = Self.rayOrder.map { projected[$0] }
        let top = -(projected[0].y + projected[1].y) / 2
        let bottom = (projected[2].y + projected[3].y) / 2
        guard projected[4].x > 0.025, projected[5].x < -0.025, top > 0.025, bottom > 0.025 else { return nil }
        right = horizontalAxis
        down = verticalAxis
        rays = ordered.indices.allSatisfy({ det(ordered[$0], ordered[($0 + 1) % ordered.count]) > 0.0003 })
            ? ordered : []
        leftReach = -projected[5].x
        rightReach = projected[4].x
        topReach = top
        bottomReach = bottom
    }

    func position(of rotation: Vector) -> SIMD2<Double> {
        let point = SIMD2(simd_dot(rotation, right), simd_dot(rotation, down))
        let center = SIMD2(0.5, 0.5)
        for i in rays.indices {
            let next = (i + 1) % rays.count
            let a = rays[i], b = rays[next]
            let area = det(a, b)
            let u = det(point, b) / area, v = det(a, point) / area
            if u >= -1e-9, v >= -1e-9 {
                let first = (Self.targets[Self.rayOrder[i]] - center) * u
                let second = (Self.targets[Self.rayOrder[next]] - center) * v
                let position = center + first + second
                return SIMD2(min(1, max(0, position.x)), min(1, max(0, position.y)))
            }
        }
        let x = 0.5 + 0.5 * point.x / (point.x < 0 ? leftReach : rightReach)
        let y = 0.5 + 0.5 * point.y / (point.y < 0 ? topReach : bottomReach)
        return SIMD2(min(1, max(0, x)), min(1, max(0, y)))
    }
}

struct AimTracker {
    private var orientation = simd_quatd(real: 1, imag: .zero)
    private(set) var bias: Vector
    let initialGravity: Vector
    private var stillTime = 0.0

    init(bias: Vector, initialGravity: Vector) {
        self.bias = bias
        self.initialGravity = initialGravity
    }

    mutating func push(_ sample: ImuSample, elapsed: Double, lockStill: Bool = false) {
        guard elapsed > 0, elapsed < 0.12 else { return }
        let gyro = sample.angularRate - bias
        let rate = simd_length(gyro)
        if lockStill {
            stillTime = rate < 2.6 ? stillTime + elapsed : 0
            if rate < 2.6 {
                if stillTime > 0.45 { bias += gyro * (-expm1(-elapsed / 3)) }
                return
            }
        }
        let predictedUp = orientation.inverse.act(simd_normalize(initialGravity))
        let magnitude = simd_length(sample.acceleration)
        let trust = max(0, 1 - abs(magnitude - simd_length(initialGravity)) / 0.25)
            / (1 + pow(simd_length(gyro) / 48, 2))
        let correction = magnitude > 0.5
            ? simd_cross(sample.acceleration / magnitude, predictedUp) * trust * 1.8 : .zero
        let turn = (gyro * (.pi / 180) + correction) * elapsed
        let angle = simd_length(turn)
        if angle > 1e-8 {
            orientation = simd_normalize(orientation * simd_quatd(angle: angle, axis: turn / angle))
        }
    }

    var rotation: Vector {
        let q = orientation.real < 0 ? -orientation.vector : orientation.vector
        let vector = Vector(q.x, q.y, q.z)
        let length = simd_length(vector)
        return length > 1e-8 ? vector * (2 * atan2(length, q.w) / length) : .zero
    }
}

struct AimHold {
    private var anchor: Vector?
    private var lastTime: Double?
    private(set) var progress = 0.0

    mutating func push(_ rotation: Vector, time: Double, speed: Double) -> Bool {
        let dt = lastTime.map { time - $0 } ?? 0
        lastTime = time
        guard speed < 20 else { return false }
        guard let anchor, simd_distance(anchor, rotation) < 0.095 else {
            anchor = rotation
            progress = 0
            return false
        }
        if dt > 0, dt <= 0.12 { progress = min(1, progress + dt) }
        return progress >= 1
    }
}
