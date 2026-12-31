// 设置面板（SPEC 第 9.2、14 节）—— 按「生化危机」系列（RE 引擎）选项菜单的逻辑重做（队伍要求）
// ---------------------------------------------------------------
// 布局：左边是分类（操控 / 按键 / 视角 / 比赛 / 画面 / 声音·语言），分类上面一个搜索框；
// 中间一行一个设置；底部说明栏写着当前选中那一行是干什么的，右下角是操作提示和「恢复本页默认」。
// 控件统一成两种（以前有开关、下拉、分段按钮、点一下循环四种，用户找不到、也不知道怎么改）：
//   选项行  ◀ 值 ▶       所有「几个里选一个」的设置（包括开 / 关）；值下面的小点 = 一共几档、现在第几档
//   滑块行  ◀ ━━●── 值 ▶  所有连续数值
// 另外只有「按钮行」（试听、全屏这种动作）和「信息行」（只读）。按键绑定页仍然是表格。
// 操作：
//   键盘  ↑↓ 选行，←→ 改值（Enter / 空格 = 下一档），Q / E 或 PageUp / PageDown 切换分类，Esc 返回
//   手柄  摇杆 / 十字键 ↑↓ 选行、←→ 改值，A = 下一档，LB / RB 切换分类，B 返回（padUI.js）
//   鼠标  悬停看说明，点 ◀ ▶ 或直接点值（= 下一档），滑块可以拖
// 改动立即生效并保存（localStorage），没有「应用」按钮。

// 依赖：js/ui.js、js/i18n.js、js/config/controls.config.js、js/config/graphics.config.js、js/input.js、js/touchControls.js、js/audio.js
VEX.define("js/settings.js", ["js/ui.js", "js/i18n.js", "js/config/controls.config.js", "js/config/graphics.config.js", "js/input.js", "js/touchControls.js", "js/audio.js"], function () {
'use strict';
const { el, tx, modal, icon } = VEX.req("js/ui.js");
const { t, addStrings, onLangChange, setLang, getLang } = VEX.req("js/i18n.js");
const { ACTIONS, CONTROLS, FEEL_LEVELS } = VEX.req("js/config/controls.config.js");
const FEEL_KEYS = ['inputDelay', 'driveInertia', 'liftSway', 'kbRise', 'kbFall'];
/** 当前手感对上哪一档难度（五项都一样才算），对不上 = 'custom' */
function feelLevelOf(F) {
  for (const [k, L] of Object.entries(FEEL_LEVELS)) if (FEEL_KEYS.every((n) => Math.abs((+F[n] || 0) - L[n]) < 1e-6)) return k;
  return 'custom';
}
const { GRAPHICS } = VEX.req("js/config/graphics.config.js");
const { saveControls, Input } = VEX.req("js/input.js");
const { currentDevice } = VEX.req("js/touchControls.js");
const { audio } = VEX.req("js/audio.js");

addStrings({
  zh: {
    'set.title': '设置', 'set.keys': '键盘', 'set.pad': '手柄', 'set.touch': '触控', 'set.perf': '性能', 'set.lang': '语言',
    'set.audio': '音效', 'set.audioOn': '开启音效', 'set.audioVol': '总音量', 'set.audioTest': '试听比赛音效（开始 + 时间到）',
    'set.audioNote': '比赛开始、时间到、Endgame、暂停、中止用的是 VEX Tournament Manager 的真实音效；电机转动、升降、碰撞的声音按物理状态现场合成（音高、音量跟转速和撞击力度走）。',
    'set.audioMotor': '电机 / 升降声音', 'set.audioImpact': '碰撞声音', 'set.audioImpactTest': '试听碰撞（塑料 / Toggle / 车身）',
    'set.audioCustom': '想换成真实的 V5 电机录音：把录音放进 assets/sounds/custom/（说明见那里的 README），运行 node tools/embed-sounds.mjs。',
    'set.action': '功能', 'set.key': '按键', 'set.pressKey': '请按新按键…（Esc 取消）', 'set.pressPad': '请按手柄按钮…',
    'set.add': '+', 'set.reset': '恢复默认', 'set.arcade': '前后 + 转向（W/S 前进后退、A/D 左转右转）；关闭 = tank（标准：W/S 左侧轮组、↑/↓ 右侧轮组；共用键盘时 P1 用 W/S + R/F、P2 用 I/K + ↑/↓）',
    'set.keymap': '键位组', 'set.keymapStd': '标准', 'set.keymap1': '共用 · P1', 'set.keymap2': '共用 · P2',
    'set.keymapNote': '「标准」= 单人模式、以及双人里只有一个人用键盘时用的那一套（WASD + I/K + J/L）。双人对战两个人共用一个键盘时改用另外两套，一人一半键盘：P1 用 WASD / Q / E / 空格，P2 用 IJKL / ↑↓ / ←→。',
    'set.sens': '灵敏度（底盘手感选「实车代码」时：键盘 / 手机按下 = 虚拟摇杆推多远，手柄照摇杆实际位置）', 'set.sensDrive': '前进 / 后退', 'set.sensTurn': '转向', 'set.sensLift': '升降速度',
    'set.deadzone': '摇杆死区', 'set.tcScale': '虚拟按键大小', 'set.tcOpacity': '虚拟按键透明度',
    'set.device': '操控方式', 'dev.touch': '手机（屏幕虚拟按键）', 'dev.keyboard': '键盘', 'dev.gamepad': '手柄',
    'set.deviceNote': '键盘、手柄模式下隐藏屏幕上的虚拟按键。三种输入始终同时有效。',
    'set.touchNote': '左下竖向摇杆：前进 / 后退；右下横向摇杆：左转 / 右转。',
    'set.fullscreen': '全屏 + 横屏', 'set.padStatus': '手柄', 'set.padNone': '未连接（按任意手柄按钮唤醒）',
    'set.leftAxis': '前进 / 后退：轴', 'set.rightAxis': '左转 / 右转：轴', 'set.btn': '按钮',
    'act.leftFwd': 'tank · 左侧轮组 前', 'act.leftBack': 'tank · 左侧轮组 后', 'act.rightFwd': 'tank · 右侧轮组 前', 'act.rightBack': 'tank · 右侧轮组 后',
    'act.liftUp': '升降 上（长按）', 'act.liftDown': '升降 下（长按）', 'act.clawToggle': '钩爪 吸取 / 放下（按一下切换）', 'act.clawOpen': '钩爪 开爪子（停止吸取、张开）', 'act.clawClose': '钩爪 吸取（合爪）', 'act.clawSoft': '钩爪 慢慢吸取（抓得更牢）', 'act.armCW': '转臂 后向（正转，翻车尾的 Toggle，长按）', 'act.armCCW': '转臂 侧向（反转，翻车侧的 Toggle，长按）',
    'act.load1': '装填状态 1 · Cup 透明朝上 / Pin 队色端朝上', 'act.load2': '装填状态 2 · Cup 透明朝上 / 双黄 Pin',
    'act.load3': '装填状态 3 · Cup 透明朝上 / Pin 黄色端朝上', 'act.load4': '装填状态 4 · Cup 不透明朝上 / Pin 队色端朝上',
    'act.upright': '一键扶正（把车扶回正常可行驶）',
    'act.uprightEls': '扶正元素（扶起附近倒着的元素）', 'act.view': '切换视角', 'act.pause': '暂停',
    'set.loadNote': '装填状态：键盘 1 / 2 / 3 / 4，手柄十字键 上 / 右 / 下 / 左（所以十字键不再管升降，升降只用扳机）。按一下屏幕上会弹出四种样式的图示。',
    'set.padUi': '菜单里的手柄操作：左摇杆 / 十字键 选中，A 确认，B 取消。',
    'act.arcadeFwd': '前进', 'act.arcadeBack': '后退', 'act.arcadeLeft': '左转', 'act.arcadeRight': '右转',
    'tc.leftStick': '前进 / 后退', 'tc.rightStick': '左转 / 右转', 'tc.liftUp': '升', 'tc.liftDown': '降',
    'tc.clawToggle': '吸取', 'tc.loadMode': '装填状态', 'tc.upright': '扶正车身', 'tc.uprightEls': '扶正元素',
    'pause.title': '已暂停', 'pause.resume': '继续', 'pause.settings': '设置', 'pause.view': '切换视角',
    'rotate.hint': '请把手机横过来',
    'set.tab.graphics': '图像质量', 'set.tab.physics': '物理参数', 'set.tab.audio': '音效', 'set.tab.controls': '控制映射',
    'set.physInfo': '物理引擎（只读，画质档位决定物理频率）',
  },
  en: {
    'set.title': 'Settings', 'set.keys': 'Keyboard', 'set.pad': 'Gamepad', 'set.touch': 'Touch', 'set.perf': 'Performance', 'set.lang': 'Language',
    'set.audio': 'Audio', 'set.audioOn': 'Sound on', 'set.audioVol': 'Master volume', 'set.audioTest': 'Preview match sounds (start + time up)',
    'set.audioNote': 'Match start, time up, Endgame, pause and abort use the real VEX Tournament Manager sounds; motors, lift and impacts are synthesized live from the physics (pitch and volume follow motor speed and impact strength).',
    'set.audioMotor': 'Motors / lift', 'set.audioImpact': 'Impacts', 'set.audioImpactTest': 'Preview impacts (plastic / Toggle / robot)',
    'set.audioCustom': 'To use a real V5 motor recording: put it in assets/sounds/custom/ (see the README there) and run node tools/embed-sounds.mjs.',
    'set.action': 'Action', 'set.key': 'Keys', 'set.pressKey': 'Press a key… (Esc to cancel)', 'set.pressPad': 'Press a gamepad button…',
    'set.add': '+', 'set.reset': 'Reset to default', 'set.arcade': 'Drive + turn (W/S forward/back, A/D turn); off = tank (standard: W/S left side, ↑/↓ right side; shared keyboard: P1 W/S + R/F, P2 I/K + ↑/↓)',
    'set.keymap': 'Key set', 'set.keymapStd': 'Standard', 'set.keymap1': 'Shared · P1', 'set.keymap2': 'Shared · P2',
    'set.keymapNote': '"Standard" is the set used in single player and when only one player is on the keyboard (WASD + I/K + J/L). When two players share one keyboard they use the other two sets, half a keyboard each: P1 gets WASD / Q / E / Space, P2 gets IJKL / ↑↓ / ←→.',
    'set.sens': 'Sensitivity (with Team code drive feel: how far a key / touch press pushes the virtual stick; gamepads use the real stick position)', 'set.sensDrive': 'Forward / back', 'set.sensTurn': 'Turning', 'set.sensLift': 'Lift speed',
    'set.deadzone': 'Stick dead zone', 'set.tcScale': 'Touch control size', 'set.tcOpacity': 'Touch control opacity',
    'set.device': 'Control mode', 'dev.touch': 'Phone (on-screen controls)', 'dev.keyboard': 'Keyboard', 'dev.gamepad': 'Gamepad',
    'set.deviceNote': 'Keyboard and gamepad modes hide the on-screen controls. All three inputs always stay active.',
    'set.touchNote': 'Bottom-left vertical stick: forward / back; bottom-right horizontal stick: turn left / right.',
    'set.fullscreen': 'Fullscreen + landscape', 'set.padStatus': 'Gamepad', 'set.padNone': 'Not connected (press any button)',
    'set.leftAxis': 'Forward / back: axis', 'set.rightAxis': 'Turn: axis', 'set.btn': 'Button',
    'act.leftFwd': 'Tank · left side forward', 'act.leftBack': 'Tank · left side back', 'act.rightFwd': 'Tank · right side forward', 'act.rightBack': 'Tank · right side back',
    'act.liftUp': 'Lift up (hold)', 'act.liftDown': 'Lift down (hold)', 'act.clawToggle': 'Claw intake on / release (toggle)', 'act.clawOpen': 'Claw open (stop intake & open)', 'act.clawClose': 'Claw intake (close & grab)', 'act.clawSoft': 'Claw slow intake (holds tighter)', 'act.armCW': 'Toggle arms rearward (forward, flips the toggle behind you, hold)', 'act.armCCW': 'Toggle arms sideways (reverse, flips the toggle beside you, hold)',
    'act.load1': 'Match load 1 · Cup clear up / Pin alliance end up', 'act.load2': 'Match load 2 · Cup clear up / double-yellow Pin',
    'act.load3': 'Match load 3 · Cup clear up / Pin yellow end up', 'act.load4': 'Match load 4 · Cup opaque up / Pin alliance end up',
    'act.upright': 'Right the robot (flip it back onto its wheels)',
    'act.uprightEls': 'Stand up nearby tipped elements', 'act.view': 'Switch view', 'act.pause': 'Pause',
    'set.loadNote': 'Match load state: keys 1 / 2 / 3 / 4, or D-pad up / right / down / left (so the D-pad no longer moves the lift — triggers only). A picker with the four styles pops up when you switch.',
    'set.padUi': 'In menus the gamepad navigates: left stick / D-pad to move, A to confirm, B to cancel.',
    'act.arcadeFwd': 'Forward', 'act.arcadeBack': 'Back', 'act.arcadeLeft': 'Turn left', 'act.arcadeRight': 'Turn right',
    'tc.leftStick': 'Forward / back', 'tc.rightStick': 'Turn left / right', 'tc.liftUp': 'Up', 'tc.liftDown': 'Down',
    'tc.clawToggle': 'Intake', 'tc.loadMode': 'Match load', 'tc.upright': 'Right robot', 'tc.uprightEls': 'Upright elements',
    'pause.title': 'Paused', 'pause.resume': 'Resume', 'pause.settings': 'Settings', 'pause.view': 'Switch view',
    'rotate.hint': 'Please rotate your phone to landscape',
    'set.tab.graphics': 'Graphics', 'set.tab.physics': 'Physics', 'set.tab.audio': 'Audio', 'set.tab.controls': 'Controls',
    'set.physInfo': 'Physics engine (read-only; the graphics tier sets the physics rate)',
  },
});

// ---- 新版设置界面的文字（分类、选项、每一行的说明）----
addStrings({
  zh: {
    'set.cat.controls': '操控', 'set.cat.bindings': '按键', 'set.cat.camera': '视角',
    'set.cat.match': '比赛', 'set.cat.display': '画面', 'set.cat.audio': '声音 · 语言',
    'set.catD.controls': '机器人怎么响应你的输入：操控方式、灵敏度、键盘推杆、手柄死区、手机按键。',
    'set.catD.bindings': '每个功能绑在哪个键 / 按钮上。',
    'set.catD.camera': '站位视角（真实站位 / 高位俯视）和鼠标转头。',
    'set.catD.match': '比赛流程、训练辅助、物理引擎信息。',
    'set.catD.display': '画面每一项都能单独设（分辨率、抗锯齿、阴影、物理频率、毛玻璃、帧率）；低 / 中 / 高是一键预设。',
    'set.catD.audio': '音效、音量和界面语言。',
    'set.search': '搜索设置…', 'set.searchRes': '搜索结果', 'set.searchNone': '没有匹配的设置',
    'set.resetPage': '恢复本页默认', 'set.resetConfirm': '再按一次确认', 'set.resetDone': '已恢复默认',
    'set.hintKb': '↑↓ 选择　←→ 调整　Q / E 切换分类　Esc 返回',
    'set.hintPad': 'LB / RB 分类　A 下一档　B 返回',
    'set.on': '开', 'set.off': '关', 'set.goto': '前往',
    'set.secOverlay': '屏幕遥控器', 'set.ovShow': '显示遥控器', 'set.ovShowD': '屏幕底部显示一个遥控器，实时同步你的摇杆和按键：用键盘时显示「在真遥控器上等效要怎么推、按哪个键」。自动 = 电脑上显示、手机上不显示（虚拟按键本身就是遥控器）。',
    'ov.auto': '自动', 'ov.on': '显示', 'ov.off': '隐藏', 'set.ovScale': '遥控器大小', 'set.ovScaleD': '屏幕遥控器的大小。', 'set.ovOpacity': '遥控器透明度', 'set.ovOpacityD': '屏幕遥控器的不透明度。',
    'set.ovPos': '遥控器位置（单人）', 'set.ovPosD': '单人时遥控器放在屏幕底部哪里；双人分屏时各在自己那半屏的底部。', 'ov.center': '底部居中', 'ov.left': '左下', 'ov.right': '右下',
    'set.secSens': '灵敏度', 'set.secGfxItems': '逐项设置', 'set.secKeyboard': '键盘', 'set.secPad': '手柄', 'set.secTouch': '手机',
    'set.secKbBind': '键盘键位', 'set.secPadBind': '手柄按键', 'set.secHead': '鼠标转头', 'set.secPhys': '物理引擎（只读）',
    'set.deviceD': '决定屏幕上要不要显示手机虚拟按键。键盘、手柄、手机三种输入始终同时有效，这里只影响显示。',
    'set.sensDriveD': '前进 / 后退的最大速度比例。100% = 马达满速。底盘手感是「实车代码」时：键盘 / 手机按下 = 虚拟摇杆往前推这么多，再交给队伍代码算（手柄照摇杆实际位置）。',
    'set.sensTurnD': '原地转向的最大速度比例，调低一点更容易对准 Pin / Cup。底盘手感是「实车代码」时：键盘 / 手机按下 = 虚拟摇杆往左右推这么多（35% ≈ 每秒转 160°；推满 ≈ 450°/s）。',
    'set.sensLiftD': '升降速度比例（相对 DR4B 满速）。',
    'set.kbDrive': '键盘驾驶方式', 'set.kbArcade': '前后 + 转向', 'set.kbTank': 'Tank（左右轮组）',
    'set.kbRise': '推杆推满用时', 'set.kbFall': '松手回中用时', 'set.kbInstant': '关（立即）',
    'set.feelLevel': '难度', 'set.feelLevelD': '一键套用下面的操控手感。实车（默认）：只有遥控器无线延迟，不加人为惯性，车的惯性全由马达和车重产生（配合「实车代码」手感）；简单：指哪打哪 —— 没有延迟、没有惯性、升降不晃，键盘按下即满；普通：加一点延迟和惯性；困难：延迟和惯性更大、升降晃得更厉害，对位要等它稳住。单独调了下面任意一项就显示「自定义」。',
    'feel.real': '实车', 'feel.easy': '简单', 'feel.normal': '普通', 'feel.hard': '困难', 'feel.custom': '自定义',
    'set.secDriveFrom': '底盘手感', 'set.driveFrom': '摇杆怎么变成马达速度',
    'set.driveFromD': '实车代码：照队伍程序里的 usercontrol 一遍一遍地跑（和实车一样按代码里的 wait 周期），摇杆读数、死区、arcade 加减、超过 100% 被截掉、曲线 / 慢速档全按代码来，键盘 / 手机按下等于把虚拟摇杆推到下面「灵敏度」那么远（手柄照摇杆实际推了多少）。自动程序编辑框里粘贴的程序有 usercontrol 就用它，没有就用队伍实车那一份。模拟器换算：前后 / 转向分别乘灵敏度，再按比例合成左右（以前的手感）。',
    'drv.code': '实车代码', 'drv.sim': '模拟器换算',
    'set.turnCurve': '转向曲线', 'set.turnCurveD': '二次：转向输出 = 推杆位置的平方，推一半只转 25%、推满还是 100%，小幅对准更稳；线性：推多少转多少。作用在手柄右摇杆、手机转向摇杆和键盘推杆上。这是模拟器里的曲线，实车要一样得在 usercontrol 里自己写。', 'tc.quadratic': '二次', 'tc.linear': '线性',
    'set.driveMotor': '底盘马达', 'dm.green': '绿 200rpm（48:36 加速）', 'dm.blue': '蓝 600rpm（36:48 减速）',
    'set.driveMotorD': '底盘 4 个马达装的是哪种齿轮盒（看马达上齿轮盒的颜色）。绿：200rpm，外部 48 齿带 36 齿加速，轮子 267rpm，满速约 1.15 m/s，推力大；蓝：600rpm，外部 36 齿带 48 齿减速，轮子 450rpm，满速约 1.95 m/s，推力约为绿的 56%，起步加到满速要更久。马达都是从 0 开始转上去的：电流上限 2.5A 下先恒扭矩加速（绿马达这时轮子会打滑，起步约 0.13 秒到满速），到约六成转速后扭矩才往下掉，满速由固件封顶。换了之后从下一局开始生效（自动程序里马达角度 ↔ 距离的换算也跟着变）。',
    'drv.infoTeam': '队伍实车（原样）', 'drv.infoPasted': '编辑框里的程序', 'drv.off': '没在用（模拟器换算）',
    'drv.infoFmt': '{src} · {mode} · {ms}ms 一遍 · {n} 个马达 · {stop}{cur}{lift}', 'drv.stop': '松手 {b}',
    'set.driveStopping': '默认停止方式', 'ds.brake': 'brake 刹车', 'ds.coast': 'coast 滑行', 'ds.hold': 'hold 锁住',
    'set.driveStoppingD': '代码里没写 setStopping 时，底盘马达速度给 0（松开摇杆）那一刻怎么停。V5 固件：速度目标为 0 时马达按自己的刹车方式停。brake：绕组短路，马达自己发电制动，满速松手约 8cm 停住；coast：绕组断开，只剩齿轮箱阻力，滑约 50cm；hold：锁住松手那一刻的位置，会往回顶。VEXcode 官方文档对默认值说法不一（C++ 写 coast、积木写 brake），按实车松手的感觉选。代码里写了 setStopping / stop(coast) 就照代码，PROS 程序默认 coast。', 'drv.cur': '（电流上限 {p}%）', 'drv.lift': ' · 含升降',
    'set.driverInfo': '读到的代码', 'set.driverInfoD': '现在用的是哪一份 usercontrol、从里面学到了什么：arcade / tank、读了哪几个摇杆轴、循环多少毫秒跑一遍、程序里一共几个马达（超过 8 个时 V5 主控给每个马达的电流变少，底盘推力跟着降）、升降是不是也照代码。',
    'set.secHandling': '操控手感', 'set.inputDelay': '操控延迟', 'set.inputDelayD': '按键 / 摇杆到车开始动之间的延迟：遥控无线链路、主控 20ms 循环、马达响应加起来。所有操控（底盘、升降、爪子、转臂）都会晚这么一点，和实车一样要提前预判。0 = 立即。',
    'set.driveInertia': '底盘惯性', 'set.driveInertiaD': '底盘指令的滞后：推杆推出去、松开或者换方向时，车要过一会儿才完全跟上，像车有分量。越大越「肉」，0 = 关。',
    'set.liftSway': '升降左右晃动', 'set.liftSwayD': '两级升降升得越高越软：起步、刹车、转弯时托架和爪子会左右晃几下，抓着的元素也跟着晃，对位时要等它稳住。0 = 关。',
    'set.kbRiseD': '真实 V5 遥控的底盘是模拟摇杆，拇指推满要一点时间；键盘按下就是满，这里用一个斜坡模拟推杆。只影响底盘，升降和爪子在实车上本来就是按键，立即响应。调成「关」= 以前的手感。',
    'set.kbFallD': '松开按键后推杆回到中间用的时间（摇杆有回中弹簧，所以比推出去快）。',
    'set.padStatusD': '浏览器要在你按过一次手柄按钮之后才会报告手柄。',
    'set.deadzoneD': '摇杆在中间附近这一圈里算 0，防止手柄漂移让车自己慢慢动。',
    'set.tcScaleD': '屏幕虚拟按键的大小。', 'set.tcOpacityD': '屏幕虚拟按键的透明度。',
    'set.fullscreenD': '手机上进入全屏并锁定横屏。',
    'set.bindKbD': '左键点一个按键胶囊重新绑定，右键删掉，点 + 再加一个。上面的「键位组」选要改哪一套。',
    'set.bindPadD': '左键点按钮编号重新绑定（然后按手柄上的键），右键删掉，点 + 再加一个。',
    'set.station': '站位视角', 'set.stReal': '真实站位', 'set.stHigh': '高位俯视',
    'set.stationD': '真实站位：相机在你本方联盟站里人的眼睛位置，视线跟着自己的车走，看不到的地方要转头 —— 和真实比赛看到的一样。高位俯视：原来那个在联盟站上方、能看全场的机位。',
    'set.eyeHeight': '眼高', 'set.eyeHeightD': '真实站位时眼睛离地多高。站着的高中生大约 1.5–1.7m。',
    'set.eyeBack': '离围栏距离', 'set.eyeBackD': '眼睛离场地围栏内沿多远（围栏厚度 + 联盟站离围栏约一英尺 + 人站在线后）。',
    'set.track': '视线跟随自己的车', 'set.trackD': '0% = 一直看场地中心；100% = 一直盯着车。不管怎么设，车都不会跑出画面。',
    'set.head': '鼠标转头', 'set.headCursor': '跟随光标', 'set.headP1': '只给 P1',
    'set.headD': '光标往左 / 右移，视角就往左 / 右转一点，像转头（机位不动）。光标在中间一圈不转，移出窗口自动回正。分屏时「跟随光标」只转光标所在那一半的玩家。',
    'set.headScale': '转头幅度', 'set.headScaleD': '100% = 真实站位最多转 20°、高位俯视 8°、跟车 6°、第一人称 25°。',
    'set.waitShort': '自动阶段结束后', 'set.waitKey': '按键继续', 'set.waitAuto': '3 秒后自动继续',
    'set.despawnShort': '躺地元素自动消失', 'set.despawnOn': '{s} 秒后消失',
    'set.dropShadow': '抓取下投影',
    'set.dropShadowD': '抓着 Pin / Cup 时，在它正下方画一块竖直投下去的影子：落在下面那件元素的顶上（或空 Goal 口、地面）。影子和下面那件的边对齐了，放下去就是对齐的；影子一半悬空就说明偏了。',
    'set.physInfoD': '物理引擎的参数，只读；物理频率由画质档位决定。',
    'set.fpsD': '', 'set.langD': '界面语言，立即生效。',
    'set.audioOnD': '关掉之后所有音效都不响。', 'set.audioVolD': '总音量。',
    'set.audioMotorD': '底盘电机、升降电机的声音（按转速实时合成）。', 'set.audioImpactD': '碰撞声（塑料、Toggle、车身）。',
  },
  en: {
    'set.cat.controls': 'Controls', 'set.cat.bindings': 'Bindings', 'set.cat.camera': 'Camera',
    'set.cat.match': 'Match', 'set.cat.display': 'Display', 'set.cat.audio': 'Audio & language',
    'set.catD.controls': 'How the robot responds to you: control mode, sensitivity, keyboard stick, gamepad dead zone, touch controls.',
    'set.catD.bindings': 'Which key / button does what.',
    'set.catD.camera': 'Station view (real driver / high overview) and mouse head-turn.',
    'set.catD.match': 'Match flow, training aids, physics engine info.',
    'set.catD.display': 'Every display item can be set on its own (resolution, AA, shadows, physics rate, frosted glass, frame rate); Low / Medium / High are one-click presets.',
    'set.catD.audio': 'Sound, volume and interface language.',
    'set.search': 'Search settings…', 'set.searchRes': 'Results', 'set.searchNone': 'No matching settings',
    'set.resetPage': 'Reset this page', 'set.resetConfirm': 'Press again to confirm', 'set.resetDone': 'Restored defaults',
    'set.hintKb': '↑↓ select   ←→ adjust   Q / E category   Esc back',
    'set.hintPad': 'LB / RB category   A next   B back',
    'set.on': 'On', 'set.off': 'Off', 'set.goto': 'Open',
    'set.secOverlay': 'On-screen controller', 'set.ovShow': 'Show controller', 'set.ovShowD': 'Shows a controller at the bottom of the screen that mirrors your sticks and buttons. On keyboard it shows how you would push / press on a real controller. Auto = on for desktop, off on phones (the touch buttons already are the controller).',
    'ov.auto': 'Auto', 'ov.on': 'Show', 'ov.off': 'Hide', 'set.ovScale': 'Controller size', 'set.ovScaleD': 'Size of the on-screen controller.', 'set.ovOpacity': 'Controller opacity', 'set.ovOpacityD': 'Opacity of the on-screen controller.',
    'set.ovPos': 'Controller position (1P)', 'set.ovPosD': 'Where the controller sits in single player; in split screen each one sits at the bottom of its half.', 'ov.center': 'Bottom center', 'ov.left': 'Bottom left', 'ov.right': 'Bottom right',
    'set.secSens': 'Sensitivity', 'set.secGfxItems': 'Individual settings', 'set.secKeyboard': 'Keyboard', 'set.secPad': 'Gamepad', 'set.secTouch': 'Touch',
    'set.secKbBind': 'Keyboard keys', 'set.secPadBind': 'Gamepad buttons', 'set.secHead': 'Mouse head-turn', 'set.secPhys': 'Physics engine (read-only)',
    'set.deviceD': 'Decides whether the on-screen touch controls are shown. Keyboard, gamepad and touch always work at the same time; this only affects what is displayed.',
    'set.sensDriveD': 'Maximum forward / back speed, for keyboard, gamepad and touch. 100% = full motor speed.',
    'set.sensTurnD': 'Maximum turning speed. A bit lower makes it easier to line up on a Pin / Cup.',
    'set.sensLiftD': 'Lift speed (relative to the DR4B at full speed).',
    'set.kbDrive': 'Keyboard drive', 'set.kbArcade': 'Drive + turn', 'set.kbTank': 'Tank (left / right sides)',
    'set.kbRise': 'Stick push time', 'set.kbFall': 'Stick return time', 'set.kbInstant': 'Off (instant)',
    'set.feelLevel': 'Difficulty', 'set.feelLevelD': 'One-click preset for the handling below. Easy: point and shoot — no latency, no inertia, no lift sway, keys are instant. Real robot (default): only the radio latency, no artificial inertia — the motors and robot mass make the inertia (pair with Team code drive feel). Normal: a bit of latency and inertia. Hard: more latency and inertia, the lift sways a lot, wait for it to settle before placing. Changing any single item shows Custom.',
    'feel.real': 'Real robot', 'feel.easy': 'Easy', 'feel.normal': 'Normal', 'feel.hard': 'Hard', 'feel.custom': 'Custom',
    'set.secDriveFrom': 'Drive feel', 'set.driveFrom': 'Stick → motor speed',
    'set.driveFromD': 'Team code: runs the usercontrol loop from the team program over and over at its own wait() period, exactly like the robot — stick readings, deadband, arcade mixing, clipping at 100%, curves and slow modes all come from the code; a key / touch press pushes the virtual stick as far as the sensitivity sliders below (gamepads use the real stick position). Uses the usercontrol in the program pasted in the autonomous editor, or the team robot\'s own code if there is none. Simulator: forward / turn scaled by sensitivity, then mixed proportionally (the old feel).',
    'drv.code': 'Team code', 'drv.sim': 'Simulator',
    'set.turnCurve': 'Turn curve', 'set.turnCurveD': 'Quadratic: turn output = stick position squared, so half stick turns at 25% and full stick is still 100%, steadier small corrections. Linear: output follows the stick. Applies to the gamepad right stick, the touch turn stick and the keyboard stick. This curve is only in the simulator; to match on the robot, write it in usercontrol yourselves.', 'tc.quadratic': 'Quadratic', 'tc.linear': 'Linear',
    'set.driveMotor': 'Drive motors', 'dm.green': 'Green 200 rpm (48:36 up)', 'dm.blue': 'Blue 600 rpm (36:48 down)',
    'set.driveMotorD': 'Which cartridge the 4 drive motors use (look at the cartridge colour). Green: 200 rpm, 48T driving 36T, wheels at 267 rpm, top speed about 1.15 m/s, more push. Blue: 600 rpm, 36T driving 48T, wheels at 450 rpm, about 1.95 m/s, about 56% of the push, takes longer to reach top speed. Motors always spin up from 0: constant torque at the 2.5 A current limit (green wheels slip here, about 0.13 s to top speed), torque falls off only after about 60% speed, and the firmware caps top speed. Applies from the next match (motor degrees ↔ distance in autonomous code follow too).',
    'drv.infoTeam': 'Team robot (verbatim)', 'drv.infoPasted': 'Editor program', 'drv.off': 'not in use (Simulator)',
    'drv.infoFmt': '{src} · {mode} · every {ms} ms · {n} motors · {stop}{cur}{lift}', 'drv.stop': 'release: {b}',
    'set.driveStopping': 'Default stopping', 'ds.brake': 'brake', 'ds.coast': 'coast', 'ds.hold': 'hold',
    'set.driveStoppingD': 'How the drive motors stop when the code sets velocity 0 (stick released) and never calls setStopping. V5 firmware: a motor with a zero velocity target stops using its brake mode. brake: windings shorted, the motor brakes itself, about 8 cm from full speed; coast: windings open, only gearbox drag, rolls about 50 cm; hold: locks the position at release and pushes back. VEXcode docs disagree on the default (C++ says coast, Blocks says brake), so pick whatever matches your robot. setStopping / stop(coast) in the code always wins; PROS programs default to coast.', 'drv.cur': ' (current limit {p}%)', 'drv.lift': ' · lift from code too',
    'set.driverInfo': 'Code in use', 'set.driverInfoD': 'Which usercontrol is in use and what was learned from it.',
    'set.secHandling': 'Handling', 'set.inputDelay': 'Control latency', 'set.inputDelayD': 'Delay between a key / stick and the robot reacting: radio link, the 20 ms brain loop and motor response. Applies to everything (drive, lift, claw, toggle arms), so you have to anticipate like on the real robot. 0 = instant.',
    'set.driveInertia': 'Drive inertia', 'set.driveInertiaD': 'Lag on the drive command: when you push, release or reverse the stick the robot takes a moment to fully follow, as if it has weight. 0 = off.',
    'set.liftSway': 'Lift side sway', 'set.liftSwayD': 'The two-stage lift gets softer the higher it goes: starting, braking and turning make the carriage and claw sway side to side, held elements too — wait for it to settle before you place. 0 = off.',
    'set.kbRiseD': 'The real V5 controller drives with analog sticks — your thumb takes a moment to push to full. A key is full the instant you press it, so a ramp emulates the stick. Drive only: lift and claw are buttons on the real controller and stay instant. "Off" = the old feel.',
    'set.kbFallD': 'How long the emulated stick takes to spring back to centre after you release the key.',
    'set.padStatusD': 'Browsers only report a gamepad after you press one of its buttons once.',
    'set.deadzoneD': 'Stick positions inside this circle count as zero, so a drifting stick does not creep the robot.',
    'set.tcScaleD': 'Size of the on-screen controls.', 'set.tcOpacityD': 'Opacity of the on-screen controls.',
    'set.fullscreenD': 'Go fullscreen and lock landscape on a phone.',
    'set.bindKbD': 'Click a key chip to rebind it, right-click to remove it, + to add another. "Key set" above picks which set you are editing.',
    'set.bindPadD': 'Click a button number to rebind it (then press a gamepad button), right-click to remove, + to add another.',
    'set.station': 'Station view', 'set.stReal': 'Real driver', 'set.stHigh': 'High overview',
    'set.stationD': 'Real driver: the camera is at a driver\'s eyes in your alliance station and follows your robot; to see elsewhere you turn your head — just like a real match. High overview: the original camera above the station that sees the whole field.',
    'set.eyeHeight': 'Eye height', 'set.eyeHeightD': 'How high the driver\'s eyes are above the floor. A standing high-school student is roughly 1.5–1.7 m.',
    'set.eyeBack': 'Distance from the wall', 'set.eyeBackD': 'How far the eyes are behind the inner edge of the field wall (wall thickness + roughly a foot of station gap + standing behind the line).',
    'set.track': 'Follow your robot', 'set.trackD': '0% = always look at the field centre; 100% = always look at the robot. Either way the robot never leaves the frame.',
    'set.head': 'Mouse head-turn', 'set.headCursor': 'Follow cursor', 'set.headP1': 'P1 only',
    'set.headD': 'Move the cursor left / right and the view turns a little that way, like turning your head (the camera does not move). Nothing happens near the centre, and it re-centres when the cursor leaves the window. In split screen "Follow cursor" only turns the player whose half the cursor is in.',
    'set.headScale': 'Head-turn amount', 'set.headScaleD': '100% = up to 20° in real driver view, 8° in high overview, 6° in chase view, 25° in first person.',
    'set.waitShort': 'After autonomous', 'set.waitKey': 'Press a key to continue', 'set.waitAuto': 'Continue after 3 s',
    'set.despawnShort': 'Despawn lying elements', 'set.despawnOn': 'After {s} s',
    'set.dropShadow': 'Held-element drop shadow',
    'set.dropShadowD': 'While holding a Pin / Cup, draws a straight-down shadow on whatever would catch it — the element below, an empty Goal, or the floor. When the shadow lines up with the element below, dropping it will stack cleanly; if half of it hangs in the air, you are off.',
    'set.physInfoD': 'Physics engine parameters, read-only; the physics rate comes from the quality tier.',
    'set.fpsD': '', 'set.langD': 'Interface language; takes effect immediately.',
    'set.audioOnD': 'Turn off to silence everything.', 'set.audioVolD': 'Master volume.',
    'set.audioMotorD': 'Drive and lift motor sounds (synthesized live from motor speed).', 'set.audioImpactD': 'Impact sounds (plastic, Toggle, robot).',
  },
});

const PAD_ACTIONS = ['liftUp', 'liftDown', 'clawToggle', 'clawOpen', 'clawClose', 'clawSoft', 'armCW', 'armCCW', 'load1', 'load2', 'load3', 'load4', 'upright', 'uprightEls', 'view', 'pause'];

function keyName(code) {
  const map = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Escape: 'Esc', Space: 'Space', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/' };
  if (map[code]) return map[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  return code;
}

const pct = (v) => Math.round(v * 100) + '%';
const meters = (v) => (+v).toFixed(2) + ' m';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/**
 * 一行设置。row 的几种 type：
 *   choice：{ key, desc, options: [{ value, key | label }], get(), set(v), enabled?(), vars? }
 *   slider：{ key, desc, min, max, step, fmt(v), get(), set(v), enabled?() }
 *   action：{ key, desc, run(), btn? }      info：{ key, desc, value(), live? }
 * 返回的元素带：_sync() 按当前值刷新、_step(dir) ←→、_activate() Enter / A / 点值。
 * hooks：{ changed(row, fromDrag)（改了值）, focus(el)（悬停 / 获得焦点 → 说明栏）}
 */
function buildRow(row, hooks) {
  const root = el('div', 'opt opt-' + row.type, { tabindex: '0' });
  root._row = row;
  const lbl = el('span', 'opt-lbl', { text: t(row.key, row.vars) });
  const enabled = () => !row.enabled || !!row.enabled();
  const arrow = (dir) => {
    const a = el('span', 'opt-arrow ' + (dir < 0 ? 'prev' : 'next'), { text: dir < 0 ? '◀' : '▶', role: 'button' });
    a.addEventListener('click', (e) => { e.stopPropagation(); root.focus({ preventScroll: true }); root._step(dir); });
    return a;
  };
  let val;
  if (row.type === 'choice') {
    const prev = arrow(-1), next = arrow(1);
    const text = el('span', 'opt-text'), pips = el('span', 'opt-pips');
    const mid = el('span', 'opt-mid', null, [text, pips]);
    val = el('span', 'opt-val', null, [prev, mid, next]);
    const idx = () => Math.max(0, row.options.findIndex((o) => o.value === row.get()));
    const label = (o) => (o.label != null ? o.label : t(o.key, o.vars || row.vars));
    const pick = (i) => {
      const o = row.options[i];
      if (!o || o.value === row.get()) return;
      row.set(o.value);
      hooks.changed(row);
    };
    root._sync = () => {
      const i = idx(), n = row.options.length;
      text.textContent = label(row.options[i]);
      pips.innerHTML = '';
      if (n > 1) for (let j = 0; j < n; j++) pips.append(el('i', j === i ? 'on' : null));
      prev.classList.toggle('end', i === 0);
      next.classList.toggle('end', i === n - 1);
      root.classList.toggle('disabled', !enabled());
    };
    // ←→ 到头就停（和 RE 菜单一样）；Enter / A / 点值 = 下一档，到头回到第一档
    root._step = (dir) => { if (enabled()) pick(clamp(idx() + dir, 0, row.options.length - 1)); };
    root._activate = () => { if (enabled()) pick((idx() + 1) % row.options.length); };
    mid.addEventListener('click', () => { root.focus({ preventScroll: true }); root._activate(); });
  } else if (row.type === 'slider') {
    const prev = arrow(-1), next = arrow(1);
    const input = el('input', null, { type: 'range', min: row.min, max: row.max, step: row.step, tabindex: '-1' });
    const out = el('span', 'opt-num');
    val = el('span', 'opt-val', null, [prev, el('span', 'opt-mid slider', null, [input]), next, out]);
    const fmt = row.fmt || ((v) => String(v));
    const fill = () => input.style.setProperty('--p', ((+input.value - row.min) / (row.max - row.min) * 100).toFixed(1) + '%');
    root._sync = () => {
      const v = +row.get();
      input.value = v; out.textContent = fmt(v); fill();
      prev.classList.toggle('end', v <= row.min + 1e-9);
      next.classList.toggle('end', v >= row.max - 1e-9);
      const on = enabled();
      root.classList.toggle('disabled', !on);
      input.disabled = !on;
    };
    root._step = (dir) => {
      if (!enabled()) return;
      const v = clamp(Math.round((+row.get() + dir * row.step) / row.step) * row.step, row.min, row.max);
      const r = +v.toFixed(4);
      if (r === +row.get()) return;
      row.set(r);
      hooks.changed(row);
    };
    root._activate = () => {};
    input.addEventListener('input', () => { row.set(+input.value); out.textContent = fmt(+input.value); fill(); hooks.changed(row, true); });
    input.addEventListener('pointerdown', () => root.focus({ preventScroll: true }));
  } else if (row.type === 'action') {
    const b = el('span', 'opt-btn' + (row.danger ? ' danger' : ''), { text: row.btn ? t(row.btn) : '▶' });
    val = el('span', 'opt-val', null, [b]);
    root._sync = () => root.classList.toggle('disabled', !enabled());
    root._step = () => {};
    root._activate = () => { if (enabled()) row.run(); };
    root.addEventListener('click', () => root._activate());
  } else {   // info
    const v = el('span', 'opt-info');
    val = el('span', 'opt-val', null, [v]);
    root._sync = () => { v.textContent = row.value(); };
    root._step = () => {};
    root._activate = () => {};
  }
  root.append(lbl, val);
  root.addEventListener('mouseenter', () => hooks.focus(root));
  root.addEventListener('focus', () => hooks.focus(root));
  root._sync();
  return root;
}

/**
 * 设置面板（模态框）。
 * ctx：{ input, input2, touch, fullscreen(), physicsInfo() → [[labelKey, value]], onFeel()（视角 / 手感改了） }
 * panes：{ graphics: graphicsSettingsTab(…)（用它的 ctrl / tierTable）, physics: matchSettingsTab(…)（用它的 load / save） }
 * @returns { open(tab), modal }；tab：'controls' | 'bindings' | 'camera' | 'match' | 'display' | 'audio'
 *   （旧名字也认：'graphics' → 画面，'physics' → 比赛）
 */
function createSettings(uiRoot, ctx, panes = {}) {
  const m = modal(uiRoot, 'set.title', { wide: true });
  const box = m.root.querySelector('.modal');
  m.root.classList.add('settings-wrap');
  box.classList.add('settings-modal');
  const { input, touch } = ctx;
  const c = input.controls;
  const gfx = panes.graphics && panes.graphics.ctrl;
  const match = panes.physics && panes.physics.load ? panes.physics : null;
  // 改了键位 / 灵敏度：两个玩家的 Input 都要重建（P2 读另一套键位）
  const save = () => {
    saveControls(c);
    for (const inp of [input, ctx.input2]) { if (inp) { inp.rebuildKeyMap(); inp._recompute(); } }
    if (touch) touch.apply();
  };
  const saveFeel = () => { saveControls(c); if (ctx.onFeel) ctx.onFeel(); };
  const saveOverlay = () => { saveControls(c); if (ctx.onOverlay) ctx.onOverlay(); };
  const F = c.feel;

  const txt = (key) => document.createTextNode(t(key));   // 表格每次都重建，不用 tx（tx 会挂语言切换监听）
  // ---------------- 按键绑定表（键盘 / 手柄）----------------
  let kbMap = 'keyboard';
  let kbRefresh = null;
  const kbTable = (node) => {
    const table = el('table', 'keys');
    const kb = () => (c[kbMap] || (c[kbMap] = structuredClone(CONTROLS[kbMap])));
    const capture = (action, idx, btn) => {
      btn.textContent = t('set.pressKey');
      input.captureNext = (code) => {
        if (code !== 'Escape' || action === 'pause') {
          const arr = kb()[action] || (kb()[action] = []);
          arr[idx] = code;
        }
        save(); refresh();
      };
    };
    const refresh = () => {
      table.innerHTML = '';
      table.append(el('tr', null, null, [el('th', null, null, [txt('set.action')]), el('th', null, null, [txt('set.key')])]));
      for (const a of ACTIONS) {
        const cell = el('td');
        const codes = kb()[a] || (kb()[a] = []);
        codes.forEach((code, i) => {
          const b = el('button', 'key', { text: keyName(code), title: code });
          b.addEventListener('click', () => capture(a, i, b));
          b.addEventListener('contextmenu', (e) => { e.preventDefault(); codes.splice(i, 1); save(); refresh(); });
          cell.append(b);
        });
        const add = el('button', 'key add', { text: '+' });
        add.addEventListener('click', () => capture(a, codes.length, add));
        cell.append(add);
        table.append(el('tr', null, null, [el('td', null, null, [txt('act.' + a)]), cell]));
      }
    };
    refresh();
    kbRefresh = refresh;
    node.append(table);
  };
  const padTable = (node) => {
    const table = el('table', 'keys');
    const capturePad = (action, idx, btn) => {
      btn.textContent = t('set.pressPad');
      const start = performance.now();
      const was = new Set();
      const pads0 = Input.gamepads();
      for (const p of pads0) if (p) p.buttons.forEach((bb, i) => { if (bb.pressed) was.add(i); });
      const poll = () => {
        const pads = Input.gamepads();
        for (const p of pads) {
          if (!p) continue;
          for (let i = 0; i < p.buttons.length; i++) {
            if (p.buttons[i].pressed && !was.has(i)) {
              const arr = Array.isArray(c.gamepad[action]) ? c.gamepad[action] : (c.gamepad[action] = []);
              arr[idx] = i;
              save(); refresh(); return;
            }
          }
        }
        if (performance.now() - start < 8000 && m.isOpen) requestAnimationFrame(poll); else refresh();
      };
      poll();
    };
    const refresh = () => {
      table.innerHTML = '';
      table.append(el('tr', null, null, [el('th', null, null, [txt('set.action')]), el('th', null, null, [txt('set.btn')])]));
      table.append(el('tr', null, null, [el('td', null, null, [txt('set.leftAxis')]), el('td', null, { text: String(c.gamepad.leftAxis) })]));
      table.append(el('tr', null, null, [el('td', null, null, [txt('set.rightAxis')]), el('td', null, { text: String(c.gamepad.rightAxis) })]));
      for (const a of PAD_ACTIONS) {
        const cell = el('td');
        const codes = Array.isArray(c.gamepad[a]) ? c.gamepad[a] : (c.gamepad[a] == null ? [] : [c.gamepad[a]]);
        c.gamepad[a] = codes;
        codes.forEach((idx, i) => {
          const b = el('button', 'key', { text: '#' + idx });
          b.addEventListener('click', () => capturePad(a, i, b));
          b.addEventListener('contextmenu', (e) => { e.preventDefault(); codes.splice(i, 1); save(); refresh(); });
          cell.append(b);
        });
        const add = el('button', 'key add', { text: '+' });
        add.addEventListener('click', () => capturePad(a, codes.length, add));
        cell.append(add);
        table.append(el('tr', null, null, [el('td', null, null, [txt('act.' + a)]), cell]));
      }
    };
    refresh();
    node.append(table);
  };
  const padName = () => {
    const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
    return pads.length ? pads[0].id.replace(/\s*\(.*$/, '').slice(0, 40) : t('set.padNone');
  };

  // ---------------- 分类和每一行 ----------------
  const onOff = [{ value: true, key: 'set.on' }, { value: false, key: 'set.off' }];
  const cap = (k) => k[0].toUpperCase() + k.slice(1);
  const sens = (k) => ({ type: 'slider', key: 'set.sens' + cap(k), desc: 'set.sens' + cap(k) + 'D',
    min: 0.2, max: 1, step: 0.05, fmt: pct, get: () => c.sensitivity[k], set: (v) => { c.sensitivity[k] = v; save(); } });
  const vol = (key, get, setFn) => ({ type: 'slider', key, desc: key + 'D', min: 0, max: 1, step: 0.05, fmt: pct, get, set: setFn });
  const ms = (v) => (v <= 0 ? t('set.kbInstant') : Math.round(v * 1000) + ' ms');
  const mo = () => (match ? match.load() : { waitForContinue: false, despawnLying: false });
  const setMo = (k, v) => { if (!match) return; const o = mo(); o[k] = v; match.save(o); };
  const realOnly = () => F.station !== 'high';
  /** 画面的一项（五项自定义值之一）：选项来自 graphics.config.js → options */
  const gfxItem = (key, k, fmt) => ({ type: 'choice', key, desc: key + 'D',
    options: GRAPHICS.options[k].map((v) => ({ value: v, label: fmt(v) })),
    get: () => gfx.getVal(k), set: (v) => gfx.setVal(k, v) });

  const CATS = [
    {
      id: 'controls', icon: 'gamepad',
      sections: [
        { rows: [
          { type: 'choice', key: 'set.device', desc: 'set.deviceD',
            options: [{ value: 'keyboard', key: 'dev.keyboard' }, { value: 'gamepad', key: 'dev.gamepad' }, { value: 'touch', key: 'dev.touch' }],
            get: () => currentDevice(c), set: (v) => { c.device = v; saveControls(c); if (touch) touch.setVisible(v === 'touch'); } },
        ] },
        { key: 'set.secDriveFrom', rows: [
          { type: 'choice', key: 'set.driveFrom', desc: 'set.driveFromD',
            options: [{ value: 'code', key: 'drv.code' }, { value: 'sim', key: 'drv.sim' }],
            get: () => (c.driveFrom === 'sim' ? 'sim' : 'code'), set: (v) => { c.driveFrom = v; save(); if (ctx.onDriver) ctx.onDriver(); } },
          { type: 'info', key: 'set.driverInfo', desc: 'set.driverInfoD', value: () => (ctx.driverInfo ? ctx.driverInfo() : '—'), live: true },
          { type: 'choice', key: 'set.driveMotor', desc: 'set.driveMotorD',
            options: [{ value: 'green', key: 'dm.green' }, { value: 'blue', key: 'dm.blue' }],
            get: () => (c.driveMotor === 'blue' ? 'blue' : 'green'), set: (v) => { c.driveMotor = v; save(); if (ctx.onDriveMotor) ctx.onDriveMotor(); } },
          { type: 'choice', key: 'set.driveStopping', desc: 'set.driveStoppingD',
            options: ['brake', 'coast', 'hold'].map((v) => ({ value: v, key: 'ds.' + v })),
            get: () => (c.driveStopping === 'coast' || c.driveStopping === 'hold' ? c.driveStopping : 'brake'),
            set: (v) => { c.driveStopping = v; save(); if (ctx.onDriver) ctx.onDriver(); } },
        ] },
        { key: 'set.secSens', rows: [sens('drive'), sens('turn'), sens('lift'),
          { type: 'choice', key: 'set.turnCurve', desc: 'set.turnCurveD',
            options: [{ value: 'quadratic', key: 'tc.quadratic' }, { value: 'linear', key: 'tc.linear' }],
            get: () => (c.turnCurve === 'linear' ? 'linear' : 'quadratic'), set: (v) => { c.turnCurve = v; save(); } },
        ] },
        { key: 'set.secHandling', rows: [
          { type: 'choice', key: 'set.feelLevel', desc: 'set.feelLevelD',
            options: ['real', 'easy', 'normal', 'hard', 'custom'].map((v) => ({ value: v, key: 'feel.' + v })),
            get: () => feelLevelOf(F),
            set: (v) => { const L = FEEL_LEVELS[v]; if (!L) return; Object.assign(F, L); F.difficulty = v; saveFeel(); } },
          { type: 'slider', key: 'set.inputDelay', desc: 'set.inputDelayD', min: 0, max: 0.25, step: 0.01, fmt: ms, get: () => F.inputDelay, set: (v) => { F.inputDelay = v; saveFeel(); } },
          { type: 'slider', key: 'set.driveInertia', desc: 'set.driveInertiaD', min: 0, max: 0.4, step: 0.01, fmt: ms, get: () => F.driveInertia, set: (v) => { F.driveInertia = v; saveFeel(); } },
          { type: 'slider', key: 'set.liftSway', desc: 'set.liftSwayD', min: 0, max: 2, step: 0.1, fmt: pct, get: () => F.liftSway, set: (v) => { F.liftSway = v; saveFeel(); } },
        ] },
        { key: 'set.secKeyboard', rows: [
          { type: 'slider', key: 'set.kbRise', desc: 'set.kbRiseD', min: 0, max: 0.3, step: 0.01, fmt: ms, get: () => F.kbRise, set: (v) => { F.kbRise = v; save(); } },
          { type: 'slider', key: 'set.kbFall', desc: 'set.kbFallD', min: 0, max: 0.3, step: 0.01, fmt: ms, get: () => F.kbFall, set: (v) => { F.kbFall = v; save(); } },
        ] },
        { key: 'set.secPad', rows: [
          { type: 'info', key: 'set.padStatus', desc: 'set.padStatusD', value: padName, live: true },
          { type: 'slider', key: 'set.deadzone', desc: 'set.deadzoneD', min: 0, max: 0.3, step: 0.01, fmt: pct, get: () => c.deadzone, set: (v) => { c.deadzone = v; save(); } },
        ] },
        { key: 'set.secOverlay', rows: [
          { type: 'choice', key: 'set.ovShow', desc: 'set.ovShowD', options: [{ value: 'auto', key: 'ov.auto' }, { value: 'on', key: 'ov.on' }, { value: 'off', key: 'ov.off' }],
            get: () => (c.overlay.show == null ? 'auto' : c.overlay.show ? 'on' : 'off'),
            set: (v) => { c.overlay.show = v === 'auto' ? null : v === 'on'; saveOverlay(); } },
          { type: 'slider', key: 'set.ovScale', desc: 'set.ovScaleD', min: 0.6, max: 1.6, step: 0.05, fmt: (v) => v.toFixed(2) + '×', get: () => c.overlay.scale, set: (v) => { c.overlay.scale = v; saveOverlay(); } },
          { type: 'slider', key: 'set.ovOpacity', desc: 'set.ovOpacityD', min: 0.2, max: 1, step: 0.05, fmt: pct, get: () => c.overlay.opacity, set: (v) => { c.overlay.opacity = v; saveOverlay(); } },
          { type: 'choice', key: 'set.ovPos', desc: 'set.ovPosD', options: ['center', 'left', 'right'].map((v) => ({ value: v, key: 'ov.' + v })),
            get: () => c.overlay.pos || 'center', set: (v) => { c.overlay.pos = v; saveOverlay(); } },
        ] },
        { key: 'set.secTouch', note: 'set.touchNote', rows: [
          { type: 'slider', key: 'set.tcScale', desc: 'set.tcScaleD', min: 0.6, max: 1.6, step: 0.05, fmt: (v) => v.toFixed(2) + '×', get: () => c.touch.scale, set: (v) => { c.touch.scale = v; save(); } },
          { type: 'slider', key: 'set.tcOpacity', desc: 'set.tcOpacityD', min: 0.15, max: 1, step: 0.05, fmt: pct, get: () => c.touch.opacity, set: (v) => { c.touch.opacity = v; save(); } },
          { type: 'action', key: 'set.fullscreen', desc: 'set.fullscreenD', run: () => ctx.fullscreen && ctx.fullscreen() },
        ] },
      ],
      reset() {
        c.device = CONTROLS.device;
        c.driveFrom = CONTROLS.driveFrom;
        c.driveMotor = CONTROLS.driveMotor;
        if (ctx.onDriveMotor) ctx.onDriveMotor();
        if (ctx.onDriver) ctx.onDriver();
        c.sensitivity = structuredClone(CONTROLS.sensitivity);
        c.turnCurve = CONTROLS.turnCurve;
        c.driveStopping = CONTROLS.driveStopping;
        if (ctx.onDriver) ctx.onDriver();
        F.kbRise = CONTROLS.feel.kbRise; F.kbFall = CONTROLS.feel.kbFall;
        for (const k of ['inputDelay', 'driveInertia', 'liftSway']) F[k] = CONTROLS.feel[k];
        F.difficulty = CONTROLS.feel.difficulty;
        if (ctx.onFeel) ctx.onFeel();
        c.deadzone = CONTROLS.deadzone;
        c.touch = structuredClone(CONTROLS.touch);
        c.overlay = structuredClone(CONTROLS.overlay);
        if (ctx.onOverlay) ctx.onOverlay();
        save();
        if (touch) touch.setVisible(currentDevice(c) === 'touch');
      },
    },
    {
      id: 'bindings', icon: 'keyboard',
      sections: [
        { key: 'set.secKbBind', rows: [
          { type: 'choice', key: 'set.keymap', desc: 'set.keymapNote',
            options: [{ value: 'keyboard', key: 'set.keymapStd' }, { value: 'keyboard1', key: 'set.keymap1' }, { value: 'keyboard2', key: 'set.keymap2' }],
            get: () => kbMap, set: (v) => { kbMap = v; if (kbRefresh) kbRefresh(); } },
          { type: 'custom', key: 'set.secKbBind', desc: 'set.bindKbD', build: kbTable },
        ] },
        { key: 'set.secPadBind', note: 'set.loadNote', rows: [
          { type: 'custom', key: 'set.secPadBind', desc: 'set.bindPadD', build: padTable },
        ] },
      ],
      reset() {
        for (const k of ['keyboard', 'keyboard1', 'keyboard2', 'gamepad']) c[k] = structuredClone(CONTROLS[k]);
        save();
      },
    },
    {
      id: 'camera', icon: 'view',
      sections: [
        { rows: [
          { type: 'choice', key: 'set.station', desc: 'set.stationD', options: [{ value: 'real', key: 'set.stReal' }, { value: 'high', key: 'set.stHigh' }],
            get: () => (F.station === 'high' ? 'high' : 'real'), set: (v) => { F.station = v; saveFeel(); } },
          { type: 'slider', key: 'set.eyeHeight', desc: 'set.eyeHeightD', min: 1.2, max: 2.0, step: 0.05, fmt: meters, enabled: realOnly,
            get: () => F.eyeHeight, set: (v) => { F.eyeHeight = v; saveFeel(); } },
          { type: 'slider', key: 'set.eyeBack', desc: 'set.eyeBackD', min: 0.2, max: 1.5, step: 0.05, fmt: meters, enabled: realOnly,
            get: () => F.eyeBack, set: (v) => { F.eyeBack = v; saveFeel(); } },
          { type: 'slider', key: 'set.track', desc: 'set.trackD', min: 0, max: 1, step: 0.05, fmt: pct, enabled: realOnly,
            get: () => F.track, set: (v) => { F.track = v; saveFeel(); } },
        ] },
        { key: 'set.secHead', rows: [
          { type: 'choice', key: 'set.head', desc: 'set.headD',
            options: [{ value: 'cursor', key: 'set.headCursor' }, { value: 'p1', key: 'set.headP1' }, { value: 'off', key: 'set.off' }],
            get: () => F.head, set: (v) => { F.head = v; saveFeel(); } },
          { type: 'slider', key: 'set.headScale', desc: 'set.headScaleD', min: 0, max: 2, step: 0.1, fmt: pct, enabled: () => F.head !== 'off',
            get: () => F.headScale, set: (v) => { F.headScale = v; saveFeel(); } },
        ] },
      ],
      reset() {
        for (const k of ['station', 'eyeHeight', 'eyeBack', 'track', 'head', 'headScale']) F[k] = CONTROLS.feel[k];
        saveFeel();
      },
    },
    {
      id: 'match', icon: 'flag',
      sections: [
        { rows: [
          { type: 'choice', key: 'set.waitShort', desc: 'set.waitContinue', options: [{ value: true, key: 'set.waitKey' }, { value: false, key: 'set.waitAuto' }],
            get: () => mo().waitForContinue, set: (v) => setMo('waitForContinue', v) },
          { type: 'choice', key: 'set.despawnShort', desc: 'set.despawnNote', vars: match ? match.vars : { s: 10 },
            options: [{ value: false, key: 'set.off' }, { value: true, key: 'set.despawnOn' }],
            get: () => mo().despawnLying, set: (v) => setMo('despawnLying', v) },
          { type: 'choice', key: 'set.dropShadow', desc: 'set.dropShadowD', options: onOff,
            get: () => F.aimShadow === true, set: (v) => { F.aimShadow = v; saveFeel(); } },
        ] },
        { key: 'set.secPhys', dynamic: () => (ctx.physicsInfo ? ctx.physicsInfo() : []).map(([k, v]) => ({ type: 'info', key: k, desc: 'set.physInfoD', value: () => String(v) })) },
      ],
      reset() {
        if (match) match.save({ ...match.defaults });
        F.aimShadow = CONTROLS.feel.aimShadow;
        saveFeel();
      },
    },
    {
      id: 'display', icon: 'monitor',
      sections: [
        { rows: gfx ? [
          // 预设：一键套用低 / 中 / 高；「自定义」只是状态（下面任意一项和三档对不上时显示），选它不改任何东西
          { type: 'choice', key: 'gfx.tier', desc: 'gfx.tierD', options: [...GRAPHICS.order, 'custom'].map((k) => ({ value: k, key: 'gfx.' + k })),
            get: () => gfx.get(), set: (v) => gfx.set(v) },
        ] : [] },
        { key: 'set.secGfxItems', rows: gfx ? [
          gfxItem('gfx.res', 'pixelRatio', (v) => v + '×'),
          gfxItem('gfx.aa', 'aa', (v) => t('gfx.aa.' + v)),
          gfxItem('gfx.shadow', 'shadows', (v) => t(v ? 'gfx.shadow.on' : 'gfx.shadow.blob')),
          gfxItem('gfx.hz', 'physicsHz', (v) => v + ' Hz'),
          gfxItem('gfx.blur', 'uiBlur', (v) => t(v ? 'gfx.on' : 'gfx.off')),
          gfxItem('gfx.venue', 'venue', (v) => t('gfx.venue.' + v)),
          gfxItem('gfx.env', 'envLight', (v) => t(v ? 'gfx.on' : 'gfx.off')),
          ...(ctx.tone ? [{ type: 'choice', key: 'gfx.tone', desc: 'gfx.toneD', options: ['agx', 'aces', 'neutral'].map((v) => ({ value: v, key: 'gfx.tone.' + v })), get: () => ctx.tone.get(), set: (v) => ctx.tone.set(v) }] : []),
          ...(ctx.exposure ? [{ type: 'slider', key: 'gfx.exposure', desc: 'gfx.exposureD', min: 0.6, max: 1.8, step: 0.05, fmt: (v) => v.toFixed(2), get: () => ctx.exposure.get(), set: (v) => ctx.exposure.set(v) }] : []),
          { type: 'choice', key: 'gfx.fps', desc: 'gfx.fpsNote',
            options: GRAPHICS.fps.options.map((v) => (v > 0 ? { value: v, label: String(v) } : { value: v, key: 'gfx.fps.none' })),
            get: () => gfx.getFps(), set: (v) => gfx.setFps(v) },
        ] : [] },
      ],
      reset() { if (gfx) { gfx.set(GRAPHICS.defaultTier); gfx.setFps(GRAPHICS.fps.default); } },
    },
    {
      id: 'audio', icon: 'sound',
      sections: [
        { rows: [
          { type: 'choice', key: 'set.lang', desc: 'set.langD', options: [{ value: 'zh', label: '中文' }, { value: 'en', label: 'English' }],
            get: () => getLang(), set: (v) => setLang(v) },
        ] },
        { key: 'set.audio', note: 'set.audioNote', rows: [
          { type: 'choice', key: 'set.audioOn', desc: 'set.audioOnD', options: onOff, get: () => !!audio.enabled, set: (v) => { audio.setEnabled(v); if (v) audio.click(); } },
          vol('set.audioVol', () => audio.volume, (v) => audio.setVolume(v)),
          vol('set.audioMotor', () => audio.motorVolume, (v) => audio.setMotorVolume(v)),
          vol('set.audioImpact', () => audio.impactVolume, (v) => audio.setImpactVolume(v)),
          { type: 'action', key: 'set.audioTest', desc: 'set.audioNote', run: () => { audio.start(); setTimeout(() => audio.stop(), 1700); } },
          { type: 'action', key: 'set.audioImpactTest', desc: 'set.audioImpactD',
            run: () => { audio.impact('plastic', 1.2, -0.4); setTimeout(() => audio.impact('toggle', 1.2, 0), 350); setTimeout(() => audio.impact('metal', 1.6, 0.4), 700); } },
        ] },
        { note: 'set.audioCustom', rows: [] },
      ],
      reset() { audio.setEnabled(true); audio.setVolume(0.6); audio.setMotorVolume(0.55); audio.setImpactVolume(0.7); },
    },
  ];
  const ALIAS = { graphics: 'display', physics: 'match' };

  // ---------------- 外框：左边分类 + 搜索，中间行，底部说明栏 ----------------
  const search = el('input', 'set-search', { type: 'text', placeholder: t('set.search'), spellcheck: 'false', 'data-padskip': '1' });
  const navList = el('div', 'set-nav-list');
  const navBtns = CATS.map((cat, i) => {
    const b = el('button', 'set-cat', { onclick: () => { search.value = ''; show(i, false); } }, [icon(cat.icon), el('span', null, null, [tx('set.cat.' + cat.id)])]);
    navList.append(b);
    return b;
  });
  const nav = el('nav', 'set-nav', null, [el('label', 'set-search-box', null, [icon('search'), search]), navList]);
  const content = el('div', 'set-content');
  const descTitle = el('div', 'sd-title'), descText = el('div', 'sd-text');
  const resetBtn = el('button', 'set-reset ghost');
  const hint = el('div', 'set-hint', null, [el('span', 'kb', null, [tx('set.hintKb')]), el('span', 'pad', null, [tx('set.hintPad')])]);
  const foot = el('div', 'set-foot', null, [el('div', 'set-desc', null, [descTitle, descText]), el('div', 'set-foot-r', null, [hint, resetBtn])]);
  m.body.classList.add('set-body');
  m.body.append(el('div', 'set-layout', null, [nav, content]), foot);
  // 手柄 LB / RB 切分类（padUI.js 找带 data-tabstep 的元素）
  box.dataset.tabstep = '1';
  box._tabStep = (dir) => stepCat(dir, true);

  let catIdx = 0, rowEls = [], curRow = null, searching = false;

  const hooks = {
    changed(row, fromDrag) {
      for (const r of rowEls) if (!(fromDrag && r._row === row)) r._sync();
    },
    focus(r) {
      if (curRow && curRow !== r) curRow.classList.remove('cur');
      curRow = r;
      r.classList.add('cur');
      setDesc(r._row);
    },
  };
  function setDesc(row) {
    if (!row) {
      const cat = CATS[catIdx];
      descTitle.textContent = searching ? t('set.searchRes') : t('set.cat.' + cat.id);
      descText.textContent = searching ? '' : t('set.catD.' + cat.id);
      return;
    }
    descTitle.textContent = t(row.key, row.vars);
    descText.textContent = row.desc ? t(row.desc, row.vars) : '';
  }
  const sec = (key, note) => {
    const out = [];
    if (key) out.push(el('div', 'opt-sec', { text: t(key) }));
    if (note) out.push(el('div', 'opt-note', { text: t(note, match ? match.vars : undefined) }));
    return out;
  };
  function renderRows(rows, into) {
    for (const row of rows) {
      if (row.type === 'custom') {
        const wrap = el('div', 'opt-custom');
        wrap.addEventListener('mouseenter', () => { if (curRow) curRow.classList.remove('cur'); curRow = null; setDesc(row); });
        row.build(wrap);
        into.append(wrap);
        continue;
      }
      const r = buildRow(row, hooks);
      rowEls.push(r);
      into.append(r);
    }
  }
  function resetArm(armed) {
    resetBtn.classList.toggle('armed', armed);
    resetBtn.textContent = t(armed ? 'set.resetConfirm' : 'set.resetPage');
  }
  // 「恢复本页默认」要按两次（第一次变成「再按一次确认」，3 秒内再按才生效）
  let armTimer = 0;
  resetBtn.addEventListener('click', () => {
    if (searching) return;
    if (!resetBtn.classList.contains('armed')) {
      resetArm(true);
      clearTimeout(armTimer);
      armTimer = setTimeout(() => resetArm(false), 3000);
      return;
    }
    clearTimeout(armTimer);
    CATS[catIdx].reset();
    show(catIdx, false);
    resetBtn.textContent = t('set.resetDone');
    armTimer = setTimeout(() => resetArm(false), 1400);
  });

  /** 显示第 i 个分类。focusFirst：选中第一行（键盘 / 手柄切分类时，和 RE 一样光标回到第一项） */
  function show(i, focusFirst) {
    searching = false;
    catIdx = (i + CATS.length) % CATS.length;
    navBtns.forEach((b, j) => b.classList.toggle('active', j === catIdx));
    const cat = CATS[catIdx];
    content.innerHTML = '';
    rowEls = []; curRow = null;
    content.append(el('div', 'set-head', null, [el('h2', null, { text: t('set.cat.' + cat.id) }), el('div', 'muted', { text: t('set.catD.' + cat.id) })]));
    for (const s of cat.sections) {
      content.append(...sec(s.key, s.note));
      renderRows(s.dynamic ? s.dynamic() : s.rows, content);
    }
    content.scrollTop = 0;
    resetBtn.disabled = false;
    resetArm(false);
    setDesc(null);
    if (focusFirst && rowEls[0]) rowEls[0].focus({ preventScroll: true });
  }
  function stepCat(dir, focusFirst) { search.value = ''; show(catIdx + dir, focusFirst); }

  /** 搜索：所有分类里标题 / 说明含这个词的行；表格类（按键绑定）按小节名匹配，给一个「前往」 */
  function renderSearch(q) {
    searching = true;
    navBtns.forEach((b) => b.classList.remove('active'));
    content.innerHTML = '';
    rowEls = []; curRow = null;
    content.append(el('div', 'set-head', null, [el('h2', null, { text: t('set.searchRes') })]));
    const hit = (s) => !!s && s.toLowerCase().includes(q);
    let n = 0;
    CATS.forEach((cat, ci) => {
      const rows = [];
      for (const s of cat.sections) {
        const secHit = hit(s.key ? t(s.key) : '');
        for (const row of (s.dynamic ? s.dynamic() : s.rows)) {
          const text = t(row.key, row.vars) + ' ' + (row.desc ? t(row.desc, row.vars) : '');
          if (!secHit && !hit(text)) continue;
          if (row.type === 'custom') rows.push({ type: 'action', key: row.key, desc: row.desc, btn: 'set.goto', run: () => { search.value = ''; show(ci, true); } });
          else rows.push(row);
        }
      }
      if (!rows.length) return;
      n += rows.length;
      content.append(el('div', 'opt-sec', { text: t('set.cat.' + cat.id) }));
      renderRows(rows, content);
    });
    if (!n) content.append(el('div', 'muted set-empty', { text: t('set.searchNone') }));
    resetBtn.disabled = true;
    setDesc(null);
  }
  search.addEventListener('input', () => {
    const q = search.value.trim().toLowerCase();
    if (q) renderSearch(q); else show(catIdx, false);
  });

  // ---------------- 键盘：↑↓ 选行，←→ 改值，Q / E 切分类 ----------------
  function moveRow(dir) {
    const list = rowEls.filter((r) => r.isConnected);
    if (!list.length) return;
    let i = list.indexOf(document.activeElement);
    if (i < 0) i = dir > 0 ? -1 : list.length;
    const next = list[clamp(i + dir, 0, list.length - 1)];
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: 'nearest' });
  }
  // 挂在 document 上（冒泡阶段，比 input.js 挂在 window 上的先收到）：处理掉的键 stopPropagation，不会再去开车
  function onKey(e) {
    if (!m.isOpen || input.captureNext) return;
    const ae = document.activeElement;
    if (ae === search) {
      if (e.key === 'ArrowDown' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); moveRow(1); }
      return;
    }
    if (ae && (ae.tagName === 'TEXTAREA' || (ae.tagName === 'INPUT' && ae.type === 'text'))) return;
    const onRow = !!(ae && ae.classList && ae.classList.contains('opt'));
    const onNav = !!(ae && ae.closest && ae.closest('.set-nav'));
    let done = true;
    switch (e.key) {
      case 'ArrowUp': if (onNav) { stepCat(-1, false); navBtns[catIdx].focus(); } else moveRow(-1); break;
      case 'ArrowDown': if (onNav) { stepCat(1, false); navBtns[catIdx].focus(); } else moveRow(1); break;
      case 'ArrowLeft': if (onRow) ae._step(-1); else if (!onNav) navBtns[catIdx].focus(); else done = false; break;
      case 'ArrowRight': if (onRow) ae._step(1); else if (onNav) moveRow(1); else done = false; break;
      case 'Enter': case ' ': if (onRow) ae._activate(); else done = false; break;
      case 'q': case 'Q': case 'PageUp': stepCat(-1, true); break;
      case 'e': case 'E': case 'PageDown': stepCat(1, true); break;
      default: done = false;
    }
    if (done) { e.preventDefault(); e.stopPropagation(); }
  }

  // 手柄状态这种「活」的信息行：打开期间每秒刷新
  let liveTimer = 0;
  const startLive = () => { clearInterval(liveTimer); liveTimer = setInterval(() => { for (const r of rowEls) if (r._row.live) r._sync(); }, 1000); };

  onLangChange(() => {
    search.placeholder = t('set.search');
    if (!m.isOpen) return;
    const q = search.value.trim().toLowerCase();
    if (q) renderSearch(q); else show(catIdx, false);
  });
  m.onClose = () => {
    document.removeEventListener('keydown', onKey);
    clearInterval(liveTimer);
    input.captureNext = null;
  };
  return {
    modal: m,
    /** 打开设置；tab：分类 id（旧名字 'graphics' / 'physics' 也认）或序号，默认「操控」 */
    open(tab) {
      const id = ALIAS[tab] || tab;
      const i = typeof tab === 'number' ? tab : Math.max(0, CATS.findIndex((x) => x.id === id));
      m.open();
      search.value = '';
      show(i, false);
      document.removeEventListener('keydown', onKey);
      document.addEventListener('keydown', onKey);
      startLive();
    },
  };
}
return { createSettings };
});
