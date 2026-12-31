// 默认键位（SPEC 第 9.2 节，按队伍要求调整）；全部可在设置里重新绑定，存 localStorage
// ---------------------------------------------------------------
// 键盘用 KeyboardEvent.code；手柄用 W3C Gamepad「标准映射」的按钮 / 轴编号（Xbox / PS 通用）：
//   按钮：0 A/× 1 B/○ 2 X/□ 3 Y/△ 4 L1 5 R1 6 L2 7 R2 8 Back/Select 9 Start
//   轴：0 左摇杆 X，1 左摇杆 Y，2 右摇杆 X，3 右摇杆 Y（向上为负）
//
// 键盘一共三套键位：
//   keyboard —— **标准键位**，单人模式用这套，双人里只有一个人用键盘时也用这套（队伍要求）：
//     左手 WASD 管底盘（W/S 前进 / 后退，A/D 原地左转 / 右转），右手 I 升 / K 降（长按），
//     J 与 L 都是钩爪开合（按一下切换）；1 / 2 / 3 / 4 切换装填状态（LOAD_MODES）；V 切换视角；
//     M 一键扶正（把车从翻倒状态扶回可行驶）；N 扶正元素（把车附近倒着的 Pin / Cup 立起来）；Esc 或 P 暂停
//   keyboard1 / keyboard2 —— 只在**两个人共用一个键盘**时用，一人一半：
//     P1：WASD 底盘，Q 升 / E 降，空格钩爪开合；1–4 装填；V 视角；M 扶正；N 扶正元素
//     P2：IJKL 底盘，↑ / ↓ 升降，← / → 钩爪开合；7–0 装填；O 视角；; 扶正；' 扶正元素
//   手动装填已删除，改成自动刷新。
// 键盘只有「前后 + 转向」一种驾驶方式（队伍要求删掉了 tank 左右轮组操作）。

// 依赖：（无）
VEX.define("js/config/controls.config.js", [], function () {
'use strict';
const ACTIONS = [
  'arcadeFwd', 'arcadeBack',   // 前进 / 后退
  'arcadeLeft', 'arcadeRight', // 左转 / 右转
  'liftUp', 'liftDown',        // 升降 上/下（长按）
  'clawToggle',                // 钩爪：按一下切换（开→合、合→开）
  'armCW', 'armCCW',           // 翻 Toggle 的转臂：一个键两个一起正转（顺时针），一个键两个一起反转（逆时针），长按一直转
  'load1', 'load2', 'load3', 'load4',   // 装填状态 1–4（见 LOAD_MODES）
  'upright',                   // 一键扶正：把车从翻倒状态扶回正常可行驶
  'uprightEls',                // 扶正元素：把车附近躺倒的 Pin / Cup 扶成竖直
  'view',                      // 切换视角
  'pause',                     // 暂停
];

/**
 * 装填状态（队伍要求）：本方 Loader 里自动补的那一组 Cup + Pin 是什么样子。
 * 键盘 1 / 2 / 3 / 4，手柄十字键 上 / 右 / 下 / 左（十字键不再管升降，升降只用扳机）。
 *   cup：'clear' 透明面朝上 / 'gray' 不透明面朝上
 *   pin：'alliance' 队色 Pin（红 RY / 蓝 BY）/ 'YY' 双黄 Pin
 *   up ：Pin 哪一端朝上 —— 'alliance' 队色端 / 'Y' 黄色端（双黄 Pin 两端都是黄的）
 * 切换时屏幕上会弹出这四种的图示（见 ui.js → createLoadPicker）。
 */
const LOAD_MODES = [
  { key: 'load.m1', cup: 'clear', pin: 'alliance', up: 'alliance', pad: 'up',    digit: '1' },
  { key: 'load.m2', cup: 'clear', pin: 'YY',       up: 'Y',        pad: 'right', digit: '2' },
  { key: 'load.m3', cup: 'clear', pin: 'alliance', up: 'Y',        pad: 'down',  digit: '3' },
  { key: 'load.m4', cup: 'gray',  pin: 'alliance', up: 'alliance', pad: 'left',  digit: '4' },
];

const CONTROLS = {
  // 标准键位（单人模式、以及双人里只有一个人用键盘时用的就是这一套，队伍要求）：
  //   左手 WASD 管底盘，右手 I 升 / K 降，J 与 L 都是钩爪开合（按一下切换）
  keyboard: {
    arcadeFwd: ['KeyW', 'ArrowUp'], arcadeBack: ['KeyS', 'ArrowDown'],
    arcadeLeft: ['KeyA', 'ArrowLeft'], arcadeRight: ['KeyD', 'ArrowRight'],
    liftUp: ['KeyI'], liftDown: ['KeyK'],
    clawToggle: ['KeyJ', 'KeyL'],   // 队伍要求：J、L 都是钩爪开合，按一下切换
    armCCW: ['KeyU'], armCW: ['KeyO'],  // 翻 Toggle 的转臂：U 两个一起反转（逆时针）、O 两个一起正转（顺时针），按住一直转
    // 装填状态 1–4（横着的一排 1234，见 LOAD_MODES）
    load1: ['Digit1'], load2: ['Digit2'], load3: ['Digit3'], load4: ['Digit4'],
    upright: ['KeyM'],           // 一键扶正：把车扶回正常可行驶
    uprightEls: ['KeyN'],        // 扶正元素：扶起附近躺倒的 Pin / Cup
    view: ['KeyV'],
    pause: ['Escape', 'KeyP'],
  },
  // ↓ 下面两套只在**双人对战两个人共用一个键盘**时用（一人一半键盘，一个键都不重）。
  // P1 键位（左半边，队伍要求）：WASD 底盘，Q 升 / E 降，空格钩爪开合
  keyboard1: {
    arcadeFwd: ['KeyW'], arcadeBack: ['KeyS'],
    arcadeLeft: ['KeyA'], arcadeRight: ['KeyD'],
    liftUp: ['KeyQ'], liftDown: ['KeyE'],
    clawToggle: ['Space'],       // 空格：按一下切换（开→合、合→开）
    armCCW: ['KeyZ'], armCW: ['KeyC'],
    load1: ['Digit1'], load2: ['Digit2'], load3: ['Digit3'], load4: ['Digit4'],
    upright: ['KeyM'],
    uprightEls: ['KeyN'],
    view: ['KeyV'],
    pause: ['Escape', 'KeyP'],
  },
  // P2 键位（右半边，队伍要求）：
  //   IJKL 底盘（I/K 前后，J/L 转向），↑ / ↓ 升降，← / → 都是钩爪开合（按一下切换）
  //   装填状态 7 / 8 / 9 / 0，O 切换视角，; 一键扶正，' 扶正元素
  //   暂停不单独给 P2：Esc / P 是全局的，谁按都能暂停
  keyboard2: {
    arcadeFwd: ['KeyI'], arcadeBack: ['KeyK'],
    arcadeLeft: ['KeyJ'], arcadeRight: ['KeyL'],
    liftUp: ['ArrowUp'], liftDown: ['ArrowDown'],
    clawToggle: ['ArrowLeft', 'ArrowRight'],
    armCCW: ['Comma'], armCW: ['Period'],
    load1: ['Digit7'], load2: ['Digit8'], load3: ['Digit9'], load4: ['Digit0'],
    upright: ['Semicolon'],
    uprightEls: ['Quote'],
    view: ['KeyO'],
    pause: [],
  },
  // 手柄（队伍要求）：
  //   左摇杆只操作前后（Y 轴），右摇杆只操作左右（X 轴）—— 两个摇杆各用一个轴，都是 arcade
  //   上升 = 右扳机 R2；下降 = 左扳机 L2（**十字键不再管升降**，改成装填状态 1–4）
  //   R1（右肩键）= 两个转臂一起顺时针（正转），L1（左肩键）= 一起逆时针（反转），按住一直转
  //   A 键 = 爪子开合（按一下切换）
  //   十字键 上 / 右 / 下 / 左 = 装填状态 1 / 2 / 3 / 4（见 LOAD_MODES）
  //   Y 键一键扶正（车身）；X 键扶正元素；A 键在菜单里是「确认」，B 是「取消」
  //   暂停 = Start 或 Home
  // 按钮编号用 W3C 标准映射：0 A 1 B 2 X 3 Y 4 L1 5 R1 6 L2 7 R2 8 Back 9 Start
  //   12 十字键↑ 13 十字键↓ 14 十字键← 15 十字键→ 16 Home
  gamepad: {
    leftAxis: 1,             // 左摇杆 Y 轴 → 前进 / 后退
    rightAxis: 2,            // 右摇杆 X 轴 → 左转 / 右转（往右推 = 右转）
    liftUp: [7],             // R2（右扳机）
    liftDown: [6],           // L2（左扳机）
    clawToggle: [],          // A 让给转臂（后向翻 Toggle），钩爪改用 R1 / L1
    clawOpen: [4],           // L1 → 开爪子（停止吸取、张开）
    clawClose: [5],          // R1 → 吸取（开始吸取 + 合爪）
    clawSoft: [1],           // B → 慢慢吸取（滚轮慢转，抓着的东西不容易被甩出去）
    armCW: [0],              // A → 转臂后向（正转 = 上端往「车内偏车尾」转，够得着车尾的 Toggle）
    armCCW: [2],             // X → 转臂侧向（反转，够得着车侧的 Toggle）
    load1: [12],             // 十字键 ↑
    load2: [15],             // 十字键 →
    load3: [13],             // 十字键 ↓
    load4: [14],             // 十字键 ←
    upright: [3],            // Y 键 → 一键扶正（车身）
    uprightEls: [],          // X 让给转臂；扶正元素需要的话在设置里另绑
    view: [8],               // Back / Select
    pause: [9, 16],          // Start / Home
    buttonThreshold: 0.5,    // 扳机按下的判定阈值
    // 菜单里的手柄操作（不可重绑，见 js/padUI.js）：左摇杆 / 十字键选中，A 确认，B 取消
    uiConfirm: [0],
    uiCancel: [1],
  },
  deadzone: 0.05,            // 摇杆死区默认 5%
  // 底盘手感从哪来（队伍要求 2026-10-21：「利用真实代码反推操作手感」）：
  //   'code' 照队伍程序里的 usercontrol 算（js/driverCode.js）：摇杆 → V5 遥控器读数 → 跑一遍代码 → 马达百分比，
  //          灵敏度不参与（实车代码里没有缩放就是 100%）；自动程序编辑框里粘贴的程序有 usercontrol 就用它，没有就用队伍实车那一份
  //   'sim'  模拟器自己的换算（前后 / 转向分别乘灵敏度，再按比例合成左右）
  driveFrom: 'code',
  // 底盘马达（队伍 2026-10-22：不确定是蓝还是绿）：'green' 绿 200rpm + 48:36 加速 / 'blue' 蓝 600rpm + 36:48 减速（robot.config.js → drive.motorOptions）
  driveMotor: 'green',
  // 灵敏度（队伍要求降低；设置里可调）：
  //   底盘手感「模拟器换算」：最终输出 = 输入 × 灵敏度（三种输入都生效）
  //   底盘手感「实车代码」：键盘 / 手机按下 = 虚拟摇杆推到灵敏度那么远，再交给队伍代码；手柄按摇杆实际位置，不缩放
  //   drive：前进 / 后退；turn：转向（2026-10-21 45% → 35%：实车代码下按满转向约 450°/s，太快）；lift：升降速度（相对满速）
  sensitivity: { drive: 0.65, turn: 0.35, lift: 0.6 },
  // 转向曲线（队伍要求 2026-12-04「转向灵敏度太高，改成二次函数」）：
  //   'quadratic' 转向输出 = 推杆位置²（保留正负号）：推一半只转 25%，推满仍是 100%，小幅修正更细；
  //   'linear'    原样。作用在转向那一个轴上（手柄右摇杆 X、手机转向摇杆、键盘推杆斜坡），在灵敏度 / 队伍代码之前。
  //   注意：这是模拟器里的遥控器曲线。实车要一样的手感，得队伍自己在 usercontrol 里写。
  turnCurve: 'quadratic',
  // 代码里没写 setStopping 时底盘马达怎么停（VEXcode）：brake / coast / hold。PROS 程序固定是 coast（PROS 的默认）。
  // 默认跟 robot.config.js → drive.codeDefaultStopping（brake），理由见那里
  driveStopping: 'brake',
  // 手感 / 视角（设置 →「视角 / 手感」，队伍要求「真实模拟比赛」）
  feel: {
    // 键盘模拟推杆：真实 V5 遥控的底盘是模拟摇杆，拇指推满要一点时间；键盘按下就是满，所以加一个斜坡。
    // 只作用在底盘（前后 / 转向）—— 升降、爪子在实车上本来就是数字按键（L1/L2/R1/R2），保持立即响应。
    kbRise: 0.12,            // 0 → 满 用时（s）【推测：拇指快推一下约 0.1s】；0 = 关掉斜坡（按下即满）
    kbFall: 0.08,            // 松开回 0 用时（s）：摇杆自带回中弹簧，比推出去快
    // 站位视角：'real' 真实驾驶员站位（眼高、离围栏的距离按真人）/ 'high' 高位俯视（原来那个能看全场的机位）
    station: 'real',
    eyeHeight: 1.6,          // 真实站位的眼高（m）【推测：高中生站立眼高约 1.5–1.7m，场地在地面上】
    eyeBack: 0.55,           // 眼睛离围栏内沿（m）：围栏厚度 + 联盟站离围栏约一英尺（Override Q&A 3161）+ 站在线后
    track: 0.65,             // 真实站位时注视点跟着自己的车走多少：0 = 一直看场地中心，1 = 一直盯着车
    // 鼠标转头（模拟人头左右转）：'cursor' 跟着光标（分屏时只动光标所在那一半的玩家）/ 'p1' 只给 P1 / 'off'
    head: 'cursor',
    headScale: 1.0,          // 转头幅度倍数（0–2）；基础幅度：真实站位 ±20°、高位 ±8°、跟车 ±6°
    // 抓着 Pin / Cup 时在它正下方（下面那件的顶上 / 空 Goal 口 / 地面）画竖直投影，堆叠时看对没对齐。
    // 队伍要求去掉（瞄准要更难，和实车一样只能靠眼睛对）：默认关，想用可以在设置里打开。换了键名，旧存档里的「开」不再生效
    aimShadow: false,
    // 操控的惯性和延迟（队伍要求：瞄准更难，更像实车）。difficulty 是一键套用的难度档（见 FEEL_LEVELS），
    // 单独改了下面任意一项、和三档都对不上就是 'custom'
    // 默认 'real'（实车）：人为的「底盘惯性」去掉 —— 车的惯性由马达模型（V5 速度环 + 扭矩曲线 + 加速度上限）和车重自己产生；
    // 延迟只留遥控器无线链路那一段（代码自己的 20ms 循环在 driverCode 里按周期跑，不用再算进来）
    difficulty: 'real',
    rev: 3,                  // 存档版本：v2 起默认是「实车」档（旧存档里还是「普通」默认值的，升级时换成实车档）；v3 转向灵敏度默认 35%
    inputDelay: 0.03,        // 遥控器 → 主控的无线链路延迟（s）【推测：VEXnet 约 20–40ms】
    driveInertia: 0,         // 底盘指令的一阶滞后（s）：实车档不加（0）；普通 / 困难档人为加一点
    liftSway: 1.0,           // 两级升降左右晃动的强度倍数（0 = 关；robot.config.js → lift.sway）
  },
  // 操控方式（设置里切换）：'touch' 手机 / 'keyboard' 键盘 / 'gamepad' 手柄；null = 自动（触屏设备为手机，否则键盘）。
  // 键盘、手柄模式下隐藏屏幕上的虚拟按键；三种输入始终同时有效。
  device: null,
  // 屏幕遥控器（SPEC 9.4）：show = null 自动（电脑显示、手机不显示）/ true / false；大小、透明度、1P 时的位置
  overlay: { show: null, scale: 1.0, opacity: 0.85, pos: 'center' },
  touch: {
    // 手机操控（按队伍要求，替代 SPEC 9.2 的两个竖向 tank 摇杆）：
    //   左下竖向摇杆 = 前进 / 后退，右下横向摇杆 = 左转 / 右转，内部换算成左右轮组输出（与键盘相同）
    scale: 1.0,              // 手机虚拟按键大小（倍数）
    opacity: 0.55,           // 手机虚拟按键透明度
  },
};
/**
 * 操控难度（设置 →「操控」→ 难度，队伍要求）：一键套用延迟、惯性、晃动、键盘推杆斜坡。
 *   real   实车（默认）：底盘照队伍 usercontrol 算（driveFrom = 'code'），只加遥控器无线延迟，不加人为惯性
 *   easy   简单：指哪打哪 —— 没有延迟、没有惯性、升降不晃，键盘按下即满
 *   normal 普通：接近实车（默认）
 *   hard   困难：延迟更大、底盘更「肉」、升降晃得更厉害，对位要等它稳住
 */
const FEEL_LEVELS = {
  // 实车（默认）：配合 driveFrom = 'code'，摇杆到马达照队伍代码算，这里只有无线链路延迟
  real:   { inputDelay: 0.03, driveInertia: 0,    liftSway: 1.0, kbRise: 0.12, kbFall: 0.08 },
  easy:   { inputDelay: 0,    driveInertia: 0,    liftSway: 0,   kbRise: 0,    kbFall: 0 },
  normal: { inputDelay: 0.08, driveInertia: 0.16, liftSway: 1.0, kbRise: 0.12, kbFall: 0.08 },
  hard:   { inputDelay: 0.16, driveInertia: 0.28, liftSway: 1.8, kbRise: 0.18, kbFall: 0.12 },
};
return { ACTIONS, CONTROLS, LOAD_MODES, FEEL_LEVELS };
});
