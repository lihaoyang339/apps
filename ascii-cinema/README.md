[← 应用目录 · All apps](https://github.com/lihaoyang339/apps)　 /　[网站详情 · Project page ↗](https://lihaoyang339.github.io/apps/ascii-cinema/)

# 字符影院 · ASCII Cinema

把一段视频拖进来，画面就变成了会动的文字。调一调字符密度和颜色，你可以在 Mac 终端里看一场电影，也能把它导出成一个网页发给朋友。

Drop in a video and watch it turn into moving text. Adjust the character density and color, play the result in Mac Terminal or send a friend a single web page.

[**播放 WordRail 示例 · Watch the sample ↗**](https://lihaoyang339.github.io/play/ascii-cinema/)　 /　[**Mac 通用版 · Universal ↓**](https://github.com/lihaoyang339/apps/releases/download/apps-2026/ascii-cinema-2.8.0-macos-universal.zip)　 /　[源码 · Source](src/)

**macOS 11+ · 本地素材需 FFmpeg，网络链接另需 yt-dlp**<br>
macOS 11+ · FFmpeg for local files, yt-dlp for links

2.8.0 · Intel 和 Apple 芯片 Mac 共用一个安装包。只看上面的示例，有浏览器就够了。示例是用字符影院导出的 12 秒无声片段。

Version 2.8.0 uses one download for Intel and Apple silicon. The 12-second silent sample was exported from the app. It plays in a browser without installing anything.

## 界面截图 · Screenshots

![把 Byte 的录屏拖进字符影院，选「字符」和「彩色」。在 240 列的预览里，连小猫的轮廓都是一行行字符拼出来的。 · I dropped a recording of Byte into ASCII Cinema and chose colored text. In this 240-column preview even the outline of the cat is built out of characters.](cover.jpg)

把 Byte 的录屏拖进字符影院，选「字符」和「彩色」。在 240 列的预览里，连小猫的轮廓都是一行行字符拼出来的。

I dropped a recording of Byte into ASCII Cinema and chose colored text. In this 240-column preview even the outline of the cat is built out of characters.

![切到「满字符」，用色块拼出同一帧。比较窗外的天空和小猫的轮廓，就能看出两种渲染方式的差别。 · Switch to block characters to see the same frame in solid color cells. Compare the sky and the outline of the cat in the two previews.](screen-2.jpg)

切到「满字符」，用色块拼出同一帧。比较窗外的天空和小猫的轮廓，就能看出两种渲染方式的差别。

Switch to block characters to see the same frame in solid color cells. Compare the sky and the outline of the cat in the two previews.

![换一段 WordRail 的车窗风景，选 160 列和荧光绿。右侧可以调整亮度与对比度，边调边看夜景的细节。 · For the WordRail clip I chose 160 columns and phosphor green. The brightness and contrast controls help bring out details in the night scene.](screen-3.jpg)

换一段 WordRail 的车窗风景，选 160 列和荧光绿。右侧可以调整亮度与对比度，边调边看夜景的细节。

For the WordRail clip I chose 160 columns and phosphor green. The brightness and contrast controls help bring out details in the night scene.

![把车窗片段改成彩色、240 列、每秒 15 帧，分析后导出。这个 12 秒的无声示例从 2.33 MB 变成了约 0.32 MB 的网页。 · I exported the window scene in color at 240 columns and 15 fps. This particular 12-second silent clip went from 2.33 MB to a web page of about 0.32 MB.](screen-4.jpg)

把车窗片段改成彩色、240 列、每秒 15 帧，分析后导出。这个 12 秒的无声示例从 2.33 MB 变成了约 0.32 MB 的网页。

I exported the window scene in color at 240 columns and 15 fps. This particular 12-second silent clip went from 2.33 MB to a web page of about 0.32 MB.

![打开导出的网页，按播放就能看到夜色里的灯光在字符间移动。空格暂停，按 F 切换全屏。 · Open the exported page and press play to watch the lights pass through rows of text. Space pauses playback and F toggles full screen.](screen-5.jpg)

打开导出的网页，按播放就能看到夜色里的灯光在字符间移动。空格暂停，按 F 切换全屏。

Open the exported page and press play to watch the lights pass through rows of text. Space pauses playback and F toggles full screen.

## 为什么用字符 · Why text?

把 Byte 变成一行行标点和字母以后，你还能认出那只小猫吗？同一个画面里，字符越少，越容易看清每个字。把列数调高，远处的轮廓和细节又慢慢回来了。

Can you still recognize Byte when the cat is made of letters and punctuation? At a low column count you can pick out individual characters. Add columns and the outline comes back into focus.

## 使用说明 · Getting started

1. 解压后将「字符影院」移入「应用程序」。如已安装 Homebrew，可在终端运行 `brew install ffmpeg`。需要导入有权使用的网络视频时再安装 `yt-dlp`。应用内的安装按钮可通过 Homebrew 补齐两项工具。
2. 拖入本地视频或照片，选择「字符」或「满字符」，调整列数、帧率和配色。按回车分析并储存。
3. 按 T 在终端播放，空格暂停，Q 退出。按 E 导出独立 HTML。首次调用终端时，macOS 可能请求自动化权限。

1. Extract the ZIP and move 字符影院 to Applications. If you have Homebrew, run `brew install ffmpeg`. Install `yt-dlp` for links to media you have permission to use. The in-app Homebrew button installs both missing tools.
2. Drop in a video or photo. Choose text or block characters, adjust columns, frame rate and color, and press Return to process and save.
3. T opens Terminal playback. Space pauses, Q quits and E exports a standalone HTML file. macOS may request Automation permission for Terminal.

本地素材由 Mac 处理。公开版不读取浏览器登录信息，不含用户片库、FFmpeg 或 yt-dlp。工具安装和网络导入需要联网。仅打开可信来源的导出文件。安装包使用本地签名，未经 Apple 公证，尚未在 Intel 真机测试。

Local files are processed on the Mac. The public edition does not read browser sessions. It excludes personal libraries, FFmpeg and yt-dlp. Installation of tools and online imports need a connection. Open exports only from sources you trust. The package is locally signed, has not been notarized by Apple and has not been tested on Intel hardware.

在安装了 Xcode 命令行工具的 Mac 上，从 `src` 运行 `bash build.sh` 可生成通用包。<br>
To build the universal ZIP, run `bash build.sh` in `src` on a Mac with the Xcode Command Line Tools.

## SHA-256

`ascii-cinema-2.8.0-macos-universal.zip`<br>
`e36639f2cb93ae195c755e736b91fa1868e3ed3cd97b3c752f3e119ff37bfd4f`
