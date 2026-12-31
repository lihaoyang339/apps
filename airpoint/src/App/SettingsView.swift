import AppKit
import CoreGraphics
import SwiftUI

struct SliderRow: View {
    let title: String
    @Binding var value: Double
    let range: ClosedRange<Double>
    var format = "%.2f"
    var unit = ""

    var body: some View {
        HStack {
            Text(title).frame(width: 130, alignment: .leading)
            Slider(value: $value, in: range)
            Text(String(format: format, value) + unit)
                .monospacedDigit()
                .foregroundColor(.secondary)
                .frame(width: 76, alignment: .trailing)
        }
    }
}

struct StatusRow: View {
    let title: String
    let ok: Bool
    let detail: String

    var body: some View {
        HStack(spacing: 8) {
            Circle().fill(ok ? Color.green : Color.orange).frame(width: 8, height: 8)
            Text(title).frame(width: 130, alignment: .leading)
            Text(detail).foregroundColor(.secondary)
            Spacer()
        }
    }
}

struct SettingsView: View {
    @ObservedObject var manager: SettingsManager
    @ObservedObject var status: AppStatus
    let controller: AppController
    let recorder = KeyRecorder()

    var body: some View {
        TabView(selection: $status.tab) {
            statusTab.tabItem { Text("设备状态") }.tag(0)
            sensitivityTab.tabItem { Text("灵敏度") }.tag(1)
            ringTab.tabItem { Text("戒指") }.tag(2)
            cursorTab.tabItem { Text("光标") }.tag(3)
            calibrationTab.tabItem { Text("校准") }.tag(4)
            BindingsTab(manager: manager, controller: controller, recorder: recorder).tabItem { Text("模式与快捷键") }.tag(5)
        }
        .formStyle(.grouped)
        .padding(12)
        .frame(width: 660, height: 600)
    }

    private var statusTab: some View {
        Form {
            Section("设备") {
                StatusRow(title: "AirPods 头部追踪", ok: status.motionAvailable,
                          detail: status.motionAvailable ? "这副耳机或系统支持（权限：\(status.motionPermission)）" : "不可用，或没有戴支持的 AirPods")
                StatusRow(title: "AirPods 数据", ok: status.airpodsStreaming,
                          detail: status.airpodsStreaming ? "正在更新" : "没有数据，请把两只耳机都戴好")
                StatusRow(title: "BS Ring 软件", ok: status.bridgeUp, detail: status.bridgeUp ? "已连通" : "没有运行，戒指暂时用不了")
                StatusRow(title: "戒指连接", ok: status.ringConnected, detail: status.ringConnected ? "已连接" : "未连接，手机蓝牙开着可能被抢走")
                StatusRow(title: "戒指数据", ok: status.ringSignal, detail: status.ringSignal ? "手势通道正常" : "手势通道未就绪")
            }
            Section("权限") {
                StatusRow(title: "辅助功能", ok: status.accessibility,
                          detail: status.accessibility ? "已授权" : "未授权：无法移动光标、点击或识别按钮")
                if !status.accessibility {
                    Button("打开系统设置") {
                        NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility")!)
                    }
                }
            }
            Section("交互") {
                HStack {
                    Button(status.active ? "退出交互模式" : "进入交互模式") { controller.toggleActive() }
                    Button("校准") { controller.calibrate() }
                    Button("回中") { controller.recenter() }
                }
                if !status.paused.isEmpty {
                    Text(status.paused).foregroundColor(.orange)
                }
            }
        }
    }

    private var sensitivityTab: some View {
        Form {
            Section("头部控制（改动立即生效）") {
                SliderRow(title: "水平灵敏度", value: $manager.settings.horizontalSensitivity, range: 0.2...3)
                SliderRow(title: "垂直灵敏度", value: $manager.settings.verticalSensitivity, range: 0.2...3)
                SliderRow(title: "光标平滑", value: $manager.settings.smoothing, range: 0...1)
                SliderRow(title: "防抖强度", value: $manager.settings.deadbandScale, range: 0.3...2.5, format: "%.1f", unit: " 倍")
                SliderRow(title: "最大移动速度", value: $manager.settings.maxSpeed, range: 500...6000, format: "%.0f", unit: " pt/s")
                SliderRow(title: "目标吸附强度", value: $manager.settings.snapStrength, range: 0...1)
                SliderRow(title: "手动后头部让路", value: $manager.settings.handYield, range: 0.2...3, format: "%.1f", unit: " 秒")
                Toggle("上下反转", isOn: $manager.settings.invertVertical)
            }
            Section("回中方式") {
                Picker("回中时", selection: $manager.settings.recenterStyle) {
                    ForEach(RecenterStyle.allCases) { Text($0.title).tag($0) }
                }
            }
        }
    }

    private var ringTab: some View {
        Form {
            Section("误触保护") {
                Picker("保护强度", selection: $manager.settings.guardLevel) {
                    Text("关闭").tag(0)
                    Text("标准（0.5 秒内用过键鼠不算）").tag(1)
                    Text("严格（1 秒内用过键鼠不算）").tag(2)
                }
                SliderRow(title: "动作冷却", value: $manager.settings.cooldown, range: 0...3, format: "%.1f", unit: " 秒")
                SliderRow(title: "目标稳定时间", value: $manager.settings.stableTime, range: 0...0.6, unit: " 秒")
                Text("戒指的手势在戒指内部识别，Mac 只收到“发生了一次”，所以识别灵敏度本身没法调；这里调的是什么情况下接受它。")
                    .font(.caption).foregroundColor(.secondary)
            }
            Section("悬停确认（戒指失灵时的备用方案）") {
                Toggle("开启悬停确认", isOn: $manager.settings.dwellEnabled)
                Toggle("只在戒指断开时启用", isOn: $manager.settings.dwellOnlyWithoutRing)
                SliderRow(title: "悬停时间", value: $manager.settings.dwellTime, range: 0.5...2.5, unit: " 秒")
                Text("关闭窗口、删除、退出这类按钮永远不会被悬停点击，只能用戒指确认。")
                    .font(.caption).foregroundColor(.secondary)
            }
            Section("光标不在目标上时，手势按手的姿态决定") {
                actionPicker(.palmDown, $manager.settings.palmDownAction)
                actionPicker(.sideways, $manager.settings.sidewaysAction)
                actionPicker(.palmUp, $manager.settings.palmUpAction)
            }
            Section("进入交互模式") {
                Toggle("待机时掌心朝下做手势进入", isOn: $manager.settings.ringEntry)
                Text("打开后，待机时每次手势都要多读约 1 秒姿态，戒指灯会闪一下。姿态在 BS Ring 里录制和重录。")
                    .font(.caption).foregroundColor(.secondary)
            }
        }
    }

    private func actionPicker(_ posture: RingPosture, _ selection: Binding<OffTargetAction>) -> some View {
        Picker(posture.title, selection: selection) {
            ForEach(OffTargetAction.allCases) { Text($0.title).tag($0) }
        }
    }

    private var cursorTab: some View {
        Form {
            Section("外观") {
                SliderRow(title: "光标大小", value: $manager.settings.cursorSize, range: 8...16, format: "%.0f", unit: " pt")
                Picker("颜色", selection: $manager.settings.cursorTint) {
                    ForEach(CursorTint.allCases) { Text($0.title).tag($0) }
                }
                SliderRow(title: "发光强度", value: $manager.settings.glow, range: 0...1)
            }
            Section("反馈") {
                Toggle("高亮动画", isOn: $manager.settings.highlightAnimation)
                Toggle("点击反馈", isOn: $manager.settings.clickFeedback)
                Toggle("显示吸附目标的轮廓", isOn: $manager.settings.showSnap)
            }
        }
    }

    private var calibrationTab: some View {
        Form {
            Section("定制校准") {
                if let c = manager.settings.calibration {
                    Text(String(format: "转头范围：左 %.1f°  右 %.1f°  上 %.1f°  下 %.1f°", c.left, c.right, c.up, c.down))
                    Text(String(format: "静止晃动：左右 %.2f°  上下 %.2f°    回中误差 %.2f°    拟合误差 %.2f°", c.yawSway, c.pitchSway, c.returnError, c.residual))
                        .font(.caption).foregroundColor(.secondary)
                } else {
                    Text("还没有做过。第一次进入交互模式时会自动开始。").foregroundColor(.secondary)
                }
                Button(manager.settings.calibration == nil ? "开始定制校准" : "重新校准") {
                    controller.startCalibration(enterAfter: false)
                }
                Text("依次自然地看中央、四个角和四条边的点，再回到中央，约 25 秒。戴好两只耳机。")
                    .font(.caption).foregroundColor(.secondary)
            }
            Section("AirPods（实时）") {
                HStack {
                    reading("左右", status.yaw)
                    reading("俯仰", status.pitch)
                    reading("倾斜", status.roll)
                    reading("速度", status.rate, unit: "°/s")
                }
                HStack {
                    Text("陀螺漂移 \(String(format: "%.3f", status.driftYaw)) °/s，长期中心偏差 \(String(format: "%.1f", status.driftPitch)) °")
                        .foregroundColor(.secondary)
                    Spacer()
                }
                HStack {
                    Button("校准（设零点，光标回中央）") { controller.calibrate() }
                    Button("回中（设零点）") { controller.recenter() }
                }
                Text("正视屏幕中央时校准。进入交互模式时会自动校准一次，所以进入时要看着屏幕。")
                    .font(.caption).foregroundColor(.secondary)
            }
            Section("戒指（实时）") {
                StatusRow(title: "连接", ok: status.ringConnected, detail: status.ringConnected ? "已连接" : "未连接")
                HStack {
                    Text("最近一次手势")
                    Spacer()
                    Text(status.lastGesture).foregroundColor(.secondary)
                }
                HStack {
                    Button("在 BS Ring 里重录姿态") {
                        NSWorkspace.shared.open(URL(fileURLWithPath: "/Applications/BS Ring.app"))
                    }
                }
                Text("姿态由 BS Ring 负责识别，录制也在那边：打开后到“手势 → 姿态”。")
                    .font(.caption).foregroundColor(.secondary)
            }
            Section("目标识别（实时）") {
                HStack {
                    Text("光标下").frame(width: 60, alignment: .leading)
                    Text(status.targetInfo).foregroundColor(.secondary)
                    Spacer()
                    Text("\(status.detectMs) ms").monospacedDigit().foregroundColor(.secondary)
                }
            }
        }
    }

    private func reading(_ title: String, _ value: Double, unit: String = "°") -> some View {
        VStack {
            Text(String(format: "%.1f", value) + unit).font(.system(.title3, design: .rounded)).monospacedDigit()
            Text(title).font(.caption).foregroundColor(.secondary)
        }
        .frame(maxWidth: .infinity)
    }
}

// SwiftUI's @State is a macro, and the Command Line Tools ship no plugin for it.
final class KeyRecorder: ObservableObject {
    @Published var recordingFor: UUID?
    private var monitor: Any?

    func record(_ id: UUID, manager: SettingsManager) {
        stop()
        recordingFor = id
        NSApp.activate(ignoringOtherApps: true)
        monitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
            var flags: UInt64 = 0
            var label = ""
            let mods = event.modifierFlags
            if mods.contains(.control) { flags |= CGEventFlags.maskControl.rawValue; label += "⌃" }
            if mods.contains(.option) { flags |= CGEventFlags.maskAlternate.rawValue; label += "⌥" }
            if mods.contains(.shift) { flags |= CGEventFlags.maskShift.rawValue; label += "⇧" }
            if mods.contains(.command) { flags |= CGEventFlags.maskCommand.rawValue; label += "⌘" }
            label += (event.charactersIgnoringModifiers ?? "?").uppercased()
            if let index = manager.settings.bindings.firstIndex(where: { $0.id == id }) {
                manager.settings.bindings[index].keyCode = Int(event.keyCode)
                manager.settings.bindings[index].modifiers = flags
                manager.settings.bindings[index].keyLabel = label
            }
            self?.stop()
            return nil
        }
    }

    func stop() {
        if let monitor { NSEvent.removeMonitor(monitor) }
        monitor = nil
        recordingFor = nil
    }
}

struct BindingsTab: View {
    @ObservedObject var manager: SettingsManager
    let controller: AppController
    @ObservedObject var recorder: KeyRecorder

    var body: some View {
        Form {
            Section("操作模式") {
                Picker("当前模式", selection: $manager.settings.mode) {
                    ForEach(InteractionMode.allCases) { Text($0.title).tag($0) }
                }
                .pickerStyle(.segmented)
                Text(modeHelp).font(.caption).foregroundColor(.secondary)
            }
            Section("自定义快捷键（只在自定义模式生效）") {
                if manager.settings.bindings.isEmpty {
                    Text("还没有绑定。没有预设任何手势：先确认姿态在你手上认得准，再绑定。").foregroundColor(.secondary)
                }
                ForEach($manager.settings.bindings) { $binding in
                    HStack {
                        Picker("", selection: $binding.posture) {
                            ForEach(RingPosture.allCases) { Text($0.title).tag($0) }
                        }.labelsHidden().frame(width: 100)
                        Picker("", selection: $binding.kind) {
                            ForEach(BindingKind.allCases) { Text($0.title).tag($0) }
                        }.labelsHidden().frame(width: 150)
                        if binding.kind == .keyCombo {
                            Button(recorder.recordingFor == binding.id ? "按下快捷键…" : (binding.keyLabel.isEmpty ? "录制" : binding.keyLabel)) {
                                recorder.record(binding.id, manager: manager)
                            }
                        } else if binding.kind == .openApp {
                            Button(binding.appPath.isEmpty ? "选择应用" : URL(fileURLWithPath: binding.appPath).deletingPathExtension().lastPathComponent) {
                                chooseApp(binding.id)
                            }
                        }
                        Spacer()
                        Button("测试") { controller.perform(binding: binding) }
                        Button("删除") { manager.settings.bindings.removeAll { $0.id == binding.id } }
                    }
                }
                Button("添加绑定") {
                    manager.settings.bindings.append(RingBinding(posture: .palmDown, kind: .keyCombo))
                }
            }
            Section("系统快捷键") {
                ForEach(controller.hotKeys.shortcuts, id: \.key) { shortcut in
                    HStack {
                        Text(shortcut.title)
                        Spacer()
                        Text(shortcut.label).foregroundColor(.secondary).monospacedDigit()
                    }
                }
            }
        }
        .onDisappear { recorder.stop() }
    }

    private var modeHelp: String {
        switch manager.settings.mode {
        case .normal: return "头瞄准，戒指或悬停确认点击。"
        case .presentation: return "手势 = 下一页，掌心朝上 = 上一页。不会点击任何东西，头只用来指内容。"
        case .media: return "屏幕下方出现控制条，头选按钮，戒指或悬停确认。音量最高 80%。"
        case .custom: return "手势按手的姿态执行下面的绑定。"
        }
    }

    private func chooseApp(_ id: UUID) {
        let panel = NSOpenPanel()
        panel.directoryURL = URL(fileURLWithPath: "/Applications")
        panel.allowedContentTypes = [.applicationBundle]
        NSApp.activate(ignoringOtherApps: true)
        if panel.runModal() == .OK, let url = panel.url,
           let index = manager.settings.bindings.firstIndex(where: { $0.id == id }) {
            manager.settings.bindings[index].appPath = url.path
        }
    }
}
