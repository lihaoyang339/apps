// 开局设置页（主菜单 → 单人模式 / 自动段测试 / 双人对战 / AI 对战 / Skills 都用这一页）
// ---------------------------------------------------------------
// open(kind)：kind = 'solo' | 'auton' | 'versus' | 'ai' | 'skills'，按模式多 / 少几张卡片：
//   versus：玩家 2 卡（设备检测、P2 车型、分屏方式）；ai：AI 卡（难度）；skills：Skills 卡（Driver / 自动、Match Load 先装哪种 Pin、最高分），
//   队伍固定红方、起点固定西象限（手册 RSC2.1）。
// 一页里把开一局要定的东西都摆出来，左右两栏：
//   左：队伍（队号 + 红 / 蓝）、机器人（参数条 + 车型列表）、Loader 装填（点 Cup / Pin 翻面，可两个联动）、规则（自动阶段、Preload 朝上）
//   右：起始位置（左 / 右 + 场地图上拖车、转角度，js/setup.js → startPoseEditor）
//   底栏：返回 / 设置 / 训练（无限训练）/ 开始（计时赛，Enter）
// 改动只在这一页里，按「训练」「开始」才存成开局设置并开局；按「返回」也会存（展台跟着换）。
// 依赖：js/ui.js、js/i18n.js、js/presets.js、js/setup.js

VEX.define("js/soloSetup.js", ["js/ui.js", "js/i18n.js", "js/presets.js", "js/setup.js"], function () {
'use strict';
const { el, tx, icon } = VEX.req("js/ui.js");
const { t, addStrings, onLangChange } = VEX.req("js/i18n.js");
const { normalizeSetup, loaderSides } = VEX.req("js/presets.js");
const { startPoseEditor, loadVersusPrefs, saveVersusPrefs, loadAiPrefs, saveAiPrefs, AI_LEVELS } = VEX.req("js/setup.js");
const SVG_NS = 'http://www.w3.org/2000/svg';

addStrings({
  zh: {
    'solo.title': '单人模式', 'solo.sub': 'Solo · 开局前把队伍、机器人、Loader、起点都定好',
    'solo.player': '队伍', 'solo.teamNo': '队号', 'solo.teamPh': '例如 1234A', 'solo.alliance': '联盟',
    'solo.robot': '机器人', 'solo.robotList': '车型',
    'solo.st.speed': '最高速度', 'solo.st.turn': '原地转向', 'solo.st.lift': '满程升 / 降', 'solo.st.reach': '爪高范围',
    'solo.st.note': '速度、转向是马达空载换算的理论值（底盘马达齿轮盒在 设置 → 操控 里切换）；实际会因为打滑、负载慢一些。',
    'solo.r.dr4b': 'DR4B', 'solo.r.dr4bD': '双反向四连杆 · 钩爪朝前 · 车尾翻 Toggle',
    'solo.r.cascade': 'Cascade', 'solo.r.cascadeD': '级联直线升降 · 3 节 · 举得更高',
    'solo.load': 'Loader 装填', 'solo.loadLeft': '左 Loader', 'solo.loadRight': '右 Loader', 'solo.linked': '左右联动',
    'solo.loadHint': '点 Cup / Pin 翻面。比赛里每 10 秒往空着的 Loader 补这样一组；按 1–4 换装填状态后改成按键选的样式。左右 = 站在本方联盟站看过去。',
    'solo.cup.clear': '透明面朝上', 'solo.cup.gray': '灰面朝上',
    'solo.pin.alliance': '{c}端朝上', 'solo.pin.yellow': '黄端朝上', 'solo.pin.YY': '双黄 Pin',
    'solo.c.red': '红', 'solo.c.blue': '蓝',
    'solo.rules': '规则', 'solo.start': '起始位置', 'solo.side': '起点',
    'solo.back': '返回', 'solo.settings': '设置', 'solo.train': '训练', 'solo.trainD': '不计时', 'solo.go': '开始', 'solo.goD': '计时赛',
    'solo.badStart': '起点不合规，先摆好再开始',
    'kind.auton.title': '自动段测试', 'kind.auton.sub': 'Auton Test · 定好车和起点，下一步写自动程序（15 秒自动阶段）',
    'kind.versus.title': '双人对战', 'kind.versus.sub': '2P Versus · P1 的队伍 / 车 / 起点在这页，P2 在「玩家 2」卡里',
    'kind.ai.title': 'AI 对战', 'kind.ai.sub': 'VS AI · 1v1 打 AI，AI 自己挑开局位姿',
    'kind.skills.title': 'Skills 刷分', 'kind.skills.sub': 'Robot Skills · 1 分钟、只有你一辆车，按 Skills 场地和计分规则',
    'kind.next': '下一步', 'kind.nextD': '写自动程序', 'kind.vsGo': '开始对战', 'kind.vsGoD': '两人分屏',
    'kind.aiGo': '开始', 'kind.aiGoD': '打 AI', 'kind.skGo': '开始', 'kind.skGoD': '1:00 计分',
    'kind.needDev': '两个玩家都要先按一下自己的设备',
    'p2.title': '玩家 2', 'p2.p1': 'P1 设备', 'p2.p2': 'P2 设备', 'p2.detect': '检测设备', 'p2.hint': '点「检测设备」，P1、P2 依次按一下自己的键盘 / 手柄（两个手柄、键盘 + 手柄、两人共用一个键盘都行）。P2 是对面联盟，起点在同一侧的对面象限。',
    'aic.title': 'AI 对手', 'aic.hint': 'AI 固定开 DR4B；有自动阶段时下一步先写你的自动程序，AI 按难度挑开局方案和起点。',
    'sk.title': 'Skills', 'sk.kind': '类型', 'sk.driver': 'Driver Skills', 'sk.auton': '自动 Skills',
    'sk.order': 'Match Load 先装', 'sk.orderRed': '红黄 Pin', 'sk.orderBlue': '蓝黄 Pin',
    'sk.best': '最高分', 'sk.bestV': 'Driver {d} · 自动 {a}', 'sk.none': '—',
    'sk.rules': '按手册 RSC：1:00 一整段；固定红方、从西象限（紧挨红方联盟站）出发；所有 Goal 开局是空的；Preload 1 个红黄 Pin；Match Load 只有 3 红黄 Pin + 4 蓝黄 Pin + 7 Cup，只走红方 Loader、随时能装。计分：红半只在红象限 / Midfield 得分，蓝半只在蓝象限 / Midfield；黄半看象限 Toggle 是否翻成象限本身颜色，Midfield 黄半要车结束在 Midfield。',
    'sk.fixed': '红方（Skills 固定）', 'sk.fixedSide': '西象限（Skills 固定）',
  },
  en: {
    'solo.title': 'Solo', 'solo.sub': 'Pick team, robot, loaders and start pose before the match',
    'solo.player': 'Team', 'solo.teamNo': 'Team number', 'solo.teamPh': 'e.g. 1234A', 'solo.alliance': 'Alliance',
    'solo.robot': 'Robot', 'solo.robotList': 'Robot type',
    'solo.st.speed': 'Top speed', 'solo.st.turn': 'Turn in place', 'solo.st.lift': 'Full lift up / down', 'solo.st.reach': 'Claw height',
    'solo.st.note': 'Speed and turn rate are free-speed figures from the motor model (switch the drive gear cartridge under Settings → Controls); slip and load make the real numbers lower.',
    'solo.r.dr4b': 'DR4B', 'solo.r.dr4bD': 'Double reverse four-bar · front claw · rear Toggle flipper',
    'solo.r.cascade': 'Cascade', 'solo.r.cascadeD': 'Cascade linear lift · 3 stages · reaches higher',
    'solo.load': 'Loader contents', 'solo.loadLeft': 'Left loader', 'solo.loadRight': 'Right loader', 'solo.linked': 'Link both',
    'solo.loadHint': 'Click the Cup / Pin to flip it. During the match each empty loader is refilled with this set every 10 s; pressing 1–4 switches to that load mode instead. Left / right as seen from your alliance station.',
    'solo.cup.clear': 'Clear side up', 'solo.cup.gray': 'Gray side up',
    'solo.pin.alliance': '{c} end up', 'solo.pin.yellow': 'Yellow end up', 'solo.pin.YY': 'Double-yellow Pin',
    'solo.c.red': 'Red', 'solo.c.blue': 'Blue',
    'solo.rules': 'Rules', 'solo.start': 'Start position', 'solo.side': 'Start',
    'solo.back': 'Back', 'solo.settings': 'Settings', 'solo.train': 'Practice', 'solo.trainD': 'untimed', 'solo.go': 'Start', 'solo.goD': 'timed match',
    'solo.badStart': 'Start pose is not legal — fix it first',
    'kind.auton.title': 'Auton Test', 'kind.auton.sub': 'Pick robot and start pose, then write the autonomous program (15 s)',
    'kind.versus.title': '2P Versus', 'kind.versus.sub': 'P1 team / robot / start on this page; P2 in the Player 2 card',
    'kind.ai.title': 'VS AI', 'kind.ai.sub': '1v1 against the AI; the AI picks its own start pose',
    'kind.skills.title': 'Skills', 'kind.skills.sub': 'Robot Skills · 1 minute, your robot alone, Skills field and scoring',
    'kind.next': 'Next', 'kind.nextD': 'write autonomous', 'kind.vsGo': 'Start', 'kind.vsGoD': 'split screen',
    'kind.aiGo': 'Start', 'kind.aiGoD': 'vs AI', 'kind.skGo': 'Start', 'kind.skGoD': '1:00 scored run',
    'kind.needDev': 'Both players must press their device first',
    'p2.title': 'Player 2', 'p2.p1': 'P1 device', 'p2.p2': 'P2 device', 'p2.detect': 'Detect devices', 'p2.hint': 'Click "Detect devices", then P1 and P2 each press their keyboard / gamepad in turn (two gamepads, keyboard + gamepad, or one shared keyboard). P2 is the other alliance, starting on the same side in the opposite quadrant.',
    'aic.title': 'AI opponent', 'aic.hint': 'The AI always drives a DR4B. With Autonomous on you write your program next; the AI picks a plan and start pose by difficulty.',
    'sk.title': 'Skills', 'sk.kind': 'Type', 'sk.driver': 'Driver Skills', 'sk.auton': 'Auton Skills',
    'sk.order': 'Load first', 'sk.orderRed': 'Red/yellow Pins', 'sk.orderBlue': 'Blue/yellow Pins',
    'sk.best': 'Best', 'sk.bestV': 'Driver {d} · Auton {a}', 'sk.none': '—',
    'sk.rules': 'Per the manual (RSC): one 1:00 period; red alliance, starting in the West quadrant next to the red station; all Goals start empty; Preload is 1 red/yellow Pin; Match Loads are only 3 red/yellow + 4 blue/yellow Pins + 7 Cups through the red Loaders, any time. Scoring: red halves only in red Quadrants / Midfield, blue halves only in blue Quadrants / Midfield; yellow halves need the Quadrant Toggle set to the Quadrant color, or a Robot ending in the Midfield.',
    'sk.fixed': 'Red (fixed in Skills)', 'sk.fixedSide': 'West quadrant (fixed in Skills)',
  },
});

const ROBOTS = ['dr4b', 'cascade'];
const KINDS = ['solo', 'auton', 'versus', 'ai', 'skills'];
const SK_KEY = 'vexsim.skills.v1';
/** Skills 页的偏好：{ kind: 'driver' | 'auton', order: 'red' | 'blue'（Match Load 先装哪种 Pin） } */
function loadSkillsPrefs() {
  try {
    const v = JSON.parse(localStorage.getItem(SK_KEY) || 'null') || {};
    return { kind: v.kind === 'auton' ? 'auton' : 'driver', order: v.order === 'blue' ? 'blue' : 'red' };
  } catch (e) { return { kind: 'driver', order: 'red' }; }
}
function saveSkillsPrefs(p) { try { localStorage.setItem(SK_KEY, JSON.stringify(p)); } catch (e) { /* 忽略 */ } }
/** Skills 历史最高分（main.js 的 recordBest 存在 vexsim.best.v1 的 skills-driver / skills-auton 里） */
function skillsBest() {
  try {
    const all = JSON.parse(localStorage.getItem('vexsim.best.v1') || '{}') || {};
    const v = (k) => (all[k] && typeof all[k].total === 'number' ? all[k].total : null);
    return { driver: v('skills-driver'), auton: v('skills-auton') };
  } catch (e) { return { driver: null, auton: null }; }
}
const PIN_CYCLE = ['alliance', 'yellow', 'YY'];
const COL = { red: '#e31837', blue: '#2f6fe0', yellow: '#f2c230' };

/** 分段按钮（这一页自己的小版本：value 用字符串比较） */
function seg(options, onPick, cls = '') {
  const box = el('div', 'seg ' + cls);
  const btns = options.map((o) => {
    const b = el('button', null, { onclick: () => onPick(o.value) }, [tx(o.key, o.vars)]);
    b.dataset.value = String(o.value);
    box.append(b);
    return b;
  });
  box.set = (v) => { for (const b of btns) b.classList.toggle('active', b.dataset.value === String(v)); };
  return box;
}

const section = (titleKey, children, cls = '') => el('section', 'solo-card ' + cls, null, [el('h4', null, null, [tx(titleKey)]), ...children]);

/**
 * Loader 里那一组的示意图（Cup 在下、Pin 插在 Cup 里），Cup 和 Pin 各自可点。
 * 返回 { root, draw(unit, alliance) }；onCup() / onPin() 点到时回调
 */
function loaderStack(onCup, onPin) {
  const s = document.createElementNS(SVG_NS, 'svg');
  s.setAttribute('viewBox', '0 0 120 150');
  s.setAttribute('class', 'solo-stack');
  const draw = (u, alliance) => {
    const team = COL[alliance];
    const pinTop = u.pin === 'alliance' ? team : COL.yellow;
    const pinBot = u.pin === 'YY' ? COL.yellow : (u.pin === 'alliance' ? COL.yellow : team);
    const clear = u.cup === 'clear';
    s.innerHTML = `
      <rect x="6" y="6" width="108" height="138" rx="10" class="solo-loader-box"/>
      <g class="solo-pin" data-part="pin">
        <rect x="38" y="16" width="44" height="80" rx="20" fill="transparent"/>
        <path d="M44 56 V36 a16 16 0 0 1 32 0 V56 Z" fill="${pinTop}"/>
        <path d="M44 56 V76 a16 16 0 0 0 32 0 V56 Z" fill="${pinBot}"/>
        <rect x="44" y="20" width="32" height="72" rx="16" fill="none" stroke="rgba(0,0,0,0.45)" stroke-width="2"/>
        <line x1="44" y1="56" x2="76" y2="56" stroke="rgba(0,0,0,0.35)" stroke-width="1.5"/>
      </g>
      <g class="solo-cup" data-part="cup">
        <path d="M24 78 L96 78 L86 134 L34 134 Z" fill="${clear ? 'rgba(190,225,255,0.28)' : '#7d838c'}"
          stroke="${clear ? 'rgba(200,230,255,0.9)' : '#a9b0ba'}" stroke-width="2.5" ${clear ? 'stroke-dasharray="5 3"' : ''}/>
        <ellipse cx="60" cy="78" rx="36" ry="6" fill="${clear ? 'rgba(220,240,255,0.35)' : '#9aa1ab'}" stroke="${clear ? 'rgba(200,230,255,0.9)' : '#b9c0ca'}" stroke-width="2"/>
      </g>`;
  };
  s.addEventListener('click', (e) => {
    const part = e.target.closest('[data-part]');
    if (!part) return;
    if (part.dataset.part === 'cup') onCup(); else onPin();
  });
  return { root: s, draw };
}

/**
 * ctx：{ field, elements, layout, robotFor(type), robotStats(type) → { speed ft/s, turn °/s, up s, down s, reach: [in, in] },
 *        getSetup(), onPlay(setup, mode, kind, extra), onBack(setup, kind), onSettings(), captureDevice(opts) }
 *   extra：versus → { layout, p2Robot, devices }；ai → { level }；其他 → null
 * 返回 { open(kind), close(), isOpen, root, start(mode), kind }
 */
function createSoloSetup(uiRoot, ctx) {
  let cur = normalizeSetup(ctx.getSetup());
  let base = cur;
  let kind = 'solo';
  let vs = loadVersusPrefs(), ai = loadAiPrefs(), sk = loadSkillsPrefs();
  const page = { isOpen: false, kind };

  // ---- 队伍 ----
  const teamIn = el('input', 'solo-team-in', { type: 'text', maxlength: '8', spellcheck: 'false', autocomplete: 'off' });
  const syncTeamPh = () => { teamIn.placeholder = t('solo.teamPh'); };
  teamIn.addEventListener('input', () => {
    const v = teamIn.value.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 8);
    if (v !== teamIn.value) teamIn.value = v;
    cur.team = v;
  });
  const allianceSeg = seg([{ value: 'red', key: 'setup.red' }, { value: 'blue', key: 'setup.blue' }], (v) => {
    if (v === cur.alliance) return;
    cur.alliance = v; cur.start = null; refresh();
  }, 'alliance');
  const fixedAlliance = el('span', 'solo-fixed', null, [tx('sk.fixed')]);
  const teamCard = section('solo.player', [
    el('div', 'solo-row', null, [el('span', 'lbl', null, [tx('solo.teamNo')]), teamIn]),
    el('div', 'solo-row', null, [el('span', 'lbl', null, [tx('solo.alliance')]), allianceSeg, fixedAlliance]),
  ]);

  // ---- 双人对战：玩家 2（设备检测、P2 车型、分屏方式） ----
  let devices = [null, null], capture = null, capturing = -1;
  const devStatus = [el('span', 'solo-dev'), el('span', 'solo-dev')];
  const devBtn = el('button', null, { onclick: () => askAll() }, [tx('p2.detect')]);
  const p2RobotSeg = seg(ROBOTS.map((r) => ({ value: r, key: 'solo.r.' + r })), (v) => { vs.p2Robot = v; p2RobotSeg.set(v); });
  const layoutSeg = seg([{ value: 'h', key: 'vs.layoutH' }, { value: 'v', key: 'vs.layoutV' }], (v) => { vs.layout = v; layoutSeg.set(v); });
  const p2Card = section('p2.title', [
    el('div', 'solo-row', null, [el('span', 'lbl', null, [tx('p2.p1')]), devStatus[0]]),
    el('div', 'solo-row', null, [el('span', 'lbl', null, [tx('p2.p2')]), devStatus[1], el('span', 'grow'), devBtn]),
    el('div', 'solo-row', null, [el('span', 'lbl', null, [tx('vs.p2Robot')]), p2RobotSeg]),
    el('div', 'solo-row', null, [el('span', 'lbl', null, [tx('vs.layout')]), layoutSeg]),
    el('div', 'muted tiny', null, [tx('p2.hint')]),
  ], 'kind-only versus');
  const sharedKb = () => devices[0] && devices[1] && devices[0].kind === 'keyboard' && devices[1].kind === 'keyboard';
  const devLabel = (d) => {
    if (!d) return t('vs.notSet');
    if (d.kind !== 'keyboard') return t('vs.padName', { name: d.name });
    if (!sharedKb()) return t('vs.kbStd');
    return t((d.keymap || 'keyboard1') === 'keyboard2' ? 'vs.kb2' : 'vs.kb1');
  };
  function drawDevices() {
    devStatus.forEach((st, i) => {
      st.textContent = capturing === i ? t('vs.press') : devLabel(devices[i]);
      st.classList.toggle('asking', capturing === i);
      st.classList.toggle('missing', capturing !== i && !devices[i]);
    });
    syncGo();
  }
  function stopCapture() { if (capture) { capture.cancel(); capture = null; } capturing = -1; }
  /** 按顺序问 P1、P2 各用什么设备（和原来的双人对战弹窗一样） */
  async function askAll() {
    stopCapture();
    devices = [null, null];
    for (let i = 0; i < 2; i++) {
      capturing = i;
      drawDevices();
      capture = ctx.captureDevice({ exclude: devices.filter(Boolean) });
      const d = await capture.promise;         // eslint-disable-line no-await-in-loop
      capture = null;
      if (!page.isOpen || kind !== 'versus') { capturing = -1; return; }
      if (!d) { capturing = -1; drawDevices(); return; }   // Esc 取消
      devices[i] = d;
    }
    capturing = -1;
    drawDevices();
  }

  // ---- AI 对战：难度 ----
  const aiDesc = el('div', 'muted small');
  const levelSeg = seg(AI_LEVELS.map((v) => ({ value: v, key: 'ai.lv.' + v })), (v) => { ai.level = v; levelSeg.set(v); aiDesc.textContent = t('ai.lvd.' + v); });
  const aiCard = section('aic.title', [
    el('div', 'solo-row', null, [el('span', 'lbl', null, [tx('ai.level')]), levelSeg]),
    aiDesc,
    el('div', 'muted tiny', null, [tx('aic.hint')]),
  ], 'kind-only ai');

  // ---- Skills：类型、Match Load 先装哪种、最高分、规则说明 ----
  const skKindSeg = seg([{ value: 'driver', key: 'sk.driver' }, { value: 'auton', key: 'sk.auton' }], (v) => { sk.kind = v; skKindSeg.set(v); syncFoot(); });
  const skOrderSeg = seg([{ value: 'red', key: 'sk.orderRed' }, { value: 'blue', key: 'sk.orderBlue' }], (v) => { sk.order = v; skOrderSeg.set(v); });
  const skBest = el('span', 'solo-best');
  const skCard = section('sk.title', [
    el('div', 'solo-row', null, [el('span', 'lbl', null, [tx('sk.kind')]), skKindSeg]),
    el('div', 'solo-row', null, [el('span', 'lbl', null, [tx('sk.order')]), skOrderSeg]),
    el('div', 'solo-row', null, [el('span', 'lbl', null, [tx('sk.best')]), skBest]),
    el('div', 'muted tiny', null, [tx('sk.rules')]),
  ], 'kind-only skills');

  // ---- 机器人：参数条 + 车型列表 ----
  const statBar = (key) => {
    const fill = el('i');
    const val = el('span', 'v');
    const row = el('div', 'solo-stat', null, [el('span', 'k', null, [tx(key)]), el('span', 'bar', null, [fill]), val]);
    row.set = (frac, text) => { fill.style.width = `${Math.round(Math.max(0.04, Math.min(1, frac)) * 100)}%`; val.textContent = text; };
    return row;
  };
  const stats = { speed: statBar('solo.st.speed'), turn: statBar('solo.st.turn'), lift: statBar('solo.st.lift'), reach: statBar('solo.st.reach') };
  const robotName = el('div', 'solo-robot-name');
  const robotDesc = el('div', 'muted small');
  const robotBtns = ROBOTS.map((r) => {
    const b = el('button', 'solo-robot-opt', { onclick: () => { if (cur.robot === r) return; cur.robot = r; refresh(); } }, [
      el('span', 'nm', null, [tx('solo.r.' + r)]),
      el('span', 'muted small', null, [tx('solo.r.' + r + 'D')]),
    ]);
    b.dataset.value = r;
    return b;
  });
  const robotCard = section('solo.robot', [
    el('div', 'solo-robot-head', null, [robotName, robotDesc]),
    el('div', 'solo-stats', null, Object.values(stats)),
    el('div', 'solo-robot-list', null, robotBtns),
    el('div', 'muted tiny', null, [tx('solo.st.note')]),
  ]);
  function drawRobot() {
    const s = ctx.robotStats(cur.robot);
    robotName.textContent = t('solo.r.' + cur.robot);
    robotDesc.textContent = t('solo.r.' + cur.robot + 'D');
    stats.speed.set(s.speed / 8, `${s.speed.toFixed(1)} ft/s`);
    stats.turn.set(s.turn / 900, `${Math.round(s.turn)}°/s`);
    stats.lift.set(1 - (s.up - 0.4) / 2.6, `${s.up.toFixed(1)} s / ${s.down.toFixed(1)} s`);
    stats.reach.set(s.reach[1] / 50, `${s.reach[0].toFixed(1)}–${s.reach[1].toFixed(1)}"`);
    for (const b of robotBtns) b.classList.toggle('active', b.dataset.value === cur.robot);
  }

  // ---- Loader 装填 ----
  const flip = (side, part) => {
    const u = cur.load[side];
    const next = part === 'cup'
      ? { ...u, cup: u.cup === 'clear' ? 'gray' : 'clear' }
      : { ...u, pin: PIN_CYCLE[(PIN_CYCLE.indexOf(u.pin) + 1) % PIN_CYCLE.length] };
    cur.load[side] = next;
    if (cur.load.linked) cur.load[side === 'left' ? 'right' : 'left'] = { ...next };
    drawLoads();
  };
  const loaders = {};
  for (const side of ['left', 'right']) {
    const st = loaderStack(() => flip(side, 'cup'), () => flip(side, 'pin'));
    const id = el('span', 'muted tiny');
    const cap = el('div', 'solo-load-cap');
    loaders[side] = { st, id, cap, root: el('div', 'solo-load', null, [
      el('div', 'solo-load-title', null, [tx(side === 'left' ? 'solo.loadLeft' : 'solo.loadRight'), id]), st.root, cap,
    ]) };
  }
  const linkChk = el('input', null, { type: 'checkbox' });
  linkChk.addEventListener('change', () => {
    cur.load.linked = linkChk.checked;
    if (cur.load.linked) cur.load.right = { ...cur.load.left };
    drawLoads();
  });
  const loadCard = section('solo.load', [
    el('div', 'solo-loads', null, [loaders.left.root, loaders.right.root]),
    el('label', 'solo-link', null, [linkChk, tx('solo.linked')]),
    el('div', 'muted tiny', null, [tx('solo.loadHint')]),
  ]);
  function drawLoads() {
    const sides = loaderSides(ctx.field, cur.alliance);
    const c = t('solo.c.' + cur.alliance);
    for (const side of ['left', 'right']) {
      const u = cur.load[side], L = loaders[side];
      L.st.draw(u, cur.alliance);
      L.id.textContent = sides[side] ? ` · ${sides[side].id}` : '';
      L.cap.textContent = `${t('solo.cup.' + u.cup)} · ${t('solo.pin.' + u.pin, { c })}`;
    }
    linkChk.checked = cur.load.linked;
  }

  // ---- 规则 ----
  const autonSeg = seg([{ value: true, key: 'setup.yes' }, { value: false, key: 'setup.no' }], (v) => { cur.auton = v; autonSeg.set(v); syncFoot(); });
  const preloadSeg = seg([{ value: 'alliance', key: 'setup.alliance' }, { value: 'yellow', key: 'setup.yellow' }], (v) => { cur.preloadUp = v; preloadSeg.set(v); });
  const autonRow = el('div', 'solo-row', null, [el('span', 'lbl', null, [tx('setup.auton')]), autonSeg]);
  const rulesCard = section('solo.rules', [
    autonRow,
    el('div', 'solo-row', null, [el('span', 'lbl', null, [tx('setup.preload')]), preloadSeg]),
  ]);

  // ---- 起始位置 ----
  const sideSeg = seg([{ value: 'left', key: 'setup.left' }, { value: 'right', key: 'setup.right' }], (v) => {
    if (v === cur.side) return;
    cur.side = v; cur.start = null; refresh();
  });
  const quadNote = el('span', 'muted small');
  const fixedSide = el('span', 'solo-fixed', null, [tx('sk.fixedSide')]);
  const editor = startPoseEditor({ field: ctx.field, elements: ctx.elements, layout: ctx.layout, robotFor: ctx.robotFor },
    () => cur, () => { sideSeg.set(cur.side); syncQuad(); syncGo(); });
  const syncQuad = () => {
    const sp = ctx.field.startPositions[`${cur.alliance}-${cur.side}`];
    quadNote.textContent = sp ? t('setup.quadrant', { q: sp.quadrant }) : '';
  };
  const startCard = section('solo.start', [
    el('div', 'solo-row', null, [el('span', 'lbl', null, [tx('solo.side')]), sideSeg, fixedSide, quadNote]),
    editor.root,
  ], 'solo-start');

  // ---- 底栏 ----
  const badNote = el('span', 'solo-bad small');
  const trainBtn = el('button', 'big solo-train', { onclick: () => start('free') }, [icon('free'), el('span', null, null, [tx('solo.train'), el('small', null, null, [tx('solo.trainD')])])]);
  const goLabel = el('span');
  const goBtn = el('button', 'primary big solo-go', { onclick: () => start('timed') }, [icon('play'), goLabel]);
  const GO = { solo: ['solo.go', 'solo.goD'], auton: ['kind.next', 'kind.nextD'], versus: ['kind.vsGo', 'kind.vsGoD'], ai: ['kind.aiGo', 'kind.aiGoD'], skills: ['kind.skGo', 'kind.skGoD'] };
  /** 底栏按钮跟着模式换字：自动段测试 / 自动 Skills / 开了自动阶段的 AI 对战 → 「下一步 · 写自动程序」 */
  function syncFoot() {
    const needCode = kind === 'auton' || (kind === 'skills' && sk.kind === 'auton') || (kind === 'ai' && cur.auton) || (kind === 'versus' && cur.auton);
    const [a, b] = needCode ? GO.auton : GO[kind];
    goLabel.innerHTML = '';
    goLabel.append(tx(a), el('small', null, null, [tx(b)]));
    trainBtn.classList.toggle('hidden', kind !== 'solo' && kind !== 'skills');
  }
  const foot = el('div', 'solo-foot', null, [
    el('button', 'big ghost', { onclick: () => close(true) }, [icon('back'), tx('solo.back')]),
    el('button', 'big', { onclick: () => ctx.onSettings() }, [icon('gear'), tx('solo.settings')]),
    el('span', 'grow'), badNote, trainBtn, goBtn,
  ]);
  function syncGo() {
    const ok = editor.check().ok;
    const devOk = kind !== 'versus' || (devices[0] && devices[1]);
    goBtn.disabled = !ok || !devOk;
    trainBtn.disabled = !ok;
    badNote.textContent = !ok ? t('solo.badStart') : devOk ? '' : t('kind.needDev');
  }

  const titleEl = el('h2'), subEl = el('div', 'muted small');
  const head = el('div', 'solo-head', null, [
    el('div', null, null, [titleEl, subEl]),
    el('button', 'modal-close', { title: 'Esc', onclick: () => close(true) }, ['✕']),
  ]);
  const root = el('div', 'solo-page hidden', null, [
    el('div', 'solo-inner panel', null, [
      head,
      el('div', 'solo-grid', null, [
        el('div', 'solo-col', null, [teamCard, p2Card, aiCard, skCard, robotCard, loadCard, rulesCard]),
        el('div', 'solo-col', null, [startCard]),
      ]),
      foot,
    ]),
  ]);
  uiRoot.appendChild(root);

  function refresh() {
    page.kind = kind;
    for (const k of KINDS) root.classList.toggle('kind-' + k, k === kind);
    titleEl.innerHTML = ''; subEl.innerHTML = '';
    titleEl.append(tx(kind === 'solo' ? 'solo.title' : 'kind.' + kind + '.title'));
    subEl.append(tx(kind === 'solo' ? 'solo.sub' : 'kind.' + kind + '.sub'));
    const skills = kind === 'skills';
    allianceSeg.classList.toggle('hidden', skills); fixedAlliance.classList.toggle('hidden', !skills);
    sideSeg.classList.toggle('hidden', skills); fixedSide.classList.toggle('hidden', !skills);
    autonRow.classList.toggle('hidden', skills || kind === 'auton');
    p2RobotSeg.set(vs.p2Robot); layoutSeg.set(vs.layout);
    levelSeg.set(ai.level); aiDesc.textContent = t('ai.lvd.' + ai.level);
    skKindSeg.set(sk.kind); skOrderSeg.set(sk.order);
    const b = skillsBest(), f = (v) => (v === null ? t('sk.none') : String(v));
    skBest.textContent = t('sk.bestV', { d: f(b.driver), a: f(b.auton) });
    drawDevices();
    syncFoot();
    allianceSeg.set(cur.alliance);
    sideSeg.set(cur.side);
    autonSeg.set(cur.auton);
    preloadSeg.set(cur.preloadUp);
    root.classList.toggle('blue', cur.alliance === 'blue');
    syncQuad();
    drawRobot();
    drawLoads();
    editor.redraw();
    syncGo();
  }
  onLangChange(() => { syncTeamPh(); if (page.isOpen) refresh(); });
  syncTeamPh();

  function start(mode) {
    if (!editor.check().ok) return;
    if (kind === 'versus' && mode === 'timed' && !(devices[0] && devices[1])) return;
    const s = normalizeSetup(cur);
    let extra = null;
    if (kind === 'versus') { vs.p1Alliance = s.alliance; vs.auton = s.auton; saveVersusPrefs(vs); extra = { layout: vs.layout, p2Robot: vs.p2Robot, devices: devices.map((d) => ({ ...d })) }; }
    else if (kind === 'ai') { ai.alliance = s.alliance; ai.auton = s.auton; saveAiPrefs(ai); extra = { level: ai.level }; }
    else if (kind === 'skills') { saveSkillsPrefs(sk); s.skills = sk.kind; s.skillsOrder = sk.order; s.auton = sk.kind === 'auton'; }
    else if (kind === 'auton') s.auton = true;
    stopCapture();
    hide();
    ctx.onPlay(s, mode, kind, extra, saveable());
  }
  /** 存回主菜单的开局设置：Skills 固定的红方 / 西象限不往回写 */
  function saveable() {
    const s = normalizeSetup(cur);
    return kind === 'skills' ? { ...s, alliance: base.alliance, side: base.side, start: base.start } : s;
  }
  function hide() { root.classList.add('hidden'); page.isOpen = false; }
  function close(save) {
    if (!page.isOpen) return;
    stopCapture();
    hide();
    if (save) ctx.onBack(saveable(), kind);
  }
  function open(k) {
    kind = KINDS.includes(k) ? k : 'solo';
    base = normalizeSetup(ctx.getSetup());
    cur = normalizeSetup(base);
    vs = loadVersusPrefs(); ai = loadAiPrefs(); sk = loadSkillsPrefs();
    if (kind === 'skills') { cur.alliance = 'red'; cur.side = 'left'; cur.start = null; }
    devices = [null, null];
    teamIn.value = cur.team;
    root.classList.remove('hidden');
    page.isOpen = true;
    refresh();
    if (kind === 'versus') askAll();
  }
  // Enter = 开始（焦点在输入框里也行，队号填完直接回车）；Esc 由 main.js 的暂停键链路关掉
  window.addEventListener('keydown', (e) => {
    if (!page.isOpen || e.repeat || e.defaultPrevented) return;
    if (document.querySelector('.modal-wrap:not(.hidden)')) return;   // 设置等弹窗盖在上面时不算
    if (e.code !== 'Enter' && e.code !== 'NumpadEnter') return;
    if (e.target && e.target.closest && e.target.closest('textarea, select, button')) return;
    e.preventDefault();
    start('timed');
  });

  return Object.assign(page, { root, open, close, start, refresh });
}

return { createSoloSetup };
});
