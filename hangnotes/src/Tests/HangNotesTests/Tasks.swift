import Foundation
import AppKit
import Security

@main
struct HangNotesChecks {
    @MainActor static func main() async throws {
        var count = 0
        func expect(_ value: Bool, _ label: String) {
            if !value { fatalError("FAILED: \(label)") }
            count += 1
            print("PASS \(label)")
        }
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: dir) }
        if CommandLine.arguments.contains("--sandbox") {
            let task = SecTaskCreateFromSelf(nil)!
            expect(SecTaskCopyValueForEntitlement(task, "com.apple.security.app-sandbox" as CFString, nil) as? Bool == true, "sandbox entitlement active")
            expect(NSHomeDirectory().contains("/Containers/com.jack.hangnotes.storechecks/"), "separate QA container")
            expect(Bundle.main.url(forResource:"LineMark",withExtension:"svg") != nil, "monochrome logo in bundle")
        }
        let store = NoteStore(directory: dir)
        let prefs = Preferences()
        let now = Date()
        let cal = Calendar.current
        let tm = cal.date(byAdding: .day, value: 1, to: now)!
        let draft = VoiceTaskParser.single("明晚8点交物理报告", now: now)
        expect(draft.text == "交物理报告" && draft.dueAt == cal.date(bySettingHour: 20, minute: 0, second: 0, of: tm), "Chinese date and time")
        let combined = VoiceTaskParser.single("明晚8点交报告，提前30分钟提醒我", now: now)
        expect(combined.dueAt == draft.dueAt && combined.reminder == draft.dueAt?.addingTimeInterval(-1800) && combined.text == "交报告", "deadline with custom advance reminder")
        let explicit = VoiceTaskParser.single("30分钟后提醒我交物理报告", now: now)
        expect(explicit.reminder == now.addingTimeInterval(1800) && explicit.dueAt == nil && explicit.text == "交物理报告", "explicit reminder")
        expect(VoiceTaskParser.single("给相机充电").dueAt == nil, "undated note")
        expect(VoiceTaskParser.single("明早九点半带相机", now: now).dueAt == cal.date(bySettingHour: 9, minute: 30, second: 0, of: tm), "Chinese half hour")
        expect(VoiceTaskParser.single("remind me in 30 minutes to edit", now: now).reminder == now.addingTimeInterval(1800), "English reminder")
        expect(VoiceTaskParser.single("https://example.com/12:00").dueAt == nil, "no URL rewrite")
        expect(VoiceTaskParser.parse("看第二章").map(\.text) == ["看第二章"], "do not split chapter number")
        let mixed = VoiceTaskParser.parse("明天晚上八点交物理报告，然后买电池")
        expect(mixed.count == 2 && mixed[0].dueAt != nil && mixed[1].dueAt == nil, "no inherited date")
        let empty = store.create(prefs)!
        store.commitQuick(empty)
        expect(store.notes.isEmpty, "discard empty note")
        let a = store.create(prefs)!
        store.edit(a, text: "30分钟后提醒我交报告")
        store.commitQuick(a)
        let first = store.note(a)!
        expect(first.text == "交报告" && first.reminder != nil && first.dueAt == nil, "quick commit")
        expect(AlertEvent.events(for: first).map(\.kind) == ["reminder"], "one alert after 30 minutes")
        let b = store.create(prefs)!
        store.edit(b, text: "交作业")
        store.commitQuick(b)
        let c = store.create(prefs)!
        store.edit(c, text: "带相机")
        store.commitQuick(c)
        for min in [5, 30, 60, 61, 120, 360] {
            let date = now.addingTimeInterval(Double(min*60))
            store.setDeadline(b, date)
            let notifications = AlertEvent.events(for: store.note(b)!)
            expect(notifications.count == 1 && notifications.first?.date == date, "\(min) min deadline")
        }
        let due = store.note(b)!.dueAt!
        store.update(b) { $0.advanceAlerts = true; $0.reminder = due }
        expect(AlertEvent.events(for: store.note(b)!).count == 4, "optional earlier alerts and deduplication")
        store.update(b) { $0.advanceAlerts = false; $0.reminder = nil }
        let back = now.addingTimeInterval(1200)
        store.putAway(b, until: due)
        expect(store.hanging.count == 3, "reject return at deadline")
        store.putAway(b, until: back)
        store.undo()
        expect(store.hanging.count == 3 && store.note(b)!.returnAt == nil, "undo snooze")
        store.putAway(b, until: back)
        store.putAway(c, until: back)
        expect(store.hanging.map(\.id) == [a], "snoozed notes are hidden")
        let reload = NoteStore(directory: dir)
        expect(reload.returnReady(at: now).isEmpty && reload.hanging.count == 1, "snooze survives reload")
        expect(reload.returnReady(at: back).count == 2 && reload.hanging.map(\.id) == [a,b,c], "simultaneous returns in original order")
        expect(reload.note(b)?.dueAt == due && reload.returnReady(at: back).isEmpty, "deadline unchanged and one return")
        reload.putAway(c, until: back)
        reload.rehang(c)
        expect(reload.note(c)!.hanging && reload.note(c)!.returnAt == nil, "early return")
        reload.putAway(b, until: back)
        reload.perform(.complete, on: b)
        expect(reload.returnReady(at: back).isEmpty && AlertEvent.events(for: reload.note(b)!).isEmpty, "completion cancels return and alerts")
        reload.undo()
        expect(reload.note(b)?.returnAt == back, "undo completion restores return")
        reload.setDeadline(b, now.addingTimeInterval(30))
        expect(reload.note(b)!.hanging && reload.note(b)!.returnAt == nil, "earlier deadline unhides note")
        expect(CountdownUrgency(seconds:21600.1) == .normal && CountdownUrgency(seconds:21600) == .soon,"orange starts exactly six hours before the deadline")
        expect(CountdownUrgency(seconds:3600.1) == .soon && CountdownUrgency(seconds:3600) == .urgent,"red starts exactly one hour before the deadline")
        expect(CountdownUrgency(seconds:1) == .urgent && CountdownUrgency(seconds:0) == .overdue && CountdownUrgency(seconds:-1) == .overdue,"stay red through expiry")
        let tick=Countdown.minuteStart(for:now.addingTimeInterval(3617),now:now)
        expect(tick == now.addingTimeInterval(-43),"countdown ticks align with the deadline even if seconds are not zero")
        let passage=RopeHoverPassage(paper:CGRect(x:100,y:50,width:144,height:80),panel:CGRect(x:32,y:190,width:276,height:155))
        expect(passage.contains(CGPoint(x:52,y:186)) && passage.contains(CGPoint(x:248,y:157)),"widen travel area toward both sides of the panel")
        expect(!passage.contains(CGPoint(x:45,y:136)) && !passage.contains(CGPoint(x:116,y:380)),"do not extend the travel area into unrelated content")
        expect(passage.approaching(CGPoint(x:259,y:152),from:CGPoint(x:239,y:121)),"protect diagonal travel across an adjacent note")
        expect(!passage.approaching(CGPoint(x:259,y:124),from:CGPoint(x:239,y:121)),"allow a lateral switch between notes")
        let past = now.addingTimeInterval(-172800)
        reload.setDeadline(c, past)
        expect(Countdown.label(-172800).contains("2"), "explicit overdue time")
        reload.setDeadline(c, .tonight(now), reschedule: true)
        expect(reload.note(c)!.dueAt == Date.tonight(now) && reload.note(c)!.hanging, "reschedule today")
        reload.undo()
        expect(reload.note(c)?.dueAt == past, "undo reschedule")
        reload.perform(.delete, on: c)
        expect(reload.note(c)!.deletedAt != nil, "recoverable remove")
        reload.undo()
        expect(reload.note(c)!.active, "undo remove")
        let web = URL(string:"https://example.com/task")!
        reload.attach(web, to: b)
        reload.attach(web, to: b)
        reload.attach(dir, to: b)
        let file = dir.appendingPathComponent("a file.txt")
        try Data("hello".utf8).write(to: file)
        reload.attach(file, to: b)
        expect(NoteStore(directory: dir).note(b)!.links.count == 3, "file folder and web links survive reopen with dedup")
        expect(Attachment.url("javascript:alert(0)") == nil && Attachment.url("file://host/private") == nil, "reject other URL schemes and remote file links")
        let backup = dir.appendingPathComponent("backup.json")
        try reload.export(to: backup)
        reload.perform(.delete, on: b)
        try reload.restoreArchive(from: backup)
        expect(reload.note(b)!.active && reload.note(b)!.links.count == 3, "archive roundtrip")
        var legacy = try JSONSerialization.jsonObject(with: Data(contentsOf: backup)) as! [String:Any]
        var old = legacy["notes"] as! [[String:Any]]
        for i in old.indices { for key in ["returnAt","deadlineAlert","attachments","advanceAlerts"] { old[i].removeValue(forKey: key) } }
        legacy["notes"] = old
        try JSONSerialization.data(withJSONObject: legacy).write(to: backup)
        try reload.restoreArchive(from: backup)
        expect(reload.notes.count == 3 && reload.note(b)?.links.isEmpty == true, "legacy archive")
        var settings = try JSONDecoder().decode(Preferences.self, from: Data("{}".utf8))
        expect(settings.automaticPrivacy && !settings.muted, "legacy preferences")
        settings.pausedUntil = now.addingTimeInterval(1800)
        expect(settings.muted, "timed pause")
        settings.pausedUntil = now.addingTimeInterval(-1)
        expect(!settings.muted, "pause expires")

        let midday = cal.date(bySettingHour:12,minute:0,second:0,of:now)!
        reload.update(a) { $0.dueAt = nil; $0.reminder = midday.addingTimeInterval(600) }
        reload.update(b) { $0.dueAt = midday.addingTimeInterval(7200); $0.reminder = nil }
        reload.update(c) { $0.dueAt = past; $0.reminder = nil }
        func browse(_ shelf: Shelf, _ search: String = "") -> [UUID] {
            NoteBrowser.results(reload.notes, shelf:shelf, search:search, now:midday).map(\.id)
        }
        expect(browse(.today) == [c,a,b], "overdue first, then reminder and deadline")
        reload.update(a) { $0.hanging=false; $0.returnAt=midday.addingTimeInterval(400) }
        reload.update(b) { $0.hanging=false; $0.returnAt=midday.addingTimeInterval(200) }
        expect(browse(.today) == [c] && browse(.later) == [b,a], "later sorted, out of today")
        expect(browse(.hanging) == [c], "only visible hanging notes")
        reload.rehang(a)
        reload.rehang(b)
        reload.attach(file,to:b)
        reload.addSubtask(to:b,parentID:nil,text:"Audio review")
        let root = reload.note(b)!.subtaskItems[0].id
        reload.addSubtask(to:b,parentID:root,text:"导出采访")
        expect(browse(.open, "采访 AUDIO") == [b], "nested multilingual search")
        expect(browse(.open, "file.txt 作业") == [b], "filename and title search")
        expect(browse(.open, "file.txt nonexistent").isEmpty, "all search terms must match")
        let child = reload.note(b)!.subtaskItems[0].children[0].id
        reload.toggleSubtask(in:b,id:child)
        expect(reload.note(b)!.finishedSteps == 1 && reload.note(b)!.subtaskCount == 2, "nested progress")
        reload.deleteSubtask(from:b,id:root)
        expect(reload.note(b)!.subtaskItems.isEmpty && reload.canUndo, "subtree removal")
        reload.undo()
        expect(reload.note(b)!.finishedSteps == 1 && reload.note(b)!.subtaskCount == 2, "subtree undo keeps progress")
        reload.deleteSubtask(from:b,id:child)
        reload.addSubtask(to:b,parentID:root,text:"Latest change")
        reload.undo()
        expect(reload.note(b)!.matches("Latest change") && !reload.note(b)!.matches("采访"), "undo does not overwrite subsequent changes")
        let beforeBatch = reload.notes
        reload.bulkDelete([a,b])
        expect(Set(browse(.deleted)) == Set([a,b]) && reload.canUndo, "selected deletion")
        reload.holdFeedback(true)
        reload.undo()
        expect(reload.notes == beforeBatch && NoteStore(directory:dir).notes == beforeBatch, "undo held batch and reload")
        reload.perform(.complete,on:a)
        reload.holdFeedback(true)
        reload.perform(.complete,on:b)
        reload.undo()
        expect(reload.note(b)!.active && !reload.note(a)!.active, "replace a hovered banner and undo correct note")
        reload.restore(a)
        let invalid = dir.appendingPathComponent("Notes.json")
        let broken = Data("broken local file".utf8)
        try broken.write(to:invalid)
        let recovered = NoteStore(directory:dir)
        expect(!recovered.isAvailable && !recovered.flush(), "protect unreadable data")
        do {
            try recovered.restoreArchive(from:invalid)
            expect(false,"cannot import malformed backup")
        } catch {
            let current = try Data(contentsOf:invalid)
            expect(current == broken && !recovered.isAvailable, "bad recovery source is rejected without overwriting")
        }
        let original = try recovered.restoreArchive(from:backup)
        let originalBytes = try Data(contentsOf:original)
        expect(recovered.isAvailable && recovered.notes.count == 3 && originalBytes == broken, "recovery preserves damaged original")
        expect(NoteStore(directory:dir).notes == recovered.notes, "recovered notes reload")
        let literal = recovered.create(prefs)!
        let raw = "明晚8点交报告，提前30分钟提醒我"
        recovered.edit(literal,text:raw)
        recovered.commitQuick(literal,parseTime:false)
        expect(recovered.note(literal)?.text == raw && recovered.note(literal)?.dueAt == nil && recovered.note(literal)?.reminder == nil, "opt out of time conversion")
        let checklist = recovered.create(prefs)!
        recovered.addSubtask(to:checklist,parentID:nil,text:"Collect files")
        recovered.finish(checklist)
        expect(NoteStore(directory:dir).note(checklist)?.subtaskCount == 1, "an untitled checklist survives closing")
        recovered.warn("Retry")
        expect(recovered.feedbackWarning && !recovered.canUndo, "warnings are distinct from success")
        recovered.show("Done")
        expect(!recovered.feedbackWarning, "subsequent confirmation resets warning")
        let selected = recovered.note(checklist)!
        expect(selected.matchContext("collect")?.contains("Collect files") == true, "explain step search results")
        let frame = CGRect(x:-1200, y:40, width:1200, height:900)
        expect(RopeController.isTopEdge(CGPoint(x:-300,y:938),in:frame) &&
               !RopeController.isTopEdge(CGPoint(x:-300,y:925),in:frame) &&
               !RopeController.isTopEdge(CGPoint(x:0,y:939),in:frame),"edge ignores normal menu interaction on a second display")
        let state = WorkspaceState()
        state.select(checklist,shelf:.open)
        state.browse(.completed,notes:recovered.notes,now:now)
        state.browse(.open,notes:recovered.notes,now:now)
        expect(state.selected == checklist, "return to last selection in list")
        state.search("Collect")
        state.browse(.today,notes:recovered.notes,now:now,keepSearch:true)
        expect(state.query == "Collect" && state.selected == nil, "carry search into empty list")
        state.cancelSearch()
        expect(state.query.isEmpty && state.selected == checklist && state.shelf == .open, "Escape restores search origin")
        recovered.perform(.complete,on:checklist)
        let alternatives = NoteBrowser.alternatives(recovered.notes,shelf:.open,query:"collect",now:now)
        expect(alternatives.count == 1 && alternatives.first?.0 == .completed, "find a finished task from active list")
        recovered.perform(.delete,on:checklist)
        expect(NoteBrowser.alternatives(recovered.notes,shelf:.open,query:"collect",now:now).isEmpty, "never surface trash as a search suggestion")
        let scratch = dir.appendingPathComponent("relink")
        let links = NoteStore(directory:scratch)
        let refID = links.create(prefs)!
        links.edit(refID,text:"Reference")
        expect(links.hasPendingWrites, "pending while typing")
        links.finish(refID)
        expect(!links.hasPendingWrites, "flush on finish")
        let firstURL = dir.appendingPathComponent("Interview.txt")
        let nextURL = dir.appendingPathComponent("Recording.txt")
        let replacement = dir.appendingPathComponent("Rough Cut.txt")
        try Data("fixture".utf8).write(to:firstURL)
        try Data("another".utf8).write(to:replacement)
        links.attach(firstURL,to:refID)
        let bookmarkPath = scratch.appendingPathComponent("FileReferences.plist")
        expect(FileManager.default.fileExists(atPath:bookmarkPath.path), "persist a local file bookmark")
        expect(links.note(refID)?.matchContext("interview")?.contains("Interview.txt") == true, "attachment match is visible")
        try FileManager.default.moveItem(at:firstURL,to:nextURL)
        let reopened = NoteStore(directory:scratch)
        let resolved = await reopened.fileReferences.withOpenAccess(to:firstURL) { url in
            await Task.yield()
            return (try? Data(contentsOf:url)) == Data("fixture".utf8)
        }
        expect(resolved, "reopen a renamed file after restart and async handoff")
        let launches=reopened.launches
        var requests=0
        expect(launches.start(firstURL) { requests+=1; return true },"accept first click")
        expect(launches.phase(for:[firstURL]) == .opening,"opening state is synchronous")
        let extrasAccepted=(0..<10).filter { _ in launches.start(firstURL) { requests+=1; return true } }.count
        expect(extrasAccepted==0,"ignore 10 repeated clicks without issuing another open")
        expect(launches.start(replacement) { false },"other documents can open concurrently")
        try await Task.sleep(for:.milliseconds(90))
        expect(requests==1 && launches.phase(for:[firstURL]) == .opened,"acknowledge exactly one handoff")
        expect(!launches.start(firstURL) { true },"block a second click immediately after handoff")
        expect(launches.phase(for:[replacement]) == .failed && launches.start(replacement) { true },"failed handoffs allow immediate retry")
        reopened.relink(firstURL,to:replacement,in:refID)
        expect(NoteStore(directory:scratch).note(refID)?.links == [replacement], "relink survives restart")
        reopened.addSubtask(to:refID,parentID:nil,text:"Check mix")
        let portable = dir.appendingPathComponent("portable.json")
        try reopened.export(to:portable)
        let json = try Data(contentsOf:portable)
        let preview = try NoteStore.previewArchive(from:portable)
        expect(preview.count == 1 && !String(decoding:json,as:UTF8.self).contains("bookmark"), "preview count and portable references")
        var object = try JSONSerialization.jsonObject(with:json) as! [String:Any]
        let copy = (object["notes"] as! [[String:Any]])[0]
        let step = (copy["subtasks"] as! [[String:Any]])[0]
        for update in [["subtasks":[step,step]] as [String:Any],["attachments":["javascript:invalid"]],["subtasks":(0..<6).map{ _ in step.merging(["id":UUID().uuidString]) { _, new in new } }]] {
            object["notes"] = [copy.merging(update){ _, new in new }]
            try JSONSerialization.data(withJSONObject:object).write(to:portable)
            expect((try? NoteStore.previewArchive(from:portable)) == nil, "reject invalid archive before confirmation")
        }
        try reopened.restoreArchive(preview)
        expect(reopened.note(refID)?.subtaskCount == 1, "restore the validated snapshot even if file changed")
        reopened.detach(replacement,from:refID)
        expect(!FileManager.default.fileExists(atPath:bookmarkPath.path) && FileManager.default.fileExists(atPath:replacement.path), "unlink removes last bookmark and keeps file")
        let edited=links.create(prefs)!
        links.edit(edited,text:"Outline")
        links.addSubtask(to:edited,parentID:nil,text:"First")
        let parent=links.note(edited)!.subtaskItems[0].id
        links.addSubtask(to:edited,parentID:parent,text:"Child")
        links.toggleSubtask(in:edited,id:parent)
        links.renameSubtask(in:edited,id:parent,text:" Updated ")
        let result=NoteStore(directory:scratch).note(edited)!.subtaskItems[0]
        expect(result.id == parent && result.text == "Updated" && result.completed && result.children.count == 1,"editing a step retains completion and children after reopening")
        links.renameSubtask(in:edited,id:result.children[0].id,text:"Corrected")
        links.renameSubtask(in:edited,id:parent,text:"   ")
        let verified=links.note(edited)!.subtaskItems[0]
        expect(verified.text == "Updated" && verified.children[0].text == "Corrected","edit nested step and reject blank title")
        links.perform(.complete,on:edited)
        let archived=NoteStore(directory:scratch)
        archived.restore(edited)
        expect(archived.hanging.contains(where:{ $0.id==edited }) && archived.note(edited)?.finishedSteps==1,"restore to line with progress after restarting")
        archived.perform(.unhang,on:edited)
        archived.perform(.complete,on:edited)
        archived.restore(edited)
        expect(archived.note(edited)?.hanging==false && archived.note(edited)?.active==true,"restoring a taken-down task leaves it off the line")
        archived.rehang(edited)
        archived.bulkDelete([edited])
        archived.restore(edited)
        expect(archived.note(edited)?.hanging==true && archived.note(edited)?.wasHanging==nil,"restore from bulk trash respects previous placement")
        let pages = (1...7).map { _ in UUID() }
        func visiblePage(_ offset:CGFloat) -> RopePage {
            let frames=Dictionary(uniqueKeysWithValues:pages.enumerated().map { i,id in
                (id,CGRect(x:CGFloat(i)*188-offset,y:0,width:170,height:100))
            })
            return RopePage(ids:pages,frames:frames,visible:0...630)
        }
        let start=visiblePage(0), middle=visiblePage(212), end=visiblePage(668)
        expect(start.previous == nil && start.next == pages[3] && start.range == "1–3 / 7", "advance to first clipped note")
        expect(middle.previous == pages[1] && middle.next == pages[4], "trackpad offset changes both paging targets")
        expect(end.previous == pages[3] && end.next == nil, "disable forward at end of line")
        let row = (0..<100).map { i -> Note in
            var note = Note(paper:.ruled,shade:.mint)
            note.ropeScale = i.isMultiple(of:2) ? 0.75 : 1.35
            note.gapAfter = i.isMultiple(of:3) ? 8 : 54
            return note
        }
        let strip = RopeStrip(notes:row,width:1024,preferences:prefs)
        let firstSlot = strip.slots[0], secondSlot = strip.slots[1]
        let slots = strip.slots
        expect(strip.overflow && slots.count == row.count && abs(strip.length - slots.last!.center - slots.last!.width/2 - 14) < 0.01,"mixed-width document includes the last note")
        let compact = RopeStrip(notes:[row[0]],width:1024,preferences:prefs)
        expect(!compact.overflow && compact.frames(offset:0)[row[0].id]?.midX == 512,"short lines centre in the viewport")
        var drag = RopeDrag(strip:strip,id:firstSlot.id,startOffset:0,pointerX:nil)!
        let halfway = (secondSlot.width+secondSlot.spacing)/2
        drag.update(distance:halfway+4,scrollOffset:0)
        expect(drag.target == 0,"small pointer jitter does not open a gap")
        drag.update(distance:halfway+8,scrollOffset:0)
        drag.update(distance:halfway-4,scrollOffset:0)
        expect(drag.target == 1 && drag.shift(secondSlot.id) == -firstSlot.width-firstSlot.spacing,"gap remains stable when reversing near a threshold")
        drag.update(distance:halfway-8,scrollOffset:0)
        expect(drag.target == 0 && drag.shift(secondSlot.id) == 0,"reverse drag closes the gap")
        drag.update(distance:700,scrollOffset:strip.length-strip.viewport)
        expect(drag.target == 99 && drag.destination == row[99].id,"can reach a note beyond many screen widths")
        drag.update(distance:2000,scrollOffset:strip.length-strip.viewport)
        expect(drag.centerX+firstSlot.width/2<=1024-RopeStrip.inset,"dragged paper stays inside the scroll clip at an edge")
        var backward = RopeDrag(strip:strip,id:row[99].id,startOffset:strip.length-strip.viewport,pointerX:900)!
        backward.update(distance:-810,scrollOffset:0)
        expect(backward.target == 0 && backward.shift(firstSlot.id)>0,"cross-screen sorting in reverse")
        let speeds = [0,72,120,512,904,952,1024].map { RopeDrag.edgeSpeed(at:CGFloat($0),width:1024) }
        expect(speeds[0] == speeds[1] && speeds[1]<speeds[2] && speeds[2]<0 && speeds[3]==0 &&
            speeds[4] == -speeds[2] && speeds[5] == -speeds[0] && speeds[6] == speeds[5],"edge scrolling is proportional, symmetric and capped")
        var previewDue = row[0]
        previewDue.hanging=false
        let reminderStrip = RopeStrip(notes:[previewDue,row[1],row[2]],width:1024,preferences:prefs)
        var pinnedDrag = RopeDrag(strip:reminderStrip,id:row[2].id,startOffset:0,pointerX:nil)!
        pinnedDrag.update(distance:-800,scrollOffset:0)
        expect(pinnedDrag.target == 1 && RopeDrag(strip:reminderStrip,id:previewDue.id,startOffset:0,pointerX:nil) == nil,
               "a temporary reminder is never a drop destination")
        let listFolder=dir.appendingPathComponent("workspace-checks")
        let deskStore=NoteStore(directory:listFolder)
        let deskState=WorkspaceState()
        let previousNote=deskStore.create(prefs)!
        deskStore.edit(previousNote,text:"Previous note")
        deskState.select(previousNote,shelf:.hanging)
        deskState.startDraft(deskStore,preferences:prefs)
        let cancelledID=deskState.selected!
        deskState.startDraft(deskStore,preferences:prefs)
        expect(deskState.selected==cancelledID && deskStore.notes.count==2,"repeated New reuses an empty draft")
        deskState.keepDraft(deskStore,returnOnCancel:true)
        expect(deskState.selected==previousNote && deskState.shelf == .hanging && deskStore.notes.count==1,"cancel restores previous shelf and note")
        deskState.startDraft(deskStore,preferences:prefs)
        let report=deskState.selected!
        deskStore.edit(report,text:"明天下午3点交实验报告")
        deskState.keepDraft(deskStore,returnOnCancel:true)
        expect(deskStore.note(report)?.hanging==false && deskStore.note(report)?.dueAt==nil && deskStore.note(report)?.text=="明天下午3点交实验报告","list-only preserves literal text without scheduling")
        let entry=StepDraft(text:"1. 数据\r\n- 图表\n\n• 讨论")
        expect(entry.lines==["数据","图表","讨论"],"paste a clean list across line endings")
        deskState.stepDrafts.set(entry,for:report)
        expect(deskState.stepDrafts.submit(report,to:deskStore) && deskStore.note(report)?.subtaskCount==3,"batch insertion")
        deskStore.undo()
        expect(deskStore.note(report)?.subtaskCount==0,"undo pasted list as a group")
        deskStore.addSteps(to:report,parentID:nil,titles:entry.lines)
        expect(!deskStore.addSteps(to:report,parentID:nil,titles:entry.lines) && deskStore.note(report)?.subtaskCount==3,"pasted list never truncates silently")
        let group=deskStore.note(report)!.subtaskItems[0].id
        deskStore.addSubtask(to:report,parentID:group,text:"读取记录")
        let leaf=deskStore.note(report)!.subtaskItems[0].children[0].id
        let shared=URL(string:"https://example.com/chemistry/data?tab=3&lang=en#top")!
        let tabs=[shared,URL(string:"https://example.com/chemistry/data?tab=4&lang=en#top")!]
        expect(Set(tabs.map { Attachment.title($0,among:tabs) }).count==2,"distinguish shared links with different query values")
        let twins=["A","B"].map { dir.appendingPathComponent($0+"/Report.docx") }
        expect(Set(twins.map { Attachment.title($0,among:twins) }).count==2,"distinguish same document name from different folders")
        expect(Attachment.sharedURL("共享文档\n"+shared.absoluteString)==shared && Attachment.sharedURL("www.example.com/test")?.host=="www.example.com","shared title and complete URL")
        expect(Attachment.sharedURL("javascript:alert(1)")==nil && Attachment.sharedURL("https://a.example/ https://b.example/")==nil,"ambiguous or unsafe pasted URLs are not opened")
        deskStore.attach(replacement,to:report)
        deskStore.attach(replacement,to:report,step:group)
        deskStore.attach(shared,to:report,step:leaf)
        deskStore.attach(shared,to:report,step:leaf)
        deskStore.toggleSubtask(in:report,id:leaf)
        deskStore.moveStep(in:report,id:group,by:1)
        let reordered=deskStore.note(report)!
        expect(reordered.subtaskItems[1].id==group && reordered.subtaskItems[1].children.first?.completed==true && reordered.links(for:leaf)==[shared],"reordering moves a subtree with completion and links")
        deskStore.undo()
        expect(deskStore.note(report)?.subtaskItems.first?.id==group,"undo reordering without losing links")
        deskStore.detach(replacement,from:report)
        expect(FileManager.default.fileExists(atPath:listFolder.appendingPathComponent("FileReferences.plist").path),"child still holds file access when parent is unlinked")
        deskStore.relink(replacement,to:nextURL,in:report,step:group)
        let savedDesk=NoteStore(directory:listFolder)
        let savedReport=savedDesk.note(report)!
        expect(savedReport.links.isEmpty && savedReport.links(for:group)==[nextURL] && savedReport.links(for:leaf)==[shared],"local and web bindings survive restart on their own steps")
        expect(savedReport.matches("chemistry") && savedReport.matches("Recording.txt"),"search nested web paths and documents")
        let reportBackup=dir.appendingPathComponent("report.json")
        try savedDesk.export(to:reportBackup)
        let validReport=try NoteStore.previewArchive(from:reportBackup)
        expect(validReport.count==2,"subtask links survive export validation")
        var badReport=try JSONSerialization.jsonObject(with:Data(contentsOf:reportBackup)) as! [String:Any]
        var reportObject=(badReport["notes"] as! [[String:Any]]).first { $0["subtasks"] != nil }!
        var stepsObject=reportObject["subtasks"] as! [[String:Any]]
        stepsObject[0]["attachments"]=["javascript:alert(1)"]
        reportObject["subtasks"]=stepsObject
        badReport["notes"]=[reportObject]
        try JSONSerialization.data(withJSONObject:badReport).write(to:reportBackup)
        expect((try? NoteStore.previewArchive(from:reportBackup))==nil,"reject malformed links in subtask archives")
        savedDesk.deleteSubtask(from:report,id:group)
        savedDesk.undo()
        expect(savedDesk.note(report)?.links(for:leaf)==[shared],"subtree deletion undo restores document bindings")
        savedDesk.detach(nextURL,from:report,step:group)
        expect(savedDesk.note(report)?.links(for:group)==[] && FileManager.default.fileExists(atPath:nextURL.path),"unlinking leaves the original file untouched")
        print("\(count) checks passed")
    }
}
