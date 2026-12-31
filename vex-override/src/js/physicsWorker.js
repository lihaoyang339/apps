// Rapier 世界（Worker 内）：底盘、翻车、元素散落、碰撞（SPEC 第 2、7 节）；比赛状态机与计时（第 8 节）
// ---------------------------------------------------------------
// - 固定步长，与渲染帧率解耦；频率由性能档位决定（第 14 节）。
// - 每步只把“醒着且位姿有变化”的刚体（ID + 位置 + 四元数）打包进 Float32Array，
//   用 Transferable 零拷贝发给主线程；主线程读完转回来复用（双缓冲）。缓冲不在手里时只累积脏标记。
// - 物理步和发送里不新建对象：向量 / 四元数 / 数组全部预分配复用。
// - 比赛计时、Match Load、自动程序都在本线程按模拟时间运行（主线程卡顿不影响计时；暂停 / 慢动作同样作用于计时）。

// 依赖：lib/rapier/rapier.js、js/physics.js、js/field.js、js/robot.js、js/gameElements.js、js/scoring.js、js/match.js、js/loader.js、js/stats.js
VEX.define("js/physicsWorker.js", ["lib/rapier/rapier.js", "js/physics.js", "js/field.js", "js/robot.js", "js/gameElements.js", "js/scoring.js", "js/match.js", "js/loader.js", "js/stats.js", "js/autonRunner.js", "js/aiOpponent.js", "js/config/robot.config.js"], function () {
'use strict';
const RAPIER = VEX.req("lib/rapier/rapier.js").default;
const { SNAP, INPUT_FIELDS, INPUT2, robotBlock, snapshotLength } = VEX.req("js/physics.js");
const { buildFieldColliders, createToggleBodies, loaderBox, goalShape, ToggleSystem, polygonTouchesMidfield, autonSide, headingFromQuat } = VEX.req("js/field.js");
const { RobotPhysics, liftThetaFromHeight, liftHeightFromTheta } = VEX.req("js/robot.js");
const { ElementSystem, parseLayout, poseMul, EL_FREE, EL_HELD, EL_LOCKED } = VEX.req("js/gameElements.js");
const { ScoringEngine, awpCheck, evaluateField, autonomousBonus } = VEX.req("js/scoring.js");
const { MatchState, PHASE } = VEX.req("js/match.js");
const { MatchLoader } = VEX.req("js/loader.js");
const { MatchStats } = VEX.req("js/stats.js");
const { AutonRunner, runnerSpec } = VEX.req("js/autonRunner.js");
const { AiOpponent } = VEX.req("js/aiOpponent.js");
const { applyDriveMotor } = VEX.req("js/config/robot.config.js");

const R = RAPIER;
let world = null;
let cfg = null;               // { field, elements, robot, physics, layout, stage, hz, setup, start, match, ... }
let dt = 1 / 120;
let hz = 120;
let simTime = 0;
let accumulator = 0;
let lastReal = 0;
let running = false;
let paused = false;
let hidden = false;
let timeScale = 1;
let timer = 0;
let stepMsAvg = 0;
let stepsTotal = 0;
let eventQueue = null;
let rapierReady = false;

// ---- 刚体表：id → 条目。id 是回传缓冲里用的整数编号 ----
// 条目：{ body, kind, index }；位姿缓存放在平铺数组里（不为每个刚体建对象）
let maxBodies = 256;
const entries = [];            // 稀疏数组，按 id
let sentPose = null;           // Float32Array(maxBodies*7)：上一次发出去的位姿
let curPose = null;            // Float32Array(maxBodies*7)：当前位姿
let dirty = null;              // Uint8Array(maxBodies)
let dirtyList = null;          // Int32Array(maxBodies)：待发送的 id 列表
let dirtyCount = 0;
let activeIds = null;          // Int32Array：会动的刚体 id（动态 / 运动学）
let activeCount = 0;
const freeIds = [];            // 元素消失后空出来的 id：生成新元素时优先复用（无限训练可以一直补装填，不会用完 maxBodies）
// 碰撞声音用：每个会动的刚体上一个 tick 的线速度；速度突变超过阈值就算一次撞击，报给主线程（按材质合成声音）
let velPrev = null;            // Float32Array(maxBodies*3)
let velSeen = null;            // Uint8Array(maxBodies)：有没有上一个 tick 的速度
const IMPACT_DV = { robot: 0.45, pin: 0.4, cup: 0.4, toggle: 0.35 };   // 触发撞击声的速度变化（m/s）【推测】
const impactOut = [];          // 预分配：[kind, strength, x, z, ...]
const impactBodies = new Set();

// ---- 回传缓冲池（双缓冲） ----
const pool = [];
let poolCount = 0;
const transferList = [null];
let inputOffset = 0;
let lastInputSeq = -1;

// ---- 输入（来自转回来的缓冲尾部） ----
// 每个玩家一份输入（双人模式：[0] = P1 键盘，[1] = P2 手柄；单人模式只用 [0]）
const inputs = [0, 1].map(() => ({ left: 0, right: 0, driveMode: -1, lift: 0, armL: 0, armR: 0, clawToggle: 0, clawOpen: 0, clawClose: 0, clawSoft: 0, loadSeq: 0, loadMode: 0, upright: 0, uprightEls: 0, cont: 0 }));
const inputSeens = [0, 1].map(() => ({ loadSeq: 0, upright: 0, uprightEls: 0, cont: 0 }));   // 已处理过的“按一下”计数（跨场地重置保留）
// 各联盟当前的装填状态 0–3（键盘 1/2/3/4、手柄十字键；AI 会按策略自己改，见 aiOpponent.js）
const loadMode = { red: 0, blue: 0 };
// 单人模式设置页里给 P1 每个 Loader 单独设的一组：{ [loaderId]: { cup, pin, up } }；按 1–4 换装填状态后作废
const loadCustom = { red: null, blue: null };
let loadTimer = 0;             // 自动装填计时（模拟时间，秒）
// Skills（手册 RSC）：null = 不是 Skills；否则 { kind: 'driver'|'auton', pool: { RY, BY, cups } | null（训练不限量）, order: ['RY','BY'] }
let skills = null;
const UPRIGHT_RADIUS = 0.5;    // 扶正元素的作用半径（m）【推测】
const UPRIGHT_TILT_DEG = 40;   // 车身倾角超过它才算「倒了」，一键扶正才会动车（°）【推测】

// ---- 机器人列表（预留多车接口：一辆车 = 一个 Robot 实例；第一版只生成 1 辆） ----
const robots = [];              // [0] = P1 / 单人的车；双人模式 [1] = P2 的车
const robotIds = [];           // 各车的回传 id（登记顺序：车在最前面，所以就是 0、1）
let field = null;              // 静态碰撞体句柄
let elements = null;           // ElementSystem（阶段 2 起）
let toggles = [];              // Toggle 刚体（阶段 2 起）
let toggleSys = null;          // ToggleSystem（阶段 5 起：铰链 + 三稳态）
let scoring = null;            // ScoringEngine（阶段 5 起：事件驱动计分）
let hooks = null;              // Rapier 物理钩子（撞散后仍重叠的嵌套对暂时不接触）
let match = null;              // MatchState（阶段 6 起：计时模式 / 无限训练）
let loader = null;             // MatchLoader（阶段 6 起：Match Load）
let scoreTimer = 0;
let settleTimer = 0;
// 撞散 / 取走之后，该 Goal 上的元素还要落一会儿：事件后 3 秒内每 0.25 秒重算这个 Goal 一次（仍由事件触发，不做全场轮询）
const settleWatch = new Map(); // goalId → 截止的模拟时间
let forceScale = 1;            // Rapier 接触冲量的 (n+1)/n 放大系数的倒数（见 robot.js setSolverIterations）
let zoneTick = 0;
let nextId = 0;
const robotBodyHandles = new Set();
// 操控手感（主线程设置 → 'feel' 消息）：操控延迟、底盘惯性、升降晃动强度
// inputDelay2 / driveInertia2：联机时 1 号车（客机）单独用，null = 和 1 号车共用同一个值。
// 联机房主会给它们发 0：客机的输入已经过网络 + 插值，再叠 80ms 延迟 / 160ms 惯性能明显感觉「拖」。
let feel = { inputDelay: 0, driveInertia: 0, liftSway: 1, inputDelay2: null, driveInertia2: null };
// 每辆车的手动输入历史（做延迟用，环形缓冲，按物理步存）和滤波后的底盘指令（惯性）
const HIST = 64;
const manHist = [0, 1].map(() => ({ buf: Array.from({ length: HIST }, () => ({ left: 0, right: 0, driveMode: -1, lift: 0, armL: 0, armR: 0, clawToggle: 0, clawOpen: 0, clawClose: 0 })), head: 0, n: 0 }));
const manDrive = [0, 1].map(() => ({ l: 0, r: 0 }));
function setFeel(f) {
  if (!f) return;
  feel = {
    inputDelay: Math.max(0, +f.inputDelay || 0),
    driveInertia: Math.max(0, +f.driveInertia || 0),
    liftSway: f.liftSway == null ? 1 : Math.max(0, +f.liftSway),
    inputDelay2: f.inputDelay2 == null ? null : Math.max(0, +f.inputDelay2 || 0),
    driveInertia2: f.driveInertia2 == null ? null : Math.max(0, +f.driveInertia2 || 0),
    stallScale: Array.isArray(f.stallScale) ? f.stallScale.map((v) => Math.max(0.3, Math.min(1, +v || 1))) : null,
  };
  robots.forEach((r, i) => { r.swayScale = feel.liftSway; r.stallScale = feel.stallScale ? feel.stallScale[i] || 1 : 1; });
}
/** 第 i 辆车的操控延迟 / 惯性：联机时 1 号车（客机）可以单独去掉 */
function inputDelayFor(i) { return i === 1 && feel.inputDelay2 != null ? feel.inputDelay2 : feel.inputDelay; }
function driveInertiaFor(i) { return i === 1 && feel.driveInertia2 != null ? feel.driveInertia2 : feel.driveInertia; }
// 每辆车的 Midfield / 围栏接触状态（计分事件：车进出 Midfield）
const robotZone = [];
// 队伍要求：实时比分不算「车开进 Midfield」（车分 + Midfield 里黄色 Pin 的归属），只在比赛结束时结算。
// scoreFormal：自动阶段结束的正式结算期间按真实状态；scoreFinal：比赛已结束，之后一直按真实状态
let scoreFormal = false;
let scoreFinal = false;
let stats = null;              // MatchStats：计时模式的本场统计（放入次数、平均用时、Toggle 翻转……）
// 队伍要求：碰过的、躺在地上的 Pin / Cup 超过 10 秒自动消失（设置 →「比赛」里的开关）
let despawnOn = false;
let despawnTimer = 0;
const despawnOut = [];
const robotColliders = new Set();   // 本方车的全部碰撞体句柄：碰到元素就把它记为「碰过」
// AI 对战（队伍要求）：AI 开的那辆车（一般是 1 号）由 js/aiOpponent.js 决策，和人一样走 setDrive / setLiftCommand
let ai = null, aiIndex = -1, aiStateT = 0;
const aiOut = { left: 0, right: 0, lift: 0, claw: -1 };
let loaderBoxes = [];             // 四个 Loader 的范围（AI 认「哪些元素在 Loader 里」用）
// 自动程序（队伍要求：自动测试时输入 Java / C++ / Python 程序，转译后在自动阶段开车）：每辆车一个执行器，cfg.auton[i] = { steps }
let runners = [];
const runnerOut = { left: 0, right: 0, lift: 0, claw: -1 };
const runnerSense = { x: 0, y: 0, h: 0, w: 0, vL: 0, vR: 0, theta: 0, liftW: 0, liftBlocked: false, claw: 1, armL: 0, armR: 0 };
const runnerSeen = [];                   // 上一次报给主线程的 [行号, 做完没]，变了才报

// 预分配临时量
const _t = { x: 0, y: 0, z: 0 };
const _q = { x: 0, y: 0, z: 0, w: 1 };
const _v = { x: 0, y: 0, z: 0 };
const _w = { x: 0, y: 0, z: 0 };
const _pt = { x: 0, y: 0, z: 0 };
const _ax = { x: 0, y: 0, z: 0, ax: 0, ay: 1, az: 0 };

self.onmessage = (e) => {
  const d = e.data;
  if (d instanceof Float32Array) { onBufferReturned(d); return; }
  try {
    switch (d.type) {
      case 'init': init(d.config); break;
      case 'reset': reset(d.config); break;
      case 'pause': setPaused(!!d.value); break;
      case 'timeScale': timeScale = d.value; break;
      case 'feel': setFeel(d.feel); break;
      case 'driveMotor':
        // 底盘马达换成绿 / 蓝（设置里切换）：正在跑的车立刻换，下一局的配置主线程已经换好了
        for (const r of robots) if (r.cfg && r.cfg.robot && r.cfg.robot.drive) applyDriveMotor(r.cfg.robot.drive, d.value);
        if (cfg && cfg.robot && cfg.robot.drive) applyDriveMotor(cfg.robot.drive, d.value);
        break;
      case 'hz': setHz(d.value); break;
      case 'visibility': setHidden(!!d.hidden); break;
      // 联机：重新发一遍所有刚体的当前位姿（新加入的客机第一次连上时用）
      case 'resync':
        if (activeIds) for (let k = 0; k < activeCount; k++) { const id = activeIds[k]; if (entries[id]) { readPose(entries[id], id); markDirty(id); } }
        break;
      case 'matchStart': if (match) match.start(); break;
      case 'matchOpts': if (match) match.waitForContinue = !!d.waitForContinue; if (cfg) cfg.waitForContinue = !!d.waitForContinue; break;
      case 'despawn':
        despawnOn = !!d.value;
        if (cfg) cfg.despawn = despawnOn;
        despawnTimer = 0;
        if (!despawnOn && elements) elements._lying.clear();
        break;
      case 'resetRobot': resetRobot(d.robot || 0, d.start, true); break;
      case 'dragStart': dragStart(d.id); break;
      case 'dragMove': if (elements && elements.drag) elements.dragMove(d.x, d.z); break;
      case 'dragEnd': if (elements && elements.drag) { elements.dragEnd(); if (scoring) scoring.mark('all'); } break;
      case 'debugImpulse': debugImpulse(d); break;
      case 'probe': self.postMessage({ type: 'probe', data: probe() }); break;
      case 'debugSet':
        if (d.key === 'solverIterations') { world.numSolverIterations = d.value; setForceScale(); for (const r of robots) r.setSolverIterations(d.value); }
        break;
      case 'fullCheck': {
        // 全场完整计算并与增量结果比对（12.2）；比赛流程在自动结束 / 比赛结束时也会调用
        if (!scoring) break;
        const r = scoring.fullCheck(d.label || 'check');
        postScore();
        self.postMessage({ type: 'fullCheck', label: d.label || 'check', same: r.same, full: r.full.score, incremental: scoring.score });
        break;
      }
      case 'debugPlace':
        if (elements) elements.debugPlace(d.idx, d.pose, d.lin);
        break;
      case 'debugElements':
        self.postMessage({ type: 'debugElements', data: elements ? { ...elements.debugList(), toggles: toggleSys ? toggleSys.debug() : null } : null });
        break;
      case 'debugToggle':
        if (toggleSys) { if (d.torque !== undefined) toggleSys.debugPush(d.index, d.torque, d.seconds || 0.3); else toggleSys.debugSpin(d.index, d.angvel); }
        break;
      case 'tune':
        // 调参（阶段 9 的调参面板也走这里）：直接改配置对象里的数值，机器人每步读取，立即生效
        if (d.path && cfg) { let o = cfg; const k = d.path.split('.'); for (let i = 0; i < k.length - 1; i++) o = o[k[i]]; if (o && k[k.length - 1] in o) o[k[k.length - 1]] = d.value; }
        break;
      case 'debugTeleport':
        // 调试 / 验收：把车直接放到某个位置（GPS mm、heading °），不受比赛阶段限制
        { const i = d.robot || 0; const r = robots[i]; if (r) { r.placeAt(d.x, d.y, d.heading || 0, !!d.keepLift); readPose(entries[robotIds[i]], robotIds[i]); markDirty(robotIds[i]); } }
        break;
      case 'debugMatch':
        // 调试 / 验收：跳过当前阶段的剩余时间（只动计时，不动物理）
        if (match && d.skip && (d.phase === undefined || d.phase === match.phase)) match.t = Math.max(match.t, d.skip);
        break;
      default: break;
    }
  } catch (err) {
    self.postMessage({ type: 'fatal', message: err && err.stack ? err.stack : String(err) });
  }
};

async function init(config) {
  if (!rapierReady) { await R.init(); rapierReady = true; }
  maxBodies = config.physics.maxBodies;
  sentPose = new Float32Array(maxBodies * 7);
  curPose = new Float32Array(maxBodies * 7);
  dirty = new Uint8Array(maxBodies);
  dirtyList = new Int32Array(maxBodies);
  activeIds = new Int32Array(maxBodies);
  velPrev = new Float32Array(maxBodies * 3);
  velSeen = new Uint8Array(maxBodies);
  inputOffset = SNAP.HEADER + maxBodies * SNAP.STRIDE;
  const len = snapshotLength(maxBodies);
  for (let i = 0; i < config.physics.snapshotBuffers; i++) pool[poolCount++] = new Float32Array(len);
  setup(config);
}

/**
 * 重新开始（开局设置变更、重新开始比赛、无限训练「重置整个场地」）：丢掉整个物理世界，按新配置重建。
 * 回传缓冲池、输入计数保留；主线程收到新的 'ready' 后重建外观。
 */
function reset(config) {
  running = false;
  if (timer) { clearTimeout(timer); timer = 0; }
  if (world) { world.free(); world = null; }
  if (eventQueue && eventQueue.free) eventQueue.free();
  eventQueue = null;
  entries.length = 0; nextId = 0; activeCount = 0; dirtyCount = 0; freeIds.length = 0;
  dirty.fill(0); sentPose.fill(0); curPose.fill(0); velSeen.fill(0);
  robots.length = 0; robotIds.length = 0; robotZone.length = 0; robotBodyHandles.clear(); settleWatch.clear(); robotColliders.clear();
  scoreFormal = false; scoreFinal = false; stats = null; despawnTimer = 0;
  runners = []; runnerSeen.length = 0;
  ai = null; aiIndex = -1; loaderBoxes = [];
  loadMode.red = 0; loadMode.blue = 0;
  loadCustom.red = null; loadCustom.blue = null;
  skills = null;
  elements = null; toggles = []; toggleSys = null; scoring = null; hooks = null; match = null; loader = null;
  field = null;
  simTime = 0; accumulator = 0; stepsTotal = 0; zoneTick = 0;
  setup(config);
}

function setup(config) {
  cfg = config;
  despawnOn = !!cfg.despawn;
  if (cfg.feel) setFeel(cfg.feel);
  for (const h of manHist) { h.head = 0; h.n = 0; }
  for (const d of manDrive) { d.l = 0; d.r = 0; }
  world = new R.World({ x: 0, y: -cfg.physics.gravity, z: 0 });
  world.numSolverIterations = cfg.physics.solverIterations;
  setForceScale();
  eventQueue = new R.EventQueue(true);
  setHz(cfg.hz || hz || cfg.physics.defaultHz);

  field = buildFieldColliders(R, world, cfg.field, cfg.physics, { stage: cfg.stage });

  // 机器人：单人模式一辆（id 0）；双人模式两辆（P1 id 0、P2 id 1，各自的队伍和起点）
  const players = cfg.players === 2 && cfg.p2 ? 2 : 1;
  for (let i = 0; i < players; i++) {
    // 每辆车可以是不同车型（DR4B / Cascade，SPEC 6.0）：cfg.robots[i] 是这辆车的参数，没有就用 cfg.robot
    const rcfg = cfg.robots && cfg.robots[i] ? Object.assign({}, cfg, { robot: cfg.robots[i] }) : cfg;
    const robot = new RobotPhysics(R, world, rcfg, i);
    robot.alliance = i === 0 ? (cfg.alliance || 'red') : cfg.p2.alliance;
    robot.start = i === 0 ? cfg.start : cfg.p2.start;
    // 新车沿用当前的按键计数，重置前按过的键不会被当成新的一次按下
    robot.clawToggleSeen = inputs[i].clawToggle;
    robot.swayScale = feel.liftSway;
    robot.stallScale = feel.stallScale ? feel.stallScale[i] || 1 : 1;
    robot.clawOpenSeen = inputs[i].clawOpen; robot.clawCloseSeen = inputs[i].clawClose;
    robots.push(robot);
    if (i === 0 && cfg.loadCustom) loadCustom[robot.alliance] = cfg.loadCustom;
    robotIds.push(register(robot.body, 'robot', i, { alliance: robot.alliance }));
    resetRobot(i, robot.start, false);
    // 车的每个碰撞体都打开碰撞事件：碰到哪个元素，就把它记为「玩家碰过」（只报开始 / 结束接触，量很小）
    for (let k = 0; k < robot.body.numColliders(); k++) {
      const c = robot.body.collider(k);
      c.setActiveEvents(c.activeEvents() | R.ActiveEvents.COLLISION_EVENTS);
      robotColliders.add(c.handle);
    }
  }

  // 阶段 2：游戏元素（按 js/config/fieldLayout.js）、Toggle
  if (cfg.stage >= 2) {
    elements = new ElementSystem(R, world, cfg, register, rebind);
    const { items } = parseLayout(cfg.layout, cfg.field, cfg.elements);
    elements.spawnLayout(items);
    toggles = createToggleBodies(R, world, cfg.field, cfg.physics, register, cfg.stage >= 5);
    // 5.4 / 第 11 节：游戏元素只能从 Loader 底部开口被本方颜色的车取走
    const boxes = cfg.field.loaders.map((l) => ({ alliance: l.alliance, b: loaderBox(cfg.field, l) }));
    elements.insideOpponentLoader = (x, y, z, alliance) => {
      for (const { alliance: a, b } of boxes) {
        if (a === alliance) continue;
        if (x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1 && y <= b.h) return true;
      }
      return false;
    };
    for (const r of robots) r.elements = elements;
  }
  // 阶段 3 起：Preload（6.5）
  if (cfg.stage >= 3 && elements) for (const r of robots) spawnPreload(r, r.alliance, cfg.preloadUp || 'alliance');
  // 阶段 5 起：半吸附堆叠、撞散、Toggle 铰链与三稳态、事件驱动计分
  for (const r of robots) {
    robotBodyHandles.add(r.body.handle);
    if (r.arms) for (const a of r.arms) robotBodyHandles.add(a.body.handle);   // 翻 Toggle 的转臂也算「车」（碰着 Toggle 时它不算 set）
  }
  if (cfg.stage >= 5 && elements) {
    elements.dt = dt;
    hooks = elements.makeHooks();
    toggleSys = new ToggleSystem(R, world, cfg.field, cfg.physics, toggles, robotBodyHandles);
    const sk = cfg.setup && cfg.setup.skills;
    if (sk === 'driver' || sk === 'auton') {
      const L = (cfg.skills && cfg.skills.loads) || { RY: 3, BY: 4, cups: 7 };
      skills = { kind: sk, pool: cfg.setup.mode === 'timed' ? { RY: L.RY, BY: L.BY, cups: L.cups } : null,
        order: cfg.skillsLoadOrder === 'blue' ? ['BY', 'RY'] : ['RY', 'BY'] };
    }
    scoring = new ScoringEngine(cfg.field, cfg.elements, scoringState, { skills: !!skills });
    elements.onStackChange = (goalId, why) => {
      scoring.mark('goal', goalId);
      if (why !== 'snap') settleWatch.set(goalId, simTime + 3);
    };
    toggleSys.onChange = (id, state) => { scoring.mark('quadrant', id); if (stats) stats.toggle(id, state); };
    for (let i = 0; i < robots.length; i++) robotZone.push({ inMidfield: false, touchingPerimeter: false });
    world.step(eventQueue);                        // 建立初始接触（起点贴着围栏）
    elements.afterStep();
    for (let i = 0; i < robots.length; i++) robotZone[i].touchingPerimeter = robots[i].touchingPerimeter(field.walls);
  }
  // 阶段 6 起：比赛状态机（计时模式 / 无限训练）、Match Load
  if (cfg.stage >= 6 && scoring) {
    const setupOpts = cfg.setup || { mode: 'free', auton: true };
    match = new MatchState(cfg.match, setupOpts, {
      onPhase, autonEnd, matchEnd, allStill,
    }, { waitForContinue: !!cfg.waitForContinue });
    loader = new MatchLoader(cfg.field, elements);
    loadTimer = 1e9;             // 预置成「已满」，一进允许装填的阶段就立刻补一组
    if (match.timed) {
      stats = new MatchStats(robots[0].alliance, cfg.field.toggles.map((t) => t.id), cfg.field.toggle.initialColor);   // 本场统计按 P1 的队伍
      elements.onGrab = () => { if (stats) stats.grab(); };
      elements.onPlaced = (goal, els, carry) => { if (stats) stats.placed(simTime, goal, els, carry); };
    }
  }
  // AI 对战（队伍要求）：1 号车交给 AI（人开 0 号）。AI 只做决策，动作还是走执行器 + setDrive，
  // 所以它和人受同样的物理限制（打滑、被挡、翻车）。
  if (cfg.ai && cfg.ai.enabled && robots.length > 1 && scoring) {
    aiIndex = 1;
    const r = robots[aiIndex], RC = r.cfg.robot, L = RC.lift;
    loaderBoxes = cfg.field.loaders.map((l) => ({ alliance: l.alliance, b: loaderBox(cfg.field, l) }));
    ai = new AiOpponent({
      field: cfg.field, robotCfg: RC, alliance: r.alliance, level: cfg.ai.level,
      spec: runnerSpec(RC, [r.thetaMin, r.thetaMax], (mm) => liftThetaFromHeight(L, mm)),
      scan: aiScan,
      onState: (st) => { aiPost(st); },
      onLoadMode: (m) => setLoadMode(r.alliance, m),
    });
  }
  if (scoring) { scoring.update(true); postScore(); }
  postSkillsPool();

  const bodyTable = [];
  for (let id = 0; id < entries.length; id++) {
    const e = entries[id];
    if (e) bodyTable.push({ id, kind: e.kind, index: e.index, meta: e.meta || null });
  }
  self.postMessage({ type: 'ready', bodyTable, rapierVersion: R.version ? R.version() : '', phase: match ? match.phase : -1 });

  running = true;
  lastReal = performance.now();
  scheduleTick(0);
}

/**
 * 登记一个要回传位姿的对象（机器人、元素、Toggle），返回回传用的 id。
 * local：对象相对所在刚体的本体偏移 [px,py,pz,qx,qy,qz,qw]（null = 与刚体重合）；多个元素可共用一个组合刚体。
 */
function register(body, kind, index, meta, local) {
  const id = freeIds.length ? freeIds.pop() : nextId++;
  if (id >= maxBodies) throw new Error(`刚体数超过上限 ${maxBodies}（physics.config.js → maxBodies）`);
  entries[id] = { body, kind, index, meta, local: local || null };
  activeIds[activeCount++] = id;
  // 初始位姿：标记为脏，保证主线程至少收到一次
  readPose(entries[id], id);
  markDirty(id);
  return id;
}

/** 还能不能再登记 n 个回传 id（新 id + 回收的 id） */
function canRegister(n) {
  return freeIds.length + (maxBodies - nextId) >= n;
}

/** 注销一个回传 id（元素消失）：不再回传它的位姿，id 放回回收池 */
function unregister(id) {
  if (!entries[id]) return;
  entries[id] = null;
  if (dirty[id]) {
    dirty[id] = 0;
    for (let i = 0; i < dirtyCount; i++) if (dirtyList[i] === id) { dirtyList[i] = dirtyList[--dirtyCount]; break; }
  }
  for (let k = 0; k < activeCount; k++) if (activeIds[k] === id) { activeIds[k] = activeIds[--activeCount]; break; }
  freeIds.push(id);
}

/** 元素换了刚体 / 本体偏移（抓取、吸附、撞散、合并单元时） */
function rebind(id, body, local) {
  const e = entries[id];
  if (!e) return;
  e.body = body;
  e.local = local || null;
  readPose(e, id);
  markDirty(id);
}

const _bp = new Float64Array(7);
const _lp = new Float64Array(7);
function readPose(e, id) {
  const body = e.body;
  body.translation(_t);
  body.rotation(_q);
  const o = id * 7;
  if (!e.local) {
    curPose[o] = _t.x; curPose[o + 1] = _t.y; curPose[o + 2] = _t.z;
    curPose[o + 3] = _q.x; curPose[o + 4] = _q.y; curPose[o + 5] = _q.z; curPose[o + 6] = _q.w;
    return;
  }
  _bp[0] = _t.x; _bp[1] = _t.y; _bp[2] = _t.z; _bp[3] = _q.x; _bp[4] = _q.y; _bp[5] = _q.z; _bp[6] = _q.w;
  poseMul(_bp, e.local, _lp);
  for (let i = 0; i < 7; i++) curPose[o + i] = _lp[i];
}

function markDirty(id) {
  if (dirty[id]) return;
  dirty[id] = 1;
  dirtyList[dirtyCount++] = id;
}

function setHz(v) {
  hz = v;
  dt = 1 / hz;
  if (world) world.timestep = dt;
  if (elements) elements.setDt(dt);             // 撞散阈值 = 冲量 / dt，随频率重设
}

function setForceScale() {
  const n = world.numSolverIterations;
  forceScale = n / (n + 1);
}

function setPaused(p) {
  paused = p;
  if (!paused && running && !hidden && !timer) { lastReal = performance.now(); scheduleTick(0); }
  // 暂停时也发一个快照，告诉主线程暂停状态
  if (paused) sendSnapshot(0);
}

function setHidden(h) {
  hidden = h;
  if (!hidden && running && !timer) { lastReal = performance.now(); scheduleTick(0); }
}

function scheduleTick(ms) { timer = setTimeout(tick, ms); }

// ---- 主循环：累加器 + 固定步长 ----
function tick() {
  timer = 0;
  if (!running || hidden) return;               // 后台时完全停止（CPU≈0）
  const now = performance.now();
  let real = (now - lastReal) / 1000;
  lastReal = now;
  if (paused) return;                           // 暂停时不再调度，恢复时重新开始
  if (real > cfg.physics.maxFrameTime) real = cfg.physics.maxFrameTime;
  accumulator += real * timeScale;
  let steps = 0;
  const t0 = performance.now();
  while (accumulator >= dt && steps < cfg.physics.maxSubSteps) {
    step();
    accumulator -= dt;
    steps++;
  }
  if (steps === cfg.physics.maxSubSteps && accumulator > dt) accumulator = 0; // 丢掉积压，防止死亡螺旋
  if (steps > 0) {
    const ms = (performance.now() - t0) / steps;
    stepMsAvg += (ms - stepMsAvg) * 0.1;
    detectImpacts();
    sendSnapshot(steps);
    // 事件驱动计分：有事件才重算受影响的 Goal / 象限（最多每 50ms 一次）
    if (scoring && now - settleTimer > 250) {
      settleTimer = now;
      for (const [g, until] of settleWatch) { scoring.mark('goal', g); if (simTime > until) settleWatch.delete(g); }
      scoring.watch();                             // 几何兜底：没有事件、但 Goal 附近的元素动过了也要重算
    }
    if (scoring && scoring.pending && now - scoreTimer > 50) {
      scoreTimer = now;
      if (scoring.update()) postScore();
    }
  }
  const wait = Math.max(0, ((dt - accumulator) / Math.max(timeScale, 1e-3)) * 1000);
  scheduleTick(wait);
}

// ---- 单个物理步 ----
function step() {
  if (elements) elements.now = simTime;
  if (match) match.step(dt);
  applyManual();
  if (runners.length && match && match.inAuton()) runAuton();
  if (ai && (!match || (match.manualAllowed() && !match.inAuton()))) runAi();
  for (let i = 0; i < robots.length; i++) robots[i].preStep(dt, simTime);
  if (scoring) { elements.stepStacking(dt); toggleSys.step(dt); }
  world.step(eventQueue, hooks || undefined);
  if (elements) {
    elements.afterStep();
    eventQueue.drainCollisionEvents(onCollision);      // 车 / 被抓着的元素碰到了哪些元素（「碰过」标记）
  }
  if (scoring) {
    eventQueue.drainContactForceEvents(onForceEvent);   // 锁定元素受到的撞击（撞散判定）
    elements.stepIgnore();
    for (let i = 0; i < robots.length; i++) kinematicImpacts(robots[i]);
    robotZones();
  }
  if (match) {
    if (match.phase === PHASE.AUTON && !skills && (stepsTotal & 1) === 0) autonLineCheck();   // Skills 里车开局后可以随便跑（RSC2.5）
    if (match.phase === PHASE.DRIVER) endgameHeightCheck();
    // 自动装填计时：只在允许装填的阶段累加；不允许的阶段把计时器预置成「已满」，
    // 这样一进手动阶段就立刻补一组，不用等 10 秒。
    const iv = skills ? ((cfg.skills && cfg.skills.loadInterval) || 1) : (cfg.field.matchLoad.interval || 10);
    if (match.loadAllowed()) {
      loadTimer += dt;
      if (loadTimer >= iv) { loadTimer = 0; autoLoad(); }
    } else loadTimer = iv;
  }
  for (let i = 0; i < robots.length; i++) robots[i].postStep(dt, simTime);
  if (stats) stats.step(dt);
  if (despawnOn && elements) {
    despawnTimer += dt;
    const P = cfg.physics.despawn;
    if (despawnTimer >= P.checkInterval) {
      const n = elements.stepDespawn(despawnTimer, P, despawnOut);
      despawnTimer = 0;
      if (n) onDespawned();
    }
  }
  // 防「卡了模型被卡飞」：先限速，再看车有没有掉出场地（掉出就放回起点，别让它飞出世界）
  for (let i = 0; i < robots.length; i++) {
    const r = robots[i];
    r.clampMotion();
    if (r.fellOut()) rescueRobot(r);
  }
  simTime += dt;
  stepsTotal++;
  collectDirty();
}

/** 车卡出场地（钻进地面以下 / 飞出围栏）时的救援：放回它自己的起点、清速度、提示一声。计时模式里也照做。 */
function rescueRobot(r) {
  const i = robots.indexOf(r);
  const s = r.start || cfg.start || cfg.field.startPositions['red-left'];
  r.dropHeld();
  r.placeAt(s.pos[0], s.pos[1], s.heading);
  r.setDrive(0, 0);
  r.setLiftCommand(0);
  readPose(entries[robotIds[i]], robotIds[i]);
  markDirty(robotIds[i]);
  toast('hud.rescued', true);
}

/** 自动阶段开始：按 cfg.auton 给每辆车建执行器（没有程序的车照旧停着） */
function startAuton() {
  runners = [];
  runnerSeen.length = 0;
  const list = cfg.auton || [];
  for (let i = 0; i < robots.length; i++) {
    const p = list[i];
    if (!p || !p.steps || !p.steps.length) { runners.push(null); continue; }
    const r = robots[i], RC = r.cfg.robot, L = RC.lift;
    const run = new AutonRunner(p.steps, runnerSpec(RC, [r.thetaMin, r.thetaMax], (mm) => liftThetaFromHeight(L, mm)));
    senseRobot(r);
    run.begin(runnerSense);
    runners.push(run);
  }
  if (!runners.some(Boolean)) runners = [];
}

/** 执行器的传感器：位置 / 航向（像 GPS + 陀螺仪）、左右轮速（像编码器）、升降角、钩爪开度 */
function senseRobot(r) {
  const s = runnerSense, b = r.body;
  b.translation(_t); b.rotation(_q); b.angvel(_w);
  s.x = _t.x * 1000; s.y = -_t.z * 1000;
  s.h = headingFromQuat(_q.x, _q.y, _q.z, _q.w);
  s.w = -_w.y * 180 / Math.PI;
  s.vL = r.sideVel[0]; s.vR = r.sideVel[1];
  s.theta = r.theta; s.liftW = r.liftOmega; s.liftBlocked = !!r.liftBlocked; s.claw = r.claw;
  s.armL = r.armAngle ? r.armAngle[0] : 0; s.armR = r.armAngle ? r.armAngle[1] : 0;
  s.clawH = liftHeightFromTheta(r.cfg.robot.lift, r.theta);      // 爪高（mm）：AI 按它压住油门（a_limit(y)）
}

// ================= AI 对战：把场上态势打包给 AI =================

/** AI 每个决策周期调用一次（不是每个物理步）：现在场上什么样 */
function aiScan() {
  const r = robots[aiIndex];
  if (!r || !elements || !scoring) return null;
  const me = r.alliance, opp = me === 'red' ? 'blue' : 'red';
  const toggles = toggleSys ? toggleSys.states() : {};
  // ---- 元素 ----
  const els = [], byId = new Map();
  for (const e of elements.list) {
    if (!e.body || e.state === EL_HELD) continue;
    elements.axisOf(e, _ax);
    const x = _ax.x * 1000, y = -_ax.z * 1000;
    let inLoader = false, oppLoader = false;
    for (const lb of loaderBoxes) {
      if (_ax.x < lb.b.x0 || _ax.x > lb.b.x1 || _ax.z < lb.b.z0 || _ax.z > lb.b.z1 || _ax.y > lb.b.h) continue;
      inLoader = true;
      if (lb.alliance !== me) oppLoader = true;           // 对方 Loader 里的按规则拿不了
      break;
    }
    const it = {
      id: e.idx, kind: e.kind, colors: e.colors || '', x, y, h: _ax.y * 1000,
      upright: Math.abs(_ax.ay) > 0.82,                   // 立着（和抓取的姿态门槛一致）
      free: e.state === EL_FREE, inLoader, oppLoader,
    };
    els.push(it);
    byId.set(it.id, it);
  }
  // ---- Goal（含当前堆了几个、属于哪个象限）----
  const results = scoring.goalResults();
  const zoneOf = new Map(results.map((g) => [g.goal.id, g.zone]));
  const placedOf = new Map(results.map((g) => [g.goal.id, g.placed.length]));
  const goals = cfg.field.goals.map((g) => {
    const zone = zoneOf.get(g.id) || 'mid';
    const tg = zone === 'mid' ? null : toggles[zone];
    const count = placedOf.get(g.id) || 0;
    return { id: g.id, x: g.pos[0], y: g.pos[1], topMm: goalShape(cfg.field, g).H * 1000, zone,
      owner: tg === 'red' || tg === 'blue' ? tg : null, count, full: count >= 3 };
  });
  // ---- 每个象限里「可见的黄色 Pin 半」数量：翻 Toggle 能抢到多少分 ----
  const yellowIn = {};
  for (const gr of results) {
    let n = 0;
    for (const h of gr.halves) if (h.visible && h.color === 'Y') n++;
    yellowIn[gr.zone] = (yellowIn[gr.zone] || 0) + n;
  }
  const tgList = cfg.field.toggles.map((t) => {
    const st = toggles[t.id] || null;
    const yh = yellowIn[t.id] || 0;
    return { id: t.id, x: t.pos[0], y: t.pos[1], state: st, yellowHalves: yh, oppHalves: st === opp ? yh : 0 };
  });
  // ---- 两辆车 ----
  const selfIdx = aiIndex, humanIdx = aiIndex === 0 ? 1 : 0;
  senseRobot(r);
  const s = runnerSense;
  const heldIdx = r.held ? (elements.bodyEls.get(r.held.body.handle) || []) : [];
  let heldPin = 0, heldCup = 0, heldColors = '';
  for (const i of heldIdx) { const e = elements.list[i]; if (!e) continue; if (e.kind === 'pin') { heldPin++; heldColors = e.colors; } else heldCup++; }
  const other = robots[humanIdx];
  let oppRobot = null;
  if (other) {
    other.body.translation(_t); other.body.linvel(_v);
    oppRobot = { x: _t.x * 1000, y: -_t.z * 1000, vx: _v.x * 1000, vy: -_v.z * 1000 };
  }
  // ---- 障碍（给 A* 用）：Goal、对手、Loader ----
  const obstacles = cfg.field.goals.map((g) => ({ x: g.pos[0], y: g.pos[1], r: 250 }));
  for (const l of cfg.field.loaders) obstacles.push({ x: l.pos[0], y: l.pos[1], r: 220 });
  if (oppRobot) obstacles.push({ x: oppRobot.x, y: oppRobot.y, r: 460 });
  // ---- 比分、象限归属、时间 ----
  const sc = scoring.score || { red: { total: 0 }, blue: { total: 0 } };
  let owned = 0;
  for (const id of Object.keys(toggles)) if (toggles[id] === me) owned++;
  let redMid = 0, blueMid = 0;
  for (let i = 0; i < robots.length; i++) if (robotZone[i] && robotZone[i].inMidfield) { if (robots[i].alliance === 'red') redMid++; else blueMid++; }
  const timeLeft = matchTimeLeft();
  return {
    t: simTime, self: {
      x: s.x, y: s.y, h: s.h, clawY: s.clawH, heldPin, heldCup, heldColors,
      held: { pin: heldPin, cup: heldCup }, inMidfield: !!(robotZone[selfIdx] && robotZone[selfIdx].inMidfield),
    },
    oppRobot, elements: els, byId, goals, toggles: tgList,
    score: { self: sc[me] ? sc[me].total : 0, opp: sc[opp] ? sc[opp].total : 0 },
    ownedQuadrants: owned, midOwner: redMid > blueMid ? 'red' : blueMid > redMid ? 'blue' : null,
    obstacles, timeLeft, endgame: !!(match && match.endgame),
  };
}

/** 手动阶段还剩多少秒（计时模式）；无限训练返回一个大数 */
function matchTimeLeft() {
  if (!match || !match.timed) return 999;
  if (match.phase === PHASE.DRIVER) return Math.max(0, cfg.match.driver - match.t);
  return match.phase < PHASE.DRIVER ? 999 : 0;
}

/** AI 的每个物理步：决策（内部按难度节流）→ 和人一样的指令接口 */
function runAi() {
  const r = robots[aiIndex];
  if (!r) return;
  senseRobot(r);
  ai.step(dt, runnerSense, aiOut);
  r.setDrive(aiOut.left, aiOut.right);
  r.setLiftCommand(aiOut.lift);
  r.setArmCommand(0, aiOut.armL || 0); r.setArmCommand(1, aiOut.armR || 0);
  if (aiOut.claw >= 0 && r.clawTarget !== aiOut.claw) r.setClawTarget(aiOut.claw);
}

/** AI 的状态发给主线程（HUD 上的小标签）：最多每 0.4 秒一次 */
function aiPost(st) {
  const now = performance.now();
  if (now - aiStateT < 400) return;
  aiStateT = now;
  self.postMessage({ type: 'aiState', state: st });
}

/** 自动阶段每个物理步：执行器 → 车（和手动驾驶同一套指令接口） */
function runAuton() {
  for (let i = 0; i < runners.length; i++) {
    const run = runners[i];
    if (!run) continue;
    const r = robots[i];
    senseRobot(r);
    run.step(dt, runnerSense, runnerOut);
    r.setDrive(runnerOut.left, runnerOut.right);
    r.setLiftCommand(runnerOut.lift);
    r.setArmCommand(0, runnerOut.armL || 0); r.setArmCommand(1, runnerOut.armR || 0);
    if (runnerOut.claw >= 0 && r.clawTarget !== runnerOut.claw) r.setClawTarget(runnerOut.claw);
    const done = run.done;
    const seen = runnerSeen[i] || (runnerSeen[i] = [-1, false]);
    if (seen[0] !== run.line || seen[1] !== done) {
      seen[0] = run.line; seen[1] = done;
      self.postMessage({ type: 'autonLine', i, line: run.line, done, t: run.t });
    }
  }
}

/** 操控延迟：第 i 辆车当前的输入入队，返回 feel.inputDelay 秒之前的那一份（缓冲最多 HIST 步） */
function delayedInput(i, cur) {
  const h = manHist[i];
  const e = h.buf[h.head];
  e.left = cur.left; e.right = cur.right; e.driveMode = cur.driveMode; e.lift = cur.lift; e.armL = cur.armL; e.armR = cur.armR;
  e.clawToggle = cur.clawToggle; e.clawOpen = cur.clawOpen; e.clawClose = cur.clawClose;
  h.head = (h.head + 1) % HIST;
  if (h.n < HIST) h.n++;
  const lag = Math.min(h.n - 1, HIST - 1, Math.round(inputDelayFor(i) * hz));
  return h.buf[((h.head - 1 - lag) % HIST + HIST) % HIST];
}

/** 手动输入 → 机器人（每辆车用自己玩家的输入）：比赛状态机决定是否锁定（自动阶段由自动程序控制；间隔、0:00 之后失能） */
function applyManual() {
  const allow = !match || match.manualAllowed();
  for (let i = 0; i < robots.length; i++) {
    if (i === aiIndex) { robots[i].enabled = !match || match.robotEnabled(); continue; }   // AI 那辆车由 runAi 控制
    const r = robots[i];
    r.enabled = !match || match.robotEnabled();
    // 操控延迟：每个物理步把当前输入存进环形缓冲，取 inputDelay 秒之前的那一份用（所有操控一起晚）
    const inp = delayedInput(i, inputs[i]);
    // 底盘惯性：指令一阶滞后（推杆推出 / 松开 / 换向，车要过一会儿才完全跟上）
    const md = manDrive[i];
    const inertia = driveInertiaFor(i);
    const a = inertia > 0 ? 1 - Math.exp(-dt / inertia) : 1;
    md.l += ((allow ? inp.left : 0) - md.l) * a;
    md.r += ((allow ? inp.right : 0) - md.r) * a;
    if (Math.abs(md.l) < 1e-3) md.l = 0;
    if (Math.abs(md.r) < 1e-3) md.r = 0;
    if (allow) {
      r.setDrive(md.l, md.r, inp.driveMode);
      r.setLiftCommand(inp.lift);
      const TA = r.cfg.robot.lift.toggleArm, ak = TA && TA.manualPct ? TA.manualPct / 100 : 1;   // 手动转臂慢一点（队伍要求）
      r.setArmCommand(0, inp.armL * ak); r.setArmCommand(1, inp.armR * ak);
    } else if (!match.inAuton()) {
      r.setDrive(0, 0);
      r.setLiftCommand(0);
      r.setArmCommand(0, 0); r.setArmCommand(1, 0);
    }
    r.setClawToggle(inp.clawToggle, allow);
    r.setClawOpenClose(inp.clawOpen, inp.clawClose, allow);
    r.setClawSoft(inp.clawSoft, allow);
  }
}

// 碰撞事件回调（预分配）：一方是车的碰撞体或被抓着的元素，另一方是元素 → 那个元素（所在的单元）记为「玩家碰过」
function onCollision(h1, h2, started) {
  if (!started) return;
  if (robotColliders.has(h1) || elements.isHeldCollider(h1)) elements.markTouched(h2);
  if (robotColliders.has(h2) || elements.isHeldCollider(h2)) elements.markTouched(h1);
}

/** 有元素消失了：注销它们的回传 id（留给以后生成的新元素复用），通知主线程拿掉外观 */
function onDespawned() {
  for (let i = 0; i < despawnOut.length; i++) unregister(despawnOut[i]);
  self.postMessage({ type: 'despawned', ids: despawnOut.slice() });
  if (scoring) scoring.mark('all');
}

// 接触力事件回调（预分配，不新建闭包）
const forceStats = { n: 0, max: 0, last: null };
function onForceEvent(ev) {
  const F = ev.totalForceMagnitude() * forceScale;
  forceStats.n++; if (F > forceStats.max) forceStats.max = F;
  const f = ev.totalForce();                       // 只有超过阈值的撞击才有事件，这里的临时对象不影响性能
  elements.onContactForce(ev.collider1(), ev.collider2(), F, dt, f.x * forceScale, f.y * forceScale, f.z * forceScale);
}

// 升降臂 / 抓着的元素撞到锁定元素（运动学之间不检测碰撞，这里自己查）
function kinematicImpacts(r) {
  const n = r.impactParts();
  if (!n) return;
  r.body.translation(_t);
  elements.checkKinematicImpacts(r.impact, n, _t.x, _t.z);
}

// 车进出 Midfield（计分事件）；车是否接触围栏（AWP 条件，HUD 实时进度）每 6 步查一次
const _px = new Float64Array(8), _py = new Float64Array(8);
function robotZones() {
  const perim = (++zoneTick % 6) === 0;
  for (let i = 0; i < robots.length; i++) {
    const z = robotZone[i];
    const n = robots[i].footprintPolygon(_px, _py);
    const inside = polygonTouchesMidfield(cfg.field, _px, _py, n);
    if (inside !== z.inMidfield) {
      z.inMidfield = inside;
      if (scoreFinal) scoring.mark('midfield');   // 比赛中的实时比分不算 Midfield 里的车，进出不用重算
    }
    if (perim) {
      const tp = robots[i].touchingPerimeter(field.walls);
      if (tp !== z.touchingPerimeter) { z.touchingPerimeter = tp; scoring.mark('robot'); }
    }
  }
}

function refreshPerimeter() {
  for (let i = 0; i < robots.length; i++) robotZone[i].touchingPerimeter = robots[i].touchingPerimeter(field.walls);
}

// ================= 8.2 比赛流程的物理判定 =================

// 自动阶段越线（8.2 第 2 步）：车接触对方一侧的地胶（车轮 / 车身与地面的接触点在对方一侧），或接触位于对方一侧的元素
const _vio = { hit: false, body: null, opp: '' };
const floorManCb = (m) => {
  const n = m.numSolverContacts();
  for (let k = 0; k < n; k++) {
    const p = m.solverContactPoint(k, _pt);
    if (p && autonSide(cfg.field, p.x * 1000, -p.z * 1000) === _vio.opp) { _vio.hit = true; return; }
  }
};
const floorCb = (other) => {
  if (_vio.hit) return;
  const c = world.getCollider(other);
  const p = c && c.parent();
  if (!p || p.handle !== _vio.body.handle) return;
  world.narrowPhase.contactPair(field.floor.handle, other, world.bodies, floorManCb);
};

function robotCrossed(r) {
  const opp = r.alliance === 'red' ? 'blue' : 'red';
  _vio.hit = false; _vio.body = r.body; _vio.opp = opp;
  world.narrowPhase.contactPairsWith(field.floor.handle, floorCb);
  if (_vio.hit) return true;
  r.body.translation(_t);
  const list = elements.list;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!e.body || e.state === EL_HELD) continue;
    elements.axisOf(e, _ax);
    if (Math.abs(_ax.x - _t.x) > 0.6 || Math.abs(_ax.z - _t.z) > 0.6) continue;
    if (autonSide(cfg.field, _ax.x * 1000, -_ax.z * 1000) !== opp) continue;
    if (r.touchesColliders(e.colliders)) return true;
    if (e.state === EL_LOCKED && r.liftOverlaps(e.colliders)) return true;
  }
  return false;
}

/**
 * 自动阶段出了自己的起点象限（队伍要求的规则：整个自动阶段车的任何部分都不能超出开局那个象限，角度随便转）。
 * 用水平投影（底盘 + 升降前伸 + 车尾铝件，同 5.5「车的任何部分」）的四个角判断；压在两条对角线的胶带上不算出界。
 */
const _qx = [0, 0, 0, 0], _qy = [0, 0, 0, 0];
function outOfStartQuadrant(r) {
  const q = (r.start && r.start.quadrant) || null;
  if (!q) return false;
  const tol = cfg.field.tape.width / 2;
  const n = r.footprintPolygon(_qx, _qy);
  for (let k = 0; k < n; k++) {
    const d1 = (_qx[k] + _qy[k]) / Math.SQRT2, d2 = (_qx[k] - _qy[k]) / Math.SQRT2;   // 到 y = -x、y = x 两条对角线的有符号距离
    let out;
    if (q === 'W') out = d1 > tol || d2 > tol;
    else if (q === 'E') out = -d1 > tol || -d2 > tol;
    else if (q === 'N') out = d2 > tol || -d1 > tol;
    else out = d1 > tol || -d2 > tol;            // S
    if (out) return true;
  }
  return false;
}

function autonLineCheck() {
  for (let i = 0; i < robots.length; i++) {
    const r = robots[i];
    if (match.violation[r.alliance]) continue;
    if (!robotCrossed(r) && !outOfStartQuadrant(r)) continue;
    match.violation[r.alliance] = true;           // 后果：Auto Bonus 判给对方，本方失去 AWP 资格
    r.violation = true;
    scoring.mark('robot');
    self.postMessage({ type: 'violation', alliance: r.alliance });
  }
}

// Endgame：Midfield 投影内的车高度超过 18" → HUD 警告（不扣分、不判罚）
function endgameHeightCheck() {
  let warn = false;
  if (match.endgame) {
    for (let i = 0; i < robots.length; i++) {
      if (robotZone[i].inMidfield && robots[i].heightMm() > cfg.match.heightLimit) { warn = true; break; }
    }
  }
  match.heightWarn = warn;
}

/** 宽限期：全部静止（所有动态刚体都在休眠或速度很小） */
function allStill() {
  const L = cfg.match.stillLinear * cfg.match.stillLinear, A = cfg.match.stillAngular * cfg.match.stillAngular;
  for (let k = 0; k < activeCount; k++) {
    const en = entries[activeIds[k]];
    if (!en) continue;
    const b = en.body;
    if (!b.isDynamic() || b.isSleeping()) continue;
    b.linvel(_v); b.angvel(_w);
    if (_v.x * _v.x + _v.y * _v.y + _v.z * _v.z > L || _w.x * _w.x + _w.y * _w.y + _w.z * _w.z > A) return false;
  }
  return true;
}

function onPhase(phase, prev) {
  if (phase === PHASE.GRACE) for (const r of robots) { r.setDrive(0, 0); r.setLiftCommand(0); }
  // AI 接管手动阶段：进手动阶段时重新开始决策（自动阶段 AI 跑的是自己的自动程序）
  if (ai && (phase === PHASE.DRIVER || phase === PHASE.FREE) && robots[aiIndex]) { senseRobot(robots[aiIndex]); ai.begin(runnerSense); }
  if (phase === PHASE.AUTON) startAuton();
  else if (runners.length) { runners = []; for (const r of robots) { r.setDrive(0, 0); r.setLiftCommand(0); } }
  if (stats) {
    const timing = phase === PHASE.AUTON || phase === PHASE.DRIVER;
    stats.phase(timing, timing || phase === PHASE.GRACE, simTime);
  }
  self.postMessage({ type: 'phase', phase, prev, simTime });
}

/** 自动阶段结束（8.2 第 3 步）：全场完整计算作为正式结果，结算 Auto Bonus（12.3）和 AWP（12.4） */
function autonEnd() {
  for (const r of robots) { r.setDrive(0, 0); r.setLiftCommand(0); }
  refreshPerimeter();
  scoreFormal = true;                              // 正式结算按真实状态（含 Midfield 里的车）
  scoring.mark('all');
  const chk = scoring.fullCheck('自动阶段结束');   // 与增量结果比对，不一致时控制台报错
  const state = scoring.state;
  const noMid = evaluateField(scoring.G, cfg.field, state, { excludeMidfield: true });
  const bonus = autonomousBonus(noMid.score, match.violation);
  const awp = {
    red: awpCheck(cfg.field, chk.full.goals, state, 'red'),
    blue: awpCheck(cfg.field, chk.full.goals, state, 'blue'),
  };
  scoreFormal = false;                             // 回到实时比分（不算 Midfield 里的车）
  scoring.mark('all');
  scoring.update(true);
  const result = {
    bonus, violation: { red: match.violation.red, blue: match.violation.blue },
    awp: { red: { ok: awp.red.ok, conds: awp.red.conds }, blue: { ok: awp.blue.ok, conds: awp.blue.conds } },
    scoreNoMid: { red: noMid.score.red.total, blue: noMid.score.blue.total },
    same: chk.same,
  };
  self.postMessage({ type: 'autonResult', result });
  setTimeout(postScore, 0);                      // HUD 加上 Auto Bonus、AWP 冻结为正式结果
  return result;
}

/** 比赛结束（8.2 第 8 步）：锁定最终状态，全场完整计算作为正式结果（与增量结果比对） */
function matchEnd() {
  refreshPerimeter();
  scoreFinal = true;                               // 比赛结束：这时才把 Midfield 里的车算进来（之后比分保持正式结果）
  scoring.mark('all');
  const chk = scoring.fullCheck('比赛结束');
  const s = chk.full.score;
  const a = match.autonResult;
  const bonus = a ? a.bonus : { red: 0, blue: 0 };
  const side = (o, b) => ({
    pinHalves: o.pinHalves, pinPts: o.pinPts, owned: o.owned, ownedPts: o.ownedPts,
    midfieldRobots: o.midfieldRobots, midfieldPts: o.midfieldPts, autoBonus: b, total: o.total + b,
  });
  const result = {
    red: side(s.red, bonus.red), blue: side(s.blue, bonus.blue),
    autonOn: match.autonOn, awp: a ? a.awp : null, violation: a ? a.violation : null,
    toggles: scoring.state.toggles, same: chk.same,
  };
  const own = robots[0] ? robots[0].alliance : 'red';
  result.alliance = own;
  if (skills) { result.skills = skills.kind; result.pool = skills.pool ? { ...skills.pool } : null; }
  result.players = robots.length;                  // 双人模式：赛后总结显示胜负
  result.stats = stats ? stats.summary(result[own].total) : null;
  self.postMessage({ type: 'matchResult', result });
  setTimeout(postScore, 0);
  return result;
}

/** 计分用的场上状态（GPS mm），只在计分事件发生时调用 */
function scoringState() {
  const els = [];
  const ax = { x: 0, y: 0, z: 0, ax: 0, ay: 1, az: 0 };
  for (const e of elements.list) {
    if (!e.body) continue;
    elements.axisOf(e, ax);
    els.push({ id: e.id, kind: e.kind, colors: e.colors, x: ax.x * 1000, y: -ax.z * 1000, h: ax.y * 1000, ax: ax.ax, ay: -ax.az, ah: ax.ay });
  }
  return {
    elements: els,
    toggles: toggleSys ? toggleSys.states() : {},
    robots: robots.map((r, i) => ({
      alliance: r.alliance,
      inMidfield: (scoreFormal || scoreFinal) && robotZone[i] ? robotZone[i].inMidfield : false,
      touchingPerimeter: robotZone[i] ? robotZone[i].touchingPerimeter : false, violation: !!r.violation,
    })),
  };
}

/**
 * 把计分结果发给主线程（HUD）：总分、分项、Toggle 状态、AWP 进度。
 * 自动阶段结束后：加上 Auto Bonus，AWP 显示自动阶段结束时的正式结果。
 */
function postScore() {
  if (!scoring || !scoring.score) return;
  const st = scoring.state;
  const score = scoring.score;
  const a = match && match.autonResult;
  let awp;
  if (a) {
    awp = a.awp;
    score.red.autoBonus = a.bonus.red; score.blue.autoBonus = a.bonus.blue;
  } else {
    awp = {};
    const goals = scoring.goalResults();
    for (const al of ['red', 'blue']) {
      const res = awpCheck(cfg.field, goals, st, al);
      awp[al] = { ok: res.ok, conds: res.conds };
    }
  }
  self.postMessage({ type: 'score', score, toggles: st.toggles, awp, awpFinal: !!a, final: scoreFinal, version: scoring.version, simTime });
}

// 只收集醒着且位姿确实有变化的刚体
function collectDirty() {
  const eps = cfg.physics.poseEpsilon;
  for (let k = 0; k < activeCount; k++) {
    const id = activeIds[k];
    const en = entries[id];
    if (!en) continue;
    const b = en.body;
    if (b.isSleeping() || b.isFixed()) continue;
    readPose(en, id);
    const o = id * 7;
    if (Math.abs(curPose[o] - sentPose[o]) > eps || Math.abs(curPose[o + 1] - sentPose[o + 1]) > eps ||
        Math.abs(curPose[o + 2] - sentPose[o + 2]) > eps || Math.abs(curPose[o + 3] - sentPose[o + 3]) > eps ||
        Math.abs(curPose[o + 4] - sentPose[o + 4]) > eps || Math.abs(curPose[o + 5] - sentPose[o + 5]) > eps ||
        Math.abs(curPose[o + 6] - sentPose[o + 6]) > eps) {
      markDirty(id);
    }
  }
}

/**
 * 撞击检测（碰撞声音）：每个 tick 比较会动的动态刚体的线速度，突变超过 IMPACT_DV 就算一次撞击。
 * 自由落体每个 tick 只加 g·Δt（不到 0.2 m/s），开车加减速也远小于阈值，所以只有真的撞上东西才会触发。
 * 运动学刚体（抓着的、锁定在堆叠里的）、刚醒 / 刚传送的（没有上一个 tick 的速度）不算；开局 0.5 秒内不报（元素落稳）。
 * 一个 tick 最多报 6 个，发一条 'impacts' 消息：[材质种类, 速度变化, x, z] × n。
 */
function detectImpacts() {
  let n = 0;
  impactBodies.clear();
  for (let k = 0; k < activeCount; k++) {
    const id = activeIds[k];
    const en = entries[id];
    if (!en) continue;
    const b = en.body;
    if (!b.isDynamic() || b.isSleeping()) { velSeen[id] = 0; continue; }
    const v = b.linvel(_v);
    const o = id * 3;
    if (velSeen[id] && simTime > 0.5 && !impactBodies.has(b.handle)) {
      const dv = Math.hypot(v.x - velPrev[o], v.y - velPrev[o + 1], v.z - velPrev[o + 2]);
      const thr = IMPACT_DV[en.kind];
      if (thr && dv > thr && n < 6) {
        impactBodies.add(b.handle);                 // 同一个组合刚体（Pin + Cup 单元）只报一次
        const t = b.translation(_t);
        impactOut[n * 4] = en.kind === 'robot' ? 0 : en.kind === 'toggle' ? 2 : 1;
        impactOut[n * 4 + 1] = dv;
        impactOut[n * 4 + 2] = t.x;
        impactOut[n * 4 + 3] = t.z;
        n++;
      }
    }
    velPrev[o] = v.x; velPrev[o + 1] = v.y; velPrev[o + 2] = v.z;
    velSeen[id] = 1;
  }
  if (n) self.postMessage({ type: 'impacts', list: impactOut.slice(0, n * 4) });
}

// ---- 发快照 ----
function sendSnapshot(steps) {
  if (poolCount === 0) return;                  // 缓冲都在主线程手里：保留脏标记，下次再发
  const f = pool[--poolCount];
  pool[poolCount] = null;
  let o = SNAP.HEADER;
  const n = dirtyCount;
  for (let i = 0; i < n; i++) {
    const id = dirtyList[i];
    const p = id * 7;
    f[o] = id;
    for (let j = 0; j < 7; j++) { f[o + 1 + j] = curPose[p + j]; sentPose[p + j] = curPose[p + j]; }
    o += SNAP.STRIDE;
    dirty[id] = 0;
  }
  dirtyCount = 0;
  const hi = Math.fround(simTime);
  f[SNAP.SIM_HI] = hi;
  f[SNAP.SIM_LO] = simTime - hi;
  f[SNAP.COUNT] = n;
  f[SNAP.STEPS] = steps;
  f[SNAP.STEP_MS] = stepMsAvg;
  f[SNAP.TIMESCALE] = timeScale;
  f[SNAP.PAUSED] = paused ? 1 : 0;
  f[SNAP.HZ] = hz;
  let intake = 0;
  for (let i = 0; i < robots.length; i++) {
    if (robots[i].intakeOn && !robots[i].held) intake |= 1 << i;
    robots[i].writeState(f, robotBlock(i));
    const aa = robots[i].armAngle;
    if (aa && i < 2) { f[SNAP.ARMS + i * 2] = aa[0]; f[SNAP.ARMS + i * 2 + 1] = aa[1]; }
  }
  f[SNAP.INTAKE] = intake;
  if (match) match.writeHeader(f, SNAP.MATCH); else f[SNAP.MATCH] = -1;
  transferList[0] = f.buffer;
  self.postMessage(f, transferList);
}

// ---- 主线程转回的缓冲：回收 + 读输入 ----
function onBufferReturned(f) {
  pool[poolCount++] = f;
  const b = inputOffset;
  const seq = f[b + INPUT_FIELDS.SEQ];
  if (seq === lastInputSeq || seq === 0) return;
  lastInputSeq = seq;
  // 双人模式：P2 的输入在输入区偏移 INPUT2 处（单人模式时主线程不写，全是 0）
  for (let i = 0; i < 2; i++) {
    const c = b + (i === 0 ? 0 : INPUT2), inp = inputs[i], seen = inputSeens[i];
    inp.left = f[c + INPUT_FIELDS.LEFT];
    inp.right = f[c + INPUT_FIELDS.RIGHT];
    { const dm = f[c + INPUT_FIELDS.DRIVE_MODE] | 0; inp.driveMode = dm > 0 ? dm - 1 : -1; }
    inp.lift = f[c + INPUT_FIELDS.LIFT];
    inp.clawToggle = f[c + INPUT_FIELDS.CLAW_TOGGLE];
    inp.clawOpen = f[c + INPUT_FIELDS.CLAW_OPEN];
    inp.clawClose = f[c + INPUT_FIELDS.CLAW_CLOSE];
    inp.clawSoft = f[c + INPUT_FIELDS.CLAW_SOFT];
    inp.armL = f[c + INPUT_FIELDS.ARM_L] || 0;
    inp.armR = f[c + INPUT_FIELDS.ARM_R] || 0;
    inp.loadSeq = f[c + INPUT_FIELDS.LOAD_SEQ];
    inp.loadMode = f[c + INPUT_FIELDS.LOAD_MODE] | 0;
    inp.upright = f[c + INPUT_FIELDS.UPRIGHT];
    inp.uprightEls = f[c + INPUT_FIELDS.UPRIGHT_ELS];
    inp.cont = f[c + INPUT_FIELDS.CONTINUE];
    // 「按一下」的动作：切换装填状态、一键扶正（车身 / 元素）、按键继续（驾驶、升降、钩爪在每个物理步里由 applyManual 处理）
    const r = robots[i];
    if (inp.loadSeq !== seen.loadSeq) {
      seen.loadSeq = inp.loadSeq;
      if (r) setLoadMode(r.alliance, inp.loadMode);
    }
    if (inp.upright !== seen.upright) { seen.upright = inp.upright; if (r) uprightCar(i); }
    if (inp.uprightEls !== seen.uprightEls) { seen.uprightEls = inp.uprightEls; if (r) uprightNearby(i); }
    if (inp.cont !== seen.cont) { seen.cont = inp.cont; if (match) match.pressContinue(); }
  }
}

function toast(key, bad, vars) { self.postMessage({ type: 'toast', key, bad: !!bad, vars: vars || null }); }

/**
 * 一键扶正（队伍要求）：**把车从翻倒状态切回正常可行驶** —— 在原地扶正：位置（x / z）和朝向保留，
 * 侧倾 / 翻滚清零、速度清零、升降回最低位，抓着的元素跟着回到钩爪里。
 * 车身本来就基本正着（倾角 < UPRIGHT_TILT_DEG）时不动它，只提示 —— 正常开车时误按不会突然停车 / 掉升降。
 */
function uprightCar(i) {
  const r = robots[i];
  if (!r) return;
  const tilt = r.tiltDeg();
  if (tilt < UPRIGHT_TILT_DEG) { toast('upright.car.none', false); return; }
  r.rightSelf();
  readPose(entries[robotIds[i]], robotIds[i]);    // 立刻把新位姿回传，渲染不用等下一拍
  markDirty(robotIds[i]);
  toast('upright.car.done', false);
}

/**
 * 扶正元素（队伍要求）：把车附近的动态元素扶成竖直。
 * 只动「躺得太斜、已经抓不起来」的 —— 阈值用 claw.grabMaxTiltDeg（现在抓取也有这个门槛，
 * 超过就抓不起来，所以这个键正好用来把它们立回来）。站着的、堆叠里锁定的、抓着的都不动。
 * 水平位置不动，高度不够就抬到能立住的高度。
 */
function uprightNearby(i) {
  const r = robots[i];
  if (!elements || !r) return;
  r.body.translation(_t);
  const rr = UPRIGHT_RADIUS * UPRIGHT_RADIUS;
  const cosLim = Math.cos((cfg.robot.claw.grabMaxTiltDeg == null ? 35 : cfg.robot.claw.grabMaxTiltDeg) * Math.PI / 180);
  let n = 0;
  for (const e of elements.list) {
    if (!e.body) continue;
    const a = elements.axisOf(e, _ax);
    const dx = a.x - _t.x, dz = a.z - _t.z;
    if (dx * dx + dz * dz > rr) continue;         // 不在车附近
    if (Math.abs(a.ay) >= cosLim) continue;       // 已经基本立着，不动
    if (elements.upright(e)) n++;
  }
  toast(n ? 'upright.els.done' : 'upright.els.none', false, { n });
}

/**
 * 自动装填（队伍要求：手动装填已删除）：往本方每个空着的 Loader 里补一组 Cup + Pin。
 * 只在允许装填的阶段（手动阶段 / 无限训练）刷新，间隔 matchLoad.interval 秒（默认 10s）。
 * Loader 里有东西就跳过那一处；补什么样的一组由 loadMode[联盟] 决定（键盘 1–4 / 手柄十字键，两个玩家各管自己的）；
 * 开局还没按过 1–4 时，P1 按单人模式设置页里每个 Loader 的设置补（loadCustom）。
 */
function autoLoad() {
  if (!loader || !match || !robots[0]) return;
  if (!match.loadAllowed()) return;
  // 场上每支有车的联盟各自装填（双人模式红蓝两方都补）
  for (const alliance of ['red', 'blue']) {
    if (!robots.some((r) => r.alliance === alliance)) continue;
    for (const b of loader.mine(alliance)) {
      if (loader.occupied(b)) continue;
      const custom = loadCustom[alliance] && loadCustom[alliance][b.loader.id];
      const pinColors = skills ? skillsPin() : undefined;
      if (pinColors === null) return;             // Skills 的 Match Load 用完了
      const res = loader.fill(b, custom || loadMode[alliance], canRegister(2), pinColors);
      if (!res.ok) return;                        // 刚体数到上限了，这一轮先不生成
      if (skills && skills.pool) { skills.pool[pinColors]--; skills.pool.cups--; postSkillsPool(); }
      self.postMessage({ type: 'spawned', items: res.els.map((e) => ({ id: e.id, kind: e.kind, colors: e.colors, cupUp: e.cupUp })) });
    }
  }
}

/** Skills：下一组用哪种 Pin（按设置的先后顺序，先用完一种再换另一种）；用完了（或 Cup 没了）返回 null */
function skillsPin() {
  const p = skills.pool;
  if (!p) return skills.order[0];                 // 训练：不限量
  if (p.cups <= 0) return null;
  for (const c of skills.order) if (p[c] > 0) return c;
  return null;
}
function postSkillsPool() { self.postMessage({ type: 'skillsPool', pool: skills && skills.pool ? { ...skills.pool } : null }); }

/**
 * 切换某一方的装填状态（1–4）：记下来，并且**立刻把本方 Loader 里还没被拿走的那一组换成新样式**
 * —— 不用等下一次 10 秒刷新（队伍要求：按了就能看到）。被抓着的、已经拿出来的不动。
 */
function setLoadMode(alliance, mode) {
  mode = Math.max(0, Math.min(3, mode | 0));
  loadMode[alliance] = mode;
  loadCustom[alliance] = null;                    // 设置页里的逐个 Loader 设置让位给按键选的装填状态
  self.postMessage({ type: 'loadMode', alliance, mode });
  if (!loader || !elements) return;
  for (const b of loader.mine(alliance)) {
    const els = loader.contents(b);
    if (!els.length) continue;
    // 拿掉旧的一组（连同它所在的刚体），换成新状态的一组
    despawnOut.length = 0;
    const bodies = new Set();
    for (const e of els) bodies.add(e.body);
    for (const body of bodies) elements.despawn(body, despawnOut);
    if (despawnOut.length) onDespawned();
    const res = loader.fill(b, mode, canRegister(2), skills ? els.find((e) => e.kind === 'pin')?.colors || skillsPin() || 'RY' : undefined);
    if (res.ok) self.postMessage({ type: 'spawned', items: res.els.map((e) => ({ id: e.id, kind: e.kind, colors: e.colors, cupUp: e.cupUp })) });
  }
  if (scoring) scoring.mark('all');
}

/**
 * 6.5 Preload：红方车带 1 个 Red/Yellow Pin，蓝方车带 1 个 Blue/Yellow Pin，开局时在钩爪里。
 * upChoice：'alliance'（默认，联盟色朝上）或 'yellow'。
 */
function spawnPreload(robot, alliance, upChoice) {
  const colors = alliance === 'blue' ? 'BY' : 'RY';
  const up = upChoice === 'yellow' ? 'Y' : colors[0];
  robot.alliance = alliance;
  const claw = robot.clawWorldNow(new Float64Array(7));
  const { body, rel } = elements.spawnHeldPin(colors, up, claw, cfg.robot.claw.preloadOffset / 1000);
  robot.attachHeld(body, rel);
}

/** 第 i 辆车放回起点。drop = true：无限训练「一键只把车放回起点（其他不动）」——抓着的元素留在原处 */
function resetRobot(i, start, drop) {
  const r = robots[i];
  if (!r) return;
  if (drop && match && match.phase !== PHASE.FREE) return;   // 计时模式里不能把车搬走
  if (drop) r.dropHeld();
  const s = start || r.start || cfg.start || cfg.field.startPositions['red-left'];
  r.placeAt(s.pos[0], s.pos[1], s.heading);
  r.setDrive(0, 0); r.setLiftCommand(0);
  readPose(entries[robotIds[i]], robotIds[i]);
  markDirty(robotIds[i]);
}

/** 8.3 自由摆放：只在无限训练里可用 */
function dragStart(id) {
  if (!elements || !match || match.phase !== PHASE.FREE) return;
  const en = entries[id];
  if (!en || (en.kind !== 'pin' && en.kind !== 'cup')) return;
  if (elements.drag) elements.dragEnd();
  elements.dragStart(en.index);
}

// 调试：给车身某点施加冲量（验收“全向轮能横滑、胶轮不横滑”用）
function debugImpulse(d) {
  const r = robots[0];
  r.debugImpulse(d.localPoint, d.impulse);
}

// 调试：读取物理状态
function probe() {
  const r = robots[0];
  const awake = [];
  for (let id = 0; id < entries.length; id++) {
    const e = entries[id];
    if (!e || e.body.isSleeping() || e.body.isFixed()) continue;
    const v = e.body.linvel(), w = e.body.angvel(), t = e.body.translation();
    awake.push({ id, kind: e.kind, index: e.index, v: +Math.hypot(v.x, v.y, v.z).toFixed(4), w: +Math.hypot(w.x, w.y, w.z).toFixed(3), pos: [+t.x.toFixed(3), +t.y.toFixed(4), +t.z.toFixed(3)], type: e.body.bodyType() });
  }
  const m = match ? { phase: match.phase, t: match.t, clock: match.clock(), violation: match.violation, endgame: match.endgame, heightWarn: match.heightWarn } : null;
  // AI 对战：AI 现在在干什么（调试 / 自动验收用）
  const a = ai ? { index: aiIndex, level: ai.diff.level, mode: ai.diff.mode, node: ai.node, plan: ai.plan ? ai.plan.id : null,
    lead: ai.diff.lead, loadMode: ai.loadMode, stuckT: +ai.stuckT.toFixed(2), scanned: !!ai.world,
    cands: ai.lastCands || null } : null;
  return { simTime, hz, stepsTotal, stepMsAvg, robot: r.debugState(), awake, forceStats, match: m, robotZone, ai: a, loadMode };
}
return {  };
});
