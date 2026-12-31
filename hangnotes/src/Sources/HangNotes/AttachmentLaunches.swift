import SwiftUI

@MainActor
final class AttachmentLaunches: ObservableObject {
    enum Phase { case opening, opened, failed }
    @Published private(set) var phases: [URL:Phase] = [:]
    private var cleanup: [URL:Task<Void,Never>] = [:]

    func phase(for links:[URL]) -> Phase? {
        let current=links.compactMap { phases[$0] }
        return current.contains(.opening) ? .opening : current.first
    }

    // Both windows and every reference to a document share one in-flight request.
    @discardableResult
    func start(_ url:URL, operation:@escaping @MainActor () async -> Bool) -> Bool {
        guard phases[url] == nil || phases[url] == .failed else { return false }
        cleanup.removeValue(forKey:url)?.cancel()
        phases[url] = .opening
        Task { @MainActor [self] in
            let success=await operation()
            phases[url] = success ? .opened : .failed
            cleanup[url]=Task { @MainActor [weak self] in
                do { try await Task.sleep(for:.milliseconds(success ? 1500 : 4000)) }
                catch { return }
                self?.phases[url]=nil
                self?.cleanup[url]=nil
            }
        }
        return true
    }
}

struct OpenIndicator: View {
    @ObservedObject var launches:AttachmentLaunches
    let links:[URL]
    var idle:String? = nil
    var compact=false
    var onPaper=false
    @Environment(\.colorScheme) private var scheme
    @Environment(\.noteMotion) private var motion

    var body:some View {
        let state=launches.phase(for:links)
        let theme=StudioTheme.resolve(scheme)
        let title=state == .opening ? localized("打开中…","Opening…") :
            state == .failed ? localized("重试","Retry") : localized("已打开","Opened")
        HStack(spacing:5) {
            if let state {
                if state == .opening && motion>0 {
                    OpeningRing().frame(width:13,height:13)
                } else {
                    Image(systemName:state == .failed ? "arrow.clockwise" : state == .opening ? "hourglass" : "checkmark")
                        .frame(width:13,height:13)
                }
                if !compact { Text(title) }
            } else if let idle {
                Image(systemName:idle).frame(width:13,height:13)
            }
        }
        .font(.system(size:11,weight:.medium))
        .lineLimit(1).fixedSize()
        .foregroundStyle(onPaper ? Color.paperInk : state == .failed ? theme.caution : state == nil ? theme.secondary : theme.accent)
        .accessibilityElement(children:.ignore)
        .accessibilityLabel(state == nil ? "" : title)
        .animation(motion == 0 ? nil : .easeOut(duration:0.12),value:state)
    }
}

private struct OpeningRing: View {
    @State private var spinning=false
    var body:some View {
        Circle().stroke(lineWidth:1.6).opacity(0.18)
            .overlay {
                Circle().trim(from:0,to:0.68)
                    .stroke(style:StrokeStyle(lineWidth:1.6,lineCap:.round))
                    .rotationEffect(.degrees(spinning ? 360 : 0))
                    .animation(.linear(duration:0.72).repeatForever(autoreverses:false),value:spinning)
            }
            .onAppear { spinning=true }
    }
}
