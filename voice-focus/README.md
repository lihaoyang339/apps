[← 应用目录 · All apps](https://github.com/lihaoyang339/apps)　 /　[Jack Li ↗](https://lihaoyang339.github.io/#apps)

# Auto Voice Focus

**macOS**　·　Focus the likely text field when a dictation session starts.

[**下载 · Download (50 KB)**](https://github.com/lihaoyang339/apps/releases/download/apps-2026/voice-focus-preview-macos-arm64.zip)　 /　[查看源码 · Source](src/)

![Auto Voice Focus · Interface study · 界面示意](cover.jpg)

*Interface study · 界面示意*

语音输入开始时，自动聚焦到可能的输入框。配合 SayAll 的 Fn 键事件，寻找当前窗口中的可编辑区域。它是独立的菜单栏助手，不附带 SayAll。

## 使用说明 · Notes

在 macOS 中需要输入监控与辅助功能授权，可从麦克风菜单停用。此辅助程序基于 SayAll 的公开实现，沿用 GPL-3.0-only。完整对应源码与许可证见 src。执行 zsh build.sh 编译。

Apple Silicon · 本地签名，未经 Apple 公证。请先核对源码和权限要求。

Apple Silicon preview with a local signature. Not notarized by Apple.

## SHA-256

`voice-focus-preview-macos-arm64.zip`

`0756e177f0254df610c066baea3d8d47c4df9ee8ed20f313c380b2fff37ffa29`

[GPL-3.0-only](src/LICENSE)
