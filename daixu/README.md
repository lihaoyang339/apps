[← 应用目录 · All apps](https://github.com/lihaoyang339/apps)　 /　[网站详情 · Project page ↗](https://lihaoyang339.github.io/apps/daixu/)

# 待续 · Daixu

「再刷一个」到底刷了多久？屏幕上沿的进度条把时间摆在眼前。退出后开始倒计时，手滑点回去又马上退出，休息时间照算。

How long was “one more video”? A bar shows time passing as you scroll. Leave for a break and a quick accidental reopen won’t erase it.

[**下载 · Download (3.0 MB)**](https://github.com/lihaoyang339/apps/releases/download/apps-2026/daixu-0.14.6-android.apk)　 /　[**下载 Shizuku ↗**](https://shizuku.rikka.app/zh-hans/download/)　 /　[**Download Shizuku ↗**](https://shizuku.rikka.app/download/)　 /　[查看源码 · Source](src/)

**Android 15+ · 使用情况访问、悬浮窗 · 灰度与音效需 Shizuku**<br>
Android 15+ · Usage access and overlays. Grayscale and audio effects require Shizuku.

想让短视频变成黑白画面，或使用「老电话」「炸麦」音效，先下载并启动 Shizuku。在待续右上角打开设置，点「Shizuku」并确认授权。只有启用睡眠相关功能时才会使用睡眠记录。

To turn short videos black and white or use the old telephone and distorted audio effects, download and start Shizuku. In Daixu, open Settings at the top right, tap Shizuku and grant access. Sleep data is used only if you enable sleep features.

## 界面截图 · Screenshots

![首页圆环显示观看时间，下方可以调整需要管理的应用和提醒。截图来自 Android 0.14.6 测试界面。 · The timer shows viewing time. Use the controls below to choose apps and reminders. Captured in the Android 0.14.6 test build.](cover.png)

首页圆环显示观看时间，下方可以调整需要管理的应用和提醒。截图来自 Android 0.14.6 测试界面。

The timer shows viewing time. Use the controls below to choose apps and reminders. Captured in the Android 0.14.6 test build.

![在时间条皮肤库里比较不同主题，选择一眼就能认出的进度提示。 · Compare progress bar themes in the skin library and choose one that is easy to spot.](screen-2.png)

在时间条皮肤库里比较不同主题，选择一眼就能认出的进度提示。

Compare progress bar themes in the skin library and choose one that is easy to spot.

## 设计思路 · Behind the design

刷短视频时，最难察觉的是上一分钟什么时候过去的。待续把连续观看时间放在画面边缘。退出后，计时变成一段休息倒计时。误触又立即退出会保留已经休息的时间，给惯性动作留一点余地。

While scrolling I lose track of the minute that just passed. A strip at the edge of the video tracks continuous viewing. When I leave, it becomes a break timer. A quick accidental return keeps the break intact.

## 使用说明 · Getting started

使用前先看 [权限和效果说明](src/README.md)，尤其是声音和显示设置。要从源码构建 0.14.6，使用 JDK 17 和 Android SDK 35，在 `src` 执行 `./gradlew assembleDebug`。

Android preview build. Review the requested permissions before installing.

## SHA-256

`daixu-0.14.6-android.apk`<br>
`1c96ffe6c1b1399b833574640d8ed2f8810e3267c3a1c055040ae49f35c4f057`
