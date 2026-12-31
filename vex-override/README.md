[← 应用目录 · All apps](https://github.com/lihaoyang339/apps)　 /　[网站详情 · Project page ↗](https://lihaoyang339.github.io/apps/vex-override/)

# VEX Override

机器人留在学校，回家还能练走位。先用键盘或手柄把路线跑顺，再在同一块虚拟赛场里测自动段、练对战。

The robot can stay at school. Practice a driving line at home, then test an autonomous run or a match on the same virtual field.

[**在线试用 · Try in browser ↗**](https://lihaoyang339.github.io/play/vex-override/)　 /　[**下载 · Download (2.7 MB)**](https://github.com/lihaoyang339/apps/releases/download/apps-2026/vex-override-2026-web.zip)　 /　[查看源码 · Source](src/)

**电脑端 Chrome 或 Edge · 键盘即可，手柄可选**<br>
Desktop Chrome or Edge · keyboard, optional gamepad

需要支持 WebGL 的桌面浏览器。无需实体机器人，键盘即可驾驶。可接兼容手柄。

Requires WebGL in a desktop browser. A keyboard is enough to drive. A physical robot is unnecessary and a gamepad is optional.

## 界面截图 · Screenshots

![开始比赛，用键盘把红方机器人开进场内。顶部计时器正在走，底部手柄图显示操控状态。 · I started the match and drove the red robot onto the field using the keyboard. The clock runs above the field and the controls appear below.](cover.jpg)

开始比赛，用键盘把红方机器人开进场内。顶部计时器正在走，底部手柄图显示操控状态。

I started the match and drove the red robot onto the field using the keyboard. The clock runs above the field and the controls appear below.

![从侧栏选择练习模式。红蓝两区、机器人和得分目标都能在同一视野里看清。 · Choose a practice mode in the sidebar. The same view shows the robot, scoring targets and both sides of the field.](screen-2.jpg)

从侧栏选择练习模式。红蓝两区、机器人和得分目标都能在同一视野里看清。

Choose a practice mode in the sidebar. The same view shows the robot, scoring targets and both sides of the field.

![选单人模式，设置机器人、起点和阵营。右边的缩略图能帮你对照起跑方向。 · Choose solo play, configure the robot and pick a starting point and alliance. The field diagram shows which way the robot will face.](screen-3.jpg)

选单人模式，设置机器人、起点和阵营。右边的缩略图能帮你对照起跑方向。

Choose solo play, configure the robot and pick a starting point and alliance. The field diagram shows which way the robot will face.

## 设计思路 · Behind the design

实体机器人只有一台，轮不到自己上手时，我也想练习。这里可以驾驶带 DR4B 升降机构的机器人，重复试同一个转弯，换个接近目标的角度，再跑一遍自动段。到真正上场时，至少已经知道要试哪条路线。

Sharing one robot limits practice time. On a virtual field I can repeat a turn, change the approach angle with the DR4B lift and test an autonomous route. I can bring a specific route to the next real practice.

## 使用说明 · Getting started

解压后打开 `VEX-Override-Sim.html`。也可在 `src` 目录执行 `node tools/build-single.mjs` 构建。公开版移除了队内训练音效。这是独立训练工具，与赛事官方无隶属关系。环境光源为 Poly Haven 的 Empty Warehouse 01，依赖 Three.js 和 Rapier。

Open `VEX-Override-Sim.html` in the extracted folder. This independent practice tool is unaffiliated with the competition organizers.

## SHA-256

`vex-override-2026-web.zip`<br>
`99f6427004992c836a53a337d968b8994dc422daba52f158eb96a8f970086063`
