import AppKit
import Combine
import SwiftUI

@MainActor
final class RopePanel: NSPanel {
    var editing = false
    override var canBecomeKey: Bool { editing && !DesktopSession.headless }
    override var canBecomeMain: Bool { false }

    override func constrainFrameRect(_ frameRect: NSRect, to screen: NSScreen?) -> NSRect {
        // The controller already bounds the panel, including at the screen edge.
        frameRect
    }
}

final class RopeHostingView: NSHostingView<RopeView> {
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool {
        true
    }
}

@MainActor
final class RopeController: NSObject, ObservableObject, NSWindowDelegate {
    @Published private(set) var revealed = false
    @Published private(set) var editing: UUID?
    @Published private(set) var drag: RopeDrag?
    var dragging: UUID? { drag?.id }
    @Published private(set) var hoverID: UUID?
    private var hoverCandidate: UUID?
    private var hoverWork: DispatchWorkItem?
    private var hoverBlockedUntil = Date.distantPast
    private var dragTimer: Timer?
    private var edgeEntered: TimeInterval?
    private var lastTick: TimeInterval = 0
    private var cancelledGesture = false
    private var lastRelease: (id:UUID, until:Date)?
    @Published private(set) var rowOffset: CGFloat = 0
    @Published private(set) var landingID: UUID?
    private var hasEnteredLine = false
    private var autoRevealed = false
    weak var rowScroller: NSScrollView?
    @Published private(set) var dueNote: Note?
    var targets: [UUID: CGRect] = [:]
    @Published var width: CGFloat = 780
    @Published var height: CGFloat = 340
    @Published private(set) var menuClearance: CGFloat = 0
    @Published private(set) var edgeLift: CGFloat = 0
    @Published var menuDepth = 0
    @Published private(set) var reminderID: UUID?
    @Published private(set) var quickID: UUID?
    @Published var timingTab = 1
    @Published var parseTime = true
    private let reminders: Reminders
    private var revealOrigin: CGPoint?

    private let store: NoteStore
    private let prefs: PreferencesStore
    private var panel: RopePanel!
    private var menuOverlap: CGFloat = 0
    private var hitRects: [CGRect] = []
    private var papers: [UUID:CGRect] = [:]
    private var passage: RopeHoverPassage?
    private var lastHoverPoint: CGPoint?
    private(set) var hoverDetail: CGRect?
    let measurements = RopeMeasurements()
    private var monitors: [Any] = []
    private var observers: [NSObjectProtocol] = []
    private var subscription: AnyCancellable?
    private var screen: NSScreen?
    private var remove: DispatchWorkItem?
    private var suppress = false
    private var pinned = false
    private var autoHide: DispatchWorkItem?
    private var autoHideExpired = false
    private var leaveWork: DispatchWorkItem?
    private var ending = false
    private var dueWork: DispatchWorkItem?
    private var revealWork: DispatchWorkItem?
    private var pointer: CGPoint { NSEvent.mouseLocation }
    private var eventPoint: CGPoint?
    private var localPointer: CGPoint { eventPoint ?? panelPoint(pointer) }
    private var wheelRelease: DispatchWorkItem?
    var motion: Double { NSWorkspace.shared.accessibilityDisplayShouldReduceMotion ? 0 : prefs.value.motion }
    var duration: Double { 0.21 * motion }

    var displayedNotes: [Note] {
        let notes = store.hanging
        if let id = dueNote?.id, let current = store.note(id), current.active, !current.hanging, current.returnAt == nil {
            return [current] + notes
        }
        return notes
    }

    func animate(_ curve: (Double) -> Animation, seconds: Double, _ update: () -> Void) {
        withAnimation(motion == 0 ? nil : curve(seconds * motion), update)
    }

    init(store: NoteStore, prefs: PreferencesStore, reminders: Reminders) {
        self.store = store
        self.prefs = prefs
        self.reminders = reminders
        super.init()
        panel = RopePanel(contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        panel.delegate = self
        panel.isOpaque = false
        if DesktopSession.headless { panel.alphaValue = 0 }
        panel.backgroundColor = .clear
        panel.hasShadow = false
        panel.isFloatingPanel = true
        panel.level = .floating
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        panel.hidesOnDeactivate = false
        panel.isMovable = false
        panel.becomesKeyOnlyIfNeeded = true
        panel.ignoresMouseEvents = true
        panel.acceptsMouseMovedEvents = true
        let host = RopeHostingView(rootView: RopeView(store: store, prefs: prefs, reminders: reminders, rope: self))
        host.sizingOptions = []
        host.safeAreaRegions = []
        panel.contentView = host
        if !DesktopSession.headless { installMonitors() }
        subscription = prefs.$value.dropFirst().receive(on: RunLoop.main).sink { [weak self] value in
            guard let self else { return }
            if value.muted, self.editing == nil, !self.pinned { self.hide() }
            else if self.revealed, let screen = self.screen { self.place(on: screen) }
            if value.muted { self.cancelReveal() }
            self.moved()
        }
    }

    private func installMonitors() {
        let mouse: NSEvent.EventTypeMask = [.mouseMoved, .leftMouseDragged, .rightMouseDragged, .leftMouseDown, .rightMouseDown, .otherMouseDown, .leftMouseUp, .rightMouseUp]
        let global = DesktopSession.isolated ? nil : NSEvent.addGlobalMonitorForEvents(matching: mouse, handler: { [weak self] event in
            MainActor.assumeIsolated { self?.handleMouse(event, local: false) }
        })
        let local = NSEvent.addLocalMonitorForEvents(matching: mouse.union([.keyDown,.scrollWheel]), handler: { [weak self] event in
            let consumed = MainActor.assumeIsolated {
                if event.type == .scrollWheel {
                    return self?.handleScroll(event) ?? false
                }
                if event.type == .keyDown {
                    guard event.keyCode == 53, let self, self.revealed, self.editing == nil, self.menuDepth == 0 else { return false }
                    if self.dragging != nil { self.cancelReordering() }
                    else if self.reminderID != nil { self.endReminder() }
                    else { self.dismiss() }
                    return true
                }
                self?.handleMouse(event, local: true)
                return false
            }
            return consumed ? nil : event
        })
        monitors = [global, local].compactMap { $0 }
        if !DesktopSession.isolated, AXIsProcessTrusted(), let keyboard = NSEvent.addGlobalMonitorForEvents(matching: .keyDown, handler: { [weak self] event in
            MainActor.assumeIsolated {
                if event.keyCode == 53, let self, self.revealed, self.editing == nil, self.menuDepth == 0 {
                    if self.dragging != nil { self.cancelReordering() } else { self.dismiss() }
                }
            }
        }) { monitors.append(keyboard) }
        let nc = NotificationCenter.default
        for name in [NSMenu.didBeginTrackingNotification, NSMenu.didEndTrackingNotification] {
            observers.append(nc.addObserver(forName: name, object: nil, queue: .main) { [weak self] notification in
                MainActor.assumeIsolated {
                    guard let self, self.revealed else { return }
                    self.menuDepth = max(0, self.menuDepth + (notification.name == NSMenu.didBeginTrackingNotification ? 1 : -1))
                    if self.menuDepth > 0 { self.clearHover() }
                    self.moved()
                }
            })
        }
        observers.append(nc.addObserver(forName: NSApplication.didChangeScreenParametersNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated {
                guard let self else { return }
                self.cancelReordering()
                if self.revealed, let next = self.screenAtPointer() { self.place(on: next) }
            }
        })
        let workspace = NSWorkspace.shared.notificationCenter
        observers.append(workspace.addObserver(forName: NSWorkspace.activeSpaceDidChangeNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated {
                guard let self, self.revealed, !self.pinned, self.editing == nil else { return }
                self.hide()
            }
        })
    }

    func stop() {
        cancelReordering()
        clearHover()
        wheelRelease?.cancel()
        monitors.forEach(NSEvent.removeMonitor)
        monitors.removeAll()
        for token in observers {
            NotificationCenter.default.removeObserver(token)
            NSWorkspace.shared.notificationCenter.removeObserver(token)
        }
        observers.removeAll()
        remove?.cancel()
        leaveWork?.cancel()
        leaveWork = nil
        autoHide?.cancel()
        dueWork?.cancel()
        cancelReveal()
        panel.orderOut(nil)
    }

    private func screenAtPointer() -> NSScreen? {
        NSScreen.screens.first { NSMouseInRect(pointer, $0.frame, false) } ?? NSScreen.main
    }

    private func menuHeight(_ screen: NSScreen) -> CGFloat {
        max(NSStatusBar.system.thickness, screen.safeAreaInsets.top, screen.frame.maxY - screen.visibleFrame.maxY)
    }

    static func isTopEdge(_ point: CGPoint, in frame: CGRect) -> Bool {
        point.x >= frame.minX && point.x < frame.maxX && point.y <= frame.maxY && point.y >= frame.maxY - 4
    }

    private func inTriggerBar(_ point: CGPoint, on screen: NSScreen) -> Bool {
        Self.isTopEdge(point, in:screen.frame)
    }

    // A public window-list heuristic keeps auto reveal out of full-screen work.
    private func isFullScreen(_ screen: NSScreen) -> Bool {
        guard let top = NSScreen.screens.first?.frame.maxY,
              let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else { return false }
        let target = CGRect(x: screen.frame.minX, y: top - screen.frame.maxY, width: screen.frame.width, height: screen.frame.height)
        return windows.contains { window in
            guard (window[kCGWindowLayer as String] as? Int) == 0,
                  (window[kCGWindowOwnerPID as String] as? Int) != Int(ProcessInfo.processInfo.processIdentifier),
                  let bounds = window[kCGWindowBounds as String] as? NSDictionary,
                  let rect = CGRect(dictionaryRepresentation: bounds as CFDictionary) else { return false }
            let margin: CGFloat = 3
            return abs(rect.minX - target.minX) <= margin && abs(rect.minY - target.minY) <= margin
                && abs(rect.width - target.width) <= margin && abs(rect.height - target.height) <= margin
        }
    }

    private func localPoint(_ event:NSEvent) -> CGPoint {
        let location=event.locationInWindow
        return CGPoint(x:location.x,y:height-location.y)
    }

    private func handleScroll(_ event:NSEvent) -> Bool {
        guard revealed, event.window === panel, editing == nil, reminderID == nil else { return false }
        if dragging != nil { return true }
        let point=localPoint(event)
        eventPoint=point
        if hoverDetail?.contains(point) == true { return false }
        guard let scroll=rowScroller, let doc=scroll.documentView,
              doc.frame.width > scroll.contentView.bounds.width+0.5,
              targets.values.contains(where:{ $0.contains(point) }) ||
              (wheelRelease != nil && inReadingArea(point)) else { return false }
        let dx=event.scrollingDeltaX, dy=event.scrollingDeltaY
        guard dx != 0 || dy != 0 else { return false }
        clearHover(pause:0.15)
        hasEnteredLine=true
        cancelLeave()
        // Keep receiving a wheel gesture when a gap slides under a stationary pointer.
        wheelRelease?.cancel()
        let release=DispatchWorkItem { [weak self] in
            self?.wheelRelease=nil
            self?.moved()
        }
        wheelRelease=release
        DispatchQueue.main.asyncAfter(deadline:.now()+0.21,execute:release)
        if event.hasPreciseScrollingDeltas {
            guard abs(dy)>abs(dx)*1.5 else { return false }
            scrollBy(-dy)
        } else {
            let amount = -(dx != 0 ? dx : dy)
            scrollBy((amount < 0 ? -1 : 1) * min(210,max(48,abs(amount)*12)))
        }
        return true
    }

    private func handleMouse(_ event: NSEvent, local: Bool) {
        // Use the coordinates of the event being handled, even when the mouse has moved on.
        eventPoint = local && event.window === panel ? localPoint(event) : nil
        if event.type == .leftMouseDown || event.type == .leftMouseUp { cancelledGesture=false }
        if event.type == .leftMouseDown { lastRelease=nil }
        if event.type == .leftMouseUp, let id=dragging {
            // SwiftUI normally ends the gesture first. Recover if a drop outside interrupts it.
            DispatchQueue.main.async { [weak self] in
                if self?.dragging == id { self?.cancelReordering() }
            }
        }
        if [.leftMouseDown, .rightMouseDown, .otherMouseDown].contains(event.type) {
            cancelReveal()
            if local && event.window === panel {
                if wheelRelease != nil && !containsControl(at:localPointer) { hide() }
                return
            }
            suppress = screenAtPointer().map { inTriggerBar(pointer, on: $0) } ?? false
            if revealed {
                if containsControl(at: localPointer) {
                    return
                }
                finishEditing()
                endReminder()
                clearDue()
                hide()
            }
            return
        }
        moved()
    }

    private func moved() {
        let point = pointer
        let current = screenAtPointer()
        let atBar = current.map { inTriggerBar(point, on: $0) } ?? false
        if !atBar {
            suppress = false
            cancelReveal()
        }

        if revealed {
            updateHitTesting()
            let local=localPointer
            let onControl=containsControl(at:local)
            if !DesktopSession.headless { hover(at:local) }
            if onControl { hasEnteredLine=true }
            let atHomeEdge = atBar && screen == current
            let protected = isReading || atHomeEdge || inReadingArea(local)
            if protected {
                cancelLeave()
            } else if autoHideExpired || hasEnteredLine || autoRevealed {
                scheduleLeave()
            }
            return
        }

        guard !DesktopSession.isolated, !prefs.value.muted, !prefs.privacy, !suppress, atBar, let current else {
            cancelReveal()
            return
        }
        scheduleReveal(on: current)
    }

    private func scheduleReveal(on display: NSScreen) {
        if let origin = revealOrigin, hypot(origin.x-pointer.x, origin.y-pointer.y) > 9 { cancelReveal() }
        guard revealWork == nil else { return }
        if NSEvent.pressedMouseButtons != 0 {
            guard NSPasteboard(name: .drag).availableType(from: [.fileURL, .URL]) != nil else { return }
        }
        revealOrigin = pointer
        let work = DispatchWorkItem { [weak self] in
            guard let self, !self.revealed, !self.prefs.value.muted, !self.prefs.privacy, !self.suppress else { return }
            self.revealWork = nil
            self.revealOrigin = nil
            let current = self.screenAtPointer()
            guard let current, self.inTriggerBar(self.pointer, on: current),
                  self.prefs.value.fullscreen || !self.isFullScreen(current) else { return }
            self.show(on: current, automatic:true)
        }
        revealWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.35, execute: work)
    }

    private func cancelReveal() {
        revealOrigin = nil
        revealWork?.cancel()
        revealWork = nil
    }

    private func place(on display: NSScreen) {
        if !DesktopSession.headless { eventPoint=nil }
        screen = display
        let visible = display.frame
        width = max(240, visible.width - 4)
        let treeCount = store.hanging.map(\.subtaskCount).max() ?? 0
        let treeReserve = min(360, 96 + CGFloat(treeCount) * 28)
        height = min(
            max(430, visible.height - 4),
            min(720, max(560, 238 + 187 * prefs.value.scale) + treeReserve)
        )
        let menuBottom = visible.maxY - menuHeight(display)
        let rise = prefs.value.cord.rise
        // Keep the panel fixed while the cord path itself can flatten onto the physical edge.
        let top = visible.maxY + 1
        edgeLift = rise
        menuOverlap = max(0, top - menuBottom)
        // At the top edge the cord can cross the menu strip, with controls below it.
        menuClearance = max(0, menuOverlap - 28)
        panel.level = .popUpMenu
        let frame = CGRect(x: visible.midX - width / 2, y: top - height, width: width, height: height)
        if panel.frame != frame { panel.setFrame(frame, display: true) }
    }

    func conceal() {
        cancelReveal()
        finishEditing()
        endReminder()
        cancelReordering()
        wheelRelease?.cancel()
        wheelRelease=nil
        clearHover()
        menuDepth = 0
        clearDue()
        leaveWork?.cancel()
        leaveWork = nil
        autoHide?.cancel()
        panel.orderOut(nil)
        revealed = false
        pinned = false
    }

    private func show(on display: NSScreen, manual: Bool = false, automatic: Bool = false) {
        guard !prefs.privacy else { return }
        cancelReveal()
        eventPoint=nil
        remove?.cancel()
        remove = nil
        pinned = manual
        autoRevealed = automatic
        hasEnteredLine = false
        place(on: display)
        panel.orderFrontRegardless()
        animate(RopeEase.cubicOut, seconds: 0.29) { revealed = true }
        scheduleAutoHide()
        updateHitTesting()
    }

    func showManually() {
        guard let display = screenAtPointer() else { return }
        show(on: display, manual: true)
    }

    func preview() {
        guard editing == nil, reminderID == nil, dragging == nil else { return }
        guard let display = screenAtPointer() else { return }
        if revealed {
            place(on: display)
            scheduleAutoHide()
            updateHitTesting()
        } else {
            show(on: display)
        }
    }

    func dismiss() {
        suppress = true
        clearDue()
        hide()
    }

    private func cancelLeave() {
        leaveWork?.cancel()
        leaveWork=nil
    }

    private func inReadingArea(_ point:CGPoint) -> Bool {
        let visible=targets.values.filter { !$0.isNull }
        guard let first=visible.first else { return false }
        let envelope=visible.dropFirst().reduce(first) { $0.union($1) }
        return point.y >= 0 && point.y <= envelope.maxY+24 &&
            point.x >= envelope.minX-22 && point.x <= envelope.maxX+22
    }

    private func scheduleLeave() {
        guard leaveWork == nil, dueNote == nil else { return }
        let work=DispatchWorkItem { [weak self] in
            guard let self else { return }
            self.leaveWork=nil
            guard self.revealed, !self.isReading, !self.inReadingArea(self.localPointer) else { return }
            self.hide()
        }
        leaveWork=work
        DispatchQueue.main.asyncAfter(deadline:.now()+0.48,execute:work)
    }

    private func scheduleAutoHide() {
        leaveWork?.cancel()
        leaveWork = nil
        autoHide?.cancel()
        autoHideExpired = false
        let seconds: Double = dueNote != nil ? 9 : (pinned ? 10 : 7)
        let work = DispatchWorkItem { [weak self] in
            guard let self else { return }
            self.autoHideExpired = true
            guard !self.isReading && !self.inReadingArea(self.localPointer) else { return }
            if self.hoverID != nil { self.scheduleLeave() }
            else { self.hide() }
        }
        autoHide = work
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: work)
    }

    private var isReading: Bool {
        containsControl(at:localPointer) || passage?.contains(localPointer) == true ||
            editing != nil || reminderID != nil || dragging != nil || menuDepth > 0
    }

    private func hide() {
        guard revealed, editing == nil, reminderID == nil, dragging == nil, menuDepth == 0 else { return }
        leaveWork?.cancel()
        leaveWork = nil
        autoHide?.cancel()
        autoHide = nil
        autoHideExpired = false
        suppress = screenAtPointer().map { inTriggerBar(pointer, on: $0) } ?? false
        pinned = false
        clearHover()
        wheelRelease?.cancel()
        wheelRelease=nil
        panel.ignoresMouseEvents = true
        let duration = duration
        animate(RopeEase.quadIn, seconds: 0.21) { revealed = false }
        let work = DispatchWorkItem { [weak self] in
            guard let self, !self.revealed else { return }
            self.panel.orderOut(nil)
        }
        remove = work
        DispatchQueue.main.asyncAfter(deadline: .now() + duration, execute: work)
    }

    func setHitRects(_ rects:[CGRect],papers:[UUID:CGRect],detail:CGRect?) {
        self.papers=papers
        hoverDetail=detail
        passage=nil
        hitRects=rects
        if let id=hoverID,let paper=papers[id] {
            hitRects.append(paper)
            if let detail {
                passage=RopeHoverPassage(paper:paper,panel:detail)
                hitRects.append(detail)
            }
        }
        updateHitTesting()
        if revealed && !DesktopSession.headless { hover(at:localPointer) }
    }

    func hover(at point:CGPoint) {
        if DesktopSession.headless { eventPoint=point }
        guard revealed,editing == nil,reminderID == nil,dragging == nil,menuDepth == 0 else { return }
        defer { lastHoverPoint=point }
        guard point.y>=menuOverlap else { considerHover(nil);return }
        if let id=hoverID,hoverDetail?.contains(point)==true || papers[id]?.contains(point)==true {
            considerHover(id)
            return
        }
        let target=papers.first { $0.value.contains(point) }?.key
        if let id=hoverID,let passage {
            if target == nil,passage.contains(point) {
                considerHover(id)
                return
            }
            if let last=lastHoverPoint,passage.approaching(point,from:last) {
                considerHover(target,traversing:true)
                return
            }
        }
        considerHover(target)
    }

    private func panelPoint(_ point: CGPoint) -> CGPoint {
        CGPoint(x: point.x - panel.frame.minX, y: panel.frame.maxY - point.y)
    }

    private func containsControl(at point: CGPoint) -> Bool {
        point.y >= menuOverlap && hitRects.contains { $0.insetBy(dx: -3, dy: -3).contains(point) }
    }

    private func updateHitTesting() {
        let receivingWheel = wheelRelease != nil && inReadingArea(localPointer)
        panel.ignoresMouseEvents = DesktopSession.headless || !revealed
            || (dragging == nil && !receivingWheel && !containsControl(at:localPointer))
    }

    func newNote() {
        guard !prefs.privacy, store.isAvailable, dragging == nil else { return }
        if editing != nil { finishEditing() }
        if reminderID != nil { endReminder() }
        guard let id = store.create(prefs.value) else { return }
        parseTime = true
        quickID = id
        beginEditing(id)
        showManually()
        if panel.canBecomeKey { panel.makeKey() }
    }

    private func canActivate(_ id:UUID) -> Bool {
        guard store.note(id)?.active == true, dragging == nil else { return false }
        if let lastRelease, lastRelease.id == id, Date() < lastRelease.until { return false }
        return true
    }

    func activate(_ id:UUID) {
        guard canActivate(id), let note=store.note(id) else { return }
        if note.links.isEmpty { beginEditing(id) }
        else {
            if hoverID != id { considerHover(id) }
            Attachment.follow(note.links,store:store)
        }
    }

    func beginEditing(_ id: UUID) {
        guard canActivate(id) else { return }
        clearHover()
        if editing == id { return }
        if reminderID != nil { endReminder() }
        if editing != nil { finishEditing() }
        panel.editing = true
        editing = id
    }

    func finishEditing() {
        guard !ending, let id = editing else { return }
        ending = true
        if let editor = panel.firstResponder as? NativeEditor.TextView {
            if editor.hasMarkedText() { editor.unmarkText() }
            store.edit(id, text: editor.string)
        }
        panel.makeFirstResponder(nil)
        editing = nil
        panel.editing = false
        if panel.isKeyWindow { panel.resignKey() }
        if id == quickID {
            quickID = nil
            store.commitQuick(id,parseTime:parseTime)
            if let note = store.note(id), note.dueAt != nil || note.reminder != nil {
                reminders.update(requestAccess: true)
                if reminders.authorization == .denied {
                    store.warn(localized("系统通知未开启，请点击铃铛查看。", "Notifications are off. Click the bell for details."))
                }
            }
            scheduleAutoHide()
        } else { store.finish(id) }
        ending = false
        moved()
    }

    func requestAlerts() { reminders.update(requestAccess: true) }

    func openReminder(_ id: UUID, tab: Int = 1) {
        guard let note = store.note(id), note.active, !note.text.isEmpty, dragging == nil else { return }
        clearHover()
        if editing != nil { finishEditing() }
        panel.editing = true
        timingTab = tab
        reminderID = id
        if panel.canBecomeKey { panel.makeKey() }
    }

    func endReminder() {
        guard reminderID != nil else { return }
        panel.makeFirstResponder(nil)
        reminderID = nil
        panel.editing = false
        if panel.isKeyWindow { panel.resignKey() }
        moved()
    }

    func windowDidResignKey(_ notification: Notification) {
        guard !ending, menuDepth == 0, !DesktopSession.headless else { return }
        if editing != nil { finishEditing() }
        if reminderID != nil { endReminder() }
    }

    func announce(_ note: Note) {
        guard !prefs.value.muted, !prefs.privacy, editing == nil, reminderID == nil, dragging == nil, menuDepth == 0,
              let screen = screenAtPointer(), prefs.value.fullscreen || !isFullScreen(screen) else { return }
        guard let display = screenAtPointer() else { return }
        cancelReveal()
        dueWork?.cancel()
        animate(RopeEase.quadOut, seconds: 0.18) { dueNote = note }
        if revealed { scheduleAutoHide() }
        else { show(on: display) }
        let work = DispatchWorkItem { [weak self] in self?.clearDue(); self?.moved() }
        dueWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 8, execute: work)
    }

    func clearDue() {
        dueWork?.cancel()
        animate(RopeEase.quadOut, seconds: 0.18) { dueNote = nil }
    }

    func considerHover(_ target:UUID?,traversing:Bool=false) {
        guard revealed, editing == nil, reminderID == nil, dragging == nil, menuDepth == 0 else { return }
        guard target != hoverCandidate || traversing else { return }
        hoverWork?.cancel()
        hoverCandidate=target
        guard hoverID != target else { return }
        let dwell:TimeInterval = traversing ? 0.22 : target == nil ? 0.19 : hoverID == nil ? 0.09 : 0.105
        let delay = target == nil ? dwell : max(dwell,hoverBlockedUntil.timeIntervalSinceNow)
        let work=DispatchWorkItem { [weak self] in
            guard let self, self.revealed, self.hoverCandidate == target, self.dragging == nil,
                  self.editing == nil, self.reminderID == nil, self.menuDepth == 0 else { return }
            if let target, self.targets[target]?.isNull != false {
                self.hoverCandidate=nil
                return
            }
            self.hoverDetail=nil
            self.passage=nil
            self.hoverID=target
            self.hoverWork=nil
        }
        hoverWork=work
        DispatchQueue.main.asyncAfter(deadline:.now()+delay,execute:work)
    }

    func clearHover(pause:TimeInterval = 0) {
        hoverWork?.cancel()
        hoverWork=nil
        hoverCandidate=nil
        hoverDetail=nil
        passage=nil
        lastHoverPoint=nil
        if hoverID != nil { hoverID=nil }
        if pause>0 { hoverBlockedUntil=max(hoverBlockedUntil,Date().addingTimeInterval(pause)) }
    }

    var scrollOffset: CGFloat { rowScroller?.contentView.bounds.minX ?? 0 }

    func syncOffset() {
        let x = scrollOffset
        guard abs(rowOffset-x) > 0.01 else { return }
        rowOffset = x
        if drag == nil {
            clearHover(pause:0.12)
            if !DesktopSession.headless { hover(at:localPointer) }
        }
    }

    @discardableResult
    func scrollBy(_ distance:CGFloat) -> Bool {
        guard let scroll=rowScroller, let doc=scroll.documentView else { return false }
        let clip=scroll.contentView
        var origin=clip.bounds.origin
        let next=min(max(0,doc.frame.width-clip.bounds.width),max(0,origin.x+distance))
        guard abs(next-origin.x)>0.25 else { return false }
        origin.x=next
        clip.scroll(to:origin)
        scroll.reflectScrolledClipView(clip)
        syncOffset()
        return true
    }

    func beginReordering(_ id: UUID, at startX: CGFloat? = nil) {
        guard revealed, !cancelledGesture, drag == nil, editing == nil, reminderID == nil, menuDepth == 0,
              store.note(id)?.active == true, targets[id]?.isNull == false else { return }
        let strip=RopeStrip(notes:displayedNotes,width:width,preferences:prefs.value)
        guard let next=RopeDrag(strip:strip,id:id,startOffset:scrollOffset,pointerX:startX) else { return }
        cancelLeave()
        clearHover()
        landingID=nil
        drag=next
        updateHitTesting()
    }

    func updateReordering(_ id:UUID, translation:CGFloat) {
        guard var state=drag, state.id == id else { return }
        state.update(distance:translation,scrollOffset:scrollOffset)
        drag=state
        if abs(RopeDrag.edgeSpeed(at:state.pointerX,width:width)) > 0 {
            beginEdgeScroll()
        } else { stopEdgeScroll() }
    }

    private func beginEdgeScroll() {
        guard dragTimer == nil else { return }
        let now=ProcessInfo.processInfo.systemUptime
        lastTick=now
        edgeEntered=now
        let timer=Timer(timeInterval:1.0/60,repeats:true) { [weak self] timer in
            MainActor.assumeIsolated {
                guard let self else { timer.invalidate(); return }
                self.edgeTick()
            }
        }
        dragTimer=timer
        RunLoop.main.add(timer,forMode:.common)
    }

    private func edgeTick() {
        guard var state=drag, let start=edgeEntered, revealed else { stopEdgeScroll(); return }
        let now=ProcessInfo.processInfo.systemUptime
        let dt=min(0.05,now-lastTick)
        lastTick=now
        guard now-start > 0.14 else { return }
        let speed=RopeDrag.edgeSpeed(at:state.pointerX,width:width)
        guard scrollBy(speed*dt) else { stopEdgeScroll(); return }
        state.update(distance:state.pointerX-state.startX,scrollOffset:scrollOffset)
        drag=state
    }

    private func stopEdgeScroll() {
        dragTimer?.invalidate()
        dragTimer=nil
        edgeEntered=nil
    }

    func cancelReordering() {
        stopEdgeScroll()
        guard let state=drag else { return }
        cancelledGesture = NSEvent.pressedMouseButtons & 1 != 0 && !DesktopSession.headless
        lastRelease=(state.id, Date().addingTimeInterval(0.16))
        withAnimation(motion == 0 ? nil : .smooth(duration:0.18)) { drag=nil }
        updateHitTesting()
    }

    func endHorizontalDrag(translation: CGFloat) {
        stopEdgeScroll()
        guard var state=drag else { return }
        state.update(distance:translation,scrollOffset:scrollOffset)
        lastRelease=(state.id, Date().addingTimeInterval(0.16))
        withAnimation(motion == 0 ? nil : .smooth(duration:0.20)) {
            drag=nil
            store.move(state.id,to:state.destination)
            landingID=state.id
        }
        clearHover(pause:0.2)
        moved()
    }
}
