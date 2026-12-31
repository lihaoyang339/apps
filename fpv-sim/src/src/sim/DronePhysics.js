import { Vector3, Quaternion } from 'three';
import { AIR_DENSITY, GRAVITY } from './DroneConfig.js';

// 6-DOF rigid body for the quadcopter: forces/torques from the motors,
// aerodynamic drag, ground effect, propwash disturbance, and impulse-based
// collision response against the static world.

const _f = new Vector3();
const _tau = new Vector3();
const _vb = new Vector3();
const _tmp = new Vector3();
const _tmp2 = new Vector3();
const _r = new Vector3();
const _vp = new Vector3();
const _qInv = new Quaternion();
const _dq = new Quaternion();
const _axis = new Vector3();
const _Iw = new Vector3();
const _rxn = new Vector3();

// Collision proxy spheres in body frame: centre body, battery, 4 motors+props.
function buildProxies(cfg) {
  const a = cfg.motorArm;
  return [
    { p: new Vector3(0, -0.004, 0), r: 0.032, kind: 'frame' },
    { p: new Vector3(0, 0.036, 0.004), r: 0.03, kind: 'frame' },
    { p: new Vector3(a, 0.012, a), r: 0.042, kind: 'prop', motor: 0 },
    { p: new Vector3(a, 0.012, -a), r: 0.042, kind: 'prop', motor: 1 },
    { p: new Vector3(-a, 0.012, a), r: 0.042, kind: 'prop', motor: 2 },
    { p: new Vector3(-a, 0.012, -a), r: 0.042, kind: 'prop', motor: 3 },
  ];
}

export class DronePhysics {
  constructor(cfg) {
    this.position = new Vector3();
    this.velocity = new Vector3();
    this.quaternion = new Quaternion();
    this.omega = new Vector3();     // body frame angular velocity
    this.acceleration = new Vector3();
    this.wind = new Vector3();
    this.efficiency = new Float64Array(4).fill(1);
    this.groundDistance = Infinity;
    this.propwash = 0;
    this._noise = new Vector3();
    this._contacts = [];
    this._candidates = [];
    this._contact = { point: new Vector3(), normal: new Vector3(), depth: 0, material: null };
    this.restitution = 0.25;
    this.friction = 0.55;
    this.configure(cfg);
  }

  configure(cfg) {
    this.cfg = cfg;
    this.proxies = buildProxies(cfg);
    this.boundRadius = cfg.motorArm * 1.414 + 0.07;
  }

  reset(position, quaternion) {
    this.position.copy(position);
    this.quaternion.copy(quaternion);
    this.velocity.set(0, 0, 0);
    this.omega.set(0, 0, 0);
    this.acceleration.set(0, 0, 0);
    this.propwash = 0;
    this._noise.set(0, 0, 0);
  }

  // Aerodynamic thrust multiplier per motor (axial inflow, ground effect, propwash).
  updateEfficiency(motors) {
    const cfg = this.cfg;
    _qInv.copy(this.quaternion).invert();
    _vb.copy(this.velocity).sub(this.wind).applyQuaternion(_qInv);
    const vAxial = _vb.y;            // + when climbing along thrust axis
    // Propwash: descending into own wake while producing thrust.
    const sink = Math.max(0, -vAxial - 2.0);
    const loadFrac = (motors.thrust[0] + motors.thrust[1] + motors.thrust[2] + motors.thrust[3]) / (4 * cfg.maxThrustPerMotor);
    const planar = Math.hypot(_vb.x, _vb.z);
    // forward speed blows the wake away
    const washTarget = Math.min(1, sink / 6) * Math.min(1, loadFrac * 3.5) * Math.max(0, 1 - planar / 9);
    this.propwash += (washTarget - this.propwash) * 0.02;
    let ge = 1;
    if (this.groundDistance < 0.35) {
      const h = Math.max(0.03, this.groundDistance);
      const k = cfg.propRadius / (4 * h);
      ge = Math.min(1.25, 1 / Math.max(0.75, 1 - k * k));
    }
    for (let i = 0; i < 4; i++) {
      const w = motors.omega[i];
      const vPitch = Math.max(4, (w / (2 * Math.PI)) * cfg.propPitch * cfg.inflowGain);
      const inflow = Math.max(-0.35 * vPitch, vAxial);
      let eff = 1 - inflow / vPitch;
      eff = Math.max(0.05, Math.min(1.25, eff));
      this.efficiency[i] = eff * ge * (1 - 0.22 * this.propwash);
    }
  }

  // Integrate one fixed step. collision: CollisionSystem or null. Returns contacts this step.
  step(motors, dt, collision, rng) {
    const cfg = this.cfg;
    const q = this.quaternion;
    _qInv.copy(q).invert();

    // ---- forces (world) ----
    let thrust = 0;
    for (let i = 0; i < 4; i++) thrust += motors.thrust[i];
    _f.set(0, thrust, 0).applyQuaternion(q);

    // body drag (quadratic, per body axis area) + rotor drag (linear, planar)
    _vb.copy(this.velocity).sub(this.wind).applyQuaternion(_qInv);
    const speed = _vb.length();
    const k = 0.5 * AIR_DENSITY * speed;
    const omegaSum = motors.omega[0] + motors.omega[1] + motors.omega[2] + motors.omega[3];
    const rd = cfg.rotorDrag * (omegaSum / (4 * cfg.hoverOmega));
    _tmp.set(
      -k * cfg.dragArea[0] * _vb.x - rd * _vb.x,
      -k * cfg.dragArea[1] * _vb.y,
      -k * cfg.dragArea[2] * _vb.z - rd * _vb.z,
    ).applyQuaternion(q);
    _f.add(_tmp);
    _f.y -= cfg.mass * GRAVITY;

    // ---- torques (body) ----
    let tx = 0, ty = 0, tz = 0;
    for (let i = 0; i < 4; i++) {
      const m = cfg.motors[i];
      const t = motors.thrust[i];
      tx += -m.z * t;
      tz += m.x * t;
      ty += motors.yawTorque[i];
    }
    _tau.set(tx, ty, tz);
    // propwash turbulence: band-limited random torque
    if (this.propwash > 0.01 && rng) {
      const a = 0.25;
      this._noise.x += (rng() * 2 - 1 - this._noise.x) * a;
      this._noise.y += (rng() * 2 - 1 - this._noise.y) * a;
      this._noise.z += (rng() * 2 - 1 - this._noise.z) * a;
      const amp = 0.06 * this.propwash;
      _tau.x += this._noise.x * amp;
      _tau.z += this._noise.z * amp;
      _tau.y += this._noise.y * amp * 0.3;
    }
    _tau.addScaledVector(this.omega, -cfg.angularDamping);
    // gyroscopic coupling: rotor momentum and rigid body
    const I = cfg.inertia;
    const hr = motors.rotorMomentumY();
    const w = this.omega;
    _Iw.set(I[0] * w.x, I[1] * w.y + hr, I[2] * w.z);
    _tmp.crossVectors(w, _Iw);
    _tau.sub(_tmp);

    // ---- integrate (semi-implicit Euler) ----
    this.acceleration.copy(_f).divideScalar(cfg.mass);
    this.velocity.addScaledVector(this.acceleration, dt);
    this.position.addScaledVector(this.velocity, dt);
    w.x += (_tau.x / I[0]) * dt;
    w.y += (_tau.y / I[1]) * dt;
    w.z += (_tau.z / I[2]) * dt;
    const wl = w.length();
    if (wl > 1e-9) {
      _axis.copy(w).divideScalar(wl);
      _dq.setFromAxisAngle(_axis, wl * dt);
      q.multiply(_dq).normalize();
    }

    this._contacts.length = 0;
    if (collision) this.collide(collision);
    return this._contacts;
  }

  // Inverse world inertia applied to vector (in-place on out)
  _applyInvInertiaWorld(v, out) {
    const I = this.cfg.inertia;
    out.copy(v).applyQuaternion(_qInv);
    out.set(out.x / I[0], out.y / I[1], out.z / I[2]);
    out.applyQuaternion(this.quaternion);
    return out;
  }

  collide(collision) {
    const br = this.boundRadius;
    const p = this.position;
    const cands = collision.query(p.x - br, p.y - br, p.z - br, p.x + br, p.y + br, p.z + br, this._candidates);
    if (cands.length === 0) return;
    const contact = this._contact;
    _qInv.copy(this.quaternion).invert();
    for (const proxy of this.proxies) {
      _tmp2.copy(proxy.p).applyQuaternion(this.quaternion).add(p); // proxy centre world
      for (const c of cands) {
        contact.material = null;
        if (!collision.sphereContact(c, _tmp2, proxy.r, contact)) continue;
        if (c.soft) { this._softContact(c, proxy); continue; }
        this._resolve(contact, proxy, c);
        // keep proxy centre in sync after positional correction
        _tmp2.copy(proxy.p).applyQuaternion(this.quaternion).add(p);
      }
    }
  }

  _softContact(c, proxy) {
    // foliage: heavy drag, no crash
    const v = this.velocity;
    const s = v.length();
    if (s > 0.01) v.multiplyScalar(Math.max(0, 1 - 0.004 * s));
    this.omega.multiplyScalar(0.999);
    this._contacts.push({ soft: true, speed: s, material: c.material, kind: proxy.kind, collider: c });
  }

  _resolve(contact, proxy, c) {
    const n = contact.normal;
    _r.copy(contact.point).sub(this.position);
    // velocity of contact point
    _tmp.copy(this.omega).applyQuaternion(this.quaternion); // world omega
    _vp.crossVectors(_tmp, _r).add(this.velocity);
    const vn = _vp.dot(n);
    // positional correction (no energy added)
    const slop = 0.002;
    if (contact.depth > slop) this.position.addScaledVector(n, (contact.depth - slop) * 0.9);
    if (vn >= 0) return;
    const m = this.cfg.mass;
    _rxn.crossVectors(_r, n);
    this._applyInvInertiaWorld(_rxn, _tmp2);
    const angTerm = _tmp.crossVectors(_tmp2, _r).dot(n);
    const e = -vn > 1.0 ? this.restitution : 0; // no micro-bounce when resting
    const j = (-(1 + e) * vn) / (1 / m + angTerm);
    this._applyImpulse(n, j);
    // friction
    _tmp.copy(this.omega).applyQuaternion(this.quaternion);
    _vp.crossVectors(_tmp, _r).add(this.velocity);
    const vnn = _vp.dot(n);
    const vt = _tmp.copy(_vp).addScaledVector(n, -vnn);
    const vtl = vt.length();
    if (vtl > 1e-5) {
      const t = vt.divideScalar(vtl);
      _rxn.crossVectors(_r, t);
      this._applyInvInertiaWorld(_rxn, _tmp2);
      const angT = _axis.crossVectors(_tmp2, _r).dot(t);
      let jt = vtl / (1 / m + angT);
      jt = Math.min(jt, this.friction * j);
      this._applyImpulse(t, -jt, true);
    }
    this._contacts.push({ soft: false, speed: -vn, normal: n.clone(), point: contact.point.clone(), material: contact.material || c.material, kind: proxy.kind, motor: proxy.motor, collider: c });
  }

  _applyImpulse(dir, j) {
    this.velocity.addScaledVector(dir, j / this.cfg.mass);
    _rxn.crossVectors(_r, dir).multiplyScalar(j);
    // angular impulse -> body omega change
    _rxn.applyQuaternion(_qInv);
    const I = this.cfg.inertia;
    this.omega.x += _rxn.x / I[0];
    this.omega.y += _rxn.y / I[1];
    this.omega.z += _rxn.z / I[2];
  }
}
