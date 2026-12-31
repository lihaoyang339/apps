import AppKit
import SwiftUI

struct DetectedTime: View {
    let note: Note
    @Binding var apply: Bool
    @Environment(\.colorScheme) private var scheme
    @Environment(\.noteMotion) private var motion
    @State private var proposal: VoiceTaskDraft?
    private var theme: StudioTheme { .resolve(scheme) }

    var body: some View {
        VStack(spacing:0) {
            if let proposal {
                HStack(spacing:10) {
                    Image(systemName:apply ? "calendar.badge.clock" : "text.alignleft")
                        .foregroundStyle(theme.accent)
                    VStack(alignment:.leading,spacing:4) {
                        if !apply {
                            Text(localized("仅保留原文","Keep original text"))
                        } else {
                            if let due = proposal.dueAt { Text(localized("截止  \(due.noteTime)","Due  \(due.noteTime)")) }
                            if let alarm = proposal.reminder { Text(localized("提醒  \(alarm.noteTime)","Reminder  \(alarm.noteTime)")) }
                        }
                    }.font(.system(size:12.5,weight:.medium)).monospacedDigit()
                    Spacer(minLength:0)
                    Button(apply ? localized("保留原文","Text only") : localized("使用时间","Use time")) { apply.toggle() }
                        .buttonStyle(StudioButtonStyle(theme:theme,tone:.tinted,compact:true))
                }.foregroundStyle(theme.ink).padding(.leading,12).padding(.trailing,8).padding(.vertical,7)
                    .panelSurface(theme,radius:12)
                    .transition(motion == 0 ? .identity : .opacity.combined(with:.offset(y:-4)))
            }
        }
        .task(id:note.editingText) {
            if note.dueAt != nil || note.reminder != nil || note.editingText.isEmpty {
                proposal = nil
                return
            }
            do { try await Task.sleep(for:.milliseconds(145)) } catch { return }
            let draft = VoiceTaskParser.single(note.editingText)
            proposal = draft.dueAt == nil && draft.reminder == nil ? nil : draft
        }
        .animation(motion == 0 ? nil : .smooth(duration:0.16),value:proposal != nil)
    }
}

struct TimeChoice: View {
    let title: String
    let action: () -> Void
    @Environment(\.colorScheme) private var scheme
    init(_ title:String, action:@escaping () -> Void) {
        self.title=title
        self.action=action
    }
    var body: some View {
        Button(title,action:action)
            .buttonStyle(StudioButtonStyle(theme:.resolve(scheme),tone:.tinted,compact:true))
            .fixedSize()
    }
}

struct TimePresets: View {
    var deadline = false
    let apply: (Date) -> Void
    var body: some View {
        ViewThatFits(in:.horizontal) {
            HStack(spacing:6) { controls }
            VStack(alignment:.leading,spacing:6) { controls }
        }
    }
    @ViewBuilder private var controls: some View {
        if !deadline {
            TimeChoice(localized("10 分钟后","In 10 min")) { apply(.now.addingTimeInterval(600)) }
        }
        TimeChoice(localized("1 小时后","In 1 hour")) { apply(.now.addingTimeInterval(3600)) }
        if deadline {
            TimeChoice(localized("今天 23:59","Today 11:59 PM")) { apply(.tonight(.now)) }
        }
        TimeChoice(localized("明早 9 点","Tomorrow 9 AM")) {
            if let tomorrow = Calendar.current.date(byAdding:.day,value:1,to:Date()),
               let morning = Calendar.current.date(bySettingHour:9,minute:0,second:0,of:tomorrow) { apply(morning) }
        }
    }
}

struct AlertStatus: View {
    let note: Note
    @ObservedObject var reminders: Reminders
    var body: some View {
        TimelineView(.periodic(from: .now, by: 30)) { context in
            if let event = AlertEvent.events(for: note).first(where: { $0.date > context.date }) {
                VStack(alignment: .leading, spacing: 5) {
                    if let error = reminders.errors[note.id] {
                        Text(error)
                        Button(localized("重试", "Retry"), action: reminders.refresh)
                    } else if !reminders.allowed {
                        Text(reminders.authorizationError ?? localized("系统通知未开启，退出后不会提醒。", "Notifications are off. No alerts after quitting."))
                        Button(reminders.authorization == .denied ? localized("打开通知设置", "Open Notification Settings") : localized("允许通知", "Allow Notifications")) {
                            if reminders.authorization == .denied, let url = URL(string: "x-apple.systempreferences:com.apple.Notifications-Settings.extension") {
                                NSWorkspace.shared.open(url)
                            } else { reminders.update(requestAccess: true) }
                        }
                    } else if reminders.scheduled.contains(event.key) {
                        Label(localized("将在 \(event.date.noteTime) 提醒你", "Next alert at \(event.date.noteTime)"), systemImage: "bell.badge")
                    } else {
                        Text(localized("正在安排提醒…", "Scheduling reminder…"))
                    }
                }.font(.callout).foregroundStyle(.secondary)
            } else if let date = note.reminder, date <= context.date {
                Text(localized("提醒时间已过", "Reminder time passed")).foregroundStyle(.secondary)
            }
        }
    }
}

struct RehangControls: View {
    let note: Note
    @ObservedObject var store: NoteStore
    var onDone: () -> Void = {}
    @State private var date: Date = .now.addingTimeInterval(1800)
    var body: some View {
        VStack(alignment: .leading, spacing: 9) {
            if let when = note.returnAt {
                Text(localized("\(when.noteTime) 重新挂上", "Back at \(when.noteTime)"))
                Button(localized("现在挂回", "Bring back now")) { store.rehang(note.id); onDone() }
            } else {
                Text(localized("先收起，到点自动挂回。截止时间不变。", "Put away until the chosen time. The deadline stays the same."))
                    .font(.callout).foregroundStyle(.secondary)
            }
            ViewThatFits(in: .horizontal) {
                HStack { presets }
                VStack(alignment: .leading) { presets }
            }
            DatePicker(localized("开始时间", "Start"), selection: $date, displayedComponents: [.date, .hourAndMinute])
                .datePickerStyle(.field)
            if !note.canReturn(at: date) {
                Text(localized("请选择将来的时间。如有未到期的截止时间，需早于截止。", "Pick a future time before any upcoming deadline.")).font(.caption)
            }
            Button(localized("稍后再挂", "Hang Later")) { submit(date) }
                .disabled(!note.canReturn(at: date))
        }
    }
    @ViewBuilder private var presets: some View {
        preset(localized("10 分钟后", "10 min"), date: .now.addingTimeInterval(600))
        preset(localized("1 小时后", "1 hour"), date: .now.addingTimeInterval(3600))
        if let evening = Calendar.current.date(bySettingHour: 18, minute: 0, second: 0, of: .now), evening > Date() {
            preset(localized("今天 18:00", "Today 6 PM"), date: evening)
        } else if let tomorrow = Calendar.current.date(byAdding: .day, value: 1, to: .now),
                  let morning = Calendar.current.date(bySettingHour: 9, minute: 0, second: 0, of: tomorrow) {
            preset(localized("明早 9 点", "Tomorrow 9 AM"), date: morning)
        }
    }
    private func preset(_ title: String, date: Date) -> some View {
        TimeChoice(title) { submit(date) }.disabled(!note.canReturn(at: date))
    }
    private func submit(_ date: Date) {
        guard note.canReturn(at: date) else { return }
        store.putAway(note.id, until: date)
        onDone()
    }
}

struct DateControls: View {
    let note: Note
    @ObservedObject var store: NoteStore
    @ObservedObject var reminders: Reminders
    @State private var editing = false
    @State private var date = Date()
    var onDone: () -> Void = {}
    var body: some View {
        TimelineView(.periodic(from: .now, by: 30)) { context in
            VStack(alignment: .leading, spacing: 9) {
                if let due = note.dueAt {
                    NoteDeadlineStrip(deadline: due).foregroundStyle(.secondary)
                    if due < context.date {
                        ViewThatFits(in: .horizontal) {
                            HStack { overdueActions }
                            VStack(alignment: .leading) { overdueActions }
                        }
                    } else {
                        Button(localized("更改截止时间", "Change Deadline")) { start(due) }
                    }
                    Toggle(localized("截止时提醒", "Notify at deadline"), isOn: Binding(get: { note.hasDeadlineAlert }, set: { value in
                        store.update(note.id, immediate: true) { $0.deadlineAlert = value }
                        reminders.update(requestAccess: value)
                    }))
                    if note.hasDeadlineAlert {
                        Toggle(localized("额外提前 5、3、1 小时提醒", "Also notify 5, 3 and 1 hours early"), isOn: Binding(get: { note.advanceAlerts == true }, set: { value in
                            store.update(note.id, immediate: true) { $0.advanceAlerts = value }
                            reminders.update(requestAccess: value)
                        })).font(.callout)
                    }
                    Button(localized("清除截止时间", "Remove Deadline")) {
                        editing = false
                        store.setDeadline(note.id, nil)
                    }.font(.callout)
                } else if !editing {
                    TimePresets(deadline:true,apply:save)
                    Button(localized("自定义截止时间…", "Choose Date and Time…")) { start(.now.addingTimeInterval(3600)) }
                }
                if editing {
                    DatePicker(localized("新时间", "New time"), selection: $date, displayedComponents: [.date, .hourAndMinute])
                        .datePickerStyle(.field)
                    HStack {
                        Button(localized("保存", "Save")) { save(date) }.disabled(date <= context.date)
                        Button(localized("取消", "Cancel")) { editing = false }
                    }
                    if date <= context.date { Text(localized("请选择将来的时间", "Choose a future time")).font(.caption) }
                }
            }
        }
    }
    @ViewBuilder private var overdueActions: some View {
        TimeChoice(localized("改到今天 23:59", "Today 11:59 PM")) { save(.tonight(.now)) }
            .help(localized("将截止改为今天 23:59", "Move deadline to 11:59 PM today"))
        Button(localized("重新安排", "Reschedule")) { start(.now.addingTimeInterval(86400)) }
        Button(localized("移到最近删除", "Move to Trash"), role: .destructive) { store.perform(.delete, on: note.id); onDone() }
            .help(localized("移到最近删除，可撤销", "Move to Recently Deleted. You can undo."))
    }
    private func start(_ value: Date) { date = value; editing = true }
    private func save(_ value: Date) {
        guard value > Date() else { return }
        let overdue = (note.dueAt ?? .distantFuture) < .now
        store.setDeadline(note.id, value, reschedule: overdue)
        reminders.update(requestAccess: overdue || note.deadlineAlert != false)
        editing = false
    }
}

struct TimingPanel: View {
    let note: Note
    @ObservedObject var store: NoteStore
    @ObservedObject var reminders: Reminders
    var onDone: () -> Void
    @Binding var tab: Int
    @Environment(\.noteMotion) private var motion
    @Environment(\.colorScheme) private var scheme
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text(note.title).lineLimit(1).font(.headline)
                Spacer()
                Button(localized("完成", "Done"), action: onDone)
                    .buttonStyle(StudioButtonStyle(theme:.resolve(scheme),tone:.tinted,compact:true)).keyboardShortcut(.cancelAction)
            }
            Picker(localized("时间", "Timing"), selection: $tab) {
                Text(localized("稍后再挂", "Hang Later")).tag(0)
                Text(localized("提醒", "Reminder")).tag(1)
                Text(localized("截止", "Deadline")).tag(2)
            }.pickerStyle(.segmented).labelsHidden()
            Group {
            switch tab {
            case 0:
                RehangControls(note: note, store: store, onDone: onDone)
            case 1:
                ReminderControls(id: note.id, store: store, reminders: reminders)
            default:
                DateControls(note: note, store: store, reminders: reminders, onDone: onDone)
                AlertStatus(note: note, reminders: reminders)
            }
            }.animation(motion > 0 ? .smooth(duration:0.17) : nil,value:tab)
        }
    }
}
