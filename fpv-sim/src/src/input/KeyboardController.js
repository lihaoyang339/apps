// Keyboard command shaping (pure logic, no DOM). Converts which keys are held into
// normalized channel commands:  throttle 0..1, yaw/pitch/roll -1..1
// (+ = nose right / nose down (pitch forward) / roll right).
//
// Shaping is time-based (exponential approach with time constants, so the result does
// not depend on frame rate) and lives entirely before the flight controller: it never
// touches attitude, velocity or any other physics state.

export const DEFAULT_KEYBOARD = {
  pitchSensitivity: 0.75,   // max |command| when a key is held (fraction of full stick)
  rollSensitivity: 0.75,
  yawSensitivity: 0.7,
  smoothing: 0.09,          // s, press time constant for pitch/roll/yaw (0 = instant)
  releaseSmoothing: 0.06,   // s, return-to-neutral time constant
  yawSmoothing: 0.12,       // s, yaw is usually slower on real sticks
  throttleRate: 0.55,       // throttle units per second at full ramp
  throttleRampTime: 0.35,   // s to reach full rate while held (tap = fine step)
  throttleCurve: 0.0,       // 0 = linear, >0 = finer control at low throttle (expo)
  precision: 0.45,          // multiplier on pitch/roll/yaw while Shift is held
  precisionBlend: 0.12,     // s, smooth transition in/out of precision mode
  invertPitch: false,
  invertRoll: false,
  invertYaw: false,
  hoverAssist: false,       // optional beginner aid (Angle mode only): throttle springs to hover when released
  instantReset: false,      // reset while airborne without confirmation
  showMonitor: false,       // live input monitor
};

const approach = (value, target, tau, dt) => (tau <= 0 ? target : value + (target - value) * (1 - Math.exp(-dt / tau)));

export class KeyboardController {
  constructor(settings = {}) {
    this.s = { ...DEFAULT_KEYBOARD, ...settings };
    this.reset();
  }

  configure(settings) { Object.assign(this.s, settings); }

  reset() {
    this.cmd = { throttle: 0, yaw: 0, pitch: 0, roll: 0 };
    this.target = { yaw: 0, pitch: 0, roll: 0 };
    this.throttleRaw = 0;     // linear accumulator before the throttle curve
    this.holdTime = 0;
    this.precisionGain = 1;
    this.precisionActive = false;
  }

  // Directional commands return to neutral (used on pause / focus loss); throttle is kept,
  // like a radio's throttle stick that stays where the pilot left it.
  clearDirectional() {
    this.cmd.yaw = this.cmd.pitch = this.cmd.roll = 0;
    this.target.yaw = this.target.pitch = this.target.roll = 0;
    this.holdTime = 0;
    this.precisionActive = false;
    this.precisionGain = 1;
  }

  setThrottle(v) {
    this.throttleRaw = Math.min(1, Math.max(0, v));
    this.cmd.throttle = this._curve(this.throttleRaw);
  }

  _curve(t) {
    const e = this.s.throttleCurve;
    return e > 0 ? t * (1 - e) + t * t * t * e : t;
  }

  // held: { throttleUp, throttleDown, yawLeft, yawRight, pitchForward, pitchBack, rollLeft, rollRight, precision }
  // opts: { hoverThrottle, assistAllowed }
  update(held, dt, opts = {}) {
    const s = this.s;
    this.precisionActive = !!held.precision;
    this.precisionGain = approach(this.precisionGain, held.precision ? s.precision : 1, s.precisionBlend, dt);
    const axis = (pos, neg) => (held[pos] ? 1 : 0) - (held[neg] ? 1 : 0);
    const raw = {
      pitch: axis('pitchForward', 'pitchBack') * (s.invertPitch ? -1 : 1),
      roll: axis('rollRight', 'rollLeft') * (s.invertRoll ? -1 : 1),
      yaw: axis('yawRight', 'yawLeft') * (s.invertYaw ? -1 : 1),
    };
    const sens = { pitch: s.pitchSensitivity, roll: s.rollSensitivity, yaw: s.yawSensitivity };
    for (const k of ['pitch', 'roll', 'yaw']) {
      const tgt = raw[k] * sens[k];
      this.target[k] = tgt;
      const pressTau = k === 'yaw' ? s.yawSmoothing : s.smoothing;
      const releasing = Math.abs(tgt) < Math.abs(this._base(k));
      const base = approach(this._base(k), tgt, releasing ? s.releaseSmoothing : pressTau, dt);
      this[`_b_${k}`] = Math.abs(base) < 1e-3 ? 0 : base; // snap tiny residuals to neutral
      this.cmd[k] = Math.max(-1, Math.min(1, this[`_b_${k}`] * this.precisionGain));
    }
    // throttle: progressive ramp while held, value is kept when released
    const dir = (held.throttleUp ? 1 : 0) - (held.throttleDown ? 1 : 0);
    if (dir !== 0) {
      this.holdTime += dt;
      const ramp = s.throttleRampTime > 0 ? Math.min(1, 0.2 + 0.8 * (this.holdTime / s.throttleRampTime)) : 1;
      this.throttleRaw = Math.min(1, Math.max(0, this.throttleRaw + dir * s.throttleRate * ramp * dt));
    } else {
      this.holdTime = 0;
      if (s.hoverAssist && opts.assistAllowed && opts.hoverThrottle && this.throttleRaw > 0.02) {
        this.throttleRaw = approach(this.throttleRaw, opts.hoverThrottle, 0.4, dt);
      }
    }
    this.cmd.throttle = this._curve(this.throttleRaw);
    return this.cmd;
  }

  _base(k) { return this[`_b_${k}`] || 0; }
}
