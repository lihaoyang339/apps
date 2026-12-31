import { ENVIRONMENT_INFO } from '../world/EnvironmentManager.js';
import { DRONE_PRESETS } from '../sim/DroneConfig.js';
import { DEFAULT_KEYBOARD } from '../input/KeyboardController.js';
import { QUALITY_PRESETS } from '../render/RenderSystem.js';
import { EXERCISES } from '../game/TrainingManager.js';
import { fmtLap } from '../hud/OSD.js';
import { maxRateFor } from '../sim/Rates.js';
import { DEFAULT_ASSIST } from '../sim/NormalAssist.js';
import {
  t, getLanguage, LANGUAGES, actionLabel, exerciseName, exerciseBrief,
  envName, envSubtitle, envDesc, presetLabel,
} from '../i18n/I18n.js';

// DOM-based menus. Restrained, keyboard/mouse driven; never touches flight state directly.
// All visible text comes from the central i18n dictionary.

export function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'html') e.innerHTML = v;
    else if (v !== false && v !== null && v !== undefined) e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
  return e;
}

const KEY_LABELS = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', BracketLeft: '[', BracketRight: ']', Escape: 'Esc', Backquote: '`', Minus: '-', Equal: '=', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\' };
const keyName = (code) => {
  if (!code) return '—';
  const fixed = { Space: 'key.space', ShiftLeft: 'key.shift', ShiftRight: 'key.rshift', Enter: 'key.enter', Tab: 'key.tab' }[code];
  if (fixed) return t(fixed);
  return KEY_LABELS[code] || code.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Numpad/, 'Num ');
};

const pct = (v) => `${Math.round(v * 100)}%`;
const ms = (v) => `${Math.round(v * 1000)} ms`;
const signed = (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}`;

export class UI {
  constructor(app) {
    this.app = app;
    this.root = document.getElementById('ui');
    this.hud = document.getElementById('hud');
    this.screen = null;
    this.panel = null;
    this.activePanel = null;
    this._stickTimer = null;
    this._wizardTick = null;
    this._results = null;
    this._helpVisible = false;
    this._helpKeys = null;
    this._buildHud();
  }

  clear() {
    this.root.innerHTML = '';
    this.screen = null;
    if (this._stickTimer) { cancelAnimationFrame(this._stickTimer); this._stickTimer = null; }
    this._wizardTick = null;
  }

  click() { this.app.audio.ui(); }

  refreshLanguage() {
    // A toast from before the switch would otherwise mix languages for a second.
    this.hudToast.classList.remove('show');
    if (this.screen === 'menu') this.showMenu(this.activePanel);
    else if (this.screen === 'pause') this.showPause();
    else if (this.screen === 'results' && this._results) this.showResults(this._results.r, this._results.title);
    if (this._helpVisible) this.showHelp(true, this._helpKeys || this.app.input.keys);
  }

  languageSeg() {
    const wrap = el('div', { class: 'seg lang-seg' });
    for (const l of LANGUAGES) {
      const b = el('button', { class: getLanguage() === l.id ? 'on' : '' }, l.label);
      b.addEventListener('click', () => { this.click(); this.app.setLanguagePreference(l.id); });
      wrap.append(b);
    }
    return wrap;
  }

  // ---------------- controls ----------------
  slider(label, value, min, max, step, onInput, fmt = (v) => v, hint = null) {
    const out = el('output', {}, fmt(value));
    const input = el('input', { type: 'range', min, max, step, value });
    input.addEventListener('input', () => { const v = parseFloat(input.value); out.textContent = fmt(v); onInput(v); });
    const row = el('div', { class: 'row' }, el('label', {}, label), input, out, hint ? el('div', { class: 'hint' }, hint) : null);
    row._input = input;
    row._output = out;
    row._fmt = fmt;
    return row;
  }

  select(label, value, options, onChange, hint = null) {
    const s = el('select', {}, ...options.map(([v, text]) => el('option', { value: v, selected: String(v) === String(value) }, text)));
    s.addEventListener('change', () => { this.click(); onChange(s.value); });
    return el('div', { class: 'row two' }, el('label', {}, label), s, hint ? el('div', { class: 'hint' }, hint) : null);
  }

  toggle(label, value, onChange, hint = null) {
    const b = el('button', { class: 'toggle' + (value ? ' on' : ''), 'aria-pressed': value ? 'true' : 'false' });
    b.addEventListener('click', () => { const on = !b.classList.contains('on'); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); this.click(); onChange(on); });
    return el('div', { class: 'row two' }, el('label', {}, label), el('div', {}, b), hint ? el('div', { class: 'hint' }, hint) : null);
  }

  seg(label, value, options, onChange) {
    const wrap = el('div', { class: 'seg' });
    for (const [v, text] of options) {
      const b = el('button', { class: String(v) === String(value) ? 'on' : '' }, text);
      b.addEventListener('click', () => { [...wrap.children].forEach((c) => c.classList.remove('on')); b.classList.add('on'); this.click(); onChange(v); });
      wrap.append(b);
    }
    return el('div', { class: 'row two' }, el('label', {}, label), el('div', {}, wrap));
  }

  // ---------------- main menu ----------------
  showMenu(active = null) {
    this.clear();
    this.activePanel = active || null;
    const app = this.app;
    const env = ENVIRONMENT_INFO.find((e) => e.id === app.settings.get('environment'));
    const modeName = app.settings.get('flight.droneMode') === 'normal' ? t('common.normalMode') : t('common.fpvMode');
    const item = (id, label, sub, fn, primary = false) => {
      const b = el('button', { class: 'menu-item' + (active === id ? ' active' : '') + (primary ? ' primary' : '') }, label, sub ? el('small', {}, sub) : null);
      b.addEventListener('click', () => { this.click(); fn(); });
      return b;
    };
    const side = el('div', { class: 'menu-side' },
      el('div', { class: 'brand' }, el('span', { class: 'brand-mark' }), 'FPV', el('span', { class: 'brand-thin' }, 'SIM')),
      el('div', { class: 'menu-env' }, env ? `${envName(env.id)} · ${envSubtitle(env.id)}` : ''),
      el('div', { class: 'menu-lang' }, el('span', {}, t('common.language')), this.languageSeg()),
      el('div', { class: 'menu-group-label' }, t('menu.fly')),
      item('free', t('menu.freeFlight'), t('menu.freeFlightSub'), () => this.showMenu('free'), true),
      item('race', t('menu.racing'), t('menu.racingSub'), () => this.showMenu('race')),
      item('tt', t('menu.timeTrial'), t('menu.timeTrialSub'), () => this.showMenu('tt')),
      item('train', t('menu.training'), t('menu.trainingSub'), () => this.showMenu('train')),
      item('mode', t('menu.flightModes'), modeName, () => this.showMenu('mode')),
      el('div', { class: 'menu-group-label' }, t('menu.setup')),
      item('env', t('menu.environment'), env ? envName(env.id) : '', () => this.showMenu('env')),
      item('drone', t('menu.droneSetup'), t('menu.droneSetupSub'), () => this.showMenu('drone')),
      item('controller', t('menu.controllerSetup'), app.input.gamepadId ? t('common.connected') : t('common.keyboard'), () => this.showMenu('controller')),
      item('tuning', t('menu.controllerTuning'), t('menu.controllerTuningSub'), () => this.showMenu('tuning')),
      item('controls', t('menu.keyboardControls'), t('menu.keyboardControlsSub'), () => this.showMenu('controls')),
      item('graphics', t('menu.graphics'), this.graphicsPresetLabel(app.settings.get('graphics.preset')), () => this.showMenu('graphics')),
      item('audio', t('menu.audio'), '', () => this.showMenu('audio')),
      item('credits', t('menu.credits'), '', () => this.showMenu('credits')),
      el('div', { class: 'menu-foot' }, t('menu.footSticks'), el('br'), t('menu.footOther')),
    );
    const menu = el('div', { class: 'menu' }, side);
    const panels = {
      free: () => this.panelFree(), race: () => this.panelRace('race'), tt: () => this.panelRace('tt'), train: () => this.panelTraining(),
      mode: () => this.panelModes(), env: () => this.panelEnv(), drone: () => this.panelDrone(), controller: () => this.panelController(),
      tuning: () => this.panelTuning(), controls: () => this.panelControls(), graphics: () => this.panelGraphics(),
      audio: () => this.panelAudio(), credits: () => this.panelCredits(),
    };
    if (active && panels[active]) menu.append(panels[active]());
    this.root.append(menu);
    this.screen = 'menu';
  }

  graphicsPresetLabel(id) {
    return ['low', 'medium', 'high', 'ultra', 'custom'].includes(id) ? t('common.' + id) : id;
  }

  panelWrap(title, subtitle, body, actions = null) {
    return el('div', { class: 'panel' },
      el('div', { class: 'panel-head' }, el('div', {}, el('h2', {}, title), subtitle ? el('p', {}, subtitle) : null)),
      el('div', { class: 'panel-body' }, body),
      actions ? el('div', { class: 'panel-actions' }, actions) : null);
  }

  panelFree() {
    const app = this.app;
    const info = app.env.info;
    const normal = app.settings.get('flight.droneMode') === 'normal';
    let spawn = 0;
    const cards = el('div', { class: 'cards' });
    (info?.spawns || []).forEach((s, i) => {
      const c = el('button', { class: 'card' + (i === 0 ? ' on' : '') }, el('h3', {}, s.name), el('p', {}, t('free.spawnN', { n: i + 1 })));
      c.addEventListener('click', () => { spawn = i; [...cards.children].forEach((x) => x.classList.remove('on')); c.classList.add('on'); this.click(); });
      cards.append(c);
    });
    const changeMode = el('button', { class: 'btn small' }, t('menu.flightModes'));
    changeMode.addEventListener('click', () => { this.click(); this.showMenu('mode'); });
    const body = el('div', {},
      el('div', { class: 'section-title' }, t('free.spawn')), cards,
      el('div', { class: 'section-title' }, t('free.session')),
      el('div', { class: 'row two' }, el('label', {}, t('menu.flightModes')),
        el('div', { class: 'mode-inline' }, el('span', { class: 'status-pill ok' }, normal ? t('common.normalMode') : t('common.fpvMode')), changeMode)),
      normal ? null : this.seg(t('free.flightMode'), app.settings.get('flight.mode'), [['auto', t('common.auto')], ['acro', t('free.acro')], ['angle', t('free.angle')]], (v) => app.settings.set('flight.mode', v)),
      this.seg(t('free.crash'), app.settings.get('flight.crash'), [['realistic', t('free.realistic')], ['forgiving', t('free.forgiving')], ['off', t('common.off')]], (v) => app.settings.set('flight.crash', v)),
      this.seg(t('free.wind'), app.settings.get('flight.wind'), [['off', t('common.off')], ['light', t('free.light')], ['moderate', t('free.moderate')], ['strong', t('free.strong')]], (v) => app.settings.set('flight.wind', v)),
      normal
        ? el('p', { class: 'hint', style: 'font-size:12px;color:var(--muted);margin-top:14px' }, t('modes.normalDesc'))
        : el('p', { class: 'hint', style: 'font-size:12px;color:var(--muted);margin-top:14px' }, t('free.autoHint')),
    );
    const go = el('button', { class: 'btn accent' }, t('common.fly'));
    go.addEventListener('click', () => { this.click(); app.startSession({ mode: 'free', spawn }); });
    return this.panelWrap(t('free.title'), info ? envName(info.id) : '', body, go);
  }

  panelRace(kind) {
    const app = this.app;
    const isRace = kind === 'race';
    const envId = isRace ? 'race' : app.settings.get('environment');
    let laps = 3;
    let course = envId;
    const best = (key) => { const b = app.settings.best(key); return b ? fmtLap(b.time) : '—'; };
    const ttOptions = [['industrial', t('race.courseIndustrial')], ['race', t('race.courseBrookfield')]];
    if (!isRace && !ttOptions.some(([v]) => v === course)) course = 'industrial';
    const body = el('div', {},
      isRace ? el('div', {},
        el('div', { class: 'section-title' }, t('race.circuit')),
        el('p', { style: 'font-size:13px;color:var(--muted);margin:0 0 8px' }, t('race.description')),
        this.seg(t('race.laps'), laps, [[1, '1'], [3, '3'], [5, '5']], (v) => { laps = +v; }),
        el('div', { class: 'row two' }, el('label', {}, t('race.personalBest3')), el('div', { style: 'font-family:var(--mono);font-size:13px' }, best('race:race:3'))),
        el('div', { class: 'row two' }, el('label', {}, t('race.bestLap')), el('div', { style: 'font-family:var(--mono);font-size:13px' }, app.settings.bestLap('race:race:3') ? fmtLap(app.settings.bestLap('race:race:3').time) : '—')),
      ) : el('div', {},
        el('div', { class: 'section-title' }, t('race.course')),
        this.select(t('race.course'), course, ttOptions, (v) => { course = v; }),
        el('div', { class: 'row two' }, el('label', {}, t('race.bestIndustrial')), el('div', { style: 'font-family:var(--mono);font-size:13px' }, best('tt:industrial'))),
        el('div', { class: 'row two' }, el('label', {}, t('race.bestBrookfield')), el('div', { style: 'font-family:var(--mono);font-size:13px' }, best('tt:race'))),
        el('p', { style: 'font-size:12px;color:var(--muted)' }, t('race.ghostNote')),
      ),
      this.seg(t('free.flightMode'), app.settings.get('flight.mode'), [['auto', t('common.auto')], ['acro', t('free.acro')], ['angle', t('free.angle')]], (v) => app.settings.set('flight.mode', v)),
      el('p', { style: 'font-size:12px;color:var(--muted);margin-top:10px' }, t('race.fpvOnly')),
    );
    const go = el('button', { class: 'btn accent' }, isRace ? t('race.startRace') : t('race.startRun'));
    go.addEventListener('click', () => { this.click(); app.startSession(isRace ? { mode: 'race', env: 'race', laps } : { mode: 'tt', env: course }); });
    return this.panelWrap(isRace ? t('race.title') : t('race.ttTitle'), isRace ? t('race.sub') : t('race.ttSub'), body, go);
  }

  panelTraining() {
    const app = this.app;
    const done = app.settings.records.training || {};
    const cards = el('div', { class: 'cards' });
    const fm = app.settings.get('flight.mode');
    EXERCISES.forEach((ex, i) => {
      const mode = fm === 'auto' ? ex.mode : fm;
      const c = el('button', { class: 'card' }, el('h3', {}, `${i + 1}. ${exerciseName(ex.id)}`), el('p', {}, exerciseBrief(ex.id)),
        el('div', { class: 'meta' }, mode === 'acro' ? t('training.acro') : t('training.angle'), done[ex.id] ? el('span', { class: 'done' }, '  ✓ ' + t('training.completed')) : ''));
      c.addEventListener('click', () => { this.click(); app.startSession({ mode: 'train', env: 'race', exercise: ex.id }); });
      cards.append(c);
    });
    return this.panelWrap(t('training.title'), t('training.subtitle'), cards);
  }

  panelModes() {
    const app = this.app;
    const S = app.settings;
    const current = S.get('flight.droneMode');
    const choose = (id) => {
      S.set('flight.droneMode', id);
      this.showMenu('mode');
    };
    const modeCard = (id, name, desc) => {
      const c = el('button', { class: 'card mode-card' + (current === id ? ' on' : '') },
        el('div', { class: 'mode-card-head' }, el('h3', {}, name), current === id ? el('span', { class: 'status-pill ok' }, t('modes.selected')) : null),
        el('p', {}, desc),
        el('div', { class: 'meta' }, id === 'normal' ? t('modes.normalMeta') : t('modes.fpvMeta')));
      c.addEventListener('click', () => { this.click(); choose(id); });
      return c;
    };
    const assist = S.get('flight.assist');
    const setAssist = (key, v) => { const a = { ...S.get('flight.assist'), [key]: v }; S.set('flight.assist', a); app.applyAssistSettings(); };
    const assistBody = el('div', {},
      el('div', { class: 'section-title' }, t('modes.assistTitle')),
      this.toggle(t('modes.altHold'), assist.altHold, (v) => setAssist('altHold', v), t('modes.altHoldHint')),
      this.toggle(t('modes.posHold'), assist.posHold, (v) => setAssist('posHold', v), t('modes.posHoldHint')),
      el('p', { style: 'font-size:11px;color:var(--dim);margin:2px 0 8px' }, t('modes.rthHint')),
      this.slider(t('modes.maxSpeed'), assist.maxSpeed, 2, 15, 0.5, (v) => setAssist('maxSpeed', v), (v) => `${v.toFixed(1)} m/s`),
      this.slider(t('modes.maxPitch'), assist.maxPitch ?? assist.maxTilt ?? 30, 10, 45, 1, (v) => setAssist('maxPitch', v), (v) => `${v}°`),
      this.slider(t('modes.maxRoll'), assist.maxRoll ?? assist.maxTilt ?? 30, 10, 45, 1, (v) => setAssist('maxRoll', v), (v) => `${v}°`),
      this.slider(t('modes.maxClimb'), assist.maxClimb, 1, 5, 0.1, (v) => setAssist('maxClimb', v), (v) => `${v.toFixed(1)} m/s`),
    );
    const reset = el('button', { class: 'btn small' }, t('modes.resetAssist'));
    reset.addEventListener('click', () => { this.click(); S.set('flight.assist', structuredClone(DEFAULT_ASSIST)); app.applyAssistSettings(); this.showMenu('mode'); });
    const body = el('div', {},
      el('div', { class: 'mode-cards' },
        modeCard('fpv', t('modes.fpvName'), t('modes.fpvDesc')),
        modeCard('normal', t('modes.normalName'), t('modes.normalDesc'))),
      el('p', { style: 'font-size:12px;color:var(--muted);margin-top:12px' }, t('modes.freeOnly')),
      current === 'normal' ? assistBody : null,
    );
    return this.panelWrap(t('modes.title'), t('modes.subtitle'), body, reset);
  }

  panelEnv() {
    const app = this.app;
    const cards = el('div', { class: 'cards' });
    for (const e of ENVIRONMENT_INFO) {
      const c = el('button', { class: 'card' + (app.settings.get('environment') === e.id ? ' on' : '') }, el('h3', {}, envName(e.id)), el('p', {}, envSubtitle(e.id)), el('div', { class: 'meta' }, envDesc(e.id)));
      c.addEventListener('click', async () => { this.click(); app.settings.set('environment', e.id); await app.loadEnvironment(e.id); this.showMenu('env'); });
      cards.append(c);
    }
    return this.panelWrap(t('env.title'), t('env.subtitle'), cards);
  }

  panelDrone() {
    const app = this.app, S = app.settings;
    const d = S.get('drone');
    const preset = DRONE_PRESETS[d.preset];
    const apply = () => app.applyDroneSettings();
    const rates = S.get('rates');
    const axisName = { roll: t('drone.roll'), pitch: t('drone.pitch'), yaw: t('drone.yaw') };
    const rateMax = (axis) => `${Math.round(maxRateFor(axis, rates))}°/s`;
    const rateBlock = (axis) => el('div', {},
      this.slider(t('drone.centre', { axis: axisName[axis] }), rates[axis].center, 30, 400, 5, (v) => { rates[axis].center = v; S.set('rates', rates); apply(); }, (v) => `${v}°/s`),
      this.slider(t('drone.maxRate', { axis: axisName[axis] }), rates[axis].max, 200, 1800, 10, (v) => { rates[axis].max = v; S.set('rates', rates); apply(); }, (v) => `${v}°/s`),
      this.slider(t('drone.expo', { axis: axisName[axis] }), rates[axis].expo, 0, 1, 0.01, (v) => { rates[axis].expo = v; S.set('rates', rates); apply(); }, (v) => v.toFixed(2)),
    );
    const pids = S.get('pids');
    const pidRow = (axis, label) => el('div', {},
      this.slider(`${label} P`, pids[axis].p, 10, 140, 1, (v) => { pids[axis].p = v; S.set('pids', pids); apply(); }, (v) => v),
      this.slider(`${label} I`, pids[axis].i, 0, 150, 1, (v) => { pids[axis].i = v; S.set('pids', pids); apply(); }, (v) => v),
      this.slider(`${label} D`, pids[axis].d, 0, 2, 0.01, (v) => { pids[axis].d = v; S.set('pids', pids); apply(); }, (v) => v.toFixed(2)),
      this.slider(`${label} FF`, pids[axis].ff, 0, 1.5, 0.01, (v) => { pids[axis].ff = v; S.set('pids', pids); apply(); }, (v) => v.toFixed(2)),
    );
    const thr = S.get('throttle');
    const body = el('div', {},
      el('div', { class: 'section-title' }, t('drone.airframe')),
      this.select(t('drone.preset'), d.preset, Object.keys(DRONE_PRESETS).map((k) => [k, presetLabel(k)]), (v) => { S.set('drone', { ...d, preset: v, mass: null, maxThrustPerMotor: null, capacityAh: null }); apply(); this.showMenu('drone'); }),
      this.slider(t('drone.weight'), d.mass ?? preset.mass, 0.35, 1.1, 0.01, (v) => { S.set('drone.mass', v); apply(); }, (v) => `${Math.round(v * 1000)} g`),
      this.slider(t('drone.maxThrust'), d.maxThrustPerMotor ?? preset.maxThrustPerMotor, 8, 24, 0.1, (v) => { S.set('drone.maxThrustPerMotor', v); apply(); }, (v) => `${(v / 9.81).toFixed(2)} kgf`),
      this.slider(t('drone.capacity'), d.capacityAh ?? preset.capacityAh, 0.65, 2.0, 0.05, (v) => { S.set('drone.capacityAh', v); apply(); }, (v) => `${Math.round(v * 1000)} mAh`),
      this.select(t('drone.propColour'), d.propColor, [['#5a1f86', t('drone.purple')], ['#d4591c', t('drone.orange')], ['#1c6fd4', t('drone.blue')], ['#c9c9c4', t('drone.clear')], ['#1b1b1d', t('drone.black')]], (v) => { S.set('drone.propColor', v); apply(); }),
      el('div', { class: 'section-title' }, t('drone.fpvCamera')),
      this.slider(t('drone.uptilt'), S.get('camera.tilt'), 0, 70, 1, (v) => { S.set('camera.tilt', v); app.applyCameraSettings(); }, (v) => `${v}°`),
      this.slider(t('drone.fov'), S.get('camera.fov'), 80, 150, 1, (v) => { S.set('camera.fov', v); app.applyCameraSettings(); }, (v) => `${v}°`),
      this.slider(t('drone.distortion'), S.get('camera.distortion'), 0, 0.6, 0.01, (v) => { S.set('camera.distortion', v); app.applyCameraSettings(); }, (v) => v.toFixed(2), t('drone.distortionHint')),
      this.seg(t('drone.videoLink'), S.get('camera.profile'), [['analog', t('drone.analogVideo')], ['digital', t('drone.digital')], ['clean', t('drone.clean')]], (v) => { S.set('camera.profile', v); app.applyCameraSettings(); }),
      this.seg(t('drone.vtxPower'), S.get('camera.vtxPower'), [[25, '25 mW'], [200, '200 mW'], [600, '600 mW'], [1600, '1.6 W']], (v) => { S.set('camera.vtxPower', +v); app.applyCameraSettings(); }),
      this.seg(t('drone.receiver'), S.get('camera.linkDistance'), [[0, t('drone.rxLocal')], [2000, t('drone.rxRemote', { km: 2 })], [5000, t('drone.rxRemote', { km: 5 })]], (v) => { S.set('camera.linkDistance', +v); app.applyCameraSettings(); }),
      el('p', { style: 'font-size:11px;color:var(--dim);margin:0 0 6px' }, t('drone.linkHint')),
      this.slider(t('drone.scanlines'), S.get('camera.scanlines') ?? 0.5, 0, 1, 0.01, (v) => { S.set('camera.scanlines', v); app.applyCameraSettings(); }, (v) => v.toFixed(2)),
      this.seg(t('drone.cameraColour'), S.get('camera.analogColor') === false ? 'mono' : 'colour', [['colour', t('drone.colour')], ['mono', t('drone.mono')]], (v) => { S.set('camera.analogColor', v === 'colour'); app.applyCameraSettings(); }),
      this.slider(t('drone.vibration'), S.get('camera.vibration'), 0, 1, 0.05, (v) => { S.set('camera.vibration', v); app.applyCameraSettings(); }, (v) => v.toFixed(2)),
      this.slider(t('drone.vignette'), S.get('camera.vignette') ?? 0.22, 0, 0.8, 0.01, (v) => { S.set('camera.vignette', v); app.applyCameraSettings(); }, (v) => v.toFixed(2)),
      this.slider(t('drone.chromatic'), S.get('camera.chromatic') ?? 0.3, 0, 1, 0.01, (v) => { S.set('camera.chromatic', v); app.applyCameraSettings(); }, (v) => v.toFixed(2), t('drone.chromaticHint')),
      this.slider(t('drone.sensorNoise'), S.get('camera.sensorNoise') ?? 0.45, 0, 1, 0.01, (v) => { S.set('camera.sensorNoise', v); app.applyCameraSettings(); }, (v) => v.toFixed(2), t('drone.sensorNoiseHint')),
      this.toggle(t('drone.exposureShutter'), S.get('camera.exposureShutter') !== false, (v) => { S.set('camera.exposureShutter', v); app.applyCameraSettings(); }, t('drone.exposureShutterHint')),
      el('div', { class: 'section-title' }, t('drone.thirdPerson')),
      this.seg(t('drone.style'), S.get('camera.thirdStyle'), [['chase', t('styles.chase')], ['orbit', t('styles.orbit')], ['cinematic', t('styles.cinematic')], ['los', t('styles.los')]], (v) => { S.set('camera.thirdStyle', v); app.applyCameraSettings(); }),
      this.slider(t('drone.followDistance'), S.get('camera.chaseDistance'), 0.6, 6, 0.05, (v) => { S.set('camera.chaseDistance', v); app.applyCameraSettings(); }, (v) => `${v.toFixed(2)} m`),
      this.slider(t('drone.followHeight'), S.get('camera.chaseHeight'), 0, 2.5, 0.05, (v) => { S.set('camera.chaseHeight', v); app.applyCameraSettings(); }, (v) => `${v.toFixed(2)} m`),
      this.slider(t('drone.viewingAngle'), S.get('camera.chaseAngle'), -10, 40, 1, (v) => { S.set('camera.chaseAngle', v); app.applyCameraSettings(); }, (v) => `${v}°`),
      el('div', { class: 'section-title' }, t('drone.rates')),
      el('p', { style: 'font-size:11px;color:var(--dim);margin:0 0 6px' }, t('drone.rateSummary', { roll: rateMax('roll'), pitch: rateMax('pitch'), yaw: rateMax('yaw') })),
      rateBlock('roll'), rateBlock('pitch'), rateBlock('yaw'),
      el('div', { class: 'section-title' }, t('drone.throttle')),
      this.slider(t('drone.throttleMid'), thr.mid, 0.2, 0.8, 0.01, (v) => { thr.mid = v; S.set('throttle', thr); apply(); }, (v) => v.toFixed(2)),
      this.slider(t('drone.throttleExpo'), thr.expo, 0, 1, 0.01, (v) => { thr.expo = v; S.set('throttle', thr); apply(); }, (v) => v.toFixed(2)),
      this.slider(t('drone.throttleLimit'), thr.limit, 0.5, 1, 0.01, (v) => { thr.limit = v; S.set('throttle', thr); apply(); }, pct),
      this.toggle(t('drone.airmode'), S.get('flight.airmode'), (v) => { S.set('flight.airmode', v); apply(); }, t('drone.airmodeHint')),
      el('div', { class: 'section-title' }, t('drone.pid')),
      el('p', { style: 'font-size:11px;color:var(--dim);margin:0 0 6px' }, t('drone.pidHint')),
      pidRow('roll', t('drone.roll')), pidRow('pitch', t('drone.pitch')), pidRow('yaw', t('drone.yaw')),
      this.slider(t('drone.angleStrength'), pids.angleStrength, 2, 16, 0.1, (v) => { pids.angleStrength = v; S.set('pids', pids); apply(); }, (v) => v.toFixed(1)),
      this.slider(t('drone.angleLimit'), pids.angleLimit, 20, 80, 1, (v) => { pids.angleLimit = v; S.set('pids', pids); apply(); }, (v) => `${v}°`),
    );
    const reset = el('button', { class: 'btn' }, t('common.resetDefaults'));
    reset.addEventListener('click', () => { for (const s of ['drone', 'rates', 'pids', 'throttle']) S.resetSection(s); apply(); this.showMenu('drone'); });
    return this.panelWrap(t('drone.title'), t('drone.subtitle'), body, reset);
  }

  panelController() {
    const app = this.app, S = app.settings, inp = app.input;
    const cfg = inp.gamepadCfg;
    const save = () => { cfg.userMapped = true; S.set('input.gamepad', cfg); };
    const status = el('span', { class: 'status-pill' }, '');
    const setStatus = (gp) => {
      status.textContent = gp
        ? t(gp.mapping === 'standard' ? 'ctrl.statusConnectedStandard' : 'ctrl.statusConnected', { id: gp.id.slice(0, 48) })
        : t('ctrl.noController');
      status.className = 'status-pill' + (gp ? ' ok' : '');
    };
    const left = el('div', { class: 'stickbox' }, el('div', { class: 'stickdot' }));
    const right = el('div', { class: 'stickbox' }, el('div', { class: 'stickdot' }));
    const bars = el('div', { class: 'axisbars' });
    const sticksWrap = el('div', { class: 'sticks' }, left, right, bars);
    const wizard = el('div', { style: 'font-size:13px;color:var(--muted);min-height:20px;margin:8px 0' });
    setStatus(inp.getGamepad());
    sticksWrap.style.display = inp.getGamepad() ? 'flex' : 'none';
    const tick = () => {
      const s = inp.raw;
      const dot = (box, x, y) => { const d = box.firstChild; d.style.left = `${50 + x * 46}%`; d.style.top = `${50 - y * 46}%`; };
      dot(left, s.yaw, s.throttle);
      dot(right, s.roll, -s.pitch);
      const gp = inp.getGamepad();
      setStatus(gp);
      sticksWrap.style.display = gp ? 'flex' : 'none';
      if (gp) {
        if (bars.children.length !== gp.axes.length) {
          bars.innerHTML = '';
          gp.axes.forEach((_, i) => bars.append(el('div', { class: 'axisbar' }, t('ctrl.axisN', { n: i }), el('div', { class: 'bar' }, el('i')), el('span', {}, '0.00'))));
        }
        gp.axes.forEach((v, i) => {
          const row = bars.children[i];
          const bar = row.children[1].firstChild;
          bar.style.left = v < 0 ? `${50 + v * 50}%` : '50%';
          bar.style.width = `${Math.abs(v) * 50}%`;
          row.children[2].textContent = v.toFixed(2);
        });
      }
      this._wizardTick?.();
      this._stickTimer = requestAnimationFrame(tick);
    };
    this._stickTimer = requestAnimationFrame(tick);
    const axisOptions = Array.from({ length: 8 }, (_, i) => [i, t('ctrl.axisN', { n: i })]);
    const mapRow = (fn, label) => el('div', { class: 'row', style: 'grid-template-columns:200px 1fr 90px' }, el('label', {}, label),
      (() => { const s = el('select', {}, ...axisOptions.map(([v, text]) => el('option', { value: v, selected: cfg.map[fn].axis === v }, text))); s.addEventListener('change', () => { cfg.map[fn].axis = +s.value; save(); }); return s; })(),
      (() => { const b = el('button', { class: 'btn small' }, cfg.map[fn].invert ? t('ctrl.inverted') : t('ctrl.normal')); b.addEventListener('click', () => { cfg.map[fn].invert = !cfg.map[fn].invert; b.textContent = cfg.map[fn].invert ? t('ctrl.inverted') : t('ctrl.normal'); save(); }); return b; })());
    const runWizard = () => {
      if (!inp.getGamepad()) { wizard.textContent = t('ctrl.connectFirst'); return; }
      const steps = [['roll', t('ctrl.stepRoll')], ['pitch', t('ctrl.stepPitch')], ['yaw', t('ctrl.stepYaw')], ['throttle', t('ctrl.stepThrottle')]];
      let k = 0, baseline = null, hold = 0;
      const begin = () => { baseline = null; hold = 0; wizard.textContent = t('ctrl.wizardStep', { n: k + 1, total: steps.length, step: steps[k][1] }); };
      begin();
      this._wizardTick = () => {
        if (!baseline) { baseline = inp.snapshotAxes(); return; }
        const det = inp.detectAxis(baseline);
        if (det) {
          hold++;
          if (hold > 30) {
            const fn = steps[k][0];
            cfg.map[fn].axis = det.axis;
            // pitch "up" should read as negative raw (gamepad convention) -> invert if positive
            cfg.map[fn].invert = fn === 'pitch' ? det.sign > 0 : fn === 'throttle' ? det.sign < 0 : det.sign < 0;
            k++;
            if (k >= steps.length) { this._wizardTick = null; save(); wizard.textContent = t('ctrl.mappingSaved'); setTimeout(() => this.showMenu('controller'), 900); return; }
            setTimeout(begin, 400); baseline = undefined;
          }
        } else hold = 0;
        if (baseline === undefined) baseline = null;
      };
    };
    const runCal = () => {
      if (!inp.startCalibration()) { wizard.textContent = t('ctrl.connectFirst'); return; }
      wizard.textContent = t('ctrl.calibrateHint');
      this._wizardTick = () => inp.sampleCalibration();
      const done = el('button', { class: 'btn small accent', style: 'margin-left:10px' }, t('common.done'));
      done.addEventListener('click', () => { inp.finishCalibration(); this._wizardTick = null; save(); wizard.textContent = t('ctrl.calibrationSaved'); });
      wizard.append(done);
    };
    const wizBtn = el('button', { class: 'btn small' }, t('ctrl.detect'));
    wizBtn.addEventListener('click', () => { this.click(); runWizard(); });
    const calBtn = el('button', { class: 'btn small' }, t('ctrl.calibrate'));
    calBtn.addEventListener('click', () => { this.click(); runCal(); });
    const body = el('div', {},
      el('div', { style: 'margin-bottom:10px' }, status),
      sticksWrap,
      el('div', { style: 'display:flex;gap:8px;margin:10px 0' }, wizBtn, calBtn), wizard,
      el('div', { class: 'section-title' }, t('ctrl.axisMapping')),
      mapRow('roll', t('ctrl.roll')), mapRow('pitch', t('ctrl.pitch')), mapRow('yaw', t('ctrl.yaw')), mapRow('throttle', t('ctrl.throttle')),
      this.select(t('ctrl.armSwitch'), cfg.armAxis ?? 'none', [['none', t('ctrl.armSwitchNone')], ...axisOptions.slice(4)], (v) => { cfg.armAxis = v === 'none' ? null : +v; save(); }),
      el('div', { class: 'section-title' }, t('ctrl.buttonsTitle')),
      el('div', { class: 'buttonmap' },
        el('span', {}, t('ctrl.btnArm')), el('span', {}, t('ctrl.btnMode')), el('span', {}, t('ctrl.btnCamera')),
        el('span', {}, t('ctrl.btnReset')), el('span', {}, t('ctrl.btnHome')), el('span', {}, t('ctrl.btnCameraStyle')),
        el('span', {}, t('ctrl.btnPause'))),
      el('p', { class: 'hint', style: 'margin:2px 0 0' }, t('ctrl.btnNote')),
      el('p', { style: 'font-size:11px;color:var(--dim);margin-top:14px' }, t('ctrl.note')),
    );
    return this.panelWrap(t('ctrl.title'), t('ctrl.subtitle'), body);
  }

  panelTuning() {
    const app = this.app, S = app.settings, inp = app.input, cfg = inp.gamepadCfg;
    const save = () => S.set('input.gamepad', cfg);
    const status = el('span', { class: 'status-pill' }, t('tuning.noControllerLive'));
    const noCtrl = el('p', { class: 'ctrl-note' }, t('tuning.noControllerLive'));
    const live = el('div', { class: 'ctrl-live' });
    const setStatus = (gp) => {
      status.textContent = gp
        ? t(gp.mapping === 'standard' ? 'ctrl.statusConnectedStandard' : 'ctrl.statusConnected', { id: gp.id.slice(0, 44) })
        : t('tuning.noControllerLive');
      status.className = 'status-pill' + (gp ? ' ok' : '');
      live.style.display = gp ? '' : 'none';
      noCtrl.style.display = gp ? 'none' : 'block';
    };
    setStatus(inp.getGamepad());

    const mkStick = (labelKey) => {
      const box = el('div', { class: 'stickbox small' }, el('div', { class: 'stickdot' }));
      return { box, dot: box.firstChild, wrap: el('div', { class: 'stick-wrap' }, box, el('div', { class: 'stick-label' }, t(labelKey))) };
    };
    const leftStick = mkStick('tuning.leftStick');
    const rightStick = mkStick('tuning.rightStick');
    const cmdRows = {};
    const cmds = el('div', { class: 'cmdbars' });
    for (const [key, labelKey] of [['roll', 'tuning.rollCmd'], ['pitch', 'tuning.pitchCmd'], ['yaw', 'tuning.yawCmd'], ['throttle', 'tuning.throttleCmd']]) {
      const val = el('span', { class: 'cmdval' }, key === 'throttle' ? '0%' : '+0.00');
      const fill = el('i');
      const bar = el('div', { class: 'cmdbar' + (key === 'throttle' ? ' unipolar' : '') }, fill);
      cmds.append(el('div', { class: 'cmdrow' }, el('label', {}, t(labelKey)), bar, val));
      cmdRows[key] = { fill, val };
    }
    live.append(leftStick.wrap, rightStick.wrap, cmds);

    const effective = el('p', { class: 'hint', style: 'margin:2px 0 8px' }, '');
    const updateEffective = () => {
      effective.textContent = t('tuning.effective', { roll: pct(cfg.sensitivity.roll), pitch: pct(cfg.sensitivity.pitch), yaw: pct(cfg.sensitivity.yaw) });
    };

    const axisRows = {};
    const makeAxis = (key, labelKey) => this.slider(t(labelKey), cfg.sensitivity[key] * 100, 10, 100, 1, (v) => {
      cfg.sensitivity[key] = v / 100;
      cfg.masterSensitivity = (cfg.sensitivity.roll + cfg.sensitivity.pitch + cfg.sensitivity.yaw) / 3;
      if (masterRow) { masterRow._input.value = Math.round(cfg.masterSensitivity * 100); masterRow._output.textContent = pct(cfg.masterSensitivity); }
      updateEffective();
      save();
    }, (v) => `${Math.round(v)}%`);
    for (const [key, labelKey] of [['roll', 'tuning.rollSensitivity'], ['pitch', 'tuning.pitchSensitivity'], ['yaw', 'tuning.yawSensitivity']]) axisRows[key] = makeAxis(key, labelKey);
    const masterRow = this.slider(t('tuning.master'), Math.round(cfg.masterSensitivity * 100), 10, 100, 1, (v) => {
      const g = v / 100;
      cfg.masterSensitivity = g;
      for (const k of ['roll', 'pitch', 'yaw']) {
        cfg.sensitivity[k] = g;
        const row = axisRows[k];
        if (row) { row._input.value = v; row._output.textContent = `${Math.round(v)}%`; }
      }
      updateEffective();
      save();
    }, (v) => `${Math.round(v)}%`, t('tuning.masterHint'));
    updateEffective();

    const throttleRow = this.slider(t('tuning.throttleResponse'), cfg.sensitivity.throttle * 100, 10, 100, 1, (v) => { cfg.sensitivity.throttle = v / 100; save(); }, (v) => `${Math.round(v)}%`);
    const throttleNow = el('span', { class: 'status-pill' }, `${Math.round(inp.throttleValue * 100)}%`);
    const resetThrottleBtn = el('button', { class: 'btn small' }, t('tuning.resetThrottle'));
    resetThrottleBtn.addEventListener('click', () => { this.click(); inp.resetThrottle(); throttleNow.textContent = '0%'; });

    const tick = () => {
      const gp = inp.getGamepad();
      setStatus(gp);
      if (gp) {
        const raw = inp.raw;
        const dot = (st, x, y) => { st.dot.style.left = `${50 + x * 46}%`; st.dot.style.top = `${50 - y * 46}%`; };
        dot(leftStick, raw.yaw, raw.throttle);
        dot(rightStick, raw.roll, -raw.pitch);
        const out = inp.processAxes(raw.roll, raw.pitch, raw.yaw, raw.throttle);
        for (const key of ['roll', 'pitch', 'yaw']) {
          const v = Math.max(-1, Math.min(1, out[key]));
          const r = cmdRows[key];
          if (key === 'throttle') continue;
          r.fill.style.left = v >= 0 ? '50%' : `${50 + v * 50}%`;
          r.fill.style.width = `${Math.abs(v) * 50}%`;
          r.val.textContent = signed(v);
        }
        const thr = Math.max(0, Math.min(1, out.throttle));
        cmdRows.throttle.fill.style.left = '0%';
        cmdRows.throttle.fill.style.width = `${thr * 100}%`;
        cmdRows.throttle.val.textContent = `${Math.round(thr * 100)}%`;
        throttleNow.textContent = `${Math.round(inp.throttleValue * 100)}%`;
      }
      this._stickTimer = requestAnimationFrame(tick);
    };
    this._stickTimer = requestAnimationFrame(tick);

    const reset = el('button', { class: 'btn' }, t('common.resetDefaults'));
    reset.addEventListener('click', () => {
      this.click();
      const d = {
        deadzoneLeft: 0.08, deadzoneRight: 0.08, curve: 'gentle',
        masterSensitivity: 0.35,
        sensitivity: { roll: 0.45, pitch: 0.35, yaw: 0.28, throttle: 0.50 },
        smoothing: 30, throttleMode: 'hold', throttleRate: 0.6, invertThrottle: false,
      };
      Object.assign(cfg, d);
      save();
      inp.resetThrottle();
      this.showMenu('tuning');
    });

    const body = el('div', {},
      el('div', { style: 'margin-bottom:10px' }, status),
      el('div', { class: 'section-title' }, t('tuning.liveInput')),
      noCtrl, live,
      el('p', { class: 'hint', style: 'margin-top:8px' }, t('tuning.mode2Hint')),
      el('div', { class: 'section-title' }, t('tuning.sensitivity')),
      masterRow, effective, throttleRow,
      el('div', { class: 'section-title' }, t('tuning.axisSensitivity')),
      axisRows.roll, axisRows.pitch, axisRows.yaw,
      el('div', { class: 'section-title' }, t('tuning.throttle')),
      this.seg(t('tuning.throttleMode'), cfg.throttleMode, [['hold', t('tuning.throttleHold')], ['spring', t('tuning.throttleCentering')], ['absolute', t('tuning.throttleFullRange')]], (v) => { cfg.throttleMode = v; cfg.throttleModeUserSet = true; inp.resetThrottle(); save(); this.showMenu('tuning'); }),
      this.slider(t('tuning.throttleRate'), cfg.throttleRate, 0.1, 1.5, 0.05, (v) => { cfg.throttleRate = v; save(); }, (v) => `${Math.round(v * 100)}%/s`, t('tuning.throttleRateHint')),
      this.slider(t('ctrl.throttleMid'), cfg.throttleMid, 0.2, 0.6, 0.01, (v) => { cfg.throttleMid = v; save(); }, pct, t('ctrl.throttleMidHint')),
      this.toggle(t('tuning.invertThrottle'), cfg.invertThrottle, (v) => { cfg.invertThrottle = v; inp._throttleGate = false; save(); }),
      el('div', { class: 'row two' }, el('label', {}, t('tuning.throttleValue')), el('div', { class: 'mode-inline' }, throttleNow, resetThrottleBtn)),
      el('p', { class: 'hint', style: 'margin:2px 0 0' }, t('tuning.normalNote')),
      el('div', { class: 'section-title' }, t('tuning.deadzone')),
      this.slider(t('tuning.leftDeadzone'), cfg.deadzoneLeft, 0, 0.2, 0.005, (v) => { cfg.deadzoneLeft = v; save(); }, pct),
      this.slider(t('tuning.rightDeadzone'), cfg.deadzoneRight, 0, 0.2, 0.005, (v) => { cfg.deadzoneRight = v; save(); }, pct, t('tuning.deadzoneHint')),
      el('div', { class: 'section-title' }, t('tuning.curve')),
      this.seg(t('tuning.curveLabel'), cfg.curve, [['linear', t('tuning.linear')], ['gentle', t('tuning.gentle')], ['smooth', t('tuning.smooth')]], (v) => { cfg.curve = v; save(); }),
      el('p', { class: 'hint', style: 'margin:-2px 0 10px' }, t('tuning.curveHint')),
      el('div', { class: 'section-title' }, t('tuning.smoothing')),
      this.slider(t('tuning.smoothingLabel'), cfg.smoothing, 0, 100, 1, (v) => { cfg.smoothing = v; save(); }, (v) => `${Math.round(v)}%`, t('tuning.smoothingHint')),
    );
    return this.panelWrap(t('tuning.title'), t('tuning.subtitle'), body, reset);
  }

  panelControls() {
    const app = this.app, inp = app.input, S = app.settings;
    const kb = S.get('input.keyboard');
    const set = (k, v) => { S.set('input.keyboard.' + k, v); inp.configureKeyboard({ [k]: v }); };
    const binding = (action) => {
      const codes = inp.keys[action] || [];
      const k = el('span', { class: 'kbd' }, codes.map(keyName).join(' / ') || '—');
      k.addEventListener('click', () => {
        k.classList.add('capture'); k.textContent = t('kb.pressKey');
        inp.captureNextKey((code) => {
          if (code !== 'Escape') { inp.rebind(action, code); S.set('input.keys', inp.keys); }
          this.showMenu('controls');
        });
      });
      return k;
    };
    const group = (title, actions) => {
      const table = el('table', { class: 'keytable' });
      for (const a of actions) table.append(el('tr', {}, el('td', {}, actionLabel(a)), el('td', {}, binding(a))));
      return el('div', {}, el('div', { class: 'section-title' }, title), table);
    };
    const body = el('div', {},
      el('div', { style: 'display:grid;grid-template-columns:1fr 1fr;gap:20px' },
        group(t('kb.leftHand'), ['throttleUp', 'throttleDown', 'yawLeft', 'yawRight']),
        group(t('kb.rightHand'), ['pitchForward', 'pitchBack', 'rollLeft', 'rollRight'])),
      group(t('kb.auxiliary'), ['precision', 'reset', 'camera', 'pause', 'arm', 'flightMode', 'cameraStyle', 'monitor', 'returnHome', 'tiltUp', 'tiltDown', 'osd', 'help', 'fullscreen']),
      el('div', { class: 'section-title' }, t('kb.sensitivity')),
      this.slider(t('kb.pitchSensitivity'), kb.pitchSensitivity, 0.1, 1, 0.01, (v) => set('pitchSensitivity', v), pct, t('kb.pitchSensHint')),
      this.slider(t('kb.rollSensitivity'), kb.rollSensitivity, 0.1, 1, 0.01, (v) => set('rollSensitivity', v), pct),
      this.slider(t('kb.yawSensitivity'), kb.yawSensitivity, 0.1, 1, 0.01, (v) => set('yawSensitivity', v), pct),
      this.slider(t('kb.precision'), kb.precision, 0.2, 0.8, 0.01, (v) => set('precision', v), pct, t('kb.precisionHint')),
      el('div', { class: 'section-title' }, t('kb.response')),
      this.slider(t('kb.smoothing'), kb.smoothing, 0, 0.3, 0.005, (v) => set('smoothing', v), ms, t('kb.smoothingHint')),
      this.slider(t('kb.releaseSmoothing'), kb.releaseSmoothing, 0, 0.3, 0.005, (v) => set('releaseSmoothing', v), ms),
      this.slider(t('kb.yawSmoothing'), kb.yawSmoothing, 0, 0.4, 0.005, (v) => set('yawSmoothing', v), ms),
      this.slider(t('kb.throttleRate'), kb.throttleRate, 0.1, 1.5, 0.01, (v) => set('throttleRate', v), (v) => `${Math.round(v * 100)}%/s`),
      this.slider(t('kb.throttleRamp'), kb.throttleRampTime, 0, 1, 0.01, (v) => set('throttleRampTime', v), ms, t('kb.throttleRampHint')),
      this.slider(t('kb.throttleCurve'), kb.throttleCurve, 0, 0.8, 0.01, (v) => set('throttleCurve', v), (v) => v.toFixed(2), t('kb.throttleCurveHint')),
      el('div', { class: 'section-title' }, t('kb.axes')),
      this.toggle(t('kb.invertPitch'), kb.invertPitch, (v) => set('invertPitch', v)),
      this.toggle(t('kb.invertRoll'), kb.invertRoll, (v) => set('invertRoll', v)),
      this.toggle(t('kb.invertYaw'), kb.invertYaw, (v) => set('invertYaw', v)),
      this.toggle(t('kb.liveMonitor'), kb.showMonitor, (v) => set('showMonitor', v), t('kb.liveMonitorHint')),
      this.toggle(t('kb.instantReset'), kb.instantReset, (v) => set('instantReset', v), t('kb.instantResetHint')),
      this.toggle(t('kb.hoverAssist'), kb.hoverAssist, (v) => set('hoverAssist', v), t('kb.hoverAssistHint')),
      el('p', { style: 'font-size:11px;color:var(--dim);margin-top:14px;line-height:1.5' }, t('kb.note')),
    );
    const reset = el('button', { class: 'btn' }, t('common.restoreDefaults'));
    reset.addEventListener('click', () => { this.click(); S.set('input.keys', structuredClone(app.defaultKeys())); S.set('input.keyboard', { ...DEFAULT_KEYBOARD }); app.applyInputSettings(); this.showMenu('controls'); });
    return this.panelWrap(t('kb.title'), t('kb.subtitle'), body, reset);
  }

  panelGraphics() {
    const app = this.app, S = app.settings;
    const g = S.get('graphics');
    const set = (k, v, reload = false) => { S.set('graphics.' + k, v); S.set('graphics.preset', 'custom'); app.applyGraphics(reload); };
    const presetOpts = ['low', 'medium', 'high', 'ultra', 'custom'].map((k) => [k, t('common.' + k)]);
    const body = el('div', {},
      this.seg(t('graphics.preset'), g.preset, presetOpts, (v) => {
        if (v === 'custom') return;
        S.set('graphics', { ...g, ...QUALITY_PRESETS[v], preset: v });
        app.applyGraphics(true);
        this.showMenu('graphics');
      }),
      el('div', { class: 'section-title' }, t('graphics.resolution')),
      el('p', { style: 'font-size:11px;color:var(--dim);margin:0 0 6px' }, t('graphics.outputInfo', { ow: app.rs.drawSize.x, oh: app.rs.drawSize.y, iw: app.rs.internalSize.x, ih: app.rs.internalSize.y })),
      this.seg(t('graphics.upscaling'), g.upscaling || 'custom', [['native', t('common.native')], ['quality', t('graphics.quality')], ['balanced', t('graphics.balanced')], ['performance', t('graphics.performance')], ['adaptive', t('graphics.adaptive')]], (v) => { S.set('graphics.upscaling', v); S.set('graphics.preset', 'custom'); app.applyGraphics(false); this.showMenu('graphics'); }),
      this.slider(t('graphics.customScale'), g.renderScale, 0.35, 1, 0.01, (v) => { S.set('graphics.renderScale', v); S.set('graphics.upscaling', 'custom'); S.set('graphics.preset', 'custom'); app.applyGraphics(false); }, pct, t('graphics.customScaleHint')),
      this.seg(t('graphics.filter'), g.upscaleFilter || 'bicubic', [['bicubic', t('graphics.bicubic')], ['bilinear', t('graphics.bilinear')]], (v) => set('upscaleFilter', v)),
      this.slider(t('graphics.sharpness'), g.sharpness ?? 0.35, 0, 1, 0.01, (v) => set('sharpness', v), (v) => v.toFixed(2), t('graphics.sharpnessHint')),
      this.seg(t('graphics.aa'), g.msaa > 0 ? `msaa${g.msaa}` : g.fxaa ? 'fxaa' : 'off', [['off', t('common.off')], ['fxaa', 'FXAA'], ['msaa2', 'MSAA 2×'], ['msaa4', 'MSAA 4×']], (v) => { S.set('graphics.msaa', v.startsWith('msaa') ? +v.slice(4) : 0); set('fxaa', v === 'fxaa'); }),
      el('div', { class: 'section-title' }, t('graphics.textures')),
      this.seg(t('graphics.textureRes'), g.textureRes, [['1k', '1K'], ['2k', '2K'], ['4k', t('graphics.hero')]], (v) => set('textureRes', v, true)),
      this.toggle(t('graphics.detailNormals'), g.detailNormals, (v) => set('detailNormals', v, true), t('graphics.detailNormalsHint')),
      el('div', { class: 'section-title' }, t('graphics.lighting')),
      this.seg(t('graphics.shadowQuality'), `${g.shadowCascades}-${g.shadowSize}`, [['2-1024', t('common.low')], ['3-1024', t('common.medium')], ['3-2048', t('common.high')], ['4-2048', t('common.ultra')]], (v) => { const [c, s] = v.split('-').map(Number); S.set('graphics.shadowCascades', c); S.set('graphics.shadowFar', [0, 0, 140, 260, 420][c]); set('shadowSize', s); }),
      this.toggle(t('graphics.ao'), g.ao, (v) => set('ao', v)),
      this.toggle(t('graphics.bloom'), g.bloom, (v) => set('bloom', v)),
      this.toggle(t('graphics.autoExposure'), g.autoExposure, (v) => set('autoExposure', v)),
      this.slider(t('graphics.exposure'), g.exposureComp, -2, 2, 0.1, (v) => set('exposureComp', v), (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} EV`),
      this.seg(t('graphics.toneMapping'), g.toneMapping, [[0, 'AgX'], [1, 'ACES'], [2, 'Neutral']], (v) => set('toneMapping', +v)),
      el('div', { class: 'section-title' }, t('graphics.cameraEffects')),
      this.seg(t('graphics.motionBlur'), g.motionBlur, [['off', t('common.off')], ['low', t('common.low')], ['medium', t('common.medium')], ['high', t('common.high')]], (v) => set('motionBlur', v)),
      this.slider(t('drone.distortion'), S.get('camera.distortion'), 0, 0.6, 0.01, (v) => { S.set('camera.distortion', v); app.applyCameraSettings(); }, (v) => v.toFixed(2)),
      el('div', { class: 'section-title' }, t('graphics.world')),
      this.slider(t('graphics.viewDistance'), g.viewDistance, 400, 2500, 50, (v) => set('viewDistance', v), (v) => `${v} m`),
      this.slider(t('graphics.vegetation'), g.vegetation, 0.2, 1, 0.05, (v) => set('vegetation', v, true), pct),
      this.toggle(t('graphics.showPerf'), g.showFps, (v) => S.set('graphics.showFps', v)),
    );
    return this.panelWrap(t('graphics.title'), t('graphics.subtitle'), body);
  }

  panelAudio() {
    const app = this.app, S = app.settings;
    const set = (k, v) => { S.set('audio.' + k, v); app.audio.setVolumes(S.get('audio')); };
    const body = el('div', {},
      this.slider(t('audio.master'), S.get('audio.master'), 0, 1, 0.01, (v) => set('master', v), pct),
      this.slider(t('audio.motors'), S.get('audio.motors'), 0, 1, 0.01, (v) => set('motors', v), pct),
      this.slider(t('audio.environment'), S.get('audio.environment'), 0, 1, 0.01, (v) => set('environment', v), pct),
      this.slider(t('audio.ui'), S.get('audio.ui'), 0, 1, 0.01, (v) => set('ui', v), pct),
      el('p', { style: 'font-size:12px;color:var(--muted)' }, t('audio.note')),
    );
    return this.panelWrap(t('audio.title'), '', body);
  }

  panelCredits() {
    const m = this.app.assetManifest;
    const list = el('div', { style: 'font-size:12px;color:var(--muted);line-height:1.6' });
    if (m) {
      const sec = (title, obj) => {
        list.append(el('div', { class: 'section-title' }, title));
        for (const [id, v] of Object.entries(obj)) list.append(el('div', {}, `${v.name || id} — ${(v.authors || []).join(', ') || 'ambientCG'} · ${v.license}`));
      };
      sec(t('credits.textures'), m.textures);
      sec(t('credits.hdris'), m.hdris);
      sec(t('credits.models'), m.models);
      sec('ambientCG', Object.fromEntries(Object.entries(m.ambientcg).map(([k, v]) => [k, { name: k, authors: ['ambientCG.com'], license: v.license }])));
    }
    const body = el('div', {}, el('p', { style: 'font-size:13px' }, t('credits.text')), list);
    return this.panelWrap(t('credits.title'), t('credits.subtitle'), body);
  }

  // ---------------- pause / results ----------------
  showPause() {
    this.clear();
    const app = this.app;
    const item = (label, fn) => { const b = el('button', { class: 'menu-item' }, label); b.addEventListener('click', () => { this.click(); fn(); }); return b; };
    const box = el('div', { class: 'pause' }, el('h2', {}, t('common.paused')),
      item(t('pause.resume'), () => app.resume()),
      item(t('pause.restart'), () => app.restart()),
      item(t('pause.camera'), () => this._pausePanel('drone')),
      item(t('pause.controller'), () => this._pausePanel('tuning')),
      item(t('pause.graphics'), () => this._pausePanel('graphics')),
      el('div', { class: 'pause-lang' }, el('span', {}, t('common.language')), this.languageSeg()),
      item(t('pause.menu'), () => app.toMenu()));
    this.root.append(el('div', { class: 'overlay-center' }, box));
    this.screen = 'pause';
  }

  _pausePanel(which) {
    this.clear();
    const back = el('button', { class: 'btn' }, t('common.back'));
    back.addEventListener('click', () => this.showPause());
    const p = { drone: () => this.panelDrone(), controller: () => this.panelController(), tuning: () => this.panelTuning(), graphics: () => this.panelGraphics() }[which]();
    p.querySelector('.panel-head').append(back);
    this.root.append(el('div', { class: 'overlay-center' }, p));
    this.screen = 'pause';
  }

  showResults(r, title) {
    this.clear();
    this._results = { r, title };
    const app = this.app;
    const rows = r.laps.map((lap, i) => el('tr', {}, el('td', {}, t('results.lap', { n: i + 1 })), el('td', {}, fmtLap(lap))));
    const restart = el('button', { class: 'btn accent' }, t('common.restart'));
    restart.addEventListener('click', () => { this.click(); app.restart(); });
    const menu = el('button', { class: 'btn' }, t('common.mainMenu'));
    menu.addEventListener('click', () => { this.click(); app.toMenu(); });
    const free = el('button', { class: 'btn' }, t('common.keepFlying'));
    free.addEventListener('click', () => { this.click(); app.resume(true); });
    const box = el('div', { class: 'results' },
      el('h2', {}, title),
      el('div', { class: 'big' }, fmtLap(r.total)),
      r.pb ? el('div', { class: 'pb' }, t('results.newPB')) : el('div', { style: 'font-size:12px;color:var(--muted)' }, r.prevBest ? t('results.personalBest', { time: fmtLap(r.prevBest) }) : ''),
      el('table', {}, ...rows,
        el('tr', {}, el('td', {}, t('results.penalties')), el('td', {}, t('results.missed', { n: r.missed, seconds: r.penalty.toFixed(1) }))),
        r.bestLap !== null && r.laps.length > 1 ? el('tr', {}, el('td', {}, t('results.bestLap')), el('td', {}, fmtLap(r.bestLap) + (r.lapPB ? '  PB' : ''))) : null),
      el('div', { class: 'actions' }, free, menu, restart));
    this.root.append(el('div', { class: 'overlay-center' }, box));
    this.screen = 'results';
  }

  // ---------------- HUD (race/training panels, help, perf) ----------------
  _buildHud() {
    this.hudRace = el('div', { class: 'hud-race', style: 'display:none' });
    this.hudTrain = el('div', { class: 'hud-train', style: 'display:none' }, el('h4'), el('p'), el('div', { class: 'prog' }, el('i')), el('div', { class: 'hint' }));
    this.hudPerf = el('div', { class: 'hud-perf', style: 'display:none' });
    this.hudToast = el('div', { class: 'hud-toast' });
    this.hudHelp = el('div', { class: 'hud-help', style: 'display:none' });
    this.hud.append(this.hudRace, this.hudTrain, this.hudPerf, this.hudToast, this.hudHelp);
  }

  hideHud() {
    this.hudRace.style.display = 'none';
    this.hudTrain.style.display = 'none';
    this.hudHelp.style.display = 'none';
  }

  updateRaceHud(s) {
    if (!s) { this.hudRace.style.display = 'none'; return; }
    this.hudRace.style.display = 'flex';
    const cells = s.mode === 'race'
      ? [[t('hud.lap'), `${s.lap}/${s.laps}`], [t('hud.gate'), `${s.gate}/${s.gates}`], [t('hud.time'), fmtLap(s.state === 'countdown' ? 0 : s.time)], [t('hud.last'), fmtLap(s.lastLap)], [t('hud.best'), fmtLap(s.best)]]
      : [[t('hud.gate'), `${s.gate}/${s.gates}`], [t('hud.time'), fmtLap(s.state === 'countdown' ? 0 : s.time)], [t('hud.pen'), `+${s.penalty.toFixed(1)}`], [t('hud.best'), fmtLap(s.best)]];
    const html = cells.map(([k, v]) => `<div><small>${k}</small>${v}</div>`).join('');
    if (this._raceHtml !== html) { this.hudRace.innerHTML = html; this._raceHtml = html; }
  }

  updateTrainingHud(ex) {
    if (!ex) { this.hudTrain.style.display = 'none'; return; }
    this.hudTrain.style.display = 'block';
    const [h, p, prog, hint] = this.hudTrain.children;
    h.textContent = exerciseName(ex.id) + (ex.done ? ` — ${t('training.complete')}` : '');
    p.textContent = exerciseBrief(ex.id);
    prog.firstChild.style.width = `${Math.round(ex.progress * 100)}%`;
    hint.textContent = ex.done ? t('training.repeatHint') : (ex.hint || '');
  }

  updatePerf(text) {
    if (!text) { this.hudPerf.style.display = 'none'; return; }
    this.hudPerf.style.display = 'block';
    this.hudPerf.textContent = text;
  }

  showHelp(show, keys) {
    this._helpVisible = show;
    this._helpKeys = keys;
    this.hudHelp.style.display = show ? 'block' : 'none';
    if (!show) return;
    const k = (a) => (keys[a] || []).map(keyName).slice(0, 1).join('') || '—';
    const row = (label, ...acts) => `<tr><td>${label}</td><td>${acts.map((a) => `<b>${k(a)}</b>`).join(' ')}</td></tr>`;
    this.hudHelp.innerHTML = `<div class="help-title">${t('hud.helpTitle')}</div><table>`
      + row(t('hud.throttle'), 'throttleUp', 'throttleDown') + row(t('hud.yaw'), 'yawLeft', 'yawRight')
      + row(t('hud.pitch'), 'pitchForward', 'pitchBack') + row(t('hud.roll'), 'rollLeft', 'rollRight')
      + row(t('hud.precisionHold'), 'precision') + row(t('hud.camera'), 'camera') + row(t('hud.reset'), 'reset') + row(t('hud.pause'), 'pause')
      + row(t('hud.flightMode'), 'flightMode') + row(t('hud.monitor'), 'monitor')
      + `</table><div class="help-foot">${t('hud.helpFoot', { key: k('help') })}</div>`;
  }

  toast(text, time = 1600) {
    this.hudToast.textContent = text;
    this.hudToast.classList.add('show');
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => this.hudToast.classList.remove('show'), time);
  }
}
