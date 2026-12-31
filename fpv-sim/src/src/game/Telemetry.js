import * as THREE from 'three';

// Converts simulation state into displayable telemetry. Nothing here is decorative:
// every field is computed from the simulation, battery, controller and link model.

const _e = new THREE.Euler();
const _fwd = new THREE.Vector3();

export class Telemetry {
  constructor(sim) {
    this.sim = sim;
    this.link = 1;
    this.home = new THREE.Vector3();
    this._linkTarget = 1;
    this._probeTimer = 0;
    this._dir = new THREE.Vector3();
    this.snapshot = {};
  }

  setHome(p) { this.home.copy(p); }

  // Video/RC link model: distance falloff plus attenuation through solid obstacles between
  // the pilot position and the drone (sampled a few times per second).
  updateLink(dt, collision, maxRange = 1600) {
    const p = this.sim.physics.position;
    this._probeTimer -= dt;
    if (this._probeTimer <= 0 && collision) {
      this._probeTimer = 0.12;
      const d = p.distanceTo(this.home);
      let q = 1 - Math.pow(Math.min(1, d / maxRange), 2) * 0.8;
      // count up to 3 walls between pilot and drone
      let origin = this.home.clone();
      let walls = 0;
      this._dir.copy(p).sub(origin);
      let remaining = this._dir.length();
      if (remaining > 0.1) {
        this._dir.divideScalar(remaining);
        for (let i = 0; i < 3 && remaining > 0.5; i++) {
          const hit = collision.raycast(origin, this._dir, remaining - 0.3);
          if (!isFinite(hit)) break;
          walls++;
          origin.addScaledVector(this._dir, hit + 0.6);
          remaining -= hit + 0.6;
        }
      }
      // each solid obstacle costs roughly a few dB; a digital link survives one or two walls at short range
      q *= Math.pow(0.8, walls);
      this._linkTarget = Math.max(0.02, Math.min(1, q));
    }
    this.link += (this._linkTarget - this.link) * Math.min(1, dt * 3);
    return this.link;
  }

  update(extra) {
    const sim = this.sim, ph = sim.physics, b = sim.battery;
    _e.setFromQuaternion(ph.quaternion, 'YXZ');
    _fwd.set(0, 0, -1).applyQuaternion(ph.quaternion);
    let heading = Math.atan2(_fwd.x, -_fwd.z) * 180 / Math.PI; // 0 = north (-z), 90 = east (+x)
    if (heading < 0) heading += 360;
    const s = this.snapshot;
    s.armed = sim.fc.armed;
    s.crashed = sim.crashed;
    s.droneMode = sim.droneMode;
    s.assistState = sim.droneMode === 'normal' ? sim.assist.state : null;
    s.mode = sim.droneMode === 'normal' ? 'NORMAL' : sim.fc.mode === 'acro' ? 'ACRO' : 'ANGLE';
    s.airmode = sim.fc.throttle.airmode;
    s.flightTime = sim.flightTime;
    s.voltage = b.voltage;
    s.cellVoltage = b.minCellVoltage;
    s.batteryPct = b.percent;
    s.mAh = b.mAhUsed;
    s.current = b.current;
    s.speedKmh = ph.velocity.length() * 3.6;
    s.altitude = ph.position.y - (extra.groundHeight ?? 0);
    s.heading = heading;
    s.pitch = (_e.x * 180) / Math.PI;
    s.roll = (-_e.z * 180) / Math.PI;
    s.throttle = sim.sticks.throttle;
    s.sticks = sim.sticks;
    s.link = this.link;
    s.armHint = extra.armHint || 'THROTTLE UP TO ARM';
    s.rpm = sim.motors.averageRpm;
    s.g = ph.acceleration.length() / 9.81;
    return s;
  }
}
