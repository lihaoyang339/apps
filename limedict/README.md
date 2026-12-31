[← 应用目录 · All apps](https://github.com/lihaoyang339/apps)　 /　[网站详情 · Project page ↗](https://lihaoyang339.github.io/apps/limedict/)

# 青柠 · LimeDict

青柠是常驻后台的学习伴侣。遇到不会的题，选中题目，按 ⌥ Z。它会告诉你考了什么、第一步怎么想、哪一步最容易错。看完再按一次，接着做题，全程不用打开 AI 软件。

LimeDict waits in the background. Select a problem and press ⌥ Z to see what it tests, how to start and where mistakes creep in. Press again to return to the problem, without opening a separate AI app.

[**Mac 通用版 · Universal ↓**](https://github.com/lihaoyang339/apps/releases/download/apps-2026/limedict-2.0-macos-universal.zip)　 /　[源码 · Source](src/)

**Intel 或 Apple 芯片 Mac，macOS 13+ · 自备 API 密钥或本地模型**<br>
Intel or Apple silicon, macOS 13+ · your own API key or local model

需允许辅助功能读取选区。云端模式需自行配置服务和密钥，选中文字会发送至该服务。本地模式需另备 llama-server 与 Lime.gguf。下载包不带模型或密钥。

Grant Accessibility to read selections. Cloud mode sends the selected text to your configured service and requires your API key. Local mode needs llama-server and Lime.gguf. Models and keys are not bundled.

## 界面截图 · Screenshots

![选中一道题，按 ⌥ Z。青柠把题型、思路、步骤和易错点排在同一张卡里。图中使用示例问答，展示应用内置的讲解界面。 · Select a problem and press ⌥ Z. The card explains the concept, steps and likely mistake. This is the app’s actual panel with a sample question and answer.](cover.jpg)

选中一道题，按 ⌥ Z。青柠把题型、思路、步骤和易错点排在同一张卡里。图中使用示例问答，展示应用内置的讲解界面。

Select a problem and press ⌥ Z. The card explains the concept, steps and likely mistake. This is the app’s actual panel with a sample question and answer.

![看完答案，直接在下方追问「如果先打折再涨价呢？」这段示例对话用同一件外套，解释了为什么顺序变了，结果却一样。 · Ask a follow-up in the same panel. In this sample conversation, reversing the discount and the price rise gives the same result because the two multipliers commute.](screen-2.jpg)

看完答案，直接在下方追问「如果先打折再涨价呢？」这段示例对话用同一件外套，解释了为什么顺序变了，结果却一样。

Ask a follow-up in the same panel. In this sample conversation, reversing the discount and the price rise gives the same result because the two multipliers commute.

## 为什么做青柠 · Why I built it

做题卡住时，我最想知道的是「这题怎么想到要用这个知识点？」如果先切到聊天窗口、粘贴题目，再补一句「讲讲为什么」，原来的思路就断了。于是我把青柠放在后台。平时它只在菜单栏留一个图标，按下快捷键，讲解才出现。

比方说，先涨价 20% 再降价 20%，为什么没有回到原价？青柠会让你先看两次百分比的基数。原价 100 元，涨到 120 元后再降 20%，减掉的是 24 元。下次遇到类似的题，先问自己「这次的 20% 是谁的 20%？」

When I get stuck, my first question is often “How would I know which idea to use?” Pasting the problem into a chat and writing a prompt breaks my train of thought. LimeDict stays in the menu bar until I ask for help.

Take a 20% increase followed by a 20% discount. The first percentage applies to 100, the second to 120. The discount takes off 24, leaving 96. The next time I see a similar problem I know what to ask first. What amount is the percentage based on?

## 使用说明 · Getting started

解压后在同一目录运行 `Start.command` 来启动主程序和快捷键助手。首次启动会生成 `~/.limedict/config.json`，在这里配置服务和密钥。本地模式使用 LocModel 的 `llama-server` 和 `~/AI-Models/Lime.gguf`。在 `src` 运行 `bash build.sh` 可从源码构建。

Extract the whole ZIP and run `Start.command` to launch the menu bar app and its helper. Configure your provider in `~/.limedict/config.json` or set up the local model. Grant Accessibility, select the question and press Option + Z.

Mac 包使用本地签名，未经 Apple 公证。请先核对源码和权限要求。

The Mac build is locally signed and has not been notarized by Apple.

同一份下载适用于 Intel 和 Apple 芯片 Mac。已检查两种架构与本地签名，尚未在 Intel 真机上测试。

One download runs on Intel and Apple silicon Macs. Both architectures and local signatures were checked. Testing on Intel hardware is pending.

## SHA-256

`limedict-2.0-macos-universal.zip`<br>
`5e9ab12aea644e7d566dd9c166b1fff0d36c874fdbf52f1b73f337e2c2038da0`
