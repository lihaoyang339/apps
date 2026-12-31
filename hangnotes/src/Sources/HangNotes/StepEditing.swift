import Foundation
import Combine

struct StepDraft: Equatable {
    var parent: UUID?
    var text = ""

    // Keep single-line titles literal. Strip common list markers only for a pasted list.
    var lines: [String] {
        let rows = text.components(separatedBy: .newlines)
            .map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        guard rows.count > 1 else { return rows }
        return rows.map { row in
            let clean = row.replacingOccurrences(of: #"^(?:[-*•·]|\d{1,3}[.)、])\s+"#, with: "", options: .regularExpression)
            return clean.isEmpty ? row : clean
        }
    }
}

extension Subtask {
    static let capacity = 5

    static func find(_ id:UUID, in nodes:[Subtask]) -> Subtask? {
        for node in nodes {
            if node.id == id { return node }
            if let child=find(id,in:node.children) { return child }
        }
        return nil
    }

    static func shift(_ id:UUID, by delta:Int, in nodes:inout [Subtask]) -> Bool {
        if let i=nodes.firstIndex(where:{ $0.id == id }) {
            guard (delta == 1 || delta == -1), nodes.indices.contains(i+delta) else { return false }
            nodes.swapAt(i,i+delta)
            return true
        }
        for i in nodes.indices {
            if shift(id,by:delta,in:&nodes[i].children) { return true }
        }
        return false
    }
}

extension Note {
    func remainingSteps(under parent:UUID?) -> Int {
        guard let parent else { return max(0,Subtask.capacity-subtaskItems.count) }
        guard let item=Subtask.find(parent,in:subtaskItems) else { return 0 }
        return max(0,Subtask.capacity-item.children.count)
    }
}

@MainActor
final class StepDrafts: ObservableObject {
    @Published private(set) var pending: [UUID:StepDraft] = [:]

    func set(_ value:StepDraft?, for id:UUID) {
        pending[id] = value
    }

    @discardableResult
    func submit(_ id:UUID, to store:NoteStore) -> Bool {
        guard let draft=pending[id], !draft.lines.isEmpty,
              store.addSteps(to:id,parentID:draft.parent,titles:draft.lines) else { return false }
        pending[id]=nil
        return true
    }
}
