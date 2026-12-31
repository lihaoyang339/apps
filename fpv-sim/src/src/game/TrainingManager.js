import * as THREE from 'three';
import { GateSet } from '../world/Gates.js';
import { t } from '../i18n/I18n.js';

// Progressive training exercises. Each exercise is evaluated from the actual flight state
// (position, velocity, attitude, angular rates, contacts) — never passed by elapsed time alone.
// Display names and briefs are looked up from the central i18n dictionary by exercise id.

const UP = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3();
const _f = new THREE.Vector3();

export const EXERCISES = [
  { id: 'throttle', mode: 'angle' },
  { id: 'hover', mode: 'angle' },
  { id: 'pitchroll', mode: 'angle' },
  { id: 'yaw', mode: 'angle' },
  { id: 'turns', mode: 'acro' },
  { id: 'figure8', mode: 'acro' },
  { id: 'gates', mode: 'acro' },
  { id: 'powerloop', mode: 'acro' },
  { id: 'landing', mode: 'angle' },
];

export class TrainingManager {
  constructor({ sim, scene, collision, origin, register, audio, osd, onComplete }) {
    this.sim = sim;
    this.scene = scene;
    this.collision = collision;
    this.origin = new THREE.Vector3(...origin);
    this.register = register;
    this.audio = audio; this.osd = osd;
    this.onComplete = onComplete;
    this.group = new THREE.Group();
    this.group.name = 'training';
    scene.add(this.group);
    this.exercise = null;
    this.hook = (prev, cur) => this._step(prev, cur);
    sim.stepHooks.push(this.hook);
    this.mats = {
      ring: this._mat(0x30ff7a, 2.5), ringNext: this._mat(0xffd84a, 3.5), ringDone: this._mat(0x2a2a2a, 0.2),
      band: new THREE.MeshBasicMaterial({ color: 0x40ff90, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }),
      pole: this._mat(0xff6a1a, 0.5),
      pad: new THREE.MeshStandardMaterial({ color: 0x2b2d30, roughness: 0.8 }),
    };
    register(this.mats.pad, {});
  }

  _mat(color, emissive) {
    const m = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: new THREE.Color(color), emissiveIntensity: emissive, roughness: 0.5 });
    this.register(m, {});
    return m;
  }

  dispose() {
    const i = this.sim.stepHooks.indexOf(this.hook);
    if (i >= 0) this.sim.stepHooks.splice(i, 1);
    this.clear();
    this.scene.remove(this.group);
  }

  clear() {
    for (const c of [...this.group.children]) { this.group.remove(c); c.traverse?.((o) => o.geometry?.dispose()); }
    this.rings = [];
    this.gateSet = null;
  }

  spawnFor() {
    return { p: this.origin.clone().add(new THREE.Vector3(0, 0.05, 6)), yaw: 0 };
  }

  start(id) {
    this.clear();
    const def = EXERCISES.find((e) => e.id === id);
    this.exercise = { ...def, progress: 0, done: false, state: {} };
    const O = this.origin;
    const st = this.exercise.state;
    const ring = (p, yaw, r = 1.6) => {
      const m = new THREE.Mesh(new THREE.TorusGeometry(r, 0.07, 10, 48), this.mats.ring);
      m.position.copy(p);
      m.rotation.y = yaw;
      this.group.add(m);
      const q = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
      this.rings.push({ mesh: m, center: p.clone(), quaternion: q, r });
      return m;
    };
    switch (id) {
      case 'throttle': {
        const band = new THREE.Mesh(new THREE.CylinderGeometry(12, 12, 2, 48, 1, true), this.mats.band);
        band.position.copy(O).add(new THREE.Vector3(0, 3, 0));
        this.group.add(band);
        st.inBand = 0;
        break;
      }
      case 'hover': {
        st.target = O.clone().add(new THREE.Vector3(0, 3, -6));
        const s = new THREE.Mesh(new THREE.SphereGeometry(1.5, 32, 16), this.mats.band);
        s.position.copy(st.target);
        this.group.add(s);
        const core = new THREE.Mesh(new THREE.SphereGeometry(0.08, 12, 8), this.mats.ringNext);
        core.position.copy(st.target);
        this.group.add(core);
        st.hold = 0;
        break;
      }
      case 'pitchroll': {
        const pts = [[0, 3, -12, 0], [10, 3, -12, -Math.PI / 2], [10, 3, 2, Math.PI], [0, 3, 2, Math.PI / 2]];
        for (const [x, y, z, yaw] of pts) ring(O.clone().add(new THREE.Vector3(x, y, z)), yaw);
        st.next = 0;
        st.yaw0 = null;
        break;
      }
      case 'yaw': {
        st.pole = O.clone().add(new THREE.Vector3(0, 0, -14));
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 8, 12), this.mats.pole);
        pole.position.copy(st.pole).add(new THREE.Vector3(0, 4, 0));
        this.group.add(pole);
        this.collision.addCapsule(st.pole.clone(), st.pole.clone().add(new THREE.Vector3(0, 8, 0)), 0.15, { material: 'metal' });
        st.angle = 0; st.prevAz = null;
        break;
      }
      case 'turns': {
        const c = O.clone().add(new THREE.Vector3(0, 0, -30));
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          const p = c.clone().add(new THREE.Vector3(Math.sin(a) * 24, 4, Math.cos(a) * 24));
          ring(p, a + Math.PI / 2 + Math.PI, 1.8);
        }
        st.next = 0;
        break;
      }
      case 'figure8': {
        const c = O.clone().add(new THREE.Vector3(0, 0, -30));
        for (const dx of [-16, 16]) {
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 7, 12), this.mats.pole);
          pole.position.copy(c).add(new THREE.Vector3(dx, 3.5, 0));
          this.group.add(pole);
          this.collision.addCapsule(c.clone().add(new THREE.Vector3(dx, 0, 0)), c.clone().add(new THREE.Vector3(dx, 7, 0)), 0.3, { material: 'metal' });
        }
        // checkpoints: centre (heading north), far side of left pylon, centre (heading north), far side of right pylon
        ring(c.clone().add(new THREE.Vector3(0, 3, 0)), 0, 2.5);
        ring(c.clone().add(new THREE.Vector3(-30, 3, 0)), Math.PI, 3);
        ring(c.clone().add(new THREE.Vector3(0, 3, 0.2)), 0, 2.5);
        ring(c.clone().add(new THREE.Vector3(30, 3, 0)), Math.PI, 3);
        this.rings[2].mesh.visible = false;
        st.next = 0;
        break;
      }
      case 'gates':
      case 'powerloop': {
        this.gateSet = new GateSet();
        const specs = id === 'gates'
          ? [[0, 1.9, -10, 0], [8, 1.9, -26, -0.6], [22, 1.9, -36, -Math.PI / 2], [36, 2.6, -26, -2.4], [26, 1.9, -8, Math.PI * 0.8]]
          : [[0, 2.4, -14, 0]];
        for (const [x, y, z, yaw] of specs) this.gateSet.add({ p: [O.x + x, O.y + y, O.z + z], yaw }, this.collision, this.register);
        this.gateSet.finalize();
        this.group.add(this.gateSet.group);
        st.next = 0;
        st.loops = 0;
        st.pitchAcc = 0;
        st.armedLoop = false;
        this.gateSet.setState(0, 'next');
        break;
      }
      case 'landing': {
        st.pad = O.clone().add(new THREE.Vector3(0, 0, -16));
        const pad = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.0, 0.06, 40), this.mats.pad);
        pad.position.copy(st.pad).add(new THREE.Vector3(0, 0.03, 0));
        pad.receiveShadow = true;
        this.group.add(pad);
        const mark = new THREE.Mesh(new THREE.RingGeometry(0.72, 0.8, 40), this.mats.ringNext);
        mark.rotation.x = -Math.PI / 2;
        mark.position.copy(st.pad).add(new THREE.Vector3(0, 0.065, 0));
        this.group.add(mark);
        this.collision.addBox(st.pad.clone().add(new THREE.Vector3(0, 0.03, 0)), new THREE.Vector3(2, 0.06, 2), null, { material: 'concrete' });
        st.touch = null; st.settle = 0; st.airborne = false;
        break;
      }
    }
    this._highlight();
    return this.exercise;
  }

  _highlight() {
    if (!this.rings) return;
    const st = this.exercise?.state;
    this.rings.forEach((r, i) => { r.mesh.material = st && i === st.next ? this.mats.ringNext : i < (st?.next ?? 0) ? this.mats.ringDone : this.mats.ring; });
  }

  _ringCrossed(r, prev, cur) {
    const inv = r.quaternion.clone().invert();
    const a = prev.clone().sub(r.center).applyQuaternion(inv);
    const b = cur.clone().sub(r.center).applyQuaternion(inv);
    if (!(a.z > 0 && b.z <= 0)) return false;
    const t = a.z / (a.z - b.z);
    const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
    return x * x + y * y < r.r * r.r;
  }

  _step(prev, cur) {
    const ex = this.exercise;
    if (!ex || ex.done) return;
    const st = ex.state;
    if (this.rings && this.rings.length && st.next !== undefined && st.next < this.rings.length) {
      if (this._ringCrossed(this.rings[st.next], prev, cur)) this._advanceRing();
    }
    if (this.gateSet) {
      const g = this.gateSet.gates[st.next];
      if (ex.id === 'gates' && g && this.gateSet.crossed(g, prev, cur)) {
        this.gateSet.setState(st.next, 'done');
        st.next++;
        this.audio.checkpoint();
        ex.progress = st.next / this.gateSet.gates.length;
        if (st.next >= this.gateSet.gates.length) this._complete();
        else this.gateSet.setState(st.next, 'next');
      }
      if (ex.id === 'powerloop' && g && this.gateSet.crossed(g, prev, cur)) {
        if (st.armedLoop && Math.abs(st.pitchAcc) > 5.2) {
          st.loops++;
          this.audio.checkpoint();
          this.osd.flash(t('training.powerLoop'), 1.2, '#4dff88');
          this._complete();
        } else {
          st.armedLoop = true;
          st.pitchAcc = 0;
          this.audio.checkpoint();
        }
      }
    }
  }

  _advanceRing() {
    const st = this.exercise.state;
    st.next++;
    this.audio.checkpoint();
    this.exercise.progress = st.next / this.rings.length;
    this._highlight();
    if (st.next >= this.rings.length) this._complete();
  }

  _complete() {
    const ex = this.exercise;
    if (ex.done) return;
    ex.done = true;
    ex.progress = 1;
    this.audio.success();
    this.osd.flash(t('training.exerciseComplete'), 2.5, '#4dff88');
    this.onComplete?.(ex.id);
  }

  fail(reason) {
    const ex = this.exercise;
    if (!ex || ex.done) return;
    this.osd.flash(reason, 1.8, '#ff5a4a');
    this.audio.missed();
    this.start(ex.id);
  }

  // per frame
  update(dt) {
    const ex = this.exercise;
    if (!ex || ex.done) return;
    const sim = this.sim, ph = sim.physics, st = ex.state;
    const p = ph.position;
    const alt = p.y - this.origin.y;
    switch (ex.id) {
      case 'throttle': {
        const inBand = alt > 2 && alt < 4 && Math.hypot(p.x - this.origin.x, p.z - this.origin.z) < 12;
        if (inBand) st.inBand += dt;
        ex.progress = Math.min(1, st.inBand / 10);
        ex.hint = inBand ? t('training.hint.inBand') : alt < 2 ? t('training.hint.climb') : alt >= 4 ? t('training.hint.descend') : t('training.hint.returnToBand');
        if (st.inBand >= 10) this._complete();
        break;
      }
      case 'hover': {
        const d = p.distanceTo(st.target);
        const ok = d < 1.5 && ph.velocity.length() < 1.5;
        st.hold = ok ? st.hold + dt : Math.max(0, st.hold - dt * 2);
        ex.progress = Math.min(1, st.hold / 8);
        ex.hint = ok ? t('training.hint.holding', { seconds: st.hold.toFixed(1) }) : t('training.hint.distance', { d: d.toFixed(1) });
        if (st.hold >= 8) this._complete();
        break;
      }
      case 'pitchroll': {
        _f.set(0, 0, -1).applyQuaternion(ph.quaternion);
        const yaw = Math.atan2(-_f.x, -_f.z);
        if (sim.fc.armed && alt > 0.5) {
          if (st.yaw0 === null) st.yaw0 = yaw;
          let dy = Math.abs(yaw - st.yaw0); if (dy > Math.PI) dy = 2 * Math.PI - dy;
          ex.hint = t('training.hint.yawDrift', { deg: Math.round(dy * 180 / Math.PI) });
          if (dy > 0.7) this.fail(t('training.fail.yawTooFar'));
        }
        break;
      }
      case 'yaw': {
        _v.copy(st.pole).sub(p); _v.y = 0;
        const dist = _v.length();
        _f.set(0, 0, -1).applyQuaternion(ph.quaternion); _f.y = 0; _f.normalize();
        const facing = _v.normalize().dot(_f);
        const az = Math.atan2(p.x - st.pole.x, p.z - st.pole.z);
        const ok = dist > 5 && dist < 14 && facing > 0.85 && alt > 1;
        if (st.prevAz !== null && ok) {
          let d = az - st.prevAz;
          if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI;
          st.angle += d;
        }
        st.prevAz = az;
        ex.progress = Math.min(1, Math.abs(st.angle) / (Math.PI * 2));
        ex.hint = ok ? t('training.hint.orbit', { deg: Math.round(Math.abs(st.angle) * 180 / Math.PI) }) : dist < 5 ? t('training.hint.tooClose') : dist > 14 ? t('training.hint.tooFar') : facing <= 0.85 ? t('training.hint.facePole') : t('training.hint.climb');
        if (Math.abs(st.angle) >= Math.PI * 2) this._complete();
        break;
      }
      case 'turns': {
        if (sim.fc.armed && (alt > 8.5 || (alt < 1.5 && st.next > 0))) ex.hint = t('training.hint.altitudeBand'); else ex.hint = t('training.hint.ring', { n: Math.min(st.next + 1, 6), total: 6 });
        break;
      }
      case 'figure8': ex.hint = [t('training.hint.centre'), t('training.hint.leftPylon'), t('training.hint.backCentre'), t('training.hint.rightPylon')][Math.min(3, st.next)]; break;
      case 'gates': ex.hint = t('training.hint.gate', { n: Math.min(st.next + 1, 5), total: 5 }); if (sim.crashed) this.fail(t('training.fail.crashed')); break;
      case 'powerloop': {
        if (st.armedLoop) st.pitchAcc += -sim.physics.omega.x * dt;
        ex.hint = st.armedLoop ? t('training.hint.loopDeg', { deg: Math.round(Math.abs(st.pitchAcc) * 57.3) }) : t('training.hint.loopThru');
        ex.progress = st.armedLoop ? Math.min(0.95, Math.abs(st.pitchAcc) / 6.28) : 0;
        if (st.armedLoop && Math.abs(st.pitchAcc) > 9) { st.armedLoop = false; st.pitchAcc = 0; }
        break;
      }
      case 'landing': {
        const d = Math.hypot(p.x - st.pad.x, p.z - st.pad.z);
        const up = _v.set(0, 1, 0).applyQuaternion(ph.quaternion).y;
        if (alt > 1.5) st.airborne = true;
        const onPad = d < 1.0 && alt < 0.2 && ph.groundDistance < 0.12;
        if (st.airborne && onPad && !st.touch) {
          st.touch = { speed: sim.lastImpact && sim.time - (sim.lastImpactTime || 0) < 0.3 ? sim.lastImpact.speed : Math.abs(ph.velocity.y), d };
        }
        if (st.touch) {
          const settled = ph.velocity.length() < 0.15 && (sim.sticks.throttle < 0.08 || !sim.fc.armed);
          st.settle = settled ? st.settle + dt : 0;
          ex.hint = t('training.hint.touchdown', { speed: st.touch.speed.toFixed(2), d: d.toFixed(2) });
          if (st.settle > 1.5) {
            if (st.touch.speed < 1.2 && d < 0.8 && up > 0.95) this._complete();
            else this.fail(st.touch.speed >= 1.2 ? t('training.fail.tooFast') : d >= 0.8 ? t('training.fail.offCentre') : t('training.fail.notLevel'));
          }
          if (alt > 0.6) st.touch = null;
        } else ex.hint = st.airborne ? t('training.hint.padDistance', { d: d.toFixed(1) }) : t('training.hint.takeoff');
        break;
      }
    }
  }
}
