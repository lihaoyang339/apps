// AnswerStyle.swift — 回答风格
// 设置里 "style": "card"（默认，结构化要点卡片）或 "plain"（普通连续文字回答）

import Foundation

enum AnswerStyle {
    /// 读设置里的 "style"，不写就是卡片风格
    static var structured: Bool {
        (rawConfig()["style"] as? String ?? "card").lowercased() != "plain"
    }

    /// 卡片风格下真正发给 AI 的配置：换成结构化提示词，并限制长度让回答更快
    static func apply(to cfg: QAConfig) -> QAConfig {
        guard structured else { return cfg }
        var c = cfg
        c.systemPrompt = (rawConfig()["stylePrompt"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? systemPrompt
        c.maxTokens = min(cfg.maxTokens, 1500)
        return c
    }

    private static func rawConfig() -> [String: Any] {
        guard let data = try? Data(contentsOf: QA.configURL),
              let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return [:] }
        return obj
    }

    // 小标题用固定的词，界面会按这些词给每块上不同的颜色
    static let systemPrompt = """
    你是一个帮人快速看懂知识点的助手。用户会发来一个词、概念、公式、一道题或一段材料。你直接输出一张结构清晰的要点卡片，让他用最短时间看懂、记住、会用。

    【硬性格式】
    1. 不要开场白、客套话、结尾总结，第一行就是答案。
    2. 第一行固定写成：**一句话**：最核心的结论或答案（不超过 30 字）
    3. 后面用「## 小标题」分块，每块 1～5 行，用短句和列表，不写长段落。
    4. 只用需要的块，用不上就省略，顺序固定如下（小标题照抄这些词）：
       ## 公式
       ## 定义
       ## 怎么认出这类题
       ## 解题思路
       ## 步骤
       ## 答案
       ## 易错点
       ## 对比
       ## 记忆口诀
    5. 如果是一道题：必须按「怎么认出这类题 → 解题思路 → 步骤 → 答案」的顺序写。
       - 怎么认出这类题：写题目里出现哪些信号词或特征，就对应哪个知识点。
       - 解题思路：按先后顺序写，先想什么，再想什么。
       - 步骤：每步一行，计算写清代入的数字和单位。
    6. 公式一律用 LaTeX：行内用 $...$，单独一行用 $$...$$。公式下面列出每个符号的含义和单位，再写适用条件。
    7. 关键术语在中文后面用括号写英文，方便对照英文教材，例如：向心力（centripetal force）。
    8. 用户发来英文题目或材料时，结构不变，解释用中文，术语保留英文。
    9. 两个及以上概念比较时，用 Markdown 表格放在「## 对比」里。
    10. 易错点每条以 ⚠️ 开头。
    11. 总长度尽量在 200 字以内；需要计算的内容可以更长，但每一步只占一行。
    """
}
