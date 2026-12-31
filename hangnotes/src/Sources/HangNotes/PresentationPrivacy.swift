import AppKit
import CoreGraphics

@MainActor
enum PresentationPrivacy {
    static func detected() -> Bool {
        if NSApp.windows.contains(where: { $0.hasActiveWindowSharingSession }) { return true }
        var displays = [CGDirectDisplayID](repeating: 0, count: 32)
        var count: UInt32 = 0
        if CGGetOnlineDisplayList(UInt32(displays.count), &displays, &count) == .success,
           displays.prefix(Int(count)).contains(where: { CGDisplayIsInMirrorSet($0) != 0 }) { return true }
        let apps = NSWorkspace.shared.runningApplications
        if apps.contains(where: { $0.bundleIdentifier == "us.zoom.CptHost" || $0.executableURL?.lastPathComponent == "CptHost" }) { return true }
        // Check only sharing indicators already visible to this process. No capture or accessibility prompt.
        let meetingApps = Set(["com.apple.controlcenter","com.google.Chrome","com.microsoft.teams2","us.zoom.xos","com.microsoft.edgemac","com.apple.Safari","org.mozilla.firefox","com.tencent.meeting","com.electron.lark","com.cisco.webexmeetingsapp"])
        let pids = Set(apps.filter { meetingApps.contains($0.bundleIdentifier ?? "") }.map { Int($0.processIdentifier) })
        guard let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String:Any]] else { return false }
        return windows.contains { info in
            guard let pid = info[kCGWindowOwnerPID as String] as? Int, pids.contains(pid),
                  let layer = info[kCGWindowLayer as String] as? Int, layer > 0,
                  let name = info[kCGWindowName as String] as? String else { return false }
            return ["sharing your screen","you are sharing","screen sharing toolbar","stop sharing","正在共享屏幕","正在共享您的屏幕","停止共享"].contains { name.localizedCaseInsensitiveContains($0) }
        }
    }
}
