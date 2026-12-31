import AppKit
import SwiftUI
import UserNotifications

@MainActor
final class Reminders: NSObject, ObservableObject, UNUserNotificationCenterDelegate {
    @Published private(set) var authorization: UNAuthorizationStatus = .notDetermined
    @Published private(set) var errors: [UUID: String] = [:]
    @Published private(set) var scheduled = Set<String>()
    var privateMode = false { didSet { if privateMode != oldValue { refresh() } } }
    @Published private(set) var authorizationError: String?
    @Published private(set) var now = Date()
    var open: ((UUID) -> Void)?
    var due: ((Note) -> Void)?

    private let center = UNUserNotificationCenter.current()
    private let store: NoteStore
    private var requested = false
    private var task: Task<Void, Never>?
    private let prefix = "pegnotes."
    private var cueTimer: Timer?
    private var baseline = Date()

    init(store: NoteStore) {
        self.store = store
        super.init()
        center.delegate = self
    }

    var allowed: Bool { authorization == .authorized || authorization == .provisional }

    func update(requestAccess: Bool = false) {
        requested = requested || requestAccess
        needsRefresh = true
        guard task == nil else { return }
        task = Task {
            while requested || needsRefresh {
                let ask = requested
                requested = false
                needsRefresh = false
                await reconcile(ask: ask)
            }
            task = nil
        }
    }

    private var needsRefresh = false
    func refresh() { update() }

    func drain() async { await task?.value }

    func processClock(_ clock: Date = .now) {
        cueTimer?.invalidate()
        guard store.isAvailable else { return }
        let start = max(baseline, clock.addingTimeInterval(-60))
        baseline = clock
        now = clock
        let returned = store.returnReady(at: clock)
        let events = store.notes.flatMap(AlertEvent.events)
        let triggered = events.filter { $0.date > start && $0.date <= clock && ["reminder","due"].contains($0.kind) }
        if let first = returned.first {
            due?(first)
        } else if let event = triggered.max(by: { $0.date < $1.date }), let note = store.note(event.id), note.returnAt == nil {
            due?(note)
        }
        let returns = store.notes.filter(\.active).compactMap(\.returnAt)
        let dates = events.map(\.date) + returns
        guard let next = dates.filter({ $0 > clock }).min() else { return }
        let timer = Timer(fire: next, interval: 0, repeats: false) { [weak self] _ in
            MainActor.assumeIsolated {
                self?.processClock()
                self?.refresh()
            }
        }
        timer.tolerance = 0.1
        cueTimer = timer
        RunLoop.main.add(timer, forMode: .common)
    }

    private func reconcile(ask: Bool) async {
        processClock()
        guard !DesktopSession.isolated else { return }
        authorization = await center.notificationSettings().authorizationStatus
        if ask && authorization == .notDetermined {
            do { _ = try await center.requestAuthorization(options: [.alert, .sound]); authorizationError = nil }
            catch { authorizationError = error.localizedDescription }
            authorization = await center.notificationSettings().authorizationStatus
        }
        guard store.isAvailable else { return }
        let existing = await center.pendingNotificationRequests()
        let sent = await center.deliveredNotifications()
        let snapshot = store.notes
        let all = snapshot.flatMap(AlertEvent.events)
        let dates = Dictionary(uniqueKeysWithValues: all.map { ($0.key, $0.date) })
        let wanted = allowed ? all.filter { $0.date > Date() }.sorted { $0.date < $1.date } : []
        let keys = Set(wanted.map(\.key))
        let stale = existing.map(\.identifier).filter { $0.hasPrefix(prefix) && !keys.contains($0) }
        if !stale.isEmpty { center.removePendingNotificationRequests(withIdentifiers: stale) }
        let outdated = sent.compactMap { item -> String? in
            let request = item.request
            guard request.identifier.hasPrefix(prefix) else { return nil }
            if privateMode || dates[request.identifier]?.timeIntervalSince1970 != request.content.userInfo["date"] as? Double {
                return request.identifier
            }
            return nil
        }
        if !outdated.isEmpty { center.removeDeliveredNotifications(withIdentifiers: outdated) }
        let byID = Dictionary(uniqueKeysWithValues: existing.map { ($0.identifier, $0) })
        var accepted = Set<String>()
        var failures: [UUID: String] = [:]
        for event in wanted {
            guard event.date > Date(), let note = store.note(event.id),
                  AlertEvent.events(for: note).contains(event) else { continue }
            let title = "HangNotes · " + event.title
            let body = privateMode ? localized("请在 HangNotes 中查看", "Open HangNotes to view") : String(note.title.prefix(200))
            if let old = byID[event.key], old.content.body == body, old.content.title == title,
               old.content.userInfo["date"] as? Double == event.date.timeIntervalSince1970 {
                accepted.insert(event.key)
                continue
            }
            let content = UNMutableNotificationContent()
            content.title = title
            content.body = body
            content.sound = .default
            content.userInfo = ["noteID": event.id.uuidString, "date": event.date.timeIntervalSince1970]
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: max(1, event.date.timeIntervalSinceNow), repeats: false)
            do {
                try await center.add(UNNotificationRequest(identifier: event.key, content: content, trigger: trigger))
                accepted.insert(event.key)
            } catch {
                center.removePendingNotificationRequests(withIdentifiers: [event.key])
                failures[event.id] = localized("通知安排失败。", "Could not schedule notification.") + error.localizedDescription
            }
        }
        scheduled = accepted
        errors = failures
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        await MainActor.run {
            self.processClock()
            self.refresh()
            return self.privateMode ? [] : [.banner, .list, .sound]
        }
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        guard let value = response.notification.request.content.userInfo["noteID"] as? String,
              let id = UUID(uuidString: value) else { return }
        await MainActor.run { self.open?(id) }
    }
}

struct ReminderControls: View {
    let id: UUID
    @ObservedObject var store: NoteStore
    @ObservedObject var reminders: Reminders
    var showStatus = true

    var body: some View {
        if let note = store.note(id), note.active {
            Toggle(localized("一次性提醒", "One-Time Reminder"), isOn: Binding(get: { store.note(id)?.reminder != nil }, set: { enabled in
                set(enabled ? Date().addingTimeInterval(600) : nil, ask: enabled)
            }))
            .disabled(note.text.isEmpty)
            if let date = note.reminder {
                DatePicker(localized("日期和时间", "Date and Time"), selection: Binding(get: { store.note(id)?.reminder ?? date }, set: { set($0) }),
                           displayedComponents: [.date, .hourAndMinute])
            }
            TimePresets { set($0,ask:true) }.disabled(note.text.isEmpty)
            if showStatus { AlertStatus(note: note, reminders: reminders) }
        }
    }

    private func set(_ date: Date?, ask: Bool = false) {
        store.update(id, immediate: true) { $0.reminder = date }
        reminders.update(requestAccess: ask)
    }
}
