import { Quaternion, Vector3 } from 'three';
import { rateFor, DEFAULT_RATES } from './Rates.js';

// Closed-loop rate controller (Acro) with an optional self-levelling outer loop (Angle).
// PID terms are expressed in physical units: the controller outputs a desired angular
// acceleration per axis, converted to torque through the airframe inertia and then to
// per-motor thrust by the Quad-X mixer ("thrust linearization").
//
// Pilot axes used here: roll + = roll right, pitch + = nose down (stick forward),
// yaw + = nose right. Body frame: x right, y up, z back.

const DEG = Math.PI / 180;

export const DEFAULT_PIDS = {
  roll: { p: 62, i: 45, d: 0.95, ff: 0.55 },
  pitch: { p: 66, i: 48, d: 1.0, ff: 0.55 },
  yaw: { p: 48, i: 40, d: 0.1, ff: 0.55 },
  angleStrength: 8.5,   // 1/s, attitude error -> rate setpoint
  angleLimit: 55,       // deg max tilt in Angle mode
  angleMaxRate: 420,    // deg/s
  iLimit: 40,           // rad/s^2
  rcSmoothingHz: 35,
  dtermLpfHz: 110,
  ffLpfHz: 30,
};

export const DEFAULT_THROTTLE = {
  idle: 0.055,          // motor idle (dshot idle %)
  mid: 0.5,             // throttle curve midpoint
  expo: 0.0,            // throttle curve expo
  limit: 1.0,           // throttle limit scale
  airmode: true,
};

class PT1 {
  constructor(hz) { this.hz = hz; this.y = 0; }
  step(x, dt) {
    const rc = 1 / (2 * Math.PI * this.hz);
    this.y += (x - this.y) * (dt / (rc + dt));
    return this.y;
  }
  reset(v = 0) { this.y = v; }
}

// Betaflight-style throttle curve: piecewise expo around the midpoint.
export function throttleCurve(t, mid, expo) {
  const x = Math.min(1, Math.max(0, t));
  const tmp = x - mid;
  const y = tmp > 0 ? 1 - mid : tmp < 0 ? mid : 1;
  const yy = y === 0 ? 1 : y;
  const n = tmp / yy;
  return mid + tmp * (1 - expo + expo * n * n);
}

const _q = new Quaternion();
const _qDes = new Quaternion();
const _qErr = new Quaternion();
const _qa = new Quaternion();
const _v = new Vector3();
const _fwd = new Vector3();
const _up = new Vector3();
const AXIS_X = new Vector3(1, 0, 0);
const AXIS_Y = new Vector3(0, 1, 0);
const AXIS_Z = new Vector3(0, 0, 1);

export class FlightController {
  constructor(cfg) {
    this.cfg = cfg;
    this.mode = 'acro'; // 'acro' | 'angle'
    this.rates = structuredClone(DEFAULT_RATES);
    this.pids = structuredClone(DEFAULT_PIDS);
    this.throttle = { ...DEFAULT_THROTTLE };
    this.armed = false;
    this.outputs = new Float64Array(4);
    this.setpoint = new Float64Array(3); // rad/s, pilot axes
    this.assistSetpoint = new Float64Array(3); // rad/s, written by NormalAssist
    this.throttleOverride = null;        // raw pre-square throttle command (0..1) when assisted
    this.gyro = new Float64Array(3);
    this.iterm = new Float64Array(3);
    this.saturated = false;
    this.rcFilters = [new PT1(35), new PT1(35), new PT1(35)];
    this.dFilters = [new PT1(110), new PT1(110), new PT1(110)];
    this.ffFilters = [new PT1(30), new PT1(30), new PT1(30)];
    this.prevGyro = new Float64Array(3);
    this.prevSp = new Float64Array(3);
    this.throttleOut = 0;
    this._rp = new Float64Array(4);
    this._yaw = new Float64Array(4);
    this.applyFilterSettings();
  }

  configure(cfg) { this.cfg = cfg; }

  applyFilterSettings() {
    for (let i = 0; i < 3; i++) {
      this.rcFilters[i].hz = this.pids.rcSmoothingHz;
      this.dFilters[i].hz = this.pids.dtermLpfHz;
      this.ffFilters[i].hz = this.pids.ffLpfHz;
    }
  }

  reset() {
    this.iterm.fill(0);
    this.outputs.fill(0);
    this.setpoint.fill(0);
    this.assistSetpoint.fill(0);
    this.throttleOverride = null;
    this.prevGyro.fill(0);
    this.prevSp.fill(0);
    for (const f of [...this.rcFilters, ...this.dFilters, ...this.ffFilters]) f.reset(0);
    this.saturated = false;
    this.throttleOut = 0;
  }

  // Rate setpoints (rad/s) for the current mode.
  computeSetpoints(sticks, attitude, out) {
    if (this.mode === 'assist') {
      out[0] = this.assistSetpoint[0];
      out[1] = this.assistSetpoint[1];
      out[2] = this.assistSetpoint[2];
      return;
    }
    const r = this.rates;
    out[2] = rateFor('yaw', sticks.yaw, r) * DEG;
    if (this.mode === 'acro') {
      out[0] = rateFor('roll', sticks.roll, r) * DEG;
      out[1] = rateFor('pitch', sticks.pitch, r) * DEG;
      return;
    }
    // Angle mode: attitude target from sticks, current heading preserved.
    const lim = this.pids.angleLimit * DEG;
    const rollT = sticks.roll * lim;
    const pitchT = sticks.pitch * lim;
    _fwd.set(0, 0, -1).applyQuaternion(attitude);
    _up.set(0, 1, 0).applyQuaternion(attitude);
    let hx = _fwd.x, hz = _fwd.z;
    if (hx * hx + hz * hz < 0.09) {
      const s = _fwd.y > 0 ? -1 : 1;
      hx = s * _up.x; hz = s * _up.z;
    }
    const heading = Math.atan2(-hx, -hz);
    _qDes.setFromAxisAngle(AXIS_Y, heading);
    _qa.setFromAxisAngle(AXIS_X, -pitchT);
    _qDes.multiply(_qa);
    _qa.setFromAxisAngle(AXIS_Z, -rollT);
    _qDes.multiply(_qa);
    _qErr.copy(attitude).invert().multiply(_qDes);
    if (_qErr.w < 0) { _qErr.x = -_qErr.x; _qErr.y = -_qErr.y; _qErr.z = -_qErr.z; _qErr.w = -_qErr.w; }
    const s = Math.sqrt(1 - Math.min(1, _qErr.w * _qErr.w));
    const angle = 2 * Math.acos(Math.min(1, _qErr.w));
    if (s > 1e-6) _v.set(_qErr.x / s, _qErr.y / s, _qErr.z / s).multiplyScalar(angle);
    else _v.set(0, 0, 0);
    const k = this.pids.angleStrength;
    const maxR = this.pids.angleMaxRate * DEG;
    // body error -> pilot axes
    out[0] = Math.max(-maxR, Math.min(maxR, -_v.z * k));
    out[1] = Math.max(-maxR, Math.min(maxR, -_v.x * k));
  }

  // bodyRates: Vector3 angular velocity in body frame (gyro).
  update(sticks, bodyRates, attitude, maxThrustPerMotor, dt) {
    const g = this.gyro;
    g[0] = -bodyRates.z;
    g[1] = -bodyRates.x;
    g[2] = -bodyRates.y;

    if (!this.armed) {
      this.outputs.fill(0);
      this.iterm.fill(0);
      this.throttleOut = 0;
      return this.outputs;
    }

    const sp = this.setpoint;
    this.computeSetpoints(sticks, attitude, sp);

    const thr = this.throttle;
    const tCurve = this.throttleOverride !== null
      ? Math.min(1, Math.max(0, this.throttleOverride))
      : throttleCurve(sticks.throttle, thr.mid, thr.expo) * thr.limit;
    const u = this.throttleOverride !== null ? tCurve : thr.idle + (1 - thr.idle) * tCurve;
    const collective = u * u;            // thrust fraction (thrust ~ rpm^2)
    const idleFrac = thr.idle * thr.idle;
    this.throttleOut = tCurve;

    const axes = ['roll', 'pitch', 'yaw'];
    const alpha = [0, 0, 0];
    const iLimit = this.pids.iLimit;
    // Stop I-term accumulation when sitting on the ground at zero throttle.
    const lowThrottle = this.throttleOverride === null && sticks.throttle < 0.05 && !thr.airmode;
    for (let i = 0; i < 3; i++) {
      const pid = this.pids[axes[i]];
      const spf = this.rcFilters[i].step(sp[i], dt);
      const err = spf - g[i];
      const pTerm = pid.p * err;
      if (!(this.saturated && Math.sign(err) === Math.sign(this.iterm[i])) && !lowThrottle) {
        this.iterm[i] += pid.i * err * dt;
        this.iterm[i] = Math.max(-iLimit, Math.min(iLimit, this.iterm[i]));
      }
      const gyroDeriv = (g[i] - this.prevGyro[i]) / dt;
      this.prevGyro[i] = g[i];
      const dTerm = -pid.d * this.dFilters[i].step(gyroDeriv, dt);
      const spDeriv = (spf - this.prevSp[i]) / dt;
      this.prevSp[i] = spf;
      const ffTerm = pid.ff * this.ffFilters[i].step(spDeriv, dt);
      alpha[i] = pTerm + this.iterm[i] + dTerm + ffTerm;
    }

    // pilot axes -> body torque (N m)
    const I = this.cfg.inertia;
    const tauX = -alpha[1] * I[0];
    const tauY = -alpha[2] * I[1];
    const tauZ = -alpha[0] * I[2];

    // Quad-X mixer in thrust-fraction space.
    const a = this.cfg.motorArm;
    const cq = this.cfg.torqueToThrust;
    const tMax = Math.max(0.1, maxThrustPerMotor);
    const rp = this._rp, yw = this._yaw;
    let rpMin = Infinity, rpMax = -Infinity;
    for (let m = 0; m < 4; m++) {
      const mo = this.cfg.motors[m];
      rp[m] = ((-mo.z * tauX + mo.x * tauZ) / (4 * a * a)) / tMax;
      yw[m] = ((mo.spin * tauY) / (4 * cq)) / tMax;
      if (rp[m] < rpMin) rpMin = rp[m];
      if (rp[m] > rpMax) rpMax = rp[m];
    }
    const span = 1 - idleFrac;
    let saturated = false;
    const rpRange = rpMax - rpMin;
    let rpScale = 1;
    if (rpRange > span) { rpScale = span / rpRange; saturated = true; }
    // Yaw gets whatever authority remains after roll/pitch.
    let mixMin = Infinity, mixMax = -Infinity;
    for (let m = 0; m < 4; m++) {
      rp[m] *= rpScale;
      const v = rp[m] + yw[m];
      if (v < mixMin) mixMin = v;
      if (v > mixMax) mixMax = v;
    }
    let yawScale = 1;
    if (mixMax - mixMin > span) {
      // shrink yaw until total range fits
      let lo = 0, hi = 1;
      for (let it = 0; it < 12; it++) {
        const mid = (lo + hi) / 2;
        let mn = Infinity, mx = -Infinity;
        for (let m = 0; m < 4; m++) { const v = rp[m] + yw[m] * mid; if (v < mn) mn = v; if (v > mx) mx = v; }
        if (mx - mn > span) hi = mid; else lo = mid;
      }
      yawScale = lo;
      saturated = true;
    }
    mixMin = Infinity; mixMax = -Infinity;
    const out = this.outputs;
    for (let m = 0; m < 4; m++) {
      const v = rp[m] + yw[m] * yawScale;
      out[m] = v;
      if (v < mixMin) mixMin = v;
      if (v > mixMax) mixMax = v;
    }
    let base = collective;
    if (base + mixMax > 1) { base = 1 - mixMax; saturated = true; }
    if (base + mixMin < idleFrac) {
      if (thr.airmode) base = idleFrac - mixMin;
      else saturated = true;
    }
    for (let m = 0; m < 4; m++) {
      const f = Math.min(1, Math.max(idleFrac, base + out[m]));
      out[m] = Math.sqrt(f);            // linearize: rpm command ~ sqrt(thrust)
    }
    this.saturated = saturated;
    return out;
  }
}
