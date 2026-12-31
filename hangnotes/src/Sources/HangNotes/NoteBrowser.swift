import Foundation

extension Note {
    func isToday(at now: Date) -> Bool {
        guard active, returnAt == nil else { return false }
        let calendar = Calendar.current
        return dueAt.map { $0 < now || calendar.isDate($0, inSameDayAs: now) } == true
            || reminder.map { calendar.isDate($0, inSameDayAs: now) } == true
    }

    func matches(_ query: String) -> Bool {
        let words = query.split(whereSeparator: \.isWhitespace)
        guard !words.isEmpty else { return true }
        func strings(_ nodes: [Subtask]) -> [String] { nodes.flatMap { [$0.text] + $0.links.map(Attachment.title) + strings($0.children) } }
        let haystack = ([text] + strings(subtaskItems) + links.map(Attachment.title)).joined(separator:" ")
        return words.allSatisfy { haystack.localizedStandardContains(String($0)) }
    }

    func matchContext(_ query: String) -> String? {
        let terms = query.split(whereSeparator:\.isWhitespace).map(String.init)
        guard !terms.isEmpty else { return nil }
        let hidden = terms.filter { !title.localizedStandardContains($0) }
        guard !hidden.isEmpty else { return nil }
        func matches(_ value: String) -> Bool { hidden.contains { value.localizedStandardContains($0) } }
        func descend(_ children: [Subtask]) -> String? {
            for child in children {
                if matches(child.text) || child.links.map(Attachment.title).contains(where:matches) { return child.text }
                if let result = descend(child.children) { return result }
            }
            return nil
        }
        if let hit = descend(subtaskItems) { return localized("子任务 · ","Step · ") + hit }
        if let hit = links.map(Attachment.title).first(where: matches) { return localized("附件 · ","Link · ") + hit }
        return text.split(whereSeparator:\.isNewline).map(String.init).first(where: matches)
    }

    func statusLine(at now: Date) -> String {
        if let deletedAt { return localized("删除于 \(deletedAt.noteTime)", "Deleted \(deletedAt.noteTime)") }
        if let completedAt { return localized("完成于 \(completedAt.noteTime)", "Done \(completedAt.noteTime)") }
        if let returnAt { return localized("\(returnAt.noteTime) 挂回", "Back at \(returnAt.noteTime)") }
        if let dueAt, dueAt <= now { return Countdown.label(dueAt.timeIntervalSince(now)) }
        if let reminder, reminder > now, reminder < (dueAt ?? .distantFuture) {
            return localized("\(reminder.noteTime) 提醒", "Alert \(reminder.noteTime)")
        }
        if let dueAt { return localized("\(dueAt.noteTime) 截止", "Due \(dueAt.noteTime)") }
        return hanging ? localized("挂在绳上", "On the line") : localized("已收起", "Taken down")
    }
}

enum NoteBrowser {
    static func alternatives(_ notes:[Note], shelf:Shelf, query:String, now:Date) -> [(Shelf,Int)] {
        guard !query.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty else { return [] }
        return [Shelf.open, .completed].compactMap { other in
            guard shelf != other else { return nil }
            let count = results(notes,shelf:other,search:query,now:now).count
            return count > 0 ? (other,count) : nil
        }
    }

    static func results(_ notes: [Note], shelf: Shelf, search: String, now: Date) -> [Note] {
        let items = notes.filter { note in
            (shelf == .today ? note.isToday(at: now) : shelf.includes(note)) && note.matches(search)
        }
        switch shelf {
        case .hanging: return items
        case .completed: return items.sorted { ($0.completedAt ?? .distantPast) > ($1.completedAt ?? .distantPast) }
        case .deleted: return items.sorted { ($0.deletedAt ?? .distantPast) > ($1.deletedAt ?? .distantPast) }
        case .later: return items.sorted { ($0.returnAt ?? .distantFuture) < ($1.returnAt ?? .distantFuture) }
        case .open: return items.sorted { $0.createdAt > $1.createdAt }
        case .today:
            func rank(_ note: Note) -> Date {
                min(note.dueAt ?? .distantFuture, note.reminder.flatMap { $0 >= now ? $0 : nil } ?? .distantFuture)
            }
            return items.sorted { rank($0) < rank($1) }
        }
    }
}
