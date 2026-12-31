import Foundation
import SwiftUI
import AppKit
@main
struct UITest {
    @MainActor static func main(){
        setbuf(stdout,nil)
        let application = NSApplication.shared
        let driver=UIRunner()
        application.delegate=driver
        application.setActivationPolicy(.accessory)
        DispatchQueue.main.asyncAfter(deadline:.now()+120) { print("UI test timed out"); exit(1) }
        application.run()
        withExtendedLifetime(driver) {}
    }
}
@MainActor
final class UIRunner: NSObject, NSApplicationDelegate {
    let directory=URL(fileURLWithPath:FileManager.default.currentDirectoryPath).appendingPathComponent("isolated")
    lazy var store=NoteStore(directory:FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString))
    let prefs=PreferencesStore(defaults:UserDefaults(suiteName:"com.jack.hangnotes.qa")!)
    lazy var reminders=Reminders(store:store)
    lazy var rope=RopeController(store:store,prefs:prefs,reminders:reminders)
    var window: NSWindow!
    var host: NSView!
    func applicationDidFinishLaunching(_ notification:Notification) {
        Task { await runChecks() }
    }
    func snap(_ name:String) throws {
        host.layoutSubtreeIfNeeded()
        guard let rep=host.bitmapImageRepForCachingDisplay(in:host.bounds) else { print("skipped",name,host.bounds);return }
        host.cacheDisplay(in:host.bounds,to:rep)
        try rep.representation(using:.png,properties:[:])!.write(to:directory.appendingPathComponent(name+".png"))
    }
    func wait(_ secs:Double = 0.46) async {
        try? await Task.sleep(nanoseconds:UInt64(secs*1e9))
    }
    func checkPanelTravel(from a:UUID,through b:UUID,to c:UUID) async {
        let saved=[a,b,c].compactMap { store.note($0) }
        let times:[TimeInterval]=[13200,2360,50000]
        for (index,id) in [a,b,c].enumerated() {
            store.update(id) {
                $0.ropeScale=[0.8,1.35,1.0][index]
                $0.text=["物理实验报告","APCS 补考复习","整理采访素材"][index]
                $0.dueAt=Date().addingTimeInterval(times[index])
                $0.subtasks=[Subtask(text:"核对小组资料"),Subtask(text:"整理错题",attachments:["https://example.com/class"])]
                $0.attachments=[directory.appendingPathComponent("Experiment.docx").absoluteString]
            }
        }
        rope.showManually()
        await wait(0.55)
        let f=rope.targets[a]!, g=rope.targets[b]!, h=rope.targets[c]!
        let origin=CGPoint(x:f.maxX-8,y:f.maxY-10)
        let middle=CGPoint(x:g.midX,y:g.midY+8)
        let last=CGPoint(x:h.midX,y:h.midY+8)
        rope.hover(at:origin)
        await wait(0.32)
        assert(rope.hoverID==a)
        let panel=rope.hoverDetail!
        try! snap("orange")
        let edge=CGPoint(x:f.maxX+21,y:panel.minY-8)
        for i in 1...10 {
            let t=CGFloat(i)/10
            rope.hover(at:CGPoint(x:origin.x+t*(edge.x-origin.x),y:origin.y+t*(edge.y-origin.y)))
            await wait(0.030)
            assert(rope.hoverID==a)
        }
        for p in [CGPoint(x:panel.maxX-18,y:panel.minY+62),CGPoint(x:panel.minX+20,y:panel.maxY-20),
                  CGPoint(x:panel.minX+16,y:panel.minY-6)] {
            rope.hover(at:p)
            await wait(0.24)
            assert(rope.hoverID==a)
        }
        rope.hover(at:origin)
        for _ in 0..<3 {
            rope.hover(at:middle)
            await wait(0.04)
            rope.hover(at:origin)
            await wait(0.03)
            assert(rope.hoverID==a)
        }
        rope.hover(at:middle)
        await wait(0.035)
        rope.hover(at:last)
        await wait(0.32)
        assert(rope.hoverID==c && rope.hoverDetail!.contains(CGPoint(x:h.midX,y:rope.hoverDetail!.midY)))
        rope.hover(at:middle)
        await wait(0.32)
        assert(rope.hoverID==b && rope.hoverDetail!.midX>panel.midX)
        try! snap("red")
        prefs.value.theme="dark"
        await wait(0.3)
        try! snap("redDark")
        rope.hover(at:origin)
        await wait(0.35)
        assert(rope.hoverID==a)
        try! snap("orangeDark")
        rope.hover(at:CGPoint(x:f.maxX+21,y:f.maxY+19))
        await wait(0.32)
        assert(rope.hoverID==b)
        prefs.value.motion=0
        prefs.value.theme="light"
        await wait(0.20)
        rope.hover(at:origin)
        await wait(0.19)
        assert(rope.hoverID==a)
        rope.hover(at:middle)
        rope.clearHover()
        await wait(0.26)
        assert(rope.hoverID==nil && rope.hoverDetail==nil)
        for prior in saved { store.update(prior.id) { $0=prior } }
        prefs.value.motion=1
        await wait(0.32)
        print("diagonal passage, attachment, subtask, edge return, rapid handoff, reduced motion and cancellation passed")
    }

    func runChecks() async {
        assert(DesktopSession.isolated && DesktopSession.headless)
        UserDefaults.standard.set(true,forKey:"HasCompletedWelcome")
        prefs.language = .chinese
        prefs.value.theme="light"
        prefs.value.motion=1
        prefs.value.automaticPrivacy=false
        prefs.value.manualPrivacy=false
        let n=store.create(prefs.value,dueAt:.now.addingTimeInterval(-7200))!
        store.edit(n,text:"模拟任务 · 交物理报告")
        store.attach(URL(string:"https://example.com/exercises")!,to:n)
        let m=store.create(prefs.value)!
        store.edit(m,text:"给相机充电")
        store.finish(m)
        await wait(0.65)
        rope.newNote()
        print("instant, editor is set",rope.editing != nil)
        await wait()
        guard let win=NSApp.windows.first(where: { $0 is RopePanel }), let view=win.contentView else { print("No RopePanel"); exit(1) }
        window=win;host=view
        print("editing:",rope.editing != nil, "quick:", rope.quickID != nil, "panel visible",win.isVisible,win.frame,"key",win.isKeyWindow)
        try! snap("capture")
        guard let editor=win.firstResponder as? NativeEditor.TextView else { print("FAIL: focus",String(describing:win.firstResponder));exit(2) }
        editor.insertText("明晚8点交报告，提前30分钟提醒我",replacementRange:NSRange(location:NSNotFound,length:0))
        await wait(0.7)
        try! snap("detected")
        let event=NSEvent.keyEvent(with:.keyDown,location:.zero,modifierFlags:[],timestamp:0,windowNumber:win.windowNumber,context:nil,characters:"\r",charactersIgnoringModifiers:"\r",isARepeat:false,keyCode:36)!
        editor.keyDown(with:event)
        await wait(0.2)
        print("quick note",store.hanging.count,store.hanging.last?.text=="交报告" && store.hanging.last?.dueAt != nil,rope.editing == nil)
        assert(store.hanging.count==3 && store.hanging.last?.text=="交报告" && store.hanging.last?.dueAt != nil && rope.editing==nil)
        for tab in 0...2 {
            rope.showManually()
            rope.openReminder(n,tab:tab)
            await wait(0.32)
            assert(rope.timingTab == tab && rope.reminderID == n)
            print("tab",tab,"open",rope.reminderID == n)
            try! snap("panel"+String(tab))
            rope.endReminder()
            await wait(0.14)
        }
        rope.showManually()
        await wait()
        let old=store.hanging.map(\.id)
        let sorted = rope.targets.filter{ !$0.value.isNull }.sorted{$0.value.midX < $1.value.midX}
        assert(sorted.count == 3)
        let d = sorted[2].value.midX-sorted[0].value.midX
        rope.beginReordering(old[0])
        rope.updateReordering(old[0],translation:d)
        assert(rope.drag?.destination == old[2] && (rope.drag?.shift(old[2]) ?? 0) < 0 && rope.drag?.shift(old[0]) == 0)
        rope.endHorizontalDrag(translation:d)
        assert(store.hanging.map(\.id) == [old[1],old[2],old[0]])
        store.move(old[0],to:old[1])
        assert(store.hanging.map(\.id) == old)
        print("reorder and preview passed")
        await wait()
        rope.newNote()
        print("after second creation",win.isVisible,win.isKeyWindow,rope.quickID != nil,rope.editing != nil)
        for _ in 0..<14 {
            await wait(0.15)
            if win.firstResponder is NativeEditor.TextView { break }
        }
        print("second editor focused",win.firstResponder is NativeEditor.TextView)
        guard let raw = win.firstResponder as? NativeEditor.TextView else { try? snap("secondFail");print("FAIL Second editor"); exit(5) }
        let rawText="明晚8点交报告"
        raw.insertText(rawText,replacementRange:NSRange(location:NSNotFound,length:0))
        rope.parseTime=false
        await wait()
        raw.keyDown(with:event)
        await wait()
        assert(store.hanging.last!.dueAt == nil && store.hanging.last!.text == rawText)
        store.perform(.delete,on:store.hanging.last!.id)
        store.purge(store.notes.last!.id)
        store.dismissFeedback()
        print("keep original selected")
        assert(win.alphaValue == 0 && win.ignoresMouseEvents)
        let extras=(1...11).map { i in
            let id=store.create(prefs.value)!
            store.edit(id,text:"采访清单 \(i)")
            store.finish(id)
            return id
        }
        func verifyRow(_ label:String, expected:Int) {
            let frames=rope.targets.values.filter { !$0.isNull && $0.width > 0 }.sorted { $0.minX<$1.minX }
            assert(frames.count >= min(2,expected))
            assert(zip(frames,frames.dropFirst()).allSatisfy { $0.maxX <= $1.minX + 0.5 })
            print("visible cards without overlap",label,frames.count,"of",expected)
        }
        for factor in [0.75,1.0,1.35] {
            prefs.value.noteGap=8
            prefs.value.scale=factor
            rope.showManually()
            await wait(0.69)
            verifyRow("scale \(factor)",expected:14)
        }
        for (index,id) in extras.enumerated() {
            store.update(id) { $0.ropeScale = index.isMultiple(of:2) ? 0.75 : 1.35 }
        }
        prefs.value.scale=1
        prefs.value.noteGap=20
        await wait(0.65)
        verifyRow("mixed",expected:14)
        try! snap("overflow")
        print("horizontal viewport",rope.rowScroller != nil,rope.rowScroller?.documentView?.frame.width ?? 0,rope.scrollOffset)
        guard rope.rowScroller != nil else {print("missing scroll view");exit(20)}
        let originalOrder=store.hanging.map(\.id)
        let first=originalOrder[0]
        let anchor=rope.targets[first]!.midX
        let toEdge=rope.width-73-anchor
        rope.beginReordering(first,at:anchor)
        rope.updateReordering(first,translation:toEdge)
        await wait(1.2)
        print("edge drag",rope.scrollOffset,rope.drag?.target ?? -1,store.hanging.count)
        assert(rope.scrollOffset>100 && rope.dragging == first && originalOrder == store.hanging.map(\.id))
        assert(abs(rope.rowOffset-rope.scrollOffset) < 1)
        try! snap("dragging")
        rope.cancelReordering()
        let cancelled=rope.scrollOffset
        await wait(0.38)
        assert(rope.scrollOffset == cancelled && originalOrder == store.hanging.map(\.id))
        rope.dismiss()
        await wait(0.35)
        assert(!win.isVisible && !rope.revealed)
        rope.showManually()
        await wait(0.48)
        print("position when reopened",cancelled,rope.scrollOffset)
        assert(abs(rope.scrollOffset-cancelled) < 2)
        let endID=originalOrder.last!
        _=rope.scrollBy(10000)
        await wait(0.38)
        verifyRow("end",expected:14)
        assert(rope.targets[endID]?.isNull == false && rope.targets[first]?.isNull != false)
        assert(!rope.scrollBy(10000))
        _=rope.scrollBy(-10000)
        await wait(0.48)
        rope.beginReordering(first,at:anchor)
        rope.updateReordering(first,translation:toEdge)
        await wait(0.06)
        assert(rope.scrollOffset<2)
        await wait(0.32)
        _=rope.scrollBy(10000)
        rope.endHorizontalDrag(translation:toEdge)
        await wait(0.52)
        assert(store.hanging.last?.id == first && rope.editing == nil)
        assert((rope.targets[first]?.width ?? 0) > 180)
        try! snap("lastDrop")
        let rightAnchor=rope.targets[first]!.midX
        rope.beginReordering(first,at:rightAnchor)
        rope.updateReordering(first,translation:73-rightAnchor)
        await wait(0.4)
        _=rope.scrollBy(-10000)
        rope.endHorizontalDrag(translation:73-rightAnchor)
        await wait(0.48)
        assert(store.hanging.map(\.id) == originalOrder && (rope.targets[first]?.width ?? 0)>180)
        prefs.value.motion=0
        rope.dismiss()
        rope.showManually()
        await wait(0.32)
        assert(rope.revealed && win.isVisible && rope.duration==0)
        prefs.value.motion=1
        await wait(0.32)
        let paper=rope.targets[first]!
        let inside=CGPoint(x:paper.midX,y:paper.maxY-16)
        let between=CGPoint(x:paper.midX,y:paper.maxY+10)
        rope.hover(at:inside)
        rope.hover(at:.zero)
        await wait(0.18)
        assert(rope.hoverID == nil)
        rope.hover(at:inside)
        await wait(0.38)
        assert(rope.hoverID == first)
        rope.hover(at:between)
        await wait(0.25)
        assert(rope.hoverID == first)
        try! snap("hover")
        let original=store.note(first)!
        let exercise=directory.appendingPathComponent("APCSA_String_Practice.html")
        let slides="https://example.com/class/handouts"
        store.update(first) { note in
            note.text="APCS 补考复习"
            note.shade = .mint
            note.paper = .dotted
            note.dueAt = Date().addingTimeInterval(171840)
            note.attachments=[exercise.absoluteString]
            note.subtasks=[Subtask(text:"先做练习"),Subtask(text:"看老师分享的补考模板",attachments:[slides])]
        }
        store.dismissFeedback()
        await wait(0.55)
        assert(rope.hoverID == first)
        try! snap("study")
        prefs.value.theme="dark"
        await wait(0.45)
        try! snap("studyDark")
        let panel=rope.hoverDetail!
        print("detail position and bounds",paper,panel)
        assert(panel.minY>paper.maxY && panel.minX>=0 && panel.maxX<=rope.width && panel.height>115)
        rope.hover(at:CGPoint(x:panel.midX,y:panel.maxY-8))
        var requests=0
        let started=store.launches.start(exercise) {
            requests+=1
            await self.wait(1.15)
            return true
        }
        assert(started && store.launches.phase(for:[exercise]) == .opening)
        for _ in 0..<8 { Attachment.open(exercise,store:store) }
        await wait(0.3)
        assert(rope.hoverID == first && requests == 1 && store.launches.phase(for:[exercise]) == .opening)
        try! snap("opening")
        assert(rope.hoverDetail == panel)
        let other=URL(string:slides)!
        assert(store.launches.start(other) { false })
        await wait(0.14)
        assert(store.launches.phase(for:[other]) == .failed)
        assert(store.launches.start(other) { true })
        assert(!store.launches.start(exercise) { requests+=1;return false })
        await wait(0.92)
        assert(requests==1 && store.launches.phase(for:[exercise]) == .opened)
        assert(!store.launches.start(exercise) { requests+=1;return false })
        try! snap("opened")
        print("repeated clicks suppressed, independent opening and immediate retry passed")
        prefs.value.theme="light"
        store.update(first) { note in
            note.reminder=Date().addingTimeInterval(3600)
            note.subtaskLayout = .horizontal
            note.subtasks?.append(Subtask(text:"整理错题",children:[Subtask(text:"归类")]))
            note.attachments?.append(contentsOf:[slides,"https://example.org/reading"])
        }
        await wait(0.45)
        let wide=rope.hoverDetail!
        assert(wide.minX>=0 && wide.maxX<=rope.width && wide.width>panel.width)
        try! snap("studyWide")
        store.update(first) { note in
            note.subtaskLayout = .vertical
            let children=(1...5).map { Subtask(text:"步骤 \($0)") }
            note.subtasks=(1...5).map { Subtask(text:"练习 \($0)",children:children.map { Subtask(text:$0.text) }) }
        }
        await wait(0.55)
        let tall=rope.hoverDetail!
        assert(tall.maxY <= rope.height-78 && tall.height>260 && rope.hoverID == first)
        try! snap("studyTall")
        await wait(0.7)
        assert(store.launches.phase(for:[exercise]) == nil)
        print("long and wide hover layout passed",wide,tall)
        store.update(first) { $0=original }
        await wait(0.3)
        rope.hover(at:.zero)
        await wait(0.04)
        rope.hover(at:inside)
        await wait(0.2)
        assert(rope.hoverID == first)
        rope.hover(at:.zero)
        await wait(0.25)
        assert(rope.hoverID == nil)
        print("edge drag, cancellation, reopening and hover passed")
        await checkPanelTravel(from:first,through:originalOrder[1],to:originalOrder[2])
        for id in extras.dropFirst(2) { store.perform(.delete,on:id);store.purge(id) }
        for id in extras.prefix(2) { store.update(id) { $0.ropeScale=nil } }
        await wait(0.62)
        verifyRow("five notes",expected:5)
        store.dismissFeedback()
        await wait(0.35)
        try! snap("five")
        for id in extras.prefix(2) { store.perform(.delete,on:id);store.purge(id) }
        store.dismissFeedback()
        rope.conceal()
        let workspace=WorkspaceState()
        workspace.select(n,shelf:.open)
        let window2=NotesWindow(contentRect:NSRect(x:0,y:0,width:960,height:720),styleMask:[.titled,.fullSizeContentView],backing:.buffered,defer:false)
        window2.titlebarAppearsTransparent=true
        window2.titleVisibility = .hidden
        window2.alphaValue=0
        host=NSHostingView(rootView:WorkspaceView(store:store,prefs:prefs,reminders:reminders,state:workspace,showRope:{},previewRope:{},recordShortcut:{},clearShortcut:{},export:{},importer:{}))
        window2.store=store
        window2.workspace=workspace
        assert(Bundle.main.url(forResource:"LineMark",withExtension:"svg").flatMap { NSImage(contentsOf:$0) } != nil)
        assert(LineMark.template.isTemplate && LineMark.template.size.width == 20)
        let alert = LineMark.alert()
        LineMark.confirmation(alert,action:"Delete")
        assert(alert.icon.isTemplate && alert.buttons[1].keyEquivalent.isEmpty && alert.buttons[0].keyEquivalent == "\u{1b}")
        window2.contentView=host
        window2.orderFrontRegardless()
        await wait()
        try! snap("workspace")
        print("form ready",host.frame)
        let wake=Date().addingTimeInterval(1)
        store.putAway(n,until:wake)
        store.putAway(m,until:wake)
        reminders.processClock()
        await wait(1.6)
        print("Timer brought both back",store.hanging.count==3,store.note(n)!.dueAt != nil)
        assert(store.hanging.count==3)
        let attachment=store.directory.appendingPathComponent("Experiment.docx")
        let report=NSAttributedString(string:"Physics lab · Data and observations")
        let content=try! report.data(from:NSRange(location:0,length:report.length),documentAttributes:[.documentType:NSAttributedString.DocumentType.officeOpenXML])
        try! content.write(to:attachment)
        let provider=NSItemProvider(object:attachment as NSURL)
        let link=NSItemProvider(object:URL(string:"https://example.com/demo")! as NSURL)
        let accepted=Attachment.receive([provider,link],id:m,store:store)
        await wait()
        print("drag and drop",accepted,"links",store.note(m)!.links.count)
        assert(accepted && store.note(m)!.links.count==2)
        store.addSubtask(to:m,parentID:nil,text:"核对实验数据")
        let target=store.note(m)!.subtaskItems.first!.id
        let web=NSItemProvider(object:"共享数据 https://example.com/results?sheet=2" as NSString)
        let stepDrop=Attachment.receive([provider,web],id:m,store:store,step:target)
        await wait()
        let bound=store.note(m)!.links(for:target)
        print("separate step drop",stepDrop,bound.count)
        assert(stepDrop && bound.contains(attachment) && bound.contains(URL(string:"https://example.com/results?sheet=2")!))
        assert(store.note(m)!.links.count==2 && !store.note(m)!.links.contains(URL(string:"https://example.com/results?sheet=2")!))
        store.detach(URL(string:"https://example.com/demo")!,from:m)
        store.detach(attachment,from:m,step:target)
        assert(store.note(m)?.links == [attachment] && store.note(m)?.links(for:target) == [URL(string:"https://example.com/results?sheet=2")!])
        store.edit(m,text:"完成物理实验报告\n把第 2 组的测量结果整理进 Word，补上误差分析。")
        store.update(m){ $0.shade = .mint; $0.paper = .ruled }
        store.addSubtask(to:m,parentID:nil,text:"绘制速度与时间关系图")
        store.addSubtask(to:m,parentID:nil,text:"写结论并提交报告")
        store.toggleSubtask(in:m,id:target)
        store.edit(n,text:"剪完社团采访初稿")
        store.dismissFeedback()
        workspace.select(m,shelf:.open)
        window2.setContentSize(NSSize(width:998,height:794))
        await wait()
        try! snap("linked")
        workspace.select(n,shelf:.open)
        await wait()
        store.edit(n,text:"剪完社团采访初稿\n检查开头的收音，导出一版给组员。")
        store.update(n){ $0.shade = .honey; $0.paper = .ruled }
        store.update(m){ $0.shade = .mint; $0.paper = .dotted }
        store.addSubtask(to:n,parentID:nil,text:"按时间线整理素材")
        store.addSubtask(to:n,parentID:nil,text:"给两段采访补上字幕")
        store.addSubtask(to:n,parentID:nil,text:"导出初稿，发给组员")
        store.toggleSubtask(in:n,id:store.note(n)!.subtaskItems.first!.id)
        store.update(store.hanging.last!.id){ $0.shade = .sky; $0.paper = .grid }
        for text in ["整理周末拍摄清单","给校报挑三张照片","去图书馆还书"] {
            let id=store.create(prefs.value)!
            store.edit(id,text:text)
            store.finish(id)
            if text.hasPrefix("整理") { store.putAway(id,until:Date().addingTimeInterval(18000)) }
            if text.hasPrefix("给校报") { store.perform(.complete,on:id) }
        }
        store.dismissFeedback()
        workspace.select(m,shelf:.open)
        await wait()
        workspace.select(n,shelf:.open)
        window2.setContentSize(NSSize(width:998,height:794))
        await wait(0.68)
        try! snap("light")
        prefs.value.theme="dark"
        await wait()
        try! snap("dark")
        store.perform(.complete,on:n)
        await wait()
        assert(workspace.selected != nil && workspace.selected != n)
        try! snap("success")
        window2.makeFirstResponder(nil)
        let undo = NSEvent.keyEvent(with:.keyDown,location:.zero,modifierFlags:.command,timestamp:0,windowNumber:window2.windowNumber,context:nil,characters:"z",charactersIgnoringModifiers:"z",isARepeat:false,keyCode:6)!
        let handled=window2.performKeyEquivalent(with:undo)
        assert(handled)
        await wait()
        assert(workspace.selected == n)
        store.perform(.complete,on:n)
        workspace.select(n,shelf:.completed)
        await wait(0.36)
        store.restore(n)
        workspace.select(n,shelf:.open)
        await wait()
        assert(workspace.selected == n && store.hanging.contains { $0.id == n })
        print("selection, undo and restore to line passed")
        store.dismissFeedback()
        workspace.search("字幕")
        await wait()
        assert(workspace.selected == n)
        try! snap("search")
        workspace.search("校报")
        await wait()
        assert(workspace.selected == nil)
        try! snap("otherList")
        workspace.browse(.completed,notes:store.notes,now:.now,keepSearch:true)
        await wait()
        assert(workspace.selected.flatMap(store.note)?.title.contains("校报") == true)
        workspace.cancelSearch()
        await wait()
        assert(workspace.selected == n && workspace.shelf == .open)
        print("cross-list search and Escape passed")
        workspace.search("nothing matches")
        await wait()
        assert(workspace.selected == nil)
        try! snap("noResults")
        workspace.query = ""
        workspace.select(n,shelf:.open)
        prefs.value.motion=0
        workspace.commands.send(.create)
        await wait(0.6)
        assert(workspace.pendingBlank != nil && workspace.selected == workspace.pendingBlank)
        let blank = workspace.pendingBlank!
        try! snap("newNote")
        assert(store.note(blank)?.hanging == false)
        workspace.commands.send(.create)
        await wait(0.24)
        assert(workspace.selected == blank && workspace.pendingBlank == blank)
        store.edit(blank,text:"明天9点还书")
        workspace.parseTime=false
        workspace.commitDraft(store,reminders:reminders)
        assert(store.note(blank)!.text == "明天9点还书" && store.note(blank)!.dueAt == nil)
        store.perform(.delete,on:blank)
        store.purge(blank)
        store.dismissFeedback()
        workspace.select(n,shelf:.open)
        print("workspace shortcut and opt out passed")
        for key:UInt16 in [53,36] {
            workspace.commands.send(.create)
            await wait(0.25)
            let id=workspace.pendingBlank!
            store.attach(attachment,to:id)
            await wait(0.25)
            assert(store.note(id)?.text == attachment.lastPathComponent && !store.note(id)!.blankDraft)
            window2.makeFirstResponder(nil)
            let value=key==53 ? "\u{1b}" : "\r"
            let keyEvent=NSEvent.keyEvent(with:.keyDown,location:.zero,modifierFlags:[],timestamp:0,windowNumber:window2.windowNumber,context:nil,characters:value,charactersIgnoringModifiers:value,isARepeat:false,keyCode:key)!
            window2.sendEvent(keyEvent)
            await wait(0.15)
            assert(workspace.pendingBlank==nil && store.note(id)?.hanging == (key==36))
            store.perform(.delete,on:id)
            store.purge(id)
            store.dismissFeedback()
            workspace.select(n,shelf:.open)
            await wait(0.15)
        }
        print("link-first drafts: Return and Escape passed")
        prefs.language = .english
        window2.setContentSize(NSSize(width:760,height:490))
        await wait()
        try! snap("english")
        workspace.settings=true
        await wait()
        try! snap("settings")
        prefs.language = .chinese
        workspace.settings=false
        prefs.value.theme="light"
        prefs.value.motion=1
        await wait()
        host=NSHostingView(rootView:WelcomeGuide(prefs:prefs,theme:.resolve(.light),onFinish:{_ in}))
        window2.contentView=host
        await wait()
        try! snap("guide")
        prefs.language = .english
        await wait()
        try! snap("guide_en")
        prefs.value.manualPrivacy=true
        rope.showManually()
        print("privacy prevents reveal",!rope.revealed)
        assert(!rope.revealed)
        print("UI checks complete")
        rope.stop()
        try? FileManager.default.removeItem(at:store.directory)
        try? FileManager.default.removeItem(at:attachment)
        exit(0)
    }
}
