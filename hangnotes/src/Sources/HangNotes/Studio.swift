import AppKit
import SwiftUI

struct StudioTheme {
    let scheme: ColorScheme
    let background, sidebar, surface, raised, ink, secondary, line, accent, accentSoft, brass, brassDeep: Color
    var caution: Color { Color(rgb: scheme == .dark ? 0xF4A08A : 0xAD3927) }
    var onAccent: Color { Color(rgb: scheme == .dark ? 0x102922 : 0xFFFFFF) }

    static func resolve(_ scheme: ColorScheme) -> StudioTheme {
        if scheme == .dark {
            return StudioTheme(scheme: scheme, background: Color(rgb: 0x1C1E1D), sidebar: Color(rgb: 0x161817),
                surface: Color(rgb: 0x262927), raised: Color(rgb: 0x303430), ink: Color(rgb: 0xF3F2EC),
                secondary: Color(rgb: 0xB3B9B2), line: Color.white.opacity(0.10), accent: Color(rgb: 0xADDFC9),
                accentSoft: Color(rgb: 0x28433A), brass: Color(rgb: 0x9B876F), brassDeep: Color(rgb: 0x6E5F50))
        }
        return StudioTheme(scheme: scheme, background: Color(rgb: 0xFAF9F6), sidebar: Color(rgb: 0xEEEFEA),
            surface: Color(rgb: 0xFFFEFC), raised: Color(rgb: 0xFFFFFF), ink: Color(rgb: 0x222C28),
            secondary: Color(rgb: 0x606B65), line: Color.black.opacity(0.10), accent: Color(rgb: 0x225C4B),
            accentSoft: Color(rgb: 0xD7E8DE), brass: Color(rgb: 0x9E8B73), brassDeep: Color(rgb: 0x665748))
    }
}

private struct MotionKey: EnvironmentKey { static let defaultValue = 1.0 }
extension EnvironmentValues {
    var noteMotion: Double {
        get { self[MotionKey.self] }
        set { self[MotionKey.self] = newValue }
    }
}
extension View {
    func panelSurface(_ theme: StudioTheme, radius: CGFloat = 14) -> some View {
        background(theme.surface, in: .rect(cornerRadius: radius))
            .overlay { RoundedRectangle(cornerRadius: radius).strokeBorder(theme.line, lineWidth: 0.8).allowsHitTesting(false) }
    }
}

struct StudioButtonStyle: ButtonStyle {
    enum Tone { case primary, outline, quiet, tinted, danger }
    let theme: StudioTheme
    var tone: Tone = .outline
    var compact = false
    @Environment(\.isEnabled) private var enabled
    @Environment(\.noteMotion) private var motion
    @State private var inside = false

    func makeBody(configuration: Configuration) -> some View {
        let primary = tone == .primary
        let hot = inside && enabled
        let color = primary ? theme.onAccent : tone == .danger ? theme.caution : tone == .tinted ? theme.accent : tone == .quiet && !hot ? theme.secondary : theme.ink
        let fill = primary ? theme.accent : tone == .tinted ? theme.accentSoft : tone == .outline ? theme.raised : Color.clear
        let shape = RoundedRectangle(cornerRadius: compact ? 8 : 10,style:.continuous)
        return configuration.label
            .font(.system(size:compact ? 12 : 13,weight:primary ? .semibold : .medium))
            .lineLimit(1)
            .foregroundStyle(color)
            .padding(.horizontal,compact ? 8 : 12).frame(minHeight: compact ? 28 : 34)
            .background(fill,in:shape)
            .background(shape.fill(primary ? theme.accent : .clear).shadow(color:theme.accent.opacity(0.16),radius:4,y:2))
            .overlay {
                shape.fill(color.opacity(configuration.isPressed ? 0.14 : hot ? 0.07 : 0))
                if tone == .outline { shape.strokeBorder(theme.line,lineWidth:0.8) }
            }
            .opacity(enabled ? 1 : 0.45)
            .contentShape(shape)
            .onHover { inside = $0 }
            .scaleEffect(configuration.isPressed ? 1 - 0.028 * motion : 1)
            .animation(motion == 0 ? nil : .easeOut(duration:0.12),value:configuration.isPressed)
            .animation(motion == 0 ? nil : .easeOut(duration:0.14),value:hot)
    }
}

struct ListPressStyle: ButtonStyle {
    let theme: StudioTheme
    @State private var inside = false
    @Environment(\.noteMotion) private var motion
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.contentShape(.rect)
            .background(theme.ink.opacity(configuration.isPressed ? 0.09 : inside ? 0.052 : 0),in: .rect(cornerRadius:9))
            .onHover { inside = $0 }
            .animation(motion == 0 ? nil : .easeOut(duration:0.13),value:inside)
    }
}

struct FoldRow<Content: View>: View {
    let theme: StudioTheme
    let icon: String
    let title: String
    let summary: String
    let pane: ScrollViewProxy
    var alert = false
    @Binding var open: Bool
    @ViewBuilder var content: () -> Content
    @Environment(\.noteMotion) private var motion
    var body: some View {
        VStack(spacing:0) {
            Button {
                withAnimation(motion == 0 ? nil : .smooth(duration:0.14 + 0.09*motion)) {
                    open.toggle()
                } completion: {
                    guard open else { return }
                    withAnimation(motion == 0 ? nil : .easeOut(duration:0.16)) { pane.scrollTo(icon) }
                }
            } label: {
                HStack(spacing:12) {
                    Image(systemName:icon).font(.system(size:15,weight:.medium))
                        .frame(width:20).foregroundStyle(alert ? theme.caution : theme.accent)
                    Text(title).font(.system(size:14,weight:.medium)).foregroundStyle(theme.ink).fixedSize()
                    Spacer(minLength:4)
                    Text(summary).font(.system(size:12.5)).foregroundStyle(alert ? theme.caution : theme.secondary)
                        .lineLimit(1).monospacedDigit()
                    Image(systemName:"chevron.right").font(.system(size:11,weight:.medium))
                        .rotationEffect(.degrees(open ? 90 : 0)).foregroundStyle(theme.secondary)
                }.padding(.horizontal,16).frame(minHeight:48)
            }.buttonStyle(ListPressStyle(theme:theme)).accessibilityValue(open ? localized("已展开","Expanded") : localized("已折叠","Collapsed"))
            if open {
                VStack(alignment:.leading,spacing:10) { content() }
                    .frame(maxWidth:.infinity,alignment:.leading)
                    .padding(.horizontal,16).padding(.top,2).padding(.bottom,16)
                    .transition(motion == 0 ? .identity : .opacity.combined(with:.offset(y:-5*motion)))
            }
        }
        .clipped()
        .id(icon)
    }
}

struct ListProgress: View {
    let theme:StudioTheme
    let finished:Int
    let total:Int
    @Environment(\.noteMotion) private var motion

    var body:some View {
        HStack(spacing:5) {
            ZStack {
                Circle().stroke(theme.line,lineWidth:2)
                Circle().trim(from:0,to:CGFloat(finished)/CGFloat(max(1,total)))
                    .stroke(theme.accent,style:StrokeStyle(lineWidth:2,lineCap:.round))
                    .rotationEffect(.degrees(-90))
            }.frame(width:12,height:12)
            Text("\(finished)/\(total)").font(.system(size:11,weight:.medium,design:.rounded))
                .monospacedDigit().contentTransition(motion == 0 ? .identity : .numericText())
        }
        .fixedSize()
        .foregroundStyle(finished == total ? theme.accent : theme.secondary)
        .animation(motion == 0 ? nil : .smooth(duration:0.21),value:finished)
        .accessibilityElement(children:.ignore)
        .accessibilityLabel(localized("子任务已完成 \(finished)/\(total)","Subtasks \(finished)/\(total) done"))
    }
}

struct MiniPaper: View {
    let paper: Paper
    let shade: Shade
    let seed: UInt64
    var done = false
    var body: some View {
        GeometryReader { geo in
            let w = geo.size.width
            ZStack {
                PaperSurface(paper:paper,shade:shade,seed:seed)
                if done {
                    Image(systemName:"checkmark").font(.system(size:w*0.4,weight:.semibold)).foregroundStyle(Color.paperInk.opacity(0.7))
                } else {
                    VStack(alignment:.leading,spacing:max(2,w*0.08)) {
                        ForEach([0.56,0.65,0.43],id:\.self) { len in
                            Capsule().fill(Color.paperInk.opacity(0.32)).frame(width:w*len,height:max(1,w*0.036))
                        }
                    }
                }
            }.frame(width:w,height:geo.size.height).clipShape(DeckledPaper(seed:seed))
            .shadow(color:Color.black.opacity(0.13),radius:2,y:1)
        }.accessibilityHidden(true)
    }
}

struct ClotheslineMark: View {
    let theme: StudioTheme
    var cord = CordStyle(material:.hemp)
    var checked = false
    @State private var ready = false
    @Environment(\.noteMotion) var motion
    var body: some View {
        GeometryReader { g in
            let w = g.size.width
            let h = g.size.height
            ZStack(alignment:.top) {
                CordLine(style:cord,preview:true).frame(height:36)
                ForEach(0..<3,id:\.self) { i in
                    let x = [0.22,0.5,0.78][i]
                    let y = CordStyle.lineY(at:x,lift:0,preview:true)
                    let size = min(w * 0.225,h - 40)
                    ZStack(alignment:.top) {
                        MiniPaper(paper:[.grid,.ruled,.dotted][i],shade:[.sky,.honey,.mint][i],seed:UInt64(23+i),done:checked && i==1)
                            .frame(width:size,height:size*0.92).padding(.top,9)
                        RoundedRectangle(cornerRadius:1.6).fill(LinearGradient(colors:[theme.brass,theme.brassDeep],startPoint:.leading,endPoint:.trailing))
                            .frame(width:max(5,size*0.09),height:20)
                            .shadow(color:.black.opacity(0.2),radius:1.5,y:1)
                    }
                    .rotationEffect(.degrees(ready ? [-6,2.5,6][i] : -14),anchor:.top)
                    .frame(width:w,height:h,alignment:.top)
                    .offset(x:(x-0.5)*w,y:y-6+(ready ? 0 : -10))
                    .opacity(ready ? 1 : 0)
                    .animation(motion > 0 ? .spring(duration:0.52,bounce:0.25).delay(0.065*Double(i)) : nil,value:ready)
                }
            }
        }.onAppear { ready = true }.accessibilityHidden(true)
    }
}
