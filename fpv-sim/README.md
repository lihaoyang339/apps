[← 应用目录 · All apps](https://github.com/lihaoyang339/apps)　 /　[网站详情 · Project page ↗](https://lihaoyang339.github.io/apps/fpv-sim/)

# FPV Sim

同一道门，先开辅助模式飞过，再切到手动 FPV 自己控姿态。路线没变，哪一下油门给多了更容易感觉出来。

Fly the same gate with assistance, then switch to manual FPV. Keeping the route familiar makes it easier to feel a little too much throttle.

[**下载 · Download (384.7 MB)**](https://github.com/lihaoyang339/apps/releases/download/apps-2026/fpv-sim-1.0.0-web.zip)　 /　[查看源码 · Source](src/)

**电脑浏览器、WebGL 和本地网页服务 · 键盘或手柄**<br>
Desktop browser with WebGL and a local web server · keyboard or gamepad

下载后启动本地 HTTP 服务，下面的示例用 Python 3。键盘即可操作，也可接浏览器能识别的手柄。无需真机。

Serve the extracted files over local HTTP. The example below uses Python 3. Fly with the keyboard or a browser-compatible gamepad. No drone required.

## 界面截图 · Screenshots

![从第一人称视角接近厂房，观察立柱间距，提前选择穿过钢架的路线。图为模拟器试飞画面。 · Approach the warehouse in first person and use the gaps between columns to plan a line through the frame. Captured during a simulator test flight.](cover.jpg)

从第一人称视角接近厂房，观察立柱间距，提前选择穿过钢架的路线。图为模拟器试飞画面。

Approach the warehouse in first person and use the gaps between columns to plan a line through the frame. Captured during a simulator test flight.

![贴近地面穿过树林时，用树干在画面中的移动速度判断离障碍还有多远。 · On a low forest pass, the speed of the trunks across the frame helps you judge your distance from obstacles.](screen-2.jpg)

贴近地面穿过树林时，用树干在画面中的移动速度判断离障碍还有多远。

On a low forest pass, the speed of the trunks across the frame helps you judge your distance from obstacles.

![进入「自由飞行」，选择起飞点、飞控模式、碰撞和风力。相同的路线可以换一套条件再飞一次。 · In Free Flight choose the launch point, controls, collisions and wind. Fly the same route again under different conditions.](screen-3.jpg)

进入「自由飞行」，选择起飞点、飞控模式、碰撞和风力。相同的路线可以换一套条件再飞一次。

In Free Flight choose the launch point, controls, collisions and wind. Fly the same route again under different conditions.

![点击起飞，用 W 推油门。画面左侧保留了键盘提示，可以边飞边熟悉偏航、俯仰和横滚。 · After takeoff I used W to raise the throttle. The keyboard guide stays on the left while you learn yaw, pitch and roll.](screen-4.jpg)

点击起飞，用 W 推油门。画面左侧保留了键盘提示，可以边飞边熟悉偏航、俯仰和横滚。

After takeoff I used W to raise the throttle. The keyboard guide stays on the left while you learn yaw, pitch and roll.

## 设计思路 · Behind the design

刚接触穿越机时，要同时顾方向、姿态和油门。我把两种飞法放进同一片场地。先用辅助模式认路，再换手动模式练过门。调完手柄参数，马上飞同一段，就能比较手感。

It’s hard to learn a course and manage attitude and throttle at once. Learn the route with assistance, switch to manual control and fly it again. After changing a controller setting, repeat the same pass to feel the difference.

## 使用说明 · Getting started

解压后进入含 `index.html` 的目录，执行下方命令，然后在浏览器中打开 [本机页面](http://127.0.0.1:8765/)。

Serve the folder containing `index.html` with the following command and open [the local page](http://127.0.0.1:8765/).

```sh
python3 -m http.server 8765 --bind 127.0.0.1
```

源码目录运行 `npm ci`、`npm run fetch-assets`、`npm run dev`。完整下载包内含模型和贴图，来源见 `assets/manifest.json`。

## SHA-256

`fpv-sim-1.0.0-web.zip`<br>
`cf5847d4729fda35c7f44ebfefbab57941511528baf16e4b59130e8c7264e978`
