// 手机虚拟摇杆和按键（SPEC 9.2、9.3）
// ---------------------------------------------------------------
// - 左下竖向虚拟摇杆：前进 / 后退；右下横向虚拟摇杆：左转 / 右转；推多少给多少（模拟量），在 input.js 里换算成左右轮组输出。
//   （按队伍要求替代 SPEC 9.2 的两个竖向 tank 摇杆）
// - 只在「操控方式 = 手机」时显示（设置里切换；键盘 / 手柄模式隐藏这些虚拟按键）
// - 左上两个按钮：升降 上 / 下（长按）；右上：钩爪开合（按一下切换开 / 合）
// - 顶部中间：装填状态（按一下换下一个：1 → 2 → 3 → 4，见 controls.config.js → LOAD_MODES）
// - 右上角小按钮：切换视角；左上角小按钮：暂停
// - 多点触控：每个控件用 Pointer Events 各自捕获自己的手指，两个摇杆和按钮可同时按
// - 大小和透明度可调（controls.touch.scale / opacity，存 localStorage）

// 依赖：js/ui.js、js/i18n.js
VEX.define("js/touchControls.js", ["js/ui.js", "js/i18n.js"], function () {
'use strict';
const { el, tx } = VEX.req("js/ui.js");
const { t } = VEX.req("js/i18n.js");

class TouchControls {
  constructor(uiRoot, input, controls, onAction) {
    this.input = input;
    this.controls = controls;
    this.onAction = onAction;
    this.root = el('div', 'touch-layer hidden');
    uiRoot.appendChild(this.root);
    this._build();
    this.apply();
    this.setVisible(currentDevice(controls) === 'touch');
  }

  _build() {
    const r = this.root;
    // 左：竖向（前后）；右：横向（转向）
    this.leftStick = this._stick('left', 'tc.leftStick', false);
    this.rightStick = this._stick('right horizontal', 'tc.rightStick', true);
    r.append(this.leftStick.el, this.rightStick.el);
    // 左上：暂停（小）+ 升降两个
    const tl = el('div', 'tc-group tl');
    tl.append(this._small('⏸', 'pause'), this._hold('▲', 'liftUp', 'tc.liftUp'), this._hold('▼', 'liftDown', 'tc.liftDown'));
    // 右上：钩爪开合（按一下切换）+ 视角（小）
    const tr = el('div', 'tc-group tr');
    tr.append(this._tap('✊', 'clawToggle', 'tc.clawToggle'), this._small('🎥', 'view'));
    // 顶部中间：装填状态（按一下换下一个，1 → 2 → 3 → 4 → 1）+ 一键扶正（车身）+ 扶正元素
    const tc = el('div', 'tc-group tc');
    tc.append(this._loadBtn(), this._tap('🔄', 'upright', 'tc.upright'), this._tap('⬆', 'uprightEls', 'tc.uprightEls'));
    r.append(tl, tr, tc);
  }

  // 单轴摇杆：竖向只取竖直分量（向上 = +1），横向只取水平分量（向右 = +1）
  _stick(cls, labelKey, horizontal) {
    const knob = el('div', 'tc-knob');
    const track = el('div', 'tc-stick ' + cls, { title: t(labelKey) }, [el('div', 'tc-rail'), knob]);
    const s = { el: track, id: -1, value: 0 };
    const upd = (e) => {
      const rect = track.getBoundingClientRect();
      if (horizontal) {
        const half = rect.width / 2 - knob.offsetWidth / 2;
        let dx = e.clientX - (rect.left + rect.width / 2);
        if (dx > half) dx = half; if (dx < -half) dx = -half;
        s.value = half > 0 ? dx / half : 0;
        knob.style.transform = `translate(calc(-50% + ${dx}px), -50%)`;
      } else {
        const half = rect.height / 2 - knob.offsetHeight / 2;
        let dy = e.clientY - (rect.top + rect.height / 2);
        if (dy > half) dy = half; if (dy < -half) dy = -half;
        s.value = half > 0 ? -dy / half : 0;
        knob.style.transform = `translate(-50%, calc(-50% + ${dy}px))`;
      }
      this._write();
    };
    track.addEventListener('pointerdown', (e) => {
      if (s.id !== -1) return;
      s.id = e.pointerId;
      try { track.setPointerCapture(e.pointerId); } catch (err) { /* 合成事件没有真实指针 */ }
      upd(e);
      e.preventDefault();
    });
    track.addEventListener('pointermove', (e) => { if (e.pointerId === s.id) upd(e); });
    const end = (e) => {
      if (e.pointerId !== s.id) return;
      s.id = -1; s.value = 0;
      knob.style.transform = 'translate(-50%, -50%)';
      this._write();
    };
    track.addEventListener('pointerup', end);
    track.addEventListener('pointercancel', end);
    track.addEventListener('lostpointercapture', end);
    return s;
  }

  // 按住型按钮（升降）
  _hold(glyph, action, labelKey) {
    const b = el('div', 'tc-btn', { title: t(labelKey) }, [el('b', null, { text: glyph }), el('small', null, null, [tx(labelKey)])]);
    let id = -1;
    b.addEventListener('pointerdown', (e) => {
      id = e.pointerId; try { b.setPointerCapture(id); } catch (err) { /* 同上 */ } b.classList.add('on');
      if (action === 'liftUp') this.input.touch.liftUp = true; else this.input.touch.liftDown = true;
      this.input._merge();
      e.preventDefault();
    });
    const end = (e) => {
      if (e.pointerId !== id) return;
      id = -1; b.classList.remove('on');
      if (action === 'liftUp') this.input.touch.liftUp = false; else this.input.touch.liftDown = false;
      this.input._merge();
    };
    b.addEventListener('pointerup', end);
    b.addEventListener('pointercancel', end);
    b.addEventListener('lostpointercapture', end);
    return b;
  }

  // 按一下型按钮（钩爪、装填）
  _tap(glyph, action, labelKey, extra) {
    const b = el('div', 'tc-btn' + (extra ? ' ' + extra : ''), { title: t(labelKey) }, [el('b', null, { text: glyph }), el('small', null, null, [tx(labelKey)])]);
    b.addEventListener('pointerdown', (e) => {
      b.classList.add('on');
      this.input._press(action);
      e.preventDefault();
    });
    const off = () => b.classList.remove('on');
    b.addEventListener('pointerup', off);
    b.addEventListener('pointercancel', off);
    return b;
  }

  // 装填状态：手机上按一下换下一个（1 → 2 → 3 → 4 → 1），屏幕上会弹出四种样式的图示
  _loadBtn() {
    const num = el('b', null, { text: '1' });
    const b = el('div', 'tc-btn', { title: t('tc.loadMode') }, [num, el('small', null, null, [tx('tc.loadMode')])]);
    b.addEventListener('pointerdown', (e) => {
      b.classList.add('on');
      const next = ((this.input.state.loadMode + 1) % 4) + 1;
      this.input._press('load' + next);
      num.textContent = String(next);
      e.preventDefault();
    });
    const off = () => b.classList.remove('on');
    b.addEventListener('pointerup', off);
    b.addEventListener('pointercancel', off);
    return b;
  }

  // 角落小按钮（视角、暂停）
  _small(glyph, action) {
    const b = el('div', 'tc-small', { text: glyph });
    b.addEventListener('pointerdown', (e) => { if (this.onAction) this.onAction(action); e.preventDefault(); });
    return b;
  }

  _write() {
    this.input.touch.fwd = this.leftStick.value;
    this.input.touch.turn = this.rightStick.value;
    this.input._merge();
  }

  /** 应用大小 / 透明度设置 */
  apply() {
    const c = this.controls.touch;
    this.root.style.setProperty('--tc-scale', String(c.scale));
    this.root.style.setProperty('--tc-opacity', String(c.opacity));
    document.body.style.setProperty('--tc-scale', String(c.scale)); // HUD 按按键大小让出顶部空间
  }

  setVisible(v) {
    this.visible = v;
    this.root.classList.toggle('hidden', !v);
    document.body.classList.toggle('touch-mode', v);
  }
}

/** 当前操控方式：设置里选的；没选过时触屏设备为手机，否则键盘 */
function currentDevice(controls) {
  if (controls.device) return controls.device;
  const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  return coarse || 'ontouchstart' in window ? 'touch' : 'keyboard';
}

/** 9.3：锁定横屏、全屏（需要用户手势触发） */
async function enterFullscreenLandscape() {
  try {
    const de = document.documentElement;
    if (!document.fullscreenElement && de.requestFullscreen) await de.requestFullscreen({ navigationUI: 'hide' });
  } catch (e) { /* 浏览器不支持时忽略 */ }
  try {
    if (screen.orientation && screen.orientation.lock) await screen.orientation.lock('landscape');
  } catch (e) { /* iOS Safari 等不支持锁定，改为显示“请横屏”提示 */ }
}
return { TouchControls, currentDevice, enterFullscreenLandscape };
});
