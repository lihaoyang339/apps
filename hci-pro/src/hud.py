"""Small translucent on-screen pill (like the volume HUD) for hotkey feedback. Main thread only."""
from AppKit import (
    NSBackingStoreBuffered,
    NSBezierPath,
    NSColor,
    NSEdgeInsetsMake,
    NSFont,
    NSImage,
    NSMakeRect,
    NSMakeSize,
    NSPanel,
    NSScreen,
    NSStatusWindowLevel,
    NSTextField,
    NSView,
    NSVisualEffectView,
)
from PyObjCTools import AppHelper

HEIGHT = 36
RADIUS = HEIGHT / 2
PAD, DOT, GAP = 16, 7, 8
FONT_SIZE = 13
SHOW_S, FADE_S = 1.1, 0.3
BORDERLESS, NONACTIVATING = 0, 1 << 7
HUD_MATERIAL, BEHIND_WINDOW, ACTIVE = 13, 0, 1
STRETCH = 1  # NSImageResizingModeStretch
ALL_SPACES, STATIONARY, IGNORES_CYCLE = 1 << 0, 1 << 4, 1 << 6
OFF_TEXT = "手势已关闭"


def _pill_mask() -> NSImage:
    """Rounded mask for the blur view. A layer corner radius on NSVisualEffectView is not reliably
    honoured (the blur sometimes renders square); a stretchable mask image always is, and the window
    shadow follows it."""
    side = RADIUS * 2 + 1

    def draw(rect):
        NSColor.blackColor().set()
        NSBezierPath.bezierPathWithRoundedRect_xRadius_yRadius_(rect, RADIUS, RADIUS).fill()
        return True

    img = NSImage.imageWithSize_flipped_drawingHandler_(NSMakeSize(side, side), False, draw)
    img.setCapInsets_(NSEdgeInsetsMake(RADIUS, RADIUS, RADIUS, RADIUS))
    img.setResizingMode_(STRETCH)
    return img


class Hud:
    def __init__(self):
        self._panel = None
        self._label = None
        self._dot = None
        self._rim = None
        self._token = 0

    def show(self, text: str):
        AppHelper.callAfter(self._show, text)

    def _build(self):
        panel = NSPanel.alloc().initWithContentRect_styleMask_backing_defer_(
            NSMakeRect(0, 0, 200, HEIGHT), BORDERLESS | NONACTIVATING, NSBackingStoreBuffered, False
        )
        panel.setLevel_(NSStatusWindowLevel)
        panel.setOpaque_(False)
        panel.setBackgroundColor_(NSColor.clearColor())
        panel.setIgnoresMouseEvents_(True)
        panel.setHasShadow_(True)
        panel.setCollectionBehavior_(ALL_SPACES | STATIONARY | IGNORES_CYCLE)
        fx = NSVisualEffectView.alloc().initWithFrame_(NSMakeRect(0, 0, 200, HEIGHT))
        fx.setMaterial_(HUD_MATERIAL)
        fx.setBlendingMode_(BEHIND_WINDOW)
        fx.setState_(ACTIVE)
        fx.setMaskImage_(_pill_mask())
        # Hairline rim so the pill keeps its edge over backgrounds of the same tone.
        rim = NSView.alloc().initWithFrame_(NSMakeRect(0, 0, 200, HEIGHT))
        rim.setWantsLayer_(True)
        rim.layer().setCornerRadius_(RADIUS)
        rim.layer().setBorderWidth_(0.5)
        rim.layer().setBorderColor_(NSColor.colorWithWhite_alpha_(1.0, 0.14).CGColor())
        dot = NSView.alloc().initWithFrame_(NSMakeRect(PAD, (HEIGHT - DOT) / 2, DOT, DOT))
        dot.setWantsLayer_(True)
        dot.layer().setCornerRadius_(DOT / 2)
        label = NSTextField.labelWithString_("")
        label.setFont_(NSFont.systemFontOfSize_weight_(FONT_SIZE, 0.23))
        label.setTextColor_(NSColor.labelColor())
        for v in (dot, label, rim):
            fx.addSubview_(v)
        panel.setContentView_(fx)
        self._panel, self._label, self._dot, self._rim = panel, label, dot, rim

    def _show(self, text: str):
        if self._panel is None:
            self._build()
        self._label.setStringValue_(text)
        live = text != OFF_TEXT
        # Sensor green while gestures are on, a dim grey once they are off.
        color = (NSColor.colorWithSRGBRed_green_blue_alpha_(0.36, 0.86, 0.55, 1.0) if live
                 else NSColor.colorWithWhite_alpha_(0.6, 0.6))
        self._dot.layer().setBackgroundColor_(color.CGColor())
        size = self._label.fittingSize()
        text_x = PAD + DOT + GAP
        width = round(text_x + size.width + PAD + 2)
        self._label.setFrame_(NSMakeRect(text_x, (HEIGHT - size.height) / 2, size.width + 2, size.height))
        self._rim.setFrame_(NSMakeRect(0, 0, width, HEIGHT))
        frame = NSScreen.mainScreen().visibleFrame()
        x = round(frame.origin.x + (frame.size.width - width) / 2)
        y = round(frame.origin.y + frame.size.height * 0.12)
        self._panel.setFrame_display_(NSMakeRect(x, y, width, HEIGHT), True)
        self._panel.contentView().setFrame_(NSMakeRect(0, 0, width, HEIGHT))
        self._panel.invalidateShadow()  # recompute from the pill, not the old rectangle
        self._panel.setAlphaValue_(1.0)
        self._panel.orderFrontRegardless()
        self._token += 1
        token = self._token
        AppHelper.callLater(SHOW_S, self._fade, token)

    def _fade(self, token: int):
        if token != self._token:
            return  # shown again in the meantime
        self._panel.animator().setAlphaValue_(0.0)
        AppHelper.callLater(FADE_S, lambda: token == self._token and self._panel.orderOut_(None))
