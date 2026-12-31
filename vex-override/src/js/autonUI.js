// 自动程序编辑器 + 轨迹小地图（队伍要求）
// ---------------------------------------------------------------
// 编辑器（模态框）：主菜单「自动段测试」/ 双人对战开了自动阶段时先进这里 ——
//   选语言（Java / C++ / Python）→ 输入或粘贴自动程序 → 右边实时显示转译成的指令和看不懂的行（带行号）→ 开始。
//   程序可以存成命名预设：可以存多个、同名直接覆盖、可以删除（localStorage）。双人对战时 P1 / P2 各写各的。
//   「轨迹小地图」开关：比赛里右下角显示俯视小地图 —— 车的行驶轨迹（自动阶段粗线、手动阶段细线）和 Pin / Cup 的状态。
// 转译见 js/autonLang.js，执行见 js/autonRunner.js（在物理 Worker 里）。

// 依赖：js/ui.js、js/i18n.js、js/autonLang.js
VEX.define("js/autonUI.js", ["js/ui.js", "js/i18n.js", "js/autonLang.js", "js/autonPresets.js", "js/startPose.js"], function () {
'use strict';
const { el, tx, modal } = VEX.req("js/ui.js");
const { t, addStrings, onLangChange, getLang } = VEX.req("js/i18n.js");
const { translate, EXAMPLES } = VEX.req("js/autonLang.js");
const { PLANS, buildPlan } = VEX.req("js/autonPresets.js");
const { checkStart } = VEX.req("js/startPose.js");

/** 程序里写了 setStart(...)：按这一局的联盟 / 起点那一侧检查合不合规（js/startPose.js） */
function checkProgramStart(start, alliance, side) {
  if (!start) return null;
  const { FIELD, ELEMENTS } = VEX.req("js/config/field.config.js");
  const { ROBOT } = VEX.req("js/config/robot.config.js");
  let layout = null;
  try { layout = VEX.req("js/config/fieldLayout.js"); } catch (e) { /* 布局还没加载：不查元素 */ }
  return checkStart({ field: FIELD, robot: ROBOT, elements: ELEMENTS, layout, alliance, side, x: start.x, y: start.y, heading: start.h });
}

addStrings({
  zh: {
    'au.title': '自动程序', 'au.lang': '语言', 'au.preset': '预设', 'au.presetNone': '— 未保存 —', 'au.namePh': '预设名字',
    'au.plan': '开局方案', 'au.planNone': '— 自己写 —', 'au.planLoaded': '已载入「{name}」，可以直接改', 'au.planSimOnly': '开局方案只在模拟器里练习用，不能用于比赛（比赛规则禁止用大语言模型写比赛代码）。',
    'au.start.ok': '开局位姿 ({x}, {y})，朝向 {h}° ✓ 在 {q} 象限、贴墙', 'au.start.snap': '（往墙推了 {d}mm 贴紧）',
    'au.start.bad': '开局位姿不合规，开局会用默认起点：', 'au.start.e.quadrant': '车要整个在 {d} 象限里（本局选的起点那一侧）',
    'au.start.e.wall': '车要碰到围栏（现在离墙 {d}mm）', 'au.start.e.outside': '车出了围栏', 'au.start.e.goal': '碰到 Goal {d}',
    'au.start.e.loader': '碰到 Loader {d}', 'au.start.e.element': '碰到场上的元素（{d}）', 'au.start.e.number': 'setStart 的参数要是数',
    'au.save': '保存', 'au.overwrite': '覆盖', 'au.delete': '删除', 'au.saved': '已保存预设「{name}」', 'au.overwritten': '已覆盖预设「{name}」',
    'au.deleted': '已删除预设「{name}」', 'au.confirmDel': '删除预设「{name}」？', 'au.needName': '先给预设起个名字', 'au.full': '预设最多 {n} 个，先删掉一些',
    'au.codePh': '在这里输入或粘贴自动程序 —— VEXcode（C++ / Python）、PROS、LemLib、EZ-Template 的常用写法都认得',
    'au.example': '插入示例', 'au.clear': '清空', 'au.result': '转译结果', 'au.steps': '{n} 条指令', 'au.warns': '{n} 处看不懂',
    'au.none': '还没有能执行的指令', 'au.entry': '入口：{name}()', 'au.entryAll': '入口：整段程序',
    'au.trail': '轨迹小地图', 'au.trailTip': '比赛里显示俯视小地图：车的行驶轨迹 + Pin / Cup 状态',
    'au.start': '开始自动测试', 'au.startVs': '开始对战', 'au.player': 'P{n} · {team}', 'au.red': '红方', 'au.blue': '蓝方',
    'au.emptyWarn': 'P{n} 的程序里没有能执行的指令，自动阶段车会停着不动。仍然开始？',
    'au.help': '认得的写法：底盘 driveFor / turnFor / turnToHeading / drive / stop / setDriveVelocity；马达 spinFor / spinToPosition / spin / stop / setVelocity（名字带 lift、arm = 升降，claw、clamp、grab = 爪子，left / right = 单侧底盘）；气动 set(true / false)；wait / sleep / delay；LemLib moveToPoint / turnToHeading / setPose；EZ-Template pid_drive_set / pid_turn_set / pid_wait；简单写法 forward(mm)、backward(mm)、turnRight(°)、turnLeft(°)、liftTo(mm)、clawOpen()、clawClose()、setSpeed(%)。'
      + '爪子：forward / true = 夹住，reverse / false = 松开。升降马达角度：0° = 最低，约 760° = 最高（1:7 减速）。要读传感器的条件没法提前算，会跳过并在这里标出行号。',
    // 指令说明
    'op.fwd': '前进 {v} mm', 'op.back': '后退 {v} mm', 'op.right': '右转 {v}°', 'op.left': '左转 {v}°', 'op.turnTo': '转到 {v}°（开局朝向 = 0°）',
    'op.moveTo': '开到 ({x}, {y}) mm', 'op.moveBack': '倒车开到 ({x}, {y}) mm', 'op.turnToPoint': '车头对准 ({x}, {y}) mm',
    'op.runFwd': '一直前进', 'op.runBack': '一直后退', 'op.runRight': '一直右转', 'op.runLeft': '一直左转', 'op.tank': '左 {l}% · 右 {r}%',
    'op.sideL': '左侧底盘 {v}%', 'op.sideR': '右侧底盘 {v}%', 'op.stopDrive': '底盘停',
    'op.speed': '默认速度：{v}', 'op.spDrive': '底盘 {v}%', 'op.spTurn': '转向 {v}%', 'op.spLift': '升降 {v}%',
    'op.liftDeg': '升降到马达 {v}°', 'op.liftDegBy': '升降转 {v}°', 'op.liftMM': '升降到爪高 {v} mm', 'op.liftUpT': '升降往上 {v} 秒', 'op.liftDownT': '升降往下 {v} 秒',
    'op.liftUp': '升降一直往上', 'op.liftDown': '升降一直往下', 'op.liftStop': '升降停',
    'op.armLDeg': '左转臂（tgl）转 {v}°', 'op.armRDeg': '右转臂（tgr）转 {v}°', 'op.armLOn': '左转臂一直转', 'op.armROn': '右转臂一直转', 'op.armRev': '（反转）', 'op.armLStop': '左转臂停', 'op.armRStop': '右转臂停',
    'op.clawOpen': '爪子松开', 'op.clawClose': '爪子夹住', 'op.clawToggle': '爪子切换', 'op.wait': '等 {v} 秒', 'op.join': '等底盘动作做完',
    'op.setHeading': '陀螺仪设成 {v}°', 'op.async': '不等', 'op.at': '{v}%', 'op.approx': '≈ 爪高 {v} mm',
    // 小地图
    'mm.title': '轨迹', 'mm.line': 'P{n} 第 {line} 行', 'mm.done': 'P{n} 程序跑完', 'mm.idle': 'P{n} 等待自动阶段', 'mm.hide': '隐藏小地图',
    'mm.legend': '粗线 = 自动阶段 · 细线 = 手动阶段',
  },
  en: {
    'au.title': 'Autonomous Program', 'au.lang': 'Language', 'au.preset': 'Preset', 'au.presetNone': '— unsaved —', 'au.namePh': 'Preset name',
    'au.plan': 'Opening plan', 'au.planNone': '— write my own —', 'au.planLoaded': 'Loaded "{name}" — edit it freely', 'au.planSimOnly': 'Opening plans are for practice in the simulator only — not for competition (the game manual forbids LLM-written competition code).',
    'au.start.ok': 'Start pose ({x}, {y}), heading {h}° ✓ in quadrant {q}, touching the wall', 'au.start.snap': ' (pushed {d} mm to the wall)',
    'au.start.bad': 'Start pose not legal — the default start will be used: ', 'au.start.e.quadrant': 'the whole robot must be inside quadrant {d} (your chosen start side)',
    'au.start.e.wall': 'the robot must touch the field wall (now {d} mm away)', 'au.start.e.outside': 'the robot is outside the field', 'au.start.e.goal': 'touches goal {d}',
    'au.start.e.loader': 'touches loader {d}', 'au.start.e.element': 'touches a game element ({d})', 'au.start.e.number': 'setStart needs numbers',
    'au.save': 'Save', 'au.overwrite': 'Overwrite', 'au.delete': 'Delete', 'au.saved': 'Saved preset "{name}"', 'au.overwritten': 'Overwrote preset "{name}"',
    'au.deleted': 'Deleted preset "{name}"', 'au.confirmDel': 'Delete preset "{name}"?', 'au.needName': 'Name the preset first', 'au.full': 'At most {n} presets — delete some first',
    'au.codePh': 'Type or paste your autonomous here — common VEXcode (C++ / Python), PROS, LemLib and EZ-Template calls are understood',
    'au.example': 'Insert example', 'au.clear': 'Clear', 'au.result': 'Translation', 'au.steps': '{n} steps', 'au.warns': '{n} not understood',
    'au.none': 'No runnable steps yet', 'au.entry': 'Entry: {name}()', 'au.entryAll': 'Entry: whole program',
    'au.trail': 'Trajectory minimap', 'au.trailTip': 'Show a top-down minimap in the match: robot path + Pin / Cup states',
    'au.start': 'Start auton test', 'au.startVs': 'Start match', 'au.player': 'P{n} · {team}', 'au.red': 'Red', 'au.blue': 'Blue',
    'au.emptyWarn': "P{n}'s program has no runnable steps — the robot will sit still during autonomous. Start anyway?",
    'au.help': 'Understood: drivetrain driveFor / turnFor / turnToHeading / drive / stop / setDriveVelocity; motors spinFor / spinToPosition / spin / stop / setVelocity (names containing lift, arm = lift; claw, clamp, grab = claw; left / right = one drive side); pneumatics set(true / false); wait / sleep / delay; LemLib moveToPoint / turnToHeading / setPose; EZ-Template pid_drive_set / pid_turn_set / pid_wait; simple calls forward(mm), backward(mm), turnRight(°), turnLeft(°), liftTo(mm), clawOpen(), clawClose(), setSpeed(%). '
      + 'Claw: forward / true = grab, reverse / false = release. Lift motor angle: 0° = lowest, ~760° = highest (1:7). Conditions that read sensors cannot be evaluated ahead of time; they are skipped and listed here with line numbers.',
    'op.fwd': 'Forward {v} mm', 'op.back': 'Back {v} mm', 'op.right': 'Turn right {v}°', 'op.left': 'Turn left {v}°', 'op.turnTo': 'Turn to {v}° (start = 0°)',
    'op.moveTo': 'Move to ({x}, {y}) mm', 'op.moveBack': 'Reverse to ({x}, {y}) mm', 'op.turnToPoint': 'Face ({x}, {y}) mm',
    'op.runFwd': 'Drive forward (continuous)', 'op.runBack': 'Drive back (continuous)', 'op.runRight': 'Turn right (continuous)', 'op.runLeft': 'Turn left (continuous)', 'op.tank': 'Left {l}% · right {r}%',
    'op.sideL': 'Left side {v}%', 'op.sideR': 'Right side {v}%', 'op.stopDrive': 'Stop drivetrain',
    'op.speed': 'Default speed: {v}', 'op.spDrive': 'drive {v}%', 'op.spTurn': 'turn {v}%', 'op.spLift': 'lift {v}%',
    'op.liftDeg': 'Lift to motor {v}°', 'op.liftDegBy': 'Lift by {v}°', 'op.liftMM': 'Lift claw to {v} mm', 'op.liftUpT': 'Lift up for {v} s', 'op.liftDownT': 'Lift down for {v} s',
    'op.liftUp': 'Lift up (continuous)', 'op.liftDown': 'Lift down (continuous)', 'op.liftStop': 'Stop lift',
    'op.armLDeg': 'Left toggle arm (tgl) {v}°', 'op.armRDeg': 'Right toggle arm (tgr) {v}°', 'op.armLOn': 'Left toggle arm spin', 'op.armROn': 'Right toggle arm spin', 'op.armRev': ' (reverse)', 'op.armLStop': 'Left toggle arm stop', 'op.armRStop': 'Right toggle arm stop',
    'op.clawOpen': 'Open claw', 'op.clawClose': 'Close claw', 'op.clawToggle': 'Toggle claw', 'op.wait': 'Wait {v} s', 'op.join': 'Wait for the drive motion',
    'op.setHeading': 'Set heading to {v}°', 'op.async': 'no wait', 'op.at': '{v}%', 'op.approx': '≈ claw {v} mm',
    'mm.title': 'Path', 'mm.line': 'P{n} line {line}', 'mm.done': 'P{n} program finished', 'mm.idle': 'P{n} waiting for autonomous', 'mm.hide': 'Hide minimap',
    'mm.legend': 'Thick = autonomous · thin = driver',
  },
});

const LANG_ORDER = [{ value: 'java', label: 'Java' }, { value: 'cpp', label: 'C++' }, { value: 'python', label: 'Python' }];
const STORE_KEY = 'vexsim.auton.v1';
const MAX_PRESETS = 60;

// ================= 存储 =================
/** { progs: [{ lang, code, preset }, …]（P1、P2 编辑器里现在的内容）, presets: [{ name, lang, code, savedAt }], trail } */
function loadStore() {
  let v = null;
  try { v = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch (e) { v = null; }
  v = v && typeof v === 'object' ? v : {};
  const prog = (p) => ({
    lang: p && ['java', 'cpp', 'python'].includes(p.lang) ? p.lang : 'cpp',
    code: p && typeof p.code === 'string' ? p.code : '',
    preset: p && typeof p.preset === 'string' ? p.preset : '',
  });
  const progs = [prog(v.progs && v.progs[0]), prog(v.progs && v.progs[1])];
  if (!progs[0].code) progs[0].code = EXAMPLES[progs[0].lang];
  if (!progs[1].code) progs[1].code = EXAMPLES[progs[1].lang];
  const presets = Array.isArray(v.presets) ? v.presets.filter((p) => p && typeof p.name === 'string' && typeof p.code === 'string')
    .map((p) => ({ name: p.name.slice(0, 40), lang: prog(p).lang, code: p.code, savedAt: p.savedAt || 0 })) : [];
  return { progs, presets, trail: v.trail !== false };
}
function saveStore(s) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(s)); } catch (e) { /* 存储满了 / 被禁用：这次不存 */ }
}

// ================= 指令 → 一句话 =================
const r0 = (v) => String(Math.round(v));
const r1 = (v) => String(Math.round(v * 10) / 10);
const pct = (v) => String(Math.round(v * 100));
function describe(st, liftMM) {
  let s;
  switch (st.op) {
    case 'drive': s = t(st.mm >= 0 ? 'op.fwd' : 'op.back', { v: r0(Math.abs(st.mm)) }); break;
    case 'turn': s = t(st.deg >= 0 ? 'op.right' : 'op.left', { v: r1(Math.abs(st.deg)) }); break;
    case 'turnTo': s = t('op.turnTo', { v: r1(st.deg) }); break;
    case 'moveTo': s = t(st.back ? 'op.moveBack' : 'op.moveTo', { x: r0(st.x), y: r0(st.y) }); break;
    case 'turnToPoint': s = t('op.turnToPoint', { x: r0(st.x), y: r0(st.y) }); break;
    case 'arcade': s = t(st.fwd > 0 ? 'op.runFwd' : st.fwd < 0 ? 'op.runBack' : st.turn > 0 ? 'op.runRight' : 'op.runLeft'); break;
    case 'tank': s = t('op.tank', { l: pct(st.left), r: pct(st.right) }); break;
    case 'side': s = t(st.side === 'left' ? 'op.sideL' : 'op.sideR', { v: pct(st.v) }); break;
    case 'stopDrive': s = t('op.stopDrive'); break;
    case 'speed': {
      const parts = [];
      if (st.drive != null) parts.push(t('op.spDrive', { v: pct(st.drive) }));
      if (st.turn != null) parts.push(t('op.spTurn', { v: pct(st.turn) }));
      if (st.lift != null) parts.push(t('op.spLift', { v: pct(st.lift) }));
      s = t('op.speed', { v: parts.join(' · ') });
      break;
    }
    case 'liftDeg': s = t('op.liftDeg', { v: r0(st.deg) }) + (liftMM ? '（' + t('op.approx', { v: r0(liftMM(st.deg)) }) + '）' : ''); break;
    case 'liftDegBy': s = t('op.liftDegBy', { v: r0(st.deg) }); break;
    case 'liftMM': s = t('op.liftMM', { v: r0(st.mm) }); break;
    case 'liftTime': s = t(st.dir >= 0 ? 'op.liftUpT' : 'op.liftDownT', { v: r1(st.ms / 1000) }); break;
    case 'liftOn': s = t(st.dir >= 0 ? 'op.liftUp' : 'op.liftDown'); break;
    case 'liftStop': s = t('op.liftStop'); break;
    case 'claw': s = t(st.open === true ? 'op.clawOpen' : st.open === false ? 'op.clawClose' : 'op.clawToggle'); break;
    case 'wait': s = t('op.wait', { v: r1(st.ms / 1000) }); break;
    case 'join': s = t('op.join'); break;
    case 'setHeading': s = t('op.setHeading', { v: r1(st.deg) }); break;
    case 'armDeg': s = t(st.side === 'right' ? 'op.armRDeg' : 'op.armLDeg', { v: r0(st.deg) }); break;
    case 'armOn': s = t(st.side === 'right' ? 'op.armROn' : 'op.armLOn') + (st.dir < 0 ? t('op.armRev') : ''); break;
    case 'armStop': s = t(st.side === 'right' ? 'op.armRStop' : 'op.armLStop'); break;
    default: s = st.op;
  }
  const tags = [];
  if (st.speed != null && st.op !== 'speed' && st.op !== 'arcade') tags.push(t('op.at', { v: pct(st.speed) }));
  if (st.async && st.op !== 'claw') tags.push(t('op.async'));
  return tags.length ? `${s} · ${tags.join(' · ')}` : s;
}

// ================= 编辑器 =================
/**
 * ctx：{ toast(text), liftMM(motorDeg) → mm（可选，预览里显示升降角度对应的爪高）}
 * open({ players: 1 | 2, alliances: ['red', 'blue'], side: 'left' | 'right', onStart({ programs: [{ lang, code, steps }], trail }) })
 */
function createAutonEditor(uiRoot, ctx) {
  const m = modal(uiRoot, 'au.title', { wide: true });
  m.root.classList.add('au-modal');
  let store = loadStore();
  let players = 1, alliances = ['red', 'blue'], side = 'left', cur = 0, onStart = null;
  let lastResult = null;

  // ---- 玩家切换（双人）----
  const ptabs = el('div', 'seg au-players');
  const pbtn = [0, 1].map((i) => {
    const b = el('button', null, { onclick: () => switchPlayer(i) });
    ptabs.append(b);
    return b;
  });

  // ---- 语言 ----
  const langSeg = el('div', 'seg au-lang');
  const langBtns = LANG_ORDER.map((o) => {
    const b = el('button', null, { text: o.label, onclick: () => setLang(o.value) });
    b.dataset.value = o.value;
    langSeg.append(b);
    return b;
  });

  // ---- 开局方案（5 套现成的，见 autonPresets.js）----
  const planSel = el('select', 'au-plan-sel');
  const planDesc = el('div', 'muted small au-plan-desc');
  const renderPlans = () => {
    const lang = getLang();
    planSel.textContent = '';
    planSel.append(el('option', null, { value: '', text: t('au.planNone') }));
    for (const p of PLANS) planSel.append(el('option', null, { value: p.id, text: p.name[lang] || p.name.en }));
    planSel.value = '';
    planDesc.textContent = '';
  };
  planSel.addEventListener('change', () => {
    const p = PLANS.find((x) => x.id === planSel.value);
    if (!p) { planDesc.textContent = ''; return; }
    const pr = prog();
    pr.lang = p.lang;
    pr.preset = '';
    // 按当前这个玩家的联盟和起点生成（红方 Toggle 要多翻一下；右侧起点镜像转向）
    code.value = buildPlan(p, { alliance: alliances[cur] || alliances[0], side });
    planDesc.textContent = (p.desc[getLang()] || p.desc.en) + ' ' + t('au.planSimOnly');
    onCode();
    ctx.toast(t('au.planLoaded', { name: p.name[getLang()] || p.name.en }));
  });

  // ---- 预设 ----
  const presetSel = el('select', 'au-preset-sel');
  const nameIn = el('input', 'au-name', { type: 'text', maxlength: '40', placeholder: t('au.namePh') });
  const saveBtn = el('button', 'au-save', { onclick: () => savePreset() });
  const delBtn = el('button', 'ghost au-del', { onclick: () => deletePreset() }, [tx('au.delete')]);
  presetSel.addEventListener('change', () => loadPreset(presetSel.value));
  nameIn.addEventListener('input', syncSaveBtn);

  // ---- 代码框（带行号）----
  const gutter = el('div', 'au-gutter');
  const code = el('textarea', 'au-code', { spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', wrap: 'off', placeholder: t('au.codePh') });
  const codeBox = el('div', 'au-codebox', null, [gutter, code]);
  code.addEventListener('scroll', () => { gutter.scrollTop = code.scrollTop; });
  code.addEventListener('keydown', (e) => {
    if (e.key === 'Tab' && !e.metaKey && !e.ctrlKey && !e.altKey) {       // Tab 插两个空格，不跳焦点
      e.preventDefault();
      const a = code.selectionStart, b = code.selectionEnd;
      code.setRangeText('  ', a, b, 'end');
      onCode();
    }
    e.stopPropagation();                                                // 打字不触发游戏按键
  });
  code.addEventListener('keyup', (e) => e.stopPropagation());
  let timer = 0;
  code.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(onCode, 180); renderGutter(); });

  // ---- 转译结果 ----
  const resHead = el('div', 'au-res-head');
  const resList = el('div', 'au-res-list');
  const result = el('div', 'au-result', null, [resHead, resList]);

  // ---- 底部 ----
  const exBtn = el('button', 'ghost', { onclick: () => { code.value = EXAMPLES[prog().lang]; onCode(); code.focus(); } }, [tx('au.example')]);
  const clrBtn = el('button', 'ghost', { onclick: () => { code.value = ''; onCode(); code.focus(); } }, [tx('au.clear')]);
  const trailIn = el('input', null, { type: 'checkbox', role: 'switch' });
  trailIn.addEventListener('change', () => { store.trail = trailIn.checked; saveStore(store); });
  const trailRow = el('label', 'au-trail', { title: t('au.trailTip') }, [el('span', null, null, [tx('au.trail')]), trailIn]);
  const startBtn = el('button', 'primary big', { onclick: () => start() });

  m.body.append(
    el('div', 'au-top', null, [
      ptabs,
      el('div', 'au-field', null, [el('span', 'lbl', null, [tx('au.lang')]), langSeg]),
      el('div', 'au-field', null, [el('span', 'lbl', null, [tx('au.plan')]), planSel]),
      el('div', 'au-field au-presets', null, [el('span', 'lbl', null, [tx('au.preset')]), presetSel, nameIn, saveBtn, delBtn]),
    ]),
    planDesc,
    el('div', 'au-main', null, [codeBox, result]),
    el('div', 'au-bottom', null, [exBtn, clrBtn, el('span', 'grow'), trailRow, startBtn]),
    el('div', 'muted small au-help', null, [tx('au.help')]),
  );

  const prog = () => store.progs[cur];

  function switchPlayer(i) {
    commit();
    cur = i;
    refresh();
  }
  function setLang(l) {
    const p = prog();
    // 代码是空的 / 还是某个语言的示例：换成新语言的示例；自己写的代码保留（可能只是选错了语言）
    const isExample = !code.value.trim() || Object.values(EXAMPLES).some((ex) => ex.trim() === code.value.trim());
    p.lang = l;
    if (isExample) code.value = EXAMPLES[l];
    onCode();
  }
  function commit() { prog().code = code.value; saveStore(store); }
  function onCode() {
    clearTimeout(timer);
    commit();
    runTranslate();
  }
  function runTranslate() {
    const p = prog();
    lastResult = translate(code.value, p.lang);
    renderResult();
    renderGutter();
    for (const b of langBtns) b.classList.toggle('active', b.dataset.value === p.lang);
  }
  function renderGutter() {
    const n = Math.max(1, code.value.split('\n').length);
    const warn = new Set((lastResult ? lastResult.warnings : []).map((w) => w.line));
    const used = new Set((lastResult ? lastResult.steps : []).map((s) => s.line));
    let html = '';
    for (let i = 1; i <= n; i++) html += `<div class="${warn.has(i) ? 'w' : used.has(i) ? 'u' : ''}">${i}</div>`;
    gutter.innerHTML = html;
    gutter.scrollTop = code.scrollTop;
  }
  /** 选中源代码的第 line 行（点转译结果里的一条时） */
  function gotoLine(line) {
    const lines = code.value.split('\n');
    let a = 0;
    for (let i = 0; i < line - 1 && i < lines.length; i++) a += lines[i].length + 1;
    const b = a + (lines[line - 1] || '').length;
    code.focus();
    code.setSelectionRange(a, b);
    const lh = parseFloat(getComputedStyle(code).lineHeight) || 18;
    code.scrollTop = Math.max(0, (line - 4) * lh);
  }
  function renderResult() {
    const r = lastResult;
    resHead.textContent = '';
    resHead.append(...[el('b', null, { text: t('au.result') }),
      el('span', 'au-count', { text: t('au.steps', { n: r.steps.length }) }),
      r.warnings.length ? el('span', 'au-count warn', { text: t('au.warns', { n: r.warnings.length }) }) : null,
      el('span', 'au-entry', { text: r.entry ? t('au.entry', { name: r.entry }) : t('au.entryAll') })].filter(Boolean));
    resList.textContent = '';
    // 开局位姿（setStart）：合规就显示摆在哪；不合规列出原因（开局会退回默认起点）
    const sc = checkProgramStart(r.start, alliances[cur] || alliances[0], side);
    if (sc) {
      const ln = r.start.line;
      const txt = sc.ok
        ? t('au.start.ok', { x: Math.round(sc.pose.pos[0]), y: Math.round(sc.pose.pos[1]), h: Math.round(sc.pose.heading), q: sc.pose.quadrant }) + (Math.abs(sc.snapped) >= 1 ? t('au.start.snap', { d: Math.round(Math.abs(sc.snapped)) }) : '')
        : '⚠ ' + t('au.start.bad') + sc.errors.map((e) => t('au.start.e.' + e.code, { d: e.detail == null ? '' : e.detail })).join('；');
      resList.append(el('div', 'au-row' + (sc.ok ? '' : ' warn'), { onclick: () => gotoLine(ln) }, [el('span', 'ln', { text: 'L' + ln }), el('span', 'tx', { text: txt })]));
    }
    // 看不懂的行放最上面（按行号），下面是按执行顺序排的指令（循环展开后行号会重复、往回跳）
    for (const w of r.warnings) {
      resList.append(el('div', 'au-row warn', { onclick: () => gotoLine(w.line) }, [el('span', 'ln', { text: 'L' + w.line }), el('span', 'tx', { text: '⚠ ' + w.text })]));
    }
    if (!r.steps.length) resList.append(el('div', 'au-empty', { text: t('au.none') }));
    r.steps.slice(0, 500).forEach((st, i) => {
      resList.append(el('div', 'au-row', { onclick: () => gotoLine(st.line) }, [el('span', 'ln', { text: 'L' + st.line }), el('span', 'no', { text: String(i + 1) }), el('span', 'tx', { text: describe(st, ctx.liftMM) })]));
    });
    startBtn.classList.toggle('warn', !r.steps.length);
  }

  // ---- 预设 ----
  function renderPresets() {
    presetSel.textContent = '';
    presetSel.append(el('option', null, { value: '', text: t('au.presetNone') }));
    const list = store.presets.slice().sort((a, b) => a.name.localeCompare(b.name));
    for (const p of list) presetSel.append(el('option', null, { value: p.name, text: `${p.name} · ${LANG_ORDER.find((o) => o.value === p.lang).label}` }));
    presetSel.value = store.presets.some((p) => p.name === prog().preset) ? prog().preset : '';
    delBtn.disabled = !presetSel.value;
    syncSaveBtn();
  }
  function syncSaveBtn() {
    const name = nameIn.value.trim();
    const exists = !!name && store.presets.some((p) => p.name === name);
    saveBtn.textContent = t(exists ? 'au.overwrite' : 'au.save');
    saveBtn.classList.toggle('over', exists);
  }
  function loadPreset(name) {
    const p = store.presets.find((x) => x.name === name);
    const pr = prog();
    pr.preset = p ? p.name : '';
    if (p) { pr.lang = p.lang; code.value = p.code; nameIn.value = p.name; }
    delBtn.disabled = !p;
    onCode();
    syncSaveBtn();
  }
  function savePreset() {
    const name = nameIn.value.trim().slice(0, 40);
    if (!name) { ctx.toast(t('au.needName'), true); nameIn.focus(); return; }
    const pr = prog();
    const i = store.presets.findIndex((p) => p.name === name);
    const rec = { name, lang: pr.lang, code: code.value, savedAt: Date.now() };
    if (i >= 0) store.presets[i] = rec;
    else {
      if (store.presets.length >= MAX_PRESETS) { ctx.toast(t('au.full', { n: MAX_PRESETS }), true); return; }
      store.presets.push(rec);
    }
    pr.preset = name;
    commit();
    renderPresets();
    ctx.toast(t(i >= 0 ? 'au.overwritten' : 'au.saved', { name }));
  }
  function deletePreset() {
    const name = presetSel.value;
    if (!name || !confirm(t('au.confirmDel', { name }))) return;
    store.presets = store.presets.filter((p) => p.name !== name);
    for (const p of store.progs) if (p.preset === name) p.preset = '';
    saveStore(store);
    renderPresets();
    ctx.toast(t('au.deleted', { name }));
  }

  function refresh() {
    const multi = players === 2;
    ptabs.classList.toggle('hidden', !multi);
    pbtn.forEach((b, i) => {
      b.textContent = t('au.player', { n: i + 1, team: t('au.' + alliances[i]) });
      b.dataset.value = alliances[i];
      b.classList.toggle('active', i === cur);
    });
    ptabs.classList.toggle('alliance', true);
    const p = prog();
    // 按当前这个玩家的联盟和起点生成（红方 Toggle 要多翻一下；右侧起点镜像转向）
    code.value = buildPlan(p, { alliance: alliances[cur] || alliances[0], side });
    nameIn.value = p.preset || '';
    renderPlans();
    renderPresets();
    trailIn.checked = store.trail;
    startBtn.textContent = t(multi ? 'au.startVs' : 'au.start');
    runTranslate();
  }

  function start() {
    commit();
    const programs = [];
    for (let i = 0; i < players; i++) {
      const p = store.progs[i];
      const r = translate(p.code, p.lang);
      if (!r.steps.length && !confirm(t('au.emptyWarn', { n: i + 1 }))) { if (players === 2) switchPlayer(i); return; }
      const sc = checkProgramStart(r.start, alliances[i] || alliances[0], side);
      programs.push({ lang: p.lang, code: p.code, steps: r.steps, start: sc && sc.ok ? sc.pose : null });
    }
    const cb = onStart;
    m.close();
    if (cb) cb({ programs, trail: store.trail });
  }

  onLangChange(() => { if (m.isOpen) refresh(); nameIn.placeholder = t('au.namePh'); code.placeholder = t('au.codePh'); });
  m.onClose = () => { commit(); };

  return {
    modal: m,
    open(o = {}) {
      store = loadStore();
      players = o.players === 2 ? 2 : 1;
      alliances = o.alliances || ['red', 'blue'];
      side = o.side === 'right' ? 'right' : 'left';
      onStart = o.onStart || null;
      cur = 0;
      refresh();
      m.open();
      setTimeout(() => code.focus(), 60);
    },
    close() { m.close(); },
    get trail() { return loadStore().trail; },
    /** 机器人预设槽里存的「自动程序」= P1 现在的程序（JSON 字符串） */
    serialize() { const p = loadStore().progs[0]; return JSON.stringify({ lang: p.lang, code: p.code }); },
    deserialize(str) {
      if (!str) return;
      let v = null;
      try { v = JSON.parse(str); } catch (e) { v = { lang: 'cpp', code: str }; }   // 旧版存的是纯代码
      if (!v || typeof v.code !== 'string') return;
      const s = loadStore();
      s.progs[0] = { lang: ['java', 'cpp', 'python'].includes(v.lang) ? v.lang : 'cpp', code: v.code, preset: '' };
      saveStore(s);
    },
  };
}

// ================= 轨迹小地图 =================
const TRAIL_MAX = 6000;
const hex = (n) => '#' + n.toString(16).padStart(6, '0');

/**
 * 俯视小地图（canvas）：场地、Goal、Loader、Toggle（当前颜色）、Pin / Cup（位置、朝上颜色、立着 / 躺着 / 架高）、车（位姿 + 轨迹）。
 * 朝向和 P1 的「红 / 蓝方视角」一致：自己的联盟站在下面。
 * cfg：{ field, colors, robot: { width, length } }
 */
function createMinimap(uiRoot, cfg) {
  const F = cfg.field, C = cfg.colors;
  const canvas = el('canvas', 'mm-canvas');
  const status = el('div', 'mm-status');
  const hideBtn = el('button', 'mm-hide', { title: t('mm.hide'), onclick: () => { hiddenByUser = true; sync(); } }, ['✕']);
  const root = el('div', 'minimap panel hidden', null, [
    el('div', 'mm-head', null, [el('b', null, null, [tx('mm.title')]), status, hideBtn]), canvas,
    el('div', 'mm-legend', null, [tx('mm.legend')]),
  ]);
  uiRoot.appendChild(root);
  const g = canvas.getContext('2d');
  const HALF = 1828.8;                            // 场地半宽（mm）
  let on = false, hiddenByUser = false, view = 'red';
  const trails = [];                              // 每辆车：{ pts: Float32Array(x, y, auton?), n, alliance }
  const lines = [];                               // 每辆车当前执行的行 { line, done } | null
  let bg = null, bgKey = '';
  let size = 0, dpr = 1;

  function sync() { root.classList.toggle('hidden', !on || hiddenByUser); }

  // GPS（mm）→ 画布像素：自己的联盟站在下面（红方站在 x 负那面墙：+x 朝上、-y 朝右）
  function toPx(x, y, out) {
    const s = size / (2 * HALF) * 0.94, c = size / 2;
    let u, v;
    if (view === 'blue') { u = y; v = x; } else { u = -y; v = -x; }
    out[0] = c + u * s; out[1] = c + v * s;
    return out;
  }
  const P = [0, 0], Q = [0, 0];
  /** 场地方向角（GPS heading，°）→ 画布上的旋转角（rad，0 = 朝上、顺时针） */
  const screenAngle = (h) => (h + (view === 'blue' ? 90 : -90)) * Math.PI / 180 + 0;

  function drawBackground() {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const b = c.getContext('2d');
    b.fillStyle = '#23262c';
    b.fillRect(0, 0, size, size);
    // 场地地垫 + 6×6 块
    toPx(-HALF, -HALF, P); toPx(HALF, HALF, Q);
    const x0 = Math.min(P[0], Q[0]), y0 = Math.min(P[1], Q[1]), w = Math.abs(Q[0] - P[0]);
    b.fillStyle = '#3a3f47';
    b.fillRect(x0, y0, w, w);
    b.strokeStyle = 'rgba(255,255,255,0.07)';
    b.lineWidth = 1;
    for (let k = 1; k < 6; k++) {
      const p = x0 + w * k / 6;
      b.beginPath(); b.moveTo(p, y0); b.lineTo(p, y0 + w); b.stroke();
      b.beginPath(); b.moveTo(x0, p); b.lineTo(x0 + w, p); b.stroke();
    }
    // 围栏
    b.strokeStyle = '#9aa3ad'; b.lineWidth = 2;
    b.strokeRect(x0, y0, w, w);
    // Midfield（菱形）
    const R = (F.midfield && F.midfield.radius) || 600;
    b.strokeStyle = 'rgba(255,255,255,0.28)'; b.lineWidth = 1;
    b.beginPath();
    [[R, 0], [0, R], [-R, 0], [0, -R]].forEach(([x, y], i) => { toPx(x, y, P); i ? b.lineTo(P[0], P[1]) : b.moveTo(P[0], P[1]); });
    b.closePath(); b.stroke();
    // 自动线（红蓝两半的分界，x + y = 0 那条对角线的平移由 autonLine 给出）
    const L = F.autonLine;
    if (L) {
      b.setLineDash([4, 4]); b.strokeStyle = 'rgba(245,197,24,0.35)';
      const pts = [];
      for (const x of [-HALF, HALF]) { const y = -(L.a * x + L.c) / L.b; if (Math.abs(y) <= HALF + 1) pts.push([x, y]); }
      for (const y of [-HALF, HALF]) { const x = -(L.b * y + L.c) / L.a; if (Math.abs(x) <= HALF + 1) pts.push([x, y]); }
      if (pts.length >= 2) { toPx(pts[0][0], pts[0][1], P); toPx(pts[1][0], pts[1][1], Q); b.beginPath(); b.moveTo(P[0], P[1]); b.lineTo(Q[0], Q[1]); b.stroke(); }
      b.setLineDash([]);
    }
    // Loader
    for (const l of F.loaders) {
      toPx(l.pos[0], l.pos[1], P);
      const lw = F.loader.width * size / (2 * HALF) * 0.94, ld = F.loader.depth * size / (2 * HALF) * 0.94;
      const alongX = Math.abs(l.pos[0]) < Math.abs(l.pos[1]);       // 贴上下墙的 Loader 沿 x 方向
      const ww = alongX ? ld : lw, hh = alongX ? lw : ld;             // GPS x 在画布上是竖的：沿 x 的 Loader 竖着长
      b.fillStyle = l.alliance === 'red' ? 'rgba(227,24,55,0.55)' : 'rgba(47,138,230,0.55)';
      b.fillRect(P[0] - ww / 2, P[1] - hh / 2, ww, hh);
    }
    // Goal：八边形（联盟 Goal 用队色描边，中间的高 Goal 大一点）
    for (const go of F.goals) {
      toPx(go.pos[0], go.pos[1], P);
      const r = (go.type === 'tall' ? 95 : 75) * size / (2 * HALF) * 0.94 + 1.5;
      b.beginPath();
      for (let k = 0; k < 8; k++) { const a = (k + 0.5) * Math.PI / 4; const px = P[0] + r * Math.cos(a), py = P[1] + r * Math.sin(a); k ? b.lineTo(px, py) : b.moveTo(px, py); }
      b.closePath();
      b.fillStyle = 'rgba(0,0,0,0.35)'; b.fill();
      b.lineWidth = 1.5;
      b.strokeStyle = go.alliance === 'red' ? '#ff5a70' : go.alliance === 'blue' ? '#5aa9ff' : '#cfd6de';
      b.stroke();
    }
    return c;
  }

  function resize() {
    const css = Math.round(canvas.clientWidth || 220);
    const d = Math.min(2, window.devicePixelRatio || 1);
    if (css * d !== size || d !== dpr) {
      size = Math.max(80, Math.round(css * d)); dpr = d;
      canvas.width = canvas.height = size;
      bgKey = '';
    }
  }

  function pinColor(ch) { return hex(ch === 'R' ? C.red : ch === 'B' ? C.blue : C.yellow); }

  /**
   * 画一帧。state：{ robots: [{ x, y, h, alliance }], elements: [{ kind, colors, cupUp, x, y, z, ux, uy, uz }]（z = 离地高度 m，u = 本体 +Y 轴）,
   *               toggles: { N: 'red' | … }, auton: bool（现在是不是自动阶段）}
   */
  function draw(state) {
    if (!on || hiddenByUser) return;
    resize();
    const key = view + size;
    if (key !== bgKey) { bg = drawBackground(); bgKey = key; }
    g.drawImage(bg, 0, 0);
    const k = size / (2 * HALF) * 0.94;
    // Toggle（墙上，当前颜色）
    for (const tg of F.toggles) {
      const col = state.toggles && state.toggles[tg.id];
      toPx(tg.pos[0] * 0.985, tg.pos[1] * 0.985, P);
      const alongX = Math.abs(tg.pos[1]) > Math.abs(tg.pos[0]);        // 上下墙上的 Toggle 沿 x
      const len = F.toggle.length * k, th = Math.max(3, 46 * k);
      const vertical = alongX;                                         // x 在画布上是竖的
      g.fillStyle = col === 'red' ? '#ff4d64' : col === 'blue' ? '#3d95f0' : col === 'yellow' ? '#f5c518' : '#8a929c';
      g.fillRect(P[0] - (vertical ? th : len) / 2, P[1] - (vertical ? len : th) / 2, vertical ? th : len, vertical ? len : th);
    }
    // 元素：Cup 在下、Pin 在上
    const els = state.elements || [];
    for (let pass = 0; pass < 2; pass++) {
      for (const e of els) {
        if ((pass === 0) !== (e.kind === 'cup')) continue;
        toPx(e.x, e.y, P);
        const lying = e.uz < 0.6 && e.uz > -0.6;                     // 轴线偏离竖直超过约 53°
        const raised = e.z > 0.12;                                     // 在 Goal 上 / 叠着 / 被举着
        if (e.kind === 'cup') {
          const r = Math.max(2.4, 40 * k);
          g.lineWidth = Math.max(1.2, 9 * k);
          g.strokeStyle = e.cupUp === 'clear' ? 'rgba(223,232,238,0.85)' : '#9aa1a9';
          g.beginPath();
          if (lying) {
            toPx(e.x + e.ux * 60, e.y + e.uy * 60, Q);
            const a = Math.atan2(Q[1] - P[1], Q[0] - P[0]);
            g.ellipse(P[0], P[1], r, r * 0.55, a, 0, Math.PI * 2);
          } else g.arc(P[0], P[1], r, 0, Math.PI * 2);
          g.stroke();
        } else {
          const r = Math.max(2, 21 * k);
          const up = e.uz >= 0 ? e.colors[0] : e.colors[1], down = e.uz >= 0 ? e.colors[1] : e.colors[0];
          if (lying) {
            // 躺着：沿轴线画两段，+Y 那头是 colors[0]
            const half = Math.max(4, 60 * k);
            toPx(e.x + e.ux * 60, e.y + e.uy * 60, Q);
            const dx = Q[0] - P[0], dy = Q[1] - P[1], l = Math.hypot(dx, dy) || 1;
            const ex = dx / l * half, ey = dy / l * half;
            g.lineCap = 'round'; g.lineWidth = Math.max(3, 36 * k);
            g.strokeStyle = pinColor(e.colors[0]); g.beginPath(); g.moveTo(P[0], P[1]); g.lineTo(P[0] + ex, P[1] + ey); g.stroke();
            g.strokeStyle = pinColor(e.colors[1]); g.beginPath(); g.moveTo(P[0], P[1]); g.lineTo(P[0] - ex, P[1] - ey); g.stroke();
            g.lineCap = 'butt';
          } else {
            g.fillStyle = pinColor(up);
            g.beginPath(); g.arc(P[0], P[1], r, 0, Math.PI * 2); g.fill();
            g.lineWidth = Math.max(1, 6 * k); g.strokeStyle = pinColor(down); g.stroke();
          }
          if (raised) { g.lineWidth = 1; g.strokeStyle = '#ffffff'; g.beginPath(); g.arc(P[0], P[1], r + 2, 0, Math.PI * 2); g.stroke(); }
        }
      }
    }
    // 轨迹：自动阶段粗线、手动阶段细线
    for (let i = 0; i < trails.length; i++) {
      const tr = trails[i];
      if (!tr || tr.n < 2) continue;
      const col = tr.alliance === 'blue' ? '#6fb4ff' : '#ff6b80';
      g.strokeStyle = col;
      g.lineJoin = 'round';
      let seg = -1;
      for (let j = 0; j < tr.n; j++) {
        const a = tr.pts[j * 3 + 2];
        toPx(tr.pts[j * 3], tr.pts[j * 3 + 1], P);
        if (a !== seg) {
          if (seg !== -1) { g.lineTo(P[0], P[1]); g.stroke(); }
          seg = a;
          g.lineWidth = a ? 2.6 * dpr : 1.2 * dpr;
          g.globalAlpha = a ? 0.95 : 0.6;
          g.beginPath(); g.moveTo(P[0], P[1]);
        } else g.lineTo(P[0], P[1]);
      }
      g.stroke();
      g.globalAlpha = 1;
      // 起点
      toPx(tr.pts[0], tr.pts[1], P);
      g.fillStyle = col; g.beginPath(); g.arc(P[0], P[1], 2.5 * dpr, 0, Math.PI * 2); g.fill();
    }
    // 车
    const rw = cfg.robot.width * k, rl = cfg.robot.length * k;
    for (const r of state.robots || []) {
      toPx(r.x, r.y, P);
      g.save();
      g.translate(P[0], P[1]);
      g.rotate(screenAngle(r.h));
      g.fillStyle = r.alliance === 'blue' ? 'rgba(0,95,174,0.72)' : 'rgba(227,24,55,0.72)';   // 半透明：车底下的轨迹也看得见
      g.strokeStyle = '#ffffff'; g.lineWidth = 1;
      g.fillRect(-rw / 2, -rl / 2, rw, rl);
      g.strokeRect(-rw / 2, -rl / 2, rw, rl);
      g.fillStyle = '#ffffff';                                         // 车头
      g.beginPath(); g.moveTo(0, -rl / 2 - 3 * dpr); g.lineTo(-rw * 0.3, -rl / 2 + rl * 0.22); g.lineTo(rw * 0.3, -rl / 2 + rl * 0.22); g.closePath(); g.fill();
      g.restore();
    }
  }

  function renderStatus() {
    const parts = [];
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (l === undefined) continue;
      parts.push(l === null ? t('mm.idle', { n: i + 1 }) : l.done ? t('mm.done', { n: i + 1 }) : t('mm.line', { n: i + 1, line: l.line }));
    }
    status.textContent = parts.join(' · ');
  }

  return {
    root,
    /** 这一局要不要小地图（自动测试 + 开关打开）；view：自己的联盟（决定朝向）；players：几辆车 */
    setup(show, alliance, players) {
      on = !!show; hiddenByUser = false; view = alliance === 'blue' ? 'blue' : 'red';
      trails.length = 0; lines.length = 0;
      for (let i = 0; i < players; i++) lines[i] = null;
      bgKey = '';
      renderStatus();
      sync();
    },
    get visible() { return on && !hiddenByUser; },
    /** 清掉轨迹（比赛开始 / 重新开始） */
    reset() { trails.length = 0; },
    /** 记一个轨迹点（GPS mm）；和上一个点离得太近就不记 */
    sample(i, x, y, alliance, auton) {
      let tr = trails[i];
      if (!tr) tr = trails[i] = { pts: new Float32Array(TRAIL_MAX * 3), n: 0, alliance };
      tr.alliance = alliance;
      const a = auton ? 1 : 0;
      if (tr.n > 0) {
        const o = (tr.n - 1) * 3;
        if (Math.hypot(x - tr.pts[o], y - tr.pts[o + 1]) < 8 && tr.pts[o + 2] === a) return;
      }
      if (tr.n >= TRAIL_MAX) { tr.pts.copyWithin(0, 3); tr.n--; }
      const o = tr.n * 3;
      tr.pts[o] = x; tr.pts[o + 1] = y; tr.pts[o + 2] = a;
      tr.n++;
    },
    setLine(i, line, done) { lines[i] = { line, done }; renderStatus(); },
    draw,
    refreshText() { renderStatus(); hideBtn.title = t('mm.hide'); },
  };
}

return { createAutonEditor, createMinimap, describe, loadStore };
});
