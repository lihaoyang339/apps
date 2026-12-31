import * as THREE from 'three';
import { t } from '../i18n/I18n.js';

// Race / time-trial logic: countdown, ordered gate checkpoints with direction and bounds tests,
// missed-gate detection and penalties, laps, results, personal bests and ghost recording.

export const MISSED_GATE_PENALTY = 2.0;

export class RaceManager {
  constructor({ sim, gates, startIndex = 0, count, course, mode, laps, audio, osd, settings, recordKey, onFinish }) {
    this.sim = sim;
    this.gates = gates;
    this.first = startIndex;
    this.count = count;
    this.course = course;
    this.mode = mode;                      // 'race' | 'timeTrial'
    this.laps = mode === 'race' ? laps : 1;
    this.audio = audio; this.osd = osd; this.settings = settings;
    this.recordKey = recordKey;
    this.onFinish = onFinish;
    this.state = 'idle';
    this.hook = (prev, cur) => this._step(prev, cur);
    sim.stepHooks.push(this.hook);
    this.ghostRec = [];
    this.ghost = settings.loadGhost(recordKey);
    this.reset();
  }

  dispose() {
    const i = this.sim.stepHooks.indexOf(this.hook);
    if (i >= 0) this.sim.stepHooks.splice(i, 1);
    this.gates.resetStates();
  }

  get gateList() { return this.gates.gates.slice(this.first, this.first + this.count); }

  reset() {
    this.state = 'countdown';
    this.countdown = 3.0;
    this._lastBeep = 4;
    this.time = 0;
    this.lap = 0;
    this.next = 0;            // index into course gates
    this.lapStart = 0;
    this.lapTimes = [];
    this.penalty = 0;
    this.missed = 0;
    this.splits = [];
    this.lastGate = -1;
    this.ghostRec = [];
    this._ghostT = 0;
    this.result = null;
    this._refreshGates();
  }

  canArm() { return this.state === 'running' || this.state === 'finished'; }

  _refreshGates() {
    const n = this.count;
    for (let i = 0; i < n; i++) {
      let st = 'idle';
      if (this.state === 'running' || this.state === 'countdown') {
        if (i === this.next) st = 'next';
        else if (i === (this.next + 1) % n) st = 'after';
      }
      this.gates.setState(this.first + i, st);
    }
  }

  update(dt) {
    if (this.state === 'countdown') {
      this.countdown -= dt;
      const n = Math.ceil(this.countdown);
      if (n < this._lastBeep && n >= 0) {
        this._lastBeep = n;
        if (n > 0) { this.audio.countdown(n); this.osd.flash(String(n), 0.9, '#ffffff'); }
      }
      if (this.countdown <= 0) {
        this.state = 'running';
        this.audio.countdown(0);
        this.osd.flash(t('race.go'), 1.0, '#4dff88');        this.time = 0;
        this.lapStart = 0;
        // first gate of a lap course is the start/finish line: it is armed behind the drone
        if (this.mode === 'race') { this.next = 1 % this.count; this._refreshGates(); }
      }
      return;
    }
    if (this.state === 'running') {
      this.time += dt;
      this._ghostT += dt;
      if (this._ghostT >= 0.05) {
        this._ghostT = 0;
        const p = this.sim.physics.position, q = this.sim.physics.quaternion;
        this.ghostRec.push(+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2), +q.x.toFixed(3), +q.y.toFixed(3), +q.z.toFixed(3), +q.w.toFixed(3));
      }
    }
  }

  // runs inside the fixed-step loop
  _step(prev, cur) {
    if (this.state !== 'running') return;
    const list = this.gateList;
    const n = list.length;
    const g = list[this.next];
    if (this.gates.crossed(g, prev, cur, 0.02)) { this._passed(this.next); return; }
    // flew through the gate after the expected one: the expected one was missed
    const g2 = list[(this.next + 1) % n];
    if (n > 2 && this.gates.crossed(g2, prev, cur, 0.02)) {
      this._miss(this.next);
      this._passed((this.next + 1) % n);
      return;
    }
    // passed beside the expected gate
    if (this.gates.passedPlane(g, prev, cur, 7)) this._miss(this.next, true);
  }

  _miss(idx, advance = false) {
    this.missed++;
    this.penalty += MISSED_GATE_PENALTY;
    this.gates.setState(this.first + idx, 'missed');
    this.audio.missed();
    this.osd.flash(t('race.missedGate', { n: idx + 1, seconds: MISSED_GATE_PENALTY.toFixed(1) }), 1.6, '#ff5a4a');
    if (advance) this._passed(idx, true);
  }

  _passed(idx, silent = false) {
    const list = this.gateList;
    const n = list.length;
    this.lastGate = idx;
    const isFinishGate = this.mode === 'race' ? idx === 0 : idx === n - 1;
    if (!silent) { this.audio.checkpoint(); this.gates.setState(this.first + idx, 'done'); }
    this.splits.push({ gate: idx, t: this.time });
    if (isFinishGate) {
      const lapTime = this.time - this.lapStart;
      this.lapTimes.push(lapTime);
      this.lapStart = this.time;
      this.lap++;
      if (this.lap >= this.laps) { this._finish(); return; }
      this.audio.lap();
      this.osd.flash(t('race.lapFlash', { n: this.lap, time: lapTime.toFixed(2) }), 2, '#ffffff');
    }
    this.next = (idx + 1) % n;
    this._refreshGates();
  }

  _finish() {
    this.state = 'finished';
    const total = this.time + this.penalty;
    const bestLap = this.lapTimes.length ? Math.min(...this.lapTimes) : null;
    const prevBest = this.settings.best(this.recordKey);
    const pb = this.settings.submit(this.recordKey, { time: total, laps: this.lapTimes, penalty: this.penalty });
    let lapPB = false;
    if (bestLap !== null) lapPB = this.settings.submitLap(this.recordKey, bestLap);
    if (pb) this.settings.saveGhost(this.recordKey, { dt: 0.05, data: this.ghostRec, time: total });
    this.result = { total, raw: this.time, penalty: this.penalty, missed: this.missed, laps: this.lapTimes, bestLap, pb, lapPB, prevBest: prevBest?.time ?? null };
    this.audio.success();
    this.gates.resetStates();
    this.onFinish?.(this.result);
  }

  // Respawn point after a crash: the last gate passed (or the start), facing the next gate.
  respawnPoint() {
    const list = this.gateList;
    if (this.state !== 'running' || this.lastGate < 0) return null;
    const g = list[this.lastGate];
    const nextG = list[(this.lastGate + 1) % list.length];
    const dir = nextG.center.clone().sub(g.center);
    const yaw = Math.atan2(-dir.x, -dir.z);
    const p = g.center.clone().add(dir.normalize().multiplyScalar(1.5));
    return { p, yaw };
  }

  // HUD lines
  status() {
    const best = this.settings.best(this.recordKey);
    return {
      state: this.state, countdown: this.countdown, time: this.time + this.penalty, penalty: this.penalty,
      lap: Math.min(this.lap + 1, this.laps), laps: this.laps, gate: this.next + 1, gates: this.count,
      lastLap: this.lapTimes.length ? this.lapTimes[this.lapTimes.length - 1] : null,
      best: best ? best.time : null, mode: this.mode,
    };
  }

  nextGateCenter() {
    if (this.state !== 'running' && this.state !== 'countdown') return null;
    return this.gateList[this.next]?.center || null;
  }
}

// Plays back a recorded run as a translucent drone silhouette.
export class GhostPlayer {
  constructor(ghost, mesh) {
    this.ghost = ghost;
    this.mesh = mesh;
    this.q = new THREE.Quaternion();
    this.q2 = new THREE.Quaternion();
  }

  update(time) {
    const d = this.ghost.data;
    const n = d.length / 7;
    if (n < 2) { this.mesh.visible = false; return; }
    const f = time / this.ghost.dt;
    const i = Math.floor(f);
    if (i >= n - 1) { this.mesh.visible = false; return; }
    this.mesh.visible = true;
    const t = f - i;
    const a = i * 7, b = (i + 1) * 7;
    this.mesh.position.set(d[a] + (d[b] - d[a]) * t, d[a + 1] + (d[b + 1] - d[a + 1]) * t, d[a + 2] + (d[b + 2] - d[a + 2]) * t);
    this.q.set(d[a + 3], d[a + 4], d[a + 5], d[a + 6]);
    this.q2.set(d[b + 3], d[b + 4], d[b + 5], d[b + 6]);
    this.mesh.quaternion.slerpQuaternions(this.q, this.q2, t);
  }
}
