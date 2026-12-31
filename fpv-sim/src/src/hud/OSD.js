// Betaflight-style on-screen display drawn on its own 2D canvas above the WebGL canvas,
// so lens distortion never warps it. Every value comes from live simulation state.
// With analog video the OSD canvas is hidden and mixed into the video signal by PostFX (like the
// OSD chip in a real VTX); game messages, gate markers and the input monitor go to a separate
// overlay canvas that always stays clean (the goggles' own display layer).

import { t as tr, compassLabel } from '../i18n/I18n.js';

const FONT = '"SF Mono", "JetBrains Mono", Menlo, Consolas, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", monospace';

export class OSD {
  constructor(container) {
    this.canvas = document.createElement('canvas');
    this.canvas.id = 'osd';
    container.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');
    this.overlay = document.createElement('canvas');
    this.overlay.id = 'osd-top';
    container.appendChild(this.overlay);
    this.octx = this.overlay.getContext('2d');
    this.composited = false;
    this.opts = {};
    this.visible = true;
    this.messages = [];
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (!window.innerWidth || !window.innerHeight) return;
    this.w = window.innerWidth; this.h = window.innerHeight;
    // in the video signal the OSD is bandwidth-limited anyway: 1x keeps the per-frame upload small
    const fit = (cv, cx, r) => {
      cv.width = Math.round(this.w * r);
      cv.height = Math.round(this.h * r);
      cv.style.width = this.w + 'px';
      cv.style.height = this.h + 'px';
      cx.setTransform(r, 0, 0, r, 0, 0);
    };
    fit(this.canvas, this.ctx, this.composited ? 1 : dpr);
    fit(this.overlay, this.octx, dpr);
  }

  // true: the OSD is rendered into the analog video by PostFX instead of being shown directly
  setComposited(on) {
    if (on === this.composited) return;
    this.composited = on;
    this.canvas.style.visibility = on ? 'hidden' : '';
    this.resize();
  }

  flash(text, seconds = 2, color = '#ffffff') {
    this.messages = this.messages.filter((m) => m.text !== text);
    this.messages.push({ text, t: seconds, color });
  }

  clear() { this.ctx.clearRect(0, 0, this.w, this.h); this.octx.clearRect(0, 0, this.w, this.h); }

  // t: telemetry snapshot (see Telemetry.snapshot)
  draw(t, dt, fpvView) {
    const c = this.ctx;
    this.clear();
    this.messages.forEach((m) => { m.t -= dt; });
    this.messages = this.messages.filter((m) => m.t > 0);
    const o = this.opts;
    if (!this.visible || !o.enabled) { this._drawMessages(this.octx, t); return; }
    const s = Math.min(this.w / 1280, this.h / 760);
    const size = Math.round(15 * Math.max(0.8, s));
    c.font = `600 ${size}px ${FONT}`;
    c.textBaseline = 'middle';
    const pad = 40 * Math.max(0.75, s);
    const W = this.w, H = this.h;
    const row = size * 1.45;
    const text = (str, x, y, align = 'left', color = '#ffffff') => {
      c.textAlign = align;
      c.lineWidth = 3;
      c.strokeStyle = 'rgba(0,0,0,0.75)';
      c.strokeText(str, x, y);
      c.fillStyle = color;
      c.fillText(str, x, y);
    };
    const warnCol = '#ffcc33', badCol = '#ff4a3d';

    // top-left: link
    if (o.link) {
      const lq = Math.round(t.link * 100);
      text(`LQ ${String(lq).padStart(3, ' ')}`, pad, pad, 'left', t.link < 0.35 ? badCol : t.link < 0.6 ? warnCol : '#fff');
      text(`RSSI -${Math.round(40 + (1 - t.link) * 70)}dBm`, pad, pad + row, 'left', '#fff');
    }
    // top-centre: flight mode + time
    if (o.mode) {
      const modeText = t.droneMode === 'normal' ? tr('osd.normal') : t.mode;
      const assist = t.droneMode === 'normal' && t.assistState
        ? ' · ' + (t.assistState === 'posHold' ? tr('osd.posHold') : t.assistState === 'returning' ? tr('osd.returning') : t.assistState === 'landing' ? tr('osd.homeArrived') : tr('osd.altHold'))
        : '';
      text(`${t.armed ? '' : tr('osd.disarmed') + '  '}${modeText}${t.airmode ? ' AIR' : ''}${assist}`, W / 2, pad, 'center', t.armed ? '#fff' : warnCol);
    }
    if (o.timer) text(`⏱ ${fmtTime(t.flightTime)}`, W - pad, pad, 'right');
    // bottom-left: battery
    if (o.battery || o.voltage) {
      const cellCol = t.cellVoltage < 3.3 ? badCol : t.cellVoltage < 3.55 ? warnCol : '#fff';
      if (o.voltage) text(`${t.voltage.toFixed(1)}V  ${t.cellVoltage.toFixed(2)}V/c`, pad, H - pad - row, 'left', cellCol);
      if (o.battery) text(`${String(t.batteryPct).padStart(3, ' ')}%  ${Math.round(t.mAh)}mAh  ${t.current.toFixed(0)}A`, pad, H - pad, 'left', cellCol);
    }
    // bottom-right: speed / altitude
    if (o.speed) text(`${Math.round(t.speedKmh)} km/h`, W - pad, H - pad - row, 'right');
    if (o.altitude) text(`${tr('osd.alt')} ${t.altitude.toFixed(1)} m`, W - pad, H - pad, 'right');
    // heading tape
    if (o.heading) this._heading(c, t.heading, W / 2, pad + row * 1.3, size, text);
    // artificial horizon + crosshair
    if (o.horizon && fpvView) this._horizon(c, t, W / 2, H / 2, s, fpvView);
    if (o.crosshair && fpvView) {
      c.strokeStyle = 'rgba(255,255,255,0.85)';
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(W / 2 - 14 * s, H / 2); c.lineTo(W / 2 - 5 * s, H / 2);
      c.moveTo(W / 2 + 5 * s, H / 2); c.lineTo(W / 2 + 14 * s, H / 2);
      c.moveTo(W / 2, H / 2 - 5 * s); c.lineTo(W / 2, H / 2 - 9 * s);
      c.stroke();
    }
    // throttle + precision mode
    text(`${tr('osd.thr')} ${String(Math.round(t.throttle * 100)).padStart(3, ' ')}%`, pad, H / 2 + row * 4, 'left');
    if (t.precision) text(tr('osd.precision'), pad, H / 2 + row * 5, 'left', '#9fd8ff');
    if (o.sticks) this._sticks(c, t.sticks, pad, H - pad - row * 2 - 70 * s, 60 * s);
    if (o.throttleGauge !== false) this._throttleGauge(c, t, W - pad - 6 * s, H / 2, H * 0.34, s, size, text);
    // warnings
    if (o.warnings) {
      const warns = [];
      if (t.crashed) warns.push([tr('osd.crashed'), badCol]);
      else if (!t.armed) warns.push([t.armHint, warnCol]);
      if (t.cellVoltage < 3.3) warns.push([tr('osd.landNow'), badCol]);
      else if (t.cellVoltage < 3.55 && t.armed) warns.push([tr('osd.lowBattery'), warnCol]);
      if (t.link < 0.3) warns.push([tr('osd.linkLow'), badCol]);
      warns.slice(0, 2).forEach(([w, col], i) => {
        if (col === badCol && Math.floor(performance.now() / 350) % 2) return;
        text(w, W / 2, H * 0.68 + i * row, 'center', col);
      });
    }
    this._drawMessages(this.octx, t);
  }

  // Live input monitor: requested command per channel and, for the rate axes, FC setpoint vs measured rate.
  drawInputMonitor(d) {
    const c = this.octx;
    const w = 236, rowH = 34, h = 28 + rowH * 4;
    const x0 = this.w - w - 16, y0 = this.h - h - 70;
    c.save();
    c.fillStyle = 'rgba(8,10,12,0.72)';
    c.strokeStyle = 'rgba(255,255,255,0.10)';
    c.lineWidth = 1;
    c.beginPath(); c.rect(x0, y0, w, h); c.fill(); c.stroke();
    c.font = `600 10px ${FONT}`;
    c.textBaseline = 'middle';
    c.fillStyle = 'rgba(255,255,255,0.55)';
    c.textAlign = 'left';
    c.fillText(`${tr('osd.input')} ${d.source.toUpperCase()}${d.precision ? ' · ' + tr('osd.precision') : ''}`, x0 + 10, y0 + 13);
    c.textAlign = 'right';
    c.fillText(`${d.mode.toUpperCase()}${d.armed ? '' : ' · ' + tr('osd.disarmed')}`, x0 + w - 10, y0 + 13);
    d.channels.forEach((ch, i) => {
      const y = y0 + 28 + i * rowH;
      const bx = x0 + 44, bw = w - 54;
      c.textAlign = 'left';
      c.fillStyle = 'rgba(255,255,255,0.8)';
      c.fillText(ch.name, x0 + 10, y + 9);
      c.fillStyle = 'rgba(255,255,255,0.12)';
      c.fillRect(bx, y + 6, bw, 6);
      if (ch.name === 'THR') {
        c.fillStyle = '#f2a93b';
        c.fillRect(bx, y + 6, bw * ch.cmd, 6);
        c.fillStyle = 'rgba(120,200,255,0.9)';
        c.fillRect(bx, y + 15, bw * Math.min(1, ch.response), 3);
        c.fillStyle = 'rgba(255,255,255,0.6)';
        c.textAlign = 'right';
        c.fillText(`cmd ${(ch.cmd * 100).toFixed(0)}%  ${tr('osd.motor')} ${(ch.response * 100).toFixed(0)}%`, x0 + w - 10, y + 26);
      } else {
        const mid = bx + bw / 2;
        c.fillStyle = 'rgba(255,255,255,0.35)';
        c.fillRect(mid, y + 4, 1, 10);
        c.fillStyle = '#f2a93b';
        const v = Math.max(-1, Math.min(1, ch.cmd));
        c.fillRect(v >= 0 ? mid : mid + v * bw / 2, y + 6, Math.abs(v) * bw / 2, 6);
        // FC setpoint (thin) and measured rate (blue) on a ±1000 deg/s scale
        const sx = (deg) => mid + Math.max(-1, Math.min(1, deg / 1000)) * bw / 2;
        c.fillStyle = 'rgba(255,255,255,0.85)';
        c.fillRect(sx(ch.setpoint) - 1, y + 14, 2, 6);
        c.fillStyle = 'rgba(120,200,255,0.95)';
        c.fillRect(sx(ch.actual) - 1.5, y + 16, 3, 3);
        c.fillStyle = 'rgba(255,255,255,0.6)';
        c.textAlign = 'right';
        c.fillText(`cmd ${v >= 0 ? '+' : ''}${v.toFixed(2)}  sp ${ch.setpoint.toFixed(0)}  gyro ${ch.actual.toFixed(0)}°/s`, x0 + w - 10, y + 26);
      }
    });
    c.restore();
  }

  _drawMessages(c, t) {
    const size = Math.round(18 * Math.max(0.8, Math.min(this.w / 1280, this.h / 760)));
    c.font = `600 ${size}px ${FONT}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    this.messages.forEach((m, i) => {
      const a = Math.min(1, m.t * 2);
      c.globalAlpha = a;
      c.lineWidth = 4; c.strokeStyle = 'rgba(0,0,0,0.75)';
      const y = this.h * 0.28 + i * size * 1.6;
      c.strokeText(m.text, this.w / 2, y);
      c.fillStyle = m.color;
      c.fillText(m.text, this.w / 2, y);
      c.globalAlpha = 1;
    });
  }

  _heading(c, hdg, cx, y, size, text) {
    const span = 90, w = Math.min(420, this.w * 0.35);
    c.save();
    c.strokeStyle = 'rgba(255,255,255,0.8)';
    c.lineWidth = 1.5;
    for (let d = Math.ceil((hdg - span / 2) / 5) * 5; d <= hdg + span / 2; d += 5) {
      const x = cx + ((d - hdg) / span) * w;
      const n = ((d % 360) + 360) % 360;
      c.beginPath();
      c.moveTo(x, y + (n % 15 === 0 ? -6 : -3)); c.lineTo(x, y + 4); c.stroke();
      if (n % 45 === 0) {
        const lbl = compassLabel(n);
        c.font = `600 ${Math.round(size * 0.85)}px ${FONT}`;
        text(lbl, x, y + 16, 'center', '#fff');
      }
    }
    c.restore();
    text(String(Math.round(((hdg % 360) + 360) % 360)).padStart(3, '0'), cx, y - 14, 'center', '#fff');
  }

  // Horizon line relative to the FPV camera: accounts for camera uptilt and FOV.
  _horizon(c, t, cx, cy, s, view) {
    const pitchCam = t.pitch + view.tilt; // degrees, + nose/camera up
    const pxPerDeg = (this.h / 2) / (view.vfov / 2);
    const off = Math.max(-this.h * 0.4, Math.min(this.h * 0.4, pitchCam * pxPerDeg));
    c.save();
    c.translate(cx, cy);
    c.rotate((-t.roll * Math.PI) / 180);
    c.strokeStyle = 'rgba(255,255,255,0.8)';
    c.lineWidth = 2;
    const L = 110 * s;
    c.beginPath();
    c.moveTo(-L, off); c.lineTo(-L * 0.35, off);
    c.moveTo(L * 0.35, off); c.lineTo(L, off);
    c.stroke();
    c.restore();
    // side bars
    c.strokeStyle = 'rgba(255,255,255,0.6)';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(cx - 150 * s, cy - 50 * s); c.lineTo(cx - 150 * s, cy + 50 * s);
    c.moveTo(cx + 150 * s, cy - 50 * s); c.lineTo(cx + 150 * s, cy + 50 * s);
    c.stroke();
  }

  // Right-edge throttle gauge. The bipolar bar is the signed throttle-stick command
  // (non-centering gamepad: rate of change; Normal Drone Mode: climb/descend; keyboard: deviation),
  // filled up (green, +) or down (amber, -) from the zero line. The side marker is the current
  // throttle level 0-100 % (FPV mode). Both come straight from the live stick state.
  _throttleGauge(c, t, x, cy, h, s, size, text) {
    const st = t.sticks || {};
    const v = Math.max(-1, Math.min(1, st.climb ?? 0));
    const w = Math.max(6, 7 * s);
    const top = cy - h / 2;
    c.save();
    c.fillStyle = 'rgba(0,0,0,0.35)';
    c.fillRect(x - w / 2, top, w, h);
    c.strokeStyle = 'rgba(255,255,255,0.55)';
    c.lineWidth = 1.5;
    c.strokeRect(x - w / 2, top, w, h);
    // ticks at -100/-50/0/+50/+100 %
    for (const f of [-1, -0.5, 0, 0.5, 1]) {
      const y = cy - f * h / 2;
      c.beginPath();
      c.moveTo(x - w / 2 - (f === 0 ? 8 : 4) * s, y);
      c.lineTo(x - w / 2, y);
      c.stroke();
    }
    const fillH = Math.abs(v) * h / 2;
    if (fillH > 0.5) {
      c.fillStyle = v > 0 ? 'rgba(77,255,136,0.9)' : 'rgba(255,179,71,0.92)';
      c.fillRect(x - w / 2 + 1.5, v > 0 ? cy - fillH : cy, w - 3, fillH);
    }
    c.fillStyle = 'rgba(255,255,255,0.95)';
    c.fillRect(x - w / 2 - 2, cy - 1, w + 4, 2);
    // throttle level marker (0 % at the bottom, 100 % at the top)
    const normal = t.droneMode === 'normal';
    if (!normal) {
      const ly = top + h - Math.max(0, Math.min(1, t.throttle)) * h;
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.moveTo(x - w / 2 - 3 * s, ly);
      c.lineTo(x - w / 2 - 11 * s, ly - 5 * s);
      c.lineTo(x - w / 2 - 11 * s, ly + 5 * s);
      c.closePath();
      c.fill();
    }
    c.restore();
    c.font = `600 ${Math.round(size * 0.85)}px ${FONT}`;
    const pct = Math.round(Math.abs(v) * 100);
    const label = `${v > 0.005 ? '+' : v < -0.005 ? '−' : '±'}${pct}%`;
    text(label, x + w / 2, top - size * 0.9, 'right', v > 0.005 ? '#4dff88' : v < -0.005 ? '#ffb347' : '#fff');
    text(normal ? tr('osd.climb') : tr('osd.thrInput'), x + w / 2, top + h + size * 0.9, 'right', 'rgba(255,255,255,0.8)');
    if (!normal) text(`${Math.round(t.throttle * 100)}%`, x - w / 2 - 14 * s, top + h - Math.max(0, Math.min(1, t.throttle)) * h, 'right', '#fff');
  }

  _sticks(c, st, x, y, sz) {
    const box = (bx, sxv, syv) => {
      c.strokeStyle = 'rgba(255,255,255,0.5)';
      c.strokeRect(bx, y, sz, sz);
      c.fillStyle = '#fff';
      c.beginPath();
      c.arc(bx + sz / 2 + sxv * sz / 2, y + sz / 2 - syv * sz / 2, 4, 0, Math.PI * 2);
      c.fill();
    };
    box(x, st.yaw, st.throttle * 2 - 1);
    box(x + sz + 12, st.roll, -st.pitch);
  }
}

export function fmtTime(sec) {
  if (!isFinite(sec)) return '--:--';
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(1).padStart(4, '0')}`;
}

export function fmtLap(sec) {
  if (sec === null || sec === undefined || !isFinite(sec)) return '—';
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return m > 0 ? `${m}:${s.toFixed(3).padStart(6, '0')}` : s.toFixed(3);
}
