import { Vector3, Quaternion } from 'three';
import { buildDroneConfig } from './DroneConfig.js';
import { DronePhysics } from './DronePhysics.js';
import { MotorSystem } from './MotorSystem.js';
import { FlightController } from './FlightController.js';
import { NormalAssist } from './NormalAssist.js';
import { Battery } from './Battery.js';

// Fixed-timestep simulation of one drone. Rendering reads the interpolated
// state; nothing here depends on the renderer or the camera.

export const SIM_HZ = 1000;
export const SIM_DT = 1 / SIM_HZ;

export const CRASH_PROFILES = {
  realistic: { frame: 7.0, prop: 5.5 },
  forgiving: { frame: 12.0, prop: 10.0 },
  off: { frame: Infinity, prop: Infinity },
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Simulation {
  constructor(presetId = 'freestyle6s', overrides = {}) {
    this.cfg = buildDroneConfig(presetId, overrides);
    this.physics = new DronePhysics(this.cfg);
    this.motors = new MotorSystem(this.cfg);
    this.fc = new FlightController(this.cfg);
    this.assist = new NormalAssist(this.cfg);
    this.battery = new Battery(this.cfg);
    this.collision = null;
    this.droneMode = 'fpv'; // 'fpv' | 'normal'
    this.sticks = { roll: 0, pitch: 0, yaw: 0, throttle: 0, climb: 0 };
    this.home = new Vector3();
    this.crashProfile = 'realistic';
    this.crashed = false;
    this.crashInfo = null;
    this.time = 0;
    this.flightTime = 0;
    this.listeners = new Map();
    this.stepHooks = [];
    this.prevPosition = new Vector3();
    this.prevQuaternion = new Quaternion();
    this.spawn = { position: new Vector3(0, 0.05, 0), quaternion: new Quaternion() };
    this.rng = mulberry32(1337);
    this.windBase = new Vector3();
    this.gustStrength = 0;
    this._gust = new Vector3();
    this._gustTarget = new Vector3();
    this._contactCooldown = 0;
    this.lastImpact = null;
    this.maxG = 0;
    this.reset();
  }

  setConfig(presetId, overrides) {
    this.cfg = buildDroneConfig(presetId, overrides);
    this.physics.configure(this.cfg);
    this.motors.configure(this.cfg);
    this.fc.configure(this.cfg);
    this.assist.configure();
    this.assist.setConfig(this.cfg);
    this.battery.configure(this.cfg);
  }

  setHome(p) { this.home.copy(p); this.assist.setHome(p); }

  setDroneMode(mode) {
    this.droneMode = mode === 'normal' ? 'normal' : 'fpv';
    this.fc.throttleOverride = null;
    if (this.droneMode === 'normal') {
      this.assist.reset(this.physics.position);
      this.assist.setHome(this.home);
      this.fc.mode = 'assist';
    } else if (this.fc.mode === 'assist') {
      this.fc.mode = 'acro';
    }
  }

  on(evt, fn) {
    if (!this.listeners.has(evt)) this.listeners.set(evt, []);
    this.listeners.get(evt).push(fn);
    return () => { const a = this.listeners.get(evt); a.splice(a.indexOf(fn), 1); };
  }

  emit(evt, data) {
    const a = this.listeners.get(evt);
    if (a) for (const fn of a.slice()) fn(data);
  }

  setSpawn(position, yaw = 0) {
    this.spawn.position.copy(position);
    this.spawn.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), yaw);
  }

  // Full reset: no leftover velocities, rotor speeds, integrators or crash state.
  reset({ keepBattery = false } = {}) {
    this.physics.reset(this.spawn.position, this.spawn.quaternion);
    this.motors.reset();
    this.fc.reset();
    this.fc.armed = false;
    if (!keepBattery) this.battery.reset(1);
    this.crashed = false;
    this.crashInfo = null;
    this.flightTime = 0;
    this.maxG = 0;
    if (this.droneMode === 'normal') {
      this.assist.reset(this.physics.position);
      this.assist.setHome(this.home);
      this.fc.mode = 'assist';
    }
    this.fc.throttleOverride = null;
    this.prevPosition.copy(this.physics.position);
    this.prevQuaternion.copy(this.physics.quaternion);
    this.emit('reset', {});
  }

  arm() {
    if (this.crashed || this.fc.armed) return false;
    this.fc.armed = true;
    this.fc.reset();
    if (this.droneMode === 'normal') {
      this.assist.reset(this.physics.position);
      this.assist.setHome(this.home);
      this.fc.mode = 'assist';
    }
    this.emit('arm', {});
    return true;
  }

  disarm(reason = 'switch') {
    if (!this.fc.armed) return;
    this.fc.armed = false;
    this.emit('disarm', { reason });
  }

  setWind(base, gust) {
    this.windBase.copy(base);
    this.gustStrength = gust;
  }

  // Advance exactly one fixed step.
  step() {
    const dt = SIM_DT;
    const ph = this.physics;
    this.prevPosition.copy(ph.position);
    this.prevQuaternion.copy(ph.quaternion);

    // wind gusts: slowly wandering random target
    if (this.gustStrength > 0) {
      if (this.rng() < dt * 0.7) {
        this._gustTarget.set(this.rng() * 2 - 1, (this.rng() * 2 - 1) * 0.3, this.rng() * 2 - 1).multiplyScalar(this.gustStrength);
      }
      this._gust.lerp(this._gustTarget, dt * 1.5);
    }
    ph.wind.copy(this.windBase).add(this._gust);

    const tMax = this.cfg.kThrust * Math.pow(this.motors.omegaMaxAt(this.battery.voltage), 2);
    let outputs;
    if (this.droneMode === 'normal') {
      this.fc.mode = 'assist';
      if (this.fc.armed) this.assist.update(this.sticks, ph, dt, this.fc);
      else this.fc.throttleOverride = null;
      outputs = this.fc.update(this.sticks, ph.omega, ph.quaternion, tMax, dt);
      if (this.assist.landed && this.fc.armed) this.disarm('landed');
    } else {
      outputs = this.fc.update(this.sticks, ph.omega, ph.quaternion, tMax, dt);
    }
    ph.updateEfficiency(this.motors);
    const current = this.motors.step(outputs, this.battery.voltage, ph.efficiency, dt);
    this.battery.step(current, dt);
    const contacts = ph.step(this.motors, dt, this.collision, this.rng);
    if (contacts.length) this._handleContacts(contacts);

    this.time += dt;
    if (this.fc.armed) this.flightTime += dt;
    const g = ph.acceleration.length() / 9.81;
    if (g > this.maxG) this.maxG = g;
    if (this._contactCooldown > 0) this._contactCooldown -= dt;
    for (let i = 0; i < this.stepHooks.length; i++) this.stepHooks[i](this.prevPosition, ph.position, this);
  }

  _handleContacts(contacts) {
    const prof = CRASH_PROFILES[this.crashProfile] || CRASH_PROFILES.realistic;
    let worst = null;
    for (const c of contacts) {
      if (c.soft) {
        if (c.speed > 3 && this._contactCooldown <= 0) {
          this.emit('brush', c);
          this._contactCooldown = 0.25;
        }
        continue;
      }
      if (!worst || c.speed > worst.speed) worst = c;
    }
    if (!worst) return;
    const limit = worst.kind === 'prop' ? prof.prop : prof.frame;
    const major = worst.speed > limit;
    if (major && !this.crashed && this.fc.armed) {
      this.crashed = true;
      this.crashInfo = { speed: worst.speed, material: worst.material, point: worst.point, time: this.time };
      this.disarm('crash');
      this.emit('crash', this.crashInfo);
    }
    if (worst.speed > 0.6 && this._contactCooldown <= 0) {
      this.lastImpact = worst;
      this.emit('impact', { ...worst, major });
      this._contactCooldown = 0.08;
    }
  }

  // Ground height under the drone (for ground effect and landing detection); call once per frame.
  updateGroundProbe() {
    if (!this.collision) { this.physics.groundDistance = Infinity; return; }
    const p = this.physics.position;
    const down = Simulation._down;
    const d = this.collision.raycast(p, down, 1.0);
    this.physics.groundDistance = d;
  }

  get altitude() { return this.physics.position.y; }
  get speed() { return this.physics.velocity.length(); }
}
Simulation._down = new Vector3(0, -1, 0);
