[← 应用目录 · All apps](https://github.com/lihaoyang339/apps)　 /　[网站详情 · Project page ↗](https://lihaoyang339.github.io/apps/hci-pro/)

# HCI Pro

演讲时走到台前，抬手就能翻页。戴上黑鲨 Ring 2，把手势绑定到常用快捷键，离开键盘也能切歌、控制幻灯片。

Stay in the middle of a gesture as you advance a slide. Map that same movement to skip a track when you are listening to music.

[**Mac 通用版 · Universal ↓**](https://github.com/lihaoyang339/apps/releases/download/apps-2026/hci-pro-2.8.1-macos-universal.zip)　 /　[源码 · Source](src/)

**Intel 或 Apple 芯片 Mac，macOS 14+ · 黑鲨 Ring 2 或自制感应手表**<br>
Intel or Apple silicon, macOS 14+ · Black Shark Ring 2 or a custom motion watch

戒指模式需要 **黑鲨 Ring 2**。手表模式可单独使用，需带兼容蓝牙固件的 ESP32-C3 和 MPU-6050。两种设备选一种即可。允许蓝牙连接，发送按键时还需辅助功能权限。下载包仅含 Mac 端。

Ring mode requires a Black Shark Ring 2. Alternatively, use an ESP32-C3 and MPU-6050 watch with compatible BLE firmware. Grant Bluetooth access and Accessibility for keyboard actions. The download contains the Mac app only.

## 界面截图 · Screenshots

![在「戒指动作」里给不同次数的手势分配操作。截图使用默认配置，黑鲨 Ring 2 未连接。 · The ring action panel maps gesture counts to commands. The default configuration is shown with the Black Shark Ring 2 disconnected.](cover.jpg)

在「戒指动作」里给不同次数的手势分配操作。截图使用默认配置，黑鲨 Ring 2 未连接。

The ring action panel maps gesture counts to commands. The default configuration is shown with the Black Shark Ring 2 disconnected.

![连接前可以从概览检查戒指状态，再从侧栏切换音乐、视频、演示或快捷键模式。 · Check the ring status in Overview and choose music, video, presentation or shortcut mode in the sidebar.](screen-2.jpg)

连接前可以从概览检查戒指状态，再从侧栏切换音乐、视频、演示或快捷键模式。

Check the ring status in Overview and choose music, video, presentation or shortcut mode in the sidebar.

![切换到 PPT 模式后，在「戒指姿态」里查看可记录的姿势。录制动作需要连接黑鲨 Ring 2。 · After switching to presentation mode, the ring posture panel shows the poses available to record. Recording requires a connected Black Shark Ring 2.](screen-3.jpg)

切换到 PPT 模式后，在「戒指姿态」里查看可记录的姿势。录制动作需要连接黑鲨 Ring 2。

After switching to presentation mode, the ring posture panel shows the poses available to record. Recording requires a connected Black Shark Ring 2.

## 设计思路 · Behind the design

演示时，我想站在离电脑远一点的地方，也能在说到关键句时翻页。HCI Pro 把戒指识别出的动作交给 Mac，触发翻页、媒体控制或自定义快捷键。手指负责发出信号，动作的含义由你决定。

换成自制手表，还能录下自己的手腕动作，再让同一套快捷键跟着手腕走。

I wanted to advance a slide right as I reached a point, even across the room from my Mac. A ring gesture can trigger a slide change, media control or a shortcut you choose. With the DIY watch, you can record your own wrist movements and map them to the same set of actions.

## 使用说明 · Getting started

可选的合盖功能涉及电源设置。公开包不含个人传感器记录或固件。在 Python 3.13 虚拟环境中安装 `requirements.txt` 和 `pyinstaller`。按本机架构构建时，在 `src` 执行 `pyinstaller "HCI Pro.spec"`。

Mac 包使用本地签名，未经 Apple 公证。请先核对源码和权限要求。

The Mac build is locally signed and has not been notarized by Apple.

同一份下载适用于 Intel 和 Apple 芯片 Mac。已检查两种架构与本地签名，尚未在 Intel 真机上测试。

One download runs on Intel and Apple silicon Macs. Both architectures and local signatures were checked. Testing on Intel hardware is pending.

## SHA-256

`hci-pro-2.8.1-macos-universal.zip`<br>
`7839afed635e3ed5771805b0b9f0605dc9f353cf579e437a0545f5b3970ceba0`
