import AppKit
import SwiftUI
import UniformTypeIdentifiers

enum Attachment {
    static func url(_ string: String) -> URL? {
        guard let u = URL(string: string.trimmingCharacters(in: .whitespacesAndNewlines)) else { return nil }
        if u.isFileURL, (u.host ?? "").isEmpty || u.host == "localhost", u.path.hasPrefix("/") { return u.standardizedFileURL }
        guard ["http","https"].contains(u.scheme?.lowercased() ?? ""), !(u.host ?? "").isEmpty else { return nil }
        return u
    }

    private static let webDetector = try? NSDataDetector(types:NSTextCheckingResult.CheckingType.link.rawValue)

    static func sharedURL(_ text:String) -> URL? {
        let raw = text.trimmingCharacters(in:.whitespacesAndNewlines)
        let candidate = raw.lowercased().hasPrefix("www.") ? "https://" + raw : raw
        if !candidate.contains(where:\.isWhitespace), let url=url(candidate), !url.isFileURL { return url }
        // Shared documents often arrive as a title and a single URL on separate lines.
        guard !raw.isEmpty, let detector=webDetector else { return nil }
        let matches=detector.matches(in:raw,range:NSRange(raw.startIndex...,in:raw)).compactMap { match -> URL? in
            guard let range=Range(match.range,in:raw), let u=url(String(raw[range])), !u.isFileURL else { return nil }
            return u
        }
        return matches.count == 1 ? matches.first : nil
    }

    static func title(_ url: URL) -> String {
        if url.isFileURL { return url.lastPathComponent.isEmpty ? url.path : url.lastPathComponent }
        return (url.host ?? "") + (url.path.count > 1 ? url.path : "")
    }

    // Show extra context only when the compact titles would collide.
    static func title(_ url:URL, among links:[URL]) -> String {
        let name=title(url)
        guard links.contains(where:{ $0 != url && title($0)==name }) else { return name }
        if url.isFileURL {
            let folder=url.deletingLastPathComponent()
            let parent=folder.lastPathComponent
            let repeated=links.contains { $0 != url && title($0)==name && $0.deletingLastPathComponent().lastPathComponent==parent }
            return name+"  ·  "+(repeated ? folder.path : parent)
        }
        let parts=URLComponents(url:url,resolvingAgainstBaseURL:false)
        let peers=links.filter { $0 != url && title($0)==name }
        if let field=parts?.queryItems?.first(where:{ item in
            peers.allSatisfy { !((URLComponents(url:$0,resolvingAgainstBaseURL:false)?.queryItems ?? []).contains(item)) }
        }), let value=field.value, !value.isEmpty {
            let short=value.count>14 ? "…"+value.suffix(6) : value
            return name+"  ·  "+field.name+"="+short
        }
        if let fragment=url.fragment, peers.allSatisfy({ $0.fragment != fragment }) { return name+"  #"+fragment }
        return url.absoluteString
    }

    @MainActor static func open(_ source:URL, store:NoteStore, reveal:Bool=false) {
        guard let original=url(source.absoluteString) else { return }
        store.launches.start(original) {
            if original.isFileURL {
                return await store.fileReferences.withOpenAccess(to:original) { file in
                    let decision=await Task.detached(priority:.userInitiated) { disposition(file) }.value
                    guard decision != .missing else {
                        store.warn(localized("文件已移动或无法访问，请在回形针菜单中重新关联。","File unavailable. Use the paperclip to relink it."))
                        return false
                    }
                    if reveal || decision == .showInFinder {
                        NSWorkspace.shared.activateFileViewerSelecting([file])
                        return true
                    }
                    return await launch(file,store:store)
                }
            }
            return await launch(original,store:store)
        }
    }

    private enum Disposition { case missing, showInFinder, open }

    private static func disposition(_ url:URL) -> Disposition {
        var dir:ObjCBool=false
        guard FileManager.default.fileExists(atPath:url.path,isDirectory:&dir) else { return .missing }
        let path=url.resolvingSymlinksInPath()
        let type=try? path.resourceValues(forKeys:[.contentTypeKey]).contentType
        if type?.conforms(to:.executable) == true || type?.conforms(to:.application) == true ||
            type?.conforms(to:.script) == true || (!dir.boolValue && FileManager.default.isExecutableFile(atPath:path.path)) ||
            ["app","command","pkg","workflow","scpt","terminal","webloc","url","inetloc"].contains(path.pathExtension.lowercased()) {
            return .showInFinder
        }
        return .open
    }

    @MainActor private static func launch(_ url:URL,store:NoteStore) async -> Bool {
        do {
            _ = try await NSWorkspace.shared.open(url,configuration:NSWorkspace.OpenConfiguration())
            return true
        } catch {
            store.warn(url.isFileURL ? localized("无法打开文件，请尝试在访达中显示。","Cannot open file. Try Show in Finder.") :
                localized("无法打开网址，请检查链接后重试。","Could not open link. Check the address and retry."))
            return false
        }
    }

    static func openLabel(_ links:[URL]) -> String {
        if links.count == 1, let url=links.first {
            return localized("打开 \(title(url))","Open \(title(url))")
        }
        return localized("选择要打开的附件（\(links.count)）","Choose a link (\(links.count))")
    }

    @MainActor static func follow(_ links:[URL],store:NoteStore) {
        guard !links.isEmpty else { return }
        if links.count == 1 { open(links[0],store:store); return }
        let menu=NSMenu()
        let target=LinkTarget(store:store)
        for (index,url) in links.enumerated() {
            let name=title(url,among:links)
            let label=name.count>78 ? name.prefix(44)+"…"+name.suffix(33) : name[...]
            let item=NSMenuItem(title:"\(index+1)  "+label,action:#selector(LinkTarget.activate(_:)),keyEquivalent:"")
            item.representedObject=url
            item.toolTip=url.isFileURL ? url.path : url.absoluteString
            item.image=NSImage(systemSymbolName:url.isFileURL ? "doc" : "link",accessibilityDescription:nil)
            item.target=target
            menu.addItem(item)
        }
        withExtendedLifetime(target) { _=menu.popUp(positioning:nil,at:NSEvent.mouseLocation,in:nil) }
    }

    @MainActor static func receive(_ providers: [NSItemProvider], id: UUID, store: NoteStore, step:UUID?=nil) -> Bool {
        let candidates = providers.filter { p in
            [UTType.fileURL, .url, .plainText].contains { p.hasItemConformingToTypeIdentifier($0.identifier) }
        }
        for provider in candidates {
            guard let type = [UTType.fileURL, .url, .plainText].first(where: { provider.hasItemConformingToTypeIdentifier($0.identifier) }) else { continue }
            provider.loadDataRepresentation(forTypeIdentifier: type.identifier) { data, _ in
                let raw = data.flatMap { data in
                    type == .plainText ? String(data: data, encoding: .utf8) :
                        URL(dataRepresentation: data, relativeTo: nil)?.absoluteString
                }
                DispatchQueue.main.async {
                    if let raw, let u = type == .plainText ? sharedURL(raw) : url(raw) {
                        store.attach(u,to:id,step:step)
                    }
                    else { store.warn(localized("请拖入文件、文件夹或网页链接", "Drop a file, folder or web link")) }
                }
            }
        }
        return !candidates.isEmpty
    }
}

@MainActor
private final class LinkTarget: NSObject {
    let store:NoteStore
    init(store:NoteStore) { self.store=store }
    @objc func activate(_ sender:NSMenuItem) {
        if let url=sender.representedObject as? URL { Attachment.open(url,store:store) }
    }
}

extension NoteStore {
    private func setLinks(_ urls:[URL], noteID:UUID, step:UUID?) {
        let paths = urls.isEmpty ? nil : urls.map(\.absoluteString)
        update(noteID,immediate:true) { note in
            if let step {
                var items=note.subtaskItems
                Self.modify(step,in:&items) { $0.attachments=paths }
                note.subtasks=items
            } else {
                note.attachments=paths
                if note.text.isEmpty, let first=urls.first { note.text=Attachment.title(first) }
            }
        }
    }

    func attach(_ url:URL,to id:UUID,step:UUID?=nil) {
        guard let note=note(id), note.active, let parsed=Attachment.url(url.absoluteString) else { return }
        if let step, Subtask.find(step,in:note.subtaskItems)==nil { return }
        let current=note.links(for:step)
        let remembered = !parsed.isFileURL || fileReferences.remember(url,for:parsed)
        guard !current.contains(parsed) else {
            if parsed.isFileURL && remembered { show(localized("已更新文件关联","File link refreshed")) }
            else { warn(localized("已有关联的附件","Already attached")) }
            return
        }
        setLinks(current+[parsed],noteID:id,step:step)
        if remembered {
            show(step == nil ? localized("已关联，点便签正文打开","Linked. Click the note text to open.") :
                localized("已关联，点子任务名称打开","Linked. Click the step name to open."),seconds:2.6)
        } else { warn(localized("已保存路径，重新打开时可能需要授权。","Path saved. You may need to relink this file later.")) }
    }

    func relink(_ old:URL,to replacement:URL,in id:UUID,step:UUID?=nil) {
        guard let note=note(id),note.active,let target=Attachment.url(replacement.absoluteString),target.isFileURL else { return }
        let current=note.links(for:step)
        guard current.contains(old) else { return }
        guard old==target || !current.contains(target) else {
            warn(localized("已关联该文件","File already linked"))
            return
        }
        guard fileReferences.remember(replacement,for:target) else {
            warn(localized("无法关联所选文件，原关联已保留。","Unable to link the file. Existing link kept."))
            return
        }
        setLinks(current.map { $0==old ? target : $0 },noteID:id,step:step)
        if !hasPendingWrites { fileReferences.prune(notes) }
        show(localized("已重新关联","File relinked"))
    }

    func detach(_ url:URL,from id:UUID,step:UUID?=nil) {
        guard let note=note(id),note.active else { return }
        let current=note.links(for:step)
        guard current.contains(url) else { return }
        setLinks(current.filter { $0 != url },noteID:id,step:step)
        if !hasPendingWrites { fileReferences.prune(notes) }
        show(localized("已移除关联，原件保留","Unlinked. Original kept."))
    }
}

struct AttachmentDrop: ViewModifier {
    let id: UUID
    @ObservedObject var store: NoteStore
    var step:UUID? = nil
    var enabled = true
    @State private var targeted = false
    @Environment(\.noteMotion) private var motion
    @Environment(\.colorScheme) private var scheme
    func body(content: Content) -> some View {
        content.overlay {
            if targeted {
                let theme = StudioTheme.resolve(scheme)
                RoundedRectangle(cornerRadius:10).fill(theme.accentSoft.opacity(0.36))
                    .overlay { RoundedRectangle(cornerRadius:10).strokeBorder(theme.accent,style:StrokeStyle(lineWidth:1.5,dash:[6,4])) }
                    .overlay {
                        Label(step == nil ? localized("松开以关联附件","Drop to link") : localized("关联到此步骤","Link to step"), systemImage:"paperclip")
                            .font(.system(size:12,weight:.medium)).foregroundStyle(theme.onAccent)
                            .padding(.horizontal,11).padding(.vertical,6).background(theme.accent,in:.capsule)
                    }.allowsHitTesting(false)
            }
        }
        .animation(motion == 0 ? nil : .easeOut(duration:0.12),value:targeted)
        .onDrop(of: enabled ? [UTType.fileURL, .url, .plainText] : [], isTargeted: $targeted) { Attachment.receive($0,id:id,store:store,step:step) }
    }
}

struct LinkButton: View {
    let note:Note
    @ObservedObject var store:NoteStore
    let theme:StudioTheme
    var step:UUID? = nil
    @State private var visible=false
    private var links:[URL] { note.links(for:step) }
    private var label:String { step == nil ? localized("关联文件或链接","Link a file or URL") : localized("关联到子任务","Link to subtask") }

    var body:some View {
        Button {
            if NSApp.keyWindow?.firstResponder is NativeEditor.TextView {
                NSApp.keyWindow?.makeFirstResponder(nil)
            }
            visible.toggle()
        } label: {
            HStack(spacing:4) {
                Image(systemName:"paperclip").font(.system(size:13,weight:.medium)).frame(width:13)
                if step == nil && !links.isEmpty { Text("\(links.count)").monospacedDigit() }
            }
        }.buttonStyle(StudioButtonStyle(theme:theme,tone:step == nil ? .outline : links.isEmpty ? .quiet : .tinted,compact:true))
        .accessibilityLabel(step.flatMap { Subtask.find($0,in:note.subtaskItems) }.map { label+" · "+$0.text } ?? label)
        .help(label)
        .popover(isPresented:$visible,arrowEdge:step == nil ? .bottom : .leading) {
            VStack(alignment:.leading,spacing:12) {
                HStack {
                    Text(label).font(.headline)
                    Spacer()
                    Button { visible=false } label: { Image(systemName:"xmark") }
                        .buttonStyle(StudioButtonStyle(theme:theme,tone:.quiet,compact:true))
                        .focusable(false)
                        .accessibilityLabel(localized("关闭","Close"))
                }
                AttachmentsView(note:note,store:store,step:step,quick:true)
            }.padding(16).frame(width:392)
                .background(theme.surface)
                .foregroundStyle(theme.ink)
                .fixedSize(horizontal:false,vertical:true)
                .modifier(AttachmentDrop(id:note.id,store:store,step:step))
                .onChange(of:links.count) { old,new in if new>old { visible=false } }
                .onExitCommand { visible=false }
        }
    }
}

struct AttachmentsView: View {
    let note: Note
    @ObservedObject var store: NoteStore
    var step:UUID? = nil
    private var links:[URL] { note.links(for:step) }
    var quick=false
    @Environment(\.dismiss) private var dismiss
    @State private var typing = false
    @State private var address = ""
    @Environment(\.colorScheme) private var scheme
    @FocusState private var focus: Bool
    private var theme: StudioTheme { .resolve(scheme) }
    var body: some View {
        VStack(alignment: .leading, spacing: 9) {
            if quick || typing {
                HStack(spacing:8) {
                    HStack(spacing:6) {
                        Image(systemName:"link").foregroundStyle(theme.secondary)
                        TextField(localized("粘贴网址或共享文档链接","Paste a web or shared document link"),text:$address)
                            .textFieldStyle(.plain)
                            .onSubmit(addLink)
                            .focused($focus)
                            .task {
                                await Task.yield()
                                if !Task.isCancelled { focus=true }
                            }
                            .onExitCommand {
                                if quick { dismiss() }
                                else { typing=false; address="" }
                            }
                    }
                    .padding(.horizontal,9).frame(height:33)
                    .background(theme.raised,in:.rect(cornerRadius:8))
                    .overlay { RoundedRectangle(cornerRadius:8).strokeBorder(focus ? theme.accent:theme.line) }
                    Button(localized("添加","Add"),action:addLink)
                        .buttonStyle(StudioButtonStyle(theme:theme,tone:.primary)).disabled(webLink == nil)
                }
                if let webLink {
                    Text(Attachment.title(webLink)).lineLimit(1).truncationMode(.middle).font(.caption).foregroundStyle(theme.secondary)
                } else if !address.isEmpty {
                    Text(localized("请粘贴一个 http 或 https 链接","Paste one http or https link")).font(.caption).foregroundStyle(theme.caution)
                }
            }
            HStack(spacing:8) {
                Button { choose() } label: { Label(localized("关联文件或文件夹","Link File or Folder"),systemImage:"folder") }
                if quick {
                    Text(localized("或直接拖入","Or drop here")).foregroundStyle(theme.secondary).font(.callout)
                } else {
                    Button(typing ? localized("取消","Cancel") : localized("添加链接","Add Link")) { typing.toggle() }
                }
            }.buttonStyle(StudioButtonStyle(theme:theme,compact:true))
            if !links.isEmpty {
                if quick && links.count>4 { ScrollView { references }.frame(height:150) }
                else { references }
            }
        }
        .defaultFocus($focus,true)
        .frame(maxWidth:.infinity,alignment:.leading).contentShape(Rectangle())
    }
    private var references:some View {
        VStack(spacing:6) {
            ForEach(links, id: \.self) { url in
                HStack {
                    Button { Attachment.open(url, store: store) } label: {
                        HStack(spacing:5) {
                            Label(Attachment.title(url,among:links), systemImage: url.isFileURL ? "doc" : "link").lineLimit(1).truncationMode(.middle)
                            OpenIndicator(launches:store.launches,links:[url])
                        }
                    }.buttonStyle(.link).help(url.absoluteString)
                    Spacer()
                    if url.isFileURL {
                        Button(localized("重新关联","Relink")) { choose(replacing:url) }
                            .buttonStyle(StudioButtonStyle(theme:theme,tone:.quiet,compact:true))
                        Button { Attachment.open(url,store:store,reveal:true) } label: { Image(systemName:"folder") }
                            .buttonStyle(StudioButtonStyle(theme:theme,tone:.quiet,compact:true))
                            .help(localized("在访达中显示","Show in Finder")).accessibilityLabel(localized("在访达中显示","Show in Finder"))
                    }
                    Button {
                        store.detach(url,from:note.id,step:step)
                    } label: { Image(systemName:"xmark.circle") }
                        .buttonStyle(StudioButtonStyle(theme:theme,tone:.quiet,compact:true))
                        .help(localized("移除关联，保留原件","Unlink without deleting the file"))
                        .accessibilityLabel(localized("移除关联 \(Attachment.title(url,among:links))", "Unlink \(Attachment.title(url,among:links))"))
                }
            }
        }
    }
    private var webLink: URL? {
        Attachment.sharedURL(address)
    }
    private func addLink() {
        guard let webLink else { return }
        store.attach(webLink,to:note.id,step:step)
        address = ""
        typing = false
    }
    private func choose(replacing old:URL? = nil) {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = true
        panel.allowsMultipleSelection = old == nil
        if let old { panel.message=localized("重新关联「\(Attachment.title(old))」","Relink \(Attachment.title(old))") }
        guard let window=NSApp.keyWindow else { return }
        panel.beginSheetModal(for:window) { result in
            guard result == .OK else { return }
            if let old, let url=panel.url { store.relink(old,to:url,in:note.id,step:step) }
            else { for url in panel.urls { store.attach(url,to:note.id,step:step) } }
        }
    }
}
