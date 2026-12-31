// 画面真实感：场馆环境光照 + 场馆环境模型（SPEC 14.2）
// ---------------------------------------------------------------
// - 环境光照：一张室内场馆 HDRI（Poly Haven「Empty Warehouse 01」，CC0，见 docs/ASSETS.md），打包成 assets/hdri/warehouse.js
//   （RGBE + base64，file:// 下也能直接用，运行时不联网）。设成 scene.environment 后所有 PBR 材质都有场馆的环境光和反射
//   （铝件、围栏挡板、塑料件的高光）。WebGPU 渲染器自己做 PMREM 预过滤。
// - 场馆环境：场地外面画出场馆地面、两边的 Alliance Station（红方在左墙外、蓝方在右墙外）、远处的墙和顶灯，
//   不让场地漂在空白里。全部是低面数盒子 / 平面 + 程序生成的贴图（不用外部素材），不投影、只接收很少的光。
//   两档：'simple' 只有地面和墙（低档）；'full' 再加 Alliance Station、顶灯、观众席（中 / 高档）。
// THREE 由调用方注入（只在主线程用）。

// 依赖：assets/hdri/warehouse.js
VEX.define("js/environment.js", ["assets/hdri/warehouse.js"], function () {
'use strict';
const HDRI = VEX.req("assets/hdri/warehouse.js");

/** HDRI（RGBE base64）→ 等距柱状投影的浮点 DataTexture（线性色彩空间） */
function createVenueEnvMap(THREE) {
  const bin = atob(HDRI.rgbe);
  const n = HDRI.width * HDRI.height;
  // 半精度浮点（HalfFloat）：所有 GPU 都能线性过滤（32 位浮点贴图在一些 WebGPU / WebGL 设备上不能线性过滤，会出花屏 / 闪烁）
  const toHalf = THREE.DataUtils.toHalfFloat, one = toHalf(1);
  const f = new Uint16Array(n * 4);
  for (let i = 0; i < n; i++) {
    const e = bin.charCodeAt(i * 4 + 3);
    f[i * 4 + 3] = one;
    if (e === 0) continue;
    const s = Math.pow(2, e - 128) / 256;
    f[i * 4] = toHalf(Math.min(65000, (bin.charCodeAt(i * 4) + 0.5) * s));
    f[i * 4 + 1] = toHalf(Math.min(65000, (bin.charCodeAt(i * 4 + 1) + 0.5) * s));
    f[i * 4 + 2] = toHalf(Math.min(65000, (bin.charCodeAt(i * 4 + 2) + 0.5) * s));
  }
  const tex = new THREE.DataTexture(f, HDRI.width, HDRI.height, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}

/** 程序生成的贴图（canvas）：w×h，draw(g, w, h) 画内容 */
function canvasTex(THREE, w, h, draw, srgb = true) {
  const cvs = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const g = cvs.getContext('2d');
  draw(g, w, h);
  const tex = new THREE.CanvasTexture(cvs);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}
/** 简单的可重复随机数（每次生成一样的贴图） */
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

/**
 * 泡沫地胶的法线贴图（SPEC 14.2：细微颗粒 + 拼图边缘的接缝，略粗糙、不反光）：每块地胶一张，按 tiles × tiles 重复。
 * 颗粒用随机凹凸，接缝是四边一圈锯齿形（拼图齿）的浅槽。
 */
function makeFoamNormalMap(THREE) {
  const N = 256;
  const r = rng(7);
  const hgt = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) hgt[i] = r() * 0.6;
  // 拼图齿：每边 5 个齿，槽深 1
  const tooth = (u) => 0.5 + 0.5 * Math.sign(Math.sin(u * Math.PI * 10));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N;
    const dx = Math.min(u, 1 - u) * N, dy = Math.min(v, 1 - v) * N;
    const zig = 3 + 3 * tooth(v);
    const zig2 = 3 + 3 * tooth(u);
    if (dx < zig || dy < zig2) hgt[y * N + x] -= 2.2;
  }
  const at = (x, y) => hgt[((y + N) % N) * N + ((x + N) % N)];
  return canvasTex(THREE, N, N, (g) => {
    const img = g.createImageData(N, N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const nx = (at(x - 1, y) - at(x + 1, y)) * 0.6, ny = (at(x, y - 1) - at(x, y + 1)) * 0.6;
      const l = Math.hypot(nx, ny, 1);
      const o = (y * N + x) * 4;
      img.data[o] = (nx / l * 0.5 + 0.5) * 255;
      img.data[o + 1] = (ny / l * 0.5 + 0.5) * 255;
      img.data[o + 2] = (1 / l * 0.5 + 0.5) * 255;
      img.data[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }, false);
}

/**
 * 场馆环境模型。field：field.config.js 的 FIELD。返回 { group, setQuality(q) }。
 * 场馆 30 × 30m、高 9m；场地在中间。红方 Alliance Station 在左墙外（x 负方向），蓝方在右墙外。
 */
function buildVenue(THREE, field) {
  const group = new THREE.Group();
  group.name = 'venue';
  const inner = field.inner / 1000, wallT = field.wall.thickness / 1000;
  const S = 30, H = 9;
  // 场馆背景只用大块纯色面：细线 / 小斑点贴图在远处斜着看会摩尔纹、镜头一动就一条条乱闪（队伍反馈），所以都去掉了
  // 场馆地面：深灰色环氧地坪（纯色，不接收阴影：阴影只覆盖场地）
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(S, S), new THREE.MeshStandardMaterial({ color: 0x34373c, roughness: 0.7, metalness: 0 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -0.02;
  group.add(floor);
  // 墙：内侧朝里的大盒子，纯色（不用贴图：又窄又长的贴图在 30m 的墙上被压到很低的 mip 层，竖直方向也糊成一条条横纹，镜头一动就闪）
  // 只要四面墙 + 天花板（不要盒子的底面：它会和场馆地面重合在同一个平面上，深度打架 → 地面一闪一闪）
  const wallGeo = new THREE.BoxGeometry(S, H, S);
  wallGeo.groups = wallGeo.groups.filter((g) => g.materialIndex !== 3);   // BoxGeometry 的第 4 组是 −Y 面（底面）
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x5d6168, roughness: 0.9, side: THREE.BackSide });
  const ceilMat = new THREE.MeshStandardMaterial({ color: 0x24262b, roughness: 0.95, side: THREE.BackSide });
  const walls = new THREE.Mesh(wallGeo, [wallMat, wallMat, ceilMat, wallMat, wallMat, wallMat]);
  walls.position.y = H / 2 - 0.02;
  group.add(walls);
  // 下半部深色墙裙：贴着墙往里 5cm 的四块竖板（不和墙共面）
  const dadoMat = new THREE.MeshStandardMaterial({ color: 0x2b2e33, roughness: 0.9 });
  const DADO = 2;
  for (let i = 0; i < 4; i++) {
    const dado = new THREE.Mesh(new THREE.PlaneGeometry(S - 0.1, DADO), dadoMat);
    const ang = i * Math.PI / 2;
    dado.rotation.y = ang;
    dado.position.set(-Math.sin(ang) * (S / 2 - 0.05), DADO / 2 - 0.02, -Math.cos(ang) * (S / 2 - 0.05));
    group.add(dado);
  }

  // ---- 'full' 才有的部分 ----
  const full = new THREE.Group();
  group.add(full);
  // Alliance Station：围栏外面一块队色地垫 + 一张操作台 + 一圈低栏杆（站位视角的前景）
  const mat = (c, r = 0.8) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
  const railMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a8, metalness: 0.7, roughness: 0.35 });
  for (const [side, color] of [[-1, 0xb3262f], [1, 0x1f4f9e]]) {
    const x0 = side * (inner + wallT + 0.15), depth = 1.6;
    const pad = new THREE.Mesh(new THREE.PlaneGeometry(depth, inner * 2), mat(color, 0.9));
    pad.rotation.x = -Math.PI / 2; pad.position.set(x0 + side * depth / 2, -0.008, 0);   // 比场馆地面高 12mm，远处看也不会深度打架
    full.add(pad);
    // 操作台（放遥控器 / 笔记本）
    const table = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.04, 1.4), mat(0x2a2c30, 0.6));
    table.position.set(x0 + side * (depth + 0.35), 0.74, 0);
    full.add(table);
    for (const dz of [-0.62, 0.62]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.74, 0.04), railMat);
      leg.position.set(table.position.x, 0.37, dz);
      full.add(leg);
    }
  }
  // 顶灯：一排排发光面板（场馆灯）
  const lampMat = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xfff6e8, emissiveIntensity: 2.2 });
  const lampGeo = new THREE.BoxGeometry(1.4, 0.05, 0.5);
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
    const lamp = new THREE.Mesh(lampGeo, lampMat);
    lamp.position.set(i * 4.5, H - 0.4, j * 4.5);
    full.add(lamp);
  }
  // 远处的观众席（两侧台阶）：一整块实心的台阶（截面挤出成一个网格，没有叠在一起的面），越靠墙越高，离墙 10cm
  const seatMat = mat(0x3a3f47, 0.95);
  const STEP_D = 0.8, STEP_H = 0.45, STEPS = 5, SEAT_W = 14;
  const prof = new THREE.Shape();
  prof.moveTo(0, 0);
  for (let k = 0; k < STEPS; k++) { prof.lineTo(k * STEP_D, (k + 1) * STEP_H); prof.lineTo((k + 1) * STEP_D, (k + 1) * STEP_H); }
  prof.lineTo(STEPS * STEP_D, 0);
  prof.closePath();
  const seatGeo = new THREE.ExtrudeGeometry(prof, { depth: SEAT_W, bevelEnabled: false });
  const back = S / 2 - 0.1;
  for (const side of [-1, 1]) {
    const seats = new THREE.Mesh(seatGeo, seatMat);
    // 截面 X（往墙的方向）→ 世界 ±Z，挤出方向 → 世界 X；底面埋在地面下 1cm
    seats.rotation.y = side < 0 ? Math.PI / 2 : -Math.PI / 2;
    seats.position.set(side * SEAT_W / 2, -0.03, side * (back - STEPS * STEP_D));
    full.add(seats);
  }
  for (const m of [...group.children, ...full.children]) if (m.isMesh) m.castShadow = false;

  return {
    group,
    /** 'simple' | 'full' */
    setQuality(q) { full.visible = q !== 'simple'; },
  };
}

return { createVenueEnvMap, makeFoamNormalMap, buildVenue };
});
