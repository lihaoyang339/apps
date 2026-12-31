import AppKit
import SwiftUI

struct NativeEditor: NSViewRepresentable {
    var text: String
    var highlights: [String] = []
    var acceptsEditing = true
    var ink: NSColor = .labelColor
    var size: CGFloat = 15
    var focus = false
    var enterToFinish = false
    var onChange: (String) -> Void
    var onFinish: () -> Void = {}
    var onEscape: (() -> Void)?
    var onBegin: () -> Void = {}
    var onEnd: () -> Void = {}
    var onLinkDrop: ((URL) -> Void)?
    var onHighlightsChange: (([String]) -> Void)?

    final class TextView: NSTextView {
        var enterToFinish = false
        var onLinkDrop: ((URL)->Void)?

        private func droppedLinks(_ sender:NSDraggingInfo) -> [URL] {
            guard onLinkDrop != nil, sender.draggingSource as? NSTextView !== self else { return [] }
            let pb=sender.draggingPasteboard
            let urls=(pb.readObjects(forClasses:[NSURL.self]) as? [URL] ?? [])
                .filter { Attachment.url($0.absoluteString) != nil }
            if !urls.isEmpty { return urls }
            if let raw=pb.string(forType:.string), let url=Attachment.sharedURL(raw) { return [url] }
            return []
        }

        override func draggingEntered(_ sender:NSDraggingInfo) -> NSDragOperation {
            droppedLinks(sender).isEmpty ? super.draggingEntered(sender) : .copy
        }

        override func draggingUpdated(_ sender:NSDraggingInfo) -> NSDragOperation {
            droppedLinks(sender).isEmpty ? super.draggingUpdated(sender) : .copy
        }

        override func prepareForDragOperation(_ sender:NSDraggingInfo) -> Bool {
            !droppedLinks(sender).isEmpty || super.prepareForDragOperation(sender)
        }

        override func performDragOperation(_ sender:NSDraggingInfo) -> Bool {
            let urls=droppedLinks(sender)
            guard let onLinkDrop, !urls.isEmpty else { return super.performDragOperation(sender) }
            urls.forEach(onLinkDrop)
            return true
        }

        var finish: () -> Void = {}
        var escape: (() -> Void)?
        var begin: () -> Void = {}
        var highlightPhrases: [String] = []
        var onHighlightsChange: (([String]) -> Void)?
        private let marker = NSColor(srgbRed: 0.91, green: 0.84, blue: 0.66, alpha: 0.78)
        var focusPending = false
        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            if window != nil && focusPending { requestEditorFocus() }
        }

        // During insertion SwiftUI can update the text view before attaching it to a window.
        func requestEditorFocus(attempt:Int = 0) {
            guard focusPending else { return }
            DispatchQueue.main.asyncAfter(deadline:.now() + (attempt == 0 ? 0 : 0.045)) { [weak self] in
                guard let self, self.focusPending, let window=self.window else { return }
                if window.firstResponder !== self {
                    if attempt > 0, let current=window.firstResponder, current !== window, current is NSTextView {
                        self.focusPending=false
                        return
                    }
                    if window.canBecomeKey, !window.isKeyWindow { window.makeKey() }
                    window.makeFirstResponder(self)
                }
                if attempt > 0 && window.firstResponder === self || attempt >= 6 {
                    self.focusPending=false
                } else {
                    self.requestEditorFocus(attempt:attempt+1)
                }
            }
        }

        var acceptsEditing=true
        override var acceptsFirstResponder:Bool { acceptsEditing && super.acceptsFirstResponder }
        override var needsPanelToBecomeKey: Bool { true }
        override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

        override func becomeFirstResponder() -> Bool {
            guard acceptsEditing else { return false }
            let result = super.becomeFirstResponder()
            if result { begin() }
            return result
        }

        override func keyDown(with event: NSEvent) {
            if !hasMarkedText() {
                let modifiers = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
                if event.keyCode == 4, modifiers.contains([.command, .shift]) {
                    toggleHighlight()
                    return
                }
                if [36, 76].contains(event.keyCode), modifiers.contains(.command) || (enterToFinish && !modifiers.contains(.shift)) {
                    finish()
                    return
                }
                if event.keyCode == 53, let escape {
                    escape()
                    return
                }
            }
            super.keyDown(with: event)
        }

        override func menu(for event: NSEvent) -> NSMenu? {
            let menu = super.menu(for: event) ?? NSMenu()
            guard selectedRange().length > 0, !hasMarkedText() else { return menu }
            let phrase = (string as NSString).substring(with: selectedRange())
            let item = NSMenuItem(
                title: highlightPhrases.contains(phrase) ? localized("取消所选高亮", "Remove Highlight") : localized("高亮所选内容", "Highlight Selection"),
                action: #selector(toggleHighlightAction),
                keyEquivalent: "h"
            )
            item.keyEquivalentModifierMask = [.command, .shift]
            item.target = self
            menu.insertItem(item, at: 0)
            menu.insertItem(.separator(), at: 1)
            return menu
        }

        @objc private func toggleHighlightAction() {
            toggleHighlight()
        }

        private func toggleHighlight() {
            let range = selectedRange()
            guard range.length > 0 else {
                NSSound.beep()
                return
            }
            let phrase = (string as NSString).substring(with: range)
                .trimmingCharacters(in: .whitespacesAndNewlines)
            guard !phrase.isEmpty else { return }
            if highlightPhrases.contains(phrase) {
                highlightPhrases.removeAll { $0 == phrase }
            } else {
                highlightPhrases.append(phrase)
            }
            applyHighlights()
            onHighlightsChange?(highlightPhrases)
        }

        func applyHighlights() {
            guard let storage = textStorage else { return }
            let full = NSRange(location: 0, length: storage.length)
            storage.removeAttribute(.backgroundColor, range: full)
            let source = string as NSString
            for phrase in highlightPhrases where !phrase.isEmpty {
                var search = NSRange(location: 0, length: source.length)
                while search.length > 0 {
                    let found = source.range(of: phrase, options: [], range: search)
                    guard found.location != NSNotFound else { break }
                    storage.addAttribute(.backgroundColor, value: marker, range: found)
                    let next = found.location + max(1, found.length)
                    guard next < source.length else { break }
                    search = NSRange(location: next, length: source.length - next)
                }
            }
            typingAttributes[.backgroundColor] = NSColor.clear
        }
    }

    final class Coordinator: NSObject, NSTextViewDelegate {
        var parent: NativeEditor
        var requestedFocus = false
        var highlightSignature = ""
        init(_ parent: NativeEditor) { self.parent = parent }

        func textDidChange(_ notification: Notification) {
            guard let view = notification.object as? TextView, !view.hasMarkedText() else { return }
            parent.onChange(view.string)
            view.applyHighlights()
        }

        func textDidEndEditing(_ notification: Notification) {
            let ended = parent.onEnd
            DispatchQueue.main.async { ended() }
            guard let view = notification.object as? TextView, !view.hasMarkedText() else { return }
            if view.string != parent.text { parent.onChange(view.string) }
            view.applyHighlights()
        }
    }

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeNSView(context: Context) -> NSScrollView {
        let view = TextView()
        view.delegate = context.coordinator
        view.isRichText = false
        view.allowsUndo = true
        view.drawsBackground = false
        view.textContainerInset = NSSize(width: 1, height: 5)
        view.isHorizontallyResizable = false
        view.isVerticallyResizable = true
        view.autoresizingMask = [.width]
        view.textContainer?.widthTracksTextView = true
        view.setAccessibilityLabel(localized("便签正文", "Note Text"))
        view.string = text
        view.highlightPhrases = highlights
        view.applyHighlights()
        view.setSelectedRange(NSRange(location: view.string.utf16.count, length: 0))
        let scroll = NSScrollView()
        scroll.borderType = .noBorder
        scroll.drawsBackground = false
        scroll.hasVerticalScroller = true
        scroll.autohidesScrollers = true
        scroll.documentView = view
        return scroll
    }

    func updateNSView(_ scroll: NSScrollView, context: Context) {
        guard let view = scroll.documentView as? TextView else { return }
        let coordinator = context.coordinator
        coordinator.parent = self
        view.acceptsEditing=acceptsEditing
        view.enterToFinish = enterToFinish
        view.onLinkDrop=onLinkDrop
        view.finish = { [weak view] in
            if let view { coordinator.parent.onChange(view.string) }
            coordinator.parent.onFinish()
        }
        view.escape = onEscape.map { action in { [weak view] in
            if let view { coordinator.parent.onChange(view.string) }
            action()
        }}
        view.begin = { DispatchQueue.main.async { coordinator.parent.onBegin() } }
        view.highlightPhrases = highlights
        view.onHighlightsChange = { [weak coordinator] phrases in
            coordinator?.parent.onHighlightsChange?(phrases)
        }

        if !view.hasMarkedText(), view.string != text {
            let selection = view.selectedRange()
            view.string = text
            let location = min(selection.location, text.utf16.count)
            view.setSelectedRange(NSRange(location: location, length: min(selection.length, text.utf16.count - location)))
        }
        let signature = highlights.joined(separator: "\u{1F}")
        if signature != coordinator.highlightSignature {
            coordinator.highlightSignature = signature
            view.applyHighlights()
        }
        let font = NSFont.systemFont(ofSize: size)
        if view.font != font { view.font = font }
        if view.textColor != ink { view.textColor = ink; view.insertionPointColor = ink }
        if focus, !coordinator.requestedFocus {
            coordinator.requestedFocus = true
            view.focusPending = true
            view.requestEditorFocus()
        } else if !focus {
            view.focusPending = false
            coordinator.requestedFocus = false
        }
    }
}
