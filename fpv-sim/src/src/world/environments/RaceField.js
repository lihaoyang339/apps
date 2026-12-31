import * as THREE from 'three';
import { DecalBatch, groundPlane, addFence, rng } from './common.js';
import { buildBroadleaf, buildConifer, TreeSystem, GrassField } from '../Vegetation.js';
import { makeLabelTexture } from '../../render/ProceduralTextures.js';

// Environment D — Brookfield Airfield race course: grass airfield with runway, hangar,
// dive tower, water tank, timing gantry and pits. Gates follow MultiGP-style proportions.

const MATS = ['grass', 'asphalt', 'hangarFloor', 'concretePanel', 'concreteDark', 'corrugatedWorn', 'corrugatedRust',
  'steelGrey', 'steelPainted', 'paintedTank', 'planks', 'bark', 'gravel'];

const Wd = Math.PI / 2;

export const BROOKFIELD_CIRCUIT = {
  name: 'Brookfield Circuit',
  start: { p: [0, 0.05, 40], yaw: 0 },
  gates: [
    { p: [0, 1.4, 30], yaw: 0, label: 'Start / finish' },
    { p: [0, 1.4, -5], yaw: 0 },
    { p: [22, 1.6, -38], yaw: -0.8 },
    { p: [55, 0.95, -50], yaw: -Wd, w: 3.0, h: 1.0, label: 'Hurdle' },
    { p: [110, 2.4, -50], yaw: -Wd, w: 3.0, h: 2.2, label: 'Hangar' },
    { p: [148, 1.6, -48], yaw: -Wd - 0.45 },
    { p: [172, 8.2, -12], yaw: Math.PI, pitch: -0.9, stand: false, label: 'Dive' },
    { p: [150, 1.4, 25], yaw: Wd, label: 'Ladder low' },
    { p: [150, 4.3, 25], yaw: -Wd, stand: false, label: 'Ladder high' },
    { p: [110, 1.6, 55], yaw: Wd, label: 'Water tank' },
    { p: [70, 1.4, 66], yaw: Wd + 0.25 },
    { p: [35, 2.2, 66], yaw: Wd - 0.2 },
    { p: [12, 1.4, 70], yaw: Wd },
    { p: [-6, 1.8, 50], yaw: 0.1 },
  ],
};

export default {
  id: 'race',
  name: 'Brookfield Airfield',
  subtitle: 'Race course',
  description: 'Grass airfield with a hangar, timing gantry and a 14-gate race course.',
  sky: { id: 'kloofendal_48d_partly_cloudy_puresky', envIntensity: 1.0, fogDensity: 0.0011, sunScale: 1.0 },
  materials: MATS,
  ambience: 'race',

  async build(ctx) {
    const { kit } = ctx;
    const r = rng(77);
    const decals = new DecalBatch(ctx);
    groundPlane(ctx, 'grass', 3600, 0);
    ctx.collision.addPlane(0, { material: 'grass' });
    // runway + apron + taxiway
    kit.box([50, 0.02, -95], [520, 0.04, 30], 'asphalt', { collider: false, castShadow: false });
    kit.box([110, 0.03, -22], [60, 0.06, 26], 'hangarFloor', { collider: false, castShadow: false });
    kit.box([110, 0.03, -72], [14, 0.06, 18], 'asphalt', { collider: false, castShadow: false });
    decals.line('white', -200, -95, 300, -95, 0.04, 0.9, [30, 20]);
    decals.line('white', -200, -109, 300, -109, 0.04, 0.3);
    decals.line('white', -200, -81, 300, -81, 0.04, 0.3);
    for (let i = 0; i < 8; i++) decals.line('white', -190 + i * 1.6, -106, -190 + i * 1.6, -84, 0.04, 0.9);
    decals.line('yellow', 110, -35, 110, -81, 0.06, 0.2);
    // start pads
    for (const x of [-6, -2, 2, 6]) kit.box([x, 0.02, 40], [1.4, 0.04, 1.4], 'concreteDark', { collider: false, castShadow: false });

    this.hangar(ctx);
    this.diveTower(ctx);
    this.waterTank(ctx);
    this.controlTower(ctx);
    this.gantry(ctx);
    this.pits(ctx, r);
    this.flags(ctx, r);
    addFence(ctx, [[-8, 22], [-8, 62]], 1.6);
    decals.finalize();

    // trees and grass
    const q = ctx.quality.vegetation;
    const trees = new TreeSystem({ barkMaterial: ctx.mats.bark, registerMaterial: ctx.register, renderer: ctx.renderer, quality: q });
    for (let i = 0; i < 3; i++) trees.addVariant(buildBroadleaf(101 + i * 3, 10 + i * 2));
    for (let i = 0; i < 2; i++) trees.addVariant(buildConifer(131 + i * 9, 14 + i * 3));
    const list = [];
    const n = Math.round(420 * (0.4 + q * 0.6));
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2, d = 230 + Math.pow(r(), 1.3) * 260;
      list.push({ x: 40 + Math.cos(a) * d, y: 0, z: Math.sin(a) * d * 0.8, rot: r() * 6.28, scale: 0.8 + r() * 0.5, variant: Math.floor(r() * 5) });
    }
    // hedgerow trees along the west boundary
    for (let i = 0; i < 26; i++) list.push({ x: -170 + r() * 8, y: 0, z: -60 + i * 8 + r() * 3, rot: r() * 6.28, scale: 0.7 + r() * 0.4, variant: Math.floor(r() * 3) });
    trees.setTrees(list, ctx.collision);
    ctx.root.add(trees.group);
    ctx.updaters.push((cam) => trees.update(cam));
    const onRunway = (x, z) => (z > -111 && z < -79) || (x > 78 && x < 142 && z > -82 && z < -8);
    const grass = new GrassField({ count: Math.round(9000 * q), radius: 38, registerMaterial: ctx.register, heightAt: () => 0, densityAt: (x, z) => (onRunway(x, z) ? 0 : 0.95) });
    ctx.root.add(grass.mesh);
    ctx.updaters.push((cam) => grass.update(cam));
    trees.update(new THREE.Vector3(0, 2, 40), true);

    return {
      spawns: [
        { name: 'Start pads', p: [0, 0.05, 40], yaw: 0 },
        { name: 'Hangar apron', p: [110, 0.1, -20], yaw: Math.PI },
        { name: 'Training field', p: [-120, 0.05, 66], yaw: 0 },
      ],
      pilot: [-4, 1.7, 46],
      zones: [{ min: [90, 0, -65], max: [130, 12, -35], indoor: 0.8, name: 'hangar' }],
      bounds: { x0: -500, x1: 500, z0: -500, z1: 500 },
      courses: { race: BROOKFIELD_CIRCUIT },
      training: { origin: [-120, 0, 60] },
    };
  },

  hangar(ctx) {
    const { kit } = ctx;
    const X0 = 90, X1 = 130, Z0 = -65, Z1 = -35, EAVE = 9, RIDGE = 12;
    // long walls (closed) with clerestory windows
    const wins = Array.from({ length: 6 }, (_, i) => ({ at: 4 + i * 6.4, width: 3, bottom: 6, top: 7.6 }));
    kit.wall([X0, Z0], [X1, Z0], 0, EAVE, 0.12, 'corrugatedWorn', wins);
    kit.wall([X0, Z1], [X1, Z1], 0, EAVE, 0.12, 'corrugatedWorn', [...wins, { at: 20, width: 1.2, bottom: 0, top: 2.2 }]);
    // gable ends with 16 m doors (fly-through)
    for (const x of [X0, X1]) {
      kit.wall([x, Z0], [x, Z1], 0, EAVE, 0.12, 'corrugatedWorn', [{ at: 15, width: 16, bottom: 0, top: 8 }]);
      for (let s = 0; s < 5; s++) {
        const y0 = EAVE + (s / 5) * (RIDGE - EAVE), y1 = EAVE + ((s + 1) / 5) * (RIDGE - EAVE);
        kit.box([x, (y0 + y1) / 2, (Z0 + Z1) / 2], [0.12, y1 - y0, (Z1 - Z0) * (1 - (s + 0.5) / 5)], 'corrugatedWorn');
      }
      // door leaves slid open
      kit.box([x - 0.4, 4, Z0 + 3.5], [0.2, 8, 7], 'corrugatedRust');
      kit.box([x - 0.4, 4, Z1 - 3.5], [0.2, 8, 7], 'corrugatedRust');
    }
    const slope = Math.atan2(RIDGE - EAVE, (Z1 - Z0) / 2);
    const half = Math.hypot((Z1 - Z0) / 2, RIDGE - EAVE);
    for (const side of [-1, 1]) {
      const z = (Z0 + Z1) / 2 + side * (Z1 - Z0) / 4;
      kit.box([(X0 + X1) / 2, (EAVE + RIDGE) / 2 + 0.15, z], [X1 - X0 + 0.6, 0.08, half + 0.1], 'corrugatedRust', { rot: [side < 0 ? -slope : slope, 0, 0] });
    }
    for (let x = X0; x <= X1; x += 5) {
      kit.ibeam([x, 0, Z0 + 0.4], [x, EAVE, Z0 + 0.4], 0.35, 0.2, 'steelGrey', { up: [0, 0, 1] });
      kit.ibeam([x, 0, Z1 - 0.4], [x, EAVE, Z1 - 0.4], 0.35, 0.2, 'steelGrey', { up: [0, 0, 1] });
      kit.ibeam([x, EAVE, Z0], [x, RIDGE, (Z0 + Z1) / 2], 0.3, 0.16, 'steelGrey');
      kit.ibeam([x, RIDGE, (Z0 + Z1) / 2], [x, EAVE, Z1], 0.3, 0.16, 'steelGrey');
    }
    // workshop clutter
    kit.box([96, 0.45, -62], [6, 0.9, 1.2], 'steelPainted');
    kit.box([124, 1.2, -62.5], [5, 2.4, 2], 'planks');
    kit.cylinder([100, 0, -40], [100, 1.2, -40], 0.5, 'paintedTank', { segments: 16 });
  },

  diveTower(ctx) {
    const { kit } = ctx;
    const cx = 172, cz = -12;
    const pts = [[-1.6, -1.2], [1.6, -1.2], [-1.6, 1.4], [1.6, 1.4]];
    for (const [dx, dz] of pts) kit.cylinder([cx + dx, 0, cz + dz], [cx + dx, 9.6, cz + dz], 0.045, 'steelGrey', { segments: 8 });
    for (const y of [2, 4.5, 7, 9.5]) {
      kit.cylinder([cx - 1.6, y, cz - 1.2], [cx + 1.6, y, cz - 1.2], 0.035, 'steelGrey', { segments: 6 });
      kit.cylinder([cx - 1.6, y, cz + 1.4], [cx + 1.6, y, cz + 1.4], 0.035, 'steelGrey', { segments: 6 });
      kit.cylinder([cx - 1.6, y, cz - 1.2], [cx - 1.6, y, cz + 1.4], 0.035, 'steelGrey', { segments: 6 });
      kit.cylinder([cx + 1.6, y, cz - 1.2], [cx + 1.6, y, cz + 1.4], 0.035, 'steelGrey', { segments: 6 });
    }
    kit.cylinder([cx - 1.6, 0.2, cz + 1.4], [cx + 1.6, 6.8, cz + 1.4], 0.03, 'steelGrey', { segments: 6 });
    kit.box([cx, 9.65, cz + 0.6], [3.4, 0.06, 1.4], 'planks');
  },

  waterTank(ctx) {
    const { kit } = ctx;
    const cx = 110, cz = 55, H = 12;
    const legs = [[-2.5, -2.5], [2.5, -2.5], [2.5, 2.5], [-2.5, 2.5]];
    for (const [dx, dz] of legs) kit.cylinder([cx + dx, 0, cz + dz], [cx + dx * 0.8, H, cz + dz * 0.8], 0.14, 'steelPainted', { segments: 10 });
    for (let i = 0; i < 4; i++) {
      const [ax, az] = legs[i], [bx, bz] = legs[(i + 1) % 4];
      kit.cylinder([cx + ax * 0.9, 6, cz + az * 0.9], [cx + bx * 0.9, 6, cz + bz * 0.9], 0.05, 'steelPainted', { segments: 6 });
      kit.cylinder([cx + ax * 0.82, 10.8, cz + az * 0.82], [cx + bx * 0.82, 10.8, cz + bz * 0.82], 0.05, 'steelPainted', { segments: 6 });
    }
    kit.cylinder([cx, H, cz], [cx, H + 4.2, cz], 3.2, 'paintedTank', { segments: 32 });
    kit.cylinder([cx, H + 4.2, cz], [cx, H + 5.2, cz], 3.2, 'paintedTank', { segments: 32, radiusTop: 0.2 });
  },

  controlTower(ctx) {
    const { kit } = ctx;
    const cx = -40, cz = -30;
    for (let f = 0; f < 3; f++) {
      const y = f * 3.2;
      const wins = f === 0 ? [{ at: 3, width: 1.2, bottom: 0, top: 2.3 }] : [{ at: 3, width: 3.4, bottom: 1, top: 2.4 }];
      kit.wall([cx - 3, cz + 3], [cx + 3, cz + 3], y, 3.2, 0.25, 'concretePanel', wins);
      kit.wall([cx - 3, cz - 3], [cx + 3, cz - 3], y, 3.2, 0.25, 'concretePanel', f ? wins : []);
      kit.wall([cx - 3, cz - 2.9], [cx - 3, cz + 2.9], y, 3.2, 0.25, 'concretePanel', f ? wins : []);
      kit.wall([cx + 3, cz - 2.9], [cx + 3, cz + 2.9], y, 3.2, 0.25, 'concretePanel', f ? wins : []);
      kit.box([cx, y + 3.2, cz], [6.4, 0.22, 6.4], 'concreteDark');
    }
    kit.cylinder([cx + 2, 9.8, cz + 2], [cx + 2, 16, cz + 2], 0.04, 'steelGrey', { segments: 6 });
  },

  gantry(ctx) {
    const { kit } = ctx;
    // timing gantry straddling the start/finish gate
    for (const x of [-4.5, 4.5]) {
      for (const dz of [-0.3, 0.3]) kit.cylinder([x, 0, 30 + dz], [x, 4.6, 30 + dz], 0.05, 'steelGrey', { segments: 8 });
    }
    kit.box([0, 4.75, 30], [9.6, 0.4, 0.7], 'steelGrey');
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(8, 0.9), new THREE.MeshStandardMaterial({
      map: makeLabelTexture([{ text: 'START  ·  FINISH', size: 64, y: 64, x: 200 }], { width: 1024, height: 128, bg: '#14171b', fg: '#f2f2ee' }),
      roughness: 0.8,
    }));
    ctx.register(banner.material, {});
    banner.position.set(0, 4.15, 29.62);
    banner.rotation.y = Math.PI;
    ctx.root.add(banner);
    const back = banner.clone();
    back.position.z = 30.38;
    back.rotation.y = 0;
    ctx.root.add(back);
  },

  pits(ctx, r) {
    const { kit } = ctx;
    for (let i = 0; i < 4; i++) {
      const x = -30 + i * 5, z = 36;
      for (const [dx, dz] of [[-1.45, -1.45], [1.45, -1.45], [-1.45, 1.45], [1.45, 1.45]]) kit.cylinder([x + dx, 0, z + dz], [x + dx, 2.4, z + dz], 0.025, 'steelGrey', { segments: 6 });
      const canopy = new THREE.Mesh(new THREE.ConeGeometry(2.2, 0.6, 4, 1), new THREE.MeshStandardMaterial({ color: [0x2b4f8f, 0xc24a1c, 0xdedcd4, 0x2b2d30][i], roughness: 0.9 }));
      ctx.register(canopy.material, {});
      canopy.rotation.y = Math.PI / 4;
      canopy.position.set(x, 2.7, z);
      canopy.castShadow = true;
      ctx.root.add(canopy);
      ctx.collision.addBox(new THREE.Vector3(x, 2.6, z), new THREE.Vector3(3, 0.5, 3), null, { material: 'foam' });
      kit.box([x, 0.38, z + 0.6], [1.8, 0.05, 0.7], 'planks');
      kit.box([x, 0.18, z + 0.6], [1.6, 0.36, 0.05], 'steelGrey', { collider: false });
    }
  },

  flags(ctx, r) {
    const spots = [[8, -20], [-8, 10], [40, -44], [72, -56], [160, -30], [180, 5], [160, 38], [128, 62], [90, 72], [50, 58], [24, 78], [-14, 62]];
    const poleGeo = new THREE.CylinderGeometry(0.02, 0.025, 3.6, 6);
    poleGeo.translate(0, 1.8, 0);
    const flagShape = new THREE.Shape();
    flagShape.moveTo(0, 3.5); flagShape.quadraticCurveTo(0.9, 3.4, 0.75, 2.2); flagShape.quadraticCurveTo(0.5, 1.2, 0, 0.9); flagShape.closePath();
    const flagGeo = new THREE.ShapeGeometry(flagShape, 8);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.5, metalness: 0.4 });
    const flagMats = [0xe0621a, 0x1f5fbf].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, side: THREE.DoubleSide }));
    for (const m of [poleMat, ...flagMats]) ctx.register(m, {});
    spots.forEach(([x, z], i) => {
      const p = new THREE.Mesh(poleGeo, poleMat); p.position.set(x, 0, z); p.castShadow = true; ctx.root.add(p);
      const f = new THREE.Mesh(flagGeo, flagMats[i % 2]); f.position.set(x, 0, z); f.rotation.y = r() * 6.28; f.castShadow = true; ctx.root.add(f);
      ctx.collision.addCapsule(new THREE.Vector3(x, 0, z), new THREE.Vector3(x, 3.5, z), 0.3, { material: 'foam', soft: true });
    });
  },
};
