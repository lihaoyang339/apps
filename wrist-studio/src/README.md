# DIGITAL TWIN — Wrist Motion Studio

打开 `release/Wrist Motion Studio.app`。应用启动后会尝试读取本机 IMU Studio 的现有连接。设备面板可选择连接 ESP32-C3 IMU 的直连 BLE，也可让本机 Studio 作为 BLE 或 USB 桥接。直连之前先断开另一客户端对手表的占用。模拟需要手动开启，界面和录制都会带有模拟标识。

## 工作流程

- 打开校准页，先将手腕摆在中立姿势并回中。按佩戴方向校准的提示录入向前、向左的倾斜。重新佩戴或调整绑带后可重复校准。
- 实时页可录制六轴数据。停止录制后，文件保存在「文稿/Wrist Motion Studio」或设置中选择的文件夹。使用录制与回放页播放、对比和导出。
- 手势实验室中用同一名称录入多次。使用「记录测试结果」录入独立样本并测量分类表现，或开启实时识别。

六轴输入使用 g 和 °/s。BLE v2 帧提供加速度计原始计数和板上校正后的陀螺仪读数，USB D3 也提供陀螺仪原始计数。3D 轨迹是模型关节旋转产生的视口轨迹。只有腕部姿态来自 IMU，上臂、肘部和手指使用固定骨骼姿势。偏航以中立姿势为基准，会随时间漂移。

## 构建与验证

```sh
npm ci --ignore-scripts
npm test
npm run package:mac
```

为 Apple Silicon 打包时使用本机 Electron 缓存，也支持通过 `ELECTRON_ZIP` 指定对应架构的发行包。打包需要 macOS。核心测试涵盖两代 BLE 协议、时间戳回绕、姿态融合、录制与手势分类。在真机连到现有 Studio 时，可用 `node scripts/live-check.mjs 60` 验证输入连续性。
