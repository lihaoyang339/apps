[← 应用目录 · All apps](https://github.com/lihaoyang339/apps)　 /　[Jack Li ↗](https://lihaoyang339.github.io/#apps)

# HCI Pro

演讲时走到台前，抬手就能翻页。戴上黑鲨 Ring 2，把手势绑定到常用快捷键，离开键盘也能切歌、控制幻灯片。

Stay in the middle of a gesture as you advance a slide. Map that same movement to skip a track when you are listening to music.

[**Intel Mac ↓**](https://github.com/lihaoyang339/apps/releases/download/apps-2026/hci-pro-2.8.1-macos-x86_64.zip)　 /　[**Apple 芯片 · M 系列 ↓**](https://github.com/lihaoyang339/apps/releases/download/apps-2026/hci-pro-2.8.1-macos-arm64.zip)　 /　[源码 · Source](src/)

**Intel 或 Apple 芯片 Mac，macOS 14+ · 黑鲨 Ring 2 或自制感应手表**<br>
Intel or Apple silicon, macOS 14+ · Black Shark Ring 2 or a custom motion watch

戒指模式需要 **黑鲨 Ring 2**。手表模式可单独使用，需带兼容蓝牙固件的 ESP32-C3 和 MPU-6050。两种设备选一种即可。允许蓝牙连接，发送按键时还需辅助功能权限。下载包仅含 Mac 端。

Ring mode requires a Black Shark Ring 2. Alternatively, use an ESP32-C3 and MPU-6050 watch with compatible BLE firmware. Grant Bluetooth access and Accessibility for keyboard actions. The download contains the Mac app only.

![HCI Pro · Ring control · 手势控制](cover.jpg)

*Ring control · 手势控制*

## 设计思路 · Behind the design

演示时，我想站在离电脑远一点的地方，也能在说到关键句时翻页。HCI Pro 把戒指识别出的动作交给 Mac，触发翻页、媒体控制或自定义快捷键。手指负责发出信号，动作的含义由你决定。

换成自制手表，还能录下自己的手腕动作，再让同一套快捷键跟着手腕走。

I wanted to advance a slide right as I reached a point, even across the room from my Mac. A ring gesture can trigger a slide change, media control or a shortcut you choose. With the DIY watch, you can record your own wrist movements and map them to the same set of actions.

## 使用说明 · Getting started

可选的合盖功能涉及电源设置。公开包不含个人传感器记录或固件。在 Python 3.13 虚拟环境中安装 `requirements.txt` 和 `pyinstaller`，Intel 版必须使用 x86_64 Python 和兼容的依赖。然后在 `src` 执行 `pyinstaller "HCI Pro.spec"`。

Mac 包使用本地签名，未经 Apple 公证。请先核对源码和权限要求。

The Mac build is locally signed and has not been notarized by Apple.

### 选择 Mac 版本 · Choose a Mac build

打开苹果菜单 →「关于本机」。处理器显示 Intel 时下载 **Intel Mac**，芯片显示 Apple M 系列时下载 **Apple 芯片**。两个版本都需满足上面的 macOS 要求。Intel 包已核对 x86_64 架构与本地签名，尚未在 Intel 真机验证。

Check Apple menu → About This Mac. Pick **Intel Mac** for an Intel processor or **Apple silicon** for an M-series chip. Check the macOS minimum above. The Intel build passed architecture and local signature checks. Testing on an Intel Mac is pending.

## SHA-256

`hci-pro-2.8.1-macos-x86_64.zip`<br>
`b9d7ad766bc1fbcb436f7631a74fd17baf18e0c354021b346755f79bec39d65a`

`hci-pro-2.8.1-macos-arm64.zip`<br>
`8248237b60beb1618c7338edb80611885e88bbbe13257764fd310e3a206168a3`
