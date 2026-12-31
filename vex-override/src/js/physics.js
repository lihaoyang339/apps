// 主线程侧物理代理（收发消息、插值）——SPEC 第 2、7.4 节
// ---------------------------------------------------------------
// - 物理全部在 physicsWorker.js 里跑，主线程不做任何物理计算。
// - Worker 每个 tick 把“位姿有变化的刚体”打包进 Float32Array，用 Transferable 零拷贝发来；
//   主线程读完后把同一个数组转回 Worker 复用（双缓冲），并顺带写入当前输入。
// - 渲染时按模拟时间对每个刚体的位姿插值（每个刚体保存最近 3 个采样）。
// - 本文件顶层不依赖 three，Worker 也会导入这里的协议常量。

/** 快照头部布局（Float32Array 下标） */

// 依赖：（无）
VEX.define("js/physics.js", [], function () {
'use strict';
const SNAP = {
  SIM_HI: 0,        // 模拟时间（秒）= HI + LO（拆成两个 float32 保持精度）
  SIM_LO: 1,
  COUNT: 2,         // 本快照里的刚体数（= 本次回传的“醒着且位姿有变化”的刚体数）
  STEPS: 3,         // 本次 tick 走了几步
  STEP_MS: 4,       // 物理单步平均耗时（ms）
  TIMESCALE: 5,     // 慢动作倍率
  PAUSED: 6,        // 是否暂停
  HZ: 7,            // 物理频率
  ROBOT: 8,         // 机器人块（P1 / 单人模式的车）：16 个 float（见 ROBOT_FIELDS）
  MATCH: 24,        // 比赛状态块（阶段 5/6）
  ROBOT2: 40,       // 双人模式 P2 的车：16 个 float（同 ROBOT_FIELDS）
  ARMS: 56,         // 翻 Toggle 转臂的马达转角（°）：P1 左 / 右、P2 左 / 右（4 个 float）
  // 60–62 是联机快照用的（js/netplay.js：这一局编号 / 包序号 / 输入确认）
  INTAKE: 63,       // 吸取式钩爪的滚轮在转吗：位标志，第 i 位 = 第 i 辆车
  HEADER: 64,       // 头部总长
  STRIDE: 8,        // 每个刚体：[id, px, py, pz, qx, qy, qz, qw]
  INPUT: 32,        // 缓冲尾部的输入区（主线程 → Worker）
};

/** 机器人块内的字段（相对 SNAP.ROBOT） */
const ROBOT_FIELDS = {
  LIFT_H: 0,        // 钩爪高度（mm）
  CLAW: 1,          // 钩爪开度 0=闭合 1=张开
  THETA: 2,         // DR4B 下级连杆角（rad）
  SPEED: 3,         // 车速（m/s，水平）
  HEADING: 4,       // GPS heading（°）
  GPS_X: 5,         // GPS x（mm）
  GPS_Y: 6,         // GPS y（mm）
  YAW_RATE: 7,      // 偏航角速度（°/s）
  LEFT_V: 8,        // 左侧轮组线速度（m/s）
  RIGHT_V: 9,       // 右侧轮组线速度（m/s）
  FOOTPRINT: 10,    // 当前水平投影最大边长（mm），调试用
  HELD: 11,         // 抓着的元素数量
  TILT: 12,         // 车身倾角（°）
  SWAY: 13,         // 两级升降左右晃动：爪子处横向偏移（mm，车体 x）
  CMD: 14,          // 驾驶指令大小 0..1（左右轮组指令绝对值的平均；失能时 0）—— 电机声音的「用力」程度
  LIFT_V: 15,       // 钩爪竖直速度（m/s，+ 上升）—— 升降电机声音
};
/** 第 i 辆车的机器人块起点（0 = P1 / 单人，1 = 双人模式的 P2） */
function robotBlock(i) { return i === 0 ? SNAP.ROBOT : SNAP.ROBOT2; }

/** 比赛状态块内的字段（相对 SNAP.MATCH，见 match.js） */
const MATCH_FIELDS = {
  PHASE: 0,         // 阶段编号（PHASE）
  CLOCK: 1,         // 计时器显示的秒数（倒计时；无限训练 = 已用时间）
  MODE: 2,          // 0 计时模式 / 1 无限训练
  FLAGS: 3,         // 位标志（MATCH_FLAG）
};
const MATCH_FLAG = { VIOL_RED: 1, VIOL_BLUE: 2, ENDGAME: 4, HEIGHT_WARN: 8, WAIT_CONTINUE: 16, AUTON_ON: 32, SKILLS: 64 };

/** 输入区布局（相对 INPUT 区起点） */
const INPUT_FIELDS = {
  SEQ: 0,           // 序号（主线程每次写入 +1）
  LEFT: 1,          // 左侧轮组指令 -1..1（速度百分比 / 100）
  RIGHT: 2,         // 右侧轮组指令 -1..1
  LIFT: 3,          // 升降：+1 上升、-1 下降、0 松开（同时按 → 0）
  CLAW_TOGGLE: 4,   // 钩爪开合 按下次数计数（边沿事件，Worker 比较增量后切换开 / 合）
  LOAD_SEQ: 5,      // 装填状态按下次数计数（变了才应用 LOAD_MODE）
  UPRIGHT: 6,       // 一键扶正（把车扶回正常可行驶）按下次数计数
  CONTINUE: 7,      // 「按键继续」（8.2 第 4 步）按下次数计数
  UPRIGHT_ELS: 8,   // 扶正元素（把车附近躺倒的 Pin / Cup 扶成竖直）按下次数计数
  LOAD_MODE: 9,     // 当前选中的装填状态 0–3（LOAD_MODES 下标）
  CLAW_OPEN: 10,    // 钩爪 张开 按下次数计数（实车 R1；按一下张开，不是切换）
  CLAW_CLOSE: 11,   // 钩爪 夹住 按下次数计数（实车 L1）
  ARM_L: 12,        // 左转臂（tgl）转速指令 −1..1（按住转）
  ARM_R: 13,        // 右转臂（tgr）
  CLAW_SOFT: 14,    // 慢慢吸取 按下次数计数（B）：滚轮慢转、抓着的东西不容易被甩出去
  DRIVE_MODE: 15,   // 底盘马达的控制方式 + 1（0 = 默认；见 robot.js → DRIVE_MODE、driveModeField）
};
/** 双人模式 P2 的输入在输入区里的偏移（字段同 INPUT_FIELDS，SEQ 不用） */
const INPUT2 = 16;

/** Input.state.driveMode（−1 = 默认，0..36 = modeL + 8 × modeR）→ 输入区的值（+1，0 留给「默认」） */
function driveModeField(m) { m = Math.floor(+m); return Number.isFinite(m) && m >= 0 && m <= 36 ? m + 1 : 0; }

function snapshotLength(maxBodies) {
  return SNAP.HEADER + maxBodies * SNAP.STRIDE + SNAP.INPUT;
}

const RING = 3;     // 每个刚体保留的采样数（本机）
const RING_REMOTE = 24;   // 联机客机：抖动缓冲最多 100ms，120Hz 下要留 12 个以上的采样才插值得到，留 24 个（200ms）

class PhysicsProxy {
  /**
   * opts.remote：联机客机模式 —— 不创建 Worker、不跑本地物理，
   * 位姿由房主通过 WebSocket 发来（netplay.js → consumeRemote），输入由网络层发给房主。
   */
  constructor(maxBodies, opts = {}) {
    this.maxBodies = maxBodies;
    this.remote = !!opts.remote;
    this.remoteSend = null;                             // 客机：主线程控制消息 → 房主（netplay.js 注入）
    this.inputOffset = SNAP.HEADER + maxBodies * SNAP.STRIDE;
    const R = this.ringN = this.remote ? RING_REMOTE : RING;
    // 每个刚体的采样环：时间 + 位姿（px,py,pz,qx,qy,qz,qw）
    this.times = new Float64Array(maxBodies * R);
    this.poses = new Float32Array(maxBodies * R * 7);
    this.count = new Uint8Array(maxBodies);            // 已有几个采样（0..3）
    this.updatedAt = new Uint32Array(maxBodies);        // 最近一次被更新的快照序号
    this.fresh = new Uint8Array(maxBodies);             // 收到新采样后置 1，渲染侧读取后清 0（不会漏掉只发一次的位姿）
    // 快照头部环（用于插值机器人升降高度等标量）
    this.headers = new Float32Array(R * SNAP.HEADER);
    this.headerTimes = new Float64Array(R);
    this.headerCount = 0;
    this.latest = new Float32Array(SNAP.HEADER);        // 最新头部
    this.snapIndex = 0;
    this.lastSimTime = 0;
    this.prevSimTime = 0;
    this.interval = 1 / 120;                            // 快照间隔（模拟时间）估计
    this.renderTime = 0;
    this.started = false;
    this.paused = false;
    this.timeScale = 1;
    this.lastCount = 0;                                 // 最近一次快照的刚体数（性能面板显示）
    this.maxCountWindow = 0;
    this.input = null;                                  // 由 main.js 注入：Input.state
    this.input2 = null;                                 // 双人模式 P2 的 Input.state（单人模式为 null）
    this.inputSeq = 0;
    this.onEvent = null;                                // Worker 事件回调
    this.onSnapshot = null;                             // 每次收到快照的回调（id 列表通过 forEachUpdated 访问）
    this._transfer = [null];                            // 预分配的 transfer 列表
    this._lastSnap = null;
    // Worker 用 Blob URL 创建：file:// 下不能 new Worker('文件路径')（被浏览器拦掉）。
    // VEX.bundleSource 把 worker 用到的模块（rapier、robot、field…）的工厂函数源码拼成一个独立脚本
    // （见 js/vex.js）；服务器 / 双击打开走的是同一条路，行为一致。
    if (this.remote) {
      this.worker = null;
    } else {
      const workerUrl = URL.createObjectURL(new Blob([VEX.bundleSource('js/physicsWorker.js')], { type: 'text/javascript' }));
      this.worker = new Worker(workerUrl);
      this.worker.onmessage = (e) => this._onMessage(e);
      this.worker.onerror = (e) => { console.error('[physicsWorker]', e.message || e); if (this.onEvent) this.onEvent({ type: 'error', message: e.message || String(e) }); };
    }
    this._ready = null;
  }

  /** 初始化 Worker：发送全部配置。返回 Promise（Worker 建好世界后 resolve，带刚体表）。 */
  init(config) {
    // 客机不跑物理：先给一个空世界，等房主的 'start' 通过 applyRemoteReady 送进来。
    if (this.remote) return Promise.resolve({ bodyTable: [], phase: -1, remote: true });
    return new Promise((resolve, reject) => {
      this._ready = { resolve, reject };
      this.worker.postMessage({ type: 'init', config });
    });
  }

  /**
   * 重建物理世界（开局设置变更、重新开始比赛、无限训练重置场地）。
   * 旧世界还在路上的快照照常消费；收到新的 'ready' 时清掉全部插值状态（新世界的刚体 id、模拟时间都从 0 开始）。
   */
  reset(config) {
    if (this.remote) {
      // 客机：「重新开始」由房主重建世界，新的 'start' 到达时统一应用
      if (this.remoteSend) this.remoteSend({ type: 'restart' });
      return Promise.resolve({ bodyTable: [], phase: -1, remote: true });
    }
    return new Promise((resolve, reject) => {
      this._ready = { resolve, reject };
      this._resetting = true;
      this.worker.postMessage({ type: 'reset', config });
    });
  }

  _clearState() {
    this.count.fill(0);
    this.fresh.fill(0);
    this.updatedAt.fill(0);
    this.headerCount = 0;
    this.latest.fill(0);
    this.started = false;
    this.lastSimTime = 0; this.prevSimTime = 0; this.renderTime = 0;
  }

  /** 发控制消息（低频：暂停、慢动作、重置、设置等）。 */
  send(msg) {
    // 客机：控制消息转给房主（房主只放行白名单里的，见 netplay.js）
    if (this.remote) { if (this.remoteSend) this.remoteSend(msg); return; }
    this.worker.postMessage(msg);
  }

  setPaused(p) { this.paused = p; this.send({ type: 'pause', value: p }); }
  setTimeScale(s) { this.timeScale = s; this.send({ type: 'timeScale', value: s }); }

  _onMessage(e) {
    const d = e.data;
    if (d instanceof Float32Array) { this._consume(d); return; }
    if (d.type === 'ready') {
      if (this._resetting) { this._clearState(); this._resetting = false; }
      if (this._ready) this._ready.resolve(d);
      this._ready = null;
      return;
    }
    if (d.type === 'fatal') { console.error('[physicsWorker]', d.message); if (this._ready) this._ready.reject(new Error(d.message)); return; }
    if (d.type === 'score') this.lastScore = d;        // 初始化期间（回调还没挂上）发来的计分也保留下来
    if (this._waiters && this._waiters.has(d.type)) { const w = this._waiters.get(d.type); this._waiters.delete(d.type); w(d); }
    if (this.onEvent) this.onEvent(d);
  }

  /** 调试 / 验收：发一个请求，等 Worker 回复指定类型的消息 */
  request(msg, replyType) {
    return new Promise((resolve) => {
      (this._waiters || (this._waiters = new Map())).set(replyType, resolve);
      this.send(msg);
    });
  }

  // ---------- 联机客机（remote）----------
  /** 房主发来的位姿快照（紧凑格式：头部 + n 个刚体，没有输入区） */
  consumeRemote(f) {
    this._noteArrival(f[SNAP.SIM_HI] + f[SNAP.SIM_LO]);
    this._consume(f);
  }
  /**
   * 网络抖动缓冲（客机）：记下每个包「到达的本地时间 − 包里的模拟时间」。
   * 最近 1 秒里最小的那个值 ≈ 一路顺畅时的传输时间（base），比它大的部分就是抖动。
   * 渲染时刻 = 现在 − base − 缓冲；缓冲 = 最近 1 秒 95% 的包都赶得上的晚到量（Wi-Fi 好时只有几毫秒，抖得厉害时自动加大，最多 100ms），
   * 所以包一阵快一阵慢地到，画面也是匀速的，不会走走停停。
   */
  _noteArrival(simTime) {
    const a = this._arr || (this._arr = { ring: new Float64Array(120), tmp: new Float64Array(120), n: 0, i: 0, base: 0, jit: 0.004, ok: false });
    const off = performance.now() / 1000 - simTime;
    // 暂停 / 慢动作 / 房主卡了很久：时间关系断了，重新统计
    if (a.ok && (off - a.base > 0.4 || off < a.base - 0.4)) { a.n = 0; a.i = 0; a.ok = false; }
    a.ring[a.i] = off; a.i = (a.i + 1) % a.ring.length; if (a.n < a.ring.length) a.n++;
    let m = Infinity;
    for (let k = 0; k < a.n; k++) if (a.ring[k] < m) m = a.ring[k];
    // 基准只许慢慢往上走（窗口里最小的那个包过期时不跳），往下立刻跟
    a.base = !a.ok || m < a.base ? m : a.base + Math.min(m - a.base, 0.0005);
    // 缓冲 = 最近 1 秒里 95% 的包都能赶上的晚到量（Wi-Fi 一阵一阵的「攒包」也能盖住）；变大立刻跟、变小慢慢降
    for (let k = 0; k < a.n; k++) a.tmp[k] = a.ring[k] - a.base;
    const sorted = a.tmp.subarray(0, a.n).sort();
    const p95 = sorted[Math.min(a.n - 1, Math.floor(a.n * 0.95))];
    a.jit = p95 > a.jit ? p95 : a.jit + (p95 - a.jit) * 0.01;
    if (a.n >= 8) a.ok = true;
  }
  /** 客机当前的抖动缓冲（秒），给联机状态条显示 */
  get remoteBuffer() { return this._arr && this._arr.ok ? this._remoteDelay() : 0; }
  _remoteDelay() { return Math.min(0.1, Math.max(0.004, this._arr.jit + 0.003)) + (this.extraDelay || 0); }
  /** 房主开始 / 重开比赛：换成新的物理世界，清掉旧插值（刚体 id、模拟时间都从 0 开始） */
  applyRemoteReady(ready) {
    this._clearState();
    if (this._arr) { this._arr.n = 0; this._arr.i = 0; this._arr.ok = false; }
    this.lastScore = null;
    this.started = false;
    return ready;
  }
  /** 房主 Worker 发来的事件（计分、阶段、生成 / 消失……），和本地 Worker 事件走同一条处理链 */
  dispatchRemoteEvent(msg) {
    if (msg.type === 'score') this.lastScore = msg;
    if (this.onEvent) this.onEvent(msg);
  }

  // 读快照 → 写入插值环 → 写输入 → 立即把数组转回 Worker（双缓冲复用）
  _consume(f) {
    const simTime = f[SNAP.SIM_HI] + f[SNAP.SIM_LO];
    const n = f[SNAP.COUNT] | 0;
    const tPrev = this.lastSimTime;
    this.snapIndex++;
    if (this.started) {
      const dtSnap = simTime - tPrev;
      if (dtSnap > 0) this.interval += (dtSnap - this.interval) * 0.1;
    }
    this.prevSimTime = tPrev;
    this.lastSimTime = simTime;
    this.lastCount = n;
    if (n > this.maxCountWindow) this.maxCountWindow = n;
    this.timeScale = f[SNAP.TIMESCALE];
    this.paused = f[SNAP.PAUSED] > 0.5;

    // 头部环
    this._pushHeader(f, simTime);

    // 刚体
    let o = SNAP.HEADER;
    for (let i = 0; i < n; i++, o += SNAP.STRIDE) {
      const id = f[o] | 0;
      this._pushSample(id, simTime, tPrev, f, o + 1);
      this.updatedAt[id] = this.snapIndex;
      this.fresh[id] = 1;
    }
    if (!this.started) { this.started = true; this.renderTime = simTime; }
    if (this.onSnapshot) this.onSnapshot(f, n);
    if (this.remote) return;                  // 客机：快照是房主发来的，没有 Worker 要还，也不写输入

    // 写输入（来自 Input.state）
    const inp = this.input;
    if (inp) {
      const b = this.inputOffset;
      f[b + INPUT_FIELDS.SEQ] = ++this.inputSeq;
      f[b + INPUT_FIELDS.LEFT] = inp.left;
      f[b + INPUT_FIELDS.RIGHT] = inp.right;
      f[b + INPUT_FIELDS.LIFT] = inp.lift;
      f[b + INPUT_FIELDS.CLAW_TOGGLE] = inp.clawToggleCount;
      f[b + INPUT_FIELDS.LOAD_SEQ] = inp.loadModeSeq;
      f[b + INPUT_FIELDS.LOAD_MODE] = inp.loadMode;
      f[b + INPUT_FIELDS.UPRIGHT] = inp.uprightCount;
      f[b + INPUT_FIELDS.CONTINUE] = inp.continueCount;
      f[b + INPUT_FIELDS.UPRIGHT_ELS] = inp.uprightElsCount;
      f[b + INPUT_FIELDS.CLAW_OPEN] = inp.clawOpenCount || 0;
      f[b + INPUT_FIELDS.CLAW_CLOSE] = inp.clawCloseCount || 0;
      f[b + INPUT_FIELDS.CLAW_SOFT] = inp.clawSoftCount || 0;
      f[b + INPUT_FIELDS.ARM_L] = inp.armL || 0;
      f[b + INPUT_FIELDS.ARM_R] = inp.armR || 0;
      f[b + INPUT_FIELDS.DRIVE_MODE] = driveModeField(inp.driveMode);
      const i2 = this.input2;
      if (i2) {
        const c = b + INPUT2;
        f[c + INPUT_FIELDS.LEFT] = i2.left;
        f[c + INPUT_FIELDS.RIGHT] = i2.right;
        f[c + INPUT_FIELDS.LIFT] = i2.lift;
        f[c + INPUT_FIELDS.CLAW_TOGGLE] = i2.clawToggleCount;
        f[c + INPUT_FIELDS.CLAW_OPEN] = i2.clawOpenCount || 0;
        f[c + INPUT_FIELDS.CLAW_CLOSE] = i2.clawCloseCount || 0;
        f[c + INPUT_FIELDS.CLAW_SOFT] = i2.clawSoftCount || 0;
        f[c + INPUT_FIELDS.ARM_L] = i2.armL || 0;
        f[c + INPUT_FIELDS.ARM_R] = i2.armR || 0;
        f[c + INPUT_FIELDS.DRIVE_MODE] = driveModeField(i2.driveMode);
        f[c + INPUT_FIELDS.LOAD_SEQ] = i2.loadModeSeq;
        f[c + INPUT_FIELDS.LOAD_MODE] = i2.loadMode;
        f[c + INPUT_FIELDS.UPRIGHT] = i2.uprightCount;
        f[c + INPUT_FIELDS.CONTINUE] = i2.continueCount;
        f[c + INPUT_FIELDS.UPRIGHT_ELS] = i2.uprightElsCount;
      }
    }
    this._transfer[0] = f.buffer;
    this.worker.postMessage(f, this._transfer);
  }

  _pushHeader(f, t) {
    // 环左移一格，最新的放在最后
    const R = this.ringN;
    this.headers.copyWithin(0, SNAP.HEADER, R * SNAP.HEADER);
    this.headerTimes.copyWithin(0, 1, R);
    const base = (R - 1) * SNAP.HEADER;
    for (let i = 0; i < SNAP.HEADER; i++) { this.headers[base + i] = f[i]; this.latest[i] = f[i]; }
    this.headerTimes[R - 1] = t;
    if (this.headerCount < R) this.headerCount++;
    if (this.onHeader) this.onHeader(this.latest);   // 每个快照一次（轨迹小地图记点：不受渲染帧率 / 按需重画影响）
  }

  _pushSample(id, t, tPrev, f, o) {
    const R = this.ringN;
    const ti = id * R, pi = ti * 7;
    const T = this.times, P = this.poses;
    const c = this.count[id];
    if (c === 0) {
      // 第一次：所有采样都填成当前值
      for (let k = 0; k < R; k++) { T[ti + k] = t; for (let j = 0; j < 7; j++) P[pi + k * 7 + j] = f[o + j]; }
      this.count[id] = R;
      return;
    }
    const lastT = T[ti + R - 1];
    if (lastT < tPrev) {
      // 该刚体上一个快照没变化：它在 tPrev 时刻仍是旧位姿 → 左移两格，补一个 (tPrev, 旧位姿) 采样
      T.copyWithin(ti, ti + 2, ti + R);
      P.copyWithin(pi, pi + 14, pi + R * 7);
      T[ti + R - 2] = tPrev;
      for (let j = 0; j < 7; j++) P[pi + (R - 2) * 7 + j] = P[pi + (R - 3) * 7 + j];
    } else {
      // 正常左移一格
      T.copyWithin(ti, ti + 1, ti + R);
      P.copyWithin(pi, pi + 7, pi + R * 7);
    }
    T[ti + R - 1] = t;
    // 四元数取与上一采样同半球，避免插值走远路
    const q0 = pi + (R - 2) * 7 + 3, pn = pi + (R - 1) * 7;
    const dot = P[q0] * f[o + 3] + P[q0 + 1] * f[o + 4] + P[q0 + 2] * f[o + 5] + P[q0 + 3] * f[o + 6];
    const s = dot < 0 ? -1 : 1;
    P[pn] = f[o]; P[pn + 1] = f[o + 1]; P[pn + 2] = f[o + 2];
    P[pn + 3] = f[o + 3] * s; P[pn + 4] = f[o + 4] * s; P[pn + 5] = f[o + 5] * s; P[pn + 6] = f[o + 6] * s;
  }

  /** 每帧调用：推进渲染时钟（模拟时间），略滞后于最新快照以便插值。 */
  update(frameDt) {
    if (!this.started) return;
    if (!this.paused) this.renderTime += frameDt * this.timeScale;
    // 联机客机：按到达时间做抖动缓冲（见 _noteArrival），正常速度、没暂停时用它
    const a = this._arr;
    if (this.remote && a && a.ok && !this.paused && this.timeScale === 1) {
      const target = performance.now() / 1000 - a.base - this._remoteDelay();
      const e = target - this.renderTime;
      if (e > 0.15 || e < -0.15) this.renderTime = target;
      else this.renderTime += e * Math.min(1, frameDt * 6);
      if (this.renderTime > this.lastSimTime) this.renderTime = this.lastSimTime;
      return;
    }
    // 房主 / 单人：1.25 个快照间隔（本地手感不变）；客机还没统计好抖动时用 0.6–1 个间隔
    const lag = this.remote ? (this.interval >= 0.012 ? 0.6 : 1.0) : 1.25;
    const target = this.lastSimTime - this.interval * lag;
    const err = target - this.renderTime;
    if (err > 0.25 || err < -0.25) this.renderTime = target;
    else this.renderTime += err * Math.min(1, frameDt * (this.remote ? 20 : 8));
    if (this.renderTime > this.lastSimTime) this.renderTime = this.lastSimTime;
  }

  /** 取该刚体最新一个采样（不插值、不按渲染时钟）：联机客机本地预测的基准姿态用。 */
  latestPose(id, pos, quat) {
    if (this.count[id] === 0) return false;
    const R = this.ringN, o = (id * R + (R - 1)) * 7, P = this.poses;
    pos.x = P[o]; pos.y = P[o + 1]; pos.z = P[o + 2];
    quat.set(P[o + 3], P[o + 4], P[o + 5], P[o + 6]);
    return true;
  }

  /** 取刚体插值后的位姿，写入 pos（有 x/y/z）和 quat（有 set(x,y,z,w)）。返回是否有数据。 */
  getPose(id, pos, quat) {
    if (this.count[id] === 0) return false;
    const R = this.ringN;
    const ti = id * R, pi = ti * 7;
    const T = this.times, P = this.poses;
    const t = this.renderTime;
    let a, b, u;
    if (t >= T[ti + R - 1]) { a = b = R - 1; u = 0; }
    else if (t < T[ti]) { a = b = 0; u = 0; }
    else {
      let k = R - 2;
      while (k > 0 && t < T[ti + k]) k--;
      a = k; b = k + 1; u = (t - T[ti + k]) / Math.max(1e-9, T[ti + k + 1] - T[ti + k]);
    }
    const oa = pi + a * 7, ob = pi + b * 7;
    pos.x = P[oa] + (P[ob] - P[oa]) * u;
    pos.y = P[oa + 1] + (P[ob + 1] - P[oa + 1]) * u;
    pos.z = P[oa + 2] + (P[ob + 2] - P[oa + 2]) * u;
    // nlerp 四元数（相邻采样很近，nlerp 足够且不分配）
    let qx = P[oa + 3] + (P[ob + 3] - P[oa + 3]) * u;
    let qy = P[oa + 4] + (P[ob + 4] - P[oa + 4]) * u;
    let qz = P[oa + 5] + (P[ob + 5] - P[oa + 5]) * u;
    let qw = P[oa + 6] + (P[ob + 6] - P[oa + 6]) * u;
    const l = 1 / Math.hypot(qx, qy, qz, qw);
    quat.set(qx * l, qy * l, qz * l, qw * l);
    return true;
  }

  /** 取头部标量在渲染时刻的插值（例如机器人升降高度）。 */
  headerAt(index) {
    const n = this.headerCount;
    if (n === 0) return 0;
    const R = this.ringN, t = this.renderTime;
    const H = this.headers, T = this.headerTimes, S = SNAP.HEADER;
    const last = R - 1, first = R - n;
    if (n < 2 || t >= T[last]) return H[last * S + index];
    if (t < T[first]) return H[first * S + index];
    let k = last - 1;
    while (k > first && t < T[k]) k--;
    const u = (t - T[k]) / Math.max(1e-9, T[k + 1] - T[k]);
    return H[k * S + index] + (H[(k + 1) * S + index] - H[k * S + index]) * u;
  }

  /** 某刚体是否在最近一次快照中被更新（主线程只更新这些实例）。 */
  wasUpdated(id) { return this.updatedAt[id] === this.snapIndex; }

  /** 该刚体是否需要更新外观：收到过新采样（读一次后清除）或插值仍在进行 */
  needsUpdate(id) {
    if (this.fresh[id]) { this.fresh[id] = 0; return true; }
    return this.count[id] > 0 && this.renderTime < this.times[id * this.ringN + this.ringN - 1];
  }

  /** 刚体插值是否仍在进行（渲染时刻还没追上最后一个采样）。 */
  isInterpolating(id) { return this.count[id] > 0 && this.renderTime < this.times[id * this.ringN + this.ringN - 1]; }

  /** 清掉某个刚体的采样（刚体被移除或重建时调用）。 */
  forget(id) { this.count[id] = 0; }
}
return { SNAP, ROBOT_FIELDS, MATCH_FIELDS, MATCH_FLAG, INPUT_FIELDS, INPUT2, robotBlock, snapshotLength, PhysicsProxy };
});
