import Foundation

struct HeadSample {
    var yaw: Double  // radians
    var pitch: Double
    var roll: Double
    var timestamp: TimeInterval  // sensor clock, seconds
}

// Where the head points relative to the zero point, in degrees, + meaning right and down.
struct HeadAngles: Equatable {
    var right: Double
    var down: Double
    var speed: Double  // degrees per second of the steady direction: exactly zero while it holds
}

// One Euro filter: heavy smoothing when still, little lag when moving fast.
struct OneEuroFilter {
    var minCutoff: Double
    var beta: Double
    private let derivativeCutoff = 1.0
    private var value: Double?
    private var derivative = 0.0

    init(minCutoff: Double, beta: Double) {
        self.minCutoff = minCutoff
        self.beta = beta
    }

    private func alpha(_ cutoff: Double, _ dt: Double) -> Double {
        let tau = 1 / (2 * .pi * cutoff)
        return 1 / (1 + tau / dt)
    }

    mutating func filter(_ input: Double, dt: Double) -> Double {
        guard let previous = value else {
            value = input
            return input
        }
        let rawDerivative = (input - previous) / dt
        derivative += alpha(derivativeCutoff, dt) * (rawDerivative - derivative)
        let cutoff = minCutoff + beta * abs(derivative)
        let next = previous + alpha(cutoff, dt) * (input - previous)
        value = next
        return next
    }

    mutating func reset() {
        value = nil
        derivative = 0
    }
}

// Turns attitude samples into a steady head direction. It's always in one of two states:
//  - Holding: the head is at rest. The output doesn't change at all until the head leaves a deadband sized
//    by the guided test to this person's sway. That is what removes jitter.
//  - Tracking: the head is going somewhere. The output follows it directly, with no deadband to trail behind,
//    so there's no lag while moving and nothing to catch up on after stopping.
// Yaw drift, since AirPods have no compass: gyro bias is learned while the head rests, and anything left is
// corrected only while the head moves, where a small shift can't be seen. A cursor at rest never creeps.
final class HeadTrackingEngine {
    static let maxGap = 0.25  // longer than this between samples: the filter restarts instead of smearing
    static let staleAfter = 1.0

    // Still means staying near a one-second average. Speed can't tell: tremor alone reaches 2 deg/s.
    private static let stillTimeConstant = 1.0
    private static let stillRange = 0.5
    // Real gyro bias barely changes. Over 14 minutes on Jack the learned value changed sign 36 times around a
    // mean of -0.02 deg/s: it was learning small head movements, then sliding the direction by them.
    private static let stillBeforeLearning = 5.0
    private static let biasTimeConstant = 30.0
    private static let maxBias = 0.05
    private static let zeroWindow = 0.5  // straight ahead is an average: one sample would catch a sway

    // Stopped means no net travel over this window, not low speed: tremor comes back to where it was, while
    // a slow deliberate turn keeps adding up. Half a second spans a full cycle of the usual 2 Hz tremor.
    private static let stopWindow = 0.5
    private static let stopTravel = 0.35  // in deadbands, between the first and last third of the window
    private static let refineAfter = 1.0  // once more, when the head has truly stopped arriving
    private static let blendTimeConstant = 0.12  // leaving a hold eases in, so it can't jump

    // The long-term average direction is only evidence of where the screen is if it's built slowly and from
    // looks inside the screen. Reading off to one side for a while must not move the centre.
    private static let meanTimeConstant = 600.0
    private static let meanRange = 8.0
    private static let recenterMinSpeed = 5.0
    private static let recenterShare = 0.01  // of the motion: too little to notice
    private static let recenterMinError = 1.0

    private var yawFilter = OneEuroFilter(minCutoff: 1.8, beta: 0.08)
    private var pitchFilter = OneEuroFilter(minCutoff: 1.8, beta: 0.08)
    private var yawDeadband = 0.35
    private var pitchDeadband = 0.35
    private var lastRawYaw: Double?
    private var unwrappedYaw = 0.0  // degrees
    private var driftTotal = 0.0
    private var bias = 0.0
    private var lastTimestamp: TimeInterval?
    private var lastFilteredYaw: Double?
    private var lastFilteredPitch = 0.0
    private var stillFor = 0.0
    private var slowYaw = 0.0
    private var slowPitch = 0.0
    private var zeroYaw = 0.0
    private var zeroPitch = 0.0
    private var zeroTimeLeft = HeadTrackingEngine.zeroWindow
    private var zeroSumYaw = 0.0
    private var zeroSumPitch = 0.0
    private var zeroCount = 0.0
    private var fixedZeroPitch: Double?
    private var longMean = 0.0
    private var currentRoll = 0.0

    private var holding = true
    private var outputYaw = 0.0
    private var outputPitch = 0.0
    private var heldFor = 0.0
    private var refined = true
    private var refineSumYaw = 0.0
    private var refineSumPitch = 0.0
    private var refineCount = 0.0
    private var blendYaw = 0.0
    private var blendPitch = 0.0
    private var recent: [(t: Double, yaw: Double, pitch: Double)] = []
    private var clock = 0.0
    private var outputSpeed = 0.0

    var onZero: ((Double) -> Void)?  // once, with the pitch taken as straight ahead
    private(set) var lastSampleAt = Date.distantPast
    private(set) var lastSpeed = 0.0

    var isHolding: Bool { holding }

    func setSmoothing(_ amount: Double) {
        // 0 = snappy, 1 = heavy.
        let cutoff = 3.0 - 2.4 * min(max(amount, 0), 1)
        yawFilter.minCutoff = cutoff
        pitchFilter.minCutoff = cutoff
    }

    // Separate per axis: people sway more up and down, and that axis also moves the cursor less per degree.
    func setDeadband(yaw: Double, pitch: Double) {
        yawDeadband = max(yaw, 0.01)
        pitchDeadband = max(pitch, 0.01)
    }

    func isStale(now: Date) -> Bool {
        now.timeIntervalSince(lastSampleAt) > Self.staleAfter
    }

    // Angles from the zero point, for the calibration screen.
    var relativeDegrees: (yaw: Double, pitch: Double, roll: Double) {
        (zeroYaw - outputYaw, zeroPitch - outputPitch, currentRoll)
    }

    var driftEstimate: (bias: Double, meanOffset: Double) { (bias, longMean) }

    // Where the head points over the next moment becomes straight ahead. Pitch is measured against gravity, so
    // a known value can stand in: then looking down at the keyboard to press the hotkey doesn't set the centre.
    func setZero(pitch: Double? = nil) {
        fixedZeroPitch = pitch
        zeroTimeLeft = Self.zeroWindow
        zeroSumYaw = 0
        zeroSumPitch = 0
        zeroCount = 0
    }

    // Data stopped for a while. The direction carries on from the same zero point: only the filters restart.
    func restartFilters() {
        yawFilter.reset()
        pitchFilter.reset()
        lastFilteredYaw = nil
        lastTimestamp = nil
        stillFor = 0
        recent = []
    }

    func update(_ sample: HeadSample, receivedAt: Date = Date()) -> HeadAngles? {
        lastSampleAt = receivedAt
        currentRoll = sample.roll * 180 / .pi

        // Yaw jumps by a full turn when it crosses +/-180.
        if let previous = lastRawYaw {
            var delta = (sample.yaw - previous) * 180 / .pi
            if delta > 180 { delta -= 360 }
            if delta < -180 { delta += 360 }
            unwrappedYaw += delta
        }
        lastRawYaw = sample.yaw

        defer { lastTimestamp = sample.timestamp }
        guard let last = lastTimestamp else { return nil }
        var dt = sample.timestamp - last
        guard dt > 0 else { return nil }
        if dt > Self.maxGap {
            yawFilter.reset()
            pitchFilter.reset()
            lastFilteredYaw = nil
            recent = []
            stillFor = 0
            dt = 0.02
        }

        driftTotal += bias * dt
        let filteredYaw = yawFilter.filter(unwrappedYaw - driftTotal, dt: dt)
        let filteredPitch = pitchFilter.filter(sample.pitch * 180 / .pi, dt: dt)

        var yawRate = 0.0
        var pitchRate = 0.0
        if let previous = lastFilteredYaw {
            yawRate = (filteredYaw - previous) / dt
            pitchRate = (filteredPitch - lastFilteredPitch) / dt
        }
        let firstAfterRestart = lastFilteredYaw == nil
        lastFilteredYaw = filteredYaw
        lastFilteredPitch = filteredPitch
        lastSpeed = hypot(yawRate, pitchRate)

        learnBias(yaw: filteredYaw, pitch: filteredPitch, yawRate: yawRate, restarted: firstAfterRestart, dt: dt)

        if zeroTimeLeft > 0 {
            collectZero(yaw: filteredYaw, pitch: filteredPitch, dt: dt)
            outputSpeed = 0
            return HeadAngles(right: 0, down: 0, speed: 0)
        }

        let yawBefore = outputYaw
        let pitchBefore = outputPitch
        advance(yaw: filteredYaw, pitch: filteredPitch, dt: dt)
        recenterWhileMoving(moved: abs(outputYaw - yawBefore), dt: dt)

        let moved = hypot(outputYaw - yawBefore, outputPitch - pitchBefore)
        outputSpeed = moved == 0 ? 0 : outputSpeed + 0.3 * (moved / dt - outputSpeed)
        return HeadAngles(right: zeroYaw - outputYaw, down: zeroPitch - outputPitch, speed: outputSpeed)
    }

    private func collectZero(yaw: Double, pitch: Double, dt: Double) {
        zeroSumYaw += yaw
        zeroSumPitch += pitch
        zeroCount += 1
        zeroTimeLeft -= dt
        guard zeroTimeLeft <= 0 else { return }
        zeroYaw = zeroSumYaw / zeroCount
        zeroPitch = fixedZeroPitch ?? zeroSumPitch / zeroCount
        onZero?(zeroPitch)
        onZero = nil
        outputYaw = zeroYaw
        outputPitch = zeroPitch
        longMean = 0
        holding = true
        refined = true
        recent = []
        blendYaw = 0
        blendPitch = 0
    }

    private func learnBias(yaw: Double, pitch: Double, yawRate: Double, restarted: Bool, dt: Double) {
        if restarted {
            slowYaw = yaw
            slowPitch = pitch
            stillFor = 0
            return
        }
        let k = min(dt / Self.stillTimeConstant, 1)
        slowYaw += k * (yaw - slowYaw)
        slowPitch += k * (pitch - slowPitch)
        stillFor = hypot(yaw - slowYaw, pitch - slowPitch) < Self.stillRange ? stillFor + dt : 0
        guard stillFor > Self.stillBeforeLearning else { return }
        // The rate here is already corrected, so this is an integrator on what's left over.
        bias = min(max(bias + yawRate * dt / Self.biasTimeConstant, -Self.maxBias), Self.maxBias)
    }

    private func advance(yaw: Double, pitch: Double, dt: Double) {
        clock += dt
        recent.append((clock, yaw, pitch))
        recent.removeAll { clock - $0.t > Self.stopWindow }
        holding ? hold(yaw: yaw, pitch: pitch, dt: dt) : track(yaw: yaw, pitch: pitch, dt: dt)
    }

    private func hold(yaw: Double, pitch: Double, dt: Double) {
        let distance = hypot((yaw - outputYaw) / yawDeadband, (pitch - outputPitch) / pitchDeadband)
        if distance > 1 {
            holding = false
            blendYaw = outputYaw - yaw
            blendPitch = outputPitch - pitch
            return
        }
        heldFor += dt
        guard !refined else { return }
        refineSumYaw += yaw
        refineSumPitch += pitch
        refineCount += 1
        if heldFor >= Self.refineAfter {
            outputYaw = refineSumYaw / refineCount
            outputPitch = refineSumPitch / refineCount
            refined = true
        }
    }

    private func track(yaw: Double, pitch: Double, dt: Double) {
        let fade = exp(-dt / Self.blendTimeConstant)
        blendYaw *= fade
        blendPitch *= fade
        outputYaw = yaw + blendYaw
        outputPitch = pitch + blendPitch

        guard let first = recent.first, clock - first.t >= Self.stopWindow - dt * 1.5, recent.count >= 6 else { return }
        let third = recent.count / 3
        func mean(_ slice: ArraySlice<(t: Double, yaw: Double, pitch: Double)>) -> (yaw: Double, pitch: Double) {
            let count = Double(slice.count)
            return (slice.map(\.yaw).reduce(0, +) / count, slice.map(\.pitch).reduce(0, +) / count)
        }
        let start = mean(recent.prefix(third)), end = mean(recent.suffix(third))
        let travel = hypot((end.yaw - start.yaw) / yawDeadband, (end.pitch - start.pitch) / pitchDeadband)
        guard travel < Self.stopTravel else { return }
        let all = mean(recent[...])
        holding = true
        outputYaw = all.yaw
        outputPitch = all.pitch
        heldFor = 0
        refined = false
        refineSumYaw = 0
        refineSumPitch = 0
        refineCount = 0
    }

    private func recenterWhileMoving(moved: Double, dt: Double) {
        let offset = outputYaw - zeroYaw
        if abs(offset) < Self.meanRange {
            longMean += (offset - longMean) * dt / Self.meanTimeConstant
        }
        guard lastSpeed > Self.recenterMinSpeed, abs(longMean) > Self.recenterMinError, moved > 0 else { return }
        let step = min(moved * Self.recenterShare, abs(longMean)) * (longMean > 0 ? 1 : -1)
        zeroYaw += step
        longMean -= step
    }
}
