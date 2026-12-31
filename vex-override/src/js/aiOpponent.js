// AI 对手（1v1「AI 对战」模式）——在物理 Worker 里跑，和人开的车用同一套物理、同一套指令接口
// ---------------------------------------------------------------
// 结构（按队伍给的设计要求实现）：
//   DifficultyManager  难度与动态难度（DDA）：决策频率、感知噪声、打断 / 重规划反应、对手轨迹预测、效用权重
//   DR4BPhysicsModel   DR4B 抬升 → 重心升高 → 底盘加速度上限 a_limit(y)；以及「1 Pin + 1 Cup」的持有上限
//   UtilityAI          U(Action) = w1·P_score − w2·T_cost − w3·Risk_defense
//   BehaviorTree       六个行为节点：SearchTarget / FetchAndIntake / ScoreGoal / ToggleFringe /
//                      MidfieldPark / EvasionAndUnjam，外加目标抢夺打断、路径受阻重规划、Endgame 切换
//   HybridAStar(轻量)  13×13 栅格 + 八邻域 A*，把 Goal、对手、Loader 当障碍，算出绕行航点
//
// 动作怎么变成车的动作：AI 只负责**决策**，动作本身交给 js/autonRunner.js（自动程序执行器）——
// 生成一小段指令（moveTo / turnToPoint / drive / turn / liftMM / claw），执行器按里程 + 陀螺仪闭环开，
// 和手动驾驶、和玩家自己写的自动程序走的是同一条路：打滑、被挡、撞到东西的表现完全一致。
// 把执行器的 origin 设成单位（0,0,0°）后，moveTo / turnTo 的坐标就是场地 GPS 坐标（mm / °）。
//
// 感知噪声、决策周期都按难度来（见 LEVELS），所以「简单」看起来会犹豫、会抓偏，「困难」几乎不失误。

// 依赖：js/autonRunner.js、js/field.js
VEX.define("js/aiOpponent.js", ["js/autonRunner.js", "js/field.js"], function () {
'use strict';
const { AutonRunner } = VEX.req("js/autonRunner.js");
const { toggleInwardNormal } = VEX.req("js/field.js");

const DEG = Math.PI / 180;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap180 = (d) => ((d + 180) % 360 + 360) % 360 - 180;
/** GPS 航向（0 = +y，顺时针为正）：从 (dx, dy) 方向算 */
const headingOf = (dx, dy) => Math.atan2(dx, dy) / DEG;
const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

// ================= 难度 =================
// tickMs  决策周期（ms）              noise  位置感知噪声（mm，高斯 σ，按「±3σ 之内」给的量取 σ = 值/3）
// react   发现情况变化到真正改计划的反应延迟（s；Infinity = 不打断，一条路走到黑）
// predict 对手轨迹预测：none 不预测 / dist 只看距离 / vector 按对手速度做矢量拦截
// speed   底盘速度上限（占满速的比例）  w  效用权重 [得分, 用时, 风险]
const LEVELS = {
  easy:    { tickMs: 200, noise: 150, react: Infinity, predict: 'none',   speed: 0.55, w: [1, 0.35, 0.15], toggleBias: 0.6, loadSmart: false },
  medium:  { tickMs: 100, noise: 50,  react: 0.3,      predict: 'dist',   speed: 0.75, w: [1, 0.6, 0.6],   toggleBias: 1.0, loadSmart: true },
  hard:    { tickMs: 20,  noise: 0,   react: 0.05,     predict: 'vector', speed: 1.0,  w: [1, 0.8, 1.0],   toggleBias: 1.2, loadSmart: true },
  dynamic: { tickMs: 20,  noise: 0,   react: 0.05,     predict: 'vector', speed: 1.0,  w: [1, 0.8, 1.0],   toggleBias: 1.2, loadSmart: true },
};
const LEVEL_KEYS = ['easy', 'medium', 'hard', 'dynamic'];

/**
 * 难度管理 + 动态难度（DDA）。
 * lead = 本方分 − 对手分：
 *   领先很多（> +15）：放慢（150ms）、加噪声（±10cm）、多去巡场 / 骚扰，给人留追分空间；
 *   胶着（−10…+15）：保持「困难」配置；
 *   落后很多（< −15）：进入「翻盘模式」——10ms 决策、零噪声、翻 Toggle 的效用权重拉满（最快翻分）。
 */
class DifficultyManager {
  constructor(level) {
    this.level = LEVEL_KEYS.includes(level) ? level : 'medium';
    this.p = { ...LEVELS[this.level] };
    this.mode = this.level;            // dynamic 时是当前落到的档：'ease' | 'hard' | 'rage'
    this.lead = 0;
    this._t = 0;
    this._spare = null;                // Box–Muller 的另一半
  }

  /** 每个决策周期调用一次；lead = 本方分 − 对手分 */
  update(dt, lead) {
    this._t += dt;
    this.lead = lead;
    if (this.level !== 'dynamic') return this.p;
    if (lead > 15) {
      // 赢太多：慢下来、看不太准、少抢分（roaming / 防守为主）
      this.mode = 'ease';
      Object.assign(this.p, { tickMs: 150, noise: 100, react: 0.4, predict: 'dist', speed: 0.7, w: [0.7, 0.9, 0.5], toggleBias: 0.5, loadSmart: true, roam: true });
    } else if (lead < -15) {
      // 输太多：翻盘模式 —— 决策最快、零噪声、Toggle 权重拉满（翻一面就可能改变一整个象限的黄 Pin 归属）
      this.mode = 'rage';
      Object.assign(this.p, { tickMs: 10, noise: 0, react: 0.02, predict: 'vector', speed: 1, w: [1.6, 0.5, 0.8], toggleBias: 2.2, loadSmart: true, roam: false });
    } else {
      this.mode = 'hard';
      Object.assign(this.p, LEVELS.hard, { roam: false });
    }
    return this.p;
  }

  /** 高斯噪声（Box–Muller），σ = noise/3（≈ 99% 落在 ±noise 内） */
  gauss() {
    if (this._spare !== null) { const v = this._spare; this._spare = null; return v; }
    let u = 0, v = 0, s = 0;
    do { u = Math.random() * 2 - 1; v = Math.random() * 2 - 1; s = u * u + v * v; } while (s === 0 || s >= 1);
    const f = Math.sqrt(-2 * Math.log(s) / s);
    this._spare = v * f;
    return u * f;
  }

  /** 给一个位置加感知噪声（mm） */
  noisy(p) {
    const n = this.p.noise;
    if (!n) return p;
    const s = n / 3;
    return { x: p.x + this.gauss() * s, y: p.y + this.gauss() * s };
  }

  get interruptible() { return Number.isFinite(this.p.react); }
}

// ================= DR4B 物理模型 =================
/**
 * DR4B 抬得越高重心越高，底盘一加速就越容易前后点头 / 翻车，所以加速度上限随爪高线性下降：
 *   a_limit(y) = a_max · (1 − λ · (y − y_min) / (y_max − y_min))
 * 这里不直接改物理（物理在 robot.js 里），而是**按这个上限压住 AI 的油门**：
 * 指令上限 = a_limit(y) / a_max，爪子举到最高时只给约 (1−λ) 的油门。
 * 同时管「一次最多 1 Pin + 1 Cup」的持有上限（满了就不再去抓）。
 */
class DR4BPhysicsModel {
  constructor(robotCfg, lambda = 0.55) {
    const L = robotCfg.lift, D = robotCfg.drive;
    this.yMin = L.clawMin;
    this.yMax = L.clawMax;
    this.aMax = Math.min(D.accelLimit || 4.5, D.decelLimit || 4.5);
    this.lambda = lambda;
  }
  /** 爪高 y（mm）时允许的底盘加速度（m/s²） */
  accelLimit(y) {
    const u = clamp((y - this.yMin) / (this.yMax - this.yMin), 0, 1);
    return this.aMax * (1 - this.lambda * u);
  }
  /** 油门折扣 0..1 */
  throttle(y) { return this.accelLimit(y) / this.aMax; }
  /** 还能不能再抓（1 Pin + 1 Cup 上限） */
  canIntake(held, kind) { return kind === 'cup' ? held.cup < 1 : held.pin < 1; }
  /** 往某个 Goal 里放东西时爪子要抬到多高（mm）：Goal 顶 + Pin 下半长度 + 余量 */
  releaseHeight(goalTopMm) { return clamp(goalTopMm + 200, this.yMin + 60, this.yMax - 60); }
}

// ================= 轻量 Hybrid A*（栅格 + 八邻域） =================
// 场地 3566mm × 3566mm 切成 CELL 一格；Goal、对手、Loader 作为障碍（按半径膨胀）。
// 找不到路（或直线本来就通）时直接走直线，不浪费时间。
const CELL = 280;                        // 栅格边长（mm）
class GridPlanner {
  constructor(field) {
    this.half = field.inner;
    this.n = Math.ceil((this.half * 2) / CELL);
    this.cost = new Float32Array(this.n * this.n);
    this.open = [];
  }
  _ix(x) { return clamp(Math.floor((x + this.half) / CELL), 0, this.n - 1); }
  _cx(i) { return -this.half + (i + 0.5) * CELL; }
  /** 障碍：[{x, y, r}]（mm） */
  build(obstacles) {
    this.cost.fill(0);
    for (const o of obstacles) {
      const r = o.r;
      const i0 = this._ix(o.x - r), i1 = this._ix(o.x + r), j0 = this._ix(o.y - r), j1 = this._ix(o.y + r);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        if (dist(this._cx(i), this._cx(j), o.x, o.y) <= r) this.cost[j * this.n + i] = 1;
      }
    }
  }
  /** 从 (sx,sy) 到 (gx,gy) 的航点（不含起点，最后一个就是终点）；没有障碍挡路时返回 [终点] */
  path(sx, sy, gx, gy) {
    const end = [{ x: gx, y: gy }];
    if (this.clear(sx, sy, gx, gy)) return end;
    const n = this.n, N = n * n;
    const si = this._ix(sx), sj = this._ix(sy), gi = this._ix(gx), gj = this._ix(gy);
    const start = sj * n + si, goal = gj * n + gi;
    const g = new Float32Array(N).fill(Infinity), f = new Float32Array(N).fill(Infinity);
    const from = new Int32Array(N).fill(-1);
    const seen = new Uint8Array(N);
    const h = (k) => dist(this._cx(k % n), this._cx((k / n) | 0), gx, gy);
    g[start] = 0; f[start] = h(start);
    const open = [start];
    let guard = 0;
    while (open.length && guard++ < 4000) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (f[open[i]] < f[open[bi]]) bi = i;
      const cur = open.splice(bi, 1)[0];
      if (cur === goal) break;
      seen[cur] = 1;
      const ci = cur % n, cj = (cur / n) | 0;
      for (let d = 0; d < 8; d++) {
        const di = [1, -1, 0, 0, 1, 1, -1, -1][d], dj = [0, 0, 1, -1, 1, -1, 1, -1][d];
        const ni = ci + di, nj = cj + dj;
        if (ni < 0 || nj < 0 || ni >= n || nj >= n) continue;
        const k = nj * n + ni;
        if (seen[k] || this.cost[k] > 0.5) continue;
        const step = (di && dj ? 1.414 : 1) * CELL;
        const ng = g[cur] + step;
        if (ng >= g[k]) continue;
        g[k] = ng; f[k] = ng + h(k); from[k] = cur;
        if (!open.includes(k)) open.push(k);
      }
    }
    if (from[goal] < 0 && goal !== start) return end;       // 没找到：直接走直线，靠碰撞和解卡处理
    const pts = [];
    for (let k = goal; k >= 0 && k !== start; k = from[k]) pts.push({ x: this._cx(k % n), y: this._cx((k / n) | 0) });
    pts.reverse();
    // 抽稀：能直达的中间点删掉（少转几次弯）
    const out = [];
    let cx = sx, cy = sy;
    for (let i = 0; i < pts.length; i++) {
      const nextOk = i + 1 < pts.length && this.clear(cx, cy, pts[i + 1].x, pts[i + 1].y);
      if (!nextOk) { out.push(pts[i]); cx = pts[i].x; cy = pts[i].y; }
    }
    out.push({ x: gx, y: gy });
    return out.slice(-4);                                    // 最多 4 个航点，别绕太碎
  }
  /** 两点之间的直线有没有被障碍挡住 */
  clear(ax, ay, bx, by) {
    const d = dist(ax, ay, bx, by);
    const steps = Math.max(1, Math.ceil(d / (CELL * 0.6)));
    for (let i = 1; i <= steps; i++) {
      const u = i / steps, x = ax + (bx - ax) * u, y = ay + (by - ay) * u;
      if (this.cost[this._ix(y) * this.n + this._ix(x)] > 0.5) return false;
    }
    return true;
  }
}

// ================= 行为节点 → 指令 =================
const STANDOFF = 300;        // 站位点离目标多远（mm）：车半长 203 + 钩爪前伸 90
const GRAB_HEIGHT = 140;     // 抓地上 / Loader 里的元素时的爪高（mm）：爪子最低 135，抓 Pin / Cup 的上半段
const CARRY_HEIGHT = 200;    // 拿着东西走路时的爪高（mm）
const FLIP_HEIGHT = 135;     // 翻 Toggle 时的爪高（mm）：爪子放到最低、车尾贴墙、两个转臂一起转（tests/toggle.test.js：135–180mm 都行）
// Toggle 往一个方向翻的顺序是 黄 → 蓝 → 红。车尾贴墙时转臂正转（+）往这个方向翻一面、反转（−）往回翻一面
const TOGGLE_ORDER = ['yellow', 'blue', 'red'];

/** 一串航点 → moveTo 指令 */
function moveSteps(pts, speed) {
  return pts.map((p) => ({ op: 'moveTo', x: p.x, y: p.y, speed, line: 0 }));
}

/**
 * AI 对手。
 * opts：{ field, robotCfg, alliance, level, spec（runnerSpec）, scan()（取场上态势）, onState（调试信息回调）}
 */
class AiOpponent {
  constructor(opts) {
    this.field = opts.field;
    this.alliance = opts.alliance;
    this.opp = this.alliance === 'red' ? 'blue' : 'red';
    this.spec = opts.spec;
    this.diff = new DifficultyManager(opts.level);
    this.phys = new DR4BPhysicsModel(opts.robotCfg);
    this.grid = new GridPlanner(opts.field);
    this.scan = opts.scan;                    // () → world（Worker 提供，只在决策周期调用）
    this.onState = opts.onState || null;
    this.onLoadMode = opts.onLoadMode || null; // 装填状态变了：通知 Worker 换 Loader 里那一组
    this.t = 0;
    this.tickT = 1e9;                         // 距离上次决策多久（先给个大数：一上来就决策）
    this.runner = null;
    this.plan = null;
    this.pending = null;                      // 想切但还在反应延迟里的计划
    this.pendingT = 0;
    this.stuckT = 0;
    this.stuckLimit = 1.5;
    this.moveRate = 0;        // 车实际挪动的速度（mm/s，低通）：判断「卡住了」用它，不看轮速（会打滑）
    this._lastCmd = 0;
    this._px = null; this._py = null;
    this.blockT = 0;
    this.node = 'idle';
    this.loadMode = 0;
    this.loadT = 1e9;
    this.world = null;
    this.lastPlanT = 0;
    this.toggleFail = new Map();      // Toggle id → 上一次「顶完还是没翻成」的时间（先去干别的）
    // 和对手车顶在一起时用（修「两辆车卡在一起谁都动不了」）：
    this.avoid = new Map();           // 计划 id → 到这个时间（s）之前不再选它（被对手车挡住 / 对手正守在那儿）
    this.contactT = 0;                // 和对手车贴在一起、自己又没怎么动的累计时间（s）
  }

  /** 手动阶段开始（或 AI 接管的那一刻）：记下当前位姿 */
  begin(sense) {
    this.runner = null;
    this.plan = null;
    this.t = 0;
    this.tickT = 1e9;
  }

  // ---------- 主循环 ----------
  /**
   * 每个物理步调用。
   * sense：和自动程序执行器一样的传感器（x / y GPS mm、h、w、vL、vR、theta、liftW、liftBlocked、claw）
   * out：写入 { left, right, lift, claw }
   */
  step(dt, sense, out) {
    this.t += dt;
    this.tickT += dt;
    this._sense = sense;
    out.left = 0; out.right = 0; out.lift = 0; out.claw = -1;

    // ---- 卡住检测（不受决策周期限制，随时生效）----
    // 看**车真的挪了多少**（mm/s），不看轮速 —— 顶着 Goal / 压着散落的元素时轮子还在转（打滑），
    // 用轮速判断会一直以为自己在走。
    if (this._px != null) {
      const rate = Math.hypot(sense.x - this._px, sense.y - this._py) / dt;
      this.moveRate += (rate - this.moveRate) * Math.min(1, dt * 5);
    }
    this._px = sense.x; this._py = sense.y;
    const node = this.plan ? this.plan.node : '';
    const driving = node && node !== 'MidfieldPark' && node !== 'EvasionAndUnjam';
    this.stuckT = driving && this._lastCmd > 0.2 && this.moveRate < 30 && Math.abs(sense.w) < 12 ? this.stuckT + dt : 0;
    // 翻 Toggle 本来就是「顶住墙不动」，给它更长的容忍时间
    this.stuckLimit = node === 'ToggleFringe' ? 2.8 : 1.5;

    // ---- 决策周期 ----
    const p = this.diff.p;
    if (this.tickT * 1000 >= p.tickMs) {
      const world = this.scan ? this.scan() : null;
      this.tickT = 0;
      if (world) {
        this.world = world;
        this.diff.update(p.tickMs / 1000, world.score.self - world.score.opp);
        this.think(world, sense);
      }
    }

    // ---- 执行 ----
    if (this.runner) {
      this.runner.step(dt, sense, out);
      if (this.runner.done) {
        // 翻 Toggle 的动作做完了但颜色没变：记一笔，先去干别的（下面 15 秒内不会再盯着它）
        if (this.plan && this.plan.node === 'ToggleFringe' && this.world) {
          const tg = this.world.toggles.find((x) => x.id === this.plan.toggleId);
          if (tg && tg.state !== this.alliance) this.toggleFail.set(this.plan.toggleId, this.t);
        }
        this.runner = null; this.plan = null; this.node = 'idle';
      }
    }
    // DR4B 重心：爪子举得越高，油门上限越低（a_limit(y)）
    const k = this.phys.throttle(sense.clawH == null ? GRAB_HEIGHT : sense.clawH);
    out.left *= k; out.right *= k;
    this._lastCmd = Math.max(Math.abs(out.left), Math.abs(out.right));
    return out;
  }

  /** 一次决策：行为树 → 候选动作 → 效用最高的那个（带打断 / 反应延迟） */
  think(world, sense) {
    // 0) 和对手车顶在一起（车身贴着、自己基本没在动）超过 1.6 秒：别硬顶——人开的车顶不过去也躲不开，
    //    两辆车就一直卡在那儿。把这个目标先放 8 秒，朝远离对手的方向脱开。
    //    （在 Midfield 里停车守位置不算：被推也该原地顶住）
    const o = world.oppRobot;
    const oppD = o ? dist(o.x, o.y, world.self.x, world.self.y) : 1e9;
    const holding = this.plan && this.plan.id === 'park:hold';
    const evading = this.plan && this.plan.node === 'EvasionAndUnjam';
    this.contactT = oppD < 520 && this.moveRate < 80 && !holding && !evading ? this.contactT + this.diff.p.tickMs / 1000 : 0;
    if (this.contactT > 1.6) {
      this.avoidPlan(8);
      this.commit(this.evasionAndUnjam(world, sense), true);
      this.contactT = 0; this.stuckT = 0;
      this.moveRate = 999;
      return;
    }
    // 1) 解卡优先（EvasionAndUnjam）
    if (this.stuckT > this.stuckLimit) {
      // 卡在哪儿就把哪儿记成「这条路走不通」：翻 Toggle 卡住时先去干别的
      if (this.plan && this.plan.node === 'ToggleFringe') this.toggleFail.set(this.plan.toggleId, this.t);
      this.avoidPlan(oppD < 800 ? 8 : 4);          // 对手就在旁边：多半是被它挡住了，躲久一点
      this.commit(this.evasionAndUnjam(world, sense), true);
      this.stuckT = 0;
      this.moveRate = 999;
      return;
    }

    // 2) 装填状态：按难度 / 局势动态调整本方 Loader 里补什么样的 Pin + Cup
    this.updateLoadMode(world);

    // 3) 当前计划还成立吗（目标被抢了 / 已经放好了 / 路被堵了）
    const invalid = this.planInvalid(world, sense);
    if (this.plan && !invalid && !this.diff.interruptible) return;      // 简单难度：一条路走到黑

    // 4) 候选动作（六个行为节点）
    const cands = [];
    const push = (a) => { if (a) cands.push(a); };
    if (world.endgame) push(this.midfieldPark(world, sense));
    if (world.self.heldPin || world.self.heldCup) {
      for (const a of this.scoreGoal(world, sense)) push(a);
    } else {
      for (const a of this.fetchAndIntake(world, sense)) push(a);
    }
    for (const a of this.toggleFringe(world, sense)) push(a);
    // 刚被对手挡住过的目标先不选（Midfield 停车除外：最后几秒那是唯一要做的事）
    for (let i = cands.length - 1; i >= 0; i--) {
      const a = cands[i];
      if (a.node !== 'MidfieldPark' && (this.avoid.get(a.id) || 0) > this.t) cands.splice(i, 1);
    }
    if (!cands.length) return;

    // 5) 效用排序
    const w = this.diff.p.w;
    for (const a of cands) a.U = w[0] * a.P - w[1] * a.T - w[2] * a.R;
    cands.sort((a, b) => b.U - a.U);
    const best = cands[0];
    // 调试：最好的几个候选（probe 里能看到 AI 为什么这么选）
    this.lastCands = cands.slice(0, 4).map((a) => ({ id: a.id, U: +a.U.toFixed(1), P: +a.P.toFixed(1), T: +a.T.toFixed(1), R: +a.R.toFixed(1) }));

    if (!this.plan || invalid) { this.commit(best, true); return; }
    if (best.id === this.plan.id) { this.pending = null; return; }
    // 换目标要明显更划算才换（避免来回抖动）；还要等够反应延迟
    if (best.U < this.plan.U + 1.5) { this.pending = null; return; }
    if (!this.pending || this.pending.id !== best.id) { this.pending = best; this.pendingT = this.t; return; }
    if (this.t - this.pendingT >= this.diff.p.react) this.commit(best, true);
  }

  /** 采纳一个计划：生成执行器（打断当前动作） */
  commit(plan, interrupt) {
    if (!plan) return;
    this.plan = plan;
    this.pending = null;
    this.node = plan.node;
    this.lastPlanT = this.t;
    const run = new AutonRunner(plan.steps, this.spec);
    run.begin(this._sense || { x: 0, y: 0, h: 0 });
    // 执行器的坐标系设成场地 GPS：moveTo / turnToPoint 的坐标直接是 GPS mm，turnTo 直接是 GPS 航向
    run.origin = { x: 0, y: 0, h: 0 };
    run.h0 = 0;
    this.runner = run;
    if (this.onState) this.onState({ node: this.node, target: plan.label || '', level: this.diff.level, mode: this.diff.mode, lead: this.diff.lead, loadMode: this.loadMode });
  }

  /** 当前计划是不是已经不成立了（目标被人抢走、目标没了、路被对手堵住） */
  planInvalid(world, sense) {
    const pl = this.plan;
    if (!pl) return true;
    if (pl.node === 'FetchAndIntake') {
      if (world.self.heldPin || world.self.heldCup) return true;             // 已经抓到了（或抓到别的）
      const el = world.byId.get(pl.targetId);
      if (!el || !el.free) return true;                                      // 被对手抓走 / 被放进 Goal 了
      if (pl.targetAt && dist(el.x, el.y, pl.targetAt.x, pl.targetAt.y) > 350) return true;  // 被挪走了
    }
    if (pl.node === 'ScoreGoal' && !world.self.heldPin && !world.self.heldCup) return true;  // 手上空了
    if (pl.node === 'MidfieldPark' && (!world.endgame || (pl.id === 'park:hold' && !world.self.inMidfield))) return true;
    // 路被对手挡住超过 1.5 秒 → 交给解卡 / 重规划
    const o = world.oppRobot;
    if (o && pl.node !== 'MidfieldPark') {
      const ahead = (o.x - world.self.x) * Math.sin(world.self.h * DEG) + (o.y - world.self.y) * Math.cos(world.self.h * DEG);
      const near = dist(o.x, o.y, world.self.x, world.self.y);
      this.blockT = ahead > 0 && near < 520 ? this.blockT + this.diff.p.tickMs / 1000 : 0;
      if (this.blockT > 1.5) { this.blockT = 0; this.avoidPlan(6); return true; }
    }
    return false;
  }

  /** 当前计划的目标先放一放（sec 秒内不再选它） */
  avoidPlan(sec) {
    const pl = this.plan;
    if (!pl || pl.node === 'EvasionAndUnjam' || pl.node === 'MidfieldPark') return;
    this.avoid.set(pl.id, this.t + sec);
  }

  /** 对手车是不是正占着 (x, y) 附近（r mm 以内）：那儿去了也只会顶在一起 */
  occupied(world, x, y, r) {
    const o = world.oppRobot;
    return !!o && dist(o.x, o.y, x, y) < r;
  }

  // ---------- 行为节点 1：SearchTarget ----------
  /**
   * 找可以去抓的元素：本方 Loader 里的（位置固定、最稳）+ 场上散落的立着的元素。
   * 感知带噪声（难度越低越不准），并按对手的位置 / 速度做抢夺预测。
   */
  searchTarget(world) {
    const out = [];
    const self = world.self;
    for (const el of world.elements) {
      if (!el.free || !el.upright) continue;
      if (!this.phys.canIntake(self.held, el.kind)) continue;
      if (el.oppLoader) continue;                       // 对方 Loader 里的拿不了（规则）
      const p = this.diff.noisy(el);
      out.push({ el, x: p.x, y: p.y, d: dist(self.x, self.y, p.x, p.y) });
    }
    out.sort((a, b) => a.d - b.d);
    return out.slice(0, 6);
  }

  // ---------- 行为节点 2：FetchAndIntake ----------
  fetchAndIntake(world, sense) {
    const self = world.self;
    const sp = this.diff.p.speed;
    const plans = [];
    for (const c of this.searchTarget(world)) {
      const el = c.el;
      if (this.occupied(world, c.x, c.y, 400)) continue;     // 对手车就压在 / 守在它旁边
      // 站位点：从车现在的位置朝元素方向、退开 STANDOFF
      const ang = headingOf(c.x - self.x, c.y - self.y);
      const ax = c.x - Math.sin(ang * DEG) * (STANDOFF + 120);
      const ay = c.y - Math.cos(ang * DEG) * (STANDOFF + 120);
      const pts = this.route(world, self, ax, ay);
      const steps = [
        { op: 'speed', drive: sp, turn: sp * 0.9, line: 0 },
        { op: 'claw', open: true, line: 0 },
        { op: 'liftMM', mm: GRAB_HEIGHT, async: true, line: 0 },
        ...moveSteps(pts, sp),
        { op: 'turnToPoint', x: c.x, y: c.y, line: 0 },
        // 吸取式钩爪：张着爪子慢慢开过去，元素进到两边滚轮之间再按「吸取 + 合爪」
        { op: 'drive', mm: STANDOFF + 40, speed: 0.32, line: 0 },
        { op: 'claw', open: false, line: 0 },
        { op: 'wait', ms: 350, line: 0 },
        { op: 'liftMM', mm: CARRY_HEIGHT, async: true, line: 0 },
      ];
      // 得分预期：这个元素最后能换来多少分（按最好的 Goal 估）
      const P = this.elementValue(world, el) * 0.85;
      const T = this.travelTime(self, pts) + 2.2;
      const R = this.contestRisk(world, c.x, c.y) + (el.inLoader ? 0 : 0.3);
      plans.push({ id: 'fetch:' + el.id, node: 'FetchAndIntake', steps, P, T, R, targetId: el.id, targetAt: { x: el.x, y: el.y }, label: (el.inLoader ? 'Loader ' : '') + el.kind });
    }
    return plans;
  }

  // ---------- 行为节点 3：ScoreGoal ----------
  scoreGoal(world, sense) {
    const self = world.self;
    const sp = this.diff.p.speed;
    const plans = [];
    for (const g of world.goals) {
      if (g.full) continue;
      const gp = this.diff.noisy(g);
      if (this.occupied(world, gp.x, gp.y, 430)) continue;   // 对手车正贴着这个 Goal
      const ang = headingOf(gp.x - self.x, gp.y - self.y);
      const ax = gp.x - Math.sin(ang * DEG) * STANDOFF;
      const ay = gp.y - Math.cos(ang * DEG) * STANDOFF;
      const pts = this.route(world, self, ax, ay);
      const h = this.phys.releaseHeight(g.topMm);
      const steps = [
        { op: 'speed', drive: sp, turn: sp * 0.9, line: 0 },
        { op: 'liftMM', mm: h, async: true, line: 0 },
        ...moveSteps(pts, sp * 0.9),
        { op: 'turnToPoint', x: gp.x, y: gp.y, line: 0 },
        { op: 'liftMM', mm: h, line: 0 },                 // 到位前确保抬够高
        { op: 'drive', mm: 90, speed: 0.28, line: 0 },
        { op: 'claw', open: true, line: 0 },
        { op: 'wait', ms: 320, line: 0 },
        { op: 'drive', mm: -340, speed: 0.5, line: 0 },
        { op: 'liftMM', mm: CARRY_HEIGHT, async: true, line: 0 },
      ];
      const P = this.goalValue(world, g);
      const T = this.travelTime(self, pts) + 2.6 + (h - CARRY_HEIGHT) / 400;
      const R = this.contestRisk(world, gp.x, gp.y) * 0.6 + (h > 500 ? 0.8 : 0.2);   // 举得高 = 翻车风险
      plans.push({ id: 'score:' + g.id, node: 'ScoreGoal', steps, P, T, R, label: g.id });
    }
    return plans;
  }

  // ---------- 行为节点 4：ToggleFringe ----------
  /**
   * 去围栏上的 Toggle 那儿，用车尾的铝件把它翻成本方颜色。
   * 翻法（队伍的车：连接处两侧各一根转臂，tgl / tgr）：开到 Toggle 前、车尾朝墙倒车贴住墙，爪抬到 FLIP_HEIGHT，
   * 转臂转半圈。车尾贴墙时反转（−180°）往「黄 → 蓝 → 红」方向翻一面、正转（+180°）往回翻一面，按现在的颜色挑方向，一次到位。
   */
  toggleFringe(world, sense) {
    const self = world.self;
    const sp = this.diff.p.speed;
    const plans = [];
    const nrm = { x: 0, y: 0 };
    for (const tg of world.toggles) {
      if (tg.state === this.alliance) continue;                // 已经是本方颜色
      toggleInwardNormal({ pos: [tg.x, tg.y] }, nrm);
      // 车头朝场内（= 车尾朝墙），停在 Toggle 前方 470mm，然后倒车贴住墙
      const px = tg.x + nrm.x * 470, py = tg.y + nrm.y * 470;
      // 对手车正停在 Toggle 前面（比如人开的车开局就停在自己的 Toggle 前）：去了只能顶着它推，换别的
      if (this.occupied(world, px, py, 520) || this.occupied(world, tg.x, tg.y, 560)) continue;
      const pts = this.route(world, self, px, py);
      const head = headingOf(nrm.x, nrm.y);
      const cur = Math.max(0, TOGGLE_ORDER.indexOf(tg.state || 'yellow')), want = TOGGLE_ORDER.indexOf(this.alliance);
      const fwdSteps = ((want - cur) % 3 + 3) % 3;              // 1 = 顺序往前一面（反转），2 = 往回一面（正转）
      const deg = fwdSteps === 1 ? -180 : 180;
      const steps = [
        { op: 'speed', drive: sp, turn: sp * 0.9, line: 0 },
        { op: 'liftMM', mm: FLIP_HEIGHT, async: true, line: 0 },
        ...moveSteps(pts, sp),
        { op: 'turnTo', deg: head, line: 0 },
        { op: 'liftMM', mm: FLIP_HEIGHT, line: 0 },
        { op: 'arcade', fwd: -0.4, turn: 0, speed: 1, line: 0 },  // 倒车贴住墙
        { op: 'wait', ms: 900, line: 0 },
        { op: 'stopDrive', line: 0 },
        { op: 'armDeg', side: 'left', deg, speed: 0.4, async: true, line: 0 },   // 两个转臂一起拨半圈（40%，和实车一样慢慢转）
        { op: 'armDeg', side: 'right', deg, speed: 0.4, line: 0 },
        { op: 'wait', ms: 300, line: 0 },                      // 等 Toggle 吸附转完
        { op: 'drive', mm: 320, speed: 0.5, line: 0 },         // 开走（转臂停在下面也没关系，开走就离开 Toggle 了）
        { op: 'liftMM', mm: CARRY_HEIGHT, async: true, line: 0 },
      ];
      // 翻一面 = 这个象限里的黄 Pin 半全归本方（每个 10 分），外加抢掉对手的
      let P = (6 + tg.yellowHalves * 10 + (tg.state === this.opp ? tg.oppHalves * 10 : 0)) * this.diff.p.toggleBias;
      // 刚试过没翻成的，先放一放去干别的（避免在同一个 Toggle 上死循环）
      const failedAt = this.toggleFail.get(tg.id);
      if (failedAt != null && this.t - failedAt < 15) P *= 0.15;
      const T = this.travelTime(self, pts) + 5;
      const R = this.contestRisk(world, px, py) * 0.5 + (world.self.heldPin || world.self.heldCup ? 2.5 : 0);  // 手上有东西时先别去翻
      plans.push({ id: 'toggle:' + tg.id, node: 'ToggleFringe', steps, P, T, R, label: 'Toggle ' + tg.id, toggleId: tg.id });
    }
    return plans;
  }

  // ---------- 行为节点 5：MidfieldPark ----------
  /** 最后 20 秒：开进 Midfield 停住（每辆车 8 分） */
  midfieldPark(world, sense) {
    const self = world.self;
    // 已经在 Midfield 里：停住别动（等比赛结束；被撞出去了 planInvalid 会重新规划）
    if (self.inMidfield) {
      return { id: 'park:hold', node: 'MidfieldPark', steps: [{ op: 'stopDrive', line: 0 }, { op: 'wait', ms: 60000, line: 0 }],
        P: 30, T: 0, R: 0, label: 'Midfield' };
    }
    // 从本方一侧进 Midfield：取菱形里靠本方的一个点
    const r = this.field.midfield.radius * 0.45;
    const s = this.alliance === 'red' ? -1 : 1;
    const px = s * r, py = s * r * 0.2;
    const pts = this.route(world, self, px, py);
    const steps = [
      { op: 'speed', drive: this.diff.p.speed, turn: this.diff.p.speed, line: 0 },
      { op: 'liftMM', mm: 160, async: true, line: 0 },     // 放低：Midfield 里超过 18" 会被提示
      ...moveSteps(pts, this.diff.p.speed),
      { op: 'stopDrive', line: 0 },
    ];
    // 越接近结束越值：剩 20 秒开始想，剩 6 秒变成压倒性选择
    const urgency = clamp((20 - world.timeLeft) / 14, 0, 1);
    return { id: 'park', node: 'MidfieldPark', steps, P: 8 + 22 * urgency, T: this.travelTime(self, pts), R: 0.4, label: 'Midfield' };
  }

  // ---------- 行为节点 6：EvasionAndUnjam ----------
  /**
   * 卡住 / 被堵 / 和对手车顶在一起：先朝**远离对手**的方向退开，再转向背对它的一侧、往前挪一点。
   * 原来固定「先倒车」：对手车在车尾推着它的时候，倒车就是往对手身上顶，两辆车就一直卡死在那儿。
   */
  evasionAndUnjam(world, sense) {
    const self = world.self, o = world.oppRobot;
    const fx = Math.sin(self.h * DEG), fy = Math.cos(self.h * DEG);   // 车头方向
    // 往前 / 往后各试算一下：沿途离墙、Goal、Loader、对手车最近还剩多少空间，往空的那边脱开
    const obs = (world.obstacles || []).slice();
    if (o) obs.push({ x: o.x, y: o.y, r: 460 });     // 对手车（aiScan 的障碍里一般已经有了，重复一个不影响取最小值）
    const room = (d) => {
      let m = 1e9;
      for (const u of [0.5, 1]) {
        const x = self.x + fx * d * u, y = self.y + fy * d * u;
        m = Math.min(m, this.field.inner - 230 - Math.abs(x), this.field.inner - 230 - Math.abs(y));
        for (const b of obs) m = Math.min(m, dist(x, y, b.x, b.y) - b.r + 200);   // 起点本来就挨着障碍，放宽 200
      }
      return m;
    };
    let back = true, turnSign = Math.random() < 0.5 ? -1 : 1;
    if (o && dist(o.x, o.y, self.x, self.y) < 900) {
      const dx = o.x - self.x, dy = o.y - self.y;
      const right = dx * fy - dy * fx;                    // > 0：对手在右手边
      turnSign = right > 0 ? -1 : 1;                      // 往背对它的那一侧转
    }
    back = room(-330) >= room(330);
    const d1 = back ? -330 : 330;
    const steps = [
      { op: 'speed', drive: 0.6, turn: 0.6, line: 0 },
      { op: 'liftMM', mm: CARRY_HEIGHT, async: true, line: 0 },
      { op: 'drive', mm: d1, speed: 0.6, line: 0 },
      { op: 'turn', deg: turnSign * (50 + Math.random() * 30), line: 0 },
      { op: 'drive', mm: 280, speed: 0.5, line: 0 },
    ];
    return { id: 'unjam:' + Math.round(this.t * 10), node: 'EvasionAndUnjam', steps, P: 0, T: 2, R: 0, label: 'unjam' };
  }

  // ---------- 估值 / 代价 / 风险 ----------
  /** 走这条路大概要多久（s） */
  travelTime(self, pts) {
    let d = 0, x = self.x, y = self.y;
    for (const p of pts) { d += dist(x, y, p.x, p.y); x = p.x; y = p.y; }
    const v = Math.max(0.3, this.spec.vmax * this.diff.p.speed) * 1000;   // mm/s
    return d / v + pts.length * 0.35;
  }

  /** 对手抢这个目标的风险：对手离目标越近越危险；HARD 还会按对手速度做矢量拦截预测 */
  contestRisk(world, x, y) {
    const o = world.oppRobot;
    if (!o) return 0;
    const pr = this.diff.p.predict;
    if (pr === 'none') return 0;
    let ox = o.x, oy = o.y;
    if (pr === 'vector') { ox += o.vx * 900; oy += o.vy * 900; }          // 0.9 秒后的位置
    const dOpp = dist(ox, oy, x, y), dSelf = dist(world.self.x, world.self.y, x, y);
    if (dOpp > 1600) return 0;
    return clamp((dSelf - dOpp) / 700 + 1, 0, 4);
  }

  /** 一个元素抓回来大概值多少分 */
  elementValue(world, el) {
    if (el.kind === 'cup') return 3;               // Cup 本身不得分，但能叠一层、能盖住对手的半边
    const own = world.ownedQuadrants;
    const yellowWorth = own > 0 ? 10 : 0;
    if (el.colors === 'YY') return yellowWorth * 2;
    const mine = el.colors.includes(this.alliance === 'red' ? 'R' : 'B');
    return (mine ? 5 : 0) + (el.colors.includes('Y') ? yellowWorth : 0);
  }

  /** 把手上的东西放进这个 Goal 值多少分（象限归属会影响黄色半边） */
  goalValue(world, g) {
    const self = world.self;
    const ownZone = g.zone === 'mid' ? world.midOwner === this.alliance : g.owner === this.alliance;
    let v = 0;
    if (self.heldPin) {
      const c = self.heldColors || '';
      if (c === 'YY') v += ownZone ? 20 : 0;
      else v += (c.includes(this.alliance === 'red' ? 'R' : 'B') ? 5 : 0) + (c.includes('Y') && ownZone ? 10 : 0);
    }
    if (self.heldCup) v += 2;
    if (!self.heldPin && !self.heldCup) return 0;
    // 已经堆了东西的 Goal 更容易叠上去（也更容易被撞散）
    return v + (g.count > 0 ? 1.5 : 0) + (g.zone === 'mid' ? 1 : 0);
  }

  /** 路线：轻量 Hybrid A*（Goal / 对手 / Loader 当障碍）；简单难度直接走直线 */
  route(world, self, gx, gy) {
    if (this.diff.level === 'easy') return [{ x: gx, y: gy }];
    this.grid.build(world.obstacles);
    return this.grid.path(self.x, self.y, gx, gy);
  }

  // ---------- 动态调整装填状态（队伍要求）----------
  /**
   * 本方 Loader 里自动补的那一组 Pin + Cup 补成什么样（LOAD_MODES 0–3）：
   *   本方控住了象限（Toggle 是本方色）→ 双黄 Pin（每半 10 分，一根 20 分）
   *   没控住 → 队色 Pin（队色半边 5 分，稳）；落后很多时用「不透明 Cup 朝上」把没用的黄半边盖住
   * 简单难度不会动它（永远 0）；中等难度反应慢（每 8 秒看一次）；困难 / 动态 2 秒看一次。
   */
  updateLoadMode(world) {
    const p = this.diff.p;
    if (!p.loadSmart) return;
    const every = this.diff.level === 'medium' ? 8 : 2;
    this.loadT += p.tickMs / 1000;
    if (this.loadT < every) return;
    this.loadT = 0;
    const owned = world.ownedQuadrants;
    let m = 0;
    if (owned >= 1) m = 1;                                     // 双黄 Pin：象限归本方时一根 20 分
    else if (this.diff.lead < -15) m = 3;                      // 落后很多：不透明 Cup 朝上，盖掉不得分的黄半边
    else m = 0;                                                // 稳扎稳打：队色端朝上
    if (m !== this.loadMode) {
      this.loadMode = m;
      if (this.onLoadMode) this.onLoadMode(m);
    }
  }
}

return { AiOpponent, DifficultyManager, DR4BPhysicsModel, GridPlanner, LEVELS, LEVEL_KEYS };
});
