// HUD、菜单、面板（SPEC 第 3 节 ui.js）
// ---------------------------------------------------------------
// 纯 DOM，不用框架。所有界面文字走 i18n 语言表。样式在 css/style.css（暗黑电竞工业风，CSS 变量）。
//
// 界面有两个状态（body 上的类，见 createShell）：
//   state-menu：左侧主菜单 + 3D 展台（相机绕车慢转，见 camera.js 的 orbit）
//   state-game：主菜单向左滑出，显示比赛 HUD（顶部计时器 + 红蓝比分板）、左上 [ESC]、右上 FPS / 物理延迟
// 这里只建 DOM、绑事件；具体做什么（开比赛、打开设置……）由 main.js 通过回调传进来。

// 依赖：js/i18n.js
VEX.define("js/ui.js", ["js/i18n.js"], function () {
'use strict';
const { t, onLangChange, addStrings, getLang, setLang } = VEX.req("js/i18n.js");

/** 建元素：el('div', 'cls', { text, html, title, onclick }, [children]) */
function el(tag, cls, props, children) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (props) {
    for (const k of Object.keys(props)) {
      const v = props[k];
      if (k === 'text') e.textContent = v;
      else if (k === 'html') e.innerHTML = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'style') Object.assign(e.style, v);
      else e.setAttribute(k, v);
    }
  }
  if (children) for (const c of children) if (c) e.append(c);
  return e;
}

/** 带 i18n 的文字节点：语言切换时自动更新 */
function tx(key, vars) {
  const span = document.createElement('span');
  const upd = () => { span.textContent = t(key, vars); };
  upd();
  onLangChange(upd);
  return span;
}

function button(key, onClick, cls = '') {
  const b = el('button', cls, { onclick: onClick });
  b.append(tx(key));
  return b;
}

/** 弹出面板（模态）：返回 { root, body, open(), close(), isOpen } */
function modal(uiRoot, titleKey, opts = {}) {
  const body = el('div', 'modal-body');
  const closeBtn = el('button', 'modal-close', { title: 'Esc', onclick: () => m.close() }, ['✕']);
  const head = el('div', 'modal-head', null, [el('h3', null, null, [tx(titleKey)]), closeBtn]);
  const box = el('div', 'modal panel' + (opts.wide ? ' wide' : ''), null, [head, body]);
  const root = el('div', 'modal-wrap hidden', { onclick: (e) => { if (e.target === root) m.close(); } }, [box]);
  uiRoot.appendChild(root);
  const m = {
    root, body, isOpen: false, onClose: null,
    open() { root.classList.remove('hidden'); m.isOpen = true; },
    close() { root.classList.add('hidden'); m.isOpen = false; if (m.onClose) m.onClose(); },
    toggle() { m.isOpen ? m.close() : m.open(); },
  };
  return m;
}

/** 选项卡：tabs = [{ key, build(container) }]，按需构建（第一次打开时才 build） */
function tabs(container, list) {
  const bar = el('div', 'tabs');
  const pane = el('div', 'tab-pane');
  container.append(bar, pane);
  const built = new Map();
  let active = null;
  const show = (i) => {
    active = i;
    [...bar.children].forEach((b, j) => b.classList.toggle('active', j === i));
    for (const [j, node] of built) node.classList.toggle('hidden', j !== i);
    if (!built.has(i)) {
      const node = el('div');
      pane.append(node);
      built.set(i, node);
      Promise.resolve(list[i].build(node)).catch((e) => { node.textContent = String(e); console.error(e); });
    }
  };
  list.forEach((tab, i) => bar.append(button(tab.key, () => show(i))));
  return { show, get active() { return active; } };
}

/** 滑块行：label、min、max、step、value、onInput(v)、format(v) */
function sliderRow(labelKey, min, max, step, value, onInput, format = (v) => String(v)) {
  const val = el('span', 'val', { text: format(value) });
  const input = el('input', null, { type: 'range', min, max, step, value });
  // 已选部分的填充比例（CSS 的 --p，科技风进度条）
  const fill = () => input.style.setProperty('--p', ((+input.value - min) / (max - min) * 100).toFixed(1) + '%');
  fill();
  input.addEventListener('input', () => { const v = +input.value; val.textContent = format(v); fill(); onInput(v); });
  const row = el('label', 'row', null, [el('span', 'lbl', null, [tx(labelKey)]), input, val]);
  row.set = (v) => { input.value = v; val.textContent = format(+v); fill(); };
  return row;
}

/** 开关行：左边文字、右边滑动开关（checkbox 换皮，见 CSS） */
function checkRow(labelKey, checked, onChange, vars) {
  const input = el('input', null, { type: 'checkbox', role: 'switch' });
  input.checked = !!checked;
  input.addEventListener('change', () => onChange(input.checked));
  const row = el('label', 'row check', null, [el('span', 'lbl', null, [tx(labelKey, vars)]), input]);
  row.set = (v) => { input.checked = !!v; };
  return row;
}

function selectRow(labelKey, options, value, onChange) {
  const sel = el('select');
  for (const o of options) {
    const opt = el('option', null, { value: o.value });
    opt.append(tx(o.key));
    sel.append(opt);
  }
  sel.value = value;
  sel.addEventListener('change', () => onChange(sel.value));
  const row = el('label', 'row', null, [el('span', 'lbl', null, [tx(labelKey)]), sel]);
  row.set = (v) => { sel.value = v; };
  return row;
}

// ================= HUD（12.5） =================

addStrings({
  zh: {
    'hud.red': '红方', 'hud.blue': '蓝方',
    'hud.pin': 'Pin', 'hud.yellow': '黄', 'hud.mid': '中场', 'hud.auto': 'Auto',
    'hud.pinTip': '联盟色 Pin 半（每个 5 分）', 'hud.yellowTip': '归属本方的黄色 Pin 半（每个 10 分）',
    'hud.midTip': 'Midfield 里的本方车（每辆 8 分）', 'hud.autoTip': 'Autonomous Bonus',
    'hud.toggles': 'Toggle', 'hud.neutral': '中性',
    'hud.color.red': '红', 'hud.color.blue': '蓝', 'hud.color.yellow': '黄',
    'hud.awp': 'AWP', 'hud.awp.pins': 'Pin {v}/{n}', 'hud.awp.goals': 'Goal {v}/{n}', 'hud.awp.perim': '不碰围栏', 'hud.awp.viol': '无违规',
    'hud.awp.pinsTip': '本方 Placed Pin（有至少一半为本方得分，不计对面象限）≥ {n}',
    'hud.awp.goalsTip': '至少 {n} 个 Goal 各含 ≥ {k} 个本方得分的 Pin（不计对面象限）',
    'hud.awp.perimTip': '自动阶段结束时本方车不接触围栏', 'hud.awp.violTip': '自动阶段没有违规（越线）',
    'hud.phase.free': '无限训练',
  },
  en: {
    'hud.red': 'Red', 'hud.blue': 'Blue',
    'hud.pin': 'Pin', 'hud.yellow': 'Yel', 'hud.mid': 'Mid', 'hud.auto': 'Auto',
    'hud.pinTip': 'Alliance-colored Pin halves (5 pts each)', 'hud.yellowTip': 'Owned yellow Pin halves (10 pts each)',
    'hud.midTip': 'Own robots in the Midfield (8 pts each)', 'hud.autoTip': 'Autonomous Bonus',
    'hud.toggles': 'Toggle', 'hud.neutral': 'Neutral',
    'hud.color.red': 'Red', 'hud.color.blue': 'Blue', 'hud.color.yellow': 'Yellow',
    'hud.awp': 'AWP', 'hud.awp.pins': 'Pins {v}/{n}', 'hud.awp.goals': 'Goals {v}/{n}', 'hud.awp.perim': 'Off wall', 'hud.awp.viol': 'No violation',
    'hud.awp.pinsTip': 'Own Placed Pins (at least one half scoring for you, excluding opposite quadrants) ≥ {n}',
    'hud.awp.goalsTip': 'At least {n} Goals each holding ≥ {k} of your scoring Pins (excluding opposite quadrants)',
    'hud.awp.perimTip': 'Your robot not touching the field perimeter when Autonomous ends', 'hud.awp.violTip': 'No violation (line crossing) during Autonomous',
    'hud.phase.free': 'Free practice',
  },
});

/**
 * HUD：计时器、当前阶段、双方总分与分项、四个 Toggle 的当前状态、Match Load 余量、AWP 各条件的实时进度。
 * 只在计分 / 计时事件到来时改文字（不在渲染循环里）。
 */
function createHud(uiRoot, opts = {}) {
  const side = (a) => {
    const total = el('div', 'hud-total', { text: '0' });
    const mk = (labelKey, tipKey) => {
      const v = el('b', null, { text: '0' });
      const item = el('span', 'hud-item', { title: t(tipKey) }, [tx(labelKey), ' ', v]);
      onLangChange(() => { item.title = t(tipKey); });
      return { item, v };
    };
    const pin = mk('hud.pin', 'hud.pinTip'), yel = mk('hud.yellow', 'hud.yellowTip'), mid = mk('hud.mid', 'hud.midTip'), auto = mk('hud.auto', 'hud.autoTip');
    auto.item.classList.add('hidden');
    mid.item.classList.add('hidden');
    const root = el('div', 'hud-side ' + a, null, [
      el('div', 'hud-name', null, [tx('hud.' + a)]), total,
      el('div', 'hud-break', null, [pin.item, yel.item, mid.item, auto.item]),
    ]);
    return { root, total, pin, yel, mid, auto };
  };
  const red = side('red'), blue = side('blue');
  const clock = el('div', 'hud-clock', { text: '∞' });
  const phase = el('div', 'hud-phase');
  const phaseText = tx('hud.phase.free');
  phase.append(phaseText);
  const center = el('div', 'hud-center', null, [clock, phase]);
  const board = el('div', 'hud-board panel', null, [red.root, center, blue.root]);

  // Toggle 状态
  const toggleChips = {};
  const toggleRow = el('div', 'hud-toggles', null, [el('span', 'hud-lbl', null, [tx('hud.toggles')])]);
  for (const id of opts.toggleIds || ['N', 'E', 'S', 'W']) {
    const c = el('span', 'hud-chip tg neutral', { text: id });
    toggleChips[id] = c;
    toggleRow.append(c);
  }
  // AWP 进度
  const awpChips = [];
  const awpRow = el('div', 'hud-awp', null, [el('span', 'hud-lbl', null, [el('b', null, null, [tx('hud.awp')])])]);
  for (let i = 0; i < 4; i++) { const c = el('span', 'hud-chip awp'); awpChips.push(c); awpRow.append(c); }
  // Skills：Match Load 还剩多少（3 红黄 Pin + 4 蓝黄 Pin + 7 Cup，用完就没有）
  const poolRow = el('div', 'hud-pool hidden');
  const sub = el('div', 'hud-sub panel', null, [toggleRow, awpRow, poolRow]);
  const banner = el('div', 'hud-banner hidden');
  const root = el('div', 'hud', null, [board, sub, banner]);
  uiRoot.appendChild(root);

  let alliance = opts.alliance || 'red';
  let last = null;
  let skills = null, pool = null;
  const redName = red.root.querySelector('.hud-name');
  // 队伍要求：实时比分不算 Midfield 里的车（车分和 Midfield 黄色 Pin 的归属都在比赛结束时才结算），
  // 所以「中场」这一项只在比赛结束后（Worker 发来 final）才显示
  const fill = (s, o, final) => {
    const v = o.total + (o.autoBonus || 0);
    if (v !== s._lastV) {
      s.total.textContent = String(v);
      // 分数涨了闪一下（CSS 里的 .bump 动画）；先移除再加，保证连续得分也能重放动画
      if (s._lastV !== undefined && v > s._lastV) {
        s.total.classList.remove('bump');
        void s.total.offsetWidth;
        s.total.classList.add('bump');
      }
      s._lastV = v;
    }
    s.pin.v.textContent = String(o.pinHalves);
    s.yel.v.textContent = String(o.owned);
    s.mid.v.textContent = String(o.midfieldRobots);
    s.mid.item.classList.toggle('hidden', !final);
    s.auto.item.classList.toggle('hidden', !o.autoBonus);
    s.auto.v.textContent = '+' + (o.autoBonus || 0);
  };
  const render = () => {
    if (!last) return;
    const sc = last.score;
    fill(red, sc.red, !!last.final); fill(blue, sc.blue, !!last.final);
    const tg = last.toggles || {};
    for (const id of Object.keys(toggleChips)) {
      const st = tg[id];
      const c = toggleChips[id];
      c.className = 'hud-chip tg ' + (st || 'neutral');
      c.title = `${id}：${st ? t('hud.color.' + st) : t('hud.neutral')}`;
    }
    const aw = last.awp && last.awp[alliance];
    if (aw) {
      const [c1, c2, c3, c4] = aw.conds;
      const rules = opts.awpRules || { minPins: 7, minGoals: 3, pinsPerGoal: 2 };
      const set = (chip, ok, text, tip) => { chip.className = 'hud-chip awp ' + (ok ? 'ok' : 'no'); chip.textContent = (ok ? '✓ ' : '✗ ') + text; chip.title = tip; };
      set(awpChips[0], c1.ok, t('hud.awp.pins', { v: c1.value, n: c1.need }), t('hud.awp.pinsTip', { n: c1.need }));
      set(awpChips[1], c2.ok, t('hud.awp.goals', { v: c2.value, n: c2.need }), t('hud.awp.goalsTip', { n: c2.need, k: rules.pinsPerGoal }));
      set(awpChips[2], c3.ok, t('hud.awp.perim'), t('hud.awp.perimTip'));
      set(awpChips[3], c4.ok, t('hud.awp.viol'), t('hud.awp.violTip'));
      awpRow.classList.toggle('done', !!aw.ok);
    }
  };
  onLangChange(render);

  const api = {
    root,
    /** Worker 的 'score' 消息 */
    setScore(msg) { last = msg; render(); },
    /** 本方颜色（AWP 进度按本方显示） */
    setAlliance(a) { alliance = a; render(); },
    /** Skills（'driver' | 'auton' | null）：只显示一栏总分，不显示 AWP，显示 Match Load 剩余 */
    setSkills(kind) {
      skills = kind || null;
      board.classList.toggle('skills', !!skills);
      blue.root.classList.toggle('hidden', !!skills);
      awpRow.classList.toggle('hidden', !!skills);
      drawPool();
      redName.innerHTML = '';
      redName.append(tx(skills ? 'hud.skills.' + skills : 'hud.red'));
    },
    setPool(p) { pool = p || null; drawPool(); },
    /** 计时器文字、阶段（i18n 键）、附加样式（endgame 等） */
    setClock(text, phaseKey, cls) {
      clock.textContent = text;
      phaseText.textContent = t(phaseKey);
      board.className = 'hud-board panel' + (cls ? ' ' + cls : '');
    },
    /** 横幅提示（越线、Endgame、高度警告等）；text 为空则隐藏 */
    setBanner(text, cls) { banner.textContent = text || ''; banner.className = 'hud-banner' + (text ? '' : ' hidden') + (cls ? ' ' + cls : ''); },
    setVisible(v) { root.classList.toggle('hidden', !v); },
  };
  function drawPool() {
    const p = pool;
    poolRow.classList.toggle('hidden', !skills || !p);
    if (!p) return;
    poolRow.innerHTML = '';
    poolRow.append(el('span', 'hud-lbl', null, [tx('hud.pool')]),
      el('span', 'hud-chip pool' + (p.RY ? '' : ' out'), { text: t('hud.pool.RY', { n: p.RY }) }),
      el('span', 'hud-chip pool' + (p.BY ? '' : ' out'), { text: t('hud.pool.BY', { n: p.BY }) }),
      el('span', 'hud-chip pool' + (p.cups ? '' : ' out'), { text: t('hud.pool.cups', { n: p.cups }) }));
  }
  return api;
}

// ================= 比赛提示层（8.2）：倒计时大字、阶段提示、自动阶段结果、按键继续；赛后总结 =================

addStrings({
  zh: {
    'hud.phase.pre': '赛前', 'hud.phase.countdown': '倒计时', 'hud.phase.auton': '自动阶段', 'hud.phase.gap': '间隔',
    'hud.phase.driver': '手动阶段', 'hud.phase.endgame': '手动阶段 · Endgame', 'hud.phase.grace': '0:00 · 宽限',
    'hud.phase.over': '比赛结束',
    'hud.viol': '越线：自动阶段违规（Auto Bonus 判给对方，本方失去 AWP 资格）',
    'hud.rescued': '车卡出场地了，已放回起点',
    'hud.endgame': 'Endgame', 'hud.height': 'Midfield 内车高超过 18"（仅提示，不判罚）',
    'mo.auton': '自动阶段', 'mo.driver': '手动阶段', 'mo.endgame': 'Endgame！', 'mo.disabled': '0:00 · 车已失能',
    'mo.autonEnd': '自动阶段结束', 'mo.bonus': 'Auto Bonus', 'mo.bonusViol': '（{a}越线违规，判给对方）', 'mo.bonusBoth': '（双方都越线违规，都不得）', 'mo.bonusTie': '（平局各 6）',
    'mo.awp': '本方 AWP', 'mo.awpOk': '达成 ✓', 'mo.awpNo': '未达成 ✗', 'mo.continue': '继续（Enter）', 'mo.auto3': '3 秒后自动进入手动阶段…',
    'awp.c1': '本方 Placed Pin ≥ {n}（{v}/{n}）', 'awp.c2': '至少 {n} 个 Goal 各含 ≥ 2 个本方得分的 Pin（{v}/{n}）',
    'awp.c3': '自动阶段结束时车不接触围栏', 'awp.c4': '自动阶段没有违规（越线）',
    'sum.title': '赛后总结', 'sum.item': '项目', 'sum.pins': '联盟色 Pin 半（×5）', 'sum.owned': '归属的黄色 Pin 半（×10）',
    'sum.mid': 'Midfield 里的车（×8）', 'sum.bonus': 'Auto Bonus', 'sum.total': '总分', 'sum.awpNone': '（没有自动阶段）',
    'sum.unmet': '没满足：', 'sum.toggles': '比赛结束时的 Toggle', 'sum.again': '再来一局', 'sum.setup': '开局设置', 'sum.close': '关闭',
    'sum.check': '全场计算与增量结果一致', 'sum.checkBad': '全场计算与增量结果不一致（见控制台）',
    'sum.midNote': 'Midfield 里的车（和 Midfield 里黄色 Pin 的归属）只在比赛结束时结算，比赛中的实时比分不含这一项。',
    'sum.stats': '本场统计（本方）', 'sum.place': '放入 Goal', 'sum.placeV': '{n} 次（Pin {p} 个 · Cup {c} 个）',
    'sum.cycle': '平均每次放入间隔', 'sum.cycleV': '{v} 秒（最快 {b} 秒）', 'sum.carry': '抓取 → 放入平均用时', 'sum.sec': '{v} 秒',
    'sum.grabs': '抓取次数', 'sum.ppm': '每分钟得分', 'sum.tgl': 'Toggle 翻转', 'sum.tglV': '{n} 次（翻成本方颜色 {o} 次）· 结束时本方颜色 {k} / {all}',
    'sum.best': '历史最高分', 'sum.bestNew': '{v}（新纪录！）', 'sum.bestOld': '{v}（这局 {cur}）', 'sum.bestSlotA': '有自动阶段', 'sum.bestSlotD': '没有自动阶段',
    'sum.none': '—',
    'sum.winRed': '红方获胜', 'sum.winBlue': '蓝方获胜', 'sum.tie': '平局', 'sum.p1': 'P1', 'sum.p2': 'P2',
    'hud.skills.driver': 'Driver Skills', 'hud.skills.auton': '自动 Skills', 'hud.pool': 'Match Load 剩余',
    'hud.pool.RY': '红黄 Pin {n}', 'hud.pool.BY': '蓝黄 Pin {n}', 'hud.pool.cups': 'Cup {n}',
    'sum.skills.driver': 'Driver Skills 得分', 'sum.skills.auton': '自动 Skills 得分',
    'sum.sk.pins': '得分的红 / 蓝 Pin 半（×5）', 'sum.sk.owned': '归属的黄色 Pin 半（×10）', 'sum.sk.mid': '结束在 Midfield 的车（×8）',
    'sum.sk.rule': 'Skills 规则（手册 RSC3）：红半只在红色象限或 Midfield 的 Goal 里得分，蓝半只在蓝色象限或 Midfield 里得分；象限里的黄半要那个象限的 Toggle 翻成象限本身的颜色，Midfield 里的黄半要有车结束在 Midfield。',
    'sum.sk.left': '没用完的 Match Load：红黄 Pin {RY} · 蓝黄 Pin {BY} · Cup {cups}',
    'sum.bestSlotSD': 'Driver Skills', 'sum.bestSlotSA': '自动 Skills',
  },
  en: {
    'hud.phase.pre': 'Pre-match', 'hud.phase.countdown': 'Countdown', 'hud.phase.auton': 'Autonomous', 'hud.phase.gap': 'Break',
    'hud.phase.driver': 'Driver control', 'hud.phase.endgame': 'Driver · Endgame', 'hud.phase.grace': '0:00 · settling',
    'hud.phase.over': 'Match over',
    'hud.viol': 'Line crossed: Autonomous violation (bonus goes to the opponent, no AWP)',
    'hud.rescued': 'Robot fell out of the field — returned to its start',
    'hud.endgame': 'Endgame', 'hud.height': 'Robot in the Midfield is taller than 18" (warning only)',
    'mo.auton': 'Autonomous', 'mo.driver': 'Driver control', 'mo.endgame': 'Endgame!', 'mo.disabled': '0:00 · robot disabled',
    'mo.autonEnd': 'Autonomous over', 'mo.bonus': 'Auto Bonus', 'mo.bonusViol': ' ({a} crossed the line — awarded to the opponent)', 'mo.bonusBoth': ' (both crossed the line — no bonus)', 'mo.bonusTie': ' (tie: 6 each)',
    'mo.awp': 'Your AWP', 'mo.awpOk': 'achieved ✓', 'mo.awpNo': 'not achieved ✗', 'mo.continue': 'Continue (Enter)', 'mo.auto3': 'Driver control starts in 3 s…',
    'awp.c1': 'Own Placed Pins ≥ {n} ({v}/{n})', 'awp.c2': 'At least {n} Goals each with ≥ 2 of your scoring Pins ({v}/{n})',
    'awp.c3': 'Robot not touching the perimeter when Autonomous ends', 'awp.c4': 'No Autonomous violation (line crossing)',
    'sum.title': 'Match summary', 'sum.item': 'Item', 'sum.pins': 'Alliance Pin halves (×5)', 'sum.owned': 'Owned yellow Pin halves (×10)',
    'sum.mid': 'Robots in the Midfield (×8)', 'sum.bonus': 'Auto Bonus', 'sum.total': 'Total', 'sum.awpNone': '(no Autonomous period)',
    'sum.unmet': 'Not met: ', 'sum.toggles': 'Toggles at the end', 'sum.again': 'Play again', 'sum.setup': 'Match setup', 'sum.close': 'Close',
    'sum.check': 'Full recount matches the incremental score', 'sum.checkBad': 'Full recount differs from the incremental score (see console)',
    'sum.midNote': 'Robots in the Midfield (and who owns the yellow Pins in the Midfield) are scored only when the match ends; the live score leaves them out.',
    'sum.stats': 'Match stats (your alliance)', 'sum.place': 'Placed into Goals', 'sum.placeV': '{n} times ({p} Pins · {c} Cups)',
    'sum.cycle': 'Average time between placements', 'sum.cycleV': '{v} s (fastest {b} s)', 'sum.carry': 'Average grab → place time', 'sum.sec': '{v} s',
    'sum.grabs': 'Grabs', 'sum.ppm': 'Points per minute', 'sum.tgl': 'Toggle flips', 'sum.tglV': '{n} ({o} to your color) · your color at the end: {k} / {all}',
    'sum.best': 'Best score', 'sum.bestNew': '{v} (new record!)', 'sum.bestOld': '{v} (this match {cur})', 'sum.bestSlotA': 'with Autonomous', 'sum.bestSlotD': 'without Autonomous',
    'sum.none': '—',
    'sum.winRed': 'Red wins', 'sum.winBlue': 'Blue wins', 'sum.tie': 'Tie', 'sum.p1': 'P1', 'sum.p2': 'P2',
    'hud.skills.driver': 'Driver Skills', 'hud.skills.auton': 'Auton Skills', 'hud.pool': 'Match Loads left',
    'hud.pool.RY': 'Red/yellow Pin {n}', 'hud.pool.BY': 'Blue/yellow Pin {n}', 'hud.pool.cups': 'Cup {n}',
    'sum.skills.driver': 'Driver Skills score', 'sum.skills.auton': 'Auton Skills score',
    'sum.sk.pins': 'Scored red / blue Pin halves (×5)', 'sum.sk.owned': 'Owned yellow Pin halves (×10)', 'sum.sk.mid': 'Robot ending in the Midfield (×8)',
    'sum.sk.rule': 'Skills rules (RSC3): red halves score only in red Quadrants or the Midfield, blue halves only in blue Quadrants or the Midfield; yellow halves in a Quadrant need that Quadrant\'s Toggle set to the Quadrant\'s color, in the Midfield they need a Robot ending in the Midfield.',
    'sum.sk.left': 'Unused Match Loads: red/yellow Pins {RY} · blue/yellow Pins {BY} · Cups {cups}',
    'sum.bestSlotSD': 'Driver Skills', 'sum.bestSlotSA': 'Auton Skills',
  },
});

/** AWP 各条件的说明文字（未满足的列出来） */
function awpCondText(i, c) {
  return t('awp.c' + (i + 1), { n: c.need, v: c.value });
}

/** 屏幕中间的比赛提示：大字（倒计时、阶段）+ 自动阶段结果面板 */
function createMatchOverlay(uiRoot, onContinue) {
  const big = el('div', 'mo-big hidden');
  const panel = el('div', 'mo-panel panel hidden');
  const root = el('div', 'match-overlay', null, [big, panel]);
  uiRoot.appendChild(root);
  let bigTimer = 0;
  return {
    /** 大字提示；ms = 0 表示一直显示，直到下一次 flash / hideBig */
    flash(text, ms = 1200, cls = '') {
      big.textContent = text;
      big.className = 'mo-big' + (cls ? ' ' + cls : '');
      clearTimeout(bigTimer);
      if (ms > 0) bigTimer = setTimeout(() => big.classList.add('hidden'), ms);
    },
    hideBig() { clearTimeout(bigTimer); big.classList.add('hidden'); },
    /** 自动阶段结束的结果（Auto Bonus、本方 AWP）；waitForContinue = 显示「继续」按钮 */
    showAuton(res, alliance, waitForContinue) {
      panel.innerHTML = '';
      const b = res.bonus;
      let note = '';
      const vr = res.violation.red, vb = res.violation.blue;
      if (vr && vb) note = t('mo.bonusBoth');
      else if (vr || vb) note = t('mo.bonusViol', { a: t(vr ? 'hud.red' : 'hud.blue') });
      else if (b.red === b.blue) note = t('mo.bonusTie');
      const aw = res.awp[alliance];
      const list = el('ul', 'mo-unmet');
      aw.conds.forEach((c, i) => { if (!c.ok) list.append(el('li', null, { text: awpCondText(i, c) })); });
      panel.append(
        el('h3', null, { text: t('mo.autonEnd') }),
        el('div', 'mo-line', null, [el('b', null, { text: t('mo.bonus') + '：' }), el('span', 'red', { text: t('hud.red') + ' ' + b.red }), ' · ', el('span', 'blue', { text: t('hud.blue') + ' ' + b.blue }), note]),
        el('div', 'mo-line', null, [el('b', null, { text: t('mo.awp') + '：' }), el('span', aw.ok ? 'ok' : 'no', { text: t(aw.ok ? 'mo.awpOk' : 'mo.awpNo') })]),
        aw.ok ? null : list,
        waitForContinue ? el('button', 'primary big', { onclick: () => onContinue() }, [tx('mo.continue')]) : el('div', 'muted', { text: t('mo.auto3') }),
      );
      panel.classList.remove('hidden');
    },
    hidePanel() { panel.classList.add('hidden'); },
  };
}

/**
 * 赛后总结（8.2 第 9 步）：总分、分项、Auto Bonus、AWP（未达成时列出哪一条没满足）、
 * 本场统计（放入次数、平均用时、Toggle 翻转……）、历史最高分。
 * best：{ best, prev, isNew }（main.js 的 recordBest）
 */
function createSummary(uiRoot, handlers) {
  const m = modal(uiRoot, 'sum.title', { wide: true });
  return {
    modal: m,
    open(res, alliance, best) {
      m.body.innerHTML = '';
      if (res.skills) { openSkills(res, best); return; }
      const row = (key, r, b) => el('tr', null, null, [el('td', null, null, [tx(key)]), el('td', 'num red', { text: r }), el('td', 'num blue', { text: b })]);
      const R = res.red, B = res.blue;
      const table = el('table', 'keys summary', null, [
        el('tr', null, null, [el('th', null, null, [tx('sum.item')]), el('th', 'num red', null, [tx('hud.red')]), el('th', 'num blue', null, [tx('hud.blue')])]),
        row('sum.pins', `${R.pinHalves} → ${R.pinPts}`, `${B.pinHalves} → ${B.pinPts}`),
        row('sum.owned', `${R.owned} → ${R.ownedPts}`, `${B.owned} → ${B.ownedPts}`),
        row('sum.mid', `${R.midfieldRobots} → ${R.midfieldPts}`, `${B.midfieldRobots} → ${B.midfieldPts}`),
        row('sum.bonus', String(R.autoBonus), String(B.autoBonus)),
        el('tr', 'total', null, [el('td', null, null, [tx('sum.total')]), el('td', 'num red', { text: String(R.total) }), el('td', 'num blue', { text: String(B.total) })]),
      ]);
      const awpBox = el('div', 'mo-line');
      if (!res.autonOn || !res.awp) awpBox.append(el('b', null, { text: t('mo.awp') + '：' }), t('sum.awpNone'));
      else {
        const aw = res.awp[alliance];
        awpBox.append(el('b', null, { text: t('mo.awp') + '：' }), el('span', aw.ok ? 'ok' : 'no', { text: t(aw.ok ? 'mo.awpOk' : 'mo.awpNo') }));
        if (!aw.ok) {
          const ul = el('ul', 'mo-unmet');
          aw.conds.forEach((c, i) => { if (!c.ok) ul.append(el('li', null, { text: awpCondText(i, c) })); });
          awpBox.append(el('div', 'muted', { text: t('sum.unmet') }), ul);
        }
      }
      const tg = el('div', 'mo-line', null, [el('b', null, { text: t('sum.toggles') + '：' })]);
      for (const id of Object.keys(res.toggles || {})) {
        const st = res.toggles[id];
        tg.append(el('span', 'hud-chip tg ' + (st || 'neutral'), { text: id, title: st ? t('hud.color.' + st) : t('hud.neutral') }), ' ');
      }
      // 本场统计（本方）
      const own = res[alliance] || res.red;
      const st = res.stats;
      const sec = (v) => (v === null || v === undefined ? t('sum.none') : t('sum.sec', { v: v.toFixed(1) }));
      const statRow = (key, text) => el('tr', null, null, [el('td', null, null, [tx(key)]), el('td', 'num', { text })]);
      const statTable = el('table', 'keys summary stats');
      if (st) {
        let ownToggles = 0;
        const tgIds = Object.keys(res.toggles || {});
        for (const id of tgIds) if (res.toggles[id] === alliance) ownToggles++;
        statTable.append(
          statRow('sum.place', t('sum.placeV', { n: st.placements, p: st.pins, c: st.cups })),
          statRow('sum.cycle', st.avgCycle === null ? t('sum.none') : t('sum.cycleV', { v: st.avgCycle.toFixed(1), b: st.bestCycle.toFixed(1) })),
          statRow('sum.carry', sec(st.avgCarry)),
          statRow('sum.grabs', String(st.grabs)),
          statRow('sum.ppm', st.ptsPerMin === null ? t('sum.none') : st.ptsPerMin.toFixed(1)),
          statRow('sum.tgl', t('sum.tglV', { n: st.toggleFlips, o: st.toggleFlipsOwn, k: ownToggles, all: tgIds.length })),
        );
      }
      if (best) {
        const slot = t(res.autonOn ? 'sum.bestSlotA' : 'sum.bestSlotD');
        const v = best.isNew ? t('sum.bestNew', { v: best.best }) : t('sum.bestOld', { v: best.best, cur: own.total });
        statTable.append(statRow('sum.best', `${v} · ${slot}`));
      }
      // 双人对战：胜负横幅（P1 / P2 各是哪一方）
      let banner = null;
      if (res.players === 2) {
        const win = R.total === B.total ? 'tie' : R.total > B.total ? 'red' : 'blue';
        const p1 = alliance, who = (a) => t(a === p1 ? 'sum.p1' : 'sum.p2');
        banner = el('div', 'win-banner ' + win, null, [
          el('b', null, { text: win === 'tie' ? t('sum.tie') : t(win === 'red' ? 'sum.winRed' : 'sum.winBlue') + (win !== 'tie' ? ' · ' + who(win) : '') }),
          el('span', 'score', { text: `${R.total} : ${B.total}` }),
        ]);
      }
      m.body.append(...[
        banner,
        table,
        el('div', 'muted small', { text: t('sum.midNote') }),
        awpBox, tg,
        st || best ? el('h4', null, null, [tx('sum.stats')]) : null,
        st || best ? statTable : null,
        el('div', 'muted small', { text: t(res.same ? 'sum.check' : 'sum.checkBad') }),
        el('div', 'row end', null, [
          el('button', null, { onclick: () => { m.close(); handlers.setup(); } }, [tx('sum.setup')]),
          el('button', 'primary', { onclick: () => { m.close(); handlers.again(); } }, [tx('sum.again')]),
        ]),
      ].filter(Boolean));
      m.open();
    },
  };
  /** Skills 的赛后总结：一栏分数（全记在红方）、分项、剩余 Match Load、历史最高分 */
  function openSkills(res, best) {
    const R = res.red, st = res.stats;
    const row = (key, text) => el('tr', null, null, [el('td', null, null, [tx(key)]), el('td', 'num', { text })]);
    const table = el('table', 'keys summary', null, [
      row('sum.sk.pins', `${R.pinHalves} → ${R.pinPts}`),
      row('sum.sk.owned', `${R.owned} → ${R.ownedPts}`),
      row('sum.sk.mid', `${R.midfieldRobots} → ${R.midfieldPts}`),
      el('tr', 'total', null, [el('td', null, null, [tx('sum.total')]), el('td', 'num', { text: String(R.total) })]),
    ]);
    const statTable = el('table', 'keys summary stats');
    if (st) {
      statTable.append(
        row('sum.place', t('sum.placeV', { n: st.placements, p: st.pins, c: st.cups })),
        row('sum.cycle', st.avgCycle === null ? t('sum.none') : t('sum.cycleV', { v: st.avgCycle.toFixed(1), b: st.bestCycle.toFixed(1) })),
        row('sum.grabs', String(st.grabs)),
      );
    }
    if (best) {
      const v = best.isNew ? t('sum.bestNew', { v: best.best }) : t('sum.bestOld', { v: best.best, cur: R.total });
      statTable.append(row('sum.best', `${v} · ${t(res.skills === 'auton' ? 'sum.bestSlotSA' : 'sum.bestSlotSD')}`));
    }
    const tg = el('div', 'mo-line', null, [el('b', null, { text: t('sum.toggles') + '：' })]);
    for (const id of Object.keys(res.toggles || {})) {
      const s = res.toggles[id];
      tg.append(el('span', 'hud-chip tg ' + (s || 'neutral'), { text: id, title: s ? t('hud.color.' + s) : t('hud.neutral') }), ' ');
    }
    m.body.append(...[
      el('div', 'win-banner skills', null, [el('b', null, { text: t('sum.skills.' + res.skills) }), el('span', 'score', { text: String(R.total) })]),
      table,
      el('div', 'muted small', { text: t('sum.sk.rule') }),
      res.pool ? el('div', 'muted small', { text: t('sum.sk.left', res.pool) }) : null,
      tg,
      el('h4', null, null, [tx('sum.stats')]),
      statTable,
      el('div', 'muted small', { text: t(res.same ? 'sum.check' : 'sum.checkBad') }),
      el('div', 'row end', null, [
        el('button', null, { onclick: () => { m.close(); handlers.setup(); } }, [tx('sum.setup')]),
        el('button', 'primary', { onclick: () => { m.close(); handlers.again(); } }, [tx('sum.again')]),
      ]),
    ].filter(Boolean));
    m.open();
  }
}

// ================= 图标（内联 SVG，file:// 下不用加载任何图片） =================

const ICON_PATHS = {
  play: '<path d="M7 5.5v13l11-6.5z" fill="currentColor" stroke="none"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  solo: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5"/>',
  auton: '<rect x="4" y="7" width="16" height="12" rx="3"/><path d="M12 3v4M9 12h.01M15 12h.01M9 16h6"/>',
  free: '<path d="M6.5 8.5a4 4 0 1 0 0 7c2.5 0 3.5-2 5.5-3.5s3-3.5 5.5-3.5a4 4 0 1 1 0 7c-2.5 0-3.5-2-5.5-3.5S9 8.5 6.5 8.5z"/>',
  robot: '<rect x="3" y="15" width="18" height="4" rx="1"/><path d="M7 15V6h3M10 6l7 6M17 12l-4 3M7 9l6 3"/><circle cx="7" cy="20" r="1"/><circle cx="17" cy="20" r="1"/>',
  field: '<rect x="3.5" y="3.5" width="17" height="17" rx="2"/><path d="M3.5 3.5l17 17M20.5 3.5l-17 17"/><path d="M12 8.5l3.5 3.5-3.5 3.5-3.5-3.5z"/>',
  gamepad: '<path d="M7 8h10a4 4 0 0 1 4 4v2.5a2.5 2.5 0 0 1-4.3 1.7L15 14.5H9l-1.7 1.7A2.5 2.5 0 0 1 3 14.5V12a4 4 0 0 1 4-4z"/><path d="M8 10.5v3M6.5 12h3M15.5 11h.01M17.5 13h.01"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  view: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  restart: '<path d="M3.5 12a8.5 8.5 0 1 0 2.5-6"/><path d="M3.5 3.5V8H8"/>',
  home: '<path d="M4 11l8-6.5 8 6.5M6 9.5V19h12V9.5"/>',
  flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h10"/>',
  chart: '<path d="M4 19V5M4 19h16M8 15l3-4 3 2 4-6"/>',
  pin: '<path d="M12 21s-6-5.7-6-11a6 6 0 1 1 12 0c0 5.3-6 11-6 11z"/><circle cx="12" cy="10" r="2"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7M10 17h4"/>',
  versus: '<circle cx="7.5" cy="8" r="3"/><circle cx="16.5" cy="8" r="3"/><path d="M2.5 20a5 5 0 0 1 10 0M11.5 20a5 5 0 0 1 10 0"/>',
  lan: '<path d="M3.5 9.5a13 13 0 0 1 17 0M6.5 13a8.5 8.5 0 0 1 11 0M9.5 16.4a4 4 0 0 1 5 0"/><circle cx="12" cy="19.4" r="1.1" fill="currentColor" stroke="none"/>',
  keyboard: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6.5 10h.01M10 10h.01M13.5 10h.01M17 10h.01M7 14h10"/>',
  swap: '<path d="M4 8h14l-3-3M20 16H6l3 3"/>',
  monitor: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  sound: '<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
};
/** 图标：<span class="ico"><svg …/></span>（stroke 跟随文字颜色） */
function icon(name) {
  return el('span', 'ico', { html: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON_PATHS[name] || ''}</svg>` });
}

// ================= 缩略图（SVG）：场地俯视图、机器人侧视图 =================

const SVG_NS = 'http://www.w3.org/2000/svg';
function svg(w, h, inner) {
  const s = document.createElementNS(SVG_NS, 'svg');
  s.setAttribute('viewBox', `0 0 ${w} ${h}`);
  s.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  s.innerHTML = inner;
  return s;
}

/**
 * 场地俯视缩略图：6×6 地胶、对角线、Midfield 菱形、Goal、Toggle，起点处画本方的车（带朝向箭头）。
 * setup：{ alliance, side }；field：FIELD（GPS mm，x 向右、y 向上）
 */
function fieldThumb(field, setup) {
  const S = 200, half = field.inner, k = (S / 2 - 8) / half;
  const X = (x) => (S / 2 + x * k).toFixed(1), Y = (y) => (S / 2 - y * k).toFixed(1);
  let g = `<rect x="0" y="0" width="${S}" height="${S}" fill="#101216"/>`;
  g += `<rect x="${X(-half)}" y="${Y(half)}" width="${(2 * half * k).toFixed(1)}" height="${(2 * half * k).toFixed(1)}" fill="#1f232a" stroke="#4a5160" stroke-width="1.5" rx="2"/>`;
  const tile = (2 * half) / 6;
  for (let i = 1; i < 6; i++) {
    const v = -half + i * tile;
    g += `<line x1="${X(v)}" y1="${Y(half)}" x2="${X(v)}" y2="${Y(-half)}" stroke="#2a2f38" stroke-width="0.7"/>`;
    g += `<line x1="${X(-half)}" y1="${Y(v)}" x2="${X(half)}" y2="${Y(v)}" stroke="#2a2f38" stroke-width="0.7"/>`;
  }
  g += `<line x1="${X(-half)}" y1="${Y(half)}" x2="${X(half)}" y2="${Y(-half)}" stroke="#e2e8f0" stroke-opacity="0.25" stroke-width="1"/>`;
  g += `<line x1="${X(-half)}" y1="${Y(-half)}" x2="${X(half)}" y2="${Y(half)}" stroke="#e2e8f0" stroke-opacity="0.25" stroke-width="1"/>`;
  const r = field.midfield ? field.midfield.radius : 600;
  g += `<path d="M${X(-r)} ${Y(0)} L${X(0)} ${Y(r)} L${X(r)} ${Y(0)} L${X(0)} ${Y(-r)} Z" fill="none" stroke="#e2e8f0" stroke-opacity="0.55" stroke-width="1.2"/>`;
  for (const go of field.goals || []) {
    const c = go.alliance === 'red' ? '#e31837' : go.alliance === 'blue' ? '#2f8ae6' : '#8b95a5';
    g += `<circle cx="${X(go.pos[0])}" cy="${Y(go.pos[1])}" r="${go.type === 'alliance' ? 5 : 6}" fill="${c}" fill-opacity="0.85" stroke="#0e1013" stroke-width="1"/>`;
  }
  for (const tg of field.toggles || []) {
    const along = Math.abs(tg.pos[1]) > Math.abs(tg.pos[0]);
    const L = 320 * k, W = 5;
    g += along ? `<rect x="${(+X(tg.pos[0]) - L).toFixed(1)}" y="${(+Y(tg.pos[1]) - W / 2).toFixed(1)}" width="${(2 * L).toFixed(1)}" height="${W}" fill="#f5c518" rx="1"/>`
      : `<rect x="${(+X(tg.pos[0]) - W / 2).toFixed(1)}" y="${(+Y(tg.pos[1]) - L).toFixed(1)}" width="${W}" height="${(2 * L).toFixed(1)}" fill="#f5c518" rx="1"/>`;
  }
  // 开局设置里拖出来的自定义起点优先（setup.start：{ x, y, heading }）
  const st = setup && setup.start ? { pos: [setup.start.x, setup.start.y], heading: setup.start.heading }
    : setup && field.startPositions ? field.startPositions[`${setup.alliance}-${setup.side}`] : null;
  if (st) {
    const col = setup.alliance === 'blue' ? '#2f8ae6' : '#e31837';
    const sz = 406 * k;
    const cx = +X(st.pos[0]), cy = +Y(st.pos[1]);
    // GPS heading：0 = +y（向上），顺时针为正 → SVG 里旋转 heading 度
    g += `<g transform="translate(${cx.toFixed(1)} ${cy.toFixed(1)}) rotate(${st.heading})">` +
      `<rect x="${(-sz / 2).toFixed(1)}" y="${(-sz / 2).toFixed(1)}" width="${sz.toFixed(1)}" height="${sz.toFixed(1)}" rx="3" fill="${col}" fill-opacity="0.35" stroke="${col}" stroke-width="2"/>` +
      `<path d="M0 ${(-sz / 2 - 7).toFixed(1)} l6 8 h-12 z" fill="${col}"/></g>`;
    g += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${(sz * 0.9).toFixed(1)}" fill="none" stroke="${col}" stroke-opacity="0.35" stroke-width="1" stroke-dasharray="3 3"/>`;
  }
  return svg(S, S, g);
}

/**
 * 机器人侧视示意图（车头朝左）：底盘、轮子、固定杆、两级连杆、齿轮段、爪子、翻 Toggle 的铝件。
 * sk：main.js 从 robot.config.js 算好的尺寸（mm）：{ len, railBottom, railTop, wheelR, towerZ, towerTop, pivot, nodes, clawDrop, clawReach, flipper }
 */
function robotThumb(sk, alliance = 'red') {
  const W = 200, H = 200, pad = 14;
  const zMin = -260, zMax = 300, yMax = Math.max(700, (sk.nodes ? sk.nodes.cy : 500) + 80);
  const k = Math.min((W - 2 * pad) / (zMax - zMin), (H - 2 * pad) / yMax);
  const X = (z) => (pad + (z - zMin) * k).toFixed(1), Y = (y) => (H - pad - y * k).toFixed(1);
  const acc = alliance === 'blue' ? '#2f8ae6' : '#e31837';
  const alu = '#c9ced6', dim = '#7b8594';
  let g = `<rect width="${W}" height="${H}" fill="#101216"/>`;
  for (let y = 0; y <= yMax; y += 100) g += `<line x1="0" x2="${W}" y1="${Y(y)}" y2="${Y(y)}" stroke="#1e2229" stroke-width="0.7"/>`;
  g += `<line x1="0" x2="${W}" y1="${Y(0)}" y2="${Y(0)}" stroke="#4a5160" stroke-width="1.2"/>`;
  const hl = sk.len / 2;
  g += `<rect x="${X(-hl)}" y="${Y(sk.railTop)}" width="${(sk.len * k).toFixed(1)}" height="${((sk.railTop - sk.railBottom) * k).toFixed(1)}" fill="${alu}" fill-opacity="0.85" rx="1.5"/>`;
  for (const z of [-hl + sk.wheelR + 10, 0, hl - sk.wheelR - 10]) g += `<circle cx="${X(z)}" cy="${Y(sk.wheelR)}" r="${(sk.wheelR * k).toFixed(1)}" fill="#1b1d22" stroke="${dim}" stroke-width="1.2"/>`;
  g += `<rect x="${X(sk.towerZ - 20)}" y="${Y(sk.towerTop)}" width="${(40 * k).toFixed(1)}" height="${((sk.towerTop - sk.railTop) * k).toFixed(1)}" fill="${alu}" rx="1"/>`;
  const n = sk.nodes;
  if (n) {
    const line = (z1, y1, z2, y2, c, w) => `<line x1="${X(z1)}" y1="${Y(y1)}" x2="${X(z2)}" y2="${Y(y2)}" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`;
    const sp = sk.barSpacing || 70;
    g += line(sk.towerZ, sk.pivot, n.az, n.ay, alu, 3.2) + line(sk.towerZ, sk.pivot - sp, n.az, n.ay - sp, alu, 3.2);
    g += `<rect x="${X(n.az - 30)}" y="${Y(n.by + 45)}" width="${(60 * k).toFixed(1)}" height="${((n.by - n.ay + 145) * k).toFixed(1)}" fill="#8a9098" fill-opacity="0.75" rx="1"/>`;
    g += `<circle cx="${X(n.az)}" cy="${Y(n.ay)}" r="${(30 * k).toFixed(1)}" fill="none" stroke="#868b93" stroke-width="1.5"/>`;
    g += `<circle cx="${X(n.bz)}" cy="${Y(n.by)}" r="${(30 * k).toFixed(1)}" fill="none" stroke="#868b93" stroke-width="1.5"/>`;
    g += line(n.bz, n.by, n.cz, n.cy, alu, 3.2) + line(n.bz, n.by - sp, n.cz, n.cy - sp, alu, 3.2);
    g += line(n.cz, n.cy, n.cz - sk.clawReach, n.cy - sk.clawDrop, dim, 2.2);
    g += `<rect x="${X(n.clawZ - 55)}" y="${Y(n.clawY + 15)}" width="${(100 * k).toFixed(1)}" height="${(30 * k).toFixed(1)}" fill="${acc}" rx="1.5"/>`;
    if (sk.flipper) {
      const f = sk.flipper;
      g += line(n.az + f.z0, n.ay + 30 + f.y0, n.az + f.z1, n.ay + 30 + f.y1, acc, 3.4);
    }
  }
  return svg(W, H, g);
}

/** 右侧参数列表：items = [[labelKey, value]] */
function specList(items) {
  return el('ul', 'spec', null, items.map(([k, v]) => el('li', null, null, [el('span', null, null, [tx(k)]), el('b', null, { text: String(v) })])));
}

/**
 * 卡片（预设选择器用）：主行（小缩略图 + 标题 + 说明），悬停展开大缩略图 + 参数说明，底部按钮。
 * opts：{ thumb: () => svgElement, title: node, meta: node, specs: [[key, v]], buttons: [button], empty }
 */
function card(opts) {
  const small = el('div', 'card-thumb', null, [opts.thumb()]);
  const main = el('div', 'card-main', null, [small, el('div', null, null, [el('div', 'card-title', null, [opts.title]), opts.meta ? el('div', 'card-meta', null, [opts.meta]) : null])]);
  const detail = el('div', 'card-detail', null, [el('div', 'big-thumb', null, [opts.thumb()]), opts.specs ? specList(opts.specs) : el('div')]);
  return el('div', 'card' + (opts.empty ? ' empty' : ''), { tabindex: '0' }, [main, detail, opts.buttons && opts.buttons.length ? el('div', 'card-btns', null, opts.buttons) : null]);
}

/** 抽屉面板（主菜单右边滑出）：返回 { root, body, open(), close(), isOpen } */
function drawer(uiRoot, titleKey, subKey) {
  const body = el('div', 'drawer-body');
  const closeBtn = el('button', 'modal-close', { title: 'Esc', onclick: () => d.close() }, ['✕']);
  const head = el('div', 'drawer-head', null, [el('div', null, null, [el('h3', null, null, [tx(titleKey)]), subKey ? el('div', 'sub', null, [tx(subKey)]) : null]), closeBtn]);
  const root = el('div', 'drawer panel hidden', null, [head, body]);
  uiRoot.appendChild(root);
  const d = {
    root, body, isOpen: false, onOpen: null, onClose: null,
    open() { if (d.onOpen) d.onOpen(); root.classList.remove('hidden'); d.isOpen = true; },
    close() { root.classList.add('hidden'); d.isOpen = false; if (d.onClose) d.onClose(); },
  };
  return d;
}

// ================= 主菜单 + 比赛外框（createShell） =================

addStrings({
  zh: {
    'menu.title': 'VEX Override', 'menu.sub': 'DR4B Simulator', 'menu.badge': '1.0.0 Official',
    'menu.practice': '单人模式', 'menu.practiceD': 'Solo · 队伍、机器人、Loader、起点 → 开始 / 训练',
    'menu.auton': '自动段测试', 'menu.autonD': 'Auton Test · 15 秒自动阶段',
    'menu.free': '自由训练', 'menu.freeD': 'Free Drive · 不计时，可拖动元素',
    'menu.versus': '双人对战', 'menu.versusD': '2P Versus · 两人分屏同场（键盘 / 手柄）',
    'menu.ai': 'AI 对战', 'menu.aiD': 'VS AI · 1v1 打 AI，四档难度',
    'menu.skills': 'Skills 刷分', 'menu.skillsD': 'Robot Skills · 1 分钟 Driver / 自动 Skills，按 Skills 规则计分',
    'view.red': '红方站位', 'view.blue': '蓝方站位', 'view.chase': '跟车', 'view.fpv': '第一人称',
    'ptag.keyboard': '键盘', 'ptag.gamepad': '手柄', 'ptag.viewHint': '{k} 切换视角',
    'ptag.keys1': '键盘 · 左半边（WASD）', 'ptag.keys2': '键盘 · 右半边（IJKL）',
    'menu.robot': '机器人配置', 'menu.robotD': 'Robot Presets · 规格与预设槽',
    'menu.field': '场地布局设置', 'menu.fieldD': 'Field Setup · 队伍、起点、Preload',
    'menu.controls': '按键绑定', 'menu.controlsD': '键盘 / 手柄 · 每个功能绑哪个键',
    'menu.settings': '系统设置', 'menu.settingsD': '操控 · 视角 · 比赛 · 画面 · 声音',
    'menu.plate': '当前出场', 'menu.plateHint': '按 Enter 打开单人模式',
    'menu.red': '红方', 'menu.blue': '蓝方', 'menu.left': '左', 'menu.right': '右', 'menu.autonOn': '含自动阶段', 'menu.autonOff': '无自动阶段',
    'chrome.pause': '暂停', 'chrome.start': '开始比赛', 'chrome.view': '视角',
    'status.fps': 'FPS', 'status.phys': '物理', 'status.idle': '静止',
    'pm.kicker': 'PAUSED', 'pm.title': '比赛暂停', 'pm.resume': '继续比赛', 'pm.view': '切换视角', 'pm.restart': '重新开始',
    'pm.reset': '重置场地', 'pm.home': '车回起点', 'pm.settings': '系统设置', 'pm.controls': '按键绑定',
    'pm.perf': '性能详情', 'pm.coords': '坐标', 'pm.menu': '返回主菜单', 'pm.speed': '比赛速度',
  },
  en: {
    'menu.title': 'VEX Override', 'menu.sub': 'DR4B Simulator', 'menu.badge': '1.0.0 Official',
    'menu.practice': 'Solo', 'menu.practiceD': 'Team, robot, loaders, start pose → start / practice',
    'menu.auton': 'Auton Test', 'menu.autonD': '15 s autonomous period',
    'menu.free': 'Free Drive', 'menu.freeD': 'Untimed, drag elements around',
    'menu.versus': '2P Versus', 'menu.versusD': 'Two players, split screen',
    'menu.ai': 'VS AI', 'menu.aiD': '1v1 against the AI, four difficulties',
    'menu.skills': 'Skills', 'menu.skillsD': '1-minute Driver / Auton Skills with Skills scoring',
    'view.red': 'Red station', 'view.blue': 'Blue station', 'view.chase': 'Chase', 'view.fpv': 'First person',
    'ptag.keyboard': 'Keyboard', 'ptag.gamepad': 'Gamepad', 'ptag.viewHint': '{k} to switch view',
    'ptag.keys1': 'Keyboard · left half (WASD)', 'ptag.keys2': 'Keyboard · right half (IJKL)',
    'menu.robot': 'Robot Presets', 'menu.robotD': 'Specs and preset slots',
    'menu.field': 'Field Setup', 'menu.fieldD': 'Alliance, start, preload',
    'menu.controls': 'Bindings', 'menu.controlsD': 'Keyboard / gamepad · which key does what',
    'menu.settings': 'Settings', 'menu.settingsD': 'Controls · camera · match · display · audio',
    'menu.plate': 'Next up', 'menu.plateHint': 'Press Enter for Solo',
    'menu.red': 'Red', 'menu.blue': 'Blue', 'menu.left': 'Left', 'menu.right': 'Right', 'menu.autonOn': 'with Autonomous', 'menu.autonOff': 'no Autonomous',
    'chrome.pause': 'Pause', 'chrome.start': 'Start match', 'chrome.view': 'View',
    'status.fps': 'FPS', 'status.phys': 'Physics', 'status.idle': 'idle',
    'pm.kicker': 'PAUSED', 'pm.title': 'Match paused', 'pm.resume': 'Resume', 'pm.view': 'Switch view', 'pm.restart': 'Restart',
    'pm.reset': 'Reset field', 'pm.home': 'Robot to start', 'pm.settings': 'Settings', 'pm.controls': 'Controls',
    'pm.perf': 'Performance', 'pm.coords': 'Coordinates', 'pm.menu': 'Main menu', 'pm.speed': 'Match speed',
  },
});

const NAV = [
  { id: 'practice', icon: 'solo', hero: true, kbd: 'Enter' },
  { id: 'auton', icon: 'auton' },
  { id: 'versus', icon: 'versus' },
  { id: 'ai', icon: 'robot' },
  { id: 'skills', icon: 'trophy' },
  { id: 'lan', icon: 'lan' },
  null,
  { id: 'robot', icon: 'robot' },
  { id: 'controls', icon: 'gamepad' },
  { id: 'settings', icon: 'gear' },
];

/** 性能圆点的颜色档：≥ 50 绿、≥ 28 黄、否则红；静止（按需重画没在画）灰 */
function perfLevel(p) { return p.idle ? 'idle' : p.fps >= 50 ? '' : p.fps >= 28 ? 'mid' : 'low'; }

/**
 * 界面外壳：左侧主菜单（MENU）、比赛外框（GAME：左上 [ESC] / 开始 / 视角，右上 FPS + 物理延迟）、展台信息牌。
 * ctx：{ onNav(id), onPause(), onStart(), onView(), getPlate() → { alliance, side, auton } }
 * 返回 { setState('menu' | 'game'), state, setPerf(p), setStartVisible(v), refreshPlate() }
 */
function createShell(uiRoot, ctx) {
  document.body.classList.add('state-boot');
  // ---- 主菜单 ----
  const brand = el('div', 'brand', null, [
    el('div', 'brand-mark has-icon', { text: 'VEX' }),
    el('div', 'brand-text', null, [
      el('div', 'brand-title', null, [tx('menu.title')]),
      el('div', 'brand-sub', null, [tx('menu.sub')]),
      el('div', 'badge', null, [tx('menu.badge')]),
    ]),
  ]);
  const nav = el('nav', 'nav');
  for (const it of NAV) {
    if (!it) { nav.append(el('div', 'nav-sep')); continue; }
    nav.append(el('button', 'nav-item' + (it.hero ? ' hero' : ''), { onclick: () => ctx.onNav(it.id), 'data-nav': it.id }, [
      el('span', 'nav-ico', null, [icon(it.icon)]),
      el('span', null, null, [el('span', 'nav-title', null, [tx('menu.' + it.id)]), el('span', 'nav-desc', null, [tx('menu.' + it.id + 'D')])]),
      it.kbd ? el('span', 'kbd nav-go', { text: it.kbd }) : el('span', 'nav-go', null, [icon('chevron')]),
    ]));
  }
  // 底部快速工具栏：语言 + 性能
  const langSeg = el('div', 'lang-seg');
  const langBtns = [['zh', '中文'], ['en', 'EN']].map(([l, label]) => {
    const b = el('button', null, { text: label, onclick: () => setLang(l) });
    b.dataset.lang = l;
    langSeg.append(b);
    return b;
  });
  const syncLang = () => { for (const b of langBtns) b.classList.toggle('active', b.dataset.lang === getLang()); };
  syncLang();
  onLangChange(syncLang);
  const menuDot = el('span', 'perf-dot');
  const menuPerf = el('span', null, { text: '—' });
  const foot = el('div', 'menu-foot', null, [langSeg, el('span', 'perf-chip', null, [menuDot, menuPerf])]);
  const menu = el('aside', 'main-menu panel', null, [brand, nav, foot]);

  // 展台右下角信息牌
  const plateDot = el('span', 'alliance-dot');
  const plateV = el('span');
  const plate = el('div', 'menu-plate panel', null, [
    el('div', 'plate-k', null, [tx('menu.plate')]),
    el('div', 'plate-v', null, [plateDot, plateV]),
    el('div', 'plate-hint', null, [el('span', 'kbd', { text: 'Enter' }), tx('menu.plateHint')]),
  ]);
  const refreshPlate = () => {
    const p = ctx.getPlate();
    plateDot.className = 'alliance-dot' + (p.alliance === 'blue' ? ' blue' : '');
    plateV.textContent = `${p.team ? p.team + ' · ' : ''}${t('menu.' + p.alliance)} · ${t('menu.' + p.side)} · ${t(p.auton ? 'menu.autonOn' : 'menu.autonOff')}`;
  };
  refreshPlate();
  onLangChange(refreshPlate);

  // ---- 比赛外框 ----
  const escBtn = el('button', 'chrome-btn', { onclick: () => ctx.onPause(), title: 'Esc' }, [el('span', 'kbd', { text: 'ESC' }), icon('pause'), tx('chrome.pause')]);
  const startBtn = el('button', 'chrome-btn primary hidden', { onclick: () => ctx.onStart() }, [icon('play'), tx('chrome.start')]);
  const viewBtn = el('button', 'chrome-btn', { onclick: () => ctx.onView() }, [icon('view'), tx('chrome.view')]);
  const stFps = el('b', null, { text: '—' });
  const stPhys = el('b', null, { text: '—' });
  const stDot = el('span', 'perf-dot');
  const status = el('div', 'hud-status', null, [
    stDot,
    el('div', 'st', null, [stFps, el('small', null, null, [tx('status.fps')])]),
    el('span', 'vsep'),
    el('div', 'st', null, [stPhys, el('small', null, null, [tx('status.phys')])]),
  ]);
  const chrome = el('div', 'game-chrome', null, [el('div', 'chrome-left', null, [escBtn, startBtn, viewBtn]), status]);
  uiRoot.append(menu, plate, chrome);

  let state = 'boot';
  return {
    get state() { return state; },
    menu,
    /** 'menu'：主菜单 + 展台；'game'：比赛 HUD */
    setState(s) {
      state = s;
      const b = document.body.classList;
      b.remove('state-boot', 'state-menu', 'state-game');
      b.add('state-' + s);
      if (s === 'menu') refreshPlate();
    },
    /** p：{ fps, idle, backend, hz, stepMs } */
    setPerf(p) {
      const lvl = perfLevel(p);
      menuDot.className = stDot.className = 'perf-dot' + (lvl ? ' ' + lvl : '');
      const fps = p.idle ? t('status.idle') : String(Math.round(p.fps));
      menuPerf.textContent = `${fps}${p.idle ? '' : ' FPS'} · ${p.backend}`;
      stFps.textContent = fps;
      stPhys.textContent = `${p.hz | 0}Hz · ${p.stepMs.toFixed(2)}ms`;
    },
    setStartVisible(v) { startBtn.classList.toggle('hidden', !v); },
    refreshPlate,
  };
}

/**
 * 暂停菜单：继续、比赛速度、视角、重新开始 / 重置场地 / 车回起点、系统设置、按键绑定、性能详情、坐标、返回主菜单。
 * h：{ resume, speed(s), view, restart, reset, home, settings, controls, perf, coords, menu }
 */
function createPauseMenu(uiRoot, h) {
  const speedRow = el('div', 'speed');
  for (const s of [0.25, 0.5, 1]) {
    const b = el('button', s === 1 ? 'primary' : '', { text: s + '×', onclick: () => h.speed(s) });
    b.dataset.speed = String(s);
    speedRow.append(b);
  }
  const withIcon = (name, key, fn, cls = '') => el('button', cls, { onclick: fn }, [icon(name), tx(key)]);
  const bRestart = withIcon('restart', 'pm.restart', () => h.restart());
  const bReset = withIcon('restart', 'pm.reset', () => h.reset());
  const bHome = withIcon('home', 'pm.home', () => h.home());
  const bPerf = withIcon('chart', 'pm.perf', () => h.perf());
  const bCoords = withIcon('pin', 'pm.coords', () => h.coords());
  const root = el('div', 'pause-menu hidden', null, [el('div', 'panel', null, [
    el('h2', null, null, [tx('pm.kicker')]),
    el('div', 'pm-big', null, [tx('pm.title')]),
    withIcon('play', 'pm.resume', () => h.resume(), 'primary big'),
    el('div', 'eyebrow', null, [tx('pm.speed')]),
    speedRow,
    el('div', 'pm-grid', null, [withIcon('view', 'pm.view', () => h.view()), bRestart, bReset, bHome, withIcon('gear', 'pm.settings', () => h.settings()), withIcon('gamepad', 'pm.controls', () => h.controls()), bPerf, bCoords]),
    el('div', 'pm-foot', null, [withIcon('menu', 'pm.menu', () => h.menu(), 'danger')]),
  ])]);
  uiRoot.appendChild(root);
  return {
    root,
    get isOpen() { return !root.classList.contains('hidden'); },
    show(v) { root.classList.toggle('hidden', !v); },
    setSpeed(s) { for (const b of speedRow.children) b.classList.toggle('primary', b.dataset.speed === String(s)); },
    /** 计时模式：显示「重新开始」；无限训练：显示「重置场地」「车回起点」 */
    setMode(timed) { bRestart.classList.toggle('hidden', !timed); bReset.classList.toggle('hidden', timed); bHome.classList.toggle('hidden', timed); },
    setToggles(perfOn, coordsOn) { bPerf.classList.toggle('on', !!perfOn); bCoords.classList.toggle('on', !!coordsOn); },
  };
}

/**
 * 双人分屏：每个视口左上角的玩家标签（P1 / P2、操控设备、队伍、当前视角）。
 * update(list)：list = [{ player, device: 'keyboard' | 'gamepad', alliance, view, viewKey }]；show(v)
 */
function createPlayerTags(uiRoot) {
  const tags = [1, 2].map((n) => {
    const dev = el('span', 'p-dev');
    const view = el('span', 'p-view');
    const hint = el('span', 'p-hint');
    const root = el('div', 'p-tag p' + n, null, [el('b', 'p-num', { text: 'P' + n }), dev, view, hint]);
    uiRoot.appendChild(root);
    return { root, dev, view, hint };
  });
  let last = null;
  const render = () => {
    if (!last) return;
    last.forEach((p, i) => {
      const g = tags[i];
      if (!g) return;
      g.root.className = 'p-tag p' + (i + 1) + ' ' + p.alliance;
      g.dev.innerHTML = '';
      const name = p.label || t('ptag.' + p.device);
      g.dev.append(icon(p.device === 'gamepad' ? 'gamepad' : p.device === 'ai' ? 'robot' : 'keyboard'), name + ' · ' + t('menu.' + p.alliance));
      g.view.textContent = t('view.' + p.view);
      g.hint.textContent = p.viewKey ? t('ptag.viewHint', { k: p.viewKey }) : '';
    });
  };
  onLangChange(render);
  return {
    update(list) { last = list; render(); },
    show(v) { for (const g of tags) g.root.classList.toggle('hidden', !v); },
  };
}

// ================= 装填状态选择器（键盘 1–4 / 手柄十字键，队伍要求） =================

addStrings({
  zh: {
    'load.title': '装填状态',
    'load.m1': 'Cup 透明朝上 · Pin 队色端朝上',
    'load.m2': 'Cup 透明朝上 · 双黄 Pin',
    'load.m3': 'Cup 透明朝上 · Pin 黄色端朝上',
    'load.m4': 'Cup 不透明朝上 · Pin 队色端朝上',
    'load.hintPad': '十字键切换', 'load.hintKey': '数字键 1–4 切换',
  },
  en: {
    'load.title': 'Match load',
    'load.m1': 'Cup clear up · Pin alliance end up',
    'load.m2': 'Cup clear up · double-yellow Pin',
    'load.m3': 'Cup clear up · Pin yellow end up',
    'load.m4': 'Cup opaque up · Pin alliance end up',
    'load.hintPad': 'D-pad to switch', 'load.hintKey': 'Keys 1–4 to switch',
  },
});

const EL_COLORS = { R: '#e03a3a', B: '#2f7fe0', Y: '#f5c518' };

/**
 * 一组「Cup + Pin」的样式图（装填状态选择器的图标）。
 * m：LOAD_MODES 里的一项；alliance：本方颜色（决定「队色端」是红还是蓝）
 */
function loadThumb(m, alliance) {
  const team = alliance === 'blue' ? 'B' : 'R';
  const pinTop = m.pin === 'YY' ? 'Y' : (m.up === 'Y' ? 'Y' : team);
  const pinBot = m.pin === 'YY' ? 'Y' : (m.up === 'Y' ? team : 'Y');
  const clearUp = m.cup !== 'gray';
  const GRAY = '#9aa3ae', CLEAR = 'rgba(226,232,240,0.30)', CLEAR_LINE = 'rgba(226,232,240,0.75)';
  const cupTop = clearUp ? CLEAR : GRAY, cupBot = clearUp ? GRAY : CLEAR;
  // Cup：沙漏形（上下两个锥台，腰在中间）。Pin：上下两个八棱锥台 + 中间法兰
  const g = `
    <g transform="translate(20 4)">
      <path d="M0 0 L26 0 L17 21 L26 42 L0 42 L9 21 Z" fill="none"/>
      <path d="M0 0 L26 0 L17 21 L9 21 Z" fill="${cupTop}" stroke="${clearUp ? CLEAR_LINE : 'rgba(0,0,0,0.35)'}" stroke-width="1"/>
      <path d="M9 21 L17 21 L26 42 L0 42 Z" fill="${cupBot}" stroke="${clearUp ? 'rgba(0,0,0,0.35)' : CLEAR_LINE}" stroke-width="1"/>
    </g>
    <g transform="translate(56 2)">
      <path d="M4 0 L14 0 L16 18 L2 18 Z" fill="${EL_COLORS[pinTop]}"/>
      <rect x="0" y="18" width="18" height="6" rx="1" fill="#cfd6e1"/>
      <path d="M2 24 L16 24 L14 42 L4 42 Z" fill="${EL_COLORS[pinBot]}"/>
    </g>`;
  return svg(90, 48, g);
}

/**
 * 装填状态选择器（队伍要求）：切换时在画面上弹出来一下（半透明、带 Pin + Cup 样式），
 * 当前选中的那一个高亮。手柄按十字键 → 十字排布（上 / 右 / 下 / 左）；键盘按 1–4 → 横着一排。
 * 返回 { show(mode, { alliance, device, half }), hide() }；half：'top' | 'bottom' | 'left' | 'right'（双人分屏时放在自己那半边）
 */
function createLoadPicker(uiRoot, modes) {
  const root = el('div', 'load-picker hidden');
  const grid = el('div', 'lp-grid');
  const title = el('div', 'lp-title', null, [tx('load.title')]);
  const hint = el('div', 'lp-hint');
  const box = el('div', 'panel lp-box', null, [title, grid, hint]);
  root.append(box);
  uiRoot.appendChild(root);

  const cells = modes.map((m, i) => {
    const thumb = el('div', 'lp-thumb');
    const key = el('span', 'lp-key');
    const label = el('div', 'lp-label');
    const cell = el('div', 'lp-cell', { 'data-pad': m.pad }, [key, thumb, label]);
    return { cell, thumb, key, label, m, i };
  });
  let timer = 0, lastAlliance = null;
  const render = (mode, alliance, device) => {
    const pad = device === 'gamepad';
    grid.className = 'lp-grid' + (pad ? ' cross' : ' row');
    for (const c of cells) {
      if (lastAlliance !== alliance) { c.thumb.innerHTML = ''; c.thumb.append(loadThumb(c.m, alliance)); }
      c.key.textContent = pad ? { up: '▲', right: '▶', down: '▼', left: '◀' }[c.m.pad] : c.m.digit;
      c.label.textContent = t(c.m.key);
      c.cell.className = 'lp-cell' + (c.i === mode ? ' on' : '') + (alliance === 'blue' ? ' blue' : '');
      if (pad) c.cell.style.gridArea = { up: 'u', right: 'r', down: 'd', left: 'l' }[c.m.pad];
      else c.cell.style.gridArea = '';
      grid.append(c.cell);
    }
    if (pad) grid.append(el('div', 'lp-mid', { style: { gridArea: 'c' } }, [icon('gamepad')]));
    hint.textContent = t(pad ? 'load.hintPad' : 'load.hintKey');
    lastAlliance = alliance;
  };
  return {
    root,
    /** 弹出来 1.8 秒（期间再按会重新计时） */
    show(mode, opts = {}) {
      render(mode, opts.alliance || 'red', opts.device || 'keyboard');
      root.className = 'load-picker' + (opts.half ? ' half-' + opts.half : '');
      clearTimeout(timer);
      timer = setTimeout(() => root.classList.add('hidden'), 1800);
    },
    hide() { clearTimeout(timer); root.classList.add('hidden'); },
  };
}

/** 屏幕上方的短提示 */
let toastWrap = null;
function toast(uiRoot, text, bad = false) {
  if (!toastWrap) { toastWrap = el('div', 'toast-wrap'); uiRoot.appendChild(toastWrap); }
  const tt = el('div', 'toast panel' + (bad ? ' bad' : ''), { text });
  toastWrap.appendChild(tt);
  setTimeout(() => tt.remove(), 2600);
}
return { el, tx, button, modal, tabs, sliderRow, checkRow, selectRow, createHud, awpCondText, createMatchOverlay, createSummary, toast,
  icon, fieldThumb, robotThumb, loadThumb, specList, card, drawer, createShell, createPauseMenu, createPlayerTags, createLoadPicker };
});
