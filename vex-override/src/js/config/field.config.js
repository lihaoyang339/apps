// 场地与元素尺寸、坐标（SPEC 第 4、5 节）
// ---------------------------------------------------------------
// 单位：mm；坐标：VEX GPS 坐标系（场地中心 (0,0)，+Y 指向场地上方，heading 0° 指向 +Y，顺时针为正）
// 数据来源：
//   https://www.vexrobotics.com/v5/competition/vrc-current-game
//   https://api.vex.com/vr/home/playgrounds/v5rc_override.html（VEXcode VR 官方 GPS 坐标）
//   官方场地 CAD：https://link.vex.com/docs/26-27/v5rc/field-cad
//   Game Manual Appendix A（A5–A7 为 Pin、Cup、Goal 图纸；A8 Toggle；A9 Loader；A10 场地元素位置）
// 标注说明：
//   【待核对】= SPEC 标注的待核对数据，按 SPEC 默认值实现，见 docs/TODO_DATA.md
//   【推测】  = SPEC 未给出、本实现不得不假设的数值，同样列在 docs/TODO_DATA.md
//   【A5】等  = 取自 Game Manual 2.0 Appendix A 对应图纸（SPEC 要求“精确外形从 Appendix A5 或 CAD 取”）

// 依赖：（无）
VEX.define("js/config/field.config.js", [], function () {
'use strict';
const IN = 25.4; // 1 英寸 = 25.4mm

const FIELD = {
  // ---- 5.1 围栏、地胶 ----
  size: 3657.6,            // 12' × 12'
  // 围栏内沿 |x|、|y| = 1783.2mm：官方 Appendix A10「FIELD ELEMENT LOCATIONS」标注场地内沿 3566.4mm（140.41"）。
  // SPEC 第 4 节写的是 12' 的一半 1828.8；但 SPEC 自己的坐标（围栏边 Cup 在 1745、Toggle 在 1780、Loader 在 1740）
  // 都是按 1783.2 的内沿给的（例如 1745 + Cup 半径 40 ≈ 1785，正好贴墙，与 FO-2 一致），所以按 A10 取 1783.2。
  inner: 1783.2,
  tiles: 6,                // 6×6 块地胶
  tileSize: 609.6,         // 每块 24"
  wall: {
    height: 301,           // 围栏高度【推测：取自 A9 Loader 图纸中的围栏高度 301mm】
    thickness: 50,         // 围栏碰撞体厚度（向场外）【推测】
  },
  tape: {
    width: 0.75 * IN,      // 胶带线宽 3/4"【推测：FO-2 / SG-1 / A10 图上测得约 20mm，待 CAD 核对】
  },
  // Load Zone（2.0 新增定义）：每个 Loader 外围的红 / 蓝色 L 形胶带与围栏围成的区域。
  // 胶带中心线距侧墙 11"、距端墙 24"【A10 / FO-2 / SG-1 图上测得 |x|≈1504、|y|≈1174，待 CAD 核对】
  loadZone: {
    tapeFromSide: 11 * IN,
    tapeFromEnd: 24 * IN,
  },

  // ---- 5.2 九个 Goal ----
  goal: {
    acrossFlats: 142.5,    // 正八边形对边宽【待核对：来自第三方模拟器，需用 CAD 核对】（与 A7 底座 142.5 一致）
    height: { tall: 222.7, short: 146.5, alliance: 82.5 },
    // A7：三种 Goal 顶部都是同一个 82.5mm 高的八边形台体（底 142.5 → 顶 88.8），
    //     Short / Tall 下面分别垫 64 / 140.2mm 高的八边形底座；Alliance 台体底部有 10mm 法兰
    baseHeight: { tall: 140.2, short: 64, alliance: 0 },
    topAcrossFlats: 88.8,  // 【A7】
    frustumBottomAcrossFlats: 120, // 台体底部对边宽【推测：按 A7 图纸比例估计】
    flangeHeight: 10,      // 【A7】
    socketDiameter: 60.1,  // 顶部插孔直径【A7】
    socketDepth: 76,       // 插孔深度（≥ Pin 下半锥体 74.5mm）【推测】
    // 中性 Goal：2.0 的 FO-2 / SG-1 / A10 中为黑色（SPEC 5.2 写「中性灰/白」，按官方图改，只影响外观）；红方红色，蓝方蓝色
    color: { neutral: 0x26282c, red: 0xd02828, blue: 0x2a5ad6 },
  },
  goals: [
    { id: 'T0', type: 'tall', alliance: 'neutral', pos: [0, 0] },
    { id: 'S1', type: 'short', alliance: 'neutral', pos: [-600, 1200] },
    { id: 'S2', type: 'short', alliance: 'neutral', pos: [-1200, 600] },
    { id: 'S3', type: 'short', alliance: 'neutral', pos: [1200, -600] },
    { id: 'S4', type: 'short', alliance: 'neutral', pos: [600, -1200] },
    { id: 'R1', type: 'alliance', alliance: 'red', pos: [-1200, -600] },
    { id: 'R2', type: 'alliance', alliance: 'red', pos: [-600, -1200] },
    { id: 'B1', type: 'alliance', alliance: 'blue', pos: [600, 1200] },
    { id: 'B2', type: 'alliance', alliance: 'blue', pos: [1200, 600] },
  ],

  // ---- 5.3 四个 Toggle ----
  toggle: {
    length: 656.2,         // 三棱柱长
    face: 52.2,            // 每个三角面宽约 52.2mm
    axisHeight: 335.3,     // 铰链轴离地高度【A8：Toggle 装在围栏顶上】：底面和围栏顶（301mm）之间有空隙
    restTiltDeg: 30,       // 稳定时贴着安装座的底面不水平，朝场内往上倾 30°（队伍说明）
    faceColors: ['red', 'blue', 'yellow'], // 三个长面
    initialColor: 'yellow', // 开局颜色【待核对：以 Figure FO-2 为准】，默认黄色（中性）；FO-2 显示四个都是黄色
  },
  // Toggle 铰链轴位置：A8 图纸中 Toggle 由两个支架夹在围栏顶上；FO-2 / A10 / SG-1 俯视图中 Toggle 都画在围栏内沿之外，
  // 而 SG-1 的合法起点就在 Toggle 正前方贴墙。所以轴线放在「内沿 + 三棱柱外接圆半径」处：Toggle 不伸进场内，
  // 车贴墙时不会碰到它。（SPEC 5.3 写的 1780 在内沿以内 3mm，会让 Toggle 伸进场内约 27mm，见 TODO_DATA）
  toggles: [
    { id: 'N', pos: [0, 1813] },   // 上墙
    { id: 'E', pos: [1813, 0] },   // 右墙
    { id: 'S', pos: [0, -1813] },  // 下墙
    { id: 'W', pos: [-1813, 0] },  // 左墙
  ],

  // ---- 5.4 四个 Loader ----
  // 规则手册 A9（队伍确认按官方尺寸改，原来是 SPEC 的 0.34m × 0.24m 架高平台）：贴墙的一根竖管，
  // 顶部敞开（元素从上面放进去），朝场内那一面底部开口（车从这里取）。
  // 只有一个 Pin 那么宽，比车两条侧梁之间的净宽（220mm）窄得多：车头对准 Loader 开过去，
  // 两侧底盘从 Loader 两边夹过去，不会被卡住（以前 340mm 宽的平台只比车宽 310mm 宽一点，很容易卡）。
  loader: {
    width: 102.1,          // 沿墙方向（A9）
    depth: 95,             // 垂直于墙（A9）
    height: 583.5,         // 总高（A9）
    openingHeight: 82.5,   // 朝场内一面底部开口的高度（A9）
    wallThickness: 4,      // 管壁厚【推测】：内宽要放得下 Pin 法兰 / Cup 口沿（约 80mm）
    // Match Load 生成点距「开口面」往里多少 mm：管子里只放得下一组，放在管子正中间
    loadInset: 46,
  },
  loaders: [
    { id: 'LR1', alliance: 'red', pos: [-1740, 1490] },
    { id: 'LR2', alliance: 'red', pos: [-1740, -1490] },
    { id: 'LB1', alliance: 'blue', pos: [1740, 1490] },
    { id: 'LB2', alliance: 'blue', pos: [1740, -1490] },
  ],
  // 由 Loader 位置推出：红方 Alliance Station 在左墙（x 负），蓝方在右墙（x 正）
  allianceStation: { red: 'W', blue: 'E' },

  // ---- 第 11 节 Match Load ----
  // 队伍要求：手动装填已删除，改成**自动刷新** —— 每隔 interval 秒往本方的 Loader 里补一组 Cup + Pin
  // （Loader 里有东西就跳过）。装填颜色用空格 / 手柄 A 键切换。
  matchLoad: {
    cupUp: 'clear',        // 生成时 Cup 默认透明面朝上【待核对：和实际装填习惯对一下】
    pinType: { red: 'RY', blue: 'BY' }, // 红方用 Red/Yellow，蓝方用 Blue/Yellow
    interval: 10,          // 自动刷新间隔（秒）【推测】
  },

  // ---- 5.5 象限、Midfield、Autonomous Line ----
  // 象限：两条对角线分成的四个三角形：N、E、S、W（每个含 1 Alliance Goal、1 中性 Short Goal、1 Toggle）
  quadrants: ['N', 'E', 'S', 'W'],
  // Autonomous Line（手册 B1 定义 + FO-2 / Q-1 / A10 核对）：沿对角线 y = -x 的一对白色胶带（双线）及两线之间的空间，
  // 双线在 Midfield 处分开绕过 Midfield（Midfield 也在线内）。红方一侧 x + y < 0（W、S 象限），蓝方一侧 x + y > 0（N、E）。
  // 用法：side(x, y) = sign(a*x + b*y + c)，负号为红方一侧；pairSpacing = 双线中心距【图上测得约 41mm，待 CAD 核对】
  // 另一条对角线 y = x 是单条白线，只分象限，不是 Autonomous Line。
  autonLine: { a: 1, b: 1, c: 0, redSign: -1, pairSpacing: 41.3, aroundMidfield: true },
  // Midfield：白色胶带围成的菱形，胶带中心线顶点在 (±600,0)、(0,±600)（正好是四个 Red/Blue Pin 的点位，FO-2 / A10 核对）；
  // 手册：Midfield 由胶带的内沿围成
  midfield: { shape: 'diamond', radius: 600 },

  // ---- 8.1 四个起点（按手册 Figure SG-1：每个象限一辆，贴墙停在 Toggle 正前方）----
  // 起点要求：车在本方一侧、接触本方一侧的围栏和地胶、不接触 Goal / Loader / Toggle / 非 Preload 元素（2.0 另有：不接触 Load Zone）；
  // 每个起点对应一个象限。贴墙时车体最后沿（车头半长 203.2 与塔架后沿 204 取大 = 204mm）贴住内沿
  // → |坐标| = 1783.2 − 204 = 1579.2。Toggle 离墙之后车尾在它下面，但升降最低时整车最高处（连接处竖板顶 313mm）
  // 比 Toggle 底面（320mm）低，不碰它（tests/toggle.test.js 检查）。
  // 沿 W 墙在 Load Zone 与围栏边的 Cup 之间只有约 440mm 空当，放不下整车，所以和 SG-1 一样停在 Toggle 前面。
  // 左/右以本方驾驶员站在本方 Alliance Station 的视角定义：红方面朝 +x，左 = W 象限、右 = S 象限。
  startPositions: {
    'red-left':   { quadrant: 'W', pos: [-1579.2, 0], heading: 90 },
    'red-right':  { quadrant: 'S', pos: [0, -1579.2], heading: 0 },
    'blue-left':  { quadrant: 'E', pos: [1579.2, 0], heading: 270 },
    'blue-right': { quadrant: 'N', pos: [0, 1579.2], heading: 180 },
  },

  // ---- 5.6 20 个初始点位（GPS，mm）；每个点位放什么见 fieldLayout.json ----
  spots: [
    [-600, 1745], [600, 1745], [-1200, 1200], [1200, 1200],
    [-1745, 600], [-600, 600], [0, 600], [600, 600],
    [1745, 600], [-600, 0], [600, 0], [-1745, -600],
    [-600, -600], [0, -600], [600, -600], [1745, -600],
    [-1200, -1200], [1200, -1200], [-600, -1745], [600, -1745],
  ],

  // 5.6 官方数量表：「场上初始」列（布局校验以此为准）
  expectedCounts: {
    pin: { RB: 4, RY: 8, BY: 8, YY: 17 },
    cup: { gray: 24, clear: 12 },
  },
  // 5.6 官方数量表：Preload / Match Load 列
  preloadCounts: { RY: 2, BY: 2 },
};

// ---- 5.7 元素尺寸 ----
const ELEMENTS = {
  pin: {
    height: 165,           // 高约 165mm（A5：6.50"）
    diameter: 40,          // SPEC 默认“直径约 40mm”【待核对】；精确外形按 A5（下面几项）
    // 【A5】两半都是八棱锥台 + 中间八边形法兰
    tipDiameter: 35.6,     // 两端直径
    taperDiameter: 59.6,   // 锥台根部（靠法兰处）直径
    flangeAcrossFlats: 76.8, // 法兰对边宽
    flangeDiameter: 80.3,  // 法兰外接直径
    halfLength: 74.5,      // 一端到法兰下沿的长度
    tipLength: 16.2,       // 端部直段长度
    flangeThickness: 16,   // 法兰厚 = 165 − 2 × 74.5
    mass: 0.06,            // kg【推测】
  },
  cup: {
    height: 164.5,         // 高约 164.5mm（A6）
    diameter: 80,          // 直径约 80mm（A6：两端口 80.2）
    rimDiameter: 80.2,     // 【A6】
    waistDiameter: 59,     // 中间腰部直径【A6】（沙漏形：两半各是一个向外张开的锥台）
    wall: 2.5,             // 壁厚【推测】
    mass: 0.07,            // kg【推测】
  },
  colors: {
    red: 0xd42a2a,
    blue: 0x2a78d4,
    yellow: 0xf2c21b,
    cupGray: 0x7b8087,
    cupClear: 0xdfe8ee,
  },
};

// ---- 8.2 计时模式的时间线（秒，全部按模拟时间；暂停时计时器也暂停）----
const MATCH = {
  countdown: 3,            // 按「开始」后倒计时
  auton: 15,               // 自动阶段 0:15
  gap: 3,                  // 自动结束后停 3 秒自动进入手动阶段（设置里可改成「按键继续」）
  driver: 105,             // 手动阶段 1:45
  endgame: 20,             // 最后 0:20 为 Endgame
  grace: 5,                // 0:00 后 5 秒宽限（全部静止时提前结束）
  heightLimit: 18 * IN,    // Endgame 时 Midfield 投影内的车高度超过 18" → HUD 警告（不扣分、不判罚）
  stillLinear: 0.01,       // 判定「全部静止」：线速度 < 1cm/s
  stillAngular: 0.05,      //                     角速度 < 0.05rad/s
  skills: 60,              // Skills（手册 RSC）：Driving Skills / Autonomous Coding Skills 都是 1 分钟，一整段
};
// Skills 场地（手册 RSC4 / RSC2，v2.2）：和对战场地一样，但所有 Goal 开局是空的（拿掉 Goal 上的 Pin）；
// 只用红方 Alliance Station 和红方 Loader；Preload 1 个红黄 Pin；
// Match Load 一共 3 个红黄 Pin + 4 个蓝黄 Pin + 7 个 Cup，整局任何时候都能装（RSC2.4），用完就没有了。
const SKILLS = {
  alliance: 'red',
  side: 'left',            // RSC2.1：起点在紧挨红方 Alliance Station 的象限 = 西象限（startPositions['red-left']）
  loads: { RY: 3, BY: 4, cups: 7 },
  loadInterval: 1,         // Loader 空了 1 秒后补下一组（Skills 里人随时可以装，不用等 10 秒）
};
return { FIELD, ELEMENTS, MATCH, SKILLS };
});
