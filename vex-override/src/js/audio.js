// 音效（SPEC 15.3）：比赛音效用 VEX Tournament Manager 的真实录音；电机、碰撞用 Web Audio 按物理状态现场合成
// ---------------------------------------------------------------
// - 比赛音效（开始 / 时间到 / Endgame 警告 / 暂停 / 中止）：js/sounds.js 里内嵌的 wav（来源、版权见 assets/sounds/vex-tm/SOURCE.md），
//   第一次用户手势后解码；还没解码好（或解码失败）时退回合成的提示音。
// - 电机：每辆车 3 组「V5 智能马达」声音 —— 左侧轮组、右侧轮组、升降。音高、音量跟转速走（齿轮啮合的啸叫 + 谐波 +
//   一点齿轮摩擦噪声 + 转子转动的抖动），推不动（指令大、转速低）时加一层低沉的「憋劲」嗡声。
//   assets/sounds/custom/ 里放了自己录的 motor.wav / lift.wav 时改用录音（循环播放，播放速率跟转速走）。
// - 碰撞：Worker 报来的撞击（刚体速度突变），按材质合成 —— 塑料（Pin / Cup）清脆的「嗒」、车身金属的「哐」、Toggle 的闷响；
//   音量跟撞击速度走，左右声道按撞击点相对镜头的位置摆。
// 总音量、电机音量、碰撞音量分开可调，存 localStorage。浏览器要求第一次用户手势后才能出声（main.js 挂了 unlock）。

// 依赖：js/sounds.js
VEX.define("js/audio.js", ["js/sounds.js"], function () {
'use strict';
const SOUNDS = VEX.req("js/sounds.js");
const KEY = 'vexsim.audio.v1';

let ctx = null;
let master = null, motorBus = null, sfxBus = null;
const state = { enabled: true, volume: 0.6, motor: 0.55, impact: 0.7 };

try {
  const v = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (v) {
    if (typeof v.enabled === 'boolean') state.enabled = v.enabled;
    for (const k of ['volume', 'motor', 'impact']) if (typeof v[k] === 'number') state[k] = Math.max(0, Math.min(1, v[k]));
  }
} catch (e) { /* localStorage 不可用时用默认值 */ }

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* 忽略 */ }
}

/** 惰性建 AudioContext（用户手势之前建出来会是 suspended 状态）+ 三条总线：总音量 ← 电机 / 碰撞 */
function ensure() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = state.enabled ? state.volume : 0;
  // 总线末端加一个压限，碰撞声扎堆时不会爆音
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -10; comp.knee.value = 8; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.15;
  master.connect(comp); comp.connect(ctx.destination);
  motorBus = ctx.createGain(); motorBus.gain.value = state.motor; motorBus.connect(master);
  sfxBus = ctx.createGain(); sfxBus.gain.value = state.impact; sfxBus.connect(master);
  return ctx;
}

/** 第一次用户手势时调用：把 AudioContext 从 suspended 唤醒，顺便解码比赛音效 */
function unlock() {
  const c = ensure();
  if (!c) return;
  if (c.state === 'suspended') c.resume().catch(() => {});
  decodeSamples();
}

// ================= 比赛音效（真实录音） =================

const buffers = {};              // 名字 → AudioBuffer
let decoding = null;
function b64ToArrayBuffer(b64) {
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8.buffer;
}
function decodeSamples() {
  if (decoding || !ctx) return decoding;
  const jobs = [];
  const add = (name, b64) => {
    if (!b64) return;
    jobs.push(ctx.decodeAudioData(b64ToArrayBuffer(b64)).then((b) => { buffers[name] = b; }).catch((e) => console.warn('[audio] 解码失败', name, e)));
  };
  for (const k of Object.keys(SOUNDS.match || {})) add(k, SOUNDS.match[k]);
  for (const k of Object.keys(SOUNDS.custom || {})) add('custom.' + k, SOUNDS.custom[k]);
  decoding = Promise.all(jobs);
  return decoding;
}
/** 播一段录音；还没解码好时返回 false（调用方退回合成音） */
function sample(name, gain = 1) {
  const c = ensure();
  if (!c || !state.enabled) return true;
  const b = buffers[name];
  if (!b) { decodeSamples(); return false; }
  const src = c.createBufferSource();
  src.buffer = b;
  const g = c.createGain();
  g.gain.value = gain;
  src.connect(g); g.connect(master);
  src.start();
  return true;
}

/**
 * 合成一个音。at = 相对现在的延迟（秒）；glide = 结束频率（做滑音）；vibrato = 颤音深度（Hz）。
 * 起止都做了淡入淡出，不然会有咔哒声。
 */
function tone({ freq = 440, dur = 0.15, type = 'square', gain = 0.3, at = 0, glide = 0, vibrato = 0 }) {
  const c = ensure();
  if (!c || !state.enabled) return;
  const t0 = c.currentTime + at;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (glide) osc.frequency.linearRampToValueAtTime(glide, t0 + dur);
  if (vibrato) {
    const lfo = c.createOscillator();
    const lg = c.createGain();
    lfo.frequency.value = 24;
    lg.gain.value = vibrato;
    lfo.connect(lg); lg.connect(osc.frequency);
    lfo.start(t0); lfo.stop(t0 + dur + 0.02);
  }
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + 0.008);
  g.gain.setValueAtTime(gain, t0 + Math.max(0.02, dur - 0.025));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g); g.connect(master);
  osc.start(t0); osc.stop(t0 + dur + 0.03);
}

// ================= 噪声（电机的齿轮摩擦、碰撞的撞击声都用它） =================

let noiseBuf = null;
function noise() {
  if (noiseBuf) return noiseBuf;
  const c = ensure();
  const n = c.sampleRate * 2;
  noiseBuf = c.createBuffer(1, n, c.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  return noiseBuf;
}

// ================= V5 智能马达的声音 =================

/**
 * 一组马达的声音（合成）。齿轮盒第一级啮合的啸叫是主音：频率 base + span × 转速比例（满速约 600Hz），
 * 加二次谐波和一点点带通噪声（齿轮摩擦），音量随转速上升；转子转动带来轻微的幅度抖动；
 * strain（指令大但转不动）时加一层 110–150Hz 的方波「憋劲」嗡声。
 */
function synthVoice(base, span) {
  const c = ensure();
  const out = c.createGain(); out.gain.value = 0; out.connect(motorBus);
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.8; lp.frequency.value = 1200; lp.connect(out);
  const o1 = c.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = base;
  const g1 = c.createGain(); g1.gain.value = 0.5; o1.connect(g1); g1.connect(lp);
  const o2 = c.createOscillator(); o2.type = 'triangle'; o2.frequency.value = base * 2.01;
  const g2 = c.createGain(); g2.gain.value = 0.32; o2.connect(g2); g2.connect(lp);
  const n = c.createBufferSource(); n.buffer = noise(); n.loop = true;
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 2.5; bp.frequency.value = base * 3;
  const gn = c.createGain(); gn.gain.value = 0.35; n.connect(bp); bp.connect(gn); gn.connect(out);
  // 转子转动的抖动（幅度调制，深度跟音量一起变）
  const lfo = c.createOscillator(); lfo.frequency.value = 12;
  const lfoG = c.createGain(); lfoG.gain.value = 0; lfo.connect(lfoG); lfoG.connect(out.gain);
  // 憋劲：推不动的时候
  const o3 = c.createOscillator(); o3.type = 'square'; o3.frequency.value = 120;
  const lp3 = c.createBiquadFilter(); lp3.type = 'lowpass'; lp3.frequency.value = 700;
  const g3 = c.createGain(); g3.gain.value = 0; o3.connect(lp3); lp3.connect(g3); g3.connect(motorBus);
  for (const s of [o1, o2, n, lfo, o3]) s.start();
  return {
    set(speed, strain, now) {
      const f = base + span * speed;
      const level = speed > 0.015 ? 0.035 + 0.11 * Math.min(1, speed) : 0;
      o1.frequency.setTargetAtTime(f, now, 0.04);
      o2.frequency.setTargetAtTime(f * 2.01, now, 0.04);
      bp.frequency.setTargetAtTime(f * 3.1, now, 0.05);
      lp.frequency.setTargetAtTime(600 + f * 4, now, 0.05);
      lfo.frequency.setTargetAtTime(6 + 34 * speed, now, 0.1);
      out.gain.setTargetAtTime(level, now, 0.05);
      lfoG.gain.setTargetAtTime(level * 0.18, now, 0.05);
      g3.gain.setTargetAtTime(strain * 0.07, now, 0.08);
      o3.frequency.setTargetAtTime(110 + 40 * strain, now, 0.1);
    },
  };
}

/** 自己录的马达声（assets/sounds/custom）：循环播放，播放速率跟转速走 */
function sampleVoice(buf) {
  const c = ensure();
  const out = c.createGain(); out.gain.value = 0; out.connect(motorBus);
  const src = c.createBufferSource(); src.buffer = buf; src.loop = true; src.connect(out); src.start();
  return {
    set(speed, strain, now) {
      src.playbackRate.setTargetAtTime(0.45 + 0.75 * Math.min(1.2, speed), now, 0.05);
      out.gain.setTargetAtTime(speed > 0.015 ? 0.12 + 0.5 * Math.min(1, speed) + 0.15 * strain : strain * 0.2, now, 0.05);
    },
  };
}

/** 每辆车一套：左轮组、右轮组、升降 */
const robotsVoices = [];
function voicesFor(i) {
  if (robotsVoices[i]) return robotsVoices[i];
  const motor = buffers['custom.motor'], lift = buffers['custom.lift'];
  const v = {
    left: motor ? sampleVoice(motor) : synthVoice(70, 520),
    right: motor ? sampleVoice(motor) : synthVoice(73, 530),    // 左右稍微错开一点，转弯时有层次
    lift: lift ? sampleVoice(lift) : synthVoice(55, 430),
  };
  robotsVoices[i] = v;
  return v;
}

// ================= 碰撞 =================

let impactBudget = 0, impactT = 0;
/**
 * 一次撞击。kind：'plastic'（Pin / Cup）| 'metal'（车身）| 'toggle'；strength：撞击时的速度变化（m/s）；
 * pan：-1（左）…1（右）；near：0（远）…1（近），远处的撞击小声一点。
 */
function impact(kind, strength, pan = 0, near = 1) {
  const c = ensure();
  if (!c || !state.enabled || c.state !== 'running') return;
  const now = c.currentTime;
  // 限流：每 50ms 最多 4 个，扎堆的时候（一摞散落）不至于糊成一片
  if (now - impactT > 0.05) { impactT = now; impactBudget = 4; }
  if (impactBudget <= 0) return;
  impactBudget--;
  const v = Math.max(0, Math.min(1, (strength - 0.25) / 2.2));
  const vol = (0.12 + 0.5 * v) * (0.4 + 0.6 * near);
  const p = c.createStereoPanner ? c.createStereoPanner() : null;
  if (p) { p.pan.value = Math.max(-0.9, Math.min(0.9, pan)); p.connect(sfxBus); }
  const dest = p || sfxBus;
  const burst = (freq, q, dur, g) => {
    const n = c.createBufferSource(); n.buffer = noise();
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = freq; bp.Q.value = q;
    const e = c.createGain();
    e.gain.setValueAtTime(0.0001, now);
    e.gain.linearRampToValueAtTime(g, now + 0.002);
    e.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    n.connect(bp); bp.connect(e); e.connect(dest);
    n.start(now, Math.random() * 1.5); n.stop(now + dur + 0.02);
  };
  const ring = (freq, dur, g, type = 'sine') => {
    const o = c.createOscillator(); o.type = type; o.frequency.value = freq;
    const e = c.createGain();
    e.gain.setValueAtTime(0.0001, now);
    e.gain.linearRampToValueAtTime(g, now + 0.003);
    e.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    o.connect(e); e.connect(dest);
    o.start(now); o.stop(now + dur + 0.02);
  };
  const r = 0.9 + Math.random() * 0.2;       // 每次音高有一点随机，听起来不机械
  if (kind === 'metal') {
    burst(1300 * r, 1.4, 0.09, vol * 0.9);
    ring(392 * r, 0.32 + 0.2 * v, vol * 0.35);
    ring(611 * r, 0.22 + 0.15 * v, vol * 0.22);
    ring(1480 * r, 0.1, vol * 0.1, 'triangle');
  } else if (kind === 'toggle') {
    burst(650 * r, 1.1, 0.08, vol * 0.8);
    ring(190 * r, 0.14, vol * 0.45, 'triangle');
  } else {
    burst(2600 * r, 1.6, 0.045 + 0.03 * v, vol * 0.85);
    ring(1150 * r, 0.05 + 0.03 * v, vol * 0.28, 'triangle');
  }
}

const audio = {
  unlock,

  get enabled() { return state.enabled; },
  get volume() { return state.volume; },
  get motorVolume() { return state.motor; },
  get impactVolume() { return state.impact; },
  /** 调试 / 自动验收：AudioContext 当前状态（'running' 表示用户手势已解锁、能出声） */
  get contextState() { return ctx ? ctx.state : 'none'; },
  /** 调试 / 自动验收：已解码的录音 */
  get samples() { return Object.keys(buffers); },
  setEnabled(v) {
    state.enabled = !!v;
    save();
    if (master) master.gain.value = state.enabled ? state.volume : 0;
  },
  setVolume(v) {
    state.volume = Math.max(0, Math.min(1, v));
    save();
    if (master && state.enabled) master.gain.value = state.volume;
  },
  setMotorVolume(v) { state.motor = Math.max(0, Math.min(1, v)); save(); if (motorBus) motorBus.gain.value = state.motor; },
  setImpactVolume(v) { state.impact = Math.max(0, Math.min(1, v)); save(); if (sfxBus) sfxBus.gain.value = state.impact; },

  // ---- 比赛流程：VEX Tournament Manager 的真实音效（还没解码好时用合成音代替）----
  /** 倒计时每一下 */
  tick() { tone({ freq: 880, dur: 0.09, type: 'square', gain: 0.15 }); },
  /** 比赛 / 阶段开始（自动阶段开始、手动阶段开始） */
  start() {
    if (sample('start')) return;
    tone({ freq: 2050, dur: 0.42, type: 'square', gain: 0.17, vibrato: 45 });
    tone({ freq: 2760, dur: 0.42, type: 'sine', gain: 0.06 });
  },
  /** 时间到（自动阶段结束、比赛结束 0:00） */
  stop() {
    if (sample('stop')) return;
    tone({ freq: 185, dur: 1.15, type: 'sawtooth', gain: 0.20 });
    tone({ freq: 279, dur: 1.15, type: 'square', gain: 0.09 });
  },
  /** Endgame 提示 */
  endgame() { if (!sample('warning')) [0, 0.2].forEach((t) => tone({ freq: 540, dur: 0.16, type: 'square', gain: 0.18, at: t })); },
  /** 比赛中暂停 */
  pause() { if (!sample('pause')) tone({ freq: 660, dur: 0.18, type: 'triangle', gain: 0.14, glide: 440 }); },
  /** 比赛进行中被中止（重新开始 / 回主菜单） */
  abort() { if (!sample('abort')) tone({ freq: 330, dur: 0.5, type: 'sawtooth', gain: 0.16, glide: 160 }); },
  // 旧名字（保留兼容）
  whistle() { audio.start(); },
  autonStart() { audio.start(); },
  autonEnd() { audio.stop(); },
  buzzer() { audio.stop(); },
  /** 越线等警告 */
  warn() { tone({ freq: 300, dur: 0.24, type: 'sawtooth', gain: 0.18, glide: 220 }); },

  // ---- 操作反馈 ----
  /** 吸附 / 得分 */
  snap() { tone({ freq: 980, dur: 0.07, type: 'triangle', gain: 0.12 }); tone({ freq: 1470, dur: 0.1, type: 'triangle', gain: 0.09, at: 0.05 }); },
  /** 抓到东西 */
  grab() { tone({ freq: 430, dur: 0.07, type: 'square', gain: 0.11 }); tone({ freq: 650, dur: 0.09, type: 'square', gain: 0.09, at: 0.05 }); },
  /** 松开 */
  release() { tone({ freq: 620, dur: 0.07, type: 'square', gain: 0.09, glide: 420 }); },
  /** 界面点击 */
  click() { tone({ freq: 1250, dur: 0.05, type: 'triangle', gain: 0.09 }); },

  // ---- 电机 / 碰撞（按物理状态）----
  /**
   * 第 i 辆车的电机状态（每帧调用，里面用 setTargetAtTime 平滑，调用频率高低都行）。
   * left / right：左右轮组转速比例（0..1，按轮组线速度 ÷ 满速）；cmd：驾驶指令大小 0..1；lift：升降速度比例（0..1）。
   * 推不动（指令大、转速低）算 strain。
   */
  motors(i, left, right, cmd, lift) {
    const c = ctx;
    if (!c || c.state !== 'running' || !state.enabled) return;
    const v = voicesFor(i), now = c.currentTime;
    const sp = Math.max(left, right);
    const strain = Math.max(0, Math.min(1, (cmd - sp * 1.3) * 1.6));
    v.left.set(left, strain * 0.5, now);
    v.right.set(right, strain * 0.5, now);
    v.lift.set(lift, 0, now);
  },
  /** 电机静音（暂停、回主菜单；from = 1 只静音双人模式 P2 那辆） */
  silenceMotors(from = 0) {
    if (!ctx) return;
    const now = ctx.currentTime;
    for (let i = from; i < robotsVoices.length; i++) {
      const v = robotsVoices[i];
      if (v) { v.left.set(0, 0, now); v.right.set(0, 0, now); v.lift.set(0, 0, now); }
    }
  },
  impact,
};
return { unlock, audio };
});
