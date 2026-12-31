import { KeyboardController, DEFAULT_KEYBOARD } from './KeyboardController.js';

// Unified input: keyboard (first-class), browser Gamepad API (gamepads and USB radios in joystick mode).
// Produces normalized sticks: roll/pitch/yaw in [-1, 1] (+ = roll right / nose down / nose right),
// throttle in [0, 1], plus discrete actions. Each source feeds the same `sticks` contract, so a
// native radio source can be added later without touching the flight controller.
//
// Gamepad pipeline (all in normalized input space, before the flight controller):
//   raw axes -> calibration -> axis convention / inversion -> radial deadzone + remap
//   -> response curve -> per-axis sensitivity -> time-based smoothing
// The master-sensitivity slider writes roll/pitch/yaw together; only the per-axis values are used
// in the pipeline, so no gain is applied twice. Throttle is handled separately: non-centering
// hold mode integrates a stored value, centring mode maps around a midpoint, and radio mode stays
// absolute.

export const ACTIONS = {
  throttleUp: 'Throttle up', throttleDown: 'Throttle down', yawLeft: 'Yaw left', yawRight: 'Yaw right',
  pitchForward: 'Pitch forward', pitchBack: 'Pitch back', rollLeft: 'Roll left', rollRight: 'Roll right',
  precision: 'Precision mode (hold)', reset: 'Reset drone', camera: 'FPV / third person', pause: 'Pause / resume',
  arm: 'Arm / disarm', flightMode: 'Acro / Angle', cameraStyle: 'Third-person style', monitor: 'Input monitor',
  tiltUp: 'Camera tilt +', tiltDown: 'Camera tilt −', osd: 'Toggle OSD', help: 'Show controls', fullscreen: 'Fullscreen',
  returnHome: 'Return home (Normal mode)',
};

// Left hand: throttle/yaw (Mode 2 left stick). Right hand: pitch/roll on the arrow keys (right stick).
export const DEFAULT_KEYS = {
  throttleUp: ['KeyW'], throttleDown: ['KeyS'], yawLeft: ['KeyA'], yawRight: ['KeyD'],
  pitchForward: ['ArrowUp'], pitchBack: ['ArrowDown'], rollLeft: ['ArrowLeft'], rollRight: ['ArrowRight'],
  precision: ['ShiftLeft', 'ShiftRight'], reset: ['KeyR'], camera: ['KeyC'], pause: ['Escape'],
  arm: ['Space'], flightMode: ['KeyM'], cameraStyle: ['KeyV'], monitor: ['KeyI'],
  tiltUp: ['BracketRight'], tiltDown: ['BracketLeft'], osd: ['KeyO'], help: ['KeyH'], fullscreen: ['KeyF'],
  returnHome: ['KeyG'],
};

export const CONTINUOUS = new Set(['pitchForward', 'pitchBack', 'rollLeft', 'rollRight', 'yawLeft', 'yawRight', 'throttleUp', 'throttleDown', 'precision']);

// Response curves operate on a signed normalized input. All three reach 1.0 at full stick, so full
// control authority is preserved; only the shape between centre and the edge changes.
export const CURVES = ['linear', 'gentle', 'smooth'];
export const SMOOTHING_LEGACY = { off: 0, light: 20, moderate: 40, strong: 80 };

export function applyResponseCurve(v, curve) {
  const a = Math.min(1, Math.abs(v));
  if (a === 0) return 0;
  let y;
  if (curve === 'smooth') y = a * (0.4 + 0.6 * a * a);      // 50% stick -> 27.5%
  else if (curve === 'gentle') y = a * (0.7 + 0.3 * a * a);  // 50% stick -> 38.8%
  else y = a;
  return Math.sign(v) * Math.min(1, y);
}

// Radial deadzone with full-range remapping. Direction is preserved; output is continuous at the
// deadzone boundary (0) and reaches the original magnitude at the stick edge.
export function applyRadialDeadzone(x, y, dz) {
  const mag = Math.hypot(x, y);
  if (mag < 1e-6) return [0, 0];
  if (mag <= dz) return [0, 0];
  const outMag = Math.min(1, (mag - dz) / Math.max(1e-6, 1 - dz));
  const k = outMag / mag;
  return [x * k, y * k];
}

// One-dimensional deadzone used for radio throttle axes and single-axis inputs.
export function applyAxisDeadzone(v, dz) {
  const a = Math.abs(v);
  if (a <= dz) return 0;
  return Math.sign(v) * Math.min(1, (a - dz) / Math.max(1e-6, 1 - dz));
}

class Smoother {
  constructor() { this.y = 0; this.ready = false; }
  reset(v = 0) { this.y = v; this.ready = true; }
  step(x, tau, dt) {
    if (tau <= 0 || dt <= 0) { this.y = x; return x; }
    if (!this.ready) { this.y = x; this.ready = true; return x; }
    const k = 1 - Math.exp(-dt / tau);
    this.y += (x - this.y) * k;
    return this.y;
  }
}

export const DEFAULT_GAMEPAD = {
  // axis index + inversion per function; calibration per axis index
  map: {
    roll: { axis: 2, invert: false },
    pitch: { axis: 3, invert: false },
    yaw: { axis: 0, invert: false },
    throttle: { axis: 1, invert: true },
  },
  throttleMode: 'hold',     // 'hold' (non-centering gamepad) | 'spring' (centering) | 'absolute' (radio)
  throttleRate: 0.6,        // throttle units per second at full deflection (hold mode)
  invertThrottle: false,    // logical direction of the throttle stick
  calibration: {},          // axisIndex -> { min, center, max }
  deadzoneLeft: 0.08,
  deadzoneRight: 0.08,
  curve: 'gentle',
  masterSensitivity: 0.35,
  sensitivity: { roll: 0.45, pitch: 0.35, yaw: 0.28, throttle: 0.50 },
  smoothing: 30,            // percent, time-based input filter
  throttleMid: 0.30,
  buttons: { arm: 0, reset: 3, camera: 2, flightMode: 1, pause: 9, cameraStyle: 5, home: 4 },
  armAxis: null,            // radios: AUX channel axis index used as arm switch
  armAxisThreshold: 0.3,
  // legacy fields kept so old saved settings still load; the new pipeline does not use them
  deadzone: 0.08,
  expo: 0,
  rateScale: 1.0,
};

export class InputManager {
  constructor() {
    this.keys = structuredClone(DEFAULT_KEYS);
    this.gamepadCfg = structuredClone(DEFAULT_GAMEPAD);
    this.keyboardCfg = { ...DEFAULT_KEYBOARD };
    this.kbc = new KeyboardController(this.keyboardCfg);
    this.hoverThrottle = 0.3;
    this.pressed = new Set();
    this.sticks = { roll: 0, pitch: 0, yaw: 0, throttle: 0, climb: 0 };
    this.raw = { roll: 0, pitch: 0, yaw: 0, throttle: 0 };
    this.actionQueue = [];
    this.enabled = true;        // flight input enabled (false while menus are open)
    this.captureCallback = null;
    this.activeSource = 'keyboard';
    this.gamepadIndex = null;
    this.gamepadId = '';
    this._prevButtons = [];
    this._armAxisPrev = null;
    this.listeners = new Map();
    this._smooth = { roll: new Smoother(), pitch: new Smoother(), yaw: new Smoother(), throttle: new Smoother(), climb: new Smoother() };
    this._lastT = null;
    // Non-centering throttle: a persistent 0..1 value that only changes while the stick is
    // deflected outside the deadzone. It is never derived from absolute stick position.
    this.throttleValue = 0;
    this._throttleGate = false; // require a centre visit after connect/resume/reset before integrating
    if (typeof this.gamepadCfg.smoothing === 'string') {
      this.gamepadCfg.smoothing = SMOOTHING_LEGACY[this.gamepadCfg.smoothing] ?? 30;
    }
    this._bind();
  }

  on(evt, fn) {
    if (!this.listeners.has(evt)) this.listeners.set(evt, []);
    this.listeners.get(evt).push(fn);
  }

  emit(evt, data) { for (const fn of this.listeners.get(evt) || []) fn(data); }

  _bind() {
    window.addEventListener('keydown', (e) => {
      if (this.captureCallback) {
        e.preventDefault();
        const cb = this.captureCallback;
        this.captureCallback = null;
        cb(e.code);
        return;
      }
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      // leave browser / OS shortcuts (Cmd+R, Ctrl+C, Alt+Tab ...) alone
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const action = this.actionForKey(e.code);
      // only swallow keys while flying; menus keep normal keyboard behaviour (scrolling etc.)
      if (action && this.enabled && action !== 'fullscreen') e.preventDefault();
      if (e.repeat) return;                     // key-repeat never re-triggers reset/camera/etc.
      this.pressed.add(e.code);
      if (action && !CONTINUOUS.has(action)) {
        if (action === 'pause' || this.enabled) this.actionQueue.push(action);
      }
      if (action && CONTINUOUS.has(action) && this.enabled) this.activeSource = 'keyboard';
    });
    window.addEventListener('keyup', (e) => { this.pressed.delete(e.code); });
    // focus loss must never leave keys stuck "down"
    window.addEventListener('blur', () => { this.clearInputs(); this.emit('blur'); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) { this.clearInputs(); this.emit('blur'); } });
    window.addEventListener('gamepadconnected', (e) => {
      if (this.gamepadIndex === null) this._selectGamepad(e.gamepad);
      this.emit('gamepad', { connected: true, id: e.gamepad.id });
    });
    window.addEventListener('gamepaddisconnected', (e) => {
      if (e.gamepad.index === this.gamepadIndex) {
        this.gamepadIndex = null;
        this.gamepadId = '';
        this.activeSource = 'keyboard';
        this._prevButtons = [];
        this._armAxisPrev = null;
        this.clearInputs();
        this.emit('gamepad', { connected: false, id: e.gamepad.id });
      }
    });
  }

  _selectGamepad(gp) {
    this.gamepadIndex = gp.index;
    this.gamepadId = gp.id;
    this._prevButtons = gp.buttons.map((b) => b.pressed);
    // heuristics: radios rarely report the "standard" mapping and expose >= 4 axes
    if (gp.mapping !== 'standard' && !this.gamepadCfg.userMapped) {
      this.gamepadCfg.map = {
        roll: { axis: 0, invert: false }, pitch: { axis: 1, invert: true },
        throttle: { axis: 2, invert: false }, yaw: { axis: 3, invert: false },
      };
      this.gamepadCfg.throttleMode = 'absolute';
      this.gamepadCfg.curve = 'linear';
      this.gamepadCfg.masterSensitivity = 1;
      this.gamepadCfg.sensitivity = { roll: 1, pitch: 1, yaw: 1, throttle: 1 };
      this.gamepadCfg.deadzoneLeft = 0.01;
      this.gamepadCfg.deadzoneRight = 0.01;
      this.gamepadCfg.smoothing = 0;
    }
    this._resetSmoothers();
    this._throttleGate = false;
  }

  actionForKey(code) {
    for (const [action, codes] of Object.entries(this.keys)) if (codes.includes(code)) return action;
    return null;
  }

  rebind(action, code) {
    for (const codes of Object.values(this.keys)) {
      const i = codes.indexOf(code);
      if (i >= 0) codes.splice(i, 1);
    }
    this.keys[action] = [code];
  }

  captureNextKey(cb) { this.captureCallback = cb; }

  get gamepadConnected() { return !!this.getGamepad(); }

  getGamepad() {
    if (this.gamepadIndex === null) {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      for (const p of pads) if (p && p.connected) { this._selectGamepad(p); break; }
      if (this.gamepadIndex === null) return null;
    }
    const gp = navigator.getGamepads()[this.gamepadIndex];
    if (!gp || !gp.connected) {
      this.gamepadIndex = null;
      this.gamepadId = '';
      return null;
    }
    return gp;
  }

  calibratedAxis(gp, index) {
    if (index === null || index === undefined || index >= gp.axes.length) return 0;
    const v = gp.axes[index];
    const c = this.gamepadCfg.calibration[index];
    if (!c) return v;
    if (v >= c.center) return Math.min(1, (v - c.center) / Math.max(1e-3, c.max - c.center));
    return Math.max(-1, (v - c.center) / Math.max(1e-3, c.center - c.min));
  }

  _resetSmoothers() {
    for (const s of Object.values(this._smooth)) s.ready = false;
  }

  // Gains: the master slider writes roll/pitch/yaw together (see UI), and the per-axis sliders
  // fine-tune each axis. Only these per-axis values enter the pipeline, so no gain is applied twice.
  get axisGains() {
    const s = this.gamepadCfg.sensitivity;
    return { roll: s.roll, pitch: s.pitch, yaw: s.yaw, throttle: s.throttle };
  }

  _smoothStep(name, value, dt, scale = 1) {
    const c = this.gamepadCfg;
    const pct = typeof c.smoothing === 'string' ? (SMOOTHING_LEGACY[c.smoothing] ?? 30) : c.smoothing;
    const tau = Math.max(0, Math.min(100, pct)) / 100 * 0.12 * scale;
    return this._smooth[name].step(value, tau, dt);
  }

  // Incremental (non-centering) throttle. Moving the stick away from centre changes the stored
  // throttle at a rate proportional to the deflection; returning to centre stops the change and
  // keeps the current value. A gate prevents a held stick from applying throttle immediately
  // after connect, resume, reset or power-up until the stick has visited the deadzone.
  _integrateThrottle(tRaw, dt) {
    const cfg = this.gamepadCfg;
    const t = cfg.invertThrottle ? -tRaw : tRaw;
    const dz = cfg.deadzoneLeft;
    const a = Math.abs(t);
    if (!this._throttleGate) {
      // A centre visit is required before changing a non-zero stored throttle after resume or
      // reconnect. Starting from a safe zero, a deflected stick may integrate immediately.
      if (a <= dz || this.throttleValue <= 1e-6) this._throttleGate = true;
      else return;
    }
    if (a <= dz) return;
    const defl = Math.min(1, (a - dz) / Math.max(1e-6, 1 - dz));
    const shaped = applyResponseCurve(defl, cfg.curve);
    const rate = Math.max(0.05, cfg.throttleRate || 0.6);
    this.throttleValue = Math.max(0, Math.min(1, this.throttleValue + Math.sign(t) * shaped * rate * dt));
  }

  // Call once per rendered frame.
  update(dt, hoverThrottle, assistAllowed = false) {
    if (hoverThrottle) this.hoverThrottle = hoverThrottle;
    this.assistAllowed = assistAllowed;
    const gp = this.getGamepad();
    let gpActive = false;
    if (gp) {
      const cfg = this.gamepadCfg;
      const read = (fn) => {
        const m = cfg.map[fn];
        let v = this.calibratedAxis(gp, m.axis);
        if (m.invert) v = -v;
        return v;
      };
      const r = read('roll'), p = read('pitch'), y = read('yaw'), t = read('throttle');
      this.raw = { roll: r, pitch: p, yaw: y, throttle: t };
      const moved = Math.abs(r) > 0.25 || Math.abs(p) > 0.25 || Math.abs(y) > 0.25 ||
        (this._lastT !== null && Math.abs(t - this._lastT) > 0.05);
      if (moved) this.activeSource = 'gamepad';
      this._lastT = t;
      gpActive = this.activeSource === 'gamepad';
      if (gpActive && this.enabled) this._applyGamepad(r, p, y, t, dt);
      // buttons (edge-triggered)
      const b = cfg.buttons;
      gp.buttons.forEach((btn, i) => {
        const was = this._prevButtons[i];
        if (btn.pressed && !was) {
          for (const [action, idx] of Object.entries(b)) {
            if (idx === i && (this.enabled || action === 'pause')) this.actionQueue.push(action);
          }
          this.emit('button', i);
        }
        this._prevButtons[i] = btn.pressed;
      });
      if (cfg.armAxis !== null && cfg.armAxis !== undefined) {
        const on = this.calibratedAxis(gp, cfg.armAxis) > cfg.armAxisThreshold;
        if (this._armAxisPrev !== null && on !== this._armAxisPrev && this.enabled) this.actionQueue.push(on ? 'armOn' : 'armOff');
        this._armAxisPrev = on;
      }
    }

    if (!gpActive) this._updateKeyboard(dt);
    if (!this.enabled) {
      // While menus/pause are open nothing may reach the flight controller. Keyboard throttle is
      // kept inside KeyboardController and restored on the next enabled update.
      this.sticks.roll = this.sticks.pitch = this.sticks.yaw = this.sticks.throttle = this.sticks.climb = 0;
    }
    return this.sticks;
  }

  // Pure shaping stage: raw pilot-space axes (in) -> commands (out). Exposed so the controller
  // visualisation uses exactly the same maths as the flight pipeline.
  processAxes(r, p, y, tRaw) {
    const cfg = this.gamepadCfg;
    const gains = this.axisGains;
    const dL = cfg.deadzoneLeft, dR = cfg.deadzoneRight;
    const t = cfg.invertThrottle ? -tRaw : tRaw;
    let roll, pitch, yaw, throttle, climb;
    [roll, pitch] = applyRadialDeadzone(r, p, dR);
    roll = applyResponseCurve(roll, cfg.curve) * gains.roll;
    pitch = applyResponseCurve(-pitch, cfg.curve) * gains.pitch;
    if (cfg.throttleMode === 'hold') {
      // Non-centering: the stored throttle is the command; the stick only changes it over time.
      yaw = applyResponseCurve(applyAxisDeadzone(y, dL), cfg.curve) * gains.yaw;
      climb = applyResponseCurve(applyAxisDeadzone(t, dL), cfg.curve) * gains.throttle;
      throttle = this.throttleValue;
    } else if (cfg.throttleMode === 'absolute') {
      yaw = applyResponseCurve(applyAxisDeadzone(y, dL), cfg.curve) * gains.yaw;
      const t01 = Math.min(1, Math.max(0, (t + 1) / 2));
      const hover = Math.min(0.9, Math.max(0.1, this.hoverThrottle));
      const dev = t01 >= hover ? (t01 - hover) / (1 - hover) : (t01 - hover) / Math.max(0.05, hover);
      climb = applyResponseCurve(dev, cfg.curve) * gains.throttle;
      throttle = t01;
    } else {
      let tt;
      [yaw, tt] = applyRadialDeadzone(y, t, dL);
      yaw = applyResponseCurve(yaw, cfg.curve) * gains.yaw;
      const curved = applyResponseCurve(tt, cfg.curve);
      climb = curved * gains.throttle;
      const mid = cfg.throttleMid;
      throttle = climb >= 0 ? mid + climb * (1 - mid) : mid + climb * mid;
    }
    return {
      roll: Math.max(-1, Math.min(1, roll)),
      pitch: Math.max(-1, Math.min(1, pitch)),
      yaw: Math.max(-1, Math.min(1, yaw)),
      throttle: Math.max(0, Math.min(1, throttle)),
      climb: Math.max(-1, Math.min(1, climb)),
    };
  }

  _applyGamepad(r, p, y, t, dt) {
    const cfg = this.gamepadCfg;
    if (cfg.throttleMode === 'hold') this._integrateThrottle(t, dt);
    const out = this.processAxes(r, p, y, t);
    this.sticks.roll = Math.max(-1, Math.min(1, this._smoothStep('roll', out.roll, dt)));
    this.sticks.pitch = Math.max(-1, Math.min(1, this._smoothStep('pitch', out.pitch, dt)));
    this.sticks.yaw = Math.max(-1, Math.min(1, this._smoothStep('yaw', out.yaw, dt, 1.4)));
    // Hold mode is already integrated over time; don't filter the persistent value again.
    this.sticks.throttle = cfg.throttleMode === 'hold' ? out.throttle : Math.max(0, Math.min(1, this._smoothStep('throttle', out.throttle, dt, 1.5)));
    this.sticks.climb = Math.max(-1, Math.min(1, this._smoothStep('climb', out.climb, dt, 1.2)));
  }

  isHeld(action) { return (this.keys[action] || []).some((k) => this.pressed.has(k)); }

  _updateKeyboard(dt) {
    const held = {};
    for (const a of CONTINUOUS) held[a] = this.enabled && this.isHeld(a);
    const c = this.kbc.update(held, dt, { hoverThrottle: this.hoverThrottle, assistAllowed: this.assistAllowed });
    this.sticks.roll = c.roll;
    this.sticks.pitch = c.pitch;
    this.sticks.yaw = c.yaw;
    this.sticks.throttle = c.throttle;
    // Centred climb command for Normal Drone Mode: the persistent keyboard throttle is treated
    // relative to the simulated hover throttle, so mid-range throttle means "hold altitude".
    const hover = Math.min(0.9, Math.max(0.1, this.hoverThrottle));
    const dev = c.throttle >= hover ? (c.throttle - hover) / (1 - hover) : (c.throttle - hover) / Math.max(0.05, hover);
    this.sticks.climb = Math.max(-1, Math.min(1, dev));
    this.raw = { roll: this.kbc.target.roll, pitch: this.kbc.target.pitch, yaw: this.kbc.target.yaw, throttle: this.kbc.throttleRaw };
  }

  get precisionActive() { return this.activeSource === 'keyboard' && this.kbc.precisionActive; }

  configureKeyboard(cfg) {
    Object.assign(this.keyboardCfg, cfg);
    this.kbc.configure(this.keyboardCfg);
  }

  // Clear held keys and directional commands (pause, focus loss, hidden tab). Throttle is kept,
  // but non-centering throttle requires a centre visit before it changes again.
  clearInputs() {
    this.pressed.clear();
    this.kbc.clearDirectional();
    this.sticks.roll = this.sticks.pitch = this.sticks.yaw = this.sticks.throttle = 0;
    this.sticks.climb = 0;
    this._throttleGate = false;
    this._resetSmoothers();
  }

  // Full reset (new session / drone reset / disarm): throttle back to a safe zero as well.
  resetThrottle() {
    this.pressed.clear();
    this.kbc.reset();
    this.throttleValue = 0;
    this._throttleGate = false;
    this.sticks.roll = this.sticks.pitch = this.sticks.yaw = this.sticks.throttle = this.sticks.climb = 0;
    this._resetSmoothers();
  }

  consumeActions() {
    const a = this.actionQueue;
    this.actionQueue = [];
    return a;
  }

  // --- calibration wizard support ---
  startCalibration() {
    const gp = this.getGamepad();
    if (!gp) return false;
    this._cal = gp.axes.map((v) => ({ min: v, max: v, center: v }));
    return true;
  }

  sampleCalibration() {
    const gp = this.getGamepad();
    if (!gp || !this._cal) return null;
    gp.axes.forEach((v, i) => { const c = this._cal[i]; if (c) { c.min = Math.min(c.min, v); c.max = Math.max(c.max, v); } });
    return this._cal;
  }

  finishCalibration(centerSnapshot) {
    if (!this._cal) return;
    const gp = this.getGamepad();
    this._cal.forEach((c, i) => {
      if (c.max - c.min > 0.3) {
        const center = centerSnapshot ? centerSnapshot[i] : (gp ? gp.axes[i] : 0);
        this.gamepadCfg.calibration[i] = { min: c.min, max: c.max, center };
      }
    });
    this._cal = null;
  }

  // Detect which axis moved most from a baseline (for "move the roll stick right" mapping steps).
  detectAxis(baseline) {
    const gp = this.getGamepad();
    if (!gp) return null;
    let best = -1, bestD = 0.35, sign = 1;
    gp.axes.forEach((v, i) => {
      const d = v - (baseline[i] ?? 0);
      if (Math.abs(d) > bestD) { bestD = Math.abs(d); best = i; sign = Math.sign(d); }
    });
    return best >= 0 ? { axis: best, sign } : null;
  }

  snapshotAxes() {
    const gp = this.getGamepad();
    return gp ? gp.axes.slice() : [];
  }
}
