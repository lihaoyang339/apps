import AppKit
import Combine
import ServiceManagement
import SwiftUI

@MainActor
final class WorkspaceState: ObservableObject {
    enum Command { case create, find, reveal, undoAction, editBody, addStep, keepDraft, hangDraft }
    let commands = PassthroughSubject<Command,Never>()
    @Published var shelf: Shelf = .open
    @Published var query = ""
    @Published var selected: UUID?
    @Published var focus: UUID?
    @Published var settings = false
    @Published var selecting = false
    @Published var selection = Set<UUID>()
    @Published var pendingBlank: UUID?
    @Published var parseTime = true
    let stepDrafts = StepDrafts()
    private var beforeDraft: (Shelf, UUID?, String)?
    private var searchOrigin: (Shelf, UUID?)?
    private var remembered = [Shelf:UUID]()

    func search(_ value:String) {
        if query.isEmpty && !value.isEmpty { searchOrigin = (shelf,selected) }
        query = value
        if value.isEmpty { searchOrigin = nil }
    }

    func cancelSearch() {
        let original = searchOrigin
        search("")
        if let (previous, id) = original { shelf=previous; selected=id }
        focus=nil
        endSelection()
    }

    func browse(_ destination:Shelf, notes:[Note], now:Date, keepSearch:Bool=false) {
        if query.isEmpty, let selected { remembered[shelf] = selected }
        endSelection()
        focus=nil
        settings=false
        if !keepSearch { search("") }
        shelf=destination
        let choices = NoteBrowser.results(notes,shelf:destination,search:query,now:now)
        let last=remembered[shelf]
        selected = choices.first(where:{ $0.id == last })?.id ?? choices.first?.id
    }

    func step(_ amount:Int, among notes:[Note]) {
        guard !notes.isEmpty else { return }
        let index=notes.firstIndex { $0.id == selected } ?? 0
        focus=nil
        selected=notes[max(0,min(notes.count-1,index+amount))].id
    }

    func select(_ id: UUID, shelf: Shelf? = nil) {
        if let shelf { self.shelf = shelf }
        search("")
        focus = nil
        selected = id
        settings = false
        selecting = false
        selection.removeAll()
    }

    func toggle(_ id: UUID) {
        if selection.contains(id) { selection.remove(id) }
        else { selection.insert(id) }
    }

    func endSelection() {
        selecting = false
        selection.removeAll()
    }

    func startDraft(_ store:NoteStore, preferences:Preferences) {
        if let id=pendingBlank, let note=store.note(id), note.text.isEmpty && stepDrafts.pending[id]?.lines.isEmpty != false {
            focus=id
            return
        }
        keepDraft(store)
        guard let id=store.create(preferences,hanging:false) else { return }
        beforeDraft=(shelf,selected,query)
        select(id,shelf:.open)
        pendingBlank=id
        focus=id
    }

    func keepDraft(_ store:NoteStore, returnOnCancel:Bool=false) {
        guard let id=pendingBlank else { return }
        if stepDrafts.pending[id]?.lines.isEmpty == true { stepDrafts.set(nil,for:id) }
        else { stepDrafts.submit(id,to:store) }
        let origin=beforeDraft
        beforeDraft=nil
        pendingBlank=nil
        parseTime=true
        store.finish(id)
        if store.note(id) == nil {
            stepDrafts.set(nil,for:id)
            if returnOnCancel, let (previous,selection,filter)=origin {
                shelf=previous
                selected=selection
                query=filter
            }
        } else if returnOnCancel && store.error == nil && !store.canUndo {
            store.show(localized("已保存在全部待办","Saved in All Tasks"),seconds:2)
        }
    }

    func commitDraft(_ store: NoteStore, reminders: Reminders) {
        guard let id = pendingBlank else { return }
        if stepDrafts.pending[id]?.lines.isEmpty == true { stepDrafts.set(nil,for:id) }
        else if stepDrafts.pending[id] != nil && !stepDrafts.submit(id,to:store) {
            store.warn(localized("请先处理尚未添加的子任务","Review the pending subtasks first"))
            return
        }
        guard let note=store.note(id), !note.text.isEmpty, !note.blankDraft, note.returnAt == nil else {
            keepDraft(store,returnOnCancel:true)
            return
        }
        pendingBlank = nil
        beforeDraft=nil
        store.update(id) { $0.hanging=true }
        store.commitQuick(id,parseTime:parseTime)
        parseTime = true
        if let note = store.note(id), note.active, note.dueAt != nil || note.reminder != nil {
            reminders.update(requestAccess: true)
        }
    }
}

struct WorkspaceView: View {
    @ObservedObject var store: NoteStore
    @ObservedObject var prefs: PreferencesStore
    @ObservedObject var reminders: Reminders
    @ObservedObject var state: WorkspaceState
    let showRope: () -> Void
    let previewRope: () -> Void
    let recordShortcut: () -> Void
    let clearShortcut: () -> Void
    let export: () -> Void
    let importer: () -> Void
    @State private var showingGuide = !UserDefaults.standard.bool(forKey: "HasCompletedWelcome")
    @State private var settingsCategory = 0
    @State private var editingID: UUID?
    @State private var originalBody: Note?
    @Namespace private var shelfSelection
    @Namespace private var noteSelection
    @StateObject private var voice = VoiceCapture()

    @FocusState private var searching: Bool
    @State private var clock = Date()
    @Environment(\.accessibilityReduceMotion) private var reduced
    private var motion: Double { reduced ? 0 : prefs.value.motion }
    private var easing: Animation? { motion > 0 ? .smooth(duration:0.12 + 0.10 * motion) : nil }

    private var filtered: [Note] {
        NoteBrowser.results(store.notes, shelf:state.shelf, search:state.query, now:clock)
    }

    private func normalizeSelection() {
        let ids = filtered.map(\.id)
        if let current = state.selected, ids.contains(current) { return }
        state.focus = nil
        state.selected = ids.first
    }

    private func openShelf(_ shelf: Shelf) {
        NSApp.keyWindow?.makeFirstResponder(nil)
        state.keepDraft(store)
        state.browse(shelf,notes:store.notes,now:clock)
    }

    private func navigateSearch(_ value:Int) -> KeyPress.Result {
        guard searching, !filtered.isEmpty,
              (NSApp.keyWindow?.firstResponder as? NSTextView)?.hasMarkedText() != true else { return .ignored }
        state.step(value,among:filtered)
        return .handled
    }

    private func finishSearch() {
        normalizeSelection()
        guard let id=state.selected else { return }
        searching=false
        if store.note(id)?.active == true { state.focus=id }
    }

    private func handleRemoval(_ action: NoteAction, note: Note) {
        if state.pendingBlank == note.id { state.keepDraft(store) }
        let position = filtered.firstIndex { $0.id == note.id } ?? 0
        withAnimation(easing) {
            store.perform(action, on:note.id)
            if state.selected == note.id && !state.shelf.includes(store.note(note.id) ?? note) {
                let choices = filtered
                state.selected = choices.isEmpty ? nil : choices[min(position,choices.count-1)].id
            }
        }
    }

    private var desk: some View {
        GeometryReader { proxy in
            let tight = proxy.size.width < 900
            HStack(spacing:0) {
                browser(compact:proxy.size.height < 595).frame(width: min(324, max(252, proxy.size.width * 0.305)))
                    .background(theme.sidebar.ignoresSafeArea())
                Rectangle().fill(theme.line).frame(width:1).ignoresSafeArea()
                VStack(spacing:0) {
                    toolbar(tight:tight)
                    Rectangle().fill(theme.line).frame(height:1)
                    if state.settings {
                        settingsBody.transition(.opacity)
                    } else {
                        detail.transition(.opacity)
                    }
                }.frame(maxWidth:.infinity,maxHeight:.infinity,alignment:.top)
                .background(theme.background.ignoresSafeArea())
            }.foregroundStyle(theme.ink)
            .animation(easing,value:state.settings)
        }
        .onAppear { normalizeSelection() }
        .onChange(of: filtered.map(\.id)) { _, ids in
            if state.selecting { state.selection.formIntersection(ids) }
            normalizeSelection()
        }
        .onChange(of: store.feedbackID) { _,_ in
            if let id = store.restoredID, let note = store.note(id), !state.settings, state.shelf.includes(note), note.matches(state.query) {
                state.selected = id
            }
        }
        .onChange(of:state.settings) { _,open in
            if open { state.keepDraft(store); state.endSelection(); state.focus=nil; searching=false }
        }
        .onChange(of:prefs.language) { _,_ in store.dismissFeedback() }
        .onChange(of:prefs.privacy) { _,hide in if hide { voice.cancel() } }
        .onReceive(NotificationCenter.default.publisher(for:NSWindow.willCloseNotification)) { notice in
            if (notice.object as? NSWindow)?.title == "HangNotes" { voice.cancel() }
        }
        .onReceive(Timer.publish(every:30,on:.main,in:.common).autoconnect()) { clock = $0 }
        .onReceive(state.commands) { request in
            guard !prefs.privacy else { return }
            if showingGuide {
                UserDefaults.standard.set(true,forKey:"HasCompletedWelcome")
                showingGuide = false
            }
            switch request {
            case .create: newBlank()
            case .keepDraft:
                if let id=state.pendingBlank { leaveDraft(id) }
            case .hangDraft:
                if let id=state.pendingBlank { finish(id) }
            case .editBody:
                guard let id=state.selected, store.note(id)?.active == true else { return }
                searching=false
                state.settings=false
                state.endSelection()
                state.focus=id
            case .addStep:
                guard let id=state.selected, store.note(id)?.active == true, !state.settings else { return }
                NSApp.keyWindow?.makeFirstResponder(nil)
                searching=false
                state.focus=nil
                state.endSelection()
            case .find:
                state.keepDraft(store)
                state.focus=nil
                state.endSelection()
                state.settings=false
                searching=true
            case .reveal: showRope()
            case .undoAction: if store.canUndo { store.undo() }
            }
        }
    }

    private func toolbar(tight: Bool) -> some View {
        HStack(spacing:8) {
            if state.settings {
                Button { state.settings = false } label: { Label(localized("返回便签","Back to Notes"),systemImage:"chevron.left") }
                    .buttonStyle(StudioButtonStyle(theme:theme,tone:.quiet))
                Spacer()
            } else {
                Text(state.shelf.title).font(.system(size:19,weight:.semibold)).tracking(-0.35)
                    .lineLimit(1).minimumScaleFactor(0.82)
                if !tight {
                    let total = count(in:state.shelf)
                    let hasQuery = !state.query.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty
                    let matches = hasQuery ? filtered.count : total
                    Text(hasQuery ? "\(matches) / \(total)" : "\(total)")
                        .accessibilityLabel(hasQuery ? localized("共 \(total) 张，匹配 \(matches) 张","\(matches) matches out of \(total) notes") : localized("\(total) 张便签","\(total) notes"))
                        .font(.system(size:12,weight:.medium,design:.rounded)).monospacedDigit()
                        .foregroundStyle(theme.secondary).padding(.horizontal,7).frame(minHeight:20)
                        .background(theme.ink.opacity(0.065),in:.capsule).contentTransition(.numericText())
                }
                Spacer(minLength:4)
            }
            Button(action:showRope) {
                HStack(spacing:6) {
                    Image(systemName:"pin")
                    if !tight { Text(localized("查看晾衣绳","Show Clothesline")) }
                }
            }.buttonStyle(StudioButtonStyle(theme:theme,tone:.outline))
            .accessibilityLabel(localized("查看晾衣绳","Show Clothesline")).help(localized("查看晾衣绳  ⇧⌘L","Show Clothesline  ⇧⌘L"))
            Button(action:voice.toggle) {
                Image(systemName:voice.isListening ? "stop.fill" : "mic").frame(width:12)
                    .foregroundStyle(voice.isListening ? theme.caution : theme.ink)
            }
            .buttonStyle(StudioButtonStyle(theme:theme,tone:.outline))
            .disabled(voice.isWorking || !store.isAvailable).help(voice.buttonTitle).accessibilityLabel(voice.buttonTitle)
            Button(action:newBlank) { Label(localized("新增便签","New Note"),systemImage:"plus") }
                .buttonStyle(StudioButtonStyle(theme:theme,tone:.primary)).fixedSize()
                .help(localized("新增便签  ⌘N","New Note  ⌘N")).disabled(!store.isAvailable)
        }.padding(.horizontal,tight ? 16 : 24).frame(height:60)
    }

    private func browser(compact:Bool) -> some View {
        VStack(spacing:0) {
            HStack(spacing:9) {
                WorkspaceBrand(theme:theme)
                Spacer()
                Button { showingGuide = true } label: { Image(systemName:"questionmark.circle").font(.system(size:15)) }
                    .buttonStyle(StudioButtonStyle(theme:theme,tone:.quiet,compact:true))
                    .accessibilityLabel(localized("使用指南","Guide")).help(localized("使用指南","Guide"))
            }.padding(.horizontal,16).frame(height:compact ? 44 : 60)
            HStack(spacing:8) {
                Image(systemName:"magnifyingglass")
                TextField(localized("搜索当前列表","Search this list"),text:Binding(get:{state.query},set:state.search))
                    .font(.system(size:13)).textFieldStyle(.plain).focused($searching)
                    .onKeyPress(.upArrow) { navigateSearch(-1) }
                    .onKeyPress(.downArrow) { navigateSearch(1) }
                    .onSubmit(finishSearch)
                    .onExitCommand { state.cancelSearch(); searching=false }
                if state.query.isEmpty {
                    Text("⌘F").font(.system(size:11,weight:.medium)).accessibilityHidden(true)
                } else {
                    Button { state.cancelSearch(); searching=true } label: { Image(systemName:"xmark.circle.fill") }.buttonStyle(.plain)
                        .accessibilityLabel(localized("清除搜索","Clear Search"))
                }
            }.foregroundStyle(theme.secondary).padding(.horizontal,10).frame(height:34)
                .background(theme.surface,in:.rect(cornerRadius:9))
                .overlay { RoundedRectangle(cornerRadius:9).strokeBorder(searching ? theme.accent : theme.line,lineWidth:searching ? 1.5 : 0.7) }
                .padding(.horizontal,14).padding(.bottom,10)
                .onChange(of:searching) { _,value in
                    if value {
                        state.settings=false
                        state.focus=nil
                        state.keepDraft(store)
                    }
                }
            LazyVGrid(columns:Array(repeating:GridItem(.flexible(),spacing:2),count:compact ? 2 : 1),spacing:1) {
                ForEach([Shelf.open,.today,.hanging,.later]) { shelfButton($0, compact:compact) }
            }.padding(.horizontal,10)
                .animation(easing,value:state.shelf)
            HStack(spacing:6) {
                Text(state.selecting ? localized("已选 \(state.selection.count) 张","\(state.selection.count) selected") :
                     state.query.isEmpty ? localized("便签","Notes") : localized("搜索结果","Matches"))
                    .font(.system(size:12,weight:.semibold)).lineLimit(1)
                Spacer(minLength:2)
                if state.selecting {
                    Button(state.selection.count == filtered.count ? localized("取消全选","Deselect") : localized("全选","All")) {
                        state.selection = state.selection.count == filtered.count ? [] : Set(filtered.map(\.id))
                    }.buttonStyle(.plain)
                    Button { confirmRemoval() } label:{ Image(systemName:"trash") }.buttonStyle(.plain)
                        .accessibilityLabel(localized("移到最近删除","Move to Trash")).disabled(state.selection.isEmpty)
                }
                if !filtered.isEmpty && state.shelf != .deleted {
                    Button(state.selecting ? localized("完成","Done") : localized("选择","Select")) {
                        if state.selecting { state.endSelection() }
                        else { state.settings=false; state.selecting=true }
                    }.buttonStyle(StudioButtonStyle(theme:theme,tone:.quiet,compact:true))
                }
            }.foregroundStyle(theme.secondary).padding(.leading,20).padding(.trailing,10).frame(height:38)
                .overlay(alignment:.top){ Rectangle().fill(theme.line).frame(height:1).padding(.horizontal,16) }.padding(.top,9)
            ScrollViewReader { list in
                ScrollView {
                    LazyVStack(spacing:4) {
                        ForEach(filtered) { note in
                            row(note).id(note.id)
                                .transition(motion == 0 || !state.query.isEmpty ? .identity :
                                    .asymmetric(insertion:.opacity.combined(with:.offset(y:-5*motion)),
                                                removal:.opacity.combined(with:.offset(x:9*motion))))
                        }
                        if filtered.isEmpty {
                            Text(state.query.isEmpty ? localized("列表为空","No notes here") : localized("未找到便签","No matches"))
                                .foregroundStyle(theme.secondary).font(.callout).padding(.top,16)
                        }
                    }.padding(.horizontal,10).padding(.bottom,12)
                }
                .animation(state.query.isEmpty ? easing : nil,value:filtered.map(\.id))
                .onChange(of:state.selected) { _,id in if let id { withAnimation(easing) { list.scrollTo(id) } } }
                .onChange(of:state.query) { _,_ in
                    if let first=filtered.first { list.scrollTo(state.query.isEmpty ? state.selected ?? first.id : first.id,anchor:.top) }
                    if filtered.isEmpty { state.endSelection() }
                }
            }
            sidebarFooter
        }
    }

    private var sidebarFooter: some View {
        VStack(spacing:3) {
            Divider().padding(.horizontal,6)
            HStack(spacing:4) {
                shelfButton(.completed, archive:true)
                shelfButton(.deleted, archive:true)
            }
            HStack(spacing:2) {
                Button { state.settings.toggle() } label:{ Label(localized("设置","Settings"),systemImage:"gearshape") }
                    .buttonStyle(StudioButtonStyle(theme:theme,tone:state.settings ? .tinted : .quiet,compact:true))
                Spacer(minLength:0)
                Picker(localized("语言","Language"),selection:$prefs.language) {
                    Text("中文").tag(InterfaceLanguage.chinese)
                    Text("English").tag(InterfaceLanguage.english)
                }.labelsHidden().pickerStyle(.segmented).frame(width:132).controlSize(.small)
            }.padding(.horizontal,2)
        }.padding(.horizontal,10).padding(.bottom,10)
    }

    private func count(in shelf:Shelf) -> Int {
        store.notes.lazy.filter { note in
            if shelf == .hanging && note.id == state.pendingBlank { return false }
            return shelf == .today ? note.isToday(at:clock) : shelf.includes(note)
        }.count
    }

    private func shelfButton(_ shelf:Shelf, archive:Bool = false, compact:Bool = false) -> some View {
        let active = !state.settings && state.shelf == shelf
        let count = count(in:shelf)
        return Button { openShelf(shelf) } label: {
            HStack(spacing:compact ? 4 : archive ? 5 : 10) {
                Image(systemName:shelf.icon).font(.system(size:archive ? 12 : 14,weight:.medium))
                    .frame(width:archive || compact ? 15 : 19)
                Text(archive && shelf == .deleted ? localized("最近删除","Trash") : shelf.title)
                    .lineLimit(1).font(.system(size:archive || compact ? 12 : 13.5,weight:active ? .semibold : .regular)).minimumScaleFactor(0.84)
                Spacer(minLength:0)
                if !archive || count>0 {
                    Text("\(count)").font(.system(size:12,weight:.medium,design:.rounded)).monospacedDigit()
                        .contentTransition(.numericText()).foregroundStyle(active ? theme.accent : theme.secondary)
                }
            }.padding(.horizontal,compact ? 5 : archive ? 7 : 12).frame(height:compact ? 29 : 32)
                .foregroundStyle(active ? theme.accent : archive ? theme.secondary : theme.ink)
                .background {
                    if active {
                        if archive || motion == 0 {
                            RoundedRectangle(cornerRadius:9).fill(theme.accentSoft)
                        } else {
                            RoundedRectangle(cornerRadius:9).fill(theme.accentSoft)
                                .matchedGeometryEffect(id:"current-shelf",in:shelfSelection)
                        }
                    }
                }
        }.buttonStyle(ListPressStyle(theme:theme)).accessibilityAddTraits(active ? .isSelected : [])
            .help(shelf == .today ? localized("今天到期、今天提醒和逾期的待办","Due today, reminders today and overdue notes") : shelf.title)
    }

    private func row(_ note:Note) -> some View {
        let marked = state.selection.contains(note.id)
        let current = !state.settings && (state.selecting ? marked : state.selected == note.id)
        let overdue = note.active && note.returnAt == nil && (note.dueAt ?? .distantFuture) < clock
        let match = state.query.isEmpty ? nil : note.matchContext(state.query)
        return Button {
            state.settings=false
            searching=false
            state.focus=nil
            if state.selecting { state.toggle(note.id) }
            else if state.selected != note.id {
                NSApp.keyWindow?.makeFirstResponder(nil)
                state.selected=note.id
            }
        } label: {
            HStack(spacing:11) {
                if state.selecting {
                    Image(systemName:marked ? "checkmark.circle.fill" : "circle").foregroundStyle(theme.accent).font(.title3)
                } else {
                    MiniPaper(paper:note.paper,shade:note.shade,seed:note.paperSeed,done:note.completedAt != nil)
                        .frame(width:25,height:29).rotationEffect(.degrees(note.tiltDegrees * 2.4))
                }
                VStack(alignment:.leading,spacing:4) {
                    Text(note.title).lineLimit(1).font(.system(size:13.5,weight:current ? .semibold : .medium))
                        .foregroundStyle(theme.ink)
                    HStack(spacing:5) {
                        if overdue { Image(systemName:"exclamationmark.circle") }
                        Text(state.pendingBlank == note.id ? localized("正在起草","Draft") : match ?? note.statusLine(at:clock)).lineLimit(1)

                    }.font(.system(size:11.5)).foregroundStyle(overdue ? theme.caution : theme.secondary)
                }
                Spacer(minLength:0)
                if note.subtaskCount > 0 && !state.selecting && match == nil {
                    ListProgress(theme:theme,finished:note.finishedSteps,total:note.subtaskCount)
                }
                if !note.allLinks.isEmpty { Image(systemName:"paperclip").font(.caption).foregroundStyle(theme.secondary) }
                if note.active && !state.selecting && note.hanging && note.dueAt != nil {
                    Image(systemName:"pin.fill").font(.system(size:10)).foregroundStyle(theme.secondary)
                }
            }.padding(.horizontal,12).frame(height:58)
                .background {
                    RoundedRectangle(cornerRadius:10).fill(current ? theme.raised : .clear)
                        .shadow(color:Color.black.opacity(current ? 0.075 : 0),radius:3,y:1)
                }
                .overlay { RoundedRectangle(cornerRadius:10).strokeBorder(current ? theme.accent.opacity(0.20) : .clear,lineWidth:0.7) }
                .overlay(alignment:.leading) {
                    if current && !state.selecting {
                        Capsule().fill(theme.accent).frame(width:3,height:23)
                            .matchedGeometryEffect(id:"selected-note",in:noteSelection)
                    }
                }
                .animation(easing,value:current)
        }.buttonStyle(ListPressStyle(theme:theme))
            .modifier(AttachmentDrop(id:note.id,store:store,enabled:note.active && !state.selecting))
            .accessibilityAddTraits(current ? .isSelected : [])
            .contextMenu {
                if note.active && state.pendingBlank != note.id {
                    Button {
                        state.settings=false
                        state.endSelection()
                        searching=false
                        state.selected=note.id
                        state.focus=note.id
                    } label: { Label(localized("编辑正文","Edit Text"),systemImage:"pencil") }
                    Button(localized("标记完成","Mark Done")) { handleRemoval(.complete,note:note) }
                    if note.hanging { Button(localized("从绳上收起","Take Down")) { handleRemoval(.unhang,note:note) } }
                    else { Button(localized("立即挂回","Hang Now")) { store.rehang(note.id) } }
                } else if !note.active {
                    Button(localized("恢复便签","Restore Note")) { store.restore(note.id); state.select(note.id,shelf:.open) }
                }
                if note.deletedAt == nil && !note.text.isEmpty {
                    Button(localized("移到最近删除","Move to Recently Deleted"),role:.destructive) { handleRemoval(.delete,note:note) }
                }
            }
    }

    var body: some View {
        ZStack {
            theme.background.ignoresSafeArea()
            desk
        }
        .overlay(alignment: .bottomTrailing) {
            FeedbackBar(store: store).padding(15)
        }
        .overlay(alignment: .bottomLeading) {
            if voice.phase != .idle {
                HStack(alignment: .top, spacing: 11) {
                    Image(systemName: voice.isListening ? "waveform" : "mic")
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(theme.accent)
                        .frame(width: 26, height: 26)
                    VStack(alignment: .leading, spacing: 4) {
                        Text(voice.statusText)
                            .font(.system(size: 12, weight: .medium))
                            .foregroundStyle(theme.ink)
                        if !voice.transcript.isEmpty {
                            Text(voice.transcript)
                                .font(.system(size: 12))
                                .foregroundStyle(theme.secondary)
                                .lineLimit(3)
                        }
                    }
                    if voice.isListening {
                        Button(localized("结束并挂上", "Finish and Hang"), action: voice.finish)
                            .buttonStyle(StudioButtonStyle(theme: theme, tone: .outline))
                    }
                    Button(action:voice.cancel) { Image(systemName:"xmark") }
                        .buttonStyle(StudioButtonStyle(theme:theme,tone:.quiet,compact:true))
                        .accessibilityLabel(localized("取消语音输入","Cancel voice input"))
                }
                .padding(13)
                .frame(maxWidth: 520, alignment: .leading)
                .background(theme.raised.opacity(0.97), in: .rect(cornerRadius: 9))
                .overlay { RoundedRectangle(cornerRadius: 9).strokeBorder(theme.line) }
                .shadow(color: .black.opacity(0.13), radius: 12, y: 5)
                .padding(15)
            }
        }
        .environment(\.noteMotion, motion)
        .environment(\.colorScheme, prefs.value.scheme ?? systemScheme)
        .tint(theme.accent)
        .environment(\.locale, Locale(identifier: prefs.language == .english ? "en" : "zh-Hans"))
        .opacity(prefs.privacy ? 0 : 1)
        .disabled(showingGuide || prefs.privacy)
        .accessibilityHidden(showingGuide || prefs.privacy)
        .overlay {
            if showingGuide {
                WelcomeGuide(prefs: prefs, theme: theme) { createNote in
                    UserDefaults.standard.set(true, forKey: "HasCompletedWelcome")
                    showingGuide = false
                    if createNote { newBlank() }
                }
                .environment(\.noteMotion,motion)
                .environment(\.colorScheme,prefs.value.scheme ?? systemScheme)
                .transition(.opacity)
            }
        }
        .animation(easing,value:showingGuide)
        .onChange(of: state.selected) { previous, _ in
            if editingID == previous { editingID=nil; originalBody=nil }
            if let previous, previous == state.pendingBlank {
                state.keepDraft(store)
            }
        }
        .onChange(of: voice.completedTranscript) { _, transcript in
            if let transcript { ingestVoice(transcript) }
        }
        .onChange(of: prefs.value.cord) { _, _ in
            if state.settings { previewRope() }
        }
        .onChange(of: prefs.value.scale) { _, _ in
            if state.settings { previewRope() }
        }
        .onChange(of: prefs.value.noteGap) { _, _ in
            if state.settings { previewRope() }
        }
    }

    @Environment(\.colorScheme) private var systemScheme
    private var theme: StudioTheme { .resolve(prefs.value.scheme ?? systemScheme) }

    private var detail: some View {
        Group {
            if let id = state.selected, let note = store.note(id), state.shelf.includes(note) {
                VStack(spacing:0) {
                    HStack(spacing:8) {
                        if note.active {
                            LinkButton(note:note,store:store,theme:theme)
                        }
                        if state.pendingBlank == id {
                            draftStatus(note).transition(.opacity)
                        } else if editingID == id && note.active {
                            editStatus(note).transition(.opacity)
                        } else {
                            noteActions(note).transition(.opacity)
                        }
                    }
                    .padding(.horizontal,26).frame(height:60)
                    .frame(maxWidth:820).frame(maxWidth:.infinity)
                    .animation(motion == 0 ? nil : .easeOut(duration:0.14),value:editingID)
                    .animation(easing,value:state.pendingBlank)
                    ScrollViewReader { pane in
                        ScrollView {
                            VStack(alignment:.leading,spacing:14) {
                                if note.active {
                                    VStack(spacing:0) {
                                        editablePaper(note).modifier(AttachmentDrop(id:id,store:store)).id("body-editor")
                                        if state.pendingBlank == id && note.dueAt == nil && note.reminder == nil {
                                            DetectedTime(note:note,apply:$state.parseTime).id(id)
                                        }
                                    }
                                    if note.blankDraft {
                                        HStack {
                                            Text(localized("正文已清空，可恢复原文。","Your original text is still available."))
                                            Spacer()
                                            Button(localized("恢复正文","Restore Text")) { store.update(id) { $0.blankDraft=false } }
                                                .buttonStyle(StudioButtonStyle(theme:theme,tone:.tinted,compact:true))
                                        }.font(.callout)
                                    }
                                    StepPanel(note:note,store:store,book:state.stepDrafts,theme:theme,pane:pane,commands:state.commands)
                                    NoteInspector(note:note,store:store,prefs:prefs,reminders:reminders,theme:theme,now:clock,pane:pane)
                                } else {
                                    Text(note.highlightedText)
                                        .font(.system(size:16)).foregroundStyle(Color.paperInk).textSelection(.enabled)
                                        .frame(maxWidth:.infinity,minHeight:154,alignment:.topLeading)
                                        .padding(20)
                                        .background { PaperSurface(paper:note.paper,shade:note.shade,seed:note.paperSeed) }
                                    if note.subtaskCount > 0 {
                                        ArchiveSteps(items:note.subtaskItems,store:store)
                                    }
                                    ForEach(note.links,id:\.self) { url in
                                        Button { Attachment.open(url,store:store) } label: { HStack { Label(Attachment.title(url,among:note.links),systemImage:"paperclip"); OpenIndicator(launches:store.launches,links:[url]) } }
                                            .buttonStyle(StudioButtonStyle(theme:theme))
                                    }
                                }
                            }
                            .padding(.horizontal,26).padding(.top,6).padding(.bottom,74)
                            .frame(maxWidth:820).frame(maxWidth:.infinity)
                        }
                        .onChange(of:state.focus) { _, focus in
                            if focus == id { withAnimation(easing) { pane.scrollTo("body-editor") } }
                        }
                        .animation(easing,value:state.pendingBlank)
                    }
                }
                .id(id)
                .transition(motion > 0 ? .asymmetric(insertion:.opacity.combined(with:.offset(y:5*motion)),removal:.opacity) : .identity)
            } else {
                emptyState
            }
        }.frame(maxWidth:.infinity,maxHeight:.infinity)
            .animation(easing,value:state.selected)
    }

    private func draftStatus(_ note:Note) -> some View {
        let empty=note.text.isEmpty
        return HStack(spacing:8) {
            if !note.links.isEmpty && editingID != note.id {
                Button { state.focus=note.id } label: { Label(localized("编辑正文","Edit Text"),systemImage:"pencil") }
                    .buttonStyle(StudioButtonStyle(theme:theme,tone:.outline,compact:true))
                    .help(localized("编辑正文  ⌘E","Edit text  ⌘E"))
            } else {
                Label(localized("正在起草","Draft"),systemImage:"square.and.pencil")
                    .foregroundStyle(theme.accent).font(.system(size:13,weight:.medium))
            }
            Spacer()
            Button { leaveDraft(note.id) } label: {
                HStack(spacing:7) {
                    Text(empty ? localized("取消","Cancel") : localized("仅存列表","Save to List"))
                    Text("esc").font(.caption.monospaced()).foregroundStyle(theme.secondary)
                }
            }.buttonStyle(StudioButtonStyle(theme:theme,tone:.quiet,compact:true))
                .help(empty ? localized("取消空白便签","Cancel empty note") : localized("保留原文，不挂到绳上","Keep the original text off the line"))
            Button { finish(note.id) } label: {
                Label(note.returnAt == nil ? localized("挂到绳上","Hang Note") : localized("保存安排","Save Schedule"),systemImage:note.returnAt == nil ? "pin" : "clock")
            }.buttonStyle(StudioButtonStyle(theme:theme,tone:.primary)).disabled(empty || note.blankDraft)
        }.frame(height:34)
    }

    private func editStatus(_ note:Note) -> some View {
        let changed = originalBody.map { $0.editingText != note.editingText || $0.highlights != note.highlights } ?? false
        return HStack(spacing:8) {
            Label(store.error != nil ? localized("未保存","Not saved") :
                    store.hasPendingWrites ? localized("正在保存","Saving") : localized("已自动保存","Autosaved"),
                  systemImage:store.error != nil ? "exclamationmark.circle" : store.hasPendingWrites ? "ellipsis" : "checkmark.circle")
                .foregroundStyle(store.error == nil ? theme.secondary : theme.caution).font(.callout)
                .lineLimit(1)
            Spacer(minLength:2)
            if changed {
                Button(localized("还原修改  esc","Revert  esc")) { revertBody(note.id) }
                    .buttonStyle(StudioButtonStyle(theme:theme,tone:.quiet,compact:true))
                    .help(localized("还原本次编辑的正文与高亮","Restore text and highlights from the start of this edit"))
                    .transition(.opacity)
            }
            Button(localized("完成编辑  ⌘↩","Done  ⌘↩")) { finish(note.id) }
                .buttonStyle(StudioButtonStyle(theme:theme,tone:.primary))
        }
        .frame(height:34).animation(easing,value:changed)
    }

    private func noteActions(_ note:Note) -> some View {
        HStack(spacing:8) {
            if note.active {
                let hanging = note.hanging
                Button {
                    if hanging { handleRemoval(.unhang,note:note) }
                    else { store.rehang(note.id); store.show(localized("已挂回晾衣绳","Back on the line")) }
                } label: {
                    Label(hanging ? localized("从绳上收起","Take Down") : localized("挂到绳上","Hang Now"),
                          systemImage:hanging ? "pin.fill" : "pin")
                }.buttonStyle(StudioButtonStyle(theme:theme,tone:hanging ? .tinted : .outline,compact:true))
                .disabled(note.text.isEmpty)
                .help(hanging ? localized("从绳上收起，保留待办","Take down without completing") : localized("挂到晾衣绳","Put on the clothesline"))
                Spacer(minLength:2)
                if !note.links.isEmpty {
                    Button { state.focus=note.id } label: { Image(systemName:"pencil").frame(width:14) }
                        .buttonStyle(StudioButtonStyle(theme:theme,tone:.outline,compact:true))
                        .accessibilityLabel(localized("编辑正文","Edit Text"))
                        .help(localized("编辑正文  ⌘E","Edit text  ⌘E"))
                }
                Button { handleRemoval(.complete,note:note) } label: {
                    Label(localized("标记完成","Mark Done"),systemImage:"checkmark.circle")
                }.buttonStyle(StudioButtonStyle(theme:theme)).disabled(note.text.isEmpty)
                Menu {
                    Button(localized("移到最近删除","Move to Recently Deleted"),role:.destructive) { handleRemoval(.delete,note:note) }
                } label: {
                    Image(systemName:"ellipsis").font(.system(size:15,weight:.medium)).frame(width:30,height:32)
                        .contentShape(Rectangle()).foregroundStyle(theme.ink)
                }.menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize()
                .accessibilityLabel(localized("更多操作","More Actions"))
            } else {
                Text(note.statusLine(at:clock)).font(.callout).foregroundStyle(theme.secondary).lineLimit(1)
                Spacer()
                Button(localized("恢复便签","Restore")) { store.restore(note.id); state.select(note.id,shelf:.open) }
                    .buttonStyle(StudioButtonStyle(theme:theme,tone:.tinted))
                if note.deletedAt != nil {
                    Button(localized("永久删除…","Delete Forever…")) { confirmRemoval(permanent:note.id) }
                        .buttonStyle(StudioButtonStyle(theme:theme,tone:.danger))
                }
            }
        }
    }

    private var emptyState: some View {
        let searching = !state.query.isEmpty
        let cleared = state.shelf == .open && store.notes.contains(where:Shelf.completed.includes) && !store.notes.contains(where:Shelf.open.includes)
        let title: String = {
            if searching { return localized("没有找到匹配的便签","No matching notes") }
            switch state.shelf {
            case .today: return localized("今天的待办已清空","All clear for today")
            case .completed: return localized("还没有完成的便签","No completed notes yet")
            case .deleted: return localized("最近删除为空","Nothing in Trash")
            case .later: return localized("没有等待挂回的便签","Nothing set to return")
            case .hanging: return localized("晾衣绳上还没有便签","Nothing on the line")
            case .open: return cleared ? localized("待办都完成了","All caught up") : localized("写下第一张便签","Write your first note")
            }
        }()
        let hint: String = {
            if searching { return localized("换个关键词，也可以搜索子任务或附件名称。","Try a different word, a subtask or an attachment name.") }
            switch state.shelf {
            case .later: return localized("在便签的「时间安排」中选择「稍后再挂」。","Choose Hang Later under Schedule on a note.")
            case .deleted: return localized("移到这里的便签可以恢复。","You can restore notes from here.")
            case .completed: return localized("勾选完成的便签会收在这里。","Tasks you check off will appear here.")
            case .today: return localized("今天到期、需要提醒和已逾期的便签会出现在这里。","Due today, reminders today and overdue tasks appear here.")
            case .open where cleared: return localized("可以在「已完成」中回顾和恢复便签。","Review or restore finished notes in Completed.")
            case .hanging: return localized("选择一张待办，点「挂到绳上」即可在顶边查看。","Select a task and choose Hang Now to show it at the top edge.")
            default: return localized("输入待办，按回车挂到屏幕顶部。","Type a task and press Return to hang it at the top of your screen.")
            }
        }()
        return VStack(spacing:14) {
            if searching {
                Image(systemName:"magnifyingglass").font(.system(size:36)).foregroundStyle(theme.secondary)
            } else {
                ClotheslineMark(theme:theme,cord:prefs.value.cord,checked:state.shelf == .today || cleared)
                    .frame(width:280,height:104)
            }
            Text(title).font(.system(size:23,weight:.semibold)).multilineTextAlignment(.center)
            Text(hint).foregroundStyle(theme.secondary).multilineTextAlignment(.center)
            if searching {
                ForEach(NoteBrowser.alternatives(store.notes,shelf:state.shelf,query:state.query,now:clock),id:\.0) { result in
                    Button {
                        state.browse(result.0,notes:store.notes,now:clock,keepSearch:true)
                        self.searching=true
                    } label: {
                        Label(localized("在「\(result.0.title)」查看 \(result.1) 条结果","Show \(result.1) in \(result.0.title)"),systemImage:result.0.icon)
                    }.buttonStyle(StudioButtonStyle(theme:theme,tone:.tinted))
                }
                Button(localized("清除搜索","Clear Search")) { state.cancelSearch() }.buttonStyle(StudioButtonStyle(theme:theme,tone:.quiet))
            } else if state.shelf == .open || state.shelf == .hanging || state.shelf == .today {
                Button(action:newBlank) { Label(localized("新增便签","New Note"),systemImage:"plus") }
                    .buttonStyle(StudioButtonStyle(theme:theme,tone:.primary)).disabled(!store.isAvailable)
            }
        }.padding(28)
    }

    private func editablePaper(_ note: Note) -> some View {
        let composing = state.pendingBlank == note.id
        let editing = editingID == note.id
        let saved = store.error == nil && !store.hasPendingWrites
        let linked = !note.links.isEmpty && !editing && !note.blankDraft && state.focus != note.id
        return VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text(composing ? localized("新便签","New Note") : editing ? localized("编辑中","Editing") : localized("便签","Note"))
                    .font(.system(size: 10.5, weight: .semibold))
                    .tracking(1.2)
                    .foregroundStyle(Color.paperInk.opacity(0.74))
                Spacer()
                Text(note.createdAt.formatted(.dateTime.year().month().day().locale(Locale(identifier: prefs.language == .english ? "en_US" : "zh_CN"))))
                    .font(.system(size: 10.5, design: .monospaced))
                    .foregroundStyle(Color.paperInk.opacity(0.73))
            }
            .padding(.horizontal, 18)
            .padding(.top, 15)
            NativeEditor(text: note.editingText, highlights: note.highlightPhrases, acceptsEditing: !linked,
                         ink: NSColor(srgbRed: 0.188, green: 0.161, blue: 0.129, alpha: 1),
                         size: 16, focus: state.focus == note.id, enterToFinish: state.pendingBlank == note.id,
                         onChange: { value in
                             if !state.query.isEmpty && state.selected == note.id && value != note.editingText {
                                 var edited = note
                                 edited.text = value
                                 if !edited.matches(state.query) { state.search("") }
                             }
                             if composing && value.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty &&
                                    note.subtaskItems.isEmpty && note.links.isEmpty && note.returnAt == nil {
                                 store.update(note.id) { $0.text=""; $0.blankDraft=false }
                             } else { store.edit(note.id,text:value) }
                         },
                         onFinish: { finish(note.id) },
                         onEscape: { if composing { leaveDraft(note.id) } else { revertBody(note.id) } },
                         onBegin: {
                             guard state.selected == note.id, editingID != note.id else { return }
                             originalBody=note
                             editingID=note.id
                         },
                         onEnd: {
                             if editingID == note.id { editingID=nil; originalBody=nil }
                             if state.focus == note.id { state.focus=nil }
                         },
                         onLinkDrop: { url in store.attach(url,to:note.id) },
                         onHighlightsChange: { values in
                             store.update(note.id) {
                                 $0.highlights = values.isEmpty ? nil : values
                             }
                         })
                .frame(height: 125)
                .allowsHitTesting(!linked)
                .accessibilityHidden(linked)
                .overlay {
                    if linked {
                        Button { Attachment.follow(note.links,store:store) } label: {
                            Color.clear.contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .help(Attachment.openLabel(note.links))
                        .accessibilityLabel(Attachment.openLabel(note.links))
                        .contextMenu { Button(localized("编辑正文","Edit Text")) { state.focus=note.id } }
                    }
                }
                .overlay(alignment:.topLeading) {
                    if note.editingText.isEmpty && !note.blankDraft {
                        Text(localized("写下待办，例如「明晚 8 点交报告」","Try “Send report tomorrow 20:00”"))
                            .font(.system(size:16)).foregroundStyle(Color.paperInk.opacity(0.62)).padding(.top,5).padding(.leading,6)
                            .allowsHitTesting(false)
                    }
                }
                .padding(.horizontal, 12)
            HStack(spacing:8) {
                if (editing || composing) && !linked {
                    Text(composing ? localized("↩ 挂上   ⇧↩ 换行","↩ Hang   ⇧↩ New Line") : localized("⌘↩ 完成   ⇧⌘H 高亮","⌘↩ Done   ⇧⌘H Highlight"))
                        .lineLimit(1)
                    Spacer(minLength:0)
                    Button {
                        if composing { leaveDraft(note.id) } else { revertBody(note.id) }
                    } label: {
                        Label(composing ? (note.text.isEmpty ? localized("取消","Cancel") : localized("仅存列表","Save to List")) :
                            localized("还原修改","Revert"),systemImage:"escape")
                    }.buttonStyle(.plain)
                } else {
                    if linked {
                        Button { Attachment.follow(note.links,store:store) } label: {
                            HStack(spacing:6) {
                                Label(Attachment.openLabel(note.links),systemImage:"arrow.up.right.square")
                                    .lineLimit(1).truncationMode(.middle)
                                OpenIndicator(launches:store.launches,links:note.links,onPaper:true)
                            }
                        }.buttonStyle(.plain).accessibilityHidden(true)
                    } else {
                        Button { state.focus=note.id } label:{
                            Label(localized("点击正文编辑","Click text to edit"),systemImage:"pencil")
                        }.buttonStyle(.plain)
                    }
                    Spacer()
                    if !note.text.isEmpty {
                        if let _ = store.error {
                            Button(localized("未保存，重试","Not saved · Retry"),action:store.retry).buttonStyle(.plain)
                        } else {
                            Label(saved ? localized("已保存","Saved") : localized("正在保存","Saving"),
                                  systemImage:saved ? "checkmark":"ellipsis")
                        }
                    }
                }
            }
            .font(.system(size:11.5)).foregroundStyle(Color.paperInk.opacity(0.76))
            .frame(height:18).padding(.horizontal,18).padding(.bottom,12)
            .animation(easing,value:editing)
        }
        .foregroundStyle(Color.paperInk)
        .background { PaperSurface(paper: note.paper, shade: note.shade, seed: note.paperSeed) }
        .shadow(color: theme.brassDeep.opacity(0.10), radius: 18, y: 8)
        .onChange(of:note.links) { old,new in
            guard new.count>old.count, state.selected==note.id else { return }
            editingID=nil
            originalBody=nil
            if let editor=NSApp.keyWindow?.firstResponder as? NativeEditor.TextView {
                if editor.hasMarkedText() { editor.unmarkText() }
                NSApp.keyWindow?.makeFirstResponder(nil)
            }
            state.focus=nil
        }
    }

    private func confirmRemoval(permanent id:UUID? = nil) {
        guard let window=NSApp.keyWindow, window.attachedSheet == nil else { return }
        let ids=state.selection
        guard id != nil || !ids.isEmpty else { return }
        let alert=LineMark.alert()
        alert.messageText = id == nil
            ? localized("将所选 \(ids.count) 张便签移到最近删除？","Move \(ids.count) notes to Recently Deleted?")
            : localized("永久删除这张便签？","Permanently delete this note?")
        alert.informativeText = id == nil
            ? localized("提醒会停止。可以从最近删除中恢复。","Alerts will stop. You can restore these notes from Recently Deleted.")
            : localized("这项操作无法撤销。关联文件会保留。","This cannot be undone. Linked files will be kept.")
        LineMark.confirmation(alert, action: id == nil ? localized("移到最近删除","Move to Trash") : localized("永久删除","Delete Forever"))
        alert.beginSheetModal(for:window) { result in
            guard result == .alertSecondButtonReturn else { return }
            if let id { store.purge(id) }
            else {
                store.bulkDelete(ids)
                state.endSelection()
            }
        }
    }

    private func newBlank() {
        if let id=state.pendingBlank, store.note(id)?.text.isEmpty == true, state.focus == id,
           NSApp.keyWindow?.firstResponder is NativeEditor.TextView { return }
        NSApp.keyWindow?.makeFirstResponder(nil)
        searching=false
        state.startDraft(store,preferences:prefs.value)
    }

    private func leaveDraft(_ id:UUID) {
        guard state.pendingBlank == id else { return }
        NSApp.keyWindow?.makeFirstResponder(nil)
        state.focus=nil
        state.keepDraft(store,returnOnCancel:true)
    }

    private func revertBody(_ id:UUID) {
        let snapshot=originalBody
        NSApp.keyWindow?.makeFirstResponder(nil)
        state.focus=nil
        guard let snapshot, snapshot.id == id else { return }
        store.update(id,immediate:true) {
            $0.text=snapshot.text
            $0.blankDraft=snapshot.blankDraft
            $0.highlights=snapshot.highlights
        }
    }

    private func ingestVoice(_ transcript: String) {
        let tasks = VoiceTaskParser.parse(transcript)
        guard !tasks.isEmpty else {
            store.warn(localized("没有识别到可挂上的任务", "No tasks were recognized"))
            return
        }
        state.keepDraft(store)
        var created: [UUID] = []
        for task in tasks {
            guard let id = store.create(prefs.value, dueAt: task.dueAt) else { continue }
            store.update(id) { note in
                note.text = task.text
                note.reminder = task.reminder
                note.hanging = true
                note.blankDraft = false
            }
            created.append(id)
        }
        guard let first = created.first else {
            store.warn(localized("没有识别到可挂上的任务", "No tasks were recognized"))
            return
        }
        store.flush()
        if tasks.contains(where: { $0.dueAt != nil || $0.reminder != nil }) {
            reminders.update(requestAccess: true)
        }
        state.select(first, shelf: .hanging)
        store.show(localized("已识别并挂上 \(created.count) 张便签", "Added \(created.count) notes from voice input"), seconds: 6)
    }

    private func finish(_ id: UUID) {
        NSApp.keyWindow?.makeFirstResponder(nil)
        state.focus = nil
        if state.pendingBlank == id { state.commitDraft(store,reminders:reminders) }
        else { store.finish(id) }
    }

    private func section<Content: View>(
        _ index: String,
        _ title: String,
        _ subtitle: String,
        @ViewBuilder content: () -> Content
    ) -> some View {
        VStack(alignment: .leading, spacing: 16) {
            VStack(alignment:.leading,spacing:4) {
                Text(title).font(.system(size:15,weight:.semibold)).foregroundStyle(theme.ink)
                Text(subtitle).font(.callout).foregroundStyle(theme.secondary)
            }
            Divider()
            content()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(18).panelSurface(theme)
    }

    private func shortcutRow(_ title:String,_ key:String) -> some View {
        HStack {
            Text(title)
            Spacer()
            Text(key).monospaced().padding(.horizontal,7).padding(.vertical,3)
                .background(theme.sidebar,in:.rect(cornerRadius:5))
        }.foregroundStyle(theme.secondary).font(.system(size:12))
    }

    private var privacyInfo: some View {
        DisclosureGroup {
            VStack(alignment:.leading,spacing:12) {
                Text(localized("便签和文件关联保存在这台 Mac 上。HangNotes 不会把便签上传给开发者，也不使用广告或行为跟踪。", "Notes and file references stay on this Mac. HangNotes does not upload notes to the developer or use advertising or behavioral tracking."))
                Text(localized("点击麦克风才会开始语音输入。优先在本机识别，不支持时音频可能由 Apple 处理。HangNotes 不保存录音。可在系统设置的「隐私与安全性」撤回授权。", "Voice input starts when you click the microphone. Apple may process audio if local recognition is unavailable. HangNotes does not save recordings. Revoke access in System Settings under Privacy & Security."))
                Text(localized("开启共享检测后，应用在本机检查显示器和部分会议窗口的共享状态。普通通知可能显示便签标题，演示时可手动开启隐私模式。", "Sharing detection checks displays and some meeting windows locally. Notifications may include note titles. Turn on Privacy Mode before presenting."))
                Text(localized("在「最近删除」里永久删除便签。之前的备份和关联的文件仍会保留，可在访达单独删除。", "Delete a note permanently in Trash. Previous backups and linked files are kept separately. Remove them in Finder if needed."))
                if let address = Bundle.main.object(forInfoDictionaryKey:"HangNotesPrivacyURL") as? String,
                   let url=URL(string:address), url.scheme == "https" {
                    Link(localized("查看完整隐私政策","Read the full privacy policy"),destination:url)
                }
            }.font(.system(size:13)).foregroundStyle(theme.secondary)
                .frame(maxWidth:.infinity,alignment:.leading).padding(.top,8)
        } label: {
            Label(localized("隐私与数据","Privacy & Data"),systemImage:"hand.raised")
                .font(.system(size:14,weight:.medium))
        }.padding(18).panelSurface(theme)
    }

    private var settingsBody: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                Text(localized("设置", "Settings"))
                    .font(.system(size:22,weight:.semibold)).foregroundStyle(theme.ink)
                Picker(localized("设置分类", "Settings Category"), selection: $settingsCategory) {
                    Text(localized("常用", "General")).tag(0)
                    Text(localized("外观", "Appearance")).tag(1)
                    Text(localized("备份", "Backup")).tag(2)
                }
                .pickerStyle(.segmented)
                .labelsHidden()
                .controlSize(.regular)
                if settingsCategory == 1 {
                section("01", localized("绳子外观与位置", "Clothesline Appearance and Position"), localized("拖动高度滑块调整整条晾衣绳在屏幕上的垂直位置", "Use the slider to move the clothesline up or down")) {
                    CordSettings(style: $prefs.value.cord)
                }
                }
                if settingsCategory == 0 {
                section("02", localized("顶部晾衣绳", "Top Clothesline"), localized("把鼠标移到屏幕最顶边，停留 0.35 秒展开便签。", "Pause at the very top edge for 0.35 seconds to reveal notes.")) {
                    Toggle(localized("鼠标移到屏幕顶部时展开便签", "Show notes when the pointer reaches the top edge"), isOn: Binding(get: { !prefs.value.muted }, set: { enabled in
                        if enabled { prefs.resume() } else { prefs.value.paused = true }
                    }))
                    if let until = prefs.value.pausedUntil, until > Date() {
                        Button(localized("已暂停至 \(until.noteTime)，立即恢复", "Paused until \(until.noteTime) · Resume")) { prefs.resume() }
                    } else if !prefs.value.paused {
                        Button(localized("暂停自动展开 30 分钟", "Pause Automatic Reveal for 30 Minutes")) { prefs.pauseBriefly() }
                    }
                    Toggle(localized("检测到屏幕镜像或共享时隐藏便签", "Hide notes when mirroring or sharing is detected"), isOn: $prefs.value.automaticPrivacy)
                    Text(localized("部分共享软件无法检测。演示前可在菜单栏开启隐私模式。", "Some sharing apps cannot be detected. Turn on Privacy Mode in the menu bar before presenting."))
                        .font(.caption).foregroundStyle(theme.secondary)
                    DisclosureGroup(localized("尺寸、间距与动画", "Size, Spacing, and Motion")) {
                    Slider(value: $prefs.value.scale, in: 0.75...1.35, step: 0.01) {
                        Text(localized("默认便签尺寸 \(Int((prefs.value.scale * 100).rounded()))%", "Default note size \(Int((prefs.value.scale * 100).rounded()))%"))
                    }
                    Slider(value: $prefs.value.noteGap, in: 8...72, step: 1) {
                        Text(localized("默认便签间距 \(Int(prefs.value.noteGap)) pt", "Default note gap \(Int(prefs.value.noteGap)) pt"))
                    }
                    Picker(localized("动画强度", "Animation Intensity"), selection: $prefs.value.motion) {
                        Text(localized("关闭", "Off")).tag(0.0); Text(localized("轻柔", "Subtle")).tag(0.58); Text(localized("标准", "Standard")).tag(1.0)
                    }
                    }
                    Toggle(localized("全屏时允许顶部悬停触发", "Allow reveal in full screen"), isOn: $prefs.value.fullscreen)
                }
                section("04", localized("应用行为", "App Behavior"), localized("主题、快捷键与登录启动", "Theme, keyboard shortcut, and launch at login")) {
                    Picker(localized("界面主题", "Theme"), selection: $prefs.value.theme) {
                        Text(localized("跟随系统", "System")).tag("system"); Text(localized("浅色", "Light")).tag("light"); Text(localized("深色", "Dark")).tag("dark")
                    }
                    HStack {
                        Text(localized("快速记录快捷键", "Quick Note Shortcut")).accessibilityAddTraits(.isHeader)
                        Text(prefs.value.shortcut?.label ?? localized("已关闭", "Disabled")).monospaced()
                        Spacer()
                        Button(localized("修改…", "Change…"), action: recordShortcut)
                            .buttonStyle(StudioButtonStyle(theme: theme, tone: .quiet))
                        if prefs.value.shortcut != nil {
                            Button(localized("关闭快捷键", "Disable Shortcut"), action: clearShortcut)
                                .buttonStyle(StudioButtonStyle(theme: theme, tone: .quiet))
                        }
                    }
                    VStack(spacing:7) {
                        shortcutRow(localized("新增便签","New Note"),"⌘N")
                        shortcutRow(localized("搜索当前列表","Search This List"),"⌘F")
                        shortcutRow(localized("查看晾衣绳","Show Clothesline"),"⇧⌘L")
                        shortcutRow(localized("撤销便签操作","Undo Note Action"),"⌥⌘Z")
                    }
                    if let error = prefs.shortcutError {
                        Text(error).font(.system(size: 12)).foregroundStyle(theme.secondary)
                    }
                    LoginToggle()
                }
                privacyInfo
                }
                if settingsCategory == 2 {
                section("05", localized("本地数据", "Local Data"), localized("备份是可读的 JSON 文件", "Backups are readable JSON files")) {
                    HStack {
                        Button(localized("导出便签…", "Export Notes…"), action: export)
                            .buttonStyle(StudioButtonStyle(theme: theme, tone: .outline))
                            .disabled(!store.isAvailable)
                        Button(localized("从备份恢复…", "Restore from Backup…"), action: importer)
                            .buttonStyle(StudioButtonStyle(theme: theme, tone: .outline))
                    }
                    Button(localized("在访达中查看数据","Show Data in Finder")) {
                        NSWorkspace.shared.open(store.directory)
                    }.buttonStyle(StudioButtonStyle(theme:theme,tone:.quiet,compact:true))
                    .disabled(!FileManager.default.fileExists(atPath:store.directory.path))
                    Text(localized("恢复前会保留现有数据。备份包含附件路径和网址，不含附件原件。", "Your existing data is kept before restoring. Backups include file paths and links. Keep the original files separately."))
                        .font(.system(size: 12))
                        .foregroundStyle(theme.secondary)
                }
            }
            }
            .toggleStyle(.switch).controlSize(.small)
            .animation(easing,value:settingsCategory)
            .padding(.horizontal, 26)
            .padding(.top, 20)
            .padding(.bottom, 44)
            .frame(maxWidth: 760)
            .frame(maxWidth: .infinity)
            .background(theme.surface.opacity(0.18))
        }
    }

}

struct NoteDeadlineStrip: View {
    let deadline: Date
    var compact=false
    @Environment(\.colorScheme) private var scheme
    @Environment(\.noteMotion) private var motion

    var body:some View {
        TimelineView(.periodic(from:Countdown.minuteStart(for:deadline),by:60)) { _ in
            let remaining=deadline.timeIntervalSinceNow
            let urgency=CountdownUrgency(seconds:remaining)
            let color=urgency.color(for:scheme) ?? Color.secondary
            HStack(spacing:compact ? 6 : 9) {
                Text(deadline.formatted(.dateTime.month().day().hour().minute().locale(Locale(identifier: InterfaceLanguage.current == .english ? "en_US" : "zh_CN"))))
                    .font(.system(size:compact ? 9.5 : 11,weight:.medium,design:.monospaced))
                Spacer(minLength:4)
                Text(Countdown.label(remaining))
                    .font(.system(size:compact ? 9.5 : 11,weight:.semibold,design:.monospaced))
                    .foregroundStyle(color)
            }.animation(motion == 0 ? nil : .easeInOut(duration:0.22),value:urgency)
        }
    }
}

private struct NoteInspector: View {
    let note: Note
    @ObservedObject var store: NoteStore
    @ObservedObject var prefs: PreferencesStore
    @ObservedObject var reminders: Reminders
    let theme: StudioTheme
    let now: Date
    let pane: ScrollViewProxy
    @State private var timeOpen = false
    @State private var filesOpen = false
    @State private var styleOpen = false
    @State private var tab = 2
    @Environment(\.noteMotion) var motion

    private var overdue: Bool { (note.dueAt ?? .distantFuture) < now }
    private var timeSummary: String {
        if note.returnAt != nil || note.dueAt != nil || (note.reminder ?? .distantPast) > now { return note.statusLine(at:now) }
        return localized("未设置","Not set")
    }
    private var rule: some View { Rectangle().fill(theme.line).frame(height:1).padding(.leading,48) }
    var body: some View {
        VStack(spacing:0) {
            FoldRow(theme:theme,icon:"calendar",title:localized("时间安排","Schedule"),summary:timeSummary,pane:pane,alert:overdue,open:$timeOpen) {
                Picker(localized("时间安排","Schedule"),selection:$tab) {
                    Text(localized("截止","Deadline")).tag(2)
                    Text(localized("提醒","Reminder")).tag(1)
                    Text(localized("稍后再挂","Hang Later")).tag(0)
                }.pickerStyle(.segmented).labelsHidden()
                if note.text.isEmpty {
                    Text(localized("先写下待办，再设置时间。","Write a note first to set a time."))
                        .font(.callout).foregroundStyle(theme.secondary)
                } else {
                Group {
                    switch tab {
                    case 0: RehangControls(note:note,store:store)
                    case 1: ReminderControls(id:note.id,store:store,reminders:reminders)
                    default:
                        DateControls(note:note,store:store,reminders:reminders)
                        AlertStatus(note:note,reminders:reminders)
                    }
                }.animation(motion > 0 ? .easeInOut(duration:0.18) : nil,value:tab)
                }
            }
            if !timeOpen && overdue {
                HStack(spacing:6) {
                    Button(localized("改到今天 23:59","Today 11:59 PM")) {
                        store.setDeadline(note.id,.tonight(.now),reschedule:true)
                        reminders.update(requestAccess:true)
                    }.buttonStyle(StudioButtonStyle(theme:theme,tone:.tinted,compact:true))
                        .help(localized("截止改至今天 23:59","Move to 11:59 PM today"))
                    Button(localized("重新安排","Reschedule")) { tab=2; timeOpen=true }
                        .buttonStyle(StudioButtonStyle(theme:theme,compact:true))
                    Spacer(minLength:0)
                }.padding(.horizontal,16).padding(.bottom,12)
            }
            if !timeOpen && !overdue && !AlertEvent.events(for:note).filter({$0.date > now}).isEmpty {
                HStack { AlertStatus(note:note,reminders:reminders); Spacer(minLength:0) }
                    .padding(.leading,48).padding(.trailing,12).padding(.bottom,12)
            }
            rule
            FoldRow(theme:theme,icon:"paperclip",title:localized("附件","Attachments"),
                    summary:note.links.isEmpty ? localized("拖入文件或链接","Drop a file or link") : localized("\(note.links.count) 个附件","\(note.links.count) linked"),pane:pane,open:$filesOpen) {
                AttachmentsView(note:note,store:store)
            }.modifier(AttachmentDrop(id:note.id,store:store))
            rule
            FoldRow(theme:theme,icon:"paintpalette",title:localized("便签外观","Appearance"),
                    summary:note.shade.title + " · " + note.paper.title,pane:pane,open:$styleOpen) {
                styles
            }
        }
        .panelSurface(theme)
        .onAppear {
            filesOpen = !note.links.isEmpty && note.subtaskCount == 0
            if note.returnAt != nil { tab = 0 }
            else if note.reminder != nil && note.dueAt == nil { tab = 1 }
        }
        .onChange(of:note.links.count) { old,new in if new > old { filesOpen=true } }
    }

    private var styles: some View {
        let id = note.id
        return VStack(alignment:.leading,spacing:12) {
            HStack(spacing:9) {
                ForEach(Shade.allCases) { color in
                    Button { store.update(id) { $0.shade=color } } label:{
                        Circle().fill(color.color).frame(width:26,height:26)
                            .overlay { Circle().strokeBorder(theme.line) }
                            .overlay {
                                if color == note.shade {
                                    Image(systemName:"checkmark").font(.system(size:11,weight:.semibold)).foregroundStyle(Color.paperInk)
                                }
                            }
                    }.buttonStyle(.plain).accessibilityLabel(color.title).help(color.title)
                        .accessibilityAddTraits(note.shade == color ? .isSelected : [])
                }
            }
            Picker(localized("纸张纹理","Texture"),selection:Binding(get:{note.paper},set:{ paper in store.update(id){$0.paper=paper} })) {
                ForEach(Paper.allCases) { paper in Text(paper.title).tag(paper) }
            }
            Toggle(localized("自定义这张便签的尺寸", "Customize Note Size"), isOn: Binding(get: { note.ropeScale != nil }, set: { enabled in
                store.update(id) { $0.ropeScale = enabled ? prefs.value.scale : nil }
            }))
            if let scale = note.ropeScale {
                Slider(value: Binding(get: { scale }, set: { value in store.update(id) { $0.ropeScale = value } }),
                       in: 0.75...1.35, step: 0.01) { Text(localized("单张尺寸 \(Int((scale * 100).rounded()))%", "Note size \(Int((scale * 100).rounded()))%")) }
            }
            Toggle(localized("自定义与下一张的间距", "Customize Gap to Next Note"), isOn: Binding(get: { note.gapAfter != nil }, set: { enabled in
                store.update(id) { $0.gapAfter = enabled ? prefs.value.noteGap : nil }
            }))
            if let gap = note.gapAfter {
                Slider(value: Binding(get: { gap }, set: { value in store.update(id) { $0.gapAfter = value } }),
                       in: 8...72, step: 1) { Text(localized("与下一张的间距 \(Int(gap)) pt", "Gap to next note: \(Int(gap)) pt")) }
            }
        }
    }
}

private struct ArchiveSteps: View {
    let items:[Subtask]
    let store:NoteStore
    var body: some View {
        VStack(alignment:.leading,spacing:8) {
            ForEach(items) { item in
                if !item.links.isEmpty {
                    Button { Attachment.follow(item.links,store:store) } label: {
                        HStack {
                            Label(item.text,systemImage:"arrow.up.right.square")
                            OpenIndicator(launches:store.launches,links:item.links)
                        }
                    }.buttonStyle(.link).help(Attachment.openLabel(item.links))
                } else { Label(item.text,systemImage:item.completed ? "checkmark.circle.fill":"circle") }
                if !item.children.isEmpty { AnyView(ArchiveSteps(items:item.children,store:store).padding(.leading,16)) }
            }
        }
    }
}

struct LoginToggle: View {
    @State private var status = SMAppService.mainApp.status
    @State private var error: String?

    var body: some View {
        Toggle(localized("登录时启动", "Launch at Login"), isOn: Binding(get: { status == .enabled || status == .requiresApproval }, set: { enabled in
            Task { @MainActor in
                do {
                    if enabled { try SMAppService.mainApp.register() }
                    else { try await SMAppService.mainApp.unregister() }
                    error = nil
                } catch { self.error = localized("无法更新登录项。\(error.localizedDescription)", "Could not update login items. \(error.localizedDescription)") }
                status = SMAppService.mainApp.status
            }
        }))
        if status == .requiresApproval {
            Button(localized("在系统设置中允许登录项…", "Allow Login Items in System Settings…")) { SMAppService.openSystemSettingsLoginItems() }
        }
        if let error { Text(error).foregroundStyle(.secondary) }
    }
}

private struct CordSettings: View {
    @Binding var style: CordStyle
    @Environment(\.colorScheme) private var scheme
    private var theme: StudioTheme { .resolve(scheme) }

    var body: some View {
        ZStack {
            theme.raised
            LinearGradient(colors: [theme.accent.opacity(0.055), .clear], startPoint: .topLeading, endPoint: .bottomTrailing)
            ClotheslineMark(theme:theme,cord:style)
                .frame(maxWidth:320).padding(.horizontal, 18)
        }
        .frame(height: 114)
        .clipShape(.rect(cornerRadius: 8))
        .overlay { RoundedRectangle(cornerRadius: 8).strokeBorder(theme.line, lineWidth: 1) }
        Picker(localized("材质", "Material"), selection: Binding(get: { style.material }, set: { selected in
            style.material = selected
            style.color = nil
            style.gradientEnd = nil
        })) {
            ForEach(CordMaterial.allCases) { material in Text(material.title).tag(material) }
        }
        if style.material == .white {
            ColorPicker(
                localized("绳子颜色", "Line Color"),
                selection: Binding(get: { style.primary }, set: { style.color = $0.packedRGB }),
                supportsOpacity: false
            )
        } else {
            HStack(spacing: 8) {
                RoundedRectangle(cornerRadius: 2)
                    .fill(style.primary)
                    .frame(width: 24, height: 8)
                Text(localized("\(style.material.title)使用材质专属色", "\(style.material.title) uses its own color"))
                    .font(.system(size: 12))
                    .foregroundStyle(theme.secondary)
            }
        }
        Slider(value: Binding(get: { style.verticalOffset }, set: { style.position = $0 }),
               in: CordStyle.positionRange, step: 1) {
            Text(localized("绳子高度", "Line Height"))
        } minimumValueLabel: {
            Text(localized("最上缘", "Top Edge"))
        } maximumValueLabel: {
            Text(localized("更低", "Lower"))
        }
        HStack {
            Text(positionLabel).monospacedDigit().foregroundStyle(theme.secondary)
            Spacer()
            Button(localized("恢复默认高度", "Reset Height")) { style.position = nil }
                .buttonStyle(StudioButtonStyle(theme: theme, tone: .quiet))
                .disabled(style.verticalOffset == CordStyle.defaultPosition)
        }
    }

    private var positionLabel: String {
        localized("向下 \(Int(style.verticalOffset)) / \(Int(CordStyle.positionRange.upperBound))", "Offset down: \(Int(style.verticalOffset)) / \(Int(CordStyle.positionRange.upperBound))")
    }
}
