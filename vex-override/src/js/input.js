// 键盘 + Gamepad API 统一输入（SPEC 第 9 节）
// ---------------------------------------------------------------
// 单人模式：一个 Input，三端（键盘 / 手柄 / 手机）最终都写进同一个 state。
// 双人模式：两个 Input，每个只读自己那一个设备 —— 键盘 + 手柄、两个手柄、**两个人共用一个键盘**都行。
//   只有一个人用键盘时他用标准键位 controls.keyboard（WASD + I/K + J/L，和单人一样）；
//   两个人共用一个键盘时一人一半：P1 读 controls.keyboard1（WASD / Q / E / 空格），
//   P2 读 controls.keyboard2（IJKL / ↑↓ / ←→）。由 opts.keymap / setKeymap() 决定读哪一套。
// state 里：
//   left / right：左右轮组指令 -1..1（tank，与实车一致；键盘 arcade 模式、手机的前后 + 转向摇杆在这里换算成左右输出）
//   lift：+1 上升 / -1 下降 / 0（松开或同时按 → 0，6.3）
//   各种“按一下”的动作用计数器表示（Worker 比较增量），渲染循环里不新建对象。
// 键位来自 js/config/controls.config.js，用户改过的键位存在 localStorage（settings.js 负责界面）。

// 依赖：js/config/controls.config.js
VEX.define("js/input.js", ["js/config/controls.config.js"], function () {
'use strict';
const { CONTROLS, FEEL_LEVELS } = VEX.req("js/config/controls.config.js");

/**
 * 键盘模拟推杆的斜坡：把当前值 cur 往目标 tgt 推一步（纯函数，单元测试见 tests/feel.test.js）。
 *   离 0 越来越远（推出去）按 rise 秒走完满量程；回 0 按 fall 秒；反向（W 直接换 S）先按 fall 回到 0，下一帧再按 rise 推出去。
 *   rise / fall ≤ 0 就直接到目标（关掉斜坡）。
 */
function rampValue(cur, tgt, dt, rise, fall) {
  if (cur === tgt) return cur;
  const reversing = cur !== 0 && tgt !== 0 && Math.sign(cur) !== Math.sign(tgt);
  const goal = reversing ? 0 : tgt;
  const away = !reversing && Math.abs(goal) > Math.abs(cur);
  const time = away ? rise : fall;
  if (!(time > 0)) return goal;
  const step = dt / time;
  if (Math.abs(goal - cur) <= step) return goal;
  return cur + Math.sign(goal - cur) * step;
}

/** 三套键盘键位：标准（单人 / 只有一个人用键盘）、共用键盘时的 P1 半边、P2 半边 */
const KEYMAPS = ['keyboard', 'keyboard1', 'keyboard2'];

/** 手柄上「按一下」的动作（poll 里按这个列表做边沿检测） */
/** V5 遥控器按键名 → W3C 标准手柄按钮编号（实车手感：喂给 usercontrol 的 Controller1.ButtonXX.pressing()） */
const V5_BUTTONS = { A: 0, B: 1, X: 2, Y: 3, L1: 4, R1: 5, L2: 6, R2: 7, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
/** 键盘上能对应到手柄按键的动作（键盘按着这个动作 = 手柄上绑的那个键按着） */
const PAD_BUTTON_ACTIONS = ['liftUp', 'liftDown', 'clawToggle', 'clawOpen', 'clawClose', 'armCW', 'armCCW', 'load1', 'load2', 'load3', 'load4', 'upright', 'uprightEls'];
const PAD_EDGE_ACTIONS = ['clawToggle', 'clawOpen', 'clawClose', 'clawSoft', 'load1', 'load2', 'load3', 'load4', 'upright', 'uprightEls', 'view', 'pause'];

/**
 * VEX V5 手柄（USB 直连，Chrome 的 Gamepad API 认得它，但 mapping 是空字符串 = 非标准布局）。
 * 实测：16 个按钮按 HID 描述符顺序排，物理 A 落在 1、B 落在 0、X 落在 3、Y 落在 2；
 * 肩键（L1=4、R1=5、L2=6、R2=7）、十字键（12–15）、两个摇杆的轴都和标准映射一致。
 * 所以只把前四个按钮翻回来，包一层「标准序号」的视图 —— 键位配置、菜单、屏幕遥控器都不用为它单独写。
 */
const VEX_SWAP = [1, 0, 3, 2];
function standardPad(p) {
  if (!p || !/VEX/i.test(p.id || '')) return p;
  let v = p._stdView;
  if (!v) {
    v = p._stdView = {
      index: p.index, id: p.id, connected: p.connected, mapping: 'standard',
      axes: p.axes,
      buttons: p.buttons.map((b) => ({ pressed: !!b.pressed, touched: !!b.touched, value: b.value })),
    };
  }
  v.index = p.index; v.id = p.id; v.connected = p.connected; v.axes = p.axes;
  for (let i = 0; i < v.buttons.length; i++) {
    const src = p.buttons[i < 4 ? VEX_SWAP[i] : i];
    const dst = v.buttons[i];
    if (!src) { dst.pressed = false; dst.touched = false; dst.value = 0; continue; }
    dst.pressed = !!src.pressed; dst.touched = !!src.touched; dst.value = src.value;
  }
  return v;
}

// v7：键盘从一套变成三套 —— keyboard（标准，单人和「只有一个人用键盘」时用，仍是 WASD + I/K + J/L）、
// keyboard1 / keyboard2（只在两个人共用一个键盘时用，一人一半）。
// 旧存档（v6 及更早）里只有一套键盘绑定，对不上新结构，所以升级时键盘、手柄绑定都整份用新默认，
// 只沿用操控方式、死区、触控、灵敏度这些设置。
// v8：转臂改成「一个键两个一起正转 / 一个键一起反转」（armCW / armCCW），手柄换成队伍新键位（A 爪子开合、R1 / L1 转臂）。
// v7 的键盘绑定照搬（armL → armCCW、armR → armCW），手柄绑定整份用新默认。
const STORAGE_KEY = 'vexsim.controls.v8';
const V7_KEY = 'vexsim.controls.v7';
const OLD_KEYS = ['vexsim.controls.v6', 'vexsim.controls.v5', 'vexsim.controls.v4', 'vexsim.controls.v3'];

/** 读取用户键位（与默认值合并）。 */
function loadControls() {
  const c = structuredClone(CONTROLS);
  try {
    let raw = localStorage.getItem(STORAGE_KEY);
    let old = false, v7 = false;
    if (!raw) { raw = localStorage.getItem(V7_KEY); v7 = !!raw; }
    if (!raw) for (const k of OLD_KEYS) { raw = localStorage.getItem(k); if (raw) { old = true; break; } }
    if (raw) {
      const u = JSON.parse(raw);
      // 键盘绑定：旧存档里 I/K/J/L 还在 P1 身上（现在是 P2 键位），整份用新默认
      if (!old) for (const k of KEYMAPS) if (u[k]) {
        const m = Object.assign({}, u[k]);
        if (m.armL) { if (!m.armCCW) m.armCCW = m.armL; delete m.armL; }
        if (m.armR) { if (!m.armCW) m.armCW = m.armR; delete m.armR; }
        Object.assign(c[k], m);
      }
      // 手柄绑定：旧存档里十字键还绑在升降上（现在是装填状态）、v7 还是 R1 张开 / L1 夹住，整份用新默认
      if (u.gamepad && !old && !v7) {
        for (const k of Object.keys(u.gamepad)) if (Array.isArray(u.gamepad[k])) c.gamepad[k] = u.gamepad[k];
        // 改成实车的 R1 张开 / L1 夹住之前存的档：肩键还绑在「开合切换」上，换成新默认，免得一个键同时切换又张开
        if (!u.gamepad.clawOpen && !u.gamepad.clawClose) c.gamepad.clawToggle = CONTROLS.gamepad.clawToggle.slice();
      }
      if (typeof u.deadzone === 'number') c.deadzone = u.deadzone;
      if (u.device === 'touch' || u.device === 'keyboard' || u.device === 'gamepad') c.device = u.device;
      if (u.touch) Object.assign(c.touch, u.touch);
      if (u.sensitivity) Object.assign(c.sensitivity, u.sensitivity);
      // 转向默认 45% → 35%（实车代码手感下键盘转向太快，队伍反馈 2026-10-21）：还停在旧默认值上的一起改
      if (!u.feel || u.feel.rev !== 3) { if (Math.abs(c.sensitivity.turn - 0.45) < 1e-6) c.sensitivity.turn = CONTROLS.sensitivity.turn; }
      if (u.driveFrom === 'sim' || u.driveFrom === 'code') c.driveFrom = u.driveFrom;
      if (u.driveMotor === 'green' || u.driveMotor === 'blue') c.driveMotor = u.driveMotor;
      if (u.turnCurve === 'linear' || u.turnCurve === 'quadratic') c.turnCurve = u.turnCurve;
      if (u.driveStopping === 'brake' || u.driveStopping === 'coast' || u.driveStopping === 'hold') c.driveStopping = u.driveStopping;
      if (u.feel) {
        Object.assign(c.feel, u.feel);
        // v2：默认从「普通」换成「实车」—— 旧存档里还停在「普通」默认值上的（没自己调过）一起换过去
        if (!(u.feel.rev >= 2)) {
          const N = FEEL_LEVELS.normal;
          if (['inputDelay', 'driveInertia', 'kbRise', 'kbFall'].every((k) => Math.abs((+c.feel[k] || 0) - N[k]) < 1e-6)) Object.assign(c.feel, FEEL_LEVELS.real, { difficulty: 'real' });
        }
        c.feel.rev = CONTROLS.feel.rev;
      }
      if (u.overlay) Object.assign(c.overlay, u.overlay);
    }
  } catch (e) { /* localStorage 不可用时用默认值 */ }
  return c;
}

/** 转向曲线（controls.turnCurve）：'quadratic' → x·|x|（-1..1 → -1..1，保留正负号）；其他原样 */
function turnCurveValue(x, kind) {
  return kind === 'quadratic' ? x * Math.abs(x) : x;
}

function saveControls(c) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      keyboard: c.keyboard, keyboard1: c.keyboard1, keyboard2: c.keyboard2, gamepad: c.gamepad, deadzone: c.deadzone, device: c.device, touch: c.touch, sensitivity: c.sensitivity, feel: c.feel, overlay: c.overlay,
      driveFrom: c.driveFrom, driveMotor: c.driveMotor, turnCurve: c.turnCurve, driveStopping: c.driveStopping,
    }));
  } catch (e) { /* 忽略 */ }
}

function resetControls() {
  try { localStorage.removeItem(STORAGE_KEY); for (const k of OLD_KEYS) localStorage.removeItem(k); } catch (e) { /* 忽略 */ }
  return structuredClone(CONTROLS);
}

class Input {
  /**
   * opts：{ keyboard = true, gamepad = true, padIndex = -1, keymap = 'keyboard' } —— 这个 Input 读哪些设备。
   * padIndex ≥ 0 时只读这一个手柄（双人模式两个手柄各归一个玩家）；-1 = 第一个连着的手柄。
   * keymap：读哪一套键盘键位，见 KEYMAPS（默认 'keyboard' 标准键位）。
   */
  constructor(controls, opts = {}) {
    this.controls = controls;
    this.keymapName = KEYMAPS.indexOf(opts.keymap) >= 0 ? opts.keymap : 'keyboard';
    this.useKeyboard = opts.keyboard !== false;
    this.useGamepad = opts.gamepad !== false;
    this.padIndex = opts.padIndex == null ? -1 : opts.padIndex;   // 绑定的手柄（-1 = 任意）
    // 联机客机：键盘推杆不走斜坡（本地输入要马上发出去，0.12s 的「推杆推出去」会额外增加延迟）
    this.snapKeyboard = !!opts.snapKeyboard;
    this.state = {
      left: 0, right: 0, lift: 0,
      driveMode: -1,         // 底盘马达的控制方式（−1 = 默认；照代码时见 js/driverCode.js → sideMode）
      clawToggleCount: 0,
      clawOpenCount: 0,      // 钩爪张开（实车 R1）
      clawCloseCount: 0,     // 钩爪夹住（实车 L1）
      clawSoftCount: 0,      // 慢慢吸取（B）：滚轮慢转、抓得更牢
      loadMode: 0,           // 装填状态 0–3（LOAD_MODES 下标）
      loadModeSeq: 0,        // 按过几次（Worker 按它判断「刚切换」）
      uprightCount: 0,       // 一键扶正（车身）
      uprightElsCount: 0,    // 扶正元素（附近的 Pin / Cup）
      continueCount: 0,
    };
    this.locked = false;               // 自动阶段 / 失能时锁定手动输入（阶段 6）
    this.uiOnly = false;               // 菜单 / 模态框里：手柄交给界面导航（padUI.js），不再开车
    this.keys = new Set();             // 当前按下的键（code）
    this.touch = { fwd: 0, turn: 0, liftUp: false, liftDown: false }; // touchControls.js 写入：前后、转向（-1..1）
    this.gamepadIndex = -1;
    this._gpPrev = new Uint8Array(32); // 手柄按钮上一帧状态（边沿检测）
    this.onAction = null;              // (action) => void：视角、暂停等主线程动作
    this.onChange = null;              // (state) => void：每一帧 / 每次按键后状态更新（联机客机用来立刻发输入）
    this.captureNext = null;           // 键位重绑定：下一次按键交给这个回调
    this._keyToActions = new Map();
    this.rebuildKeyMap();

    window.addEventListener('keydown', (e) => this._onKey(e, true));
    window.addEventListener('keyup', (e) => this._onKey(e, false));
    window.addEventListener('blur', () => { this.keys.clear(); this._recompute(); });
    window.addEventListener('gamepadconnected', (e) => { this.gamepadIndex = e.gamepad.index; });
    window.addEventListener('gamepaddisconnected', (e) => { if (this.gamepadIndex === e.gamepad.index) this.gamepadIndex = -1; });
  }

  /** 这个 Input 用的那一套键盘键位 */
  keymap() { return this.controls[this.keymapName] || this.controls.keyboard; }

  /** 换一套键盘键位（双人对战分配设备时调用） */
  setKeymap(name) {
    const n = KEYMAPS.indexOf(name) >= 0 ? name : 'keyboard';
    if (n === this.keymapName) return;
    this.keymapName = n;
    this.keys.clear();
    this.rebuildKeyMap();
    this._recompute();
  }

  rebuildKeyMap() {
    this._keyToActions.clear();
    const kb = this.keymap();
    for (const action of Object.keys(kb)) {
      for (const code of kb[action]) {
        if (!this._keyToActions.has(code)) this._keyToActions.set(code, []);
        this._keyToActions.get(code).push(action);
      }
    }
  }

  _isTyping(e) {
    const t = e.target;
    return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
  }

  _onKey(e, down) {
    if (!this.useKeyboard) return;
    if (this.captureNext && down) {
      e.preventDefault();
      const cb = this.captureNext; this.captureNext = null;
      cb(e.code);
      return;
    }
    if (this._isTyping(e)) return;
    const actions = this._keyToActions.get(e.code);
    if (!actions) return;
    e.preventDefault();
    if (down) {
      if (this.keys.has(e.code)) return;  // 按住时的自动重复
      this.keys.add(e.code);
      for (const a of actions) this._press(a);
    } else {
      this.keys.delete(e.code);
    }
    this._recompute();
  }

  _held(action) {
    const codes = this.keymap()[action];
    if (!codes) return false;
    for (let i = 0; i < codes.length; i++) if (this.keys.has(codes[i])) return true;
    return false;
  }

  // “按一下”的动作
  _press(action) {
    if (this._flashAt) this._flashAt[action] = performance.now();   // 屏幕遥控器：按一下的键闪亮一下
    if (this.locked && action !== 'pause') return;          // 锁定时（主菜单）只有 Esc 有用：关面板
    if (action === 'view' || action === 'pause') { if (this.onAction) this.onAction(action); return; }
    const s = this.state;
    if (action === 'clawToggle') s.clawToggleCount++;
    else if (action === 'clawOpen') s.clawOpenCount++;
    else if (action === 'clawClose') s.clawCloseCount++;
    else if (action === 'clawSoft') s.clawSoftCount++;
    else if (action === 'upright') s.uprightCount++;
    else if (action === 'uprightEls') s.uprightElsCount++;
    else if (action.startsWith('load')) {
      // 装填状态 1–4：记下选中的那一个（Worker 按 seq 变化应用；主线程顺便弹出图示）
      const m = +action.slice(4) - 1;
      if (m >= 0 && m < 4) {
        s.loadMode = m;
        s.loadModeSeq++;
        if (this.onLoadMode) this.onLoadMode(m);
      }
    }
  }

  /** 「按键继续」（8.2 第 4 步）等界面触发的计数 */
  pressContinue() { this.state.continueCount++; }

  // 键盘 + 触控 → 连续量；手柄在 poll() 里合并
  _recompute() {
    // 键盘只决定「推杆要去哪」（目标），推杆真正的位置在 poll() → _rampKeyboard() 里按斜坡走（模拟拇指推摇杆）。
    // 斜坡作用在「前后 / 转向」两个轴上（和摇杆一样）；键盘只有这一种驾驶方式（tank 已按队伍要求删掉）
    this._kbTA = (this._held('arcadeFwd') ? 1 : 0) - (this._held('arcadeBack') ? 1 : 0);
    this._kbTB = (this._held('arcadeRight') ? 1 : 0) - (this._held('arcadeLeft') ? 1 : 0);
    // 升降、爪子：实车上是数字按键，立即生效
    this._kbLiftUp = this._held('liftUp');
    this._kbLiftDown = this._held('liftDown');
    this._kbArm = (this._held('armCW') ? 1 : 0) - (this._held('armCCW') ? 1 : 0);
    // 斜坡关掉（rise = 0）时立刻到位，和以前一样
    const f = this.controls.feel;
    if (this.snapKeyboard || !f || !(f.kbRise > 0)) { this._kbA = this._kbTA; this._kbB = this._kbTB; }
    this._kbMix();
    this._merge();
  }

  /** 键盘推杆的当前位置（_kbA / _kbB）→ 左右轮组 _kbL / _kbR */
  _kbMix() {
    const a = this._kbA || 0, b = turnCurveValue(this._kbB || 0, this.controls.turnCurve);
    const l = a + b, r = a - b;
    const k = Math.max(1, Math.abs(l), Math.abs(r));
    this._kbL = l / k; this._kbR = r / k;
  }

  /** 每帧：键盘推杆按斜坡往目标走（见 rampValue）；联机客机直接到位 */
  _rampKeyboard() {
    if (this.snapKeyboard) return;
    const now = performance.now();
    const dt = this._kbLastT ? Math.min(0.05, (now - this._kbLastT) / 1000) : 0;
    this._kbLastT = now;
    const ta = this._kbTA || 0, tb = this._kbTB || 0;
    const a0 = this._kbA || 0, b0 = this._kbB || 0;
    if (a0 === ta && b0 === tb) return;
    const f = this.controls.feel || {};
    this._kbA = rampValue(a0, ta, dt, f.kbRise, f.kbFall);
    this._kbB = rampValue(b0, tb, dt, f.kbRise, f.kbFall);
    this._kbMix();
  }

  _merge() {
    const s = this.state;
    const t = this.touch;
    let l = this._kbL || 0, r = this._kbR || 0;
    // 手机：前后 + 转向 → 左右轮组（右转 = 左侧快、右侧慢）
    const tc = this.controls.turnCurve;
    const tt = turnCurveValue(t.turn || 0, tc);
    let tl = t.fwd + tt, tr = t.fwd - tt;
    let tm = Math.max(1, Math.abs(tl), Math.abs(tr));
    tl /= tm; tr /= tm;
    if (Math.abs(tl) > Math.abs(l)) l = tl;
    if (Math.abs(tr) > Math.abs(r)) r = tr;
    // 手柄摇杆：左摇杆前后、右摇杆转向 —— 和手机摇杆同一套换算（队伍要求，不再用 tank）
    const gt = turnCurveValue(this._gpTurn || 0, tc);
    let gl = (this._gpFwd || 0) + gt;
    let gr = (this._gpFwd || 0) - gt;
    tm = Math.max(1, Math.abs(gl), Math.abs(gr));
    gl /= tm; gr /= tm;
    if (Math.abs(gl) > Math.abs(l)) l = gl;
    if (Math.abs(gr) > Math.abs(r)) r = gr;
    const up = this._kbLiftUp || t.liftUp || this._gpUp;
    const down = this._kbLiftDown || t.liftDown || this._gpDown;
    // 转臂：两个一起转（队伍要求）—— 顺时针键 = 两个都正转，逆时针键 = 两个都反转
    const arm = Math.max(-1, Math.min(1, (this._kbArm || 0) + (this._gpArm || 0)));
    s.armL = arm; s.armR = arm;
    if (this.locked) { s.driveMode = -1; s.left = 0; s.right = 0; s.lift = 0; s.armL = 0; s.armR = 0; if (this.onChange) this.onChange(s); return; }
    const sen = this.controls.sensitivity || { drive: 1, turn: 1, lift: 1 };
    if (this.driver && this.controls.driveFrom !== 'sim') {
      // 实车手感：底盘照队伍 usercontrol 的代码算（js/driverCode.js），模拟器自己的灵敏度不再参与
      const o = this._runDriver();
      s.left = o.left; s.right = o.right;
      s.driveMode = o.mode;              // 马达怎么停（brake / coast / hold）、速度环还是电压，也照代码（js/driverCode.js → sideMode）
    } else {
      // 灵敏度：拆成前后 / 转向分别缩放，再合成左右轮组输出
      const fw = (l + r) / 2 * sen.drive, tn = (l - r) / 2 * sen.turn;
      const L = fw + tn, R = fw - tn;
      const m = Math.max(1, Math.abs(L), Math.abs(R));
      s.left = L / m; s.right = R / m;
      s.driveMode = -1;                  // 没有代码：按默认（转的时候速度环，松手 brake）
    }
    s.lift = (up && !down ? 1 : down && !up ? -1 : 0) * sen.lift;  // 同时按上升和下降 → 不动
    // 实车手感：代码里自己管升降（按 R2 / L2 让升降马达转）时，升降速度也照代码
    if (this.driver && this.controls.driveFrom !== 'sim' && this.driver.liftLearned) s.lift = this._drvOut.lift || 0;
    if (this.onChange) this.onChange(s);
  }

  /**
   * 屏幕遥控器（controllerOverlay.js）要显示的东西：两个摇杆的位置 + 按下的按键（W3C 标准按钮编号）。
   * 用手柄时直接是手柄的摇杆 / 按键；用键盘 / 手机时换算成「在真遥控器上等效要怎么推、按哪个键」——
   * 摇杆按当前手柄的摇杆设置（左摇杆前后、右摇杆转向），按键按当前手柄的键位（设置里改了手柄键位，这里跟着变）。
   * out：{ kind, axes: Float32Array(4), buttons: Uint8Array(17) }（预分配，每帧复用）
   */
  padView(out) {
    if (!this._flashAt) this._flashAt = {};
    const g = this.controls.gamepad, ax = out.axes, bt = out.buttons;
    ax.fill(0); bt.fill(0);
    const gp = this.useGamepad ? this.pad() : null;
    let usedPad = false;
    if (gp) {
      for (let i = 0; i < 4; i++) ax[i] = gp.axes[i] || 0;
      for (let i = 0; i < 17 && i < gp.buttons.length; i++) {
        const b = gp.buttons[i];
        if (b && (b.pressed || b.value > (g.buttonThreshold || 0.5))) bt[i] = 1;
      }
      usedPad = bt.some((v) => v) || ax.some((v) => Math.abs(v) > (this.controls.deadzone || 0.05));
    }
    // 键盘 / 手机的推杆位置：前后 → 左摇杆（g.leftAxis，往前推是负数）、转向 → 右摇杆（g.rightAxis）
    const t = this.touch;
    const fwd = (this.useKeyboard ? this._kbA || 0 : 0) || t.fwd || 0;
    const turn = (this.useKeyboard ? this._kbB || 0 : 0) || t.turn || 0;
    const kbAny = fwd !== 0 || turn !== 0 || (this.useKeyboard && this.keys.size > 0) || t.liftUp || t.liftDown;
    if (kbAny && !usedPad) {
      if (g.leftAxis != null) ax[g.leftAxis] = -fwd;
      if (g.rightAxis != null) ax[g.rightAxis] = turn;
    }
    const light = (action) => { const b = g[action]; if (b) for (const i of b) if (i < 17) bt[i] = 1; };
    if (this.useKeyboard) for (const a of ['liftUp', 'liftDown', 'armCW', 'armCCW']) if (this._held(a)) light(a);
    if (t.liftUp) light('liftUp');
    if (t.liftDown) light('liftDown');
    const now = performance.now();
    for (const a in this._flashAt) if (now - this._flashAt[a] < 200) light(a);   // 按一下的键（爪子、装填…）亮 0.2 秒
    out.kind = usedPad ? 'gamepad' : (kbAny || !gp) ? (t.fwd || t.turn || t.liftUp || t.liftDown ? 'touch' : 'keyboard') : 'gamepad';
    return out;
  }

  /** 当前连着的第一个手柄（页面打开前就连好的手柄，按一下键之后浏览器才会报出来） */
  static findGamepad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : null;
    if (pads) for (const p of pads) if (p && p.connected) return standardPad(p);
    return null;
  }

  /** 当前连着的全部手柄 */
  static gamepads() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : null;
    const out = [];
    if (pads) for (const p of pads) if (p && p.connected) out.push(standardPad(p));
    return out;
  }

  /** 这个 Input 现在读的手柄（绑定了就只认那一个） */
  pad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : null;
    if (!pads) return null;
    if (this.padIndex >= 0) { const p = pads[this.padIndex]; return p && p.connected ? standardPad(p) : null; }
    if (this.gamepadIndex < 0) { const p = Input.findGamepad(); if (p) this.gamepadIndex = p.index; }
    return this.gamepadIndex >= 0 ? standardPad(pads[this.gamepadIndex]) || null : null;
  }

  /** 每帧调用：轮询手柄（Gamepad API） */
  /** 实车手感：换一份 usercontrol（compileDriver / driverFor 的结果；null = 不用，回到模拟器灵敏度） */
  setDriver(d) {
    this.driver = d || null;
    this._drvAt = 0;
    this._drvOut = { left: 0, right: 0, lift: 0, mode: -1 };
    if (d) d.reset();
  }

  _clearPadRaw() {
    if (this._gpRaw) this._gpRaw.fill(0);
    if (this._gpBtn) this._gpBtn.fill(0);
  }

  /**
   * 当前遥控器状态 → V5 遥控器读数（Axis1..4 是 -100..100 的整数，和 Controller1.AxisN.position() 一样），
   * 按代码自己的循环周期（wait 多少毫秒）跑一遍 usercontrol 的循环体；两遍之间输出保持不变（实车也是这样）。
   * 键盘 / 手机没有四个轴：前后 → Axis3（左摇杆 Y）、转向 → Axis1（右摇杆 X）；代码是 tank（只读 Axis2 / Axis3）时
   * 换算成左右两个摇杆。手柄按 V5 遥控器的位置原样对应（左 Y = Axis3、左 X = Axis4、右 Y = Axis2、右 X = Axis1）。
   * 按键：手柄按 W3C 编号对应 V5 的 A / B / X / Y / L1 / R1 / L2 / R2 / 十字键；键盘按「这个键在手柄上绑的是哪个键」对应。
   */
  _runDriver() {
    const d = this.driver;
    const now = performance.now();
    if (this._drvAt && now - this._drvAt < d.periodMs - 0.5) return this._drvOut;
    this._drvAt = this._drvAt && now - this._drvAt < 200 ? this._drvAt + d.periodMs : now;
    const t = this.touch;
    // 键盘 / 手机按键没有「推一半」：按下去等于拇指把虚拟摇杆推到「灵敏度」那么远（默认前后 65%、转向 35%）。
    // 真人开车很少把转向推满 —— 队伍代码里转向推满 = 原地全速转（约 450°/s，按 1 秒转一圈多），键盘按满就是这样（队伍反馈太快）。
    // 手柄是真的模拟摇杆，按摇杆实际推了多少原样给代码。
    const sen = this.controls.sensitivity || { drive: 1, turn: 1 };
    const fwd = ((this.useKeyboard ? this._kbA || 0 : 0) || t.fwd || 0) * sen.drive;
    const tc = this.controls.turnCurve;
    const turn = turnCurveValue((this.useKeyboard ? this._kbB || 0 : 0) || t.turn || 0, tc) * sen.turn;
    const v = this._v5 || (this._v5 = { ax: [0, 0, 0, 0, 0], btn: new Set() });
    const gpr = this._gpRaw || [0, 0, 0, 0];
    const k = [0, gpr[2], -gpr[3], -gpr[1], gpr[0]];          // V5 Axis1..4 ← 手柄 右X / 右Y / 左Y / 左X
    if (!d.tank) k[1] = turnCurveValue(k[1], tc);               // arcade：转向是 Axis1（右摇杆 X），过转向曲线
    const kb = [0, 0, 0, 0, 0];
    if (d.tank) { kb[3] = Math.max(-1, Math.min(1, fwd + turn)); kb[2] = Math.max(-1, Math.min(1, fwd - turn)); }
    else { kb[3] = fwd; kb[1] = turn; }
    for (let i = 1; i <= 4; i++) {
      const x = Math.abs(kb[i]) > Math.abs(k[i]) ? kb[i] : k[i];
      // V5 遥控器：原始值 -127..127，position() = 原始值 × 100 / 127 取整
      const raw = Math.round(Math.max(-1, Math.min(1, x)) * 127);
      v.ax[i] = Math.trunc(raw * 100 / 127);
    }
    v.btn.clear();
    const B = this._gpBtn;
    const g = this.controls.gamepad;
    for (const [name, idx] of Object.entries(V5_BUTTONS)) {
      let on = !!(B && B[idx]);
      if (!on && this.useKeyboard) {
        for (const a of PAD_BUTTON_ACTIONS) {
          const list = g[a];
          if (list && (Array.isArray(list) ? list : [list]).indexOf(idx) >= 0 && this._held(a)) { on = true; break; }
        }
      }
      if (on) v.btn.add(name);
    }
    const o = d.tick(v);
    this._drvOut = { left: o.left, right: o.right, lift: o.lift, mode: o.mode };
    return this._drvOut;
  }

  poll() {
    this._rampKeyboard();
    if (!this.useGamepad) {
      if (this._gpFwd || this._gpTurn || this._gpUp || this._gpDown) { this._gpFwd = this._gpTurn = 0; this._gpUp = this._gpDown = false; this._gpArm = 0; }
      this._clearPadRaw();
      this._merge();
      return;
    }
    const gp = this.pad();
    if (!gp) { this._gpFwd = this._gpTurn = 0; this._gpUp = this._gpDown = false; this._gpArm = 0; this._clearPadRaw(); this._merge(); return; }
    const g = this.controls.gamepad;
    // 菜单 / 模态框打开时手柄归界面导航用（padUI.js）：这里只更新按钮的「上一帧状态」，不产生任何操作
    if (this.uiOnly) {
      this._gpFwd = this._gpTurn = 0; this._gpUp = this._gpDown = false; this._gpArm = 0;
      this._clearPadRaw();
      for (const k of PAD_EDGE_ACTIONS) this._edgeAny(gp, g[k], null);
      this._merge();
      return;
    }
    // 左摇杆 Y：向上为负 → 取反，得到「推前 = 前进」
    // 右摇杆 X：向右为正，不用取反（往右推 = 右转）
    this._gpFwd = -this._axis(gp, g.leftAxis);
    this._gpTurn = this._axis(gp, g.rightAxis);
    // 实车代码手感（driveFrom = 'code'）用：手柄四个轴按 V5 遥控器的位置原样记下（左 X / 左 Y / 右 X / 右 Y），按键记编号
    const ra = this._gpRaw || (this._gpRaw = [0, 0, 0, 0]);
    for (let i = 0; i < 4; i++) ra[i] = this._axis(gp, i);
    const rb = this._gpBtn || (this._gpBtn = new Uint8Array(17));
    for (let i = 0; i < 17; i++) rb[i] = this._btn(gp, i) ? 1 : 0;
    this._gpUp = this._btnAny(gp, g.liftUp);
    this._gpDown = this._btnAny(gp, g.liftDown);
    this._gpArm = (this._btnAny(gp, g.armCW || []) ? 1 : 0) - (this._btnAny(gp, g.armCCW || []) ? 1 : 0);
    // 边沿触发的按钮
    for (const k of PAD_EDGE_ACTIONS) this._edgeAny(gp, g[k], k);
    this._merge();
  }

  _axis(gp, i) {
    const dz = this.controls.deadzone;
    const v = gp.axes[i] || 0;
    if (Math.abs(v) < dz) return 0;
    return Math.sign(v) * (Math.abs(v) - dz) / (1 - dz);
  }

  _btn(gp, i) {
    const b = gp.buttons[i];
    return !!b && (b.pressed || b.value > this.controls.gamepad.buttonThreshold);
  }

  /** 一组按钮里任意一个按住（配置里可以是单个编号，也可以是编号数组） */
  _btnAny(gp, list) {
    const arr = Array.isArray(list) ? list : [list];
    for (let i = 0; i < arr.length; i++) if (this._btn(gp, arr[i])) return true;
    return false;
  }

  /** 一组按钮的边沿触发：任意一个出现“刚按下”就触发一次（action = null 时只更新状态，不触发） */
  _edgeAny(gp, list, action) {
    if (list == null) return;
    const arr = Array.isArray(list) ? list : [list];
    let any = false;
    for (let i = 0; i < arr.length; i++) {
      const idx = arr[i];
      const now = this._btn(gp, idx) ? 1 : 0;
      if (now && !this._gpPrev[idx]) any = true;
      this._gpPrev[idx] = now;
    }
    if (any && action) this._press(action);
  }

  setLocked(v) { this.locked = v; this._merge(); }
  /** 菜单 / 模态框打开：手柄交给界面导航（见 padUI.js） */
  setUiOnly(v) { this.uiOnly = !!v; if (v) { this._gpFwd = this._gpTurn = 0; this._gpUp = this._gpDown = false; this._gpArm = 0; this._merge(); } }
}

/**
 * 等玩家按一下键盘或手柄，用来认出这个玩家用的是什么设备（双人对战按顺序问 P1、P2）。
 * 两个人都用键盘也行（共用一个键盘，一人一半）：按下的键属于哪半边就给哪半边 ——
 * 按 WASD / Q / E / 空格 → P1 半边（keyboard1）；按 IJKL / 方向键 → P2 半边（keyboard2）；
 * 按的键两边都没有的话，给还没被占掉的那一边。
 * 注意：最后只有一个人用键盘的话，main.js 会把他换回标准键位（WASD + I/K + J/L）。
 * opts：{ exclude: [{ kind, index, keymap }]（已经被别的玩家占掉的设备）, controls（判断键属于哪一套用） }
 * 返回 { promise, cancel }；promise 解析成 { kind: 'keyboard' | 'gamepad', index, keymap, name }
 */
function captureDevice(opts = {}) {
  const exclude = opts.exclude || [];
  const MAPS = opts.keymaps || ['keyboard1', 'keyboard2'];
  const taken = (kind, index) => exclude.some((e) => e.kind === kind && (kind === 'keyboard' || e.index === index));
  const takenMap = (map) => exclude.some((e) => e.kind === 'keyboard' && (e.keymap || 'keyboard1') === map);
  const inMap = (map, code) => {
    const kb = (opts.controls && opts.controls[map]) || CONTROLS[map] || {};
    for (const a of Object.keys(kb)) if ((kb[a] || []).indexOf(code) >= 0) return true;
    return false;
  };
  /** 按下的这个键该算哪一套键位（两套都占满了 → null，忽略这次按键） */
  const pickMap = (code) => {
    for (const m of MAPS) if (!takenMap(m) && inMap(m, code)) return m;
    for (const m of MAPS) if (!takenMap(m)) return m;
    return null;
  };
  let stop = null;
  const promise = new Promise((resolve) => {
    let done = false;
    const finish = (d) => { if (done) return; done = true; cleanup(); resolve(d); };
    const onKey = (e) => {
      if (e.repeat) return;
      if (e.code === 'Escape') { finish(null); return; }
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      const map = pickMap(e.code);
      if (!map) return;                 // 两套键位都被占了：这个键盘不能再分给第三个人
      e.preventDefault();
      finish({ kind: 'keyboard', index: -1, keymap: map, name: map });
    };
    // 手柄：轮询所有连着的手柄，任意按钮 / 大幅推摇杆都算
    const base = new Map();
    const scan = () => {
      for (const p of Input.gamepads()) {
        if (taken('gamepad', p.index)) continue;
        let b0 = base.get(p.index);
        if (!b0) { base.set(p.index, (b0 = { axes: p.axes.slice() })); continue; }
        let hit = p.buttons.some((b) => b.pressed || b.value > 0.5);
        if (!hit) for (let i = 0; i < p.axes.length; i++) if (Math.abs(p.axes[i] - (b0.axes[i] || 0)) > 0.6) { hit = true; break; }
        if (hit) { finish({ kind: 'gamepad', index: p.index, name: p.id.replace(/\s*\(.*$/, '').slice(0, 40) }); return; }
      }
      raf = requestAnimationFrame(scan);
    };
    let raf = requestAnimationFrame(scan);
    const cleanup = () => { window.removeEventListener('keydown', onKey, true); cancelAnimationFrame(raf); };
    window.addEventListener('keydown', onKey, true);
    stop = () => finish(null);
  });
  return { promise, cancel: () => stop && stop() };
}

return { loadControls, saveControls, resetControls, Input, captureDevice, PAD_EDGE_ACTIONS, KEYMAPS, rampValue, turnCurveValue };
});
