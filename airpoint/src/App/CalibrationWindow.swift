import AppKit
import QuartzCore

// The guided test's screen: a dim layer, one dot to look at, a ring that fills while the head holds.
final class CalibrationWindow {
    private static let dotRadius: CGFloat = 7
    private static let ringRadius: CGFloat = 20
    private static let textWidth: CGFloat = 420

    private let panel = makeOverlayPanel(frame: .zero)
    private let dot = CAShapeLayer()
    private let track = CAShapeLayer()
    private let ring = CAShapeLayer()
    private let label = NSTextField(labelWithString: "")
    private let hint = NSTextField(labelWithString: "⌃⌥K 取消")
    private var shownStep: CalibrationSession.Step?

    init() {
        panel.contentView?.layer?.backgroundColor = NSColor(white: 0, alpha: 0.55).cgColor
        let host = panel.contentView!.layer!
        for layer in [track, ring, dot] { host.addSublayer(layer) }
        dot.path = CGPath(ellipseIn: CGRect(x: -Self.dotRadius, y: -Self.dotRadius, width: Self.dotRadius * 2, height: Self.dotRadius * 2), transform: nil)
        dot.fillColor = NSColor.white.cgColor
        let circle = CGMutablePath()
        circle.addArc(center: .zero, radius: Self.ringRadius, startAngle: .pi / 2, endAngle: -3 * .pi / 2, clockwise: true)
        for layer in [track, ring] {
            layer.path = circle
            layer.fillColor = nil
            layer.lineWidth = 3
            layer.lineCap = .round
        }
        track.strokeColor = NSColor(white: 1, alpha: 0.2).cgColor
        ring.strokeColor = NSColor(calibratedRed: 0.45, green: 0.72, blue: 1, alpha: 1).cgColor
        ring.strokeEnd = 0

        label.textColor = .white
        label.alignment = .center
        label.font = .systemFont(ofSize: 17, weight: .medium)
        hint.textColor = NSColor(white: 1, alpha: 0.6)
        hint.alignment = .center
        hint.font = .systemFont(ofSize: 13)
        panel.contentView?.addSubview(label)
        panel.contentView?.addSubview(hint)
    }

    func show(on screen: NSScreen) {
        lay(out: screen)
        panel.alphaValue = 1
        panel.orderFrontRegardless()
    }

    // Diagnostic: how a step looks, without putting anything on screen.
    func snapshot(on screen: NSScreen, step: CalibrationSession.Step, progress: Double) -> Data? {
        lay(out: screen)
        render(step: step, progress: progress, message: nil)
        guard let view = panel.contentView, let rep = view.bitmapImageRepForCachingDisplay(in: view.bounds) else { return nil }
        NSColor(white: 0.5, alpha: 1).setFill()
        view.cacheDisplay(in: view.bounds, to: rep)
        return rep.representation(using: .png, properties: [:])
    }

    private func lay(out screen: NSScreen) {
        panel.setFrame(screen.frame, display: false)
        let bounds = panel.contentView!.bounds
        label.frame = NSRect(x: 0, y: 0, width: Self.textWidth, height: 28)
        hint.frame = NSRect(x: 0, y: 0, width: Self.textWidth, height: 18)
        _ = bounds
        shownStep = nil
    }

    func hide() {
        panel.orderOut(nil)
    }

    func render(step: CalibrationSession.Step, progress: Double, message: String?) {
        let bounds = panel.contentView!.bounds
        let position = CGPoint(x: bounds.width * step.dot.x, y: bounds.height * (1 - step.dot.y))
        CATransaction.begin()
        CATransaction.setAnimationDuration(step == shownStep ? 0 : 0.35)
        CATransaction.setDisableActions(step == shownStep)
        for layer in [dot, track, ring] { layer.position = position }
        CATransaction.commit()
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        ring.strokeEnd = CGFloat(progress)
        CATransaction.commit()
        shownStep = step
        label.stringValue = message ?? step.instruction
        // Right beside the dot: reading text anywhere else moves the head, which is what's being measured.
        let x = min(max(position.x - Self.textWidth / 2, 16), bounds.width - Self.textWidth - 16)
        let above = position.y < bounds.height / 2
        let labelY = above ? position.y + Self.ringRadius + 26 : position.y - Self.ringRadius - 34
        label.frame.origin = NSPoint(x: x, y: labelY)
        hint.frame.origin = NSPoint(x: x, y: above ? labelY - 20 : labelY - 20)
    }
}
