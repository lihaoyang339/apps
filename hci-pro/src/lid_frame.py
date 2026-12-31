"""Click-through perimeter light, including the native title bar."""
import AppKit as AK


class LidFrame(AK.NSView):
    def hitTest_(self, point):
        return None

    def isOpaque(self):
        return False

    def drawRect_(self, dirty):
        bounds = self.bounds()
        # Nested outlines give the light a continuous falloff around rounded corners.
        for inset in range(14):
            rect = AK.NSInsetRect(bounds, inset + 0.5, inset + 0.5)
            radius = max(0, 12 - inset)
            path = AK.NSBezierPath.bezierPathWithRoundedRect_xRadius_yRadius_(rect, radius, radius)
            alpha = 0.84 * (1 - inset / 14) ** 2
            AK.NSColor.colorWithSRGBRed_green_blue_alpha_(0.40, 0.80, 0.80 + inset / 100, alpha).setStroke()
            path.setLineWidth_(1.25)
            path.stroke()


def show_frame(window, frame, enabled):
    if frame is None and enabled:
        container = window.contentView().superview()
        frame = LidFrame.alloc().initWithFrame_(container.bounds())
        frame.setAutoresizingMask_(AK.NSViewWidthSizable | AK.NSViewHeightSizable)
        frame.setAccessibilityElement_(False)
        container.addSubview_positioned_relativeTo_(frame, AK.NSWindowAbove, None)
    if frame is not None:
        frame.setHidden_(not enabled)
    return frame
