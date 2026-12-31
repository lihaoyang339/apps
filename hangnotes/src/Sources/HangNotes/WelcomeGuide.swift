import SwiftUI

struct WelcomeGuide: View {
    @ObservedObject var prefs: PreferencesStore
    let theme: StudioTheme
    let onFinish: (Bool) -> Void
    @State private var hung = false
    @State private var completed = false
    @Environment(\.noteMotion) private var motion
    private var shortcut: String { !DesktopSession.isolated && prefs.shortcutError == nil ? prefs.value.shortcut?.label ?? "⌘N" : "⌘N" }
    private var firstVisit: Bool { !UserDefaults.standard.bool(forKey:"HasCompletedWelcome") }

    private var sampleAction: String {
        if completed { return localized("撤销完成","Undo Completion") }
        return hung ? localized("勾选完成","Mark Done") : localized("挂上示例便签","Hang Sample Note")
    }

    private func advanceSample() {
        if hung { completed.toggle() }
        else { hung=true }
    }

    var body: some View {
        GeometryReader { geo in
            let compact = geo.size.height < 540
            VStack(spacing:0) {
                HStack {
                    WorkspaceBrand(theme:theme)
                    Spacer()
                    Picker(localized("语言","Language"),selection:$prefs.language) {
                        Text("中文").tag(InterfaceLanguage.chinese)
                        Text("English").tag(InterfaceLanguage.english)
                    }.pickerStyle(.segmented).labelsHidden().frame(width:152)
                    Button { onFinish(false) } label: { Image(systemName:"xmark").frame(width:14) }
                        .buttonStyle(StudioButtonStyle(theme:theme,tone:.quiet)).keyboardShortcut(.cancelAction)
                        .accessibilityLabel(localized("关闭指南","Close Guide"))
                }.padding(.horizontal,22).frame(height:54)
                HStack(spacing:compact ? 26 : 42) {
                    demonstration.frame(maxWidth:370,maxHeight:430)
                    VStack(alignment:.leading,spacing:compact ? 16 : 24) {
                        Text(localized("把待办挂在屏幕顶部","Keep tasks in sight"))
                            .font(.system(size:compact ? 22 : 26,weight:.semibold)).tracking(-0.5)
                        tip("square.and.pencil",localized("随手记下","Write it down"),
                            localized("按 \(shortcut) 新建，输入「明晚 8 点交报告」，回车就能挂上。","Press \(shortcut), type “Report tomorrow 20:00” and press Return."))
                        tip("cursorarrow",localized("移到屏幕顶边","Reveal the line"),
                            localized("在最顶边稍停就能看到便签。拖动夹子排序，点铃铛设置提醒。","Pause at the top edge. Drag a clip to reorder or use the bell to set a reminder."))
                        tip("checkmark.circle",localized("做完就打勾","Check it off"),
                            localized("勾选后，便签会移到「已完成」。点错了，点「撤销」就能挂回来。","Find finished notes in Completed. Click Undo to put one back."))
                        if !compact {
                            Text(localized("关掉窗口后，从菜单栏的悬挂便签图标打开主窗口。","Use the hanging note in the menu bar to reopen the window."))
                                .font(.callout).foregroundStyle(theme.secondary).fixedSize(horizontal:false,vertical:true)
                        }
                    }.frame(maxWidth:380,alignment:.leading)
                }.padding(.horizontal,compact ? 24 : 38).padding(.vertical,compact ? 4 : 22)
                    .frame(maxWidth:.infinity,maxHeight:.infinity)
                HStack(spacing:12) {
                    Spacer()
                    Button(firstVisit ? localized("先看看","Explore First") : localized("返回便签","Back to Notes")) { onFinish(false) }
                        .buttonStyle(StudioButtonStyle(theme:theme,tone:.quiet))
                    Button { onFinish(true) } label: { Label(firstVisit ? localized("写第一张便签","Write Your First Note") : localized("写一张便签","Write a Note"),systemImage:"plus") }
                        .buttonStyle(StudioButtonStyle(theme:theme,tone:.primary)).keyboardShortcut(.defaultAction)
                }.padding(.horizontal,26).frame(height:compact ? 60 : 78)
            }
        }
        .foregroundStyle(theme.ink)
        .background(theme.background.ignoresSafeArea())
        .environment(\.colorScheme,theme.scheme)
        .tint(theme.accent)
        .environment(\.locale,Locale(identifier:prefs.language == .english ? "en" : "zh-Hans"))
    }

    private var demonstration: some View {
        VStack(spacing:12) {
            Spacer()
            ZStack(alignment:.top) {
                CordLine(style:prefs.value.cord,preview:true).frame(height:36)
                Button(action:advanceSample) {
                VStack(spacing:-7) {
                    RoundedRectangle(cornerRadius:2)
                        .fill(LinearGradient(colors:[theme.brass,theme.brassDeep],startPoint:.leading,endPoint:.trailing))
                        .frame(width:9,height:25).opacity(hung ? 1 : 0).shadow(color:.black.opacity(0.22),radius:2,y:1).zIndex(1)
                    VStack(alignment:.leading,spacing:12) {
                        HStack {
                            Image(systemName:"bell")
                            Spacer()
                            Image(systemName:completed ? "checkmark.circle.fill" : "checkmark")
                                .contentTransition(motion > 0 ? .symbolEffect(.replace) : .identity)
                        }.font(.system(size:13,weight:.medium))
                        Text(localized("交报告","Send report")).font(.system(size:16,weight:.medium)).strikethrough(completed)
                        Text(completed ? localized("已完成","Done") : localized("明天 20:00","Tomorrow 8 PM"))
                            .font(.callout).foregroundStyle(Color.paperInk.opacity(0.74))
                    }.foregroundStyle(Color.paperInk).padding(16).frame(width:177,alignment:.leading)
                    .background { PaperSurface(paper:.ruled,shade:.honey,seed:21) }
                    .shadow(color:.black.opacity(0.14),radius:5,y:4)
                }
                .padding(.top,8)
                .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(sampleAction)
                .accessibilityValue(completed ? localized("已完成","Done") : hung ? localized("已挂上","On the line") : localized("示例","Example"))
                .rotationEffect(.degrees(hung ? -3 * motion : 4 * motion),anchor:.top)
                .offset(y:hung ? 0 : 18)
                .opacity(hung ? 1 : 0.94)
                .animation(motion > 0 ? .spring(duration:0.28 + 0.23 * motion,bounce:0.22 * motion) : nil,value:hung)
                .animation(motion > 0 ? .easeOut(duration:0.18) : nil,value:completed)
            }.frame(height:169)
            Button(action:advanceSample) {
                Label(sampleAction,systemImage:completed ? "arrow.uturn.backward" : hung ? "checkmark" : "pin")
                    .contentTransition(.opacity)
            }.buttonStyle(StudioButtonStyle(theme:theme,tone:completed ? .tinted : .outline))
                .animation(motion > 0 ? .smooth(duration:0.17) : nil,value:sampleAction)
            Text(hung ? (completed ? localized("已完成，点撤销可以挂回","Done. Undo to put it back.") : localized("点便签上的勾试试","Try the checkmark on the note")) : localized("示例不会保存","This sample won’t be saved"))
                .foregroundStyle(theme.secondary).font(.caption)
                .animation(motion > 0 ? .easeOut(duration:0.15) : nil,value:sampleAction)
            Spacer()
        }.background(theme.sidebar,in:.rect(cornerRadius:20))
    }

    private func tip(_ icon:String,_ title:String,_ body:String) -> some View {
        HStack(alignment:.top,spacing:12) {
            Image(systemName:icon).font(.system(size:16,weight:.medium))
                .frame(width:32,height:32).foregroundStyle(theme.accent)
                .background(theme.accentSoft,in:.rect(cornerRadius:9)).accessibilityHidden(true)
            VStack(alignment:.leading,spacing:5) {
                Text(title).font(.system(size:14,weight:.semibold))
                Text(body).font(.system(size:13)).lineSpacing(2)
                    .foregroundStyle(theme.secondary).fixedSize(horizontal:false,vertical:true)
            }
        }
    }
}
