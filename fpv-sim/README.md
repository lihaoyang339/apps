[← 应用目录 · All apps](https://github.com/lihaoyang339/apps)　 /　[Jack Li ↗](https://lihaoyang339.github.io/#apps)

# FPV Sim

**Web**　·　Switch between manual FPV flight and assisted drone controls.

[**下载 · Download (384.7 MB)**](https://github.com/lihaoyang339/apps/releases/download/apps-2026/fpv-sim-1.0.0-web.zip)　 /　[查看源码 · Source](src/)

![FPV Sim · Flight test · 飞行画面](cover.jpg)

*Flight test · 飞行画面*

在手动穿越和辅助飞行间切换，调出习惯的手柄手感。同一套虚拟环境提供两种飞法。可以练习穿越障碍，也可以先用辅助模式熟悉方向和油门。

## 使用说明 · Notes

解压后进入含 index.html 的目录，执行 python3 -m http.server 8765 --bind 127.0.0.1，在浏览器中打开 http://127.0.0.1:8765/。源码目录运行 npm ci、npm run fetch-assets、npm run dev。完整下载包内含模型和贴图，来源见 assets/manifest.json。

## SHA-256

`fpv-sim-1.0.0-web.zip`

`cf5847d4729fda35c7f44ebfefbab57941511528baf16e4b59130e8c7264e978`
