[← 应用目录 · All apps](https://github.com/lihaoyang339/apps)　 /　[Jack Li ↗](https://lihaoyang339.github.io/#apps)

# LimeDict · 青柠

**macOS**　·　Select text and bring up an AI explanation without switching windows.

[**下载 · Download (510 KB)**](https://github.com/lihaoyang339/apps/releases/download/apps-2026/limedict-2.0-macos-arm64.zip)　 /　[查看源码 · Source](src/)

![LimeDict · 青柠 · Interface study · 界面示意](cover.jpg)

*Interface study · 界面示意*

选中文字，按下快捷键，让解释出现在原来的窗口旁。浮窗可以翻译、解释和润色选中的文字，支持云端接口与本地推理。按 Option + Z 呼出或收起。

## 使用说明 · Notes

Apple 芯片、macOS 13 及以上。解压后在同一目录运行 Start.command 来启动主程序和快捷键助手。首次启动生成 ~/.limedict/config.json，需自行配置服务和密钥。云端会把选中文本发给配置的服务，辅助功能用于读取选区。本地模式需另备 LocModel 的 llama-server 和 ~/AI-Models/Lime.gguf。运行 bash build.sh 从源码构建，不附密钥或模型。

Apple Silicon · 本地签名，未经 Apple 公证。请先核对源码和权限要求。

Apple Silicon preview with a local signature. Not notarized by Apple.

## SHA-256

`limedict-2.0-macos-arm64.zip`

`4854ff1e4843bce50f1981743420e7f504f83f68b098a67a66ff1fe7c814a8f2`
