import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeCarbonTextures, makePropBlurTexture, makeLabelTexture, makePCBTexture } from './ProceduralTextures.js';

// Procedural 5" freestyle quad: true-X 225 mm carbon frame, 2207 motors, 5.1" tri-blades,
// 30.5 mm stack, micro camera with adjustable uptilt, 6S pack with straps, VTX/RX antennas.
// Body frame: x right, y up, z back (nose towards -z). Units: metres.

const MM = 0.001;

function roundedRectShape(w, l, r) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -l / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + l - r); s.quadraticCurveTo(x + w, y + l, x + w - r, y + l);
  s.lineTo(x + r, y + l); s.quadraticCurveTo(x, y + l, x, y + l - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

function slotPath(cx, cy, w, l) {
  const p = new THREE.Path();
  const r = w / 2;
  p.absarc(cx, cy + l / 2 - r, r, 0, Math.PI, false);
  p.absarc(cx, cy - l / 2 + r, r, Math.PI, Math.PI * 2, false);
  p.closePath();
  return p;
}

function circlePath(cx, cy, r) {
  const p = new THREE.Path();
  p.absarc(cx, cy, r, 0, Math.PI * 2, true);
  return p;
}

// Extrude a 2D shape (x right, y forward) into a plate of given thickness lying in XZ.
function plate(shape, thickness, bevel = 0.35 * MM) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: thickness - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel,
    bevelSegments: 1, curveSegments: 16,
  });
  g.rotateX(-Math.PI / 2);
  g.translate(0, bevel, 0);
  return g;
}

function armShape(len) {
  const s = new THREE.Shape();
  const root = 16 * MM, mid = 13 * MM, padR = 15 * MM;
  s.moveTo(-root / 2, 0);
  s.lineTo(root / 2, 0);
  s.lineTo(mid / 2, len - padR * 0.9);
  s.absarc(0, len, padR, -Math.PI / 2 + 0.55, Math.PI * 1.5 - 0.55, false);
  s.lineTo(-mid / 2, len - padR * 0.9);
  s.closePath();
  // 16x16 motor screw pattern + centre clearance + lightening slot
  const h = 8 * MM;
  for (const [dx, dy] of [[h, h], [-h, h], [h, -h], [-h, -h]]) s.holes.push(circlePath(dx * 0.7071 - dy * 0.7071, len + dx * 0.7071 + dy * 0.7071, 1.6 * MM));
  s.holes.push(circlePath(0, len, 4.2 * MM));
  s.holes.push(slotPath(0, len * 0.52, 5 * MM, len * 0.42));
  return s;
}

// Twisted tri-blade propeller (one blade built, rotated 3x).
function propGeometry(radius, pitch, spin) {
  const sections = 14, ring = 10;
  const positions = [], indices = [], uvs = [];
  const hubR = 6.5 * MM;
  for (let s = 0; s <= sections; s++) {
    const t = s / sections;
    const r = hubR + (radius - hubR) * t;
    const chord = (11 + 9 * Math.sin(Math.min(1, t * 1.8) * Math.PI * 0.5) - 12 * Math.pow(t, 3)) * MM * (t > 0.92 ? Math.sqrt(Math.max(0.05, (1 - t) / 0.08)) : 1);
    const thick = (1.6 - 1.0 * t) * MM;
    const beta = Math.atan(pitch / (2 * Math.PI * r));
    const sweep = 0.08 * t * t;
    for (let k = 0; k < ring; k++) {
      const a = (k / ring) * Math.PI * 2;
      // cambered thin airfoil: x along chord, y thickness
      let cx = Math.cos(a) * chord * 0.5;
      let cy = Math.sin(a) * thick * 0.5 + (1 - (2 * cx / chord) ** 2) * thick * 0.35;
      // rotate by pitch angle about the radial axis; leading edge leads the spin direction
      const px = cx * Math.cos(beta) - cy * Math.sin(beta);
      const py = cx * Math.sin(beta) + cy * Math.cos(beta);
      positions.push(r * Math.cos(sweep) - px * Math.sin(sweep) * 0, py, (px - r * Math.sin(sweep)) * spin);
      uvs.push(t, k / ring);
    }
  }
  for (let s = 0; s < sections; s++) for (let k = 0; k < ring; k++) {
    const a = s * ring + k, b = s * ring + (k + 1) % ring, c = (s + 1) * ring + k, d = (s + 1) * ring + (k + 1) % ring;
    if (spin > 0) indices.push(a, c, b, b, c, d); else indices.push(a, b, c, b, d, c);
  }
  const blade = new THREE.BufferGeometry();
  blade.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  blade.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  blade.setIndex(indices);
  blade.computeVertexNormals();
  const parts = [];
  for (let i = 0; i < 3; i++) {
    const g = blade.clone();
    g.rotateY((i * Math.PI * 2) / 3);
    parts.push(g);
  }
  const hub = new THREE.CylinderGeometry(hubR, hubR * 1.05, 7 * MM, 20);
  hub.translate(0, 0, 0);
  parts.push(hub.toNonIndexed().index ? hub : hub);
  return mergeSimple(parts);
}

function mergeSimple(geoms) {
  const pos = [], nor = [], uv = [], idx = [];
  let offset = 0;
  for (const g0 of geoms) {
    const g = g0.index ? g0 : g0;
    const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nor.push(n.getX(i), n.getY(i), n.getZ(i));
      uv.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(g.index.getX(i) + offset);
    else for (let i = 0; i < p.count; i++) idx.push(i + offset);
    offset += p.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setIndex(idx);
  return out;
}

export class DroneModel {
  constructor(cfg, registerMaterial) {
    this.cfg = cfg;
    this.group = new THREE.Group();
    this.group.name = 'drone';
    this.register = registerMaterial || ((m) => m);
    this.props = [];
    this.blurDiscs = [];
    this.propAngles = [0, 0, 0, 0];
    this._buildMaterials();
    this._build();
  }

  _mat(name, params, opts = {}) {
    const Ctor = params.physical ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
    const p = { ...params }; delete p.physical;
    const m = new Ctor(p);
    m.name = 'drone_' + name;
    this.register(m, { maskAlpha: !p.transparent && !opts.noMask, arm: !!opts.arm });
    return m;
  }

  _buildMaterials() {
    const carbon = makeCarbonTextures(512, 16);
    const rep = 1 / 0.032;
    for (const t of [carbon.map, carbon.normalMap, carbon.armMap]) t.repeat.set(rep, rep);
    this.m = {
      carbon: this._mat('carbon', { map: carbon.map, normalMap: carbon.normalMap, roughnessMap: carbon.armMap, roughness: 1, metalness: 0, normalScale: new THREE.Vector2(0.9, 0.9) }, { arm: true }),
      alu: this._mat('alu', { color: 0x5b2a8f, metalness: 1, roughness: 0.32 }),
      aluDark: this._mat('aluDark', { color: 0x2b2d31, metalness: 1, roughness: 0.38 }),
      bell: this._mat('bell', { color: 0x30333a, metalness: 1, roughness: 0.26 }),
      bellAccent: this._mat('bellAccent', { color: 0x7a2ad0, metalness: 1, roughness: 0.3 }),
      copper: this._mat('copper', { physical: true, color: 0xb86b3a, metalness: 1, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.15 }),
      steel: this._mat('steel', { color: 0xb8bcc2, metalness: 1, roughness: 0.3 }),
      blackOxide: this._mat('blackOxide', { color: 0x1d1e20, metalness: 0.9, roughness: 0.42 }),
      pcb: this._mat('pcb', { map: makePCBTexture(256, 3), roughness: 0.45, metalness: 0.1 }),
      chip: this._mat('chip', { color: 0x111214, roughness: 0.4, metalness: 0.05 }),
      tpu: this._mat('tpu', { color: 0x161719, roughness: 0.82, metalness: 0 }),
      tpuOrange: this._mat('tpuOrange', { color: 0xd8561a, roughness: 0.78, metalness: 0 }),
      rubber: this._mat('rubber', { color: 0x0d0d0e, roughness: 0.9, metalness: 0 }),
      wireRed: this._mat('wireRed', { color: 0x9c1410, roughness: 0.55, metalness: 0 }),
      wireBlack: this._mat('wireBlack', { color: 0x0e0e10, roughness: 0.55, metalness: 0 }),
      wireMotor: this._mat('wireMotor', { color: 0x1a1a1c, roughness: 0.45, metalness: 0 }),
      xt60: this._mat('xt60', { color: 0xd7b51a, roughness: 0.5, metalness: 0 }),
      battery: this._mat('battery', {
        map: makeLabelTexture([
          { text: 'LiPo 6S1P', size: 54, y: 70 },
          { text: '22.2V  1100mAh  120C', size: 34, y: 140, weight: 400 },
          { text: 'HV   FPV   RACING', size: 26, y: 200, weight: 400 },
        ], { bg: '#202226', fg: '#e8e8e8', stripe: '#c8361d' }),
        roughness: 0.38, metalness: 0,
      }),
      strap: this._mat('strap', { color: 0x141416, roughness: 0.75, metalness: 0 }),
      buckle: this._mat('buckle', { color: 0xb02a1a, metalness: 1, roughness: 0.35 }),
      lens: this._mat('lens', { physical: true, color: 0x080a0c, roughness: 0.03, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.02, sheen: 0 }),
      camBody: this._mat('camBody', { color: 0x1c1d20, metalness: 0.85, roughness: 0.42 }),
      fins: this._mat('fins', { color: 0x3a3c40, metalness: 1, roughness: 0.48 }),
      led: this._mat('led', { color: 0x050505, emissive: new THREE.Color(1.0, 0.18, 0.6), emissiveIntensity: 6, roughness: 0.4 }),
      prop: this._mat('prop', { physical: true, color: 0x5a1f86, transparent: true, opacity: 0.86, roughness: 0.22, metalness: 0, clearcoat: 0.6, side: THREE.DoubleSide, depthWrite: true }),
      blur: new THREE.MeshBasicMaterial({ map: makePropBlurTexture(256, [0.42, 0.26, 0.6]), transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0 }),
    };
  }

  _add(geom, mat, pos, rot, parent = this.group, castShadow = true) {
    const mesh = new THREE.Mesh(geom, mat);
    if (pos) mesh.position.set(pos[0], pos[1], pos[2]);
    if (rot) mesh.rotation.set(rot[0], rot[1], rot[2]);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  _build() {
    const m = this.m;
    const a = this.cfg.motorArm;
    const armLen = Math.hypot(a, a);
    const armY = -0.016; // arm bottom surface
    // ---- arms (6 mm) ----
    const armGeo = plate(armShape(armLen), 6 * MM, 0.5 * MM);
    const motorPos = this.cfg.motors.map((mo) => new THREE.Vector3(mo.x, 0, mo.z));
    for (const mp of motorPos) {
      const ang = Math.atan2(mp.x, -mp.z);
      const arm = this._add(armGeo, m.carbon, [0, armY, 0], [0, -ang, 0]);
      arm.name = 'arm';
    }
    // ---- bottom plate (2 mm) and top plate (2 mm) ----
    const bottom = roundedRectShape(40 * MM, 104 * MM, 6 * MM);
    bottom.holes.push(roundedRectHole(0, 30 * MM, 18 * MM, 22 * MM, 4 * MM));
    this._add(plate(bottom, 2 * MM), m.carbon, [0, armY - 2 * MM, 0]);
    const topY = armY + 6 * MM + 30 * MM;
    const top = roundedRectShape(37 * MM, 116 * MM, 7 * MM);
    top.holes.push(roundedRectHole(0, 28 * MM, 16 * MM, 26 * MM, 4 * MM));
    top.holes.push(roundedRectHole(0, -30 * MM, 16 * MM, 20 * MM, 4 * MM));
    this._add(plate(top, 2 * MM), m.carbon, [0, topY, 0]);
    // press plate over the arms
    this._add(plate(roundedRectShape(34 * MM, 60 * MM, 6 * MM), 2 * MM), m.carbon, [0, armY + 6 * MM, 0]);
    // ---- standoffs (anodized M3) ----
    const standoff = new THREE.CylinderGeometry(2.6 * MM, 2.6 * MM, 30 * MM, 6);
    for (const [x, z] of [[14, -44], [-14, -44], [14, 44], [-14, 44], [14, 6], [-14, 6]]) {
      this._add(standoff, m.alu, [x * MM, armY + 6 * MM + 15 * MM, z * MM]);
    }
    // button head screws on the top plate
    const screw = new THREE.CylinderGeometry(2.7 * MM, 2.7 * MM, 1.6 * MM, 12);
    for (const [x, z] of [[14, -44], [-14, -44], [14, 44], [-14, 44], [14, 6], [-14, 6]]) {
      this._add(screw, m.blackOxide, [x * MM, topY + 2.8 * MM, z * MM], null, this.group, false);
    }
    // ---- stack: ESC (4-in-1) + FC ----
    const stackZ = 8 * MM;
    const escY = armY + 6 * MM + 5 * MM;
    this._add(new THREE.BoxGeometry(37 * MM, 1.6 * MM, 42 * MM), m.pcb, [0, escY, stackZ]);
    for (let i = 0; i < 8; i++) {
      this._add(new THREE.BoxGeometry(5 * MM, 1.2 * MM, 6 * MM), m.chip, [(i % 2 ? 11 : -11) * MM, escY + 1.3 * MM, stackZ + (i < 4 ? -14 : 14) * MM + ((i >> 1) % 2) * 6 * MM], null, this.group, false);
    }
    this._add(new THREE.BoxGeometry(36 * MM, 1.6 * MM, 36 * MM), m.pcb, [0, escY + 9 * MM, stackZ]);
    this._add(new THREE.BoxGeometry(7 * MM, 1.2 * MM, 7 * MM), m.chip, [0, escY + 10.4 * MM, stackZ], null, this.group, false);
    this._add(new THREE.BoxGeometry(4 * MM, 1 * MM, 4 * MM), m.chip, [9 * MM, escY + 10.3 * MM, stackZ + 8 * MM], null, this.group, false);
    // grommets
    const grommet = new THREE.CylinderGeometry(2.4 * MM, 2.4 * MM, 3 * MM, 10);
    for (const [x, z] of [[15.25, 15.25], [-15.25, 15.25], [15.25, -15.25], [-15.25, -15.25]]) {
      this._add(grommet, m.rubber, [x * MM, escY + 4.5 * MM, stackZ + z * MM], null, this.group, false);
    }
    // low-ESR capacitor hanging off the rear
    const cap = this._add(new THREE.CylinderGeometry(5 * MM, 5 * MM, 22 * MM, 16), m.chip, [0, escY + 1 * MM, 68 * MM], [Math.PI / 2, 0, 0]);
    cap.castShadow = false;
    // ---- digital VTX / air unit with heat sink on the rear of the top plate ----
    const vtxY = topY - 7 * MM;
    this._add(new THREE.BoxGeometry(28 * MM, 9 * MM, 30 * MM), m.fins, [0, vtxY, 34 * MM]);
    for (let i = 0; i < 6; i++) this._add(new THREE.BoxGeometry(0.9 * MM, 4 * MM, 28 * MM), m.fins, [(-11 + i * 4.4) * MM, vtxY - 6 * MM, 34 * MM], null, this.group, false);
    // ---- camera between side plates, tilts with the uptilt setting ----
    const camPivot = new THREE.Group();
    const co = this.cfg.cameraOffset;
    camPivot.position.set(co[0], co[1] + armY + 0.016, co[2]);
    this.group.add(camPivot);
    this.cameraPivot = camPivot;
    this._add(new THREE.BoxGeometry(19 * MM, 19 * MM, 18 * MM), m.camBody, [0, 0, 2 * MM], null, camPivot);
    this._add(new THREE.CylinderGeometry(7 * MM, 7.5 * MM, 9 * MM, 24), m.camBody, [0, 0, -10 * MM], [Math.PI / 2, 0, 0], camPivot);
    this._add(new THREE.CylinderGeometry(5.2 * MM, 5.2 * MM, 1 * MM, 24), m.lens, [0, 0, -14.6 * MM], [Math.PI / 2, 0, 0], camPivot, false);
    this._add(new THREE.TorusGeometry(6.6 * MM, 0.7 * MM, 8, 24), m.aluDark, [0, 0, -14.2 * MM], null, camPivot, false);
    // TPU camera side plates (fixed to frame)
    for (const sx of [-1, 1]) {
      const side = roundedRectShape(24 * MM, 34 * MM, 5 * MM);
      const g = plate(side, 2.5 * MM, 0.4 * MM);
      g.rotateZ(Math.PI / 2);
      this._add(g, m.tpuOrange, [sx * 11.5 * MM + (sx > 0 ? 0 : 2.5 * MM), armY + 0.02, co[2] + 0.004]);
    }
    // ---- battery, pad and straps ----
    const batW = 36 * MM, batH = 40 * MM, batL = 76 * MM;
    const batY = topY + 2 * MM + 2.5 * MM + batH / 2;
    this._add(new THREE.BoxGeometry(batW * 0.96, 2.5 * MM, batL * 0.9), m.rubber, [0, topY + 2 * MM + 1.25 * MM, 4 * MM]);
    const batGeo = new THREE.BoxGeometry(batW, batH, batL, 1, 1, 1);
    // label on the sides and top: remap UVs so the print reads along the pack
    const bat = this._add(batGeo, m.battery, [0, batY, 4 * MM]);
    bat.name = 'battery';
    for (const sz of [-18, 22]) {
      const strap = new THREE.Mesh(roundedBandGeometry(batW + 3 * MM, batH + 2.5 * MM + 2 * MM + 2 * MM, 20 * MM, 1.2 * MM), m.strap);
      strap.position.set(0, batY - 1.5 * MM, sz * MM);
      strap.castShadow = true;
      this.group.add(strap);
      this._add(new THREE.BoxGeometry(10 * MM, 1.6 * MM, 22 * MM), m.buckle, [0, batY + batH / 2 + 1.6 * MM, sz * MM], null, this.group, false);
    }
    // battery leads + XT60 at the rear
    const leadCurve = (x) => new THREE.CatmullRomCurve3([
      new THREE.Vector3(x, batY + 6 * MM, 4 * MM + batL / 2),
      new THREE.Vector3(x, batY + 2 * MM, 4 * MM + batL / 2 + 12 * MM),
      new THREE.Vector3(x * 0.4, topY + 4 * MM, 60 * MM),
    ]);
    this._add(new THREE.TubeGeometry(leadCurve(5 * MM), 12, 2 * MM, 6), m.wireRed);
    this._add(new THREE.TubeGeometry(leadCurve(-5 * MM), 12, 2 * MM, 6), m.wireBlack);
    this._add(new THREE.BoxGeometry(16 * MM, 8 * MM, 16 * MM), m.xt60, [0, topY + 4 * MM, 62 * MM], [0.3, 0, 0]);
    // ---- antennas ----
    // VTX lollipop on a TPU mount at the rear, angled up and back
    const antBase = new THREE.Vector3(0, topY + 3 * MM, 52 * MM);
    const antTip = new THREE.Vector3(0, topY + 46 * MM, 82 * MM);
    this._add(new THREE.TubeGeometry(new THREE.LineCurve3(antBase, antTip), 4, 1.6 * MM, 8), m.wireBlack);
    const lolli = this._add(new THREE.CylinderGeometry(7 * MM, 7 * MM, 14 * MM, 18), m.tpu, [antTip.x, antTip.y, antTip.z], [-0.6, 0, 0]);
    lolli.castShadow = true;
    // RX dipoles zip-tied to rear arms
    for (const sx of [-1, 1]) {
      const b = new THREE.Vector3(sx * 30 * MM, armY + 6 * MM, 32 * MM);
      const t = new THREE.Vector3(sx * 52 * MM, armY + 50 * MM, 70 * MM);
      this._add(new THREE.TubeGeometry(new THREE.LineCurve3(b, t), 3, 1.2 * MM, 6), m.wireBlack);
      this._add(new THREE.CylinderGeometry(1.6 * MM, 1.6 * MM, 22 * MM, 8), m.tpu, [t.x, t.y, t.z], [0.6, 0, sx * -0.5]);
    }
    // rear LED
    this._add(new THREE.BoxGeometry(14 * MM, 2 * MM, 2 * MM), m.led, [0, armY - 1 * MM, 52 * MM], null, this.group, false);

    // ---- motors + props ----
    this.motorGroups = [];
    const statorR = 11 * MM, bellR = 13.9 * MM, bellH = 13 * MM, baseH = 4 * MM;
    const baseGeo = new THREE.CylinderGeometry(bellR * 0.95, bellR, baseH, 28);
    const bellGeo = bellGeometry(bellR, bellH);
    const windingGeo = new THREE.CylinderGeometry(statorR, statorR, 7 * MM, 18, 1, true);
    const shaftGeo = new THREE.CylinderGeometry(2.5 * MM, 2.5 * MM, 12 * MM, 12);
    const nutGeo = new THREE.CylinderGeometry(4.6 * MM, 5.4 * MM, 5 * MM, 6);
    const propR = this.cfg.propRadius;
    const discGeo = new THREE.CircleGeometry(propR, 48);
    discGeo.rotateX(-Math.PI / 2);
    const motorTop = armY + 6 * MM;
    for (let i = 0; i < 4; i++) {
      const mo = this.cfg.motors[i];
      const mx = mo.x, mz = mo.z;
      // stationary parts go straight onto the root so _mergeStatic() folds them into a few meshes
      this._add(baseGeo, m.aluDark, [mx, motorTop + baseH / 2, mz]);
      this._add(windingGeo, m.copper, [mx, motorTop + baseH + 4 * MM, mz], null, this.group, false);
      this._add(shaftGeo, m.steel, [mx, motorTop + baseH + bellH + 4 * MM, mz], null, this.group, false);
      const ang = Math.atan2(mo.x, -mo.z);
      const dirX = Math.sin(ang), dirZ = -Math.cos(ang);
      const len = Math.hypot(mo.x, mo.z) - 0.025;
      const wire = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(-dirX * 0.03, -2 * MM, -dirZ * 0.03),
        new THREE.Vector3(-dirX * len, -1 * MM, -dirZ * len),
      ]), 10, 2.2 * MM, 6);
      this._add(wire, m.wireMotor, [mx, armY - 1 * MM, mz], null, this.group, false);
      // rotor: bell + nut, accent ring, prop and blur disc spin together
      const rotor = new THREE.Group();
      rotor.position.set(mx, motorTop, mz);
      this.group.add(rotor);
      const nutTop = nutGeo.clone().translate(0, bellH + 2.5 * MM + 5 * MM - 1 * MM, 0);
      const bellMerged = mergeGeometries([bellGeo, nutTop.toNonIndexed()].map((g) => { const c = g.index ? g.toNonIndexed() : g.clone(); for (const k of Object.keys(c.attributes)) if (!['position', 'normal', 'uv'].includes(k)) c.deleteAttribute(k); if (!c.attributes.uv) c.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(c.attributes.position.count * 2), 2)); return c; }));
      const bell = this._add(bellMerged, m.bell, [0, baseH + 1 * MM, 0], null, rotor);
      this._add(new THREE.TorusGeometry(bellR * 0.98, 0.9 * MM, 6, 32), m.bellAccent, [0, baseH + 2 * MM, 0], [Math.PI / 2, 0, 0], rotor, false);
      const propGroup = new THREE.Group();
      propGroup.position.y = baseH + bellH + 2.5 * MM;
      rotor.add(propGroup);
      const prop = new THREE.Mesh(propGeometry(propR, this.cfg.propPitch, mo.spin), m.prop);
      prop.castShadow = true;
      propGroup.add(prop);
      const disc = new THREE.Mesh(discGeo, m.blur.clone());
      disc.position.y = 0.5 * MM;
      disc.renderOrder = 2;
      propGroup.add(disc);
      this.props.push(prop);
      this.blurDiscs.push(disc);
      this.motorGroups.push({ group: rotor, bell, propGroup, spin: mo.spin });
    }
    this._mergeStatic();
  }

  // Merge the non-animated parts that hang directly off the root, per material, to keep draw calls low.
  _mergeStatic() {
    const byMat = new Map();
    for (const child of [...this.group.children]) {
      if (!child.isMesh) continue;
      child.updateMatrix();
      const g = child.geometry.index ? child.geometry.toNonIndexed() : child.geometry.clone();
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      g.applyMatrix4(child.matrix);
      const key = child.material.uuid + (child.castShadow ? 's' : '');
      if (!byMat.has(key)) byMat.set(key, { mat: child.material, cast: child.castShadow, list: [] });
      byMat.get(key).list.push(g);
      this.group.remove(child);
    }
    for (const { mat, cast, list } of byMat.values()) {
      const merged = mergeGeometries(list);
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
  }

  setCameraTilt(deg) {
    if (this.cameraPivot) this.cameraPivot.rotation.x = (deg * Math.PI) / 180;
  }

  setPropColor(hex) {
    this.m.prop.color.set(hex);
    const c = new THREE.Color(hex);
    for (const d of this.blurDiscs) d.material.color.copy(c).lerp(new THREE.Color(1, 1, 1), 0.35);
  }

  // omegas in rad/s for the 4 motors
  update(dt, omegas) {
    for (let i = 0; i < 4; i++) {
      const w = omegas[i];
      const rpm = (w * 60) / (2 * Math.PI);
      const blades = THREE.MathUtils.clamp(1 - (rpm - 600) / 2600, 0, 1);
      const disc = THREE.MathUtils.clamp((rpm - 700) / 2500, 0, 1);
      // visual spin capped to avoid wagon-wheel aliasing; the blur disc carries high speeds
      const visual = Math.min(w, 22) * this.motorGroups[i].spin * -1;
      this.propAngles[i] += visual * dt;
      this.motorGroups[i].group.rotation.y = this.propAngles[i];
      this.props[i].visible = blades > 0.02;
      this.m.prop.opacity = 0.86;
      this.props[i].material.opacity = 0.86;
      this.props[i].scale.setScalar(1);
      this.props[i].userData.fade = blades;
      const dm = this.blurDiscs[i].material;
      dm.opacity = disc * 0.85;
      this.blurDiscs[i].visible = disc > 0.01;
      this.blurDiscs[i].rotation.y += (w > 1 ? 7.3 : 0) * dt;
    }
  }
}

function roundedRectHole(cx, cy, w, l, r) {
  const p = new THREE.Path();
  const x = cx - w / 2, y = cy - l / 2;
  p.moveTo(x + r, y);
  p.quadraticCurveTo(x, y, x, y + r);
  p.lineTo(x, y + l - r); p.quadraticCurveTo(x, y + l, x + r, y + l);
  p.lineTo(x + w - r, y + l); p.quadraticCurveTo(x + w, y + l, x + w, y + l - r);
  p.lineTo(x + w, y + r); p.quadraticCurveTo(x + w, y, x + w - r, y);
  p.closePath();
  return p;
}

// Bell with spoked top cap so the windings show through.
function bellGeometry(r, h) {
  const side = new THREE.CylinderGeometry(r, r, h, 32, 1, true);
  side.translate(0, h / 2, 0);
  const cap = new THREE.Shape();
  cap.absarc(0, 0, r, 0, Math.PI * 2, false);
  for (let i = 0; i < 6; i++) {
    const a0 = (i / 6) * Math.PI * 2 + 0.18, a1 = ((i + 1) / 6) * Math.PI * 2 - 0.18;
    const hole = new THREE.Path();
    hole.absarc(0, 0, r * 0.82, a0, a1, false);
    hole.absarc(0, 0, r * 0.38, a1, a0, true);
    hole.closePath();
    cap.holes.push(hole);
  }
  const capGeo = new THREE.ExtrudeGeometry(cap, { depth: 1.4 * MM, bevelEnabled: false, curveSegments: 24 });
  capGeo.rotateX(-Math.PI / 2);
  capGeo.translate(0, h - 1.4 * MM, 0);
  return mergeSimple([side.toNonIndexed(), capGeo.toNonIndexed()].map((g) => { g.computeVertexNormals(); return g; }));
}

// Rectangular strap loop with thickness, around the battery cross-section.
function roundedBandGeometry(w, h, width, thick) {
  const shape = roundedRectShape(w + thick * 2, h + thick * 2, 3 * MM);
  shape.holes.push(roundedRectHole(0, 0, w, h, 2.5 * MM));
  const g = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false, curveSegments: 6 });
  g.translate(0, 0, -width / 2);
  return g;
}
