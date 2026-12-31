// 自动程序转译（队伍要求：自动测试时输入 / 粘贴 Java、C++、Python 写的自动程序，转成模拟器能执行的指令）
// ---------------------------------------------------------------
// 不真的编译 C++ / Java / Python，而是认「VEX 自动程序里常用的那些调用」，按顺序转成一串指令（steps），
// 由物理 Worker 里的 js/autonRunner.js 在自动阶段执行。认得的：
//   - VEXcode V5（C++ / Python，Java 按同样的 API 写）的底盘：driveFor / drive_for、turnFor / turn_for、turnToHeading、
//     drive / turn（一直开，直到 stop）、stop、setDriveVelocity / setTurnVelocity
//   - 马达（按名字认是升降还是爪子，也认左右底盘马达）：spinFor、spinToPosition、spin、stop、setVelocity；
//     PROS 的 move / move_absolute / move_velocity / brake；气动（爪子）：set(true / false)、open / close、set_value
//   - 等待：wait(…, msec / seconds)、sleep、task::sleep、this_thread::sleep_for、pros::delay、delay、Thread.sleep、time.sleep
//   - LemLib：chassis.moveToPoint / moveToPose / turnToHeading / turnToPoint / setPose / waitUntilDone（坐标用英寸）
//   - 简单写法：forward(mm)、backward(mm)、turnRight(deg)、turnLeft(deg)、liftTo(mm)、clawOpen()、clawClose()
//   - 开局位姿：setStart(x, y, heading)（GPS mm / °，写在最前面；合不合规见 js/startPose.js）
//   - for 循环（次数固定）、repeat(n)、while(true)（展开到 15 秒肯定跑不完的次数）、数值变量、没有参数 / 数值参数的自定义函数
// 入口：有 autonomous() 就跑它（VEXcode 比赛模板），其次 auton()、main()；都没有就把整段当成程序。
// 看不懂的语句不报错，跳过并在「警告」里列出行号，方便对照。
// 约定（写在编辑器的说明里）：爪子 FORWARD / 正转 / close / true = 夹住，REVERSE / 反转 / open / false = 松开；
// 升降马达的角度按 lift.gearRatio（7:1）换算：0° = 最低，θ 走满全程时约 760°。
// 纯函数、不依赖 DOM / three，Node 测试里直接用。

// 依赖：（无）
VEX.define("js/autonLang.js", ["js/config/robot.config.js"], function () {
'use strict';
const { ROBOT } = VEX.req("js/config/robot.config.js");

const LANGS = ['python', 'cpp', 'java'];
const MAX_STEPS = 400;          // 展开后最多多少条指令（while(true) 之类的不会无限展开）
const WHILE_TRUE_ITER = 40;     // while(true) 展开的次数（15 秒的自动阶段肯定跑不完）
const IN = 25.4;
const WHEEL_CIRC = Math.PI * 3.25 * IN;   // 3.25" 轮周长（mm）：driveFor(…, turns / degrees) 用
// 单个底盘马达转 1° 车走多少 mm：按 robot.config.js → drive.gearDriving / gearDriven（绿马达 48 带 36 加速 ≈ 0.96mm，
// 蓝马达 36 带 48 减速 ≈ 0.54mm；设置里换了底盘马达，这里跟着变）
const mmPerMotorDeg = () => WHEEL_CIRC / 360 * (ROBOT.drive.gearDriving || 48) / (ROBOT.drive.gearDriven || 36);
const TRACK_MM = 11 * IN;                  // 左右轮距（robot.config.js → drive.trackWidth）：左右马达转的差 → 转了多少度

// ================= 1. 去注释 =================

/** 去掉注释（换行保留，行号不变）；字符串里的 # // 不当注释；Python 的三引号字符串整段去掉 */
function stripComments(code, lang) {
  let out = '', i = 0;
  const n = code.length;
  let inStr = null;
  while (i < n) {
    const c = code[i], c2 = code[i + 1];
    if (inStr) {
      out += c;
      if (c === '\\' && i + 1 < n) { out += c2; i += 2; continue; }
      if (c === inStr || c === '\n') inStr = null;
      i++;
      continue;
    }
    if (lang === 'python' && (code.startsWith('"""', i) || code.startsWith("'''", i))) {
      const q = code.substr(i, 3);
      const end = code.indexOf(q, i + 3);
      const stop = end < 0 ? n : end + 3;
      for (let k = i; k < stop; k++) if (code[k] === '\n') out += '\n';
      i = stop;
      continue;
    }
    if (c === '"' || c === "'") { inStr = c; out += c; i++; continue; }
    if (lang === 'python' && c === '#') { while (i < n && code[i] !== '\n') i++; continue; }
    if (lang !== 'python' && c === '/' && c2 === '/') { while (i < n && code[i] !== '\n') i++; continue; }
    if (lang !== 'python' && c === '/' && c2 === '*') {
      i += 2;
      while (i < n && !(code[i] === '*' && code[i + 1] === '/')) { if (code[i] === '\n') out += '\n'; i++; }
      i += 2;
      continue;
    }
    out += c; i++;
  }
  return out;
}

// ================= 2. 切成语句树：{ text, line } 或 { head, line, body: [...] } =================

/** C++ / Java：按 ; 和 { } 切（括号里的 ; 不算，for 的三段就在括号里） */
function parseC(src) {
  let i = 0, line = 1;
  const n = src.length;
  function block() {
    const out = [];
    let buf = '', bufLine = line, depth = 0, inStr = null;
    const flush = () => { const t = buf.trim(); if (t) out.push({ text: t, line: bufLine }); buf = ''; };
    while (i < n) {
      const c = src[i];
      if (c === '\n') line++;
      if (inStr) { buf += c; if (c === '\\' && i + 1 < n) { buf += src[i + 1]; i += 2; continue; } if (c === inStr) inStr = null; i++; continue; }
      if (c === '"' || c === "'") { inStr = c; if (!buf.trim()) bufLine = line; buf += c; i++; continue; }
      if (!buf.trim() && c.trim()) bufLine = line;
      if (c === '(' || c === '[') depth++;
      else if (c === ')' || c === ']') depth = Math.max(0, depth - 1);
      if (depth === 0 && c === ';') { flush(); i++; continue; }
      if (depth === 0 && c === '{') {
        // 花括号里是参数（PROS / LemLib 的 {.forwards = false}）还是代码块：前面紧跟着「(」「,」「=」就是参数
        const prev = buf.trimEnd().slice(-1);
        if (prev === ',' || prev === '(' || prev === '=') { buf += c; depth++; i++; continue; }
        const head = buf.trim(), headLine = bufLine;
        buf = '';
        i++;
        out.push({ head, line: headLine, body: block() });
        continue;
      }
      if (depth === 0 && c === '}') { flush(); i++; return out; }
      if (depth > 0 && c === '}') depth--;      // 参数里的花括号
      buf += c;
      i++;
    }
    flush();
    return out;
  }
  const tree = block();
  // 不带花括号的 for / while / if：「for (…) stmt」→ 拆成块
  const fix = (list) => list.map((s) => {
    if (s.body) return { ...s, body: fix(s.body) };
    const m = /^(for|while|if|else\s+if|repeat)\s*\(/.exec(s.text);
    if (m) {
      const close = matchParen(s.text, s.text.indexOf('('));
      if (close > 0 && close < s.text.length - 1) {
        const rest = s.text.slice(close + 1).trim();
        if (rest) return { head: s.text.slice(0, close + 1), line: s.line, body: fix([{ text: rest, line: s.line }]) };
      }
    }
    const e = /^else\s+(?!if\b)(.+)$/.exec(s.text);
    if (e) return { head: 'else', line: s.line, body: fix([{ text: e[1], line: s.line }]) };
    return s;
  });
  return fix(tree);
}

/** Python：按缩进切块；「xxx:」开一个块，同一行冒号后面还有语句就是单行块 */
function parsePy(src) {
  const lines = src.split('\n').map((t, k) => ({ raw: t.replace(/\t/g, '    '), line: k + 1 }))
    .filter((l) => l.raw.trim())
    .map((l) => ({ ind: l.raw.length - l.raw.trimStart().length, text: l.raw.trim(), line: l.line }));
  // 续行（括号没闭合）并到上一行
  const joined = [];
  for (const l of lines) {
    const last = joined[joined.length - 1];
    if (last && parenBalance(last.text) > 0) { last.text += ' ' + l.text; continue; }
    joined.push({ ...l });
  }
  let i = 0;
  function block(ind) {
    const out = [];
    while (i < joined.length && joined[i].ind >= ind) {
      const l = joined[i];
      if (l.ind > ind && out.length === 0) { /* 第一行就多缩进：当成同一层 */ }
      const colon = headColon(l.text);
      if (colon >= 0) {
        const head = l.text.slice(0, colon).trim(), rest = l.text.slice(colon + 1).trim();
        i++;
        let body;
        if (rest) body = [{ text: rest, line: l.line }];
        else body = i < joined.length && joined[i].ind > l.ind ? block(joined[i].ind) : [];
        out.push({ head, line: l.line, body });
        continue;
      }
      out.push({ text: l.text, line: l.line });
      i++;
    }
    return out;
  }
  return block(joined.length ? joined[0].ind : 0);
}

/** Python 的块头冒号位置（括号 / 字符串 / 字典外面、行里第一个结束块头的冒号）；不是块头返回 -1 */
function headColon(t) {
  if (!/^(def|class|for|while|if|elif|else|try|except|finally|with|repeat)\b/.test(t)) return -1;
  let depth = 0, inStr = null;
  for (let k = 0; k < t.length; k++) {
    const c = t[k];
    if (inStr) { if (c === inStr) inStr = null; continue; }
    if (c === '"' || c === "'") { inStr = c; continue; }
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (c === ':' && depth === 0) return k;
  }
  return -1;
}

function parenBalance(t) {
  let d = 0, inStr = null;
  for (const c of t) {
    if (inStr) { if (c === inStr) inStr = null; continue; }
    if (c === '"' || c === "'") { inStr = c; continue; }
    if (c === '(' || c === '[' || c === '{') d++;
    else if (c === ')' || c === ']' || c === '}') d--;
  }
  return d;
}

function matchParen(t, open) {
  let d = 0, inStr = null;
  for (let k = open; k < t.length; k++) {
    const c = t[k];
    if (inStr) { if (c === inStr) inStr = null; continue; }
    if (c === '"' || c === "'") { inStr = c; continue; }
    if (c === '(' || c === '[' || c === '{') d++;
    else if (c === ')' || c === ']' || c === '}') { d--; if (d === 0) return k; }
  }
  return -1;
}

/** 顶层逗号切参数 */
function splitArgs(t) {
  const out = [];
  let d = 0, inStr = null, buf = '';
  for (const c of t) {
    if (inStr) { buf += c; if (c === inStr) inStr = null; continue; }
    if (c === '"' || c === "'") { inStr = c; buf += c; continue; }
    if (c === '(' || c === '[' || c === '{') d++;
    else if (c === ')' || c === ']' || c === '}') d--;
    if (c === ',' && d === 0) { out.push(buf.trim()); buf = ''; continue; }
    buf += c;
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}

// ================= 3. 表达式（数值、比较、布尔）=================

/** 算一个数值表达式：数字、变量、+ - * / % ( )、比较、&& || ! and or not、true / false。算不出来返回 NaN */
function evalExpr(src, env) {
  const toks = [];
  const re = /\s*(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+|[A-Za-z_][\w.:]*|==|!=|<=|>=|&&|\|\||\*\*|[-+*/%()<>!])/y;
  let m, pos = 0;
  const s = src.trim();
  while (pos < s.length) {
    re.lastIndex = pos;
    m = re.exec(s);
    if (!m) return NaN;
    toks.push(m[1]);
    pos = re.lastIndex;
  }
  let k = 0;
  const peek = () => toks[k], next = () => toks[k++];
  const num = (v) => (typeof v === 'boolean' ? (v ? 1 : 0) : v);
  function primary() {
    const t = next();
    if (t === undefined) return NaN;
    if (t === '(') { const v = or(); if (next() !== ')') return NaN; return v; }
    if (t === '-') return -num(unary());
    if (t === '+') return num(unary());
    if (/^[\d.]/.test(t)) return parseFloat(t);
    const lt = t.toLowerCase();
    if (lt === 'true') return 1;
    if (lt === 'false') return 0;
    if (lt === 'not') return num(unary()) ? 0 : 1;
    // 变量（去掉命名空间前缀 / 属性前缀：M_PI 之类的常量也认一个）
    const name = t.replace(/^.*[.:]/, '');
    if (env && Object.prototype.hasOwnProperty.call(env, name)) return env[name];
    if (/^(m_pi|pi)$/i.test(name)) return Math.PI;
    return NaN;
  }
  function unary() { if (peek() === '!') { next(); return num(unary()) ? 0 : 1; } return primary(); }
  function pow() { let v = unary(); while (peek() === '**') { next(); v = Math.pow(v, unary()); } return v; }
  function mul() { let v = pow(); for (;;) { const o = peek(); if (o === '*' || o === '/' || o === '%') { next(); const r = pow(); v = o === '*' ? v * r : o === '/' ? v / r : v % r; } else return v; } }
  function add() { let v = mul(); for (;;) { const o = peek(); if (o === '+' || o === '-') { next(); const r = mul(); v = o === '+' ? v + r : v - r; } else return v; } }
  function cmp() {
    let v = add();
    for (;;) {
      const o = peek();
      if (['<', '>', '<=', '>=', '==', '!='].includes(o)) {
        next(); const r = add();
        v = o === '<' ? +(v < r) : o === '>' ? +(v > r) : o === '<=' ? +(v <= r) : o === '>=' ? +(v >= r) : o === '==' ? +(v === r) : +(v !== r);
      } else return v;
    }
  }
  function and() { let v = cmp(); while (peek() === '&&' || (peek() && peek().toLowerCase() === 'and')) { next(); const r = cmp(); v = v && r ? 1 : 0; } return v; }
  function or() { let v = and(); while (peek() === '||' || (peek() && peek().toLowerCase() === 'or')) { next(); const r = and(); v = v || r ? 1 : 0; } return v; }
  const v = or();
  return k === toks.length ? v : NaN;
}

// ================= 4. 语义：调用 → 指令 =================

const NOOP = new Set([
  'print', 'printf', 'println', 'clearscreen', 'clearline', 'clear', 'setcursor', 'newline', 'calibrate', 'iscalibrating', 'startcalibration',
  'setstopping', 'setbrakemode', 'setbrake', 'settimeout', 'resetposition', 'setposition', 'resetrotation', 'resetheading', 'setrotation', 'setheading',
  'setmaxtorque', 'vexcodeinit', 'init', 'initialize', 'settorque', 'screen', 'drawimagefromfile', 'rumble', 'resetsensors', 'tare', 'tareposition',
  'setencoderunits', 'setgearing', 'setvoltagelimit', 'setcurrentlimit', 'setreversed', 'setzeroposition', 'setgearset', 'autonomous', 'drivercontrol',
  'competition', 'thread', 'task', 'waituntildone', 'setbrakemodes', 'setled', 'setlight', 'setcolor', 'println', 'pressed', 'released',
]);

const RE_LIFT = /lift|arm|dr4b|4bar|fourbar|elev|raise|tower|hoist/;
const RE_CLAW = /claw|grab|clamp|intake|grip|hand|pinch|pincer|mogo|finger|pneu|piston|solenoid/;
const RE_LEFT = /left|^l\d|^lf|^lb|^lm/;
const RE_RIGHT = /right|^r\d|^rf|^rb|^rm/;
const RE_DRIVE = /drivetrain|^drive|chassis|^dt$|^robot|^base|smartdrive|drivebase/;
// 翻 Toggle 的转臂马达（队伍实车：tgl / tgr，左右各一个 5.5W 小马达）：名字带 tg / toggle / flip；结尾是 r / 带 right 的是右边
const RE_TOG = /^tg|toggle|flip/;
const togSide = (o) => (/r$|right/.test(o) ? 'right' : 'left');

/** 参数归一化：去掉 vex:: / directionType:: / Direction. / DistanceUnits. 之类前缀，小写 */
function word(a) {
  return String(a || '').trim().replace(/^.*(::|\.)/, '').replace(/[()]/g, '').toLowerCase();
}
const role0 = (obj) => RE_LIFT.test(obj) || RE_CLAW.test(obj);
const isDir = (w) => ['forward', 'fwd', 'reverse', 'rev', 'back', 'backward', 'backwards', 'left', 'right', 'up', 'down'].includes(w);
const dirSign = (w) => (['reverse', 'rev', 'back', 'backward', 'backwards', 'left', 'down'].includes(w) ? -1 : 1);

function distMM(v, unit, warn) {
  const u = word(unit);
  if (!u) { warn('没写距离单位，按英寸算（VEXcode 的默认单位）'); return v * IN; }
  if (u === 'mm' || u === 'millimeters') return v;
  if (u === 'cm' || u === 'centimeters') return v * 10;
  if (u === 'in' || u === 'inch' || u === 'inches') return v * IN;
  if (u === 'turns' || u === 'rev' || u === 'revolutions') return v * WHEEL_CIRC;
  if (u === 'deg' || u === 'degrees') return v / 360 * WHEEL_CIRC;
  if (u === 'm' || u === 'meters') return v * 1000;
  warn(`距离单位「${unit}」不认识，按毫米算`);
  return v;
}
function angleDeg(v, unit) {
  const u = word(unit);
  if (u === 'turns' || u === 'rev' || u === 'revolutions') return v * 360;
  if (u === 'rad' || u === 'radians') return v * 180 / Math.PI;
  return v;
}
function timeMs(v, unit, dflt = 'msec') {
  const u = word(unit) || dflt;
  if (u === 'sec' || u === 'seconds' || u === 's' || u === 'second') return v * 1000;
  return v;
}
/** 速度参数 → 0..1：percent / pct（默认）、rpm（绿齿轮盒 200）、volt / voltageunits（12V）、PROS 的 ±127 */
function speedFrac(v, unit) {
  const u = word(unit);
  if (u === 'rpm') return Math.min(1, Math.abs(v) / 200);
  if (u === 'volt' || u === 'volts' || u === 'mv') return Math.min(1, Math.abs(u === 'mv' ? v / 1000 : v) / 12);
  return Math.min(1, Math.abs(v) / 100);
}

/**
 * 转译。返回 { steps, warnings: [{ line, text }], entry, ok }
 * steps 里每条带 line（源代码行号），执行时 HUD / 编辑器可以高亮。
 */
/**
 * 从队伍自己的程序里「学」两件事（队伍要求：照着我们实车的代码逻辑来）：
 *  1. 左右底盘哪个方向是「往前」：在 usercontrol / opcontrol 里把摇杆当成「往前推满」算一遍，
 *     看左 / 右底盘马达拿到的速度是正还是负（比如左边给 dif = a1 - a3 → 往前时是负数 = 左边反着装）。
 *  2. 爪子马达哪个方向是「张开」：名字里有 open 的函数（openclaw）里 clawL.spin(fwd) → clawL 正转 = 张开；
 *     有 close 的函数反过来。两个爪子马达方向相反（一左一右对着装）也没关系，各记各的。
 * 学不到就用默认（正 = 往前、FORWARD = 夹住）。
 */
function learnFromUser(funcs) {
  const out = { side: { left: 1, right: 1 }, clawOpen: new Map(), learnedSide: false };
  const leaves = (list, acc = []) => {
    for (const s of list || []) {
      if (!s.body) { acc.push(s.text); continue; }
      if (/^(if|else|for|switch|case)\b/i.test(s.head.trim())) continue;      // 死区判断之类的分支不走
      leaves(s.body, acc);
    }
    return acc;
  };
  const role = (o) => (RE_LIFT.test(o) || RE_CLAW.test(o) ? null : RE_LEFT.test(o) ? 'left' : RE_RIGHT.test(o) ? 'right' : null);
  const ctrl = funcs.get('usercontrol') || funcs.get('opcontrol') || funcs.get('drivercontrol') || funcs.get('drivecontrol');
  if (ctrl) {
    const run = (ax) => {
      const env = {}, vel = {}, got = {};
      for (let t of leaves(ctrl.body)) {
        t = t.trim().replace(/;$/, '').replace(/\b[\w:]+\.(?:Axis|axis)(\d)\.(?:position|value)\s*\([^)]*\)/g, (m, n) => `(${ax[n] || 0})`)
          .replace(/\b[\w:]+\.get_analog\s*\(\s*[\w:]*ANALOG_(LEFT|RIGHT)_(X|Y)\s*\)/gi, (m, side, xy) => `(${ax[side.toUpperCase() === 'LEFT' ? (xy.toUpperCase() === 'Y' ? 3 : 4) : (xy.toUpperCase() === 'Y' ? 2 : 1)] || 0})`);
        let m;
        if ((m = /^(?:const\s+)?(?:double|float|int|auto|long|short)\s+(\w+)\s*=\s*(.+)$/.exec(t)) || (m = /^(\w+)\s*=\s*(.+)$/.exec(t))) {
          const v = evalExpr(m[2], env);
          if (!Number.isNaN(v)) env[m[1]] = v;
          continue;
        }
        if ((m = /^(\w+)\.(setVelocity|spin|move|move_velocity|move_voltage)\s*\((.*)\)$/i.exec(t))) {
          const o = m[1].toLowerCase(), r = role(o);
          if (!r) continue;
          const a = splitArgs(m[3]);
          const mm = m[2].toLowerCase();
          if (mm === 'setvelocity') { const v = evalExpr(a[0] || '', env); if (!Number.isNaN(v)) vel[o] = v; continue; }
          let v;
          if (mm === 'spin') {
            const d = word(a[0] || 'fwd');
            const sp = a[1] !== undefined ? evalExpr(a[1], env) : (vel[o] != null ? vel[o] : 1);
            v = (isDir(d) ? dirSign(d) : 1) * sp;
          } else v = evalExpr(a[0] || '', env);
          if (!Number.isNaN(v)) got[r] = v;
        }
      }
      return got;
    };
    const f = run({ 3: 100, 2: 100 });                     // 往前推满（左摇杆 Y / 右摇杆 Y 都推，单摇杆 arcade 和 tank 都覆盖）
    if (f.left && f.right && Math.sign(f.left) * Math.sign(f.right) !== 0) {
      out.side.left = Math.sign(f.left); out.side.right = Math.sign(f.right); out.learnedSide = true;
    }
  }
  for (const [name, fn] of funcs) {
    const open = /open|release|unclamp|letgo/.test(name), close = !open && /close|clamp|grab|grip|hold/.test(name);
    if (!open && !close) continue;
    for (const t of leaves(fn.body)) {
      const m = /^(\w+)\.(spin|spinfor|spinTo|move|move_velocity|move_voltage)\s*\((.*)\)\s*;?$/i.exec(t.trim());
      if (!m || !RE_CLAW.test(m[1].toLowerCase())) continue;
      const a = splitArgs(m[3]);
      const d = word(a[0] || '');
      const sg = isDir(d) ? dirSign(d) : Math.sign(evalExpr(a[0] || '1', {})) || 1;
      out.clawOpen.set(m[1].toLowerCase(), open ? sg : -sg);
    }
  }
  return out;
}

function translate(code, lang) {
  lang = LANGS.includes(lang) ? lang : 'cpp';
  const warnings = [];
  const steps = [];
  const src = stripComments(String(code || ''), lang);
  const tree = lang === 'python' ? parsePy(src) : parseC(src);

  // ---- 收集函数定义（类里面的也算）----
  const funcs = new Map();
  const topLevel = [];
  const globals = [];            // 函数外面的语句（含类的字段）：先把里面的数值常量 / 变量算出来
  const collect = (list, top) => {
    for (const s of list) {
      if (!s.body) { globals.push(s); if (top) topLevel.push(s); continue; }
      const h = s.head;
      const cls = /^(?:public\s+|private\s+|protected\s+|final\s+|abstract\s+|static\s+)*(class|struct|namespace)\b/.exec(h);
      if (cls) { collect(s.body, false); continue; }
      const fn = lang === 'python'
        ? /^def\s+(\w+)\s*\(([^)]*)\)\s*(->.*)?$/.exec(h)
        : (!/^(if|for|while|switch|else|repeat|do|try|catch|finally)\b/.test(h) && /(\w+)\s*\(([^)]*)\)\s*(const\s*)?(throws\s+[\w.,\s]+)?$/.exec(h));
      if (fn) {
        const params = fn[2].split(',').map((p) => p.trim()).filter((p) => p && p !== 'void' && p !== 'self')
          .map((p) => p.replace(/=.*$/, '').trim().split(/[\s*&:]+/).pop());
        funcs.set(fn[1].toLowerCase().replace(/_/g, ''), { name: fn[1], params, body: s.body, line: s.line });
        continue;
      }
      if (top) topLevel.push(s);
    }
  };
  collect(tree, true);
  const learned = learnFromUser(funcs);
  const entryNames = ['autonomous', 'auton', 'autonomousroutine', 'runautonomous', 'auto', 'main', 'run', 'runopmode'];
  let entry = null;
  for (const n of entryNames) if (funcs.has(n)) { entry = funcs.get(n); break; }

  // ---- 执行（展开）----
  const state = { pose: null, stepsFull: false };   // LemLib setPose
  const env = {};
  const push = (st) => {
    if (steps.length >= MAX_STEPS) { if (!state.stepsFull) { state.stepsFull = true; warnings.push({ line: st.line, text: `指令太多（超过 ${MAX_STEPS} 条），后面的不再展开` }); } return; }
    steps.push(st);
  };
  const BREAK = 1, CONTINUE = 2, RETURN = 3;
  let depth = 0;
  // 单个底盘马达的 spinFor（lf.spinFor(…, false); lb…; rf…; rb.spinFor(…, true)）：先攒着，左右都有了再合成一个
  // 前进（两边一样）或原地转（两边相反）；最后一个是等完成的（或者下一句不是底盘马达）就结算
  let pendingSide = null;
  function flushSide() {
    const p = pendingSide;
    pendingSide = null;
    if (!p) return;
    const L = p.left, R = p.right, line = p.line, speed = p.speed, async = p.async;
    if (L != null && R != null) {
      const big = Math.max(Math.abs(L), Math.abs(R), 1);
      if (Math.abs(L - R) <= big * 0.1) { push({ op: 'drive', mm: (L + R) / 2, speed, async, line }); return; }
      if (Math.abs(L + R) <= big * 0.1) { push({ op: 'turn', deg: (L - R) / TRACK_MM * 180 / Math.PI, speed, async, line }); return; }
      warnings.push({ line, text: '左右底盘转的量不一样（走弧线）：按「先原地转、再前进」近似' });
      push({ op: 'turn', deg: (L - R) / TRACK_MM * 180 / Math.PI, speed, line });
      push({ op: 'drive', mm: (L + R) / 2, speed, async, line });
      return;
    }
    const one = L != null ? L : R;
    warnings.push({ line, text: '只转了一侧底盘：按「绕另一侧原地转」近似' });
    push({ op: 'turn', deg: (L != null ? 1 : -1) * one / TRACK_MM * 180 / Math.PI, speed, async, line });
  }

  function runList(list, scope) {
    for (let k = 0; k < list.length; k++) {
      const s = list[k];
      const r = s.body ? runBlock(s, list, k, scope) : runStmt(s, scope);
      if (r && r.skip) k += r.skip;
      if (r === BREAK || r === CONTINUE || r === RETURN) return r;
      if (state.stepsFull) return RETURN;
    }
    return 0;
  }

  function runBlock(s, list, k, scope) {
    const h = s.head.trim();
    const lower = h.toLowerCase();
    // for 循环
    let n = loopCount(h, scope);
    if (n) {
      for (let it = 0; it < n.count; it++) {
        if (n.var) scope[n.var] = n.start + it * n.step;
        const r = runList(s.body, scope);
        if (r === BREAK) break;
        if (r === RETURN) return RETURN;
      }
      return 0;
    }
    if (/^while\b/.test(lower)) {
      const cond = h.replace(/^while\s*/i, '').replace(/^\((.*)\)$/, '$1');
      const v = evalExpr(cond, scope);
      if (v === 1 && /^(true|1)$/i.test(cond.trim())) {
        // 只有等待的空转循环（让程序别退出的那种）直接丢掉
        const before = steps.length;
        const r0 = runList(s.body, scope);
        if (steps.slice(before).every((st) => st.op === 'wait')) { steps.length = before; return 0; }
        if (r0 === BREAK) return 0;
        if (r0 === RETURN) return RETURN;
        warnings.push({ line: s.line, text: `while(true) 按最多 ${WHILE_TRUE_ITER} 圈展开（自动阶段 15 秒到了就停）` });
        for (let it = 1; it < WHILE_TRUE_ITER; it++) {
          const r = runList(s.body, scope);
          if (r === BREAK) break;
          if (r === RETURN) return RETURN;
          if (state.stepsFull) break;
        }
        return 0;
      }
      if (v === 0) return 0;
      warnings.push({ line: s.line, text: 'while 的条件看不懂（要读传感器），整个循环跳过' });
      return 0;
    }
    if (/^(if|elif|else\s+if)\b/.test(lower)) {
      // if / else if / else 链：找第一个成立的分支
      const chain = [s];
      let j = k + 1;
      while (j < list.length && list[j].body && /^(elif|else)\b/i.test(list[j].head.trim())) { chain.push(list[j]); j++; }
      let taken = false;
      for (const b of chain) {
        const bh = b.head.trim();
        if (/^else$/i.test(bh)) { taken = true; const r = runList(b.body, scope); if (r === RETURN || r === BREAK || r === CONTINUE) return r; break; }
        const cond = bh.replace(/^(if|elif|else\s+if)\s*/i, '').replace(/^\((.*)\)$/, '$1');
        const v = evalExpr(cond, scope);
        if (Number.isNaN(v)) { warnings.push({ line: b.line, text: `条件「${cond.slice(0, 40)}」看不懂（要读传感器），这一串 if 都跳过` }); taken = true; break; }
        if (v) { taken = true; const r = runList(b.body, scope); if (r === RETURN || r === BREAK || r === CONTINUE) return r; break; }
      }
      return { skip: chain.length - 1 };
    }
    if (/^(else|elif)\b/.test(lower)) return 0;            // 前面的 if 已经处理过
    if (/^(try|with|do)\b/.test(lower) || lower === 'finally') return runList(s.body, scope);
    if (/^(except|catch)\b/.test(lower)) return 0;
    if (/^switch\b/.test(lower)) { warnings.push({ line: s.line, text: 'switch 看不懂，跳过' }); return 0; }
    // 没认出来的块（比如一对多余的花括号）：直接执行里面
    if (!h) return runList(s.body, scope);
    warnings.push({ line: s.line, text: `「${h.slice(0, 40)}」看不懂，里面的语句照常执行` });
    return runList(s.body, scope);
  }

  /** for / repeat 的次数：C 风格 for (int i = a; i < b; i++)、Python for i in range(…)、repeat(n)、Java for 同 C */
  function loopCount(h, scope) {
    let m = /^for\s*\(\s*(?:[\w:<>]+\s+)?(\w+)\s*=\s*([^;]+);\s*\1\s*(<=|<|!=|>=|>)\s*([^;]+);\s*(\1\s*\+\+|\+\+\s*\1|\1\s*--|--\s*\1|\1\s*[+-]=\s*[^)]+)\s*\)$/.exec(h);
    if (m) {
      const a = evalExpr(m[2], scope), b = evalExpr(m[4], scope);
      let step = /\+\+/.test(m[5]) ? 1 : /--/.test(m[5]) ? -1 : evalExpr(m[5].replace(/^.*?([+-])=\s*/, '$1'), scope);
      if ([a, b, step].some((v) => Number.isNaN(v)) || step === 0) return null;
      let count = 0;
      const op = m[3];
      for (let v = a; count < 1000; v += step) {
        const ok = op === '<' ? v < b : op === '<=' ? v <= b : op === '>' ? v > b : op === '>=' ? v >= b : v !== b;
        if (!ok) break;
        count++;
      }
      return { count, var: m[1], start: a, step };
    }
    m = /^for\s+(\w+)\s+in\s+range\s*\((.*)\)$/.exec(h);
    if (m) {
      const a = splitArgs(m[2]).map((x) => evalExpr(x, scope));
      if (a.some((v) => Number.isNaN(v))) return null;
      const [start, stop, step] = a.length === 1 ? [0, a[0], 1] : [a[0], a[1], a[2] || 1];
      return { count: Math.max(0, Math.ceil((stop - start) / step)), var: m[1], start, step };
    }
    m = /^repeat\s*\(?\s*([^)]*?)\s*\)?$/.exec(h);
    if (m) { const c = evalExpr(m[1], scope); if (!Number.isNaN(c)) return { count: Math.max(0, Math.floor(c)) }; }
    return null;
  }

  /** 赋值 / 带初值的声明：右边能算出数就记进 scope。是赋值语句就返回 true（算不出来也算处理过了） */
  function assign(t, scope) {
    const asg = /^(?:[\w:<>]+[\s*&]+)*([A-Za-z_]\w*)\s*([+\-*/]?=)(?!=)\s*(.+)$/s.exec(t);
    if (!asg || /^(return|await|if|while|for)\b/.test(t)) return false;
    const v = evalExpr(asg[3], scope);
    if (!Number.isNaN(v)) {
      const old = scope[asg[1]] || 0;
      scope[asg[1]] = asg[2] === '=' ? v : asg[2] === '+=' ? old + v : asg[2] === '-=' ? old - v : asg[2] === '*=' ? old * v : old / v;
    }
    return true;
  }

  function runStmt(s, scope) {
    // C++ 单位字面量（EZ-Template / okapi：24_in、90_deg、500_ms）→ 距离一律换成英寸、角度度、时间毫秒
    let t = s.text.trim().replace(/;$/, '').replace(/\b(\d+(?:\.\d+)?)_(in|inch|mm|cm|ft|m|deg|rad|ms|s|sec|pct|percent)\b/g, (m0, v, u) => {
      const f = { in: 1, inch: 1, mm: 1 / IN, cm: 10 / IN, ft: 12, m: 1000 / IN, deg: 1, rad: 180 / Math.PI, ms: 1, s: 1000, sec: 1000, pct: 1, percent: 1 }[u];
      return '(' + (+v * f) + ')';
    });
    const w = (text) => warnings.push({ line: s.line, text });
    if (!t) return 0;
    if (pendingSide) {
      const sm = /^(\w+)\.(spinfor|rotatefor|move_relative|moverelative)\s*\(/i.exec(t);
      const so = sm ? sm[1].toLowerCase() : '';
      if (!sm || RE_LIFT.test(so) || RE_CLAW.test(so) || !(RE_LEFT.test(so) || RE_RIGHT.test(so))) flushSide();
    }
    const lower = t.toLowerCase();
    if (/^(return)\b/.test(lower)) return RETURN;
    if (lower === 'break') return BREAK;
    if (lower === 'continue') return CONTINUE;
    if (lower === 'pass') return 0;
    if (/^(#include|#pragma|#define|using\s|import\s|from\s|package\s|@)/.test(lower)) return 0;
    t = t.replace(/^await\s+/, '');
    // 赋值 / 声明：数值就记下来，设备声明（motor(PORT1…) / new Motor(…)）之类的忽略
    if (assign(t, scope)) return 0;
    // 设备 / 对象声明：「motor LiftMotor(PORT1, …)」「pros::Motor lift(1)」「Motor lift = new Motor(1)」—— 类型名 + 变量名，忽略
    const decl = /^((?:[\w:<>]+[\s*&]+)+)(\w+)\s*(\(.*\))?\s*(=.*)?$/s.exec(t);
    if (decl && !/^(return|await|new|delete|throw|yield|else|do|while|not)\b/.test(decl[1].trim())) return 0;
    if (/^while\b/.test(lower)) return 0;                   // do { … } while (…) 的尾巴：do 块已经执行一遍
    if (/^\w+\+\+$|^\+\+\w+$/.test(t)) { const v = t.replace(/\+/g, ''); scope[v] = (scope[v] || 0) + 1; return 0; }
    const call = /^((?:[\w]+(?:::|\.|->))*)(\w+)\s*\((.*)\)\s*$/s.exec(t);
    if (!call) { w(`「${t.slice(0, 50)}」看不懂，跳过`); return 0; }
    const path = call[1].replace(/(::|->)/g, '.').split('.').filter(Boolean);
    const obj = (path[path.length - 1] || '').toLowerCase();
    const objNs = path.map((p) => p.toLowerCase());
    const method = call[2];
    const m = method.toLowerCase().replace(/_/g, '');
    const rawArgs = splitArgs(call[3]);
    const kw = {};
    const args = [];
    for (const a of rawArgs) {
      const kv = /^\.?(\w+)\s*=\s*(.+)$/.exec(a);               // Python 关键字参数 / C++ 指定初始化
      if (kv && !/^[<>=!]/.test(kv[2])) kw[kv[1].toLowerCase()] = kv[2]; else args.push(a);
    }
    const num = (a) => evalExpr(String(a), scope);
    const line = s.line;
    // wait=False / waitForCompletion=false → 不等它做完（升降一边升、车一边开）；最后一个参数是 true 就是照常等
    const lastBool = args.length >= 2 && /^(true|false)$/i.test(args[args.length - 1].trim()) ? args.pop().trim().toLowerCase() : null;
    const async = (kw.wait && /false/i.test(kw.wait)) || lastBool === 'false';
    const opt = (name) => { const r = new RegExp('\\b' + name + '\\s*[=:]\\s*([^,}]+)', 'i').exec(call[3]); return r ? num(r[1]) : NaN; };

    // ---- 自定义函数：内联展开（带数值参数）----
    const fkey = m;
    // setStart 在程序里常常定义成空函数（实车上什么也不做，只给模拟器看），不展开它，交给下面「开局位姿」记下来
    if (!path.length && funcs.has(fkey) && !NOOP.has(fkey) && !/^(setstart|startpose|setstartpose)$/.test(fkey)) {
      if (depth > 12) { w('函数调用太深（递归？），跳过'); return 0; }
      const f = funcs.get(fkey);
      const inner = Object.assign({}, scope);
      f.params.forEach((p, i) => { const v = num(args[i]); if (!Number.isNaN(v)) inner[p] = v; });
      depth++;
      runList(f.body, inner);
      depth--;
      return 0;
    }

    // ---- 等待 ----
    if (['wait', 'sleep', 'delay', 'sleepfor', 'waitms', 'sleepms'].includes(m) || (m === 'sleep' && obj === 'time')) {
      let v = num(args[0]);
      if (Number.isNaN(v)) { w('等待时间看不懂，跳过'); return 0; }
      const unit = args[1];
      let ms;
      if (obj === 'time' && m === 'sleep') ms = v * 1000;                             // Python time.sleep(秒)
      else if (m === 'wait' && lang === 'python' && !unit) ms = v;                     // VEXcode Python wait(ms) 默认毫秒
      else ms = timeMs(v, unit);
      push({ op: 'wait', ms: Math.max(0, ms), line });
      return 0;
    }

    // ---- 开局位姿（队伍要求：开局可以把车摆在本方象限里任意贴墙的位置 / 角度）----
    // setStart(x, y, heading)：GPS 坐标（mm）和 GPS 航向（°）。只是记下来，开局前由 js/startPose.js 检查合不合规再摆车。
    if (m === 'setstart' || m === 'startpose' || m === 'setstartpose') {
      const v = [num(args[0]), num(args[1]), num(args[2])];
      if (v.some(Number.isNaN)) { w('setStart(x, y, 朝向) 要三个数（GPS mm、°）'); return 0; }
      if (state.start) { w('setStart 只能写一次，这一句忽略'); return 0; }
      if (steps.some((st) => st.op !== 'speed')) { w('setStart 要写在程序最前面（车动之前），这一句忽略'); return 0; }
      state.start = { x: v[0], y: v[1], h: v[2], line };
      return 0;
    }

    // ---- 简单写法 ----
    if (m === 'forward' || m === 'backward' || m === 'back') { const v = num(args[0]); if (!Number.isNaN(v)) push({ op: 'drive', mm: (m === 'forward' ? 1 : -1) * distMM(v, args[1] || 'mm', w), async, line }); else w('距离看不懂'); return 0; }
    if (m === 'turnright' || m === 'turnleft') { const v = num(args[0]); if (!Number.isNaN(v)) push({ op: 'turn', deg: (m === 'turnright' ? 1 : -1) * v, async, line }); else w('角度看不懂'); return 0; }
    if (m === 'liftto') { const v = num(args[0]); if (!Number.isNaN(v)) push({ op: 'liftMM', mm: v, async, line }); return 0; }
    if (m === 'clawopen' || m === 'openclaw' || m === 'release') { push({ op: 'claw', open: true, line }); return 0; }
    if (m === 'clawclose' || m === 'closeclaw' || m === 'grab') { push({ op: 'claw', open: false, line }); return 0; }

    if (m === 'setspeed') { const v = num(args[0]); if (!Number.isNaN(v)) push({ op: 'speed', drive: speedFrac(v, args[1]), turn: speedFrac(v, args[1]), line }); return 0; }

    // ---- EZ-Template（PROS）：距离英寸、速度 0–127；pid_turn_set 是绝对航向（开局 = 0）----
    if (m === 'piddriveset') {
      const v = num(args[0]), sp = num(args[1]);
      if (Number.isNaN(v)) { w('距离看不懂，跳过'); return 0; }
      push({ op: 'drive', mm: v * IN, speed: Number.isNaN(sp) ? undefined : Math.min(1, Math.abs(sp) / 127), async: true, line });
      return 0;
    }
    if (m === 'pidturnset' || m === 'pidturnrelativeset' || m === 'pidswingset' || m === 'pidswingrelativeset') {
      const a0 = /swing/.test(m) ? 1 : 0;
      const v = num(args[a0]), sp = num(args[a0 + 1]);
      if (Number.isNaN(v)) { w('角度看不懂，跳过'); return 0; }
      if (/swing/.test(m)) w('swing（单侧转）按原地转近似');
      push({ op: /relative/.test(m) ? 'turn' : 'turnTo', deg: v, speed: Number.isNaN(sp) ? undefined : Math.min(1, Math.abs(sp) / 127), async: true, line });
      return 0;
    }
    if (/^pidwait/.test(m)) { push({ op: 'join', track: 'drive', line }); return 0; }
    if (m === 'pidodomset' || m === 'piddriveexitconditionset' || m === 'pidturnexitconditionset' || m === 'driveimureset' || m === 'drivesensorreset' || m === 'odomxyhset') return 0;

    // ---- okapi（chassis->moveDistance(2_ft) / turnAngle(90_deg)）----
    if (m === 'movedistance' || m === 'movedistanceasync') { const v = num(args[0]); if (!Number.isNaN(v)) push({ op: 'drive', mm: v * IN, async: m.endsWith('async'), line }); return 0; }
    if (m === 'turnangle' || m === 'turnangleasync') { const v = num(args[0]); if (!Number.isNaN(v)) push({ op: 'turn', deg: v, async: m.endsWith('async'), line }); return 0; }
    if (m === 'waituntilsettled') { push({ op: 'join', track: 'drive', line }); return 0; }

    // ---- 陀螺仪 / 底盘设航向：之后的 turnToHeading 以它为准 ----
    if (m === 'setheading' || m === 'setrotation' || m === 'setyaw') {
      const v = num(args[0]);
      if (!Number.isNaN(v) && !role0(obj)) push({ op: 'setHeading', deg: angleDeg(v, args[1]), line });
      return 0;
    }

    // ---- LemLib ----
    if (m === 'setpose') {
      const [x, y, th] = args.map(num);
      if (![x, y].some(Number.isNaN)) state.pose = { x, y, th: Number.isNaN(th) ? 0 : th };
      return 0;
    }
    if (m === 'movetopoint' || m === 'movetopose' || m === 'turntopoint') {
      const x = num(args[0]), y = num(args[1]);
      if (Number.isNaN(x) || Number.isNaN(y)) { w('目标点坐标看不懂，跳过'); return 0; }
      const rel = lemRel(x, y);
      const back = /forwards\s*[=:]\s*false/i.test(call[3]);
      const ms = num(args[m === 'movetopose' ? 3 : 2]), maxSp = opt('maxSpeed');
      push({ op: m === 'turntopoint' ? 'turnToPoint' : 'moveTo', x: rel.x, y: rel.y, back, async: true, line,
        timeout: Number.isNaN(ms) ? undefined : ms, speed: Number.isNaN(maxSp) ? undefined : Math.min(1, Math.abs(maxSp) / 127) });
      if (m === 'movetopose' && args.length >= 3) { const th = num(args[2]); if (!Number.isNaN(th)) push({ op: 'turnTo', deg: th - (state.pose ? state.pose.th : 0), async: true, line }); }
      return 0;
    }
    if (m === 'turntoheading' && (objNs.includes('chassis') || args.length === 2 && !word(args[1]).match(/^(deg|degrees|rad|radians|turns)$/))) {
      const v = num(args[0]), maxSp = opt('maxSpeed');
      if (!Number.isNaN(v)) push({ op: 'turnTo', deg: v - (state.pose ? state.pose.th : 0), async: true, line,
        speed: Number.isNaN(maxSp) ? undefined : Math.min(1, Math.abs(maxSp) / 127) });
      return 0;
    }
    if (m === 'waituntildone') { push({ op: 'join', track: 'drive', line }); return 0; }

    // ---- 底盘（VEXcode Drivetrain / SmartDrive）----
    const isDrive = RE_DRIVE.test(obj) || ['drivefor', 'turnfor', 'turntoheading', 'turntorotation', 'setdrivevelocity', 'setturnvelocity'].includes(m);
    const role = RE_LIFT.test(obj) ? 'lift' : RE_CLAW.test(obj) ? 'claw' : RE_LEFT.test(obj) ? 'left' : RE_RIGHT.test(obj) ? 'right' : null;
    if (isDrive && !role) {
      if (m === 'drivefor') {
        let k = 0, sign = 1;
        if (isDir(word(args[0]))) { sign = dirSign(word(args[0])); k = 1; }
        const v = num(args[k]);
        if (Number.isNaN(v)) { w('距离看不懂，跳过'); return 0; }
        const st = { op: 'drive', mm: sign * distMM(v, args[k + 1], w), async, line };
        if (args[k + 2] !== undefined) { const sp = num(args[k + 2]); if (!Number.isNaN(sp)) st.speed = speedFrac(sp, args[k + 3]); }
        if (kw.velocity) { const sp = num(kw.velocity); if (!Number.isNaN(sp)) st.speed = speedFrac(sp, kw.units_v); }
        push(st);
        return 0;
      }
      if (m === 'turnfor') {
        let k = 0, sign = 1;
        if (isDir(word(args[0]))) { sign = dirSign(word(args[0])); k = 1; }
        const v = num(args[k]);
        if (Number.isNaN(v)) { w('角度看不懂，跳过'); return 0; }
        const st = { op: 'turn', deg: sign * angleDeg(v, args[k + 1]), async, line };
        if (args[k + 2] !== undefined) { const sp = num(args[k + 2]); if (!Number.isNaN(sp)) st.speed = speedFrac(sp, args[k + 3]); }
        push(st);
        return 0;
      }
      if (m === 'turntoheading' || m === 'turntorotation') {
        const v = num(args[0]);
        if (Number.isNaN(v)) { w('角度看不懂，跳过'); return 0; }
        push({ op: 'turnTo', deg: angleDeg(v, args[1]), async, line });
        return 0;
      }
      if (m === 'drive' || m === 'arcade') {
        if (m === 'arcade') { const f = num(args[0]), tn = num(args[1]); if (![f, tn].some(Number.isNaN)) push({ op: 'arcade', fwd: f / 127, turn: tn / 127, speed: 1, line }); return 0; }
        const d = word(args[0]);
        const sp = args[1] !== undefined ? speedFrac(num(args[1]), args[2]) : NaN;
        push({ op: 'arcade', fwd: dirSign(d), turn: 0, speed: Number.isNaN(sp) ? undefined : sp, line });
        return 0;
      }
      if (m === 'turn') {
        const d = word(args[0]);
        const sp = args[1] !== undefined ? speedFrac(num(args[1]), args[2]) : NaN;
        push({ op: 'arcade', fwd: 0, turn: dirSign(d), speed: Number.isNaN(sp) ? undefined : sp, line });
        return 0;
      }
      if (m === 'tank') { const l = num(args[0]), r = num(args[1]); if (![l, r].some(Number.isNaN)) push({ op: 'tank', left: l / 127, right: r / 127, line }); return 0; }
      if (m === 'stop') { push({ op: 'stopDrive', line }); return 0; }
      if (m === 'setdrivevelocity' || (m === 'setvelocity' && isDrive)) { const v = num(args[0]); if (!Number.isNaN(v)) push({ op: 'speed', drive: speedFrac(v, args[1]), line }); return 0; }
      if (m === 'setturnvelocity') { const v = num(args[0]); if (!Number.isNaN(v)) push({ op: 'speed', turn: speedFrac(v, args[1]), line }); return 0; }
      if (NOOP.has(m)) return 0;
      w(`底盘的「${method}」不认识，跳过`);
      return 0;
    }

    // ---- 翻 Toggle 的转臂（tgl / tgr）：spinFor 转多少度、spin 一直转、stop 停 ----
    if (RE_TOG.test(obj) && !isDrive) {
      const side = togSide(obj);
      const d0 = word(args[0]);
      if (m === 'spinfor' || m === 'rotatefor' || m === 'moverelative') {
        let k = 0, sign = 1;
        if (isDir(d0)) { sign = dirSign(d0); k = 1; }
        const v = num(args[k]);
        if (Number.isNaN(v)) { w('转臂转动量看不懂，跳过'); return 0; }
        const sp = num(args[m === 'moverelative' ? 1 : k + 2]);
        push({ op: 'armDeg', side, deg: sign * angleDeg(v, m === 'moverelative' ? 'deg' : args[k + 1]), speed: Number.isNaN(sp) ? undefined : speedFrac(sp, m === 'moverelative' ? 'rpm' : args[k + 3]), async, line });
        return 0;
      }
      if (m === 'spin' || m === 'move' || m === 'movevelocity' || m === 'movevoltage') {
        let dir, sp;
        if (m === 'spin') { const raw = args[1] !== undefined ? num(args[1]) : NaN; dir = (isDir(d0) ? dirSign(d0) : 1) * (raw < 0 ? -1 : 1); sp = Number.isNaN(raw) ? undefined : speedFrac(raw, args[2]); }
        else { const x = num(args[0]); const f = m === 'move' ? x / 127 : m === 'movevoltage' ? x / 12000 : x / 200; dir = Math.sign(f) || 1; sp = Math.min(1, Math.abs(f)); if (!f) { push({ op: 'armStop', side, line }); return 0; } }
        push({ op: 'armOn', side, dir, speed: sp, line });
        return 0;
      }
      if (m === 'stop' || m === 'brake') { push({ op: 'armStop', side, line }); return 0; }
      if (NOOP.has(m) || m === 'setvelocity') return 0;
      w(`转臂的「${method}」不认识（用 spinFor / spin / stop），跳过`);
      return 0;
    }

    // ---- 马达 / 气动（按名字认：升降 / 爪子 / 左右底盘）----
    if (role) {
      const d0 = word(args[0]);
      if (role === 'claw') {
        // 气动：一下就切过去，不用等（后面一般自己 wait）
        if (m === 'set' || m === 'setvalue') { const v = num(args[0]); push({ op: 'claw', open: !v, async: true, line }); return 0; }
        if (m === 'open' || m === 'retract' || m === 'off') { push({ op: 'claw', open: true, async: true, line }); return 0; }
        if (m === 'close' || m === 'extend' || m === 'on' || m === 'toggle') { push({ op: 'claw', open: m === 'toggle' ? null : false, async: true, line }); return 0; }
        if (m === 'spinfor' || m === 'spin' || m === 'spintoposition' || m === 'rotatefor' || m === 'rotateto' || m === 'moveabsolute' || m === 'moverelative' || m === 'move' || m === 'movevelocity' || m === 'movevoltage') {
          let dv;
          if (isDir(d0)) dv = dirSign(d0);
          else { const v = num(args[0]); dv = Number.isNaN(v) ? 1 : v > 0 ? 1 : -1; }
          // 程序里有 openclaw() 这类函数时，按它学到的方向（这个马达正转 = 张开还是夹住）；没有就默认 FORWARD = 夹住
          const od = learned.clawOpen.get(obj);
          const open = od != null ? dv === od : dv < 0;
          // spin = 一直转到 stop（实车是按住按键 / 程序里 spin + wait + stop）：不等它，后面自己 wait
          const st = { op: 'claw', open, line };
          if (m === 'spin' || m === 'move' || m === 'movevelocity' || m === 'movevoltage') st.async = true;
          const last = steps[steps.length - 1];
          if (last && last.op === 'claw' && last.open === open) return 0;   // 两个爪子马达各发一遍同一个动作：只算一次
          push(st);
          return 0;
        }
        if (m === 'stop' || m === 'brake' || NOOP.has(m) || m === 'setvelocity') return 0;
        w(`爪子的「${method}」不认识，跳过`);
        return 0;
      }
      if (role === 'lift') {
        if (m === 'spintoposition' || m === 'rotateto' || m === 'moveabsolute') {
          const v = num(args[0]);
          if (Number.isNaN(v)) { w('升降角度看不懂，跳过'); return 0; }
          const st = { op: 'liftDeg', deg: angleDeg(v, m === 'moveabsolute' ? 'deg' : args[1]), async: async || m === 'moveabsolute', line };
          const sp = num(args[m === 'moveabsolute' ? 1 : 2]);
          if (!Number.isNaN(sp)) st.speed = speedFrac(sp, m === 'moveabsolute' ? 'rpm' : args[3]);
          push(st);
          if (m === 'moveabsolute') w('PROS 的 move_absolute 不等升降到位，后面要等就自己 delay');
          return 0;
        }
        if (m === 'spinfor' || m === 'rotatefor' || m === 'moverelative') {
          let k = 0, sign = 1;
          if (isDir(d0)) { sign = dirSign(d0); k = 1; }
          const v = num(args[k]);
          if (Number.isNaN(v)) { w('升降转动量看不懂，跳过'); return 0; }
          const u = word(args[k + 1]);
          const sp = num(args[m === 'moverelative' ? 1 : k + 2]);
          const speed = Number.isNaN(sp) ? undefined : speedFrac(sp, m === 'moverelative' ? 'rpm' : args[k + 3]);
          if (['msec', 'ms', 'sec', 'seconds', 's'].includes(u)) push({ op: 'liftTime', dir: sign * Math.sign(v || 1), ms: timeMs(Math.abs(v), u), speed, async, line });
          else push({ op: 'liftDegBy', deg: sign * angleDeg(v, m === 'moverelative' ? 'deg' : args[k + 1]), speed, async: async || m === 'moverelative', line });
          return 0;
        }
        if (m === 'spin') {
          const sp = args[1] !== undefined ? speedFrac(num(args[1]), args[2]) : null;
          push({ op: 'liftOn', dir: isDir(d0) ? dirSign(d0) : 1, speed: sp == null || Number.isNaN(sp) ? null : sp, line });
          return 0;
        }
        if (m === 'move' || m === 'movevoltage' || m === 'movevelocity') {
          const v = num(args[0]);
          if (Number.isNaN(v)) { w('升降速度看不懂，跳过'); return 0; }
          const frac = m === 'move' ? v / 127 : m === 'movevoltage' ? v / 12000 : v / 200;
          push(Math.abs(frac) < 0.02 ? { op: 'liftStop', line } : { op: 'liftOn', dir: Math.sign(frac), speed: Math.min(1, Math.abs(frac)), line });
          return 0;
        }
        if (m === 'stop' || m === 'brake') { push({ op: 'liftStop', line }); return 0; }
        if (m === 'setvelocity') { const v = num(args[0]); if (!Number.isNaN(v)) push({ op: 'speed', lift: speedFrac(v, args[1]), line }); return 0; }
        if (NOOP.has(m)) return 0;
        w(`升降的「${method}」不认识，跳过`);
        return 0;
      }
      // 左 / 右底盘马达：spin / move = 一直转（和另一侧合起来就是 tank），stop = 这一侧停
      if (m === 'spin' || m === 'move' || m === 'movevoltage' || m === 'movevelocity') {
        let v;
        if (m === 'spin') {
          const raw = args[1] !== undefined ? num(args[1]) : NaN;
          const sp = args[1] !== undefined ? speedFrac(raw, args[2]) : 0.5;
          v = (isDir(d0) ? dirSign(d0) : 1) * (Number.isNaN(sp) ? 0.5 : sp) * (raw < 0 ? -1 : 1);
        } else { const x = num(args[0]); v = m === 'move' ? x / 127 : m === 'movevoltage' ? x / 12000 : x / 200; }
        if (Number.isNaN(v)) { w('速度看不懂，跳过'); return 0; }
        push({ op: 'side', side: role, v: Math.max(-1, Math.min(1, v * learned.side[role])), line });
        return 0;
      }
      if (m === 'stop' || m === 'brake') { push({ op: 'side', side: role, v: 0, line }); return 0; }
      if (m === 'spinfor' || m === 'rotatefor' || m === 'moverelative') {
        let k = 0, sign = 1;
        if (isDir(d0)) { sign = dirSign(d0); k = 1; }
        const v = num(args[k]);
        if (Number.isNaN(v)) { w('转动量看不懂，跳过'); return 0; }
        const unitArg = m === 'moverelative' ? 'deg' : args[k + 1];
        const mm = sign * angleDeg(v, unitArg) * mmPerMotorDeg() * learned.side[role];
        const spRaw = num(args[m === 'moverelative' ? 1 : k + 2]);
        const speed = Number.isNaN(spRaw) ? undefined : speedFrac(spRaw, m === 'moverelative' ? 'rpm' : args[k + 3]);
        if (!pendingSide) pendingSide = { left: null, right: null, line, speed, async: true };
        pendingSide[role] = mm;
        if (speed !== undefined) pendingSide.speed = pendingSide.speed === undefined ? speed : Math.min(pendingSide.speed, speed);
        if (!async) { pendingSide.async = false; flushSide(); }
        return 0;
      }
      if (NOOP.has(m) || m === 'setvelocity') return 0;
      w(`底盘马达的「${method}」不认识，跳过`);
      return 0;
    }

    if (NOOP.has(m) || NOOP.has(obj)) return 0;
    if (/^(motor|pros|lemlib|vex|brain|controller|master|competition|screen)$/.test(obj) || objNs.includes('screen') || objNs.includes('brain')) return 0;
    w(`「${t.slice(0, 50)}」不认识（设备名要带 lift / arm、claw / clamp、left / right、drivetrain / chassis 之类的字样才认得出是谁），跳过`);
    return 0;
  }

  /** LemLib 坐标（英寸，+y 前、+x 右，setPose 定原点和朝向）→ 相对开局位姿的毫米 */
  function lemRel(x, y) {
    const p = state.pose || { x: 0, y: 0, th: 0 };
    const dx = x - p.x, dy = y - p.y, th = p.th * Math.PI / 180;
    // setPose 说「车现在朝 th」：把目标转到车自己的坐标（前 = +y、右 = +x）
    return { x: (dx * Math.cos(th) - dy * Math.sin(th)) * IN, y: (dx * Math.sin(th) + dy * Math.cos(th)) * IN };
  }

  // 全局 / 类字段里的数值常量（const int DRIVE_SPEED = 110; 之类），不管写在函数前面还是后面
  for (let pass = 0; pass < 2; pass++) for (const g of globals) assign(g.text.trim().replace(/;$/, ''), env);
  if (entry) {
    depth++;
    runList(entry.body, env);
    flushSide();
  } else {
    runList(topLevel, env);
    flushSide();
    if (funcs.size && !steps.length) warnings.push({ line: 1, text: '没找到 autonomous() / auton() / main()，也没有顶层语句' });
  }
  warnings.sort((a, b) => a.line - b.line);
  return { steps, warnings, entry: entry ? entry.name : null, ok: steps.length > 0, start: state.start || null };
}

/** 各语言的示例程序（编辑器「插入示例」） */
const EXAMPLES = {
  python: `# VEXcode V5 Python：在 autonomous() 里写自动程序
def autonomous():
    drivetrain.set_drive_velocity(60, PERCENT)
    lift_motor.spin_to_position(150, DEGREES)      # 升降先抬一点
    drivetrain.drive_for(FORWARD, 600, MM)
    claw_motor.spin_for(FORWARD, 90, DEGREES)       # 夹住（FORWARD = 夹）
    lift_motor.spin_to_position(420, DEGREES, wait=False)   # 一边升一边转
    drivetrain.turn_for(RIGHT, 90, DEGREES)
    drivetrain.drive_for(FORWARD, 450, MM)
    claw_motor.spin_for(REVERSE, 90, DEGREES)       # 松开
    wait(300, MSEC)
    drivetrain.drive_for(REVERSE, 200, MM)
`,
  cpp: `// VEXcode V5 C++：在 autonomous() 里写自动程序
void autonomous(void) {
  Drivetrain.setDriveVelocity(60, percent);
  LiftMotor.spinToPosition(150, degrees);            // 升降先抬一点
  Drivetrain.driveFor(forward, 600, mm);
  ClawMotor.spinFor(forward, 90, degrees);           // 夹住（forward = 夹）
  LiftMotor.spinToPosition(420, degrees, false);     // 一边升一边转
  Drivetrain.turnFor(right, 90, degrees);
  Drivetrain.driveFor(forward, 450, mm);
  ClawMotor.spinFor(reverse, 90, degrees);           // 松开
  wait(300, msec);
  Drivetrain.driveFor(reverse, 200, mm);
}
`,
  java: `// Java（和 VEXcode 同一套 API）：在 autonomous() 里写自动程序
public void autonomous() {
    drivetrain.setDriveVelocity(60, VelocityUnits.PERCENT);
    liftMotor.spinToPosition(150, RotationUnits.DEGREES);           // 升降先抬一点
    drivetrain.driveFor(Direction.FORWARD, 600, DistanceUnits.MM);
    clawMotor.spinFor(Direction.FORWARD, 90, RotationUnits.DEGREES);  // 夹住（FORWARD = 夹）
    liftMotor.spinToPosition(420, RotationUnits.DEGREES, false);    // 一边升一边转
    drivetrain.turnFor(TurnType.RIGHT, 90, RotationUnits.DEGREES);
    drivetrain.driveFor(Direction.FORWARD, 450, DistanceUnits.MM);
    clawMotor.spinFor(Direction.REVERSE, 90, RotationUnits.DEGREES);  // 松开
    Thread.sleep(300);
    drivetrain.driveFor(Direction.REVERSE, 200, DistanceUnits.MM);
}
`,
};

return { LANGS, translate, EXAMPLES, stripComments, evalExpr, parseC, splitArgs, matchParen };
});
