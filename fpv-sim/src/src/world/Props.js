import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

// glTF prop library (Poly Haven CC0 models, stored locally). Parts are normalized so their
// footprint centre sits at the origin with the base on y = 0, then placed with instancing.

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const _box = new THREE.Box3();

export class PropLibrary {
  constructor(materialLib, registerMaterial) {
    this.lib = materialLib;
    this.registerMaterial = registerMaterial;
    this.loader = new GLTFLoader();
    this.cache = new Map();
    this.parts = new Map();
  }

  async load(id) {
    if (this.cache.has(id)) return this.cache.get(id);
    const p = this.loader.loadAsync(`assets/models/${id}/${id}.gltf`).then((gltf) => {
      const root = gltf.scene;
      root.updateMatrixWorld(true);
      root.traverse((o) => {
        if (o.isMesh) {
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            if (m.map) m.map.anisotropy = 8;
            const isFoliage = m.alphaTest > 0 || m.transparent || /leaf|leaves|fern|weed|plant/i.test(m.name + o.name);
            if (isFoliage) { m.alphaTest = Math.max(m.alphaTest, 0.45); m.transparent = false; m.side = THREE.DoubleSide; }
            this.lib.adopt(m, {});
            this.registerMaterial(m);
          }
        }
      });
      return root;
    });
    this.cache.set(id, p);
    return p;
  }

  // Returns { meshes: [{geometry, material, matrix}], size: Vector3 } normalized for one part.
  async part(id, nodeName = null) {
    const key = id + '|' + (nodeName || '*');
    if (this.parts.has(key)) return this.parts.get(key);
    const root = await this.load(id);
    let node = root;
    if (nodeName) {
      node = null;
      root.traverse((o) => { if (!node && o.name === nodeName) node = o; });
      if (!node) throw new Error(`Prop ${id}: node ${nodeName} not found`);
    }
    node.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(node.matrixWorld).invert();
    // keep the node's own scale/rotation but not its placement in the source file
    const nodeRS = new THREE.Matrix4().copy(node.matrixWorld);
    nodeRS.setPosition(0, 0, 0);
    const meshes = [];
    _box.makeEmpty();
    node.traverse((o) => {
      if (!o.isMesh) return;
      const local = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
      const m = new THREE.Matrix4().multiplyMatrices(nodeRS, local);
      meshes.push({ geometry: o.geometry, material: o.material, matrix: m });
      o.geometry.computeBoundingBox();
      const bb = o.geometry.boundingBox.clone().applyMatrix4(m);
      _box.union(bb);
    });
    const center = _box.getCenter(new THREE.Vector3());
    const offset = new THREE.Matrix4().makeTranslation(-center.x, -_box.min.y, -center.z);
    for (const mm of meshes) mm.matrix.premultiply(offset);
    const size = _box.getSize(new THREE.Vector3());
    const res = { meshes, size };
    this.parts.set(key, res);
    return res;
  }

  // transforms: [{ p:[x,y,z], rotY, scale (number|[x,y,z]), rot:[x,y,z] }]
  async instance(id, nodeName, transforms, { castShadow = true, receiveShadow = true, collision = null, collider = 'box', surface = 'metal', colliderScale = 1 } = {}) {
    const part = await this.part(id, nodeName);
    const group = new THREE.Group();
    group.name = `prop:${id}:${nodeName || ''}`;
    const instMats = transforms.map((t) => {
      const sc = Array.isArray(t.scale) ? t.scale : [t.scale ?? 1, t.scale ?? 1, t.scale ?? 1];
      if (t.rot) _e.set(t.rot[0], t.rot[1], t.rot[2]); else _e.set(0, t.rotY || 0, 0);
      _q.setFromEuler(_e);
      return new THREE.Matrix4().compose(_p.set(t.p[0], t.p[1], t.p[2]), _q.clone(), _s.set(sc[0], sc[1], sc[2]));
    });
    for (const mm of part.meshes) {
      const im = new THREE.InstancedMesh(mm.geometry, mm.material, transforms.length);
      for (let i = 0; i < transforms.length; i++) im.setMatrixAt(i, _m.multiplyMatrices(instMats[i], mm.matrix));
      im.instanceMatrix.needsUpdate = true;
      im.castShadow = castShadow;
      im.receiveShadow = receiveShadow;
      im.computeBoundingSphere();
      group.add(im);
    }
    if (collision && collider !== 'none') {
      transforms.forEach((t, i) => {
        const sc = Array.isArray(t.scale) ? t.scale : [t.scale ?? 1, t.scale ?? 1, t.scale ?? 1];
        const sx = part.size.x * sc[0] * colliderScale, sy = part.size.y * sc[1] * colliderScale, sz = part.size.z * sc[2] * colliderScale;
        const center = new THREE.Vector3(0, part.size.y * sc[1] / 2, 0);
        if (t.rot) _e.set(t.rot[0], t.rot[1], t.rot[2]); else _e.set(0, t.rotY || 0, 0);
        const q = new THREE.Quaternion().setFromEuler(_e);
        center.applyQuaternion(q).add(new THREE.Vector3(t.p[0], t.p[1], t.p[2]));
        if (collider === 'cylinder') {
          const r = Math.max(sx, sz) / 2;
          collision.addCapsule(new THREE.Vector3(t.p[0], t.p[1] + r, t.p[2]), new THREE.Vector3(t.p[0], t.p[1] + Math.max(r, sy - r), t.p[2]), r, { material: surface });
        } else if (collider === 'sphere') {
          collision.addSphere(center, Math.max(sx, sy, sz) * 0.42, { material: surface });
        } else {
          collision.addBox(center, new THREE.Vector3(sx, sy, sz), q, { material: surface });
        }
      });
    }
    return group;
  }
}
