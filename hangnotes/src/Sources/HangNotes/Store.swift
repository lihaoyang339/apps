import AppKit
import SwiftUI

enum Paper: String, CaseIterable, Codable, Identifiable {
    case plain, ruled, grid, dotted, linen, manuscript
    var id: Self { self }
    var title: String {
        switch self {
        case .plain: localized("素纸", "Plain")
        case .ruled: localized("横线", "Ruled")
        case .grid: localized("方格", "Grid")
        case .dotted: localized("点阵", "Dotted")
        case .linen: localized("亚麻", "Linen")
        case .manuscript: localized("稿纸", "Manuscript")
        }
    }
}

enum Shade: String, CaseIterable, Codable, Identifiable {
    case honey, sky, rose, mint, lilac, sand, olive, seaGlass, blush
    var id: Self { self }
    var title: String {
        switch self {
        case .honey: localized("蜂蜜黄", "Honey")
        case .sky: localized("天空蓝", "Sky Blue")
        case .rose: localized("玫瑰粉", "Rose Pink")
        case .mint: localized("薄荷绿", "Mint")
        case .lilac: localized("丁香紫", "Lilac")
        case .sand: localized("燕麦白", "Oat White")
        case .olive: localized("浅橄榄", "Light Olive")
        case .seaGlass: localized("海沫绿", "Seafoam")
        case .blush: localized("豆沙", "Dusty Rose")
        }
    }
    var rgb: UInt32 {
        switch self {
        case .honey: 0xE5D7B8
        case .sky: 0xD1D9D8
        case .rose: 0xDFD1CD
        case .mint: 0xD3DCD4
        case .lilac: 0xD8D4D8
        case .sand: 0xDFD8CE
        case .olive: 0xD8DDCC
        case .seaGlass: 0xD4DEDA
        case .blush: 0xDED2CC
        }
    }
    var color: Color { Color(rgb: rgb) }
}

extension Color {
    init(rgb: UInt32) {
        self.init(.sRGB, red: Double((rgb >> 16) & 255) / 255, green: Double((rgb >> 8) & 255) / 255,
                  blue: Double(rgb & 255) / 255, opacity: 1)
    }
    static let paperInk = Color(rgb: 0x36322C)
    static let paperHighlight = Color(rgb: 0xE5D39A)
}

enum CountdownUrgency {
    case normal, soon, urgent, overdue

    init(seconds:TimeInterval) {
        switch seconds {
        case ...0: self = .overdue
        case ...3600: self = .urgent
        case ...21600: self = .soon
        default: self = .normal
        }
    }

    func color(for scheme:ColorScheme) -> Color? {
        switch self {
        case .normal: nil
        case .soon: Color(rgb:scheme == .dark ? 0xFFAD55 : 0xAA4F00)
        case .urgent,.overdue: Color(rgb:scheme == .dark ? 0xFF8181 : 0xC22F35)
        }
    }

}

struct Subtask: Codable, Identifiable, Equatable {
    var id = UUID()
    var text: String
    var completed = false
    var children: [Subtask] = []
    var attachments: [String]?
    var links: [URL] { (attachments ?? []).compactMap(Attachment.url) }
    var allLinks: [URL] { links + children.flatMap(\.allLinks) }

    var doneCount: Int { (completed ? 1 : 0) + children.reduce(0) { $0 + $1.doneCount } }

    var totalCount: Int {
        1 + children.reduce(0) { $0 + $1.totalCount }
    }
}

enum SubtaskLayout: String, CaseIterable, Codable, Identifiable {
    case vertical, horizontal

    var id: Self { self }

    var title: String {
        switch self {
        case .vertical: localized("依次向下", "Vertical")
        case .horizontal: localized("左右排列", "Horizontal")
        }
    }
}

struct Note: Codable, Identifiable, Equatable {
    var id = UUID()
    var text = ""
    var blankDraft = false
    var createdAt = Date()
    var paper: Paper
    var shade: Shade
    var hanging = true
    var wasHanging: Bool?
    var completedAt: Date?
    var deletedAt: Date?
    var dueAt: Date?
    var reminder: Date?
    var returnAt: Date?
    var deadlineAlert: Bool?
    var advanceAlerts: Bool?
    var attachments: [String]?
    var hasDeadlineAlert: Bool { dueAt != nil && deadlineAlert != false }
    var links: [URL] { (attachments ?? []).compactMap { Attachment.url($0) } }
    var allLinks: [URL] { links + subtaskItems.flatMap(\.allLinks) }
    func links(for step:UUID?) -> [URL] {
        guard let step else { return links }
        return Subtask.find(step,in:subtaskItems)?.links ?? []
    }
    var ropeScale: Double?
    var gapAfter: Double?
    var highlights: [String]?
    var subtasks: [Subtask]?
    var subtaskLayout: SubtaskLayout?

    func displayScale(default scale: Double) -> Double {
        min(1.35, max(0.75, ropeScale ?? scale))
    }

    var active: Bool { completedAt == nil && deletedAt == nil }
    var title: String { text.split(whereSeparator: \.isNewline).first.map(String.init) ?? localized("新便签", "New Note") }
    var editingText: String { blankDraft ? "" : text }
    var highlightPhrases: [String] { highlights ?? [] }
    var subtaskItems: [Subtask] { subtasks ?? [] }
    var finishedSteps: Int { subtaskItems.reduce(0) { $0 + $1.doneCount } }
    var subtaskCount: Int { subtaskItems.reduce(0) { $0 + $1.totalCount } }
    var effectiveSubtaskLayout: SubtaskLayout { subtaskLayout ?? .vertical }

    var highlightedText: AttributedString {
        var attributed = AttributedString(text)
        for phrase in highlightPhrases where !phrase.isEmpty {
            var searchStart = text.startIndex
            while searchStart < text.endIndex,
                  let found = text.range(of: phrase, range: searchStart..<text.endIndex) {
                let lower = text.distance(from: text.startIndex, to: found.lowerBound)
                let upper = text.distance(from: text.startIndex, to: found.upperBound)
                let lowerIndex = attributed.index(attributed.startIndex, offsetByCharacters: lower)
                let upperIndex = attributed.index(attributed.startIndex, offsetByCharacters: upper)
                attributed[lowerIndex..<upperIndex].backgroundColor = .paperHighlight
                searchStart = found.upperBound
            }
        }
        return attributed
    }
}

enum Shelf: String, CaseIterable, Identifiable {
    case open, today, hanging, later, completed, deleted
    var id: Self { self }
    var title: String {
        switch self {
        case .open: localized("全部待办", "All Tasks")
        case .today: localized("今天", "Today")
        case .later: localized("稍后再挂", "Later")
        case .hanging: localized("挂在绳上", "On the Line")
        case .completed: localized("已完成", "Completed")
        case .deleted: localized("最近删除", "Recently Deleted")
        }
    }
    var icon: String {
        switch self {
        case .open: "tray"
        case .today: "sun.max"
        case .later: "clock.arrow.circlepath"
        case .hanging: "pin"
        case .completed: "checkmark.circle"
        case .deleted: "trash"
        }
    }
    func includes(_ note: Note) -> Bool {
        switch self {
        case .open: note.active
        case .today: note.isToday(at: Date())
        case .later: note.active && note.returnAt != nil
        case .hanging: note.active && note.hanging
        case .completed: note.deletedAt == nil && note.completedAt != nil
        case .deleted: note.deletedAt != nil
        }
    }
}

struct Shortcut: Codable, Equatable {
    var code: UInt32
    var modifiers: UInt32
    var label: String
    static let standard = Shortcut(code: 45, modifiers: 0x1800, label: "⌃⌥N")
}

struct Preferences: Codable, Equatable {
    var formatVersion = 2
    var scale = 1.0
    var noteGap = 20.0
    var motion = 1.0
    var fullscreen = false
    var paused = false
    var pausedUntil: Date?
    var automaticPrivacy = true
    var manualPrivacy = false
    var muted: Bool { paused || (pausedUntil.map { $0 > Date() } ?? false) }
    var theme = "system"
    var paper = Paper.plain
    var shade = Shade.honey
    var shortcut: Shortcut? = .standard
    var cord = CordStyle()

    private enum CodingKeys: String, CodingKey {
        case formatVersion, scale, noteGap, motion, fullscreen, paused, pausedUntil, automaticPrivacy, manualPrivacy, theme, paper, shade, shortcut, cord
    }

    init() {}

    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        let loadedVersion = try values.decodeIfPresent(Int.self, forKey: .formatVersion) ?? 1
        formatVersion = 2
        scale = try values.decodeIfPresent(Double.self, forKey: .scale) ?? scale
        noteGap = try values.decodeIfPresent(Double.self, forKey: .noteGap) ?? noteGap
        motion = try values.decodeIfPresent(Double.self, forKey: .motion) ?? motion
        fullscreen = try values.decodeIfPresent(Bool.self, forKey: .fullscreen) ?? fullscreen
        paused = try values.decodeIfPresent(Bool.self, forKey: .paused) ?? paused
        pausedUntil = try values.decodeIfPresent(Date.self, forKey: .pausedUntil)
        automaticPrivacy = try values.decodeIfPresent(Bool.self, forKey: .automaticPrivacy) ?? true
        manualPrivacy = try values.decodeIfPresent(Bool.self, forKey: .manualPrivacy) ?? false
        theme = try values.decodeIfPresent(String.self, forKey: .theme) ?? theme
        paper = try values.decodeIfPresent(Paper.self, forKey: .paper) ?? paper
        shade = try values.decodeIfPresent(Shade.self, forKey: .shade) ?? shade
        // Earlier preferences omit the shortcut key when the user has disabled it.
        shortcut = try values.decodeIfPresent(Shortcut.self, forKey: .shortcut)
        var loadedCord = try values.decodeIfPresent(CordStyle.self, forKey: .cord) ?? cord
        if loadedVersion < 2 {
            loadedCord.lift = CordStyle.liftRange.upperBound
        }
        cord = loadedCord
    }

    var scheme: ColorScheme? { theme == "dark" ? .dark : theme == "light" ? .light : nil }
}

@MainActor
final class PreferencesStore: ObservableObject {
    @Published var value: Preferences {
        didSet {
            if let data = try? JSONEncoder().encode(value) { defaults.set(data, forKey: "Preferences") }
        }
    }
    @Published var language = InterfaceLanguage.current {
        didSet {
            UserDefaults.standard.set(language.rawValue, forKey: InterfaceLanguage.defaultsKey)
            languageDidChange?()
        }
    }
    @Published var sharing = false
    var privacy: Bool { value.manualPrivacy || (value.automaticPrivacy && sharing) }
    func pauseBriefly() {
        value.pausedUntil = Date().addingTimeInterval(1800)
    }
    func resume() {
        value.paused = false
        value.pausedUntil = nil
    }
    var languageDidChange: (() -> Void)?
    @Published var shortcutError: String?
    private let defaults: UserDefaults

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        value = defaults.data(forKey: "Preferences").flatMap { try? JSONDecoder().decode(Preferences.self, from: $0) } ?? Preferences()
    }
}

private struct Archive: Codable {
    var version = 1
    var notes: [Note]
}

enum StoreError: LocalizedError {
    case invalidArchive, unavailable
    var errorDescription: String? {
        switch self {
        case .invalidArchive: localized("备份格式不受支持，或包含重复、无效的便签。", "The backup format is unsupported or contains invalid or duplicate notes.")
        case .unavailable: localized("现有数据需要先重新读取。", "Reload the current notes first.")
        }
    }
}

enum NoteAction {
    case complete, unhang, delete, later, reschedule

    var message: String {
        switch self {
        case .later: localized("已暂时收起", "Put away for later")
        case .reschedule: localized("已重新安排", "Rescheduled")
        case .complete: localized("已完成便签", "Completed Notes")
        case .unhang: localized("已从绳上收起", "Note taken down")
        case .delete: localized("已移到最近删除", "Moved to Recently Deleted")
        }
    }
}

@MainActor
final class NoteStore: ObservableObject {
    @Published private(set) var notes: [Note] = []
    @Published private(set) var error: String?
    @Published private(set) var toast: String?
    @Published private(set) var canUndo = false
    private(set) var feedbackWarning = false
    @Published private(set) var feedbackID = UUID()
    @Published private(set) var restoredID: UUID?
    private var undoGroup: ([Note], Date)?
    private var undoSteps: (UUID, [Subtask], [Subtask], Date)?
    private var feedbackEnd = Date.distantPast
    private var feedbackRemaining: TimeInterval?
    var didSave: (() -> Void)?

    let directory: URL
    lazy var fileReferences = FileReferences(directory:directory)
    let launches = AttachmentLaunches()
    private var file: URL { directory.appendingPathComponent("Notes.json") }
    private var saveWork: DispatchWorkItem?
    private var toastWork: DispatchWorkItem?
    private var history: [(Note, NoteAction, Date)] = []
    @Published private var dirty = false
    var hasPendingWrites: Bool { dirty }
    private var loadFailed = false
    private var lastGeneratedSkin: String?

    init(directory: URL = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        .appendingPathComponent(Bundle.main.bundleIdentifier ?? "com.jack.pegnotes", isDirectory: true)) {
        self.directory = directory
        load()
    }

    var isAvailable: Bool { !loadFailed }
    var hanging: [Note] { notes.filter(Shelf.hanging.includes) }
    func note(_ id: UUID) -> Note? { notes.first { $0.id == id } }

    private func load() {
        do {
            if FileManager.default.fileExists(atPath: file.path) {
                notes = try Self.decode(Data(contentsOf: file)).filter { !$0.text.isEmpty || $0.blankDraft }
            }
            loadFailed = false
            error = nil
        } catch {
            loadFailed = true
            self.error = localized("无法读取便签数据。原文件已保留。\(error.localizedDescription)", "Could not read the notes. The original file was kept. \(error.localizedDescription)")
        }
    }

    private static func decode(_ data: Data) throws -> [Note] {
        let archive = try JSONDecoder().decode(Archive.self, from: data)
        guard archive.version == 1, Set(archive.notes.map(\.id)).count == archive.notes.count,
              archive.notes.allSatisfy({ !$0.blankDraft || !$0.text.isEmpty }) else {
            throw StoreError.invalidArchive
        }
        return archive.notes
    }

    struct ImportPreview {
        fileprivate let notes: [Note]
        var count: Int { notes.count }
    }

    static func previewArchive(from url: URL) throws -> ImportPreview {
        let records = try decode(Data(contentsOf: url))
        for note in records {
            var ids = Set<UUID>()
            func valid(_ nodes: [Subtask]) -> Bool {
                nodes.count <= Subtask.capacity && nodes.allSatisfy {
                    ids.insert($0.id).inserted && $0.links.count == ($0.attachments?.count ?? 0)
                        && Set($0.links).count == $0.links.count && valid($0.children)
                }
            }
            guard !note.text.isEmpty, valid(note.subtaskItems),
                  note.links.count == (note.attachments?.count ?? 0),
                  Set(note.links).count == note.links.count else { throw StoreError.invalidArchive }
        }
        return ImportPreview(notes: records)
    }

    private func encoded(_ notes: [Note]) throws -> Data {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        return try encoder.encode(Archive(notes: notes.filter { !$0.text.isEmpty || $0.blankDraft }))
    }

    @discardableResult func flush() -> Bool {
        saveWork?.cancel()
        guard !loadFailed else { return false }
        guard dirty else { return true }
        do {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
            try encoded(notes).write(to: file, options: .atomic)
            dirty = false
            error = nil
            didSave?()
            return true
        } catch {
            self.error = localized("写入失败。编辑内容仍在内存中。\(error.localizedDescription)", "Could not save. Your unsaved edits are still in memory. \(error.localizedDescription)")
            return false
        }
    }

    func retry() {
        if loadFailed { load(); if !loadFailed { didSave?() } }
        else { flush() }
    }

    private func changed(immediate: Bool = false) {
        if !dirty { dirty = true }
        saveWork?.cancel()
        if immediate { flush(); return }
        let work = DispatchWorkItem { [weak self] in _ = self?.flush() }
        saveWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.32, execute: work)
    }

    func create(_ prefs: Preferences, dueAt: Date? = nil, hanging: Bool = true) -> UUID? {
        guard !loadFailed else { return nil }
        let skin = randomSkin()
        lastGeneratedSkin = "\(skin.paper.rawValue)|\(skin.shade.rawValue)"
        var note = Note(paper: skin.paper, shade: skin.shade, hanging:hanging)
        note.dueAt = dueAt
        notes.append(note)
        return note.id
    }

    private func randomSkin() -> (paper: Paper, shade: Shade) {
        for _ in 0..<12 {
            let paper = Paper.allCases.randomElement() ?? .plain
            let shade = Shade.allCases.randomElement() ?? .honey
            let key = "\(paper.rawValue)|\(shade.rawValue)"
            if key != lastGeneratedSkin { return (paper, shade) }
        }
        return (Paper.allCases.randomElement() ?? .plain, Shade.allCases.randomElement() ?? .honey)
    }

    func update(_ id: UUID, immediate: Bool = false, _ change: (inout Note) -> Void) {
        guard !loadFailed, let index = notes.firstIndex(where: { $0.id == id }) else { return }
        var next = notes[index]
        change(&next)
        guard next != notes[index] else { return }
        notes[index] = next
        changed(immediate: immediate)
    }

    func edit(_ id: UUID, text: String) {
        update(id) { note in
            if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                note.blankDraft = !note.text.isEmpty
            } else {
                note.text = text
                note.blankDraft = false
            }
        }
    }

    func finish(_ id: UUID) {
        if let note = note(id), note.text.isEmpty && !note.blankDraft {
            notes.removeAll { $0.id == id }
        }
        flush()
    }

    func commitQuick(_ id: UUID, parseTime: Bool = true) {
        guard let note = note(id), note.active, !note.blankDraft, !note.text.isEmpty else { finish(id); return }
        guard parseTime, note.dueAt == nil, note.reminder == nil else { finish(id); return }
        let parsed = VoiceTaskParser.single(note.text)
        update(id) { value in
            value.text = parsed.text
            if let due = parsed.dueAt, value.dueAt == nil { value.dueAt = due }
            if let reminder = parsed.reminder, value.reminder == nil { value.reminder = reminder }
        }
        finish(id)
        if let date = parsed.reminder ?? parsed.dueAt {
            let label = parsed.reminder == nil ? localized("截止", "Due") : localized("提醒", "Reminder")
            show("\(label) · \(date.noteTime)", seconds: 5)
        } else {
            show(localized("已挂上便签", "Note added"), seconds: 2)
        }
    }

    private func remember(_ note: Note, _ action: NoteAction, _ message: String) {
        history.removeAll { $0.0.id == note.id || $0.2 < Date() }
        undoGroup = nil
        undoSteps = nil
        history.append((note, action, Date().addingTimeInterval(8)))
        show(message, undo: true, seconds: 8)
    }

    func putAway(_ id: UUID, until date: Date) {
        guard let old = note(id), old.active, !old.text.isEmpty else { return }
        guard old.canReturn(at: date) else {
            warn(localized("请选择晚于现在、早于截止的时间", "Pick a future time before the deadline"))
            return
        }
        update(id, immediate: true) {
            $0.returnAt = date
            $0.hanging = false
        }
        remember(old, .later, localized("\(date.noteTime) 重新挂上", "Back at \(date.noteTime)"))
    }

    func rehang(_ id: UUID) {
        guard note(id)?.active == true else { return }
        history.removeAll { $0.0.id == id }
        update(id, immediate: true) { $0.hanging = true; $0.returnAt = nil }
    }

    @discardableResult func returnReady(at now: Date) -> [Note] {
        let ids = Set(notes.filter { $0.active && ($0.returnAt ?? .distantFuture) <= now }.map(\.id))
        guard !ids.isEmpty else { return [] }
        var next = notes
        for index in next.indices where ids.contains(next[index].id) {
            next[index].returnAt = nil
            next[index].hanging = true
        }
        notes = next
        history.removeAll { ids.contains($0.0.id) }
        changed(immediate: true)
        return notes.filter { ids.contains($0.id) }
    }

    func setDeadline(_ id: UUID, _ date: Date?, reschedule: Bool = false) {
        guard let old = note(id), old.active else { return }
        update(id, immediate: true) { value in
            value.dueAt = date
            let conflict = date.map { (value.returnAt ?? .distantPast) >= $0 } ?? false
            if reschedule || conflict {
                value.hanging = true
                value.returnAt = nil
            }
            if reschedule {
                value.deadlineAlert = true
                if (value.reminder ?? .distantPast) <= Date() { value.reminder = nil }
            }
        }
        if reschedule, let date {
            remember(old, .reschedule, localized("已改至 \(date.noteTime)", "Rescheduled to \(date.noteTime)"))
        }
    }

    func perform(_ action: NoteAction, on id: UUID) {
        guard let note = note(id) else { return }
        if note.text.isEmpty { finish(id); return }
        update(id, immediate: true) { updated in
            if note.active && (action == .complete || action == .delete) {
                updated.wasHanging = note.hanging
            }
            updated.hanging = false
            updated.returnAt = nil
            switch action {
            case .complete: updated.completedAt = Date(); updated.reminder = nil
            case .unhang, .later, .reschedule: break
            case .delete: updated.deletedAt = Date(); updated.reminder = nil
            }
        }
        history.removeAll { $0.0.id == id || $0.2 < Date() }
        undoGroup = nil
        undoSteps = nil
        history.append((note, action, Date().addingTimeInterval(8)))
        show(action.message, undo: true, seconds: 8)
    }

    func bulkDelete(_ ids: Set<UUID>) {
        guard !ids.isEmpty else { return }
        let now = Date()
        let originals = notes.filter { ids.contains($0.id) && $0.deletedAt == nil && !$0.text.isEmpty }
        var changedCount = 0
        for index in notes.indices where ids.contains(notes[index].id) && notes[index].deletedAt == nil && !notes[index].text.isEmpty {
            if notes[index].active { notes[index].wasHanging = notes[index].hanging }
            notes[index].hanging = false
            notes[index].returnAt = nil
            notes[index].deletedAt = now
            notes[index].reminder = nil
            changedCount += 1
        }
        guard changedCount > 0 else { return }
        history.removeAll()
        undoGroup = (originals, now.addingTimeInterval(10))
        undoSteps = nil
        changed(immediate: true)
        show(localized("已将 \(changedCount) 张便签移到最近删除", "Moved \(changedCount) notes to Recently Deleted"), undo: true, seconds: 10)
    }

    func addSubtask(to noteID: UUID, parentID: UUID?, text: String) {
        addSteps(to:noteID,parentID:parentID,titles:[text])
    }

    @discardableResult
    func addSteps(to noteID:UUID, parentID:UUID?, titles:[String]) -> Bool {
        let values=titles.map { $0.trimmingCharacters(in:.whitespacesAndNewlines) }
        guard let note=note(noteID), note.active, !values.isEmpty,
              !values.contains(where:\.isEmpty), values.count<=note.remainingSteps(under:parentID) else { return false }
        let children=values.map { Subtask(text:$0) }
        var roots=note.subtaskItems
        if let parentID {
            guard Self.modify(parentID,in:&roots,update:{ $0.children += children }) else { return false }
        } else {
            roots += children
        }
        update(noteID,immediate:true) {
            $0.subtasks=roots
            if $0.text.isEmpty { $0.text=localized("任务清单","Checklist") }
        }
        if values.count>1 {
            rememberSteps(noteID,before:note.subtaskItems,after:roots,
                          message:localized("已添加 \(values.count) 项子任务","Added \(values.count) subtasks"))
        }
        return true
    }

    func moveStep(in noteID:UUID,id:UUID,by delta:Int) {
        guard let note=note(noteID), note.active else { return }
        var roots=note.subtaskItems
        guard Subtask.shift(id,by:delta,in:&roots) else { return }
        update(noteID,immediate:true) { $0.subtasks=roots }
        rememberSteps(noteID,before:note.subtaskItems,after:roots,message:localized("已调整顺序","Subtasks reordered"))
    }

    private func rememberSteps(_ id:UUID,before:[Subtask],after:[Subtask],message:String) {
        undoSteps=(id,before,after,Date().addingTimeInterval(8))
        undoGroup=nil
        show(message,undo:true,seconds:8)
    }

    func setSubtaskLayout(_ layout: SubtaskLayout, for noteID: UUID) {
        update(noteID, immediate: true) { $0.subtaskLayout = layout }
    }

    func toggleSubtask(in noteID: UUID, id: UUID) {
        update(noteID, immediate: true) { note in
            var roots = note.subtasks ?? []
            Self.modify(id, in: &roots) { $0.completed.toggle() }
            note.subtasks = roots.isEmpty ? nil : roots
        }
    }

    func renameSubtask(in noteID: UUID, id: UUID, text: String) {
        let value = text.trimmingCharacters(in:.whitespacesAndNewlines)
        guard !value.isEmpty, note(noteID)?.active == true else { return }
        update(noteID,immediate:true) { note in
            var roots=note.subtaskItems
            Self.modify(id,in:&roots) { $0.text=value }
            note.subtasks = roots.isEmpty ? nil : roots
        }
    }

    func deleteSubtask(from noteID: UUID, id: UUID) {
        guard let before = note(noteID)?.subtaskItems else { return }
        update(noteID, immediate: true) { note in
            var roots = note.subtasks ?? []
            Self.remove(id, from: &roots)
            note.subtasks = roots.isEmpty ? nil : roots
        }
        if let after = note(noteID)?.subtaskItems, before != after {
            let count = Subtask.find(id,in:before)?.totalCount ?? 1
            let message = count == 1 ? localized("已移除子任务","Subtask removed") :
                localized("已移除这一步和下方 \(count-1) 项","Removed this step and \(count-1) nested steps")
            rememberSteps(noteID,before:before,after:after,message:message)
        }
    }

    @discardableResult static func modify(_ id: UUID, in nodes: inout [Subtask], update: (inout Subtask) -> Void) -> Bool {
        for index in nodes.indices {
            if nodes[index].id == id {
                update(&nodes[index])
                return true
            }
            if modify(id,in:&nodes[index].children,update:update) { return true }
        }
        return false
    }

    private static func remove(_ id: UUID, from nodes: inout [Subtask]) {
        if let index = nodes.firstIndex(where: { $0.id == id }) {
            nodes.remove(at: index)
            return
        }
        for index in nodes.indices {
            remove(id, from: &nodes[index].children)
        }
    }

    func restore(_ id: UUID) {
        guard let archived=note(id), !archived.active else { return }
        let backOnLine = archived.wasHanging == true
        history.removeAll { $0.0.id == id }
        update(id, immediate: true) {
            $0.hanging = backOnLine
            $0.wasHanging = nil
            $0.returnAt = nil
            $0.completedAt = nil
            $0.deletedAt = nil
            $0.reminder = nil
        }
        show(backOnLine ? localized("已挂回晾衣绳","Back on the line") : localized("已恢复到全部待办", "Restored to All Tasks"))
    }

    func undo() {
        if let (items, until) = undoGroup, until >= Date() {
            undoGroup = nil
            let saved = Dictionary(uniqueKeysWithValues: items.map { ($0.id,$0) })
            notes = notes.map { current in
                guard current.deletedAt != nil, let original = saved[current.id] else { return current }
                return original
            }
            changed(immediate: true)
            show(localized("已恢复所选便签", "Notes restored"))
            restoredID = items.first?.id
            return
        }
        if let (id, before, after, until) = undoSteps, until >= Date() {
            undoSteps = nil
            guard note(id)?.subtaskItems == after else {
                warn(localized("子任务已更改，保留最新内容", "Subtasks changed. Keeping current edits."))
                return
            }
            update(id, immediate: true) { $0.subtasks = before.isEmpty ? nil : before }
            show(localized("已撤销子任务操作", "Subtask change undone"))
            return
        }
        history.removeAll { $0.2 < Date() }
        guard let (previous, action, _) = history.popLast() else { warn(localized("撤销时间已过", "Undo is no longer available")); return }
        update(previous.id, immediate: true) { note in
            note.hanging = previous.hanging
            note.wasHanging = previous.wasHanging
            note.returnAt = previous.returnAt
            if action == .reschedule {
                note.dueAt = previous.dueAt
                note.deadlineAlert = previous.deadlineAlert
            }
            if action != .unhang {
                note.completedAt = previous.completedAt
                note.deletedAt = previous.deletedAt
                note.reminder = previous.reminder.flatMap { $0 > Date() ? $0 : nil }
            }
        }
        show(localized("已撤销", "Undone"), undo: !history.isEmpty, seconds: 5)
        restoredID = previous.id
    }

    func purge(_ id: UUID) {
        guard note(id)?.deletedAt != nil else { return }
        history.removeAll { $0.0.id == id }
        notes.removeAll { $0.id == id }
        changed(immediate: true)
        if !dirty { fileReferences.prune(notes) }
        show(localized("已永久删除", "Permanently Deleted"))
    }

    func move(_ source: UUID, to target: UUID) {
        guard source != target, let from = notes.firstIndex(where: { $0.id == source }),
              let to = notes.firstIndex(where: { $0.id == target }),
              Shelf.hanging.includes(notes[from]), Shelf.hanging.includes(notes[to]) else { return }
        let item = notes.remove(at: from)
        notes.insert(item, at: to)
        changed(immediate: true)
    }

    func warn(_ message: String) {
        show(message,seconds:6)
        feedbackWarning = true
    }

    func show(_ message: String, undo: Bool = false, seconds: Double = 4) {
        if feedbackRemaining != nil { expireHeldUndo() }
        feedbackWarning = false
        restoredID = nil
        feedbackID = UUID()
        toast = message
        canUndo = undo
        if undo { extendUndo(to: Date().addingTimeInterval(seconds)) }
        feedbackRemaining = nil
        hideFeedback(after: seconds)
    }

    private func expireHeldUndo() {
        if undoGroup?.1 == .distantFuture { undoGroup = nil }
        if undoSteps?.3 == .distantFuture { undoSteps = nil }
        history.removeAll { $0.2 == .distantFuture }
    }

    private func extendUndo(to until: Date) {
        guard canUndo else { return }
        if undoGroup != nil { undoGroup?.1 = until }
        else if undoSteps != nil { undoSteps?.3 = until }
        else if !history.isEmpty { history[history.count-1].2 = until }
    }

    func holdFeedback(_ holding: Bool) {
        guard toast != nil else { return }
        if holding, feedbackRemaining == nil {
            feedbackRemaining = max(2, feedbackEnd.timeIntervalSinceNow)
            extendUndo(to: .distantFuture)
            toastWork?.cancel()
        } else if !holding, let seconds = feedbackRemaining {
            feedbackRemaining = nil
            extendUndo(to: Date().addingTimeInterval(seconds))
            hideFeedback(after: seconds)
        }
    }

    func dismissFeedback() {
        toastWork?.cancel()
        if feedbackRemaining != nil { expireHeldUndo() }
        toast = nil
        canUndo = false
        feedbackRemaining = nil
    }

    private func hideFeedback(after seconds: Double) {
        toastWork?.cancel()
        feedbackEnd = Date().addingTimeInterval(seconds)
        let action = DispatchWorkItem { [weak self] in self?.dismissFeedback() }
        toastWork = action
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: action)
    }

    func export(to url: URL) throws {
        guard !loadFailed else { throw StoreError.unavailable }
        try encoded(notes).write(to: url, options: .atomic)
    }

    @discardableResult func restoreArchive(from url: URL) throws -> URL {
        try restoreArchive(Self.previewArchive(from:url))
    }

    @discardableResult func restoreArchive(_ preview: ImportPreview) throws -> URL {
        let incoming = preview.notes
        let stamp = Date().ISO8601Format().replacingOccurrences(of:":",with:"-")
        let backup = directory.appendingPathComponent("BeforeImport-\(stamp)-\(UUID().uuidString.prefix(8)).json")
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        if loadFailed {
            try FileManager.default.copyItem(at:file,to:backup)
        } else {
            try encoded(notes).write(to: backup, options: .atomic)
        }
        try encoded(incoming).write(to: file, options: .atomic)
        saveWork?.cancel()
        loadFailed = false
        notes = incoming.filter { !$0.text.isEmpty || $0.blankDraft }
        fileReferences.prune(notes)
        history.removeAll()
        undoGroup = nil
        undoSteps = nil
        dismissFeedback()
        error = nil
        dirty = false
        didSave?()
        return backup
    }
}
