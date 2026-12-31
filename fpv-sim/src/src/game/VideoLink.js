import * as THREE from 'three';
import { SHAPE } from '../world/CollisionSystem.js';

// 5.8 GHz analog (FM) video link from the drone's VTX to the pilot's receiver, as a link budget in dB:
//   received power = VTX power + antenna gains - free-space loss - obstruction - ground reflection
//                    - VTX antenna pattern + multipath fading (Rician, two-antenna diversity)
// The carrier-to-noise ratio (CNR) drives the picture. FM video has a sharp threshold: clean above
// ~18 dB, "sparklies" from ~14 dB, colour and sync lost around 6-8 dB, snow below ~3 dB.
// The receiver is either at the launch point or a ground station on a mast `distance` metres beyond
// the map edge (a strike drone's operator is usually kilometres away). Hitting something hard
// destroys the VTX: the receiver shows snow until the drone is reset.

const LAMBDA = 0.0517;          // wavelength at 5.8 GHz (m)
const NOISE_FLOOR = -92;        // receiver noise in an analog video channel (dBm)
const TX_GAIN = 2;
const RX = { local: { gain: 5, mast: 1.7 }, remote: { gain: 12, mast: 10 } };
const TRACE_MAX = 450;          // obstruction is traced inside the map only; beyond it is open ground
const SEG = 24;                 // raycast segment length (keeps each grid query small)
const UPDATE = 0.1;             // obstruction refresh interval (s)
const MAT_DB = { concrete: 24, brick: 18, rock: 30, metal: 28, wood: 7, glass: 4, foam: 1.5, asphalt: 30, dirt: 30, grass: 30 };

const _o = new THREE.Vector3();
const _p = new THREE.Vector3();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _side = new THREE.Vector3();
const _up = new THREE.Vector3();
const _hit = { point: new THREE.Vector3(), collider: null };
const UP = new THREE.Vector3(0, 1, 0);

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// Single knife-edge diffraction loss (ITU-R P.526 approximation); v = Fresnel-Kirchhoff parameter.
const knifeEdge = (v) => (v <= -0.78 ? 0 : 6.9 + 20 * Math.log10(Math.sqrt((v - 0.1) ** 2 + 1) + v - 0.1));

// Sum-of-sinusoids Gaussian process over position and time (one diversity branch: I and Q).
function fadingBranch(rand) {
  const comps = [];
  for (let i = 0; i < 8; i++) {
    const th = rand() * Math.PI * 2, ph = Math.acos(rand() * 2 - 1);
    const k = (Math.PI * 2) / (0.8 + rand() * 0.8);
    comps.push({ kx: Math.sin(ph) * Math.cos(th) * k, ky: Math.cos(ph) * k, kz: Math.sin(ph) * Math.sin(th) * k, w: 0.4 + rand() * 2.2, phase: rand() * Math.PI * 2 });
  }
  return comps;
}

function mulberry(seed) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export class VideoLink {
  constructor(sim) {
    this.sim = sim;
    this.powerMw = 1600;
    this.distance = 2000;
    this.rx = new THREE.Vector3(0, 1.7, 0);
    this.rxGround = 0;
    this.remoteDir = new THREE.Vector3(0, 0, 1);
    this._pilot = new THREE.Vector3(0, 1.7, 0);
    this._pilotGround = 0;
    this.obstructionDb = 0;
    this._obsTarget = 0;
    this.groundDb = 0;
    this.patternDb = 0;
    this.fadeDb = 0;
    this.rssi = -60;
    this.cnr = 30;
    this.noise = 0;
    this.glitch = 0;
    this.lost = 0;
    this.roll = 0;
    this._rollVel = 0;
    this.ghost = 0;
    this.esc = 0;
    this._timer = 0;
    this._t = 0;
    const r = mulberry(5813);
    this._branches = [fadingBranch(r), fadingBranch(r)];
  }

  configure({ powerMw, distance }) {
    if (powerMw) this.powerMw = powerMw;
    if (distance !== undefined) this.distance = distance;
    this._placeReceiver();
    this._timer = 0;
  }

  setEnvironment(info, collision) {
    this._pilot.fromArray(info.pilot);
    const g = collision.groundHeight(this._pilot.x, this._pilot.z);
    this._pilotGround = isFinite(g) ? g : 0;
    // remote station: beyond the map edge, out past the launch point as seen from the map centre
    const b = info.bounds || { x0: 0, x1: 0, z0: 0, z1: 0 };
    this.remoteDir.set(this._pilot.x - (b.x0 + b.x1) / 2, 0, this._pilot.z - (b.z0 + b.z1) / 2);
    if (this.remoteDir.lengthSq() < 1) this.remoteDir.set(0, 0, 1);
    this.remoteDir.normalize();
    this._placeReceiver();
    this.reset();
  }

  _placeReceiver() {
    const remote = this.distance > 0;
    const rx = remote ? RX.remote : RX.local;
    this.rx.copy(this._pilot).addScaledVector(this.remoteDir, this.distance);
    this.rx.y = this._pilotGround + rx.mast;
    this.rxGround = this._pilotGround;
  }

  reset() {
    this.lost = 0;
    this.glitch = 0;
    this.roll = 0;
    this._timer = 0;
  }

  // Knocks: the picture tears / rolls for a moment (connectors and the camera mount take the hit).
  impact(speed) { this.glitch = Math.max(this.glitch, clamp01((speed - 1.5) / 8)); }

  crash(speed) {
    this.glitch = 1;
    if (speed > 9) this.lost = 1;
  }

  update(dt, collision, { indoor = 0, current = 0 } = {}) {
    const ph = this.sim.physics;
    const p = ph.position;
    const remote = this.distance > 0;
    const rxCfg = remote ? RX.remote : RX.local;
    this._t += dt;
    const d = Math.max(1, p.distanceTo(this.rx));
    _dir.copy(this.rx).sub(p).divideScalar(d);

    // obstruction between drone and receiver (refreshed a few times per second, then smoothed)
    this._timer -= dt;
    if (this._timer <= 0 && collision) {
      this._timer = UPDATE;
      this._obsTarget = this._obstruction(collision, p, _dir, remote ? Math.min(d, TRACE_MAX) : d - 0.5, d);
    }
    this.obstructionDb += (this._obsTarget - this.obstructionDb) * Math.min(1, dt / 0.12);

    // ground reflection (two-ray): beyond the crossover distance the reflected ray cancels the direct one
    const gh = collision ? collision.groundHeight(p.x, p.z) : 0;
    const hd = Math.max(0, p.y - (isFinite(gh) ? gh : 0)) + 0.12;   // VTX antenna sits ~12 cm above the CoM
    const dc = (4 * Math.PI * hd * rxCfg.mast) / LAMBDA;
    this.groundDb = Math.min(36, 10 * Math.log10(1 + (d / dc) ** 2));

    // VTX dipole: null along its axis (roughly the drone's up axis)
    _up.set(0, 1, 0).applyQuaternion(ph.quaternion);
    const c = _up.dot(_dir);
    this.patternDb = -10 * Math.log10(0.12 + 0.88 * (1 - c * c));

    // multipath fading: line of sight is Rician with a strong direct ray, obstructed paths are Rayleigh
    const kDb = Math.max(-10, Math.min(12, 10 - 0.8 * this.obstructionDb - 0.6 * this.groundDb - indoor * 6));
    const K = 10 ** (kDb / 10);
    const los = Math.sqrt(K / (K + 1)), sc = Math.sqrt(1 / (K + 1));
    let best = 0;
    for (const br of this._branches) {
      let x = 0, y = 0;
      for (let i = 0; i < 8; i++) {
        const q = br[i];
        const v = Math.cos(q.kx * p.x + q.ky * p.y + q.kz * p.z + q.w * this._t + q.phase) * 0.7071;
        if (i < 4) x += v; else y += v;
      }
      const re = los + sc * x * 0.7071, im = sc * y * 0.7071;
      best = Math.max(best, Math.hypot(re, im));
    }
    this.fadeDb = 20 * Math.log10(Math.max(0.05, best));

    const fspl = 20 * Math.log10(d) + 20 * Math.log10(4 * Math.PI / LAMBDA);
    this.rssi = 10 * Math.log10(this.powerMw) + TX_GAIN + rxCfg.gain - fspl - this.obstructionDb - this.groundDb - this.patternDb + this.fadeDb;
    this.cnr = this.rssi - NOISE_FLOOR;
    this.noise = this.lost ? 1 : clamp01((18 - this.cnr) / 16);

    // reflections show up as a faint shifted copy when the direct path is weak, and indoors
    this.ghost = Math.max(smooth(3, 20, this.obstructionDb) * 0.55, indoor * 0.3);
    // switching noise from the ESCs leaks into the VTX supply under load
    this.esc = clamp01(current / 110) * 0.7;

    this.glitch *= Math.exp(-dt * 5);
    // vertical hold: the picture rolls while sync is unreliable and snaps back once it relocks
    if (!this.lost && (this.noise > 0.8 || this.glitch > 0.55)) {
      if (this._rollVel === 0 || Math.random() < dt * 1.2) this._rollVel = (Math.random() < 0.5 ? -1 : 1) * (0.3 + Math.random() * 1.4);
      this.roll = ((this.roll + this._rollVel * dt) % 1 + 1) % 1;
    } else { this.roll = 0; this._rollVel = 0; }
    return this;
  }

  // Digital systems hold a clean picture to a lower CNR, then break into blocks and freeze.
  get digitalSignal() { return this.lost ? 0 : smooth(4, 14, this.cnr); }

  // Obstruction loss: through the obstacles (penetration) or over / around them (knife-edge
  // diffraction), whichever is smaller. Foliage is always penetrated.
  _obstruction(col, from, dir, len, dTotal) {
    if (len < 0.5) return 0;
    const pen = this._trace(col, from, dir, len, true);
    if (pen.loss < 6 || !isFinite(pen.first)) return pen.loss;
    const d1 = Math.max(1, pen.first), d2 = Math.max(1, dTotal - d1);
    const k = Math.sqrt((2 * (d1 + d2)) / (LAMBDA * d1 * d2));
    _side.crossVectors(dir, UP);
    if (_side.lengthSq() < 1e-6) _side.set(1, 0, 0);
    _side.normalize();
    for (const dh of [0.5, 1.5, 4, 10, 25]) {
      for (let s = 0; s < 3; s++) {
        _p.copy(from);
        if (s === 0) _p.y += dh; else _p.addScaledVector(_side, s === 1 ? dh : -dh);
        if (!this._blocked(col, _p, dir, len)) return Math.min(pen.loss, knifeEdge(dh * k) + pen.foliage);
      }
    }
    return Math.min(60, pen.loss);
  }

  _trace(col, from, dir, len, soft) {
    _o.copy(from);
    let travelled = 0, loss = 0, foliage = 0, first = Infinity, hits = 0;
    while (travelled < len - 0.05 && hits < 12) {
      const seg = Math.min(SEG, len - travelled);
      const t = col.raycast(_o, dir, seg, _hit, soft);
      if (!isFinite(t)) { _o.addScaledVector(dir, seg); travelled += seg; continue; }
      const c = _hit.collider;
      if (c.shape === SHAPE.PLANE || c.shape === SHAPE.HEIGHTFIELD) {
        if (first === Infinity) first = travelled + t;
        loss += 40;
        break;
      }
      const chord = Math.min(len - travelled - t, this._chord(c, _o, dir));
      const l = this._matLoss(c, chord);
      loss += l;
      if (c.soft) foliage += l; else if (first === Infinity) first = travelled + t;
      hits++;
      const adv = t + Math.max(chord, 0.05) + 0.02;
      _o.addScaledVector(dir, adv);
      travelled += adv;
    }
    return { loss: Math.min(80, loss), foliage, first };
  }

  _blocked(col, from, dir, len) {
    _o.copy(from);
    for (let travelled = 0; travelled < len - 0.05;) {
      const seg = Math.min(SEG, len - travelled);
      if (isFinite(col.raycast(_o, dir, seg, null, false))) return true;
      _o.addScaledVector(dir, seg);
      travelled += seg;
    }
    return false;
  }

  // Length of the ray's path through a collider, measured from origin o (which may be inside it).
  _chord(c, o, d) {
    switch (c.shape) {
      case SHAPE.BOX: {
        _v.copy(o).sub(c.center); _w.copy(d);
        if (c.invRot) { _v.applyQuaternion(c.invRot); _w.applyQuaternion(c.invRot); }
        const hs = [c.half.x, c.half.y, c.half.z], os = [_v.x, _v.y, _v.z], ds = [_w.x, _w.y, _w.z];
        let t0 = -Infinity, t1 = Infinity;
        for (let i = 0; i < 3; i++) {
          if (Math.abs(ds[i]) < 1e-9) continue;
          const ta = (-hs[i] - os[i]) / ds[i], tb = (hs[i] - os[i]) / ds[i];
          t0 = Math.max(t0, Math.min(ta, tb));
          t1 = Math.min(t1, Math.max(ta, tb));
        }
        return Math.max(0, t1 - Math.max(0, t0));
      }
      case SHAPE.SPHERE: {
        _v.copy(c.center).sub(o);
        const along = _v.dot(d);
        const perp2 = _v.lengthSq() - along * along;
        return 2 * Math.sqrt(Math.max(0, c.radius * c.radius - perp2));
      }
      case SHAPE.CAPSULE: return 2 * c.radius;
    }
    return 0;
  }

  _matLoss(c, chord) {
    if (c.soft) return Math.min(12, 0.5 + 0.9 * chord);        // foliage: ~1 dB per metre of canopy
    if (c.shape === SHAPE.CAPSULE) return c.radius < 0.35 ? 1.2 : 6; // poles, cables, pipes shadow a sliver
    const base = MAT_DB[c.material] ?? 15;
    if (chord < 0.15) return c.material === 'metal' ? 7 : base * 0.4; // chain link, sheet, thin panels
    return Math.min(40, base * (0.6 + Math.min(0.9, chord * 0.25)));
  }
}
