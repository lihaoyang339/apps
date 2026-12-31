import AppKit
import SwiftUI

struct PaperSurface: View {
    let paper: Paper
    let shade: Shade
    var seed: UInt64 = 0
    var tear: CGFloat = 0
    var tornTop = false

    private var outline: DeckledPaper { DeckledPaper(seed: seed, tornTop: tornTop, tear: tear) }

    var body: some View {
        Canvas { context, size in
            let rect = CGRect(origin: .zero, size: size)
            context.fill(Path(rect), with: .color(shade.color))
            var fibers = Path()
            for index in 0..<96 {
                let x = CGFloat((index * 197 + Int(seed & 63)) % 983) / 983 * size.width
                let y = CGFloat((index * 59 + Int((seed >> 6) & 63)) % 997) / 997 * size.height
                fibers.move(to: CGPoint(x: x, y: y))
                fibers.addLine(to: CGPoint(x: x + CGFloat(index % 4) * 0.55, y: y + 0.7))
            }
            context.stroke(fibers, with: .color(.paperInk.opacity(0.075)), lineWidth: 0.65)
            switch paper {
            case .ruled:
                context.stroke(horizontalRules(in: size, step: 24),
                               with: .color(.paperInk.opacity(0.12)), lineWidth: 0.65)
            case .grid:
                context.stroke(gridRules(in: size, step: 16),
                               with: .color(.paperInk.opacity(0.11)), lineWidth: 0.6)
            case .dotted:
                context.fill(dotGrid(in: size, step: 15),
                             with: .color(.paperInk.opacity(0.24)))
            case .linen:
                context.stroke(linenTexture(in: size),
                               with: .color(.paperInk.opacity(0.075)), lineWidth: 0.55)
            case .manuscript:
                context.stroke(gridRules(in: size, step: 22),
                               with: .color(.paperInk.opacity(0.105)), lineWidth: 0.55)
                var margin = Path()
                margin.move(to: CGPoint(x: 32, y: 0))
                margin.addLine(to: CGPoint(x: 32, y: size.height))
                context.stroke(margin, with: .color(.paperInk.opacity(0.17)), lineWidth: 1)
            case .plain:
                break
            }
            context.fill(Path(rect), with: .linearGradient(
                Gradient(colors: [.white.opacity(0.19), .clear, .brown.opacity(0.06)]),
                startPoint: .zero, endPoint: CGPoint(x: size.width, y: size.height)))
        }
        .drawingGroup(opaque: false, colorMode: .linear)
        .clipShape(outline)
        .accessibilityHidden(true)
    }

    private func horizontalRules(in size: CGSize, step: CGFloat) -> Path {
        var path = Path()
        for y in stride(from: step * 0.5, to: size.height, by: step) {
            path.move(to: CGPoint(x: 0, y: y))
            path.addLine(to: CGPoint(x: size.width, y: y))
        }
        return path
    }

    private func gridRules(in size: CGSize, step: CGFloat) -> Path {
        var path = horizontalRules(in: size, step: step)
        for x in stride(from: step, to: size.width, by: step) {
            path.move(to: CGPoint(x: x, y: 0))
            path.addLine(to: CGPoint(x: x, y: size.height))
        }
        return path
    }

    private func dotGrid(in size: CGSize, step: CGFloat) -> Path {
        var path = Path()
        for y in stride(from: step * 0.5, to: size.height, by: step) {
            for x in stride(from: step * 0.5, to: size.width, by: step) {
                path.addEllipse(in: CGRect(x: x - 0.7, y: y - 0.7, width: 1.4, height: 1.4))
            }
        }
        return path
    }

    private func linenTexture(in size: CGSize) -> Path {
        var path = Path()
        let step: CGFloat = 9
        for offset in stride(from: -size.height, through: size.width, by: step) {
            path.move(to: CGPoint(x: offset, y: 0))
            path.addLine(to: CGPoint(x: offset + size.height, y: size.height))
        }
        for offset in stride(from: 0.0, through: size.width + size.height, by: step * 1.7) {
            path.move(to: CGPoint(x: offset, y: 0))
            path.addLine(to: CGPoint(x: offset - size.height, y: size.height))
        }
        return path
    }
}

struct AppearancePicker: View {
    @Binding var paper: Paper
    @Binding var shade: Shade

    var body: some View {
        Picker(localized("纸张样式", "Paper Texture"), selection: $paper) {
            ForEach(Paper.allCases) { Text($0.title).tag($0) }
        }
        Picker(localized("纸张颜色", "Paper Color"), selection: $shade) {
            ForEach(Shade.allCases) { tint in
                Label {
                    Text(tint.title)
                } icon: {
                    Image(systemName: "circle.fill").foregroundStyle(tint.color)
                }
                .tag(tint)
            }
        }
    }
}

private struct DrawnTick: View {
    let theme: StudioTheme
    @State private var shown = false
    @Environment(\.noteMotion) private var motion
    var body: some View {
        Circle().fill(theme.accent)
            .overlay {
                Path { path in
                    path.move(to:CGPoint(x:4.8,y:9.4))
                    path.addLine(to:CGPoint(x:8.1,y:12.8))
                    path.addLine(to:CGPoint(x:14.4,y:5.7))
                }.trim(from:0,to:shown || motion == 0 ? 1 : 0)
                    .stroke(theme.onAccent,style:StrokeStyle(lineWidth:2,lineCap:.round,lineJoin:.round))
            }
            .frame(width:19,height:19)
            .scaleEffect(shown || motion == 0 ? 1 : 0.74)
            .onAppear { withAnimation(motion > 0 ? .spring(duration:0.34,bounce:0.18) : nil) { shown = true } }
            .accessibilityHidden(true)
    }
}

struct FeedbackBar: View {
    @ObservedObject var store: NoteStore
    @Environment(\.colorScheme) private var scheme
    @Environment(\.noteMotion) private var motion
    private var theme: StudioTheme { .resolve(scheme) }

    var body: some View {
        ZStack {
            if let message = store.error ?? store.toast {
                HStack(spacing:10) {
                    if store.error == nil && !store.feedbackWarning {
                        DrawnTick(theme:theme)
                    } else {
                        Image(systemName:"exclamationmark.triangle.fill").foregroundStyle(theme.caution)
                    }
                    Text(message).font(.system(size:13,weight:.medium)).lineLimit(3)
                        .fixedSize(horizontal:false,vertical:true).frame(maxWidth:340,alignment:.leading)
                    if store.error != nil {
                        Button(localized("重试","Retry"),action:store.retry)
                            .buttonStyle(StudioButtonStyle(theme:theme,tone:.tinted,compact:true))
                    } else {
                        if store.canUndo {
                            Button(localized("撤销","Undo"),action:store.undo)
                                .buttonStyle(StudioButtonStyle(theme:theme,tone:.tinted,compact:true))
                                .help(localized("撤销  ⌥⌘Z","Undo  ⌥⌘Z"))
                        }
                        Button(action:store.dismissFeedback) { Image(systemName:"xmark").font(.system(size:11,weight:.medium)) }
                            .buttonStyle(StudioButtonStyle(theme:theme,tone:.quiet,compact:true))
                            .accessibilityLabel(localized("关闭提示","Dismiss"))
                    }
                }
                .fixedSize(horizontal:true,vertical:false)
                .padding(.leading,14).padding(.trailing,7).padding(.vertical,8)
                .foregroundStyle(theme.ink).panelSurface(theme,radius:13)
                .shadow(color:.black.opacity(0.16),radius:12,y:4)
                .onHover { store.holdFeedback($0) }
                .onDisappear { store.holdFeedback(false) }
                .accessibilityElement(children:.contain)
                .id(store.feedbackID)
                .transition(motion == 0 ? .identity : .opacity.combined(with:.offset(y:7*motion)))
            }
        }
        .animation(motion == 0 ? nil : .smooth(duration:0.20),value:store.toast != nil)
        .animation(motion == 0 ? nil : .smooth(duration:0.18),value:store.feedbackID)
    }
}

private struct PaperActionStyle: ButtonStyle {
    @State private var hot = false
    @Environment(\.noteMotion) private var motion
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.background(Color.paperInk.opacity(configuration.isPressed ? 0.19 : hot ? 0.095 : 0),in:.circle)
            .scaleEffect(motion == 0 ? 1 : configuration.isPressed ? 0.90 : hot ? 1.06 : 1)
            .onHover { hot = $0 }
            .animation(motion == 0 ? nil : .easeOut(duration:0.12),value:hot)
            .animation(motion == 0 ? nil : .easeOut(duration:0.09),value:configuration.isPressed)
    }
}

private enum HitRects: PreferenceKey {
    static let defaultValue: [CGRect] = []
    static func reduce(value: inout [CGRect], nextValue: () -> [CGRect]) { value += nextValue() }
}

private enum CardRects: PreferenceKey {
    static let defaultValue: [UUID: CGRect] = [:]
    static func reduce(value: inout [UUID: CGRect], nextValue: () -> [UUID: CGRect]) {
        value.merge(nextValue(), uniquingKeysWith: { _, new in new })
    }
}

private enum PaperRects: PreferenceKey {
    static let defaultValue: [UUID: CGRect] = [:]
    static func reduce(value: inout [UUID: CGRect], nextValue: () -> [UUID: CGRect]) {
        value.merge(nextValue(), uniquingKeysWith: { _, new in new })
    }
}

private enum PegRects: PreferenceKey {
    static let defaultValue: [UUID: CGRect] = [:]
    static func reduce(value: inout [UUID: CGRect], nextValue: () -> [UUID: CGRect]) {
        value.merge(nextValue(), uniquingKeysWith: { _, new in new })
    }
}

private enum HoverDetailHeightKey: PreferenceKey {
    static let defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) {
        value = max(value, nextValue())
    }
}

private extension View {
    func ropeHit() -> some View {
        background {
            GeometryReader { geo in Color.clear.preference(key: HitRects.self, value: [geo.frame(in: .named("rope"))]) }
        }
    }
}

struct RopePage {
    let previous: UUID?
    let next: UUID?
    let range: String

    init(ids: [UUID], frames: [UUID:CGRect], visible: ClosedRange<CGFloat>) {
        let loaded = ids.enumerated().compactMap { index, id -> (Int, UUID, CGRect)? in
            guard let frame = frames[id], frame.width > 0 else { return nil }
            return (index + 1,id,frame)
        }
        let left = visible.lowerBound - 1
        let right = visible.upperBound + 1
        previous = loaded.last { $0.2.minX < left }?.1
        next = loaded.first { $0.2.maxX > right }?.1
        let full = loaded.filter { $0.2.minX >= left && $0.2.maxX <= right }
        if let first = full.first?.0, let last = full.last?.0 {
            range = first == last ? "\(first) / \(ids.count)" : "\(first)–\(last) / \(ids.count)"
        } else {
            range = localized("共 \(ids.count) 张","\(ids.count) notes")
        }
    }
}

struct RopeView: View {
    @ObservedObject var store: NoteStore
    @ObservedObject var prefs: PreferencesStore
    @ObservedObject var reminders: Reminders
    @ObservedObject var rope: RopeController
    private var hoveredNote: UUID? { rope.hoverID }
    @State private var plusHovered = false
    @State private var sway: CGFloat = 0
    @State private var swingTask: Task<Void, Never>?
    @State private var controlRects: [CGRect] = []
    @State private var paperRects: [UUID: CGRect] = [:]
    @State private var pegRects: [UUID: CGRect] = [:]
    @State private var hoverDetailHeight: CGFloat = 0
    @State private var expandedLinks:UUID?
    private var rowOffset: CGFloat { rope.rowOffset }

    private let detailGap: CGFloat = 9

    private var cardRowTop: CGFloat {
        max(8, 12 + rope.menuClearance - rope.edgeLift)
    }

    var body: some View {
        let cards = rope.displayedNotes
        let editingID = rope.editing
        let strip=RopeStrip(notes:cards,width:rope.width,preferences:prefs.value)
        let viewport=strip.viewport
        let overflow=strip.overflow
        let tallest = overflow ? rope.measurements.tallest(in:strip) : 0
        let pagerBottom = cardRowTop + 20 + tallest + 82
        let showPager = overflow && rope.dragging == nil && rope.editing == nil &&
            rope.reminderID == nil && !detailCoversPager(bottom:pagerBottom)
        VStack(spacing: 7) {
            ZStack(alignment: .top) {
                CordLine(style: prefs.value.cord, edgeLift: rope.edgeLift).frame(height: 48).allowsHitTesting(false)
                ScrollViewReader { scroll in
                    ScrollView(.horizontal) {
                        HStack(alignment: .top, spacing: 0) {
                            if cards.isEmpty {
                                HStack(spacing: 10) {
                                    RoundedRectangle(cornerRadius: 1)
                                        .fill(prefs.value.shade.color)
                                        .frame(width: 11, height: 24)
                                        .rotationEffect(.degrees(-2))
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(localized("晾衣绳还是空的", "The clothesline is empty"))
                                            .font(.system(size: 12.5, weight: .semibold))
                                        Text(localized("按下 + 写下第一件事", "Press + to add your first note"))
                                            .font(.system(size: 10.5))
                                            .foregroundStyle(theme.secondary)
                                    }
                                }
                                    .foregroundStyle(theme.ink)
                                    .padding(.horizontal, 14).padding(.vertical, 9)
                                    .background(theme.raised.opacity(0.96), in: .rect(cornerRadius: 7))
                                    .overlay { RoundedRectangle(cornerRadius: 7).strokeBorder(theme.line) }
                                    .padding(.top, 52)
                            }
                            ForEach(strip.slots) { slot in
                                let x = strip.leading + slot.center - rowOffset
                                let live = abs(x - rope.width/2) < viewport/2 + 440 ||
                                    rope.dragging == slot.id || editingID == slot.id || rope.reminderID == slot.id
                                Group {
                                    if live {
                                        card(slot.note,width:slot.width,centerX:x,editing:editingID == slot.id)
                                    } else {
                                        Color.clear.frame(width:slot.width,height:1).accessibilityHidden(true)
                                    }
                                }
                                .padding(.trailing, cards.last?.id == slot.id ? 0 : slot.spacing)
                                .id(slot.id)
                            }
                        }
                        .padding(.horizontal, 14)
                        // Keep the scroll clip above the clips hanging from the cord.
                        .padding(.top, cardRowTop)
                        // Leave room for the hover lift and paging controls.
                        .padding(.bottom, 82)
                        .frame(minWidth:viewport, minHeight:overflow ? pagerBottom : 0, alignment:.top)
                        .background { RopeScrollProbe(rope:rope).allowsHitTesting(false) }
                        .animation(rope.motion == 0 ? nil : .smooth(duration:0.20), value:cards.map(\.id))
                    }
                    .scrollIndicators(.hidden)
                    .padding(.horizontal,RopeStrip.inset)
                    .onChange(of: rope.landingID) { _, id in
                        guard let id, let frame=strip.frames(offset:rowOffset)[id],
                              frame.minX < RopeStrip.inset || frame.maxX > rope.width-RopeStrip.inset else { return }
                        DispatchQueue.main.async {
                            guard rope.dragging == nil, rope.revealed, rope.editing == nil else { return }
                            rope.animate(RopeEase.cubicOut,seconds:0.20) { scroll.scrollTo(id) }
                        }
                    }
                    .onChange(of: rope.editing) { _, value in
                        if let value { DispatchQueue.main.async { scroll.scrollTo(value, anchor: .center) } }
                    }
                    .onChange(of: rope.revealed) { _, shown in
                        if shown {
                            if let id = rope.editing ?? rope.dueNote?.id {
                                DispatchQueue.main.async { scroll.scrollTo(id, anchor: .center) }
                            }
                        }
                    }
                    .onChange(of: rope.dueNote?.id) { _, id in
                        if let id { DispatchQueue.main.async { rope.animate(RopeEase.cubicOut, seconds: 0.22) { scroll.scrollTo(id, anchor: .center) } } }
                    }
                    .overlay(alignment: .bottom) {
                        if showPager {
                            let page = RopePage(ids:cards.map(\.id), frames:strip.frames(offset:rowOffset), visible:RopeStrip.inset...(RopeStrip.inset + viewport))
                            HStack(spacing:8) {
                                pageButton("chevron.left", label:localized("查看前面的便签","Previous Notes")) {
                                    if let id=page.previous {
                                        rope.clearHover(pause:0.28)
                                        rope.animate(RopeEase.cubicOut,seconds:0.25) { scroll.scrollTo(id,anchor:.trailing) }
                                    }
                                }.disabled(page.previous == nil)
                                Text(page.range).font(.caption.weight(.medium)).monospacedDigit()
                                    .frame(minWidth:76)
                                    .accessibilityLabel(localized("当前可见 \(page.range)","Visible notes \(page.range)"))
                                pageButton("chevron.right", label:localized("查看更多便签","More Notes")) {
                                    if let id=page.next {
                                        rope.clearHover(pause:0.28)
                                        rope.animate(RopeEase.cubicOut,seconds:0.25) { scroll.scrollTo(id,anchor:.leading) }
                                    }
                                }.disabled(page.next == nil)
                            }
                            .padding(.horizontal, 6)
                            .modifier(RopeGlass(theme: theme))
                            .ropeHit()
                            .transition(rope.motion == 0 ? .identity : .opacity.animation(.easeOut(duration:0.12)))
                        }
                    }
                }
                Button(action: rope.newNote) {
                    Image(systemName: "plus").font(.system(size: 16, weight: .semibold))
                        .frame(width: 36, height: 36)
                        .foregroundStyle(theme.background)
                        .background(theme.brass, in: .rect(cornerRadius: 8))
                        .overlay {
                            RoundedRectangle(cornerRadius: 8)
                                .strokeBorder(theme.brassDeep.opacity(0.45), lineWidth: 1)
                        }
                        .shadow(color: theme.brassDeep.opacity(0.22), radius: 5, y: 2)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(localized("新增便签", "New Note"))
                .help(localized("新增便签", "New Note"))
                .scaleEffect(plusHovered && rope.motion > 0 ? 1.08 : 1)
                .animation(
                    rope.motion == 0 ? nil : .easeOut(duration: 0.14),
                    value: plusHovered
                )
                .onHover { plusHovered = $0 }
                .ropeHit()
                .frame(maxWidth: .infinity, alignment: .trailing)
                .padding(.trailing, 18)
                .padding(.top, 23 + rope.menuClearance)
                hoverDetail(for: cards)
                    .animation(rope.motion == 0 ? nil : .easeOut(duration:0.10),value:hoveredNote == nil)
                    .zIndex(3)
            }
            .frame(height: max(80, rope.height - 57), alignment: .top)
            if let note = rope.dueNote {
                HStack(spacing: 10) {
                    Image(systemName: "bell.badge")
                    Text(note.title).font(.callout.weight(.medium)).lineLimit(1)
                    Button(localized("关闭提醒提示", "Dismiss Reminder"), systemImage: "xmark") { rope.clearDue() }
                        .labelStyle(.iconOnly).buttonStyle(.plain)
                }
                .padding(.horizontal, 14).padding(.vertical, 8)
                .foregroundStyle(theme.ink)
                .background(theme.raised.opacity(0.96), in: .rect(cornerRadius: 7))
                .overlay { RoundedRectangle(cornerRadius: 7).strokeBorder(theme.line) }
                .ropeHit()
                .transition(.opacity)
            }
            Spacer(minLength: 0)
        }
        .overlay(alignment: .top) {
            if let drag=rope.drag {
                Text(localized("第 \(drag.target+1) 位 · 共 \(drag.count) 张","Position \(drag.target+1) of \(drag.count)"))
                    .monospacedDigit().font(.caption.weight(.medium))
                    .padding(.horizontal,12).padding(.vertical,6)
                    .modifier(RopeGlass(theme:theme))
                    .offset(x:detailCenter(width:144,anchorX:drag.centerX)-rope.width/2,
                            y:(paperRects.values.map(\.maxY).max() ?? 156) + 28 - prefs.value.cord.verticalOffset)
                    .transition(.opacity).allowsHitTesting(false)
            }
            if let id = rope.quickID, let note = store.note(id), let paper = paperRects[id] {
                let w = min(334,rope.width-30)
                DetectedTime(note:note,apply:$rope.parseTime)
                    .id(id)
                    .frame(width:w)
                    .shadow(color:.black.opacity(0.14),radius:7,y:3)
                    .ropeHit()
                    .offset(x:detailCenter(width:w,anchorX:paper.midX)-rope.width/2,
                            y:paper.maxY+12-prefs.value.cord.verticalOffset)
            }
            if rope.dueNote == nil && rope.reminderID == nil && rope.editing == nil && rope.dragging == nil {
                let bottom = paperRects.values.map(\.maxY).max() ?? 140
                let belowPaper = bottom + 42 + hoverDetailHeight - prefs.value.cord.verticalOffset
                let belowPages = showPager ? pagerBottom + 12 : 0
                FeedbackBar(store:store).ropeHit()
                    .padding(.top,max(0,min(rope.height-85,max(belowPaper,belowPages))))
            }
            if let id = rope.reminderID, let note = store.note(id), note.active {
                let w = min(445, rope.width-22)
                let center = detailCenter(width:w,anchorX:pegRects[id]?.midX ?? rope.width/2)
                TimingPanel(note: note, store: store, reminders: reminders, onDone: rope.endReminder, tab: $rope.timingTab)
                .id(id)
                .padding(16)
                .frame(width: w)
                .background(theme.raised.opacity(0.97), in: .rect(cornerRadius: 10))
                .overlay { RoundedRectangle(cornerRadius: 10).strokeBorder(theme.line) }
                .shadow(color: .black.opacity(0.26), radius: 14, y: 5)
                .ropeHit()
                .offset(x:center-rope.width/2)
                .padding(.top,max(40 + rope.menuClearance,
                                 min(rope.height-390,(paperRects[id]?.maxY ?? 140) + 14 - prefs.value.cord.verticalOffset)))
                .transition(rope.motion == 0 ? .identity : .opacity.combined(with:.scale(scale:0.97,anchor:.top)))
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .ignoresSafeArea()
        .animation(rope.motion == 0 ? nil : .smooth(duration:0.18),value:rope.reminderID)
        .tint(theme.accent)
        .environment(\.noteMotion,rope.motion)
        .environment(\.colorScheme, prefs.value.scheme ?? systemScheme)
        .offset(y: rope.revealed
                ? prefs.value.cord.verticalOffset
                : (rope.duration == 0 ? prefs.value.cord.verticalOffset : -178))
        .opacity(rope.revealed ? 1 : 0)
        .coordinateSpace(name: "rope")
        .onChange(of: rope.revealed) { _, shown in
            if !shown {
                rope.clearHover()
                hoverDetailHeight = 0
            }
            swing(shown)
        }
        .onChange(of: cards.map(\.id)) { _, ids in
            rope.measurements.retain(ids:Set(ids))
            if let active=rope.dragging, !ids.contains(active) { rope.cancelReordering() }
        }
        .onChange(of: hoveredNote) { _, note in
            expandedLinks=nil
            if note == nil { hoverDetailHeight = 0 }
            publishHitRects()
        }
        .onPreferenceChange(HoverDetailHeightKey.self) { height in
            hoverDetailHeight = height
            publishHitRects()
        }
        .onPreferenceChange(PaperRects.self) { rects in
            paperRects = rects
            publishHitRects()
        }
        .onPreferenceChange(PegRects.self) { rects in
            pegRects = rects
            publishHitRects()
        }
        .onPreferenceChange(CardRects.self) { rects in
            let clip = CGRect(x: 72, y: 0, width: max(1, rope.width - 144), height: rope.height)
            rope.targets = rects.mapValues { $0.intersection(clip) }
            publishHitRects()
        }
        .onPreferenceChange(HitRects.self) { controlRects = $0 }
        .onChange(of: controlRects) { _, _ in
            publishHitRects()
        }
    }

    @Environment(\.colorScheme) private var systemScheme
    private var theme: StudioTheme { .resolve(prefs.value.scheme ?? systemScheme) }

    private func canShowDetail(for note: Note) -> Bool {
        (note.dueAt != nil || (note.reminder ?? .distantPast) > .now || !note.subtaskItems.isEmpty || !note.links.isEmpty)
            && rope.editing == nil && rope.dragging == nil && rope.reminderID == nil
    }

    private func detailCoversPager(bottom:CGFloat) -> Bool {
        guard let id=hoveredNote, let paper=paperRects[id], let note=store.note(id),
              canShowDetail(for:note) else { return false }
        let pager = CGRect(x:rope.width/2-90,y:bottom+prefs.value.cord.verticalOffset-34,width:180,height:42)
        return detailHoverRect(for:note,paper:paper).intersects(pager)
    }

    private func detailHoverRect(for note:Note, paper:CGRect) -> CGRect {
        let width=detailWidth(for:note,cardWidth:cardWidth(note))
        let center=detailCenter(width:width,anchorX:pegRects[note.id]?.midX ?? paper.midX)
        // A neighbour may hang lower, especially with individual note scaling.
        let edge=paperRects.values.filter { $0.maxX>center-width/2 && $0.minX<center+width/2 }
            .map(\.maxY).max() ?? paper.maxY
        let top=max(edge,paper.maxY+paper.height*0.06*rope.motion)+detailGap
        return CGRect(x:center-width/2,y:top,width:width,height:hoverDetailHeight)
    }

    private func publishHitRects() {
        let rects = rope.targets.values.filter { !$0.isNull && $0.width > 0 }
        let clip = CGRect(x:RopeStrip.inset,y:0,width:max(1,rope.width-2*RopeStrip.inset),height:rope.height)
        var areas = paperRects.mapValues { $0.insetBy(dx:-3,dy:-3).intersection(clip) }
        var detail: CGRect?
        if let id=hoveredNote, let paper=paperRects[id], let note=store.note(id) {
            let growth=0.06*rope.motion
            areas[id] = paper.insetBy(dx:-paper.width*growth/2-3,dy:-3)
                .union(paper.offsetBy(dx:0,dy:paper.height*growth)).intersection(clip)
            if canShowDetail(for:note) {
                let panel=detailHoverRect(for:note,paper:paper)
                detail=panel.insetBy(dx:-5,dy:-5)
            }
        }
        rope.setHitRects(rects+controlRects,papers:areas,detail:detail)
    }

    private func swing(_ shown: Bool) {
        swingTask?.cancel()
        sway = 0
        guard shown, rope.motion > 0 else { return }
        let motion = rope.motion
        sway = -3.6 * motion
        swingTask = Task { @MainActor in
            for (angle, seconds) in [(2.0, 0.23), (-0.85, 0.20), (0.0, 0.18)] {
                if Task.isCancelled { return }
                rope.animate(RopeEase.cubicOut, seconds: seconds) { sway = angle * motion }
                try? await Task.sleep(for: .seconds(seconds * motion))
            }
        }
    }

    private func pageButton(_ icon: String, label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) { Image(systemName: icon).frame(width: 27, height: 27) }
            .buttonStyle(.plain).help(label).accessibilityLabel(label)
    }

    private func cardWidth(_ note: Note) -> CGFloat {
        182 * note.displayScale(default: prefs.value.scale)
    }

    private func card(_ note: Note, width: CGFloat, centerX: CGFloat, editing: Bool) -> some View {
        let dragging = rope.dragging == note.id
        let shift = rope.drag?.shift(note.id) ?? 0
        let fontSize = max(12, 15 * note.displayScale(default: prefs.value.scale))
        let activeHeight = rope.measurements.height(note,width:width,editing:editing)
        let hovering = hoveredNote == note.id && !editing && !dragging
        let projectedX = centerX + (dragging ? rope.drag?.translation ?? 0 : shift)
        let cordY = CordStyle.lineY(at: projectedX / max(1, rope.width), lift: rope.edgeLift, preview: false)
        let pegOffset = max(0, cordY - 1) - cardRowTop
        return VStack(spacing: -6) {
            peg
                .zIndex(1)
                .help(localized("拖动排序，停在边缘继续滚动", "Drag to reorder. Hold at an edge to scroll."))
                .accessibilityLabel(localized("排序夹子", "Reorder Clip"))
                .gesture(DragGesture(minimumDistance: 4, coordinateSpace: .named("rope"))
                    .onChanged { drag in
                        if rope.dragging == nil { rope.beginReordering(note.id,at:drag.startLocation.x) }
                        rope.updateReordering(note.id,translation:drag.translation.width)
                    }
                    .onEnded { drag in
                        if rope.dragging == note.id { rope.endHorizontalDrag(translation:drag.translation.width) }
                    })
                .background {
                    GeometryReader { geo in
                        Color.clear.preference(
                            key: PegRects.self,
                            value: [note.id: geo.frame(in: .named("rope"))]
                        )
                    }
                }
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 5) {
                    if !editing, !note.text.isEmpty {
                        actionButton(note.reminder == nil ? "bell" : "bell.fill", label: localized("稍后再挂、提醒与截止", "Hang Later, Reminder and Deadline")) { rope.openReminder(note.id) }
                    }
                    Spacer()
                    if editing {
                        Button(rope.quickID == note.id ? localized("↩ 挂上", "↩ Hang") : localized("完成编辑", "Finish Editing"), action: rope.finishEditing)
                            .buttonStyle(.plain).font(.caption.weight(.semibold))
                            .help(localized("完成编辑（⌘↩）", "Finish Editing (⌘↩)"))
                    } else {
                        actionButton("checkmark", label: localized("完成任务", "Complete Task")) { perform(.complete, note) }
                        if note.hanging {
                            actionButton("xmark", label: localized("从绳上收起", "Take Down")) { perform(.unhang, note) }
                        }
                    }
                }
                .frame(height: 29)
                if editing {
                    NativeEditor(text: note.editingText, highlights: note.highlightPhrases,
                                 ink: NSColor(srgbRed: 0.188, green: 0.161, blue: 0.129, alpha: 1),
                                 size: fontSize, focus: true, enterToFinish: rope.quickID == note.id,
                                 onChange: { store.edit(note.id, text: $0) },
                                 onFinish: rope.finishEditing, onEscape: rope.finishEditing,
                                 onHighlightsChange: { values in
                                     store.update(note.id) {
                                         $0.highlights = values.isEmpty ? nil : values
                                     }
                                 })
                    if note.blankDraft { draftActions(note) }
                } else if note.blankDraft {
                    VStack(alignment: .leading, spacing: 8) {
                        Button(localized("继续编辑空白草稿", "Keep Editing Blank Draft")) { rope.beginEditing(note.id) }.buttonStyle(.plain)
                        draftActions(note)
                        Spacer(minLength: 0)
                    }
                    .font(.callout)
                } else {
                    Button { rope.activate(note.id) } label: {
                        Text(note.text.isEmpty ? AttributedString(localized("点击输入待办", "Click to enter a task")) : note.highlightedText)
                            .font(.system(size: fontSize))
                            .lineSpacing(3).multilineTextAlignment(.leading)
                            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(!note.links.isEmpty ? Attachment.openLabel(note.links) : note.text.isEmpty ? localized("输入新便签", "Enter a New Note") : localized("编辑便签，\(note.title)", "Edit note, \(note.title)"))
                    .simultaneousGesture(reorderGesture(note.id))
                    .help(note.links.isEmpty ? localized("长按并左右拖动以排序", "Hold and drag left or right to reorder") : Attachment.openLabel(note.links) + localized(" · 右键编辑"," · Right-click to edit"))
                }
            }
            .padding(.horizontal, 12).padding(.bottom, 19)
            .frame(width: width, height: activeHeight)
            .foregroundStyle(Color.paperInk)
            .background {
                PaperSurface(paper: note.paper, shade: note.shade, seed: note.paperSeed)
            }
            .clipShape(DeckledPaper(seed: note.paperSeed))
            .shadow(color: .black.opacity(0.20), radius: 7, x: 1, y: 5)
            .scaleEffect(hovering ? 1 + 0.06 * rope.motion : 1, anchor: .top)
            .animation(rope.motion == 0 ? nil : .easeOut(duration: 0.20), value: hovering)
            .background {
                GeometryReader { geo in
                    Color.clear.preference(
                        key: PaperRects.self,
                        value: [note.id: geo.frame(in: .named("rope"))]
                    )
                }
            }
            .modifier(AttachmentDrop(id: note.id, store: store))
            .contextMenu {
                Button(localized("编辑正文", "Edit Note")) { rope.beginEditing(note.id) }
                Button(localized("设置提醒", "Set Reminder")) { rope.openReminder(note.id) }.disabled(note.text.isEmpty)
                Button(localized("稍后再挂…", "Hang Later…")) { rope.openReminder(note.id, tab: 0) }
                Button(localized("截止时间与重新安排…", "Deadline and Rescheduling…")) { rope.openReminder(note.id, tab: 2) }
                if !note.links.isEmpty {
                    Menu(localized("打开附件", "Open Attachment")) {
                        ForEach(note.links, id: \.self) { url in
                            Button(Attachment.title(url,among:note.links)) { Attachment.open(url, store: store) }
                        }
                    }
                }
                Menu(localized("纸张样式", "Paper Texture")) {
                    ForEach(Paper.allCases) { option in
                        Button(option.title) { store.update(note.id) { $0.paper = option } }
                    }
                }
                Menu(localized("纸张颜色", "Paper Color")) {
                    ForEach(Shade.allCases) { option in
                        Button(option.title) { store.update(note.id) { $0.shade = option } }
                    }
                }
                Divider()
                Button(localized("完成任务", "Complete Task")) { perform(.complete, note) }
                Button(localized("从绳上收起", "Take Down")) { perform(.unhang, note) }
                Button(localized("移到最近删除", "Move to Recently Deleted"), role: .destructive) { perform(.delete, note) }
            }
        }
        .zIndex(hovering || dragging ? 1 : 0)
        .rotationEffect(.degrees(editing || dragging || rope.motion == 0 ? 0 :
                                 note.tiltDegrees + (note.id.uuid.1.isMultiple(of: 2) ? sway * 0.42 : -sway * 0.30)), anchor: .top)
        .opacity(dragging ? 0.94 : 1)
        .shadow(color: .black.opacity(dragging ? 0.18 : 0),radius:8,y:6)
        .offset(y: pegOffset)
        .background {
            GeometryReader { geo in
                Color.clear.preference(key: CardRects.self, value: [note.id: geo.frame(in: .named("rope"))])
            }
        }
        .offset(x:shift)
        .animation(rope.motion == 0 ? nil : .smooth(duration:rope.dragging == nil ? 0.20 : 0.15),value:shift)
        .offset(x:dragging ? (rope.drag?.translation ?? 0) : 0,y:dragging ? -3*rope.motion : 0)
        .transition(rope.motion == 0 ? .identity : .asymmetric(
            insertion:.offset(y:-10).combined(with:.opacity),
            removal:.offset(y:20).combined(with:.scale(scale:0.94,anchor:.top)).combined(with:.opacity)))
        .onDisappear { if hoveredNote == note.id { rope.clearHover() } }
    }

    private func detailWidth(for note:Note,cardWidth:CGFloat) -> CGFloat {
        var width=min(312,max(276,cardWidth+80))
        if note.effectiveSubtaskLayout == .horizontal {
            width=max(width,16+CGFloat(note.subtaskItems.count)*148)
        }
        return min(rope.width-20,width)
    }

    private func detailCenter(width:CGFloat,anchorX:CGFloat) -> CGFloat {
        let inset=width/2+10
        return min(max(inset,rope.width-inset),max(inset,anchorX))
    }

    @ViewBuilder
    private func hoverDetail(for cards:[Note]) -> some View {
        if let id=hoveredNote,let note=cards.first(where:{ $0.id == id }),
           canShowDetail(for:note),let paper=paperRects[id] {
            let rect=detailHoverRect(for:note,paper:paper)
            let fontSize=min(14,max(12,12.5*note.displayScale(default:prefs.value.scale)))
            let expanded=Binding(get:{ expandedLinks==id },set:{ expandedLinks=$0 ? id:nil })
            let content=RopeDetails(store:store,rope:rope,note:note,theme:theme,fontSize:fontSize,showAll:expanded)
            let available=max(90,rope.height-rect.minY-94)
            let shape=RoundedRectangle(cornerRadius:14,style:.continuous)
            ViewThatFits(in:.vertical) {
                content.fixedSize(horizontal:false,vertical:true)
                ScrollView { content }.frame(height:available)
            }
            .frame(width:rect.width)
            .background(theme.surface)
            .clipShape(shape)
            .overlay { shape.strokeBorder(theme.line,lineWidth:1).allowsHitTesting(false) }
            .shadow(color:.black.opacity(0.18),radius:10,y:4)
            .modifier(DetailEntrance())
            .background {
                GeometryReader { geo in
                    Color.clear.preference(key:HoverDetailHeightKey.self,value:geo.size.height)
                }
            }
            .frame(maxHeight:available,alignment:.top)
            .offset(x:rect.midX-rope.width/2,y:rect.minY-prefs.value.cord.verticalOffset)
            .id(id)
            .transition(rope.motion == 0 ? .identity : .asymmetric(insertion:.identity,removal:.opacity))
        }
    }

    private func reorderGesture(_ id: UUID) -> some Gesture {
        LongPressGesture(minimumDuration: 0.26, maximumDistance: 12)
            .sequenced(before: DragGesture(minimumDistance: 5, coordinateSpace: .named("rope")))
            .onChanged { phase in
                guard case .second(true, let drag?) = phase,
                      rope.editing == nil, rope.reminderID == nil else { return }
                if rope.dragging == nil {
                    guard abs(drag.translation.width) > abs(drag.translation.height) else { return }
                    rope.beginReordering(id,at:drag.startLocation.x)
                }
                rope.updateReordering(id,translation:drag.translation.width)
            }
            .onEnded { phase in
                guard rope.dragging == id else { return }
                if case .second(true, let drag?) = phase {
                    rope.endHorizontalDrag(translation: drag.translation.width)
                } else {
                    rope.cancelReordering()
                }
            }
    }

    private var peg: some View {
        VStack(spacing: 0) {
            Capsule()
                .fill(theme.brassDeep.opacity(0.84))
                .frame(width: 14, height: 3)
            RoundedRectangle(cornerRadius: 1.8)
                .fill(LinearGradient(
                    colors: [theme.brass.opacity(0.96), theme.brassDeep],
                    startPoint: .top,
                    endPoint: .bottom
                ))
                .frame(width: 8, height: 23)
                .overlay {
                    Rectangle()
                        .fill(Color.white.opacity(0.22))
                        .frame(width: 1)
                        .padding(.vertical, 4)
                }
            }
            .shadow(color: theme.brassDeep.opacity(0.24), radius: 2, y: 2)
            .frame(width: 38, height: 26)
            .contentShape(Rectangle())
    }

    private func perform(_ action: NoteAction, _ note: Note) {
        if rope.editing == note.id { rope.finishEditing() }
        if rope.dueNote?.id == note.id { rope.clearDue() }
        store.perform(action, on: note.id)
    }

    private func draftActions(_ note: Note) -> some View {
        HStack {
            Button(localized("恢复正文", "Restore Text")) { store.update(note.id) { $0.blankDraft = false } }
            Button(localized("删除", "Delete")) { perform(.delete, note) }
        }
        .font(.caption)
    }

    private func actionButton(_ icon: String, label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon)
                .font(.system(size: 10.5, weight: .semibold))
                .foregroundStyle(Color.paperInk.opacity(0.58))
                .frame(width: 24, height: 24)
                .contentShape(Rectangle())
        }
        .buttonStyle(PaperActionStyle()).accessibilityLabel(label).help(label)
    }
}


private struct RopeGlass: ViewModifier {
    let theme: StudioTheme

    func body(content: Content) -> some View {
        content
            .foregroundStyle(theme.ink)
            .background(theme.raised.opacity(0.94), in: .rect(cornerRadius: 7))
            .overlay { RoundedRectangle(cornerRadius: 7).strokeBorder(theme.line, lineWidth: 1) }
    }
}
