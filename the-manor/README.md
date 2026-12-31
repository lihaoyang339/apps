[← 应用目录 · All apps](https://github.com/lihaoyang339/apps)　 /　[Jack Li ↗](https://lihaoyang339.github.io/#apps)

# The Manor

手电照得到门框，却照不到拐角。耳边的脚步越来越近，你得决定是再往前走一步，还是先把光转向身后。

Your flashlight catches the doorframe but misses the corner. Footsteps draw closer. Take one more step or turn the beam around?

[**Intel 与 Apple 芯片 · 早期 Mac 版**](https://github.com/lihaoyang339/Game/blob/main/TheManor-Godot-macOS.zip)　 /　[**原仓库 · Project repository ↗**](https://github.com/lihaoyang339/Game)　 /　[查看源码 · Source](src/)

**早期 Mac 版支持 Intel 和 Apple 芯片 · 第一人称版仅部分源码**<br>
Early Mac build for Intel and Apple silicon · partial first-person source

原仓库的早期 Mac 版是通用包，包含 x86_64 和 arm64。这里展示的第一人称开发版使用 Godot 4.7，仅公开部分脚本、场景和着色器，缺少运行所需的资源文件。

The original repository has an earlier Mac build with a different camera. The first-person Godot 4.7 source here is incomplete and requires additional assets to run.

![The Manor · Game frame · 游戏画面](cover.jpg)

*Game frame · 游戏画面*

## 设计思路 · Behind the design

把镜头从角色背后移到眼前，最先消失的是拐角后的视野。旧宅的门框遮住一部分光，手电一次只能照亮一小块地方。脚步声让人知道附近有动静，却要自己决定先看哪一边。

Moving the camera to eye level took away the view around corners. A doorframe cuts into the flashlight beam. Footsteps tell you something is nearby, but you still have to choose which way to look.
