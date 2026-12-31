// 屏幕遥控器（SPEC 9.4）：屏幕底部画一个双摇杆遥控器，实时同步玩家的操作
// ---------------------------------------------------------------
// 外观：通用的简化双摇杆遥控器（不用任何品牌 Logo / 商标，不照搬实物的工业设计细节），按键名称和布局按 V5 遥控器：
//   顶部 L1 / L2 / R1 / R2，左侧十字键 ↑ ↓ ← →，右侧 X（上）/ A（右）/ B（下）/ Y（左），左右两个摇杆，中间一块小屏幕。
// 同步：
//   - 手柄：直接显示两个摇杆的实际位置（X、Y 都显示）和按下的键；
//   - 键盘 / 手机：换算成「在真遥控器上等效要怎么推、按哪个键」（input.js → padView），旁边标「键盘 → 等效摇杆」；
//     队伍的车是 arcade：左摇杆前后、右摇杆转向，所以键盘前后显示在左摇杆 Y、转向显示在右摇杆 X；
//     按键按当前手柄键位点亮（升降 R2 / L2、转臂 R1 / L1、爪子 A …），改了手柄键位跟着变；按一下的键亮 0.2 秒。
//   - 小屏幕：比赛剩余时间、当前阶段、本车爪子高度（英寸）。自动阶段整体变暗，显示 AUTO。
// 布局：1P 底部居中（设置里可改左下 / 右下）；2P 分屏时各在自己那半屏的底部，带 P1 / P2 标签和联盟色边框。
// 性能：只在数值变化时改 transform / class / 文字，不进 3D 渲染。

// 依赖：js/i18n.js
VEX.define("js/controllerOverlay.js", ["js/i18n.js"], function () {
'use strict';
const { t, addStrings } = VEX.req("js/i18n.js");

addStrings({
  zh: { 'pad.kbEq': '键盘 → 等效摇杆', 'pad.touchEq': '手机 → 等效摇杆', 'pad.auto': 'AUTO', 'pad.lift': '爪高' },
  en: { 'pad.kbEq': 'Keyboard → equivalent sticks', 'pad.touchEq': 'Touch → equivalent sticks', 'pad.auto': 'AUTO', 'pad.lift': 'Claw' },
});

const NS = 'http://www.w3.org/2000/svg';
const W = 320, H = 168;
const STICK_R = 26, KNOB_R = 13;

function svg(tag, attrs, parent) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}

/** 一个遥控器（每个玩家一个） */
function createPad(parent, n) {
  const root = document.createElement('div');
  root.className = 'ctl-pad hidden';
  const tag = document.createElement('div');
  tag.className = 'ctl-tag';
  tag.textContent = 'P' + n;
  const eq = document.createElement('div');
  eq.className = 'ctl-eq';
  const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'ctl-svg' });
  root.append(tag, s, eq);
  parent.appendChild(root);

  // 机身：两边握把 + 中间一条，圆角
  svg('path', { class: 'ctl-body', d: `M60 26 H260 Q300 26 308 70 L314 120 Q318 156 286 158 Q262 160 246 134 L232 112 H88 L74 134 Q58 160 34 158 Q2 156 6 120 L12 70 Q20 26 60 26 Z` }, s);
  // 肩键：L2 在外上、L1 在内下（真遥控器上 L1 靠前、L2 在后，这里按「上排 L2 / 下排 L1」排开，标了名字）
  const btn = {};
  const shoulder = (name, x, y, w) => {
    const g = svg('g', { class: 'ctl-btn' }, s);
    svg('rect', { x, y, width: w, height: 12, rx: 6 }, g);
    const tx = svg('text', { x: x + w / 2, y: y + 9, 'text-anchor': 'middle', class: 'ctl-lbl' }, g);
    tx.textContent = name;
    return g;
  };
  btn[6] = shoulder('L2', 44, 2, 58);
  btn[4] = shoulder('L1', 52, 15, 58);
  btn[7] = shoulder('R2', 218, 2, 58);
  btn[5] = shoulder('R1', 210, 15, 58);
  // 十字键（左边）和 X / A / B / Y（右边）
  const round = (name, cx, cy, r = 9) => {
    const g = svg('g', { class: 'ctl-btn' }, s);
    svg('circle', { cx, cy, r }, g);
    const tx = svg('text', { x: cx, y: cy + 3.5, 'text-anchor': 'middle', class: 'ctl-lbl' }, g);
    tx.textContent = name;
    return g;
  };
  const dpad = (name, cx, cy) => {
    const g = svg('g', { class: 'ctl-btn' }, s);
    svg('rect', { x: cx - 8, y: cy - 8, width: 16, height: 16, rx: 3 }, g);
    const tx = svg('text', { x: cx, y: cy + 3.5, 'text-anchor': 'middle', class: 'ctl-lbl' }, g);
    tx.textContent = name;
    return g;
  };
  btn[12] = dpad('↑', 62, 48);
  btn[13] = dpad('↓', 62, 80);
  btn[14] = dpad('←', 46, 64);
  btn[15] = dpad('→', 78, 64);
  btn[2] = round('X', 258, 48);
  btn[0] = round('A', 276, 64);
  btn[1] = round('B', 258, 80);
  btn[3] = round('Y', 240, 64);
  // 两个摇杆
  const stick = (cx, cy) => {
    svg('circle', { cx, cy, r: STICK_R, class: 'ctl-stick-base' }, s);
    const k = svg('circle', { cx, cy, r: KNOB_R, class: 'ctl-knob' }, s);
    return k;
  };
  const knobL = stick(104, 118), knobR = stick(216, 118);
  // 中间的小屏幕
  svg('rect', { x: 124, y: 38, width: 72, height: 48, rx: 4, class: 'ctl-screen' }, s);
  const l1 = svg('text', { x: 160, y: 55, 'text-anchor': 'middle', class: 'ctl-scr big' }, s);
  const l2 = svg('text', { x: 160, y: 68, 'text-anchor': 'middle', class: 'ctl-scr' }, s);
  const l3 = svg('text', { x: 160, y: 80, 'text-anchor': 'middle', class: 'ctl-scr' }, s);

  const last = { ax: new Float32Array(4).fill(NaN), bt: new Uint8Array(17).fill(2), l1: null, l2: null, l3: null, kind: null, cls: null };
  const view = { kind: 'keyboard', axes: new Float32Array(4), buttons: new Uint8Array(17) };
  const R = STICK_R - KNOB_R + 2;
  return {
    root, view,
    /** info：{ alliance, clock, phase, liftIn, auto, show } */
    update(info) {
      const ax = view.axes, bt = view.buttons;
      if (ax[0] !== last.ax[0] || ax[1] !== last.ax[1]) { knobL.setAttribute('transform', `translate(${(ax[0] * R).toFixed(1)} ${(ax[1] * R).toFixed(1)})`); last.ax[0] = ax[0]; last.ax[1] = ax[1]; }
      if (ax[2] !== last.ax[2] || ax[3] !== last.ax[3]) { knobR.setAttribute('transform', `translate(${(ax[2] * R).toFixed(1)} ${(ax[3] * R).toFixed(1)})`); last.ax[2] = ax[2]; last.ax[3] = ax[3]; }
      for (const i in btn) { const v = bt[i] ? 1 : 0; if (v !== last.bt[i]) { btn[i].classList.toggle('on', !!v); last.bt[i] = v; } }
      const a = info.auto ? t('pad.auto') : info.clock || '';
      if (a !== last.l1) { l1.textContent = a; last.l1 = a; }
      const b = info.phase || '';
      if (b !== last.l2) { l2.textContent = b; last.l2 = b; }
      const c = info.liftIn != null ? `${t('pad.lift')} ${info.liftIn.toFixed(1)}"` : '';
      if (c !== last.l3) { l3.textContent = c; last.l3 = c; }
      const k = view.kind === 'gamepad' ? '' : view.kind === 'touch' ? t('pad.touchEq') : t('pad.kbEq');
      if (k !== last.kind) { eq.textContent = k; eq.classList.toggle('hidden', !k); last.kind = k; }
      const cls = 'ctl-pad p' + n + ' ' + (info.alliance || 'red') + (info.auto ? ' auto' : '') + (info.show ? '' : ' hidden');
      if (cls !== last.cls) { root.className = cls; last.cls = cls; }
    },
    hide() { if (last.cls && last.cls.indexOf('hidden') < 0) { root.classList.add('hidden'); last.cls += ' hidden'; } },
  };
}

/**
 * 屏幕遥控器层。opts：controls.overlay（{ show: null 自动 / true / false, scale, opacity, pos: 'center' | 'left' | 'right' }）
 * 返回 { pads: [P1, P2], applyOpts(o), setMode(mode) }
 *   mode：'single'（1P）/ 'split-h'（左右分屏）/ 'split-v'（上下分屏）
 */
function createControllerOverlay(uiRoot, opts) {
  const layer = document.createElement('div');
  layer.className = 'ctl-layer';
  uiRoot.appendChild(layer);
  const pads = [createPad(layer, 1), createPad(layer, 2)];
  const api = {
    pads, layer,
    applyOpts(o) {
      const sc = Math.max(0.5, Math.min(1.8, +o.scale || 1));
      layer.style.setProperty('--ctl-scale', sc);
      layer.style.setProperty('--ctl-opacity', Math.max(0.2, Math.min(1, o.opacity == null ? 0.85 : +o.opacity)));
      layer.dataset.pos = o.pos === 'left' || o.pos === 'right' ? o.pos : 'center';
    },
    setMode(mode) { layer.dataset.mode = mode; },
  };
  api.applyOpts(opts || {});
  api.setMode('single');
  return api;
}

/** 遥控器默认显示吗：手机（虚拟按键本身就是遥控器）默认不显示，电脑默认显示（SPEC 9.3） */
function overlayDefaultShow() {
  try { return !(window.matchMedia && window.matchMedia('(pointer: coarse)').matches); } catch (e) { return true; }
}

return { createControllerOverlay, overlayDefaultShow };
});
