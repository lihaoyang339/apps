// 场地、围栏、地胶、胶带线、Goal、Toggle、Loader 建模（SPEC 第 4、5 节）
// ---------------------------------------------------------------
// 本模块顶层只含纯逻辑（坐标换算、几何判定、碰撞体描述），不导入 three / rapier：
//   - Worker 里用 buildFieldColliders(RAPIER, ...) 建静态碰撞体（RAPIER 由调用方注入）；
//   - 主线程用 buildFieldView(THREE, ...) 建外观（THREE 由调用方注入）。
// 数据来源（场地坐标）：
//   https://www.vexrobotics.com/v5/competition/vrc-current-game
//   https://api.vex.com/vr/home/playgrounds/v5rc_override.html（VEXcode VR 官方 GPS 坐标）
//   官方场地 CAD：https://link.vex.com/docs/26-27/v5rc/field-cad
//   Game Manual Appendix A（A5–A7 为 Pin、Cup、Goal 图纸；A8 Toggle；A9 Loader）

// =============== 第 4 节：坐标系与单位（全项目统一使用） ===============
// GPS：场地中心 (0,0)，单位 mm，+Y 指向场地上方；heading 0° 指向 +Y，顺时针为正。
// 内部（物理 + 渲染）：米；three.x = gpsX / 1000，three.z = -gpsY / 1000，three.y 向上。

/** GPS(mm) → 世界坐标(m)。hMm 为离地高度(mm)。out 需预先分配（热路径不新建对象）。 */

// 依赖：js/meshMerge.js
VEX.define("js/field.js", ["js/meshMerge.js"], function () {
'use strict';
const { mergeByMaterial } = VEX.req("js/meshMerge.js");
function gpsToWorld(gx, gy, hMm, out) {
  out.x = gx / 1000;
  out.y = hMm / 1000;
  out.z = -gy / 1000;
  return out;
}

/** 世界坐标(m) → GPS(mm)。out.x/out.y 为 GPS 的 x/y，out.h 为离地高度(mm)。 */
function worldToGps(wx, wy, wz, out) {
  out.x = wx * 1000;
  out.y = -wz * 1000;
  out.h = wy * 1000;
  return out;
}

/** GPS heading(°，顺时针，0 指向 +Y) → 绕世界 +Y 轴的偏航角(rad，右手系，逆时针为正)。车头本体方向为 -Z。 */
function headingToYaw(deg) {
  return -deg * Math.PI / 180;
}

/** 偏航角(rad) → GPS heading(°，0–360)。 */
function yawToHeading(yaw) {
  let d = -yaw * 180 / Math.PI;
  d %= 360;
  if (d < 0) d += 360;
  return d;
}

/** 由四元数算出车头(-Z)在水平面上的 GPS heading(°)。 */
function headingFromQuat(qx, qy, qz, qw) {
  // 本体 -Z 轴在世界中的方向 = -(第三列)
  const fx = -(2 * (qx * qz + qw * qy));
  const fz = -(1 - 2 * (qx * qx + qy * qy));
  // GPS：x = fx，y = -fz；heading = atan2(x, y)
  let d = Math.atan2(fx, -fz) * 180 / Math.PI;
  if (d < 0) d += 360;
  return d;
}

// =============== 5.5 象限、Midfield、Autonomous Line ===============

/** 点所在象限（两条对角线分出的四个三角形）：'N' | 'E' | 'S' | 'W'。 */
function quadrantOf(gx, gy) {
  if (Math.abs(gy) >= Math.abs(gx)) return gy >= 0 ? 'N' : 'S';
  return gx >= 0 ? 'E' : 'W';
}

/** Autonomous Line 双线（含两条线之间的空隙）的半宽（mm） */
function autonBandHalf(field) {
  return ((field.autonLine.pairSpacing || 0) + field.tape.width) / 2;
}

/**
 * 点相对 Autonomous Line 的一侧：'red' | 'blue' | 'line'。
 * 手册 B1 定义：Autonomous Line = 斜穿场地、并绕过 Midfield 的那一对白色胶带线，以及两条线之间的空间。
 * 所以落在双线带内、或 Midfield（含边界胶带）内的点都算「在线上」，不属于任何一方。
 */
function autonSide(field, gx, gy) {
  const L = field.autonLine;
  const n = Math.hypot(L.a, L.b);
  const d = (L.a * gx + L.b * gy + L.c) / n; // 到对角线的有符号距离(mm)
  if (Math.abs(d) <= autonBandHalf(field)) return 'line';
  if (L.aroundMidfield && midfieldContains(field, gx, gy, midfieldRadius(field, 'outer'))) return 'line';
  return Math.sign(d) === L.redSign ? 'red' : 'blue';
}

/** 象限属于哪一方（按其中的 Alliance Goal 颜色）。 */
function quadrantAlliance(field, q) {
  for (const g of field.goals) {
    if (g.alliance !== 'neutral' && quadrantOf(g.pos[0], g.pos[1]) === q) return g.alliance;
  }
  return 'neutral';
}

/**
 * Midfield 边界「半径」（mm）。config 里的 radius 是边界胶带的中心线（菱形顶点在 (±r,0)、(0,±r)）。
 * which：'inner' = 胶带内沿（手册：Midfield 由白色胶带正方形的内沿围成）；'outer' = 胶带外沿。
 */
function midfieldRadius(field, which) {
  const m = field.midfield;
  const half = field.tape.width / 2 * (m.shape === 'diamond' ? Math.SQRT2 : 1); // 菱形沿坐标轴方向的线宽 = w·√2
  return which === 'outer' ? m.radius + half : m.radius - half;
}

function midfieldContains(field, gx, gy, r) {
  if (field.midfield.shape === 'diamond') return Math.abs(gx) + Math.abs(gy) <= r;
  return Math.abs(gx) <= r && Math.abs(gy) <= r;
}

/** 点是否在 Midfield（胶带内沿围成的无限高垂直投影）内。 */
function inMidfield(field, gx, gy) {
  return midfieldContains(field, gx, gy, midfieldRadius(field, 'inner'));
}

/**
 * 凸多边形（GPS 点列 xs/ys，n 个点）是否与 Midfield 相交——「车的任何部分在 Midfield 的投影内」。
 * 用分离轴定理；Midfield 为菱形（或正方形）。全部用传入的数组，不新建对象。
 */
function polygonTouchesMidfield(field, xs, ys, n) {
  const m = field.midfield;
  const r = midfieldRadius(field, 'inner');
  // 1) 多边形任一点在 Midfield 内
  for (let i = 0; i < n; i++) if (inMidfield(field, xs[i], ys[i])) return true;
  // 2) 分离轴：Midfield 的边法线 + 多边形的边法线
  if (m.shape === 'diamond') {
    // 菱形 |x|+|y|<=r 的两条边法线方向 (1,1)、(1,-1)
    for (let k = 0; k < 2; k++) {
      const ax = 1, ay = k === 0 ? 1 : -1;
      let mn = Infinity, mx = -Infinity;
      for (let i = 0; i < n; i++) { const p = xs[i] * ax + ys[i] * ay; if (p < mn) mn = p; if (p > mx) mx = p; }
      if (mn > r || mx < -r) return false;
    }
  } else {
    let mnx = Infinity, mxx = -Infinity, mny = Infinity, mxy = -Infinity;
    for (let i = 0; i < n; i++) {
      if (xs[i] < mnx) mnx = xs[i]; if (xs[i] > mxx) mxx = xs[i];
      if (ys[i] < mny) mny = ys[i]; if (ys[i] > mxy) mxy = ys[i];
    }
    if (mnx > r || mxx < -r || mny > r || mxy < -r) return false;
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = -(ys[j] - ys[i]), ay = xs[j] - xs[i];
    let mn = Infinity, mx = -Infinity;
    for (let k = 0; k < n; k++) { const p = xs[k] * ax + ys[k] * ay; if (p < mn) mn = p; if (p > mx) mx = p; }
    // Midfield 顶点在该轴上的投影范围
    let mmn = Infinity, mmx = -Infinity;
    for (let v = 0; v < 4; v++) {
      const vx = m.shape === 'diamond' ? (v === 0 ? r : v === 2 ? -r : 0) : (v < 2 ? r : -r);
      const vy = m.shape === 'diamond' ? (v === 1 ? r : v === 3 ? -r : 0) : (v === 0 || v === 3 ? r : -r);
      const p = vx * ax + vy * ay;
      if (p < mmn) mmn = p; if (p > mmx) mmx = p;
    }
    if (mn > mmx || mx < mmn) return false;
  }
  return true;
}


// =============== 几何：Goal、Toggle、Loader ===============

const C8 = Math.cos(Math.PI / 8);

/** 正八边形外接圆半径（由对边宽算出）。 */
function octagonCircumradius(acrossFlats) {
  return acrossFlats / 2 / C8;
}

/** Goal 顶面高度(mm)。 */
function goalHeight(field, goal) {
  return field.goal.height[goal.type];
}

/**
 * Goal 外形（米，A7）：底座 / 法兰（对边宽 A0）+ 82.5mm 高的八边形台体（底 Af0 → 顶 Af1）+ 顶部插孔。
 */
function goalShape(field, goal) {
  const g = field.goal;
  const H = g.height[goal.type] / 1000;
  const base = g.baseHeight[goal.type] / 1000;
  const yF0 = goal.type === 'alliance' ? g.flangeHeight / 1000 : base;
  return {
    H, yF0,
    A0: g.acrossFlats / 1000,
    Af0: g.frustumBottomAcrossFlats / 1000,
    Af1: g.topAcrossFlats / 1000,
    rs: g.socketDiameter / 2000,
    yS: Math.max(0, H - g.socketDepth / 1000),
  };
}

/** 台体在高度 y 处的对边宽（米） */
function frustumAF(s, y) {
  const u = (y - s.yF0) / Math.max(1e-6, s.H - s.yF0);
  return s.Af0 + (s.Af1 - s.Af0) * Math.max(0, Math.min(1, u));
}

/** Toggle 的铰链轴方向：沿墙方向。返回 'x'（上/下墙）或 'z'（左/右墙）。 */
function toggleAxis(t) {
  return Math.abs(t.pos[1]) > Math.abs(t.pos[0]) ? 'x' : 'z';
}

/** Toggle 所在墙的向内法线（GPS 平面）：上墙 → (0,-1)。 */
function toggleInwardNormal(t, out) {
  if (Math.abs(t.pos[1]) > Math.abs(t.pos[0])) { out.x = 0; out.y = -Math.sign(t.pos[1]); }
  else { out.x = -Math.sign(t.pos[0]); out.y = 0; }
  return out;
}

/**
 * Toggle 本体坐标：+X 沿墙（铰链轴），+Z 指向场内，+Y 向上。返回绕世界 Y 轴的偏航角（rad）。
 * 上墙 0；下墙 π；右墙 −π/2；左墙 +π/2。
 */
function toggleBaseYaw(t) {
  if (Math.abs(t.pos[1]) > Math.abs(t.pos[0])) return t.pos[1] > 0 ? 0 : Math.PI;
  return t.pos[0] > 0 ? -Math.PI / 2 : Math.PI / 2;
}

/**
 * Toggle 三个长面（本体 YZ 截面）的外法线角度：从 +Z（场内水平）量到 +Y（上）。
 * 面 k（0 红 1 蓝 2 黄）法线 = 30° + k·120°。绕本体 +X 右手旋转 φ 后，角度变为 (30° + k·120° − φ)。
 * 稳定状态：贴着安装座的那一面（底面）**不水平**，而是朝场内往上倾 restTiltDeg（队伍说明：30°）——
 * 底面法线在 −90° + restTiltDeg（朝下、偏向场内），另外两面的法线在 30° + restTiltDeg（朝场内斜向上，
 * 就是「场内看到的颜色」）和 150° + restTiltDeg（朝墙外）。所以稳定角 φ = k·120° − restTiltDeg，颜色 k 朝场内。
 */
const TOGGLE_FACE_ANGLE0 = 30;

/** 稳定角相对「底面水平」的偏移（rad）：φ = k·120° + 偏移 */
function toggleRestOffset(field) {
  return -((field && field.toggle.restTiltDeg) || 0) * Math.PI / 180;
}

/** 让颜色 k 朝场内所需的绕本体 +X 旋转角（rad） */
function toggleAngleForColor(k, field) {
  return (k * 120) * Math.PI / 180 + toggleRestOffset(field);
}

/** Loader 所在墙的向内法线（GPS 平面）。Loader 贴着左 / 右墙。 */
function loaderInwardNormal(l, out) {
  out.x = -Math.sign(l.pos[0]); out.y = 0;
  return out;
}

/** Loader 盒子范围（米，世界坐标）：x 从墙内沿到靠场内一侧；装填点在 SPEC 坐标 */
function loaderBox(field, l) {
  const L = field.loader;
  const s = Math.sign(l.pos[0]);
  const inner = field.inner / 1000;
  const xWall = s * inner;
  const xFront = s * (Math.abs(l.pos[0]) - L.depth / 2) / 1000;
  const cz = -l.pos[1] / 1000;
  return {
    s, xWall, xFront, cz,
    x0: Math.min(xWall, xFront), x1: Math.max(xWall, xFront),
    z0: cz - L.width / 2000, z1: cz + L.width / 2000,
    h: L.height / 1000, open: L.openingHeight / 1000, t: L.wallThickness / 1000,
    // Match Load 的生成点：贴着开口面往里一点点。放在 Loader 深处的话抓取口够不到（见 field.config.js → loadInset）
    loadX: xFront + s * (L.loadInset || 0) / 1000, loadZ: cz,
  };
}

// =============== Worker 侧：静态碰撞体 ===============

/**
 * 建场地静态碰撞体：地面、围栏（阶段 1）；Goal、Loader（阶段 2 起）。
 * @returns {{floor: object, walls: object[], goals: object[], loaders: object[]}} 碰撞体句柄
 */
function buildFieldColliders(R, world, field, phys, opts = {}) {
  const G = phys.groups;
  const staticGroups = interactionGroups(G.STATIC, 0xffff & ~G.STATIC); // 场地静态物体之间不检测
  const body = world.createRigidBody(R.RigidBodyDesc.fixed());
  const inner = field.inner / 1000;
  const t = field.wall.thickness / 1000;
  const h = field.wall.height / 1000;
  const out = { body, floor: null, walls: [], goals: [], loaders: [], staticGroups };

  // 地面：顶面在 y = 0。
  // 厚度给足（原来 100mm）：车被穿透修正往下压时，薄地板下面是空的 —— 会一路掉出世界，
  // 看起来就是「车卡了模型被卡飞」。加厚之后最坏情况也只是被压在地板里，会被推回来。
  out.floor = world.createCollider(
    R.ColliderDesc.cuboid(inner + t * 2, 1.5, inner + t * 2).setTranslation(0, -1.5, 0)
      .setFriction(phys.floorFriction).setCollisionGroups(staticGroups).setSolverGroups(staticGroups), body);

  // 围栏：四面墙在内沿之外
  const half = inner + t;
  const wallDefs = [
    [0, h / 2, -(inner + t / 2), half, h / 2, t / 2], // 上（GPS +Y）
    [0, h / 2, inner + t / 2, half, h / 2, t / 2],    // 下
    [inner + t / 2, h / 2, 0, t / 2, h / 2, half],    // 右
    [-(inner + t / 2), h / 2, 0, t / 2, h / 2, half], // 左
  ];
  for (const w of wallDefs) {
    out.walls.push(world.createCollider(
      R.ColliderDesc.cuboid(w[3], w[4], w[5]).setTranslation(w[0], w[1], w[2])
        .setFriction(phys.wallFriction).setCollisionGroups(staticGroups).setSolverGroups(staticGroups), body));
  }

  if (opts.stage >= 2) {
    buildGoalColliders(R, world, field, phys, body, staticGroups, out);
    // Loader 只和底盘、场上元素碰（不挡钩爪，见 physics.config.js → groups.LOADER）
    buildLoaderColliders(R, world, field, phys, body, interactionGroups(G.LOADER, G.CHASSIS | G.ELEMENT | G.LOCKED), out);
  }
  return out;
}

/** Rapier 的 InteractionGroups：高 16 位 = 自己属于哪些组，低 16 位 = 和哪些组检测。 */
function interactionGroups(membership, filter) {
  return ((membership & 0xffff) << 16) | (filter & 0xffff);
}

// 八边形角点角度：面朝 ±x / ±z，角点在 22.5° + k·45°
function octPoint(cx, cz, r, k) {
  const a = (22.5 + k * 45) * Math.PI / 180;
  return [cx + Math.cos(a) * r, cz + Math.sin(a) * r];
}

// 八边形台体（凸包）：y0 处对边宽 A0，y1 处对边宽 A1
function prismHull(R, cx, cz, y0, y1, A0, A1) {
  const pts = new Float32Array(16 * 3);
  const r0 = A0 / 2 / C8, r1 = A1 / 2 / C8;
  for (let k = 0; k < 8; k++) {
    const p0 = octPoint(cx, cz, r0, k), p1 = octPoint(cx, cz, r1, k);
    pts.set([p0[0], y0, p0[1]], k * 3);
    pts.set([p1[0], y1, p1[1]], (k + 8) * 3);
  }
  return R.ColliderDesc.convexHull(pts);
}

// 插孔四周：8 块楔形凸包（内侧八边形内切于插孔圆 → 插孔有效半径 = rs）
function socketRing(R, cx, cz, y0, y1, A0, A1, rs, cb) {
  const ri = rs / C8;
  const r0 = A0 / 2 / C8, r1 = A1 / 2 / C8;
  for (let k = 0; k < 8; k++) {
    const pts = new Float32Array(8 * 3);
    const i0 = octPoint(cx, cz, ri, k), i1 = octPoint(cx, cz, ri, k + 1);
    const o0b = octPoint(cx, cz, r0, k), o1b = octPoint(cx, cz, r0, k + 1);
    const o0t = octPoint(cx, cz, r1, k), o1t = octPoint(cx, cz, r1, k + 1);
    pts.set([i0[0], y0, i0[1], i1[0], y0, i1[1], o0b[0], y0, o0b[1], o1b[0], y0, o1b[1]], 0);
    pts.set([i0[0], y1, i0[1], i1[0], y1, i1[1], o0t[0], y1, o0t[1], o1t[0], y1, o1t[1]], 12);
    cb(R.ColliderDesc.convexHull(pts));
  }
}

// Goal（A7）：静态凸包组合。底座 / 法兰 + 台体；插孔四周用 8 块楔形凸包围成，Pin 下半能插进去。
function buildGoalColliders(R, world, field, phys, body, groups, out) {
  for (const g of field.goals) {
    const s = goalShape(field, g);
    const cx = g.pos[0] / 1000, cz = -g.pos[1] / 1000;
    const parts = [];
    const add = (cd) => parts.push(world.createCollider(cd.setFriction(phys.goalFriction)
      .setCollisionGroups(groups).setSolverGroups(groups), body));
    // 实心部分（插孔底以下）
    const ySolidBase = Math.min(s.yF0, s.yS);
    if (ySolidBase > 0.0005) add(prismHull(R, cx, cz, 0, ySolidBase, s.A0, s.A0));
    if (s.yS > s.yF0 + 0.0005) add(prismHull(R, cx, cz, s.yF0, s.yS, s.Af0, frustumAF(s, s.yS)));
    // 插孔四周
    const cb = (cd) => add(cd);
    if (s.yS < s.yF0) socketRing(R, cx, cz, s.yS, s.yF0, s.A0, s.A0, s.rs, cb);
    const yr = Math.max(s.yS, s.yF0);
    socketRing(R, cx, cz, yr, s.H, frustumAF(s, yr), s.Af1, s.rs, cb);
    out.goals.push(parts);
  }
}

// Loader（A9 竖管）：两侧板 + 朝场内一侧开口以上的前板；顶部敞开，背面就是围栏；底部开口朝场内（车从这里取走元素）。
function buildLoaderColliders(R, world, field, phys, body, groups, out) {
  for (const l of field.loaders) {
    const b = loaderBox(field, l);
    const parts = [];
    const mk = (hx, hy, hz, x, y, z) => parts.push(world.createCollider(
      R.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setFriction(phys.wallFriction)
        .setCollisionGroups(groups).setSolverGroups(groups), body));
    const dx = (b.x1 - b.x0) / 2, mx = (b.x0 + b.x1) / 2;
    mk(dx, b.h / 2, b.t / 2, mx, b.h / 2, b.z0);                          // 侧板
    mk(dx, b.h / 2, b.t / 2, mx, b.h / 2, b.z1);                          // 侧板
    mk(b.t / 2, (b.h - b.open) / 2, (b.z1 - b.z0) / 2, b.xFront, b.open + (b.h - b.open) / 2, b.cz); // 前板（开口以上）
    out.loaders.push(parts);
  }
}

/**
 * 建四个 Toggle 刚体（阶段 2：静态；阶段 5：动态 + 铰链，见 physicsWorker）。
 * 截面为边长 face 的正三角形（外接圆半径 = face/√3，与 A8 的 30.2mm 一致），铰链轴在形心。
 * @param register (body, kind, index) → id
 */
function createToggleBodies(R, world, field, phys, register, dynamic) {
  const G = phys.groups;
  const groups = interactionGroups(G.TOGGLE, G.CHASSIS | G.LIFT | G.ELEMENT | G.HELD | G.LOCKED);
  const T = field.toggle;
  const rc = T.face / 1000 / Math.sqrt(3);
  const hl = T.length / 2000;
  const pts = new Float32Array(6 * 3);
  // 顶点角度（从 +Z 量到 +Y）：−30°、90°、210°
  for (let j = 0; j < 3; j++) {
    const a = (-30 + j * 120) * Math.PI / 180;
    const y = Math.sin(a) * rc, z = Math.cos(a) * rc;
    pts.set([-hl, y, z], j * 3);
    pts.set([hl, y, z], (j + 3) * 3);
  }
  const initK = Math.max(0, T.faceColors.indexOf(T.initialColor));
  const list = [];
  for (let i = 0; i < field.toggles.length; i++) {
    const t = field.toggles[i];
    const yaw = toggleBaseYaw(t);
    const phi = toggleAngleForColor(initK, field);
    const q = quatMulPlain(quatAxis(0, 1, 0, yaw), quatAxis(1, 0, 0, phi));
    const desc = dynamic ? R.RigidBodyDesc.dynamic() : R.RigidBodyDesc.fixed();
    desc.setTranslation(t.pos[0] / 1000, T.axisHeight / 1000, -t.pos[1] / 1000).setRotation(q).setCanSleep(true);
    const body = world.createRigidBody(desc);
    const col = world.createCollider(R.ColliderDesc.convexHull(pts).setMass(phys.toggle.mass)
      .setFriction(phys.toggle.friction).setCollisionGroups(groups).setSolverGroups(groups), body);
    const id = register(body, 'toggle', i);
    list.push({ index: i, id, body, collider: col, yaw, toggle: t });
  }
  return list;
}

/**
 * Toggle 物理（7.3、5.3、12.2）：铰链关节 + 三个稳定角度。
 * - 绕本体 +X 的转角 φ（0 / 120° / 240° 时分别是红 / 蓝 / 黄朝场内，另一面贴合安装座）；
 * - 在稳定角附近 restoreZone 以内施加轻微回正力矩，推到一半时可以停在中间（此时不算 set）；
 * - 吸附（队伍要求）：从上一个落定的面转过 snapDeg 以上，就在 snapTime 左右自动转到下一面；
 * - set 判定（SC4）：某一面贴合并平行（|φ − 稳定角| ≤ 容差）、基本静止、且没有任何车接触它。
 */
class ToggleSystem {
  constructor(R, world, field, phys, list, robotBodies) {
    this.R = R; this.world = world; this.field = field; this.phys = phys;
    this.list = list;
    this.robotBodies = robotBodies;           // 判断“车接触”用：机器人刚体句柄集合
    this.onChange = null;                     // (toggle.id, state) → 计分事件
    this.restOff = toggleRestOffset(field);   // 稳定角偏移（底面倾斜）
    const G = phys.groups;
    // 吸附时 Toggle 暂时穿过车（车身、升降、翻 Toggle 的铝件）：杆正好挡在它转过去的路上，不穿过去就转不完
    this.groupsSolid = interactionGroups(G.TOGGLE, G.CHASSIS | G.LIFT | G.ELEMENT | G.HELD | G.LOCKED);
    this.groupsGhost = interactionGroups(G.TOGGLE, G.ELEMENT | G.HELD | G.LOCKED);
    this._robotFilter = interactionGroups(G.TOGGLE, G.CHASSIS | G.LIFT);   // 查询「车还在不在 Toggle 里」用
    this._overlap = false;
    this._overlapCb = (c) => { const p = c.parent(); if (p && this.robotBodies.has(p.handle)) { this._overlap = true; return false; } return true; };
    const T = phys.toggle;
    for (const tg of list) {
      // 固定锚点（朝向 = 墙的偏航），铰链轴 = 本体 +X
      const anchor = world.createRigidBody(R.RigidBodyDesc.fixed()
        .setTranslation(tg.toggle.pos[0] / 1000, field.toggle.axisHeight / 1000, -tg.toggle.pos[1] / 1000)
        .setRotation(quatAxis(0, 1, 0, tg.yaw)));
      const jd = R.JointData.revolute({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 });
      const joint = world.createImpulseJoint(jd, anchor, tg.body, true);
      joint.setContactsEnabled(false);
      tg.anchor = anchor; tg.joint = joint;
      // 绕铰链轴的转动惯量：均匀正三棱柱绕形心长轴 I = m·a²/12（a = 三角面宽）
      const a = field.toggle.face / 1000;
      tg.inertia = T.mass * a * a / 12;
      tg.state = field.toggle.initialColor;            // 'red' | 'blue' | 'yellow' | null（未 set）
      tg.home = Math.max(0, field.toggle.faceColors.indexOf(field.toggle.initialColor));   // 最近落定的稳定面序号（吸附的起点）
      tg.snapTo = -1;                                  // 正在吸附过去的稳定面序号（-1 = 没在吸附）
      tg.ghost = false;                                // 吸附中 / 刚落定、车还没离开：暂时不和车碰撞（见 step）
      tg.phi = 0; tg.touching = false;
      tg.pushT = 0; tg.pushTorque = 0;
      tg.body.setAngularDamping(0.5);
    }
    this._t = { x: 0, y: 0, z: 0 };
    this._q = { x: 0, y: 0, z: 0, w: 1 };
    this._w = { x: 0, y: 0, z: 0 };
    this._imp = { x: 0, y: 0, z: 0 };
    this._touchCb = (other) => {
      const c = this.world.getCollider(other);
      const p = c && c.parent();
      if (p && this.robotBodies.has(p.handle)) {
        this.world.narrowPhase.contactPair(this._curCol, other, this.world.bodies, this._manCb);
      }
    };
    this._manCb = (m) => { for (let k = 0; k < m.numContacts(); k++) if (m.contactDist(k) <= 0.002) { this._touch = true; return; } };
  }

  /** 每步：回正力矩 + 状态判定 */
  step(dt) {
    const T = this.phys.toggle;
    const zone = T.restoreZoneDeg * Math.PI / 180, tol = T.setToleranceDeg * Math.PI / 180;
    const snap = (T.snapDeg || 180) * Math.PI / 180;
    const colors = this.field.toggle.faceColors;
    for (let i = 0; i < this.list.length; i++) {
      const tg = this.list[i];
      const b = tg.body;
      b.rotation(this._q);
      // φ = 相对墙偏航的、绕本体 +X 的转角
      const h = -tg.yaw / 2;
      const q = this._q;
      // qRel = qYaw⁻¹ ⊗ q，qYaw⁻¹ = (0, −sin(yaw/2), 0, cos(yaw/2))；Toggle 只绕铰链（本体 +X）转，qRel 是纯 X 旋转
      const ax = 0, ay = Math.sin(h), az = 0, aw = Math.cos(h);
      const relX = aw * q.x + ax * q.w + ay * q.z - az * q.y;
      const relW = aw * q.w - ax * q.x - ay * q.y - az * q.z;
      // 相对稳定角偏移（底面倾斜 restTiltDeg）量：0 / 120° / 240° 就是红 / 蓝 / 黄的稳定状态
      let phi = 2 * Math.atan2(relX, relW) - this.restOff;
      phi = ((phi % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      tg.phi = phi;
      const k = Math.round(phi / (2 * Math.PI / 3));
      const stable = k * (2 * Math.PI / 3);
      const err = phi - stable;
      b.angvel(this._w);
      const w = Math.hypot(this._w.x, this._w.y, this._w.z);
      const TAU = 2 * Math.PI, STEP = TAU / 3;
      const wrap = (a) => a - TAU * Math.round(a / TAU);         // → (−π, π]
      // 吸附：转过 snapDeg → 目标定为那个方向的下一面，同时暂时不和车碰撞（setGhost），当场转完。
      // 三棱柱转 120° 外形和原来一样，车还顶在原处 —— 等车上的零件都离开它的范围才恢复碰撞，所以一次后退只翻一面
      if (tg.snapTo < 0 && !tg.ghost) {
        const d = wrap(phi - tg.home * STEP);
        if (Math.abs(d) >= snap) { tg.snapTo = (((tg.home + (d > 0 ? 1 : -1)) % 3) + 3) % 3; this._setGhost(tg, true); }
      }
      if (tg.ghost && tg.snapTo < 0 && !this._robotInside(tg)) this._setGhost(tg, false);
      if (tg.snapTo >= 0) {
        const e = wrap(phi - tg.snapTo * STEP);
        const axx = Math.cos(tg.yaw), axz = -Math.sin(tg.yaw);
        if (Math.abs(e) < tol * 0.5) {
          tg.home = tg.snapTo; tg.snapTo = -1;
          this._w.x = 0; this._w.y = 0; this._w.z = 0;
          b.setAngvel(this._w, true);                          // 落定：停住
        } else {
          // 直接给绕铰链轴的角速度，snapTime 左右转完（限速，避免一下甩过头）
          const wa = Math.max(-8, Math.min(8, -e / Math.max(0.02, T.snapTime || 0.15)));
          this._w.x = axx * wa; this._w.y = 0; this._w.z = axz * wa;
          b.setAngvel(this._w, true);
        }
      } else if (Math.abs(err) <= tol && w < 0.3) tg.home = ((k % 3) + 3) % 3;   // 自己停稳在某一面
      if (tg.snapTo < 0 && !b.isSleeping()) {
        const axx = Math.cos(tg.yaw), axz = -Math.sin(tg.yaw);    // 铰链轴（世界系）
        const wAxis = this._w.x * axx + this._w.z * axz;
        // 外加冲量：轻微回正力矩（只在稳定角附近 restoreZone 以内，推到一半可以停在中间）
        let Jext = 0;
        if (Math.abs(err) < zone && Math.abs(err) > 2e-4) Jext -= T.restoreTorque * err * dt;
        if (tg.pushT > 0) { Jext += tg.pushTorque * dt; tg.pushT -= dt; }   // 调试：持续推动
        // 铰链阻尼（N·m·s/rad）按隐式积分：ω' = (ω + Jext/I) / (1 + k)，k = c·dt/I；阻尼再大也不会数值发散，
        // 恒定力矩 τ 下的稳态角速度正好是 τ/c
        const kd = T.damping * dt / tg.inertia;
        const J = (Jext - tg.inertia * wAxis * kd) / (1 + kd);
        if (Math.abs(J) > 1e-9) {
          this._imp.x = axx * J; this._imp.y = 0; this._imp.z = axz * J;
          b.applyTorqueImpulse(this._imp, false);                // 不主动唤醒，否则刚体永远无法休眠
        }
      }
      // 车是否接触
      this._touch = false;
      this._curCol = tg.collider.handle;
      this.world.narrowPhase.contactPairsWith(tg.collider.handle, this._touchCb);
      tg.touching = this._touch || tg.ghost;          // 穿过车的时候车一定还在它里面 / 刚离开

      const seated = Math.abs(err) <= tol && w < 0.3;
      const state = seated && !tg.touching ? colors[((k % 3) + 3) % 3] : null;
      if (state !== tg.state) {
        tg.state = state;
        if (this.onChange) this.onChange(tg.toggle.id, state);
      }
    }
  }

  /** 吸附时暂时不和车碰撞（ghost = true），车离开后恢复 */
  _setGhost(tg, ghost) {
    tg.ghost = ghost;
    const g = ghost ? this.groupsGhost : this.groupsSolid;
    tg.collider.setCollisionGroups(g); tg.collider.setSolverGroups(g);
  }

  /** 车（任一碰撞体）是否还和这个 Toggle 重叠 */
  _robotInside(tg) {
    this._overlap = false;
    const t = tg.body.translation(), q = tg.body.rotation();
    this.world.intersectionsWithShape(t, q, tg.collider.shape, this._overlapCb, undefined, this._robotFilter, tg.collider);
    return this._overlap;
  }

  states() {
    const o = {};
    for (const tg of this.list) o[tg.toggle.id] = tg.state;
    return o;
  }

  /** 调试：各 Toggle 的转角（度）、状态、是否被车接触 */
  debug() {
    return this.list.map((tg) => {
      tg.body.angvel(this._w);
      return { id: tg.toggle.id, phiDeg: +(tg.phi * 180 / Math.PI).toFixed(2), state: tg.state, touching: tg.touching,
        w: +Math.hypot(this._w.x, this._w.y, this._w.z).toFixed(3), sleeping: tg.body.isSleeping() };
    });
  }

  /** 调试 / 验收：绕铰链轴持续施加力矩 torque（N·m）seconds 秒（模拟车推着它转） */
  debugPush(index, torque, seconds) {
    const tg = this.list[index];
    if (!tg) return;
    tg.pushTorque = torque; tg.pushT = seconds;
    tg.body.wakeUp();
  }

  /** 调试 / 验收：给某个 Toggle 一个绕铰链轴的角速度（rad/s），模拟被推一下 */
  debugSpin(index, w) {
    const tg = this.list[index];
    if (!tg) return;
    this._w.x = Math.cos(tg.yaw) * w; this._w.y = 0; this._w.z = -Math.sin(tg.yaw) * w;
    tg.body.setAngvel(this._w, true);
  }
}

function quatAxis(ax, ay, az, a) {
  const s = Math.sin(a / 2);
  return { x: ax * s, y: ay * s, z: az * s, w: Math.cos(a / 2) };
}
function quatMulPlain(a, b) {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

// =============== 主线程侧：外观 ===============

/**
 * 建场地外观（静态部分）。THREE 由调用方注入。
 * 阶段 1：地胶（6×6）、围栏；阶段 2 起：胶带线、Goal、Loader、Toggle 安装座。
 * @returns {THREE.Group}
 */
function buildFieldView(THREE, field, opts = {}) {
  const group = new THREE.Group();
  group.name = 'field';
  const inner = field.inner / 1000;
  const t = field.wall.thickness / 1000;
  const h = field.wall.height / 1000;

  // 场外地面：由 js/environment.js 的场馆环境画（场馆地面、Alliance Station、墙、顶灯）

  // 地胶：一张平面 + 画了 6×6 拼缝的贴图
  const tex = makeTileTexture(THREE, field);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(inner * 2, inner * 2),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92, metalness: 0 }));
  // 泡沫地胶的颗粒和拼图接缝（法线贴图，SPEC 14.2），每块地胶一张
  if (opts.foamNormal) {
    floor.material.normalMap = opts.foamNormal;
    opts.foamNormal.repeat.set(field.tiles, field.tiles);
    floor.material.normalScale = new THREE.Vector2(0.6, 0.6);
  }
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  floor.name = 'tiles';
  group.add(floor);

  // 围栏：铝型材上沿 + 透明聚碳酸酯板
  const railMat = new THREE.MeshStandardMaterial({ color: 0xb8bcc2, metalness: 0.6, roughness: 0.35 });
  // 透明聚碳酸酯挡板：很光滑，场馆环境光照在上面有轻微反光和边缘高光（SPEC 14.2）
  const panelMat = new THREE.MeshStandardMaterial({ color: 0xcfe3ef, transparent: true, opacity: 0.22, roughness: 0.1, metalness: 0, depthWrite: false });
  const len = inner * 2 + t * 2;
  const sides = [
    [0, -(inner + t / 2), 0], [0, inner + t / 2, 0], [inner + t / 2, 0, 1], [-(inner + t / 2), 0, 1],
  ];
  for (const [x, z, rot] of sides) {
    const panel = new THREE.Mesh(new THREE.BoxGeometry(len, h, 0.006), panelMat);
    panel.position.set(x, h / 2, z);
    if (rot) panel.rotation.y = Math.PI / 2;
    group.add(panel);
    for (const y of [0.02, h - 0.012]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.025, t * 0.6), railMat);
      rail.position.set(x, y, z);
      if (rot) rail.rotation.y = Math.PI / 2;
      rail.receiveShadow = true;
      group.add(rail);
    }
  }
  if ((opts.stage || 1) < 2) { mergeByMaterial(THREE, group, 'field'); return group; }

  // ---- 胶带线：Midfield 边界 + Autonomous Line（5.1、5.5） ----
  group.add(buildTape(THREE, field));

  // ---- 九个 Goal（A7 外形）----
  const gm = {
    neutral: new THREE.MeshStandardMaterial({ color: field.goal.color.neutral, roughness: 0.6 }),
    red: new THREE.MeshStandardMaterial({ color: field.goal.color.red, roughness: 0.6 }),
    blue: new THREE.MeshStandardMaterial({ color: field.goal.color.blue, roughness: 0.6 }),
  };
  const holeMat = new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.9, side: THREE.BackSide });
  const holeBottomMat = new THREE.MeshStandardMaterial({ color: 0x151618 });   // 九个孔底共用一个材质（合并网格按材质分组）
  for (const g of field.goals) {
    const s = goalShape(field, g);
    const mat = gm[g.alliance];
    const gg = new THREE.Group();
    gg.position.set(g.pos[0] / 1000, 0, -g.pos[1] / 1000);
    gg.name = 'goal-' + g.id;
    const rc = (a) => a / 2 / C8;
    const addMesh = (geo, m) => { const me = new THREE.Mesh(geo, m); me.castShadow = true; me.receiveShadow = true; gg.add(me); return me; };
    // 底座 / 法兰
    const base = addMesh(new THREE.CylinderGeometry(rc(s.A0), rc(s.A0), s.yF0, 8, 1), mat);
    base.position.y = s.yF0 / 2; base.rotation.y = Math.PI / 8;
    // 台体外壁
    const fr = addMesh(new THREE.CylinderGeometry(rc(s.Af1), rc(s.Af0), s.H - s.yF0, 8, 1, true), mat);
    fr.position.y = (s.yF0 + s.H) / 2; fr.rotation.y = Math.PI / 8;
    // 顶面（八边形外轮廓、圆形插孔）
    const top = addMesh(new THREE.RingGeometry(s.rs, rc(s.Af1), 8, 1), mat);
    top.rotation.x = -Math.PI / 2; top.rotation.z = Math.PI / 8; top.position.y = s.H;
    // 插孔内壁 + 孔底
    const hole = addMesh(new THREE.CylinderGeometry(s.rs, s.rs, s.H - s.yS, 24, 1, true), holeMat);
    hole.position.y = (s.H + s.yS) / 2;
    const hb = addMesh(new THREE.CircleGeometry(s.rs, 24), holeBottomMat);
    hb.rotation.x = -Math.PI / 2; hb.position.y = s.yS + 0.0005;
    group.add(gg);
  }

  // ---- 四个 Loader ----
  const acrylic = new THREE.MeshStandardMaterial({ color: 0xe8f2f8, transparent: true, opacity: 0.25, roughness: 0.05, depthWrite: false, side: THREE.DoubleSide });
  const loaderMats = {
    red: new THREE.MeshStandardMaterial({ color: 0xd23a3a, roughness: 0.5 }),
    blue: new THREE.MeshStandardMaterial({ color: 0x2f6fe0, roughness: 0.5 }),
  };
  for (const l of field.loaders) {
    const b = loaderBox(field, l);
    const colMat = loaderMats[l.alliance === 'red' ? 'red' : 'blue'];
    const dx = b.x1 - b.x0, dz = b.z1 - b.z0, mx = (b.x0 + b.x1) / 2;
    for (const z of [b.z0, b.z1]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(dx, b.h, b.t), acrylic);
      p.position.set(mx, b.h / 2, z); group.add(p);
    }
    // 顶部敞开（A9：元素从上面放进去）：只在管口画一圈队色的边
    for (const z of [b.z0, b.z1]) {
      const rim = new THREE.Mesh(new THREE.BoxGeometry(dx, 0.03, b.t * 1.6), colMat);
      rim.position.set(mx, b.h - 0.015, z); rim.castShadow = true; group.add(rim);
    }
    const rimF = new THREE.Mesh(new THREE.BoxGeometry(b.t * 1.6, 0.03, dz + b.t), colMat);
    rimF.position.set(b.xFront, b.h - 0.015, b.cz); group.add(rimF);
    const lip = new THREE.Mesh(new THREE.BoxGeometry(b.t, b.h - b.open, dz), acrylic);
    lip.position.set(b.xFront, b.open + (b.h - b.open) / 2, b.cz); group.add(lip);
    const band = new THREE.Mesh(new THREE.BoxGeometry(b.t * 1.5, 0.03, dz + b.t), colMat);
    band.position.set(b.xFront, b.open + 0.015, b.cz); band.castShadow = true; group.add(band);
  }

  // ---- Toggle 安装座（围栏顶上的两个黑色支架）----
  const mountMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.7 });
  for (const tg of field.toggles) {
    const yaw = toggleBaseYaw(tg);
    for (const sx of [-1, 1]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.02, field.toggle.axisHeight / 1000 - h + 0.03, 0.05), mountMat);
      const lx = sx * (field.toggle.length / 2000 + 0.012);
      // 本体 X 轴沿墙：旋转到世界
      const wx = Math.cos(yaw) * lx, wz = -Math.sin(yaw) * lx;
      m.position.set(tg.pos[0] / 1000 + wx, (field.toggle.axisHeight / 1000 + h - 0.03) / 2, -tg.pos[1] / 1000 + wz);
      m.rotation.y = yaw;
      group.add(m);
    }
  }
  // 场地全是静态的：按材质合并成十几个网格（原来 100 多个 → 每帧少 150 多次 draw call，含阴影 pass）
  mergeByMaterial(THREE, group, 'field');
  return group;
}

/**
 * 地面胶带（5.1、5.5；按 Figure FO-2 / Q-1 / Appendix A10 画）：
 *  - Midfield：白色胶带围成的菱形（胶带中心线顶点在 (±r,0)、(0,±r)）；
 *  - Autonomous Line：沿 y = -x 的一对白色胶带（双线），从左上 / 右下 Load Zone 的胶带画到 Midfield 边界；
 *  - 象限分界：沿 y = x 的单条白色胶带，从左下 / 右上 Load Zone 的胶带画到 Midfield 边界；
 *  - Load Zone：每个 Loader 外围的红 / 蓝色 L 形胶带（与围栏一起围出 Load Zone）。
 * 两条对角线、Midfield 菱形和 Load Zone 胶带一起把场地分成 4 个象限（Q-1）。
 */
function buildTape(THREE, field) {
  const w = field.tape.width / 1000;
  const inner = field.inner / 1000;
  const white = new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.8 });
  const red = new THREE.MeshStandardMaterial({ color: 0xd23a3a, roughness: 0.8 });
  const blue = new THREE.MeshStandardMaterial({ color: 0x2f6fe0, roughness: 0.8 });
  const g = new THREE.Group();
  g.name = 'tape';
  // 一段胶带：GPS 米坐标 (x0,y0) → (x1,y1)
  const strip = (x0, y0, x1, y1, mat) => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len < 1e-4) return;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(len + w, w), mat);  // 两端各多出半个线宽，拐角接得上
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = Math.atan2(y1 - y0, x1 - x0);
    m.position.set((x0 + x1) / 2, 0.0012, -(y0 + y1) / 2);
    m.receiveShadow = true;
    g.add(m);
  };
  // ---- Midfield 菱形 ----
  const mf = field.midfield;
  const R = mf.radius / 1000;
  const pts = mf.shape === 'diamond' ? [[R, 0], [0, R], [-R, 0], [0, -R]] : [[R, R], [-R, R], [-R, -R], [R, -R]];
  for (let i = 0; i < 4; i++) { const a = pts[i], b = pts[(i + 1) % 4]; strip(a[0], a[1], b[0], b[1], white); }
  const Rout = midfieldRadius(field, 'outer') / 1000;     // 对角线画到菱形胶带的外沿

  // ---- Load Zone 胶带（每个 Loader 所在的角）----
  const LZ = field.loadZone;
  const side = (field.inner - LZ.tapeFromSide) / 1000;   // 平行于侧墙的那段胶带中心线 |x|
  const end = (field.inner - LZ.tapeFromEnd) / 1000;     // 平行于端墙的那段胶带中心线 |y|
  for (const l of field.loaders) {
    const sx = Math.sign(l.pos[0]), sy = Math.sign(l.pos[1]);
    const mat = l.alliance === 'red' ? red : blue;
    strip(sx * side, sy * inner, sx * side, sy * end, mat);   // 从端墙到拐角
    strip(sx * inner, sy * end, sx * side, sy * end, mat);    // 从侧墙到拐角
  }

  // ---- 对角线：从 Load Zone 胶带的场内侧边缘画到 Midfield 胶带外沿 ----
  const xs = side - w / 2;
  // Autonomous Line（y = -x）：一对平行线，中心距 pairSpacing
  const off = (field.autonLine.pairSpacing || 0) / 2000;
  for (const o of off > 0 ? [-off, off] : [0]) {
    const c = o * Math.SQRT2;                      // 直线 x + y = c（到 y = -x 的垂直距离 = o）
    // 左上段：x = -xs → 与菱形左上边 (-x + y = Rout) 的交点
    strip(-xs, c + xs, (c - Rout) / 2, (c + Rout) / 2, white);
    // 右下段：与菱形右下边 (x - y = Rout) 的交点 → x = xs
    strip((c + Rout) / 2, (c - Rout) / 2, xs, c - xs, white);
  }
  // 象限分界（y = x）：单线
  strip(-xs, -xs, -Rout / 2, -Rout / 2, white);
  strip(Rout / 2, Rout / 2, xs, xs, white);
  return g;
}

/**
 * Toggle 外观：三棱柱，三个长面分别红、蓝、黄，两端黑色端盖。本体坐标同 createToggleBodies。
 * 四个 Toggle 共用一个多材质 InstancedMesh（每种材质一次 draw call，原来是 4 个 × 4 种材质 = 16 次）。
 * @returns {{ mesh: THREE.InstancedMesh, update(physics, ids): boolean }} update 按物理快照更新位姿，返回是否有变化
 */
function createToggleViews(THREE, field, colors) {
  const T = field.toggle;
  const rc = T.face / 1000 / Math.sqrt(3);
  const hl = T.length / 2000;
  const V = [];
  for (let j = 0; j < 3; j++) {
    const a = (-30 + j * 120) * Math.PI / 180;
    V.push([Math.sin(a) * rc, Math.cos(a) * rc]); // (y, z)
  }
  const faceColor = { red: colors.red, blue: colors.blue, yellow: colors.yellow };
  const mats = T.faceColors.map((c) => new THREE.MeshStandardMaterial({ color: faceColor[c], roughness: 0.75 }));
  const endMat = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.7 });
  // 面 k：顶点 V[k] → V[k+1]
  const pos = [], idx = [];
  const geo = new THREE.BufferGeometry();
  for (let k = 0; k < 3; k++) {
    const a = V[k], b = V[(k + 1) % 3];
    const base = pos.length / 3;
    pos.push(-hl, a[0], a[1], hl, a[0], a[1], hl, b[0], b[1], -hl, b[0], b[1]);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3); // 逆时针 → 法线朝外
    geo.addGroup(k * 6, 6, k);
  }
  // 端盖
  const eb = pos.length / 3;
  for (const x of [-hl, hl]) for (let j = 0; j < 3; j++) pos.push(x, V[j][0], V[j][1]);
  idx.push(eb, eb + 1, eb + 2, eb + 3, eb + 5, eb + 4);
  geo.addGroup(18, 6, 3);
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const n = field.toggles.length;
  const mesh = new THREE.InstancedMesh(geo, [...mats, endMat], n);
  mesh.name = 'toggles';
  mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  // 位姿到物理快照来之前先藏起来（缩放 0）
  const m4 = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < n; i++) mesh.setMatrixAt(i, m4);
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
  return {
    mesh,
    update(physics, ids) {
      let dirty = false;
      for (let i = 0; i < n; i++) {
        const id = ids[i];
        if (id === undefined || !physics.needsUpdate(id)) continue;
        if (!physics.getPose(id, p, q)) continue;
        mesh.setMatrixAt(i, m4.compose(p, q, one));
        dirty = true;
      }
      if (dirty) mesh.instanceMatrix.needsUpdate = true;
      return dirty;
    },
  };
}

function makeTileTexture(THREE, field) {
  const n = field.tiles;
  const px = 1024;
  const cvs = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(px, px) : Object.assign(document.createElement('canvas'), { width: px, height: px });
  const g = cvs.getContext('2d');
  g.fillStyle = '#80858c';
  g.fillRect(0, 0, px, px);
  // 泡沫地胶的细微颗粒
  const img = g.getImageData(0, 0, px, px);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = (Math.random() - 0.5) * 14;
    img.data[i] += v; img.data[i + 1] += v; img.data[i + 2] += v;
  }
  g.putImageData(img, 0, 0);
  // 拼缝：Goal 都在拼缝交点上（A10），所以拼缝画在 Goal 网格上（中心起每 600mm 一条），靠墙的两块被围栏盖住一部分
  g.strokeStyle = 'rgba(40,42,46,0.55)';
  g.lineWidth = 2;
  const pitch = 600, half = field.inner;
  // 拼缝画成泡沫地垫的拼图齿（锯齿形，SPEC 14.2）：每块 600mm 边上 5 个齿
  const toothW = (pitch / 10) / (2 * half) * px, toothH = 2.2;
  const seam = (p, vertical) => {
    g.beginPath();
    for (let t = 0, i = 0; t <= px; t += toothW, i++) {
      const o = (i % 2 ? toothH : -toothH);
      if (vertical) { if (t === 0) g.moveTo(p + o, t); g.lineTo(p + o, t); g.lineTo(p + o, t + toothW); }
      else { if (t === 0) g.moveTo(t, p + o); g.lineTo(t, p + o); g.lineTo(t + toothW, p + o); }
    }
    g.stroke();
  };
  for (let k = -Math.floor((n - 1) / 2); k <= Math.floor((n - 1) / 2); k++) {
    const p = ((k * pitch + half) / (2 * half)) * px;
    seam(p, true); seam(p, false);
  }
  const tex = new THREE.CanvasTexture(cvs);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
return { gpsToWorld, worldToGps, headingToYaw, yawToHeading, headingFromQuat, quadrantOf, autonBandHalf, autonSide, quadrantAlliance, midfieldRadius, inMidfield, polygonTouchesMidfield, octagonCircumradius, goalHeight, goalShape, toggleAxis, toggleInwardNormal, toggleBaseYaw, TOGGLE_FACE_ANGLE0, toggleRestOffset, toggleAngleForColor, loaderInwardNormal, loaderBox, buildFieldColliders, interactionGroups, createToggleBodies, ToggleSystem, buildFieldView, createToggleViews };
});
