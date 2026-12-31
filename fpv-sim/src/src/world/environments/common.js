import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeWornPaintTexture, makeStainTexture, makeChainLinkTexture, makeGratingTexture } from '../../render/ProceduralTextures.js';
import { decalQuad, fenceGeometry, lightPoleGeometry, cableGeometry, rng } from '../ProcProps.js';
import { clonePatched } from '../../render/ShaderPatches.js';

// Shared building blocks for environments: ground planes, decals, fences, poles, cables.

// Large base ground plane. Thin surfaces laid on top of it (runways, yards, pads, decals) sit only a
// few centimetres higher, so the base layer gets a polygon offset that pushes it back in depth:
// it always loses the depth test against anything lying on it, at any viewing distance.
export function groundPlane(ctx, matName, size, y, { tile = null, receiveShadow = true } = {}) {
  const g = new THREE.PlaneGeometry(size, size, 1, 1);
  g.rotateX(-Math.PI / 2);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) - 0.5) * size, (uv.getY(i) - 0.5) * size);
  g.translate(0, y, 0);
  const mat = clonePatched(ctx.mats[matName]);
  mat.name = matName + ':base';
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = 2;
  mat.polygonOffsetUnits = 8;
  ctx.register(mat, {});
  const mesh = new THREE.Mesh(g, mat);
  mesh.receiveShadow = receiveShadow;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  ctx.root.add(mesh);
  return mesh;
}

export class DecalBatch {
  constructor(ctx) {
    this.ctx = ctx;
    this.lists = new Map();
    this.materials = new Map();
  }

  material(kind) {
    if (this.materials.has(kind)) return this.materials.get(kind);
    let map, rough = 0.6;
    if (kind === 'white') map = makeWornPaintTexture([228, 228, 218], 3);
    else if (kind === 'yellow') map = makeWornPaintTexture([214, 168, 40], 9);
    else if (kind === 'oil') { map = makeStainTexture(256, 4, [12, 11, 10]); rough = 0.25; }
    else if (kind === 'dirt') { map = makeStainTexture(256, 8, [58, 48, 36]); rough = 1; }
    else if (kind === 'moss') { map = makeStainTexture(256, 12, [52, 64, 30]); rough = 0.95; }
    const m = new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: rough, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    m.name = 'decal_' + kind;
    this.ctx.register(m, {});
    this.materials.set(kind, m);
    return m;
  }

  // line from (x0,z0) to (x1,z1); dashed = [dash, gap]
  line(kind, x0, z0, x1, z1, y, width = 0.12, dashed = null) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const ux = (x1 - x0) / len, uz = (z1 - z0) / len;
    const rot = Math.atan2(-uz, ux);
    const segs = [];
    if (dashed) {
      for (let s = 0; s < len; s += dashed[0] + dashed[1]) segs.push([s, Math.min(len, s + dashed[0])]);
    } else segs.push([0, len]);
    for (const [a, b] of segs) {
      const m = (a + b) / 2;
      const g = new THREE.PlaneGeometry(b - a, width);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * (b - a) + a);
      g.rotateX(-Math.PI / 2);
      g.rotateY(rot);
      g.translate(x0 + ux * m, y + 0.01, z0 + uz * m);
      this._push(kind, g);
    }
  }

  blot(kind, x, y, z, w, d, rot) { this._push(kind, decalQuad(x, y, z, w, d, rot)); }

  _push(kind, g) {
    if (!this.lists.has(kind)) this.lists.set(kind, []);
    this.lists.get(kind).push(g);
  }

  finalize() {
    for (const [kind, list] of this.lists) {
      const mesh = new THREE.Mesh(mergeGeometries(list), this.material(kind));
      mesh.receiveShadow = true;
      mesh.renderOrder = 1;
      this.ctx.root.add(mesh);
    }
  }
}

export function addFence(ctx, points, height = 2.4) {
  const { mesh, posts } = fenceGeometry(points, height);
  const mat = new THREE.MeshStandardMaterial({ map: makeChainLinkTexture(256), alphaTest: 0.4, side: THREE.DoubleSide, metalness: 0.9, roughness: 0.45, color: 0xb0b4b6 });
  mat.name = 'chainlink';
  ctx.register(mat, {});
  const m = new THREE.Mesh(mesh, mat);
  m.castShadow = true;
  m.receiveShadow = true;
  ctx.root.add(m);
  for (const [x, z] of posts) ctx.kit.cylinder([x, 0, z], [x, height + 0.1, z], 0.03, 'steelGrey', { segments: 8 });
  // the mesh itself is see-through but solid to the drone
  for (let i = 0; i < points.length - 1; i++) {
    const [x0, z0] = points[i], [x1, z1] = points[i + 1];
    const len = Math.hypot(x1 - x0, z1 - z0);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-(z1 - z0), x1 - x0));
    ctx.collision.addBox(new THREE.Vector3((x0 + x1) / 2, height / 2, (z0 + z1) / 2), new THREE.Vector3(len, height, 0.05), q, { material: 'metal' });
    ctx.kit.cylinder([x0, height, z0], [x1, height, z1], 0.022, 'steelGrey', { segments: 6, collider: false });
  }
}

export function addLightPoles(ctx, list, height = 9) {
  const geo = lightPoleGeometry(height);
  for (const [x, z, rot] of list) {
    const g = geo.clone();
    g.rotateY(rot || 0);
    g.translate(x, 0, z);
    ctx.kit.addGeometry(g, 'steelGrey', { uvMode: 'keep' });
    ctx.collision.addCapsule(new THREE.Vector3(x, 0, z), new THREE.Vector3(x, height, z), 0.1, { material: 'metal' });
  }
}

// Wooden utility poles with sagging cables between them (cables are thin capsule chains).
export function addUtilityLine(ctx, poles, height = 9.5) {
  const woodMat = 'planks';
  const cableMat = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.6, metalness: 0.2 });
  cableMat.name = 'cable';
  ctx.register(cableMat, {});
  const cableGeos = [];
  for (const [x, z] of poles) {
    ctx.kit.cylinder([x, 0, z], [x, height, z], 0.14, woodMat, { segments: 10, radiusTop: 0.11 });
    ctx.kit.box([x, height - 0.5, z], [0.12, 0.12, 2.2], woodMat, { rotY: 0 });
  }
  for (let i = 0; i < poles.length - 1; i++) {
    const [x0, z0] = poles[i], [x1, z1] = poles[i + 1];
    for (const off of [-0.95, 0, 0.95]) {
      const a = new THREE.Vector3(x0, height - (off === 0 ? 0.0 : 0.45), z0 + off);
      const b = new THREE.Vector3(x1, height - (off === 0 ? 0.0 : 0.45), z1 + off);
      const { geometry, points } = cableGeometry(a, b, 1.1, 0.012);
      cableGeos.push(geometry);
      for (let k = 0; k < points.length - 1; k++) ctx.collision.addCapsule(points[k], points[k + 1], 0.02, { material: 'metal' });
    }
  }
  const mesh = new THREE.Mesh(mergeGeometries(cableGeos), cableMat);
  mesh.castShadow = true;
  ctx.root.add(mesh);
}

export function gratingMaterial(ctx) {
  const m = new THREE.MeshStandardMaterial({ map: makeGratingTexture(256), alphaTest: 0.4, side: THREE.DoubleSide, metalness: 0.9, roughness: 0.55, color: 0x9a9890 });
  m.name = 'grating';
  ctx.register(m, {});
  return m;
}

export function glassMaterial(ctx) {
  const m = new THREE.MeshStandardMaterial({ color: 0x9fb3b8, transparent: true, opacity: 0.35, roughness: 0.18, metalness: 0.1, depthWrite: false, side: THREE.DoubleSide });
  m.name = 'glass_dirty';
  ctx.register(m, {});
  return m;
}

export { rng };
