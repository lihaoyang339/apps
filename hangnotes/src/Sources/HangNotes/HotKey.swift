import AppKit
import Carbon

@MainActor
final class HotKey {
    private var reference: EventHotKeyRef?
    private var handler: EventHandlerRef?
    private let action: () -> Void

    init?(shortcut: Shortcut, action: @escaping () -> Void) {
        self.action = action
        var event = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        let status = InstallEventHandler(GetApplicationEventTarget(), { _, incoming, context in
            guard let incoming, let context else { return OSStatus(eventNotHandledErr) }
            var identifier = EventHotKeyID()
            guard GetEventParameter(incoming, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID),
                nil, MemoryLayout<EventHotKeyID>.size, nil, &identifier) == noErr,
                identifier.signature == 0x5045474E else { return OSStatus(eventNotHandledErr) }
            let key = Unmanaged<HotKey>.fromOpaque(context).takeUnretainedValue()
            DispatchQueue.main.async { key.action() }
            return noErr
        }, 1, &event, Unmanaged.passUnretained(self).toOpaque(), &handler)
        guard status == noErr,
              RegisterEventHotKey(shortcut.code, shortcut.modifiers, EventHotKeyID(signature: 0x5045474E, id: 1),
                                  GetApplicationEventTarget(), 0, &reference) == noErr else { return nil }
    }

    deinit {
        if let reference { UnregisterEventHotKey(reference) }
        if let handler { RemoveEventHandler(handler) }
    }

    static func shortcut(from event: NSEvent) -> Shortcut? {
        var flags: UInt32 = 0
        var title = ""
        for (flag, mask, name) in [
            (NSEvent.ModifierFlags.control, controlKey, "⌃"), (.option, optionKey, "⌥"),
            (.shift, shiftKey, "⇧"), (.command, cmdKey, "⌘")
        ] where event.modifierFlags.contains(flag) {
            flags |= UInt32(mask)
            title += name
        }
        guard event.modifierFlags.intersection([.command, .control, .option]).isEmpty == false,
              let key = event.characters(byApplyingModifiers: []), key.count == 1,
              key.unicodeScalars.allSatisfy({ CharacterSet.alphanumerics.contains($0) }) else { return nil }
        return Shortcut(code: UInt32(event.keyCode), modifiers: flags, label: title + key.uppercased())
    }
}
