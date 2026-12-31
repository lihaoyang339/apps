import Foundation
@main struct Check {
 @MainActor static func main() async {
    let engine = Local.shared
    engine.cpu = true
    let client = AIClient()
    var c = QAConfig()
    c.provider="openai"
    c.endpoint="http://127.0.0.1:51839/v1/chat/completions"
    c.model="mock"
    c.apiKey="mock"
    c.maxTokens=24
    c.systemPrompt="Answer with one number."
    for i in 0...1 {
        var output=""
        await withCheckedContinuation { (done:CheckedContinuation<Void,Never>) in
            client.stream(messages:[["role":"user","content":"secret","local":"1"],["role":"assistant","content":"ok","local":"1"],["role":"user","content":"2x+3=11. x=?" ]],config:c,onRoute:{label,_ in print(label)},onDelta:{output += $0},onDone:{done.resume()},onError:{print($0); done.resume()})
        }
        print(i,output)
    }
    engine.stop()
 }
}
