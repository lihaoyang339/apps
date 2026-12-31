[← 应用目录 · All apps](https://github.com/lihaoyang339/apps)　 /　[网站详情 · Project page ↗](https://lihaoyang339.github.io/apps/hangnotes/)

# HANG Notes

最容易忘的待办，就是打开待办清单。我把贴在显示器下沿的便签搬到了笔记本屏幕顶边。鼠标往上一放，就能看见没做完的子任务。Mac 上还能一键打开文件和网页。

The easiest thing to forget is to open your to-do list. I moved the sticky notes from my monitor to the top of my laptop screen. Hover to see subtasks. On Mac, jump to files or links in one click.

[**Mac 通用版 · Universal ↓**](https://github.com/lihaoyang339/apps/releases/download/apps-2026/hangnotes-1.20.2-macos-universal.zip)　 /　[**Windows x64 预览版 ↓**](https://github.com/lihaoyang339/apps/releases/download/apps-2026/hangnotes-0.1.0-windows-x64.zip)　 /　[源码 · Source](src/)

**macOS 14+（Intel 或 Apple 芯片）或 Windows 10/11 x64 预览版**<br>
macOS 14+ (Intel or Apple silicon) or Windows 10/11 x64 preview

两种平台都能在屏幕顶边展开便签、看截止倒计时、勾选子任务。Mac 版支持文件和网页直达、语音录入。Windows 预览版需保持运行才能提醒，暂不支持附件直达、语音和 Mac 备份互通。

Both versions support top-edge notes, countdowns and subtasks. One-click attachments, links and voice input are Mac features. Keep the Windows preview running for reminders. It does not import Mac backups.

## 界面截图 · Screenshots

![把鼠标移到「开学」那张便签上，下面就展开了剩余时间和截止日期。看一眼就知道还剩 4 天 18 小时。 · Hover over “Back to school” to reveal the deadline and countdown. Here I have four days and eighteen hours left.](hover.png)

把鼠标移到「开学」那张便签上，下面就展开了剩余时间和截止日期。看一眼就知道还剩 4 天 18 小时。

Hover over “Back to school” to reveal the deadline and countdown. Here I have four days and eighteen hours left.

![物理实验、AP 物理考试、开学。我把这三件事夹在同一根绳上，一抬眼就能看见。 · A lab, an AP Physics exam and the first day back at school. All three hang on the same line at the top of my screen.](line.png)

物理实验、AP 物理考试、开学。我把这三件事夹在同一根绳上，一抬眼就能看见。

A lab, an AP Physics exam and the first day back at school. All three hang on the same line at the top of my screen.

![回到桌面，便签还在菜单栏下面。屏幕中间留给正在做的事。 · Back on my desktop, the notes stay just below the menu bar and leave the middle of the screen free.](desktop.png)

回到桌面，便签还在菜单栏下面。屏幕中间留给正在做的事。

Back on my desktop, the notes stay just below the menu bar and leave the middle of the screen free.

![在「全部待办」里选中物理实验，就能添加子任务、设提醒，或把实验报告直接拖进附件栏。 · Select the physics lab in All Tasks to add subtasks, set a reminder or drop the report into the attachments area.](manage.png)

在「全部待办」里选中物理实验，就能添加子任务、设提醒，或把实验报告直接拖进附件栏。

Select the physics lab in All Tasks to add subtasks, set a reminder or drop the report into the attachments area.

![鼠标移到屏幕上沿，便签下方就会展开截止时间、文件入口和子任务。图中是 1.20.2 的示例待办。 · Hover at the top edge to see the deadline, linked file and subtasks. This is a sample task in version 1.20.2.](cover.png)

鼠标移到屏幕上沿，便签下方就会展开截止时间、文件入口和子任务。图中是 1.20.2 的示例待办。

Hover at the top edge to see the deadline, linked file and subtasks. This is a sample task in version 1.20.2.

![深色模式下，当前便签和它的子任务一起展开。点文件名就能回到作业。 · In dark mode the selected note opens above its checklist. Click the file name to return to the assignment.](screen-2.png)

深色模式下，当前便签和它的子任务一起展开。点文件名就能回到作业。

In dark mode the selected note opens above its checklist. Click the file name to return to the assignment.

![在便签编辑器里把资料和子任务放在一起。做完一项就勾掉，回到屏幕顶边还可以直接打开关联的资料。 · Attach the material and break a note into subtasks in the editor. Check off a step, then reopen the linked material from the top of the screen.](screen-3.png)

在便签编辑器里把资料和子任务放在一起。做完一项就勾掉，回到屏幕顶边还可以直接打开关联的资料。

Attach the material and break a note into subtasks in the editor. Check off a step, then reopen the linked material from the top of the screen.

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

同一份下载适用于 Intel 和 Apple 芯片 Mac。已检查两种架构与本地签名，尚未在 Intel 真机上测试。

One download runs on Intel and Apple silicon Macs. Both architectures and local signatures were checked. Testing on Intel hardware is pending.

## SHA-256

`hangnotes-1.20.2-macos-universal.zip`<br>
`f264eda3f3119a4abe5d48eaa660d77409fe6fd965a4efd62c17d5b0b302cfee`

`hangnotes-0.1.0-windows-x64.zip`<br>
`1cf135037448b3f9425f8b02a8711384e14aa56f78f2f9ac49a0beb7e172b66a`
