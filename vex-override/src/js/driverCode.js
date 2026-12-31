// 用队伍实车的 usercontrol 代码决定手动阶段的底盘手感（队伍要求 2026-10-21：
// 「手感不像开一辆真实的 VEX V5 车，利用真实代码反推操作手感」）
// ---------------------------------------------------------------
// 做法：把程序里 usercontrol()（PROS 的 opcontrol()）的 while 循环体当成一段小程序，在模拟器里按它自己的
// wait() 周期（实车一般 20ms）一遍一遍地跑：每跑一遍，先把遥控器当前的摇杆 / 按键填进去
// （Controller1.Axis3.position() 之类，和 V5 遥控器一样是 -100..100 的整数百分比），跑完看每个底盘马达
// 被设成了多少（setVelocity + spin、spin(fwd, v, percent)、stop、PROS 的 move / move_velocity …），
// 再把左右两边马达的百分比交给物理 —— 摇杆到马达之间的换算（arcade 加减、死区写在哪、有没有缩放、
// 有没有曲线、超过 100% 被截掉）全部照队伍的代码来，不再用模拟器自己的灵敏度。
//
// 只读、只执行，不改队伍的代码（SPEC 红线：不写、不改、不改进比赛代码）。
// 认得的：数值 / 布尔变量（double、int、bool、auto…，一行声明几个也行）、= += -= *= /= ++ --、
// if / else if / else、三目 ?:、abs / fabs / fmin / fmax / pow / sqrt / round / copysign 等数学函数、
// (int) / static_cast 取整、自己写的函数（带数值参数、带 return 也行）、motor / motor_group /
// pros::Motor 的速度类调用、wait / sleep / pros::delay（决定循环周期）。看不懂的语句跳过并记一条警告。
// 纯函数、不依赖 DOM，Node 测试里直接用。

// 依赖：js/autonLang.js（去注释、切语句树）
VEX.define("js/driverCode.js", ["js/autonLang.js"], function () {
'use strict';
const { stripComments, parseC, splitArgs, matchParen } = VEX.req("js/autonLang.js");

// 和 autonLang.js 同一套按名字认马达的规则
const RE_LIFT = /lift|arm|dr4b|4bar|fourbar|elev|raise|tower|hoist/;
const RE_CLAW = /claw|grab|clamp|intake|grip|hand|pinch|pincer|mogo|finger|pneu|piston|solenoid/;
const RE_TOG = /^tg|toggle|flip/;
const RE_LEFT = /left|^l\d|^lf|^lb|^lm/;
const RE_RIGHT = /right|^r\d|^rf|^rb|^rm/;
function roleOf(name) {
  const o = name.toLowerCase();
  if (RE_TOG.test(o)) return 'toggle';
  if (RE_LIFT.test(o)) return 'lift';
  if (RE_CLAW.test(o)) return 'claw';
  if (RE_LEFT.test(o)) return 'left';
  if (RE_RIGHT.test(o)) return 'right';
  return null;
}

/**
 * 队伍实车 main.cpp 的设备声明 + usercontrol（原样，见 tests/teamcode.test.js）。
 * 粘贴进来的程序里没有 usercontrol 时就用这一份。注意原样里死区写在算 sm / dif 之后 —— 实车上这个死区
 * 其实不起作用，模拟器照样不起作用（这就是实车的手感）。
 */
const TEAM_DEFAULT = `
motor rb = motor(PORT2, true);
motor lb = motor(PORT9, true);
motor rf = motor(PORT1, false);
motor lf = motor(PORT10, false);
motor clawL = motor(PORT3,true);
motor clawR = motor(PORT8,true);
motor dr4bl = motor(PORT11, true);
motor dr4br = motor(PORT12, false);
void usercontrol(void) {
  while (1) {
    double a3 = Controller1.Axis3.position();
    double a1 = -Controller1.Axis1.position();
    double sm = a1 + a3;
    double dif = a1 - a3;
    if(abs(a3) < 5) a3 = 0;
    if(abs(a1) < 5) a1 = 0;
    lf.setVelocity(dif,percent);
    lb.setVelocity(dif,percent);
    rf.setVelocity(sm,percent);
    rb.setVelocity(sm,percent);
    lf.spin(fwd);
    lb.spin(fwd);
    rf.spin(fwd);
    rb.spin(fwd);
    wait(20, msec);
  }
}
`;

// V5 遥控器按键名（VEXcode：Controller1.ButtonR2；PROS：DIGITAL_R2）→ W3C 标准手柄按钮编号
const BUTTONS = { A: 0, B: 1, X: 2, Y: 3, L1: 4, R1: 5, L2: 6, R2: 7, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
const MATH = {
  abs: Math.abs, fabs: Math.abs, labs: Math.abs, min: Math.min, max: Math.max, fmin: Math.min, fmax: Math.max,
  pow: Math.pow, sqrt: Math.sqrt, cbrt: Math.cbrt, round: Math.round, lround: Math.round, floor: Math.floor, ceil: Math.ceil, trunc: Math.trunc,
  sin: Math.sin, cos: Math.cos, tan: Math.tan, atan: Math.atan, atan2: Math.atan2, tanh: Math.tanh, exp: Math.exp, log: Math.log, log10: Math.log10,
  copysign: (a, b) => Math.abs(a) * (b < 0 || Object.is(b, -0) ? -1 : 1), sgn: Math.sign, sign: Math.sign, signum: Math.sign,
  clamp: (v, lo, hi) => Math.min(hi, Math.max(lo, v)), hypot: Math.hypot,
};
const TYPE_RE = /^(?:(?:static|const|constexpr|volatile|unsigned|signed)\s+)*(?:double|float|int|bool|auto|long|short|char|int\d+_t|uint\d+_t|std::int\d+_t|std::uint\d+_t|size_t)\b\s*/;

// ---------------- 表达式 ----------------
/** 遥控器读数 → 变量名：__axN（百分比）、__rawN（-127..127）、__btn_X、__new_X（PROS 刚按下） */
function substController(t) {
  return t
    .replace(/\b[\w:]+\.Axis(\d)\.position\s*\([^)]*\)/gi, (m, n) => `__ax${n}`)
    .replace(/\b[\w:]+\.Axis(\d)\.value\s*\(\s*\)/gi, (m, n) => `__raw${n}`)
    .replace(/\b[\w:]+\.Button(\w+)\.pressing\s*\(\s*\)/gi, (m, b) => `__btn_${b.toUpperCase()}`)
    .replace(/\b[\w:]+\.get_analog\s*\(\s*[\w:]*ANALOG_(LEFT|RIGHT)_(X|Y)\s*\)/gi,
      (m, s, xy) => `__raw${s.toUpperCase() === 'LEFT' ? (xy.toUpperCase() === 'Y' ? 3 : 4) : (xy.toUpperCase() === 'Y' ? 2 : 1)}`)
    .replace(/\b[\w:]+\.get_digital_new_press\s*\(\s*[\w:]*DIGITAL_(\w+)\s*\)/gi, (m, b) => `__new_${b.toUpperCase()}`)
    .replace(/\b[\w:]+\.get_digital\s*\(\s*[\w:]*DIGITAL_(\w+)\s*\)/gi, (m, b) => `__btn_${b.toUpperCase()}`)
    .replace(/\bstatic_cast\s*<\s*(\w+)\s*>/g, (m, ty) => (/int|long|short/.test(ty) ? '__int' : ''));
}

const TOK = /\s*(\d+\.?\d*(?:[eE][+-]?\d+)?[fF]?|\.\d+[fF]?|[A-Za-z_][\w]*(?:(?:::|\.)[A-Za-z_]\w*)*|==|!=|<=|>=|&&|\|\||[-+*/%()<>!?:,])/y;
function tokenize(s) {
  const out = [];
  let pos = 0;
  s = s.trim();
  while (pos < s.length) {
    TOK.lastIndex = pos;
    const m = TOK.exec(s);
    if (!m) return null;
    out.push(m[1]);
    pos = TOK.lastIndex;
  }
  return out;
}

/**
 * 算表达式。ctx：{ get(name) → 数值或 undefined, call(name, args) → 数值或 undefined }。算不出来返回 NaN。
 */
function evalExpr(src, ctx) {
  const toks = tokenize(substController(src));
  if (!toks) return NaN;
  let k = 0;
  const peek = () => toks[k], next = () => toks[k++];
  const num = (v) => (typeof v === 'boolean' ? (v ? 1 : 0) : v);
  function args() {
    const a = [];
    if (peek() === ')') { next(); return a; }
    for (;;) {
      a.push(ternary());
      const t = next();
      if (t === ')') return a;
      if (t !== ',') return null;
    }
  }
  function primary() {
    const t = next();
    if (t === undefined) return NaN;
    if (t === '(') {
      // (int) x / (double) x 这类强制转换
      if (/^(int|long|short|double|float|bool|unsigned)$/.test(peek() || '') && toks[k + 1] === ')') {
        const ty = next(); next();
        const v = unary();
        return /int|long|short/.test(ty) ? Math.trunc(v) : ty === 'bool' ? (v ? 1 : 0) : v;
      }
      const v = ternary();
      if (next() !== ')') return NaN;
      return v;
    }
    if (/^[\d.]/.test(t)) return parseFloat(t);
    const low = t.toLowerCase();
    if (low === 'true') return 1;
    if (low === 'false') return 0;
    if (peek() === '(') {
      next();
      const a = args();
      if (!a) return NaN;
      if (t === '__int') return Math.trunc(a[0]);
      const fn = t.replace(/^(std|vex|pros)::/, '');
      if (Object.prototype.hasOwnProperty.call(MATH, fn)) return MATH[fn](...a);
      const r = ctx.call ? ctx.call(t, a) : undefined;
      return r === undefined ? NaN : num(r);
    }
    const v = ctx.get(t);
    if (v !== undefined) return num(v);
    if (/(^|::)(M_PI|PI)$/i.test(t)) return Math.PI;
    return NaN;
  }
  function unary() {
    const t = peek();
    if (t === '!') { next(); return num(unary()) ? 0 : 1; }
    if (t === '-') { next(); return -num(unary()); }
    if (t === '+') { next(); return num(unary()); }
    return primary();
  }
  function mul() { let v = unary(); for (;;) { const o = peek(); if (o === '*' || o === '/' || o === '%') { next(); const r = unary(); v = o === '*' ? v * r : o === '/' ? v / r : v % r; } else return v; } }
  function add() { let v = mul(); for (;;) { const o = peek(); if (o === '+' || o === '-') { next(); const r = mul(); v = o === '+' ? v + r : v - r; } else return v; } }
  function cmp() {
    let v = add();
    for (;;) {
      const o = peek();
      if (o === '<' || o === '>' || o === '<=' || o === '>=') { next(); const r = add(); v = o === '<' ? +(v < r) : o === '>' ? +(v > r) : o === '<=' ? +(v <= r) : +(v >= r); }
      else return v;
    }
  }
  function eq() { let v = cmp(); for (;;) { const o = peek(); if (o === '==' || o === '!=') { next(); const r = cmp(); v = o === '==' ? +(v === r) : +(v !== r); } else return v; } }
  function and() { let v = eq(); while (peek() === '&&') { next(); const r = eq(); v = v && r ? 1 : 0; } return v; }
  function or() { let v = and(); while (peek() === '||') { next(); const r = and(); v = v || r ? 1 : 0; } return v; }
  function ternary() {
    const c = or();
    if (peek() !== '?') return c;
    next();
    const a = ternary();
    if (next() !== ':') return NaN;
    const b = ternary();
    return c ? a : b;
  }
  const v = ternary();
  return k === toks.length ? v : NaN;
}

// ---------------- 单位 ----------------
const unitWord = (a) => String(a || '').trim().replace(/^.*(::|\.)/, '').toLowerCase();
const DIR_NEG = new Set(['reverse', 'rev', 'backward', 'backwards']);
const isDirWord = (w) => w === 'forward' || w === 'fwd' || DIR_NEG.has(w);
/** 速度参数 → 百分比：percent / pct（默认）、rpm（绿齿轮盒 200）、volt（12V）、mV */
function toPct(v, unit) {
  const u = unitWord(unit);
  if (u === 'rpm') return v / 200 * 100;
  if (u === 'volt' || u === 'volts') return v / 12 * 100;
  if (u === 'mv') return v / 12000 * 100;
  return v;
}

/**
 * 刹车方式的写法 → 'coast' / 'brake' / 'hold'：VEXcode brakeType::coast、coast、vex::hold；
 * PROS E_MOTOR_BRAKE_COAST、pros::E_MOTOR_BRAKE_HOLD、pros::v5::MotorBrake::brake、MOTOR_BRAKE_BRAKE。看不懂返回 null
 */
function brakeWord(a) {
  const u = unitWord(a).replace(/^(?:e_)?motor_brake_/, '');
  return u === 'coast' || u === 'brake' || u === 'hold' ? u : null;
}
/** 底盘一侧马达的控制方式编号（和 js/robot.js → DRIVE_MODE 一样） */
const SIDE_MODE = { vel: 0, volt: 1, coast: 2, brake: 3, hold: 4 };

// ---------------- 编译 ----------------
/**
 * 编译一份程序里的手动控制。返回 null（没找到 usercontrol / opcontrol 的循环）或驱动对象：
 *   { motors, motorCount, periodMs, axesUsed, tank, signs, warnings, source,
 *     reset(), tick(ctrl) → { left, right, motors } }
 * ctrl：{ ax: [_, a1, a2, a3, a4]（-100..100，V5 遥控器的 Axis1..4）, btn: Set/对象（'A'、'R2'…是否按着） }
 * left / right：左右底盘「往前」为正的速度比例 -1..1（照代码算出的马达百分比 ÷ 100，已经按学到的方向翻好）。
 */
function compileDriver(code, opts = {}) {
  const src = stripComments(String(code || ''), 'cpp');
  const tree = parseC(src);
  const warnings = [];
  const warn = (line, text) => { if (warnings.length < 30 && !warnings.some((w) => w.line === line && w.text === text)) warnings.push({ line, text }); };

  // ---- 函数、全局语句 ----
  const funcs = new Map();
  const globals = [];
  const collect = (list) => {
    for (const s of list) {
      if (!s.body) { globals.push(s); continue; }
      const h = s.head;
      if (/^(?:class|struct|namespace)\b/.test(h)) { collect(s.body); continue; }
      const fn = !/^(if|for|while|switch|else|do)\b/.test(h) && /(\w+)\s*\(([^)]*)\)\s*(const\s*)?$/.exec(h);
      if (fn) {
        const params = fn[2].split(',').map((p) => p.trim()).filter((p) => p && p !== 'void')
          .map((p) => p.replace(/=.*$/, '').trim().split(/[\s*&]+/).pop());
        funcs.set(fn[1], { name: fn[1], params, body: s.body, line: s.line });
      }
    }
  };
  collect(tree);
  const uc = funcs.get('usercontrol') || funcs.get('opcontrol') || funcs.get('drivercontrol') || funcs.get('driverControl') || funcs.get('drivecontrol');
  if (!uc) return null;

  // ---- 马达 / 马达组 ----
  // 没写 setStopping / set_brake_mode 时马达的刹车方式：PROS 固定是 coast（PROS 文档：默认 E_MOTOR_BRAKE_COAST），
  // VEXcode 按 opts.defaultStopping（robot.config.js → drive.codeDefaultStopping，默认 brake，理由见那里）
  const isPros = /\bpros::|\bopcontrol\s*\(|\bE_MOTOR_BRAKE_|\bmove_velocity\s*\(|\bmove_voltage\s*\(/.test(src);
  const brake0 = isPros ? 'coast' : (brakeWord(opts.defaultStopping) || 'brake');
  const motors = new Map();          // 名字 → { name, role, out, vel, mode（vel / volt / stop）, brake（设定的刹车方式）, stopWith（stop 时用的） }
  const groups = new Map();          // 组名 → [马达名]
  let anon = 0;
  const newMotor = (name, role) => ({ name, role, out: 0, vel: 50, mode: 'vel', brake: brake0, stopWith: brake0 });
  const addMotor = (name) => { if (!motors.has(name)) motors.set(name, newMotor(name, roleOf(name))); };
  for (const g of globals) {
    const t = g.text.replace(/^(?:vex::|pros::)/, '');
    let m;
    if ((m = /^(?:vex::)?motor\s+(\w+)\s*(?:=|\()/.exec(t))) { addMotor(m[1]); continue; }
    if ((m = /^(?:vex::)?motor_group\s+(\w+)\s*(?:=\s*(?:vex::)?motor_group\s*)?\((.*)\)\s*$/.exec(t))) {
      const mem = splitArgs(m[2]).map((a) => a.trim()).filter((a) => /^\w+$/.test(a) && motors.has(a));
      for (const n of mem) if (!motors.get(n).role) motors.get(n).role = roleOf(m[1]);   // 组名带 left / right，成员名不带
      groups.set(m[1], mem);
      continue;
    }
    if ((m = /^Motor\s+(\w+)\s*[({]/.exec(t)) || (m = /^Motor\s+(\w+)\s*=/.exec(t))) { addMotor(m[1]); continue; }
    if ((m = /^MotorGroup\s+(\w+)\s*[({=]\s*.*?\{([^}]*)\}/.exec(t))) {
      const ports = m[2].split(',').map((p) => p.trim()).filter(Boolean);
      const mem = ports.map(() => { const n = `${m[1]}#${anon++}`; motors.set(n, newMotor(n, roleOf(m[1]))); return n; });
      groups.set(m[1], mem);
    }
  }

  // ---- 执行 ----
  const G = Object.create(null);     // 全局变量
  let ctrlNow = { ax: [0, 0, 0, 0, 0], btn: null }, prevBtn = Object.create(null);
  let waitMs = 0, budget = 0, depth = 0;
  const BRK = { k: 'break' }, CONT = { k: 'continue' };
  class Ret { constructor(v) { this.v = v; } }

  function lookup(scope, name) {
    for (let s = scope; s; s = s.__parent) if (Object.prototype.hasOwnProperty.call(s, name)) return s;
    return null;
  }
  function makeCtx(scope) {
    return {
      get(name) {
        let m;
        if ((m = /^__ax(\d)$/.exec(name))) return ctrlNow.ax[+m[1]] || 0;
        if ((m = /^__raw(\d)$/.exec(name))) return Math.round((ctrlNow.ax[+m[1]] || 0) * 1.27);
        if ((m = /^__btn_(\w+)$/.exec(name))) return btnDown(m[1]) ? 1 : 0;
        if ((m = /^__new_(\w+)$/.exec(name))) return btnDown(m[1]) && !prevBtn[m[1]] ? 1 : 0;
        let s = lookup(scope, name);
        if (s) return s[name];
        const short = name.replace(/^.*(::|\.)/, '');
        s = lookup(scope, short);
        return s ? s[short] : undefined;
      },
      call(name, a) { return callFn(name, a, scope); },
    };
  }
  function btnDown(b) {
    const B = ctrlNow.btn;
    if (!B) return false;
    return typeof B.has === 'function' ? B.has(b) : !!B[b];
  }
  const ev = (expr, scope) => evalExpr(expr, makeCtx(scope));

  function callFn(name, a, scope) {
    const f = funcs.get(name);
    if (!f || f === uc) return undefined;
    if (depth > 24) return undefined;
    const local = Object.create(null);
    local.__parent = G;
    f.params.forEach((p, i) => { local[p] = a[i] !== undefined ? a[i] : 0; });
    depth++;
    try {
      const r = runList(f.body, local);
      return r instanceof Ret ? r.v : 0;
    } finally { depth--; }
  }

  function motorsOf(obj) {
    if (motors.has(obj)) return [motors.get(obj)];
    if (groups.has(obj)) return groups.get(obj).map((n) => motors.get(n)).filter(Boolean);
    return null;
  }

  /** obj.method(args)：马达调用 → 设百分比；其它对象的调用（屏幕、遥控器震动…）跳过 */
  function motorCall(obj, method, rawArgs, scope, line) {
    const ms = motorsOf(obj);
    if (!ms) return false;
    const a = splitArgs(rawArgs);
    const M = method;
    const num = (i) => ev(a[i], scope);
    if (M === 'setVelocity' || M === 'set_velocity') {
      const v = toPct(num(0), a[1]);
      if (!Number.isNaN(v)) for (const m of ms) m.vel = v;
      return true;
    }
    if (M === 'spin') {
      const d = unitWord(a[0] || 'fwd');
      const sg = DIR_NEG.has(d) ? -1 : 1;
      let sp = NaN;
      if (a.length >= 2) sp = toPct(num(1), a[2]);
      // spin(fwd, 6, volt) / spin(fwd, 6000, voltageUnits::mV) 是电压模式，其余是速度模式（马达自己的速度环）
      const u = unitWord(a[2]);
      const mode = u === 'volt' || u === 'volts' || u === 'mv' ? 'volt' : 'vel';
      for (const m of ms) { m.out = sg * (Number.isNaN(sp) ? m.vel : sp); m.mode = mode; }
      if (!isDirWord(d)) warn(line, `${obj}.spin 的方向看不懂：${a[0]}`);
      return true;
    }
    // stop() / stop(brakeType::hold)：VEXcode；brake()：PROS（= move_velocity(0)，按马达的刹车方式停）
    if (M === 'stop' || M === 'brake') {
      const bw = M === 'stop' && a.length ? brakeWord(a[0]) : null;
      for (const m of ms) { m.out = 0; m.mode = 'stop'; m.stopWith = bw || m.brake; }
      return true;
    }
    if (M === 'setStopping' || M === 'setBrake' || M === 'set_brake_mode' || M === 'set_brake_mode_all') {
      const bw = brakeWord(a[0]);
      if (bw) for (const m of ms) m.brake = bw;
      else warn(line, `${obj}.${M} 的刹车方式看不懂：${a[0]}`);
      return true;
    }
    if (M === 'move') { const v = num(0) / 127 * 100; if (!Number.isNaN(v)) for (const m of ms) { m.out = v; m.mode = 'volt'; } return true; }
    if (M === 'move_velocity') { const v = num(0) / 200 * 100; if (!Number.isNaN(v)) for (const m of ms) { m.out = v; m.mode = 'vel'; } return true; }
    if (M === 'move_voltage') { const v = num(0) / 12000 * 100; if (!Number.isNaN(v)) for (const m of ms) { m.out = v; m.mode = 'volt'; } return true; }
    if (/^(spinFor|spinToPosition|rotateFor|rotateTo|startRotateFor|move_absolute|move_relative)$/.test(M)) {
      warn(line, `${obj}.${M} 在手动阶段里按「停住」处理（模拟器的手动阶段只看速度类调用）`);
      return true;
    }
    return true;   // setStopping / setBrake / setMaxTorque / resetPosition … 不影响速度
  }

  function assignVar(scope, name, v, declare) {
    if (declare) { scope[name] = v; return; }
    const s = lookup(scope, name);
    (s || scope)[name] = v;
  }

  function runStmt(t, scope, line) {
    if (--budget < 0) return BRK;
    t = t.trim();
    if (!t) return null;
    let m;
    if (t === 'break') return BRK;
    if (t === 'continue') return CONT;
    if ((m = /^return\b\s*(.*)$/.exec(t))) return new Ret(m[1] ? ev(m[1], scope) : 0);
    // 声明：double a = 1, b = 2;
    if ((m = TYPE_RE.exec(t)) && m[0].length) {
      const rest = t.slice(m[0].length);
      for (const part of splitArgs(rest)) {
        const d = /^(\w+)\s*(?:=\s*([\s\S]+))?$/.exec(part.trim());
        if (!d) { warn(line, `看不懂的声明：${part.trim()}`); continue; }
        const v = d[2] !== undefined ? ev(d[2], scope) : 0;
        if (Number.isNaN(v)) warn(line, `算不出来：${d[2]}`);
        assignVar(scope, d[1], Number.isNaN(v) ? 0 : (/^(?:\w+\s+)*(?:int|long|short)/.test(m[0]) ? Math.trunc(v) : v), true);
      }
      return null;
    }
    if ((m = /^(?:\+\+|--)\s*(\w+)$/.exec(t)) || (m = /^(\w+)\s*(?:\+\+|--)$/.exec(t))) {
      const s = lookup(scope, m[1]);
      const d = t.includes('++') ? 1 : -1;
      if (s) s[m[1]] += d; else scope[m[1]] = d;
      return null;
    }
    if ((m = /^(\w+)\s*([+\-*/%]?)=(?!=)\s*([\s\S]+)$/.exec(t))) {
      let v = ev(m[3], scope);
      if (Number.isNaN(v)) { warn(line, `算不出来：${m[3]}`); return null; }
      if (m[2]) {
        const s = lookup(scope, m[1]);
        const old = s ? s[m[1]] : 0;
        v = m[2] === '+' ? old + v : m[2] === '-' ? old - v : m[2] === '*' ? old * v : m[2] === '/' ? old / v : old % v;
      }
      assignVar(scope, m[1], v, false);
      return null;
    }
    // 调用
    if ((m = /^([\w:]+)\s*\(([\s\S]*)\)$/.exec(t))) {
      const name = m[1], short = name.replace(/^.*::/, '');
      if (/^(wait|sleep|delay|sleep_for|wait_until)$/.test(short) || /this_thread::sleep_for/.test(name)) {
        const a = splitArgs(m[2]);
        let v = ev(a[0] || '0', scope);
        const u = unitWord(a[1] || (short === 'wait' ? 'msec' : 'msec'));
        if (u === 'sec' || u === 'seconds' || u === 'timeunits::sec') v *= 1000;
        if (!Number.isNaN(v)) waitMs += v;
        return null;
      }
      if (funcs.has(name)) {
        const args = splitArgs(m[2]).map((x) => ev(x, scope));
        callFn(name, args, scope);
        return null;
      }
      return null;   // 别的自由函数（printf …）
    }
    if ((m = /^([\w:.]+)\.(\w+)\s*\(([\s\S]*)\)$/.exec(t))) {
      if (!motorCall(m[1].replace(/^.*::/, ''), m[2], m[3], scope, line)) {
        // Controller1.Screen.print / rumble 之类：不影响底盘
      }
      return null;
    }
    warn(line, `看不懂，跳过：${t.length > 40 ? t.slice(0, 40) + '…' : t}`);
    return null;
  }

  /** 跑一串语句（if / else if / else 链按顺序处理）；返回 BRK / CONT / Ret 或 null */
  function runList(list, scope) {
    let chainDone = true;           // 上一个 if / else if 已经有分支执行过了
    for (const s of list) {
      if (!s.body) {
        const r = runStmt(s.text, scope, s.line);
        if (r) return r;
        chainDone = true;
        continue;
      }
      const h = s.head.trim();
      let m;
      if ((m = /^if\s*\(/.exec(h))) {
        const c = ev(h.slice(h.indexOf('(') + 1, matchParen(h, h.indexOf('('))), scope);
        chainDone = !!c;
        if (c) { const r = runBlock(s.body, scope); if (r) return r; }
        continue;
      }
      if (/^else\s+if\s*\(/.test(h)) {
        if (chainDone) continue;
        const i0 = h.indexOf('(');
        const c = ev(h.slice(i0 + 1, matchParen(h, i0)), scope);
        if (c) { chainDone = true; const r = runBlock(s.body, scope); if (r) return r; }
        continue;
      }
      if (/^else$/.test(h)) {
        if (!chainDone) { chainDone = true; const r = runBlock(s.body, scope); if (r) return r; }
        continue;
      }
      chainDone = true;
      if (/^while\s*\(/.test(h) || /^do$/.test(h)) {
        // 循环里面的 while（比如等按键松开的去抖）：模拟器里每一遍只看一次，不在这里死等
        const i0 = h.indexOf('(');
        const c = i0 < 0 ? 1 : ev(h.slice(i0 + 1, matchParen(h, i0)), scope);
        if (c) { const r = runBlock(s.body, scope); if (r instanceof Ret) return r; }
        continue;
      }
      if (/^for\s*\(/.test(h) || /^switch\s*\(/.test(h)) { warn(s.line, `手动阶段里的 ${h.split('(')[0]} 先跳过`); continue; }
      if (h === '' || /^(try)$/.test(h)) { const r = runBlock(s.body, scope); if (r) return r; continue; }
    }
    return null;
  }
  function runBlock(body, scope) {
    const inner = Object.create(null);
    inner.__parent = scope;
    return runList(body, inner);
  }

  // ---- 全局数值变量 ----
  G.__parent = null;
  budget = 5000;
  for (const g of globals) {
    if (TYPE_RE.test(g.text) && /=/.test(g.text)) runStmt(g.text, G, g.line);
  }
  const globals0 = Object.assign(Object.create(null), G);

  // ---- usercontrol：循环前的语句跑一次，循环体每一遍跑一次 ----
  let loop = null;
  const pre = [];
  for (const s of uc.body) {
    if (!loop && s.body && /^while\s*\(\s*(1|true|Competition\.isDriverControl\(\)|Competition\.isEnabled\(\)|\S.*)\s*\)$/.test(s.head.trim())) { loop = s; continue; }
    if (!loop) pre.push(s);
  }
  const body = loop ? loop.body : uc.body;
  const axesUsed = new Set();
  const usedSrc = substController(src);
  for (const m of usedSrc.matchAll(/__(?:ax|raw)(\d)/g)) axesUsed.add(+m[1]);
  let U = null;

  function reset() {
    for (const k of Object.keys(G)) if (k !== '__parent') delete G[k];
    Object.assign(G, globals0);
    for (const m of motors.values()) { m.out = 0; m.vel = 50; m.mode = 'vel'; m.brake = brake0; m.stopWith = brake0; }
    // pre_auton / main / autonomous 里设的刹车方式在实车上会一直留到手动阶段：程序里所有 setStopping 按出现顺序先设一遍
    for (const [, obj, arg] of brakeCalls) { const ms = motorsOf(obj); const bw = brakeWord(arg); if (ms && bw) for (const m of ms) m.brake = m.stopWith = bw; }
    prevBtn = Object.create(null);
    U = Object.create(null);
    U.__parent = G;
    budget = 5000; waitMs = 0;
    ctrlNow = { ax: [0, 0, 0, 0, 0], btn: null };
    runList(pre, U);
  }

  const brakeCalls = [...src.matchAll(/\b([A-Za-z_]\w*)\s*\.\s*(?:setStopping|setBrake|set_brake_mode|set_brake_mode_all)\s*\(\s*([^()]*?)\s*\)/g)];
  const out = { left: 0, right: 0, lift: 0, mode: 0, motors };
  const signs = { left: 1, right: 1, lift: 1 };
  function sideAvg(role) {
    let s = 0, n = 0;
    for (const m of motors.values()) if (m.role === role) { s += Math.max(-100, Math.min(100, m.out)); n++; }
    return n ? s / n : 0;
  }
  /**
   * 一侧底盘马达这一遍的控制方式（SIDE_MODE 编号）。V5 固件：速度目标或电压为 0 时，马达按自己的刹车方式停
   * （PROS 文档：move_velocity(0) / brake() 「act according to the set brake mode」），所以
   *   · 输出全是 0 → 停住：stop() 用它指定的方式，否则用 setStopping 设的（没设 = 默认，见 brake0）
   *   · 在转 → 第一个马达的模式（速度环 / 电压）
   */
  function sideMode(role) {
    let first = null, moving = false;
    for (const m of motors.values()) {
      if (m.role !== role) continue;
      if (!first) first = m;
      if (Math.abs(m.out) > 1e-9) { if (!moving) first = m; moving = true; }
    }
    if (!first) return SIDE_MODE.brake;
    if (moving) return first.mode === 'volt' ? SIDE_MODE.volt : SIDE_MODE.vel;
    return SIDE_MODE[first.mode === 'stop' ? first.stopWith : first.brake] || SIDE_MODE.brake;
  }
  function tick(ctrl) {
    ctrlNow = ctrl || ctrlNow;
    budget = 5000; waitMs = 0;
    const r = runList(body, U);
    if (r === BRK && budget < 0) warn(loop ? loop.line : uc.line, '循环体太长（一遍超过 5000 条语句），只跑了前面的');
    prevBtn = Object.create(null);
    for (const b of Object.keys(BUTTONS)) if (btnDown(b)) prevBtn[b] = true;
    out.left = Math.max(-1, Math.min(1, sideAvg('left') / 100 * signs.left));
    out.right = Math.max(-1, Math.min(1, sideAvg('right') / 100 * signs.right));
    out.lift = Math.max(-1, Math.min(1, sideAvg('lift') / 100 * signs.lift));
    out.mode = sideMode('left') + 8 * sideMode('right');
    return out;
  }

  // ---- 学「往前」：两个摇杆都往前推满跑一遍（单摇杆 arcade、双摇杆 tank 都覆盖），看左右马达的正负 ----
  reset();
  tick({ ax: [0, 0, 100, 100, 0], btn: null });
  const fl = sideAvg('left'), fr = sideAvg('right');
  let learned = false;
  if (fl !== 0 && fr !== 0) { signs.left = Math.sign(fl); signs.right = Math.sign(fr); learned = true; }
  else warn(uc.line, '没学到左右底盘哪个方向是往前（两个摇杆往前推满时有一边是 0），按「正 = 往前」处理');
  const periodMs = waitMs > 0 ? waitMs : 10;
  // 升降：按住模拟器「上升」绑的那个键（默认 R2）跑一遍，看升降马达的正负 = 往上
  let liftLearned = false;
  const up = (opts.liftUpButtons || ['R2']).filter(Boolean);
  if (up.length) {
    reset();
    tick({ ax: [0, 0, 0, 0, 0], btn: new Set(up) });
    const lu = sideAvg('lift');
    if (lu !== 0) { signs.lift = Math.sign(lu); liftLearned = true; }
  }
  if (!(waitMs > 0)) warn(loop ? loop.line : uc.line, '循环里没有 wait：按 10ms 一遍算（V5 马达 / 遥控器数据大约 10ms 更新一次）');
  reset();

  let nLeft = 0, nRight = 0;
  for (const m of motors.values()) { if (m.role === 'left') nLeft++; else if (m.role === 'right') nRight++; }
  if (!nLeft || !nRight) warn(uc.line, '没认出左右底盘马达（名字里要有 left / right，或者 lf / lb / rf / rb 这样的写法）');
  // 只用 Axis2 / Axis3（左右摇杆的 Y）= tank；用了 Axis1 / Axis4 = arcade
  const tank = axesUsed.has(2) && axesUsed.has(3) && !axesUsed.has(1) && !axesUsed.has(4);

  return {
    ok: nLeft > 0 && nRight > 0,
    source: opts.source || 'pasted',
    motors, groups, motorCount: motors.size, periodMs, axesUsed: [...axesUsed].sort(), tank, signs, learned, warnings,
    leftMotors: nLeft, rightMotors: nRight, liftLearned, isPros, defaultBrake: brake0,
    reset, tick,
  };
}

/** 程序里有手动控制就编译它，没有就用队伍实车的那一份（TEAM_DEFAULT） */
function driverFor(code, opts = {}) {
  let d = null;
  try { d = code ? compileDriver(code, { ...opts, source: 'pasted' }) : null; } catch (e) { d = null; }
  if (d && d.ok) return d;
  return compileDriver(TEAM_DEFAULT, { ...opts, source: 'team' });
}

/**
 * V5 主控的电流分配【推测：VEX 知识库「V5 主控给马达的总电流约 20A，8 个以内每个马达 2.5A，
 * 超过 8 个就平分」】：返回底盘马达堵转扭矩的缩放（1 = 不缩）。翻 Toggle 的 5.5W 小马达不算。
 */
function currentScale(d) {
  if (!d) return 1;
  let n = 0;
  for (const m of d.motors.values()) if (m.role !== 'toggle') n++;
  return n > 8 ? Math.max(0.3, 8 / n) : 1;
}

return { compileDriver, driverFor, currentScale, evalExpr, brakeWord, SIDE_MODE, TEAM_DEFAULT, BUTTONS };
});
