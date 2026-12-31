// 自定义开局位姿（自动程序里写 setStart(x, y, 朝向)）的合规检查
// ---------------------------------------------------------------
// 规则（队伍给的 + 手册 SG-1 / field.config.js 里 startPositions 的说明）：
//   1. 整辆车（车身投影矩形）都在本局选的那个起点象限里：红方左 = W、右 = S；蓝方左 = E、右 = N；
//   2. 车要碰到围栏（某个角 / 某条边贴着墙）—— 离墙 25mm 以内算「想贴墙」，自动推过去贴紧；
//   3. 不碰 Goal、Loader、场上的元素（Preload 除外）。Toggle 不算：默认起点车尾本来就在 Toggle 下面。
// 坐标都是 GPS（mm，x 向右、y 向上，heading 0 = +y，顺时针为正）。

// 依赖：js/field.js
VEX.define("js/startPose.js", ["js/field.js"], function () {
'use strict';
const { quadrantOf, loaderBox } = VEX.req("js/field.js");

const DEG = Math.PI / 180;
const SNAP_MM = 25;                // 离墙这么近以内：当成想贴墙，推过去贴紧
const HALF_LEN_MIN = 204;          // 车体前后半长：车头半长 203.2 与塔架后沿 204 取大（同 field.config.js 起点说明）

const startKey = (alliance, side) => `${alliance === 'blue' ? 'blue' : 'red'}-${side === 'right' ? 'right' : 'left'}`;

/** 车体投影矩形：中心、朝向 → 四个角（GPS mm） */
function footprint(robotCfg, x, y, heading) {
  const hl = Math.max(HALF_LEN_MIN, robotCfg.startSize / 2), hw = robotCfg.chassis.width / 2;
  const fx = Math.sin(heading * DEG), fy = Math.cos(heading * DEG);   // 车头方向
  const rx = fy, ry = -fx;                                            // 右手方向
  const corners = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => [x + fx * hl * a + rx * hw * b, y + fy * hl * a + ry * hw * b]);
  return { hl, hw, fx, fy, rx, ry, corners };
}

/** 点到车体矩形的距离（mm，矩形内部 = 0） */
function distToRect(fp, cx, cy, px, py) {
  const dx = px - cx, dy = py - cy;
  const lx = Math.abs(dx * fp.rx + dy * fp.ry) - fp.hw, ly = Math.abs(dx * fp.fx + dy * fp.fy) - fp.hl;
  return Math.hypot(Math.max(0, lx), Math.max(0, ly));
}

/** 两个凸多边形（GPS 点列）是否相交（分离轴） */
function polysOverlap(a, b) {
  for (const P of [a, b]) {
    for (let i = 0; i < P.length; i++) {
      const p = P[i], q = P[(i + 1) % P.length];
      const nx = q[1] - p[1], ny = p[0] - q[0];
      let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      for (const v of a) { const d = v[0] * nx + v[1] * ny; a0 = Math.min(a0, d); a1 = Math.max(a1, d); }
      for (const v of b) { const d = v[0] * nx + v[1] * ny; b0 = Math.min(b0, d); b1 = Math.max(b1, d); }
      if (a1 <= b0 || b1 <= a0) return false;
    }
  }
  return true;
}

/** 开局时场上元素的位置（不含 Goal 里的、不含 Preload）：[{x, y, r}] */
function fieldElementCircles(field, elementsCfg, layout) {
  const out = [];
  if (!layout || !layout.spots) return out;
  const pinR = (elementsCfg && elementsCfg.pin ? elementsCfg.pin.flangeDiameter / 2 : 40);
  const pinHalf = (elementsCfg && elementsCfg.pin ? elementsCfg.pin.height / 2 : 82);
  const cupR = (elementsCfg && elementsCfg.cup ? elementsCfg.cup.diameter / 2 : 40);
  for (const sp of layout.spots) {
    for (const e of sp.stack || []) {
      const o = e.offset || [0, 0];
      const x = sp.pos[0] + o[0], y = sp.pos[1] + o[1];
      if (e.type === 'pin' && e.lying) {
        // 横放的 Pin：沿 dir 方向两端各取一个圆
        const d = (e.dir || 0) * DEG, ux = Math.sin(d), uy = Math.cos(d);
        for (const s of [-0.6, 0, 0.6]) out.push({ x: x + ux * pinHalf * s, y: y + uy * pinHalf * s, r: pinR * 0.55 });
      } else out.push({ x, y, r: e.type === 'cup' ? cupR : pinR });
    }
  }
  return out;
}

/**
 * 检查一个开局位姿。
 * opts：{ field, robot（robot.config 的 ROBOT）, elements（ELEMENTS，可选）, layout（fieldLayout，可选）, alliance, side, x, y, heading }
 * 返回 { ok, errors: [{ code, detail }], pose: { quadrant, pos: [x, y], heading } | null, snapped（推过去贴墙的距离 mm） }
 *   code：'quadrant'（不在起点象限里）| 'outside'（出了围栏）| 'wall'（没贴墙）| 'goal' | 'loader' | 'element'
 */
function checkStart(opts) {
  const { field, robot } = opts;
  const key = startKey(opts.alliance, opts.side);
  const quadrant = field.startPositions[key].quadrant;
  const heading = ((Number(opts.heading) % 360) + 360) % 360;
  let x = Number(opts.x), y = Number(opts.y);
  const errors = [];
  if (![x, y, heading].every(Number.isFinite)) return { ok: false, errors: [{ code: 'number' }], pose: null, snapped: 0 };
  const inner = field.inner;

  // 贴墙：离哪面墙最近就推过去贴紧（只在 SNAP_MM 以内推；推完再做别的检查）
  let fp = footprint(robot, x, y, heading);
  const xs = fp.corners.map((c) => c[0]), ys = fp.corners.map((c) => c[1]);
  const gaps = [
    { g: inner - Math.max(...xs), dx: 1, dy: 0 }, { g: inner + Math.min(...xs), dx: -1, dy: 0 },
    { g: inner - Math.max(...ys), dx: 0, dy: 1 }, { g: inner + Math.min(...ys), dx: 0, dy: -1 },
  ];
  gaps.sort((a, b) => Math.abs(a.g) - Math.abs(b.g));
  const near = gaps[0];
  let snapped = 0;
  if (Math.abs(near.g) <= SNAP_MM) {
    x += near.dx * near.g; y += near.dy * near.g; snapped = near.g;
    fp = footprint(robot, x, y, heading);
  } else if (near.g > 0) errors.push({ code: 'wall', detail: Math.round(near.g) });

  // 围栏以内
  if (fp.corners.some((c) => Math.abs(c[0]) > inner + 0.5 || Math.abs(c[1]) > inner + 0.5)) errors.push({ code: 'outside' });
  // 整辆车在起点象限里（四个角 + 中心）
  const pts = [...fp.corners, [x, y]];
  if (pts.some((c) => quadrantOf(c[0], c[1]) !== quadrant)) errors.push({ code: 'quadrant', detail: quadrant });
  // Goal 底座（八边形，按外接圆算）
  const goalR = field.goal.acrossFlats / 2 / Math.cos(Math.PI / 8);
  for (const g of field.goals) {
    if (distToRect(fp, x, y, g.pos[0], g.pos[1]) < goalR) { errors.push({ code: 'goal', detail: g.id }); break; }
  }
  // Loader
  for (const l of field.loaders) {
    const b = loaderBox(field, l);
    const poly = [[b.x0 * 1000, -b.z0 * 1000], [b.x1 * 1000, -b.z0 * 1000], [b.x1 * 1000, -b.z1 * 1000], [b.x0 * 1000, -b.z1 * 1000]];
    if (polysOverlap(fp.corners, poly)) { errors.push({ code: 'loader', detail: l.id }); break; }
  }
  // 场上的元素
  for (const c of fieldElementCircles(field, opts.elements, opts.layout)) {
    if (distToRect(fp, x, y, c.x, c.y) < c.r) { errors.push({ code: 'element', detail: `${Math.round(c.x)}, ${Math.round(c.y)}` }); break; }
  }
  const ok = errors.length === 0;
  return { ok, errors, pose: ok ? { quadrant, pos: [x, y], heading } : null, snapped };
}

return { checkStart, footprint, startKey, fieldElementCircles };
});
