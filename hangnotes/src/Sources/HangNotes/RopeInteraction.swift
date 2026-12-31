import AppKit
import SwiftUI

// Layout uses the full document, not just the part between the two screen edges.
struct RopeStrip {
    struct Slot: Identifiable {
        let note: Note
        let width: CGFloat
        let spacing: CGFloat
        let center: CGFloat
        var id: UUID { note.id }
    }

    static let inset: CGFloat = 72
    let slots: [Slot]
    let length: CGFloat
    let viewport: CGFloat
    var overflow: Bool { length > viewport }
    var leading: CGFloat { Self.inset + max(0, (viewport - length) / 2) }

    init(notes: [Note], width: CGFloat, preferences: Preferences) {
        viewport = max(1,width - 2 * Self.inset)
        var x: CGFloat = 14
        slots = notes.map { note in
            let w = 182 * note.displayScale(default:preferences.scale)
            let gap = min(72,max(8,note.gapAfter ?? preferences.noteGap))
            let slot = Slot(note:note,width:w,spacing:gap,center:x+w/2)
            x += w + (note.id == notes.last?.id ? 0 : gap)
            return slot
        }
        length = x + 14
    }

    func frames(offset: CGFloat) -> [UUID:CGRect] {
        Dictionary(uniqueKeysWithValues: slots.map {
            ($0.id, CGRect(x:leading + $0.center - offset - $0.width/2,y:0,width:$0.width,height:1))
        })
    }
}

struct RopeDrag {
    let id: UUID
    let source: Int
    let startOffset: CGFloat
    let startX: CGFloat
    private let firstMovable: Int
    private let indices: [UUID:Int]
    private let ids: [UUID]
    private let displacements: [CGFloat]
    private let stride: CGFloat
    private(set) var target: Int
    private(set) var translation: CGFloat = 0
    private(set) var pointerX: CGFloat
    var destination: UUID { ids[target] }
    var count: Int { ids.count }
    private let startCenter: CGFloat
    private let centerLimits: ClosedRange<CGFloat>
    private(set) var centerX: CGFloat

    init?(strip: RopeStrip, id: UUID, startOffset: CGFloat, pointerX: CGFloat?) {
        guard let index=strip.slots.firstIndex(where:{ $0.id == id }),
              strip.slots[index].note.hanging else { return nil }
        self.id=id
        firstMovable = strip.slots.firstIndex(where: { $0.note.hanging }) ?? index
        source=index
        target=index
        let slot=strip.slots[index]
        self.startOffset=startOffset
        startCenter=strip.leading + slot.center - startOffset
        centerX=startCenter
        let margin=min(strip.viewport/2,slot.width/2 + 4)
        centerLimits=(RopeStrip.inset + margin)...(RopeStrip.inset + strip.viewport - margin)
        startX=pointerX ?? startCenter
        self.pointerX=startX
        ids=strip.slots.map(\.id)
        indices=Dictionary(uniqueKeysWithValues:ids.enumerated().map { ($1,$0) })
        stride=slot.width + slot.spacing
        // The dragged item's final centre changes by the widths of its neighbours.
        var positions=Array(repeating:CGFloat.zero,count:strip.slots.count)
        for i in strip.slots.indices.dropFirst(index+1) {
            positions[i]=positions[i-1]+strip.slots[i].width+strip.slots[i].spacing
        }
        for i in strip.slots.indices.prefix(index).reversed() {
            positions[i]=positions[i+1]-strip.slots[i].width-strip.slots[i].spacing
        }
        displacements=positions
    }

    mutating func update(distance: CGFloat, scrollOffset: CGFloat) {
        pointerX=startX+distance
        // The pointer may reach the edge, but keep the label and peg inside the scroll clip.
        centerX=min(centerLimits.upperBound,max(centerLimits.lowerBound,startCenter+distance))
        translation=centerX-startCenter+scrollOffset-startOffset
        // A small dead band keeps adjacent slots from trading places on every jitter.
        while target+1 < ids.count && translation > (displacements[target]+displacements[target+1])/2+6 { target += 1 }
        while target > firstMovable && translation < (displacements[target]+displacements[target-1])/2-6 { target -= 1 }
    }

    func shift(_ other: UUID) -> CGFloat {
        guard let index=indices[other] else { return 0 }
        if index>source && index<=target { return -stride }
        if index<source && index>=target { return stride }
        return 0
    }

    static func edgeSpeed(at x: CGFloat, width: CGFloat) -> CGFloat {
        let zone = min(72, max(32, (width - 2 * RopeStrip.inset) * 0.12))
        let distance = min(x, width-x) - RopeStrip.inset
        let t = min(1, max(0, 1-distance/zone))
        return (x < width/2 ? -1 : 1) * t * (130 + 660*t)
    }
}

// Reuse text measurements while the pointer moves. A steady pager can be clicked repeatedly.
@MainActor
final class RopeMeasurements {
    private var cache: [UUID:(text:String,width:CGFloat,measured:CGFloat)] = [:]

    func retain(ids:Set<UUID>) {
        cache = cache.filter { ids.contains($0.key) }
    }

    func tallest(in strip:RopeStrip) -> CGFloat {
        strip.slots.reduce(0) { max($0,height($1.note,width:$1.width,editing:false)) }
    }

    func height(_ note:Note,width:CGFloat,editing:Bool) -> CGFloat {
        let text = note.text.isEmpty ? localized("点击输入待办","Click to enter a task") : note.text
        let measured:CGFloat
        if let saved=cache[note.id], saved.width == width, saved.text == text {
            measured=saved.measured
        } else {
            let font = NSFont.systemFont(ofSize:max(12,15*(width/182)))
            let paragraph = NSMutableParagraphStyle()
            paragraph.lineSpacing = 3
            measured = ceil((String(text.prefix(1800)) as NSString).boundingRect(
                with:CGSize(width:width-24,height:.greatestFiniteMagnitude),
                options:[.usesLineFragmentOrigin,.usesFontLeading],
                attributes:[.font:font,.paragraphStyle:paragraph]
            ).height)
            cache[note.id]=(text,width,measured)
        }
        if editing { return min(246,max(note.blankDraft ? 150 : 116,measured+60)) }
        return min(232,max(note.blankDraft ? 100 : 82*(width/182),measured+52))
    }
}

// Keep SwiftUI's native trackpad scrolling. Only take over for wheel steps and edge drags.
struct RopeScrollProbe: NSViewRepresentable {
    let rope: RopeController
    final class Probe: NSView {
        weak var controller: RopeController?
        private weak var clip: NSClipView?
        private var scheduled = false

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            attach()
        }

        func attach() {
            let scroll = window == nil ? nil : enclosingScrollView
            guard clip !== scroll?.contentView else { return }
            NotificationCenter.default.removeObserver(self)
            clip = scroll?.contentView
            guard let clip else { return }
            controller?.rowScroller = scroll
            clip.postsBoundsChangedNotifications = true
            NotificationCenter.default.addObserver(self, selector:#selector(boundsChanged),
                name:NSView.boundsDidChangeNotification, object:clip)
            boundsChanged()
        }

        @objc private func boundsChanged() {
            // Coalesce native scrolling and avoid publishing inside a SwiftUI layout pass.
            guard !scheduled else { return }
            scheduled = true
            DispatchQueue.main.async { [weak self] in
                guard let self else { return }
                self.scheduled = false
                if let clip = self.clip, self.controller?.rowScroller?.contentView === clip {
                    self.controller?.syncOffset()
                }
            }
        }
        override func hitTest(_ point: NSPoint) -> NSView? { nil }
    }
    func makeNSView(context: Context) -> Probe {
        let view=Probe()
        view.controller=rope
        return view
    }
    func updateNSView(_ view: Probe, context: Context) {
        view.attach()
    }
}

// The panel can be wider than its note and sit below a taller neighbour.
struct RopeHoverPassage {
    let paper:CGRect
    let panel:CGRect

    func contains(_ point:CGPoint) -> Bool {
        let start=paper.maxY-6
        let end=max(start+1,panel.minY+5)
        guard point.y>=start,point.y<=end else { return false }
        let progress=(point.y-start)/(end-start)
        let left=paper.minX+(panel.minX-paper.minX)*progress
        let right=paper.maxX+(panel.maxX-paper.maxX)*progress
        return point.x>=left-10 && point.x<=right+10
    }

    // Only extend the switch delay while the cursor is making progress toward the panel.
    func approaching(_ point:CGPoint,from last:CGPoint) -> Bool {
        let dy=point.y-last.y
        guard dy>0.4,dy>abs(point.x-last.x)*0.28,
              point.y>=paper.maxY-20,point.y<panel.minY,
              last.y<panel.minY,point.x>=panel.minX-6,point.x<=panel.maxX+6 else { return false }
        return paper.contains(last) || contains(last) || contains(point)
    }
}
