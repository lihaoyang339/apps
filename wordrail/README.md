[← 应用目录 · All apps](https://github.com/lihaoyang339/apps)　 /　[Jack Li ↗](https://lihaoyang339.github.io/#apps)

# WordRail · 词轨

把背单词变成一趟火车旅行。原版里，你可以听着轻音乐看沿途风景。每连对一词，手机就震一下，提示音升一阶、重一点。连对 5 个，会响起一小段旋律。

Study between scenic stops. In the original, soft music plays as you travel. Each correct answer in a streak adds a buzz and a higher, stronger note. Five in a row earn a short tune.

[**网页词汇版 · Web flashcards ↗**](https://lihaoyang339.github.io/play/wordrail/)　 /　[**Android 词汇版 · APK (16.7 MB)**](https://github.com/lihaoyang339/apps/releases/download/apps-2026/wordrail-5.13.1-vocab-android.apk)　 /　[查看源码 · Source](src/)

**公开词汇版 · Android 8+ 或浏览器，仅含风景、词卡和复习**<br>
Public edition · Android 8+ or browser. Scenery, cards and review only.

这里提供的是公开词汇版。浏览器和 APK 都能切换车站、翻看词义，把不熟的词放回复习队列。进度保存在当前设备。原版的背景音乐、连对提示音、震动和五连奖励曲未包含在这两个版本中。

The public web demo and APK include the scenery, flashcards and a review queue saved on this device. Background music, rising tones, haptics and the five-answer tune belong to the original edition.

![WordRail · 词轨 · Vocabulary edition · 公开词汇版](cover.jpg)

*Vocabulary edition · 公开词汇版*

## 设计思路 · Behind the design

背到第几十个词时，离背完整本词书还很远。我想把奖励提前到下一个单词。于是我把 960 个词放进 54 座车站，给每一站换一扇窗外的风景。

原版里，轻音乐让人慢下来。每连答对一个词，手机就轻震一下，提示音比上一次高一阶，落音也更重。连对 5 个，几个音会接成一小段旋律。耳朵听得出自己离下一次奖励还有多远，眼睛也能离开单词，看看窗外。

A whole vocabulary book is a distant finish line. I wanted the next reward to be just one word away. So I spaced 960 words across 54 stations, each with its own view.

In the original, soft music plays between stops. Each correct answer in a row gives a small vibration and a higher, more emphatic tone. At five, a short tune plays. You can hear the streak build while looking out the window.

## 使用说明 · Getting started

选一座车站，看到英文先想词义，再翻卡核对。标记没记住的词，之后点「复习」就能单独重练。两种公开版本都不含考试原题、录音或登录服务。Android 应用 ID 独立于个人版。

Choose a station and recall the meaning before flipping a card. Mark unfamiliar words and open the review queue to revisit them.

构建 Android 版本需要 JDK 17、Android SDK 35 和 Build Tools 35.0.0。设置 `ANDROID_HOME` 后在 `src` 运行 `bash build.sh`，脚本会为本次构建生成临时签名。

Android preview build. Review the requested permissions before installing.

## SHA-256

`wordrail-5.13.1-vocab-android.apk`<br>
`99fe54c976b6c2482a8c1675373a231eca7a2a91442e4f7d590dc1dea8ec830d`

[词典授权 · Dictionary license](src/ECDICT-license.txt)
