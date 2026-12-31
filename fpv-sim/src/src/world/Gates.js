import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Race gates with real proportions (MultiGP-style 1.52 m square, padded 0.12 m frame),
// analytic frame colliders and plane checkpoints with direction and bounds checks.

const _v = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _inv = new THREE.Quaternion();

const PAD_COLORS = [0x1f5fbf, 0xe0621a, 0x1f5fbf, 0xd8d8d0];

export class GateSet {
  constructor() {
    this.gates = [];
    this.group = new THREE.Group();
    this.group.name = 'gates';
    this.materials = [];
    this._frameGeoms = new Map(); // colour -> geometries (world space), merged in finalize()
    this._legGeoms = [];
    this._padMats = new Map();
    this._metalMat = null;
  }

  _padMaterial(color, registerMaterial) {
    if (!this._padMats.has(color)) {
      const m = new THREE.MeshStandardMaterial({ color, roughness: 0.88, metalness: 0 });
      m.name = 'gate_pad';
      registerMaterial(m, { weather: true });
      this.materials.push(m);
      this._padMats.set(color, m);
    }
    return this._padMats.get(color);
  }

  // Merge all frames (per colour) and stands into a handful of meshes. LEDs stay per gate
  // because their colour changes with race state.
  finalize() {
    for (const [color, list] of this._frameGeoms) {
      const mesh = new THREE.Mesh(mergeGeometries(list), this._padMats.get(color));
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    if (this._legGeoms.length) {
      const mesh = new THREE.Mesh(mergeGeometries(this._legGeoms), this._metalMat);
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    this._frameGeoms.clear();
    this._legGeoms = [];
    return this;
  }

  // gate: { p:[x,y,z] (centre of the opening), yaw (rad, direction of travel), pitch (rad, for dive gates), w, h, type, color }
  add(spec, collision, registerMaterial) {
    const w = spec.w ?? 1.52, h = spec.h ?? 1.52, pad = spec.pad ?? 0.12;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(spec.pitch || 0, spec.yaw || 0, 0, 'YXZ'));
    const center = new THREE.Vector3(...spec.p);
    const g = new THREE.Group();
    g.position.copy(center);
    g.quaternion.copy(q);
    const colorIdx = this.gates.length % PAD_COLORS.length;
    const color = spec.color ?? PAD_COLORS[colorIdx];
    const padMat = this._padMaterial(color, registerMaterial);
    const ledMat = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: new THREE.Color(0.2, 0.2, 0.25), emissiveIntensity: 1, roughness: 0.5 });
    registerMaterial(ledMat, {});
    this.materials.push(ledMat);
    if (!this._metalMat) {
      this._metalMat = new THREE.MeshStandardMaterial({ color: 0x8a8d90, roughness: 0.4, metalness: 1 });
      registerMaterial(this._metalMat, {});
      this.materials.push(this._metalMat);
    }
    g.updateMatrixWorld(true);
    const toWorld = (geo) => geo.applyMatrix4(g.matrixWorld);
    // padded frame
    const frameParts = [
      roundedBar(w + pad * 2, pad, pad).translate(0, h / 2 + pad / 2, 0),
      roundedBar(w + pad * 2, pad, pad).translate(0, -h / 2 - pad / 2, 0),
    ];
    for (const sx of [-1, 1]) frameParts.push(roundedBar(pad, h, pad).translate(sx * (w / 2 + pad / 2), 0, 0));
    if (!this._frameGeoms.has(color)) this._frameGeoms.set(color, []);
    this._frameGeoms.get(color).push(toWorld(mergeGeometries(frameParts)));
    // LED strip on the inner edge (front side), per gate
    const ledParts = [
      new THREE.BoxGeometry(w, 0.025, 0.02).translate(0, h / 2 - 0.0125, -pad / 2 - 0.005),
      new THREE.BoxGeometry(w, 0.025, 0.02).translate(0, -h / 2 + 0.0125, -pad / 2 - 0.005),
      new THREE.BoxGeometry(0.025, h, 0.02).translate(w / 2 - 0.0125, 0, -pad / 2 - 0.005),
      new THREE.BoxGeometry(0.025, h, 0.02).translate(-w / 2 + 0.0125, 0, -pad / 2 - 0.005),
    ];
    const led = new THREE.Mesh(mergeGeometries(ledParts), ledMat);
    g.add(led);
    // stand down to the ground (only for upright gates on the ground)
    const bottomY = center.y - h / 2 - pad;
    if (!spec.pitch && spec.stand !== false && bottomY > 0.05) {
      for (const sx of [-1, 1]) {
        const leg = new THREE.CylinderGeometry(0.025, 0.025, bottomY, 8).translate(sx * (w / 2 + pad / 2), -h / 2 - pad - bottomY / 2, 0);
        const foot = new THREE.BoxGeometry(0.08, 0.04, 0.9).translate(sx * (w / 2 + pad / 2), -h / 2 - pad - bottomY + 0.02, 0);
        this._legGeoms.push(toWorld(leg.toNonIndexed()), toWorld(foot.toNonIndexed()));
      }
    }
    this.group.add(g);
    // colliders: four padded bars as oriented boxes
    const addBar = (lx, ly, sx, sy) => {
      _v.set(lx, ly, 0).applyQuaternion(q).add(center);
      collision.addBox(_v.clone(), new THREE.Vector3(sx, sy, pad), q, { material: 'foam', tag: 'gate' });
    };
    addBar(0, h / 2 + pad / 2, w + pad * 2, pad);
    addBar(0, -h / 2 - pad / 2, w + pad * 2, pad);
    addBar(w / 2 + pad / 2, 0, pad, h);
    addBar(-w / 2 - pad / 2, 0, pad, h);
    const gate = { index: this.gates.length, center, quaternion: q, w, h, group: g, ledMat, padMat, type: spec.type || 'gate', label: spec.label };
    this.gates.push(gate);
    return gate;
  }

  // Did the segment prev->cur pass through gate in the forward (-z local) direction?
  crossed(gate, prev, cur, margin = 0.0) {
    _inv.copy(gate.quaternion).invert();
    _a.copy(prev).sub(gate.center).applyQuaternion(_inv);
    _b.copy(cur).sub(gate.center).applyQuaternion(_inv);
    if (!(_a.z > 0 && _b.z <= 0)) return false;
    const t = _a.z / (_a.z - _b.z);
    const x = _a.x + (_b.x - _a.x) * t, y = _a.y + (_b.y - _a.y) * t;
    return Math.abs(x) < gate.w / 2 - margin && Math.abs(y) < gate.h / 2 - margin;
  }

  // Passed beside/over the gate plane (missed gate) within a generous window.
  passedPlane(gate, prev, cur, window = 6) {
    _inv.copy(gate.quaternion).invert();
    _a.copy(prev).sub(gate.center).applyQuaternion(_inv);
    _b.copy(cur).sub(gate.center).applyQuaternion(_inv);
    if (!(_a.z > 0 && _b.z <= 0)) return false;
    const t = _a.z / (_a.z - _b.z);
    const x = _a.x + (_b.x - _a.x) * t, y = _a.y + (_b.y - _a.y) * t;
    return Math.abs(x) < window && Math.abs(y) < window;
  }

  setState(index, state) {
    const g = this.gates[index];
    if (!g) return;
    const c = { next: [0.1, 1.0, 0.35, 5], after: [1.0, 0.85, 0.2, 2.5], done: [0.05, 0.05, 0.06, 0.4], idle: [0.25, 0.25, 0.3, 1], missed: [1, 0.08, 0.05, 4] }[state] || [0.25, 0.25, 0.3, 1];
    g.ledMat.emissive.setRGB(c[0], c[1], c[2]);
    g.ledMat.emissiveIntensity = c[3];
  }

  resetStates() { this.gates.forEach((_, i) => this.setState(i, 'idle')); }
}

function roundedBar(sx, sy, sz) {
  const g = new THREE.BoxGeometry(sx, sy, sz, 1, 1, 1);
  return g.toNonIndexed();
}
