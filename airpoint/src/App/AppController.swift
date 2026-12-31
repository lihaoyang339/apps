import AppKit
import ApplicationServices
import Carbon
import Combine
import SwiftUI

final class AppController: NSObject, NSWindowDelegate {
    private static let tickRate = 30.0
    private static let scrollGain = 30.0  // pixels per degree
    private static let longAbsence = 30.0  // seconds
    private static let settingsBundle = "com.apple.systempreferences"

    let settingsManager = SettingsManager()
    let status = AppStatus()
    let hotKeys = HotKeys()

    private let motion = AirPodsMotionManager()
    private let ring = RingDeviceManager()
    private let detection = TargetDetectionEngine()
    private let events = SystemEventController()
    private let systemCursor = SystemCursor()
    private let hand = HandInputMonitor()
    private let overlay = CursorOverlayWindow()
    private let highlight = TargetHighlightWindow()
    private let toast = ToastWindow()
    private let media = MediaPanel()
    private let calibrationWindow = CalibrationWindow()
    private var calibration: CalibrationSession?
    private var enterAfterCalibration = false
    private var calibrationWatchdog = SampleWatchdog(now: Date())
    private var calibrationHeadless = false
    private var onCalibrationEnd: (() -> Void)?
    private let head = HeadTrackingEngine()
    private let machine = InteractionStateMachine()
    private var gestures = GestureRecognitionEngine()
    private var resolver = HoverResolver()
    private let pointer = HeadPointer()
    private let trace = SessionTrace()
    private static let motionLinger = 120.0
    private static let streamGap = 0.15
    private var motionLingerUntil: Date?
    private var streamGaps: [Date] = []
    private var lastStreamNotice = Date.distantPast

    private var active = false
    private var scrollMode = false
    private var anchorFrame: CGRect?
    private var lastPosted: CGPoint?
    private var lastAngles: HeadAngles?
    private var staleSince = Date.distantPast
    private var needsAbsorb = false  // the cursor's real spot must be taken over at the next sample
    private var lastSampleTime: TimeInterval?
    private var airpodsWereFresh = false
    private var ringWasUsable = false
    private var bridgeWasUp = false
    private var axWasTrusted = false
    private var overlayShown = false
    private var currentHover: Target?
    private var lastStatusRefresh = Date.distantPast
    private var lastLog = Date.distantPast
    private var counters = (samples: 0, yielded: 0, moved: 0, peakRate: 0.0)
    private var statusItem: NSStatusItem?
    private var settingsWindow: NSWindow?
    private var tickTimer: Timer?
    private var stopped = false
    private var signalSources: [DispatchSourceSignal] = []

    private var settings: AirPointSettings { settingsManager.settings }
    private var mode: InteractionMode { settings.mode }
    private var handBusy: Bool { Date().timeIntervalSince(hand.lastHandAt) < settings.handYield }

    // MARK: - Lifecycle

    func start() {
        Log.start()
        motion.onSample = { [weak self] in self?.handle(sample: $0) }
        motion.onDisconnect = { [weak self] in self?.forgetCenterPitch() }
        ring.onMessage = { [weak self] in self?.handle(ring: $0) }
        ring.start()
        media.events = events
        media.onNotice = { [weak self] in self?.notify($0) }
        head.setSmoothing(settings.smoothing)
        if settings.calibration?.version != HeadCalibration.currentVersion {
            settingsManager.settings.calibration = nil
        }
        axWasTrusted = AXIsProcessTrusted()
        if axWasTrusted { hand.start() }

        setUpStatusItem()
        setUpHotKeys()
        setUpSignals()

        let timer = Timer(timeInterval: 1 / Self.tickRate, repeats: true) { [weak self] _ in self?.tick() }
        RunLoop.main.add(timer, forMode: .common)
        tickTimer = timer
        Log.write("started, accessibility=\(axWasTrusted)")
    }

    // Safe to reach from every way out: quit, SIGTERM, pkill.
    func shutdown() {
        guard !stopped else { return }
        stopped = true
        deactivate(quiet: true)
        events.releaseAll()
        systemCursor.show()
        motion.stop()
        hand.stop()
        hotKeys.unregister()
        ring.stop()
        tickTimer?.invalidate()
        settingsManager.saveNow()
        Log.write("stopped")
    }

    private func setUpSignals() {
        for number in [SIGTERM, SIGINT, SIGHUP] {
            signal(number, SIG_IGN)
            let source = DispatchSource.makeSignalSource(signal: number, queue: .main)
            source.setEventHandler { [weak self] in
                self?.shutdown()
                exit(0)
            }
            source.resume()
            signalSources.append(source)
        }
    }

    private func setUpHotKeys() {
        hotKeys.register([
            .init(key: kVK_ANSI_A, label: "⌃⌥A", title: "进入 / 退出交互模式") { [weak self] in self?.toggleActive() },
            .init(key: kVK_ANSI_K, label: "⌃⌥K", title: "定制校准（测你的转头范围）") { [weak self] in self?.toggleCalibration() },
            .init(key: kVK_ANSI_C, label: "⌃⌥C", title: "校准") { [weak self] in self?.calibrate() },
            .init(key: kVK_ANSI_R, label: "⌃⌥R", title: "回中") { [weak self] in self?.recenter() },
            .init(key: kVK_ANSI_M, label: "⌃⌥M", title: "切换模式") { [weak self] in self?.cycleMode() },
            .init(key: kVK_ANSI_D, label: "⌃⌥D", title: "开始 / 结束拖动") { [weak self] in self?.toggleDrag() },
            .init(key: kVK_ANSI_S, label: "⌃⌥S", title: "头部滚动开关") { [weak self] in self?.toggleScroll() },
            .init(key: kVK_ANSI_W, label: "⌃⌥W", title: "在光标处双击") { [weak self] in self?.quick(.doubleClick) },
            .init(key: kVK_ANSI_E, label: "⌃⌥E", title: "在光标处右键") { [weak self] in self?.quick(.rightClick) },
        ])
        Log.write(hotKeys.failed.isEmpty ? "hotkeys registered" : "hotkeys failed: \(hotKeys.failed)")
    }

    // Diagnostic: registers the shortcuts, reports, and leaves.
    func checkHotKeys() {
        setUpHotKeys()
        print("hotkeys \(hotKeys.shortcuts.map(\.label)), failed \(hotKeys.failed)")
        hotKeys.unregister()
    }

    // MARK: - Menu bar

    private func setUpStatusItem() {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        item.button?.image = NSImage(systemSymbolName: "circle.circle", accessibilityDescription: "AirPoint")
        let menu = NSMenu()
        menu.delegate = self
        item.menu = menu
        statusItem = item
    }

    private func refreshIcon() {
        let name = active ? "circle.circle.fill" : "circle.circle"
        statusItem?.button?.image = NSImage(systemSymbolName: name, accessibilityDescription: "AirPoint")
    }

    @objc func openSettings() {
        if settingsWindow == nil {
            let view = SettingsView(manager: settingsManager, status: status, controller: self)
            let window = NSWindow(contentViewController: NSHostingController(rootView: view))
            window.title = "AirPoint"
            window.styleMask = [.titled, .closable, .miniaturizable]
            window.isReleasedWhenClosed = false
            window.delegate = self
            settingsWindow = window
        }
        NSApp.setActivationPolicy(.regular)
        NSApp.activate(ignoringOtherApps: true)
        settingsWindow?.center()
        settingsWindow?.makeKeyAndOrderFront(nil)
        syncMotion()
        refreshStatus(force: true)
    }

    func windowWillClose(_ notification: Notification) {
        NSApp.setActivationPolicy(.accessory)
        DispatchQueue.main.async { self.syncMotion() }
    }

    @objc private func menuToggle() { toggleActive() }
    @objc private func menuCalibrate() { calibrate() }
    @objc private func menuGuided() { startCalibration(enterAfter: false) }
    @objc private func menuRecenter() { recenter() }
    @objc private func menuQuit() { NSApp.terminate(nil) }
    @objc private func menuMode(_ sender: NSMenuItem) {
        if let raw = sender.representedObject as? String, let chosen = InteractionMode(rawValue: raw) { set(mode: chosen) }
    }

    // MARK: - Interaction mode on and off

    func toggleActive() {
        active ? deactivate(quiet: false) : activate()
    }

    private func activate() {
        guard !active else { return }
        guard AXIsProcessTrusted() else {
            let options = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
            _ = AXIsProcessTrustedWithOptions(options)
            notify("需要辅助功能权限：在系统设置里打开 AirPoint")
            return
        }
        hand.start()
        guard AirPodsMotionManager.usable else {
            notify("请通过 AirPoint.app 启动")
            return
        }
        guard calibration == nil else { return }
        if settings.calibration == nil {  // the mapping has nothing to go on until this head has been measured
            startCalibration(enterAfter: true)
            return
        }
        active = true
        trace.open()
        startFromCursor()
        syncMotion()
        refreshIcon()
        if mode == .media { media.show(near: events.cursorLocation) }
        notify("交互模式 · \(mode.title)")
        Log.write("active, mode=\(mode.rawValue)")
    }

    private func deactivate(quiet: Bool) {
        guard active else { return }
        active = false
        trace.close()
        scrollMode = false
        apply(machine.stopAll(cursor: events.cursorLocation))
        events.releaseAll()
        hideOverlay()
        media.hide()
        detection.clear()
        currentHover = nil
        syncMotion()
        refreshIcon()
        ring.publish(active: false, wantPosture: false, ringEntry: settings.ringEntry)
        if !quiet { notify("已退出交互模式") }
        Log.write("inactive")
    }

    private func syncMotion() {
        if active || calibration != nil || settingsWindow?.isVisible == true {
            motion.start()
            motionLingerUntil = nil
        } else if motion.running, motionLingerUntil == nil {
            // Keep it going for a while: entering 5 s after stopping it, the stream crawled for its first 15 s.
            motionLingerUntil = Date().addingTimeInterval(Self.motionLinger)
        }
    }

    private func showOverlay() {
        guard !overlayShown else { return }
        overlayShown = true
        overlay.move(to: events.cursorLocation)
        overlay.show()
        systemCursor.hide()
    }

    private func hideOverlay() {
        guard overlayShown else { return }
        overlayShown = false
        overlay.hide()
        highlight.show(nil)
        systemCursor.show()
    }

    // MARK: - Guided calibration

    func toggleCalibration() {
        if let session = calibration {
            saveCalibrationData(session, name: "calibration-unfinished.csv")
            Log.write("calibration cancelled at \(session.step), samples=\(session.rows.count - 1)")
            endCalibration()
            notify("已取消校准")
        } else {
            startCalibration(enterAfter: false)
        }
    }

    func startCalibration(enterAfter: Bool) {
        guard calibration == nil, AirPodsMotionManager.usable else { return }
        // Set first: leaving interaction mode must not stop the motion stream only to restart it at once.
        calibration = CalibrationSession()
        calibrationWatchdog = SampleWatchdog(now: Date())
        if active { deactivate(quiet: true) }
        enterAfterCalibration = enterAfter
        if !calibrationHeadless {
            let cursor = cocoaPoint(events.cursorLocation)
            calibrationWindow.show(on: NSScreen.screens.first { $0.frame.contains(cursor) } ?? NSScreen.main ?? NSScreen.screens[0])
            calibrationWindow.render(step: .center, progress: 0, message: nil)
        }
        syncMotion()
        Log.write("calibration started, airpods connected=\(motion.connected) available=\(motion.available) running=\(motion.running)")
    }

    private func endCalibration() {
        calibration = nil
        calibrationWindow.hide()
        syncMotion()
        onCalibrationEnd?()
    }

    private func watchCalibration(now: Date) {
        guard let session = calibration else { return }
        let silent = calibrationWatchdog.isSilent(now: now)
        if silent {
            calibrationWindow.render(step: session.step, progress: session.progress, message: "没有收到 AirPods 数据，请戴好两只耳机")
        }
        switch calibrationWatchdog.check(now: now) {
        case .none:
            break
        case .restart:
            Log.write("calibration: no samples, restarting motion, connected=\(motion.connected) available=\(motion.available)")
            motion.stop()
            motion.start()
        case .giveUp:
            saveCalibrationData(session, name: "calibration-unfinished.csv")
            Log.write("calibration failed at \(session.step): no samples, connected=\(motion.connected) available=\(motion.available) samples=\(session.rows.count - 1)")
            endCalibration()
            notify("校准没能开始：收不到 AirPods 数据。戴好两只耳机，确认已连接到这台 Mac，再按 ⌃⌥K")
        }
    }

    // Diagnostic: the real test and watchdog, with nothing on screen.
    func runCalibrationProbe(seconds: Double) {
        Log.start()
        calibrationHeadless = true
        motion.onSample = { [weak self] in self?.handle(sample: $0) }
        onCalibrationEnd = { exit(0) }
        startCalibration(enterAfter: false)
        Timer.scheduledTimer(withTimeInterval: 1 / Self.tickRate, repeats: true) { [weak self] _ in
            self?.watchCalibration(now: Date())
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds) { [weak self] in
            Log.write("calibration probe ended at \(self?.calibration?.step as Any), samples=\((self?.calibration?.rows.count ?? 1) - 1)")
            exit(0)
        }
    }

    private func feedCalibration(_ sample: HeadSample) {
        guard let session = calibration else { return }
        calibrationWatchdog.noteSample(now: Date())
        session.feed(yaw: sample.yaw, pitch: sample.pitch, time: sample.timestamp)
        calibrationWindow.render(step: session.step, progress: session.progress, message: session.hint)
        switch session.outcome {
        case .running:
            break
        case let .finished(result):
            saveCalibrationData(session, name: "calibration.csv")
            settingsManager.settings.calibration = result
            settingsManager.saveNow()
            Log.write("calibration " + Self.describe(result))
            Log.write("calibration points " + result.points.map { String(format: "(%+.0f,%+.0f)=%.1f,%.1f", $0.u, $0.v, $0.right, $0.down) }.joined(separator: " "))
            endCalibration()
            notify("校准完成：左 \(Int(result.left))° 右 \(Int(result.right))° 上 \(Int(result.up))° 下 \(Int(result.down))°")
            if enterAfterCalibration { activate() }
        case let .failed(reason):
            saveCalibrationData(session, name: "calibration-unfinished.csv")
            Log.write("calibration failed at \(session.step): \(reason)")
            endCalibration()
            notify(reason)
        }
    }

    static func describe(_ c: HeadCalibration) -> String {
        String(format: "left=%.1f right=%.1f up=%.1f down=%.1f yawSway=%.2f pitchSway=%.2f returnError=%.2f residual=%.2f",
               c.left, c.right, c.up, c.down, c.yawSway, c.pitchSway, c.returnError, c.residual)
    }

    private func saveCalibrationData(_ session: CalibrationSession, name: String) {
        let path = NSHomeDirectory() + "/Library/Logs/AirPoint/" + name
        try? session.rows.joined(separator: "\n").write(toFile: path, atomically: true, encoding: .utf8)
    }

    // Whatever the head points at from now on is straight ahead, and the cursor glides to the centre.
    // Up and down come from the guided test when there is one, so the hotkey can be pressed looking at the keys.
    private func startFromCursor(measurePitch: Bool = false) {
        let actual = events.cursorLocation
        head.setZero(pitch: measurePitch ? nil : settings.calibration?.centerPitch)
        if settings.calibration?.centerPitch == nil { rememberCenterPitch() }
        head.restartFilters()
        pointer.start(from: actual)
        anchorFrame = displayLayout().frame(containing: actual)
        lastPosted = nil
        lastAngles = nil
        needsAbsorb = false
    }

    func calibrate() {
        guard active else {
            head.setZero()
            notify("已校准")
            return
        }
        startFromCursor(measurePitch: true)
        rememberCenterPitch()
        notify("已校准：正视屏幕 = 中心")
    }

    // This is straight ahead, and if the AirPods sit differently now the next session should know.
    private func rememberCenterPitch() {
        head.onZero = { [weak self] pitch in
            guard let self, self.settings.calibration != nil else { return }
            self.settingsManager.settings.calibration?.centerPitch = pitch
            self.settingsManager.saveNow()
            Log.write(String(format: "center pitch now %.1f", pitch))
        }
    }

    // They may go back in at a different angle, and the stored up and down would then be wrong by far more than
    // the hotkey's glance at the keyboard.
    private func forgetCenterPitch() {
        Log.write("airpods disconnected")
        guard settings.calibration?.centerPitch != nil else { return }
        settingsManager.settings.calibration?.centerPitch = nil
        settingsManager.saveNow()
    }

    func recenter() {
        guard active else {
            head.setZero()
            notify("已回中")
            return
        }
        if settings.recenterStyle == .moveToCenter {
            calibrate()
            return
        }
        head.setZero()
        needsAbsorb = true
        notify("已回中")
    }

    func cycleMode() { set(mode: mode.next) }

    private func set(mode new: InteractionMode) {
        settingsManager.settings.mode = new
        notify(new.title)
    }

    private func toggleDrag() {
        guard active, overlayShown else { return }
        apply(machine.toggleDrag(now: Date(), cursor: events.cursorLocation))
    }

    private func toggleScroll() {
        guard active else { return }
        scrollMode.toggle()
        notify(scrollMode ? "头部滚动：上下转头滚动" : "头部滚动已关闭")
    }

    private enum QuickAction { case doubleClick, rightClick }

    private func quick(_ action: QuickAction) {
        guard active, overlayShown else { return }
        let at = events.cursorLocation
        apply([action == .doubleClick ? .doubleClick(at) : .rightClick(at)])
    }

    // MARK: - Head

    private func handle(sample: HeadSample) {
        if calibration != nil {
            feedCalibration(sample)
            return
        }
        head.setSmoothing(settings.smoothing)
        head.setDeadband(yaw: settings.yawDeadband, pitch: settings.pitchDeadband)
        guard let angles = head.update(sample) else {
            lastSampleTime = sample.timestamp
            return
        }
        let dt = lastSampleTime.map { sample.timestamp - $0 } ?? 0.02
        lastSampleTime = sample.timestamp
        counters.samples += 1
        counters.peakRate = max(counters.peakRate, head.lastSpeed)
        defer { lastAngles = angles }
        guard active, AXIsProcessTrusted(), dt > 0 else { return }
        noteStreamGap(dt: dt)

        showOverlay()
        if handBusy {
            counters.yielded += 1
            needsAbsorb = true
            return
        }

        if scrollMode {
            let moved = angles.down - (lastAngles?.down ?? angles.down)
            events.scroll(lines: Int32(-moved * Self.scrollGain))
            needsAbsorb = true
            return
        }

        let layout = displayLayout()
        if needsAbsorb {
            needsAbsorb = false
            let actual = events.cursorLocation
            let frame = layout.frame(containing: actual)
            anchorFrame = frame
            pointer.absorb(actual: actual, angles: angles, frame: frame, settings: settings)
            lastPosted = actual
        }
        let frame = anchorFrame ?? layout.frame(containing: events.cursorLocation)

        let point = pointer.update(angles, dt: min(dt, HeadTrackingEngine.maxGap), frame: frame, targets: allTargets(), current: currentHover,
                                   snapping: !machine.dragging, settings: settings)
        let radius = max(TargetAssist(strength: settings.snapStrength).snapRadius, 30)
        detection.update(cursor: point, lookAhead: pointer.lookAhead ?? point, radius: radius)

        let next = layout.clamp(point)
        if lastPosted.map({ hypot(next.x - $0.x, next.y - $0.y) >= 0.25 }) ?? true {
            events.move(to: next)
            overlay.move(to: next)
            lastPosted = next
            counters.moved += 1
        }
        trace.add(sample, angles: angles, holding: head.isHolding, cursor: next)
    }

    // A crawling stream looks exactly like a bad algorithm, so say which one it is.
    private func noteStreamGap(dt: Double) {
        guard dt > Self.streamGap else { return }
        let now = Date()
        streamGaps.removeAll { now.timeIntervalSince($0) > 3 }
        streamGaps.append(now)
        guard streamGaps.count >= 5, now.timeIntervalSince(lastStreamNotice) > 30 else { return }
        lastStreamNotice = now
        notify("AirPods 数据断断续续，光标会卡顿")
        Log.write("airpods stream crawling, connected=\(motion.connected) ring=\(ring.usable)")
    }

    private func allTargets() -> [Target] {
        media.visible ? media.targets + detection.targets : detection.targets
    }

    private func displayLayout() -> DisplayLayout {
        var ids = [CGDirectDisplayID](repeating: 0, count: 16)
        var count: UInt32 = 0
        CGGetActiveDisplayList(16, &ids, &count)
        return DisplayLayout(frames: ids.prefix(Int(count)).map { CGDisplayBounds($0) })
    }

    // MARK: - Ring

    private func handle(ring message: RingMessage) {
        switch message {
        case .status:
            break
        case .enter:
            status.lastGesture = "掌心朝下：进入交互模式 · \(Self.clock())"
            activate()
        case let .burst(posture, keyboardIdle):
            status.lastGesture = "\(posture?.title ?? "未读姿态") · \(Self.clock())"
            guard active, overlayShown else { return }
            let now = Date()
            let idle = now.timeIntervalSince(hand.lastHandAt)
            switch gestures.judge(now: now, keyboardIdle: keyboardIdle, handIdle: idle, settings: settings) {
            case .accept:
                apply(machine.ringGesture(now: now, cursor: events.cursorLocation, posture: posture, mode: mode, settings: settings))
            case let .reject(reason):
                notify("手势被忽略：\(reason)")
                Log.write("gesture rejected: \(reason)")
            }
        }
    }

    private static func clock() -> String {
        let formatter = DateFormatter()
        formatter.dateFormat = "HH:mm:ss"
        return formatter.string(from: Date())
    }

    // MARK: - Tick

    private func tick() {
        guard !stopped else { return }
        let now = Date()
        watchCalibration(now: now)
        if let until = motionLingerUntil, now >= until {
            motionLingerUntil = nil
            motion.stop()
        }
        let trusted = AXIsProcessTrusted()
        let fresh = !head.isStale(now: now)

        if trusted, !hand.running { hand.start() }
        if axWasTrusted, !trusted {
            notify("辅助功能权限丢失，已退出交互模式")
            deactivate(quiet: true)
        }
        axWasTrusted = trusted

        if active {
            watchDevices(fresh: fresh)
            if media.visible != (mode == .media) {
                mode == .media ? media.show(near: events.cursorLocation) : media.hide()
            }
        }

        var state = CursorVisualState()
        if active, overlayShown {
            let cursor = events.cursorLocation
            if handBusy { overlay.move(to: cursor) }
            if handBusy { detection.update(cursor: cursor, lookAhead: cursor, radius: 30) }
            currentHover = mode == .presentation ? nil : resolver.resolve(cursor: cursor, targets: allTargets(), now: now)
            var effective = settings
            effective.dwellEnabled = settings.dwellEnabled && (!settings.dwellOnlyWithoutRing || !ring.usable)
            apply(machine.update(now: now, cursor: cursor, hover: currentHover, handBusy: handBusy, mode: mode, settings: effective))
            state = CursorVisualState(onTarget: currentHover != nil, dragging: machine.dragging, dwell: machine.dwellProgress)
            highlight.show(settings.showSnap && currentHover?.ownAction == nil ? currentHover?.frame : nil)
            media.highlight(currentHover?.ownAction)
        }
        overlay.apply(settings: settings)
        overlay.set(state)
        ring.publish(active: active && fresh, wantPosture: machine.wantsPosture(mode: mode), ringEntry: settings.ringEntry)

        if ring.bridgeUp != bridgeWasUp {
            bridgeWasUp = ring.bridgeUp
            Log.write("bs ring bridge \(bridgeWasUp ? "up" : "down"), ring connected=\(ring.ringConnected), signal=\(ring.signalReady)")
        }

        refreshStatus(force: false)
        logStats(now: now)
    }

    // Nothing acts on stale data: losing a device ends what's in progress and tells the user.
    private func watchDevices(fresh: Bool) {
        if airpodsWereFresh, !fresh {
            staleSince = Date()
            apply(machine.stopAll(cursor: events.cursorLocation))
            events.releaseAll()
            hideOverlay()
            notify("AirPods 没有数据，已暂停；触控板可以正常用")
            Log.write("airpods stale")
        } else if !airpodsWereFresh, fresh {
            // A Bluetooth hiccup keeps the zero point: re-zeroing wherever the head happens to point would
            // move the centre. A long absence may mean they came off, so that starts over.
            if Date().timeIntervalSince(staleSince) > Self.longAbsence {
                startFromCursor()
            } else {
                head.restartFilters()
                needsAbsorb = true
            }
        }
        airpodsWereFresh = fresh

        let usable = ring.usable
        if ringWasUsable, !usable {
            if machine.dragging { apply(machine.stopAll(cursor: events.cursorLocation)) }
            events.releaseAll()
            notify(settings.dwellEnabled ? "戒指断开，先用悬停确认" : "戒指断开，暂时无法确认点击")
            Log.write("ring lost")
        }
        ringWasUsable = usable
    }

    // MARK: - Effects

    private func apply(_ effects: [InteractionEffect]) {
        for effect in effects { apply(effect) }
    }

    private func apply(_ effect: InteractionEffect) {
        switch effect {
        case let .click(at, target):
            if let action = target?.ownAction {
                media.perform(action, cursor: at)
            } else {
                events.click(at: at)
                Log.write("click at \(Int(at.x)),\(Int(at.y)) role=\(target?.role ?? "none") dwell=\(machine.lastClickWasDwell)")
            }
            overlay.pulseClick()
        case let .doubleClick(at):
            events.doubleClick(at: at)
            overlay.pulseClick()
        case let .rightClick(at):
            events.rightClick(at: at)
            overlay.pulseClick()
        case let .mouseDown(at):
            events.mouseDown(at: at)
        case let .mouseUp(at):
            events.mouseUp(at: at)
        case .nextPage:
            sendPageKey(124)
        case .previousPage:
            sendPageKey(123)
        case let .binding(posture):
            runBinding(for: posture)
        case .exit:
            deactivate(quiet: false)
        case .nextMode:
            cycleMode()
        case .recenter:
            recenter()
        case let .notice(text):
            notify(text)
        }
    }

    private func sendPageKey(_ code: CGKeyCode) {
        if NSWorkspace.shared.frontmostApplication?.bundleIdentifier == Self.settingsBundle {
            notify("前台是系统设置，演示手势已忽略")
            return
        }
        events.key(code: code)
        overlay.pulseClick()
    }

    private func runBinding(for posture: RingPosture?) {
        guard let posture else {
            notify("没认出手的姿态，不执行")
            return
        }
        guard let binding = settings.bindings.first(where: { $0.posture == posture }) else {
            notify("\(posture.title)没有绑定动作")
            return
        }
        perform(binding: binding)
        overlay.pulseClick()
    }

    func perform(binding: RingBinding) {
        switch binding.kind {
        case .keyCombo:
            guard binding.keyCode >= 0 else {
                notify("这个绑定还没录制快捷键")
                return
            }
            events.key(code: CGKeyCode(binding.keyCode), flags: CGEventFlags(rawValue: binding.modifiers))
        case .openApp:
            guard !binding.appPath.isEmpty else {
                notify("这个绑定还没选应用")
                return
            }
            NSWorkspace.shared.open(URL(fileURLWithPath: binding.appPath))
        case .previousDesktop:
            events.key(code: 123, flags: .maskControl)
        case .nextDesktop:
            events.key(code: 124, flags: .maskControl)
        case .lockScreen:
            events.key(code: 12, flags: [.maskControl, .maskCommand])
        case .displaySleep:
            let process = Process()
            process.executableURL = URL(fileURLWithPath: "/usr/bin/pmset")
            process.arguments = ["displaysleepnow"]
            try? process.run()
        }
    }

    private func notify(_ text: String) {
        guard !calibrationHeadless else { return }
        toast.show(text, on: events.cursorLocation)
    }

    // MARK: - Status and logging

    private func refreshStatus(force: Bool) {
        let now = Date()
        guard force || (settingsWindow?.isVisible == true && now.timeIntervalSince(lastStatusRefresh) > 0.2) else { return }
        lastStatusRefresh = now
        let degrees = head.relativeDegrees
        let drift = head.driftEstimate
        status.active = active
        status.accessibility = AXIsProcessTrusted()
        status.motionAvailable = motion.available
        status.motionPermission = motion.permission
        status.airpodsStreaming = !head.isStale(now: now)
        status.bridgeUp = ring.bridgeUp
        status.ringConnected = ring.ringConnected && ring.bridgeUp
        status.ringSignal = ring.signalReady && ring.bridgeUp
        status.yaw = degrees.yaw
        status.pitch = degrees.pitch
        status.roll = degrees.roll
        status.driftYaw = drift.bias
        status.driftPitch = drift.meanOffset
        status.rate = counters.peakRate
        status.targetInfo = currentHover.map { "\($0.role) \(Int($0.frame.width))×\(Int($0.frame.height))\($0.dwellSafe ? "" : "（不可悬停点击）")" } ?? "无"
        status.detectMs = detection.sampleMilliseconds
        status.scrollMode = scrollMode
        status.cursorHidden = systemCursor.hidden
        status.paused = active && head.isStale(now: now) ? "AirPods 没有数据，交互已暂停" : ""
    }

    private func logStats(now: Date) {
        guard active, now.timeIntervalSince(lastLog) >= 5 else { return }
        lastLog = now
        Log.write("samples=\(counters.samples) yielded=\(counters.yielded) moved=\(counters.moved) peak=\(String(format: "%.1f", counters.peakRate))deg/s yaw=\(String(format: "%.1f", head.relativeDegrees.yaw)) pitch=\(String(format: "%.1f", head.relativeDegrees.pitch)) bias=\(String(format: "%.3f", head.driftEstimate.bias)) mean=\(String(format: "%.1f", head.driftEstimate.meanOffset)) hand=\(hand.count) own=\(hand.ownCount) targets=\(allTargets().count) detectMs=\(detection.sampleMilliseconds) ring=\(ring.usable)")
        counters = (0, 0, 0, 0)
    }

    // MARK: - Diagnostics, for --selftest

    func runSelfTest(completion: @escaping (Int32) -> Void) {
        func line(_ text: String) { print(text); fflush(stdout) }
        line("accessibility \(AXIsProcessTrusted())")
        line("motion usable=\(AirPodsMotionManager.usable) available=\(motion.available) permission=\(motion.permission)")
        guard AXIsProcessTrusted() else {
            completion(2)
            return
        }
        hand.start()
        line("hand tap \(hand.running)")
        let start = events.cursorLocation
        let targetsNearby = detection.sample(cursor: start, lookAhead: start, radius: 40).count
        let menuBar = detection.sample(cursor: CGPoint(x: 60, y: 12), lookAhead: CGPoint(x: 60, y: 12), radius: 40)
        line("targets near cursor \(targetsNearby), menu bar \(menuBar.count)")
        let handBefore = hand.count
        var step = 0
        Timer.scheduledTimer(withTimeInterval: 0.02, repeats: true) { [self] timer in
            step += 1
            events.move(to: CGPoint(x: start.x + (step % 2 == 0 ? 0 : 1), y: start.y))
            guard step >= 50 else { return }
            timer.invalidate()
            events.move(to: start)
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { [self] in
                line("own moves seen by tap \(hand.ownCount), counted as hand \(hand.count - handBefore), by source \(hand.sources)")
                systemCursor.hide()
                line("cursor hidden: visible=\(systemCursor.reportedVisible.map(String.init) ?? "unknown")")
                systemCursor.show()
                line("cursor restored: visible=\(systemCursor.reportedVisible.map(String.init) ?? "unknown")")
                sampleMotion(seconds: 3, line: line) {
                    let foreign = self.hand.sources.filter { $0.key != 0 }.values.reduce(0, +)
                    completion(self.hand.ownCount > 0 && foreign == 0 ? 0 : 1)
                }
            }
        }
    }

    // Whether head data really arrives, and how noisy it is on this head.
    private func sampleMotion(seconds: Double, line: @escaping (String) -> Void, then finish: @escaping () -> Void) {
        var rates: [Double] = []
        var samples = 0
        motion.onSample = { [weak self] sample in
            samples += 1
            if self?.head.update(sample) != nil, let speed = self?.head.lastSpeed { rates.append(speed) }
        }
        motion.start()
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds) { [self] in
            motion.stop()
            let sorted = rates.sorted()
            func percentile(_ p: Double) -> Double { sorted.isEmpty ? 0 : sorted[min(Int(Double(sorted.count) * p), sorted.count - 1)] }
            line("airpods samples \(samples) in \(Int(seconds)) s, connected=\(motion.connected), rate deg/s p50=\(String(format: "%.2f", percentile(0.5))) p95=\(String(format: "%.2f", percentile(0.95))) max=\(String(format: "%.2f", sorted.last ?? 0))")
            finish()
        }
    }

    // Diagnostic: raw head data to a CSV. Moves nothing, clicks nothing.
    func recordMotion(seconds: Double, to path: String, then finish: @escaping () -> Void) {
        var rows = ["timestamp,yaw,pitch,roll"]
        motion.onSample = { rows.append("\($0.timestamp),\($0.yaw),\($0.pitch),\($0.roll)") }
        motion.start()
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds) { [self] in
            motion.stop()
            try? rows.joined(separator: "\n").write(toFile: path, atomically: true, encoding: .utf8)
            print("recorded \(rows.count - 1) samples, connected=\(motion.connected), available=\(motion.available)")
            finish()
        }
    }

    func writeCalibrationSnapshots(to directory: String) {
        guard let screen = NSScreen.main else { return }
        for (step, progress) in [(CalibrationSession.Step.center, 0.4), (.topLeft, 0.7), (.bottomRight, 0.2)] {
            if let data = calibrationWindow.snapshot(on: screen, step: step, progress: progress) {
                try? data.write(to: URL(fileURLWithPath: "\(directory)/calibration-\(step).png"))
            }
        }
    }

    // Renders every settings page to a PNG for inspection.
    func writeSettingsSnapshots(to directory: String, page: Int = 0) {
        if page == 0 { openSettings() }
        status.tab = page
        refreshStatus(force: true)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { [self] in
            if let view = settingsWindow?.contentView, let rep = view.bitmapImageRepForCachingDisplay(in: view.bounds) {
                view.cacheDisplay(in: view.bounds, to: rep)
                try? rep.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: "\(directory)/settings\(page).png"))
            }
            if page < 5 {
                writeSettingsSnapshots(to: directory, page: page + 1)
            } else {
                exit(0)
            }
        }
    }

    // Renders each of the cursor's looks to PNGs for inspection. Moves nothing, clicks nothing.
    func writeCursorSnapshots(to directory: String) {
        var quiet = settings
        quiet.highlightAnimation = false
        overlay.apply(settings: quiet, force: true)
        let looks: [(String, CursorVisualState)] = [
            ("normal", CursorVisualState()),
            ("target", CursorVisualState(onTarget: true)),
            ("dwell", CursorVisualState(onTarget: true, dwell: 0.6)),
            ("drag", CursorVisualState(dragging: true)),
        ]
        let backgrounds: [(String, NSColor)] = [("dark", NSColor(white: 0.13, alpha: 1)), ("light", NSColor(white: 0.97, alpha: 1))]
        for (name, look) in looks {
            overlay.set(look)
            for (backgroundName, color) in backgrounds {
                if let data = overlay.snapshot(background: color) {
                    try? data.write(to: URL(fileURLWithPath: "\(directory)/\(name)-\(backgroundName).png"))
                }
            }
        }
    }
}

extension AppController: NSMenuDelegate {
    func menuNeedsUpdate(_ menu: NSMenu) {
        menu.removeAllItems()
        let toggle = NSMenuItem(title: active ? "退出交互模式" : "进入交互模式", action: #selector(menuToggle), keyEquivalent: "")
        toggle.target = self
        menu.addItem(toggle)

        let modes = NSMenu()
        for candidate in InteractionMode.allCases {
            let item = NSMenuItem(title: candidate.title, action: #selector(menuMode(_:)), keyEquivalent: "")
            item.target = self
            item.representedObject = candidate.rawValue
            item.state = candidate == mode ? .on : .off
            modes.addItem(item)
        }
        let modeItem = NSMenuItem(title: "模式：\(mode.title)", action: nil, keyEquivalent: "")
        modeItem.submenu = modes
        menu.addItem(modeItem)
        menu.addItem(.separator())

        for (title, selector) in [("定制校准…", #selector(menuGuided)), ("校准", #selector(menuCalibrate)), ("回中", #selector(menuRecenter)), ("设置…", #selector(openSettings))] {
            let item = NSMenuItem(title: title, action: selector, keyEquivalent: "")
            item.target = self
            menu.addItem(item)
        }
        menu.addItem(.separator())
        let quit = NSMenuItem(title: "退出 AirPoint", action: #selector(menuQuit), keyEquivalent: "")
        quit.target = self
        menu.addItem(quit)
    }
}

enum Log {
    private static let path = NSHomeDirectory() + "/Library/Logs/AirPoint/airpoint.log"
    private static let maxSize = 1_000_000

    static func start() {
        try? FileManager.default.createDirectory(atPath: (path as NSString).deletingLastPathComponent, withIntermediateDirectories: true)
        let size = (try? FileManager.default.attributesOfItem(atPath: path)[.size] as? Int) ?? 0
        if size > maxSize || !FileManager.default.fileExists(atPath: path) {
            FileManager.default.createFile(atPath: path, contents: nil)
        }
    }

    static func write(_ text: String) {
        guard let file = FileHandle(forWritingAtPath: path) else { return }
        defer { try? file.close() }
        _ = try? file.seekToEnd()
        file.write(Data("\(Date()) \(text)\n".utf8))
    }
}
