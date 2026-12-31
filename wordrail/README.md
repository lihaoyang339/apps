[← 应用目录 · All apps](https://github.com/lihaoyang339/apps)　 /　[网站详情 · Project page ↗](https://lihaoyang339.github.io/apps/wordrail/)

# WordRail · 词轨

背单词也能听见进步。坐着列车看风景、听轻音乐，每连对一词，手机震一下，提示音就高一阶、重一点。连对 5 个，送你一小段旋律。

Hear your progress as the scenery changes. Each correct answer adds a buzz and a higher, stronger note over soft music. Five in a row earn a short tune.

[**在线练习 · Play now ↗**](https://lihaoyang339.github.io/play/wordrail/)　 /　[**Android 5.14.0 · APK ↓**](https://github.com/lihaoyang339/apps/releases/download/apps-2026/wordrail-5.14.0-android.apk)　 /　[查看源码 · Source](src/)

**Android 8+ 或现代浏览器 · 震动需设备与系统支持**<br>
Android 8+ or a modern browser · haptics on supported devices

点击右上角的播放键，或直接回答第一题。想先听听五连的感觉？打开播放键旁的声音设置，点 **「试听五连」**。试听不计入成绩。

Press play or answer a question to start. Open the mixer beside the play button and choose **试听五连** to hear the sequence without changing your score.

## 界面截图 · Screenshots

![列车停在初雪站。选出左侧单词的含义，沿途的风景会随练习进度改变。 · At the first snowy stop, choose the meaning of the word on the left. The view changes as you progress.](cover.jpg)

列车停在初雪站。选出左侧单词的含义，沿途的风景会随练习进度改变。

At the first snowy stop, choose the meaning of the word on the left. The view changes as you progress.

![第五题答对时，五盏灯一起亮起。每次连对都会升调，点亮第五盏时还会听见一小段旋律。 · The fifth correct answer lights the last lamp. The pitch rises on each hit and a short tune plays when all five are lit.](screen-2.jpg)

第五题答对时，五盏灯一起亮起。每次连对都会升调，点亮第五盏时还会听见一小段旋律。

The fifth correct answer lights the last lamp. The pitch rises on each hit and a short tune plays when all five are lit.

![在声音面板中调节音乐和环境声。点「试听五连」，就能听到连对时的升调和奖励旋律。 · Balance the music and ambient sound. The streak preview plays the rising cues and the five-answer reward.](screen-3.jpg)

在声音面板中调节音乐和环境声。点「试听五连」，就能听到连对时的升调和奖励旋律。

Balance the music and ambient sound. The streak preview plays the rising cues and the five-answer reward.

## 在车上练一组 · Take a ride

- **54 座车站，960 个单词。** 选站后做四选一测验，或切换到翻词卡。答错的词自动进入复习，答对后移出。跳过、答错或更换练习会重新开始连对计数。
- **六首轻音乐，九种环境声。** 每条线路有自己的配乐。环境声默认关闭，可单独调节，让风声、细雨或海浪陪你走一段。
- **每五连都有奖励。** 前四次答对逐级升调、加重，第五次从当前线路的四段奖励曲里选一段。每组的四段会随机轮换。同一轮练习继续答对，可以再拿一次五连。
- **按自己的节奏练。** 测验时可用数字键 1 到 4 选答案。音效、背景音乐、环境声和震动可以分别控制。进度保存在当前设备或浏览器里。

Choose from 54 stations and 960 words. Try a four-choice quiz or flip flashcards. Misses enter a review queue and correct answers remove them. A miss, a skip or a change of practice session resets the streak.

Six routes have individual soundtracks and nine optional ambience layers. Each set of five correct answers builds through four increasingly strong cues into one of four shuffled finales per route. Use keys 1–4 to answer. Progress stays on your device.

## 设计思路 · Behind the design

背到第几十个词时，离背完整本词书还很远。我想把奖励提前到下一个单词。于是我把 960 个词放进 54 座车站，给每一站换一扇窗外的风景。

轻音乐让人慢下来。每连答对一个词，手机就轻震一下，提示音比上一次高一阶，落音也更重。连对 5 个，几个音会接成一小段旋律。耳朵听得出自己离下一次奖励还有多远，眼睛也能离开单词，看看窗外。

A whole vocabulary book is a distant finish line. I wanted the next reward to be just one word away. So I spaced 960 words across 54 stations, each with its own view.

Soft music plays between stops. Each correct answer in a row gives a small vibration and a higher, more emphatic tone. At five, a short tune plays. You can hear the streak build while looking out the window.

## 平台说明 · Platform notes

**网页**　首次互动后才会发声。网页震动依赖浏览器和硬件，iPhone 的 Safari 与 Mac 浏览器可听音乐和音效。沿用旧网页在同一浏览器保存的学习进度。

**Android**　支持 Android 8 及以上，需要较新的 Android System WebView。音乐和练习均可离线运行。震动遵循系统触感设置，强度随硬件能力变化。5.14.0 使用独立包名 `app.wordrail.journey`，可与旧版并存，旧版数据不会自动导入。安装新版无需先卸载旧版。

Web playback starts on interaction. Browser vibration depends on support. Existing web progress is retained in the same browser. Android 8+ with a current System WebView can play offline. System settings and hardware determine haptics. This build uses its own app ID and does not overwrite or import the old APK’s local data.

## 从源码构建 · Build

使用 JDK 17、Android SDK 35、Build Tools 35.0.0。设置 `ANDROID_HOME` 后在 `src` 运行 `bash build.sh`。默认生成临时测试签名。需要复用自己的签名时设置 `WORDRAIL_KEYSTORE` 和 `SIGN_PASS`，密钥库只保存在本地。

Use JDK 17 with Android SDK 35 and Build Tools 35.0.0. Set `ANDROID_HOME` and run `bash build.sh` from `src`. Serve `src/assets` over HTTP to test the web edition. The APK and web edition share the same assets. Source packages exclude private study records, exam papers and voice recordings.

## SHA-256

`wordrail-5.14.0-android.apk`<br>
`5f6f945d6831c62d52186fb636e2e81f25f171be2eb0f151cc0c60d8056a66fe`

[词典授权 · Dictionary license](src/ECDICT-license.txt)
