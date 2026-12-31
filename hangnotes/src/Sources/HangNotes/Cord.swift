import AppKit
import SwiftUI

enum CordMaterial: String, CaseIterable, Codable, Identifiable {
    case white, silk, hemp, linen, carbon, copper, ink, gradient

    var id: Self { self }

    var title: String {
        switch self {
        case .white: localized("macOS 白线", "macOS White")
        case .silk: localized("象牙丝线", "Ivory Silk")
        case .hemp: localized("麻绳", "Hemp")
        case .linen: localized("细亚麻", "Fine Linen")
        case .carbon: localized("碳纤维", "Carbon Fiber")
        case .copper: localized("旧铜线", "Aged Copper")
        case .ink: localized("墨线", "Ink")
        case .gradient: localized("渐变线", "Gradient")
        }
    }

    var base: UInt32 {
        switch self {
        case .white: 0xEDEEEB
        case .silk: 0xD8D3C8
        case .hemp: 0x9A8772
        case .linen: 0xB2A48F
        case .carbon: 0x3D403F
        case .copper: 0x9B8068
        case .ink: 0x4D4F4C
        case .gradient: 0x9DAEA6
        }
    }

    var thickness: CGFloat {
        switch self {
        case .white: 1.15
        case .silk: 1.35
        case .hemp: 2.75
        case .linen: 2.25
        case .carbon: 2.15
        case .copper: 1.65
        case .ink: 1.45
        case .gradient: 1.75
        }
    }
}

struct CordStyle: Codable, Equatable {
    static let liftRange = 0.0...28.0
    static let positionRange = 0.0...160.0
    static let defaultPosition = 48.0

    var material = CordMaterial.white
    var color: UInt32?
    var gradientEnd: UInt32?
    var lift: Double? = CordStyle.liftRange.upperBound
    var position: Double?

    var primary: Color {
        material == .white ? Color(rgb: color ?? material.base) : Color(rgb: material.base)
    }
    var secondary: Color { Color(rgb: 0xB4B4BC) }
    var rise: CGFloat { min(Self.liftRange.upperBound, max(Self.liftRange.lowerBound, lift ?? 0)) }
    var verticalOffset: CGFloat {
        min(
            Self.positionRange.upperBound,
            max(Self.positionRange.lowerBound, position ?? Self.defaultPosition)
        )
    }

    static func lineTop(lift: CGFloat, preview: Bool) -> CGFloat {
        let proximity = min(1, max(0, lift / 28))
        return preview ? 13 : 0.25 + (1 - proximity) * 2
    }

    static func lineSag(lift: CGFloat, preview: Bool) -> CGFloat {
        let proximity = min(1, max(0, lift / 28))
        return preview ? 12 : 8 + (1 - proximity) * 7
    }

    static func lineY(at fraction: CGFloat, lift: CGFloat, preview: Bool) -> CGFloat {
        let clamped = min(1, max(0, fraction))
        return lineTop(lift: lift, preview: preview)
            + 4 * lineSag(lift: lift, preview: preview) * clamped * (1 - clamped)
    }
}

extension Color {
    var packedRGB: UInt32? {
        guard let rgb = NSColor(self).usingColorSpace(.sRGB) else { return nil }
        let components = [rgb.redComponent, rgb.greenComponent, rgb.blueComponent]
        return components.reduce(0) { ($0 << 8) | UInt32((min(1, max(0, $1)) * 255).rounded()) }
    }
}

struct CordLine: View {
    let style: CordStyle
    var preview = false
    var edgeLift: CGFloat = 0

    var body: some View {
        Canvas { context, size in
            let left: CGFloat = 0
            let right = max(left, size.width)
            let lift = min(28, max(0, edgeLift))
            let top = CordStyle.lineTop(lift: lift, preview: preview)
            let sag = CordStyle.lineSag(lift: lift, preview: preview)
            func point(_ fraction: CGFloat) -> CGPoint {
                CGPoint(x: left + fraction * (right - left),
                        y: CordStyle.lineY(at: fraction, lift: lift, preview: preview))
            }

            var path = Path()
            path.move(to: point(0))
            path.addQuadCurve(to: point(1), control: CGPoint(x: size.width / 2, y: top + 2 * sag))
            let width = style.material.thickness
            let shape = StrokeStyle(lineWidth: width, lineCap: .round)
            let tint: GraphicsContext.Shading = style.material == .gradient
                ? .linearGradient(Gradient(colors: [style.primary, style.secondary]), startPoint: point(0), endPoint: point(1))
                : .color(style.primary)
            context.stroke(path.offsetBy(dx: 0, dy: 0.65), with: .color(.black.opacity(0.30)),
                           style: StrokeStyle(lineWidth: width + 0.9, lineCap: .round))
            context.stroke(path, with: tint, style: shape)
            context.stroke(path.offsetBy(dx: 0, dy: -width * 0.30), with: .color(.white.opacity(0.35)),
                           style: StrokeStyle(lineWidth: 0.35, lineCap: .round))

            let material = style.material
            switch material {
            case .hemp, .linen, .carbon, .copper, .silk, .ink:
                let spacing: CGFloat
                switch material {
                case .hemp: spacing = 4.7
                case .linen: spacing = 5.3
                case .carbon: spacing = 3.3
                case .copper: spacing = 7.2
                case .silk: spacing = 8.5
                case .ink: spacing = 10.5
                default: spacing = 6
                }
                let count = max(1, Int((right - left) / spacing))
                var dark = Path()
                var light = Path()
                for index in 0..<count {
                    let center = point((CGFloat(index) + 0.5) / CGFloat(count))
                    let slope: CGFloat = (material == .carbon || material == .linen) && index.isMultiple(of: 2) ? -1 : 1
                    let spread: CGFloat = material == .copper ? 0.5 : material == .silk ? 0.7 : 1.1
                    let rise: CGFloat = material == .copper ? width * 0.62 : width * 0.36
                    let a = CGPoint(x: center.x - spread * slope, y: center.y + rise)
                    let b = CGPoint(x: center.x + spread * slope, y: center.y - rise)
                    dark.move(to: a)
                    dark.addLine(to: b)
                    light.move(to: CGPoint(x: a.x + 0.8, y: a.y))
                    light.addLine(to: CGPoint(x: b.x + 0.8, y: b.y))
                }
                let darkOpacity: Double
                let lightOpacity: Double
                switch material {
                case .hemp: darkOpacity = 0.27; lightOpacity = 0.36
                case .linen: darkOpacity = 0.16; lightOpacity = 0.20
                case .carbon: darkOpacity = 0.58; lightOpacity = 0.31
                case .copper: darkOpacity = 0.24; lightOpacity = 0.42
                case .silk: darkOpacity = 0.10; lightOpacity = 0.30
                case .ink: darkOpacity = 0.12; lightOpacity = 0.07
                default: darkOpacity = 0.20; lightOpacity = 0.20
                }
                context.stroke(dark, with: .color(.black.opacity(darkOpacity)), lineWidth: 0.7)
                context.stroke(light, with: .color(.white.opacity(lightOpacity)), lineWidth: 0.5)
            case .white, .gradient:
                break
            }
        }
        .drawingGroup(opaque: false, colorMode: .linear)
        .mask {
            LinearGradient(stops: [
                .init(color: .clear, location: 0),
                .init(color: .white, location: 0.025),
                .init(color: .white, location: 0.975),
                .init(color: .clear, location: 1)
            ], startPoint: .leading, endPoint: .trailing)
        }
        .opacity(0.84)
        .accessibilityHidden(true)
    }
}
