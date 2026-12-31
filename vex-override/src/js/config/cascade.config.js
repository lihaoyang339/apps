// Cascade（级联升降）车型的参数（SPEC 6.3b）
// ---------------------------------------------------------------
// 和 DR4B 只有升降模块不同：底盘、钩爪、翻 Toggle 的转臂默认照抄 robot.config.js（单独一份，可以改）。
// 结构：一根竖直的桅杆 = 1 个固定底座段 + 3 个活动段（第 3 段是挂钩爪的滑架），每段套在前一段里沿直线滑动；
// cascade 穿绳：所有段同时伸出，第 k 段相对底座的伸出量 = e × k / N（e = 钩爪伸出量，N = 活动段数）。
// 全部参数都是【推测】，调参面板可改。坐标、单位同 robot.config.js（mm，本体坐标：+X 右、+Y 上、−Z 车头）。

// 依赖：js/config/robot.config.js
VEX.define("js/config/cascade.config.js", ["js/config/robot.config.js"], function () {
'use strict';
const { ROBOT } = VEX.req("js/config/robot.config.js");
const IN = 25.4;

const clone = (o) => JSON.parse(JSON.stringify(o));
const DR4B_ARM = ROBOT.lift.toggleArm;

const N = 3;                      // 活动段数（第 N 段 = 钩爪滑架）
const EXT = 10.8 * IN;            // 每段伸出量（mm）：10.8"，总行程 3 × 10.8" = 32.4"
const BASE_TOP = 17 * IN;         // 底座段顶端离地（mm）：17"（保证起始高度 ≤ 18"）
const SEG_LEN = 16 * IN;          // 每个活动段长约 16"，相邻两段重叠 16 − 10.8 ≈ 5"
const CLAW_ABOVE_BOTTOM = 3.5 * IN; // 钩爪夹持中心在滑架底端上方多少（mm）。吸取式钩爪每边上下两个 3" 滚轮，下面那个要离地，所以从 2" 提到 3.5"

const CASCADE = Object.assign(clone(ROBOT), {
  maxHeight: BASE_TOP + N * EXT,  // 桅杆最高点 17" + 32.4" = 49.4"（≤ 50"）
  mass: 6.3,                      // 车重【推测】
});
// 底盘默认和 DR4B 一样；前横梁是 DR4B 车上加的（稳定底盘、架在两根固定杆根部之间），Cascade 的桅杆底座本身就是一根前横梁
// 车底 V 形对位板（队伍 2026-12-07「Cascade 也做对位板」）：和 DR4B 同一块，开口两端用角码固定在侧梁内侧，推到底时 Goal 在钩爪正下方
CASCADE.chassis.frontBeam = false;
CASCADE.lift = {
  type: 'cascade',
  motors: 2,                      // 2 个绿马达经减速带动绕线轮（spool）收放提升绳；回缩用连续回缩绳
  gearRatio: 5,                   // 马达 → 绕线轮 5:1 减速【推测】
  spoolDiameter: 1.25 * IN,       // 绕线轮直径（mm）【推测】
  segments: N,
  extPerSeg: EXT,
  baseTop: BASE_TOP,
  baseBottom: 95,                 // 底座段立在两侧梁顶上（railTop）
  segLength: SEG_LEN,
  clawAboveBottom: CLAW_ABOVE_BOTTOM,
  // 钩爪高度范围：滑架缩到底时滑架底端离地 = 底座顶 − 段长 → 钩爪 = 那里 + 3.5" ≈ 4.5"；满升再加 32.4" ≈ 36.9"
  clawMin: BASE_TOP - SEG_LEN + CLAW_ABOVE_BOTTOM,
  clawMax: BASE_TOP - SEG_LEN + CLAW_ABOVE_BOTTOM + N * EXT,
  mastZ: -(ROBOT.startSize / 2) + 4 * IN,   // 桅杆左右居中、离车头约 4"
  mastTiltDeg: 0,                 // 前倾角（默认竖直）
  // 桅杆：每段左右两根竖直 C 型槽（截面 左右 × 前后），一段套一段，往里每段窄一点
  uprightW: 12.7, uprightD: 25.4,
  uprightX: [64, 50, 36, 22],     // 底座段、第 1、2、3 段竖槽中心离中线（mm）
  timeUp: 1.2,                    // 满程上升约 1.2 秒
  timeDown: 1.0,                  // 满程下降约 1.0 秒
  accelTime: 0.12,
  stopTime: 0.03,
  comLow: 4.5 * IN,               // 重心高度：最低位约 4.5"
  comHigh: 12 * IN,               //           满升约 12"
  clawDrop: 30,                   // 钩爪夹持中心低于滑架参考点（cy）多少
  clawReach: 98.4,                // 钩爪夹持中心在桅杆前面多少（和 DR4B 的爪子前后位置一样：车体坐标 z ≈ −200）
  carriageHeight: 0,
  // 桅杆晃动（SPEC 6.3b）：满升后急停、急转、被撞时桅杆顶部小幅弹簧-阻尼晃动（角度 ≤ 1.5°，随高度增大），钩爪跟着晃。
  // 用和 DR4B 同一套晃动模型（robot.js → _stepSway），上限换成 1.5° 在最高点的横向位移
  sway: { freqLow: 4.0, freqHigh: 2.2, damping: 0.14, defl: 3.5, jitter: 1.0, maxMM: Math.round(Math.tan(1.5 * Math.PI / 180) * (BASE_TOP + N * EXT)) },
  // 翻 Toggle 的转臂：和 DR4B 同一套（小马达 + L 型铝 + 两头胶轮），装在车尾一根固定立柱上 ——
  // 位置取 DR4B 爪子放到最低时连接处的位置，所以翻法一样（车尾贴墙、转半圈），而且不随升降动
  // （pivotY / pivotZ 用 DR4B 连杆加长之前的值：DR4B 那边为了让加长后的连接处够得着 Toggle 改过，Cascade 的立柱不动）
  toggleArm: Object.assign(clone(DR4B_ARM), { mountY: 290.5, mountZ: 138.1, pivotY: 52, pivotZ: 30 }),
};

/** 配置校验（SPEC 6.3b）：底座段 ≤ 18"、桅杆最高点 ≤ 50"。返回错误列表（空 = 没问题） */
function validateCascade(rc) {
  const L = rc.lift, err = [];
  if (L.baseTop > 18 * IN + 1e-6) err.push({ key: 'casc.errBase', v: (L.baseTop / IN).toFixed(1) });
  const top = L.baseTop + L.segments * L.extPerSeg;
  if (top > 50 * IN + 1e-6) err.push({ key: 'casc.errTop', v: (top / IN).toFixed(1) });
  if (L.extPerSeg >= L.segLength) err.push({ key: 'casc.errOverlap', v: '' });
  return err;
}

return { CASCADE, validateCascade };
});
