[← 应用目录 · All apps](https://github.com/lihaoyang339/apps)　 /　[网站详情 · Project page ↗](https://lihaoyang339.github.io/apps/cutbook/)

# CutBook · 剪辑风格词典

一段毕业混剪，先放空教室，还是先上全班合影？选好风格和时长，CutBook 帮你排出分段，再把音乐和音效放进五轨时间线，边听边改。

Open a graduation film on an empty classroom or a group photo? Choose a style and duration, then shape the sequence and audition music and effects on five tracks.

[**在线试用 · Try it ↗**](https://lihaoyang339.github.io/play/cutbook/)　 /　[**下载公开版 · Web ZIP ↓**](https://github.com/lihaoyang339/apps/releases/download/apps-2026/cutbook-v5-web.zip)　 /　[源码 · Source](src/)

**现代浏览器 · 第 5 版 · 中英文界面 · 建议使用电脑和耳机**<br>
Modern browser · v5 · Chinese and English · Desktop and headphones recommended

2026-12-31 · 基于第 5 版（403fcd3）。选「新建项目」，定方向、搭结构、选声音，再生成五轨时间线。按空格播放，方向键逐帧检查，用 S 独听、M 静音。项目和收藏保存在当前浏览器中。

Based on revision 5 (403fcd3), December 31, 2026. Choose 新建项目 to start. Pick a style, shape the sequence and match sounds. Press Space to play, use the arrow keys to step through frames, S to solo and M to mute. Projects and favorites stay in this browser.

## 界面截图 · Screenshots

![镜头顺序确定后，把配乐、动作、环境、转场和重音放在五条轨道上，逐帧检查声音有没有踩准切点。 · Once the shots are in order, check music, action, ambience, transitions and accents against the cut, frame by frame.](cover.jpg)

镜头顺序确定后，把配乐、动作、环境、转场和重音放在五条轨道上，逐帧检查声音有没有踩准切点。

Once the shots are in order, check music, action, ambience, transitions and accents against the cut, frame by frame.

![先选剪辑方向。用同一批素材尝试不同风格，再决定开场从哪个镜头切入。 · Start with an editing style. Try different approaches to the same footage before choosing the opening shot.](screen-2.jpg)

先选剪辑方向。用同一批素材尝试不同风格，再决定开场从哪个镜头切入。

Start with an editing style. Try different approaches to the same footage before choosing the opening shot.

![把想法拆成几个有时长的段落，提前看清哪里需要停留、哪里可以快切。 · Break the idea into timed sections to see where to hold a shot and where to cut quickly.](screen-3.jpg)

把想法拆成几个有时长的段落，提前看清哪里需要停留、哪里可以快切。

Break the idea into timed sections to see where to hold a shot and where to cut quickly.

![按项目方向匹配音乐与音效，在创建时间线前先把声音放在一起听。 · Match music and effects to the brief, then audition them together before creating the timeline.](screen-4.jpg)

按项目方向匹配音乐与音效，在创建时间线前先把声音放在一起听。

Match music and effects to the brief, then audition them together before creating the timeline.

![打开组合音效库，可以试听 12 组基础组合和 8 组快切音效。橙线标出画面切点，分轨下载包中也有切点表。 · Browse 12 standard kits and 8 fast-cut kits. Orange lines mark the picture cuts. The stem downloads include cue sheets.](screen-5.jpg)

打开组合音效库，可以试听 12 组基础组合和 8 组快切音效。橙线标出画面切点，分轨下载包中也有切点表。

Browse 12 standard kits and 8 fast-cut kits. Orange lines mark the picture cuts. The stem downloads include cue sheets.

![音乐与音效库支持筛选和试听。每项旁边的 CC0 链接指向该素材的来源。 · Filter and preview the library. The CC0 link beside each item opens its source page.](screen-6.jpg)

音乐与音效库支持筛选和试听。每项旁边的 CC0 链接指向该素材的来源。

Filter and preview the library. The CC0 link beside each item opens its source page.

![切到英文界面后，刚才的毕业混剪项目仍然打开，镜头和声音保持在原来的时间点。 · Switching to English keeps the graduation edit open with pictures and sounds at the same positions.](screen-7.jpg)

切到英文界面后，刚才的毕业混剪项目仍然打开，镜头和声音保持在原来的时间点。

Switching to English keeps the graduation edit open with pictures and sounds at the same positions.

## 声音与使用范围 · Audio and scope

点击右上角的 EN 或中文可切换界面。公开版有 118 段音乐试听、72 条音效和 20 组组合音效。12 组基础组合使用公开音效重新混合，另有 8 组快切音效。后者的分轨包附有 License.txt 和 Cut-Map.csv，记录素材来源和切点。私人音效库没有随包发布。

Use the EN or 中文 button to switch languages. The public edition includes 118 music previews, 72 effects and 20 kits. Twelve standard kits use public effects in place of the private library. Eight fast-cut kits come with separate stems, an attribution file and a cut map. Check the license in the relevant archive before reuse.

直接打开在线版即可使用完整试听功能。下载后也可以在解压出的 CutBook 文件夹运行 `python3 -m http.server 8000 --bind 127.0.0.1`，再访问 [本地版](http://127.0.0.1:8000/)。直接双击 HTML 时，浏览器可能限制多轨播放。

Use the online version for full playback. To run locally, open a terminal in the extracted CutBook folder, run `python3 -m http.server 8000 --bind 127.0.0.1` and open [the local page](http://127.0.0.1:8000/). Direct file access can restrict multitrack playback.

## SHA-256

`cutbook-v5-web.zip`<br>
`f6ccf012bf5ef0e6f64accbba4ab89c36d6cacf322b829298241f3c6a1980401`
