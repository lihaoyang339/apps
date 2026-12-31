// Procedural Web Audio: per-motor tone + prop noise driven by rotor speed, airspeed wind,
// impact sounds by surface, ambience per environment, indoor reverb, race/UI cues.
// No sample files are used, so there are no licensing obligations for audio.

export class AudioManager {
  constructor() {
    this.ctx = null;
    this.enabled = false;
    this.volumes = { master: 0.8, motors: 0.8, environment: 0.6, ui: 0.6 };
    this.motors = [];
    this._indoor = 0;
    this._static = 0;
  }

  // Must be called from a user gesture (browser autoplay policy).
  async start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') await this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC({ latencyHint: 'interactive' });
    this.master = ctx.createGain();
    this.master.connect(ctx.destination);
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -14; this.comp.ratio.value = 4;
    this.comp.connect(this.master);
    this.busMotor = ctx.createGain(); this.busEnv = ctx.createGain(); this.busUI = ctx.createGain();
    this.dry = ctx.createGain();
    this.wet = ctx.createGain();
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this._impulse(2.2, 2.6);
    for (const b of [this.busMotor, this.busEnv]) { b.connect(this.dry); b.connect(this.reverb); }
    this.reverb.connect(this.wet);
    this.dry.connect(this.comp); this.wet.connect(this.comp);
    this.busUI.connect(this.comp);
    this.wet.gain.value = 0;
    this.noise = this._noiseBuffer(7);
    this._buildMotors();
    this._buildWind();
    this._buildAmbience();
    this._buildProximity();
    this._buildStatic();
    this.applyVolumes();
    this.enabled = true;
  }

  setVolumes(v) { Object.assign(this.volumes, v); this.applyVolumes(); }

  applyVolumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.volumes.master, t, 0.05);
    this.busMotor.gain.setTargetAtTime(this.volumes.motors, t, 0.05);
    this.busEnv.gain.setTargetAtTime(this.volumes.environment, t, 0.05);
    this.busUI.gain.setTargetAtTime(this.volumes.ui, t, 0.05);
  }

  _noiseBuffer(sec) {
    const ctx = this.ctx;
    const buf = ctx.createBuffer(1, ctx.sampleRate * sec, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      // slightly pink
      b0 = 0.997 * b0 + w * 0.029; b1 = 0.985 * b1 + w * 0.032; b2 = 0.95 * b2 + w * 0.048;
      d[i] = (b0 + b1 + b2 + w * 0.18) * 0.5;
    }
    return buf;
  }

  _impulse(sec, decay) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * sec);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const early = i < ctx.sampleRate * 0.08 && Math.random() < 0.004 ? 2 : 0;
        d[i] = ((Math.random() * 2 - 1) + early) * Math.pow(1 - t, decay);
      }
    }
    return buf;
  }

  _loopNoise() {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.loopStart = Math.random();
    src.start(0, Math.random() * 2);
    return src;
  }

  _buildMotors() {
    const ctx = this.ctx;
    for (let i = 0; i < 4; i++) {
      // blade-pass tone (3-blade prop) with harmonics + electrical whine + broadband prop noise
      const osc = ctx.createOscillator(); osc.type = 'sawtooth';
      const osc2 = ctx.createOscillator(); osc2.type = 'triangle';
      const whine = ctx.createOscillator(); whine.type = 'sine';
      const tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.Q.value = 0.7;
      const g = ctx.createGain(); g.gain.value = 0;
      const g2 = ctx.createGain(); g2.gain.value = 0;
      const gw = ctx.createGain(); gw.gain.value = 0;
      osc.connect(tone); osc2.connect(g2); g2.connect(tone);
      tone.connect(g);
      whine.connect(gw);
      const noise = this._loopNoise();
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.9;
      const gn = ctx.createGain(); gn.gain.value = 0;
      noise.connect(bp); bp.connect(gn);
      const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
      if (pan.pan) pan.pan.value = i === 0 || i === 1 ? 0.25 : -0.25;
      g.connect(pan); gw.connect(pan); gn.connect(pan);
      pan.connect(this.busMotor);
      osc.start(); osc2.start(); whine.start();
      this.motors.push({ osc, osc2, whine, tone, g, g2, gw, bp, gn });
    }
  }

  // Sound reflected off nearby walls/ground: a short delayed copy of the motor bus whose delay is
  // the round trip to the closest surface (comb filtering that sweeps as the gap changes), plus
  // a band-passed air "whoosh" when passing close to obstacles at speed.
  _buildProximity() {
    const ctx = this.ctx;
    this.reflDelay = ctx.createDelay(0.1);
    this.reflDelay.delayTime.value = 0.02;
    this.reflFilter = ctx.createBiquadFilter();
    this.reflFilter.type = 'lowpass';
    this.reflFilter.frequency.value = 3500;
    this.reflGain = ctx.createGain();
    this.reflGain.gain.value = 0;
    this.busMotor.connect(this.reflDelay);
    this.reflDelay.connect(this.reflFilter);
    this.reflFilter.connect(this.reflGain);
    this.reflGain.connect(this.comp);
    const src = this._loopNoise();
    this.whooshFilter = ctx.createBiquadFilter();
    this.whooshFilter.type = 'bandpass';
    this.whooshFilter.Q.value = 1.4;
    this.whooshFilter.frequency.value = 600;
    this.whooshGain = ctx.createGain();
    this.whooshGain.gain.value = 0;
    src.connect(this.whooshFilter); this.whooshFilter.connect(this.whooshGain); this.whooshGain.connect(this.busEnv);
    this._mod = { t: 0, phase: Array.from({ length: 8 }, () => Math.random() * 100) };
    this._prevClear = 10;
  }

  // Receiver hiss: FM audio/video noise once the link degrades (white, band-limited like a goggle speaker).
  _buildStatic() {
    const ctx = this.ctx;
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf; src.loop = true; src.start();
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 700;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 7500;
    this.staticGain = ctx.createGain(); this.staticGain.gain.value = 0;
    src.connect(hp); hp.connect(lp); lp.connect(this.staticGain); this.staticGain.connect(this.comp);
  }

  setStatic(level) {
    if (!this.enabled || !this.ctx || Math.abs(level - this._static) < 0.005) return;
    this._static = level;
    // crackle: the hiss follows the picture's breakup frame by frame
    this.staticGain.gain.setTargetAtTime(level * 0.22 * this.volumes.environment, this.ctx.currentTime, 0.02);
  }

  _buildWind() {
    const ctx = this.ctx;
    const src = this._loopNoise();
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'lowpass';
    this.windFilter.frequency.value = 300;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    src.connect(this.windFilter); this.windFilter.connect(this.windGain); this.windGain.connect(this.busEnv);
  }

  _buildAmbience() {
    const ctx = this.ctx;
    const src = this._loopNoise();
    this.ambFilter = ctx.createBiquadFilter();
    this.ambFilter.type = 'lowpass';
    this.ambFilter.frequency.value = 500;
    this.ambGain = ctx.createGain();
    this.ambGain.gain.value = 0;
    src.connect(this.ambFilter); this.ambFilter.connect(this.ambGain); this.ambGain.connect(this.busEnv);
    // low industrial hum
    this.hum = ctx.createOscillator(); this.hum.type = 'sine'; this.hum.frequency.value = 50;
    this.humGain = ctx.createGain(); this.humGain.gain.value = 0;
    this.hum.connect(this.humGain); this.humGain.connect(this.busEnv);
    this.hum.start();
    this._birdTimer = 2;
    this.ambience = 'none';
  }

  setAmbience(kind) {
    this.ambience = kind;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const cfg = { industrial: [0.05, 420, 0.012], forest: [0.07, 900, 0], warehouse: [0.03, 300, 0.02], race: [0.05, 650, 0] }[kind] || [0, 400, 0];
    this.ambGain.gain.setTargetAtTime(cfg[0], t, 0.5);
    this.ambFilter.frequency.setTargetAtTime(cfg[1], t, 0.5);
    this.humGain.gain.setTargetAtTime(cfg[2], t, 0.5);
  }

  // Called every frame with simulation state.
  update(dt, { omegas, armed, airspeed, indoor = 0, propwash = 0, paused = false, clearance = 10 }) {
    if (!this.enabled || !this.ctx) return;
    const t = this.ctx.currentTime;
    const tc = 0.025;
    // slow pseudo-random modulation (prop imbalance, control activity, gusts) so loops never sound static
    const M = this._mod; M.t += dt;
    const wob = (k, f) => Math.sin(M.t * f + M.phase[k]) * 0.6 + Math.sin(M.t * f * 2.31 + M.phase[k] * 1.7) * 0.4;
    for (let i = 0; i < 4; i++) {
      const m = this.motors[i];
      const w = paused ? 0 : omegas[i];
      const rps = w / (2 * Math.PI);
      const bpf = Math.max(20, rps * 3);             // blade-pass frequency
      const load = Math.min(1, rps / 520);
      const level = rps < 2 ? 0 : (0.04 + 0.16 * Math.pow(load, 1.3));
      const detune = 1 + wob(i, 0.7 + i * 0.13) * 0.004;
      m.osc.frequency.setTargetAtTime(bpf * detune, t, tc);
      m.osc2.frequency.setTargetAtTime(bpf * 2.01 * detune, t, tc);
      m.whine.frequency.setTargetAtTime(Math.max(40, rps * 7 * 2), t, tc); // 14-pole motor electrical freq x2
      m.tone.frequency.setTargetAtTime(600 + 5200 * load, t, tc);
      m.g.gain.setTargetAtTime(level * 0.55, t, tc);
      m.g2.gain.setTargetAtTime(0.35, t, tc);
      m.gw.gain.setTargetAtTime(level * 0.05 * (1 - load * 0.5), t, tc);
      m.bp.frequency.setTargetAtTime(400 + bpf * 1.6, t, tc);
      m.gn.gain.setTargetAtTime(level * (0.8 + propwash * 1.5) * (1 + wob(i + 4, 9 + i) * 0.06), t, tc);
    }
    const sp = paused ? 0 : airspeed;
    const gust = 1 + wob(6, 0.45) * 0.18;
    this.windGain.gain.setTargetAtTime(Math.min(0.5, sp * sp * 0.00045) * gust, t, 0.08);
    this.windFilter.frequency.setTargetAtTime((220 + sp * 55) * (1 + wob(7, 0.31) * 0.12), t, 0.08);
    // proximity: reflections from the nearest surface and the whoosh of passing close at speed
    const c = Math.max(0.05, Math.min(10, clearance));
    const near = paused ? 0 : Math.max(0, 1 - c / 4);
    this.reflDelay.delayTime.setTargetAtTime(Math.min(0.09, Math.max(0.0008, (2 * c) / 343)), t, 0.03);
    this.reflGain.gain.setTargetAtTime(near * near * 0.32, t, 0.05);
    this.reflFilter.frequency.setTargetAtTime(2500 + (1 - near) * 2500, t, 0.05);
    const closing = Math.max(0, (this._prevClear - c) / Math.max(dt, 1e-3));
    this._prevClear = c;
    const whoosh = paused ? 0 : Math.min(0.35, (sp / 25) * Math.max(0, 1 - c / 3) * 0.6 + Math.min(1, closing / 20) * 0.08);
    this.whooshGain.gain.setTargetAtTime(whoosh, t, 0.06);
    this.whooshFilter.frequency.setTargetAtTime(350 + sp * 40 + near * 900, t, 0.06);
    // indoor reverb
    this._indoor += (indoor - this._indoor) * Math.min(1, dt * 2.5);
    this.wet.gain.setTargetAtTime(this._indoor * 0.55, t, 0.1);
    this.dry.gain.setTargetAtTime(1 - this._indoor * 0.25, t, 0.1);
    // occasional birds in the forest
    if (this.ambience === 'forest' && !paused) {
      this._birdTimer -= dt;
      if (this._birdTimer < 0) { this._bird(); this._birdTimer = 2 + Math.random() * 6; }
    }
  }

  _bird() {
    const ctx = this.ctx, t = ctx.currentTime;
    const n = 2 + Math.floor(Math.random() * 4);
    const base = 2800 + Math.random() * 1600;
    for (let i = 0; i < n; i++) {
      const o = ctx.createOscillator(); o.type = 'sine';
      const g = ctx.createGain(); g.gain.value = 0;
      const t0 = t + i * (0.11 + Math.random() * 0.05);
      o.frequency.setValueAtTime(base, t0);
      o.frequency.exponentialRampToValueAtTime(base * (1.2 + Math.random() * 0.4), t0 + 0.06);
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(0.025, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.09);
      o.connect(g); g.connect(this.busEnv);
      o.start(t0); o.stop(t0 + 0.12);
    }
  }

  // Impact by surface: concrete/brick thud, metal ring, wood knock, foliage rustle, foam/grass soft.
  impact(speed, material = 'concrete', major = false) {
    if (!this.enabled || !this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const v = Math.min(1, speed / 12) * (major ? 1.2 : 0.8);
    const burst = ctx.createBufferSource();
    burst.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    const soft = material === 'grass' || material === 'foam' || material === 'foliage' || material === 'dirt';
    f.type = 'lowpass';
    f.frequency.value = soft ? 900 : material === 'metal' ? 5000 : 2600;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.6 * v, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (soft ? 0.12 : 0.22));
    burst.connect(f); f.connect(g); g.connect(this.busEnv);
    burst.start(t, Math.random() * 2); burst.stop(t + 0.3);
    // body thump
    const o = ctx.createOscillator(); o.type = 'sine';
    const og = ctx.createGain();
    o.frequency.setValueAtTime(soft ? 90 : 140, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.15);
    og.gain.setValueAtTime(0.5 * v, t);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.connect(og); og.connect(this.busEnv);
    o.start(t); o.stop(t + 0.2);
    if (material === 'metal') {
      // modal ringing: inharmonic partials
      for (const [fr, dec] of [[620, 0.9], [1710, 0.6], [2870, 0.45], [4130, 0.3]]) {
        const p = ctx.createOscillator(); p.type = 'sine';
        p.frequency.value = fr * (0.92 + Math.random() * 0.16);
        const pg = ctx.createGain();
        pg.gain.setValueAtTime(0.09 * v, t);
        pg.gain.exponentialRampToValueAtTime(0.0001, t + dec);
        p.connect(pg); pg.connect(this.busEnv);
        p.start(t); p.stop(t + dec + 0.05);
      }
    }
    if (major) {
      // prop strike crackle
      for (let i = 0; i < 5; i++) {
        const s = ctx.createBufferSource(); s.buffer = this.noise;
        const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2500;
        const sg = ctx.createGain();
        const t0 = t + i * 0.025 + Math.random() * 0.02;
        sg.gain.setValueAtTime(0.25, t0);
        sg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.04);
        s.connect(hp); hp.connect(sg); sg.connect(this.busEnv);
        s.start(t0, Math.random() * 2); s.stop(t0 + 0.05);
      }
    }
  }

  brush() { this.impact(3, 'foliage', false); }

  beep(freq = 880, dur = 0.12, vol = 0.25, type = 'square') {
    if (!this.enabled || !this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.005);
    g.gain.setValueAtTime(vol, t + dur - 0.02);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 3000;
    o.connect(f); f.connect(g); g.connect(this.busUI);
    o.start(t); o.stop(t + dur + 0.02);
  }

  countdown(n) { this.beep(n > 0 ? 660 : 1320, n > 0 ? 0.15 : 0.45, 0.22); }
  checkpoint() { this.beep(1046, 0.07, 0.16, 'sine'); setTimeout(() => this.beep(1568, 0.09, 0.14, 'sine'), 70); }
  missed() { this.beep(220, 0.25, 0.2, 'sawtooth'); }
  lap() { [880, 1108, 1318].forEach((f, i) => setTimeout(() => this.beep(f, 0.1, 0.16, 'sine'), i * 90)); }
  ui() { this.beep(1400, 0.03, 0.08, 'sine'); }
  success() { [784, 988, 1175, 1568].forEach((f, i) => setTimeout(() => this.beep(f, 0.12, 0.15, 'sine'), i * 100)); }
}
