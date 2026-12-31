[← 应用目录 · All apps](https://github.com/lihaoyang339/apps)　 /　[网站详情 · Project page ↗](https://lihaoyang339.github.io/apps/byte/)

# Byte

点爪子，它会和你击掌。按住脑袋，它会眯起眼睛。叫它跳上正在写的文档窗口，再拖动窗口，猫也跟着走。

Tap a paw for a high five. Hold its head and watch its eyes close. Send Byte up to the edge of a document window and it rides along as you move it.

[**Mac 通用版 · Universal ↓**](https://github.com/lihaoyang339/apps/releases/download/apps-2026/byte-2.0.8-macos-universal.zip)　 /　[**Windows x64 预览版 ↓**](https://github.com/lihaoyang339/apps/releases/download/apps-2026/byte-2.0.8-windows-x64.exe)　 /　[源码 · Source](src/)

**macOS 14+（Intel 或 Apple 芯片）或 Windows 10/11 x64 预览版**<br>
macOS 14+ (Intel or Apple silicon) or Windows 10/11 x64 preview

不用联网或外设。Windows 预览版在主屏幕运行，支持抚摸、拖放、玩具和窗口停靠。Mac 版另有桌面文件夹互动。要让猫跳上窗口，请先把目标窗口移出最大化状态，在上方留出空位。

Runs offline. The Windows preview includes petting, throws, toys and window perches on the primary display. Desktop folder interactions are Mac-only. Leave space above a non-maximized window before asking Byte to jump.

## 界面截图 · Screenshots

![我在看画面，Byte 也趴在窗口边上。把鼠标移到它脸旁边，它会跟着看。 · Byte rests on the edge of the window. Move the pointer near its face and its eyes follow.](cover.png)

我在看画面，Byte 也趴在窗口边上。把鼠标移到它脸旁边，它会跟着看。

Byte rests on the edge of the window. Move the pointer near its face and its eyes follow.

![在浏览器里打开项目页，Byte 就坐在工具栏边。切换标签页时也能直接逗它。 · While I browse a project, Byte sits by the toolbar. I can still play with it as I move between tabs.](screen-2.png)

在浏览器里打开项目页，Byte 就坐在工具栏边。切换标签页时也能直接逗它。

While I browse a project, Byte sits by the toolbar. I can still play with it as I move between tabs.

![打字的时候，小猫从输入框下沿探出头来。不用切到另外一个窗口。 · As I type, the cat peeks up from the bottom of the message box. There is no separate pet window to open.](screen-3.png)

打字的时候，小猫从输入框下沿探出头来。不用切到另外一个窗口。

As I type, the cat peeks up from the bottom of the message box. There is no separate pet window to open.

![Byte 在程序坞上方趴下来，眼睛转起了圈，头顶还冒出几颗星星。 · Byte lands just above the Dock with spinning eyes and a few stars over its head.](screen-4.png)

Byte 在程序坞上方趴下来，眼睛转起了圈，头顶还冒出几颗星星。

Byte lands just above the Dock with spinning eyes and a few stars over its head.

## 设计思路 · Behind the design

我想让猫把桌面当成它住的地方。文档的上沿可以趴着休息，屏幕底边可以散步。把它拎起来松手，它会落回桌面，横着甩出去还会滑一段。

试着摸它的头，再点一下爪子或尾巴。同一个鼠标，碰到不同位置，它给的回应也不一样。双击还能叫它找个玩具。

I wanted Byte to live in the desktop itself. A window becomes a perch, and the bottom of the screen is a place to walk. Let go and the cat falls. Give it a sideways flick and it skids. Touch its head, paw or tail for different reactions, or double-click to invite it to play.

## 使用说明 · Getting started

**macOS 2.0.8**　解压打开 Byte，右键点猫可选择「跳上当前窗口」。在 `src` 内执行 `bash build.sh` 可构建 Mac 版。

**Windows 2.0.8**　直接打开下载的 EXE。右键点小猫或使用系统托盘菜单，选择玩具、更换围巾、调整大小或退出。窗口上方空位不足时，「跳上当前窗口」会变灰。详见 [Windows 源码和构建说明](src/windows/)。

Run the Windows EXE directly. Right-click the cat or use its tray icon to choose toys, change the scarf, resize or quit. Leave room above the active window to enable the jump command.

Windows 为未签名的 x64 预览版。已在 CrossOver 中检查启动，尚未在 Windows 真机上验证。

Unsigned Windows x64 preview. Launch checked in CrossOver. Testing on a Windows PC is still pending.

Mac 包使用本地签名，未经 Apple 公证。请先核对源码和权限要求。

The Mac build is locally signed and has not been notarized by Apple.

同一份下载适用于 Intel 和 Apple 芯片 Mac。已检查两种架构与本地签名，尚未在 Intel 真机上测试。

One download runs on Intel and Apple silicon Macs. Both architectures and local signatures were checked. Testing on Intel hardware is pending.

## SHA-256

`byte-2.0.8-macos-universal.zip`<br>
`28e3b7aa222e2ea5a1ce3f27a5140b17999580e2127f61f2163c72e763a6bc23`

`byte-2.0.8-windows-x64.exe`<br>
`e2a68dbccfef386961abae186ea4c7d5538f17c173616a13856a0edb2d314654`
