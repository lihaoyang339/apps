import AppKit
import SwiftUI

@MainActor
enum LineMark {
    static let template: NSImage = {
        let local = URL(fileURLWithPath: FileManager.default.currentDirectoryPath).appendingPathComponent("Resources/LineMark.svg")
        let file = Bundle.main.url(forResource: "LineMark", withExtension: "svg") ?? local
        let image = NSImage(contentsOf: file) ?? NSImage(systemSymbolName: "note", accessibilityDescription: nil)!
        image.cacheMode = .never
        image.isTemplate = true
        image.size = NSSize(width: 20, height: 16.32)
        image.accessibilityDescription = "HangNotes"
        return image
    }()

    static func confirmation(_ alert: NSAlert, action: String) {
        let cancel = alert.addButton(withTitle: localized("取消", "Cancel"))
        let confirm = alert.addButton(withTitle: action)
        confirm.hasDestructiveAction = true
        confirm.keyEquivalent = ""
        alert.window.defaultButtonCell = cancel.cell as? NSButtonCell
        cancel.keyEquivalent = "\u{1b}"
    }

    static func alert() -> NSAlert {
        let alert = NSAlert()
        guard let icon = template.copy() as? NSImage else { return alert }
        icon.size = NSSize(width: 56, height: 45.68)
        alert.icon = icon
        return alert
    }
}

@MainActor
final class NotesWindow: NSWindow {
    weak var store: NoteStore?
    weak var workspace: WorkspaceState?

    override func sendEvent(_ event: NSEvent) {
        // After a popover closes the window itself can be first responder.
        if event.type == .keyDown, firstResponder === self, attachedSheet == nil,
           event.modifierFlags.intersection([.command,.shift,.option,.control]).isEmpty,
           let workspace, let draft=workspace.pendingBlank, draft == workspace.selected,
           !workspace.settings, !workspace.selecting {
            if event.keyCode == 53 {
                workspace.commands.send(.keepDraft)
                return
            }
            if [36,76].contains(event.keyCode), let note=store?.note(draft), !note.text.isEmpty, !note.blankDraft {
                workspace.commands.send(.hangDraft)
                return
            }
        }
        super.sendEvent(event)
    }

    override func performKeyEquivalent(with event:NSEvent) -> Bool {
        let keys = event.modifierFlags.intersection([.command,.shift,.option,.control])
        if keys == .command, event.charactersIgnoringModifiers?.lowercased() == "z",
           attachedSheet == nil, !(firstResponder is NSTextView), let store, store.canUndo {
            store.undo()
            return true
        }
        return super.performKeyEquivalent(with:event)
    }
}

struct WorkspaceBrand: View {
    let theme: StudioTheme
    var body: some View {
        HStack(spacing: 8) {
            Image(nsImage: LineMark.template).renderingMode(.template)
                .resizable().frame(width: 27, height: 22).foregroundStyle(theme.ink)
                .accessibilityHidden(true)
            Text("HangNotes").font(.system(size: 19, weight: .semibold)).tracking(-0.6)
        }.accessibilityElement(children: .combine)
    }
}
