import Foundation

// The ring's connection, signals and postures all stay in BS Ring, which holds the ring's HID device
// exclusively. This end receives its events and tells it what AirPoint needs.
final class RingDeviceManager {
    static let staleAfter = 3.5

    var onMessage: ((RingMessage) -> Void)?
    private(set) var ringConnected = false
    private(set) var signalReady = false
    private(set) var lastStatusAt = Date.distantPast
    private(set) var lastGestureAt = Date.distantPast

    private let linkDir = NSHomeDirectory() + "/Library/Application Support/AirPoint/link"
    private var socketFD: Int32 = -1
    private var source: DispatchSourceRead?
    private var lastState: String?
    private var lastWrite = Date.distantPast

    var bridgeUp: Bool { Date().timeIntervalSince(lastStatusAt) < Self.staleAfter }
    var usable: Bool { bridgeUp && ringConnected }

    private var socketPath: String { linkDir + "/ring.sock" }
    private var statePath: String { linkDir + "/state.json" }

    func start() {
        try? FileManager.default.createDirectory(atPath: linkDir, withIntermediateDirectories: true)
        unlink(socketPath)
        socketFD = socket(AF_UNIX, SOCK_DGRAM, 0)
        guard socketFD >= 0 else { return }
        var address = sockaddr_un()
        address.sun_family = sa_family_t(AF_UNIX)
        let capacity = MemoryLayout.size(ofValue: address.sun_path)
        _ = withUnsafeMutableBytes(of: &address.sun_path) { raw in
            socketPath.withCString { strncpy(raw.baseAddress!.assumingMemoryBound(to: CChar.self), $0, capacity - 1) }
        }
        let bound = withUnsafePointer(to: &address) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(socketFD, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) }
        }
        guard bound == 0 else { return }

        let read = DispatchSource.makeReadSource(fileDescriptor: socketFD, queue: .main)
        read.setEventHandler { [weak self] in self?.receive() }
        read.resume()
        source = read
    }

    func stop() {
        source?.cancel()
        source = nil
        if socketFD >= 0 { close(socketFD) }
        socketFD = -1
        unlink(socketPath)
        unlink(statePath)  // reads as "AirPoint is gone" at once, not after the stamp goes stale
    }

    private func receive() {
        var buffer = [UInt8](repeating: 0, count: 2048)
        let count = recv(socketFD, &buffer, buffer.count, 0)
        guard count > 0, let message = RingMessage.parse(Data(buffer[0..<count])) else { return }
        switch message {
        case let .status(connected, hid):
            ringConnected = connected
            signalReady = hid
            lastStatusAt = Date()
        case .burst, .enter:
            lastGestureAt = Date()
        }
        onMessage?(message)
    }

    func publish(active: Bool, wantPosture: Bool, ringEntry: Bool) {
        let body = "\"active\":\(active),\"want_posture\":\(wantPosture),\"ring_entry\":\(ringEntry)"
        let now = Date()
        guard body != lastState || now.timeIntervalSince(lastWrite) >= 1 else { return }
        lastState = body
        lastWrite = now
        let json = "{\"t\":\(now.timeIntervalSince1970),\(body)}"
        try? json.write(toFile: statePath, atomically: true, encoding: .utf8)
    }
}
