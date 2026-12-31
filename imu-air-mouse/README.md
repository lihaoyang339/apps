[← 应用目录 · All apps](https://github.com/lihaoyang339/apps)　 /　[Jack Li ↗](https://lihaoyang339.github.io/#apps)

# IMU Air Mouse

把传感器戴在手腕上，先告诉它你习惯怎么放松手腕。校准屏幕边角后，轻轻一偏，就能把指针移到想指的地方。

Teach the sensor your resting wrist angle, then calibrate the screen corners. A small tilt moves the pointer without a desk.

[**Intel Mac ↓**](https://github.com/lihaoyang339/apps/releases/download/apps-2026/imu-air-mouse-preview-macos-x86_64.zip)　 /　[**Apple 芯片 · M 系列 ↓**](https://github.com/lihaoyang339/apps/releases/download/apps-2026/imu-air-mouse-preview-macos-arm64.zip)　 /　[源码 · Source](src/)

**Intel 或 Apple 芯片 Mac，macOS 13+ · ESP32-C3、MPU-6050 和 IMU Studio**<br>
Intel or Apple silicon, macOS 13+ · ESP32-C3, MPU-6050 and IMU Studio

需要运行兼容固件的 ESP32-C3 和 MPU-6050、Python 3 与 [IMU Studio](src/studio/)。先启动本地服务再连接设备。允许辅助功能控制指针。仅下载 Mac 应用无法取得传感器数据。

Use an ESP32-C3 and MPU-6050 with compatible firmware. Start the Python 3 [IMU Studio](src/studio/) bridge before connecting the device. Grant Accessibility for pointer control. The Mac app relies on the bridge for sensor data.

![IMU Air Mouse · IMU Studio · 传感器界面](cover.jpg)

*IMU Studio · 传感器界面*

## 设计思路 · Behind the design

每个人觉得舒服的手腕角度都不一样。先把自然放松的姿势设成中立点，再指向屏幕边角。这样，同样一块传感器就能按你的活动范围移动光标，手边没有桌面也能演示。

Everyone rests their wrist differently. Calibrating a neutral position and the corners maps a comfortable range of motion to the display. You can point during a presentation without finding a surface for a mouse.

## 使用说明 · Getting started

在 `src/studio` 的 Python 虚拟环境安装 `requirements.txt`，运行 `python3 server.py` 并连接设备，再打开空鼠应用，按引导校准。设备网络配置需自行提供。在 `src` 运行 `zsh airmouse/build.command` 可构建原生端。

Mac 包使用本地签名，未经 Apple 公证。请先核对源码和权限要求。

The Mac build is locally signed and has not been notarized by Apple.

### 选择 Mac 版本 · Choose a Mac build

打开苹果菜单 →「关于本机」。处理器显示 Intel 时下载 **Intel Mac**，芯片显示 Apple M 系列时下载 **Apple 芯片**。两个版本都需满足上面的 macOS 要求。Intel 包已核对 x86_64 架构与本地签名，尚未在 Intel 真机验证。

Check Apple menu → About This Mac. Pick **Intel Mac** for an Intel processor or **Apple silicon** for an M-series chip. Check the macOS minimum above. The Intel build passed architecture and local signature checks. Testing on an Intel Mac is pending.

## SHA-256

`imu-air-mouse-preview-macos-x86_64.zip`<br>
`5b3cccad460b61c2953530ee261204feed201c95e18938ff26653858f13eedb1`

`imu-air-mouse-preview-macos-arm64.zip`<br>
`8b7c5b2621391e671e115ac600490fd00bab6515a5f974102a851cbca2aa9fbc`
