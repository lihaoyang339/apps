// Freestyle trick detection from body angular rates and altitude change.

export class TrickTracker {
  constructor(sim, onTrick) {
    this.sim = sim;
    this.onTrick = onTrick;
    this.reset();
  }

  reset() {
    this.roll = 0; this.pitch = 0; this.yaw = 0;
    this.idle = 0;
    this.startAlt = 0;
    this.minAlt = Infinity; this.maxAlt = -Infinity;
    this.count = 0;
    this.active = false;
  }

  update(dt) {
    const sim = this.sim;
    if (!sim.fc.armed || sim.crashed) { this.reset(); return; }
    const w = sim.physics.omega;
    const fast = Math.hypot(w.x, w.z) > 2.5 || Math.abs(w.y) > 3.5;
    const alt = sim.physics.position.y;
    if (fast && !this.active) { this.active = true; this.startAlt = alt; this.minAlt = alt; this.maxAlt = alt; this.roll = this.pitch = this.yaw = 0; }
    if (!this.active) return;
    this.roll += -w.z * dt;
    this.pitch += -w.x * dt;
    this.yaw += -w.y * dt;
    this.minAlt = Math.min(this.minAlt, alt);
    this.maxAlt = Math.max(this.maxAlt, alt);
    this.idle = fast ? 0 : this.idle + dt;
    if (this.idle > 0.35) this._finish(alt);
  }

  _finish(alt) {
    this.active = false;
    const turns = (a) => Math.round(Math.abs(a) / (Math.PI * 2) - 0.08);
    const r = turns(this.roll), p = turns(this.pitch), y = turns(this.yaw);
    const half = (a) => Math.abs(a) > Math.PI * 0.85 && Math.abs(a) < Math.PI * 1.25;
    let name = null;
    const rise = this.maxAlt - this.startAlt, drop = this.maxAlt - alt;
    if (p >= 1 && this.pitch < 0 && rise > 3 && drop > 3 && r === 0) name = 'Power loop';
    else if (half(this.roll) && half(this.pitch) && this.startAlt - alt > 2.5) name = 'Split-S';
    else if (p >= 1 && r >= 1) name = 'Corkscrew';
    else if (p >= 1) name = (p > 1 ? `${p}x ` : '') + (this.pitch > 0 ? 'Front flip' : 'Back flip');
    else if (r >= 1) name = (r > 1 ? `${r}x ` : '') + 'Roll';
    else if (y >= 1) name = (y > 1 ? `${y}x ` : '') + 'Yaw spin';
    if (name) { this.count++; this.onTrick?.(name); }
  }
}
