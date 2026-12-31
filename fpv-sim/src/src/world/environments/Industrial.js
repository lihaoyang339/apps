import * as THREE from 'three';
import { DecalBatch, groundPlane, addFence, addLightPoles, addUtilityLine, gratingMaterial, glassMaterial, rng } from './common.js';
import { palletGeometry, jerseyGeometry, rubbleGeometry, addContainer } from '../ProcProps.js';
import { buildBroadleaf, buildConifer, TreeSystem, GrassField, weedCards } from '../Vegetation.js';

// Environment A — abandoned industrial complex ("Kestrel Works").
// Units: metres. x east, z south, y up. The yard is roughly 240 x 220 m.

const MATS = ['concreteWall', 'concretePanel', 'concreteDark', 'concreteFloor', 'concreteSlab', 'asphalt',
  'corrugatedWorn', 'corrugatedRust', 'rust', 'paintedTank', 'steelPainted', 'steelGrey', 'shutter',
  'steelPlate', 'containerGreen', 'containerRed', 'brick', 'gravel', 'rubble', 'grass', 'planks', 'bark'];

const YARD = { x0: -120, x1: 120, z0: -110, z1: 110 };

export default {
  id: 'industrial',
  name: 'Kestrel Works',
  subtitle: 'Abandoned industrial complex',
  description: 'Factory hall with a holed roof, a gutted office block, a five-storey concrete skeleton, tank farm, pipe racks and a 48 m chimney.',
  sky: { id: 'rustig_koppie_puresky', envIntensity: 0.9, fogDensity: 0.0014, sunScale: 1.0 },
  materials: MATS,
  ambience: 'industrial',

  async build(ctx) {
    const { kit } = ctx;
    const decals = new DecalBatch(ctx);
    const r = rng(2024);
    const zones = [];

    // ---------------- ground ----------------
    groundPlane(ctx, 'grass', 3200, -0.06);
    kit.box([0, -0.05, 0], [YARD.x1 - YARD.x0, 0.1, YARD.z1 - YARD.z0], 'asphalt', { collider: false, castShadow: false });
    ctx.collision.addPlane(0, { material: 'asphalt' });
    // concrete pads / slabs under buildings
    const pad = (x0, z0, x1, z1, top = 0.15, mat = 'concreteFloor') => kit.box([(x0 + x1) / 2, top / 2 - 0.02, (z0 + z1) / 2], [x1 - x0, top + 0.04, z1 - z0], mat, { castShadow: false });
    pad(-103, -78, -37, -42);             // hall 1
    pad(-23, -83, 11, -61);               // office
    pad(36, -44, 80, -6, 0.25, 'concreteSlab'); // bando ground slab
    pad(-33, 17, -7, 43);                 // boiler house
    kit.box([80, 0.02, 51], [44, 0.04, 46], 'gravel', { collider: false, castShadow: false });
    kit.box([-86, 0.02, -16], [56, 0.04, 36], 'concreteSlab', { collider: false, castShadow: false });

    // road markings
    decals.line('yellow', 6, -100, 6, 108, 0, 0.12, [3, 6]);
    decals.line('white', 0, -100, 0, 108, 0, 0.15);
    decals.line('white', 12, -100, 12, 108, 0, 0.15);
    decals.line('white', -36, 0, 0, 0, 0, 0.15);
    decals.line('white', 12, 0, 118, 0, 0, 0.15);
    for (let i = 0; i < 9; i++) decals.line('white', -20 + i * 3, -58, -20 + i * 3, -52, 0, 0.12);
    decals.line('white', -20, -52, 4, -52, 0, 0.12);
    for (let i = 0; i < 70; i++) {
      const x = YARD.x0 + 10 + r() * (YARD.x1 - YARD.x0 - 20), z = YARD.z0 + 10 + r() * (YARD.z1 - YARD.z0 - 20);
      decals.blot(r() < 0.6 ? 'oil' : 'dirt', x, 0, z, 1 + r() * 3, 1 + r() * 3, r() * 6);
    }

    // ---------------- buildings ----------------
    this.hall(ctx, decals, zones);
    this.office(ctx, zones);
    this.bando(ctx, r);
    this.boilerHouse(ctx, zones);
    this.tankFarm(ctx);
    this.pipeRack(ctx);
    this.containers(ctx);
    this.waterTower(ctx);

    // perimeter, poles, cables
    addFence(ctx, [[-4, YARD.z1], [YARD.x0, YARD.z1], [YARD.x0, YARD.z0], [YARD.x1, YARD.z0], [YARD.x1, YARD.z1], [16, YARD.z1]]);
    addLightPoles(ctx, [[-2, -80, 0], [-2, -45, 0], [-2, -12, 0], [-2, 22, 0], [-2, 56, 0], [-2, 88, 0], [40, 2, Math.PI / 2], [-50, 2, Math.PI / 2]]);
    const poles = [];
    for (let z = -96; z <= 100; z += 28) poles.push([112, z]);
    addUtilityLine(ctx, poles);

    // ---------------- props ----------------
    await this.scatter(ctx, r);
    decals.finalize();

    // ---------------- vegetation ----------------
    await this.vegetation(ctx, r);

    const spawns = [
      { name: 'Yard — south gate', p: [6, 0.05, 82], yaw: 0 },
      { name: 'Skeleton roof', p: [43, 17.3, -37], yaw: -Math.PI / 2 },
      { name: 'Factory hall', p: [-62, 0.2, -58], yaw: Math.PI / 2 },
      { name: 'Office roof', p: [-6, 14.7, -70], yaw: Math.PI },
      { name: 'Tank farm', p: [80, 0.1, 51], yaw: 0 },
    ];
    return {
      spawns,
      pilot: [10, 1.7, 90],
      zones,
      bounds: { x0: -400, x1: 400, z0: -400, z1: 400 },
      courses: { timeTrial: INDUSTRIAL_LINE },
      training: { origin: [6, 0, 70] },
    };
  },

  // ---------------- Factory hall (60 x 30 m, steel portal frame, holed roof) ----------------
  hall(ctx, decals, zones) {
    const { kit } = ctx;
    const X0 = -100, X1 = -40, Z0 = -75, Z1 = -45, EAVE = 12, RIDGE = 15;
    const base = 0.15;
    const door = (at, width, top) => ({ at, width, bottom: 0, top });
    // long walls: concrete plinth + corrugated cladding with missing panels
    kit.wall([X0, Z1], [X1, Z1], base, 3, 0.3, 'concretePanel', [door(15, 4.6, 3), door(38, 4.6, 3), door(52, 1.2, 2.2)]);
    kit.wall([X0, Z1], [X1, Z1], base + 3, EAVE - 3, 0.1, 'corrugatedWorn', [door(15, 4.6, 1.9), door(38, 4.6, 1.9), { at: 27, width: 3, bottom: 3.5, top: 6.2 }, { at: 47.5, width: 3, bottom: 2.4, top: 5.6 }, { at: 6, width: 2.6, bottom: 4.5, top: 7.4 }]);
    kit.wall([X0, Z0], [X1, Z0], base, 3, 0.3, 'concretePanel', [door(30, 1.2, 2.2)]);
    const winN = [];
    for (let i = 0; i < 9; i++) winN.push({ at: 6 + i * 6, width: 3.6, bottom: 4.0, top: 5.8 });
    winN.push({ at: 21, width: 3, bottom: 0.5, top: 3.8 });
    kit.wall([X0, Z0], [X1, Z0], base + 3, EAVE - 3, 0.1, 'corrugatedRust', winN);
    // gable ends with big doors
    for (const x of [X0, X1]) {
      kit.wall([x, Z0], [x, Z1], base, 3, 0.3, 'concretePanel', [door(15, 6.4, 3)]);
      kit.wall([x, Z0], [x, Z1], base + 3, EAVE - 3, 0.1, 'corrugatedWorn', [door(15, 6.4, 3.6)]);
      // gable triangle as stepped cladding strips
      const steps = 6;
      for (let s = 0; s < steps; s++) {
        const y0 = EAVE + base + (s / steps) * (RIDGE - EAVE), y1 = EAVE + base + ((s + 1) / steps) * (RIDGE - EAVE);
        const halfW = (Z1 - Z0) / 2 * (1 - (s + 0.5) / steps);
        kit.box([x, (y0 + y1) / 2, (Z0 + Z1) / 2], [0.1, y1 - y0, halfW * 2], 'corrugatedWorn');
      }
    }
    // steel columns and crane rails
    for (let i = 0; i <= 10; i++) {
      const x = X0 + i * 6;
      for (const z of [Z0 + 0.45, Z1 - 0.45]) kit.ibeam([x, base, z], [x, EAVE + base, z], 0.4, 0.3, 'steelGrey', { up: [0, 0, 1] });
    }
    for (const z of [Z0 + 0.9, Z1 - 0.9]) kit.ibeam([X0, 9.3, z], [X1, 9.3, z], 0.5, 0.3, 'steelGrey');
    // roof trusses
    const slope = Math.atan2(RIDGE - EAVE, (Z1 - Z0) / 2);
    for (let i = 1; i < 10; i++) {
      const x = X0 + i * 6;
      const top0 = [x, EAVE + base, Z0], ridge = [x, RIDGE + base, (Z0 + Z1) / 2], top1 = [x, EAVE + base, Z1];
      kit.ibeam(top0, ridge, 0.3, 0.18, 'steelGrey');
      kit.ibeam(ridge, top1, 0.3, 0.18, 'steelGrey');
      kit.box([x, EAVE + base - 1.0, (Z0 + Z1) / 2], [0.12, 0.14, Z1 - Z0], 'steelGrey');
      for (let k = 1; k < 6; k++) {
        const z = Z0 + k * 5;
        const yTop = EAVE + base + Math.tan(slope) * Math.min(z - Z0, Z1 - z);
        kit.cylinder([x, EAVE + base - 1.0, z], [x, yTop - 0.15, z], 0.045, 'steelGrey', { segments: 6 });
        kit.cylinder([x, EAVE + base - 1.0, z], [x, EAVE + base + Math.tan(slope) * Math.min(z + 2.5 - Z0, Z1 - z - 2.5) - 0.15, z + 2.5], 0.035, 'steelGrey', { segments: 6 });
      }
    }
    // purlins
    for (let k = 0; k <= 6; k++) {
      for (const side of [0, 1]) {
        const t = k / 6;
        const z = side ? Z1 - t * (Z1 - Z0) / 2 : Z0 + t * (Z1 - Z0) / 2;
        const y = EAVE + base + t * (RIDGE - EAVE) + 0.12;
        kit.box([(X0 + X1) / 2, y, z], [X1 - X0, 0.18, 0.08], 'steelGrey', { collider: false });
      }
    }
    // roof sheets per bay, two halves per slope; some missing -> holes to fly out
    const missing = new Set(['2n1', '5s0', '7n0', '8s1']);
    const halfLen = Math.hypot((Z1 - Z0) / 2, RIDGE - EAVE) / 2;
    for (let i = 0; i < 10; i++) {
      const x = X0 + 3 + i * 6;
      for (const side of ['n', 's']) for (const half of [0, 1]) {
        if (missing.has(`${i}${side}${half}`)) continue;
        const f = (half + 0.5) / 2;
        const z = side === 'n' ? Z0 + f * (Z1 - Z0) / 2 : Z1 - f * (Z1 - Z0) / 2;
        const y = EAVE + base + f * (RIDGE - EAVE) + 0.26;
        kit.box([x, y, z], [6.02, 0.07, halfLen * 2 + 0.02], 'corrugatedRust', { rot: [side === 'n' ? -slope : slope, 0, 0] });
      }
    }
    kit.box([(X0 + X1) / 2, RIDGE + base + 0.32, (Z0 + Z1) / 2], [X1 - X0, 0.12, 0.6], 'steelGrey');
    // gantry crane
    const cx = -70;
    kit.box([cx, 10.1, (Z0 + Z1) / 2], [0.8, 1.1, Z1 - Z0 - 2], 'steelPainted');
    for (const z of [Z0 + 1.2, Z1 - 1.2]) kit.box([cx, 9.8, z], [3.6, 0.7, 0.8], 'steelPainted');
    kit.box([cx, 9.2, -63], [1.6, 0.9, 2.2], 'steelPainted');
    kit.cylinder([cx, 8.8, -63], [cx, 5.2, -63], 0.04, 'steelGrey', { segments: 6 });
    kit.box([cx, 4.9, -63], [0.5, 0.7, 0.35], 'steelPainted');
    // mezzanine with grating deck
    const grate = gratingMaterial(ctx);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(12, 0.05, 14), grate);
    deck.position.set(-94, 4.6, -67.5);
    deck.receiveShadow = deck.castShadow = true;
    ctx.root.add(deck);
    ctx.collision.addBox(new THREE.Vector3(-94, 4.6, -67.5), new THREE.Vector3(12, 0.1, 14), null, { material: 'metal' });
    for (const [x, z] of [[-99.4, -74.4], [-88.4, -74.4], [-99.4, -60.6], [-88.4, -60.6]]) kit.ibeam([x, base, z], [x, 4.55, z], 0.25, 0.25, 'steelGrey');
    kit.box([-94, 4.45, -60.6], [12, 0.25, 0.2], 'steelGrey');
    kit.box([-88.1, 4.45, -67.5], [0.2, 0.25, 14], 'steelGrey');
    for (const [a, b] of [[[-100, 5.7, -60.5], [-88, 5.7, -60.5]], [[-88, 5.7, -74.5], [-88, 5.7, -60.5]]]) kit.cylinder(a, b, 0.025, 'steelPainted', { segments: 6 });
    for (let s = 0; s < 14; s++) kit.box([-86.6, 0.15 + s * 0.32 + 0.16, -62 - s * 0.29], [1.1, 0.06, 0.3], 'steelPlate');
    // machinery
    kit.box([-58, 0.65, -66], [4.5, 1.0, 3.2], 'steelGrey');
    for (const x of [-59.6, -56.4]) kit.box([x, 3.4, -66], [0.9, 4.6, 1.2], 'steelPainted');
    kit.box([-58, 6.0, -66], [4.4, 1.0, 1.6], 'steelPainted');
    kit.box([-50, 0.75, -60], [1.4, 1.2, 22], 'steelGrey');
    kit.box([-78, 1.3, -52], [6, 2.4, 2.6], 'paintedTank');
    kit.cylinder([-82, 0.15, -69], [-82, 5.5, -69], 1.4, 'paintedTank', { segments: 20 });
    kit.cylinder([-82, 5.5, -69], [-82, 6.6, -69], 1.4, 'steelGrey', { segments: 20, radiusTop: 0.3 });
    // loading dock outside the south wall, with half-open shutters
    kit.box([-73.5, 0.6, -43], [33, 1.2, 4], 'concreteDark');
    for (const x of [-85, -62]) {
      kit.box([x, 3.15 + 0.15 + 1.1, -45.12], [4.6, 2.2, 0.08], 'shutter');
      ctx.addPropRequest?.({ id: 'utility_box_02', p: [x + 3.2, 1.2, -44.8], rotY: 0 });
    }
    zones.push({ min: [X0, 0, Z0], max: [X1, RIDGE, Z1], indoor: 1, name: 'hall' });
    decals.line('yellow', -98, -52, -42, -52, base, 0.1);
    decals.line('yellow', -98, -68, -42, -68, base, 0.1);
  },

  // ---------------- Office block (4 floors, gutted) ----------------
  office(ctx, zones) {
    const { kit } = ctx;
    const X0 = -20, X1 = 8, Z0 = -80, Z1 = -64, FH = 3.6, N = 4;
    const glass = glassMaterial(ctx);
    const glassGeos = [];
    for (let f = 0; f < N; f++) {
      const y = 0.15 + f * FH;
      const winsLong = [];
      for (let i = 0; i < 8; i++) winsLong.push({ at: 1.75 + i * 3.5, width: 1.7, bottom: 0.95, top: 2.65 });
      const winsShort = [];
      for (let i = 0; i < 4; i++) winsShort.push({ at: 2 + i * 4, width: 1.7, bottom: 0.95, top: 2.65 });
      const south = f === 0 ? [...winsLong.filter((w, i) => i !== 3 && i !== 4), { at: 14, width: 2.6, bottom: 0, top: 2.9 }] : winsLong;
      const east = f === 0 ? [{ at: 8, width: 4, bottom: 0, top: 3.0 }] : winsShort;
      kit.wall([X0, Z1], [X1, Z1], y, FH, 0.3, 'concretePanel', south);
      kit.wall([X0, Z0], [X1, Z0], y, FH, 0.3, 'concretePanel', winsLong);
      kit.wall([X0, Z0 + 0.15], [X0, Z1 - 0.15], y, FH, 0.3, 'concretePanel', winsShort);
      kit.wall([X1, Z0 + 0.15], [X1, Z1 - 0.15], y, FH, 0.3, 'concretePanel', east);
      // a few intact panes and steel frames
      if (f > 0) for (let i = 0; i < 8; i += 3) {
        const x = X0 + 1.75 + i * 3.5;
        kit.box([x, y + 1.8, Z1 + 0.02], [0.06, 1.7, 0.08], 'steelGrey');
        if ((i + f) % 2 === 0) {
          const g = new THREE.PlaneGeometry(0.8, 1.6);
          g.translate(x - 0.43, y + 1.8, Z1 - 0.05);
          glassGeos.push(g);
        }
      }
    }
    // floor slabs (with stair hole and a collapse)
    for (let f = 1; f <= N; f++) {
      const y = 0.15 + f * FH;
      const holes = f < N ? [[-19.7, -79.7, -15, -74], f === 2 ? [-4, -75, 1, -70] : null] : [];
      slabWithHoles(kit, X0 + 0.15, Z0 + 0.15, X1 - 0.15, Z1 - 0.15, y, 0.25, holes.filter(Boolean), 'concreteSlab');
    }
    // interior columns
    for (const x of [-13, -6, 1]) for (const z of [-75.5, -68.5]) kit.box([x, 0.15 + (N * FH) / 2, z], [0.4, N * FH, 0.4], 'concreteWall');
    // roof parapet + rooftop kit
    const top = 0.15 + N * FH;
    kit.wall([X0, Z1], [X1, Z1], top, 1.0, 0.25, 'concretePanel');
    kit.wall([X0, Z0], [X1, Z0], top, 1.0, 0.25, 'concretePanel');
    kit.wall([X0, Z0], [X0, Z1], top, 1.0, 0.25, 'concretePanel');
    kit.wall([X1, Z0], [X1, Z1], top, 1.0, 0.25, 'concretePanel');
    kit.cylinder([3, top, -76], [3, top + 2.5, -76], 0.06, 'steelGrey');
    for (const [x, z] of [[1.5, -77.5], [4.5, -77.5], [1.5, -74.5], [4.5, -74.5]]) kit.cylinder([x, top, z], [x, top + 2.4, z], 0.07, 'steelGrey', { segments: 6 });
    kit.cylinder([3, top + 2.4, -76], [3, top + 4.6, -76], 1.6, 'paintedTank', { segments: 20 });
    kit.cylinder([-10, top, -78], [-10, top + 9, -78], 0.05, 'steelGrey', { segments: 6 });
    if (glassGeos.length) {
      const m = new THREE.Mesh(mergeGeoms(glassGeos), glass);
      ctx.root.add(m);
    }
    ctx.addPropRequest?.({ id: 'exterior_aircon_unit', node: 'exterior_aircon_unit_rusted', list: [
      { p: [-15, top, -72], rotY: 0 }, { p: [-13.6, top, -72], rotY: 0 }, { p: [-8, top, -66], rotY: Math.PI },
      { p: [-18, 5.5, -63.6], rotY: 0 }, { p: [-11, 9.1, -63.6], rotY: 0 },
    ] });
    ctx.addPropRequest?.({ id: 'modular_fire_escape', list: [{ p: [8.9, 3.3, -71.5], rotY: -Math.PI / 2 }], collider: 'box', colliderScale: 0.8 });
    zones.push({ min: [X0, 0, Z0], max: [X1, top, Z1], indoor: 1, name: 'office' });
  },

  // ---------------- Five-storey concrete skeleton (the "bando") ----------------
  bando(ctx, r) {
    const { kit } = ctx;
    const X0 = 40, Z0 = -40, NX = 6, NZ = 5, BAY = 6, FH = 3.4, LEVELS = 5;
    const slabT = 0.25;
    const slabTop = (k) => 0.25 + k * FH;
    for (let k = 0; k < LEVELS; k++) {
      // columns
      for (let i = 0; i <= NX; i++) for (let j = 0; j <= NZ; j++) {
        if (k === LEVELS - 1 && r() < 0.3) continue;
        const x = X0 + i * BAY, z = Z0 + j * BAY;
        const h = FH - slabT - (k === LEVELS - 1 ? 0 : 0);
        kit.box([x, slabTop(k) + h / 2, z], [0.45, h, 0.45], 'concreteDark');
      }
      // beams + slab panels for level k+1
      const lvl = k + 1;
      const yTop = slabTop(lvl);
      const roof = lvl === LEVELS;
      for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) {
        const x = X0 + (i + 0.5) * BAY, z = Z0 + (j + 0.5) * BAY;
        const atrium = i >= 2 && i <= 3 && j === 2 && lvl >= 2;
        const missingP = roof ? 0.5 : 0.18;
        if (atrium || (r() < missingP && !(i === 0 && j === 0))) continue;
        kit.box([x, yTop - slabT / 2, z], [BAY - 0.02, slabT, BAY - 0.02], 'concreteSlab');
      }
      for (let i = 0; i <= NX; i++) kit.box([X0 + i * BAY, yTop - slabT - 0.25, Z0 + NZ * BAY / 2], [0.35, 0.5, NZ * BAY], 'concreteDark');
      for (let j = 0; j <= NZ; j++) {
        if (roof && j % 2 === 1) continue;
        kit.box([X0 + NX * BAY / 2, yTop - slabT - 0.25, Z0 + j * BAY], [NX * BAY, 0.5, 0.35], 'concreteDark');
      }
    }
    // exposed rebar on the roof column stubs
    const rebarGeos = [];
    for (let i = 0; i <= NX; i++) for (let j = 0; j <= NZ; j++) {
      if (r() < 0.55) continue;
      const x = X0 + i * BAY, z = Z0 + j * BAY;
      for (const [dx, dz] of [[-0.15, -0.15], [0.15, -0.15], [-0.15, 0.15], [0.15, 0.15]]) {
        const h = 0.6 + r() * 0.9;
        const g = new THREE.CylinderGeometry(0.014, 0.014, h, 5);
        g.rotateZ((r() - 0.5) * 0.5);
        g.translate(x + dx, slabTop(LEVELS) + h / 2, z + dz);
        rebarGeos.push(g);
      }
    }
    if (rebarGeos.length) kit.addGeometry(mergeGeoms(rebarGeos), 'rust', { uvMode: 'keep', castShadow: true });
    // stair core in the north-west bay
    for (let k = 0; k < LEVELS; k++) {
      const y = slabTop(k);
      kit.wall([X0, Z0], [X0 + BAY, Z0], y, FH - slabT, 0.25, 'concreteWall');
      kit.wall([X0, Z0], [X0, Z0 + BAY], y, FH - slabT, 0.25, 'concreteWall', [{ at: 3, width: 1.2, bottom: 0, top: 2.2 }]);
      kit.wall([X0 + BAY, Z0], [X0 + BAY, Z0 + BAY], y, FH - slabT, 0.25, 'concreteWall', [{ at: 3, width: 1.4, bottom: 0, top: 2.3 }]);
    }
    // brick infill, partly collapsed
    const infill = [[0, 'z', 2], [0, 'z', 3], [NX, 'z', 1], [NX, 'z', 4], [1, 'x', 0], [4, 'x', NZ]];
    for (const [a, axis, b] of infill) for (let k = 0; k < 2; k++) {
      const y = slabTop(k);
      const h = (FH - slabT - 0.5) * (0.35 + r() * 0.65);
      if (axis === 'z') kit.wall([X0 + a * BAY, Z0 + b * BAY + 0.25], [X0 + a * BAY, Z0 + (b + 1) * BAY - 0.25], y, h, 0.2, 'brick', h > 2.2 ? [{ at: 2.75, width: 1.6, bottom: 0.9, top: 2.1 }] : []);
      else kit.wall([X0 + a * BAY + 0.25, Z0 + b * BAY], [X0 + (a + 1) * BAY - 0.25, Z0 + b * BAY], y, h, 0.2, 'brick');
    }
    // rubble piles under the holes
    for (let n = 0; n < 7; n++) {
      const x = X0 + 4 + r() * (NX * BAY - 8), z = Z0 + 4 + r() * (NZ * BAY - 8);
      const g = rubbleGeometry(1.2 + r() * 1.8, 0.5 + r() * 0.8, n * 13);
      g.translate(x, 0.25, z);
      kit.addGeometry(g, 'rubble', { uvMode: 'box' });
      ctx.collision.addSphere(new THREE.Vector3(x, 0.25, z), 1.0, { material: 'rock' });
    }
    for (let n = 0; n < 6; n++) {
      const x = X0 - 6 + r() * (NX * BAY + 12), z = Z0 - 5 + (r() < 0.5 ? -r() * 4 : NZ * BAY + r() * 6);
      const g = rubbleGeometry(1.5 + r() * 2.5, 0.6 + r() * 1.2, 100 + n);
      g.translate(x, 0, z);
      kit.addGeometry(g, 'rubble', { uvMode: 'box' });
      ctx.collision.addSphere(new THREE.Vector3(x, -0.2, z), 1.3, { material: 'rock' });
    }
  },

  // ---------------- Boiler house + chimney ----------------
  boilerHouse(ctx, zones) {
    const { kit } = ctx;
    const X0 = -30, X1 = -10, Z0 = 20, Z1 = 40, H = 11, base = 0.15;
    const tall = (n, len) => Array.from({ length: n }, (_, i) => ({ at: (len / n) * (i + 0.5), width: 1.6, bottom: 3, top: 7.6 }));
    kit.wall([X0, Z1], [X1, Z1], base, H, 0.4, 'brick', [...tall(4, 20).filter((_, i) => i !== 1 && i !== 2), { at: 10, width: 4.2, bottom: 0, top: 5.2 }]);
    kit.wall([X0, Z0], [X1, Z0], base, H, 0.4, 'brick', tall(4, 20));
    kit.wall([X0, Z0 + 0.2], [X0, Z1 - 0.2], base, H, 0.4, 'brick', tall(4, 19.6));
    kit.wall([X1, Z0 + 0.2], [X1, Z1 - 0.2], base, H, 0.4, 'brick', tall(4, 19.6));
    kit.box([(X0 + X1) / 2, base + H + 0.15, (Z0 + Z1) / 2], [20.4, 0.3, 20.4], 'concreteDark');
    // roof hole for a vertical exit
    for (const [x, z] of [[-24, 25], [-16, 33]]) kit.box([x, base + H + 0.4, z], [2, 0.5, 2], 'steelGrey');
    // boilers
    for (const z of [25, 34]) {
      kit.cylinder([-27, 1.9, z], [-15, 1.9, z], 1.5, 'rust', { segments: 20 });
      kit.box([-21, 0.5, z], [10, 0.7, 2], 'concreteDark');
    }
    // flue duct to the chimney
    kit.box([-20, 8.4, 44], [2, 2, 8.2], 'rust');
    // chimney: brick plinth, tapered shaft, steel bands
    kit.box([-20, 2.1, 50.5], [6.4, 4.2, 6.4], 'brick');
    kit.cylinder([-20, 4.2, 50.5], [-20, 50, 50.5], 2.4, 'brick', { segments: 28, radiusTop: 1.5, collider: false });
    ctx.collision.addCapsule(new THREE.Vector3(-20, 4, 50.5), new THREE.Vector3(-20, 20, 50.5), 2.25, { material: 'brick' });
    ctx.collision.addCapsule(new THREE.Vector3(-20, 20, 50.5), new THREE.Vector3(-20, 35, 50.5), 1.98, { material: 'brick' });
    ctx.collision.addCapsule(new THREE.Vector3(-20, 35, 50.5), new THREE.Vector3(-20, 49.6, 50.5), 1.7, { material: 'brick' });
    for (const [y, rr] of [[20, 2.12], [35, 1.85], [48.8, 1.58]]) kit.cylinder([-20, y, 50.5], [-20, y + 0.35, 50.5], rr, 'rust', { segments: 28, collider: false });
    zones.push({ min: [X0, 0, Z0], max: [X1, H, Z1], indoor: 1, name: 'boiler' });
  },

  tankFarm(ctx) {
    const { kit } = ctx;
    kit.wall([58, 28], [102, 28], 0, 1.2, 0.3, 'concreteDark', [{ at: 22, width: 5, bottom: 0, top: 1.2 }]);
    kit.wall([58, 74], [102, 74], 0, 1.2, 0.3, 'concreteDark');
    kit.wall([58, 28], [58, 74], 0, 1.2, 0.3, 'concreteDark');
    kit.wall([102, 28], [102, 74], 0, 1.2, 0.3, 'concreteDark');
    for (const [x, z] of [[69, 40], [91, 40], [69, 62], [91, 62]]) {
      kit.cylinder([x, 0, z], [x, 11, z], 4.5, 'paintedTank', { segments: 36 });
      kit.cylinder([x, 11, z], [x, 11.9, z], 4.5, 'paintedTank', { segments: 36, radiusTop: 0.6 });
      kit.cylinder([x, 0, z], [x, 0.4, z], 4.7, 'concreteDark', { segments: 36, collider: false });
      // ladder cage
      kit.box([x + 4.62, 6, z], [0.08, 12, 0.5], 'steelGrey', { collider: false });
      kit.cylinder([x + 4.55, 12.9, z - 3], [x + 4.55, 12.9, z + 3], 0.03, 'steelGrey', { segments: 6 });
      // feed pipe up to the rack
      kit.cylinder([x - 4.7, 1, z], [x - 4.7, 5.2, z], 0.15, 'rust', { segments: 10 });
    }
  },

  pipeRack(ctx) {
    const { kit } = ctx;
    const XA = -36, XB = 96, Z = 8;
    for (let x = XA; x <= XB; x += 6) {
      for (const z of [Z - 1.5, Z + 1.5]) kit.ibeam([x, 0, z], [x, 8.2, z], 0.3, 0.3, 'steelPainted', { up: [1, 0, 0] });
      kit.ibeam([x, 5, Z - 1.6], [x, 5, Z + 1.6], 0.3, 0.2, 'steelPainted');
      kit.ibeam([x, 8.05, Z - 1.6], [x, 8.05, Z + 1.6], 0.3, 0.2, 'steelPainted');
      kit.box([x, 0.2, Z - 1.5], [0.7, 0.4, 0.7], 'concreteDark');
      kit.box([x, 0.2, Z + 1.5], [0.7, 0.4, 0.7], 'concreteDark');
    }
    for (const [y, z, rr] of [[5.45, Z - 1.0, 0.3], [5.35, Z - 0.2, 0.2], [5.3, Z + 0.4, 0.15], [5.4, Z + 1.0, 0.25], [8.55, Z - 0.7, 0.35], [8.32, Z + 0.6, 0.12]]) {
      kit.cylinder([XA - 2, y, z], [XB + 2, y, z], rr, 'rust', { segments: 14, caps: true });
    }
    // flanges every 12 m for scale cues
    for (let x = XA; x < XB; x += 12) kit.cylinder([x + 3, 5.45, Z - 1.0], [x + 3.12, 5.45, Z - 1.0], 0.38, 'rust', { segments: 14, collider: false });
  },

  containers(ctx) {
    const { kit } = ctx;
    const H = 2.59;
    const list = [
      [-104, 0, -28, 0, 'containerGreen'], [-104, H, -28, 0, 'containerRed'], [-90, 0, -28, 0, 'containerRed'],
      [-90, H, -28, 0.02, 'containerGreen'], [-104, 0, -18, 0, 'containerRed'], [-76, 0, -28, 0, 'containerGreen'],
      [-100, 0, -6, 0, 'containerGreen'], [-100, H, -6, 0, 'containerRed'], [-100, H * 2, -6, -0.03, 'containerGreen'],
      [-86, 0, -2, 0.3, 'containerRed'], [-62, 0, -26, Math.PI / 2, 'containerRed'],
    ];
    for (const [x, y, z, rot, mat] of list) addContainer(kit, x, y, z, rot, mat);
    addContainer(kit, -70, 0, -8, Math.PI / 2, 'containerGreen', { open: true });
  },

  waterTower(ctx) {
    const { kit } = ctx;
    const cx = 100, cz = -76, H = 18;
    const legs = [[-3, -3], [3, -3], [3, 3], [-3, 3]];
    for (const [dx, dz] of legs) kit.cylinder([cx + dx, 0, cz + dz], [cx + dx * 0.66, H, cz + dz * 0.66], 0.16, 'steelPainted', { segments: 10 });
    for (let lv = 0; lv < 3; lv++) {
      const y0 = 1 + lv * 6, y1 = y0 + 5.6;
      const s0 = 1 - (y0 / H) * 0.34, s1 = 1 - (y1 / H) * 0.34;
      for (let i = 0; i < 4; i++) {
        const [ax, az] = legs[i], [bx, bz] = legs[(i + 1) % 4];
        kit.cylinder([cx + ax * s0, y0, cz + az * s0], [cx + bx * s1, y1, cz + bz * s1], 0.035, 'steelPainted', { segments: 5 });
        kit.cylinder([cx + bx * s0, y0, cz + bz * s0], [cx + ax * s1, y1, cz + az * s1], 0.035, 'steelPainted', { segments: 5 });
        kit.cylinder([cx + ax * s1, y1, cz + az * s1], [cx + bx * s1, y1, cz + bz * s1], 0.06, 'steelPainted', { segments: 6 });
      }
    }
    kit.cylinder([cx, H, cz], [cx, H + 6, cz], 4, 'paintedTank', { segments: 32 });
    kit.cylinder([cx, H + 6, cz], [cx, H + 7.5, cz], 4, 'paintedTank', { segments: 32, radiusTop: 0.3 });
    kit.box([cx, H - 0.1, cz], [9, 0.2, 9], 'steelPlate');
  },

  async scatter(ctx, r) {
    const P = ctx.props;
    const add = async (id, node, list, opts = {}) => {
      if (!list.length) return;
      const g = await P.instance(id, node, list, { collision: ctx.collision, ...opts });
      ctx.root.add(g);
    };
    const around = (cx, cz, n, rad, extra = {}) => Array.from({ length: n }, () => ({ p: [cx + (r() - 0.5) * rad, extra.y || 0, cz + (r() - 0.5) * rad], rotY: r() * 6.28, ...extra.t }));
    const barrels = [...around(-48, -40, 7, 5), ...around(-30, 40, 5, 4), ...around(50, -6, 6, 6), ...around(-66, -30, 5, 4), ...around(84, 22, 6, 5)];
    await add('Barrel_01', null, barrels.slice(0, 14), { collider: 'cylinder', surface: 'metal' });
    await add('Barrel_02', null, barrels.slice(14), { collider: 'cylinder', surface: 'metal' });
    // a few barrels lying on their side
    await add('Barrel_01', null, [{ p: [-46, 0.28, -36], rot: [Math.PI / 2, 0, 0.4] }, { p: [53, 0.28, -3], rot: [Math.PI / 2, 0, 1.2] }], { collider: 'sphere', surface: 'metal' });
    await add('old_tyre', null, [...around(-58, -36, 6, 6), ...around(30, 60, 5, 8)].map((t) => ({ ...t, rot: [r() < 0.5 ? 0 : Math.PI / 2, t.rotY, 0], p: [t.p[0], r() < 0.5 ? 0 : 0.3, t.p[2]] })), { collider: 'sphere', surface: 'rubber' });
    await add('wooden_crate_01', null, [...around(-80, -34, 5, 5), ...around(-40, 66, 4, 4)], { surface: 'wood' });
    await add('portable_generator', null, [{ p: [-55, 0.15, -55], rotY: 0.6 }, { p: [62, 0.25, -31], rotY: 2.1 }], { surface: 'metal' });
    await add('utility_box_02', null, [{ p: [-42, 0.15, -44.6], rotY: 0 }, { p: [9, 0.15, -63.5], rotY: 0 }, { p: [-12, 0.15, 40.5], rotY: 0 }], { surface: 'metal' });
    for (const req of ctx.propRequests || []) await add(req.id, req.node || null, req.list || [{ p: req.p, rotY: req.rotY }], { collider: req.collider || 'box', colliderScale: req.colliderScale || 1, surface: 'metal' });
    // pallets (procedural, instanced) and jersey barriers
    const palletList = [];
    for (let s = 0; s < 9; s++) {
      const x = -60 + (r() - 0.5) * 60, z = -36 + r() * 30;
      const h = 1 + Math.floor(r() * 5);
      const rot = r() * 0.3 + (r() < 0.5 ? 0 : Math.PI / 2);
      for (let k = 0; k < h; k++) palletList.push({ p: [x, k * 0.144, z], rotY: rot + (r() - 0.5) * 0.08 });
      ctx.collision.addBox(new THREE.Vector3(x, h * 0.072, z), new THREE.Vector3(1.0, h * 0.144, 1.2), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot), { material: 'wood' });
    }
    instancedGeometry(ctx, palletGeometry(), ctx.mats.planks, palletList);
    const jersey = [];
    for (let i = 0; i < 10; i++) jersey.push({ p: [16.5, 0, -40 + i * 3.05], rotY: 0 });
    for (let i = 0; i < 6; i++) jersey.push({ p: [30 + i * 3.05, 0, 96], rotY: Math.PI / 2 });
    for (let i = 0; i < 4; i++) jersey.push({ p: [-36 + i * 3.4, 0, 2.5], rotY: Math.PI / 2 + (r() - 0.5) * 0.2 });
    instancedGeometry(ctx, jerseyGeometry(3), ctx.mats.concreteDark, jersey);
    for (const j of jersey) ctx.collision.addBox(new THREE.Vector3(j.p[0], 0.4, j.p[2]), new THREE.Vector3(0.6, 0.81, 3), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), j.rotY), { material: 'concrete' });
    // weeds along walls and fence lines
    const weeds = [];
    const lines = [[-100, -44.6, -40, -44.6], [-100, -75.4, -40, -75.4], [-120, -110, -120, 110], [120, -110, 120, 110], [-120, -109.6, 120, -109.6], [40, -9.5, 76, -9.5], [-30, 40.4, -10, 40.4], [58, 27.6, 102, 27.6]];
    for (const [x0, z0, x1, z1] of lines) {
      const n = Math.floor(Math.hypot(x1 - x0, z1 - z0) / 1.6);
      for (let i = 0; i < n; i++) {
        if (r() < 0.35) continue;
        const t = r();
        weeds.push({ p: [x0 + (x1 - x0) * t + (r() - 0.5) * 0.8, 0.02, z0 + (z1 - z0) * t + (r() - 0.5) * 0.8], rotY: r() * 6.28, scale: 0.7 + r() * 0.9 });
      }
    }
    for (let i = 0; i < 220; i++) weeds.push({ p: [YARD.x0 + r() * 240, 0.02, YARD.z0 + r() * 220], rotY: r() * 6.28, scale: 0.4 + r() * 0.6 });
    ctx.root.add(weedCards(weeds, ctx.register));
    // a handful of scanned weed clumps near the spawn for close-up detail
    await add('weed_plant_02', 'weed_plant_02_a_LOD0', [{ p: [3, 0.02, 76], rotY: 1, scale: 4 }, { p: [14, 0.02, 70], rotY: 2, scale: 3.5 }, { p: [-1.5, 0.02, 64], rotY: 4, scale: 4.5 }], { collider: 'none', castShadow: false });
  },

  async vegetation(ctx, r) {
    const q = ctx.quality.vegetation;
    const trees = new TreeSystem({ barkMaterial: ctx.mats.bark, registerMaterial: ctx.register, renderer: ctx.renderer, quality: q });
    for (let i = 0; i < 3; i++) trees.addVariant(buildBroadleaf(31 + i * 7, 9 + i * 2.5));
    for (let i = 0; i < 2; i++) trees.addVariant(buildConifer(71 + i * 5, 13 + i * 4));
    const list = [];
    const n = Math.round(260 * (0.4 + q * 0.6));
    for (let i = 0; i < n; i++) {
      // belt outside the fence, thicker to the north and west
      const side = Math.floor(r() * 4);
      let x, z;
      const d = 6 + Math.pow(r(), 1.5) * 120;
      if (side === 0) { x = -140 + r() * 280; z = YARD.z0 - d; }
      else if (side === 1) { x = YARD.x0 - d; z = -130 + r() * 260; }
      else if (side === 2) { x = YARD.x1 + d; z = -130 + r() * 260; }
      else { x = -140 + r() * 280; z = YARD.z1 + d + 10; }
      list.push({ x, y: 0, z, rot: r() * 6.28, scale: 0.75 + r() * 0.5, variant: Math.floor(r() * trees.variants.length) });
    }
    // a few self-seeded trees inside the yard
    for (const [x, z] of [[30, 30], [34, 24], [-110, 60], [-112, 70], [88, -100], [-50, 100], [110, 80]]) list.push({ x, y: 0, z, rot: r() * 6, scale: 0.6 + r() * 0.3, variant: Math.floor(r() * 3) });
    trees.setTrees(list, ctx.collision);
    ctx.root.add(trees.group);
    ctx.updaters.push((cam) => trees.update(cam));
    const inYard = (x, z) => x > YARD.x0 && x < YARD.x1 && z > YARD.z0 && z < YARD.z1;
    const grass = new GrassField({
      count: Math.round(7000 * q), radius: 36, registerMaterial: ctx.register,
      heightAt: () => -0.04, densityAt: (x, z) => (inYard(x, z) ? 0 : 0.9),
    });
    ctx.root.add(grass.mesh);
    ctx.updaters.push((cam) => grass.update(cam));
    trees.update(new THREE.Vector3(6, 2, 80), true);
  },
};

// Time trial course threading the complex (gates: centre, yaw = direction of travel).
const W = Math.PI / 2;
export const INDUSTRIAL_LINE = {
  name: 'Industrial Line',
  laps: 1,
  start: { p: [6, 0.05, 74], yaw: 0 },
  gates: [
    { p: [6, 2.2, 60], yaw: 0, label: 'Start' },
    { p: [6, 2.6, 8], yaw: 0, label: 'Pipe rack' },
    { p: [-30, 3.0, -38], yaw: W * 0.5 },
    { p: [-44, 3.4, -60], yaw: W, label: 'Hall east door' },
    { p: [-70, 4.0, -55], yaw: W, label: 'Under the crane' },
    { p: [-97, 3.3, -60], yaw: W, label: 'Hall west door' },
    { p: [-112, 3.0, -40], yaw: Math.PI },
    { p: [-70, 1.25, -15.4], yaw: Math.PI, w: 2.0, h: 2.0, pad: 0.08, label: 'Container' },
    { p: [-40, 4.0, 48], yaw: -W, label: 'Chimney' },
    { p: [-4, 10.0, 50.5], yaw: -W },
    { p: [34, 5.3, -25], yaw: -W, label: 'Skeleton L1' },
    { p: [82, 5.3, -25], yaw: -W },
    { p: [100, 6.5, -76], yaw: 0, label: 'Water tower' },
    { p: [96, 3.0, 4], yaw: Math.PI, label: 'Under the lines' },
    { p: [40, 2.4, 60], yaw: W, label: 'Finish' },
  ],
};

function slabWithHoles(kit, x0, z0, x1, z1, yTop, t, holes, mat) {
  // split the slab into a grid along hole edges and skip cells inside holes
  const xs = new Set([x0, x1]), zs = new Set([z0, z1]);
  for (const [hx0, hz0, hx1, hz1] of holes) { xs.add(hx0); xs.add(hx1); zs.add(hz0); zs.add(hz1); }
  const X = [...xs].sort((a, b) => a - b), Z = [...zs].sort((a, b) => a - b);
  for (let i = 0; i < X.length - 1; i++) for (let j = 0; j < Z.length - 1; j++) {
    const cx = (X[i] + X[i + 1]) / 2, cz = (Z[j] + Z[j + 1]) / 2;
    if (holes.some(([a, b, c, d]) => cx > a && cx < c && cz > b && cz < d)) continue;
    kit.box([cx, yTop - t / 2, cz], [X[i + 1] - X[i], t, Z[j + 1] - Z[j]], mat);
  }
}

import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
function mergeGeoms(list) { return mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g))); }

export function instancedGeometry(ctx, geometry, material, list, castShadow = true) {
  const mesh = new THREE.InstancedMesh(geometry, material, list.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  list.forEach((t, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.rotY || 0);
    m.compose(p.set(t.p[0], t.p[1], t.p[2]), q, s.setScalar(t.scale || 1));
    mesh.setMatrixAt(i, m);
  });
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  ctx.root.add(mesh);
  return mesh;
}
