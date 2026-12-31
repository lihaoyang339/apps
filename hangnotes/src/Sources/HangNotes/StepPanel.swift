import Combine
import SwiftUI

struct StepPanel: View {
    let note:Note
    @ObservedObject var store:NoteStore
    @ObservedObject var book:StepDrafts
    let theme:StudioTheme
    let pane:ScrollViewProxy
    let commands:PassthroughSubject<WorkspaceState.Command,Never>
    @Environment(\.noteMotion) private var motion
    @State private var expanded:Bool?
    @State private var folded=Set<UUID>()
    @State private var editing:UUID?
    @State private var hovered:UUID?
    @State private var focusRequest=0
    @FocusState private var entryFocused:Bool

    private var draft:StepDraft? { book.pending[note.id] }
    private var open:Bool { expanded ?? (!note.subtaskItems.isEmpty || draft != nil) }
    private var done:Bool { note.subtaskCount > 0 && note.finishedSteps == note.subtaskCount }
    private var ease:Animation? { motion == 0 ? nil : .smooth(duration:0.12+motion*0.09) }
    private var reveal:AnyTransition {
        motion == 0 ? .identity : .opacity.combined(with:.offset(y:-4*motion))
    }

    var body:some View {
        VStack(spacing:0) {
            header
            if open {
                VStack(alignment:.leading,spacing:4) {
                    if note.subtaskCount>0 {
                        progress
                        rows(note.subtaskItems,depth:0)
                    }
                    if let draft, draft.parent == nil { entry(draft) }
                    if note.subtaskCount>0 {
                        footer
                    }
                }
                .frame(maxWidth:.infinity,alignment:.leading)
                .padding(.horizontal,14).padding(.bottom,12)
                .transition(reveal)
            }
        }
        .panelSurface(theme)
        .id("step-panel")
        .animation(ease,value:open)
        .animation(ease,value:note.subtaskCount)
        .animation(ease,value:folded)
        .animation(ease,value:draft != nil)
        .onReceive(commands) { request in
            if case .addStep = request { begin(nil) }
        }
        .onChange(of:note.subtaskCount) { old,value in
            if value>old { expanded=true }
            if let parent=draft?.parent, Subtask.find(parent,in:note.subtaskItems)==nil {
                if let draft, !draft.lines.isEmpty { book.set(StepDraft(text:draft.text),for:note.id) }
                else { book.set(nil,for:note.id) }
            }
            if value==0 && draft==nil { expanded=false }
        }
    }

    private var header:some View {
        HStack(spacing:6) {
            Button {
                if open {
                    entryFocused=false
                    if draft?.lines.isEmpty == true { book.set(nil,for:note.id) }
                    expanded=false
                } else if note.subtaskCount == 0 || draft != nil {
                    begin(draft?.parent)
                } else { expanded=true }
            } label: {
                HStack(spacing:10) {
                    Image(systemName:done ? "checkmark.circle.fill" : "checklist")
                        .font(.system(size:15,weight:.medium)).foregroundStyle(theme.accent).frame(width:20)
                        .contentTransition(motion == 0 ? .identity : .symbolEffect(.replace))
                    Text(localized("子任务","Subtasks")).font(.system(size:14,weight:.semibold)).fixedSize()
                    if note.subtaskCount>0 {
                        Text("\(note.finishedSteps)/\(note.subtaskCount)")
                            .monospacedDigit().font(.system(size:12,weight:.medium))
                            .foregroundStyle(done ? theme.accent : theme.secondary)
                            .contentTransition(motion == 0 ? .identity : .numericText())
                    }
                    if !open && draft?.lines.isEmpty == false {
                        Text(localized("待添加","Pending")).font(.caption).foregroundStyle(theme.accent)
                    }
                    Spacer(minLength:0)
                    if note.subtaskCount>0 || open {
                        Image(systemName:"chevron.right").font(.system(size:10,weight:.semibold))
                            .foregroundStyle(theme.secondary).rotationEffect(.degrees(open ? 90:0))
                    }
                }.padding(.horizontal,10).frame(height:36)
            }
            .buttonStyle(ListPressStyle(theme:theme))
            .accessibilityLabel(localized("子任务","Subtasks"))
            .accessibilityValue(localized("\(note.finishedSteps)/\(note.subtaskCount)，","\(note.finishedSteps)/\(note.subtaskCount), ") +
                (open ? localized("已展开","Expanded") : localized("已折叠","Collapsed")))
            if !open || draft == nil || draft?.parent != nil {
                Button { begin(nil) } label: {
                    Label(!open && draft?.lines.isEmpty == false ? localized("继续填写","Resume") : localized("添加子任务","Add Subtask"),systemImage:"plus")
                }.buttonStyle(StudioButtonStyle(theme:theme,tone:.tinted,compact:true))
                    .disabled(note.remainingSteps(under:nil)==0 && draft?.lines.isEmpty != false)
                    .help(localized("添加子任务  ⇧⌘K","Add Subtask  ⇧⌘K"))
                    .padding(.trailing,7)
            }
        }
        .padding(.horizontal,6).frame(height:48)
    }

    private var progress:some View {
        GeometryReader { geo in
            Capsule().fill(theme.line).overlay(alignment:.leading) {
                Capsule().fill(theme.accent)
                    .frame(width:geo.size.width*CGFloat(note.finishedSteps)/CGFloat(max(1,note.subtaskCount)))
            }
        }
        .frame(height:3).padding(.bottom,6).padding(.horizontal,3)
        .animation(motion==0 ? nil : .easeOut(duration:0.23),value:note.finishedSteps)
        .accessibilityHidden(true)
    }

    private var footer:some View {
        HStack {
            if note.remainingSteps(under:nil)==0 {
                Text(localized("此层已满，点行末 + 继续拆分","Level full. Use + on a step."))
                    .font(.caption).foregroundStyle(theme.secondary)
            }
            Spacer(minLength:3)
            Menu {
                Picker(localized("绳上排列","Layout on Line"),selection:Binding(
                    get:{note.effectiveSubtaskLayout},set:{store.setSubtaskLayout($0,for:note.id)}
                )) {
                    ForEach(SubtaskLayout.allCases) { Text($0.title).tag($0) }
                }.pickerStyle(.inline)
            } label: {
                Label(localized("绳上排列","Layout on Line"),systemImage:note.effectiveSubtaskLayout == .vertical ? "list.number":"arrow.left.and.right")
                    .font(.caption).foregroundStyle(theme.secondary)
            }
            .menuStyle(.borderlessButton).fixedSize()
            .help(note.effectiveSubtaskLayout.title)
        }.padding(.top,3)
    }

    private func rows(_ items:[Subtask],depth:Int) -> AnyView {
        AnyView(ForEach(items) { item in
            let nested = !item.children.isEmpty
            let collapsed = folded.contains(item.id)
            let adding = draft?.parent == item.id
            VStack(alignment:.leading,spacing:3) {
                HStack(spacing:3) {
                    Button {
                        withAnimation(ease) { store.toggleSubtask(in:note.id,id:item.id) }
                    } label: {
                        Image(systemName:item.completed ? "checkmark.circle.fill":"circle")
                            .font(.system(size:16)).frame(width:28,height:30)
                            .foregroundStyle(item.completed ? theme.accent:theme.secondary)
                            .contentTransition(motion == 0 ? .identity : .symbolEffect(.replace))
                            .contentShape(Rectangle())
                    }.buttonStyle(.plain)
                        .accessibilityLabel(item.completed ? localized("标记 \(item.text) 为未完成","Reopen \(item.text)") :
                            localized("完成 \(item.text)","Complete \(item.text)"))
                    StepName(item:item,store:store,theme:theme,editing:$editing,hovered:hovered==item.id) { value in
                        store.renameSubtask(in:note.id,id:item.id,text:value)
                    }
                    if nested {
                        Button {
                            if collapsed { folded.remove(item.id) }
                            else { folded.insert(item.id) }
                        } label: {
                            HStack(spacing:4) {
                                Text("\(item.children.count)").monospacedDigit()
                                Image(systemName:"chevron.right").font(.system(size:9,weight:.medium))
                                    .rotationEffect(.degrees(collapsed ? 0 : 90))
                            }.font(.caption).frame(minWidth:30,minHeight:28).contentShape(Rectangle())
                        }.buttonStyle(.plain).foregroundStyle(theme.secondary)
                            .accessibilityLabel(collapsed ? localized("展开 \(item.text)","Expand \(item.text)") : localized("收起 \(item.text)","Collapse \(item.text)"))
                    }
                    LinkButton(note:note,store:store,theme:theme,step:item.id)
                    if item.children.count < Subtask.capacity {
                        Button { begin(item.id) } label: {
                            Image(systemName:"plus").font(.system(size:12,weight:.medium)).frame(width:12)
                        }.buttonStyle(StudioButtonStyle(theme:theme,tone:adding ? .tinted : .quiet,compact:true))
                            .accessibilityLabel(localized("为 \(item.text) 添加子任务","Add a subtask to \(item.text)"))
                            .help(localized("添加下一级子任务","Add a nested subtask"))
                    }
                    Menu { actions(item,in:items) } label: {
                        Image(systemName:"ellipsis").font(.system(size:14,weight:.medium))
                            .frame(width:26,height:28).foregroundStyle(theme.secondary).contentShape(Rectangle())
                    }.menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize()
                        .accessibilityLabel(localized("\(item.text) 的更多操作","More actions for \(item.text)"))
                        .help(localized("编辑、排序或删除","Edit, reorder or delete"))
                }
                .frame(minHeight:32).padding(.horizontal,3)
                .background(theme.ink.opacity(hovered == item.id ? 0.045 : 0),in:.rect(cornerRadius:8))
                .onHover { inside in
                    if inside { hovered=item.id }
                    else if hovered==item.id { hovered=nil }
                }
                .animation(motion == 0 ? nil : .easeOut(duration:0.12),value:hovered == item.id)
                .contextMenu { actions(item,in:items) }
                .modifier(AttachmentDrop(id:note.id,store:store,step:item.id))
                if !collapsed && (nested || adding) {
                    VStack(alignment:.leading,spacing:3) {
                        if nested { rows(item.children,depth:depth+1) }
                        if adding, let draft { entry(draft) }
                    }
                    .padding(.leading,depth<5 ? 22 : 4)
                    .overlay(alignment:.leading) {
                        Rectangle().fill(theme.line).frame(width:1).padding(.leading,depth<5 ? 16:1)
                    }
                    .transition(reveal)
                }
            }
            .transition(reveal)
        })
    }

    @ViewBuilder private func actions(_ item:Subtask,in items:[Subtask]) -> some View {
        Button(localized("编辑子任务","Edit Subtask")) { editing=item.id }
        Button(localized("上移","Move Up")) { move(item,by:-1) }.disabled(items.first?.id==item.id)
        Button(localized("下移","Move Down")) { move(item,by:1) }.disabled(items.last?.id==item.id)
        Divider()
        Button(item.children.isEmpty ? localized("删除子任务","Delete Subtask") :
            localized("删除这一步及下方 \(item.totalCount-1) 项","Delete step and \(item.totalCount-1) nested steps"),role:.destructive) {
            if editing == item.id { editing=nil }
            store.deleteSubtask(from:note.id,id:item.id)
        }
    }

    private func move(_ item:Subtask,by delta:Int) {
        withAnimation(ease) { store.moveStep(in:note.id,id:item.id,by:delta) }
    }

    private func begin(_ parent:UUID?) {
        var target=parent
        if let draft, !draft.lines.isEmpty { target=draft.parent }
        guard let current=store.note(note.id) else { return }
        if current.remainingSteps(under:target)==0 && draft == nil {
            store.show(localized("每层最多 5 项，点步骤旁的 + 继续拆分","Use + beside a step to add a nested item."),seconds:3)
            return
        }
        if target != nil { folded.removeAll() }
        expanded=true
        if draft==nil || draft?.parent != target { book.set(StepDraft(parent:target),for:note.id) }
        focusRequest+=1
    }

    private func entry(_ value:StepDraft) -> some View {
        let lines=value.lines
        let available=note.remainingSteps(under:value.parent)
        let over=lines.count>available
        let prompt = value.parent == nil ? localized("新的子任务","New subtask") : localized("添加下一级步骤","New nested step")
        return VStack(alignment:.leading,spacing:5) {
            HStack(spacing:7) {
                TextField(prompt,text:Binding(get:{draft?.text ?? ""},set:{ text in
                    // A field editor can deliver a last update after Escape or a change of parent.
                    guard let active=book.pending[note.id], active.parent == value.parent else { return }
                    book.set(StepDraft(parent:value.parent,text:text),for:note.id)
                }))
                .textFieldStyle(.plain).font(.system(size:13)).focused($entryFocused)
                .padding(.horizontal,10).frame(minHeight:32)
                .background(theme.raised,in:.rect(cornerRadius:8))
                .overlay { RoundedRectangle(cornerRadius:8).strokeBorder(over ? theme.caution : entryFocused ? theme.accent:theme.line,lineWidth:1) }
                .onKeyPress(.escape) {
                    guard (NSApp.keyWindow?.firstResponder as? NSTextView)?.hasMarkedText() != true else { return .ignored }
                    stop()
                    return .handled
                }
                .onExitCommand { stop() }
                .onSubmit { submit(again:true) }
                Button(lines.count>1 ? localized("添加 \(lines.count) 项","Add \(lines.count)") : localized("添加","Add")) {
                    submit(again:false)
                }.buttonStyle(StudioButtonStyle(theme:theme,tone:.primary,compact:true)).disabled(lines.isEmpty || over)
                Button(lines.isEmpty ? localized("完成","Done") : localized("取消","Cancel")) { stop() }
                    .buttonStyle(StudioButtonStyle(theme:theme,tone:.quiet,compact:true))
            }
            Text(over ? localized("这一层还可添加 \(available) 项，请分批添加。","Room for \(available) more at this level. Split the list.") :
                 lines.count>1 ? localized("将按行添加 \(lines.count) 项","Add \(lines.count) lines as separate steps") :
                 localized("↩ 连续添加   ·   可粘贴多行清单","↩ Add another   ·   Paste a list, one step per line"))
                .font(.caption).foregroundStyle(over ? theme.caution:theme.secondary)
                .padding(.leading,2)
        }
        .padding(.vertical,4)
        .id("step-entry")
        .task(id:focusRequest) {
            await Task.yield()
            guard !Task.isCancelled, open, draft != nil, focusRequest>0 else { return }
            entryFocused=true
            withAnimation(ease) { pane.scrollTo("step-entry") }
        }
        .transition(reveal)
    }

    private func submit(again:Bool) {
        guard let draft else { return }
        if draft.lines.isEmpty { stop(); return }
        guard book.submit(note.id,to:store) else { return }
        if again, let current=store.note(note.id), current.remainingSteps(under:draft.parent)>0 {
            book.set(StepDraft(parent:draft.parent),for:note.id)
            focusRequest+=1
        } else { stop() }
    }

    private func stop() {
        entryFocused=false
        book.set(nil,for:note.id)
        if store.note(note.id)?.subtaskCount==0 { expanded=false }
    }
}

private struct StepName: View {
    let item:Subtask
    let store:NoteStore
    let theme:StudioTheme
    @Binding var editing:UUID?
    let hovered:Bool
    let save:(String)->Void
    @State private var text=""
    @FocusState private var focused:Bool

    var body:some View {
        if editing==item.id {
            TextField(localized("编辑子任务","Edit Subtask"),text:$text)
                .textFieldStyle(.roundedBorder).focused($focused)
                .task {
                    text=item.text
                    await Task.yield()
                    if !Task.isCancelled { focused=true }
                }
                .onSubmit { commit() }
                .onExitCommand { text=item.text; editing=nil }
                .onChange(of:focused) { was,now in if was && !now { commit() } }
                .onDisappear { commit() }
        } else {
            HStack(spacing:2) {
            Button {
                if item.links.isEmpty { editing=item.id }
                else { Attachment.follow(item.links,store:store) }
            } label: {
                HStack(spacing:6) {
                    Text(item.text).strikethrough(item.completed)
                        .font(.system(size:13,weight:item.completed ? .regular : .medium))
                        .foregroundStyle(item.completed ? theme.secondary : theme.ink)
                        .multilineTextAlignment(.leading).lineLimit(3)
                    if item.links.isEmpty {
                        Image(systemName:"pencil").font(.caption).foregroundStyle(theme.secondary)
                            .opacity(hovered ? 1 : 0).accessibilityHidden(true)
                    } else {
                        OpenIndicator(launches:store.launches,links:item.links,idle:"arrow.up.right")
                    }
                    Spacer(minLength:0)
                }.frame(minHeight:28).contentShape(Rectangle())
            }.buttonStyle(.plain)
                .help(item.links.isEmpty ? item.text : Attachment.openLabel(item.links))
                .accessibilityLabel(item.links.isEmpty ? localized("编辑 \(item.text)","Edit \(item.text)") :
                    localized("打开 \(item.text) 的关联","Open link for \(item.text)"))
                if !item.links.isEmpty {
                    Button { editing=item.id } label: { Image(systemName:"pencil") }
                        .buttonStyle(StudioButtonStyle(theme:theme,tone:.quiet,compact:true))
                        .accessibilityLabel(localized("编辑 \(item.text)","Edit \(item.text)"))
                        .help(localized("编辑子任务","Edit Subtask"))
                }
            }
        }
    }

    private func commit() {
        let value=text.trimmingCharacters(in:.whitespacesAndNewlines)
        text=""
        if !value.isEmpty && value != item.text { save(value) }
        if editing==item.id { editing=nil }
    }
}
