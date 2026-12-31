import Foundation
import Security

// Bookmarks grant local access. Never put them in a portable notes archive.
@MainActor
final class FileReferences {
    private let file: URL
    private var bookmarks: [String: Data]
    private let scoped: Bool
    init(directory: URL) {
        file = directory.appendingPathComponent("FileReferences.plist")
        bookmarks = (try? PropertyListDecoder().decode([String:Data].self,from:Data(contentsOf:file))) ?? [:]
        let task = SecTaskCreateFromSelf(nil)
        scoped = task.flatMap { SecTaskCopyValueForEntitlement($0,"com.apple.security.app-sandbox" as CFString,nil) as? Bool } ?? false
    }

    private func persist() throws {
        if bookmarks.isEmpty {
            if FileManager.default.fileExists(atPath:file.path) { try FileManager.default.removeItem(at:file) }
            return
        }
        try FileManager.default.createDirectory(at:file.deletingLastPathComponent(),withIntermediateDirectories:true)
        try PropertyListEncoder().encode(bookmarks).write(to:file,options:.atomic)
    }

    @discardableResult
    func remember(_ url: URL, for key: URL) -> Bool {
        guard url.isFileURL, key.isFileURL else { return false }
        do {
            let options: URL.BookmarkCreationOptions = scoped ? [.withSecurityScope,.securityScopeAllowOnlyReadAccess] : []
            let data = try url.bookmarkData(options:options,includingResourceValuesForKeys:nil,relativeTo:nil)
            let previous = bookmarks.updateValue(data, forKey:key.absoluteString)
            do { try persist() }
            catch {
                bookmarks[key.absoluteString] = previous
                return false
            }
            return true
        } catch { return false }
    }

    private nonisolated static func resolve(_ original:URL, data:Data?, scoped:Bool) -> (URL,Bool) {
        guard original.isFileURL, let data else { return (original,false) }
        var stale=false
        var options:URL.BookmarkResolutionOptions = [.withoutUI,.withoutMounting]
        if scoped { options.insert(.withSecurityScope) }
        guard let url=try? URL(resolvingBookmarkData:data,options:options,relativeTo:nil,bookmarkDataIsStale:&stale),
              url.isFileURL else { return (original,false) }
        return (url,stale)
    }

    func withOpenAccess(to original:URL, _ body:@MainActor (URL) async -> Bool) async -> Bool {
        let key=original.absoluteString
        let data=bookmarks[key]
        let (url,stale)=await Task.detached(priority:.userInitiated) { [scoped] in
            Self.resolve(original,data:data,scoped:scoped)
        }.value
        let granted=scoped && url.startAccessingSecurityScopedResource()
        // Keep the security scope until Launch Services has handed off the document.
        defer { if granted { url.stopAccessingSecurityScopedResource() } }
        if stale && bookmarks[key]==data { remember(url,for:original) }
        return await body(url)
    }

    func prune(_ notes:[Note]) {
        guard !bookmarks.isEmpty else { return }
        let retained=Set(notes.flatMap(\.allLinks).filter(\.isFileURL).map(\.absoluteString))
        let updated=bookmarks.filter { retained.contains($0.key) }
        guard updated.count != bookmarks.count else { return }
        bookmarks=updated
        try? persist()
    }
}
