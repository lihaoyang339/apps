import AppKit
import simd

@MainActor
final class TargetOverlay {
    private let window: NSWindow
    private let view = TargetView()

    init(screen: NSScreen) {
        window = NSWindow(contentRect: screen.frame, styleMask: [.borderless], backing: .buffered, defer: false)
        window.setFrame(screen.frame, display: true)
        window.backgroundColor = .clear
        window.isOpaque = false
        window.hasShadow = false
        window.isReleasedWhenClosed = false
        window.ignoresMouseEvents = true
        window.level = .floating
        window.contentView = view
        window.orderFrontRegardless()
    }

    func show(point: SIMD2<Double>, title: String, hint: String, progress: Double) {
        view.point = point
        view.title = title
        view.hint = hint
        view.progress = progress
        view.needsDisplay = true
    }

    func close() { window.orderOut(nil) }
}

private final class TargetView: NSView {
    var point = SIMD2(0.5, 0.5)
    var title = ""
    var hint = ""
    var progress = 0.0

    override func draw(_ dirtyRect: NSRect) {
        NSColor(calibratedRed: 0.025, green: 0.06, blue: 0.08, alpha: 0.96).setFill()
        bounds.fill()
        let pad = 39.0
        let center = CGPoint(x: pad + point.x * (bounds.width - 2 * pad),
                             y: pad + (1 - point.y) * (bounds.height - 2 * pad))
        let accent = NSColor(calibratedRed: 0.42, green: 0.93, blue: 0.75, alpha: 1)
        let edge = NSBezierPath(ovalIn: CGRect(x: center.x - 19, y: center.y - 19, width: 38, height: 38))
        edge.lineWidth = 2
        accent.withAlphaComponent(0.55).setStroke()
        edge.stroke()
        accent.setFill()
        NSBezierPath(ovalIn: CGRect(x: center.x - 4, y: center.y - 4, width: 8, height: 8)).fill()
        if progress > 0 {
            let ring = NSBezierPath()
            ring.appendArc(withCenter: center, radius: 25, startAngle: 90, endAngle: 90 - progress * 360, clockwise: true)
            ring.lineWidth = 3
            accent.setStroke()
            ring.stroke()
        }
        let label = NSAttributedString(string: title,
            attributes: [.font: NSFont.systemFont(ofSize: 25, weight: .semibold), .foregroundColor: NSColor.white])
        let caption = NSAttributedString(string: hint,
            attributes: [.font: NSFont.systemFont(ofSize: 15), .foregroundColor: accent])
        label.draw(at: CGPoint(x: bounds.midX - label.size().width / 2, y: bounds.midY - 72))
        caption.draw(at: CGPoint(x: bounds.midX - caption.size().width / 2, y: bounds.midY - 102))
    }
}
