[← 应用目录 · All apps](https://github.com/lihaoyang339/apps)　 /　[Jack Li ↗](https://lihaoyang339.github.io/#apps)

# IMU Air Mouse

**macOS**　·　Move a pointer with a wrist-mounted motion sensor.

[**下载 · Download (95 KB)**](https://github.com/lihaoyang339/apps/releases/download/apps-2026/imu-air-mouse-preview-macos-arm64.zip)　 /　[查看源码 · Source](src/)

![IMU Air Mouse · IMU Studio · 传感器界面](cover.jpg)

*IMU Studio · 传感器界面*

摆动手腕，控制屏幕上的光标。IMU Studio 读取传感器数据，空气鼠标通过中立姿态和屏幕边角校准，把倾斜量换成光标移动。

## 使用说明 · Notes

适用于 Apple 芯片 Mac。需另备兼容的 ESP32-C3 + MPU-6050。先在 src/studio 的 Python 虚拟环境安装 requirements.txt 并运行 python3 server.py，再连接设备。原生端需要辅助功能权限。使用 zsh airmouse/build.command 可编译。未提供设备网络配置。

Apple Silicon · 本地签名，未经 Apple 公证。请先核对源码和权限要求。

Apple Silicon preview with a local signature. Not notarized by Apple.

## SHA-256

`imu-air-mouse-preview-macos-arm64.zip`

`8b7c5b2621391e671e115ac600490fd00bab6515a5f974102a851cbca2aa9fbc`
