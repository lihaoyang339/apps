import AppKit
import QuartzCore

// Top-left global coordinates (CGEvent) to AppKit's bottom-left ones.
func cocoaPoint(_ point: CGPoint) -> CGPoint {
    CGPoint(x: point.x, y: (NSScreen.screens.first?.frame.height ?? 0) - point.y)
}

func makeOverlayPanel(frame: NSRect) -> NSPanel {
    let panel = NSPanel(contentRect: frame, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
    panel.isOpaque = false
    panel.backgroundColor = .clear
    panel.hasShadow = false
    panel.ignoresMouseEvents = true
    panel.hidesOnDeactivate = false
    panel.level = .screenSaver
    panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
    panel.contentView?.wantsLayer = true
    return panel
}

struct CursorVisualState: Equatable {
    var onTarget = false
    var dragging = false
    var dwell = 0.0
}

// The visionOS-style cursor: a small thin ring with a tiny dot. It sits in a window of its own that
// ignores the mouse, so it can never get in the way of what's beneath it.
final class CursorOverlayWindow {
    private static let side: CGFloat = 72

    private let panel: NSPanel
    private let glow = CAShapeLayer()
    private let edge = CAShapeLayer()  // a faint dark line keeps the ring visible on white pages
    private let ring = CAShapeLayer()
    private let dot = CAShapeLayer()
    private let progress = CAShapeLayer()
    private var state = CursorVisualState()
    private var settings = AirPointSettings()

    init() {
        panel = makeOverlayPanel(frame: NSRect(x: 0, y: 0, width: Self.side, height: Self.side))
        let host = panel.contentView!.layer!
        for layer in [glow, edge, ring, dot, progress] {
            layer.frame = CGRect(x: 0, y: 0, width: Self.side, height: Self.side)
            layer.fillColor = nil
            layer.contentsScale = NSScreen.main?.backingScaleFactor ?? 2
            host.addSublayer(layer)
        }
        progress.strokeEnd = 0
        progress.lineCap = .round
        apply(settings: settings, force: true)
    }

    private func circle(_ radius: CGFloat) -> CGPath {
        let c = Self.side / 2
        return CGPath(ellipseIn: CGRect(x: c - radius, y: c - radius, width: radius * 2, height: radius * 2), transform: nil)
    }

    private func tint(onTarget: Bool) -> CGColor {
        if onTarget { return NSColor(calibratedRed: 0.78, green: 0.89, blue: 1, alpha: 0.98).cgColor }
        switch settings.cursorTint {
        case .white: return NSColor(white: 1, alpha: 0.88).cgColor
        case .gray: return NSColor(white: 0.8, alpha: 0.85).cgColor
        case .blue: return NSColor(calibratedRed: 0.72, green: 0.84, blue: 1, alpha: 0.9).cgColor
        }
    }

    func apply(settings newSettings: AirPointSettings, force: Bool = false) {
        guard force || newSettings != settings else { return }
        settings = newSettings
        let radius = CGFloat(settings.cursorSize) / 2
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        glow.path = circle(radius)
        edge.path = circle(radius)
        ring.path = circle(radius)
        dot.path = circle(1.2)
        progress.path = {
            // Starts at twelve o'clock and runs clockwise.
            let c = Self.side / 2
            let path = CGMutablePath()
            path.addArc(center: CGPoint(x: c, y: c), radius: radius + 6, startAngle: .pi / 2, endAngle: -3 * .pi / 2, clockwise: true)
            return path
        }()
        glow.lineWidth = 2
        edge.lineWidth = 2.2
        edge.strokeColor = NSColor(white: 0, alpha: 0.28).cgColor
        ring.lineWidth = 1.2
        progress.lineWidth = 1.6
        // Mid blue, the one shade that reads on both dark and white backgrounds.
        progress.strokeColor = NSColor(calibratedRed: 0.32, green: 0.6, blue: 1, alpha: 1).cgColor
        dot.strokeColor = NSColor(white: 0, alpha: 0.32).cgColor
        dot.lineWidth = 0.6
        CATransaction.commit()
        render(animated: false)
    }

    func show() { panel.orderFrontRegardless() }
    func hide() { panel.orderOut(nil) }

    func move(to point: CGPoint) {
        let p = cocoaPoint(point)
        panel.setFrameOrigin(CGPoint(x: p.x - Self.side / 2, y: p.y - Self.side / 2))
    }

    func set(_ new: CursorVisualState) {
        guard new != state else { return }
        let animate = new.onTarget != state.onTarget || new.dragging != state.dragging
        state = new
        render(animated: animate && settings.highlightAnimation)
    }

    private func render(animated: Bool) {
        CATransaction.begin()
        CATransaction.setAnimationDuration(animated ? 0.18 : 0)
        CATransaction.setDisableActions(!animated)
        CATransaction.setAnimationTimingFunction(CAMediaTimingFunction(name: .easeOut))

        let scale: CGFloat = state.dragging ? 1.25 : (state.onTarget ? 1.4 : 1)
        let transform = CATransform3DMakeScale(scale, scale, 1)
        for layer in [glow, edge, ring] { layer.transform = transform }

        let color = tint(onTarget: state.onTarget || state.dragging)
        ring.strokeColor = color
        ring.lineWidth = state.dragging ? 1.8 : 1.2
        dot.fillColor = color
        dot.transform = state.dragging ? CATransform3DMakeScale(1.8, 1.8, 1) : CATransform3DIdentity

        glow.strokeColor = NSColor(calibratedRed: 0.72, green: 0.86, blue: 1, alpha: 0.6).cgColor
        glow.shadowColor = NSColor(calibratedRed: 0.62, green: 0.82, blue: 1, alpha: 1).cgColor
        glow.shadowRadius = 6
        glow.shadowOffset = .zero
        let lit = state.onTarget || state.dragging
        glow.opacity = lit ? Float(settings.glow) : 0
        glow.shadowOpacity = lit ? Float(settings.glow) : 0
        CATransaction.commit()

        CATransaction.begin()
        CATransaction.setDisableActions(true)
        progress.strokeEnd = CGFloat(state.dwell)
        progress.opacity = state.dwell > 0 ? 1 : 0
        CATransaction.commit()
    }

    // Diagnostic: the cursor's look on a given background, without needing screen recording permission.
    func snapshot(background: NSColor, scale: CGFloat = 4) -> Data? {
        let size = Int(Self.side * scale)
        guard let context = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0,
                                      space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
        context.setFillColor(background.cgColor)
        context.fill(CGRect(x: 0, y: 0, width: size, height: size))
        context.scaleBy(x: scale, y: scale)
        panel.contentView?.layer?.render(in: context)
        guard let image = context.makeImage() else { return nil }
        return NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:])
    }

    // Called right after the click event went out, never before.
    func pulseClick() {
        guard settings.clickFeedback else { return }
        let base: CGFloat = state.onTarget ? 1.4 : 1
        let shrink = CAKeyframeAnimation(keyPath: "transform.scale")
        shrink.values = [base, base * 0.68, base]
        shrink.keyTimes = [0, 0.35, 1]
        shrink.duration = 0.22
        shrink.timingFunctions = [CAMediaTimingFunction(name: .easeOut), CAMediaTimingFunction(name: .easeInEaseOut)]
        for layer in [edge, ring, glow] { layer.add(shrink, forKey: "click") }

        let grow = CAKeyframeAnimation(keyPath: "transform.scale")
        grow.values = [1, 2.2, 1]
        grow.keyTimes = [0, 0.35, 1]
        grow.duration = 0.22
        dot.add(grow, forKey: "click")

        let flash = CAKeyframeAnimation(keyPath: "opacity")
        flash.values = [max(glow.opacity, 0.2), 1, glow.opacity]
        flash.keyTimes = [0, 0.3, 1]
        flash.duration = 0.28
        glow.add(flash, forKey: "flash")
    }
}

// A soft outline around the target the cursor is on.
final class TargetHighlightWindow {
    private static let margin: CGFloat = 3
    private let panel = makeOverlayPanel(frame: .zero)
    private var shown: CGRect?

    init() {
        let layer = panel.contentView!.layer!
        layer.borderWidth = 1
        layer.borderColor = NSColor(calibratedRed: 0.75, green: 0.88, blue: 1, alpha: 0.55).cgColor
        layer.backgroundColor = NSColor(calibratedRed: 0.75, green: 0.88, blue: 1, alpha: 0.07).cgColor
        layer.cornerRadius = 6
        panel.alphaValue = 0
    }

    func show(_ frame: CGRect?) {
        guard frame != shown else { return }
        shown = frame
        guard let frame else {
            NSAnimationContext.runAnimationGroup({ context in
                context.duration = 0.14
                panel.animator().alphaValue = 0
            }, completionHandler: { [weak self] in
                if self?.shown == nil { self?.panel.orderOut(nil) }
            })
            return
        }
        let origin = cocoaPoint(CGPoint(x: frame.minX, y: frame.maxY))
        panel.setFrame(NSRect(x: origin.x, y: origin.y, width: frame.width, height: frame.height)
            .insetBy(dx: -Self.margin, dy: -Self.margin), display: true)
        panel.orderFrontRegardless()
        NSAnimationContext.runAnimationGroup { context in
            context.duration = 0.14
            panel.animator().alphaValue = 1
        }
    }
}

// Short messages near the top of the screen.
final class ToastWindow {
    private let panel = makeOverlayPanel(frame: NSRect(x: 0, y: 0, width: 300, height: 34))
    private let label = NSTextField(labelWithString: "")
    private var hideWork: DispatchWorkItem?

    init() {
        let content = panel.contentView!
        content.layer?.backgroundColor = NSColor(white: 0.1, alpha: 0.72).cgColor
        content.layer?.cornerRadius = 17
        label.textColor = .white
        label.font = .systemFont(ofSize: 13, weight: .medium)
        label.alignment = .center
        label.frame = content.bounds.insetBy(dx: 12, dy: 8)
        label.autoresizingMask = [.width, .height]
        content.addSubview(label)
    }

    func show(_ text: String, on cursor: CGPoint) {
        label.stringValue = text
        let width = min(label.intrinsicContentSize.width + 44, 520)
        let p = cocoaPoint(cursor)
        let screen = NSScreen.screens.first { $0.frame.contains(p) } ?? NSScreen.main ?? NSScreen.screens[0]
        panel.setFrame(NSRect(x: screen.frame.midX - width / 2, y: screen.visibleFrame.maxY - 54, width: width, height: 34), display: true)
        panel.alphaValue = 1
        panel.orderFrontRegardless()
        hideWork?.cancel()
        let work = DispatchWorkItem { [weak self] in
            NSAnimationContext.runAnimationGroup { context in
                context.duration = 0.25
                self?.panel.animator().alphaValue = 0
            }
        }
        hideWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.6, execute: work)
    }
}
