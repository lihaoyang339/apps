import SwiftUI

struct DetailEntrance: ViewModifier {
    @Environment(\.noteMotion) private var motion
    @State private var ready=false

    func body(content:Content)->some View {
        content
            .opacity(ready || motion == 0 ? 1 : 0.6)
            .offset(y:ready ? 0 : -3*motion)
            .onAppear {
                withAnimation(motion == 0 ? nil : .easeOut(duration:0.13)) { ready=true }
            }
    }
}

private struct DetailPressStyle: ButtonStyle {
    let theme:StudioTheme
    @Environment(\.noteMotion) private var motion
    @State private var inside=false

    func makeBody(configuration:Configuration)->some View {
        let down=configuration.isPressed
        return configuration.label
            .contentShape(Rectangle())
            .background(theme.accent.opacity(down ? 0.17 : inside ? 0.085 : 0),in:.rect(cornerRadius:8))
            .onHover { inside=$0 }
            .animation(motion == 0 ? nil : .easeOut(duration:inside ? 0.08 : 0.12),value:inside)
            .animation(motion == 0 ? nil : .easeOut(duration:0.07),value:down)
    }
}

struct RopeDetails: View {
    let store:NoteStore
    let rope:RopeController
    let note:Note
    let theme:StudioTheme
    let fontSize:CGFloat
    @Binding var showAll:Bool
    @Environment(\.noteMotion) private var motion

    var body:some View {
        let links=note.links
        let steps=note.subtaskItems
        VStack(alignment:.leading,spacing:0) {
            if note.dueAt != nil || note.reminder != nil {
                RopeTiming(note:note,theme:theme,store:store,rope:rope)
                if !links.isEmpty || !steps.isEmpty { rule }
            }
            if !links.isEmpty {
                ForEach(Array(links.prefix(2)),id:\.self) { link in attachment(link,among:links) }
                if links.count>2 {
                    Button { showAll.toggle() } label: {
                        HStack(spacing:9) {
                            Image(systemName:"chevron.down").frame(width:16)
                                .rotationEffect(.degrees(showAll ? -180 : 0))
                            Text(showAll ? localized("收起附件","Show fewer") :
                                localized("另有 \(links.count-2) 个附件","Show \(links.count-2) more"))
                            Spacer(minLength:0)
                            if !showAll { OpenIndicator(launches:store.launches,links:Array(links.dropFirst(2))) }
                        }.font(.caption).padding(.horizontal,9).frame(minHeight:28)
                    }.foregroundStyle(theme.secondary).buttonStyle(DetailPressStyle(theme:theme))
                    if showAll {
                        VStack(spacing:0) {
                            ForEach(Array(links.dropFirst(2)),id:\.self) { link in attachment(link,among:links) }
                        }.transition(motion == 0 ? .identity : .opacity.combined(with:.offset(y:-3)))
                    }
                }
                if !steps.isEmpty { rule }
            }
            if !steps.isEmpty {
                HStack(spacing:7) {
                    Text(localized("子任务","Subtasks")).font(.system(size:11.5,weight:.medium))
                    Text("\(note.finishedSteps)/\(note.subtaskCount)")
                        .monospacedDigit().font(.system(size:11.5,weight:.medium))
                        .contentTransition(motion == 0 ? .identity : .numericText())
                        .animation(motion == 0 ? nil : .smooth(duration:0.17),value:note.finishedSteps)
                }
                .foregroundStyle(theme.secondary)
                .padding(.horizontal,9).padding(.top,4).padding(.bottom,3)
                .accessibilityElement(children:.combine)
                RopeSteps(store:store,note:note,items:steps,theme:theme,fontSize:fontSize,
                          horizontal:note.effectiveSubtaskLayout == .horizontal)
            }
        }
        .padding(6)
        .animation(motion == 0 ? nil : .smooth(duration:0.17),value:showAll)
        .foregroundStyle(theme.ink)
        .frame(maxWidth:.infinity,alignment:.leading)
        .contentShape(Rectangle())
    }

    private func attachment(_ link:URL,among links:[URL])->some View {
        Button { Attachment.open(link,store:store) } label: {
            HStack(spacing:9) {
                Image(systemName:link.isFileURL ? "doc.text" : "link")
                    .foregroundStyle(theme.accent).frame(width:16)
                Text(Attachment.title(link,among:links))
                    .font(.system(size:12.5,weight:.medium)).lineLimit(1).truncationMode(.middle)
                Spacer(minLength:0)
                OpenIndicator(launches:store.launches,links:[link],idle:"arrow.up.right")
            }
            .padding(.horizontal,9).frame(minHeight:34)
        }
        .buttonStyle(DetailPressStyle(theme:theme))
        .help(link.isFileURL ? link.path : link.absoluteString)
        .accessibilityLabel(Attachment.openLabel([link]))
    }

    private var rule:some View {
        Rectangle().fill(theme.line).frame(height:1).padding(.horizontal,9).padding(.vertical,4)
    }
}

private struct RopeTiming: View {
    let note:Note
    let theme:StudioTheme
    let store:NoteStore
    let rope:RopeController
    @Environment(\.noteMotion) private var motion

    var body:some View {
        let start=Countdown.minuteStart(for:note.dueAt ?? note.reminder ?? .now)
        TimelineView(.periodic(from:start,by:60)) { _ in
            let now=Date()
            VStack(alignment:.leading,spacing:1) {
                if let due=note.dueAt {
                    let seconds=due.timeIntervalSince(now)
                    let urgency=CountdownUrgency(seconds:seconds)
                    let color=urgency.color(for:theme.scheme)
                    Button { rope.openReminder(note.id,tab:2) } label: {
                        HStack(spacing:8) {
                            Text(Self.remaining(seconds))
                                .font(.system(size:13,weight:.semibold))
                                .foregroundStyle(color ?? theme.ink)
                                .contentTransition(motion == 0 ? .identity : .numericText(countsDown:true))
                                .monospacedDigit().lineLimit(1).minimumScaleFactor(0.9)
                                .layoutPriority(1)
                            Spacer(minLength:0)
                            Text(due.noteTime)
                                .font(.system(size:12,weight:.medium))
                                .monospacedDigit().lineLimit(1).minimumScaleFactor(0.85)
                                .foregroundStyle(theme.secondary)
                        }.padding(.horizontal,9).frame(minHeight:31)
                    }
                    .buttonStyle(DetailPressStyle(theme:theme))
                    .background((color ?? .clear).opacity(theme.scheme == .dark ? 0.11 : 0.065),in:.rect(cornerRadius:8))
                    .animation(motion == 0 ? nil : .easeInOut(duration:0.24),value:urgency)
                    .animation(motion == 0 ? nil : .easeOut(duration:0.16),value:Int(ceil(seconds/60)))
                    .help(localized("截止时间 \(due.noteTime) · 点击调整","Due \(due.noteTime) · Click to edit"))
                    .accessibilityLabel(localized("\(Self.remaining(seconds))，\(due.noteTime) 截止","\(Self.remaining(seconds)), due \(due.noteTime)"))
                    if urgency == .overdue {
                        HStack(spacing:6) {
                            Button(localized("今天 23:59","11:59 PM")) {
                                store.setDeadline(note.id,.tonight(.now),reschedule:true)
                                rope.requestAlerts()
                            }
                            .buttonStyle(StudioButtonStyle(theme:theme,tone:.tinted,compact:true))
                            Button(localized("重新安排","Reschedule")) { rope.openReminder(note.id,tab:2) }
                                .buttonStyle(StudioButtonStyle(theme:theme,tone:.outline,compact:true))
                            Spacer(minLength:0)
                            Button(role:.destructive) {
                                store.perform(.delete,on:note.id)
                                rope.clearDue()
                            } label: { Image(systemName:"trash") }
                            .buttonStyle(StudioButtonStyle(theme:theme,tone:.quiet,compact:true))
                            .accessibilityLabel(localized("移到最近删除","Move to Trash"))
                            .help(localized("移到最近删除","Move to Trash"))
                        }.padding(.horizontal,6).padding(.bottom,4)
                    }
                }
                if let reminder=note.reminder, reminder>now {
                    Button { rope.openReminder(note.id,tab:1) } label: {
                        HStack(spacing:8) {
                            Text(localized("提醒","Reminder"))
                            Spacer(minLength:0)
                            Text(reminder.noteTime).monospacedDigit()
                        }
                        .font(.system(size:12,weight:.medium))
                        .foregroundStyle(note.dueAt == nil ? theme.ink : theme.secondary)
                        .padding(.horizontal,9).frame(minHeight:28)
                    }.buttonStyle(DetailPressStyle(theme:theme))
                }
            }
        }
    }

    private static func remaining(_ seconds:TimeInterval) -> String {
        if seconds<0 { return Countdown.label(seconds) }
        if seconds==0 { return localized("已到期","Due now") }
        if seconds<60 { return localized("不足 1 分钟","Under 1 min left") }
        let total=max(1,Int(ceil(seconds/60)))
        let d=total/1440, h=total%1440/60, m=total%60
        var parts:[String]=[]
        if d>0 { parts.append(localized("\(d) 天","\(d)d")) }
        if h>0 { parts.append(localized("\(h) 小时","\(h)h")) }
        if m>0 { parts.append(localized("\(m) 分","\(m)m")) }
        let duration=parts.joined(separator:" ")
        return localized("剩 \(duration)","\(duration) left")
    }
}

private struct RopeSteps: View {
    let store:NoteStore
    let note:Note
    let items:[Subtask]
    let theme:StudioTheme
    let fontSize:CGFloat
    let horizontal:Bool
    var depth=0
    @Environment(\.noteMotion) private var motion

    var body:some View {
        let layout=horizontal ? AnyLayout(HStackLayout(alignment:.top,spacing:5)) :
            AnyLayout(VStackLayout(alignment:.leading,spacing:0))
        layout {
            ForEach(items) { item in
                row(item).frame(maxWidth:.infinity,alignment:.leading)
            }
        }
    }

    private func row(_ item:Subtask) -> AnyView {
        let checkTitle=item.completed ? localized("标记 \(item.text) 为未完成","Reopen \(item.text)") :
            localized("完成 \(item.text)","Complete \(item.text)")
        let icon=Image(systemName:item.completed ? "checkmark.circle.fill" : "circle")
            .font(.system(size:14,weight:.medium))
            .foregroundStyle(item.completed ? theme.accent : theme.secondary)
            .frame(width:34,height:31)
            .contentTransition(motion == 0 ? .identity : .symbolEffect(.replace))
        let title=Text(item.text).strikethrough(item.completed)
            .foregroundStyle(item.completed ? theme.secondary : theme.ink)
            .font(.system(size:fontSize,weight:.medium))
            .multilineTextAlignment(.leading).lineLimit(2)
            .frame(maxWidth:.infinity,alignment:.leading)
            .padding(.vertical,5)
        let toggle={ store.toggleSubtask(in:note.id,id:item.id) }
        return AnyView(VStack(alignment:.leading,spacing:0) {
            Group {
                if item.links.isEmpty {
                    Button(action:toggle) {
                        HStack(spacing:0) { icon; title }.padding(.trailing,9)
                    }.accessibilityLabel(checkTitle).help(item.text)
                } else {
                    HStack(spacing:0) {
                        Button(action:toggle) { icon }.accessibilityLabel(checkTitle).help(checkTitle)
                        Button { Attachment.follow(item.links,store:store) } label: {
                            HStack(spacing:6) {
                                title
                                OpenIndicator(launches:store.launches,links:item.links,idle:"arrow.up.right",compact:true)
                            }.padding(.trailing,9).frame(minHeight:31)
                        }
                        .accessibilityLabel(localized("打开 \(item.text) 的关联","Open links for \(item.text)"))
                        .help(Attachment.openLabel(item.links))
                    }
                }
            }
            .buttonStyle(DetailPressStyle(theme:theme))
            .modifier(AttachmentDrop(id:note.id,store:store,step:item.id))
            .animation(motion == 0 ? nil : .easeOut(duration:0.16),value:item.completed)
            if !item.children.isEmpty {
                RopeSteps(store:store,note:note,items:item.children,theme:theme,fontSize:fontSize,horizontal:false,depth:depth+1)
                    .padding(.leading,depth<4 ? 16 : 0)
                    .overlay(alignment:.leading) {
                        if depth<4 { Rectangle().fill(theme.line).frame(width:1).padding(.leading,16) }
                    }
            }
        })
    }
}
