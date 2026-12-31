[← 应用目录 · All apps](https://github.com/lihaoyang339/apps)　 /　[Jack Li ↗](https://lihaoyang339.github.io/#apps)

# LimeDict · 青柠

读到生词，选中它按 Option + Z，解释就出现在原文旁边。看完再按一次，接着读刚才那一行。

Select a word and press Option + Z. The explanation opens beside the passage. Press again and pick up on the same line.

[**Intel Mac ↓**](https://github.com/lihaoyang339/apps/releases/download/apps-2026/limedict-2.0-macos-x86_64.zip)　 /　[**Apple 芯片 · M 系列 ↓**](https://github.com/lihaoyang339/apps/releases/download/apps-2026/limedict-2.0-macos-arm64.zip)　 /　[源码 · Source](src/)

**Intel 或 Apple 芯片 Mac，macOS 13+ · 自备 API 密钥或本地模型**<br>
Intel or Apple silicon, macOS 13+ · your own API key or local model

需允许辅助功能读取选区。云端模式需自行配置服务和密钥，选中文字会发送至该服务。本地模式需另备 llama-server 与 Lime.gguf。下载包不带模型或密钥。

Grant Accessibility to read selections. Cloud mode sends the selected text to your configured service and requires your API key. Local mode needs llama-server and Lime.gguf. Models and keys are not bundled.

![LimeDict · 青柠 · Interface study · 界面示意](cover.jpg)

*Interface study · 界面示意*

## 设计思路 · Behind the design

查一个词只要几秒，切回长文后找刚才那一行却很打断思路。青柠把翻译、解释和润色放在选区旁边。碰到一句绕口的英文，也可以直接选整句让它解释。

I kept losing my place after switching tabs to look up a word. LimeDict opens translation, explanation and editing beside the selection. Highlight a whole sentence when the tricky part is how the words fit together.

## 使用说明 · Getting started

解压后在同一目录运行 `Start.command` 来启动主程序和快捷键助手。首次启动会生成 `~/.limedict/config.json`，在这里配置服务和密钥。本地模式使用 LocModel 的 `llama-server` 和 `~/AI-Models/Lime.gguf`。在 `src` 运行 `bash build.sh` 可从源码构建。

Mac 包使用本地签名，未经 Apple 公证。请先核对源码和权限要求。

The Mac build is locally signed and has not been notarized by Apple.

### 选择 Mac 版本 · Choose a Mac build

打开苹果菜单 →「关于本机」。处理器显示 Intel 时下载 **Intel Mac**，芯片显示 Apple M 系列时下载 **Apple 芯片**。两个版本都需满足上面的 macOS 要求。Intel 包已核对 x86_64 架构与本地签名，尚未在 Intel 真机验证。

Check Apple menu → About This Mac. Pick **Intel Mac** for an Intel processor or **Apple silicon** for an M-series chip. Check the macOS minimum above. The Intel build passed architecture and local signature checks. Testing on an Intel Mac is pending.

## SHA-256

`limedict-2.0-macos-x86_64.zip`<br>
`a2afe3b4dd7df4310cb8b40cedc2f8d1a3bc0c38a7ae8524f82dd560aed055ec`

`limedict-2.0-macos-arm64.zip`<br>
`4854ff1e4843bce50f1981743420e7f504f83f68b098a67a66ff1fe7c814a8f2`
