import AppKit

final class AppDelegate: NSObject, NSApplicationDelegate {
    let controller = AppController()

    func applicationDidFinishLaunching(_ notification: Notification) {
        let arguments = CommandLine.arguments
        if arguments.contains("--check-hotkeys") {
            controller.checkHotKeys()
            exit(0)
        }
        if let index = arguments.firstIndex(of: "--record-motion"), arguments.count > index + 2, let seconds = Double(arguments[index + 1]) {
            controller.recordMotion(seconds: seconds, to: arguments[index + 2]) { exit(0) }
            return
        }
        if let index = arguments.firstIndex(of: "--calibration-snapshots"), arguments.count > index + 1 {
            controller.writeCalibrationSnapshots(to: arguments[index + 1])
            exit(0)
        }
        if let index = arguments.firstIndex(of: "--calibration-probe"), arguments.count > index + 1, let seconds = Double(arguments[index + 1]) {
            controller.runCalibrationProbe(seconds: seconds)
            return
        }
        if arguments.contains("--selftest") {
            controller.runSelfTest { code in exit(code) }
            return
        }
        if let index = arguments.firstIndex(of: "--cursor-snapshots"), arguments.count > index + 1 {
            controller.writeCursorSnapshots(to: arguments[index + 1])
            exit(0)
        }

        if let index = arguments.firstIndex(of: "--settings-snapshots"), arguments.count > index + 1 {
            controller.start()
            controller.writeSettingsSnapshots(to: arguments[index + 1])
            return
        }

        let others = NSRunningApplication.runningApplications(withBundleIdentifier: Bundle.main.bundleIdentifier ?? "")
            .filter { $0.processIdentifier != getpid() }
        if !others.isEmpty {
            print("AirPoint is already running")
            exit(0)
        }
        controller.start()
        if arguments.contains("--settings") { controller.openSettings() }
    }

    func applicationWillTerminate(_ notification: Notification) {
        controller.shutdown()
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        controller.openSettings()
        return true
    }
}

let application = NSApplication.shared
application.setActivationPolicy(.accessory)
let delegate = AppDelegate()
application.delegate = delegate
application.run()
