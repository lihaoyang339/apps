import AppKit
import CoreGraphics

// Every event AirPoint sends to the system goes through here and carries a mark, so the hand-input
// tap can tell them from the real mouse and trackpad.
final class SystemEventController {
    static let ownEventMark: Int64 = 0x41504F49
    private static let clickHold: useconds_t = 20_000

    private let source: CGEventSource?
    private(set) var buttonHeld = false

    init() {
        source = CGEventSource(stateID: .privateState)
        source?.localEventsSuppressionInterval = 0  // never lock out the trackpad
    }

    var cursorLocation: CGPoint { CGEvent(source: nil)?.location ?? .zero }

    private func post(_ event: CGEvent?) {
        guard let event else { return }
        event.setIntegerValueField(.eventSourceUserData, value: Self.ownEventMark)
        event.post(tap: .cghidEventTap)
    }

    private func mouse(_ type: CGEventType, _ at: CGPoint, _ button: CGMouseButton = .left, clicks: Int64 = 1) {
        let event = CGEvent(mouseEventSource: source, mouseType: type, mouseCursorPosition: at, mouseButton: button)
        event?.setIntegerValueField(.mouseEventClickState, value: clicks)
        post(event)
    }

    func move(to point: CGPoint) {
        mouse(buttonHeld ? .leftMouseDragged : .mouseMoved, point)
    }

    func click(at point: CGPoint) {
        mouse(.leftMouseDown, point)
        usleep(Self.clickHold)
        mouse(.leftMouseUp, point)
    }

    func doubleClick(at point: CGPoint) {
        click(at: point)
        mouse(.leftMouseDown, point, clicks: 2)
        usleep(Self.clickHold)
        mouse(.leftMouseUp, point, clicks: 2)
    }

    func rightClick(at point: CGPoint) {
        mouse(.rightMouseDown, point, .right)
        usleep(Self.clickHold)
        mouse(.rightMouseUp, point, .right)
    }

    func mouseDown(at point: CGPoint) {
        buttonHeld = true
        mouse(.leftMouseDown, point)
    }

    func mouseUp(at point: CGPoint) {
        buttonHeld = false
        mouse(.leftMouseUp, point)
    }

    // Whatever else went wrong, the left button must not stay down.
    func releaseAll() {
        if buttonHeld { mouseUp(at: cursorLocation) }
    }

    func scroll(lines: Int32) {
        post(CGEvent(scrollWheelEvent2Source: source, units: .pixel, wheelCount: 1, wheel1: lines, wheel2: 0, wheel3: 0))
    }

    func key(code: CGKeyCode, flags: CGEventFlags = []) {
        for down in [true, false] {
            let event = CGEvent(keyboardEventSource: source, virtualKey: code, keyDown: down)
            event?.flags = flags
            post(event)
        }
    }

    enum MediaKey: Int32 {
        case playPause = 16, next = 17, previous = 18
    }

    func media(_ key: MediaKey) {
        for down in [true, false] {
            let state = (down ? 0xA : 0xB) << 8
            let event = NSEvent.otherEvent(with: .systemDefined, location: .zero, modifierFlags: NSEvent.ModifierFlags(rawValue: UInt(state)),
                                           timestamp: 0, windowNumber: 0, context: nil, subtype: 8,
                                           data1: Int(key.rawValue) << 16 | state, data2: -1)
            event?.cgEvent?.post(tap: .cghidEventTap)
        }
    }
}

// Hides the arrow while AirPoint is in charge. A background app can only do that with the
// connection property below; without it the arrow simply stays visible. The system restores the
// cursor when this process's connection ends, even after a crash.
final class SystemCursor {
    private typealias DefaultConnection = @convention(c) () -> Int32
    private typealias SetProperty = @convention(c) (Int32, Int32, CFString, CFTypeRef) -> Int32

    private(set) var hidden = false
    private var backgroundEnabled = false

    private func enableBackgroundHide() {
        guard !backgroundEnabled,
              let connectionSymbol = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "_CGSDefaultConnection"),
              let setSymbol = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "CGSSetConnectionProperty") else { return }
        let connection = unsafeBitCast(connectionSymbol, to: DefaultConnection.self)()
        let set = unsafeBitCast(setSymbol, to: SetProperty.self)
        backgroundEnabled = set(connection, connection, "SetsCursorInBackground" as CFString, kCFBooleanTrue) == 0
    }

    // For diagnostics only: the public declaration is marked unavailable, the symbol still answers.
    var reportedVisible: Bool? {
        typealias IsVisible = @convention(c) () -> Int32
        guard let symbol = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "CGCursorIsVisible") else { return nil }
        return unsafeBitCast(symbol, to: IsVisible.self)() != 0
    }

    func hide() {
        guard !hidden else { return }
        enableBackgroundHide()
        CGDisplayHideCursor(CGMainDisplayID())
        hidden = true
    }

    func show() {
        guard hidden else { return }
        CGDisplayShowCursor(CGMainDisplayID())
        hidden = false
    }
}

// The real mouse and trackpad, told apart from AirPoint's own events by their mark. The system's
// idle counters can't make that distinction. The listen-only tap never delays or swallows anything.
final class HandInputMonitor {
    private(set) var lastHandAt = Date.distantPast
    private(set) var count = 0
    private(set) var ownCount = 0
    private(set) var sources: [Int64: Int] = [:]  // sending process, 0 being the hardware; for diagnostics
    private var tap: CFMachPort?

    var running: Bool { tap != nil }

    func start() {
        guard tap == nil else { return }
        let types: [CGEventType] = [.mouseMoved, .leftMouseDragged, .rightMouseDragged, .scrollWheel]
        let mask = types.reduce(CGEventMask(0)) { $0 | (1 << $1.rawValue) }
        let this = Unmanaged.passUnretained(self).toOpaque()
        tap = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .headInsertEventTap, options: .listenOnly,
                                eventsOfInterest: mask, callback: { _, type, event, info in
            let monitor = Unmanaged<HandInputMonitor>.fromOpaque(info!).takeUnretainedValue()
            monitor.handle(type, event)
            return Unmanaged.passUnretained(event)
        }, userInfo: this)
        guard let tap else { return }
        CFRunLoopAddSource(CFRunLoopGetMain(), CFMachPortCreateRunLoopSource(nil, tap, 0), .commonModes)
    }

    func stop() {
        if let tap { CGEvent.tapEnable(tap: tap, enable: false) }
        tap = nil
    }

    private func handle(_ type: CGEventType, _ event: CGEvent) {
        if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
            if let tap { CGEvent.tapEnable(tap: tap, enable: true) }
        } else if event.getIntegerValueField(.eventSourceUserData) == SystemEventController.ownEventMark {
            ownCount += 1
        } else {
            lastHandAt = Date()
            count += 1
            sources[event.getIntegerValueField(.eventSourceUnixProcessID), default: 0] += 1
        }
    }
}
