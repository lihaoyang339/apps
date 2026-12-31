import Carbon
import Foundation

// System-wide shortcuts. The Carbon API needs no permission, so they work before Accessibility is
// granted, and they are the way in and out whenever the ring can't be relied on.
final class HotKeys {
    struct Shortcut {
        let key: Int
        let label: String
        let title: String
        let action: () -> Void
    }

    private(set) var shortcuts: [Shortcut] = []
    private(set) var failed: [String] = []
    private var refs: [EventHotKeyRef?] = []
    private static weak var shared: HotKeys?

    func register(_ list: [Shortcut]) {
        shortcuts = list
        Self.shared = self
        var type = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        InstallEventHandler(GetApplicationEventTarget(), { _, event, _ in
            var id = EventHotKeyID()
            GetEventParameter(event, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID), nil,
                              MemoryLayout<EventHotKeyID>.size, nil, &id)
            HotKeys.shared?.fire(Int(id.id))
            return noErr
        }, 1, &type, nil, nil)
        for (index, shortcut) in list.enumerated() {
            var ref: EventHotKeyRef?
            let id = EventHotKeyID(signature: OSType(0x41504F49), id: UInt32(index))
            let status = RegisterEventHotKey(UInt32(shortcut.key), UInt32(controlKey | optionKey), id, GetApplicationEventTarget(), 0, &ref)
            if status != noErr { failed.append("\(shortcut.label) (\(status))") }
            refs.append(ref)
        }
    }

    private func fire(_ index: Int) {
        guard shortcuts.indices.contains(index) else { return }
        shortcuts[index].action()
    }

    func unregister() {
        refs.forEach { if let ref = $0 { UnregisterEventHotKey(ref) } }
        refs = []
    }
}
