[← 应用目录 · All apps](https://github.com/lihaoyang339/apps)　 /　[Jack Li ↗](https://lihaoyang339.github.io/#apps)

# HCI Pro

**macOS**　·　Control a Mac with a ring or a handmade motion watch.

[**下载 · Download (14.7 MB)**](https://github.com/lihaoyang339/apps/releases/download/apps-2026/hci-pro-2.8.1-macos-arm64.zip)　 /　[查看源码 · Source](src/)

![HCI Pro · Ring control · 手势控制](cover.jpg)

*Ring control · 手势控制*

用一枚戒指或一块自制手表控制 Mac。从 BS Ring 控制台发展而来。黑鲨 Ring 2 和 MPU-6050 手表共用一组动作映射，可以切歌、翻幻灯片或触发快捷键。调试的重点是让识别出的动作及时生效。

## 使用说明 · Notes

Mac 端需要 Apple 芯片、macOS 14 及兼容传感器。首次连接需要蓝牙权限，部分输入动作需要辅助功能权限。可选的合盖功能涉及电源设置。公开包不含个人传感器记录、固件或私有仓库历史。源码可在 Python 3.13 虚拟环境中安装 requirements.txt 和 pyinstaller，再运行 pyinstaller "HCI Pro.spec"。

Apple Silicon · 本地签名，未经 Apple 公证。请先核对源码和权限要求。

Apple Silicon preview with a local signature. Not notarized by Apple.

## SHA-256

`hci-pro-2.8.1-macos-arm64.zip`

`8248237b60beb1618c7338edb80611885e88bbbe13257764fd310e3a206168a3`
