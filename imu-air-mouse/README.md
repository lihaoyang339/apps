[← 应用目录 · All apps](https://github.com/lihaoyang339/apps)　 /　[网站详情 · Project page ↗](https://lihaoyang339.github.io/apps/imu-air-mouse/)

# IMU Air Mouse

把传感器戴在手腕上，先告诉它你习惯怎么放松手腕。校准屏幕边角后，轻轻一偏，就能把指针移到想指的地方。

Teach the sensor your resting wrist angle, then calibrate the screen corners. A small tilt moves the pointer without a desk.

[**Mac 通用版 · Universal ↓**](https://github.com/lihaoyang339/apps/releases/download/apps-2026/imu-air-mouse-preview-macos-universal.zip)　 /　[源码 · Source](src/)

**Intel 或 Apple 芯片 Mac，macOS 13+ · ESP32-C3、MPU-6050 和 IMU Studio**<br>
Intel or Apple silicon, macOS 13+ · ESP32-C3, MPU-6050 and IMU Studio

需要运行兼容固件的 ESP32-C3 和 MPU-6050、Python 3 与 [IMU Studio](src/studio/)。先启动本地服务再连接设备。允许辅助功能控制指针。仅下载 Mac 应用无法取得传感器数据。

Use an ESP32-C3 and MPU-6050 with compatible firmware. Start the Python 3 [IMU Studio](src/studio/) bridge before connecting the device. Grant Accessibility for pointer control. The Mac app relies on the bridge for sensor data.

## 界面截图 · Screenshots

![在 IMU Studio 选择 USB、蓝牙或 Wi-Fi，再查看传感器数据。截图为离线状态，曲线区还没有读数。 · Choose USB, Bluetooth or Wi-Fi in IMU Studio to see sensor data. This offline view has no live readings.](cover.jpg)

在 IMU Studio 选择 USB、蓝牙或 Wi-Fi，再查看传感器数据。截图为离线状态，曲线区还没有读数。

Choose USB, Bluetooth or Wi-Fi in IMU Studio to see sensor data. This offline view has no live readings.

![从 USB 切到 BLE，按名称选择要连接的蓝牙设备。截图停在连接前，没有填入模拟的传感器读数。 · Switch from USB to BLE to choose a device by name. This capture stops before pairing, so the sensor values remain blank.](screen-2.jpg)

从 USB 切到 BLE，按名称选择要连接的蓝牙设备。截图停在连接前，没有填入模拟的传感器读数。

Switch from USB to BLE to choose a device by name. This capture stops before pairing, so the sensor values remain blank.

![切到 Wi-Fi 时，连接栏改为填写 ESP32 的数据地址。连上硬件后才能查看实时姿态和校准方向。 · Wi-Fi mode asks for the ESP32 data address. Live orientation and direction calibration require a connected sensor.](screen-3.jpg)

切到 Wi-Fi 时，连接栏改为填写 ESP32 的数据地址。连上硬件后才能查看实时姿态和校准方向。

Wi-Fi mode asks for the ESP32 data address. Live orientation and direction calibration require a connected sensor.

## 设计思路 · Behind the design

每个人觉得舒服的手腕角度都不一样。先把自然放松的姿势设成中立点，再指向屏幕边角。这样，同样一块传感器就能按你的活动范围移动光标，手边没有桌面也能演示。

Everyone rests their wrist differently. Calibrating a neutral position and the corners maps a comfortable range of motion to the display. You can point during a presentation without finding a surface for a mouse.

## 使用说明 · Getting started

在 `src/studio` 的 Python 虚拟环境安装 `requirements.txt`，运行 `python3 server.py` 并连接设备，再打开空鼠应用，按引导校准。设备网络配置需自行提供。在 `src` 运行 `zsh airmouse/build.command` 可构建原生端。

Mac 包使用本地签名，未经 Apple 公证。请先核对源码和权限要求。

The Mac build is locally signed and has not been notarized by Apple.

同一份下载适用于 Intel 和 Apple 芯片 Mac。已检查两种架构与本地签名，尚未在 Intel 真机上测试。

One download runs on Intel and Apple silicon Macs. Both architectures and local signatures were checked. Testing on Intel hardware is pending.

## SHA-256

`imu-air-mouse-preview-macos-universal.zip`<br>
`e586e065bf9126a0568841448a00a6660ecf6f397b806c805a429996af399c29`
