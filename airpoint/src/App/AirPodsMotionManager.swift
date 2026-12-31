import CoreMotion
import Foundation

final class AirPodsMotionManager: NSObject, CMHeadphoneMotionManagerDelegate {
    var onSample: ((HeadSample) -> Void)?
    var onDisconnect: (() -> Void)?
    private(set) var connected = false
    private(set) var running = false

    private let manager = CMHeadphoneMotionManager()
    private let queue = OperationQueue()

    override init() {
        super.init()
        queue.maxConcurrentOperationCount = 1
        queue.qualityOfService = .userInteractive
        manager.delegate = self
    }

    // Without this Info.plist key macOS kills the process on the first motion call.
    static var usable: Bool {
        Bundle.main.object(forInfoDictionaryKey: "NSMotionUsageDescription") != nil
    }

    var available: Bool { Self.usable && manager.isDeviceMotionAvailable }

    var permission: String {
        switch CMHeadphoneMotionManager.authorizationStatus() {
        case .authorized: return "已允许"
        case .denied: return "已拒绝"
        case .restricted: return "受限"
        case .notDetermined: return "尚未询问"
        @unknown default: return "未知"
        }
    }

    func start() {
        guard !running, available else { return }
        running = true
        manager.startDeviceMotionUpdates(to: queue) { [weak self] motion, _ in
            guard let self, let motion else { return }
            let sample = HeadSample(yaw: motion.attitude.yaw, pitch: motion.attitude.pitch,
                                    roll: motion.attitude.roll, timestamp: motion.timestamp)
            DispatchQueue.main.async { self.onSample?(sample) }
        }
    }

    func stop() {
        guard running else { return }
        running = false
        manager.stopDeviceMotionUpdates()
    }

    func headphoneMotionManagerDidConnect(_ manager: CMHeadphoneMotionManager) {
        DispatchQueue.main.async { self.connected = true }
    }

    func headphoneMotionManagerDidDisconnect(_ manager: CMHeadphoneMotionManager) {
        DispatchQueue.main.async {
            self.connected = false
            self.onDisconnect?()
        }
    }
}
