import Foundation

// One dot of the guided test: where it is on screen and where the head pointed to look at it.
struct CalibrationPoint: Codable, Equatable {
    var u: Double  // -1 left edge dot, 0 centre, 1 right edge dot
    var v: Double  // -1 top edge dot, 0 centre, 1 bottom edge dot
    var right: Double  // degrees from the centre
    var down: Double
}

// What one person's head actually does, measured by the guided test: a smooth two-dimensional fit from head
// direction to screen. Heads don't turn along neat axes (looking up shifted the test user's yaw by over 2 degrees), so
// each axis of the screen depends on both angles.
struct HeadCalibration: Codable, Equatable {
    static let currentVersion = 4  // older results were overfitted and had no centre pitch: measure again

    var version: Int? = HeadCalibration.currentVersion
    var points: [CalibrationPoint]
    var coefU: [Double]
    var coefV: [Double]
    var yawSway: Double  // typical peak to peak within a second at rest
    var pitchSway: Double
    var returnError: Double  // how far from the first centre the head came back to
    var residual: Double  // how far, in degrees, the fit misses the dots on average
    // Gravity-referenced, so it holds while the AirPods stay in: within 0.3 deg over three tests, then 15.6 deg
    // off after they were put back in. Cleared when they disconnect.
    var centerPitch: Double?

    private static let unmeasuredTurn = 15.0
    private static let reachBeyond = 1.4  // quadratic terms mustn't fold over past what was measured
    // The four turns explain most of it and are hard to get wrong. The rest (looking up also turns the head, and
    // so on) is a correction, and eight dots can't pin five terms: unpenalised it passed through one test's noise.
    // Leaving a dot out missed it by 305 pt on the test user's noisier test, against 185 with this.
    // The linear terms get less of the penalty: all three of the test user's tests show the same shear, looking up turning
    // the head right by 4 to 8 degrees relative to looking down.
    private static let correctionRidge = [0.5, 0.5, 2.0, 2.0, 2.0]

    static func make(points: [CalibrationPoint], yawSway: Double, pitchSway: Double, returnError: Double, centerPitch: Double? = nil) -> HeadCalibration {
        var calibration = HeadCalibration(points: points, coefU: [], coefV: [], yawSway: yawSway, pitchSway: pitchSway,
                                          returnError: returnError, residual: 0, centerPitch: centerPitch)
        calibration.coefU = calibration.solve(target: { $0.u }, base: { $0.a })
        calibration.coefV = calibration.solve(target: { $0.v }, base: { $0.b })
        if !calibration.isMonotonic {
            calibration.coefU = []
            calibration.coefV = []
        }
        calibration.residual = calibration.meanMiss()
        return calibration
    }

    // The dots are the measurement and the fit is derived: a better fit applies without measuring again.
    var refitted: HeadCalibration {
        HeadCalibration.make(points: points, yawSway: yawSway, pitchSway: pitchSway, returnError: returnError, centerPitch: centerPitch)
    }

    // Each side on its own scale: 1 is as far as that side's edge dots took the head.
    private func unit(_ right: Double, _ down: Double) -> (a: Double, b: Double) {
        let across = right > 0 ? self.right : left, along = down > 0 ? self.down : up
        return (right / (across > 0 ? across : Self.unmeasuredTurn), down / (along > 0 ? along : Self.unmeasuredTurn))
    }

    private static func terms(_ a: Double, _ b: Double) -> [Double] {
        [a, b, a * a, a * b, b * b]
    }

    private static func correction(_ coef: [Double], _ a: Double, _ b: Double) -> Double {
        zip(coef, terms(a, b)).reduce(0) { $0 + $1.0 * $1.1 }
    }

    // Least squares with no constant term: straight ahead is the centre, exactly and by construction.
    private func solve(target: (CalibrationPoint) -> Double, base: ((a: Double, b: Double)) -> Double) -> [Double] {
        let count = 5
        var matrix = [[Double]](repeating: [Double](repeating: 0, count: count + 1), count: count)
        for point in points {
            let position = unit(point.right, point.down)
            let row = Self.terms(position.a, position.b)
            for i in 0..<count {
                for j in 0..<count { matrix[i][j] += row[i] * row[j] }
                matrix[i][count] += row[i] * (target(point) - base(position))
            }
        }
        for i in 0..<count { matrix[i][i] += Self.correctionRidge[i] }
        for pivot in 0..<count {
            let best = (pivot..<count).max { abs(matrix[$0][pivot]) < abs(matrix[$1][pivot]) }!
            matrix.swapAt(pivot, best)
            guard abs(matrix[pivot][pivot]) > 1e-12 else { continue }
            for row in 0..<count where row != pivot {
                let factor = matrix[row][pivot] / matrix[pivot][pivot]
                for column in pivot...count { matrix[row][column] -= factor * matrix[pivot][column] }
            }
        }
        return (0..<count).map { abs(matrix[$0][$0]) > 1e-12 ? matrix[$0][count] / matrix[$0][$0] : 0 }
    }

    // Further right must always mean further right on screen, everywhere that was measured.
    private var isMonotonic: Bool {
        let maxRight = points.map { abs($0.right) }.max() ?? 0, maxDown = points.map { abs($0.down) }.max() ?? 0
        for i in -10...10 {
            for j in -10...10 {
                let a = Double(i) / 10 * maxRight, b = Double(j) / 10 * maxDown
                let dU = screenPosition(right: a + 0.1, down: b).u - screenPosition(right: a - 0.1, down: b).u
                let dV = screenPosition(right: a, down: b + 0.1).v - screenPosition(right: a, down: b - 0.1).v
                if dU <= 0 || dV <= 0 { return false }
            }
        }
        return true
    }

    func screenPosition(right: Double, down: Double) -> (u: Double, v: Double) {
        let maxRight = (points.map { abs($0.right) }.max() ?? 20) * Self.reachBeyond
        let maxDown = (points.map { abs($0.down) }.max() ?? 20) * Self.reachBeyond
        let position = unit(min(max(right, -maxRight), maxRight), min(max(down, -maxDown), maxDown))
        return (position.a + Self.correction(coefU, position.a, position.b), position.b + Self.correction(coefV, position.a, position.b))
    }

    private func meanMiss() -> Double {
        guard !points.isEmpty else { return 0 }
        // Screen units to degrees, using the average turn it takes to reach an edge dot.
        let perUnit = (left + right + up + down) / 4
        let total = points.reduce(0.0) { sum, point in
            let got = screenPosition(right: point.right, down: point.down)
            return sum + hypot(got.u - point.u, got.v - point.v)
        }
        return total / Double(points.count) * perUnit
    }

    private func meanTurn(_ include: (CalibrationPoint) -> Bool, _ value: (CalibrationPoint) -> Double) -> Double {
        let chosen = points.filter(include)
        return chosen.isEmpty ? 0 : chosen.map { abs(value($0)) }.reduce(0, +) / Double(chosen.count)
    }

    var right: Double { meanTurn({ $0.u > 0 }, \.right) }
    var left: Double { meanTurn({ $0.u < 0 }, \.right) }
    var up: Double { meanTurn({ $0.v < 0 }, \.down) }
    var down: Double { meanTurn({ $0.v > 0 }, \.down) }

    var yawDeadband: Double { Self.deadband(sway: yawSway) }
    var pitchDeadband: Double { Self.deadband(sway: pitchSway) }

    private static func deadband(sway: Double) -> Double {
        // The test's sway is a best effort: One tester measured 0.28 and then held only 7% of the time in real use.
        min(max(sway, 0.5), 0.7)  // past 0.7 deg small corrections stop registering at all
    }
}

// The guided test: look at each dot and hold. Works on raw angles, since the point is to measure them.
final class CalibrationSession {
    // Clockwise from the top left, so the head never has to cross the whole screen.
    enum Step: Int, CaseIterable {
        case center, topLeft, top, topRight, right, bottomRight, bottom, bottomLeft, left, check

        var direction: (u: Double, v: Double) {
            switch self {
            case .center, .check: return (0, 0)
            case .topLeft: return (-1, -1)
            case .top: return (0, -1)
            case .topRight: return (1, -1)
            case .right: return (1, 0)
            case .bottomRight: return (1, 1)
            case .bottom: return (0, 1)
            case .bottomLeft: return (-1, 1)
            case .left: return (-1, 0)
            }
        }

        var instruction: String {
            switch self {
            case .center: return "自然地看着屏幕中央的点，保持不动"
            case .check: return "回到屏幕中央的点，保持不动"
            default: return "自然地转头看这个点，保持住"
            }
        }

        // Where its dot sits, as a fraction of the screen.
        var dot: (x: Double, y: Double) {
            (0.5 + direction.u * CursorMappingEngine.edgeFraction / 2, 0.5 + direction.v * CursorMappingEngine.edgeFraction / 2)
        }
    }

    enum Outcome: Equatable {
        case running
        case finished(HeadCalibration)
        case failed(String)
    }

    static let minTurn = 3.0  // less than this is the eyes doing the work: nothing to map
    private static let minMove = 2.0  // from the last dot: still resting there doesn't count as this one
    private static let holdWindow = 0.6
    private static let holdRange = 1.2
    private static let breakRange = 2.5
    private static let restSeconds = 4.0
    private static let dotSeconds = 1.0
    private static let timeout = 30.0  // a stuck step gets a hint on screen long before this
    private static let hintAfter = 6.0
    private static let nearCenter = 8.0
    private static let readingSeconds = 1.5  // the head dips to read the instruction: don't measure that
    private static let arrivingSeconds = 0.4  // the dot is still gliding into place
    private static let maxGap = 0.15  // AirPods sometimes fall from 50 to 5 samples a second for 10 to 15 s
    private static let settledShare = 0.6  // heads overshoot a dot and relax back: only the end counts
    private static let doubtfulMiss = 4.0  // degrees off the line between a dot's two neighbouring corners
    private static let maxRetakes = 2

    private(set) var step = Step.center
    private(set) var progress = 0.0
    private(set) var outcome = Outcome.running
    private(set) var rows = ["time,step,yaw,pitch"]
    private(set) var hint: String?

    private var lastRawYaw: Double?
    private var yaw = 0.0
    private var stepStart: TimeInterval?
    private var window: [(t: TimeInterval, yaw: Double, pitch: Double)] = []
    private var collected: [(t: TimeInterval, yaw: Double, pitch: Double)] = []
    private var centerYaw = 0.0
    private var centerPitch = 0.0
    private var yawSway = 0.0
    private var pitchSway = 0.0
    private var resting: [Step: (yaw: Double, pitch: Double)] = [:]
    private var lastFinished: Step?
    private var lastTime: TimeInterval?
    private var lastGap: TimeInterval?
    private var retakes: [Step] = []
    private var retaking = false
    private var dotsChecked = false

    // Angles in radians, as they come from the sensor.
    func feed(yaw rawYaw: Double, pitch rawPitch: Double, time: TimeInterval) {
        guard outcome == .running else { return }
        let pitch = rawPitch * 180 / .pi
        let degrees = rawYaw * 180 / .pi
        if let last = lastRawYaw {
            var delta = degrees - last
            if delta > 180 { delta -= 360 }
            if delta < -180 { delta += 360 }
            yaw += delta
        } else {
            yaw = degrees
        }
        lastRawYaw = degrees
        rows.append("\(time),\(step),\(yaw),\(pitch)")

        // A hold can't be judged across a hole in the data: the head may have gone anywhere and come back.
        if let previous = lastTime, time - previous > Self.maxGap {
            lastGap = time
            window = []
            collected = []
            progress = 0
        }
        lastTime = time
        let streamBroken = lastGap.map { time - $0 < 1 } ?? false

        let start = stepStart ?? time
        stepStart = start
        if time - start > Self.timeout {
            fail(streamBroken: streamBroken)
            return
        }

        if streamBroken {
            hint = "AirPods 数据断断续续，稍等一下"
        } else if collected.isEmpty, time - start > Self.hintAfter {
            hint = stuckHint
        } else {
            hint = retaking ? "这个点刚才没测准，再看一次" : nil
        }

        window.append((time, yaw, pitch))
        window.removeAll { time - $0.t > Self.holdWindow }
        let spanned = (window.last?.t ?? 0) - (window.first?.t ?? 0) >= Self.holdWindow - 0.1
        let range = Self.range(window)
        let aimed = isAimed(yaw: yaw, pitch: pitch)

        if collected.isEmpty {
            progress = 0
            guard spanned, aimed, range < Self.holdRange, time - start >= waitBeforeMeasuring else { return }
            collected = window
            return
        }
        guard aimed, range < Self.breakRange else {
            collected = []
            progress = 0
            return
        }
        collected.append((time, yaw, pitch))
        let duration = step == .center ? Self.restSeconds : Self.dotSeconds
        let held = time - collected[0].t
        progress = min(held / duration, 1)
        if held >= duration { finishStep() }
    }

    private static func range(_ samples: [(t: TimeInterval, yaw: Double, pitch: Double)]) -> Double {
        guard let first = samples.first else { return 0 }
        var low = (first.yaw, first.pitch), high = low
        for sample in samples {
            low = (min(low.0, sample.yaw), min(low.1, sample.pitch))
            high = (max(high.0, sample.yaw), max(high.1, sample.pitch))
        }
        return hypot(high.0 - low.0, high.1 - low.1)
    }

    // Typical wobble: the median peak to peak over each second, with that second's slow lean taken out. A person
    // settling into a pose, or one glance away, counts for little. the test user's three tests read 0.45 to 0.96 deg with
    // the lean left in, and a steadier 0.39 to 0.63 without.
    static func sway(_ values: [Double], perSecond: Int = 50) -> Double {
        guard values.count >= perSecond, perSecond >= 10 else { return 0 }
        var ranges: [Double] = []
        var start = 0
        while start + perSecond <= values.count {
            let slice = Array(values[start..<(start + perSecond)])
            let ends = perSecond / 10
            let slope = (slice.suffix(ends).reduce(0, +) - slice.prefix(ends).reduce(0, +)) / Double(ends) / Double(perSecond - ends)
            let level = slice.enumerated().map { $0.element - slope * Double($0.offset) }
            ranges.append(level.max()! - level.min()!)
            start += perSecond / 2
        }
        ranges.sort()
        return ranges[ranges.count / 2]
    }

    private var waitBeforeMeasuring: Double {
        step == .center || step == .check ? Self.readingSeconds : Self.arrivingSeconds
    }

    // Turning left raises yaw; looking up raises pitch.
    private func isAimed(yaw: Double, pitch: Double) -> Bool {
        let right = centerYaw - yaw, down = centerPitch - pitch
        switch step {
        case .center: return true
        case .check: return hypot(right, down) < Self.nearCenter
        default:
            let wanted = step.direction
            let along = (right * wanted.u + down * wanted.v) / hypot(wanted.u, wanted.v)
            guard along > Self.minTurn else { return false }
            // Being asked for the same dot again, staying put is fine.
            guard let previous = lastFinished, previous != step, let last = resting[previous] else { return true }
            return hypot(yaw - last.yaw, pitch - last.pitch) > Self.minMove
        }
    }

    private var stuckHint: String {
        switch step {
        case .center: return "头还在动，尽量保持不动"
        case .check: return "回到一开始看中央时的姿势，保持不动"
        default: return "再多转一点头，不要只转眼睛"
        }
    }

    private func finishStep() {
        let settled = step == .center ? collected[...] : collected.suffix(max(Int(Double(collected.count) * Self.settledShare), 1))
        let count = Double(settled.count)
        let meanYaw = settled.map(\.yaw).reduce(0, +) / count
        let meanPitch = settled.map(\.pitch).reduce(0, +) / count
        resting[step] = (meanYaw, meanPitch)
        lastFinished = step
        if step == .center {
            centerYaw = meanYaw
            centerPitch = meanPitch
            yawSway = Self.sway(collected.map(\.yaw))
            pitchSway = Self.sway(collected.map(\.pitch))
        }
        if step == .check {
            // The centre is where the head rests at both ends of the test, so one odd moment counts for less.
            let middleYaw = (centerYaw + meanYaw) / 2, middlePitch = (centerPitch + meanPitch) / 2
            let points = Step.allCases.compactMap { dot -> CalibrationPoint? in
                guard dot != .center, dot != .check, let rest = resting[dot] else { return nil }
                return CalibrationPoint(u: dot.direction.u, v: dot.direction.v, right: middleYaw - rest.yaw, down: middlePitch - rest.pitch)
            }
            outcome = .finished(HeadCalibration.make(points: points, yawSway: yawSway, pitchSway: pitchSway,
                                                     returnError: hypot(meanYaw - centerYaw, meanPitch - centerPitch),
                                                     centerPitch: middlePitch))
            return
        }
        guard let next = nextStep() else { return }
        step = next
        collected = []
        window = []
        progress = 0
        stepStart = nil
        hint = nil
    }

    private func nextStep() -> Step? {
        if step == .left, !dotsChecked {
            dotsChecked = true
            retakes = doubtfulDots()
        }
        if !retakes.isEmpty {
            retaking = true
            return retakes.removeFirst()
        }
        if retaking {
            retaking = false
            return .check
        }
        return Step(rawValue: step.rawValue + 1)
    }

    // An edge dot lies between its two corners, so the head should too, across the axis it isn't turning on.
    // Well off that line means it stopped somewhere else for a moment: the test user's bottom dot read 5 deg to the side.
    private func doubtfulDots() -> [Step] {
        let edges: [(dot: Step, a: Step, b: Step, onYaw: Bool)] = [
            (.top, .topLeft, .topRight, true),
            (.bottom, .bottomLeft, .bottomRight, true),
            (.left, .topLeft, .bottomLeft, false),
            (.right, .topRight, .bottomRight, false),
        ]
        let misses = edges.compactMap { edge -> (step: Step, miss: Double)? in
            guard let rest = resting[edge.dot], let a = resting[edge.a], let b = resting[edge.b] else { return nil }
            let middle = edge.onYaw ? (a.yaw + b.yaw) / 2 : (a.pitch + b.pitch) / 2
            return (edge.dot, abs((edge.onYaw ? rest.yaw : rest.pitch) - middle))
        }
        return misses.filter { $0.miss > Self.doubtfulMiss }.sorted { $0.miss > $1.miss }.prefix(Self.maxRetakes).map(\.step)
    }

    private func fail(streamBroken: Bool) {
        if streamBroken {
            outcome = .failed("AirPods 数据一直断断续续，校准已取消，再试一次就好")
            return
        }
        switch step {
        case .center, .check:
            outcome = .failed("头一直没停稳，校准已取消，再试一次就好")
        default:
            outcome = .failed("这个点头转得太少（不到 \(Int(Self.minTurn))°），校准已取消。要转头，不要只转眼睛")
        }
    }
}

// The test only advances on samples, so with none arriving its own timeouts never fire and it would sit there
// forever. This runs on the clock instead: it restarts the stream, then gives up and says why.
struct SampleWatchdog {
    enum Action: Equatable {
        case none, restart, giveUp
    }

    static let silentAfter = 1.5
    static let restartEvery = 3.0
    static let giveUpAfter = 15.0

    private var lastSample: Date
    private var lastRestart: Date

    init(now: Date) {
        lastSample = now
        lastRestart = now
    }

    mutating func noteSample(now: Date) {
        lastSample = now
    }

    func isSilent(now: Date) -> Bool {
        now.timeIntervalSince(lastSample) > Self.silentAfter
    }

    mutating func check(now: Date) -> Action {
        if now.timeIntervalSince(lastSample) > Self.giveUpAfter { return .giveUp }
        if isSilent(now: now), now.timeIntervalSince(lastRestart) >= Self.restartEvery {
            lastRestart = now
            return .restart
        }
        return .none
    }
}
