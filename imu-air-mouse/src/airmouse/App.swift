import AppKit
import ApplicationServices
import Foundation
import simd

@MainActor
final class AirMouseApp: NSObject, NSApplicationDelegate {
    private enum Phase { case ready, reference, lift, screenCenter, screenCorners, learnSnap, arming, active }
    private struct ScreenCalibration: Codable {
        let source: String
        let displayID: UInt32
        let mapping: ScreenMapping
    }

    private let studioURL = URL(string: "http://127.0.0.1:8777/")!
    private let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 610, height: 430),
        styleMask: [.titled, .closable, .miniaturizable], backing: .buffered, defer: false)
    private let connectionLabel = NSTextField(labelWithString: "正在连接 IMU Studio")
    private let instruction = NSTextField(wrappingLabelWithString: "")
    private let calibrateButton = NSButton(title: "校准方向", target: nil, action: nil)
    private let screenButton = NSButton(title: "校准屏幕", target: nil, action: nil)
    private let recenterButton = NSButton(title: "回到中心", target: nil, action: nil)
    private let snapButton = NSButton(title: "录入响指", target: nil, action: nil)
    private let snapToggle = NSButton(checkboxWithTitle: "敲表体左右键", target: nil, action: nil)
    private let rollToggle = NSButton(checkboxWithTitle: "横滚左右键", target: nil, action: nil)
    private let modePicker = NSSegmentedControl(labels: ["相对移动", "屏幕指向", "手势翻页"],
        trackingMode: .selectOne, target: nil, action: nil)
    private let pageTarget = NSPopUpButton()
    private let startButton = NSButton(title: "开始控制", target: nil, action: nil)
    private let stopButton = NSButton(title: "停止", target: nil, action: nil)
    private let sensitivity = NSSlider(value: 1, minValue: 0.35, maxValue: 2.25, target: nil, action: nil)
    private let sensitivityLabel = NSTextField(labelWithString: "1.00×")
    private var statusItem: NSStatusItem?
    private var localEscape: Any?
    private var globalEscape: Any?

    private var phase: Phase = .ready
    private var source: String?
    private var downAxis: Vector?
    private var motion: PointerMotion?
    private var stillCalibration = StillCalibration()
    private var wristTilt: WristTiltCalibration?
    private var screenCalibration: ScreenCalibration?
    private var screenTracker: AimTracker?
    private var screenHold = AimHold()
    private var centerReference: (gravity: Vector, bias: Vector)?
    private var screenOverlay: TargetOverlay?
    private var screenDisplayID: UInt32?
    private var screenSampleStart = 0.0
    private var screenCorners: [Vector] = []
    private var screenPosition: SIMD2<Double>?
    private var snapDetector = SnapDetector()
    private var tapDetector = TapDetector()
    private var pendingTap: DispatchWorkItem?
    private var snapTraining: [SnapSignature] = []
    private var snapTemplates: [SnapSignature] = []
    private var snapPosition: CGPoint?
    private var rollClick: RollClick?
    private var pageTurn: PageTurn?
    private var lastSample: ImuSample?
    private var lastArrival = 0.0
    private var phaseDeadline = 0.0
    private var residual = SIMD2<Double>.zero
    private var linkOnline = false
    private var settings: UserDefaults { .standard }

    func applicationDidFinishLaunching(_ notification: Notification) {
        buildWindow()
        buildMenu()
        setPhase(.ready, message: "在 Studio 连接六轴设备，然后校准左手腕方向。")
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        Task { await receiveSamples() }
        Task { await watchConnection() }
    }

    private func buildWindow() {
        window.title = "IMU 空鼠"
        window.isReleasedWhenClosed = false
        let view = NSView()
        window.contentView = view

        let heading = NSTextField(labelWithString: "IMU 空鼠")
        heading.font = .systemFont(ofSize: 31, weight: .semibold)
        connectionLabel.font = .monospacedSystemFont(ofSize: 12, weight: .medium)
        connectionLabel.textColor = .secondaryLabelColor

        let controls = NSStackView(views: [calibrateButton, screenButton, startButton, recenterButton, stopButton])
        controls.spacing = 9
        let openStudio = NSButton(title: "打开 IMU Studio", target: self, action: #selector(showStudio))
        for (button, action) in [(calibrateButton, #selector(beginCalibration)),
            (screenButton, #selector(beginScreenCalibration)), (snapButton, #selector(beginSnapTraining)),
            (recenterButton, #selector(recenterScreen)),
            (startButton, #selector(beginControl)), (stopButton, #selector(stopControl))] {
            button.target = self
            button.action = action
            button.bezelStyle = .rounded
            button.controlSize = .large
        }
        startButton.keyEquivalent = "\r"
        let savedMode = settings.object(forKey: "controlMode") as? Int ?? (settings.bool(forKey: "screenMode") ? 1 : 0)
        modePicker.selectedSegment = (0...2).contains(savedMode) ? savedMode : 0
        modePicker.target = self
        modePicker.action = #selector(settingsChanged)
        snapToggle.target = self
        snapToggle.action = #selector(settingsChanged)
        snapToggle.state = settings.bool(forKey: "snapEnabled") ? .on : .off
        rollToggle.target = self
        rollToggle.action = #selector(settingsChanged)
        rollToggle.state = (settings.object(forKey: "rollClicks") as? Bool ?? true) ? .on : .off
        pageTarget.addItems(withTitles: ["演示翻页", "浏览器标签"])
        pageTarget.selectItem(at: settings.integer(forKey: "pageTarget") == 1 ? 1 : 0)
        pageTarget.target = self
        pageTarget.action = #selector(settingsChanged)
        pageTarget.setAccessibilityLabel("翻页目标")
        let modes = NSStackView(views: [modePicker, rollToggle, snapButton, snapToggle, pageTarget])
        modes.spacing = 12

        sensitivity.target = self
        sensitivity.action = #selector(changeSensitivity)
        if let saved = settings.object(forKey: "sensitivity") as? Double, saved.isFinite {
            sensitivity.doubleValue = min(sensitivity.maxValue, max(sensitivity.minValue, saved))
        }
        sensitivity.setAccessibilityLabel("光标灵敏度")
        updateSensitivityLabel()
        let gain = NSStackView(views: [NSTextField(labelWithString: "灵敏度"), sensitivity, sensitivityLabel])
        gain.spacing = 12
        sensitivity.widthAnchor.constraint(equalToConstant: 192).isActive = true
        sensitivityLabel.font = .monospacedDigitSystemFont(ofSize: 13, weight: .medium)

        instruction.font = .systemFont(ofSize: 17, weight: .medium)
        instruction.maximumNumberOfLines = 3
        let hint = NSTextField(wrappingLabelWithString: "按 Esc 或菜单栏「停用」停止。屏幕指向漂移时，可从菜单栏重新对准中心。")
        hint.font = .systemFont(ofSize: 12)
        hint.textColor = .secondaryLabelColor
        let stack = NSStackView(views: [heading, connectionLabel, NSBox(), instruction, controls, modes, gain, hint, openStudio])
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 13
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        let rule = stack.arrangedSubviews[2] as! NSBox
        rule.boxType = .separator
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 26),
            stack.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -26),
            stack.topAnchor.constraint(equalTo: view.topAnchor, constant: 24),
            instruction.widthAnchor.constraint(equalTo: stack.widthAnchor),
            hint.widthAnchor.constraint(equalTo: stack.widthAnchor),
            rule.widthAnchor.constraint(equalTo: stack.widthAnchor)
        ])
    }

    private func buildMenu() {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        item.button?.title = "IMU"
        let menu = NSMenu()
        for (title, action, key) in [("显示 IMU 空鼠", #selector(showWindow), ""),
                                     ("屏幕指向回中", #selector(recenterScreen), ""),
                                     ("停用光标控制", #selector(stopControl), ""),
                                     ("退出 IMU 空鼠", #selector(quit), "q")] {
            let entry = NSMenuItem(title: title, action: action, keyEquivalent: key)
            entry.target = self
            menu.addItem(entry)
        }
        item.menu = menu
        statusItem = item

        let mainMenu = NSMenu()
        let appItem = NSMenuItem()
        let appMenu = NSMenu()
        let quitItem = NSMenuItem(title: "退出 IMU 空鼠", action: #selector(quit), keyEquivalent: "q")
        quitItem.target = self
        appMenu.addItem(quitItem)
        appItem.submenu = appMenu
        mainMenu.addItem(appItem)
        NSApp.mainMenu = mainMenu
    }

    @objc private func showWindow() {
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    @objc private func showStudio() { NSWorkspace.shared.open(studioURL) }
    @objc private func quit() { NSApp.terminate(nil) }
    @objc private func changeSensitivity() {
        settings.set(sensitivity.doubleValue, forKey: "sensitivity")
        updateSensitivityLabel()
    }

    private func updateSensitivityLabel() {
        sensitivityLabel.stringValue = String(format: "%.2f×", sensitivity.doubleValue)
    }

    private func setPhase(_ phase: Phase, message: String) {
        self.phase = phase
        instruction.stringValue = message
        phaseDeadline = ProcessInfo.processInfo.systemUptime + 28
        statusItem?.button?.title = phase == .active ? "IMU ●" : "IMU"
        updateControls()
    }

    private func updateControls() {
        let idle = phase == .ready
        let pages = modePicker.selectedSegment == 2
        calibrateButton.isHidden = pages
        screenButton.isHidden = pages
        recenterButton.isHidden = pages
        rollToggle.isHidden = pages
        snapButton.isHidden = true  // 敲表体不再需要预先录入
        snapToggle.isHidden = pages
        pageTarget.isHidden = !pages
        pageTarget.isEnabled = idle
        calibrateButton.isEnabled = idle && linkOnline
        screenButton.isEnabled = idle && linkOnline
        snapButton.isEnabled = idle && linkOnline
        snapToggle.isEnabled = idle
        rollToggle.isEnabled = idle
        modePicker.isEnabled = idle
        sensitivity.isEnabled = modePicker.selectedSegment == 0
        let calibrated = pages || (modePicker.selectedSegment == 0 ? downAxis != nil : screenCalibration != nil)
        startButton.isEnabled = idle && linkOnline && calibrated
        recenterButton.isEnabled = phase == .active && linkOnline
        stopButton.isEnabled = phase != .ready
    }

    @objc private func settingsChanged() {
        settings.set(modePicker.selectedSegment, forKey: "controlMode")
        settings.set(pageTarget.indexOfSelectedItem, forKey: "pageTarget")
        settings.set(snapToggle.state == .on, forKey: "snapEnabled")
        settings.set(rollToggle.state == .on, forKey: "rollClicks")
        updateControls()
    }

    private func displayID(for screen: NSScreen) -> UInt32? {
        (screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value
    }

    @objc private func beginScreenCalibration() {
        guard linkOnline, phase == .ready, let screen = window.screen ?? NSScreen.main,
              let id = displayID(for: screen) else { return }
        localEscape = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
            switch event.keyCode {
            case 53: self?.stopControl()
            case 49, 36:
                if !event.isARepeat { self?.confirmScreenPoint() }
            default: return event
            }
            return nil
        }
        screenDisplayID = id
        screenCorners = []
        screenSampleStart = ProcessInfo.processInfo.systemUptime + 1
        screenHold = AimHold()
        centerReference = nil
        screenOverlay = TargetOverlay(screen: screen)
        showScreenTarget(index: 0, progress: 0)
        setPhase(.screenCenter, message: "用左手腕对准屏幕中心，停住一秒。")
    }

    @objc private func beginSnapTraining() {
        guard linkOnline, phase == .ready else { return }
        snapDetector = SnapDetector()
        tapDetector = TapDetector()
        snapTraining = []
        setPhase(.learnSnap, message: "保持左前臂稳定，用戴手表的左手打响指。录入 0 / 3。")
    }

    @objc private func beginCalibration() {
        guard linkOnline, phase == .ready else { return }
        stillCalibration = StillCalibration()
        setPhase(.reference, message: "左手手心朝下，前臂朝向屏幕。可以把前臂靠在桌上，静止约一秒。")
    }

    @objc private func beginControl() {
        guard startButton.isEnabled else { return }
        if !AXIsProcessTrusted() {
            let options = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
            _ = AXIsProcessTrustedWithOptions(options)
            instruction.stringValue = "请在「系统设置 → 隐私与安全性 → 辅助功能」允许 IMU 空鼠，然后再点「开始控制」。"
            return
        }
        guard installStopMonitors() else {
            instruction.stringValue = "未能启用 Esc 停止键。请确认辅助功能权限后重新打开应用。"
            return
        }
        prepareToAim()
    }

    private var centerAfterReset = false

    private func prepareToAim(recenter: Bool = false) {
        let screenMode = modePicker.selectedSegment == 1
        stillCalibration = StillCalibration(minimumHold: screenMode ? 1 : 0.85)
        screenPosition = nil
        snapDetector = SnapDetector()
        tapDetector = TapDetector()
        snapPosition = nil
        centerAfterReset = recenter
        let message = recenter ? "保持当前手腕姿势一秒，设为新的屏幕中心。"
            : screenMode ? "对准校准过的屏幕中心，静止一秒后开始指向。"
            : "保持板子静止约一秒，完成校零后开始控制。"
        setPhase(.arming, message: message)
    }

    @objc private func recenterScreen() {
        guard phase == .active, linkOnline, modePicker.selectedSegment != 2 else { return }
        prepareToAim(recenter: true)
    }

    private func installStopMonitors() -> Bool {
        localEscape = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
            guard event.keyCode == 53 else { return event }
            self?.stopControl()
            return nil
        }
        globalEscape = NSEvent.addGlobalMonitorForEvents(matching: .keyDown) { [weak self] event in
            if event.keyCode == 53 { self?.stopControl() }
        }
        if localEscape != nil && globalEscape != nil { return true }
        removeStopMonitors()
        return false
    }

    private func removeStopMonitors() {
        if let localEscape { NSEvent.removeMonitor(localEscape) }
        if let globalEscape { NSEvent.removeMonitor(globalEscape) }
        localEscape = nil
        globalEscape = nil
    }

    @objc private func stopControl() { stop(with: "控制已停止。") }

    private func stop(with message: String) {
        removeStopMonitors()
        motion = nil
        screenOverlay?.close()
        screenOverlay = nil
        screenTracker = nil
        rollClick = nil
        pageTurn = nil
        snapPosition = nil
        residual = .zero
        setPhase(.ready, message: message)
    }

    private func loadWristAxis(for source: String) -> Vector? {
        guard let stored = settings.dictionary(forKey: "wristAxis"),
              stored["source"] as? String == source,
              let down = stored["down"] as? [Double], down.count == 3,
              down.allSatisfy(\.isFinite) else { return nil }
        let axis = Vector(down[0], down[1], down[2])
        guard simd_length(axis) > 0.9 else { return nil }
        return simd_normalize(axis)
    }

    private func receiveSamples() async {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = 9
        configuration.timeoutIntervalForResource = 86_400
        let session = URLSession(configuration: configuration)
        let decoder = JSONDecoder()
        let url = studioURL.appendingPathComponent("events")
        while !Task.isCancelled {
            do {
                let (bytes, response) = try await session.bytes(from: url)
                guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
                for try await line in bytes.lines where line.hasPrefix("data: ") {
                    guard let state = try? decoder.decode(ImuState.self, from: Data(line.dropFirst(6).utf8)) else { continue }
                    accept(state)
                }
            } catch {
                connectionLabel.stringValue = "IMU Studio 服务暂不可用"
            }
            invalidateLink(message: "数据连接中断，光标控制已停用。")
            try? await Task.sleep(nanoseconds: 800_000_000)
        }
    }

    private func watchConnection() async {
        while !Task.isCancelled {
            try? await Task.sleep(nanoseconds: 100_000_000)
            let now = ProcessInfo.processInfo.systemUptime
            if linkOnline && now - lastArrival > 0.4 {
                invalidateLink(message: "六轴数据超时，光标控制已停用。")
                connectionLabel.stringValue = "等待新的六轴数据"
            }
            if phase != .ready && phase != .active && now > phaseDeadline {
                stop(with: "校准超时。请把板子拿稳后重新开始。")
            }
        }
    }

    private func invalidateLink(message: String) {
        linkOnline = false
        lastSample = nil
        if phase != .ready && phase != .screenCenter && phase != .screenCorners { stop(with: message) }
        updateControls()
    }

    private func accept(_ state: ImuState) {
        guard let sample = state.sample(now: Date().timeIntervalSince1970) else {
            connectionLabel.stringValue = state.connected ? "等待有效六轴数据" : "等待 Studio 连接设备"
            invalidateLink(message: "六轴数据不可用，光标控制已停用。")
            return
        }
        let now = ProcessInfo.processInfo.systemUptime
        if source != sample.source {
            if phase != .ready { stop(with: "数据源已切换，光标控制已停用。") }
            source = sample.source
            downAxis = loadWristAxis(for: sample.source)
            screenCalibration = (settings.data(forKey: "screenCalibration")
                .flatMap { try? JSONDecoder().decode(ScreenCalibration.self, from: $0) })
                .flatMap { $0.source == sample.source ? $0 : nil }
            snapTemplates = (settings.dictionary(forKey: "snapProfiles")?[sample.source] as? Data)
                .flatMap { try? JSONDecoder().decode([SnapSignature].self, from: $0) } ?? []
            lastSample = nil
            if downAxis == nil { instruction.stringValue = "六轴已连接。戴好手表后，点击「校准方向」。" }
        }
        if let lastSample, sample.timestamp <= lastSample.timestamp { return }
        let elapsed = lastSample.map { sample.interval(since: $0) } ?? 0
        lastSample = sample
        lastArrival = now
        updateLinkLabel(mode: state.mode)
        process(sample, elapsed: elapsed)
    }

    private func updateLinkLabel(mode: String?) {
        let label = "六轴已连接 · " + (mode?.uppercased() ?? "IMU STUDIO")
        if connectionLabel.stringValue != label { connectionLabel.stringValue = label }
        if !linkOnline {
            linkOnline = true
            updateControls()
        }
    }

    private func process(_ sample: ImuSample, elapsed: Double) {
        switch phase {
        case .ready:
            return
        case .reference, .arming:
            guard let reference = stillCalibration.push(sample) else { return }
            if phase == .reference {
                wristTilt = WristTiltCalibration(gravity: reference.gravity, bias: reference.bias)
                setPhase(.lift, message: "用手肘当支点，抬起整个左前臂，让表面跟着上仰。抬到 8° 以上后停一下。")
            } else if modePicker.selectedSegment == 2 {
                pageTurn = PageTurn(gravity: reference.gravity, bias: reference.bias)
                setPhase(.active, message: "翻页已开启。切到目标窗口，左转上一页，右转下一页，回正后再翻。")
            } else if modePicker.selectedSegment == 1, let calibration = screenCalibration {
                guard NSScreen.screens.contains(where: { displayID(for: $0) == calibration.displayID }) else {
                    stop(with: "找不到原先校准的屏幕。请重新校准屏幕。")
                    return
                }
                screenTracker = AimTracker(bias: reference.bias, initialGravity: reference.gravity)
                rollClick = RollClick(axis: simd_cross(calibration.mapping.right, calibration.mapping.down),
                                      bias: reference.bias)
                centerCursor(on: calibration.displayID)
                setPhase(.active, message: "屏幕指向已开启。按 Esc 停止。")
            } else if let downAxis {
                motion = PointerMotion(downAxis: downAxis, bias: reference.bias, gravity: reference.gravity)
                let rollAxis = simd_cross(downAxis, reference.gravity)
                rollClick = simd_length(rollAxis) > 0.15 ? RollClick(axis: rollAxis, bias: reference.bias) : nil
                residual = .zero
                if centerAfterReset, let screen = window.screen ?? NSScreen.main,
                   let id = displayID(for: screen) { centerCursor(on: id) }
                setPhase(.active, message: "光标控制已开启。按 Esc 停止。")
            }
        case .lift:
            guard let calibrated = wristTilt?.push(sample) else {
                if let degrees = wristTilt?.degrees {
                    let message = "用手肘当支点，抬起整个左前臂，抬到 8° 以上后停一下。当前 \(Int(degrees))°。"
                    if instruction.stringValue != message { instruction.stringValue = message }
                }
                return
            }
            downAxis = calibrated
            settings.set(["source": sample.source, "down": [calibrated.x, calibrated.y, calibrated.z]], forKey: "wristAxis")
            setPhase(.ready, message: "左手腕方向已保存。把前臂放回起始姿势，点击「开始控制」。")
        case .screenCenter:
            guard ProcessInfo.processInfo.systemUptime >= screenSampleStart else { return }
            let magnitude = simd_length(sample.acceleration)
            let speed = simd_length(sample.angularRate)
            if (0.65...1.45).contains(magnitude), speed < 20 {
                let recent = centerReference ?? (sample.acceleration, sample.angularRate)
                centerReference = (
                    recent.gravity + (sample.acceleration - recent.gravity) * 0.18,
                    recent.bias + (sample.angularRate - recent.bias) * 0.13
                )
                if screenHold.push(simd_normalize(sample.acceleration), time: sample.timestamp, speed: speed) {
                    confirmScreenPoint()
                    return
                }
            }
            showScreenTarget(index: 0, progress: screenHold.progress)
        case .screenCorners:
            processScreenCorner(sample, elapsed: elapsed)
        case .learnSnap:
            processSnapTraining(sample)
        case .active:
            guard elapsed >= 0, elapsed <= 0.15 else {
                stop(with: "传感器时间中断，光标控制已停用。")
                return
            }
            if modePicker.selectedSegment == 2 {
                if let direction = pageTurn?.push(sample, elapsed: elapsed) { postPageTurn(direction) }
                return
            }
            let rollSide = rollToggle.state == .on ? rollClick?.push(sample, elapsed: elapsed) : nil
            let rolling = rollToggle.state == .on && rollClick?.suppressPointer == true
            if rolling {
                tapDetector = TapDetector()
                snapPosition = nil
            }
            if let rollSide, let position = CGEvent(source: nil)?.location {
                _ = postClick(rollSide, at: position)
            }
            let click = rolling ? false : processSnapClick(sample)
            if modePicker.selectedSegment == 1 {
                screenTracker?.push(sample, elapsed: elapsed, lockStill: true)
                if !rolling, !click, !tapDetector.trackingImpulse { pointAtScreen(elapsed: elapsed) }
            } else if let delta = motion?.move(sample, elapsed: elapsed, sensitivity: sensitivity.doubleValue),
                      !rolling, !click, !tapDetector.trackingImpulse {
                moveCursor(delta)
            }
        }
    }

    private func postPageTurn(_ direction: PageDirection) {
        guard NSWorkspace.shared.frontmostApplication?.processIdentifier != ProcessInfo.processInfo.processIdentifier else { return }
        let tabs = pageTarget.indexOfSelectedItem == 1
        let key: CGKeyCode = tabs ? 48 : direction == .previous ? 123 : 124
        let flags: CGEventFlags = tabs
            ? (direction == .previous ? [.maskControl, .maskShift] : .maskControl)
            : []
        guard let down = CGEvent(keyboardEventSource: nil, virtualKey: key, keyDown: true),
              let up = CGEvent(keyboardEventSource: nil, virtualKey: key, keyDown: false) else { return }
        down.flags = flags
        up.flags = flags
        down.post(tap: .cghidEventTap)
        up.post(tap: .cghidEventTap)
    }

    private func showScreenTarget(index: Int, progress: Double) {
        let names = ["屏幕中心", "左上角", "右上角", "右下角", "左下角",
                     "向右转到舒适极限", "向左转到舒适极限"]
        let point = index == 0 ? SIMD2(0.5, 0.5) : ScreenMapping.targets[index - 1]
        let hint = index > 4 ? "转到舒适极限，停 1 秒或按空格录入    Esc 取消"
            : "对准标记，停 1 秒或按空格录入    Esc 取消"
        screenOverlay?.show(point: point, title: "\(index + 1) / 7    \(names[index])",
                            hint: hint, progress: progress)
    }

    private func processScreenCorner(_ sample: ImuSample, elapsed: Double) {
        guard elapsed >= 0, elapsed < 0.12 else { return }
        screenTracker?.push(sample, elapsed: elapsed)
        guard let tracker = screenTracker else { return }
        let index = screenCorners.count + 1
        let rotation = tracker.rotation
        let lastCorner = screenCorners.last ?? .zero
        guard simd_distance(rotation, lastCorner) >= 0.035 else {
            showScreenTarget(index: index, progress: 0)
            return
        }
        let complete = screenHold.push(rotation, time: sample.timestamp,
                                       speed: simd_length(sample.angularRate - tracker.bias))
        showScreenTarget(index: index, progress: screenHold.progress)
        if complete { recordScreenCorner(rotation) }
    }

    private func confirmScreenPoint() {
        guard linkOnline, let sample = lastSample else { return }
        if phase == .screenCenter {
            let reference = centerReference ?? (sample.acceleration, Vector.zero)
            guard simd_length(reference.gravity) > 0.5 else { return }
            screenTracker = AimTracker(bias: reference.bias, initialGravity: reference.gravity)
            screenHold = AimHold()
            setPhase(.screenCorners, message: "依次对准四个角，再录入向右和向左的最大转幅。")
            showScreenTarget(index: 1, progress: 0)
        } else if phase == .screenCorners, let rotation = screenTracker?.rotation {
            guard simd_distance(rotation, screenCorners.last ?? .zero) > 0.025 else {
                screenOverlay?.show(point: ScreenMapping.targets[screenCorners.count],
                    title: "方向变化太小", hint: "朝目标转动手腕后再按空格", progress: 0)
                return
            }
            recordScreenCorner(rotation)
        }
    }

    private func recordScreenCorner(_ rotation: Vector) {
        screenCorners.append(rotation)
        if screenCorners.count < ScreenMapping.targets.count {
            screenHold = AimHold()
            phaseDeadline = ProcessInfo.processInfo.systemUptime + 60
            showScreenTarget(index: screenCorners.count + 1, progress: 0)
            return
        }
        guard let source, let screenDisplayID, let mapping = ScreenMapping(recorded: screenCorners) else {
            screenCorners.removeLast(2)
            screenHold = AimHold()
            phaseDeadline = ProcessInfo.processInfo.systemUptime + 60
            screenOverlay?.show(point: ScreenMapping.targets[4], title: "请重录左右转幅",
                hint: "中心和四角已保留。水平向右转到极限后按空格。", progress: 0)
            return
        }
        let calibration = ScreenCalibration(source: source, displayID: screenDisplayID, mapping: mapping)
        screenCalibration = calibration
        if let encoded = try? JSONEncoder().encode(calibration) {
            settings.set(encoded, forKey: "screenCalibration")
        }
        modePicker.selectedSegment = 1
        settingsChanged()
        let left = Int((mapping.leftReach * 180 / .pi).rounded())
        let right = Int((mapping.rightReach * 180 / .pi).rounded())
        stop(with: "已保存。左 \(left)°、右 \(right)° 均对应半屏。点「开始控制」，对准中心停一秒。")
    }

    private func centerCursor(on display: UInt32) {
        let bounds = CGDisplayBounds(display)
        postMove(CGPoint(x: bounds.midX, y: bounds.midY))
    }

    private func pointAtScreen(elapsed: Double) {
        guard elapsed > 0, let tracker = screenTracker, let calibration = screenCalibration else { return }
        guard NSScreen.screens.contains(where: { displayID(for: $0) == calibration.displayID }) else {
            stop(with: "校准的屏幕已断开，光标控制已停用。")
            return
        }
        let requested = calibration.mapping.position(of: tracker.rotation)
        let previous = screenPosition ?? requested
        guard screenPosition == nil || simd_distance(requested, previous) > 0.0035 else { return }
        let position = previous + (requested - previous) * (-expm1(-elapsed / 0.075))
        screenPosition = position
        let bounds = CGDisplayBounds(calibration.displayID)
        postMove(CGPoint(x: bounds.minX + position.x * (bounds.width - 1),
                         y: bounds.minY + position.y * (bounds.height - 1)))
    }

    private func processSnapTraining(_ sample: ImuSample) {
        guard let impulse = snapDetector.push(sample), let source else { return }
        snapTraining.append(impulse)
        let count = snapTraining.count
        if count < 3 {
            phaseDeadline = ProcessInfo.processInfo.systemUptime + 28
            instruction.stringValue = "录入 \(count) / 3。停半秒再打下一次。"
            NSSound(named: "Tink")?.play()
            return
        }
        let consistent = snapTraining.enumerated().compactMap { i, signature in
            snapTraining.enumerated().contains { j, other in i != j && signature.matches(other) } ? signature : nil
        }
        guard consistent.count >= 2 else {
            stop(with: "这三次响指的信号差别太大。前臂靠桌保持稳定，再录入一次。")
            return
        }
        snapTemplates = consistent
        if let encoded = try? JSONEncoder().encode(consistent) {
            var profiles = settings.dictionary(forKey: "snapProfiles") ?? [:]
            profiles[source] = encoded
            settings.set(profiles, forKey: "snapProfiles")
        }
        snapToggle.state = .on
        settingsChanged()
        stop(with: "响指已录入。开启光标控制后，打响指即可点击左键。")
    }

    /// 敲表体：单击左键、双击右键。单击会等 0.22 秒再发，好让"第二下"能变成右键。
    private func processSnapClick(_ sample: ImuSample) -> Bool {
        guard snapToggle.state == .on else { return false }
        let wasTracking = tapDetector.trackingImpulse
        let kind = tapDetector.push(sample)
        if !wasTracking, tapDetector.trackingImpulse { snapPosition = CGEvent(source: nil)?.location }
        guard let kind else {
            if !tapDetector.trackingImpulse { snapPosition = nil }
            return tapDetector.trackingImpulse
        }
        let position = snapPosition ?? CGEvent(source: nil)?.location
        snapPosition = nil
        guard let position else { return true }
        switch kind {
        case .single:
            pendingTap?.cancel()
            let work = DispatchWorkItem { [weak self] in
                guard let self, self.phase == .active else { return }
                _ = self.postClick(.left, at: position)
                self.pendingTap = nil
            }
            pendingTap = work
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.22, execute: work)
        case .double:
            pendingTap?.cancel()
            pendingTap = nil
            _ = postClick(.right, at: position)
        }
        return true
    }

    private func postClick(_ side: RollClickSide, at position: CGPoint) -> Bool {
        let right = side == .right
        let button: CGMouseButton = right ? .right : .left
        guard let down = CGEvent(mouseEventSource: nil, mouseType: right ? .rightMouseDown : .leftMouseDown,
                                 mouseCursorPosition: position, mouseButton: button),
              let up = CGEvent(mouseEventSource: nil, mouseType: right ? .rightMouseUp : .leftMouseUp,
                               mouseCursorPosition: position, mouseButton: button) else { return false }
        down.setIntegerValueField(.mouseEventClickState, value: 1)
        up.setIntegerValueField(.mouseEventClickState, value: 1)
        down.post(tap: .cghidEventTap)
        up.post(tap: .cghidEventTap)
        return true
    }

    private func moveCursor(_ delta: SIMD2<Double>) {
        guard let current = CGEvent(source: nil)?.location else { return }
        residual += delta
        let dx = residual.x.rounded(.towardZero)
        let dy = residual.y.rounded(.towardZero)
        guard dx != 0 || dy != 0 else { return }
        residual -= SIMD2(dx, dy)
        let candidate = CGPoint(x: current.x + dx, y: current.y + dy)
        let displays = NSScreen.screens.compactMap { screen -> CGRect? in
            guard let id = screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber else { return nil }
            return CGDisplayBounds(id.uint32Value)
        }
        let position = displays.map { frame in
            CGPoint(x: min(frame.maxX - 1, max(frame.minX, candidate.x)),
                    y: min(frame.maxY - 1, max(frame.minY, candidate.y)))
        }.min { first, second in
            hypot(first.x - candidate.x, first.y - candidate.y)
                < hypot(second.x - candidate.x, second.y - candidate.y)
        } ?? candidate
        guard position != current else { return }
        postMove(position)
    }

    private func postMove(_ position: CGPoint) {
        CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: position,
                mouseButton: .left)?.post(tap: .cghidEventTap)
    }
}

@main
struct Main {
    @MainActor
    static func main() {
        let app = NSApplication.shared
        app.setActivationPolicy(.regular)
        let controller = AirMouseApp()
        app.delegate = controller
        app.run()
    }
}
