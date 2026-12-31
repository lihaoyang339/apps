import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { boxProjectUV, hash } from './Kit.js';

// Procedural props whose shape is simple and well defined in the real world
// (pallets, jersey barriers, ISO containers, fences, poles, rubble piles, decals).

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// EUR pallet 1.2 x 0.8 x 0.144 m, assembled from boards and blocks.
export function palletGeometry() {
  const parts = [];
  const add = (w, h, d, x, y, z) => parts.push(new THREE.BoxGeometry(w, h, d).translate(x, y, z).toNonIndexed());
  for (let i = 0; i < 5; i++) add(0.1 + (i % 2 ? 0 : 0.045), 0.022, 1.2, -0.35 + i * 0.175, 0.133, 0);
  for (const x of [-0.35, 0, 0.35]) for (const z of [-0.55, 0, 0.55]) add(0.1, 0.078, 0.145, x, 0.083, z);
  for (const x of [-0.35, 0, 0.35]) add(0.1, 0.022, 1.2, x, 0.033, 0);
  for (const z of [-0.55, 0, 0.55]) add(0.8, 0.022, 0.1, 0, 0.011, z);
  const g = mergeGeometries(parts);
  boxProjectUV(g);
  return g;
}

// Jersey barrier profile (F-shape), 3 m long.
export function jerseyGeometry(length = 3) {
  const s = new THREE.Shape();
  const pts = [[-0.3, 0], [0.3, 0], [0.3, 0.08], [0.19, 0.33], [0.08, 0.81], [-0.08, 0.81], [-0.19, 0.33], [-0.3, 0.08]];
  s.moveTo(pts[0][0], pts[0][1]);
  for (const p of pts.slice(1)) s.lineTo(p[0], p[1]);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: length, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 1 });
  g.translate(0, 0, -length / 2);
  g.computeVertexNormals();
  boxProjectUV(g.toNonIndexed ? g : g);
  return g;
}

// Irregular rubble mound: displaced hemisphere.
export function rubbleGeometry(radius, height, seed) {
  const g = new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  const r = rng(seed);
  const pos = g.attributes.position;
  const offs = Array.from({ length: 12 }, () => r());
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const a = Math.atan2(z, x);
    const n = 1 + 0.18 * Math.sin(a * 3 + offs[0] * 6) + 0.1 * Math.sin(a * 7 + offs[1] * 6) + 0.12 * (hash(x * 9 + seed, z * 9) - 0.5);
    pos.setXYZ(i, x * radius * n, Math.pow(y, 0.8) * height * (0.85 + 0.3 * hash(z * 5, x * 5 + seed)), z * radius * n);
  }
  g.computeVertexNormals();
  return g;
}

// Hollow ISO container shell (walls as separate boxes) so open containers are flyable.
export function addContainer(kit, x, y, z, rotY, matName, { open = false, length = 12.19 } = {}) {
  const W = 2.44, H = 2.59, t = 0.06;
  const c = Math.cos(rotY), s = Math.sin(rotY);
  const local = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
  const piece = (lx, ly, lz, sx, sy, sz) => {
    const [wx, wz] = local(lx, lz);
    kit.box([wx, y + ly, wz], [sx, sy, sz], matName, { rotY });
  };
  if (!open) {
    piece(0, H / 2, 0, length, H, W);
    return;
  }
  piece(0, t / 2, 0, length, t, W);                 // floor
  piece(0, H - t / 2, 0, length, t, W);             // roof
  piece(0, H / 2, W / 2 - t / 2, length, H - 2 * t, t);  // side walls
  piece(0, H / 2, -W / 2 + t / 2, length, H - 2 * t, t);
  // corner posts at the open ends
  for (const ex of [-1, 1]) for (const ez of [-1, 1]) piece(ex * (length / 2 - 0.08), H / 2, ez * (W / 2 - 0.08), 0.16, H, 0.16);
}

// Chain-link fence run with posts and top rail; mesh is alpha-tested.
export function fenceGeometry(points, height = 2.4) {
  const panels = [], posts = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [x0, z0] = points[i], [x1, z1] = points[i + 1];
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.round(len / 3));
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      posts.push([x0 + (x1 - x0) * t, z0 + (z1 - z0) * t]);
    }
    const g = new THREE.PlaneGeometry(len, height);
    const uv = g.attributes.uv;
    for (let j = 0; j < uv.count; j++) uv.setXY(j, uv.getX(j) * len / 0.1, uv.getY(j) * height / 0.1);
    g.rotateY(Math.atan2(-(z1 - z0), x1 - x0));
    g.translate((x0 + x1) / 2, height / 2 + 0.05, (z0 + z1) / 2);
    panels.push(g);
  }
  return { mesh: mergeGeometries(panels), posts };
}

// Simple tapered pole with an LED floodlight head.
export function lightPoleGeometry(height = 9) {
  const pole = new THREE.CylinderGeometry(0.06, 0.1, height, 10).translate(0, height / 2, 0);
  const arm = new THREE.BoxGeometry(0.08, 0.08, 1.2).translate(0, height - 0.1, -0.55);
  const head = new THREE.BoxGeometry(0.45, 0.1, 0.32).translate(0, height - 0.18, -1.1);
  const base = new THREE.CylinderGeometry(0.25, 0.3, 0.5, 10).translate(0, 0.25, 0);
  const g = mergeGeometries([pole, arm, head, base].map((x) => x.toNonIndexed()));
  boxProjectUV(g);
  return g;
}

// Catenary cable between two points (returns TubeGeometry), sag in metres.
export function cableGeometry(a, b, sag, radius = 0.012) {
  const pts = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    const p = new THREE.Vector3().lerpVectors(a, b, t);
    p.y -= sag * 4 * t * (1 - t);
    pts.push(p);
  }
  return { geometry: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, radius, 5), points: pts };
}

// Flat decal quad lying on a surface (y up), slightly lifted to avoid z-fighting.
export function decalQuad(x, y, z, w, d, rotY) {
  const g = new THREE.PlaneGeometry(w, d);
  g.rotateX(-Math.PI / 2);
  g.rotateY(rotY);
  g.translate(x, y + 0.012, z);
  return g;
}
