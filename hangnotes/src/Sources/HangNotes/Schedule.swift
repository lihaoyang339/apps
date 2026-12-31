import Foundation

extension Date {
    var noteTime: String {
        let english = InterfaceLanguage.current == .english
        let locale = Locale(identifier: english ? "en_US" : "zh_CN")
        if Calendar.current.isDateInToday(self) { return formatted(.dateTime.hour().minute().locale(locale)) }
        return formatted(.dateTime.month().day().hour().minute().locale(locale))
    }

    static func tonight(_ now: Date) -> Date {
        Calendar.current.date(bySettingHour: 23, minute: 59, second: 59, of: now) ?? now
    }
}

extension Note {
    func canReturn(at date: Date, now: Date = Date()) -> Bool {
        guard active, date > now else { return false }
        if let dueAt, dueAt > now { return date < dueAt }
        return true
    }
}

struct AlertEvent: Equatable {
    let id: UUID
    let date: Date
    let kind: String
    var key: String { "pegnotes." + id.uuidString + "." + kind }
    var title: String {
        switch kind {
        case "reminder": return localized("待办提醒", "Reminder")
        case "due": return localized("已到截止时间", "Deadline reached")
        default: return localized("距离截止还有 \(kind) 小时", "Due in \(kind) h")
        }
    }

    static func events(for note: Note) -> [Self] {
        guard note.active, !note.text.isEmpty else { return [] }
        var result = [Self]()
        func add(_ date: Date, _ kind: String) {
            if result.contains(where: { abs($0.date.timeIntervalSince(date)) < 1 }) { return }
            result.append(Self(id: note.id, date: date, kind: kind))
        }
        if let date = note.reminder { add(date, "reminder") }
        if note.hasDeadlineAlert, let date = note.dueAt {
            add(date, "due")
            if note.advanceAlerts == true {
                for hours in [5, 3, 1] {
                    let fire = date.addingTimeInterval(-Double(hours) * 3600)
                    if fire > note.createdAt, fire >= (note.returnAt ?? .distantPast) { add(fire, String(hours)) }
                }
            }
        }
        return result.sorted { $0.date < $1.date }
    }
}

enum Countdown {
    // Tick on the deadline's seconds component, even when the panel stays open.
    static func minuteStart(for date:Date, now:Date = .now) -> Date {
        date.addingTimeInterval(floor(now.timeIntervalSince(date)/60)*60)
    }

    static func label(_ seconds: TimeInterval) -> String {
        let minutes = Int(ceil(abs(seconds)/60))
        let days = minutes / 1440, hours = minutes % 1440 / 60, remaining = minutes % 60
        if seconds < 0 {
            if days > 0 { return localized("已逾期 \(days) 天", "\(days)d overdue") }
            if hours > 0 { return localized("已逾期 \(hours) 小时", "\(hours)h overdue") }
            return localized("已逾期 \(remaining) 分钟", "\(remaining)m overdue")
        }
        return localized("\(days) 天 \(hours) 小时 \(remaining) 分钟", "\(days)d \(hours)h \(remaining)m")
    }
}
