// 3 个预设槽（SPEC 8.1）
// ---------------------------------------------------------------
// 每个槽保存开局设置（队伍、起始位置、自动阶段有无、模式、Preload 朝上颜色）+ 对应的自动程序代码；
// 存 localStorage，关掉页面仍在；可以命名、覆盖、清空。另外记住「上一次用的开局设置」，打开页面时直接沿用。

// 依赖：（无）
VEX.define("js/presets.js", [], function () {
'use strict';
const SLOTS_KEY = 'vexsim.presets.v1';
// v2：默认「自动阶段」由「有」改成「没有」（队伍要求）。换 key 是为了让已经存过设置的人
// 也拿到新默认值——旧值存在 v1 里，不换的话打开页面还是「有」。预设槽是另一个 key，不受影响。
const LAST_KEY = 'vexsim.lastSetup.v2';
const SLOT_COUNT = 3;

/** 开局设置的默认值（8.1） */
const DEFAULT_SETUP = { alliance: 'red', side: 'left', auton: false, mode: 'timed', preloadUp: 'alliance' };

/**
 * Loader 里每次补的那一组（单人模式设置页里点 Cup / Pin 翻面）：
 *   cup：'clear' 透明面朝上 | 'gray' 灰面朝上；pin：'alliance' 队色端朝上 | 'yellow' 黄端朝上 | 'YY' 双黄 Pin
 * left / right = 站在本方联盟站看过去的左 / 右 Loader；linked = 两个一起改
 */
const DEFAULT_LOAD = { linked: true, left: { cup: 'clear', pin: 'alliance' }, right: { cup: 'clear', pin: 'alliance' } };
const PIN_LOADS = ['alliance', 'yellow', 'YY'];
function normalizeLoadUnit(u) {
  u = u || {};
  return { cup: u.cup === 'gray' ? 'gray' : 'clear', pin: PIN_LOADS.includes(u.pin) ? u.pin : 'alliance' };
}
function normalizeLoad(l) {
  l = l || {};
  return { linked: typeof l.linked === 'boolean' ? l.linked : true, left: normalizeLoadUnit(l.left), right: normalizeLoadUnit(l.right) };
}
/** 单个 Loader 的设置 → LOAD_MODES 同格式的生成参数（js/loader.js → loadSpec 认它） */
const loadUnitSpec = (u) => ({ cup: u.cup, pin: u.pin === 'YY' ? 'YY' : 'alliance', up: u.pin === 'alliance' ? 'alliance' : 'Y' });
/**
 * 本方两个 Loader 哪个是左、哪个是右（站在本方联盟站、面朝场地看）：联盟站在 x 负的墙（红）就面朝 +x，左手边是 +y；
 * 在 x 正的墙（蓝）面朝 −x，左手边是 −y。返回 { left: loader, right: loader }
 */
function loaderSides(field, alliance) {
  const mine = field.loaders.filter((l) => l.alliance === alliance);
  const leftness = (l) => -Math.sign(l.pos[0]) * l.pos[1];
  const [a, b] = mine.slice().sort((p, q) => leftness(q) - leftness(p));
  return { left: a, right: b };
}
/** setup.load → Worker 用的 { [loaderId]: { cup, pin, up } } */
function loadCustomFor(field, alliance, load) {
  const L = normalizeLoad(load), sides = loaderSides(field, alliance), out = {};
  for (const k of ['left', 'right']) if (sides[k]) out[sides[k].id] = loadUnitSpec(L[k]);
  return out;
}
/** 队号：大写字母和数字，最多 8 位（VEX 队号如 1234A） */
const normalizeTeam = (v) => String(v || '').toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 8);

/** 规范化：只保留已知字段，非法值回到默认 */
function normalizeSetup(s) {
  const d = DEFAULT_SETUP;
  s = s || {};
  return {
    alliance: s.alliance === 'blue' ? 'blue' : 'red',
    side: s.side === 'right' ? 'right' : 'left',
    auton: typeof s.auton === 'boolean' ? s.auton : d.auton,
    mode: s.mode === 'free' ? 'free' : 'timed',
    preloadUp: s.preloadUp === 'yellow' ? 'yellow' : 'alliance',
    robot: s.robot === 'cascade' ? 'cascade' : 'dr4b',     // 车型（SPEC 6.0 / 8.1）：DR4B / Cascade
    // 自定义开局位姿（开局设置里在场地图上拖出来的）：{ x, y, heading }（GPS mm / °）；null = 用这一侧的默认起点
    start: s.start && [s.start.x, s.start.y, s.start.heading].every(Number.isFinite)
      ? { x: s.start.x, y: s.start.y, heading: s.start.heading } : null,
    team: normalizeTeam(s.team),
    load: normalizeLoad(s.load),
  };
}

function read(key) {
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
}
function write(key, v) {
  try { localStorage.setItem(key, JSON.stringify(v)); return true; } catch (e) { return false; }
}

/** 三个槽：每个为 null（空）或 { name, setup, code, savedAt } */
function loadPresets() {
  const arr = read(SLOTS_KEY);
  const out = [];
  for (let i = 0; i < SLOT_COUNT; i++) {
    const p = Array.isArray(arr) ? arr[i] : null;
    out.push(p && p.setup ? { name: String(p.name || ''), setup: normalizeSetup(p.setup), code: String(p.code || ''), savedAt: p.savedAt || 0 } : null);
  }
  return out;
}

/** 保存（覆盖）第 i 个槽 */
function savePreset(i, name, setup, code) {
  const all = loadPresets();
  all[i] = { name: String(name || '').slice(0, 40), setup: normalizeSetup(setup), code: String(code || ''), savedAt: Date.now() };
  return write(SLOTS_KEY, all);
}

/** 只改名字 */
function renamePreset(i, name) {
  const all = loadPresets();
  if (!all[i]) return false;
  all[i].name = String(name || '').slice(0, 40);
  return write(SLOTS_KEY, all);
}

/** 清空第 i 个槽 */
function clearPreset(i) {
  const all = loadPresets();
  all[i] = null;
  return write(SLOTS_KEY, all);
}

/** 上一次用的开局设置 + 自动程序代码 */
function loadLastSetup() {
  const v = read(LAST_KEY);
  return { setup: normalizeSetup(v && v.setup), code: v && typeof v.code === 'string' ? v.code : '' };
}
function saveLastSetup(setup, code) {
  write(LAST_KEY, { setup: normalizeSetup(setup), code: String(code || '') });
}
return { SLOT_COUNT, DEFAULT_SETUP, DEFAULT_LOAD, normalizeSetup, normalizeLoad, loadUnitSpec, normalizeTeam, loaderSides, loadCustomFor, loadPresets, savePreset, renamePreset, clearPreset, loadLastSetup, saveLastSetup };
});
