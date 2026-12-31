import Foundation

// What the head and cursor did during interaction, so tuning can use real sessions instead of summaries.
final class SessionTrace {
    private static let limit: UInt64 = 4_000_000  // about 20 minutes
    private let path = NSHomeDirectory() + "/Library/Logs/AirPoint/session.csv"
    private var file: FileHandle?
    private var buffer: [String] = []

    func open() {
        let manager = FileManager.default
        let size = (try? manager.attributesOfItem(atPath: path)[.size] as? UInt64) ?? nil
        if let size, size > Self.limit {
            let old = path.replacingOccurrences(of: ".csv", with: ".old.csv")
            try? manager.removeItem(atPath: old)
            try? manager.moveItem(atPath: path, toPath: old)
        }
        if !manager.fileExists(atPath: path) {
            manager.createFile(atPath: path, contents: Data("time,yaw,pitch,right,down,holding,x,y\n".utf8))
        }
        file = FileHandle(forWritingAtPath: path)
        _ = try? file?.seekToEnd()
    }

    func add(_ sample: HeadSample, angles: HeadAngles, holding: Bool, cursor: CGPoint) {
        guard file != nil else { return }
        buffer.append(String(format: "%.3f,%.3f,%.3f,%.3f,%.3f,%d,%.1f,%.1f", sample.timestamp, sample.yaw * 180 / .pi, sample.pitch * 180 / .pi,
                             angles.right, angles.down, holding ? 1 : 0, cursor.x, cursor.y))
        if buffer.count >= 100 { flush() }
    }

    func close() {
        flush()
        try? file?.close()
        file = nil
    }

    private func flush() {
        guard !buffer.isEmpty else { return }
        file?.write(Data((buffer.joined(separator: "\n") + "\n").utf8))
        buffer = []
    }
}
