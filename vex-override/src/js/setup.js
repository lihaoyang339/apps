// 开局摆位编辑器（单人模式设置页用，见 js/soloSetup.js）+ 机器人配置 / 预设槽抽屉 + 比赛选项（8.2 第 4 步「按键继续」开关）
// + 双人对战 / AI 对战的设置面板
// ---------------------------------------------------------------
// 开局设置（SPEC 8.1：队伍、起点、自动阶段、Preload、车型）现在都在单人模式设置页里（js/soloSetup.js）。
// 机器人配置（抽屉，卡片式）：当前机器人的规格卡 + 3 个预设槽（悬停显示缩略图和参数说明）。

// 依赖：js/ui.js、js/i18n.js、js/presets.js
VEX.define("js/setup.js", ["js/ui.js", "js/i18n.js", "js/presets.js", "js/startPose.js", "js/field.js"], function () {
'use strict';
const { el, tx, modal, checkRow, card, drawer, fieldThumb, robotThumb, icon } = VEX.req("js/ui.js");
const { t, addStrings, onLangChange } = VEX.req("js/i18n.js");
const { SLOT_COUNT, loadPresets, savePreset, clearPreset, normalizeSetup } = VEX.req("js/presets.js");
const { checkStart, footprint, fieldElementCircles } = VEX.req("js/startPose.js");
const { quadrantOf, loaderBox } = VEX.req("js/field.js");
const SVG_NS = 'http://www.w3.org/2000/svg';

addStrings({
  zh: {
    'sp.hint': '拖车身移动；拖青色手柄、滚轮或按 [ ] 转向（按住 Shift 每次 1°）。离墙 25mm 以内自动贴紧。',
    'sp.heading': '朝向', 'sp.default': '默认起点', 'sp.custom': '自定义起点', 'sp.ok': '合规 · {q} 象限 · ({x}, {y}) · {h}°',
    'sp.bad': '不合规：', 'sp.applyBad': '起点不合规，先摆好再应用',
    'sp.e.quadrant': '车要整个在 {d} 象限里', 'sp.e.wall': '车要碰到围栏（现在离墙 {d}mm）', 'sp.e.outside': '车出了围栏',
    'sp.e.goal': '碰到 Goal {d}', 'sp.e.loader': '碰到 Loader {d}', 'sp.e.element': '碰到场上的元素（{d}）', 'sp.e.number': '位置不是数',
  },
  en: {
    'sp.hint': 'Drag the robot to move; drag the cyan handle, scroll or press [ ] to rotate (hold Shift for 1° steps). Within 25 mm of a wall it snaps flush.',
    'sp.heading': 'Heading', 'sp.default': 'Default start', 'sp.custom': 'Custom start', 'sp.ok': 'Legal · quadrant {q} · ({x}, {y}) · {h}°',
    'sp.bad': 'Not legal: ', 'sp.applyBad': 'Start pose is not legal — fix it before applying',
    'sp.e.quadrant': 'the whole robot must be inside quadrant {d}', 'sp.e.wall': 'the robot must touch the wall (now {d} mm away)', 'sp.e.outside': 'the robot is outside the field',
    'sp.e.goal': 'touches goal {d}', 'sp.e.loader': 'touches loader {d}', 'sp.e.element': 'touches a game element ({d})', 'sp.e.number': 'position is not a number',
  },
});

/** 本联盟两个起点各在哪个象限：{ left, right } */
const startQuads = (field, alliance) => ({
  left: field.startPositions[`${alliance}-left`].quadrant,
  right: field.startPositions[`${alliance}-right`].quadrant,
});

/**
 * 开局摆位编辑器（队伍 2026-12-07：开局时车摆在哪可以自由拖、自由改角度）。场地俯视图上：
 *   拖车身 = 移动（点空地 = 车跳过去接着拖）；拖车头前面的青色手柄 / 滚轮 / [ ] 键 = 转向；下面一行 ‹ 角度 › 微调、「默认起点」恢复。
 * 每次改动都按 js/startPose.js 查合规（整车在起点象限里、贴着围栏、不碰 Goal / Loader / 场上元素）：
 *   离墙 25mm 以内自动推过去贴紧；不合规的车身画成红色并列出原因（外面据此停用「应用」）。
 *   拖到本方另一个起点象限，自动换成那一侧。
 * ctx：{ field, elements, layout, robotFor(type) }；getCur() → 正在编辑的 setup（直接改它的 start / side）；onChange() 外面跟着更新
 * 返回 { root, redraw(), check() → checkStart 的结果（cur.start 为 null 时查默认起点） }
 */
function startPoseEditor(ctx, getCur, onChange) {
  const F = ctx.field, half = F.inner, S = 360, k = (S / 2 - 10) / half;
  const X = (x) => S / 2 + x * k, Y = (y) => S / 2 - y * k;
  const gx = (px) => (px - S / 2) / k, gy = (py) => (S / 2 - py) / k;
  const svgEl = document.createElementNS(SVG_NS, 'svg');
  svgEl.setAttribute('viewBox', `0 0 ${S} ${S}`);
  svgEl.setAttribute('class', 'sp-map');
  const bg = document.createElementNS(SVG_NS, 'g');
  const fg = document.createElementNS(SVG_NS, 'g');
  svgEl.append(bg, fg);
  const note = el('div', 'sp-note small');
  const hint = el('div', 'muted small', null, [tx('sp.hint')]);
  const hIn = el('input', 'sp-h', { type: 'number', step: '1', min: '-360', max: '720' });
  let last = null;

  const robotCfg = () => ctx.robotFor(getCur().robot);
  const def = () => { const c = getCur(); const st = F.startPositions[`${c.alliance}-${c.side}`]; return { x: st.pos[0], y: st.pos[1], heading: st.heading }; };
  const pose = () => getCur().start || def();
  const norm = (h) => ((Math.round(h) % 360) + 360) % 360;
  const check = (p = pose()) => {
    const c = getCur();
    return checkStart({ field: F, robot: robotCfg(), elements: ctx.elements, layout: ctx.layout, alliance: c.alliance, side: c.side, x: p.x, y: p.y, heading: p.heading });
  };

  // ---- 背景：地垫、对角线、Midfield、本方两个起点象限、Goal、Loader、Toggle、开局元素 ----
  function drawBg() {
    const c = getCur(), q = startQuads(F, c.alliance), col = c.alliance === 'blue' ? '#2f8ae6' : '#e31837';
    const h = half;
    const tri = { N: [[0, 0], [-h, h], [h, h]], E: [[0, 0], [h, h], [h, -h]], S: [[0, 0], [h, -h], [-h, -h]], W: [[0, 0], [-h, -h], [-h, h]] };
    const poly = (pts) => pts.map((p) => `${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(' ');
    let g = `<rect x="0" y="0" width="${S}" height="${S}" fill="#101216"/>`;
    g += `<rect x="${X(-h)}" y="${Y(h)}" width="${2 * h * k}" height="${2 * h * k}" fill="#1f232a" stroke="#4a5160" stroke-width="2" rx="3"/>`;
    for (const side of ['left', 'right']) {
      g += `<polygon points="${poly(tri[q[side]])}" fill="${col}" fill-opacity="${side === c.side ? 0.16 : 0.06}"/>`;
    }
    const tile = (2 * h) / 6;
    for (let i = 1; i < 6; i++) {
      const v = -h + i * tile;
      g += `<line x1="${X(v)}" y1="${Y(h)}" x2="${X(v)}" y2="${Y(-h)}" stroke="#2a2f38" stroke-width="0.8"/>`;
      g += `<line x1="${X(-h)}" y1="${Y(v)}" x2="${X(h)}" y2="${Y(v)}" stroke="#2a2f38" stroke-width="0.8"/>`;
    }
    g += `<line x1="${X(-h)}" y1="${Y(h)}" x2="${X(h)}" y2="${Y(-h)}" stroke="#e2e8f0" stroke-opacity="0.22" stroke-width="1"/>`;
    g += `<line x1="${X(-h)}" y1="${Y(-h)}" x2="${X(h)}" y2="${Y(h)}" stroke="#e2e8f0" stroke-opacity="0.22" stroke-width="1"/>`;
    const r = F.midfield ? F.midfield.radius : 600;
    g += `<path d="M${X(-r)} ${Y(0)} L${X(0)} ${Y(r)} L${X(r)} ${Y(0)} L${X(0)} ${Y(-r)} Z" fill="none" stroke="#e2e8f0" stroke-opacity="0.5" stroke-width="1.2"/>`;
    for (const l of F.loaders || []) {
      const b = loaderBox(F, l);
      const x0 = Math.min(b.x0, b.x1) * 1000, x1 = Math.max(b.x0, b.x1) * 1000, y0 = Math.min(-b.z0, -b.z1) * 1000, y1 = Math.max(-b.z0, -b.z1) * 1000;
      const lc = l.alliance === 'blue' ? '#2f8ae6' : '#e31837';
      g += `<rect x="${X(x0)}" y="${Y(y1)}" width="${(x1 - x0) * k}" height="${(y1 - y0) * k}" fill="${lc}" fill-opacity="0.5" stroke="${lc}"/>`;
    }
    for (const e of fieldElementCircles(F, ctx.elements, ctx.layout)) {
      g += `<circle cx="${X(e.x).toFixed(1)}" cy="${Y(e.y).toFixed(1)}" r="${Math.max(1.5, e.r * k).toFixed(1)}" fill="#c9a227" fill-opacity="0.55"/>`;
    }
    const goalR = F.goal.acrossFlats / 2;
    for (const go of F.goals || []) {
      const gc = go.alliance === 'red' ? '#e31837' : go.alliance === 'blue' ? '#2f8ae6' : '#8b95a5';
      g += `<circle cx="${X(go.pos[0])}" cy="${Y(go.pos[1])}" r="${(goalR * k).toFixed(1)}" fill="${gc}" fill-opacity="0.85" stroke="#0e1013" stroke-width="1"/>`;
    }
    for (const tg of F.toggles || []) {
      const along = Math.abs(tg.pos[1]) > Math.abs(tg.pos[0]);
      const L = 320 * k, W = 6;
      g += along ? `<rect x="${X(tg.pos[0]) - L}" y="${Y(tg.pos[1]) - W / 2}" width="${2 * L}" height="${W}" fill="#f5c518" rx="1"/>`
        : `<rect x="${X(tg.pos[0]) - W / 2}" y="${Y(tg.pos[1]) - L}" width="${W}" height="${2 * L}" fill="#f5c518" rx="1"/>`;
    }
    bg.innerHTML = g;
  }

  // ---- 车：按查完（贴墙推过以后）的位姿画；不合规画红色 ----
  function drawRobot() {
    const c = getCur(), p = pose();
    last = check(p);
    const shown = last.snapped ? snappedPose(p, last) : p;
    const fp = footprint(robotCfg(), shown.x, shown.y, shown.heading);
    const col = !last.ok ? '#ff4d4f' : c.alliance === 'blue' ? '#2f8ae6' : '#e31837';
    const hw = fp.hw * k, hl = fp.hl * k, hr = hl + 20;
    fg.innerHTML = `<g transform="translate(${X(shown.x).toFixed(1)} ${Y(shown.y).toFixed(1)}) rotate(${shown.heading})">` +
      `<rect class="sp-body" x="${-hw}" y="${-hl}" width="${2 * hw}" height="${2 * hl}" rx="3" fill="${col}" fill-opacity="0.4" stroke="${col}" stroke-width="2"/>` +
      `<path d="M0 ${-hl + 3} l7 10 h-14 z" fill="#fff" fill-opacity="0.9" pointer-events="none"/>` +
      `<line x1="0" y1="${-hl}" x2="0" y2="${-hr}" stroke="#22d3ee" stroke-width="2" pointer-events="none"/>` +
      `<circle class="sp-handle" cx="0" cy="${-hr}" r="8" fill="#22d3ee" stroke="#0e1013" stroke-width="1.5"/></g>`;
    if (document.activeElement !== hIn) hIn.value = String(Math.round(shown.heading));
    note.className = 'sp-note small ' + (last.ok ? 'ok' : 'bad');
    const np = getCur().start && last.ok ? { x: last.pose.pos[0], y: last.pose.pos[1], heading: last.pose.heading } : p;
    note.textContent = last.ok
      ? t('sp.ok', { q: last.pose.quadrant, x: Math.round(np.x), y: Math.round(np.y), h: Math.round(np.heading) }) +
        (getCur().start ? '' : ' · ' + t('sp.default'))
      : t('sp.bad') + last.errors.map((e) => t('sp.e.' + e.code, { d: e.detail })).join('；');
  }
  const snappedPose = (p, r) => (r.pose ? { x: r.pose.pos[0], y: r.pose.pos[1], heading: r.pose.heading }
    : { x: p.x, y: p.y, heading: p.heading });

  function setPose(p, commit) {
    const c = getCur();
    c.start = { x: Math.round(p.x), y: Math.round(p.y), heading: norm(p.heading) };
    if (commit) {
      // 松手：贴墙推过的位置就定下来；拖到本方另一个起点象限就换成那一侧
      const q = startQuads(F, c.alliance), qd = quadrantOf(c.start.x, c.start.y);
      const other = c.side === 'left' ? 'right' : 'left';
      if (qd === q[other]) { c.side = other; drawBg(); }
      const r = check(c.start);
      if (r.ok) c.start = { x: Math.round(r.pose.pos[0]), y: Math.round(r.pose.pos[1]), heading: norm(r.pose.heading) };
    }
    drawRobot();
    onChange();
  }

  // ---- 交互：拖车身 / 拖手柄 / 滚轮 / [ ] ----
  let drag = null;
  const toMap = (ev) => {
    const m = svgEl.getScreenCTM();
    if (!m) return null;
    const pt = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(m.inverse());
    return { x: gx(pt.x), y: gy(pt.y) };
  };
  svgEl.addEventListener('pointerdown', (ev) => {
    const m = toMap(ev);
    if (!m) return;
    const p = pose();
    if (ev.target.classList && ev.target.classList.contains('sp-handle')) drag = { mode: 'rot' };
    else if (ev.target.classList && ev.target.classList.contains('sp-body')) drag = { mode: 'move', ox: p.x - m.x, oy: p.y - m.y };
    else { drag = { mode: 'move', ox: 0, oy: 0 }; setPose({ x: m.x, y: m.y, heading: p.heading }, false); }
    svgEl.setPointerCapture(ev.pointerId);
    ev.preventDefault();
  });
  svgEl.addEventListener('pointermove', (ev) => {
    if (!drag) return;
    const m = toMap(ev);
    if (!m) return;
    const p = pose();
    if (drag.mode === 'move') setPose({ x: m.x + drag.ox, y: m.y + drag.oy, heading: p.heading }, false);
    else {
      // GPS 朝向：0 = +y，顺时针为正；不按 Shift 时吸附到 5°
      let h = Math.atan2(m.x - p.x, m.y - p.y) * 180 / Math.PI;
      if (!ev.shiftKey) h = Math.round(h / 5) * 5;
      setPose({ x: p.x, y: p.y, heading: h }, false);
    }
  });
  const endDrag = (ev) => {
    if (!drag) return;
    drag = null;
    try { svgEl.releasePointerCapture(ev.pointerId); } catch (e) { /* 已经释放 */ }
    setPose(pose(), true);
  };
  svgEl.addEventListener('pointerup', endDrag);
  svgEl.addEventListener('pointercancel', endDrag);
  const turn = (d) => { const p = pose(); setPose({ x: p.x, y: p.y, heading: p.heading + d }, true); };
  svgEl.addEventListener('wheel', (ev) => { ev.preventDefault(); turn((ev.deltaY > 0 ? 1 : -1) * (ev.shiftKey ? 1 : 5)); }, { passive: false });
  window.addEventListener('keydown', (ev) => {
    if (!svgEl.isConnected || svgEl.getClientRects().length === 0) return;   // 面板没打开
    if (ev.target && (ev.target.tagName === 'INPUT' || ev.target.tagName === 'TEXTAREA')) return;
    if (ev.code !== 'BracketLeft' && ev.code !== 'BracketRight') return;
    ev.preventDefault();
    turn((ev.code === 'BracketRight' ? 1 : -1) * (ev.shiftKey ? 1 : 5));
  });
  hIn.addEventListener('change', () => { const v = Number(hIn.value); if (Number.isFinite(v)) { const p = pose(); setPose({ x: p.x, y: p.y, heading: v }, true); } });
  const stepBtn = (label, d) => el('button', 'sp-step', { onclick: () => turn(d) }, [label]);
  const resetBtn = el('button', 'sp-reset', { onclick: () => { getCur().start = null; drawRobot(); onChange(); } }, [tx('sp.default')]);
  const controls = el('div', 'sp-controls', null, [
    el('span', 'lbl', null, [tx('sp.heading')]), stepBtn('‹', -5), hIn, el('span', 'muted', { text: '°' }), stepBtn('›', 5), resetBtn,
  ]);
  const root = el('div', 'sp-editor', null, [svgEl, controls, note, hint]);
  onLangChange(() => drawRobot());
  return {
    root,
    redraw() { drawBg(); drawRobot(); },
    check: () => last || check(),
  };
}

addStrings({
  zh: {
    'setup.title': '开局设置', 'setup.team': '队伍', 'setup.red': '红方', 'setup.blue': '蓝方',
    'setup.side': '起始位置', 'setup.left': '左边', 'setup.right': '右边', 'setup.quadrant': '{q} 象限',
    'setup.auton': '自动阶段', 'setup.yes': '有', 'setup.no': '没有',
    'setup.mode': '模式', 'setup.timed': '计时模式', 'setup.free': '无限训练',
    'setup.preload': 'Preload 朝上颜色', 'setup.alliance': '联盟色', 'setup.yellow': '黄色',
    'setup.robot': '车型', 'robot.dr4b': 'DR4B（我们的车）', 'robot.cascade': 'Cascade（级联升降）', 'vs.p2Robot': 'P2 车型', 'spec.robotType': '车型',
    'setup.presets': '预设槽', 'setup.slot': '预设 {n}', 'setup.empty': '（空）',
    'setup.load': '载入', 'setup.save': '保存到此槽', 'setup.clear': '清空', 'setup.namePh': '名字',
    'setup.saved': '已保存到预设 {n}', 'setup.loaded': '已载入预设 {n}', 'setup.cleared': '已清空预设 {n}',
    'setup.confirmClear': '清空预设 {n}？', 'setup.hasCode': '含自动程序',
    'setup.apply': '应用', 'setup.note': '应用后重新布置整个场地（回到主菜单的展台）。',
    'setup.fieldTitle': '场地布局设置', 'setup.thumbNote': '{q} 象限 · 车尾朝墙',
    'pre.title': '机器人配置', 'pre.sub': 'Robot Presets · 悬停查看参数', 'pre.robot': '机器人', 'pre.slots': '预设槽（开局设置 + 自动程序）',
    'pre.robotName': 'DR4B · 双反向四连杆', 'pre.robotMeta': '18" 起始 · 钩爪朝前 · 车尾翻 Toggle 铝件',
    'pre.loadGo': '载入', 'pre.saveCur': '保存当前', 'pre.active': '当前',
    'spec.size': '起始尺寸', 'spec.width': '车宽', 'spec.drive': '底盘', 'spec.wheels': '轮子', 'spec.lift': '爪高范围',
    'spec.liftTime': '满程升 / 降', 'spec.claw': '钩爪开口', 'spec.flipper': '翻 Toggle 铝件',
    'spec.team': '队伍', 'spec.start': '起点', 'spec.auton': '自动阶段', 'spec.preload': 'Preload 朝上', 'spec.code': '自动程序', 'spec.saved': '保存时间',
    'spec.hasCode': '有', 'spec.noCode': '无',
    'vs.title': '双人对战', 'vs.intro': '两个人在同一个场地比赛。下面按顺序检测两个人用什么操控：先按玩家 1 的键盘 / 手柄任意键，再按玩家 2 的 —— 两个手柄、键盘 + 手柄、**两个人共用一个键盘**都行。只有一个人用键盘时他用标准键位（和单人一样：WASD + I/K + J/L）；两个人共用一个键盘时一人一半，按 WASD 那边的键算左半边，按 IJKL / 方向键那边的算右半边。每人一个视角（默认本方联盟站），比赛中各自随时切换。',
    'vs.p1': '玩家 1', 'vs.p2': '玩家 2', 'vs.swap': '交换红蓝', 'vs.layout': '分屏方式', 'vs.layoutV': '上下分屏', 'vs.layoutH': '左右分屏',
    'vs.press': '请按一下你的键盘 / 手柄…', 'vs.notSet': '还没检测', 'vs.padName': '手柄 · {name}', 'vs.redetect': '重新检测设备',
    'vs.kbStd': '键盘 · 标准键位（WASD / I K / J L）',
    'vs.kb1': '键盘左半边 · WASD / Q E / 空格', 'vs.kb2': '键盘右半边 · IJKL / ↑↓ / ←→',
    'vs.needBoth': '两个玩家都要先按一下自己的设备', 'vs.start': '开始对战',
    'vs.keysNote': '标准键位（单人、以及只有一个人用键盘时）：WASD 移动、I/K 升降、J 或 L 吸取 / 放下。两个人共用一个键盘时：左半边 = WASD 移动、Q 升、E 降、空格吸取、V 视角、1–4 装填、M 扶正、N 扶正元素；右半边 = IJKL 移动、↑↓ 升降、←→ 吸取、O 视角、7–0 装填、; 扶正、\' 扶正元素。三套键位都能在设置 →「键盘」里改。手柄：切换视角 Back 键、装填状态十字键。',
    'ai.title': 'AI 对战', 'ai.intro': '1v1 打 AI：AI 开另一辆车，和你用同一套物理、同一套规则。开始前先写 / 选你的自动程序（没有的话有三套开局方案可以直接选）。',
    'ai.level': '难度', 'ai.lv.easy': '简单', 'ai.lv.medium': '中等', 'ai.lv.hard': '困难', 'ai.lv.dynamic': '动态',
    'ai.lvd.easy': '简单：0.2 秒才想一次，看你的位置有 ±15cm 误差，认准一个目标就不改了，不会预判你。',
    'ai.lvd.medium': '中等：0.1 秒想一次，±5cm 误差，目标被抢会在 0.3 秒后改主意，会按距离判断该不该跟你抢。',
    'ai.lvd.hard': '困难：0.02 秒想一次，不会看错，立刻改主意，按你的速度做矢量拦截，会主动卡你的路线。',
    'ai.lvd.dynamic': '动态：按比分自动调档 —— 领先 15 分以上放水（变慢、变笨、去巡场），落后 15 分以上进入翻盘模式（最快决策 + 优先翻 Toggle）。',
    'ai.autonNote': 'AI 自己也有自动程序（难度越高越激进），并且会在比赛里按局势动态改自己 Loader 里补的 Pin + Cup（颜色、正反）。',
    'ai.start': '下一步：写自动程序',
    'ai.hud': 'AI', 'ai.node.idle': '待命', 'ai.node.SearchTarget': '找目标', 'ai.node.FetchAndIntake': '去抓',
    'ai.node.ScoreGoal': '放 Goal', 'ai.node.ToggleFringe': '翻 Toggle', 'ai.node.MidfieldPark': '占 Midfield', 'ai.node.EvasionAndUnjam': '脱困',
    'ai.mode.ease': '放水', 'ai.mode.hard': '全力', 'ai.mode.rage': '翻盘',
    'set.match': '比赛', 'set.waitContinue': '自动阶段结束后按键继续（关闭 = 停 3 秒自动进入手动阶段）',
    'set.despawn': '碰过的、躺在地上的 Pin / Cup 超过 {s} 秒自动消失',
    'set.despawnNote': '被车碰到过（或被抓过、拖过）、倒在地上的元素，连续躺满 {s} 秒就从场上移除，免得越积越多挡路；没碰过的不会消失。立即生效，计时模式和无限训练都有效。',
  },
  en: {
    'setup.title': 'Match setup', 'setup.team': 'Alliance', 'setup.red': 'Red', 'setup.blue': 'Blue',
    'setup.side': 'Start position', 'setup.left': 'Left', 'setup.right': 'Right', 'setup.quadrant': 'quadrant {q}',
    'setup.auton': 'Autonomous', 'setup.yes': 'On', 'setup.no': 'Off',
    'setup.mode': 'Mode', 'setup.timed': 'Timed match', 'setup.free': 'Free practice',
    'setup.preload': 'Preload color up', 'setup.alliance': 'Alliance color', 'setup.yellow': 'Yellow',
    'setup.robot': 'Robot', 'robot.dr4b': 'DR4B (ours)', 'robot.cascade': 'Cascade lift', 'vs.p2Robot': 'P2 robot', 'spec.robotType': 'Robot',
    'setup.presets': 'Preset slots', 'setup.slot': 'Preset {n}', 'setup.empty': '(empty)',
    'setup.load': 'Load', 'setup.save': 'Save here', 'setup.clear': 'Clear', 'setup.namePh': 'Name',
    'setup.saved': 'Saved to preset {n}', 'setup.loaded': 'Loaded preset {n}', 'setup.cleared': 'Cleared preset {n}',
    'setup.confirmClear': 'Clear preset {n}?', 'setup.hasCode': 'with auton code',
    'setup.apply': 'Apply', 'setup.note': 'Applying rebuilds the whole field (back on the showcase).',
    'setup.fieldTitle': 'Field Setup', 'setup.thumbNote': 'quadrant {q} · rear to the wall',
    'pre.title': 'Robot Presets', 'pre.sub': 'Hover a card for details', 'pre.robot': 'Robot', 'pre.slots': 'Preset slots (setup + auton code)',
    'pre.robotName': 'DR4B · double reverse four-bar', 'pre.robotMeta': '18" start · front claw · rear Toggle flipper',
    'pre.loadGo': 'Load', 'pre.saveCur': 'Save current', 'pre.active': 'Active',
    'spec.size': 'Start size', 'spec.width': 'Width', 'spec.drive': 'Drivetrain', 'spec.wheels': 'Wheels', 'spec.lift': 'Claw height',
    'spec.liftTime': 'Full lift up / down', 'spec.claw': 'Claw opening', 'spec.flipper': 'Toggle flipper',
    'spec.team': 'Alliance', 'spec.start': 'Start', 'spec.auton': 'Autonomous', 'spec.preload': 'Preload up', 'spec.code': 'Auton code', 'spec.saved': 'Saved',
    'spec.hasCode': 'yes', 'spec.noCode': 'no',
    'vs.title': '2P Versus', 'vs.intro': 'Two players on the same field. Devices are detected in order: press any key/button for player 1, then for player 2 — two gamepads, keyboard + gamepad, or **both players on one keyboard** all work. With only one player on the keyboard they use the standard keys (same as single player: WASD + I/K + J/L); when both share one keyboard they get half each — press a WASD-side key for the left half, an IJKL / arrow key for the right half. Each player gets their own view (their alliance station by default) and can switch it any time.',
    'vs.p1': 'Player 1', 'vs.p2': 'Player 2', 'vs.swap': 'Swap red / blue', 'vs.layout': 'Split', 'vs.layoutV': 'Top / bottom', 'vs.layoutH': 'Left / right',
    'vs.press': 'Press a key / button on your device…', 'vs.notSet': 'not detected yet', 'vs.padName': 'Gamepad · {name}', 'vs.redetect': 'Detect devices again',
    'vs.kbStd': 'Keyboard · standard keys (WASD / I K / J L)',
    'vs.kb1': 'Keyboard left half · WASD / Q E / Space', 'vs.kb2': 'Keyboard right half · IJKL / ↑↓ / ←→',
    'vs.needBoth': 'Both players must press their device first', 'vs.start': 'Start match',
    'vs.keysNote': 'Standard keys (single player, or when only one player is on the keyboard): WASD drive, I/K lift, J or L claw. Sharing one keyboard: left half = WASD drive, Q up, E down, Space claw, V view, 1–4 match load, M upright, N upright elements; right half = IJKL drive, ↑↓ lift, ←→ claw, O view, 7–0 match load, ; upright, \' upright elements. All three sets are editable under Controls. Gamepad: Back to switch view, D-pad for match load.',
    'ai.title': 'VS AI', 'ai.intro': '1v1 against the AI: it drives the other robot under the same physics and the same rules. First write or pick your autonomous program (three opening plans are ready to use).',
    'ai.level': 'Difficulty', 'ai.lv.easy': 'Easy', 'ai.lv.medium': 'Medium', 'ai.lv.hard': 'Hard', 'ai.lv.dynamic': 'Dynamic',
    'ai.lvd.easy': 'Easy: decides every 200 ms, ±15 cm perception error, locks onto a target until it finishes or fails, never predicts you.',
    'ai.lvd.medium': 'Medium: 100 ms ticks, ±5 cm error, re-routes 300 ms after losing a target, judges contests by distance.',
    'ai.lvd.hard': 'Hard: 20 ms ticks, perfect perception, instant re-routing, vector interception of your robot, actively blocks your lane.',
    'ai.lvd.dynamic': 'Dynamic (DDA): scales with the score gap — eases off when +15 ahead (slower, noisier, roams), switches to comeback mode when 15 behind (fastest ticks, toggles first).',
    'ai.autonNote': 'The AI has its own autonomous routines (more aggressive at higher difficulty) and re-picks what its Loader refills with (Pin colour / which end up) as the match develops.',
    'ai.start': 'Next: your autonomous',
    'ai.hud': 'AI', 'ai.node.idle': 'idle', 'ai.node.SearchTarget': 'searching', 'ai.node.FetchAndIntake': 'fetching',
    'ai.node.ScoreGoal': 'scoring', 'ai.node.ToggleFringe': 'toggle', 'ai.node.MidfieldPark': 'midfield', 'ai.node.EvasionAndUnjam': 'unjam',
    'ai.mode.ease': 'easing', 'ai.mode.hard': 'full', 'ai.mode.rage': 'comeback',
    'set.match': 'Match', 'set.waitContinue': 'After Autonomous, wait for a key press (off = continue after 3 s)',
    'set.despawn': 'Pins / Cups you touched that lie on the floor for {s} s disappear',
    'set.despawnNote': 'Elements your robot touched (or grabbed / dragged) that end up lying on the floor are removed after {s} s so they stop piling up in the way; untouched ones stay. Applies immediately, in both modes.',
  },
});

const MATCH_OPTS_KEY = 'vexsim.matchOpts.v1';

/** 比赛选项：{ waitForContinue, despawnLying }（despawnLying：碰过的、躺在地上的元素自动消失，默认关） */
function loadMatchOpts() {
  try {
    const v = JSON.parse(localStorage.getItem(MATCH_OPTS_KEY) || 'null');
    return { waitForContinue: !!(v && v.waitForContinue), despawnLying: !!(v && v.despawnLying) };
  } catch (e) { return { waitForContinue: false, despawnLying: false }; }
}
function saveMatchOpts(o) {
  try { localStorage.setItem(MATCH_OPTS_KEY, JSON.stringify({ waitForContinue: !!o.waitForContinue, despawnLying: !!o.despawnLying })); } catch (e) { /* 忽略 */ }
}

/** 设置面板里的「比赛」选项卡。lyingSeconds：「躺满几秒消失」（physics.config.js → despawn.lyingSeconds），只用于显示 */
function matchSettingsTab(onChange, lyingSeconds = 10) {
  return {
    key: 'set.match',
    // 设置 →「比赛」页直接用这几个（自己画行）
    load: loadMatchOpts,
    save: (o) => { saveMatchOpts(o); if (onChange) onChange(o); },
    defaults: { waitForContinue: false, despawnLying: false },
    vars: { s: lyingSeconds },
    build(node) {
      const o = loadMatchOpts();
      const vars = { s: lyingSeconds };
      node.append(
        checkRow('set.waitContinue', o.waitForContinue, (v) => { o.waitForContinue = v; saveMatchOpts(o); if (onChange) onChange(o); }),
        checkRow('set.despawn', o.despawnLying, (v) => { o.despawnLying = v; saveMatchOpts(o); if (onChange) onChange(o); }, vars),
        el('div', 'muted small', null, [tx('set.despawnNote', vars)]),
      );
    },
  };
}

/** 分段按钮：options = [{ value, key }] */
function segRow(labelKey, options, value, onChange) {
  const box = el('div', 'seg' + (labelKey === 'setup.team' ? ' alliance' : ''));
  const btns = options.map((o) => {
    const b = el('button', null, { onclick: () => { set(o.value); onChange(o.value); } });
    b.append(tx(o.key, o.vars));
    b.dataset.value = String(o.value);
    box.append(b);
    return b;
  });
  const set = (v) => { for (const b of btns) b.classList.toggle('active', b.dataset.value === String(v)); };
  set(value);
  const row = el('div', 'row', null, [el('span', 'lbl', null, [tx(labelKey)]), box]);
  row.set = set;
  row.buttons = btns;
  return row;
}

/**
 * 机器人配置抽屉（预设选择器，卡片式）：当前机器人的规格卡 + 3 个预设槽（开局设置 + 自动程序代码）。
 * 悬停卡片展开大缩略图（机器人侧视 / 场地俯视起点）和参数说明。
 * ctx：{ field, robotSketch, robotSpecs: [[key, value]], getSetup(), getCode(), onLoad(setup, code), toast(text) }
 */
function createPresetsDrawer(uiRoot, ctx) {
  const d = drawer(uiRoot, 'pre.title', 'pre.sub');
  const setupSpecs = (s, p) => [
    ['spec.team', t(s.alliance === 'red' ? 'setup.red' : 'setup.blue')],
    ['spec.start', `${t(s.side === 'left' ? 'setup.left' : 'setup.right')} · ${ctx.field.startPositions[`${s.alliance}-${s.side}`].quadrant}`],
    ['spec.auton', t(s.auton ? 'setup.yes' : 'setup.no')],
    ['spec.preload', t(s.preloadUp === 'yellow' ? 'setup.yellow' : 'setup.alliance')],
    ['spec.robotType', t('robot.' + (s.robot || 'dr4b'))],
    ['spec.code', t(p && p.code ? 'spec.hasCode' : 'spec.noCode')],
    ...(p ? [['spec.saved', new Date(p.savedAt).toLocaleDateString()]] : []),
  ];
  const render = () => {
    d.body.innerHTML = '';
    const cur = normalizeSetup(ctx.getSetup());
    // 机器人规格卡
    d.body.append(el('h4', null, null, [tx('pre.robot')]), el('div', 'cards', null, [card({
      thumb: () => robotThumb(ctx.robotSketch, cur.alliance),
      title: el('span', null, null, [tx('pre.robotName'), ' ', el('span', 'card-tag' + (cur.alliance === 'blue' ? ' blue' : ''), null, [tx('pre.active')])]),
      meta: tx('pre.robotMeta'),
      specs: ctx.robotSpecs,
    })]));
    // 预设槽
    const all = loadPresets();
    const list = el('div', 'cards');
    for (let i = 0; i < SLOT_COUNT; i++) {
      const p = all[i], n = i + 1;
      const s = p ? p.setup : cur;
      const name = el('input', null, { type: 'text', placeholder: t('setup.slot', { n }), maxlength: '40' });
      name.value = p ? p.name : '';
      const bLoad = el('button', 'primary', { onclick: () => { if (!p) return; ctx.onLoad(normalizeSetup(p.setup), p.code || ''); ctx.toast(t('setup.loaded', { n })); render(); } }, [tx('pre.loadGo')]);
      bLoad.disabled = !p;
      const bSave = el('button', null, { onclick: () => {
        savePreset(i, name.value.trim() || t('setup.slot', { n }), normalizeSetup(ctx.getSetup()), ctx.getCode ? ctx.getCode() : '');
        ctx.toast(t('setup.saved', { n }));
        render();
      } }, [tx('pre.saveCur')]);
      const bClear = el('button', 'danger', { onclick: () => {
        if (!p || !window.confirm(t('setup.confirmClear', { n }))) return;
        clearPreset(i);
        ctx.toast(t('setup.cleared', { n }));
        render();
      } }, [tx('setup.clear')]);
      bClear.disabled = !p;
      list.append(card({
        empty: !p,
        thumb: () => fieldThumb(ctx.field, s),
        title: el('span', null, null, [el('span', 'card-idx', { text: String(n) }), name]),
        meta: el('span', null, { text: p ? setupSpecs(p.setup, p).slice(0, 3).map(([, v]) => v).join(' · ') : t('setup.empty') }),
        specs: setupSpecs(s, p),
        buttons: [bLoad, bSave, bClear],
      }));
    }
    d.body.append(el('h4', null, null, [tx('pre.slots')]), list);
  };
  d.onOpen = render;
  onLangChange(() => { if (d.isOpen) render(); });
  return d;
}

// v2：默认分屏方式改成左右（队伍要求），顺便把旧存档里存的「上下」清掉
const VERSUS_KEY = 'vexsim.versus.v2';

/** 双人对战的偏好：{ p1Alliance: 'red' | 'blue', layout: 'h'（左右，默认）| 'v'（上下）, auton } */
function loadVersusPrefs() {
  try {
    const v = JSON.parse(localStorage.getItem(VERSUS_KEY) || 'null') || {};
    return { p1Alliance: v.p1Alliance === 'blue' ? 'blue' : 'red', layout: v.layout === 'v' ? 'v' : 'h', auton: !!v.auton, p2Robot: v.p2Robot === 'cascade' ? 'cascade' : 'dr4b' };
  } catch (e) { return { p1Alliance: 'red', layout: 'h', auton: false, p2Robot: 'dr4b' }; }
}
function saveVersusPrefs(p) {
  try { localStorage.setItem(VERSUS_KEY, JSON.stringify(p)); } catch (e) { /* 忽略 */ }
}

/**
 * 双人对战设置（模态框）：分屏方式、自动阶段、谁红谁蓝，以及**设备自动检测**（队伍要求）——
 * 打开就按顺序问：「玩家 1 按一下」→ 记下他用的是键盘（哪半边）还是哪一个手柄 → 再问玩家 2。
 * 所以两个手柄、键盘 + 手柄（用键盘那个人是标准键位）、两个人共用一个键盘（一人一半，见 controls.config.js）都行。
 * ctx：{ onStart(prefs) }；prefs.devices = [{ kind: 'keyboard' | 'gamepad', index, name }, …]
 */
function createVersusSetup(uiRoot, ctx) {
  const m = modal(uiRoot, 'vs.title', { wide: true });
  let prefs = loadVersusPrefs();
  let devices = [null, null];
  let capture = null, capturing = -1;
  const other = (a) => (a === 'red' ? 'blue' : 'red');
  const pcard = (n) => {
    const chip = el('span', 'vs-chip');
    const status = el('div', 'vs-status');
    const ico = el('span', 'vs-ico');
    const head = el('div', 'vs-head', null, [ico, el('b', null, null, [tx('vs.p' + n)])]);
    const root = el('div', 'vs-card', null, [head, chip, status]);
    return { root, chip, status, ico };
  };
  const c1 = pcard(1), c2 = pcard(2);
  const swap = el('button', 'vs-swap', { onclick: () => { prefs.p1Alliance = other(prefs.p1Alliance); sync(); } }, [icon('swap'), tx('vs.swap')]);
  const layout = segRow('vs.layout', [{ value: 'h', key: 'vs.layoutH' }, { value: 'v', key: 'vs.layoutV' }], prefs.layout, (v) => { prefs.layout = v; });
  const auton = segRow('setup.auton', [{ value: true, key: 'setup.yes' }, { value: false, key: 'setup.no' }], prefs.auton, (v) => { prefs.auton = v === true || v === 'true'; });
  const p2Robot = segRow('vs.p2Robot', [{ value: 'dr4b', key: 'robot.dr4b' }, { value: 'cascade', key: 'robot.cascade' }], prefs.p2Robot, (v) => { prefs.p2Robot = v; });
  const redo = el('button', null, { onclick: () => askAll() }, [tx('vs.redetect')]);
  const start = el('button', 'primary big', { onclick: () => {
    if (!devices[0] || !devices[1]) return;
    saveVersusPrefs(prefs);
    stopCapture();
    m.close();
    ctx.onStart({ ...prefs, devices: devices.map((d) => ({ ...d })) });
  } }, [tx('vs.start')]);

  /** 两个人都检测成键盘 = 共用一个键盘，一人一半；否则用键盘的那个人用标准键位 */
  const sharedKb = () => devices[0] && devices[1] && devices[0].kind === 'keyboard' && devices[1].kind === 'keyboard';
  const devLabel = (d) => {
    if (!d) return '';
    if (d.kind !== 'keyboard') return t('vs.padName', { name: d.name });
    if (!sharedKb()) return t('vs.kbStd');
    return t((d.keymap || 'keyboard1') === 'keyboard2' ? 'vs.kb2' : 'vs.kb1');
  };
  const sync = () => {
    const a1 = prefs.p1Alliance, a2 = other(a1);
    c1.root.className = 'vs-card ' + a1 + (capturing === 0 ? ' asking' : devices[0] ? '' : ' missing');
    c2.root.className = 'vs-card ' + a2 + (capturing === 1 ? ' asking' : devices[1] ? '' : ' missing');
    c1.chip.textContent = t('setup.' + a1); c2.chip.textContent = t('setup.' + a2);
    for (const [i, c] of [[0, c1], [1, c2]]) {
      const d = devices[i];
      c.ico.innerHTML = '';
      c.ico.append(icon(d && d.kind === 'gamepad' ? 'gamepad' : 'keyboard'));
      c.status.textContent = capturing === i ? t('vs.press') : d ? devLabel(d) : t('vs.notSet');
    }
    start.disabled = !devices[0] || !devices[1];
    start.title = start.disabled ? t('vs.needBoth') : '';
  };
  function stopCapture() { if (capture) { capture.cancel(); capture = null; } capturing = -1; }
  /** 按顺序问 P1、P2 各用什么设备 */
  async function askAll() {
    stopCapture();
    devices = [null, null];
    for (let i = 0; i < 2; i++) {
      capturing = i;
      sync();
      capture = ctx.captureDevice({ exclude: devices.filter(Boolean) });
      const d = await capture.promise;         // eslint-disable-line no-await-in-loop
      capture = null;
      if (!m.isOpen) { capturing = -1; return; }
      if (!d) { capturing = -1; sync(); return; }   // Esc 取消
      devices[i] = d;
      sync();
    }
    capturing = -1;
    sync();
  }
  onLangChange(() => { if (m.isOpen) sync(); });
  m.body.append(
    el('div', 'muted', null, [tx('vs.intro')]),
    el('div', 'vs-row', null, [c1.root, swap, c2.root]),
    el('div', 'row', null, [redo]),
    layout, auton, p2Robot,
    el('div', 'muted small', null, [tx('vs.keysNote')]),
    el('div', 'row end', null, [start]),
  );
  m.onClose = () => stopCapture();
  return {
    modal: m,
    open() {
      prefs = loadVersusPrefs();
      layout.set(prefs.layout); auton.set(prefs.auton); p2Robot.set(prefs.p2Robot);
      sync();
      m.open();
      askAll();
    },
  };
}

// ================= AI 对战（1v1 打 AI） =================

const AI_KEY = 'vexsim.ai.v1';
const AI_LEVELS = ['easy', 'medium', 'hard', 'dynamic'];

/** AI 对战的偏好：{ level, alliance, auton } */
function loadAiPrefs() {
  try {
    const v = JSON.parse(localStorage.getItem(AI_KEY) || 'null') || {};
    return { level: AI_LEVELS.includes(v.level) ? v.level : 'medium', alliance: v.alliance === 'blue' ? 'blue' : 'red', auton: v.auton !== false };
  } catch (e) { return { level: 'medium', alliance: 'red', auton: true }; }
}
function saveAiPrefs(p) { try { localStorage.setItem(AI_KEY, JSON.stringify(p)); } catch (e) { /* 忽略 */ } }

/**
 * AI 对战设置（模态框）：难度、你是哪一方、有没有自动阶段。
 * 点「开始」后由 main.js 打开自动程序编辑器（先让人写 / 选开局方案），再开始比赛。
 * ctx：{ onStart(prefs) }
 */
function createAiSetup(uiRoot, ctx) {
  const m = modal(uiRoot, 'ai.title', { wide: true });
  let prefs = loadAiPrefs();
  const levelRow = segRow('ai.level', AI_LEVELS.map((v) => ({ value: v, key: 'ai.lv.' + v })), prefs.level, (v) => { prefs.level = v; desc.textContent = t('ai.lvd.' + v); });
  const desc = el('div', 'muted small ai-desc', { text: t('ai.lvd.' + prefs.level) });
  const allianceRow = segRow('setup.team', [{ value: 'red', key: 'setup.red' }, { value: 'blue', key: 'setup.blue' }], prefs.alliance, (v) => { prefs.alliance = v; });
  const autonRow = segRow('setup.auton', [{ value: true, key: 'setup.yes' }, { value: false, key: 'setup.no' }], prefs.auton, (v) => { prefs.auton = v === true || v === 'true'; });
  const start = el('button', 'primary big', { onclick: () => { saveAiPrefs(prefs); m.close(); ctx.onStart({ ...prefs }); } }, [tx('ai.start')]);
  m.body.append(
    el('div', 'muted', null, [tx('ai.intro')]),
    levelRow, desc, allianceRow, autonRow,
    el('div', 'muted small', null, [tx('ai.autonNote')]),
    el('div', 'row end', null, [start]),
  );
  onLangChange(() => { desc.textContent = t('ai.lvd.' + prefs.level); });
  return {
    modal: m,
    open() {
      prefs = loadAiPrefs();
      levelRow.set(prefs.level); allianceRow.set(prefs.alliance); autonRow.set(prefs.auton);
      desc.textContent = t('ai.lvd.' + prefs.level);
      m.open();
    },
  };
}

return { loadMatchOpts, saveMatchOpts, matchSettingsTab, startPoseEditor, createPresetsDrawer, loadVersusPrefs, saveVersusPrefs, createVersusSetup,
  loadAiPrefs, saveAiPrefs, createAiSetup, AI_LEVELS };
});
