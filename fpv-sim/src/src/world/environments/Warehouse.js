import * as THREE from 'three';
import { DecalBatch, groundPlane, gratingMaterial, rng } from './common.js';
import { palletGeometry, addContainer } from '../ProcProps.js';
import { instancedGeometry } from './Industrial.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeCardboardTexture } from '../../render/ProceduralTextures.js';

// Environment C — Dock 7: a derelict 84 x 42 m warehouse with pallet racking, lattice roof trusses,
// broken skylights, a mezzanine office and loading docks opening onto the yard.

const MATS = ['concreteFloor', 'concreteWall', 'concreteDark', 'concretePanel', 'corrugatedWorn', 'corrugatedRust', 'steelPainted',
  'steelGrey', 'steelPlate', 'rust', 'planks', 'asphalt', 'containerRed', 'containerGreen', 'shutter', 'paintedTank', 'grass'];

const X0 = -42, X1 = 42, Z0 = -21, Z1 = 21, EAVE = 11, RIDGE = 13.5;

export default {
  id: 'warehouse',
  name: 'Dock 7 Warehouse',
  subtitle: 'Abandoned warehouse',
  sky: { id: 'industrial_sunset_02_puresky', envIntensity: 0.55, fogDensity: 0.0016, sunScale: 1.15, hemi: 0.15 },
  materials: MATS,
  ambience: 'warehouse',

  async build(ctx) {
    const { kit } = ctx;
    const r = rng(7);
    const decals = new DecalBatch(ctx);
    groundPlane(ctx, 'grass', 3000, -0.05);
    kit.box([0, -0.05, 18], [180, 0.1, 120], 'asphalt', { collider: false, castShadow: false });
    ctx.collision.addPlane(0, { material: 'concrete' });
    kit.box([0, 0.06, 0], [X1 - X0, 0.12, Z1 - Z0], 'concreteFloor', { collider: false, castShadow: false });
    // floor markings: aisle lines and bay numbers' worn paint
    for (const z of [-17.5, -9.5, -1.5, 6.5, 14.5]) decals.line('yellow', X0 + 2, z, X1 - 12, z, 0.12, 0.1);
    for (let i = 0; i < 60; i++) decals.blot(r() < 0.5 ? 'oil' : 'dirt', X0 + 2 + r() * 80, 0.12, Z0 + 2 + r() * 38, 0.8 + r() * 2.5, 0.8 + r() * 2.5, r() * 6);
    for (let i = 0; i < 30; i++) decals.blot('oil', -60 + r() * 120, 0, 24 + r() * 50, 1 + r() * 3, 1 + r() * 3, r() * 6);

    this.shell(ctx);
    this.roof(ctx, r);
    this.racking(ctx, r);
    this.mezzanine(ctx);
    this.machinery(ctx, r);
    this.yard(ctx, r);
    await this.props(ctx, r);
    decals.finalize();

    return {
      spawns: [
        { name: 'Loading dock', p: [-20, 0.2, 16], yaw: 0 },
        { name: 'Yard', p: [0, 0.05, 40], yaw: 0 },
        { name: 'Mezzanine', p: [33, 4.45, -14], yaw: Math.PI / 2 },
        { name: 'Rack aisle', p: [-36, 0.2, -5.5], yaw: -Math.PI / 2 },
      ],
      pilot: [-6, 1.7, 27],
      zones: [{ min: [X0, 0, Z0], max: [X1, RIDGE, Z1], indoor: 1, name: 'warehouse' }],
      bounds: { x0: -300, x1: 300, z0: -300, z1: 300 },
      courses: {},
      training: { origin: [0, 0, 40] },
    };
  },

  shell(ctx) {
    const { kit } = ctx;
    const dock = (at) => ({ at, width: 4.2, bottom: 0, top: 4.6 });
    // south wall: four dock doors + big vehicle door
    const southOpen = [dock(10), dock(18), dock(26), { at: 44, width: 7, bottom: 0, top: 6 }, dock(62)];
    kit.wall([X0, Z1], [X1, Z1], 0.12, 4, 0.3, 'concreteWall', southOpen);
    kit.wall([X0, Z1], [X1, Z1], 4.12, EAVE - 4, 0.1, 'corrugatedWorn', [
      ...southOpen.map((o) => ({ ...o, bottom: 0, top: Math.max(0, o.top - 4) })),
      ...Array.from({ length: 10 }, (_, i) => ({ at: 4 + i * 8.4, width: 4, bottom: 3, top: 5 })).filter((w) => !southOpen.some((o) => Math.abs(o.at - w.at) < 4)),
    ]);
    // north wall: high window band, one personnel door
    const northWins = Array.from({ length: 10 }, (_, i) => ({ at: 4 + i * 8.4, width: 4.4, bottom: 3.2, top: 5.4 }));
    kit.wall([X0, Z0], [X1, Z0], 0.12, 4, 0.3, 'concreteWall', [{ at: 70, width: 1.2, bottom: 0, top: 2.3 }]);
    kit.wall([X0, Z0], [X1, Z0], 4.12, EAVE - 4, 0.1, 'corrugatedRust', northWins);
    // gable ends: west has a large door to the side yard
    for (const x of [X0, X1]) {
      const open = x === X0 ? [{ at: 21, width: 8, bottom: 0, top: 4 }] : [];
      kit.wall([x, Z0 + 0.15], [x, Z1 - 0.15], 0.12, 4, 0.3, 'concreteWall', open);
      kit.wall([x, Z0 + 0.15], [x, Z1 - 0.15], 4.12, EAVE - 4, 0.1, 'corrugatedWorn', x === X0 ? [{ at: 21, width: 8, bottom: 0, top: 2.5 }, { at: 8, width: 3, bottom: 3, top: 4.8 }, { at: 34, width: 3, bottom: 3, top: 4.8 }] : [{ at: 21, width: 6, bottom: 3, top: 5 }]);
      for (let s = 0; s < 5; s++) {
        const y0 = EAVE + 0.12 + (s / 5) * (RIDGE - EAVE), y1 = EAVE + 0.12 + ((s + 1) / 5) * (RIDGE - EAVE);
        kit.box([x, (y0 + y1) / 2, 0], [0.1, y1 - y0, (Z1 - Z0) * (1 - (s + 0.5) / 5)], 'corrugatedWorn');
      }
    }
    // concrete columns along the walls and a centre line
    for (let x = X0; x <= X1; x += 7) {
      for (const z of [Z0 + 0.5, Z1 - 0.5]) kit.box([x, EAVE / 2, z], [0.5, EAVE, 0.5], 'concreteDark');
      if (x > X0 && x < X1) kit.box([x, (EAVE + 0.7) / 2, 0], [0.55, EAVE + 0.7, 0.55], 'concreteDark');
    }
    // loading dock platform outside
    kit.box([-14, 0.6, Z1 + 2.2], [26, 1.2, 4.4], 'concreteDark');
    for (const x of [-32, -24, -16]) kit.box([x, 3.15 + 1.5, Z1 + 0.1], [4.2, 1.1, 0.08], 'shutter');
  },

  roof(ctx, r) {
    const { kit } = ctx;
    const slope = Math.atan2(RIDGE - EAVE, (Z1 - Z0) / 2);
    const half = Math.hypot((Z1 - Z0) / 2, RIDGE - EAVE);
    // lattice trusses every 7 m
    for (let x = X0 + 7; x < X1; x += 7) {
      kit.ibeam([x, EAVE, Z0], [x, RIDGE, 0], 0.25, 0.14, 'steelGrey');
      kit.ibeam([x, RIDGE, 0], [x, EAVE, Z1], 0.25, 0.14, 'steelGrey');
      kit.box([x, EAVE - 0.6, 0], [0.1, 0.12, Z1 - Z0], 'steelGrey');
      for (let k = 1; k < 8; k++) {
        const z = Z0 + k * (Z1 - Z0) / 8;
        const yT = EAVE + Math.tan(slope) * Math.min(z - Z0, Z1 - z);
        kit.cylinder([x, EAVE - 0.6, z], [x, yT - 0.1, z + (k % 2 ? 2.6 : -2.6)], 0.035, 'steelGrey', { segments: 5 });
      }
    }
    // roof sheets in 7 m bays; skylight strips, some broken open
    for (let i = 0; i < 12; i++) {
      const x = X0 + 3.5 + i * 7;
      for (const side of [-1, 1]) {
        const ang = side < 0 ? -slope : slope;
        // each slope: lower sheet, skylight band, upper sheet
        const segs = [[0, 0.42, 'corrugatedRust'], [0.42, 0.58, 'sky'], [0.58, 1, 'corrugatedRust']];
        for (const [a, b, m] of segs) {
          const f = (a + b) / 2;
          const z = side < 0 ? Z0 + f * (Z1 - Z0) / 2 : Z1 - f * (Z1 - Z0) / 2;
          const y = EAVE + f * (RIDGE - EAVE) + 0.18;
          if (m === 'sky') {
            if (r() < 0.45) continue; // broken out: open to the sky -> light shafts
            const pane = new THREE.Mesh(new THREE.BoxGeometry(6.9, 0.03, half * (b - a)), this._skylightMat(ctx));
            pane.position.set(x, y, z); pane.rotation.x = ang;
            ctx.root.add(pane);
            ctx.collision.addBox(new THREE.Vector3(x, y, z), new THREE.Vector3(6.9, 0.05, half * (b - a)), new THREE.Quaternion().setFromEuler(new THREE.Euler(ang, 0, 0)), { material: 'glass' });
          } else kit.box([x, y, z], [7.02, 0.07, half * (b - a) + 0.02], m, { rot: [ang, 0, 0] });
        }
      }
    }
  },

  _skylightMat(ctx) {
    if (this._sky) return this._sky;
    this._sky = new THREE.MeshStandardMaterial({ color: 0xb8c0b0, transparent: true, opacity: 0.55, roughness: 0.6, metalness: 0, depthWrite: false });
    ctx.register(this._sky, {});
    return this._sky;
  },

  racking(ctx, r) {
    const { kit } = ctx;
    const rows = [-15.5, -7.5, 0.5, 8.5];
    const bay = 2.7, depth = 1.1, levels = [0.15, 2.0, 3.9, 5.8, 7.7];
    const pallets = [];
    const loadGeoms = [];
    for (const zc of rows) {
      for (const side of [-1, 1]) {
        const z = zc + side * (depth / 2 + 0.05);
        for (let x = X0 + 4; x <= X1 - 14; x += bay) {
          const crossAisle = x > -6 && x < -1;
          if (crossAisle) continue;
          // upright frame
          for (const dz of [-depth / 2, depth / 2]) kit.box([x, 4.0, z + dz], [0.09, 8.0, 0.07], 'steelPainted', { castShadow: true });
          if (x + bay > X1 - 14 || (x + bay > -6 && x < -1)) continue;
          for (const y of levels.slice(1)) {
            for (const dz of [-depth / 2, depth / 2]) kit.box([x + bay / 2, y, z + dz], [bay, 0.12, 0.05], 'steelPainted', { castShadow: false, collider: { material: 'metal' } });
          }
          // loads: pallets with boxes / crates, gaps left so pilots can thread the racking
          for (let li = 0; li < levels.length - 1; li++) {
            const roll = r();
            if (roll < 0.35) continue;
            const y = levels[li] + (li === 0 ? 0 : 0.06);
            for (const px of [-0.65, 0.65]) {
              if (r() < 0.2) continue;
              pallets.push({ p: [x + bay / 2 + px, y, z], rotY: Math.PI / 2 });
              const h = 0.6 + r() * 0.9;
              const g = new THREE.BoxGeometry(1.0, h, 0.95).toNonIndexed();
              g.translate(x + bay / 2 + px, y + 0.144 + h / 2, z);
              // per-box tint: older, sun-faded or damp cartons
              const tint = 0.78 + r() * 0.3, warm = r() * 0.08;
              const col = new Float32Array(g.attributes.position.count * 3);
              for (let k = 0; k < col.length; k += 3) { col[k] = tint + warm; col[k + 1] = tint; col[k + 2] = tint - warm; }
              g.setAttribute('color', new THREE.BufferAttribute(col, 3));
              loadGeoms.push(g);
              ctx.collision.addBox(new THREE.Vector3(x + bay / 2 + px, y + (0.144 + h) / 2, z), new THREE.Vector3(1.05, 0.144 + h, 1.0), null, { material: 'wood' });
            }
          }
        }
      }
    }
    instancedGeometry(ctx, palletGeometry(), ctx.mats.planks, pallets);
    // cardboard-like wrapped loads (painted planks texture tinted)
    const cardboard = new THREE.MeshStandardMaterial({ map: makeCardboardTexture(512, 21), vertexColors: true, roughness: 0.9, metalness: 0 });
    cardboard.name = 'cardboard';
    ctx.register(cardboard, { weather: true });
    const mesh = new THREE.Mesh(mergeGeometries(loadGeoms), cardboard);
    mesh.castShadow = mesh.receiveShadow = true;
    ctx.root.add(mesh);
  },

  mezzanine(ctx) {
    const { kit } = ctx;
    const mx0 = 28, mx1 = 41.7, mz0 = -20.7, mz1 = -6, h = 4.2;
    kit.box([(mx0 + mx1) / 2, h + 0.1, (mz0 + mz1) / 2], [mx1 - mx0, 0.25, mz1 - mz0], 'concreteDark');
    for (const [x, z] of [[mx0 + 0.3, mz1 - 0.3], [mx0 + 7, mz1 - 0.3], [mx0 + 0.3, mz0 + 4]]) kit.box([x, h / 2, z], [0.35, h, 0.35], 'steelGrey');
    // office box with windows
    kit.wall([mx0 + 1, mz1 - 1.2], [mx1 - 0.5, mz1 - 1.2], h + 0.22, 2.8, 0.15, 'concretePanel', [{ at: 3, width: 2.4, bottom: 0.9, top: 2.2 }, { at: 8, width: 1, bottom: 0, top: 2.1 }]);
    kit.wall([mx0 + 1, mz0 + 0.5], [mx0 + 1, mz1 - 1.2], h + 0.22, 2.8, 0.15, 'concretePanel', [{ at: 6, width: 3, bottom: 0.9, top: 2.2 }]);
    kit.box([(mx0 + mx1) / 2 + 0.5, h + 3.1, (mz0 + mz1) / 2 - 0.6], [mx1 - mx0 - 1, 0.15, mz1 - mz0 - 1.2], 'steelPlate');
    // railing + stair
    kit.cylinder([mx0, h + 1.2, mz1], [mx1, h + 1.2, mz1], 0.025, 'steelPainted', { segments: 6 });
    for (let s = 0; s < 13; s++) kit.box([mx0 - 1, 0.15 + s * 0.31 + 0.15, mz1 - 0.6 - s * 0.27], [1.0, 0.06, 0.3], 'steelPlate');
  },

  machinery(ctx, r) {
    const { kit } = ctx;
    // broken conveyor line and a press, a forklift skeleton
    kit.box([14, 0.9, 16], [26, 0.15, 1.1], 'steelGrey');
    for (let x = 2; x <= 26; x += 3) for (const dz of [-0.45, 0.45]) kit.box([x, 0.45, 16 + dz], [0.08, 0.9, 0.08], 'steelGrey', { collider: false });
    kit.box([30, 1.5, 12], [3.5, 3, 2.5], 'paintedTank');
    kit.box([30, 3.6, 12], [2.2, 1.2, 1.8], 'steelPainted');
    // forklift: chassis, mast, overhead guard
    const fx = 22, fz = 4;
    kit.box([fx, 0.7, fz], [1.2, 1.0, 2.4], 'steelPainted');
    for (const dx of [-0.45, 0.45]) kit.box([fx + dx, 1.7, fz - 1.35], [0.1, 3.4, 0.12], 'steelGrey');
    kit.box([fx, 2.2, fz + 0.2], [1.15, 0.08, 1.6], 'steelGrey');
    for (const [dx, dz] of [[-0.55, -0.6], [0.55, -0.6], [-0.55, 0.9], [0.55, 0.9]]) kit.cylinder([fx + dx, 1.2, fz + dz], [fx + dx, 2.2, fz + dz], 0.035, 'steelGrey', { segments: 6, collider: false });
    // collapsed racking section (tilted frames on the floor)
    kit.box([-36, 1.2, 15], [0.09, 8, 0.07], 'steelPainted', { rot: [0, 0, 1.25] });
    kit.box([-34, 0.6, 14], [2.7, 0.12, 0.05], 'steelPainted', { rot: [0.3, 0.2, 0.1] });
    // a few drums
    for (let i = 0; i < 6; i++) kit.cylinder([10 + r() * 6, 0.12, -19 + r() * 2], [10 + r() * 6, 1.0, -19 + r() * 2], 0.29, 'rust', { segments: 14 });
  },

  yard(ctx, r) {
    const { kit } = ctx;
    addContainer(kit, 20, 0, 34, 0, 'containerRed');
    addContainer(kit, 20, 2.59, 34, 0.02, 'containerGreen');
    addContainer(kit, -30, 0, 40, Math.PI / 2, 'containerGreen', { open: true });
    addContainer(kit, 40, 0, 46, 0.4, 'containerRed');
    kit.box([-55, 1.5, 30], [13.6, 3, 2.5], 'corrugatedWorn');
  },

  async props(ctx, r) {
    const P = ctx.props;
    const add = async (id, node, list, opts = {}) => { if (list.length) ctx.root.add(await P.instance(id, node, list, { collision: ctx.collision, ...opts })); };
    const lamps = [];
    for (let x = X0 + 10.5; x < X1; x += 14) for (const z of [-11, 4]) lamps.push({ p: [x, EAVE - 2.0, z], rotY: 0 });
    await add('hanging_industrial_lamp', null, lamps, { collider: 'cylinder', surface: 'metal', castShadow: false });
    await add('steel_frame_shelves_01', null, [{ p: [40.5, 0.12, 0], rotY: -Math.PI / 2, scale: 1 }, { p: [40.5, 0.12, 3.5], rotY: -Math.PI / 2, scale: 1 }], { surface: 'metal' });
    await add('Barrel_01', null, [{ p: [-38, 0.12, 18], rotY: 1 }, { p: [-37.2, 0.12, 18.6], rotY: 2 }, { p: [33, 0.12, 18], rotY: 0.4 }], { collider: 'cylinder', surface: 'metal' });
    await add('wooden_crate_01', null, [{ p: [12, 0.12, -14], rotY: 0.3 }, { p: [12.9, 0.12, -13.4], rotY: 1.2 }, { p: [-8, 0.12, 12], rotY: 2.4 }], { surface: 'wood' });
    await add('portable_generator', null, [{ p: [26, 0.12, -2], rotY: 0.7 }], { surface: 'metal' });
    await add('overhead_crane', 'overhead_crane', [{ p: [-20, EAVE - 3.6, 0], rotY: Math.PI / 2, scale: [1, 1, 1] }], { surface: 'metal', colliderScale: 0.9 });
    await add('old_tyre', null, [{ p: [-50, 0, 36], rot: [0, 0, 0] }, { p: [-50.3, 0.17, 36.2], rot: [0, 1, 0] }], { collider: 'sphere', surface: 'rubber' });
  },
};

