import SwiftUI

enum RopeEase {
    static func cubicOut(_ seconds: Double) -> Animation {
        .timingCurve(0.215, 0.61, 0.355, 1, duration: seconds)
    }

    static func cubicInOut(_ seconds: Double) -> Animation {
        .timingCurve(0.645, 0.045, 0.355, 1, duration: seconds)
    }

    static func quadOut(_ seconds: Double) -> Animation {
        .timingCurve(0.25, 0.46, 0.45, 0.94, duration: seconds)
    }

    static func quadIn(_ seconds: Double) -> Animation {
        .timingCurve(0.55, 0.085, 0.68, 0.53, duration: seconds)
    }
}

struct DeckledPaper: Shape {
    let seed: UInt64
    var tornTop = false
    var strip = false
    var tear: CGFloat = 0

    var animatableData: CGFloat {
        get { tear }
        set { tear = newValue }
    }

    func path(in rect: CGRect) -> Path {
        guard rect.width > 0, rect.height > 0 else { return Path() }
        let width = rect.width
        let height = rect.height
        let steps = max(2, Int(width / 3))
        let vertical = max(2, Int(height / 3))
        var path = Path()
        func add(_ x: CGFloat, _ y: CGFloat, first: Bool = false) {
            let point = CGPoint(x: rect.minX + x, y: rect.minY + y)
            if first { path.move(to: point) } else { path.addLine(to: point) }
        }
        func surface(_ i: Int, edge: Int) -> CGFloat { 0.4 + noise(i, edge) * 1.65 }
        func tearLine(_ i: Int, _ x: CGFloat) -> CGFloat {
            25 + noise(i, 4) * 6 + (1 - x / width) * 8
        }
        func paperTop(_ i: Int, _ x: CGFloat) -> CGFloat {
            let front = width * tear
            let amount = max(0, min(1, (front - x + 6) / 12)) * min(1, tear * 12)
            return surface(i, edge: 0) + (tearLine(i, x) - surface(i, edge: 0)) * amount
        }

        for i in 0...steps {
            let x = CGFloat(i) * width / CGFloat(steps)
            let offset = tornTop ? paperTop(i, x) : surface(i, edge: 0)
            add(x, offset, first: i == 0)
        }
        if !strip {
            for i in 1..<vertical {
                let y = CGFloat(i) * height / CGFloat(vertical)
                add(width - surface(i, edge: 1), y)
            }
        }
        let stripEdge = Int((CGFloat(steps) * tear).rounded(.up))
        for i in stride(from: steps, through: 0, by: -1) {
            let x = CGFloat(i) * width / CGFloat(steps)
            if strip {
                if i > stripEdge { add(x, surface(i, edge: 0)); continue }
                add(x, paperTop(i, x))
            } else { add(x, height - surface(i, edge: 2)) }
        }
        if !strip {
            for i in 1..<vertical {
                let y = height - CGFloat(i) * height / CGFloat(vertical)
                if !tornTop || y > paperTop(0, 0) { add(surface(i, edge: 3), y) }
            }
        }
        path.closeSubpath()
        return path
    }

    private func noise(_ index: Int, _ edge: Int) -> CGFloat {
        var bits = seed &+ UInt64(index + edge * 131) &* 0x9E3779B97F4A7C15
        bits ^= bits >> 30
        bits = bits &* 0xBF58476D1CE4E5B9
        bits ^= bits >> 27
        return CGFloat((bits >> 19) & 255) / 255
    }
}

extension Note {
    var paperSeed: UInt64 {
        withUnsafeBytes(of: id.uuid) { $0.prefix(8).reduce(0) { ($0 << 8) | UInt64($1) } }
    }

    var tiltDegrees: Double {
        let normalized = Double((paperSeed >> 17) & 0x7FFF) / Double(0x7FFF)
        return -1.35 + normalized * 2.7
    }
}
