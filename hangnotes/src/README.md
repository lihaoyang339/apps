# HangNotes

HangNotes 把待办挂在屏幕顶部。把鼠标停在顶边，就能看到纸便签、截止倒计时和子任务。

HangNotes keeps tasks on a desktop clothesline. Pause at the top edge to see your notes, countdowns, and subtasks.

## 下载和安装 / Download and install

| 平台 / Platform | 版本 / Version | 安装 / Installation |
| --- | --- | --- |
| macOS 14+ · Intel | 1.20.2 | [Intel Mac ZIP ↓](https://github.com/lihaoyang339/apps/releases/download/apps-2026/hangnotes-1.20.2-macos-x86_64.zip) 解压后将应用拖入「应用程序」。 |
| macOS 14+ · Apple Silicon | 1.20.2 | [下载 ZIP](https://github.com/lihaoyang339/apps/releases/download/apps-2026/hangnotes-1.20.2-macos-arm64.zip)，解压后将应用拖入「应用程序」。应用使用临时签名，尚未经过 Apple 公证。 |
| Windows 10/11 · x64 | 0.1.0 预览 / Preview | [完整解压 ZIP 后打开 HangNotes.exe](https://github.com/lihaoyang339/apps/releases/download/apps-2026/hangnotes-0.1.0-windows-x64.zip)。Extract the whole archive, then launch HangNotes.exe. |

首次启动可切换简体中文或 English。指南里的示例可以试挂、完成和重来，不会写入你的便签。

Choose your language on first launch. Your list starts empty. For macOS, extract the download and drag HangNotes into Applications. The macOS app uses ad hoc signing and is not Apple-notarized.

## 快速上手 / Getting started

### macOS 1.20.2

- 从便签斜移到附件或子任务时，面板会跟着鼠标的移动方向判断是否保留当前内容。快速经过相邻便签不会立即切换。移到另一张便签稍停，面板才会更新。
- 剩余时间和具体截止时刻分列左右。距截止 6 小时以内显示橙色，最后 1 小时和逾期后显示红色。点时间行仍能调整安排。
- 展开更多附件时，收起按钮留在原处。系统开启「减少动态效果」或在设置中关闭动画时，悬停面板会跳过位移和过渡。

### macOS 1.20.1

- 在晾衣绳上悬停，截止时间、附件和子任务会出现在同一块面板里。点时间可以调整安排，点文件名可以打开附件，点圆圈勾选子任务。超过两个附件时可在原地展开。较长的清单可在面板内滚动。
- 文件和网页打开时会在原处显示状态。等待期间以及系统接手后的 1.5 秒内，连续点击同一个目标只会打开一次。其他文档可以照常打开，失败后也可以直接重试。

### macOS 1.20

- 按 **⌘N** 开始写。在正文里按回车挂到绳上，Shift + 回车换行。Esc 会把写好的内容留在「全部待办」，空白草稿直接取消。编辑已有便签时，按 **⌘↩** 完成，Esc 撤回这次修改的正文与高亮。子任务和关联会保留。
- 把 Word 文档、文件夹或网页链接拖到正文或指定的子任务行。也可以点对应的回形针，选文件或粘贴带有一个网址的分享文案。先给空白便签关联文件时，文件名会成为初始标题。
- 点已关联的正文或子任务名称即可打开。主窗口和晾衣绳都支持，多个关联会先列出选项。点子任务左边的圆圈勾选。要改文字，点铅笔，或在主窗口按 **⌘E** 编辑正文。绳上的便签可以右键选择「编辑正文」。
- 按 **⇧⌘K** 添加子任务，可一次粘贴多行。回车连续添加，空行回车结束。每层最多 5 项，点行末的「＋」添加下一级。收起面板或切换便签时，本次运行中尚未提交的子任务输入会保留。点「…」可以改名、整组移动或删除。误删可撤销。
- 文件仍保存在原处，移除关联会保留原件。分享文档的访问权限由原服务管理。

Drop a file or web link on the note body or a subtask. You can also click its paperclip and paste a shared document link. Click the linked text to open it. Use the pencil to edit or the circle to complete a step. **⌘E** edits the note, and **⇧⌘K** starts a subtask. Paste one step per line.

### macOS 1.19

- 鼠标在屏幕顶边停留约 0.35 秒展开晾衣绳。看完移开，稍等就会收起。同一次运行里再次展开会接着上次的位置。新增便签和到点提醒会直接定位到对应的便签。
- 便签较多时，点左右箭头翻页、用触控板横向滑动，或在便签上转动鼠标滚轮。下方数字表示完整可见的范围。
- 拖动夹子，或长按正文再左右拖动。把指针停在左右边缘，晾衣绳会自动滚动，越靠近边缘越快。下方会显示即将放到的位置，松手保存顺序。
- 在便签上稍停可查看截止时间和子任务，直接向下移到详情里操作。快速移过其他便签时，详情会等指针停稳后再显示。

### macOS 1.18

- 引导页直接点示例便签即可挂上、勾选或撤销。按回车写第一张。进入主窗口后，空白便签显示「正在起草」，直接按 Esc 可以取消空白草稿。
- 打开空的「子任务」即可输入。按回车连续添加，按 Esc 或在空白行按回车结束。点未关联的步骤文字或已关联步骤的铅笔修改，回车确认，Esc 取消。勾选状态和子级会保留。
- 新版会记住完成或删除前的悬挂状态。恢复后，原来挂着的便签回到绳上，收起的便签留在列表里。旧版归档未记录悬挂位置时，仍按原逻辑恢复到列表。
- 菜单栏和应用内使用同一枚透明底单色标志。把指针停在屏幕最顶边约 0.35 秒可以展开晾衣绳，经过菜单栏中部不会触发。需要暂停、恢复或退出隐私模式时点菜单栏标志。
- 搜索时可以用 ↑ ↓ 切换匹配便签，回车编辑待办，Esc 回到搜索前的位置。没有匹配时可带着原关键词跳转到其他列表。「最近删除」只在主动进入时搜索。标题旁的分数表示匹配数与列表总数。

- 「今天」按时间列出已逾期、今天截止和今天提醒的待办。「稍后再挂」按下次挂回的时间排序。「挂在绳上」保留手动拖动的顺序。
- 按 **⌘F** 在当前列表里搜索正文、子任务、附件名或网址片段。多个关键词用空格分开。**⌘N** 在主窗口新增，**⇧⌘L** 查看晾衣绳。
- 新建时输入「明晚8点交报告，提前30分钟提醒我」，编辑区会预览截止和提醒时间。选择「保留原文」即可跳过本次时间识别。
- 拖动夹子时旁边的便签会提前让位。系统开启减少动态效果时，界面会减少位移与缩放。也可以在设置中关闭动画。
- 单张完成、收起、改期、移到最近删除和移除子任务后可点「撤销」或按 **⌥⌘Z**。批量移到最近删除会先确认。指针停在提示上可暂停倒计时。主窗口非文本编辑状态下也可按 **⌘Z**。编辑时 **⌘Z** 撤销文字。
- 便签文件读取失败时，可以从「设置 → 备份」导入有效 JSON。确认前先校验备份，显示恢复和替换数量。恢复前会把原数据保存在带日期的 `BeforeImport-*.json` 中，可从「设置 → 备份 → 在访达中查看数据」找到。退出前若写入失败，可重试或先导出内存中的编辑内容。

Use **⌘F** to search within a list, including subtasks and attachment names. **⌘N** starts a note in the window, **⇧⌘L** shows the line, and **⌥⌘Z** undoes a recent note action while its confirmation is visible. Choose **Text only** to keep an automatically detected time as part of your note. The Today view includes overdue tasks and today’s deadlines and reminders. Later sorts notes by return time.

- 按 **⌃⌥N** 或点晾衣绳上的 **＋**，直接在新便签上打字。回车挂上，Shift + 回车换行。打开主窗口也可点「新增便签」。首次录入时会识别常用中文时间，如「明晚8点交报告」，不写时间也能保存。
- 「30分钟后提醒我交报告」设置一次性提醒。只设截止时，默认到点提醒，铃铛面板可另开提前 5、3、1 小时的通知。首次使用时请允许通知。没有权限时，应用运行期间仍会尝试展开晾衣绳。系统通知与自动展开可分别控制。
- 点铃铛 →「稍后再挂」或右键选择开始时间。便签暂时收起，到点按原顺序挂回，截止时间不变。可从菜单栏提前挂回。若应用已退出，下一次启动会补挂。已逾期任务可悬停改到今天 23:59、重新安排或移入最近删除。
- 在主窗口「附件」中管理便签关联，在子任务的回形针菜单中管理该步骤的关联。本机通过文件书签跟踪改名或移动。无法打开时可用「重新关联」指定原件。导出备份包含这些路径与网址，不包含附件内容和本机访问授权。
- 在菜单栏暂停自动展开 30 分钟或手动开启隐私模式。自动隐私检测覆盖镜像、当前窗口的共享状态和部分会议软件的共享指示，无法覆盖所有录屏和共享软件。演示前可主动开启隐私模式，此时不会自动展开，主窗口也会隐藏。关闭隐私模式后可重新打开主窗口。系统通知以已安排的内容为准。

Use **Control + Option + N** or **+** to type directly on a note. Return saves a new note and Shift + Return inserts a line break. The bell offers Hang Later, a one-time reminder and a separate deadline. Notes return in place on schedule or at the next launch. Hover over overdue notes to reschedule. Drop files, folders and web links onto notes. Only paths and URLs are stored. Use the menu bar to resume a hidden task early, pause reveal for 30 minutes or turn on Privacy Mode before sharing. Automatic sharing detection is best-effort.

语音输入仅在主动使用时请求系统权限。设备支持时优先使用本地识别，否则可能由 Apple 处理。关闭主窗口、隐藏便签或取消录音会中止当前语音输入。

macOS 原生版使用 SwiftUI 和 AppKit，支持语音录入、纸张纹理和系统提醒。Windows 预览版使用 Electron，包含本地待办、截止倒计时、嵌套子任务、晾衣绳、托盘和中英文切换。Windows 截止通知需要应用保持运行，语音录入和 macOS 备份互通尚未移植。

The native macOS app includes voice input, paper textures, and system reminders. The Electron Windows preview includes local notes, countdowns, nested subtasks, the clothesline, tray controls, and both languages. Windows deadline notifications require the app to be running. Voice input and macOS backup interchange are not yet available on Windows.

## 数据位置 / Local data

发布包只包含应用与资源。便签、备份和偏好由各设备在本地创建。macOS 本机版数据位于 `~/Library/Application Support/com.jack.pegnotes/`，Windows 数据位于 Electron 的用户数据目录。重新安装应用会继续读取当前用户已有的数据。

Installers contain application files only. Notes and preferences are stored under each user's profile. Reinstalling keeps existing local notes.

## 应用图标 / App icon

菜单栏图标和窗口标志使用 `Resources/LineMark.svg`，由系统或主题着色。Dock 主图和小尺寸图稿分别位于 `Resources/AppIcon.svg` 和 `Resources/AppIcon-compact.svg`。编辑图稿后，在 macOS 上从仓库根目录运行 `swift scripts/make-icon.swift`，生成 macOS ICNS 和两端共用的 PNG。32 像素及以下使用加粗的小尺寸版本。

## 从源码构建 / Build from source

macOS 需要 Swift 和 macOS SDK。在仓库根目录运行：

```bash
bash scripts/test-macos.sh
bash scripts/test-macos.sh --sandbox
# Optional integration run in an interactive Mac desktop session.
bash scripts/test-ui-macos.sh
bash scripts/package-macos.sh
bash scripts/package-store.sh
```

本机安装包与商店沙盒构建分开。沙盒测试使用独立应用标识和临时数据。默认商店脚本生成 `.build/StoreQA/HangNotes.app`，仅供本机测试，不会安装或提交。商店版使用独立的容器，旧版用户应先导出 JSON，在沙盒版导入并检查附件授权。

正式打包时设置 `APP_SIGN_IDENTITY`、`INSTALLER_SIGN_IDENTITY`、`PROVISIONING_PROFILE` 和 `PRIVACY_POLICY_URL`。使用匹配应用标识的 Mac App Store 分发描述文件、应用签名和安装包签名，并提供正式的 HTTPS 隐私政策网址。运行 `bash scripts/package-store.sh --distribution` 后，在 App Store Connect 中完成校验、隐私信息和上架资料。脚本不会上传文件。

界面测试使用独立的测试应用和模拟数据，在 `.build/UI/isolated/` 生成界面截图。测试副本不会安装全局鼠标监听或占用快捷键。界面测试的绳子面板透明且不接收鼠标事件。沙盒预览包设置了 `HangNotesIsolated`，需手动查看晾衣绳，通知与菜单栏仅在日常和正式分发版中启用。通知授权、麦克风实录和系统登录项仍需在目标设备上单独验证。

Windows 需要 Node.js 22 或更新版本。在 Windows 上运行以下命令。用 `npm start` 启动开发版，或继续执行 `npm run dist` 生成 `windows/release/` 下的 x64 安装版和便携版。

```powershell
cd windows
npm ci
npm run check
npm test
npm start
# In a separate terminal after testing
npm run dist -- --publish never
```

## 反馈 / Feedback

提交 [Issue](https://github.com/lihaoyang339/apps/issues) 时，请附上系统版本、HangNotes 版本和复现步骤。 / Include your OS, HangNotes version, and steps to reproduce in an issue.
