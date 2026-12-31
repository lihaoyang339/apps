import AppKit
import SwiftUI
import Combine
import UniformTypeIdentifiers

@main
struct HangNotesApp {
    @MainActor static func main() {
        guard !DesktopSession.activateExistingCopy() else { return }
        let application = NSApplication.shared
        let delegate = AppDelegate()
        application.delegate = delegate
        application.run()
        withExtendedLifetime(delegate) {}
    }
}

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, NSMenuDelegate {
    private let prefs = PreferencesStore()
    private let store = NoteStore()
    private let workspace = WorkspaceState()
    private lazy var reminders = Reminders(store: store)
    private var rope: RopeController!
    private var status: NSStatusItem!
    private var window: NSWindow?
    private var hotKey: HotKey?
    private var recorder: Any?
    private var recorderPanel: NSPanel?
    private var wakeObserver: NSObjectProtocol?
    private var quitting = false
    private var guardTimer: Timer?
    private var preferenceChanges: AnyCancellable?
    private var concealed = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        rope = RopeController(store: store, prefs: prefs, reminders: reminders)
        preferenceChanges = prefs.$value.dropFirst().receive(on: RunLoop.main).sink { [weak self] _ in self?.applyPrivacy() }
        updatePresentationState()
        let timer = Timer(timeInterval: 2, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.updatePresentationState() }
        }
        timer.tolerance = 0.3
        guardTimer = timer
        RunLoop.main.add(timer, forMode: .common)
        store.didSave = { [weak self] in self?.reminders.refresh(); self?.updateStatus() }
        reminders.open = { [weak self] id in self?.openFromReminder(id) }
        reminders.due = { [weak self] note in self?.rope.announce(note) }
        reminders.refresh()
        wakeObserver = NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didWakeNotification,
                                                                            object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.updatePresentationState(); self?.reminders.refresh() }
        }
        installMenus()
        applyPrivacy()
        prefs.languageDidChange = { [weak self] in self?.installMainMenu(); self?.reminders.refresh(); self?.updateStatus() }
        if !DesktopSession.isolated { setShortcut(prefs.value.shortcut) }
        showWindow()
    }

    func applicationDidBecomeActive(_ notification: Notification) { reminders.refresh() }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        showWindow()
        return false
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard !quitting else { return .terminateLater }
        finishInputs()
        if !store.flush(), store.isAvailable {
            showWindow()
            let alert = LineMark.alert()
            alert.messageText = localized("便签仍未保存", "Unsaved Notes")
            alert.informativeText = localized("请重试写入，或先导出便签备份。", "Try saving again or export a backup.")
            alert.addButton(withTitle: localized("返回", "Back"))
            if let window,window.isVisible { alert.beginSheetModal(for:window) }
            else { alert.runModal() }
            return .terminateCancel
        }
        quitting = true
        Task {
            await reminders.drain()
            NSApp.reply(toApplicationShouldTerminate: true)
        }
        return .terminateLater
    }

    func applicationWillTerminate(_ notification: Notification) {
        guardTimer?.invalidate()
        rope.stop()
        if let wakeObserver { NSWorkspace.shared.notificationCenter.removeObserver(wakeObserver) }
        if let status { NSStatusBar.system.removeStatusItem(status) }
        hotKey = nil
    }

    private func finishInputs() {
        if let editor = window?.firstResponder as? NativeEditor.TextView, let id = workspace.selected {
            if editor.hasMarkedText() { editor.unmarkText() }
            store.edit(id, text: editor.string)
            window?.makeFirstResponder(nil)
        }
        rope?.finishEditing()
        workspace.keepDraft(store)
    }

    func windowWillClose(_ notification: Notification) {
        guard let closed = notification.object as? NSWindow, closed === window else { return }
        finishInputs()
        store.flush()
        closed.saveFrame(usingName: "HangNotesWorkspace")
        DispatchQueue.main.async { [weak self, weak closed] in
            if closed?.isVisible != true { NSApp.setActivationPolicy(.accessory) }
            if self?.store.error != nil { self?.status.button?.toolTip = localized("HangNotes · 有内容等待保存", "HangNotes · Unsaved Changes") }
        }
    }

    private func makeWindow() -> NSWindow {
        let window = NotesWindow(contentRect: CGRect(x: 0, y: 0, width: 950, height: 680),
                              styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
                              backing: .buffered, defer: false)
        window.store=store
        window.workspace=workspace
        window.title = "HangNotes"
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.minSize = NSSize(width: 760, height: 490)
        window.isReleasedWhenClosed = false
        window.delegate = self
        window.contentView = NSHostingView(rootView: WorkspaceView(
            store: store, prefs: prefs, reminders: reminders, state: workspace,
            showRope: { [weak self] in self?.rope.showManually() },
            previewRope: { [weak self] in self?.rope.preview() },
            recordShortcut: { [weak self] in self?.startRecording() },
            clearShortcut: { [weak self] in self?.setShortcut(nil) },
            export: { [weak self] in self?.exportData() },
            importer: { [weak self] in self?.importData() }))
        window.center()
        window.setFrameAutosaveName("HangNotesWorkspace")
        if !window.setFrameUsingName("HangNotesWorkspace") {
            window.setFrameUsingName("PegNotesWorkspace")
        }
        return window
    }

    private func updatePresentationState() {
        if let until = prefs.value.pausedUntil, until <= Date() { prefs.value.pausedUntil = nil }
        let sharing = prefs.value.automaticPrivacy && PresentationPrivacy.detected()
        if sharing != prefs.sharing { prefs.sharing = sharing }
        if prefs.privacy != concealed { applyPrivacy() }
    }

    private func applyPrivacy() {
        let hide = prefs.privacy
        reminders.privateMode = hide
        if hide && !concealed {
            window?.makeFirstResponder(nil)
            workspace.keepDraft(store)
            store.flush()
            rope.conceal()
            window?.orderOut(nil)
        }
        concealed = hide
        updateStatus()
    }

    private func updateStatus() {
        guard let button = status?.button else { return }
        let message: String
        if prefs.privacy { message = localized("隐私模式，便签已隐藏", "Privacy Mode · Notes hidden") }
        else if store.error != nil { message = localized("便签保存异常", "Check your notes") }
        else if prefs.value.muted { message = localized("已暂停自动展开", "Automatic reveal paused") }
        else { message = localized("新建或查看便签", "Create or view notes") }
        button.toolTip = "HangNotes · " + message
        button.setAccessibilityLabel("HangNotes · " + message)
    }

    @objc private func showWindow() {
        if prefs.privacy { return }
        NSApp.setActivationPolicy(.regular)
        if window == nil { window = makeWindow() }
        if window?.isMiniaturized == true { window?.deminiaturize(nil) }
        window?.makeKeyAndOrderFront(nil)
        NSApp.activate()
        reminders.refresh()
    }

    @objc private func showSettings() {
        workspace.settings = true
        showWindow()
    }

    @objc private func quickNote() {
        guard !prefs.privacy else { return }
        if !UserDefaults.standard.bool(forKey: "HasCompletedWelcome") {
            sendCommand(.create)
            return
        }
        rope.newNote()
    }
    @objc private func showLine() { rope.showManually() }
    @objc private func togglePause() {
        if prefs.value.muted { prefs.resume() } else { prefs.value.paused = true }
    }
    @objc private func bringBack(_ item: NSMenuItem) {
        guard !prefs.privacy, let id = item.representedObject as? UUID else { return }
        store.rehang(id)
        rope.showManually()
    }
    @objc private func pauseBriefly() { prefs.pauseBriefly() }
    @objc private func togglePrivacy() {
        prefs.value.manualPrivacy.toggle()
        applyPrivacy()
        if !prefs.privacy { showWindow() }
    }
    @objc private func toggleAutoPrivacy() {
        prefs.value.automaticPrivacy.toggle()
        updatePresentationState()
        if !prefs.privacy { showWindow() }
    }
    private func sendCommand(_ request: WorkspaceState.Command) {
        guard !prefs.privacy, window?.attachedSheet == nil, recorderPanel?.isVisible != true else { return }
        if window?.isVisible != true { showWindow() }
        workspace.commands.send(request)
    }
    @objc private func createInWindow() { sendCommand(.create) }
    @objc private func editBody() { sendCommand(.editBody) }
    @objc private func addStep() { sendCommand(.addStep) }
    @objc private func findInWindow() { sendCommand(.find) }
    @objc private func revealFromWindow() { sendCommand(.reveal) }
    @objc private func undoFromMenu() { if store.canUndo && !prefs.privacy { store.undo() } }
    @objc private func undoNoteAction() { if store.canUndo { sendCommand(.undoAction) } }
    @objc private func closeWindow() { window?.performClose(nil) }
    @objc private func quitApplication() { NSApp.terminate(nil) }

    private func installMenus() {
        if DesktopSession.isolated { installMainMenu(); return }
        status = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        if let button = status.button {
            button.image = LineMark.template
            button.toolTip = "HangNotes"
            button.setAccessibilityLabel("HangNotes")
        }
        let menu = NSMenu()
        menu.delegate = self
        status.menu = menu
        menuNeedsUpdate(menu)
        installMainMenu()
    }

    private func installMainMenu() {
        let bar = NSMenu()
        for (title, entries) in [
            ("HangNotes", [(localized("设置…", "Settings…"), #selector(showSettings), ","), (localized("退出 HangNotes", "Quit HangNotes"), #selector(quitApplication), "q")]),
            (localized("文件", "File"), [(localized("新增便签","New Note"),#selector(createInWindow),"n"),(localized("关闭主窗口", "Close Window"), #selector(closeWindow), "w")])
        ] {
            let item = NSMenuItem()
            let submenu = NSMenu(title: title)
            for (label, action, key) in entries { submenu.addItem(command(label, action, key: key)) }
            item.submenu = submenu
            bar.addItem(item)
        }
        let editItem = NSMenuItem()
        let edit = NSMenu(title: localized("编辑", "Edit"))
        for (label, action, key) in [
            (localized("撤销", "Undo"), "undo:", "z"), (localized("重做", "Redo"), "redo:", "Z"), (localized("剪切", "Cut"), "cut:", "x"),
            (localized("复制", "Copy"), "copy:", "c"), (localized("粘贴", "Paste"), "paste:", "v"), (localized("全选", "Select All"), "selectAll:", "a")
        ] {
            edit.addItem(withTitle: label, action: Selector(action), keyEquivalent: key)
        }
        edit.addItem(.separator())
        edit.addItem(command(localized("搜索当前列表","Search This List"),#selector(findInWindow),key:"f"))
        edit.addItem(command(localized("编辑便签正文","Edit Note Text"),#selector(editBody),key:"e"))
        let add = command(localized("添加子任务","Add Subtask"),#selector(addStep),key:"k")
        add.keyEquivalentModifierMask=[.command,.shift]
        edit.addItem(add)
        let undo = command(localized("撤销便签操作","Undo Note Action"),#selector(undoNoteAction),key:"z")
        undo.keyEquivalentModifierMask=[.command,.option]
        edit.addItem(undo)
        editItem.submenu = edit
        bar.addItem(editItem)
        let view = NSMenu(title:localized("显示","View"))
        let reveal = command(localized("查看晾衣绳","Show Clothesline"),#selector(revealFromWindow),key:"l")
        reveal.keyEquivalentModifierMask=[.command,.shift]
        view.addItem(reveal)
        let viewItem=NSMenuItem()
        viewItem.submenu=view
        bar.addItem(viewItem)
        NSApp.mainMenu = bar
    }

    func menuNeedsUpdate(_ menu: NSMenu) {
        guard menu === status?.menu else { return }
        menu.removeAllItems()
        updateStatus()
        if prefs.privacy {
            if prefs.value.manualPrivacy {
                menu.addItem(command(localized("退出隐私模式","End Privacy Mode"), #selector(togglePrivacy)))
            }
            if prefs.sharing && prefs.value.automaticPrivacy {
                menu.addItem(NSMenuItem(title: localized("正在共享屏幕，便签已隐藏","Sharing detected · Notes hidden"),action:nil,keyEquivalent:""))
                let auto = command(localized("共享时自动隐藏","Hide While Sharing"), #selector(toggleAutoPrivacy))
                auto.state = .on
                menu.addItem(auto)
            }
            menu.addItem(.separator())
            menu.addItem(command(localized("退出 HangNotes","Quit HangNotes"), #selector(quitApplication),key:"q"))
            return
        }
        menu.addItem(command(localized("打开主窗口", "Open Main Window"), #selector(showWindow)))
        let title = (hotKey == nil ? nil : prefs.value.shortcut).map { localized("新增便签   \($0.label)", "New Note   \($0.label)") } ?? localized("新增便签", "New Note")
        menu.addItem(command(title, #selector(quickNote)))
        menu.addItem(command(localized("显示晾衣绳", "Show Clothesline"), #selector(showLine)))
        if store.canUndo {
            menu.addItem(command(localized("撤销上次便签操作", "Undo Last Note Action"), #selector(undoFromMenu)))
        }
        let later = store.notes.filter { $0.active && $0.returnAt != nil }.sorted { $0.returnAt! < $1.returnAt! }
        if !later.isEmpty {
            let item = NSMenuItem(title: localized("提前挂回", "Bring Back Early"), action: nil, keyEquivalent: "")
            let choices = NSMenu()
            for note in later {
                guard let date = note.returnAt else { continue }
                let option = command("\(date.noteTime) · \(note.title.prefix(36))", #selector(bringBack(_:)))
                option.representedObject = note.id
                choices.addItem(option)
            }
            item.submenu = choices
            menu.addItem(item)
        }
        menu.addItem(.separator())
        if prefs.value.muted {
            let title = prefs.value.pausedUntil.map { localized("恢复自动展开（暂停至 \($0.noteTime)）", "Resume Automatic Reveal (paused until \($0.noteTime))") }
            menu.addItem(command(title ?? localized("恢复自动展开", "Resume Automatic Reveal"), #selector(togglePause)))
        } else {
            let item = NSMenuItem(title:localized("暂停自动展开","Pause Automatic Reveal"),action:nil,keyEquivalent:"")
            let choices = NSMenu()
            choices.addItem(command(localized("30 分钟", "30 Minutes"), #selector(pauseBriefly)))
            choices.addItem(command(localized("直到手动恢复", "Until I Resume"), #selector(togglePause)))
            item.submenu = choices
            menu.addItem(item)
        }
        menu.addItem(command(localized("隐藏便签内容（隐私模式）", "Privacy Mode · Hide Notes"), #selector(togglePrivacy)))
        if store.error != nil { menu.addItem(command(localized("便签有待处理的保存问题", "A note save needs attention"), #selector(showWindow))) }
        menu.addItem(.separator())
        menu.addItem(command(localized("设置…", "Settings…"), #selector(showSettings)))
        menu.addItem(.separator())
        menu.addItem(command(localized("退出 HangNotes", "Quit HangNotes"), #selector(quitApplication), key: "q"))
    }

    private func command(_ title: String, _ action: Selector, key: String = "") -> NSMenuItem {
        let item = NSMenuItem(title: title, action: action, keyEquivalent: key)
        item.target = self
        return item
    }

    private func openFromReminder(_ id: UUID) {
        if let note = store.note(id), note.deletedAt == nil {
            workspace.select(id, shelf: note.completedAt == nil ? .open : .completed)
        } else {
            workspace.selected = nil
            workspace.settings = false
            store.warn(localized("这张便签已移走", "This note was removed"))
        }
        showWindow()
    }

    private func setShortcut(_ new: Shortcut?) {
        guard !DesktopSession.isolated else { return }
        let old = prefs.value.shortcut
        hotKey = nil
        if let new {
            hotKey = HotKey(shortcut: new) { [weak self] in self?.quickNote() }
            if hotKey == nil {
                prefs.shortcutError = localized("\(new.label) 无法注册，可能已被系统或其他应用使用。", "Could not register \(new.label). It may be in use by macOS or another app.")
                if let old, old != new { hotKey = HotKey(shortcut: old) { [weak self] in self?.quickNote() } }
                return
            }
        }
        prefs.value.shortcut = new
        prefs.shortcutError = nil
    }

    private func startRecording() {
        guard recorder == nil, let window else { return }
        hotKey = nil
        let panel = NSPanel(contentRect: CGRect(x: 0, y: 0, width: 390, height: 140),
                            styleMask: [.titled], backing: .buffered, defer: false)
        panel.title = localized("修改快速记录快捷键", "Change Quick Note Shortcut")
        panel.contentView = NSHostingView(rootView: VStack(spacing: 15) {
            Text(localized("按下新的组合键", "Press a new key combination")).font(.headline)
            Text(localized("使用 ⌃、⌥ 或 ⌘ 搭配字母或数字。", "Use ⌃, ⌥, or ⌘ with a letter or number.")).foregroundStyle(.secondary)
            Button(localized("取消", "Cancel")) { [weak self] in self?.finishRecording(nil) }
        }.frame(width: 370, height: 122))
        recorderPanel = panel
        window.beginSheet(panel)
        recorder = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
            let consumed = MainActor.assumeIsolated {
                guard let self else { return false }
                if event.keyCode == 53 { self.finishRecording(nil) }
                else if let candidate = HotKey.shortcut(from: event) { self.finishRecording(candidate) }
                else { NSSound.beep() }
                return true
            }
            return consumed ? nil : event
        }
    }

    private func finishRecording(_ candidate: Shortcut?) {
        if let recorder { NSEvent.removeMonitor(recorder) }
        recorder = nil
        if let recorderPanel { window?.endSheet(recorderPanel) }
        recorderPanel = nil
        setShortcut(candidate ?? prefs.value.shortcut)
    }

    private func exportData() {
        guard let window else { return }
        let panel = NSSavePanel()
        panel.allowedContentTypes = [.json]
        panel.nameFieldStringValue = "HangNotes-Backup.json"
        panel.beginSheetModal(for: window) { [weak self] result in
            guard result == .OK, let url = panel.url, let self else { return }
            do { try self.store.export(to: url); self.store.show(localized("已导出备份", "Backup Exported")) }
            catch { self.fileError(localized("导出失败", "Export Failed"), error) }
        }
    }

    private func importData() {
        guard let window else { return }
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.json]
        panel.canChooseDirectories = false
        panel.beginSheetModal(for: window) { [weak self] result in
            guard result == .OK, let url = panel.url, let self else { return }
            let preview: NoteStore.ImportPreview
            do { preview = try NoteStore.previewArchive(from:url) }
            catch {
                self.fileError(localized("无法导入这份备份", "Cannot Import This Backup"), error)
                return
            }
            let alert = LineMark.alert()
            let count = self.store.notes.filter { !$0.text.isEmpty }.count
            alert.messageText = localized("从备份恢复 \(preview.count) 张便签？", "Restore \(preview.count) notes?")
            let detail = self.store.isAvailable
                ? localized("将替换当前的 \(count) 张便签。", "This will replace your \(count) current notes.")
                : localized("将替换无法读取的数据文件。", "This will replace the unreadable notes file.")
            alert.informativeText = "\(url.lastPathComponent)\n\(detail)" + localized("替换前会自动备份原文件。", " HangNotes will back up the existing data first.")
            LineMark.confirmation(alert, action: localized("恢复并替换", "Restore and Replace"))
            alert.beginSheetModal(for: window) { result in
                guard result == .alertSecondButtonReturn else { return }
                do {
                    self.finishInputs()
                    try self.store.restoreArchive(preview)
                    self.workspace.browse(.open,notes:self.store.notes,now:.now)
                    self.store.show(localized("已恢复 \(preview.count) 张。原备份可在「设置 → 备份」中查看。", "Restored \(preview.count) notes. Find your previous data in Settings → Backup."), seconds: 8)
                } catch { self.fileError(localized("恢复失败", "Restore Failed"), error) }
            }
        }
    }

    private func fileError(_ message: String, _ error: Error) {
        guard let window else { return }
        let alert = LineMark.alert()
        alert.messageText = message
        alert.informativeText = error.localizedDescription
        alert.addButton(withTitle: localized("好", "OK"))
        alert.beginSheetModal(for: window)
    }
}
