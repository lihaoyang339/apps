import { DEFAULT_RATES } from '../sim/Rates.js';
import { DEFAULT_PIDS, DEFAULT_THROTTLE } from '../sim/FlightController.js';
import { DEFAULT_KEYS, DEFAULT_GAMEPAD } from '../input/InputManager.js';
import { DEFAULT_KEYBOARD } from '../input/KeyboardController.js';
import { QUALITY_PRESETS } from '../render/RenderSystem.js';

// Persistent settings and records (localStorage, versioned, defensive against corrupt data).

const KEY = 'fpvsim.settings.v2';
const RECORDS = 'fpvsim.records.v1';
// Bumped when a default changes in a way that should also reach saved configurations.
const REV = 3;

export const DEFAULT_SETTINGS = {
  rev: REV,
  language: 'en',
  environment: 'industrial',
  drone: { preset: 'freestyle6s', mass: null, maxThrustPerMotor: null, capacityAh: null, propColor: '#5a1f86' },
  flight: {
    mode: 'acro', airmode: true, crash: 'realistic', wind: 'light', resetBattery: true,
    droneMode: 'fpv', // 'fpv' | 'normal'
    assist: { altHold: true, posHold: true, maxSpeed: 8.0, maxPitch: 30, maxRoll: 30, maxClimb: 2.5 },
  },
  rates: structuredClone(DEFAULT_RATES),
  pids: structuredClone(DEFAULT_PIDS),
  throttle: { ...DEFAULT_THROTTLE },
  camera: {
    fov: 120, tilt: 30, distortion: 0.18, profile: 'analog', vibration: 0.5, noise: true,
    vignette: 0.22, chromatic: 0.3, sensorNoise: 0.45, exposureShutter: true,
    // analog video link: VTX power (mW), receiver distance from the map (0 = at the launch point)
    vtxPower: 1600, linkDistance: 2000, scanlines: 0.5, analogColor: true,
    chaseDistance: 1.6, chaseHeight: 0.45, chaseAngle: 8, thirdStyle: 'chase', chaseFov: 70,
  },
  graphics: { preset: 'high', ...structuredClone(QUALITY_PRESETS.high), upscaleFilter: 'bicubic', sharpness: 0.2, toneMapping: 0, exposureComp: 0, autoExposure: true, showFps: false },
  audio: { master: 0.8, motors: 0.8, environment: 0.6, ui: 0.6 },
  osd: { enabled: true, battery: true, voltage: true, timer: true, mode: true, speed: true, altitude: true, heading: true, horizon: true, link: true, warnings: true, sticks: false, crosshair: true, throttleGauge: true },
  input: { keys: structuredClone(DEFAULT_KEYS), gamepad: structuredClone(DEFAULT_GAMEPAD), keyboard: { ...DEFAULT_KEYBOARD } },
};

function deepMerge(base, over) {
  if (Array.isArray(base)) return Array.isArray(over) ? over.slice() : base.slice();
  if (typeof base !== 'object' || base === null) return over === undefined ? base : over;
  const out = { ...base };
  if (over && typeof over === 'object') for (const k of Object.keys(over)) {
    out[k] = k in base ? deepMerge(base[k], over[k]) : over[k];
  }
  return out;
}

function readJSON(key) {
  try {
    const s = localStorage.getItem(key);
    return s ? JSON.parse(s) : null;
  } catch { return null; }
}

function writeJSON(key, v) {
  try { localStorage.setItem(key, JSON.stringify(v)); return true; } catch { return false; }
}

export class Settings {
  constructor() {
    const saved = readJSON(KEY) || {};
    this.data = deepMerge(structuredClone(DEFAULT_SETTINGS), saved);
    // v2 stored smoothing as a named preset; the controller now uses a 0–100 % value.
    const gp = this.data.input.gamepad;
    if (typeof gp.smoothing === 'string') gp.smoothing = { off: 0, light: 20, moderate: 30, strong: 70 }[gp.smoothing] ?? 30;
    // The old default was a centring throttle. Migrate configurations that were never explicitly
    // customised to the non-centering (hold) throttle recommended for Xbox controllers.
    if (!gp.userMapped && !gp.throttleModeUserSet && gp.throttleMode === 'spring') gp.throttleMode = 'hold';
    // RCAS default lowered (0.35 -> 0.2): stronger sharpening read as a cheap post effect.
    if (this.data.graphics.sharpness === 0.35) this.data.graphics.sharpness = 0.2;
    // rev 3: Acro is the flight mode everywhere (no keyboard Angle fallback), analog video by default.
    if ((saved.rev || 0) < 3) { this.data.flight.mode = 'acro'; this.data.camera.profile = 'analog'; }
    if (saved.rev !== REV) { this.data.rev = REV; if (Object.keys(saved).length) this.save(); }
    this.records = readJSON(RECORDS) || {};
    this.listeners = [];
  }

  get(path) { return path.split('.').reduce((o, k) => (o ? o[k] : undefined), this.data); }

  set(path, value) {
    const keys = path.split('.');
    let o = this.data;
    for (let i = 0; i < keys.length - 1; i++) o = o[keys[i]] ??= {};
    o[keys[keys.length - 1]] = value;
    this.save();
    for (const fn of this.listeners) fn(path, value);
  }

  onChange(fn) { this.listeners.push(fn); }

  save() { writeJSON(KEY, this.data); }

  resetSection(section) {
    this.data[section] = structuredClone(DEFAULT_SETTINGS[section]);
    this.save();
    for (const fn of this.listeners) fn(section, this.data[section]);
  }

  // ---- records ----
  best(key) { return this.records[key] || null; }

  submit(key, record) {
    const prev = this.records[key];
    if (!prev || record.time < prev.time) {
      this.records[key] = { ...record, date: new Date().toISOString() };
      writeJSON(RECORDS, this.records);
      return true;
    }
    return false;
  }

  bestLap(key) { return this.records['lap:' + key] || null; }
  submitLap(key, time) { return this.submit('lap:' + key, { time }); }

  saveGhost(key, ghost) { try { localStorage.setItem('fpvsim.ghost.' + key, JSON.stringify(ghost)); } catch { /* quota */ } }
  loadGhost(key) { return readJSON('fpvsim.ghost.' + key); }
}
