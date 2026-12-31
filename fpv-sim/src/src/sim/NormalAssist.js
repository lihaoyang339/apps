import { Euler, Quaternion, Vector3 } from 'three';

// Assisted flight controller for Normal Drone Mode. It sits between the pilot's normalized
// stick commands and the existing rate controller / mixer:
//
//   sticks -> velocity command (or position-hold command)
//          -> horizontal acceleration -> desired tilt (roll/pitch)
//          -> attitude error -> body-rate setpoints
//   sticks.climb -> vertical velocity target -> collective thrust (altitude hold)
//
// Hovering and position holding are closed-loop behaviours: the controller commands attitude
// and thrust, and the rigid-body simulation still integrates every force. Nothing here writes
// the drone's position.

const DEG = Math.PI / 180;
const G = 9.81;

export const DEFAULT_ASSIST = {
  altHold: true,
  posHold: true,
  maxSpeed: 8.0,      // m/s horizontal
  maxPitch: 30,       // deg, nose up/down limit
  maxRoll: 30,        // deg, left/right bank limit
  maxClimb: 2.5,      // m/s vertical stick command
  maxYawRate: 90,     // deg/s at full yaw stick
};

const _qDes = new Quaternion();
const _qErr = new Quaternion();
const _qa = new Quaternion();
const _euler = new Euler();
const _v = new Vector3();
const _fwd = new Vector3();
const _right = new Vector3();
const _vDes = new Vector3();
const _err = new Vector3();
const _posErr = new Vector3();
const AXIS_X = new Vector3(1, 0, 0);
const AXIS_Y = new Vector3(0, 1, 0);
const AXIS_Z = new Vector3(0, 0, 1);

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const wrapAngle = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

export class NormalAssist {
  constructor(cfg) {
    this.cfg = cfg;
    this.options = { ...DEFAULT_ASSIST };
    this.home = new Vector3();
    this.holdPos = new Vector3();
    this.posInt = new Vector3();
    this.reset();
  }

  configure(options = {}) {
    this.options = { ...this.options, ...options };
    // migrate the earlier single maxTilt setting
    if (options.maxTilt !== undefined && options.maxPitch === undefined && options.maxRoll === undefined) {
      this.options.maxPitch = options.maxTilt;
      this.options.maxRoll = options.maxTilt;
    }
    this.options.maxSpeed = clamp(this.options.maxSpeed, 1, 20);
    this.options.maxPitch = clamp(this.options.maxPitch, 5, 60);
    this.options.maxRoll = clamp(this.options.maxRoll, 5, 60);
    this.options.maxClimb = clamp(this.options.maxClimb, 0.5, 6);
  }

  setConfig(cfg) { this.cfg = cfg; }

  setHome(p) { this.home.copy(p); }

  reset(position = null, velocity = null) {
    if (position) this.home.copy(position);
    this.holdPos.copy(position || this.home);
    this.posInt.set(0, 0, 0);
    this.vInt = 0;
    this.holdActive = false;
    this.wasInput = false;
    this.rth = 'off';
    this.landed = false;
    this.tiltPitch = 0;
    this.tiltRoll = 0;
    this.yawRate = 0;
    this.throttleU = null;
    this.state = 'altHold';
  }

  requestRTH() {
    this.rth = 'return';
    this.landed = false;
    this.holdActive = false;
  }

  cancelRTH() {
    if (this.rth === 'off') return false;
    this.rth = 'off';
    this.landed = false;
    return true;
  }

  // Called once per fixed simulation step while armed and in Normal Drone Mode.
  // Writes fc.assistSetpoint (rad/s, pilot axes) and fc.throttleOverride (u, or null).
  update(sticks, ph, dt, fc) {
    const o = this.options;
    const cfg = this.cfg;
    const onGround = ph.groundDistance < 0.12;
    const pos = ph.position;
    const vel = ph.velocity;

    // heading and level body axes
    _euler.setFromQuaternion(ph.quaternion, 'YXZ');
    const heading = _euler.y;
    _fwd.set(-Math.sin(heading), 0, -Math.cos(heading));
    _right.set(Math.cos(heading), 0, -Math.sin(heading));

    const inputActive = Math.hypot(sticks.pitch, sticks.roll) > 0.02;
    if (this.rth !== 'off' && inputActive) this.cancelRTH();

    // ---------------- vertical ----------------
    const climbCmd = Number.isFinite(sticks.climb) ? sticks.climb : 0;
    let vzDes = 0;
    let override = null;
    if (this.rth === 'return') {
      const targetAlt = this.home.y + 6;
      vzDes = pos.y < targetAlt - 0.3 ? Math.min(1.6, o.maxClimb) : 0;
    } else if (this.rth === 'land') {
      vzDes = -Math.min(1.2, o.maxClimb);
    } else if (o.altHold) {
      vzDes = climbCmd * o.maxClimb;
      if (Math.abs(vzDes) < 0.08) vzDes = 0;
      // On the ground with no climb command, keep the motors at idle instead of lifting off.
      if (onGround && vzDes <= 0.02) vzDes = null;
      if (onGround && vzDes === null) this.vInt = 0;
    }

    if (o.altHold || this.rth !== 'off') {
      if (vzDes !== null) {
        const ev = vzDes - vel.y;
        this.vInt += ev * dt * 0.45;
        this.vInt = clamp(this.vInt, -0.45, 0.5);
        const up = _v.set(0, 1, 0).applyQuaternion(ph.quaternion).y;
        const hoverFrac = cfg.hoverThrustFraction / Math.max(0.55, up);
        const factor = 1 + 0.85 * clamp(ev, -1.8, 1.8) + this.vInt;
        const thrustFrac = clamp(hoverFrac * factor, 0.002, 0.98);
        override = Math.sqrt(thrustFrac);
      } else {
        this.vInt = 0;
        override = fc.throttle.idle;
      }
    }
    this.throttleU = override;

    // ---------------- horizontal ----------------
    _vDes.set(0, 0, 0);
    if (this.rth === 'return' || this.rth === 'land') {
      _posErr.set(this.home.x - pos.x, 0, this.home.z - pos.z);
      const dist = _posErr.length();
      if (this.rth === 'return') {
        if (dist < 1.3) this.rth = 'land';
        else {
          const speed = Math.min(o.maxSpeed * 0.8, Math.max(0.4, dist * 0.7));
          _vDes.copy(_posErr).multiplyScalar(speed / dist);
        }
      }
      this.holdActive = false;
      this.posInt.set(0, 0, 0);
      // face home while returning; pilot +yaw turns right (heading decreases), so the rate sign
      // is inverted relative to the heading error. A deadband and a moderate cap avoid oscillation
      // across the ±180° wrap (which would saturate the mixer and add thrust).
      if (this.rth === 'land') {
        this.yawRate = 0;
      } else {
        const err = wrapAngle(Math.atan2(pos.x - this.home.x, pos.z - this.home.z) - heading);
        this.yawRate = Math.abs(err) < 0.04 ? 0 : -clamp(err * 0.9, -0.8, 0.8);
      }
    } else if (inputActive) {
      this.wasInput = true;
      this.holdActive = false;
      this.posInt.set(0, 0, 0);
      _vDes.copy(_fwd).multiplyScalar(sticks.pitch * o.maxSpeed)
        .addScaledVector(_right, sticks.roll * o.maxSpeed);
    } else {
      const speed = Math.hypot(vel.x, vel.z);
      if (this.wasInput || this.holdActive) {
        // Brake first, then capture the hover point once the drone has slowed down.
        if (!this.holdActive && speed < 0.35) {
          this.holdActive = true;
          this.holdPos.set(pos.x, pos.y, pos.z);
          this.posInt.set(0, 0, 0);
        }
      }
      if (this.holdActive && o.posHold) {
        _posErr.set(this.holdPos.x - pos.x, 0, this.holdPos.z - pos.z);
        if (_posErr.length() > 4) _posErr.setLength(4); // re-capture if pushed far (collision / wind gust)
        this.posInt.addScaledVector(_posErr, dt * 0.22);
        this.posInt.clampLength(0, 1.8);
        _vDes.copy(_posErr).multiplyScalar(0.9).add(this.posInt);
        if (_vDes.length() > o.maxSpeed * 0.5) _vDes.setLength(o.maxSpeed * 0.5);
      }
      // posHold disabled: desired horizontal velocity is zero -> active braking only
      this.yawRate = sticks.yaw * o.maxYawRate * DEG;
    }
    if (this.rth === 'off' && inputActive) this.yawRate = sticks.yaw * o.maxYawRate * DEG;

    _err.set(_vDes.x - vel.x, 0, _vDes.z - vel.z);
    let aFwd = _err.dot(_fwd) * 3.0;
    let aRight = _err.dot(_right) * 3.0;
    const maxPitchRad = o.maxPitch * DEG;
    const maxRollRad = o.maxRoll * DEG;
    aFwd = clamp(aFwd, -G * Math.tan(maxPitchRad), G * Math.tan(maxPitchRad));
    aRight = clamp(aRight, -G * Math.tan(maxRollRad), G * Math.tan(maxRollRad));

    const pitchDes = clamp(Math.atan2(aFwd, G), -maxPitchRad, maxPitchRad);
    const rollDes = clamp(Math.atan2(aRight, G), -maxRollRad, maxRollRad);
    const kTilt = 1 - Math.exp(-dt / 0.09);
    this.tiltPitch += (pitchDes - this.tiltPitch) * kTilt;
    this.tiltRoll += (rollDes - this.tiltRoll) * kTilt;

    // desired attitude (heading held), then attitude error -> body-rate setpoints
    _qDes.setFromAxisAngle(AXIS_Y, heading);
    _qa.setFromAxisAngle(AXIS_X, -this.tiltPitch);
    _qDes.multiply(_qa);
    _qa.setFromAxisAngle(AXIS_Z, -this.tiltRoll);
    _qDes.multiply(_qa);
    _qErr.copy(ph.quaternion).invert().multiply(_qDes);
    if (_qErr.w < 0) { _qErr.x = -_qErr.x; _qErr.y = -_qErr.y; _qErr.z = -_qErr.z; _qErr.w = -_qErr.w; }
    const s = Math.sqrt(Math.max(0, 1 - Math.min(1, _qErr.w * _qErr.w)));
    const angle = 2 * Math.acos(Math.min(1, _qErr.w));
    if (s > 1e-6) _v.set(_qErr.x / s, _qErr.y / s, _qErr.z / s).multiplyScalar(angle);
    else _v.set(0, 0, 0);
    const k = 8.5;
    const maxRate = 300 * DEG;
    let pitchRate = clamp(-_v.x * k, -maxRate, maxRate);
    let rollRate = clamp(-_v.z * k, -maxRate, maxRate);
    // Hard safety: never command further rotation past the configured pitch/roll limit, even if
    // an external impulse (collision, gust) has already pushed the airframe beyond it. Pitch and
    // roll are measured from body axes so they are independent of heading.
    _v.set(0, 0, -1).applyQuaternion(ph.quaternion);
    const actualPitch = Math.asin(clamp(-_v.y, -1, 1));  // + = nose down
    _v.set(1, 0, 0).applyQuaternion(ph.quaternion);
    const actualRoll = Math.asin(clamp(-_v.y, -1, 1));   // + = roll right
    if (actualPitch > maxPitchRad && pitchRate > 0) pitchRate = 0;
    if (actualPitch < -maxPitchRad && pitchRate < 0) pitchRate = 0;
    if (actualRoll > maxRollRad && rollRate > 0) rollRate = 0;
    if (actualRoll < -maxRollRad && rollRate < 0) rollRate = 0;
    fc.assistSetpoint[0] = rollRate;
    fc.assistSetpoint[1] = pitchRate;
    fc.assistSetpoint[2] = clamp(this.yawRate, -maxRate, maxRate);
    fc.throttleOverride = override;

    // landing completion for return-to-home
    if (this.rth === 'land') {
      this.state = 'landing';
      if (onGround && Math.hypot(vel.x, vel.y, vel.z) < 0.45) this.landed = true;
    } else if (this.rth === 'return') this.state = 'returning';
    else if (!o.altHold) this.state = 'manual';
    else if (o.posHold && this.holdActive) this.state = 'posHold';
    else this.state = 'altHold';
    return this.state;
  }
}
