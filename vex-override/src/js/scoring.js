// 计分引擎（SPEC 第 12 节）
// ---------------------------------------------------------------
// 纯逻辑（不依赖 three / rapier），Worker 里用，也被 tests/ 里的单元测试直接调用。
// 计分只按第 12 节的几何规则判定（嵌套、可见、归属），不读「是否吸附」之类的标记（7.2）。
//
// 输入的场上状态（单位 mm，GPS 坐标，h 为离地高度）：
//   elements: [{ id, kind: 'pin'|'cup', colors, x, y, h, ax, ay, ah }]
//     ax/ay/ah：元素本体 +Y 轴在 GPS 坐标里的单位向量（ah = 竖直分量）
//     Pin：本体 +Y 那一半的颜色 = colors[0]，-Y 那一半 = colors[1]
//     Cup：本体 +Y 那一半 = 灰色（不透明）半，-Y 那一半 = 透明半
//   toggles: { N|E|S|W: 'red'|'blue'|'yellow'|null }（null = 未 set，按中性）
//   robots:  [{ alliance, inMidfield, touchingPerimeter, violation }]

// 依赖：js/field.js
VEX.define("js/scoring.js", ["js/field.js"], function () {
'use strict';
const { quadrantOf, inMidfield: pointInMidfield } = VEX.req("js/field.js");

const POINTS = { alliancePin: 5, ownedYellow: 10, midfieldRobot: 8, autoBonus: 12, autoBonusTie: 6 };
const AWP_DEFAULT = { minPins: 7, minGoals: 3, pinsPerGoal: 2 }; // SPEC 12.4（2.0 分两档，见 docs/RULE_DIFF.md）

/** 由配置算出计分用的几何常量（mm） */
function scoringGeometry(field, E) {
  const g = field.goal;
  return {
    pinHalf: E.pin.height / 2,
    flangeHalf: E.pin.flangeThickness / 2,
    cupHalf: E.cup.height / 2,
    cupR: E.cup.rimDiameter / 2,
    socketR: g.socketDiameter / 2,
    goals: field.goals.map((x) => ({ id: x.id, type: x.type, alliance: x.alliance, x: x.pos[0], y: x.pos[1], top: g.height[x.type] })),
  };
}

/** 某个 Goal 所在区域：'mid'（Midfield）或象限 N/E/S/W */
function goalZone(field, goal) {
  return pointInMidfield(field, goal.x, goal.y) ? 'mid' : quadrantOf(goal.x, goal.y);
}

// ---------------- 几何嵌套 ----------------

/**
 * Pin 与 Goal 是否嵌套（SC2：Pin 的一半越过 Goal 顶部开口平面）。
 * 返回 0 = 否；+1 / -1 = 插在里面的是 Pin 本体 +Y / -Y 那一半
 */
function nestPinGoal(G, pin, goal) {
  const lat = Math.hypot(pin.x - goal.x, pin.y - goal.y);
  if (lat > G.socketR) return 0;
  if (Math.abs(pin.ah) < 0.85) return 0;                   // 基本竖直
  const down = pin.ah > 0 ? -1 : 1;                         // 朝下那一半的符号
  // 朝下那一端的高度：不管哪一半朝下，都是中心往下半根（以前写成 pin.h + down·…，Pin 倒过来放（第二种颜色朝上）时算成了朝上那一端 → 永远不算 Placed）
  const tip = pin.h - G.pinHalf * Math.abs(pin.ah);
  if (tip >= goal.top - 1) return 0;                        // 没越过开口平面
  if (pin.h < goal.top - G.pinHalf) return 0;               // 整根掉进去了（物理上不可能）
  return down;
}

/**
 * Pin 与 Cup 是否嵌套：Pin 的一半越过 Cup 某一半的开口平面。
 * 返回 null；或 { cupHalf: ±1（Cup 本体 ±Y 半：+1 灰 / -1 透明）, pinHalf: ±1（Pin 哪一半在里面） }
 */
function nestPinCup(G, pin, cup) {
  const dx = pin.x - cup.x, dy = pin.y - cup.y, dh = pin.h - cup.h;
  const s = dx * cup.ax + dy * cup.ay + dh * cup.ah;          // 沿 Cup 轴
  const lx = dx - s * cup.ax, ly = dy - s * cup.ay, lh = dh - s * cup.ah;
  if (Math.hypot(lx, ly, lh) > G.cupR * 0.6) return null;
  if (Math.abs(pin.ax * cup.ax + pin.ay * cup.ay + pin.ah * cup.ah) < 0.8) return null;
  const as = Math.abs(s);
  // Pin 朝 Cup 那一端到 Cup 中心的距离 = |s| − pinHalf；越过开口平面：< cupHalf
  if (as - G.pinHalf >= G.cupHalf - 1) return null;
  if (as < G.cupHalf * 0.5) return null;
  const t = -(dx * pin.ax + dy * pin.ay + dh * pin.ah);
  return { cupHalf: s > 0 ? 1 : -1, pinHalf: t > 0 ? 1 : -1 };
}

// ---------------- 单个 Goal 的计分 ----------------

/**
 * 计算一个 Goal（及其上的整摞）的 Placed Pin 与每一半的得分。
 * els：候选元素（一般是这个 Goal 附近的元素）
 * 返回 { goal, zone, placed: [pin], halves: [{ pin, half, color, visible }] }
 */
function evaluateGoal(G, field, goal, els) {
  const pins = els.filter((e) => e.kind === 'pin');
  const cups = els.filter((e) => e.kind === 'cup');
  // 1) 插在 Goal 里的 Pin 半数
  const inGoal = [];
  for (const p of pins) { const h = nestPinGoal(G, p, goal); if (h) inGoal.push({ p, h }); }
  // 2) Pin–Cup 嵌套关系
  const nests = [];
  for (const p of pins) for (const c of cups) { const n = nestPinCup(G, p, c); if (n) nests.push({ p, c, cupHalf: n.cupHalf, pinHalf: n.pinHalf }); }
  const halfCount = new Map(); // `${cupId}:${half}` → Pin 半数
  for (const n of nests) { const k = n.c.id + ':' + n.cupHalf; halfCount.set(k, (halfCount.get(k) || 0) + 1); }

  const placed = new Set();
  // SC2 (a)：Pin 嵌套在 Goal 里，且这个 Goal 只装了 1 个 Pin 半
  if (inGoal.length === 1) placed.add(inGoal[0].p);
  // SC2 (a)：嵌套在一个 Cup 里，而这个 Cup 嵌套在另一个 Placed Pin 上；且该 Cup 的那一半只装了 1 个 Pin 半（迭代直到不再变化）
  let changed = true;
  while (changed) {
    changed = false;
    for (const n of nests) {
      if (placed.has(n.p)) continue;
      if ((halfCount.get(n.c.id + ':' + n.cupHalf) || 0) !== 1) continue;
      // 这个 Cup 另一半里有没有 Placed Pin
      const base = nests.find((m) => m.c === n.c && m.cupHalf !== n.cupHalf && placed.has(m.p));
      if (base) { placed.add(n.p); changed = true; }
    }
  }
  // SC3：每个 Placed Pin 的两半分别判定可见（不在任何 Cup 的不透明半里）
  const halves = [];
  for (const p of placed) {
    for (const half of [1, -1]) {
      const color = half === 1 ? p.colors[0] : p.colors[1];
      const covered = nests.some((n) => n.p === p && n.pinHalf === half && n.cupHalf === 1); // 灰色 = Cup 本体 +Y 半
      halves.push({ pin: p, half, color, visible: !covered });
    }
  }
  return { goal, zone: goalZone(field, goal), placed: [...placed], halves };
}

/** 一个 Goal 附近的元素（堆叠柱内），用于只重算受影响的那一个 Goal */
function elementsNearGoal(goal, elements, radius = 90) {
  return elements.filter((e) => Math.hypot(e.x - goal.x, e.y - goal.y) <= radius && e.h >= goal.top - 200);
}

// ---------------- 全场计分 ----------------

/**
 * 按 Goal 结果汇总分数。
 * opts.excludeMidfield：自动阶段结算（12.3：不含 Midfield 的车分）
 */
function tally(field, goalResults, state, opts = {}) {
  const out = {
    red: { pinHalves: 0, pinPts: 0, owned: 0, ownedPts: 0, midfieldRobots: 0, midfieldPts: 0, total: 0 },
    blue: { pinHalves: 0, pinPts: 0, owned: 0, ownedPts: 0, midfieldRobots: 0, midfieldPts: 0, total: 0 },
    perGoal: {},
  };
  // Midfield 里的车数（SC6 / SC5b）
  let redMid = 0, blueMid = 0;
  for (const r of state.robots || []) if (r.inMidfield) { if (r.alliance === 'red') redMid++; else blueMid++; }
  const midOwner = redMid > blueMid ? 'red' : blueMid > redMid ? 'blue' : null;
  for (const gr of goalResults) {
    const pg = { red: 0, blue: 0, placed: gr.placed.length, zone: gr.zone };
    for (const h of gr.halves) {
      if (!h.visible) continue;
      if (h.color === 'R') { out.red.pinHalves++; pg.red++; }
      else if (h.color === 'B') { out.blue.pinHalves++; pg.blue++; }
      else if (h.color === 'Y') {
        let owner = null;
        if (gr.zone === 'mid') owner = midOwner;
        else {
          const tg = state.toggles ? state.toggles[gr.zone] : null;
          owner = tg === 'red' || tg === 'blue' ? tg : null;   // 黄色或未 set（中性）→ 不得分
        }
        if (owner) { out[owner].owned++; pg[owner]++; }
      }
    }
    out.perGoal[gr.goal.id] = pg;
  }
  for (const a of ['red', 'blue']) {
    const o = out[a];
    o.pinPts = o.pinHalves * POINTS.alliancePin;
    o.ownedPts = o.owned * POINTS.ownedYellow;
    o.midfieldRobots = a === 'red' ? redMid : blueMid;
    o.midfieldPts = opts.excludeMidfield ? 0 : o.midfieldRobots * POINTS.midfieldRobot;
    o.total = o.pinPts + o.ownedPts + o.midfieldPts;
  }
  return out;
}

/** 每个象限的颜色（象限里 Alliance Goal 的颜色）：{ N: 'blue', E: 'blue', S: 'red', W: 'red' } */
function quadrantColors(field) {
  const out = {};
  for (const g of field.goals) if (g.alliance === 'red' || g.alliance === 'blue') out[quadrantOf(g.pos[0], g.pos[1])] = g.alliance;
  return out;
}

/**
 * Skills 计分（手册 RSC3，v2.2）：只有一支队（红方站位），分数全部记在 red 上，blue 恒为 0。
 *  - 红 / 蓝 Pin 半：各 5 分，但红半只在红色象限或 Midfield 的 Goal 里才算，蓝半只在蓝色象限或 Midfield 里才算（RSC3.1.a/b）
 *  - 黄 Pin 半：10 分。象限 Goal：那个象限的 Toggle set 成象限本身的颜色才算；Midfield Goal：有车结束在 Midfield 就算（RSC3.1.c）
 *  - 结束在 Midfield 的车：8 分
 *  没有 Auto Bonus、AWP。
 */
function tallySkills(field, goalResults, state, opts = {}) {
  const zero = () => ({ pinHalves: 0, pinPts: 0, owned: 0, ownedPts: 0, midfieldRobots: 0, midfieldPts: 0, total: 0 });
  const out = { red: zero(), blue: zero(), perGoal: {}, skills: true };
  const qc = quadrantColors(field);
  let mid = 0;
  for (const r of state.robots || []) if (r.inMidfield) mid++;
  for (const gr of goalResults) {
    const pg = { red: 0, blue: 0, placed: gr.placed.length, zone: gr.zone };
    const zc = gr.zone === 'mid' ? null : qc[gr.zone];
    for (const h of gr.halves) {
      if (!h.visible) continue;
      if (h.color === 'R' || h.color === 'B') {
        if (gr.zone === 'mid' || zc === (h.color === 'R' ? 'red' : 'blue')) { out.red.pinHalves++; pg.red++; }
      } else if (h.color === 'Y') {
        const own = gr.zone === 'mid' ? mid > 0 : !!(state.toggles && zc && state.toggles[gr.zone] === zc);
        if (own) { out.red.owned++; pg.red++; }
      }
    }
    out.perGoal[gr.goal.id] = pg;
  }
  const o = out.red;
  o.pinPts = o.pinHalves * POINTS.alliancePin;
  o.ownedPts = o.owned * POINTS.ownedYellow;
  o.midfieldRobots = mid;
  o.midfieldPts = opts.excludeMidfield ? 0 : mid * POINTS.midfieldRobot;
  o.total = o.pinPts + o.ownedPts + o.midfieldPts;
  return out;
}

/** 全场完整计算（自动阶段结束、比赛结束时各做一次，作为正式结果）；opts.skills：按 Skills 规则 */
function evaluateField(G, field, state, opts = {}) {
  const results = G.goals.map((goal) => evaluateGoal(G, field, goal, elementsNearGoal(goal, state.elements)));
  return { goals: results, score: opts.skills ? tallySkills(field, results, state, opts) : tally(field, results, state, opts) };
}

/** 12.3 Autonomous Bonus：比较双方得分（不含 Midfield 的车分）；违规则判给对方 */
function autonomousBonus(scoreNoMid, violation) {
  const r = scoreNoMid.red.total, b = scoreNoMid.blue.total;
  const bonus = { red: 0, blue: 0 };
  if (violation && (violation.red || violation.blue)) {
    if (violation.red && !violation.blue) bonus.blue = POINTS.autoBonus;
    else if (violation.blue && !violation.red) bonus.red = POINTS.autoBonus;
    return bonus;
  }
  if (r > b) bonus.red = POINTS.autoBonus;
  else if (b > r) bonus.blue = POINTS.autoBonus;
  else { bonus.red = POINTS.autoBonusTie; bonus.blue = POINTS.autoBonusTie; }
  return bonus;
}

/**
 * 12.4 AWP：自动阶段结束时全部满足才算达成。
 *  1. 本方至少 minPins 个 Placed Pin（有至少一半为本方得分；不计 Autonomous Line 对面象限里的）
 *  2. 至少 minGoals 个 Goal 各含至少 pinsPerGoal 个本方得分的 Pin（不计对面象限的 Goal）
 *  3. 本方车不接触围栏
 *  4. 自动阶段没有违规
 * 返回 { ok, conds: [{ ok, value, need }], ... }
 */
function awpCheck(field, goalResults, state, alliance, rules = AWP_DEFAULT) {
  const opp = alliance === 'red' ? 'blue' : 'red';
  const oppQuads = oppositeQuadrants(field, alliance);
  let pins = 0, goals = 0;
  const midOwner = midfieldOwner(state);
  for (const gr of goalResults) {
    if (oppQuads.has(gr.zone)) continue;
    let pinsHere = 0;
    for (const p of gr.placed) {
      let scores = false;
      for (const h of gr.halves) {
        if (h.pin !== p || !h.visible) continue;
        if (h.color === (alliance === 'red' ? 'R' : 'B')) scores = true;
        if (h.color === 'Y') {
          const owner = gr.zone === 'mid' ? midOwner : (state.toggles && (state.toggles[gr.zone] === 'red' || state.toggles[gr.zone] === 'blue') ? state.toggles[gr.zone] : null);
          if (owner === alliance) scores = true;
        }
      }
      if (scores) { pins++; pinsHere++; }
    }
    if (pinsHere >= rules.pinsPerGoal) goals++;
  }
  const robots = (state.robots || []).filter((r) => r.alliance === alliance);
  const touching = robots.some((r) => r.touchingPerimeter);
  const violation = robots.some((r) => r.violation);
  const conds = [
    { ok: pins >= rules.minPins, value: pins, need: rules.minPins },
    { ok: goals >= rules.minGoals, value: goals, need: rules.minGoals },
    { ok: !touching, value: touching ? 1 : 0, need: 0 },
    { ok: !violation, value: violation ? 1 : 0, need: 0 },
  ];
  void opp;
  return { ok: conds.every((c) => c.ok), conds };
}

function midfieldOwner(state) {
  let r = 0, b = 0;
  for (const x of state.robots || []) if (x.inMidfield) { if (x.alliance === 'red') r++; else b++; }
  return r > b ? 'red' : b > r ? 'blue' : null;
}

/** Autonomous Line 对面的象限（按象限里 Alliance Goal 的颜色） */
function oppositeQuadrants(field, alliance) {
  const set = new Set();
  for (const g of field.goals) {
    if (g.alliance !== 'neutral' && g.alliance !== alliance) set.add(quadrantOf(g.pos[0], g.pos[1]));
  }
  return set;
}

// ---------------- 事件驱动的增量计分 ----------------

/**
 * 增量计分器：只在事件发生时重算受影响的 Goal / 象限（12.2「事件驱动计分」）。
 * getState()：返回当前场上状态（元素位姿、Toggle、车）
 */
class ScoringEngine {
  constructor(field, E, getState, opts = {}) {
    this.field = field;
    this.skills = !!opts.skills;     // Skills 规则计分（见 tallySkills）
    this.G = scoringGeometry(field, E);
    this.getState = getState;
    this.cache = new Map();   // goalId → evaluateGoal 结果
    this.dirty = new Set(this.G.goals.map((g) => g.id));
    this.state = null;
    this.score = null;
    this.version = 0;
    this.sig = new Map();     // goalId → 附近元素的几何签名（见 watch）
  }

  /**
   * 几何兜底（修计分 bug）：事件只覆盖「松手后吸附进 Goal / 撞散 / 从堆叠上取走」。
   * 车把 Pin 压进 Goal 之后才松爪、元素靠物理自己掉进去或滑出来，都不会触发事件，实时比分就卡住不动。
   * 所以 Worker 定时（每 250ms）调一次：算每个 Goal 附近元素的签名（id + 量化后的位置 / 朝向），
   * 变了就把那个 Goal 标脏，下一次 update() 重算。几十个元素 × 9 个 Goal，开销可以忽略。
   */
  watch() {
    const els = this.getState().elements;
    for (const g of this.G.goals) {
      const near = elementsNearGoal(g, els);
      let sig = near.length;
      for (const e of near) {
        sig = (Math.imul(sig, 31) + e.id * 7919 + Math.round(e.x / 3) * 3 + Math.round(e.y / 3) * 5
          + Math.round(e.h / 3) * 11 + Math.round(e.ah * 20) * 13) | 0;
      }
      if (this.sig.get(g.id) !== sig) {
        if (this.sig.has(g.id)) { this.dirty.add(g.id); this.pending = true; }
        this.sig.set(g.id, sig);
      }
    }
  }

  /** 标记受影响的 Goal：'goal'（元素吸附到位 / 被撞散 / 被取走）、'quadrant'（Toggle 变化）、'midfield'（车进出） */
  mark(kind, key) {
    if (kind === 'goal') this.dirty.add(key);
    else if (kind === 'quadrant') { for (const g of this.G.goals) if (goalZone(this.field, g) === key) this.dirty.add(g.id); }
    else if (kind === 'midfield') { for (const g of this.G.goals) if (goalZone(this.field, g) === 'mid') this.dirty.add(g.id); }
    else if (kind === 'all') for (const g of this.G.goals) this.dirty.add(g.id);
    this.pending = true;
  }

  /** 有事件就重算受影响的部分；返回是否有变化 */
  update(force) {
    if (!this.pending && !force) return false;
    this.pending = false;
    this.state = this.getState();
    for (const g of this.G.goals) {
      if (!this.dirty.has(g.id) && this.cache.has(g.id)) continue;
      this.cache.set(g.id, evaluateGoal(this.G, this.field, g, elementsNearGoal(g, this.state.elements)));
    }
    this.dirty.clear();
    const res = [...this.cache.values()];
    this.score = this.skills ? tallySkills(this.field, res, this.state) : tally(this.field, res, this.state);
    this.version++;
    return true;
  }

  /** 全场完整计算，并与增量结果比对；不一致时在控制台报错（用来发现增量计分的 bug） */
  fullCheck(label) {
    const state = this.getState();
    const full = evaluateField(this.G, this.field, state, { skills: this.skills });
    this.update(true);
    const a = full.score, b = this.score;
    const same = a.red.total === b.red.total && a.blue.total === b.blue.total && a.red.owned === b.red.owned && a.blue.owned === b.blue.owned;
    if (!same) console.error(`[计分] ${label}：全场计算与增量结果不一致`, { full: a, incremental: b });
    return { full, same };
  }

  goalResults() { return [...this.cache.values()]; }
}
return { POINTS, AWP_DEFAULT, scoringGeometry, goalZone, nestPinGoal, nestPinCup, evaluateGoal, elementsNearGoal, tally, tallySkills, quadrantColors, evaluateField, autonomousBonus, awpCheck, oppositeQuadrants, ScoringEngine };
});
