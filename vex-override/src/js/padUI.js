// 手柄操作界面（队伍要求：完美适配手柄 —— 摇杆上下选中、A 确认、B 取消）
// ---------------------------------------------------------------
// 比赛里手柄是用来开车的，所以这里只在「界面拿着手柄」的时候接管：主菜单、暂停菜单、
// 任何打开着的模态框 / 抽屉。接管期间 input.js 里那几个 Input 会被设成 uiOnly（不开车，只更新按键状态）。
//
// 操作（不可重绑，配置在 controls.config.js → gamepad.uiConfirm / uiCancel）：
//   左摇杆 ↑↓ / 十字键 ↑↓ → 上一个 / 下一个可选项（按 DOM 顺序，跳过看不见和禁用的）
//   左摇杆 ←→ / 十字键 ←→ → 滑块加减、分段按钮 / 选项卡左右切换、下拉框换值
//   A（按钮 0）→ 点一下选中的东西；B（按钮 1）→ 关掉最上面那一层（等于 Esc）
//   Start / Back 仍然走原来的暂停 / 视角（Input 自己处理，这里不碰）
// 选中的元素加 .pad-focus（样式在 style.css），没有选中项时自动选第一个。
//
// 只用一个手柄驱动界面（谁按谁控制）：双人对战里两个手柄都能操作菜单，不冲突。

// 依赖：（无）
VEX.define("js/padUI.js", [], function () {
'use strict';

const AXIS_DEAD = 0.55;       // 摇杆推到多少算一次「按下」
const REPEAT_FIRST = 420;     // 按住时第一次重复的延迟（ms）
const REPEAT_NEXT = 110;      // 之后每次重复的间隔（ms）
const DPAD = { up: 12, down: 13, left: 14, right: 15 };

const FOCUSABLE = 'button:not([disabled]), select, input[type="range"], input[type="checkbox"], input[type="text"], textarea, [tabindex]:not([tabindex="-1"])';

function visible(e) {
  if (!e || e.disabled) return false;
  if (e.closest('.hidden')) return false;
  const r = e.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

/**
 * 界面手柄导航。
 * ctx：{
 *   layers() → [HTMLElement]（从上到下的界面层；第一个非空的就是当前可操作的那一层）,
 *   cancel() → 关掉最上面一层（等于按 Esc），返回 true 表示处理了,
 *   active() → 现在要不要接管（主菜单 / 有面板打开 / 暂停）,
 *   pads() → [Gamepad]（要轮询的手柄）,
 *   controls（controls.config 里的那份，取 gamepad.uiConfirm / uiCancel）
 * }
 */
function createPadUI(ctx) {
  const prev = new Map();            // 手柄 index → 上一帧的按键 / 轴状态
  let holdT = 0, holdDir = 0;        // 方向键按住的重复计时
  let on = false;
  let cur = null;                    // 当前选中的元素

  const layerOf = () => {
    for (const l of ctx.layers()) if (l && visible(l)) return l;
    return null;
  };
  // 设置面板的一行（.opt）是一个整体：行里的滑块等子元素不单独选中，左右键直接改这一行的值
  const itemsIn = (layer) => (layer ? [...layer.querySelectorAll(FOCUSABLE)]
    .filter((e) => visible(e) && !e.hasAttribute('data-padskip') && (e.classList.contains('opt') || !e.closest('.opt'))) : []);

  function setFocus(e) {
    if (cur && cur !== e) cur.classList.remove('pad-focus');
    cur = e || null;
    if (!cur) return;
    cur.classList.add('pad-focus');
    try { cur.focus({ preventScroll: true }); } catch (err) { /* 有的元素不能 focus */ }
    if (cur.scrollIntoView) cur.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function move(dir) {
    const layer = layerOf();
    const items = itemsIn(layer);
    if (!items.length) { setFocus(null); return; }
    let i = cur ? items.indexOf(cur) : -1;
    if (i < 0) i = dir > 0 ? -1 : 0;
    setFocus(items[(i + dir + items.length) % items.length]);
  }

  /** 左右：滑块 / 下拉 / 分段按钮（同一组里的上一个、下一个） */
  function sideways(dir) {
    const e = cur;
    if (!e) { move(dir); return; }
    if (e._step) { e._step(dir); return; }                               // 设置行：◀ ▶
    if (e.tagName === 'INPUT' && e.type === 'range') {
      const step = +e.step || 1, min = +e.min || 0, max = e.max === '' ? 100 : +e.max;
      e.value = Math.max(min, Math.min(max, (+e.value) + step * dir));
      e.dispatchEvent(new Event('input', { bubbles: true }));
      e.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
    if (e.tagName === 'SELECT') {
      const n = e.options.length;
      if (!n) return;
      e.selectedIndex = Math.max(0, Math.min(n - 1, e.selectedIndex + dir));
      e.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
    // 分段按钮 / 选项卡 / 网格：在同一个父节点里的按钮之间走
    const group = e.parentElement && e.parentElement.closest('.seg, .tabs, .speed, .pm-grid, .lang-seg, .cards, .row');
    if (group) {
      const sibs = [...group.querySelectorAll('button, select, input')].filter(visible);
      const i = sibs.indexOf(e);
      if (i >= 0 && sibs.length > 1) { setFocus(sibs[(i + dir + sibs.length) % sibs.length]); return; }
    }
    move(dir);
  }

  function confirm() {
    const e = cur;
    if (!e) { move(1); return; }
    if (e._activate) { e._activate(); return; }                          // 设置行：A = 下一档 / 执行
    if (e.tagName === 'INPUT' && e.type === 'checkbox') { e.checked = !e.checked; e.dispatchEvent(new Event('change', { bubbles: true })); return; }
    if (e.tagName === 'INPUT' && e.type === 'range') return;           // 滑块用左右
    e.click();
    // 点完之后这一层可能换了（打开了别的面板）：重新选第一个
    setTimeout(() => { if (!cur || !visible(cur) || !itemsIn(layerOf()).includes(cur)) { cur = null; move(1); } }, 60);
  }

  /** 每帧调用 */
  function poll(now) {
    const want = ctx.active();
    if (want !== on) {
      on = want;
      if (!on) setFocus(null);
      else { cur = null; }
    }
    if (!on) return;
    const pads = ctx.pads();
    if (!pads.length) return;
    const g = ctx.controls.gamepad;
    let dir = 0, side = 0, aDown = false, bDown = false, tab = 0;
    for (const p of pads) {
      if (!p) continue;
      let st = prev.get(p.index);
      if (!st) prev.set(p.index, (st = { a: 0, b: 0, up: 0, down: 0, left: 0, right: 0, lb: 0, rb: 0 }));
      const ax = p.axes[0] || 0, ay = p.axes[1] || 0;
      const btn = (i) => { const b = p.buttons[i]; return !!b && (b.pressed || b.value > 0.5); };
      const anyOf = (list, d) => (Array.isArray(list) ? list : [list]).some((i) => btn(i)) || d;
      const up = anyOf(DPAD.up, ay < -AXIS_DEAD), down = anyOf(DPAD.down, ay > AXIS_DEAD);
      const left = anyOf(DPAD.left, ax < -AXIS_DEAD), right = anyOf(DPAD.right, ax > AXIS_DEAD);
      const a = (g.uiConfirm || [0]).some(btn), b = (g.uiCancel || [1]).some(btn);
      if (up && !st.up) dir = -1;
      if (down && !st.down) dir = 1;
      if (left && !st.left) side = -1;
      if (right && !st.right) side = 1;
      if (a && !st.a) aDown = true;
      if (b && !st.b) bDown = true;
      const lb = btn(4), rb = btn(5);
      if (lb && !st.lb) tab = -1;
      if (rb && !st.rb) tab = 1;
      st.lb = lb ? 1 : 0; st.rb = rb ? 1 : 0;
      // 按住时自动重复
      const heldDir = down ? 1 : up ? -1 : right ? 2 : left ? -2 : 0;
      if (heldDir && heldDir === holdDir) {
        if (now - holdT > (st.rep ? REPEAT_NEXT : REPEAT_FIRST)) { holdT = now; st.rep = true; if (Math.abs(heldDir) === 1) dir = heldDir; else side = heldDir / 2; }
      } else if (heldDir) { holdDir = heldDir; holdT = now; st.rep = false; } else if (holdDir && !heldDir) { holdDir = 0; st.rep = false; }
      st.up = up ? 1 : 0; st.down = down ? 1 : 0; st.left = left ? 1 : 0; st.right = right ? 1 : 0; st.a = a ? 1 : 0; st.b = b ? 1 : 0;
    }
    if (tab) {
      const layer = layerOf();
      const host = layer && (layer._tabStep ? layer : layer.querySelector('[data-tabstep]'));
      if (host && host._tabStep) {
        host._tabStep(tab);
        cur = null;
        const first = itemsIn(layer).find((e) => e.classList.contains('opt'));
        if (first) setFocus(first); else move(1);
      }
    }
    if (dir) move(dir);
    if (side) sideways(side);
    if (aDown) confirm();
    if (bDown) { setFocus(null); ctx.cancel(); }
  }

  return { poll, get focused() { return cur; }, clear: () => setFocus(null) };
}
return { createPadUI };
});
