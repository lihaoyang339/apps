import * as THREE from 'three';
import { Kit } from './Kit.js';
import { PropLibrary } from './Props.js';
import { CollisionSystem } from './CollisionSystem.js';
import { GateSet } from './Gates.js';
import { t } from '../i18n/I18n.js';

// Loads one environment at a time: materials, sky, static geometry (merged), props,
// colliders and course definitions. Unloading disposes GPU resources.

export const ENVIRONMENTS = {
  industrial: () => import('./environments/Industrial.js'),
  race: () => import('./environments/RaceField.js'),
  warehouse: () => import('./environments/Warehouse.js'),
  forest: () => import('./environments/Forest.js'),
};

export const ENVIRONMENT_INFO = [
  { id: 'industrial', name: 'Kestrel Works', subtitle: 'Abandoned industrial complex' },
  { id: 'race', name: 'Brookfield Airfield', subtitle: 'Race course' },
  { id: 'warehouse', name: 'Dock 7 Warehouse', subtitle: 'Abandoned warehouse' },
  { id: 'forest', name: 'Hollow Ridge', subtitle: 'Forest and mountain' },
];

export class EnvironmentManager {
  constructor(renderSystem) {
    this.rs = renderSystem;
    this.collision = new CollisionSystem(8);
    this.current = null;
    this.root = null;
    this.updaters = [];
    this.gates = null;
    this.info = null;
  }

  async load(id, quality, onProgress = () => {}) {
    this.unload();
    const mod = (await ENVIRONMENTS[id]()).default;
    onProgress(0.05, t('loading.materials'));
    const lib = this.rs.materials;
    const register = (m, flags) => { lib.register(m, flags || {}); this.rs.registerMaterial(m); return m; };
    const mats = {};
    let done = 0;
    await Promise.all(mod.materials.map(async (name) => {
      mats[name] = await lib.get(name);
      done++;
      onProgress(0.05 + 0.45 * (done / mod.materials.length), t('loading.materials'));
    }));
    onProgress(0.5, t('loading.sky'));
    const skyInfo = await this.rs.loadSky(mod.sky.id, {
      backgroundRes: quality.textureRes === '1k' ? '1k' : '4k',
      envIntensity: mod.sky.envIntensity, fogDensity: mod.sky.fogDensity, sunScale: mod.sky.sunScale,
      fogTint: mod.sky.fogTint,
    });
    if (mod.sky.hemi) { this.rs.hemi.intensity = mod.sky.hemi; } else this.rs.hemi.intensity = 0;
    onProgress(0.6, t('loading.world'));
    this.root = new THREE.Group();
    this.root.name = 'environment:' + id;
    const kit = new Kit(this.collision, mats);
    const props = new PropLibrary(lib, (m) => this.rs.registerMaterial(m));
    const propRequests = [];
    const ctx = {
      kit, collision: this.collision, mats, lib, props, root: this.root, quality,
      renderer: this.rs.renderer, register, updaters: this.updaters, propRequests,
      addPropRequest: (r) => propRequests.push(r), rs: this.rs,
    };
    const info = await mod.build(ctx);
    onProgress(0.85, t('loading.merging'));
    this.root.add(kit.finalize());
    // gates for any course defined by the environment
    this.gates = new GateSet();
    info.courseGates = {};
    for (const [key, course] of Object.entries(info.courses || {})) {
      const set = key === 'race' || key === 'timeTrial' ? this.gates : new GateSet();
      const start = set.gates.length;
      for (const g of course.gates) set.add(g, this.collision, register);
      info.courseGates[key] = { set, start, count: course.gates.length };
    }
    this.gates.finalize();
    this.root.add(this.gates.group);
    // big shadow casters (merged static geometry, terrain) also live on layer 2 for far cascades
    this.root.traverse((o) => {
      if (o.isMesh && o.castShadow) {
        o.geometry.computeBoundingSphere?.();
        const big = o.parent?.name === 'static' || o.material?.name === 'terrain' || (o.isInstancedMesh && o.parent?.name === 'trees') || (o.geometry.boundingSphere?.radius > 6 && !o.isInstancedMesh);
        if (big) o.layers.enable(2);
      }
      if (o.isMesh && o.material) {
        const mats2 = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats2) if (!(m.isShaderMaterial || m.isMeshBasicMaterial)) this.rs.registerMaterial(m);
      }
    });
    this.rs.scene.add(this.root);
    onProgress(0.92, t('loading.uploading'));
    await lib.warmup();
    this.current = mod;
    this.info = { ...info, id, name: mod.name, ambience: mod.ambience, sky: skyInfo };
    this.stats = { pieces: kit.stats.pieces, colliders: this.collision.colliders.length };
    onProgress(1, t('loading.ready'));
    return this.info;
  }

  isIndoor(p) {
    if (!this.info) return 0;
    let v = 0;
    for (const z of this.info.zones || []) {
      if (p.x > z.min[0] && p.x < z.max[0] && p.y > z.min[1] && p.y < z.max[1] && p.z > z.min[2] && p.z < z.max[2]) v = Math.max(v, z.indoor);
    }
    return v;
  }

  update(cameraPos) {
    for (const u of this.updaters) u(cameraPos);
  }

  unload() {
    if (this.root) {
      this.rs.scene.remove(this.root);
      this.root.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            const fromLibrary = this.rs.materials.materials.get(m.name) === m;
            if (fromLibrary) continue;
            for (const k of ['map', 'normalMap', 'roughnessMap', 'alphaMap', 'emissiveMap']) if (m[k] && m[k].isCanvasTexture) m[k].dispose();
            m.dispose();
            this.rs.materials.forget(m);
          }
        }
      });
    }
    this.root = null;
    this.collision.clear();
    this.updaters.length = 0;
    this.gates = null;
    this.info = null;
  }
}
