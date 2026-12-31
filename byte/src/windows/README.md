# Byte Pixel 2.0.8 · Windows x64

[下载 Windows 预览版 · Download preview](https://github.com/lihaoyang339/apps/releases/download/apps-2026/byte-2.0.8-windows-x64.exe)　/　[Mac 版与校验值 · Mac and SHA-256](../../)

Windows 10 或 11，x64。单文件运行，默认在主屏幕右下角出现。使用原版的像素画、动作、玩具和物理代码。无需联网。预览版未签名，已用 CrossOver 做启动和绘制测试，尚未在 Windows 真机验证。

Run the single EXE on Windows 10 or 11 x64. Byte appears near the bottom right of the primary display. The preview uses the same pixel art, motion, toys and physics as the Mac app and works offline. Unsigned. Startup and drawing checked in CrossOver, pending testing on a Windows PC.

- 轻点爪子、长按脑袋或双击邀玩。拖动后松手，小猫会落到桌面。<br>
  Tap a paw, hold the head or double-click to play. Drag and release to drop.
- 让一个普通窗口留在前台，上方留出空位。右键小猫，选择「跳上当前窗口」。关闭或最小化窗口，小猫会回到桌面。<br>
  Leave space above a foreground window. Right-click Byte and choose **Jump onto active window**. Closing or minimizing the window brings Byte back down.
- 右键或点击系统托盘图标可以换围巾、选玩具、调整大小或退出。<br>
  Right-click Byte or use the tray menu to change the scarf, pick a toy, resize or quit.

这个版本只在主屏幕互动，暂不支持 Mac 版的文件夹跑酷。窗口停靠需要上方留有空间，不支持最大化窗口。

This preview runs on the primary display. The Mac folder course is not included. Perches require space above a non-maximized window.

## Build

Use Zig 0.14.1 and Bash from this directory. The script compiles the icon and version resource, then the Win32 adapter with the shared C++ engine in [Source](../Source/). Set `ZIG` to the Zig executable if it is outside PATH. Set `RC` to a compatible resource compiler if needed.

```sh
bash build.sh
```

On Windows, run `build\Byte.exe --smoke` to exercise the two layered windows and toy rendering. The process exits with code zero on success.
