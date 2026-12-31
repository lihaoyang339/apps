[← 应用目录 · All apps](https://github.com/lihaoyang339/apps)　 /　[Jack Li ↗](https://lihaoyang339.github.io/#apps)

# Wrist Motion Studio

**macOS**　·　Calibrate, record and replay wrist motion in 3D.

[**下载 · Download (124.1 MB)**](https://github.com/lihaoyang339/apps/releases/download/apps-2026/wrist-studio-1.0-macos-arm64.zip)　 /　[查看源码 · Source](src/)

![Wrist Motion Studio · 3D motion view · 姿态预览](cover.jpg)

*3D motion view · 姿态预览*

把手腕的六轴传感器数据变成可回放的 3D 动作。先回中，再录制倾斜方向。三维手臂展示传感器的估算姿态。可在本机保存动作，回放并对比两段记录。

## 使用说明 · Notes

Apple 芯片 Mac。可手动开启模拟模式，实机使用 ESP32-C3 IMU 或本机 IMU Studio 桥接。源码构建步骤在 src/README.md，使用 npm ci、npm run build 和 npm run package:mac。

Apple Silicon · 本地签名，未经 Apple 公证。请先核对源码和权限要求。

Apple Silicon preview with a local signature. Not notarized by Apple.

## SHA-256

`wrist-studio-1.0-macos-arm64.zip`

`cdac4d6dbbb326e564cdc0717fffc469472bddb81cb193f13e0e51749a7c4b20`
