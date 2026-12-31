// 客机本地预测（client-side prediction）：自己的车用和物理 Worker 同一套底盘模型先在本地算，
// 不等房主回包；收到权威位姿后只修正没确认的输入差出来的那一段（见 docs/NETPLAY_DIARY.md 第十一节）。
// ---------------------------------------------------------------
// 模型（js/robot.js → v5MotorTorque 的简化版，每侧一个速度）：
//   · 每侧轮速目标 = 指令（-1..1）× vMax；vMax = 额定转速 × 传动比 × 轮周长
//   · 加速：马达扭矩曲线（电流上限下恒扭矩，约六成转速后线性掉）和轮胎附着取小；减速：
//     速度环 / hold → 满电流刹；brake → 短路刹车（高速满电流，低速按转速线性变小）；coast → 只有齿轮箱阻力
//   · 可选的人为斜坡 accelLimit / decelLimit / turn*（默认 0 = 关）
//   · 差速底盘：v = (vL + vR) / 2，航向变化 = (vL − vR) / 轮距
//   · GPS 航向 0° = 场地 +Y，顺时针为正；世界坐标 x = GPS x，z = −GPS y
// 输入的确认：房主在每个快照头部回传「已经应用到的输入序号」。预测 = 最新权威位姿 + 把序号大于它的输入
// 按各自持续的时间重放到现在（≈ 一个往返的时间）。这样按键当场就有反应，又不会越预测越远（最多 250ms）。

// 依赖：（无）
VEX.define("js/prediction.js", [], function () {
'use strict';
const DEG = Math.PI / 180;
const MAX_AHEAD = 0.25;           // 最多往前预测 250ms
const LAG = 0.012;       // （没用了，保留参数名给旧测试）
const TURN_ACC = 6.0;    // 转向分量（(vL − vR)/2）加速时的上限（m/s²）：拟合 RobotPhysics 原地转起步（2026-12-06）
const LAG_LIN = 0.012;   // 前进分量的滞后（s）：2026-10-22 换成 V5 恒扭矩 + 电流上限的扭矩曲线后，直行跟得更紧
const YAW_K = 1.0;       // 2026-12-06 拿掉人为斜坡后实测稳态转速 = (vL − vR) / 轮距
const clamp = (v) => { v = +v; return Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0; };

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * drive：robot.config.js / cascade.config.js 的 drive 段（motorFreeRpm、gearDriving、gearDriven、wheelDiameter、trackWidth、accelLimit、decelLimit）。
 * 返回：
 *   anchor(header, block, simTime, ack, nowSec) —— 收到快照时记下权威基准
 *   tick(nowSec, inputLog, enabled, dt) —— 每帧返回 { x, z, h, v, changed }（世界坐标、弧度、m/s）
 *   reset()
 */
function createDrivePredictor(drive, tune = {}) {
  // 两个经验系数（tests/prediction.test.js 里用真实的 RobotPhysics 对过）：
  //   lag：轮速跟目标速度的一阶滞后（马达速度环 + 车的惯量），秒
  //   yawK：差速转向的打滑系数（6 轮滑移转向，实际转得比 (vL − vR) / 轮距 慢）
  const lag = tune.lag != null ? tune.lag : LAG;
  const lagLin = tune.lagLin != null ? tune.lagLin : LAG_LIN;
  const yawK = tune.yawK != null ? tune.yawK : YAW_K;
  const turnAcc = tune.turnAcc != null ? tune.turnAcc : TURN_ACC;
  const vMax = drive.motorFreeRpm * (Math.PI * 2 / 60) * (drive.gearDriving / drive.gearDriven) * (drive.wheelDiameter / 2000);
  const track = Math.max(0.05, drive.trackWidth / 1000);
  const accel = drive.accelLimit > 0 ? drive.accelLimit : 0;
  // 马达能给的最大加速度（和 robot.js 的 V5 扭矩曲线一样）：半速以下恒扭矩 = 电流上限，过了半速线性掉到 0
  const mass = tune.mass || 6.5;
  const aMot0 = (drive.motorsPerSide || 2) * (drive.motorStallTorque || 1.05) * (drive.gearDriven / drive.gearDriving) / (drive.wheelDiameter / 2000) / (mass / 2);
  const v0 = vMax * (drive.freeSpeedRatio || 1);          // 不受限的空载速度
  const aMot = (v) => aMot0 * Math.min(1, Math.max(0, 2 * (1 - Math.abs(v) / v0)));
  // 轮胎附着：一侧 3 个轮（1 胶 + 2 全向）的纵向 μ 平均 × g
  const tr = drive.traction || { longMu: 1 }, om = drive.omni || { longMu: 1 };
  const aTrac = ((tr.longMu || 1) + 2 * (om.longMu || 1)) / 3 * 9.81;
  const cd = drive.coastDrag || [0, 0];
  const aRoll = (drive.rollingResistance || 0) * 9.81;
  const decel = drive.decelLimit > 0 ? drive.decelLimit : 0;

  const p = {
    vMax, track, accel, decel,
    has: false, hasRender: false,
    // 权威基准
    ax: 0, az: 0, ah: 0, avL: 0, avR: 0, ack: 0, sim: 0, at: 0,
    // 平滑后的渲染姿态
    rx: 0, rz: 0, rh: 0,
    _v: 0,
  };

  /** 快照头部 → 权威基准。header[block + …] 的字段见 js/physics.js → ROBOT_FIELDS。 */
  p.anchor = (header, block, simTime, ack, nowSec) => {
    p.ax = header[block + 5] / 1000;        // GPS_X
    p.az = -header[block + 6] / 1000;       // GPS_Y → 世界 z
    p.ah = header[block + 4] * DEG;         // HEADING
    p.avL = header[block + 8] || 0;         // 左侧轮速（m/s）
    p.avR = header[block + 9] || 0;         // 右侧轮速
    p.ack = ack | 0;
    p.sim = simTime;
    p.at = nowSec;
    p.has = true;
  };

  const turnAccel = drive.turnAccelLimit != null ? drive.turnAccelLimit : accel;
  const turnDecel = drive.turnDecelLimit != null ? drive.turnDecelLimit : decel;
  function ramp(v, goal, up, down, dt) {
    const speeding = Math.abs(goal) > Math.abs(v) && (v === 0 || Math.sign(goal) === Math.sign(v));
    const step = (speeding ? up : down) * dt;
    if (!(step > 0)) return goal;
    if (goal > v) return Math.min(goal, v + step);
    return Math.max(goal, v - step);
  }

  /** 积分一段时间：拆成 ≤ 4ms 的小步（一大步会用末速度走完整段，加速时多走一倍） */
  function step(st, input, dt, enabled) {
    if (!(dt > 0)) return;
    const n = Math.max(1, Math.ceil(dt / 0.004)), h = dt / n;
    for (let i = 0; i < n; i++) step1(st, input, h, enabled);
  }
  /** 一侧：按马达模式把速度 v 往目标推一步（返回新速度） */
  function side1(v, goal, mode, dt) {
    const av = Math.abs(v);
    if (mode === 2) {                                   // COAST：齿轮箱阻力 + 滚动阻力
      const a = aMot0 * (cd[0] * Math.min(1, av / (0.05 * vMax)) + cd[1] * av / vMax) + aRoll;
      return av <= a * dt ? 0 : v - Math.sign(v) * a * dt;
    }
    let aCap;
    if (mode === 3 && goal === 0) aCap = aMot0 * Math.min(1, 2 * av / v0);   // BRAKE：短路刹车
    else if (Math.abs(goal) > av && goal * v >= 0) aCap = aMot(v);           // 同方向加速
    else aCap = aMot0;                                                        // 速度环 / hold 往回拉：满电流
    aCap = Math.min(aCap, aTrac);
    let n = v + (goal - v) * (lagLin > 0 ? Math.min(1, dt / lagLin) : 1);
    const m = aCap * dt;
    if (Math.abs(n - v) > m) n = v + Math.sign(n - v) * m;
    return n;
  }
  function step1(st, input, dt, enabled) {
    const gl = enabled && input ? clamp(input.left) * vMax : 0;
    const gr = enabled && input ? clamp(input.right) * vMax : 0;
    // 可选的人为斜坡（和 robot.js → rampDrive 一样：前进 / 转向分量分开；默认关 = 直接取目标）
    const f = ramp((st.tL + st.tR) * 0.5, (gl + gr) * 0.5, accel, decel, dt);
    const r = ramp((st.tL - st.tR) * 0.5, (gl - gr) * 0.5, turnAccel, turnDecel, dt);
    st.tL = f + r; st.tR = f - r;
    // 每侧马达模式（Input.state.driveMode：modeL + 8 × modeR；−1 / 没有 = 转的时候速度环、松手 brake）
    const dm = enabled && input && input.driveMode >= 0 ? input.driveMode | 0 : -1;
    const mL = dm < 0 ? (st.tL === 0 ? 3 : 0) : dm & 7, mR = dm < 0 ? (st.tR === 0 ? 3 : 0) : (dm >> 3) & 7;
    let nL = side1(st.vL, st.tL, st.tL !== 0 && mL >= 2 ? 0 : mL, dt);
    let nR = side1(st.vR, st.tR, st.tR !== 0 && mR >= 2 ? 0 : mR, dt);
    // 转向分量单独限加速度：6 轮滑移转向，要转动整车的偏航惯量、胶轮还要横着蹭地，转向起得比直行慢
    {
      const dOld = (st.vL - st.vR) * 0.5, fNew = (nL + nR) * 0.5;
      let d = (nL - nR) * 0.5;
      const m = turnAcc * dt;
      if (Math.abs(d - dOld) > m && Math.abs(d) > Math.abs(dOld)) d = dOld + Math.sign(d - dOld) * m;
      nL = fNew + d; nR = fNew - d;
    }
    st.vL = nL; st.vR = nR;
    const v = (st.vL + st.vR) * 0.5;
    st.h += (st.vL - st.vR) / track * yawK * dt;
    st.x += v * Math.sin(st.h) * dt;
    st.z -= v * Math.cos(st.h) * dt;
  }

  /**
   * 从权威基准出发，把房主还没确认的输入按「各自实际持续的时间」重放一遍，一直到现在。
   * 未确认的输入正好是最近一个往返（RTT）里发出去的那些：重放完的姿态 ≈ 房主收到这些输入之后车会到的位置，
   * 也就是「按下去的那一刻车就动」。没有未确认的输入时，用已确认的那条输入把快照到达之后的时间补上。
   * 最多往前预测 MAX_AHEAD（房主暂停 / 网断了确认不再前进时，不会越预测越远）。
   */
  p.target = (nowSec, log, enabled) => {
    if (!p.has) return null;
    const st = { x: p.ax, z: p.az, h: p.ah, vL: p.avL, vR: p.avR, tL: p.avL, tR: p.avR };
    const nowMs = nowSec * 1000, oldest = nowMs - MAX_AHEAD * 1000;
    let first = -1, cur = null;
    for (let i = 0; i < log.length; i++) {
      if (log[i].seq <= p.ack || log[i].t < oldest) { cur = log[i].s; continue; }
      first = i; break;
    }
    if (first < 0) {
      // 全都确认过了：快照到达之后过去的时间按最后一条输入补上
      step(st, cur, Math.min(MAX_AHEAD, Math.max(0, nowSec - p.at)), enabled);
    } else {
      for (let i = first; i < log.length; i++) {
        const e = log[i];
        const tEnd = i + 1 < log.length ? log[i + 1].t : nowMs;
        step(st, e.s, Math.max(0, tEnd - Math.max(e.t, oldest)) / 1000, enabled);
      }
    }
    return { x: st.x, z: st.z, h: st.h, v: (st.vL + st.vR) * 0.5, vL: st.vL, vR: st.vR };
  };

  /** 每帧：目标 + 平滑。误差小的时候慢慢贴（看不见），误差大（撞墙 / 被推）直接对齐。 */
  p.tick = (nowSec, log, enabled, dt) => {
    const tg = p.target(nowSec, log, enabled);
    if (!tg) return null;
    let jumped = false;
    if (!p.hasRender) { p.rx = tg.x; p.rz = tg.z; p.rh = tg.h; p.hasRender = true; jumped = true; }
    else {
      const dx = tg.x - p.rx, dz = tg.z - p.rz, dh = wrapAngle(tg.h - p.rh);
      if (Math.hypot(dx, dz) > 0.6 || Math.abs(dh) > 0.8) { p.rx = tg.x; p.rz = tg.z; p.rh = tg.h; jumped = true; }
      else {
        const a = 1 - Math.exp(-Math.max(0, dt) / 0.022);
        const beforeX = p.rx, beforeZ = p.rz, beforeH = p.rh;
        p.rx += dx * a; p.rz += dz * a; p.rh += dh * a;
        jumped = Math.abs(p.rx - beforeX) + Math.abs(p.rz - beforeZ) + Math.abs(p.rh - beforeH) > 1e-5;
      }
    }
    p._v = tg.v;
    return { x: p.rx, z: p.rz, h: p.rh, v: p._v, changed: jumped };
  };

  p.reset = () => { p.has = false; p.hasRender = false; p._v = 0; };
  return p;
}

return { createDrivePredictor, wrapAngle };
});
