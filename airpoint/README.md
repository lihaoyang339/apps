[← 应用目录 · All apps](https://github.com/lihaoyang339/apps)　 /　[Jack Li ↗](https://lihaoyang339.github.io/#apps)

# AirPoint

轻轻转头，把光标移到按钮上。准备好了，再用戒指确认。把瞄准和点击分开，转头经过别的按钮时就不容易误触。

Turn your head to aim. A ring gesture confirms the click when you are ready, so passing over another button is less likely to trigger it.

[**下载 · Download (333 KB)**](https://github.com/lihaoyang339/apps/releases/download/apps-2026/airpoint-1.0-preview-macos-arm64.zip)　 /　[查看源码 · Source](src/)

**Apple 芯片 Mac，macOS 14+ · AirPods Pro，手势确认另需黑鲨 Ring 2 和 HCI Pro**<br>
Apple silicon, macOS 14+ · AirPods Pro. Ring clicks need Black Shark Ring 2 and HCI Pro.

戴好支持头部追踪的 **AirPods Pro**，授权运动与辅助功能。要用手势，请先连接 **黑鲨 Ring 2** 并运行 [HCI Pro](../hci-pro/) 的戒指桥接。界面里仍称它为 BS Ring。没有戒指时可手动开启悬停确认。

Wear AirPods Pro with head tracking and grant Motion and Accessibility permissions. For gestures, connect a Black Shark Ring 2 through [HCI Pro](../hci-pro/) first. The app calls this bridge BS Ring. Without a ring, turn on dwell confirmation manually.

![AirPoint · Interface study · 界面示意](cover.jpg)

*Interface study · 界面示意*

## 设计思路 · Behind the design

用头部动作控制光标时，视线扫过一个按钮和真的想点它，是两件不同的事。AirPoint 用 AirPods Pro 读取头部运动，正视屏幕中央完成校准后，转头负责移动，戒指手势负责确认。

也可以打开悬停确认，让光标停稳一会儿再点击。关闭窗口、删除和退出这类操作仍然要用戒指确认。

Looking past a button and intending to press it are different actions. Face the center of the display to calibrate AirPods Pro, then turn your head to move the pointer. A ring gesture commits the click. Optional dwell mode can activate ordinary targets after a pause. Close, delete and quit still require ring confirmation.

## 使用说明 · Getting started

戴好耳机后正视屏幕中央，进入交互模式，根据向导校准。公开版不含个人校准数据。安装 Xcode 命令行工具后可在 `src` 内运行 `bash build.sh`。

Face the center of the display, enter interaction mode and follow the calibration guide. No personal calibration data is bundled.

Mac 包使用本地签名，未经 Apple 公证。请先核对源码和权限要求。

The Mac build is locally signed and has not been notarized by Apple.

## SHA-256

`airpoint-1.0-preview-macos-arm64.zip`<br>
`4cbc2a09b143cef56d7a18b47bd80d736e8b66bbde778c445354767a5244451c`
