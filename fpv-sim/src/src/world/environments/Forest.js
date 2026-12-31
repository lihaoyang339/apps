import * as THREE from 'three';
import { makeNoise, fbm, ridged, buildHeightfield, heightfieldGeometry, terrainMaterial } from '../Terrain.js';
import { buildConifer, buildBroadleaf, TreeSystem, GrassField } from '../Vegetation.js';
import { rng } from './common.js';

// Environment B — Hollow Ridge: a 640 m forested hillside with a rocky ridge to the north,
// a winding ravine through the trees and a clearing at the spawn.

const MATS = ['forestGround', 'rock', 'mossyRock', 'bark', 'planks'];
const SIZE = 640, RES = 257;

function makeHeight(seed) {
  const n1 = makeNoise(seed), n2 = makeNoise(seed + 1), n3 = makeNoise(seed + 2);
  const ravineX = (z) => 38 * Math.sin(z / 85) + 14 * Math.sin(z / 31 + 1.3);
  return (x, z) => {
    let h = fbm(n1, x / 260, z / 260, 5) * 34;                    // rolling hills
    const north = THREE.MathUtils.smoothstep(-z, 40, 290);        // ridge to the north
    h += north * (60 + ridged(n2, x / 170, z / 170, 5) * 70);
    h += fbm(n3, x / 45, z / 45, 3) * 2.5;                         // small undulation
    // ravine winding through the forest
    const d = Math.abs(x - ravineX(z));
    const rav = Math.exp(-(d * d) / (2 * 11 * 11)) * THREE.MathUtils.smoothstep(z, -230, -120) * (1 - THREE.MathUtils.smoothstep(z, 150, 210));
    h -= rav * 15;
    // flattened clearing at the spawn
    const cd = Math.hypot(x - 0, z - 175);
    const clear = 1 - THREE.MathUtils.smoothstep(cd, 18, 45);
    const base = fbm(n1, 0, 175 / 260, 5) * 34;
    h = THREE.MathUtils.lerp(h, base, clear);
    // gentle rim to keep the playable area enclosed
    const edge = Math.max(Math.abs(x), Math.abs(z));
    h += THREE.MathUtils.smoothstep(edge, 280, 320) * 40;
    return h;
  };
}

export default {
  id: 'forest',
  name: 'Hollow Ridge',
  subtitle: 'Forest and mountain',
  sky: { id: 'kloppenheim_06_puresky', envIntensity: 1.0, fogDensity: 0.0032, sunScale: 1.0, fogTint: [0.95, 1.0, 1.08] },
  materials: MATS,
  ambience: 'forest',

  async build(ctx) {
    const r = rng(404);
    const height = makeHeight(11);
    const hf = buildHeightfield(height, { size: SIZE, res: RES });
    const slopeBlend = (x, y, z, ny) => THREE.MathUtils.smoothstep(1 - ny, 0.22, 0.42) + THREE.MathUtils.smoothstep(y, 95, 135) * 0.6;
    const geo = heightfieldGeometry(hf, { blendFn: slopeBlend });
    const terrain = new THREE.Mesh(geo, terrainMaterial(ctx.mats.forestGround, ctx.mats.rock, 8));
    terrain.receiveShadow = true;
    terrain.castShadow = true;
    ctx.register(terrain.material, {});
    ctx.root.add(terrain);
    // distant hills beyond the playable area (render only), sunk inside the detailed region
    const far = buildHeightfield((x, z) => height(x, z) + fbm(makeNoise(5), x / 600, z / 600, 4) * 60 * THREE.MathUtils.smoothstep(Math.max(Math.abs(x), Math.abs(z)), 320, 700), { size: 2600, res: 129 });
    const farGeo = heightfieldGeometry(far, { blendFn: slopeBlend, sink: (x, z) => Math.abs(x) < SIZE / 2 - 6 && Math.abs(z) < SIZE / 2 - 6 });
    const farMesh = new THREE.Mesh(farGeo, terrain.material);
    farMesh.receiveShadow = true;
    ctx.root.add(farMesh);
    const H = (x, z) => ctx.collision.heightfieldAt(this._hfCollider, x, z, null);
    this._hfCollider = ctx.collision.addHeightfield(hf.heights, hf.nx, hf.nz, hf.originX, hf.originZ, hf.cell, {
      material: 'dirt', materialAt: (x, z, n) => (n.y < 0.75 ? 'rock' : 'dirt'),
    });
    const slopeAt = (x, z) => {
      const e = 1.5;
      const dx = (H(x + e, z) - H(x - e, z)) / (2 * e), dz = (H(x, z + e) - H(x, z - e)) / (2 * e);
      return 1 / Math.hypot(dx, 1, dz); // normal.y
    };
    const ravineX = (z) => 38 * Math.sin(z / 85) + 14 * Math.sin(z / 31 + 1.3);

    // ---- trees ----
    const q = ctx.quality.vegetation;
    const trees = new TreeSystem({ barkMaterial: ctx.mats.bark, registerMaterial: ctx.register, renderer: ctx.renderer, quality: q });
    for (let i = 0; i < 4; i++) trees.addVariant(buildConifer(211 + i * 13, 15 + i * 3.5));
    trees.addVariant(buildBroadleaf(301, 12));
    const n = makeNoise(77);
    const list = [];
    const target = Math.round(3400 * (0.35 + q * 0.65));
    let tries = 0;
    while (list.length < target && tries++ < target * 8) {
      const x = (r() - 0.5) * (SIZE - 20), z = (r() - 0.5) * (SIZE - 20);
      const y = H(x, z);
      const ny = slopeAt(x, z);
      if (ny < 0.8 || y > 110) continue;                           // too steep / above tree line
      if (Math.hypot(x, z - 175) < 30) continue;                   // spawn clearing
      if (Math.abs(x - ravineX(z)) < 7 && z > -230 && z < 210) continue; // ravine floor stays open
      const dens = 0.55 + n(x / 60, z / 60) * 0.9;                 // clumps and glades
      if (r() > dens) continue;
      const v = r() < 0.12 ? 4 : Math.floor(r() * 4);
      list.push({ x, y: y - 0.25, z, rot: r() * 6.28, scale: 0.7 + r() * 0.55, variant: v });
    }
    trees.setTrees(list, ctx.collision);
    ctx.root.add(trees.group);
    ctx.updaters.push((cam) => trees.update(cam));

    // ---- rocks, stumps, ferns ----
    const P = ctx.props;
    const add = async (id, node, l, opts = {}) => { if (l.length) ctx.root.add(await P.instance(id, node, l, { collision: ctx.collision, ...opts })); };
    const steep = [];
    for (let i = 0; i < 4000 && steep.length < 36; i++) {
      const x = (r() - 0.5) * (SIZE - 40), z = (r() - 0.5) * (SIZE - 40);
      const ny = slopeAt(x, z);
      if (ny < 0.78 && ny > 0.45) steep.push({ p: [x, H(x, z) - 1.2, z], rotY: r() * 6.28, scale: 1.4 + r() * 1.8 });
    }
    await add('rock_face_01', null, steep.slice(0, 18), { collider: 'sphere', surface: 'rock', colliderScale: 0.75 });
    await add('rock_face_02', null, steep.slice(18), { collider: 'sphere', surface: 'rock', colliderScale: 0.75 });
    const scatter = (count, fn) => { const out = []; for (let i = 0; i < count * 6 && out.length < count; i++) { const x = (r() - 0.5) * (SIZE - 40), z = (r() - 0.5) * (SIZE - 40); const o = fn(x, z); if (o) out.push(o); } return out; };
    const boulders = scatter(22, (x, z) => (slopeAt(x, z) > 0.8 && Math.hypot(x, z - 175) > 22 ? { p: [x, H(x, z) - 0.4, z], rotY: r() * 6.28, scale: 12 + r() * 14 } : null));
    await add('rock_07', null, boulders.slice(0, 11), { collider: 'sphere', surface: 'rock', colliderScale: 0.8 });
    await add('rock_09', 'rock_09_LOD0', boulders.slice(11).map((b) => ({ ...b, scale: b.scale * 2.2 })), { collider: 'sphere', surface: 'rock', colliderScale: 0.8 });
    const mossNodes = ['rock_moss_set_01_rock01', 'rock_moss_set_01_rock02', 'rock_moss_set_01_rock04', 'rock_moss_set_01_rock05'];
    for (let k = 0; k < mossNodes.length; k++) {
      await add('rock_moss_set_01', mossNodes[k], scatter(6, (x, z) => (slopeAt(x, z) > 0.85 ? { p: [x, H(x, z) - 0.25, z], rotY: r() * 6.28, scale: 0.6 + r() * 0.9 } : null)), { collider: 'sphere', surface: 'rock', colliderScale: 0.7, castShadow: false });
    }
    // scanned stump is ~41k triangles: a few near the clearing only, no shadow pass
    await add('tree_stump_01', null, scatter(6, (x, z) => (slopeAt(x, z) > 0.85 && Math.hypot(x, z - 175) < 140 ? { p: [x, H(x, z) - 0.05, z], rotY: r() * 6.28, scale: 0.6 + r() * 0.5 } : null)), { collider: 'cylinder', surface: 'wood', castShadow: false });
    const fernsNear = [];
    for (let i = 0; i < 260; i++) {
      const a = r() * Math.PI * 2, d = 20 + r() * 70;
      const x = Math.cos(a) * d, z = 175 + Math.sin(a) * d;
      if (slopeAt(x, z) > 0.85) fernsNear.push({ p: [x, H(x, z) - 0.03, z], rotY: r() * 6.28, scale: 0.9 + r() * 0.7 });
    }
    const fernNodes = ['fern_02_a', 'fern_02_b', 'fern_02_c'];
    for (let k = 0; k < 3; k++) await add('fern_02', fernNodes[k], fernsNear.filter((_, i) => i % 3 === k), { collider: 'none', castShadow: false });
    await add('dry_branches_medium_01', 'dry_branches_medium_01_a', scatter(40, (x, z) => (Math.hypot(x, z - 175) < 120 ? { p: [x, H(x, z) + 0.02, z], rotY: r() * 6.28, scale: 1 + r() } : null)), { collider: 'none', castShadow: false });

    // a fallen log bridging the ravine
    const lz = -40, lx = ravineX(lz);
    const la = new THREE.Vector3(lx - 13, H(lx - 13, lz) + 0.5, lz - 2), lb = new THREE.Vector3(lx + 13, H(lx + 13, lz) + 0.5, lz + 2);
    ctx.kit.cylinder(la.toArray(), lb.toArray(), 0.42, 'bark', { segments: 12, radiusTop: 0.3 });

    // ---- grass clumps on gentle ground ----
    const grass = new GrassField({
      count: Math.round(8000 * q), radius: 34, registerMaterial: ctx.register, color: 0xe6dfae,
      heightAt: (x, z) => H(x, z), densityAt: (x, z) => (slopeAt(x, z) > 0.86 ? 0.45 : 0),
    });
    ctx.root.add(grass.mesh);
    ctx.updaters.push((cam) => grass.update(cam));
    trees.update(new THREE.Vector3(0, H(0, 175) + 2, 175), true);

    const sy = (x, z) => H(x, z) + 0.06;
    const rz = -120;
    return {
      spawns: [
        { name: 'Clearing', p: [0, sy(0, 175), 175], yaw: 0 },
        { name: 'Ravine', p: [ravineX(rz), sy(ravineX(rz), rz) + 1.5, rz], yaw: Math.PI },
        { name: 'Ridge', p: [60, sy(60, -240) + 2, -240], yaw: Math.PI },
      ],
      pilot: [0, sy(0, 183) + 1.7, 183],
      zones: [],
      bounds: { x0: -320, x1: 320, z0: -320, z1: 320 },
      courses: {},
      training: { origin: [0, sy(0, 175), 175] },
    };
  },
};
