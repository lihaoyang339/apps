// 自动程序执行器（在物理 Worker 里、自动阶段的每个物理步跑）
// ---------------------------------------------------------------
// 输入：js/autonLang.js 转译出来的指令（steps）；输出：每一步给车的底盘左右指令、升降指令、钩爪目标 ——
// 和手动驾驶走同一套 setDrive / setLiftCommand / setClawTarget，所以车的物理（加减速、打滑、被挡住）完全一样。
//
// 指令分三条「轨道」：底盘、升降、钩爪，各自同时只跑一条动作：
//   - 阻塞的动作（VEXcode 默认 / wait=True）：程序停在这里等它做完；
//   - 不阻塞的（wait=False / LemLib）：程序接着往下走；同一条轨道上的下一个动作会排队等它做完（LemLib 的行为），
//     stop / 持续转动（spin、tank）这类会立刻接管；
//   - 连续动作（spin / drive / tank）没有「做完」，直到被同轨道的下一条指令替换。
// 闭环：前进 / 后退按轮子里程（像马达编码器）+ 保持航向；转向按陀螺仪航向（相对开局朝向）；
// 升降按连杆角（马达角度 ÷ 减速比）。都带速度曲线（接近目标减速）、超时和「被挡住」判定（15 秒里卡死一条不会拖垮整段）。
// 纯逻辑，不碰 Rapier：传感器数据由 Worker 每步填好传进来，单元测试可以用假车。

// 依赖：（无）
VEX.define("js/autonRunner.js", [], function () {
'use strict';

const DEG = Math.PI / 180;
const wrap180 = (d) => ((d + 180) % 360 + 360) % 360 - 180;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

const TRACK = {
  drive: 'drive', turn: 'drive', turnTo: 'drive', moveTo: 'drive', turnToPoint: 'drive',
  arcade: 'drive', tank: 'drive', side: 'drive', stopDrive: 'drive',
  liftDeg: 'lift', liftDegBy: 'lift', liftMM: 'lift', liftTime: 'lift', liftOn: 'lift', liftStop: 'lift',
  claw: 'claw',
};
// 立刻接管所在轨道的指令（不排队）
const INTERRUPT = new Set(['stopDrive', 'liftStop', 'arcade', 'tank', 'side', 'liftOn', 'armOn', 'armStop']);
// 翻 Toggle 的转臂（tgl / tgr）：每根一条轨道，按 st.side 分
const armTrack = (st) => (st.side === 'right' ? 'armR' : 'armL');

// 默认速度（VEXcode 的默认：底盘 / 转向 / 马达都是 50%）
const DEFAULT_SPEED = { drive: 0.5, turn: 0.5, lift: 0.5 };

class AutonRunner {
  /**
   * steps：translate() 的 steps
   * spec：{ vmax 底盘满速 m/s, track 轮距 m, accel 底盘加减速上限 m/s², gearRatio 升降减速比,
   *         thetaMin / thetaMax 连杆角范围 rad, thetaFromH(mm) → rad }
   */
  constructor(steps, spec) {
    this.steps = Array.isArray(steps) ? steps : [];
    this.spec = spec;
    this.speed = { ...DEFAULT_SPEED };
    this.t = 0;
    this.pc = 0;
    this.block = null;              // { until } 等时间 / { track } 等某条轨道做完
    this.tracks = { drive: null, lift: null, claw: null, armL: null, armR: null };
    this.clawTarget = -1;           // -1 = 程序还没动过钩爪
    this.line = 0;                  // 正在执行的源代码行号（HUD 显示）
    this.enc = 0;                   // 轮子里程（m，左右平均，像马达编码器）
    this.hU = 0;                    // 展开的航向（°，不回绕，转 360° 也能算）
    this._hPrev = null;
    this.origin = null;             // 开局位姿 { x, y, h }（GPS mm / °）
    this.started = false;
  }

  /** 自动阶段开始：记下开局位姿（LemLib 坐标、turnToHeading 都相对它） */
  begin(s) {
    this.origin = { x: s.x, y: s.y, h: s.h };
    this.h0 = s.h;                  // 陀螺仪 0°（setHeading 可以改）
    this._hPrev = s.h;
    this.hU = s.h;
    this.started = true;
  }

  get done() {
    if (this.pc < this.steps.length || this.block) return false;
    for (const k in this.tracks) { const a = this.tracks[k]; if (a && !a.continuous) return false; }
    return true;
  }

  /**
   * 推进 dt 秒。s：传感器 { x, y（GPS mm）, h（°）, w（°/s，顺时针为正）, vL, vR（m/s）, theta, liftW（rad/s）, liftBlocked, claw }
   * out：写入 { left, right（-1..1）, lift（-1..1）, claw（-1 不改 / 0 合 / 1 开）}
   */
  step(dt, s, out) {
    if (!this.started) this.begin(s);
    this.t += dt;
    this._dt = dt;
    this.enc += (s.vL + s.vR) / 2 * dt;
    this.hU += wrap180(s.h - this._hPrev);
    this._hPrev = s.h;

    // ---- 发指令：直到遇到要等的 ----
    for (let guard = 0; guard < 64; guard++) {
      if (this.block) {
        if (this.block.until != null) { if (this.t < this.block.until) break; }
        else { const a = this.tracks[this.block.track]; if (a && !a.continuous) break; }
        this.block = null;
      }
      if (this.pc >= this.steps.length) break;
      const st = this.steps[this.pc];
      if (st.op === 'wait') { this.block = { until: this.t + Math.max(0, st.ms) / 1000 }; this.line = st.line; this.pc++; continue; }
      if (st.op === 'join') { this.block = { track: st.track || 'drive' }; this.pc++; continue; }
      if (st.op === 'setHeading') { this.h0 = s.h - st.deg; this.pc++; continue; }
      if (st.op === 'speed') {
        if (st.drive != null) this.speed.drive = clamp(st.drive, 0.05, 1);
        if (st.turn != null) this.speed.turn = clamp(st.turn, 0.05, 1);
        if (st.lift != null) this.speed.lift = clamp(st.lift, 0.05, 1);
        this.pc++;
        continue;
      }
      const tr = st.op === 'armDeg' || st.op === 'armOn' || st.op === 'armStop' ? armTrack(st) : TRACK[st.op];
      if (!tr) { this.pc++; continue; }
      const cur = this.tracks[tr];
      if (cur && !cur.continuous && !INTERRUPT.has(st.op)) break;      // 同一条轨道还在做上一个动作：排队
      const a = this._start(st, s);
      this.tracks[tr] = a;
      this.line = st.line;
      this.pc++;
      if (a && !a.continuous && !st.async) this.block = { track: tr };
    }

    // ---- 各轨道的控制 ----
    out.left = 0; out.right = 0; out.lift = 0; out.armL = 0; out.armR = 0;
    for (const k of ['armL', 'armR']) {
      const a = this.tracks[k];
      if (!a) continue;
      a.t += dt;
      const cur = k === 'armL' ? (s.armL || 0) : (s.armR || 0);
      let cmd = 0;
      if (a.kind === 'armConst') cmd = a.cmd;
      else {
        const err = a.target - cur;
        if (Math.abs(err) < 2 || a.t > a.tmax) { this.tracks[k] = null; continue; }
        cmd = clamp(err / 25, -1, 1) * a.speed;
        if (Math.abs(cmd) < 0.08) cmd = 0.08 * Math.sign(err);
      }
      if (k === 'armL') out.armL = cmd; else out.armR = cmd;
    }
    const d = this.tracks.drive;
    if (d) { d.t += dt; if (this._drive(d, s, out)) this.tracks.drive = null; }
    const l = this.tracks.lift;
    if (l) { l.t += dt; if (this._lift(l, s, out)) this.tracks.lift = null; }
    const c = this.tracks.claw;
    if (c) {
      c.t += dt;
      if (Math.abs(s.claw - c.target) < 0.02 || c.t > 0.6 || (c.t > 0.08 && Math.abs(s.claw - c.last) < 1e-4)) this.tracks.claw = null;
      c.last = s.claw;
    }
    out.claw = this.clawTarget;
  }

  // ================= 开始一个动作 =================
  _start(st, s) {
    const sp = this.spec, spd = this.speed;
    switch (st.op) {
      case 'drive': {
        const m = st.mm / 1000;
        const v = clamp(st.speed || spd.drive, 0.05, 1);
        return { kind: 'drive', target: m, enc0: this.enc, hold: this.hU, speed: v, t: 0, still: 0,
          tmax: Math.abs(m) / (v * sp.vmax) + 2 };
      }
      case 'turn':
        return this._turnAct(this.hU + st.deg, st.speed);
      case 'turnTo': {
        const abs = this.h0 + st.deg;                                 // 相对开局朝向（或 setHeading 定的 0°）
        return this._turnAct(this.hU + wrap180(abs - s.h), st.speed);
      }
      case 'turnToPoint': {
        const g = this._toWorld(st.x, st.y);
        let hd = Math.atan2(g.x - s.x, g.y - s.y) / DEG;
        if (st.back) hd += 180;
        return this._turnAct(this.hU + wrap180(hd - s.h), st.speed);
      }
      case 'moveTo': {
        const g = this._toWorld(st.x, st.y);
        const v = clamp(st.speed || 1, 0.05, 1);                      // LemLib 默认满速（maxSpeed 127）
        const dist = Math.hypot(g.x - s.x, g.y - s.y) / 1000;
        return { kind: 'moveTo', gx: g.x, gy: g.y, back: !!st.back, speed: v, t: 0, still: 0,
          tmax: st.timeout ? st.timeout / 1000 : dist / (v * sp.vmax) + 3 };
      }
      case 'arcade': {
        const f = st.fwd || 0, tn = st.turn || 0;
        const fs = st.speed != null ? st.speed : spd.drive, ts = st.speed != null ? st.speed : spd.turn;
        return { kind: 'const', continuous: true, left: clamp(f * fs + tn * ts, -1, 1), right: clamp(f * fs - tn * ts, -1, 1) };
      }
      case 'tank':
        return { kind: 'const', continuous: true, left: clamp(st.left, -1, 1), right: clamp(st.right, -1, 1) };
      case 'side': {
        const prev = this.tracks.drive && this.tracks.drive.kind === 'const' ? this.tracks.drive : { left: 0, right: 0 };
        const a = { kind: 'const', continuous: true, left: prev.left, right: prev.right };
        a[st.side === 'left' ? 'left' : 'right'] = clamp(st.v, -1, 1);
        return a.left === 0 && a.right === 0 ? null : a;
      }
      case 'stopDrive': return null;
      case 'liftDeg':
        return this._liftAct(sp.thetaMin + st.deg / sp.gearRatio * DEG, st.speed);
      case 'liftDegBy':
        return this._liftAct(s.theta + st.deg / sp.gearRatio * DEG, st.speed);
      case 'liftMM':
        return this._liftAct(sp.thetaFromH(st.mm), st.speed || 1);
      case 'liftTime':
        return { kind: 'liftTime', cmd: clamp(st.dir || 1, -1, 1) * (st.speed || this.speed.lift), dur: st.ms / 1000, t: 0 };
      case 'liftOn':
        return { kind: 'liftConst', continuous: true, cmd: clamp(st.dir || 1, -1, 1) * (st.speed || this.speed.lift) };
      case 'liftStop': return null;
      case 'armDeg': {             // 转臂转指定角度（马达角度 = 铝件角度，直接装在马达轴上）
        const cur = st.side === 'right' ? (s.armR || 0) : (s.armL || 0);
        const v = clamp(st.speed || 1, 0.05, 1);
        return { kind: 'arm', target: cur + st.deg, speed: v, t: 0, tmax: Math.abs(st.deg) / (v * (sp.armDegPerSec || 1200)) + 1 };
      }
      case 'armOn': return { kind: 'armConst', continuous: true, cmd: clamp(st.dir || 1, -1, 1) * clamp(st.speed || 1, 0.05, 1) };
      case 'armStop': return null;
      case 'claw': {
        const cur = this.clawTarget >= 0 ? this.clawTarget : (s.claw > 0.5 ? 1 : 0);
        this.clawTarget = st.open == null ? 1 - cur : (st.open ? 1 : 0);
        return { kind: 'claw', target: this.clawTarget, t: 0, last: s.claw };
      }
      default: return null;
    }
  }

  _turnAct(target, speed) {
    const sp = this.spec;
    const v = clamp(speed || this.speed.turn, 0.05, 1);
    const wmax = v * 2 * sp.vmax / sp.track / DEG;                 // °/s
    return { kind: 'turn', target, speed: v, t: 0, still: 0, settle: 0,
      tmax: Math.abs(target - this.hU) / (wmax * 0.5) + 1.5 };
  }

  _liftAct(theta, speed) {
    const sp = this.spec;
    return { kind: 'lift', target: clamp(theta, sp.thetaMin, sp.thetaMax), speed: clamp(speed || this.speed.lift, 0.05, 1),
      t: 0, blocked: 0, lastTh: NaN, still: 0 };
  }

  /** 开局坐标系（x 右、y 前，mm）→ GPS mm */
  _toWorld(x, y) {
    const o = this.origin, h = o.h * DEG;
    return { x: o.x + x * Math.cos(h) + y * Math.sin(h), y: o.y - x * Math.sin(h) + y * Math.cos(h) };
  }

  // ================= 底盘 =================
  /** 返回 true = 这个动作做完了 */
  _drive(a, s, out) {
    const sp = this.spec;
    if (a.kind === 'const') { out.left = a.left; out.right = a.right; return false; }
    const v = (s.vL + s.vR) / 2;
    const dec = sp.accel * 0.7;
    const dt = this._dt;
    if (a.kind === 'drive') {
      const rem = a.target - (this.enc - a.enc0);                 // m
      if (Math.abs(rem) < 0.006 && Math.abs(v) < 0.12) return true;
      if (a.t > a.tmax) return true;
      // 被挡住（顶着墙 / Goal）：指令还很大但轮子基本不动
      a.still = Math.abs(v) < 0.015 && a.t > 0.4 ? a.still + dt : 0;
      if (a.still > 0.35) return true;
      let vp = Math.min(a.speed * sp.vmax, Math.sqrt(2 * dec * Math.abs(rem)));
      vp = Math.max(vp, 0.05);
      const f = Math.sign(rem) * vp / sp.vmax;
      const turn = clamp(wrap180(a.hold - this.hU) * 0.02, -0.25, 0.25);
      out.left = clamp(f + turn, -1, 1); out.right = clamp(f - turn, -1, 1);
      return false;
    }
    if (a.kind === 'turn') {
      const err = a.target - this.hU;                             // °
      if (a.t > a.tmax) return true;
      if (Math.abs(err) < 1.2) { a.settle += dt; if (Math.abs(s.w) < 20 || a.settle > 0.25) return true; } else a.settle = 0;
      a.still = Math.abs(s.w) < 3 && a.t > 0.4 ? a.still + dt : 0;
      if (a.still > 0.4) return true;
      const alpha = 0.5 * 2 * sp.accel / sp.track / DEG;          // °/s²
      const wmax = a.speed * 2 * sp.vmax / sp.track / DEG;
      let wp = Math.min(wmax, Math.sqrt(2 * alpha * Math.abs(err)));
      wp = Math.max(wp, 18);
      const side = Math.sign(err) * wp * DEG * sp.track / 2 / sp.vmax;
      out.left = clamp(side, -1, 1); out.right = clamp(-side, -1, 1);
      return false;
    }
    if (a.kind === 'moveTo') {
      const dx = a.gx - s.x, dy = a.gy - s.y;
      const dist = Math.hypot(dx, dy) / 1000;                      // m
      if (dist < 0.015 || a.t > a.tmax) return true;
      const hr = s.h * DEG;
      let proj = (dx * Math.sin(hr) + dy * Math.cos(hr)) / 1000;    // 目标在车头前方多远（m）
      if (a.back) proj = -proj;
      const close = dist < 0.08;
      if (close && proj < 0.005) return true;                     // 已经开过了
      a.still = Math.abs(v) < 0.015 && a.t > 0.6 ? a.still + dt : 0;
      if (a.still > 0.5) return true;
      let hd = Math.atan2(dx, dy) / DEG;
      if (a.back) hd += 180;
      const err = close ? 0 : wrap180(hd - s.h);
      let vp = Math.min(a.speed * sp.vmax, Math.sqrt(2 * sp.accel * 0.7 * (close ? proj : dist)));
      vp *= Math.abs(err) > 70 ? 0 : Math.cos(err * DEG);
      if (!close) vp = Math.max(vp, Math.abs(err) > 70 ? 0 : 0.05);
      const wmax = a.speed * 2 * sp.vmax / sp.track / DEG;
      const w = clamp(err * 5, -wmax, wmax);
      const f = (a.back ? -1 : 1) * vp / sp.vmax;
      const tn = w * DEG * sp.track / 2 / sp.vmax;
      out.left = clamp(f + tn, -1, 1); out.right = clamp(f - tn, -1, 1);
      return false;
    }
    return true;
  }

  // ================= 升降 =================
  _lift(a, s, out) {
    if (a.kind === 'liftConst') { out.lift = a.cmd; return false; }
    if (a.kind === 'liftTime') { if (a.t >= a.dur) return true; out.lift = a.cmd; return false; }
    const err = (a.target - s.theta) / DEG;                       // °（连杆角）
    const dt = this._dt;
    if (Math.abs(err) < 0.5) {                                    // 到位：松开指令（升降自己 hold 住），稳住就算做完
      a.settle = (a.settle || 0) + dt;
      return Math.abs(s.liftW) < 3 * DEG || a.settle > 0.15;
    }
    a.settle = 0;
    if (a.t > 5) return true;
    a.blocked = s.liftBlocked ? a.blocked + dt : 0;
    if (a.blocked > 0.25) return true;                            // 被 Goal / 元素挡住，别一直顶
    a.still = a.t > 0.3 && Math.abs(s.theta - a.lastTh) < 1e-5 ? a.still + dt : 0;
    a.lastTh = s.theta;
    if (a.still > 0.5) return true;
    let c = clamp(err / 8, -1, 1) * a.speed;
    if (Math.abs(c) < 0.1) c = Math.sign(err) * 0.1;
    out.lift = c;
    return false;
  }
}

/** 从机器人配置算执行器参数（Worker 和测试共用） */
function runnerSpec(robotCfg, thetaRange, thetaFromH) {
  const d = robotCfg.drive;
  const vmax = d.motorFreeRpm * d.gearDriving / d.gearDriven / 60 * Math.PI * d.wheelDiameter / 1000;
  return {
    vmax, track: d.trackWidth / 1000, accel: Math.min(d.accelLimit || 4.5, d.decelLimit || 4.5),
    gearRatio: robotCfg.lift.gearRatio || 7, thetaMin: thetaRange[0], thetaMax: thetaRange[1], thetaFromH,
    armDegPerSec: robotCfg.lift.toggleArm ? robotCfg.lift.toggleArm.motorRpm * 6 : 1200,
  };
}

return { AutonRunner, runnerSpec, wrap180 };
});
