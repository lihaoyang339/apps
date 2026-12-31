// VEX V5 零件风格的外观零件：铝 / 钢结构件的 1/2" 方孔、V5 智能马达、3.25" 全向轮 / 胶轮、高强度齿轮、V5 主控屏幕
// ---------------------------------------------------------------
// 按 VEX 官方零件的样子画（外观像就行），**只改外貌**：每个零件都落在原来那块外观 / 碰撞体的包络里，
// 车的结构和尺寸一点不变（队伍要求）。方孔是贴图，不挖真孔 —— 轮廓、碰撞、阴影都和原来一样。
// 端面上的细节（马达齿轮盒盖、输出轴孔、轮毂方孔）直接拼进端面：各块在同一个平面上、互不重叠，所以不凸出也不闪烁；
// 贴在别的零件表面上的（螺丝头、固定杆侧面的马达端面）是**零厚度的贴花**，用带深度偏移（polygonOffset）的材质画在表面前面。
// THREE 由调用方注入；只在主线程用（Worker 打包进来也不会执行这里的代码）。
//
// 孔贴图的用法：一张贴图 = 一个 1/2" 格子（中间一个方孔）。结构件的 UV 按实际尺寸（米 ÷ 孔距）给，贴图平铺就是一排排方孔；
// 不打孔的面把 UV 全指到格子角上（PLAIN，纯金属色）—— 这样铝件、钢件各自一个材质就够了，不加 draw call。

// 依赖：js/meshMerge.js
VEX.define("js/vexParts.js", ["js/meshMerge.js"], function () {
'use strict';
const { mergeGeometries } = VEX.req("js/meshMerge.js");

const MM = 0.001;
const PITCH = 12.7 * MM;        // VEX 结构件孔距 1/2"
const HOLE = 4.62 * MM;         // VEX 方孔边长 0.182"
const PLAIN = 0.03;             // 孔贴图里没有孔的位置（格子角）

const texCache = new WeakMap();

function canvas(w, h) {
  return typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** 一个 1/2" 格子一张的方孔贴图：白色金属（乘材质颜色）+ 中间黑色方孔 + 孔口一圈倒角暗边 */
function holeTexture(THREE) {
  let t = texCache.get(THREE);
  if (t) return t;
  const px = 128;
  const cvs = canvas(px, px);
  const g = cvs.getContext('2d');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, px, px);
  const s = HOLE / PITCH * px;             // 孔边长（像素）
  const o = (px - s) / 2;
  roundRect(g, o - 3, o - 3, s + 6, s + 6, 7); g.fillStyle = '#a4a8ae'; g.fill();   // 孔口倒角
  roundRect(g, o, o, s, s, 4); g.fillStyle = '#18191c'; g.fill();                    // 孔
  t = new THREE.CanvasTexture(cvs);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  texCache.set(THREE, t);
  return t;
}

/** 顶点色（线性空间，和材质颜色一样的换算） */
function tint(THREE, geo, hex) {
  const c = new THREE.Color(hex);
  const n = geo.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}

/** 整个几何体的 UV 都指到孔贴图里同一点（PLAIN = 纯金属色、不带孔） */
function flatUV(geo, u) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u, u);
  uv.needsUpdate = true;
  return geo;
}

/**
 * 宽 w（米）的一条边上能完整放下几排孔，以及各排孔中心相对边中点的位置。
 * 孔按 1/2" 间距居中排，靠边的孔不会被切掉一半（剩下的边距放不下一个孔 → 少排一排，放得下 → 多排一排）。
 */
function holeRows(w) {
  let n = Math.floor(w / PITCH + 1e-9);
  if (w - n * PITCH > PITCH - HOLE) n++;
  const out = [];
  for (let i = 0; i < n; i++) out.push((i - (n - 1) / 2) * PITCH);
  return out;
}

/**
 * 结构件盒子（sx × sy × sz，中心在原点）：外形和 BoxGeometry 完全一样（24 个顶点、12 个三角形），
 * 每个面按 VEX 1/2" 间距打方孔（贴图），孔在面上居中排、不会被边切掉；放不下一整个孔的面不打孔。
 * holes = false：整个盒子都不打孔（纯金属色）。
 */
function channelBox(THREE, sx, sy, sz, opts = {}) {
  const half = [sx / 2, sy / 2, sz / 2];
  const holes = opts.holes !== false;
  const rows = half.map((h) => holeRows(h * 2).length);
  const pos = [], nor = [], uv = [], idx = [];
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let a = 0; a < 3; a++) {
    const b = (a + 1) % 3, c = (a + 2) % 3;
    const faceHoles = holes && rows[b] > 0 && rows[c] > 0;
    // 奇数排：孔在正中（贴图格子中心对准面中心）；偶数排：错开半格
    const pb = rows[b] % 2 ? 0.5 : 0, pc = rows[c] % 2 ? 0.5 : 0;
    for (const s of [1, -1]) {
      const base = pos.length / 3;
      for (const [cb, cc] of corners) {
        const p = [0, 0, 0];
        p[a] = s * half[a]; p[b] = cb * half[b]; p[c] = cc * half[c];
        pos.push(p[0], p[1], p[2]);
        nor.push(a === 0 ? s : 0, a === 1 ? s : 0, a === 2 ? s : 0);
        if (faceHoles) uv.push(p[b] / PITCH + pb, p[c] / PITCH + pc);
        else uv.push(PLAIN, PLAIN);
      }
      if (s > 0) idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      else idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

const AXIS_ROT = {
  // 贴花本来朝 +Z：转到朝向 axis 的 sign 一侧
  x: (g, s) => g.rotateY(s * Math.PI / 2),
  y: (g, s) => g.rotateX(-s * Math.PI / 2),
  z: (g, s) => (s < 0 ? g.rotateY(Math.PI) : g),
};

/**
 * 螺丝头贴花（VEX 8-32 螺丝）：外圈深灰 + 中间内六角，零厚度，正好贴在 at 所在的面上，朝 axis 的 sign 一侧。带顶点色。
 */
function screwHead(THREE, at, axis, sign, r = 2.6 * MM) {
  const ring = tint(THREE, new THREE.RingGeometry(r * 0.42, r, 14), 0x2d3035);
  const hex = tint(THREE, new THREE.CircleGeometry(r * 0.42, 6), 0x0b0c0e);
  const g = mergeGeometries(THREE, [{ geo: ring }, { geo: hex }]);
  AXIS_ROT[axis](g, sign);
  return g.translate(at[0], at[1], at[2]);
}

/** 圆环（外半径 r1、内半径 r0；r0 = 0 为整圆） */
function ringShape(THREE, r0, r1) {
  const s = new THREE.Shape(); circlePath(s, 0, 0, r1, false);
  if (r0 > 0) { const h = new THREE.Path(); circlePath(h, 0, 0, r0, true); s.holes.push(h); }
  return s;
}

/**
 * V5 马达的输出端面（朝 +Z，零厚度）：黑色端面（外半径 rf）、深灰圈、带颜色的齿轮盒盖、方形输出轴孔、四颗螺丝。
 * 各块互不重叠（外面那块把里面的挖掉），拼在同一个平面上也不会互相闪烁。rf = 0：只有中间的齿轮盒（贴在方盒马达上用）。
 */
function motorFace(THREE, rf, rc, cartridge, screwR) {
  const parts = [];
  const put = (shape, hex, seg = 16) => parts.push({ geo: tint(THREE, new THREE.ShapeGeometry(shape, seg), hex) });
  const sq = 1.7 * MM, sr = 1.7 * MM;
  const screws = [];
  if (rf > 0) {
    const face = ringShape(THREE, rc * 1.1, rf);
    if (screwR > 0) {
      for (let k = 0; k < 4; k++) {
        const a = Math.PI / 4 + k * Math.PI / 2, x = Math.cos(a) * screwR, y = Math.sin(a) * screwR;
        const h = new THREE.Path(); circlePath(h, x, y, sr, true); face.holes.push(h);
        screws.push([x, y]);
      }
    }
    put(face, 0x1b1c20);
  }
  put(ringShape(THREE, rc, rc * 1.1), 0x3b3e44);
  const cap = ringShape(THREE, 0, rc);
  const hole = new THREE.Path(); squarePath(hole, sq); cap.holes.push(hole);
  put(cap, cartridge);
  const shaft = new THREE.Shape(); squarePath(shaft, sq);
  put(shaft, 0x050506);
  for (const [x, y] of screws) {
    const h = new THREE.Shape(); circlePath(h, x, y, sr, false);
    put(h, 0x4a4d53, 5);
  }
  return mergeGeometries(THREE, parts);
}

/** V5 马达（半径 r）的输出端面，朝 +Y、在 y = 0：外沿正好接上机身端部倒角的内沿 */
function v5MotorFace(THREE, r, cartridge = 0x2fae4a) {
  return motorFace(THREE, r - 1.4 * MM, r * 0.6, cartridge, r * 0.82).rotateX(-Math.PI / 2);
}

/**
 * V5 智能马达（圆柱包络版，轴沿 +Y，输出端在 +Y）：黑色机身（两端倒角）正好填满 r × len 的圆柱，
 * +Y 端面就是 v5MotorFace（带颜色的齿轮盒盖、输出轴孔、四颗螺丝），拼成一个带顶点色的几何体。
 */
function v5Motor(THREE, r, len, cartridge = 0x2fae4a) {
  const h = len / 2, ch = 1.4 * MM;
  const P = (x, y) => new THREE.Vector2(x, y);
  // 底面 + 侧面 + 两端倒角；顶面留给端面（外沿顶点和倒角内沿一一对上，不留缝）
  const body = tint(THREE, new THREE.LatheGeometry([P(0.0001, -h), P(r - ch, -h), P(r, -h + ch), P(r, h - ch), P(r - ch, h)], 32), 0x1b1c20);
  return mergeGeometries(THREE, [{ geo: body }, { geo: v5MotorFace(THREE, r, cartridge).translate(0, h, 0) }]);
}

/**
 * V5 智能马达（方盒版，腕部那个）：sx × sy × sz 的圆角黑盒，输出面朝 +X。
 * 返回 { body, face }：face 是 +X 面上的齿轮盒（零厚度贴花），要用带深度偏移的材质画。都带顶点色。
 */
function v5MotorBox(THREE, sx, sy, sz, cartridge = 0x2fae4a) {
  const r = Math.min(sy, sz) * 0.16, w = sz, h = sy;
  const shape = new THREE.Shape();
  roundedRectPath(shape, -w / 2, -h / 2, w, h, r);
  const body = new THREE.ExtrudeGeometry(shape, { depth: sx, bevelEnabled: false, curveSegments: 4 });
  body.rotateY(Math.PI / 2);                              // 挤出方向（本体 z）→ +X
  body.translate(-sx / 2, 0, 0);
  tint(THREE, body, 0x1b1c20);
  const face = motorFace(THREE, 0, Math.min(sy, sz) * 0.34, cartridge, 0);
  face.rotateY(Math.PI / 2).translate(sx / 2, 0, 0);     // 朝 +Z → 朝 +X，贴在 +X 面上
  return { body, face };
}

/**
 * 轮毂 / 隔套（黑色塑料）：半径 r、长 len、轴沿 X；两个端面中间是方形轴孔（拼在端面里，不凸出）。带顶点色。
 * 圆周分 16 段，和原来的轮毂一样（段数多了，转到某些角度外廓会比原来大一点点）。
 */
function hubSpacer(THREE, r, len, hex = 0x1b1c1f) {
  const parts = [{ geo: tint(THREE, new THREE.CylinderGeometry(r, r, len, 16, 1, true).rotateZ(Math.PI / 2), hex) }];
  for (const s of [-1, 1]) {
    const face = ringShape(THREE, 0, r);
    const hole = new THREE.Path(); squarePath(hole, 1.7 * MM); face.holes.push(hole);
    const sq = new THREE.Shape(); squarePath(sq, 1.7 * MM);
    const f = mergeGeometries(THREE, [{ geo: tint(THREE, new THREE.ShapeGeometry(face, 8), hex) }, { geo: tint(THREE, new THREE.ShapeGeometry(sq), 0x060607) }]);
    parts.push({ geo: f.rotateY(s * Math.PI / 2).translate(s * len / 2, 0, 0) });   // 朝 +Z → 朝 ±X
  }
  return mergeGeometries(THREE, parts);
}

function roundedRectPath(p, x, y, w, h, r) {
  p.moveTo(x + r, y);
  p.lineTo(x + w - r, y); p.quadraticCurveTo(x + w, y, x + w, y + r);
  p.lineTo(x + w, y + h - r); p.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  p.lineTo(x + r, y + h); p.quadraticCurveTo(x, y + h, x, y + h - r);
  p.lineTo(x, y + r); p.quadraticCurveTo(x, y, x + r, y);
}

function squarePath(p, s) {
  p.moveTo(-s, -s); p.lineTo(-s, s); p.lineTo(s, s); p.lineTo(s, -s); p.lineTo(-s, -s);
}

/** 圆形轮廓（逆时针）；hole = true 时顺时针（作洞） */
function circlePath(p, x, y, r, hole) {
  p.absarc(x, y, r, 0, Math.PI * 2, !!hole);
}

/** 把「轴沿本体 +Z、从 0 挤出到 depth」的挤出体转成轴沿 X、中心在原点 */
function extrudeAlongX(geo, depth) {
  geo.translate(0, 0, -depth / 2);
  geo.rotateY(Math.PI / 2);
  return geo;
}

/**
 * VEX 高强度齿轮：齿顶半径 rOut（不超过原来的圆盘），轴沿 X，厚 thick；
 * teeth 个齿、中间 1/4" 方孔、五个减重孔。
 */
function vexGear(THREE, rOut, thick, teeth = 40) {
  const shape = new THREE.Shape();
  const P = Math.PI * 2 / teeth, rr = rOut - 2.2 * MM;
  for (let k = 0; k < teeth; k++) {
    const a = k * P;
    const pts = [[rr, a - 0.29 * P], [rOut, a - 0.15 * P], [rOut, a + 0.15 * P], [rr, a + 0.29 * P]];
    for (let i = 0; i < pts.length; i++) {
      const [r, t] = pts[i];
      if (k === 0 && i === 0) shape.moveTo(Math.cos(t) * r, Math.sin(t) * r);
      else shape.lineTo(Math.cos(t) * r, Math.sin(t) * r);
    }
  }
  shape.closePath();
  const sq = new THREE.Path(); squarePath(sq, 3.2 * MM); shape.holes.push(sq);
  const rh = Math.min(6 * MM, rr * 0.2), rp = rr * 0.55;
  for (let k = 0; k < 5; k++) {
    const h = new THREE.Path(); circlePath(h, Math.cos(k * Math.PI * 0.4) * rp, Math.sin(k * Math.PI * 0.4) * rp, rh, true); shape.holes.push(h);
  }
  return extrudeAlongX(new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false, curveSegments: 8 }), thick);
}

/** 3.25" 胶轮的轮胎：外沿一圈胎纹凸块（齿顶 = 轮半径 R），内圈半径 rIn；轴沿 X，宽 width */
function tractionTire(THREE, R, rIn, width, lugs = 30) {
  const shape = new THREE.Shape();
  const P = Math.PI * 2 / lugs, rr = R - 1.6 * MM;
  for (let k = 0; k < lugs; k++) {
    const a = k * P;
    const pts = [[rr, a - 0.36 * P], [R, a - 0.2 * P], [R, a + 0.2 * P], [rr, a + 0.36 * P]];
    for (let i = 0; i < pts.length; i++) {
      const [r, t] = pts[i];
      if (k === 0 && i === 0) shape.moveTo(Math.cos(t) * r, Math.sin(t) * r);
      else shape.lineTo(Math.cos(t) * r, Math.sin(t) * r);
    }
  }
  shape.closePath();
  const hole = new THREE.Path(); circlePath(hole, 0, 0, rIn, true); shape.holes.push(hole);
  return extrudeAlongX(new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false, curveSegments: 24 }), width);
}

/** 轮毂 / 全向轮芯：半径 r 的圆盘，n 个圆形减重孔（半径 rh，分布在 rp 上）+ 中间方孔；轴沿 X，厚 width */
function spokedDisc(THREE, r, width, n, rh, rp) {
  const shape = new THREE.Shape();
  circlePath(shape, 0, 0, r, false);
  const sq = new THREE.Path(); squarePath(sq, 1.7 * MM); shape.holes.push(sq);
  for (let k = 0; k < n; k++) {
    const t = k * Math.PI * 2 / n;
    const h = new THREE.Path(); circlePath(h, Math.cos(t) * rp, Math.sin(t) * rp, rh, true); shape.holes.push(h);
  }
  return extrudeAlongX(new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false, curveSegments: 10 }), width);
}

/**
 * 3.25" 全向轮的滚子（两排交错，每排 n 个）：鼓形，轴沿轮子的切线方向。R = 轮半径，rr = 滚子最大半径，
 * rowX = 两排滚子中心离轮中面的距离，len = 滚子长度。返回合并好的几何体（轮轴沿 X）。
 */
function omniRollers(THREE, R, rr, rowX, len, n = 8) {
  const V = (x, y) => new THREE.Vector2(x, y);
  const hl = len / 2;
  const proto = new THREE.LatheGeometry([V(0.0001, -hl), V(rr * 0.8, -hl), V(rr * 0.95, -hl * 0.55), V(rr, 0), V(rr * 0.95, hl * 0.55), V(rr * 0.8, hl), V(0.0001, hl)], 10);
  const rc = R - rr;                               // 滚子中心所在半径：外沿正好 = 轮半径
  const parts = [];
  const q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), X = new THREE.Vector3(1, 0, 0);
  for (let row = 0; row < 2; row++) {
    for (let k = 0; k < n; k++) {
      const phi = (k + row * 0.5) * Math.PI * 2 / n;
      q.setFromAxisAngle(X, phi + Math.PI / 2);   // 滚子轴（本体 Y）转到切线方向
      p.set(row === 0 ? -rowX : rowX, Math.cos(phi) * rc, Math.sin(phi) * rc);
      parts.push({ geo: proto, m: new THREE.Matrix4().compose(p, q, one) });
    }
  }
  return mergeGeometries(THREE, parts);
}

/** V5 主控的触摸屏（贴图）：深色背景、顶部状态栏、几个彩色程序图标 */
function brainScreenTexture(THREE) {
  const W = 256, H = 132;
  const cvs = canvas(W, H);
  const g = cvs.getContext('2d');
  g.fillStyle = '#07090c'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#1d232b'; g.fillRect(0, 0, W, 20);                       // 状态栏
  g.fillStyle = '#c8d2dc'; g.font = 'bold 13px sans-serif'; g.textBaseline = 'middle';
  g.fillText('V5', 8, 11);
  g.fillStyle = '#3fbf6f'; g.fillRect(W - 34, 6, 22, 9);                  // 电量
  g.fillStyle = '#c8d2dc'; g.fillRect(W - 12, 8, 3, 5);
  const tiles = ['#e2453c', '#2f78e0', '#37a64f', '#f0a52a'];
  for (let i = 0; i < 4; i++) {
    const x = 14 + i * 60, y = 34;
    roundRect(g, x, y, 48, 48, 8); g.fillStyle = tiles[i]; g.fill();
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.fillRect(x + 14, y + 16, 20, 4); g.fillRect(x + 14, y + 24, 20, 4); g.fillRect(x + 14, y + 32, 12, 4);
    g.fillStyle = '#8a95a3'; g.fillRect(x + 6, y + 56, 36, 5);
  }
  g.fillStyle = '#58626e'; g.font = '11px sans-serif';
  g.fillText('VEX Robotics', 8, H - 10);
  const t = new THREE.CanvasTexture(cvs);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

return { PITCH, PLAIN, holeTexture, tint, flatUV, holeRows, channelBox, screwHead, v5Motor, v5MotorFace, v5MotorBox, hubSpacer, vexGear, tractionTire, spokedDisc, omniRollers, brainScreenTexture };
});
