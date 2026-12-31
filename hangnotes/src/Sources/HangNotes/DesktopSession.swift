import AppKit

enum DesktopSession {
    static let headless = Bundle.main.object(forInfoDictionaryKey: "HangNotesHeadless") as? Bool == true
    static let isolated = headless || Bundle.main.object(forInfoDictionaryKey: "HangNotesIsolated") as? Bool == true

    @MainActor static func activateExistingCopy() -> Bool {
        guard let identifier = Bundle.main.bundleIdentifier else { return false }
        let current = NSRunningApplication.current
        let existing = NSRunningApplication.runningApplications(withBundleIdentifier: identifier)
            .filter { !$0.isTerminated && $0.processIdentifier != current.processIdentifier }
            .first { app in
                if app.isFinishedLaunching { return true }
                let start = app.launchDate ?? .distantPast
                let ownStart = current.launchDate ?? .distantFuture
                return start == ownStart ? app.processIdentifier < current.processIdentifier : start < ownStart
            }
        guard let existing else { return false }
        existing.unhide()
        existing.activate(options: [.activateAllWindows])
        if let url = existing.bundleURL { NSWorkspace.shared.open(url) }
        return true
    }
}
