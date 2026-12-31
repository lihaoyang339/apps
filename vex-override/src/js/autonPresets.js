// 开局自动方案（5 套，自动程序编辑器和 AI 对战里都能直接选）
// ---------------------------------------------------------------
// 写法照着队伍实车的 main.cpp（队伍要求：学我们的代码逻辑、反推车的数据，并且用上）：
//   - 设备、端口、反转设置原样：底盘 lf / lb / rf / rb（每边 2 个马达），爪子 clawL / clawR（两个马达对着装），
//     升降 dr4bl / dr4br，翻 Toggle 的两根转臂 tgl / tgr（5.5W 小马达，见 robot.config.js → lift.toggleArm）。
//   - 爪子用队伍自己的 openclaw() / closeclaw() / clawstop()（30% 速度，R1 张开、L1 夹住）。
//   - 底盘方向照 usercontrol 推出来：dif = a1 - a3 给左边、sm = a1 + a3 给右边 → 往前推摇杆时左边是负数，
//     所以自动里也是「左边给负、右边给正 = 往前」。模拟器转译时会自己从 usercontrol 里学这个（js/autonLang.js → learnFromUser）。
//   - 车上没有陀螺仪 / 旋转传感器：前进、转向都用马达编码器（spinFor 转多少度），实车上要标定 MM_PER_DEG、TRACK_MM。
// 生成出来的是模拟器练习用的一整份程序（照队伍 main.cpp 的写法，模拟器能转译）。
// **只在模拟器里用，不能用于比赛**：VEX Game Manual 禁止用大语言模型创建或改进比赛代码（SPEC 第 0 节第 4 条）。
//
// 规则（队伍要求）：整个自动阶段，车的任何部分都不能超出自己开局的那个象限，角度随便转；开局位姿可以自己摆（本方象限里、贴墙）。
// 一个象限里（红方左侧 = W 象限为例；右侧 S 象限是它沿 y = x 的镜像）能拿的分：
//   - 翻本象限 Toggle：S2 上开局插着的 YY Pin 两半归本方 = 20 分。开局车尾就贴着 Toggle，右转臂转半圈一次到位：
//     两个转臂一起转：红方正转（黄 → 红）、蓝方反转（黄 → 蓝），半秒左右。倒车撞墙不会翻（收起时转臂不出车尾）。
//   - Preload 放进空的 R1：本方色半 5 + 黄半 10 = 15 分。
//   - 墙边两摞（灰面朝上的 Cup + YY Pin，在 (-1745, ±600)）：车头斜 30° 对着开进去能整组抓起来（旁边两个 Cup 会被推开一点）。
//     扣到 Pin 上：Cup 下半是透明的，不挡下面那根；可 YY 的下半插在 Cup 的灰色上半里被挡住 → 每组 +10。
//     扣 R1 要先有 Preload 垫底（Goal 空着只收 Pin）；扣 S2 直接扣（S2 上本来就是 Pin）。
//   - 两摞都扣满 55 分（④，用转臂翻 Toggle 省下来的时间够扣第二摞）。
//   - 对角线上的那几组压在象限分界线上，伸爪去抓就出界；中场边那组（透明 Cup + RB Pin）扣上去是净 0 分。
//
// 模板写法：
//   - 按「红方左侧」写（W 象限）。buildPlan() 生成其他起点：右侧沿 y = x 镜像（turnDeg / turnToHeading 取反、setStart 坐标换算），
//     蓝方把 setStart 转 180°（相对转向不变）。
//   - Toggle 只朝一个方向转，顶它时车会被往自己右手边带偏 2~4cm，镜像过去偏差就反了，几处数字用 `@side(左, 右)` 各写一个。
//   - `@FLIP` 由 buildPlan() 按联盟展开成两个转臂一起转：红方正转半圈、蓝方反转半圈。
//   - 每套的分数 / 用时是模拟器里红 / 蓝 × 左 / 右多次实测、按正式结算（不含 Midfield 车分）的，见 desc。

// 依赖：（无）
VEX.define("js/autonPresets.js", ["js/config/robot.config.js"], function () {
'use strict';
const { ROBOT } = VEX.req("js/config/robot.config.js");

/** 队伍 main.cpp 的骨架：设备 + 爪子函数 + 自动段小工具 + 这一套的 autonomous() + 原来的 usercontrol */
const D = () => ROBOT.drive;
/** 单个底盘马达转 1° 车走多少 mm（按当前底盘马达的外部齿比；绿 48:36 ≈ 0.9604，蓝 36:48 ≈ 0.5402） */
const mmPerDeg = () => Math.PI * 3.25 * 25.4 / 360 * D().gearDriving / D().gearDriven;
function program(body) {
  return `/*  ===== 只在模拟器里用，不能用于比赛 =====
    这份程序是模拟器生成的练习用开局方案。VEX Game Manual 禁止用大语言模型创建或改进比赛代码，
    比赛用的自动程序必须由队员自己写。不要把这份代码下载到实车上参赛。
    写法照着你们 main.cpp 的设备名和端口，这样模拟器能转译（driveMM / turnDeg 按模拟器里的车标定）。 */
#include "vex.h"
#include <math.h>

using namespace vex;
using namespace std;

competition Competition;
brain Brain;
controller Controller1 = controller(primary);

motor rb = motor(PORT2, true);
motor lb = motor(PORT9, true);
motor rf = motor(PORT1, false);
motor lf = motor(PORT10, false);
motor clawL = motor(PORT3, true);
motor clawR = motor(PORT8, true);
motor dr4bl = motor(PORT11, true);
motor dr4br = motor(PORT12, false);
motor tgl = motor(PORT6, false);
motor tgr = motor(PORT5, true);

void openclaw(){
  clawL.setVelocity(30, percent);
  clawR.setVelocity(30, percent);
  clawL.spin(fwd);
  clawR.spin(reverse);
}
void closeclaw(){
  clawL.setVelocity(30, percent);
  clawR.setVelocity(30, percent);
  clawL.spin(reverse);
  clawR.spin(fwd);
}
void clawstop(){
  clawL.stop();
  clawR.stop();
}

// ===== 自动段的小工具 =====
// 车的数据（模拟器里的车：3.25" 轮，马达 ${D().gearDriving} 齿带轮子 ${D().gearDriven} 齿 → 马达转 1° 车走约 ${mmPerDeg().toFixed(2)}mm；左右轮距约 11"）。
// 车上没有陀螺仪，前进 / 转向都按马达编码器算（数值按模拟器里的车）。
const double MM_PER_DEG = ${mmPerDeg().toFixed(4)};
const double TRACK_MM = 279.4;

// 底盘：和 usercontrol 一样，左边给负、右边给正 = 往前
void driveMM(double mm, double pct) {
  double deg = mm / MM_PER_DEG;
  lf.spinFor(fwd, -deg, degrees, pct, velocityUnits::pct, false);
  lb.spinFor(fwd, -deg, degrees, pct, velocityUnits::pct, false);
  rf.spinFor(fwd, deg, degrees, pct, velocityUnits::pct, false);
  rb.spinFor(fwd, deg, degrees, pct, velocityUnits::pct, true);
}
// 原地转：正 = 右转（左边往前、右边往后）
void turnDeg(double a, double pct) {
  double deg = a * M_PI / 180 * TRACK_MM / 2 / MM_PER_DEG;
  lf.spinFor(fwd, -deg, degrees, pct, velocityUnits::pct, false);
  lb.spinFor(fwd, -deg, degrees, pct, velocityUnits::pct, false);
  rf.spinFor(fwd, -deg, degrees, pct, velocityUnits::pct, false);
  rb.spinFor(fwd, -deg, degrees, pct, velocityUnits::pct, true);
}
// 升降：两个马达一起转到马达角度（0 = 开机时的位置，开机时升降要放在最低）
void lift(double deg) {
  dr4bl.spinToPosition(deg, degrees, 100, velocityUnits::pct, false);
  dr4br.spinToPosition(deg, degrees, 100, velocityUnits::pct, true);
}
void liftNoWait(double deg) {   // 不等升降到位，接着往下走（一边升一边开）
  dr4bl.spinToPosition(deg, degrees, 100, velocityUnits::pct, false);
  dr4br.spinToPosition(deg, degrees, 100, velocityUnits::pct, false);
}
// 只给模拟器看：开局把车摆在哪（GPS mm / °）
void setStart(double x, double y, double heading) {}

void pre_auton(void) {
}

void autonomous(void) {
${body}
}

void usercontrol(void) {
  bool clawClosed = false, lastA = false;
  int clawT = 20;
  while (1) {
    double a3 = Controller1.Axis3.position();
    double a1 = -Controller1.Axis1.position();
    // 死区（挪到这里：原来写在算 sm / dif 之后，改了 a3 / a1 也不影响已经算好的 sm / dif）
    if(abs(a3) < 5) a3 = 0;
    if(abs(a1) < 5) a1 = 0;
    double sm = a1 + a3;
    double dif = a1 - a3;

    lf.setVelocity(dif, percent);
    lb.setVelocity(dif, percent);
    rf.setVelocity(sm, percent);
    rb.setVelocity(sm, percent);
    lf.spin(fwd);
    lb.spin(fwd);
    rf.spin(fwd);
    rb.spin(fwd);

    // ===== 队伍新键位（模拟器手柄也是这么配的）=====
    // A：爪子开合，按一下切换。夹住时一直给 closeclaw()（马达停了会松），张开时开 0.4 秒就停
    bool a = Controller1.ButtonA.pressing();
    if(a && !lastA){
      clawClosed = !clawClosed;
      clawT = 0;
    }
    lastA = a;
    if(clawClosed) closeclaw();
    else if(clawT < 20){ openclaw(); clawT++; }
    else clawstop();

    // 升降：R2 升、L2 降，松开就停住（hold 刹车，不会自己掉下来）
    if(Controller1.ButtonR2.pressing()){
      dr4bl.spin(fwd, 100, percent);
      dr4br.spin(fwd, 100, percent);
    }
    else if(Controller1.ButtonL2.pressing()){
      dr4bl.spin(reverse, 100, percent);
      dr4br.spin(reverse, 100, percent);
    }
    else{
      dr4bl.stop(hold);
      dr4br.stop(hold);
    }
    // 翻 Toggle 的转臂：R1 两个一起顺时针（正转）、L1 两个一起逆时针（反转），按住一直转
    //   车尾贴墙、爪子低位时：正转半圈 = 黄 → 红，反转半圈 = 黄 → 蓝
    if(Controller1.ButtonR1.pressing()){
      tgl.spin(fwd, 40, percent);
      tgr.spin(fwd, 40, percent);
    }
    else if(Controller1.ButtonL1.pressing()){
      tgl.spin(reverse, 40, percent);
      tgr.spin(reverse, 40, percent);
    }
    else{
      tgl.stop(hold);
      tgr.stop(hold);
    }

    wait(20, msec);
  }
}

int main() {
  Competition.autonomous(autonomous);
  Competition.drivercontrol(usercontrol);
  pre_auton();
  while (true) {
    wait(100, msec);
  }
}
`;
}

const PLANS = [
  {
    id: 'safe',
    name: { zh: '① 稳 · 翻 Toggle + Preload（35 分）', en: '① Safe · toggle + preload (35)' },
    desc: {
      zh: '默认起点。翻本象限的 Toggle（S2 上的 YY Pin 归本方，20 分），再把 Preload 放进 R1（红半 5 + 黄半 10）。车尾贴着 Toggle 开局，爪子在最低、两个转臂一起转半圈就翻好。约 3.9 秒，最不容易失误。',
      en: 'Default start. Flip your toggle (the YY Pin on S2 becomes yours, 20) and drop the preload in R1 (5 + 10). With the claw all the way down, both toggle arms flip it with half a turn. About 3.9 s.',
    },
    lang: 'cpp',
    code: program(`  @FLIP
  driveMM(120, 70);   // 离开 Toggle（车碰着它时不算 set）
  turnDeg(@side(66, 67), 60);
  liftNoWait(51);   // Alliance Goal 顶 83mm，Pin 下半要在口上方
  driveMM(@side(460, 465), 70);
  openclaw();   // Preload 落进 R1
  wait(400, msec);   // 等它落进去吸附锁定再退，退早了会把它带倒
  clawstop();
  driveMM(-300, 70);`),
  },
  {
    id: 'safeA',
    name: { zh: '② 翻 Toggle + Preload + 抓墙边一摞扣 R1（45 分）', en: '② Toggle + preload + cap R1 with a wall stack (45)' },
    desc: {
      zh: '默认起点。① 做完后车头斜 30° 开进墙边那摞（Cup + YY Pin），整组抓起来扣到 R1 的 Preload 上。灰面朝上的 Cup 不挡 Preload，但 YY 的下半插在 Cup 的灰色上半里被挡住，所以这一组 +10。约 9.5 秒。',
      en: 'Default start. After ①, drive into the wall stack at 30°, grab the whole cup + YY Pin and cap the preload in R1 (+10: the gray top of the cup hides the lower half of the YY). About 9.5 s.',
    },
    lang: 'cpp',
    code: program(`  @FLIP
  driveMM(120, 70);   // 离开 Toggle（车碰着它时不算 set）
  turnDeg(@side(66, 67), 60);
  liftNoWait(51);   // Alliance Goal 顶 83mm，Pin 下半要在口上方
  driveMM(@side(460, 465), 70);
  openclaw();   // Preload 落进 R1
  wait(400, msec);   // 等它落进去吸附锁定再退，退早了会把它带倒
  clawstop();
  driveMM(-300, 70);
  liftNoWait(56);   // 爪子在 Pin 中段：比旁边 Cup 的顶高，碰不到它们
  turnDeg(31, 60);
  driveMM(@side(312, 300), 70);
  turnDeg(53, 60);
  driveMM(80, 70);   // 停在差 6cm 的地方合爪，靠吸附抓进来（开到正中会把它顶倒）
  closeclaw();   // 整组（Cup + YY Pin）一起抓起来
  wait(300, msec);   // 不 clawstop：一直夹着走（马达停了会松）
  driveMM(-80, 70);
  liftNoWait(220);   // Cup 底要高过下面那根 Pin 的尖
  turnDeg(-116, 60);
  driveMM(73, 70);
  openclaw();   // 扣上去
  wait(400, msec);   // 等它落进去吸附锁定再退，退早了会把它带倒
  clawstop();
  driveMM(-60, 70);   // 只退一点：退多了车尾会碰到墙上的 Toggle（碰着它时 Toggle 不算数）`),
  },
  {
    id: 'angledA',
    name: { zh: '③ 斜开局 · Preload + 抓一摞扣 R1 + 翻 Toggle（45 分）', en: '③ Angled start · preload + cap R1 + toggle (45)' },
    desc: {
      zh: '开局把车斜着摆（车尾一角贴墙、车头正对 R1），先放 Preload，再抓墙边那摞扣上去，最后倒车贴墙用转臂翻 Toggle。分数和 ② 一样，R1 的两层先落袋（约 8 秒），Toggle 出问题也只丢 20 分。约 11.7 秒。',
      en: 'Angled start facing R1: preload first, then cap it with the wall stack, then flip the toggle last. Same 45 as ②, R1 is done by about 8 s, then back into the wall and flip the toggle with the arms. About 11.7 s.',
    },
    lang: 'cpp',
    code: program(`  setStart(-1527, -371, 125);   // 开局摆法：W 象限里车尾一角贴墙、车头正对 R1（模拟器按这个摆车；实车上照着摆）
  liftNoWait(51);   // Alliance Goal 顶 83mm，Pin 下半要在口上方
  driveMM(200, 70);   // 爪子正好到 R1 上方
  openclaw();   // Preload 落进 R1
  wait(400, msec);   // 等它落进去吸附锁定再退，退早了会把它带倒
  clawstop();
  driveMM(-150, 70);
  liftNoWait(56);   // 爪子在 Pin 中段：比旁边 Cup 的顶高，碰不到它们
  turnDeg(6, 60);
  driveMM(46, 70);
  turnDeg(109, 60);
  driveMM(80, 70);   // 停在差 6cm 的地方合爪，靠吸附抓进来（开到正中会把它顶倒）
  closeclaw();   // 整组（Cup + YY Pin）一起抓起来
  wait(300, msec);   // 不 clawstop：一直夹着走（马达停了会松）
  driveMM(-80, 70);
  liftNoWait(220);   // Cup 底要高过下面那根 Pin 的尖
  turnDeg(-116, 60);
  driveMM(73, 70);
  openclaw();   // 扣上去
  wait(400, msec);   // 等它落进去吸附锁定再退，退早了会把它带倒
  clawstop();
  driveMM(-60, 70);   // 只退一点：退多了车尾会碰到墙上的 Toggle（碰着它时 Toggle 不算数）
  liftNoWait(0);   // 爪放到最低（135mm）：转臂一转正好扫过 Toggle
  turnDeg(-121, 60);
  driveMM(438, 70);
  turnDeg(87, 60);
  driveMM(-280, 45);   // 慢一点倒车，车尾贴住墙（顶住墙会自己停）
  @FLIP
  driveMM(120, 70);`),
  },
  {
    id: 'safeAB',
    name: { zh: '④ ② + 再抓一摞带进手动（45 分）', en: '④ ② + carry the second stack into driver (45)' },
    desc: {
      zh: '② 做完后去另一摞（S2 旁边）整组抓起来，抓在手里结束自动，举到 S2 正上方停住；手动一开始按 A 松爪就扣上（+10）。15 秒刚好用完。',
      en: 'After ②, grab the other wall stack (by S2) and keep it for driver control (cap S2 for +10 right away). It ends holding the stack above S2; press A at the start of driver control to cap it. Uses the full 15 s.',
    },
    lang: 'cpp',
    code: program(`  @FLIP
  driveMM(120, 70);   // 离开 Toggle（车碰着它时不算 set）
  turnDeg(@side(66, 67), 60);
  liftNoWait(51);   // Alliance Goal 顶 83mm，Pin 下半要在口上方
  driveMM(@side(460, 465), 70);
  openclaw();   // Preload 落进 R1
  wait(400, msec);   // 等它落进去吸附锁定再退，退早了会把它带倒
  clawstop();
  driveMM(-300, 70);
  liftNoWait(56);   // 爪子在 Pin 中段：比旁边 Cup 的顶高，碰不到它们
  turnDeg(31, 60);
  driveMM(@side(312, 300), 70);
  turnDeg(53, 60);
  driveMM(80, 70);   // 停在差 6cm 的地方合爪，靠吸附抓进来（开到正中会把它顶倒）
  closeclaw();   // 整组（Cup + YY Pin）一起抓起来
  wait(300, msec);   // 不 clawstop：一直夹着走（马达停了会松）
  driveMM(-80, 70);
  liftNoWait(220);   // Cup 底要高过下面那根 Pin 的尖
  turnDeg(-116, 60);
  driveMM(73, 70);
  openclaw();   // 扣上去
  wait(400, msec);   // 等它落进去吸附锁定再退，退早了会把它带倒
  clawstop();
  driveMM(-60, 70);   // 只退一点：退多了车尾会碰到墙上的 Toggle（碰着它时 Toggle 不算数）
  liftNoWait(56);   // 爪子在 Pin 中段：比旁边 Cup 的顶高，碰不到它们
  turnDeg(-125, 60);
  driveMM(867, 70);
  turnDeg(-59, 60);
  driveMM(80, 70);   // 停在差 6cm 的地方合爪，靠吸附抓进来（开到正中会把它顶倒）
  closeclaw();   // 整组（Cup + YY Pin）一起抓起来
  wait(300, msec);   // 不 clawstop：一直夹着走（马达停了会松）
  driveMM(-80, 70);
  liftNoWait(285);   // Cup 底要高过下面那根 Pin 的尖
  turnDeg(116, 60);
  driveMM(73, 70);
  // 自动 15 秒到这里差不多用完：举着这组停在 S2 正上方，手动一开始按 R1 松爪就扣上`),
  },
  {
    id: 'toggleOnly',
    name: { zh: '⑤ 只翻 Toggle（20 分，保底）', en: '⑤ Toggle only (20, fallback)' },
    desc: {
      zh: '只翻本象限的 Toggle（S2 上的 YY Pin 归本方，20 分），然后开到场内不贴墙。约 1.0 秒。车还没调好时的保底。',
      en: 'Only flip your toggle (20), then drive off the wall. About 1.0 s. A fallback while the robot is still being tuned.',
    },
    lang: 'cpp',
    code: program(`  @FLIP
  driveMM(200, 70);   // 开到场内，不贴墙`),
  },];

/** 右侧起点：左右镜像（turnLeft ↔ turnRight，turnToHeading / turnDeg 角度取反） */
function mirrorCode(code) {
  return code
    .replace(/\bturn(Left|Right)\b/g, (m, d) => (d === 'Left' ? 'turnRight' : 'turnLeft'))
    .replace(/((?:turnToHeading|turnDeg)\s*\(\s*)(-?\d+(?:\.\d+)?)/g, (m, pre, v) => pre + String(-Number(v) || 0));
}

/** setStart(x, y, 朝向) 从「红方左侧」换到别的起点：右侧沿 y = x 镜像，蓝方再转 180° */
function moveStart(code, red, right) {
  return code.replace(/setStart\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\)/g, (m, a, b, c) => {
    let x = Number(a), y = Number(b), h = Number(c);
    if (right) { const t = x; x = y; y = t; h = 90 - h; }
    if (!red) { x = -x; y = -y; h += 180; }
    h = ((h % 360) + 360) % 360;
    return `setStart(${Math.round(x)}, ${Math.round(y)}, ${Math.round(h)})`;
  });
}

/**
 * 按联盟 / 起点生成真正要跑的代码。opts：{ alliance: 'red' | 'blue', side: 'left' | 'right' }
 *   - @FLIP：两个转臂一起翻 Toggle（红方正转半圈、蓝方反转半圈）；@FLIP2（旧写法）：红方再倒车顶一下
 *   - @side(左, 右)：取对应起点的数
 *   - 右侧起点：镜像转向；setStart 按起点换算
 */
function buildPlan(plan, opts = {}) {
  const red = opts.alliance !== 'blue';
  const right = opts.side === 'right';
  let code = plan.code.replace(/^([ \t]*)@FLIP2[^\n]*\n/gm, (m, ind) => (red
    ? `${ind}driveMM(150, 70);    // 红方：Toggle 要翻两下（黄 → 蓝 → 红），往前让一下\n${ind}driveMM(-230, 70);   // 再退一下：蓝 → 红（多给一点，顶住墙停下）\n`
    : `${ind}// 蓝方：退一下就是蓝色（黄 → 蓝），不用再翻\n`));
  // @FLIP：开局 Toggle 是黄的，两个转臂一起转半圈一次到位 —— 红方正转（黄 → 红），蓝方反转（黄 → 蓝）。
  // 车尾贴墙、爪在约 150mm 时：正转是沿「黄 → 蓝 → 红」往回翻一面，反转是往前翻一面（tests/toggle.test.js）。
  // 收起时转臂不出车尾，倒车撞墙不会翻 Toggle，只有转起来才翻
  code = code.replace(/^([ \t]*)@FLIP\b[^\n]*\n/gm, (m, ind) => {
    const d = red ? 'fwd' : 'reverse', what = red ? '正转半圈：黄 → 红' : '反转半圈：黄 → 蓝';
    return `${ind}tgl.spinFor(${d}, 180, degrees, 40, velocityUnits::pct, false);   // 两个转臂一起${what}\n`
      + `${ind}tgr.spinFor(${d}, 180, degrees, 40, velocityUnits::pct, true);\n`;
  });
  code = code.replace(/@side\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\)/g, (m, a, b) => (right ? b : a));
  code = moveStart(code, red, right);
  if (right) code = mirrorCode(code);
  const head = `// 生成给：${red ? '红方' : '蓝方'} · ${right ? '右侧起点（左右转向已镜像）' : '左侧起点'}\n`;
  return head + code;
}

const byId = (id) => PLANS.find((p) => p.id === id) || PLANS[0];

return { PLANS, byId, buildPlan, mirrorCode };
});
