[← 应用目录 · All apps](https://github.com/lihaoyang339/apps)　 /　[Jack Li ↗](https://lihaoyang339.github.io/#apps)

# HANG Notes

最容易忘的待办，就是打开待办清单。我把贴在显示器下沿的便签搬到了笔记本屏幕顶边。鼠标往上一放，就能看见没做完的子任务。Mac 上还能一键打开文件和网页。

The easiest thing to forget is to open your to-do list. I moved the sticky notes from my monitor to the top of my laptop screen. Hover to see subtasks. On Mac, jump to files or links in one click.

[**Intel Mac ↓**](https://github.com/lihaoyang339/apps/releases/download/apps-2026/hangnotes-1.20.2-macos-x86_64.zip)　 /　[**Apple 芯片 · M 系列 ↓**](https://github.com/lihaoyang339/apps/releases/download/apps-2026/hangnotes-1.20.2-macos-arm64.zip)　 /　[**Windows x64 预览版 ↓**](https://github.com/lihaoyang339/apps/releases/download/apps-2026/hangnotes-0.1.0-windows-x64.zip)　 /　[源码 · Source](src/)

**macOS 14+（Intel 或 Apple 芯片）或 Windows 10/11 x64 预览版**<br>
macOS 14+ (Intel or Apple silicon) or Windows 10/11 x64 preview

两种平台都能在屏幕顶边展开便签、看截止倒计时、勾选子任务。Mac 版支持文件和网页直达、语音录入。Windows 预览版需保持运行才能提醒，暂不支持附件直达、语音和 Mac 备份互通。

Both versions support top-edge notes, countdowns and subtasks. One-click attachments, links and voice input are Mac features. Keep the Windows preview running for reminders. It does not import Mac backups.

![HANG Notes · Interface study · 界面示意](cover.jpg)

*Interface study · 界面示意*

## 设计思路 · Behind the design

我常看到有人把便签贴在显示器下沿。它有个很难被待办软件替代的优点，抬眼就能看见。可笔记本一合盖，贴在下面的纸条就成了麻烦。于是我把它们搬到屏幕上沿，夹在一根晾衣绳上。

比如写一张「剪完这期视频」，再拆成选素材、对字幕、导出。鼠标往上一放，就能看见哪一步还没勾。Mac 上还可以把工程文件和参考网页夹在同一张便签里，点一下就回到工作现场。

Sticky notes along the bottom of a monitor are hard to forget. I wanted that reminder on a laptop I could still close, so I put a clothesline across the top of the screen.

Take “finish this video.” Break it into picking clips, checking captions and exporting. Hover to see what’s left. On Mac, the same note can take you straight to the edit or a reference link.

## 使用说明 · Getting started

**macOS 1.20.2**　解压后将 HangNotes 拖入「应用程序」，首次打开时选择语言。需要自行构建时，在 `src` 下运行 `bash scripts/build-app.sh`。

**Windows 0.1.0**　完整解压 ZIP，打开 `HangNotes/HangNotes.exe`，保留旁边的资源文件。选择语言，新增便签并挂到晾衣绳上，再把鼠标移到屏幕顶边。源码在 [windows](src/windows/)，可用 Node.js 22+ 执行 `npm ci` 和 `npm start`。

Extract the entire Windows ZIP and run **HangNotes/HangNotes.exe**. Choose a language, add a note to the line and hover at the top of the screen. Leave the files next to the executable in place.

Windows 为未签名的 x64 预览版。已在 CrossOver 中检查启动，尚未在 Windows 真机上验证。

Unsigned Windows x64 preview. Launch checked in CrossOver. Testing on a Windows PC is still pending.

Mac 包使用本地签名，未经 Apple 公证。请先核对源码和权限要求。

The Mac build is locally signed and has not been notarized by Apple.

### 选择 Mac 版本 · Choose a Mac build

打开苹果菜单 →「关于本机」。处理器显示 Intel 时下载 **Intel Mac**，芯片显示 Apple M 系列时下载 **Apple 芯片**。两个版本都需满足上面的 macOS 要求。Intel 包已核对 x86_64 架构与本地签名，尚未在 Intel 真机验证。

Check Apple menu → About This Mac. Pick **Intel Mac** for an Intel processor or **Apple silicon** for an M-series chip. Check the macOS minimum above. The Intel build passed architecture and local signature checks. Testing on an Intel Mac is pending.

## SHA-256

`hangnotes-1.20.2-macos-x86_64.zip`<br>
`4817e098c5494893e7d715ecac9c7ab8373127ea10e47376d518974c036035bc`

`hangnotes-1.20.2-macos-arm64.zip`<br>
`b859f140c0ae209dc197cfd19271690fc0399af66a85d257f151f52ca4ddce0b`

`hangnotes-0.1.0-windows-x64.zip`<br>
`1cf135037448b3f9425f8b02a8711384e14aa56f78f2f9ac49a0beb7e172b66a`
