// Pin / Cup 的生成、外观、InstancedMesh（SPEC 5.6、5.7、7.1、7.2、7.4）
// ---------------------------------------------------------------
// 顶层只含纯逻辑，不导入 three / rapier：
//   - parseLayout / validateLayout：读 fieldLayout（js/config/fieldLayout.js），算出每个元素的初始位姿，并按 5.6 表校验数量（主线程和 Worker 共用）
//   - ElementSystem（Worker 内，RAPIER 注入）：元素刚体、嵌套单元、锁定堆叠、抓取挂载、半吸附堆叠、撞散
//   - createElementViews（主线程，THREE / TSL 注入）：Pin、Cup 各一个 InstancedMesh
// 几何按 Game Manual 2.0 Appendix A5（Pin）、A6（Cup）、A7（Goal）：
//   Pin：两个八棱锥台（端部 Ø35.6 → 根部 Ø59.6，长 74.5）夹一个 16mm 厚的八边形法兰（Ø80.3）
//   Cup：沙漏形，两端口 Ø80.2、腰部 Ø59、高 164.5；一半不透明（灰）一半透明
//   嵌套：Pin 的一半插进 Goal 插孔或 Cup 的一半，法兰搭在口沿上；Cup 的口沿搭在 Pin 的法兰上。

// 依赖：js/field.js
VEX.define("js/gameElements.js", ["js/field.js"], function () {
'use strict';
const { interactionGroups } = VEX.req("js/field.js");

const MM = 0.001;

// ================= 共享：尺寸与堆叠几何（单位：米） =================

/** 由配置算出常用尺寸（米）。本体坐标：Pin / Cup 的原点都在中心，+Y 为轴向。 */
function elementDims(E) {
  const p = E.pin, c = E.cup;
  return {
    pinH: p.height * MM,
    pinHalf: p.height * MM / 2,            // 中心到端部
    flangeHalf: p.flangeThickness * MM / 2, // 中心到法兰上/下沿
    pinTaperLen: p.halfLength * MM,         // 端部到法兰下沿
    pinFlangeR: p.flangeAcrossFlats * MM / 2,
    pinFlangeRc: p.flangeDiameter * MM / 2,
    pinTipR: p.tipDiameter * MM / 2,
    pinTaperR: p.taperDiameter * MM / 2,
    cupH: c.height * MM,
    cupHalf: c.height * MM / 2,
    cupR: c.rimDiameter * MM / 2,
    cupWaistR: c.waistDiameter * MM / 2,
  };
}

/**
 * 堆叠时下一个元素中心的高度（米）。below：下面那个元素 {kind, y(中心)}；null = 地面。
 * 规则（A5/A6）：Pin 插进 Cup 上半 → 法兰下沿落在 Cup 上口沿；Cup 套在 Pin 上 → Cup 下口沿落在法兰上沿。
 */
function stackCenterY(D, kind, below) {
  if (!below) return kind === 'pin' ? D.pinHalf : D.cupHalf;
  if (below.kind === 'cup') {
    const top = below.y + D.cupHalf;
    return kind === 'pin' ? top + D.flangeHalf : top + D.cupHalf;
  }
  // 下面是 Pin
  if (kind === 'cup') return below.y + D.flangeHalf + D.cupHalf;
  return below.y + D.pinH; // Pin 立在 Pin 上（端对端）
}

/** Pin 插在 Goal 里时中心高度（米）：法兰下沿落在 Goal 顶面 */
function pinInGoalY(D, goalTopM) {
  return goalTopM + D.flangeHalf;
}

// 四元数小工具（只在初始化 / 低频路径用，允许建对象）
function quatAxisAngle(ax, ay, az, a) {
  const s = Math.sin(a / 2);
  return { x: ax * s, y: ay * s, z: az * s, w: Math.cos(a / 2) };
}
function quatMul(a, b) {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}
/** 把本体 +Y 转到世界方向 (dx,dy,dz) 的最短旋转 */
function quatFromUp(dx, dy, dz) {
  const d = Math.min(1, Math.max(-1, dy));
  if (d > 0.999999) return { x: 0, y: 0, z: 0, w: 1 };
  if (d < -0.999999) return { x: 1, y: 0, z: 0, w: 0 };
  // 轴 = (0,1,0) × d = (dz, 0, -dx)
  let ax = dz, az = -dx;
  const l = Math.hypot(ax, az);
  ax /= l; az /= l;
  return quatAxisAngle(ax, 0, az, Math.acos(d));
}

/** 统一 Pin 类型写法：'BR' → 'RB'，'YR' → 'RY'，'YB' → 'BY' */
function normPinType(colors) {
  const s = String(colors || '').toUpperCase();
  if (s === 'BR') return 'RB';
  if (s === 'YR') return 'RY';
  if (s === 'YB') return 'BY';
  return s;
}

// ================= 共享：读取布局 =================

/**
 * 解析场地布局（js/config/fieldLayout.js）→ 元素列表（世界坐标，米）。
 * 返回 { items, errors }；item：{ kind, colors, up, cupUp, x, y, z, q, spot, goal, below, lying }
 * below：同一列里下面那个元素的下标（用于嵌套单元 / 锁定堆叠）
 */
function parseLayout(layout, field, E, rand = Math.random) {
  const D = elementDims(E);
  const items = [];
  const errors = [];
  const spots = layout.spots || [];
  for (let s = 0; s < spots.length; s++) {
    const sp = spots[s];
    const base = sp.pos || field.spots[s];
    if (!base) { errors.push(`点位 #${s + 1} 缺少坐标`); continue; }
    const columns = new Map(); // "dx,dy" → 该列最上面的元素下标
    for (const layer of (sp.stack || [])) {
      const off = layer.offset || [0, 0];
      const gx = base[0] + off[0], gy = base[1] + off[1];
      const key = `${off[0]},${off[1]}`;
      const it = makeItem(layer, gx, gy, D, rand, errors, `点位 #${s + 1}`);
      if (!it) continue;
      it.spot = s;
      if (it.lying) {
        // 横放 Pin：放在地上，轴线水平，法兰着地
        it.y = D.pinFlangeR;
        it.below = -1;
      } else {
        const belowIdx = columns.has(key) ? columns.get(key) : -1;
        const below = belowIdx >= 0 ? items[belowIdx] : null;
        it.y = stackCenterY(D, it.kind, below);
        it.below = belowIdx;
        columns.set(key, items.length);
      }
      items.push(it);
    }
  }
  // 开局就在 Goal 里的元素
  const goals = layout.goals || {};
  for (const gid of Object.keys(goals)) {
    const g = field.goals.find((x) => x.id === gid);
    if (!g) { errors.push(`goals 里的 ${gid} 不是有效的 Goal 编号`); continue; }
    const H = field.goal.height[g.type] * MM;
    let prev = -1;
    for (const layer of goals[gid]) {
      const it = makeItem(layer, g.pos[0], g.pos[1], D, rand, errors, `Goal ${gid}`);
      if (!it) continue;
      it.goal = gid;
      if (prev < 0) {
        if (it.kind !== 'pin') { errors.push(`Goal ${gid} 最下层必须是 Pin`); continue; }
        it.y = pinInGoalY(D, H);
      } else {
        it.y = stackCenterY(D, it.kind, items[prev]);
      }
      it.below = prev;
      prev = items.length;
      items.push(it);
    }
  }
  return { items, errors };
}

function makeItem(layer, gx, gy, D, rand, errors, where) {
  const x = gx * MM, z = -gy * MM;
  if (layer.type === 'pin') {
    const colors = normPinType(layer.colors);
    if (!['RB', 'RY', 'BY', 'YY'].includes(colors)) { errors.push(`${where}：未知 Pin 类型 ${layer.colors}`); return null; }
    const raw = String(layer.colors || '').toUpperCase();
    // 本体 +Y 那一半 = colors[0]（规范化后的第一个颜色）
    let q;
    const spin = rand() * Math.PI * 2; // 官方 Q&A：Pin 绕竖轴的角度不做要求 → 随机
    if (layer.lying) {
      // dir：原始写法第一个颜色那一端指向的 GPS heading
      const firstRaw = raw[0];
      const headDeg = (layer.dir || 0) + (firstRaw === colors[0] ? 0 : 180);
      const h = headDeg * Math.PI / 180;
      q = quatMul(quatFromUp(Math.sin(h), 0, -Math.cos(h)), quatAxisAngle(0, 1, 0, spin));
    } else {
      const up = String(layer.up || colors[0]).toUpperCase();
      if (!colors.includes(up)) errors.push(`${where}：Pin ${colors} 的朝上颜色 ${layer.up} 无效`);
      const flip = colors[0] !== colors[1] && up !== colors[0];
      q = quatAxisAngle(0, 1, 0, spin);
      if (flip) q = quatMul(quatAxisAngle(1, 0, 0, Math.PI), q);
    }
    return { kind: 'pin', colors, up: layer.up || colors[0], x, y: 0, z, q, lying: !!layer.lying, spot: -1, goal: null, below: -1 };
  }
  if (layer.type === 'cup') {
    const up = layer.up === 'clear' ? 'clear' : layer.up === 'gray' ? 'gray' : null;
    if (!up) { errors.push(`${where}：Cup 的 up 必须是 gray 或 clear`); return null; }
    let q = quatAxisAngle(0, 1, 0, rand() * Math.PI * 2);
    if (up === 'clear') q = quatMul(quatAxisAngle(1, 0, 0, Math.PI), q); // 本体 +Y 为灰色半
    return { kind: 'cup', colors: '', cupUp: up, x, y: 0, z, q, lying: false, spot: -1, goal: null, below: -1 };
  }
  errors.push(`${where}：未知元素类型 ${layer.type}`);
  return null;
}

/**
 * 5.6 校验函数：统计各类元素数量，必须与「场上初始」列完全一致。
 * @returns {{ok:boolean, counts:object, errors:string[]}}
 */
function validateLayout(items, field, parseErrors = []) {
  const exp = field.expectedCounts;
  const counts = { pin: { RB: 0, RY: 0, BY: 0, YY: 0 }, cup: { gray: 0, clear: 0 } };
  for (const it of items) {
    if (it.kind === 'pin') counts.pin[it.colors]++;
    else counts.cup[it.cupUp]++;
  }
  const errors = [...parseErrors];
  const names = { RB: 'Red/Blue Pin', RY: 'Red/Yellow Pin', BY: 'Blue/Yellow Pin', YY: 'Yellow/Yellow Pin' };
  for (const k of Object.keys(exp.pin)) {
    if (counts.pin[k] !== exp.pin[k]) errors.push(`${names[k]} 数量 ${counts.pin[k]}，应为 ${exp.pin[k]}`);
  }
  if (counts.cup.gray !== exp.cup.gray) errors.push(`灰面朝上 Cup 数量 ${counts.cup.gray}，应为 ${exp.cup.gray}`);
  if (counts.cup.clear !== exp.cup.clear) errors.push(`透明面朝上 Cup 数量 ${counts.cup.clear}，应为 ${exp.cup.clear}`);
  return { ok: errors.length === 0, counts, errors };
}

// ================= Worker 侧：元素物理 =================
//
// 刚体组织方式：
//   - 每个元素有自己的回传 id（主线程按 id 渲染），但物理上可以和别的元素共用一个刚体：
//     嵌套在一起、靠重力保持的「Cup + 插在它上半里的 Pin」是一个组合刚体（单元）——
//     实测 Rapier 的固定关节连起来的嵌套对会持续抖动、无法休眠，组合刚体则稳定且更省。
//   - 元素相对所在刚体的本体位姿存在 el.local（null = 与刚体重合）；Worker 回传时按「刚体位姿 ⊗ local」算出元素位姿。
//   - 状态：FREE（动态）/ HELD（被钩爪抓着，运动学）/ LOCKED（堆叠吸附锁定，运动学）/ SNAPPING（吸附插值中，运动学）。
//   - 7.4 碰撞分组：锁定元素之间、运动学物体之间（升降臂、被抓元素、锁定元素）、场地静态物体之间都不检测。

// 预分配临时量
const _t = { x: 0, y: 0, z: 0 };
const _q = { x: 0, y: 0, z: 0, w: 1 };
const _v = { x: 0, y: 0, z: 0 };
const _w = { x: 0, y: 0, z: 0 };
const _p7 = new Float64Array(7);

const EL_FREE = 0, EL_LOCKED = 1, EL_HELD = 2, EL_SNAPPING = 3, EL_REMOVED = 4;

// 元素的速度上限（见 _clampMotion）：正常最快约 4.5 m/s（从 1m 高掉下来），这里留足余量
const MAX_EL_SPEED = 8;      // m/s
const MAX_EL_SPIN = 40;      // rad/s

/** 位姿复合：out = A ⊗ B（A、B、out 都是 [px,py,pz,qx,qy,qz,qw]，out 可与 A/B 不同） */
function poseMul(a, b, out) {
  const ax = a[3], ay = a[4], az = a[5], aw = a[6];
  // 旋转 b 的位置：v' = qa * v * qa⁻¹
  const vx = b[0], vy = b[1], vz = b[2];
  const tx = 2 * (ay * vz - az * vy), ty = 2 * (az * vx - ax * vz), tz = 2 * (ax * vy - ay * vx);
  const rx = vx + aw * tx + (ay * tz - az * ty);
  const ry = vy + aw * ty + (az * tx - ax * tz);
  const rz = vz + aw * tz + (ax * ty - ay * tx);
  const bx = b[3], by = b[4], bz = b[5], bw = b[6];
  out[0] = a[0] + rx; out[1] = a[1] + ry; out[2] = a[2] + rz;
  out[3] = aw * bx + ax * bw + ay * bz - az * by;
  out[4] = aw * by - ax * bz + ay * bw + az * bx;
  out[5] = aw * bz + ax * by - ay * bx + az * bw;
  out[6] = aw * bw - ax * bx - ay * by - az * bz;
  return out;
}

/** 位姿求逆 */
function poseInv(a, out) {
  const qx = -a[3], qy = -a[4], qz = -a[5], qw = a[6];
  const vx = -a[0], vy = -a[1], vz = -a[2];
  const tx = 2 * (qy * vz - qz * vy), ty = 2 * (qz * vx - qx * vz), tz = 2 * (qx * vy - qy * vx);
  out[0] = vx + qw * tx + (qy * tz - qz * ty);
  out[1] = vy + qw * ty + (qz * tx - qx * tz);
  out[2] = vz + qw * tz + (qx * ty - qy * tx);
  out[3] = qx; out[4] = qy; out[5] = qz; out[6] = qw;
  return out;
}

class ElementSystem {
  /**
   * @param R RAPIER（注入） @param world Rapier World @param cfg 全部配置
   * @param register (body, kind, index, meta, local) → id：向 Worker 登记元素，拿到回传用的 id
   * @param rebind (id, body, local) → void：元素换了刚体（或本体偏移）时通知 Worker
   */
  constructor(R, world, cfg, register, rebind) {
    this.R = R;
    this.world = world;
    this.cfg = cfg;
    this.register = register;
    this.rebind = rebind;
    this.D = elementDims(cfg.elements);
    const G = cfg.physics.groups;
    this.G = G;
    // 7.4 碰撞分组
    //  动态元素：和所有东西检测
    this.groupsFree = interactionGroups(G.ELEMENT, 0xffff);
    //  锁定元素：不和静态物体、升降臂、被抓元素、其他锁定元素检测
    this.groupsLocked = interactionGroups(G.LOCKED, G.CHASSIS | G.ELEMENT | G.TOGGLE);
    //  被抓着的元素：不和车身 / 升降臂、锁定元素、其他被抓元素检测
    this.groupsHeld = interactionGroups(G.HELD, G.STATIC | G.ELEMENT | G.TOGGLE);
    this.list = [];               // 元素条目
    this.byCollider = new Map();  // collider handle → 元素下标
    this.bodyEls = new Map();     // body handle → [元素下标]
    this.stacks = new Map();      // goalId → [元素下标，从下到上]（锁定的堆叠）
    this.pendingSleep = [];       // 下一步之后要入睡的刚体
    this.falling = new Map();     // 刚被钩爪松开、正在下落的刚体（7.2 吸附候选）
    this.snaps = [];              // 正在吸附插值的刚体
    this.ignore = new Set();      // 暂时不产生接触的元素对（撞散后仍重叠的嵌套对）
    this.ignoreList = [];
    this.dt = 1 / 120;
    this.now = 0;                 // 当前模拟时间（Worker 每步写入；抓取 → 放入的用时统计用）
    this.onStackChange = null;    // (goalId, why) → 计分事件
    this.onGrab = null;           // (els) → 钩爪抓起元素（统计用）
    this.onPlaced = null;         // (goalId, els, carrySeconds|null) → 松手后吸附进 Goal（统计用）
    this._lying = new Map();      // 刚体句柄 → 已经连续躺了多久（「碰过的、躺在地上的元素消失」）
    this._lying2 = new Map();
    this._removeTmp = [];
    this._buildShapes();
  }

  // 元素碰撞体（元素本体坐标）：Pin = 三个圆柱的组合（7.4），Cup = 圆柱形凸体。
  // 实现说明：SPEC 7.4 写「Cup 用凸包」。实测 Rapier 0.20 的多面体凸包（16 边形柱）立在地面上时，
  // 约一半的朝向会一直抖动、漂移、无法休眠（违反 7.1「静止的元素进入休眠」）；
  // 同为凸形的圆角圆柱（roundCylinder）在所有朝向都稳定，所以 Pin、Cup 都用圆角圆柱，外形尺寸不变。
  _buildShapes() {
    const D = this.D, E = this.cfg.elements;
    const br = 0.002; // 圆角半径
    const rT = (D.pinTipR + D.pinTaperR) / 2 * 0.97;
    const hl = D.pinTaperLen / 2;
    const vT = Math.PI * rT * rT * D.pinTaperLen, vF = Math.PI * D.pinFlangeR * D.pinFlangeR * D.flangeHalf * 2;
    const vt = 2 * vT + vF;
    this.pinParts = [
      { hh: hl - br, r: rT - br, br, oy: -(D.flangeHalf + hl), mass: E.pin.mass * vT / vt },
      { hh: D.flangeHalf - br, r: D.pinFlangeR - br, br, oy: 0, mass: E.pin.mass * vF / vt },
      { hh: hl - br, r: rT - br, br, oy: D.flangeHalf + hl, mass: E.pin.mass * vT / vt },
    ];
    this.cupParts = [{ hh: D.cupHalf - br, r: D.cupR - br, br, oy: 0, mass: E.cup.mass }];
  }

  /** 元素摩擦的组合方式（physics.config.js → element.frictionCombine：'multiply' 相乘 / 'min' 取小） */
  _frictionRule() {
    const R = this.R, k = this.cfg.physics.element.frictionCombine;
    return k === 'min' ? R.CoefficientCombineRule.Min : k === 'max' ? R.CoefficientCombineRule.Max
      : k === 'average' ? R.CoefficientCombineRule.Average : R.CoefficientCombineRule.Multiply;
  }

  _groupsFor(st) {
    return st === EL_FREE ? this.groupsFree : st === EL_HELD ? this.groupsHeld : this.groupsLocked;
  }

  /** 新建刚体。dynamic：动态 / 运动学；pose：[px,py,pz,qx,qy,qz,qw]；lonePin：单独一个 Pin（用 Pin 的角阻尼） */
  makeBody(dynamic, pose, sleeping, lonePin) {
    const R = this.R, ph = this.cfg.physics;
    const desc = dynamic ? R.RigidBodyDesc.dynamic() : R.RigidBodyDesc.kinematicPositionBased();
    desc.setTranslation(pose[0], pose[1], pose[2]).setRotation({ x: pose[3], y: pose[4], z: pose[5], w: pose[6] })
      .setLinearDamping(ph.element.linearDamping)
      .setAngularDamping(lonePin ? ph.element.pinAngularDamping : ph.element.angularDamping)
      .setCanSleep(true);
    // 注意：Rapier 0.20 里“创建时就休眠”的刚体在第一步会被唤醒，而且前约 10 步没有地面接触、会穿进地面再弹出来（实测）。
    // 所以一律醒着创建，等下一个物理步建立好接触后再让它休眠（afterStep）。
    const body = this.world.createRigidBody(desc);
    this.bodyEls.set(body.handle, []);
    if (sleeping && dynamic) this.pendingSleep.push(body);
    return body;
  }

  /** 每个物理步之后调用：元素限速 + 让新生成、要求“静止休眠”的刚体入睡（5.6 开局布置、第 11 节 Match Load） */
  afterStep() {
    this._clampMotion();
    if (this.pendingSleep.length === 0) return;
    for (let i = 0; i < this.pendingSleep.length; i++) {
      const b = this.pendingSleep[i];
      if (b.isValid() && b.isDynamic()) { b.setLinvel(ZERO3, false); b.setAngvel(ZERO3, false); b.sleep(); }
    }
    this.pendingSleep.length = 0;
  }

  /**
   * 元素限速（防「建模 / 摆放重叠时被穿透修正弹飞」）。
   * 元素的碰撞体是实心圆角圆柱，堆叠、嵌套或者拖放的时候经常互相嵌住；嵌得深了 Rapier 的穿透修正
   * 会猛地推一下，表现就是东西突然飞出去。正常最快也就是从 1m 高掉下来约 4.5 m/s，
   * 所以上限设在远高于正常值的位置，只削异常弹飞，不影响正常运动。
   */
  _clampMotion() {
    const list = this.list;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      const b = e.body;
      if (!b || e.state !== EL_FREE || b.isSleeping()) continue;
      b.linvel(_v);
      const s2 = _v.x * _v.x + _v.y * _v.y + _v.z * _v.z;
      if (s2 > MAX_EL_SPEED * MAX_EL_SPEED) {
        const k = MAX_EL_SPEED / Math.sqrt(s2);
        _v.x *= k; _v.y *= k; _v.z *= k;
        b.setLinvel(_v, true);
      }
      b.angvel(_w);
      const w2 = _w.x * _w.x + _w.y * _w.y + _w.z * _w.z;
      if (w2 > MAX_EL_SPIN * MAX_EL_SPIN) {
        const k = MAX_EL_SPIN / Math.sqrt(w2);
        _w.x *= k; _w.y *= k; _w.z *= k;
        b.setAngvel(_w, true);
      }
    }
  }

  /** 在刚体 body 上按本体偏移 local（null = 重合）建元素的碰撞体 */
  _attach(el, body, local) {
    const R = this.R, ph = this.cfg.physics;
    const groups = this._groupsFor(el.state);
    const parts = el.kind === 'pin' ? this.pinParts : this.cupParts;
    const lp = local || IDENTITY7;
    for (const p of parts) {
      // 部件在元素本体里只有 y 偏移；复合到刚体坐标
      _p7[0] = 0; _p7[1] = p.oy; _p7[2] = 0; _p7[3] = 0; _p7[4] = 0; _p7[5] = 0; _p7[6] = 1;
      const q = poseMul(lp, _p7, TMP7);
      const cd = R.ColliderDesc.roundCylinder(p.hh, p.r, p.br);
      cd.setTranslation(q[0], q[1], q[2]).setRotation({ x: q[3], y: q[4], z: q[5], w: q[6] })
        .setMass(p.mass).setFriction(ph.element.friction).setFrictionCombineRule(this._frictionRule()).setRestitution(ph.element.restitution)
        .setCollisionGroups(groups).setSolverGroups(groups);
      const c = this.world.createCollider(cd, body);
      if (el.state === EL_HELD) c.setActiveEvents(R.ActiveEvents.COLLISION_EVENTS);   // 被抓着的元素撞到别的元素 → 那个也算「碰过」
      el.colliders.push(c);
      this.byCollider.set(c.handle, el.idx);
    }
    el.body = body;
    el.local = local ? Float64Array.from(local) : null;
    this.bodyEls.get(body.handle).push(el.idx);
    if (this.ignoreList.length && this._inIgnore(el.idx)) {
      for (const c of el.colliders) c.setActiveHooks(R.ActiveHooks.FILTER_CONTACT_PAIRS);
      for (let i = 0; i < this.ignoreList.length; i++) if (this.ignoreList[i].b === el.idx) this._makeSupport(this.ignoreList[i]);
    }
    if (el.id >= 0) this.rebind(el.id, body, el.local);
  }

  /** 从当前刚体上拿掉元素的碰撞体；刚体空了就删掉 */
  _detach(el) {
    for (let i = 0; i < this.ignoreList.length; i++) if (this.ignoreList[i].b === el.idx) this._removeSupport(this.ignoreList[i]);
    for (const c of el.colliders) { this.byCollider.delete(c.handle); this.world.removeCollider(c, false); }
    el.colliders.length = 0;
    const b = el.body;
    if (!b) return;
    const arr = this.bodyEls.get(b.handle);
    if (arr) {
      const i = arr.indexOf(el.idx);
      if (i >= 0) arr.splice(i, 1);
      if (arr.length === 0) { this.bodyEls.delete(b.handle); this.world.removeRigidBody(b); }
    }
    el.body = null;
  }

  /** 元素当前世界位姿 → out[7] */
  worldPose(el, out) {
    const b = el.body;
    b.translation(_t); b.rotation(_q);
    TMP7B[0] = _t.x; TMP7B[1] = _t.y; TMP7B[2] = _t.z; TMP7B[3] = _q.x; TMP7B[4] = _q.y; TMP7B[5] = _q.z; TMP7B[6] = _q.w;
    if (!el.local) { for (let i = 0; i < 7; i++) out[i] = TMP7B[i]; return out; }
    return poseMul(TMP7B, el.local, out);
  }

  /** 与 el 共用刚体的元素下标 */
  mates(el) { return this.bodyEls.get(el.body.handle) || []; }

  /**
   * 把一组元素放到同一个新刚体上（保持各自世界位姿）。
   * dynamic：动态 / 运动学；刚体原点取第一个元素的位姿。可传 vel（线速度 / 角速度）。
   */
  regroup(els, st, sleeping, vel) {
    const poses = els.map((e) => this.worldPose(e, new Float64Array(7)));
    for (const e of els) this._detach(e);
    const base = poses[0];
    const body = this.makeBody(st === EL_FREE, base, sleeping, els.length === 1 && els[0].kind === 'pin');
    const inv = poseInv(base, new Float64Array(7));
    for (let i = 0; i < els.length; i++) {
      els[i].state = st;
      const local = i === 0 ? null : poseMul(inv, poses[i], new Float64Array(7));
      this._attach(els[i], body, local);
    }
    body.enableCcd(st === EL_HELD);     // 7.4：CCD 只开在车身和被抓着的元素上
    if (vel && st === EL_FREE) { body.setLinvel(vel.lin, true); body.setAngvel(vel.ang, true); }
    return body;
  }

  /** 设置单元（同一刚体上的全部元素）的状态：切换刚体类型、碰撞分组、CCD */
  setBodyState(body, st) {
    const R = this.R;
    const idxs = this.bodyEls.get(body.handle) || [];
    body.setBodyType(st === EL_FREE ? R.RigidBodyType.Dynamic : R.RigidBodyType.KinematicPositionBased, true);
    body.enableCcd(st === EL_HELD);
    const groups = this._groupsFor(st);
    for (const i of idxs) {
      const e = this.list[i];
      const was = e.state;
      e.state = st;
      for (const c of e.colliders) {
        c.setCollisionGroups(groups); c.setSolverGroups(groups);
        if (st === EL_HELD) c.setActiveEvents(R.ActiveEvents.COLLISION_EVENTS);
        else if (was === EL_HELD) c.setActiveEvents(0);   // 锁定元素的撞散事件由 _armKnock 另外打开
      }
    }
  }

  /** 新建元素条目并登记回传 id（碰撞体由 regroup / spawn 建） */
  _newElement(kind, colors, cupUp, st) {
    const idx = this.list.length;
    const el = { idx, kind, colors, cupUp, body: null, local: null, colliders: [], state: st, id: -1, goal: null, snap: null, touched: false, grabT: -1 };
    this.list.push(el);
    return el;
  }

  /**
   * 按布局生成全部元素：
   *   - 地上同一列里上下嵌套的元素（Pin 插在 Cup 里 / Cup 套在 Pin 上）合成一个组合刚体（单元），动态、休眠；
   *   - 开局就在 Goal 里的元素：锁定（运动学），各自一个刚体，记入该 Goal 的堆叠。
   */
  spawnLayout(items) {
    // 并查集：把嵌套的元素归到同一单元
    const parent = items.map((_, i) => i);
    const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.goal || it.below < 0) continue;
      if (items[it.below].kind !== it.kind) parent[find(i)] = find(it.below);
    }
    const els = items.map((it) => this._newElement(it.kind, it.colors, it.cupUp, it.goal ? EL_LOCKED : EL_FREE));
    const groups = new Map();
    for (let i = 0; i < items.length; i++) {
      const r = find(i);
      if (!groups.has(r)) groups.set(r, []);
      groups.get(r).push(i);
    }
    for (const idxs of groups.values()) {
      const it0 = items[idxs[0]];
      const locked = !!it0.goal;
      const base = Float64Array.of(it0.x, it0.y, it0.z, it0.q.x, it0.q.y, it0.q.z, it0.q.w);
      const inv = poseInv(base, new Float64Array(7));
      const body = this.makeBody(!locked, base, true, idxs.length === 1 && it0.kind === 'pin');
      for (let k = 0; k < idxs.length; k++) {
        const it = items[idxs[k]], el = els[idxs[k]];
        const wp = Float64Array.of(it.x, it.y, it.z, it.q.x, it.q.y, it.q.z, it.q.w);
        this._attach(el, body, k === 0 ? null : poseMul(inv, wp, new Float64Array(7)));
        el.goal = it.goal;
      }
    }
    // 登记回传 id（按布局顺序，方便调试）
    for (const el of els) {
      el.id = this.register(el.body, el.kind, el.idx, { colors: el.colors, cupUp: el.cupUp }, el.local);
      if (el.goal) {
        if (!this.stacks.has(el.goal)) this.stacks.set(el.goal, []);
        this.stacks.get(el.goal).push(el.idx);
        this._armKnock([el.idx]);
      }
    }
    return els;
  }

  /** 元素元数据（发给主线程建外观用） */
  meta() {
    return this.list.map((e) => ({ id: e.id, kind: e.kind, colors: e.colors, cupUp: e.cupUp }));
  }

  /** 某刚体上所有元素的碰撞体（升降形状投射用） */
  bodyColliders(body) {
    const out = this._colsTmp || (this._colsTmp = []);
    out.length = 0;
    const idxs = this.bodyEls.get(body.handle);
    if (idxs) for (const i of idxs) for (const c of this.list[i].colliders) out.push(c);
    return out;
  }

  /** 元素的世界位姿与轴向（本体 +Y）：写入 out = {x,y,z, ax,ay,az} */
  axisOf(el, out) {
    const p = this.worldPose(el, TMP7C);
    const qx = p[3], qy = p[4], qz = p[5], qw = p[6];
    out.x = p[0]; out.y = p[1]; out.z = p[2];
    out.ax = 2 * (qx * qy - qz * qw); out.ay = 1 - 2 * (qx * qx + qz * qz); out.az = 2 * (qy * qz + qx * qw);
    return out;
  }

  /**
   * 几何嵌套判定（Pin 与 Cup）：Pin 的某一半越过了 Cup 某一半的开口平面（SC2 的「嵌套」）。
   * 返回 0 = 没嵌套；否则返回 {cupHalf: +1/-1（Cup 本体 +Y 半 = 灰色半 / -Y 半 = 透明半），pinHalf: +1/-1（Pin 哪一半在里面）}
   */
  nestPinCup(pin, cup, out) {
    const D = this.D;
    const a = this.axisOf(pin, AX_A), b = this.axisOf(cup, AX_B);
    const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
    const s = dx * b.ax + dy * b.ay + dz * b.az;                  // 沿 Cup 轴的距离
    const lx = dx - s * b.ax, ly = dy - s * b.ay, lz = dz - s * b.az;
    const lateral = Math.hypot(lx, ly, lz);
    const align = Math.abs(a.ax * b.ax + a.ay * b.ay + a.az * b.az);
    // Pin 中心在 Cup 口沿外侧 flangeHalf 处时，Pin 的一半正好在 Cup 那一半里；允许一定容差
    const nominal = D.cupHalf + D.flangeHalf;
    if (lateral > D.cupR * 0.6 || align < 0.8) return 0;
    const depth = nominal + D.pinTaperLen - Math.abs(s);          // Pin 端部越过口沿的深度
    if (Math.abs(s) > nominal + D.pinTaperLen * 0.95 || Math.abs(s) < D.cupHalf * 0.5 || depth <= 0) return 0;
    out.cupHalf = s > 0 ? 1 : -1;
    // Pin 朝向 Cup 中心的那一半在里面
    const t = -(dx * a.ax + dy * a.ay + dz * a.az);
    out.pinHalf = t > 0 ? 1 : -1;
    out.depth = depth;
    return out;
  }

  /**
   * 钩爪能抓的东西：先看判定区（钩爪坐标系下的长方体），判定区里没有再看「近距离吸附」球。
   * 返回 { idx, assist } 或 null；idx = 元素下标，assist = true 表示是靠吸附抓到的（要平滑拉进爪里）。
   * 先找 Pin 再找 Cup（抓 Pin 时套在上面的 Cup 会一起带走；判定区里有 Pin 就不再考虑 Cup）。
   * clawInv7：钩爪世界位姿的逆。assistR：吸附半径（米），0 = 关闭（退回 SPEC 6.4 的严格判定）。
   * maxTiltCos：可抓姿态下限 —— 元素轴线在世界里的「与竖直方向夹角的余弦」绝对值小于它就直接跳过
   * （队伍要求：躺得太厉害的抓不起来）。alliance：本车颜色（对方 Loader 里的元素不能取，5.4 / 第 11 节）。
   */
  findGrabbable(clawInv7, hx, hy, hz, assistR, alliance, maxTiltCos = 0) {
    for (let t = 0; t < 2; t++) {
      const kind = t === 0 ? 'pin' : 'cup';
      let boxBest = -1, boxD = Infinity, asBest = -1, asD = Infinity;
      for (let i = 0; i < this.list.length; i++) {
        const el = this.list[i];
        if (el.kind !== kind || el.state === EL_HELD || el.state === EL_SNAPPING || !el.body) continue;
        const a = this.axisOf(el, AX_A);
        // 躺得太斜的抓不起来：|ay| = |轴线与竖直方向夹角的余弦|
        if (Math.abs(a.ay) < maxTiltCos) continue;
        if (this.insideOpponentLoader && this.insideOpponentLoader(a.x, a.y, a.z, alliance)) continue;
        // 沿元素轴取 5 个点，任一点落在判定区内即算
        for (let k = -2; k <= 2; k++) {
          const off = k * 0.035;
          PT7[0] = a.x + a.ax * off; PT7[1] = a.y + a.ay * off; PT7[2] = a.z + a.az * off;
          PT7[3] = 0; PT7[4] = 0; PT7[5] = 0; PT7[6] = 1;
          const l = poseMul(clawInv7, PT7, PT7B);
          const d = Math.hypot(l[0], l[1] * 0.3, l[2]);
          if (Math.abs(l[0]) <= hx && Math.abs(l[1]) <= hy && Math.abs(l[2]) <= hz) {
            if (d < boxD) { boxD = d; boxBest = i; }
          } else if (assistR > 0 && d < assistR && d < asD) { asD = d; asBest = i; }
        }
      }
      if (boxBest >= 0) return { idx: boxBest, assist: false };
      if (asBest >= 0) return { idx: asBest, assist: true };
    }
    return null;
  }

  /**
   * 吸取式钩爪（队伍要求 2026-10-20；10-20 晚改成「物理吸取」）：
   *   - 返回值：已经被滚轮卷进两指之间的 Pin / Cup → { idx, assist: true }（夹住），没有就是 null
   *   - pulls（可选数组）：正前方贴着滚轮的动态元素 → 推进 { idx, lx, lz, tx, tz }（钩爪坐标；t = 接触点滚轮表面的切向），
   *     由 robot.js 按滚轮表面速度给它们施加摩擦冲量，靠物理把它们卷进来（不是隔空吸过来）
   * g（钩爪坐标系，米，−Z 朝前）：gapHalf 两指内侧半间距、rollerX 滚轮中心的 |x|、tipZ 滚轮中心所在的 z、
   * palmZ 手掌平面 z、rollerR 滚轮半径、margin 接触余量、angle 只在正前方 ±angle 以内才卷（偏到滚轮外侧的不卷）、
   * hy 高度半范围、pinR / cupR 元素半径、maxTiltCos 姿态下限、alliance 本车颜色。
   * 「卷进来了」= 元素轴线上某一点在两指之间（|x| ≤ 两指内侧半间距），离两个滚轮中心的连线不到 0.4 个元素半径（已经被两边滚轮夹进口里）。
   */
  findIntake(clawInv7, g, pulls) {
    let best = -1, bestD = Infinity;
    const tanA = Math.tan(Math.min(g.angle, Math.PI / 2 - 1e-3));
    for (let i = 0; i < this.list.length; i++) {
      const el = this.list[i];
      if (el.state === EL_HELD || el.state === EL_SNAPPING || !el.body) continue;
      const a = this.axisOf(el, AX_A);
      if (Math.abs(a.ay) < g.maxTiltCos) continue;
      if (this.insideOpponentLoader && this.insideOpponentLoader(a.x, a.y, a.z, g.alliance)) continue;
      const er = el.kind === 'pin' ? g.pinR : g.cupR;
      let pulled = false;
      for (let k = -2; k <= 2; k++) {
        const off = k * 0.035;
        PT7[0] = a.x + a.ax * off; PT7[1] = a.y + a.ay * off; PT7[2] = a.z + a.az * off;
        PT7[3] = 0; PT7[4] = 0; PT7[5] = 0; PT7[6] = 1;
        const l = poseMul(clawInv7, PT7, PT7B);
        if (Math.abs(l[1]) > g.hy) continue;
        const lx = l[0], lz = l[2];
        const fwd = g.tipZ - lz;                    // 在滚轮中心连线前面多远（正 = 前方）
        if (Math.abs(lx) <= g.gapHalf && fwd <= er * 0.4 && lz <= g.palmZ) {   // 中心离滚轮连线不到 0.4 个半径 = 已经被两边滚轮夹进口里
          const d = Math.hypot(lx, lz - g.tipZ) + (el.kind === 'pin' ? 0 : 0.001);   // 一样近时先夹 Pin（Cup 套在上面会一起带走）
          if (d < bestD) { bestD = d; best = i; }
          continue;
        }
        if (!pulls || pulled || fwd < -er) continue;
        // 贴着滚轮：到某个滚轮中心 ≤ 元素半径 + 滚轮半径 + 余量；并且在正前方的小角度里（不卷滚轮外侧的）
        const reach = er + g.rollerR + g.margin;
        const dL = Math.hypot(lx + g.rollerX, lz - g.tipZ), dR = Math.hypot(lx - g.rollerX, lz - g.tipZ);
        if (Math.min(dL, dR) > reach) continue;
        if (Math.abs(lx) > Math.max(0, fwd) * tanA + g.gapHalf * 0.6) continue;
        // 滚轮表面在接触点的切向（往里滚：右边的滚轮逆时针、左边的顺时针，从上往下看）——
        // 接触法线 n = 元素中心 − 滚轮中心；切向取和 n 垂直、朝「两指正中 + 手掌」那一边的
        const side = dR < dL ? 1 : -1, dn = Math.min(dL, dR) || 1;
        const nx = (lx - side * g.rollerX) / dn, nz = (lz - g.tipZ) / dn;
        let tx = -nz, tz = nx;
        if (tz - side * tx < 0) { tx = -tx; tz = -tz; }
        pulls.push({ idx: i, lx, lz, tx, tz });
        pulled = true;
      }
    }
    return best >= 0 ? { idx: best, assist: true } : null;
  }

  /**
   * 抓取（6.4）：把目标（Pin 或 Cup）连同与它嵌套的另一件挂到一个运动学刚体上，返回该刚体。
   * 抓 Pin → 套在它上面的 Cup 一起带走；抓 Cup → 插在它里面的 Pin 一起带走（一次最多 1 Pin + 1 Cup）。
   * 同单元里剩下的元素拆出去成为动态刚体；锁定堆叠里被取走时，它上面的元素改回动态（7.2）。
   */
  grab(idx) {
    const primary = this.list[idx];
    const take = [primary];
    const rel = NEST;
    if (primary.kind === 'pin') {
      const cup = this._cupOnPin(primary, rel);
      if (cup) take.push(cup);
    } else {
      for (const e of this.list) {
        if (e.kind !== 'pin' || e.state === EL_HELD || !e.body) continue;
        if (!this.nestPinCup(e, primary, rel)) continue;
        // 这个 Pin 的另一半不能再插着别的 Cup
        let other = false;
        for (const f of this.list) {
          if (f !== primary && f.kind === 'cup' && f.body && this.nestPinCup(e, f, rel)) { other = true; break; }
        }
        if (!other) { take.push(e); break; }
      }
    }
    // 锁定堆叠：从堆叠里取出；上面的元素改回动态
    for (const e of take) this._removeFromStack(e);
    // 同单元里没被带走的元素：拆成独立的动态刚体
    const rest = this.mates(primary).map((i) => this.list[i]).filter((e) => !take.includes(e));
    for (const e of take) { e.touched = true; e.grabT = this.now; }
    for (const e of rest) e.touched = true;
    const body = this.regroup(take, EL_HELD, false);
    if (rest.length) this.regroup(rest, EL_FREE, false);
    if (this.onGrab) this.onGrab(take);
    return body;
  }

  /** 套在这个 Pin 上面的 Cup（同单元的优先；否则找下半包住它上半、且上半没有别的 Pin 的 Cup） */
  _cupOnPin(pin, rel) {
    for (const i of this.mates(pin)) {
      const e = this.list[i];
      if (e !== pin && e.kind === 'cup' && this.nestPinCup(pin, e, rel)) return e;
    }
    for (const e of this.list) {
      if (e.kind !== 'cup' || e.state === EL_HELD || !e.body) continue;
      if (!this.nestPinCup(pin, e, rel)) continue;
      const pa = this.axisOf(pin, AX_A), ca = this.axisOf(e, AX_B);
      if (ca.y <= pa.y) continue;                 // Cup 必须在 Pin 上方
      let other = false;
      for (const f of this.list) if (f !== pin && f.kind === 'pin' && f.body && this.nestPinCup(f, e, rel)) { other = true; break; }
      if (!other) return e;
    }
    return null;
  }

  /** 松开：改回动态刚体并给初速度（钩爪那一点的速度）；交给 7.2 半吸附堆叠逻辑跟踪 */
  release(body, lin, ang) {
    this.setBodyState(body, EL_FREE);
    body.setLinvel(lin, true);
    body.setAngvel(ang, true);
    this.falling.set(body.handle, { body, t: 0 });
  }

  // ================= 7.2 半吸附堆叠 =================

  /** 某个 Goal 当前堆叠顶部可以接什么：{ accepts: 'pin'|'cup', x, z, top(米) } */
  stackTop(goal) {
    const D = this.D;
    const st = this.stacks.get(goal.id);
    const x = goal.pos[0] / 1000, z = -goal.pos[1] / 1000;
    if (!st || st.length === 0) return { accepts: 'pin', x, z, top: this.cfg.field.goal.height[goal.type] / 1000, base: null };
    const topEl = this.list[st[st.length - 1]];
    const a = this.axisOf(topEl, AX_A);
    if (topEl.kind === 'pin') return { accepts: 'cup', x: a.x, z: a.z, top: a.y + D.flangeHalf, tip: a.y + D.pinHalf, base: topEl };
    return { accepts: 'pin', x: a.x, z: a.z, top: a.y + D.cupHalf, base: topEl };
  }

  /**
   * 每步调用：推进吸附插值；检查刚松开、正在下落的元素是否进入吸附区并满足条件。
   * 条件（7.2）：位于 Goal（或已放好的 Pin / Cup）正上方的吸附区内，水平偏差 ≤ 阈值，基本竖直（倾斜 ≤ 阈值）。
   */
  stepStacking(dt) {
    const S = this.cfg.physics.stacking, D = this.D;
    // 1) 正在插进去的：锥面滑进去（队伍要求 2026-10-22「Pin 锥体滑进去的感觉」）——
    //   不是固定时间插值，而是按物理走：从松手 / 落下时的竖直速度开始，沿插入方向以 slideAccel（重力减去锥面摩擦）加速往下滑，
    //   滑到底就锁定；水平偏差和倾斜在前半程就被锥面「导正」（锥体先碰到口沿，越往下越对中）。
    //   插进去的距离（Pin 下半插进 Goal 插孔约 7cm、Cup 套到 Pin 上约 7cm）决定滑多久：从静止开始约 0.15 秒，落下来带速度的更快。
    const acc = S.slideAccel > 0 ? S.slideAccel : 6.5;
    for (let i = this.snaps.length - 1; i >= 0; i--) {
      const s = this.snaps[i];
      s.t += dt;
      s.v += acc * dt;
      s.s += s.v * dt;
      const u = s.dist > 1e-4 ? Math.min(1, s.s / s.dist) : 1;
      const ul0 = Math.min(1, u * 1.6), ul = ul0 * ul0 * (3 - 2 * ul0);   // 水平 / 倾斜：前 60% 的行程里导正
      const p = s.from, q = s.to;
      _t.x = p[0] + (q[0] - p[0]) * ul; _t.y = p[1] + (q[1] - p[1]) * u; _t.z = p[2] + (q[2] - p[2]) * ul;
      slerp7(p, q, ul, _q);
      s.body.setNextKinematicTranslation(_t);
      s.body.setNextKinematicRotation(_q);
      if (u >= 1 || s.t > 0.6) { this.snaps.splice(i, 1); this._lock(s, !s.relock); }
    }
    // 2) 刚松开、正在下落的元素
    if (this.falling.size === 0) return;
    for (const [h, f] of this.falling) {
      f.t += dt;
      const b = f.body;
      const els = this.bodyEls.get(h);
      if (!b.isValid() || !els || f.t > 3 || this.list[els[0]].state !== EL_FREE || (!f.knock && f.t > 1.2 && b.isSleeping())) { this.falling.delete(h); continue; }
      // 被撞散的：等它停稳（≥ resettleTime）再看 —— 还端端正正插在 Goal 上 / 搁在下面那件上的重新锁回去（算分照旧），
      // 倒了、掉下去的就不管了。撞的那一瞬间它还在原位，不等的话会马上被锁回去，永远撞不翻
      if (f.knock) {
        f.rest = this._still(b) ? f.rest + dt : 0;
        if (f.rest < (S.resettleTime || 0.4)) continue;
      }
      b.linvel(_v);
      if (_v.y > 0.05) continue;                        // 必须是往下落（钩爪还抓着时不会进这里）
      // 最低的那个元素决定接到什么上
      let low = null, lowY = Infinity;
      for (const i of els) {
        const e = this.list[i];
        const a = this.axisOf(e, AX_A);
        const half = e.kind === 'pin' ? D.pinHalf : D.cupHalf;
        const bottom = a.y - Math.abs(a.ay) * half;
        if (bottom < lowY) { lowY = bottom; low = e; }
      }
      const a = this.axisOf(low, AX_B);
      const tilt = Math.acos(Math.min(1, Math.abs(a.ay))) * 180 / Math.PI;
      const half = low.kind === 'pin' ? D.pinHalf : D.cupHalf;
      const bx = a.x - a.ax * Math.sign(a.ay) * half, bz = a.z - a.az * Math.sign(a.ay) * half; // 最低端的水平位置
      for (const g of this.cfg.field.goals) {
        const top = this.stackTop(g);
        if (top.accepts !== low.kind) continue;
        const lat = Math.hypot(bx - top.x, bz - top.z);
        if (lat > S.snapRadius) continue;
        const entry = top.tip !== undefined ? top.tip : top.top;   // Cup 落到 Pin 上：从 Pin 尖端开始算
        const dy = lowY - entry;
        if (dy > S.snapHeight || dy < D.flangeHalf - D.pinHalf - 0.01) continue;   // 下限 = 已经按物理插到底
        if (lat > S.maxLateralOffset || tilt > S.maxTiltDeg) {
          if (f.knock) continue;                        // 撞歪了的不往回导
          // 没对准：不插进去，按正常物理落在边上 / 滑落 / 翻倒。偏得不多（captureRadius 以内）、基本立着的，
          // 贴着接触面时受一点锥面导入力（Pin 锥台、Cup 口沿把它往中心带），对准了下一步就插进去
          const cap = S.captureRadius || 0;
          f.g = (f.g || 0) + dt;
          if (S.guideForce > 0 && lat <= cap && tilt <= S.maxTiltDeg * 1.5 && f.g < 1.5) {
            b.linvel(_v);
            const k = Math.min(1, S.guideForce * dt);
            const m = b.mass();
            const tvx = (top.x - bx) * S.guideForce, tvz = (top.z - bz) * S.guideForce;
            _vec.x = (tvx - _v.x) * k * m; _vec.y = 0; _vec.z = (tvz - _v.z) * k * m;
            b.applyImpulse(_vec, true);
            f.t = Math.min(f.t, 1);                     // 还在往里导，别因为超时 / 睡着停止跟踪
          }
          continue;
        }
        this._startSnap(b, low, g, top, !!f.knock);
        this.falling.delete(h);
        break;
      }
      if (f.knock) this.falling.delete(h);            // 停稳了也没在任何 Goal 上站正：不再跟踪
    }
  }

  /**
   * 抓着放（队伍要求 2026-10-21）：钩爪还夹着的时候，手动把 Pin / Cup 对准 Goal（或堆叠顶上的 Pin / Cup）放下去，
   * 不用松爪就算放进去 —— 判定和松手落下去一样（js/config/physics.config.js → stacking）：最低那件的底端离接触面
   * ≤ snapHeight（升降往下放时被 Goal 插孔 / 下面那件挡住就停在这里）、水平偏差 ≤ maxLateralOffset、倾斜 ≤ maxTiltDeg。
   * 成功就开始插入（最后一小段插值、锁定、算一次放入），返回 true；调用方（robot.js）把它从钩爪上解下来。
   */
  placeHeld(body) {
    const S = this.cfg.physics.stacking, D = this.D;
    const els = body && this.bodyEls.get(body.handle);
    if (!els || !els.length || this.list[els[0]].state !== EL_HELD) return false;
    let low = null, lowY = Infinity;
    for (const i of els) {
      const e = this.list[i];
      const a = this.axisOf(e, AX_A);
      const half = e.kind === 'pin' ? D.pinHalf : D.cupHalf;
      const bottom = a.y - Math.abs(a.ay) * half;
      if (bottom < lowY) { lowY = bottom; low = e; }
    }
    const a = this.axisOf(low, AX_B);
    const tilt = Math.acos(Math.min(1, Math.abs(a.ay))) * 180 / Math.PI;
    if (tilt > S.maxTiltDeg) return false;
    const half = low.kind === 'pin' ? D.pinHalf : D.cupHalf;
    const bx = a.x - a.ax * Math.sign(a.ay) * half, bz = a.z - a.az * Math.sign(a.ay) * half;
    for (const g of this.cfg.field.goals) {
      const top = this.stackTop(g);
      if (top.accepts !== low.kind) continue;
      const lat = Math.hypot(bx - top.x, bz - top.z);
      if (lat > S.maxLateralOffset) continue;
      const entry = top.tip !== undefined ? top.tip : top.top;
      const dy = lowY - entry;
      if (dy > S.snapHeight || dy < D.flangeHalf - D.pinHalf - 0.01) continue;
      this._startSnap(body, low, g, top);
      return true;
    }
    return false;
  }

  // 触发吸附：停止物理对该元素的控制（改为运动学），算出准确的堆叠位姿
  _startSnap(body, low, goal, top, relock) {
    const D = this.D;
    const cur = this.worldPose(low, new Float64Array(7));
    // 该元素的轴改成正竖直（保留原来朝上 / 朝下的那一面和绕竖轴的角度）
    const a = this.axisOf(low, AX_B);
    const sgn = a.ay >= 0 ? 1 : -1;
    const corr = quatFromTo(a.ax, a.ay, a.az, 0, sgn, 0);
    const rot = quatMul(corr, { x: cur[3], y: cur[4], z: cur[5], w: cur[6] });
    let cy;
    if (low.kind === 'cup') cy = this.axisOf(top.base, AX_A).y + D.flangeHalf + D.cupHalf; // Cup 下口沿落在 Pin 法兰上沿
    else cy = top.top + D.flangeHalf;                                            // Pin 插进 Goal / Cup 上半，法兰落在口沿
    const target = Float64Array.of(top.x, cy, top.z, rot.x, rot.y, rot.z, rot.w);
    // 刚体目标位姿 = 元素目标位姿 ⊗ inv(元素相对刚体的偏移)
    const bodyTo = low.local ? poseMul(target, poseInv(low.local, new Float64Array(7)), new Float64Array(7)) : target;
    body.translation(_t); body.rotation(_q);
    const from = Float64Array.of(_t.x, _t.y, _t.z, _q.x, _q.y, _q.z, _q.w);
    // 开始滑的速度：落下来的元素带着它的下落速度；钩爪夹着放的从静止开始
    let v0 = 0;
    if (body.isDynamic()) { body.linvel(_v); v0 = Math.max(0, -_v.y); }
    const dist = Math.max(0, from[1] - bodyTo[1]);
    this.setBodyState(body, EL_SNAPPING);
    this.snaps.push({ body, from, to: bodyTo, t: 0, v: Math.min(v0, 3), s: 0, dist, goal: goal.id, relock: !!relock });
  }

  // 吸附到位：改成运动学刚体锁定在原位，碰撞体保留，作为下一层的吸附基准；登记撞散检测。
  // placed = true：松手后吸附进来的（算一次「放入」，统计抓取 → 放入用时）；撞散后又落回去的不算
  _lock(s, placed) {
    this.setBodyState(s.body, EL_LOCKED);
    const idxs = [...(this.bodyEls.get(s.body.handle) || [])];
    idxs.sort((i, j) => this.axisOf(this.list[i], AX_A).y - this.axisOf(this.list[j], AX_B).y);
    if (!this.stacks.has(s.goal)) this.stacks.set(s.goal, []);
    const st = this.stacks.get(s.goal);
    for (const i of idxs) { st.push(i); this.list[i].goal = s.goal; }
    this._armKnock(idxs);
    if (placed) {
      let t0 = Infinity;
      const els = idxs.map((i) => this.list[i]);
      for (const e of els) { if (e.grabT >= 0 && e.grabT < t0) t0 = e.grabT; e.grabT = -1; }
      if (this.onPlaced) this.onPlaced(s.goal, els, Number.isFinite(t0) ? this.now - t0 : null);
    }
    if (this.onStackChange) this.onStackChange(s.goal, 'snap');
  }

  /** 物理频率变化：更新 dt，并按新 dt 重设所有锁定元素的撞散阈值 */
  setDt(dt) {
    this.dt = dt;
    for (const st of this.stacks.values()) this._armKnock(st);
  }

  /**
   * 调试 / 验收用：把一个元素单独拆出来（同单元的其他元素另成动态单元），放到指定位姿（世界系，米）并给初速度，
   * 按「刚被钩爪松开、正在下落」处理（7.2 吸附候选）。
   */
  debugPlace(idx, pose, lin) {
    const el = this.list[idx];
    if (!el || !el.body || el.state === EL_HELD || el.state === EL_SNAPPING) return false;
    this._removeFromStack(el);
    const rest = this.mates(el).map((i) => this.list[i]).filter((e) => e !== el);
    const body = this.regroup([el], EL_FREE, false);
    if (rest.length) this.regroup(rest, EL_FREE, false);
    body.setTranslation({ x: pose[0], y: pose[1], z: pose[2] }, true);
    body.setRotation({ x: pose[3], y: pose[4], z: pose[5], w: pose[6] }, true);
    body.setLinvel(lin ? { x: lin[0], y: lin[1], z: lin[2] } : ZERO3, true);
    body.setAngvel(ZERO3, true);
    this.falling.set(body.handle, { body, t: 0 });
    return true;
  }

  /** 调试：全部元素的状态 */
  debugList() {
    const out = [];
    const ax = { x: 0, y: 0, z: 0, ax: 0, ay: 1, az: 0 };
    for (const e of this.list) {
      if (!e.body) continue;
      this.axisOf(e, ax);
      out.push({ idx: e.idx, id: e.id, kind: e.kind, colors: e.colors, cupUp: e.cupUp, state: e.state, goal: e.goal,
        pos: [+ax.x.toFixed(4), +ax.y.toFixed(4), +ax.z.toFixed(4)], axis: [+ax.ax.toFixed(3), +ax.ay.toFixed(3), +ax.az.toFixed(3)],
        sleeping: e.body.isSleeping(), mates: this.mates(e).length });
    }
    const stacks = {};
    for (const [g, st] of this.stacks) stacks[g] = st.slice();
    return { elements: out, stacks, falling: this.falling.size, snaps: this.snaps.length, ignore: this.ignoreList.length };
  }

  /** 撞散检测：锁定元素的碰撞体打开接触力事件，阈值 = 撞散冲量 / dt */
  _armKnock(idxs) {
    const R = this.R;
    const f = this.cfg.physics.stacking.knockImpulse / Math.max(1e-4, this.dt || 1 / 120);
    for (const i of idxs) for (const c of this.list[i].colliders) {
      c.setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS);
      c.setContactForceEventThreshold(f);
    }
  }

  /**
   * 接触力事件（Worker 每步排空事件队列时调用）：锁定元素受到超过阈值的撞击 → 撞散。
   * fx,fy,fz：Rapier 约定的 totalForce（作用在 collider2 上的力）。锁定元素是运动学刚体，这一下撞击的冲量它没吃到，
   * 撞散时按两体碰撞把冲量补给被撞的单元：J = J事件 × M /(m另一方 + M)。
   */
  onContactForce(h1, h2, totalForce, dt, fx, fy, fz) {
    // stacking.knockable = false：放进 Goal 的 Pin / Cup 撞不下来，只作为叠加的基底（取走仍然可以，走 _removeFromStack）
    if (!this.cfg.physics.stacking.knockable) return;
    if (totalForce * dt < this.cfg.physics.stacking.knockImpulse) return;
    for (let s = 0; s < 2; s++) {
      const i = this.byCollider.get(s === 0 ? h1 : h2);
      if (i === undefined) continue;
      const e = this.list[i];
      if (e.state !== EL_LOCKED || !e.goal) continue;
      const sg = s === 0 ? -1 : 1;
      const oc = this.world.getCollider(s === 0 ? h2 : h1);
      const ob = oc ? oc.parent() : null;
      // 别的元素撞过来：按「元素自己会吃到的冲量」J × M/(m另一方 + M) 判断（轻轻碰一下不会散）。
      // 车（几公斤的动态刚体）撞上来：锁定的元素是运动学刚体，对车来说是一堵推不动的墙，接触力 = 把车挡住的力；
      // 真实的 60–70g 塑料件根本挡不住车，所以接触力过了事件阈值（knockImpulse / dt ≈ 10N）就算撞散，
      // 之后元素变回动态，被车推着按物理倒（队伍 2026-12-06：「不小心把塔撞翻」）。轻碰没倒的会重新锁回去（见 stepStacking）
      const M = e.kind === 'pin' ? this.cfg.elements.pin.mass : this.cfg.elements.cup.mass;
      const mO = ob && ob.isDynamic() ? ob.mass() : Infinity;
      const heavy = Number.isFinite(mO) && mO > 1;
      if (!heavy && totalForce * dt * (Number.isFinite(mO) ? M / (mO + M) : 1) < this.cfg.physics.stacking.knockImpulse) return;
      HIT.vel = false;
      HIT.x = sg * (fx || 0) * dt; HIT.y = sg * (fy || 0) * dt; HIT.z = sg * (fz || 0) * dt;
      HIT.mOther = ob && ob.isDynamic() ? ob.mass() : Infinity;
      this.knock(e, undefined, HIT);
      return;
    }
  }

  /**
   * 撞散：该元素和它上面的整摞重新变回动态刚体，按物理散落（7.2）。
   * 「Cup + 插在它上半的 Pin」保持成一个单元；其余相邻的嵌套对（Pin 上半插在 Cup 下半里）碰撞体是重叠的（元素碰撞体是实心的），
   * 两者之间暂时不产生接触，改由一个「支撑面」碰撞体代替下面那个元素的口沿 / 法兰，让上面的元素照常搁在上面、倾倒、滑落，分开后恢复。
   * 撞散的最下面那个元素和它原来嵌套着的元素（restingOn，默认 = 堆叠里它下面那个；从堆叠中间取走元素时由调用方给出）同样处理，
   * 否则 Rapier 的穿透修正会把它弹飞，还会连锁撞散下面的元素。
   * hit：{ vel:false, x,y,z（冲量）, mOther } 或 { vel:true, x,y,z（速度，运动学物体撞的）}，交给被撞的单元。
   */
  knock(el, restingOn, hit) {
    const goal = el.goal;
    const st = this.stacks.get(goal);
    if (!st) return;
    const k = st.indexOf(el.idx);
    if (k < 0) return;
    const below = restingOn !== undefined ? restingOn : (k > 0 ? this.list[st[k - 1]] : null);
    const seg = st.splice(k).map((i) => this.list[i]);
    for (const e of seg) { e.goal = null; for (const c of e.colliders) c.setActiveEvents(0); }
    // 分组：相邻的 (Cup, 上面的 Pin) 成一个单元
    const groups = [];
    for (let i = 0; i < seg.length; i++) {
      const e = seg[i];
      if (e.kind === 'cup' && i + 1 < seg.length && seg[i + 1].kind === 'pin') { groups.push([e, seg[i + 1]]); i++; }
      else groups.push([e]);
    }
    let struck = null;
    for (const g of groups) {
      const b = this.regroup(g, EL_FREE, false);
      if (g.includes(el)) struck = b;
      this.falling.set(b.handle, { body: b, t: 0, knock: true, rest: 0 });   // 停稳后还站正的锁回去
    }
    // 相邻的 (Pin, 上面的 Cup)：Pin 上半在 Cup 下半里 → 暂时忽略它们之间的接触，Cup 搁在 Pin 法兰的支撑面上
    for (let i = 0; i + 1 < seg.length; i++) {
      if (seg[i].kind === 'pin' && seg[i + 1].kind === 'cup') this.ignorePair(seg[i + 1], seg[i]);
    }
    if (below && below.body && below.kind !== seg[0].kind) this.ignorePair(seg[0], below);
    // 撞击交给被撞的单元
    if (hit && struck) {
      if (hit.vel) { _vec.x = hit.x; _vec.y = hit.y; _vec.z = hit.z; struck.setLinvel(_vec, true); }
      else {
        const M = struck.mass();
        const f = Number.isFinite(hit.mOther) ? M / (hit.mOther + M) : 1;
        _vec.x = hit.x * f; _vec.y = hit.y * f; _vec.z = hit.z * f;
        struck.applyImpulse(_vec, true);
      }
    }
    if (this.onStackChange) this.onStackChange(goal, 'knock');
  }

  // ---------- 嵌套重叠的元素之间暂时不接触（物理钩子）+ 支撑面 ----------
  /** upper 原来嵌套在 lower 上：两者之间不接触，在 lower 朝上的一端建支撑面 */
  ignorePair(upper, lower) {
    const R = this.R;
    this.ignore.add(pairKey(upper.idx, lower.idx));
    for (const e of [upper, lower]) for (const c of e.colliders) c.setActiveHooks(R.ActiveHooks.FILTER_CONTACT_PAIRS);
    const entry = { a: upper.idx, b: lower.idx, up: 1, sup: null, t: 0 };
    // 下面元素朝上的是本体 +Y 端还是 -Y 端
    entry.up = this.axisOf(lower, AX_A).ay >= 0 ? 1 : -1;
    this.ignoreList.push(entry);
    this._makeSupport(entry);
  }

  /**
   * 支撑面：挂在下面那个元素的刚体上（跟着它动），只和动态元素碰撞，质量 0。
   *  下面是 Pin：法兰朝上一面的圆盘（上面 Cup 的下口沿搭在这里）；
   *  下面是 Cup：朝上口沿的一圈环（上面 Pin 的法兰搭在这里，Pin 下半从环中间插进去）。
   */
  _makeSupport(entry) {
    const R = this.R, D = this.D, G = this.G;
    const lower = this.list[entry.b];
    if (!lower.body) return;
    const groups = interactionGroups(G.ELEMENT, G.ELEMENT);
    const th = 0.002, s = entry.up;
    const lp = lower.local || IDENTITY7;
    const sup = [];
    const mk = (cd, x, y, z, qy, qw) => {
      _p7[0] = x; _p7[1] = y; _p7[2] = z; _p7[3] = 0; _p7[4] = qy; _p7[5] = 0; _p7[6] = qw;
      const q = poseMul(lp, _p7, TMP7);
      cd.setTranslation(q[0], q[1], q[2]).setRotation({ x: q[3], y: q[4], z: q[5], w: q[6] })
        .setDensity(0).setFriction(this.cfg.physics.element.friction).setFrictionCombineRule(this._frictionRule()).setCollisionGroups(groups).setSolverGroups(groups);
      sup.push(this.world.createCollider(cd, lower.body));
    };
    if (lower.kind === 'pin') {
      mk(R.ColliderDesc.cylinder(th / 2, D.pinFlangeR), 0, s * (D.flangeHalf - th / 2), 0, 0, 1);
    } else {
      const rIn = D.pinTaperR + 0.001, rOut = D.cupR, rm = (rIn + rOut) / 2, n = 8;
      const half = rm * Math.tan(Math.PI / n) + 0.001;
      for (let k = 0; k < n; k++) {
        const a = k * 2 * Math.PI / n;
        mk(R.ColliderDesc.cuboid((rOut - rIn) / 2, th / 2, half), Math.cos(a) * rm, s * (D.cupHalf - th / 2), Math.sin(a) * rm, Math.sin(-a / 2), Math.cos(-a / 2));
      }
    }
    entry.sup = sup;
  }

  _removeSupport(entry) {
    if (!entry.sup) return;
    for (const c of entry.sup) if (this.world.getCollider(c.handle)) this.world.removeCollider(c, false);
    entry.sup = null;
  }

  _ignoreEnd(i) {
    const entry = this.ignoreList[i];
    this._removeSupport(entry);
    this.ignoreList.splice(i, 1);
    this.ignore.delete(pairKey(entry.a, entry.b));
    for (const idx of [entry.a, entry.b]) {
      if (this._inIgnore(idx)) continue;
      for (const c of this.list[idx].colliders) c.setActiveHooks(0);
    }
  }

  _inIgnore(idx) {
    for (let i = 0; i < this.ignoreList.length; i++) if (this.ignoreList[i].a === idx || this.ignoreList[i].b === idx) return true;
    return false;
  }

  /** Rapier 物理钩子：忽略配对里的元素之间不产生接触 */
  makeHooks() {
    const R = this.R;
    return {
      filterContactPair: (c1, c2) => {
        const a = this.byCollider.get(c1), b = this.byCollider.get(c2);
        if (a !== undefined && b !== undefined && this.ignore.has(pairKey(a, b))) return null;
        return R.SolverFlags.COMPUTE_IMPULSE;
      },
      filterIntersectionPair: () => true,
    };
  }

  /** 两个元素的碰撞体是否还重叠（或几乎接触） */
  _overlap(a, b) {
    if (!a.body || !b.body) return false;
    for (let i = 0; i < a.colliders.length; i++) {
      for (let j = 0; j < b.colliders.length; j++) {
        const ct = a.colliders[i].contactCollider(b.colliders[j], 0.002, SHAPE_CONTACT);
        if (ct && ct.distance < 0.002) return true;
      }
    }
    return false;
  }

  /**
   * 每步：已经分开（碰撞体不再重叠）的配对恢复正常接触、拆掉支撑面。
   * 仍然嵌套着并且静止下来的：下面是锁定堆叠的顶层 → 重新锁回堆叠；两个都是动态 → 合成一个单元（组合刚体）。
   */
  stepIgnore() {
    if (this.ignoreList.length === 0) return;
    for (let i = this.ignoreList.length - 1; i >= 0; i--) {
      const en = this.ignoreList[i];
      const up = this.list[en.a], lo = this.list[en.b];
      en.t += this.dt;
      if (!up.body || !lo.body) { this._ignoreEnd(i); continue; }
      if (!this._overlap(up, lo)) { this._ignoreEnd(i); continue; }
      // 静止计时（不依赖 Rapier 的休眠：搁在支撑面上的元素有时一直不进入休眠）
      en.rest = up.state === EL_FREE && this._still(up.body) && (lo.state !== EL_FREE || this._still(lo.body)) ? (en.rest || 0) + this.dt : 0;
      if (en.rest < 0.3) continue;
      if (lo.state === EL_LOCKED && lo.goal) {
        const st = this.stacks.get(lo.goal);
        // 只有还端正地套在下面那件上（水平偏差、倾斜都在放置阈值以内）才锁回去；被推歪、斜靠在别的东西上停住的不算
        const S = this.cfg.physics.stacking;
        const a = this.axisOf(up, AX_A), b = this.axisOf(lo, AX_B);
        const tilt = Math.acos(Math.min(1, Math.abs(a.ay))) * 180 / Math.PI;
        if (Math.hypot(a.x - b.x, a.z - b.z) > S.maxLateralOffset || tilt > S.maxTiltDeg) continue;
        if (st && st[st.length - 1] === lo.idx) {
          const goal = lo.goal;
          this._ignoreEnd(i);
          this._lock({ body: up.body, goal });
        }
      } else if (lo.state === EL_FREE) {
        const els = this.mates(lo).concat(this.mates(up)).map((j) => this.list[j]);
        // 原来是撞散出来的：合成一个单元以后照样跟踪，停稳了还站在 Goal 上就锁回去
        const kn = els.some((e) => { const f = e.body && this.falling.get(e.body.handle); return f && f.knock; });
        this._ignoreEnd(i);
        const nb = this.regroup(els, EL_FREE, true);
        if (kn && nb) this.falling.set(nb.handle, { body: nb, t: 0, knock: true, rest: 0 });
      }
    }
  }

  /** 刚体基本静止（线速度 < 1cm/s、角速度 < 0.05 rad/s，或已休眠） */
  _still(b) {
    if (b.isSleeping()) return true;
    b.linvel(_v); b.angvel(_w);
    return _v.x * _v.x + _v.y * _v.y + _v.z * _v.z < 1e-4 && _w.x * _w.x + _w.y * _w.y + _w.z * _w.z < 0.0025;
  }

  /**
   * 运动学物体（升降臂、被抓的元素）撞到锁定元素：运动学之间不检测碰撞（7.4），所以这里自己查重叠。
   * parts[0..n)：{ collider, vx, vy, vz }（碰撞体及其世界速度）。冲量估算 = 被撞元素质量 × 相对速度；
   * 慢慢推进去压得很深（> 10mm）也算撞散。
   */
  checkKinematicImpacts(parts, n, cx, cz) {
    // knockable = false 时直接不查
    if (!this.cfg.physics.stacking.knockable) return;
    const S = this.cfg.physics.stacking;
    const goals = this.cfg.field.goals;
    for (let gi = 0; gi < goals.length; gi++) {
      const st = this.stacks.get(goals[gi].id);
      if (!st || !st.length) continue;
      const a = this.axisOf(this.list[st[0]], AX_A);
      if (Math.hypot(a.x - cx, a.z - cz) > 0.6) continue;           // 离车太远，跳过
      for (let k = 0; k < st.length; k++) {
        const e = this.list[st[k]];
        const m = e.kind === 'pin' ? this.cfg.elements.pin.mass : this.cfg.elements.cup.mass;
        let hit = null;
        for (let pi = 0; pi < n && !hit; pi++) {
          const p = parts[pi];
          for (let ci = 0; ci < e.colliders.length; ci++) {
            const ct = p.collider.contactCollider(e.colliders[ci], 0, SHAPE_CONTACT);
            if (!ct || ct.distance >= 0) continue;
            const v = Math.hypot(p.vx, p.vy, p.vz);
            if (m * v >= S.knockImpulse || -ct.distance > 0.01) { hit = p; break; }
          }
        }
        if (hit) { HIT.vel = true; HIT.x = hit.vx; HIT.y = hit.vy; HIT.z = hit.vz; this.knock(e, undefined, HIT); break; }
      }
    }
  }

  /** 从锁定堆叠里取走元素：它上面的元素改回动态刚体（7.2「本方 Goal 可以取走」） */
  _removeFromStack(el) {
    const goal = el.goal;
    if (!goal || !this.stacks.has(goal)) { el.goal = null; return; }
    const st = this.stacks.get(goal);
    const k = st.indexOf(el.idx);
    if (k >= 0) {
      st.splice(k, 1);
      for (const c of el.colliders) c.setActiveEvents(0);
      // 原来在它上面的（现在位于 k）→ 整摞撞散成动态；它原来嵌套在被取走的这个元素上
      if (k < st.length) this.knock(this.list[st[k]], el);
    }
    el.goal = null;
    if (this.onStackChange) this.onStackChange(goal, 'take');
  }

  /**
   * 一键扶正：把一个躺得太斜的元素转成竖直 —— 水平位置不变，高度不够就抬到能立住的高度。
   * 只处理「单独一个元素、且是动态刚体」的情况；嵌套在一起的组合单元（单元里不止一个元素）不动它，
   * 免得整组乱转。返回是否真的动了。
   */
  upright(el) {
    if (el.state !== EL_FREE || !el.body || el.local) return false;
    const mates = this.bodyEls.get(el.body.handle);
    if (!mates || mates.length !== 1) return false;
    const D = this.D;
    const a = this.axisOf(el, AX_A);
    const sgn = a.ay >= 0 ? 1 : -1;                    // 保留原来朝上的那一端
    const q = quatFromTo(0, 1, 0, 0, sgn, 0);          // 本体 +Y → 世界 ±Y
    const half = el.kind === 'pin' ? D.pinHalf : D.cupHalf;
    _t.x = a.x; _t.y = Math.max(a.y, half); _t.z = a.z;
    _q.x = q.x; _q.y = q.y; _q.z = q.z; _q.w = q.w;
    el.body.setTranslation(_t, true);
    el.body.setRotation(_q, true);
    el.body.setLinvel(ZERO3, true);
    el.body.setAngvel(ZERO3, true);
    el.body.wakeUp();
    return true;
  }

  /**
   * Match Load（第 11 节）：在 (x, z)（米）生成一个立着的单元：Cup 在下，Pin 插在 Cup 上半里；静止休眠。
   * colors：Pin 类型（'RY' / 'BY'）；up：Pin 朝上的颜色；cupUp：'clear' | 'gray'。返回 [cupEl, pinEl]。
   */
  spawnLoadUnit(colors, up, cupUp, x, z) {
    const D = this.D;
    const spin = Math.random() * Math.PI * 2;
    let qc = quatAxisAngle(0, 1, 0, spin);
    if (cupUp === 'clear') qc = quatMul(quatAxisAngle(1, 0, 0, Math.PI), qc);   // 本体 +Y 为灰色半
    let qp = quatAxisAngle(0, 1, 0, Math.random() * Math.PI * 2);
    if (colors[0] !== colors[1] && up !== colors[0]) qp = quatMul(quatAxisAngle(1, 0, 0, Math.PI), qp);
    const cupPose = Float64Array.of(x, D.cupHalf + 0.0005, z, qc.x, qc.y, qc.z, qc.w);
    const pinPose = Float64Array.of(x, D.cupH + D.flangeHalf + 0.0005, z, qp.x, qp.y, qp.z, qp.w);
    const cup = this._newElement('cup', '', cupUp, EL_FREE);
    const pin = this._newElement('pin', colors, null, EL_FREE);
    const body = this.makeBody(true, cupPose, true, false);
    this._attach(cup, body, null);
    this._attach(pin, body, poseMul(poseInv(cupPose, new Float64Array(7)), pinPose, new Float64Array(7)));
    cup.id = this.register(body, 'cup', cup.idx, { colors: '', cupUp }, null);
    pin.id = this.register(body, 'pin', pin.idx, { colors, cupUp: null }, pin.local);
    return [cup, pin];
  }

  // ================= 8.3 无限训练：自由摆放（拖动） =================

  /**
   * 开始拖动：元素所在的整个单元改成运动学、拖动期间不和任何东西碰撞；锁定在堆叠里的先取出（上面的元素改回动态）。
   * 返回被拖的刚体或 null。
   */
  dragStart(idx) {
    const el = this.list[idx];
    if (!el || !el.body || el.state === EL_HELD || el.state === EL_SNAPPING) return null;
    if (el.goal) this._removeFromStack(el);
    // 同一刚体上还在堆叠里的元素（不会出现，保险起见）
    const body = el.body;
    for (const i of this.mates(el)) { const e = this.list[i]; if (e.goal) this._removeFromStack(e); }
    // 拖动期间它不和任何东西碰撞：涉及它的「暂时不接触」配对和支撑面都不再需要
    const mates = this.mates(el);
    for (let i = this.ignoreList.length - 1; i >= 0; i--) {
      const en = this.ignoreList[i];
      if (mates.includes(en.a) || mates.includes(en.b)) this._ignoreEnd(i);
    }
    this.falling.delete(body.handle);
    for (const i of mates) this.list[i].touched = true;           // 鼠标 / 手指拖过的也算「玩家碰过」
    this.setBodyState(body, EL_SNAPPING);
    const none = interactionGroups(this.G.HELD, 0);
    for (const i of this.mates(el)) for (const c of this.list[i].colliders) { c.setCollisionGroups(none); c.setSolverGroups(none); }
    this.drag = { body, el };
    return body;
  }

  /** 拖动中：单元移到 GPS 平面上的 (x, z)（米）；高度取「底部离下方最高的东西 5cm」（至少 0.3m），方便松手后落到 Goal 上吸附 */
  dragMove(x, z) {
    const d = this.drag;
    if (!d || !d.body.isValid()) { this.drag = null; return; }
    const b = d.body;
    // 单元最低点相对刚体原点的高度
    b.translation(_t);
    let low = Infinity;
    for (const i of this.mates(d.el)) {
      const e = this.list[i];
      const a = this.axisOf(e, AX_A);
      const half = e.kind === 'pin' ? this.D.pinHalf : this.D.cupHalf;
      low = Math.min(low, a.y - Math.abs(a.ay) * half - _t.y);
    }
    let floor = 0.3;
    for (const g of this.cfg.field.goals) {
      const gx = g.pos[0] / 1000, gz = -g.pos[1] / 1000;
      if (Math.hypot(gx - x, gz - z) > 0.12) continue;
      const top = this.stackTop(g);
      const h = (top.tip !== undefined ? top.tip : top.top) + 0.05;
      if (h > floor) floor = h;
    }
    _vec.x = x; _vec.y = floor - low; _vec.z = z;
    b.setNextKinematicTranslation(_vec);
  }

  /** 松手：改回动态刚体、速度清零，交给物理下落（在 Goal 上方松手会按 7.2 吸附） */
  dragEnd() {
    const d = this.drag;
    this.drag = null;
    if (!d || !d.body.isValid()) return;
    this.setBodyState(d.body, EL_FREE);            // 恢复正常碰撞分组
    d.body.setLinvel(ZERO3, true);
    d.body.setAngvel(ZERO3, true);
    this.falling.set(d.body.handle, { body: d.body, t: 0 });
  }

  // ================= 队伍要求：碰过的、躺在地上的元素自动消失 =================

  /** 碰撞体属于被抓着的元素（它撞到别的元素，那个元素也算玩家碰过） */
  isHeldCollider(h) {
    const i = this.byCollider.get(h);
    return i !== undefined && this.list[i].state === EL_HELD;
  }

  /** 某个碰撞体被玩家（车 / 被抓着的元素）碰到了：它所在的整个单元记为「碰过」 */
  markTouched(h) {
    const i = this.byCollider.get(h);
    if (i === undefined) return;
    const e = this.list[i];
    if (!e.body) return;
    const idxs = this.bodyEls.get(e.body.handle);
    if (idxs) for (let k = 0; k < idxs.length; k++) this.list[idxs[k]].touched = true;
    else e.touched = true;
  }

  /**
   * 每隔 P.checkInterval 秒（模拟时间）调用一次：动态单元里有元素被玩家碰过、而且单元里每个元素都「躺在地上」
   * （轴线与竖直方向夹角 ≥ P.tiltDeg、中心离地 ≤ P.maxHeight）就累计时间，连续躺满 P.lyingSeconds 秒就移除。
   * 被移除元素的回传 id 写进 out（调用方负责注销 id、通知主线程）。返回移除的个数。
   */
  stepDespawn(dt, P, out) {
    out.length = 0;
    const cosT = Math.cos(P.tiltDeg * Math.PI / 180);
    const prev = this._lying, next = this._lying2;
    next.clear();
    const kill = this._removeTmp;
    kill.length = 0;
    for (const [h, idxs] of this.bodyEls) {
      if (!idxs.length) continue;
      const e0 = this.list[idxs[0]];
      if (e0.state !== EL_FREE || !e0.body) continue;
      let touched = false, lying = true;
      for (let k = 0; k < idxs.length; k++) {
        const e = this.list[idxs[k]];
        if (e.touched) touched = true;
        const a = this.axisOf(e, AX_A);
        if (Math.abs(a.ay) > cosT || a.y > P.maxHeight) { lying = false; break; }
      }
      if (!touched || !lying) continue;
      const t = (prev.get(h) || 0) + dt;
      if (t >= P.lyingSeconds) kill.push(e0.body);
      else next.set(h, t);
    }
    this._lying = next; this._lying2 = prev;
    for (let k = 0; k < kill.length; k++) this.despawn(kill[k], out);
    return out.length;
  }

  /** 把一个单元（刚体 + 上面全部元素）从物理世界里移除；元素条目保留（状态 EL_REMOVED、没有刚体）。被移除的回传 id 追加到 out */
  despawn(body, out) {
    const idxs = [...(this.bodyEls.get(body.handle) || [])];
    for (let i = this.ignoreList.length - 1; i >= 0; i--) {
      const en = this.ignoreList[i];
      if (idxs.includes(en.a) || idxs.includes(en.b)) this._ignoreEnd(i);
    }
    this.falling.delete(body.handle);
    this._lying.delete(body.handle);
    const pi = this.pendingSleep.indexOf(body);
    if (pi >= 0) this.pendingSleep.splice(pi, 1);
    for (const i of idxs) {
      const e = this.list[i];
      this._removeFromStack(e);
      this._detach(e);                  // 拿掉碰撞体；刚体空了就一起删掉
      e.state = EL_REMOVED;
      e.local = null;
      if (e.id >= 0) out.push(e.id);
      e.id = -1;
    }
  }

  /**
   * 生成一个直接挂在钩爪上的 Pin（6.5 Preload）。
   * clawWorld7：钩爪世界位姿；upOffset：Pin 中心在钩爪夹持中心上方的距离（米）。
   * 返回 { body, rel }（rel = 相对钩爪的位姿）
   */
  spawnHeldPin(colors, up, clawWorld7, upOffset) {
    const el = this._newElement('pin', colors, null, EL_HELD);
    el.touched = true;              // Preload 开局就在爪子里：不算「抓取」，不参与抓取 → 放入用时（赛前可能停了很久）
    const flip = colors[0] !== colors[1] && up !== colors[0];
    const rel = Float64Array.of(0, upOffset, 0, flip ? 1 : 0, 0, 0, flip ? 0 : 1);
    const wp = poseMul(clawWorld7, rel, new Float64Array(7));
    const body = this.makeBody(false, wp, false, true);
    body.enableCcd(true);
    this._attach(el, body, null);
    el.id = this.register(body, 'pin', el.idx, { colors, cupUp: null }, null);
    return { body, rel, el };
  }
}

const AX_A = { x: 0, y: 0, z: 0, ax: 0, ay: 1, az: 0 };
const AX_B = { x: 0, y: 0, z: 0, ax: 0, ay: 1, az: 0 };
const _vec = { x: 0, y: 0, z: 0 };
const HIT = { vel: false, x: 0, y: 0, z: 0, mOther: 0 };
const SHAPE_CONTACT = { distance: 0, point1: { x: 0, y: 0, z: 0 }, point2: { x: 0, y: 0, z: 0 }, normal1: { x: 0, y: 0, z: 0 }, normal2: { x: 0, y: 0, z: 0 } };

function pairKey(a, b) { return a < b ? a * 4096 + b : b * 4096 + a; }

/** 把单位向量 a 转到单位向量 b 的最短旋转（robot.js 抓取时扶正元素也用这个） */
function quatFromTo(ax, ay, az, bx, by, bz) {
  const d = ax * bx + ay * by + az * bz;
  if (d > 0.999999) return { x: 0, y: 0, z: 0, w: 1 };
  if (d < -0.999999) return { x: 1, y: 0, z: 0, w: 0 };
  const cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx;
  const w = 1 + d, l = Math.hypot(cx, cy, cz, w);
  return { x: cx / l, y: cy / l, z: cz / l, w: w / l };
}

/** 位姿 p、q（[..., qx,qy,qz,qw]）的旋转球面插值 → out {x,y,z,w} */
function slerp7(p, q, u, out) {
  let ax = p[3], ay = p[4], az = p[5], aw = p[6];
  let bx = q[3], by = q[4], bz = q[5], bw = q[6];
  let d = ax * bx + ay * by + az * bz + aw * bw;
  if (d < 0) { bx = -bx; by = -by; bz = -bz; bw = -bw; d = -d; }
  let k0 = 1 - u, k1 = u;
  if (d < 0.9995) { const th = Math.acos(d), s = Math.sin(th); k0 = Math.sin((1 - u) * th) / s; k1 = Math.sin(u * th) / s; }
  out.x = ax * k0 + bx * k1; out.y = ay * k0 + by * k1; out.z = az * k0 + bz * k1; out.w = aw * k0 + bw * k1;
  const l = Math.hypot(out.x, out.y, out.z, out.w);
  out.x /= l; out.y /= l; out.z /= l; out.w /= l;
  return out;
}
const NEST = { cupHalf: 0, pinHalf: 0, depth: 0 };
const PT7 = new Float64Array(7);
const PT7B = new Float64Array(7);
const TMP7C = new Float64Array(7);

const IDENTITY7 = Float64Array.of(0, 0, 0, 0, 0, 0, 1);
const ZERO3 = { x: 0, y: 0, z: 0 };
const TMP7 = new Float64Array(7);
const TMP7B = new Float64Array(7);

// ================= 主线程侧：外观 =================

/** Pin 外形（A5）：八棱锥台 + 法兰 + 八棱锥台。返回带 half 属性（1 = +Y 半边）的几何体 */
function buildPinGeometry(THREE, D) {
  const pts = [];
  const tipL = 0.0162;
  const y0 = -D.pinHalf, yF0 = -D.flangeHalf, yF1 = D.flangeHalf, y1 = D.pinHalf;
  const chamfer = 0.003;
  // Lathe 轮廓（从下到上）
  pts.push(new THREE.Vector2(0.0001, y0));
  pts.push(new THREE.Vector2(D.pinTipR, y0));
  pts.push(new THREE.Vector2(D.pinTipR, y0 + tipL));
  pts.push(new THREE.Vector2(D.pinTaperR, yF0 - chamfer));
  pts.push(new THREE.Vector2(D.pinFlangeRc * 0.94, yF0));
  pts.push(new THREE.Vector2(D.pinFlangeRc, yF0 + chamfer));
  pts.push(new THREE.Vector2(D.pinFlangeRc, yF1 - chamfer));
  pts.push(new THREE.Vector2(D.pinFlangeRc * 0.94, yF1));
  pts.push(new THREE.Vector2(D.pinTaperR, yF1 + chamfer));
  pts.push(new THREE.Vector2(D.pinTipR, y1 - tipL));
  pts.push(new THREE.Vector2(D.pinTipR, y1));
  pts.push(new THREE.Vector2(0.0001, y1));
  const g = new THREE.LatheGeometry(pts, 8, Math.PI / 8); // 八棱
  return g.toNonIndexed ? g.toNonIndexed() : g;
}

/**
 * Cup 外形（A6）：沙漏形薄壁（内外两层壁 + 口沿翻边），两端口 Ø80.2、腰部 Ø59。
 * which = 'gray'：本体 +Y 的不透明半（含中间隔板）；'clear'：本体 -Y 的透明半。两半分开建，透明半单独渲染。
 */
function buildCupGeometry(THREE, D, which) {
  const r1 = D.cupR, r0 = D.cupWaistR, h = D.cupHalf, t = 0.0025;
  const V = (x, y) => new THREE.Vector2(x, y);
  const pts = which === 'gray'
    ? [ // 隔板上表面 → 内壁向上 → 口沿 → 外壁向下到腰部 → 隔板下表面
      V(0.0001, 0.002), V(r0 - t, 0.002), V(r1 - t - 0.004, h - 0.009), V(r1 - t, h), V(r1, h),
      V(r1, h - 0.006), V(r1 - 0.004, h - 0.009), V(r0, 0), V(r0 - t, -0.002), V(0.0001, -0.002)]
    : [ // 腰部外壁 → 向下到口沿 → 内壁回到隔板下沿
      V(r0, 0), V(r1 - 0.004, -h + 0.009), V(r1, -h + 0.006), V(r1, -h), V(r1 - t, -h),
      V(r1 - t - 0.004, -h + 0.009), V(r0 - t, -0.002)];
  return new THREE.LatheGeometry(pts, 40);
}

/**
 * 元素外观：Pin 一个 InstancedMesh（双色用每实例颜色属性，不拆网格）；Cup 的不透明半、透明半各一个 InstancedMesh
 * （共用同一套实例矩阵）。透明半是真正的半透明塑料壳：低不透明度 + 菲涅耳边缘（掠射角更亮、更不透明，看得出轮廓），
 * 不写深度、不投影；所有透明半一次绘制，不做逐个排序（5.7 的「不排序、能合批」要求不变；原来的 alpha hash 抖动噪点太重，按队伍要求改）。
 * @param T { THREE, TSL }
 * @returns { pins, cups, setMeta(list), update(physics) }
 */
function createElementViews(T, cfg, capacity) {
  const { THREE, TSL } = T;
  const { instancedBufferAttribute, positionGeometry, mix, step, float, dot, normalView, positionViewDirection } = TSL;
  const D = elementDims(cfg.elements);
  const C = cfg.elements.colors;
  const colorOf = (ch) => ch === 'R' ? C.red : ch === 'B' ? C.blue : C.yellow;

  // ---- Pin ----
  const pinGeo = buildPinGeometry(THREE, D);
  const pinCap = capacity.pins;
  // 每个实例两种颜色（上半 A、下半 B）：用实例属性，不拆成两个网格（5.7）
  const colA = new THREE.InstancedInterleavedBuffer(new Float32Array(pinCap * 3), 3);
  const colB = new THREE.InstancedInterleavedBuffer(new Float32Array(pinCap * 3), 3);
  const pinMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.55, metalness: 0.0 });
  // 本体 +Y 半边用颜色 A，-Y 半边用颜色 B
  pinMat.colorNode = mix(instancedBufferAttribute(colB, 'vec3'), instancedBufferAttribute(colA, 'vec3'), step(float(0), positionGeometry.y));
  const pins = new THREE.InstancedMesh(pinGeo, pinMat, pinCap);
  pins.count = 0;
  pins.frustumCulled = false;
  pins.castShadow = true; pins.receiveShadow = true;
  pins.name = 'pins';

  // ---- Cup：不透明半（灰）+ 透明半 ----
  // 注意：颜色直接给材质的 color（hex）；TSL 里 vec3(new THREE.Color()) 在 r186 里会得到黑色（实测），Cup 会整个变黑
  const cupMat = new THREE.MeshStandardNodeMaterial({ color: C.cupGray, roughness: 0.45, metalness: 0.0, side: THREE.DoubleSide });
  const cups = new THREE.InstancedMesh(buildCupGeometry(THREE, D, 'gray'), cupMat, capacity.cups);
  cups.count = 0;
  cups.frustumCulled = false;
  cups.castShadow = true; cups.receiveShadow = true;
  cups.name = 'cups';
  const clearMat = new THREE.MeshStandardNodeMaterial({
    color: C.cupClear, roughness: 0.06, metalness: 0.0, side: THREE.DoubleSide, transparent: true, depthWrite: false,
  });
  const facing = dot(normalView, positionViewDirection).abs();       // 1 = 正对视线，0 = 掠射
  clearMat.opacityNode = mix(float(0.1), float(0.55), facing.oneMinus().pow(float(2.5)));
  const cupsClear = new THREE.InstancedMesh(buildCupGeometry(THREE, D, 'clear'), clearMat, capacity.cups);
  cupsClear.count = 0;
  cupsClear.frustumCulled = false;
  cupsClear.castShadow = false; cupsClear.receiveShadow = true;
  cupsClear.renderOrder = 1;
  cupsClear.name = 'cups-clear';

  // body id → (mesh, instance)；以及反查：实例 → id（拖动摆放时射线选中实例用）
  const slotMesh = new Int8Array(capacity.bodies).fill(-1); // 0 = pin, 1 = cup
  const slotIndex = new Int32Array(capacity.bodies).fill(-1);
  const pinIds = new Int32Array(capacity.pins).fill(-1);
  const cupIds = new Int32Array(capacity.cups).fill(-1);
  const ids = [];
  const tmpColor = new THREE.Color();
  const m4 = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

  // ---- 接触阴影（SPEC 14.1 blob shadow）----
  // 每个元素底下地面上一小块径向渐变的暗斑，一次 draw call 画完；实例 i = Pin 槽位 i，pinCap + i = Cup 槽位 i。
  // 队伍要求：**不管哪个画质档都常开** —— 开了实时阴影也留着（强度调低），因为站位视角俯视角很大，
  // 没有这块贴地的暗斑很难看出 Pin / Cup 到底落在地面哪个位置，容易对不准。
  const blobCap = capacity.pins + capacity.cups;
  const blobs = new THREE.InstancedMesh(makeBlobGeometry(THREE), makeBlobMaterial(THREE, 0.55), blobCap);
  blobs.name = 'element-blobs';
  blobs.frustumCulled = false;
  blobs.visible = false;
  blobs.renderOrder = -1;
  for (let i = 0; i < blobCap; i++) blobs.setMatrixAt(i, ZERO);
  let blobsOn = false, blobsAll = false;
  const blobOf = (id) => (slotMesh[id] === 0 ? slotIndex[id] : capacity.pins + slotIndex[id]);
  /** 按元素位姿摆假阴影：圆斑，元素躺倒时沿轴线方向拉长；离地太高（被举着、在高 Goal 上）就不画 */
  function placeBlob(b, kind, p, q) {
    if (p.y > 0.35) { blobs.setMatrixAt(b, ZERO); return; }
    const ax = 2 * (q.x * q.y - q.z * q.w), ay = 1 - 2 * (q.x * q.x + q.z * q.z), az = 2 * (q.y * q.z + q.x * q.w);
    // 宽度按元素自己的粗细来（比本体大一圈，渐变边缘淡出）：竖着的时候暗斑紧贴底面一圈，落点看得更准
    const w = kind === 'pin' ? D.pinFlangeRc * 2.6 : D.cupR * 2.4, len = kind === 'pin' ? D.pinH : D.cupH;
    const hl = Math.hypot(ax, az);
    const dx = hl > 1e-4 ? ax / hl : 0, dz = hl > 1e-4 ? az / hl : 1;
    const sz = w + (1 - Math.abs(ay)) * len * 0.85;
    // 列：本体 X → 与轴线垂直的水平方向 × w；本体 Z → 轴线的水平方向 × sz
    m4.set(dz * w, 0, dx * sz, p.x,
      0, 1, 0, 0.0025,
      -dx * w, 0, dz * sz, p.z,
      0, 0, 0, 1);
    blobs.setMatrixAt(b, m4);
  }

  /** 清空全部实例（物理世界重建时） */
  function clear() {
    pins.count = 0; cups.count = 0; cupsClear.count = 0;
    slotMesh.fill(-1); slotIndex.fill(-1); pinIds.fill(-1); cupIds.fill(-1);
    ids.length = 0;
    for (let i = 0; i < blobCap; i++) blobs.setMatrixAt(i, ZERO);
    blobs.instanceMatrix.needsUpdate = true;
  }

  /** 选中的实例 → 回传 id；-1 = 没有 */
  function idAt(mesh, instanceId) {
    if (instanceId === undefined || instanceId < 0) return -1;
    return mesh === pins ? pinIds[instanceId] : (mesh === cups || mesh === cupsClear) ? cupIds[instanceId] : -1;
  }

  function add(meta) {
    if (meta.id < 0 || meta.id >= capacity.bodies) return false;
    if (slotMesh[meta.id] >= 0) remove(meta.id);           // id 被回收再利用（消失的元素）：先清掉旧实例
    if (meta.kind === 'pin' ? pins.count >= capacity.pins : cups.count >= capacity.cups) return false;
    if (meta.kind === 'pin') {
      const i = pins.count++;
      pinIds[i] = meta.id;
      slotMesh[meta.id] = 0; slotIndex[meta.id] = i;
      tmpColor.setHex(colorOf(meta.colors[0]));
      colA.array[i * 3] = tmpColor.r; colA.array[i * 3 + 1] = tmpColor.g; colA.array[i * 3 + 2] = tmpColor.b;
      tmpColor.setHex(colorOf(meta.colors[1]));
      colB.array[i * 3] = tmpColor.r; colB.array[i * 3 + 1] = tmpColor.g; colB.array[i * 3 + 2] = tmpColor.b;
      colA.needsUpdate = true; colB.needsUpdate = true;
      pins.setMatrixAt(i, ZERO);                            // 第一个位姿到之前不显示（槽位可能是回收来的）
      pins.instanceMatrix.needsUpdate = true;
    } else {
      const i = cups.count++;
      cupsClear.count = cups.count;
      cupIds[i] = meta.id;
      slotMesh[meta.id] = 1; slotIndex[meta.id] = i;
      cups.setMatrixAt(i, ZERO); cupsClear.setMatrixAt(i, ZERO);
      cups.instanceMatrix.needsUpdate = true; cupsClear.instanceMatrix.needsUpdate = true;
    }
    ids.push(meta.id);
    return true;
  }

  /**
   * 拿掉一个元素的实例（队伍要求的「躺在地上超过 10 秒消失」）：把最后一个实例挪进空出来的槽位，保持实例紧凑。
   * 返回是否真的拿掉了。
   */
  function remove(id) {
    if (id < 0 || id >= capacity.bodies || slotMesh[id] < 0) return false;
    const i = slotIndex[id];
    if (slotMesh[id] === 0) {
      const last = pins.count - 1;
      if (i !== last) {
        const moved = pinIds[last];
        pins.getMatrixAt(last, m4); pins.setMatrixAt(i, m4);
        for (let c = 0; c < 3; c++) { colA.array[i * 3 + c] = colA.array[last * 3 + c]; colB.array[i * 3 + c] = colB.array[last * 3 + c]; }
        blobs.getMatrixAt(last, m4); blobs.setMatrixAt(i, m4);
        pinIds[i] = moved; slotIndex[moved] = i;
      }
      blobs.setMatrixAt(last, ZERO);
      pinIds[last] = -1;
      pins.count = last;
      colA.needsUpdate = true; colB.needsUpdate = true;
      pins.instanceMatrix.needsUpdate = true;
    } else {
      const last = cups.count - 1;
      if (i !== last) {
        const moved = cupIds[last];
        cups.getMatrixAt(last, m4); cups.setMatrixAt(i, m4); cupsClear.setMatrixAt(i, m4);
        blobs.getMatrixAt(capacity.pins + last, m4); blobs.setMatrixAt(capacity.pins + i, m4);
        cupIds[i] = moved; slotIndex[moved] = i;
      }
      blobs.setMatrixAt(capacity.pins + last, ZERO);
      cupIds[last] = -1;
      cups.count = last; cupsClear.count = last;
      cups.instanceMatrix.needsUpdate = true; cupsClear.instanceMatrix.needsUpdate = true;
    }
    blobs.instanceMatrix.needsUpdate = true;
    slotMesh[id] = -1; slotIndex[id] = -1;
    const k = ids.indexOf(id);
    if (k >= 0) { ids[k] = ids[ids.length - 1]; ids.pop(); }
    return true;
  }

  /**
   * 每帧：只更新本帧仍在插值 / 刚被更新的实例（7.4：主线程只更新这些实例）。
   * 返回本帧有没有实例动过（主线程据此决定要不要重画、要不要重算阴影）。
   */
  function update(physics) {
    let pinDirty = false, cupDirty = false;
    const all = blobsOn && blobsAll;
    for (let k = 0; k < ids.length; k++) {
      const id = ids[k];
      if (!physics.needsUpdate(id) && !all) continue;
      if (!physics.getPose(id, pos, quat)) continue;
      m4.compose(pos, quat, one);
      if (slotMesh[id] === 0) { pins.setMatrixAt(slotIndex[id], m4); pinDirty = true; }
      else { cups.setMatrixAt(slotIndex[id], m4); cupsClear.setMatrixAt(slotIndex[id], m4); cupDirty = true; }
      if (blobsOn) placeBlob(blobOf(id), slotMesh[id] === 0 ? 'pin' : 'cup', pos, quat);
    }
    if (all) blobsAll = false;
    if (pinDirty) pins.instanceMatrix.needsUpdate = true;
    if (cupDirty) { cups.instanceMatrix.needsUpdate = true; cupsClear.instanceMatrix.needsUpdate = true; }
    if (blobsOn && (pinDirty || cupDirty)) blobs.instanceMatrix.needsUpdate = true;
    return pinDirty || cupDirty;
  }

  /** 直接摆一个元素（联机客机：自己车上抓着的元素跟着本地预测的车走，见 main.js） */
  function setPose(id, p, q) {
    if (!(id >= 0) || slotMesh[id] < 0 || slotIndex[id] < 0) return false;
    m4.compose(p, q, one);
    if (slotMesh[id] === 0) { pins.setMatrixAt(slotIndex[id], m4); pins.instanceMatrix.needsUpdate = true; }
    else { cups.setMatrixAt(slotIndex[id], m4); cupsClear.setMatrixAt(slotIndex[id], m4); cups.instanceMatrix.needsUpdate = true; cupsClear.instanceMatrix.needsUpdate = true; }
    return true;
  }

  /** 假阴影开关（低画质档）：打开时下一帧把所有元素的假阴影重新摆一遍 */
  /** on：开 / 关；strength：整体浓淡（0–1，开了实时阴影时调低，免得和真阴影叠成一团黑） */
  function setBlobs(on, strength) {
    blobsOn = !!on;
    blobs.visible = blobsOn;
    if (typeof strength === 'number') { blobs.material.opacity = Math.max(0, Math.min(1, strength)); blobs.material.needsUpdate = true; }
    if (blobsOn) blobsAll = true;
  }

  return { pins, cups, cupsClear, blobs, add, remove, clear, idAt, update, setPose, setBlobs, slotMesh, slotIndex, ids };
}

/** 假阴影的几何体：水平放在地上的 1×1 方片（本体 XZ 平面，法线朝上） */
function makeBlobGeometry(THREE) {
  const g = new THREE.PlaneGeometry(1, 1);
  g.rotateX(-Math.PI / 2);
  return g;
}

/** 假阴影的材质：径向渐变的半透明黑斑（不写深度、往地面方向偏一点避免闪烁）。车底下那块也用它 */
function makeBlobMaterial(THREE, strength) {
  const px = 64;
  const cvs = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(px, px) : Object.assign(document.createElement('canvas'), { width: px, height: px });
  const g = cvs.getContext('2d');
  const grad = g.createRadialGradient(px / 2, px / 2, 0, px / 2, px / 2, px / 2);
  grad.addColorStop(0, `rgba(0,0,0,${strength})`);
  grad.addColorStop(0.55, `rgba(0,0,0,${strength * 0.6})`);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, px, px);
  const tex = new THREE.CanvasTexture(cvs);
  return new THREE.MeshBasicMaterial({
    color: 0x000000, map: tex, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
}

/**
 * 8.3 自由摆放（无限训练）：鼠标 / 触摸按住任意 Pin / Cup 拖到任意位置，松手后交给物理（在 Goal 上方松手会吸附）。
 * 射线选中实例 → Worker 把该元素所在单元改成运动学并跟着指针在地面上移动。
 * enabled()：当前是否允许拖动（无限训练、未暂停）。
 */
function createElementDragger(THREE, canvas, camera, views, physics, enabled) {
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const hit = new THREE.Vector3();
  const hits = [];
  let dragId = -1, pointerId = -1, pendX = 0, pendZ = 0, pend = false;
  const toNdc = (e) => {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (dragId >= 0 || !enabled() || (e.pointerType === 'mouse' && e.button !== 0)) return;
    toNdc(e);
    ray.setFromCamera(ndc, camera);
    views.pins.computeBoundingSphere(); views.cups.computeBoundingSphere(); views.cupsClear.computeBoundingSphere();
    hits.length = 0;
    ray.intersectObjects([views.pins, views.cups, views.cupsClear], false, hits);
    if (!hits.length) return;
    const id = views.idAt(hits[0].object, hits[0].instanceId);
    if (id < 0) return;
    dragId = id; pointerId = e.pointerId;
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* 合成事件 */ }
    physics.send({ type: 'dragStart', id });
    e.preventDefault();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== pointerId || dragId < 0) return;
    toNdc(e);
    ray.setFromCamera(ndc, camera);
    if (!ray.ray.intersectPlane(plane, hit)) return;
    // 限制在围栏内
    const lim = 1.75;
    pendX = Math.max(-lim, Math.min(lim, hit.x)); pendZ = Math.max(-lim, Math.min(lim, hit.z));
    if (!pend) { pend = true; requestAnimationFrame(flush); }  // 每帧最多发一次
  });
  const flush = () => { pend = false; if (dragId >= 0) physics.send({ type: 'dragMove', x: pendX, z: pendZ }); };
  const end = (e) => {
    if (e.pointerId !== pointerId || dragId < 0) return;
    dragId = -1; pointerId = -1;
    physics.send({ type: 'dragEnd' });
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  return { get dragging() { return dragId >= 0; } };
}
return { elementDims, stackCenterY, pinInGoalY, normPinType, parseLayout, validateLayout, EL_FREE, EL_LOCKED, EL_HELD, EL_SNAPPING, EL_REMOVED, poseMul, poseInv, ElementSystem, quatFromTo, createElementViews, createElementDragger, makeBlobGeometry, makeBlobMaterial };
});
