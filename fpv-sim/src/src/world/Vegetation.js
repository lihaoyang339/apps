import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeFoliageTexture } from '../render/ProceduralTextures.js';
import { rng } from './ProcProps.js';

// Procedural trees (trunk + alpha-tested foliage cards) with instanced near LOD and
// render-to-texture impostors for distance; camera-following grass clumps.

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

function card(w, h, pivotBottom = true) {
  const g = new THREE.PlaneGeometry(w, h);
  if (pivotBottom) g.translate(0, h / 2, 0);
  return g;
}

// Foliage normals: outward from the trunk, biased upwards. Pure spherical normals leave the
// shaded half of a canopy almost black; real canopies scatter light through the leaves, and an
// upward bias lets the sky light the shaded side while the shadow map still darkens the interior.
function sphericalNormals(geom, centerY, blend = 0.65) {
  const pos = geom.attributes.position, nor = geom.attributes.normal;
  const v = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.set(pos.getX(i), (pos.getY(i) - centerY) * 0.6, pos.getZ(i)).normalize();
    n.set(nor.getX(i), nor.getY(i), nor.getZ(i));
    n.lerp(v, blend);
    n.y += 0.75;
    n.normalize();
    nor.setXYZ(i, n.x, n.y, n.z);
  }
}

export function buildConifer(seed, height = 16) {
  const r = rng(seed);
  const trunkR = 0.1 + height * 0.011;   // ~0.55 m diameter at 16 m: mature spruce, not a pillar
  const trunk = new THREE.CylinderGeometry(trunkR * 0.15, trunkR, height, 9, 4);
  trunk.translate(0, height / 2, 0);
  const tuv = trunk.attributes.uv;
  for (let i = 0; i < tuv.count; i++) tuv.setXY(i, tuv.getX(i) * Math.PI * 2 * trunkR, tuv.getY(i) * height);
  const cards = [];
  const crownBase = height * (0.12 + r() * 0.1);
  const whorlStep = 0.42;
  for (let y = crownBase; y < height - 0.3; y += whorlStep * (0.85 + r() * 0.3)) {
    const t = (y - crownBase) / (height - crownBase);
    const len = (1 - t) * height * 0.24 + 0.35;
    const n = 5 + Math.floor(r() * 3);
    const phase = r() * Math.PI * 2;
    for (let k = 0; k < n; k++) {
      const a = phase + (k / n) * Math.PI * 2 + (r() - 0.5) * 0.4;
      const g = card(len * 0.55, len);
      g.rotateX(-Math.PI / 2 - (0.18 + r() * 0.28)); // droop below horizontal
      g.rotateY(-a);
      g.translate(0, y, 0);
      cards.push(g);
    }
  }
  // top spire
  for (let k = 0; k < 3; k++) { const g = card(0.6, 1.4); g.rotateY((k / 3) * Math.PI); g.translate(0, height - 1.3, 0); cards.push(g); }
  const foliage = mergeGeometries(cards.map((g) => g.toNonIndexed()));
  sphericalNormals(foliage, height * 0.5);
  const canopy = [];
  for (let i = 0; i < 3; i++) {
    const cy = crownBase + (height - crownBase) * (0.2 + i * 0.3);
    const cr = (1 - (cy - crownBase) / (height - crownBase)) * height * 0.22 + 0.3;
    canopy.push({ y: cy, r: cr });
  }
  return { trunk, foliage, height, trunkR, canopy, kind: 'conifer' };
}

export function buildBroadleaf(seed, height = 11) {
  const r = rng(seed);
  const trunkR = 0.08 + height * 0.012;  // ~0.4 m diameter at 11 m
  const trunkH = height * (0.38 + r() * 0.12);
  const parts = [];
  const tr = new THREE.CylinderGeometry(trunkR * 0.7, trunkR, trunkH, 9, 2);
  tr.translate(0, trunkH / 2, 0);
  parts.push(tr);
  const crownY = trunkH + (height - trunkH) * 0.45;
  const crownR = height * 0.3;
  const cards = [];
  const nb = 4 + Math.floor(r() * 3);
  for (let b = 0; b < nb; b++) {
    const a = (b / nb) * Math.PI * 2 + r();
    const len = crownR * (0.8 + r() * 0.5);
    const tilt = 0.5 + r() * 0.5;
    const end = new THREE.Vector3(Math.cos(a) * Math.sin(tilt) * len, trunkH + Math.cos(tilt) * len, Math.sin(a) * Math.sin(tilt) * len);
    const start = new THREE.Vector3(0, trunkH * 0.92, 0);
    const br = new THREE.CylinderGeometry(trunkR * 0.18, trunkR * 0.45, start.distanceTo(end), 6);
    br.translate(0, start.distanceTo(end) / 2, 0);
    _q.setFromUnitVectors(UP, end.clone().sub(start).normalize());
    br.applyQuaternion(_q);
    br.translate(start.x, start.y, start.z);
    parts.push(br);
  }
  const nCards = 70 + Math.floor(r() * 30);
  for (let i = 0; i < nCards; i++) {
    const u = r() * Math.PI * 2, v = Math.acos(2 * r() - 1);
    const rr = crownR * (0.55 + 0.45 * Math.cbrt(r()));
    const p = new THREE.Vector3(Math.cos(u) * Math.sin(v) * rr, Math.cos(v) * rr * 0.75, Math.sin(u) * Math.sin(v) * rr);
    const sz = 1.3 + r() * 1.1;
    const g = card(sz, sz, false);
    g.lookAt(p.clone().normalize());
    g.rotateZ(r() * Math.PI);
    g.translate(p.x, p.y + crownY, p.z);
    cards.push(g);
  }
  const trunk = mergeGeometries(parts.map((g) => g.toNonIndexed()));
  const tuv = trunk.attributes.uv;
  for (let i = 0; i < tuv.count; i++) tuv.setXY(i, tuv.getX(i) * 0.8, tuv.getY(i) * trunkH);
  const foliage = mergeGeometries(cards.map((g) => g.toNonIndexed()));
  sphericalNormals(foliage, crownY, 0.75);
  return { trunk, foliage, height, trunkR, canopy: [{ y: crownY, r: crownR * 0.95 }], kind: 'broadleaf' };
}

export class TreeSystem {
  constructor({ barkMaterial, registerMaterial, renderer, quality = 1 }) {
    this.barkMaterial = barkMaterial;
    this.register = registerMaterial;
    this.renderer = renderer;
    this.group = new THREE.Group();
    this.group.name = 'trees';
    this.variants = [];
    this.instances = [];
    this.quality = quality;
    this.nearDistance = 70 + quality * 70;
    this.foliageMaterials = {};
    this._lastCam = new THREE.Vector3(1e9, 0, 0);
  }

  foliageMaterial(kind) {
    if (this.foliageMaterials[kind]) return this.foliageMaterials[kind];
    const tex = makeFoliageTexture(kind === 'conifer' ? 'conifer' : 'broadleaf', 512, kind === 'conifer' ? 7 : 11);
    const m = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.85, metalness: 0, color: kind === 'conifer' ? 0xc6d4bc : 0xd8e4c4 });
    m.name = 'foliage_' + kind;
    this.register(m, { foliage: true });
    this.foliageMaterials[kind] = m;
    return m;
  }

  addVariant(v) {
    v.index = this.variants.length;
    v.foliageMat = this.foliageMaterial(v.kind);
    this.variants.push(v);
    return v;
  }

  // trees: [{ x, y, z, rot, scale, variant }]
  setTrees(trees, collision) {
    this.instances = trees;
    for (const t of trees) {
      const v = this.variants[t.variant];
      if (!collision) continue;
      const h = v.height * t.scale;
      collision.addCapsule(new THREE.Vector3(t.x, t.y - 0.5, t.z), new THREE.Vector3(t.x, t.y + h * (v.kind === 'conifer' ? 0.85 : 0.45), t.z), v.trunkR * t.scale * 1.1, { material: 'wood' });
      for (const c of v.canopy) collision.addSphere(new THREE.Vector3(t.x, t.y + c.y * t.scale, t.z), c.r * t.scale * 0.85, { material: 'foliage', soft: true });
    }
    this._buildMeshes();
  }

  _buildMeshes() {
    const counts = this.variants.map(() => 0);
    for (const t of this.instances) counts[t.variant]++;
    this.near = this.variants.map((v, i) => {
      const trunk = new THREE.InstancedMesh(v.trunk, this.barkMaterial, Math.max(1, counts[i]));
      const fol = new THREE.InstancedMesh(v.foliage, v.foliageMat, Math.max(1, counts[i]));
      trunk.castShadow = fol.castShadow = true;
      trunk.receiveShadow = fol.receiveShadow = true;
      trunk.count = fol.count = 0;
      trunk.frustumCulled = fol.frustumCulled = false;
      this.group.add(trunk, fol);
      return { trunk, fol };
    });
    this.far = this.variants.map((v, i) => {
      const imp = this._makeImpostor(v);
      const mesh = new THREE.InstancedMesh(imp.geometry, imp.material, Math.max(1, counts[i]));
      mesh.count = 0;
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return mesh;
    });
  }

  // Render the tree from the side into a texture; crossed quads use it at distance.
  _makeImpostor(v) {
    const size = 256;
    const rt = new THREE.WebGLRenderTarget(size, size * 2, { samples: 4 });
    const scene = new THREE.Scene();
    const amb = new THREE.HemisphereLight(0xffffff, 0x6a6a5a, 2.2);
    const dir = new THREE.DirectionalLight(0xfff4e0, 2.5);
    dir.position.set(1, 2, 1.5);
    scene.add(amb, dir);
    const trunkMat = new THREE.MeshLambertMaterial({ color: 0x5a4a3a });
    const folMat = new THREE.MeshLambertMaterial({ map: v.foliageMat.map, alphaTest: 0.42, side: THREE.DoubleSide, color: v.foliageMat.color });
    scene.add(new THREE.Mesh(v.trunk, trunkMat), new THREE.Mesh(v.foliage, folMat));
    v.foliage.computeBoundingBox();
    const bb = v.foliage.boundingBox;
    const halfW = Math.max(Math.abs(bb.min.x), Math.abs(bb.max.x), Math.abs(bb.min.z), Math.abs(bb.max.z)) * 1.02;
    const h = Math.max(bb.max.y, v.height);
    const cam = new THREE.OrthographicCamera(-halfW, halfW, h, 0, -50, 50);
    cam.position.set(0, 0, 10);
    cam.lookAt(0, 0, 0);
    // keep the aspect 1:2 by widening the ortho frustum as needed
    const width = Math.max(halfW * 2, h / 2);
    cam.left = -width / 2; cam.right = width / 2; cam.top = width * 2; cam.bottom = 0;
    cam.updateProjectionMatrix();
    const prev = this.renderer.getRenderTarget();
    const prevClear = this.renderer.getClearAlpha();
    const prevColor = new THREE.Color(); this.renderer.getClearColor(prevColor);
    this.renderer.setClearColor(0x2c3a24, 0);
    this.renderer.setRenderTarget(rt);
    this.renderer.clear();
    this.renderer.render(scene, cam);
    this.renderer.setRenderTarget(prev);
    this.renderer.setClearColor(prevColor, prevClear);
    trunkMat.dispose(); folMat.dispose();
    rt.texture.colorSpace = THREE.SRGBColorSpace;
    const quads = [];
    for (let k = 0; k < 2; k++) {
      const g = new THREE.PlaneGeometry(width, width * 2);
      g.translate(0, width, 0);
      g.rotateY(k * Math.PI / 2);
      quads.push(g);
    }
    const geometry = mergeGeometries(quads);
    // upward-ish normals so impostors shade like the near canopy
    const nor = geometry.attributes.normal;
    for (let i = 0; i < nor.count; i++) { const n = new THREE.Vector3(nor.getX(i), 0.8, nor.getZ(i)).normalize(); nor.setXYZ(i, n.x, n.y, n.z); }
    const material = new THREE.MeshStandardMaterial({ map: rt.texture, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9, metalness: 0 });
    material.name = 'impostor';
    this.register(material, { foliage: true });
    return { geometry, material, rt };
  }

  update(camPos, force = false) {
    if (!this.near) return;
    if (!force && camPos.distanceToSquared(this._lastCam) < 16) return;
    this._lastCam.copy(camPos);
    const nd2 = this.nearDistance * this.nearDistance;
    const nearCount = this.variants.map(() => 0), farCount = this.variants.map(() => 0);
    for (const t of this.instances) {
      const dx = t.x - camPos.x, dz = t.z - camPos.z;
      const d2 = dx * dx + dz * dz;
      _q.setFromAxisAngle(UP, t.rot);
      _m.compose(_p.set(t.x, t.y, t.z), _q, _s.setScalar(t.scale));
      if (d2 < nd2) {
        const n = this.near[t.variant];
        const i = nearCount[t.variant]++;
        n.trunk.setMatrixAt(i, _m); n.fol.setMatrixAt(i, _m);
      } else {
        const i = farCount[t.variant]++;
        this.far[t.variant].setMatrixAt(i, _m);
      }
    }
    this.variants.forEach((_, i) => {
      const n = this.near[i];
      n.trunk.count = n.fol.count = nearCount[i];
      n.trunk.instanceMatrix.needsUpdate = n.fol.instanceMatrix.needsUpdate = true;
      this.far[i].count = farCount[i];
      this.far[i].instanceMatrix.needsUpdate = true;
    });
  }
}

// Grass clumps that wrap around the camera (toroidal tiling), height from a heightfield callback.
export class GrassField {
  constructor({ count = 6000, radius = 34, heightAt, densityAt, registerMaterial, color = 0xb9c79a }) {
    this.radius = radius;
    this.heightAt = heightAt;
    this.densityAt = densityAt || (() => 1);
    const tex = makeGrassTexture();
    const blades = [];
    for (let k = 0; k < 3; k++) {
      const g = new THREE.PlaneGeometry(0.42, 0.26);
      g.translate(0, 0.13, 0);
      g.rotateY((k / 3) * Math.PI + 0.3);
      blades.push(g);
    }
    const geo = mergeGeometries(blades);
    const nor = geo.attributes.normal;
    for (let i = 0; i < nor.count; i++) nor.setXYZ(i, 0, 1, 0);
    this.material = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9, color });
    this.material.name = 'grass_cards';
    registerMaterial(this.material, { foliage: true });
    this.mesh = new THREE.InstancedMesh(geo, this.material, count);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    const r = rng(99);
    this.offsets = Array.from({ length: count }, () => ({ x: r() * 2 - 1, z: r() * 2 - 1, rot: r() * Math.PI * 2, s: 0.55 + r() * 0.9, k: r() }));
    // per-instance colour variation (dry / fresh blades)
    const col = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const v = r();
      col.setRGB(0.82 + v * 0.3, 0.86 + v * 0.18, 0.62 + v * 0.1);
      this.mesh.setColorAt(i, col);
    }
    this._last = new THREE.Vector3(1e9, 0, 0);
  }

  update(camPos) {
    if (camPos.distanceToSquared(this._last) < 1) return;
    this._last.copy(camPos);
    const R = this.radius, D = R * 2;
    let n = 0;
    for (const o of this.offsets) {
      // wrap each clump into the tile centred on the camera
      let x = o.x * R, z = o.z * R;
      x = camPos.x + (((x - camPos.x) % D) + D * 1.5) % D - R;
      z = camPos.z + (((z - camPos.z) % D) + D * 1.5) % D - R;
      if (this.densityAt(x, z) < o.k) continue;
      const y = this.heightAt(x, z);
      if (y === null || Math.abs(camPos.y - y) > 60) continue;
      _q.setFromAxisAngle(UP, o.rot);
      _m.compose(_p.set(x, y, z), _q, _s.set(o.s, o.s * (0.8 + o.k * 0.5), o.s));
      this.mesh.setMatrixAt(n++, _m);
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

function makeGrassTexture(size = 256) {
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  const ctx = c.getContext('2d');
  const r = rng(5);
  ctx.lineCap = 'round';
  for (let i = 0; i < 220; i++) {
    const x = size * (0.08 + r() * 0.84), h = size * (0.35 + r() * 0.6);
    const bend = (r() - 0.5) * size * 0.3;
    const g = 140 + r() * 90;
    const dry = r() < 0.3;
    ctx.strokeStyle = dry ? `rgb(${Math.round(g * 0.92)},${Math.round(g * 0.86)},${Math.round(g * 0.55)})` : `rgb(${Math.round(g * 0.62)},${Math.round(g * 0.92)},${Math.round(g * 0.4)})`;
    ctx.lineWidth = 0.8 + r() * 1.4;
    ctx.beginPath();
    ctx.moveTo(x, size);
    ctx.quadraticCurveTo(x + bend * 0.3, size - h * 0.6, x + bend, size - h);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Cheap weed / tall-grass tufts: three crossed alpha cards per instance, one draw call.
export function weedCards(list, registerMaterial, { color = 0xc8cf9a, height = 0.6 } = {}) {
  const tex = makeGrassTexture(256);
  const parts = [];
  for (let k = 0; k < 3; k++) {
    const g = new THREE.PlaneGeometry(height * 1.3, height);
    g.translate(0, height / 2, 0);
    g.rotateY((k / 3) * Math.PI);
    parts.push(g);
  }
  const geo = mergeGeometries(parts);
  const nor = geo.attributes.normal;
  for (let i = 0; i < nor.count; i++) nor.setXYZ(i, 0, 1, 0);
  const mat = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.92, color });
  mat.name = 'weed_cards';
  registerMaterial(mat, { foliage: true });
  const mesh = new THREE.InstancedMesh(geo, mat, list.length);
  list.forEach((t, i) => {
    _q.setFromAxisAngle(UP, t.rotY || 0);
    _m.compose(_p.set(t.p[0], t.p[1], t.p[2]), _q, _s.setScalar(t.scale || 1));
    mesh.setMatrixAt(i, _m);
  });
  mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}
