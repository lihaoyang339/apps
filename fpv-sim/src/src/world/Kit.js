import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Environment construction kit. Geometry is generated with UVs in metres (box projection),
// accumulated per material and per spatial chunk, then merged into a few large meshes so
// draw calls stay low while frustum culling still works. Every solid piece can also register
// an analytic collider, so collision never depends on render geometry.

// Static geometry is light (tens of thousands of triangles), so per-draw CPU cost dominates:
// one merged mesh per material beats spatial chunks for culling (measured: ~4x fewer draws).
const CHUNK = 100000;
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _n = new THREE.Vector3();
const _e = new THREE.Euler();

// Box projection UVs (metres) in the space given by `space` matrix (world for axis-aligned pieces).
function boxProjectUV(geom, offsetU = 0, offsetV = 0) {
  const pos = geom.attributes.position, nor = geom.attributes.normal;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i)), nz = Math.abs(nor.getZ(i));
    let u, v;
    if (nx >= ny && nx >= nz) { u = z * Math.sign(nor.getX(i) || 1); v = y; }
    else if (ny >= nz) { u = x; v = z * -Math.sign(nor.getY(i) || 1); }
    else { u = -x * Math.sign(nor.getZ(i) || 1); v = y; }
    uv[i * 2] = u + offsetU;
    uv[i * 2 + 1] = v + offsetV;
  }
  geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geom;
}

function hash(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

export class Kit {
  constructor(collision, materials) {
    this.collision = collision;
    this.materials = materials; // name -> material (resolved before build)
    this.buckets = new Map();   // `${mat}|${cx}|${cz}|${shadow}` -> geometries
    this.group = new THREE.Group();
    this.group.name = 'static';
    this.stats = { pieces: 0, colliders: 0 };
  }

  _bucket(matName, x, z, castShadow) {
    const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK);
    const key = `${matName}|${cx}|${cz}|${castShadow ? 1 : 0}`;
    let b = this.buckets.get(key);
    if (!b) { b = { mat: matName, list: [], castShadow }; this.buckets.set(key, b); }
    return b;
  }

  // Add arbitrary geometry (already positioned in world space, with normals). uvMode: 'box' | 'keep'
  addGeometry(geom, matName, { uvMode = 'box', castShadow = true, uvOffset = null } = {}) {
    if (!geom.attributes.normal) geom.computeVertexNormals();
    if (uvMode === 'box') {
      const o = uvOffset || [0, 0];
      boxProjectUV(geom, o[0], o[1]);
    }
    if (geom.index) geom = geom.toNonIndexed();
    for (const k of Object.keys(geom.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geom.deleteAttribute(k);
    geom.computeBoundingBox();
    const c = geom.boundingBox.getCenter(_p);
    this._bucket(matName, c.x, c.z, castShadow).list.push(geom);
    this.stats.pieces++;
    return geom;
  }

  // Oriented box. rotY in radians (or full Euler via rot). collider: true | false | {material, soft}
  box(center, size, matName, { rotY = 0, rot = null, collider = true, castShadow = true, colliderMaterial = null, uvWorld = true, tag = null } = {}) {
    const g = new THREE.BoxGeometry(size[0], size[1], size[2]);
    if (rot) _e.set(rot[0], rot[1], rot[2]); else _e.set(0, rotY, 0);
    _q.setFromEuler(_e);
    const axisAligned = !rot && Math.abs(Math.sin(rotY * 2)) < 1e-6;
    if (axisAligned || !uvWorld) {
      _m.compose(_p.set(center[0], center[1], center[2]), _q, _s.set(1, 1, 1));
      g.applyMatrix4(_m);
      this.addGeometry(g, matName, { castShadow });
    } else {
      // rotated piece: project in local space, offset by world position so repeats differ
      boxProjectUV(g, hash(center[0], center[2]) * 7, hash(center[2], center[0]) * 7);
      _m.compose(_p.set(center[0], center[1], center[2]), _q, _s.set(1, 1, 1));
      g.applyMatrix4(_m);
      this.addGeometry(g, matName, { uvMode: 'keep', castShadow });
    }
    if (collider) {
      const opts = typeof collider === 'object' ? collider : {};
      this.collision.addBox(new THREE.Vector3(center[0], center[1], center[2]), new THREE.Vector3(size[0], size[1], size[2]),
        rot || rotY ? _q.clone() : null, { material: opts.material || colliderMaterial || materialToSurface(matName), soft: opts.soft, tag });
      this.stats.colliders++;
    }
  }

  // Cylinder between two points (pipes, columns, poles).
  cylinder(a, b, radius, matName, { segments = 16, collider = true, castShadow = true, caps = true, radiusTop = null } = {}) {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
    const len = va.distanceTo(vb);
    const g = new THREE.CylinderGeometry(radiusTop ?? radius, radius, len, segments, 1, !caps);
    // UVs: around = circumference metres, along = length metres
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.PI * 2 * radius, uv.getY(i) * len);
    const dir = vb.clone().sub(va).normalize();
    _q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    _m.compose(va.clone().add(vb).multiplyScalar(0.5), _q, _s.set(1, 1, 1));
    g.applyMatrix4(_m);
    this.addGeometry(g, matName, { uvMode: 'keep', castShadow });
    if (collider) {
      const opts = typeof collider === 'object' ? collider : {};
      this.collision.addCapsule(va, vb, radius, { material: opts.material || materialToSurface(matName), soft: opts.soft });
      this.stats.colliders++;
    }
  }

  // Wall segment along X or Z with rectangular openings (windows/doors).
  // start/end: [x, z] on the wall centre line; openings: [{ at: metres from start, width, bottom, top }]
  wall(start, end, baseY, height, thickness, matName, openings = [], opts = {}) {
    const dx = end[0] - start[0], dz = end[1] - start[1];
    const len = Math.hypot(dx, dz);
    const ux = dx / len, uz = dz / len;
    const rotY = Math.atan2(-dz, dx);
    const piece = (s0, s1, y0, y1) => {
      if (s1 - s0 < 0.01 || y1 - y0 < 0.01) return;
      const mid = (s0 + s1) / 2;
      const cx = start[0] + ux * mid, cz = start[1] + uz * mid;
      this.box([cx, baseY + (y0 + y1) / 2, cz], [s1 - s0, y1 - y0, thickness], matName, { rotY, ...opts });
    };
    const ops = [...openings].sort((a, b) => a.at - b.at);
    let cursor = 0;
    for (const o of ops) {
      const s0 = o.at - o.width / 2, s1 = o.at + o.width / 2;
      piece(cursor, s0, 0, height);
      piece(s0, s1, 0, o.bottom);
      piece(s0, s1, o.top, height);
      cursor = s1;
    }
    piece(cursor, len, 0, height);
    return { ux, uz, rotY, len };
  }

  // Wide-flange I-beam (structural steel) between two points.
  ibeam(a, b, depth, width, matName, { collider = true, castShadow = true, flange = 0.016, web = 0.01, up = [0, 1, 0] } = {}) {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
    const len = va.distanceTo(vb);
    const parts = [
      new THREE.BoxGeometry(width, flange, len).translate(0, depth / 2 - flange / 2, 0),
      new THREE.BoxGeometry(width, flange, len).translate(0, -depth / 2 + flange / 2, 0),
      new THREE.BoxGeometry(web, depth - flange * 2, len),
    ];
    let g = mergeGeometries(parts.map((p) => p.toNonIndexed()));
    boxProjectUV(g, hash(a[0], a[2]) * 5, hash(a[2], a[1]) * 5);
    const dir = vb.clone().sub(va).normalize();
    const upV = new THREE.Vector3(...up);
    if (Math.abs(dir.dot(upV)) > 0.99) upV.set(1, 0, 0);
    _m.lookAt(new THREE.Vector3(0, 0, 0), dir.clone().negate(), upV);
    _q.setFromRotationMatrix(_m);
    _m.compose(va.clone().add(vb).multiplyScalar(0.5), _q, _s.set(1, 1, 1));
    g.applyMatrix4(_m);
    this.addGeometry(g, matName, { uvMode: 'keep', castShadow });
    if (collider) {
      this.collision.addBox(va.clone().add(vb).multiplyScalar(0.5), new THREE.Vector3(width, depth, len), _q.clone(), { material: 'metal' });
      this.stats.colliders++;
    }
  }

  // Merge all buckets into meshes and add them to the group.
  finalize(extraFlags = {}) {
    for (const b of this.buckets.values()) {
      const mat = this.materials[b.mat];
      if (!mat) { console.warn('Kit: missing material', b.mat); continue; }
      const merged = mergeGeometries(b.list, false);
      if (!merged) continue;
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = b.castShadow;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      this.group.add(mesh);
      for (const g of b.list) g.dispose();
    }
    this.buckets.clear();
    return this.group;
  }
}

export function materialToSurface(name) {
  if (!name) return 'concrete';
  const n = name.toLowerCase();
  if (n.includes('rust') || n.includes('steel') || n.includes('metal') || n.includes('corrugated') || n.includes('container') || n.includes('tank') || n.includes('shutter') || n.includes('plate')) return 'metal';
  if (n.includes('plank') || n.includes('wood') || n.includes('bark')) return 'wood';
  if (n.includes('grass') || n.includes('forest') || n.includes('ground')) return 'grass';
  if (n.includes('gravel') || n.includes('rubble') || n.includes('rock')) return 'rock';
  if (n.includes('brick')) return 'brick';
  if (n.includes('asphalt')) return 'asphalt';
  if (n.includes('glass')) return 'glass';
  if (n.includes('pad') || n.includes('foam')) return 'foam';
  return 'concrete';
}

export { boxProjectUV, hash };
