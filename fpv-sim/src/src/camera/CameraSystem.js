import * as THREE from 'three';

// Camera rigs. They only read the (interpolated) drone transform; nothing here
// feeds back into the simulation, so switching views never changes flight state.
//  fpv       : rigidly attached to the camera mount with uptilt, plus motor/frame vibration
//  chase     : spring-damped follow behind the direction of travel, collision aware
//  orbit     : chase with mouse-controlled azimuth/elevation and zoom
//  cinematic : lazy, low follow with lead
//  los       : line-of-sight from the pilot's spot (spawn), like flying without goggles

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qTilt = new THREE.Quaternion();
const _e = new THREE.Euler();
const _m = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);
const AXIS_X = new THREE.Vector3(1, 0, 0);

export const THIRD_PERSON_STYLES = ['chase', 'orbit', 'cinematic', 'los'];

// 1D value noise in [-1, 1] with smooth interpolation (deterministic, allocation free).
function hash1(n, seed) { const x = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453; return x - Math.floor(x); }
function smoothNoise(x, seed) {
  const i = Math.floor(x), f = x - i;
  const u = f * f * (3 - 2 * f);
  return (hash1(i, seed) * (1 - u) + hash1(i + 1, seed) * u) * 2 - 1;
}

export class CameraSystem {
  constructor(aspect) {
    this.fpvCamera = new THREE.PerspectiveCamera(80, aspect, 0.03, 3000);
    this.extCamera = new THREE.PerspectiveCamera(62, aspect, 0.05, 3000);
    this.mode = 'fpv';
    this.thirdStyle = 'chase';
    this.settings = {
      fov: 120,            // horizontal FOV of the FPV camera
      tilt: 30,            // uptilt degrees
      vibration: 0.5,
      chaseDistance: 1.6,
      chaseHeight: 0.45,
      chaseAngle: 8,
      chaseFov: 70,
      chaseStiffness: 9,
    };
    this.cameraOffset = new THREE.Vector3(0, 0.028, -0.052);
    this.collision = null;
    this.pilotPosition = new THREE.Vector3(0, 1.7, 6);
    this._chasePos = new THREE.Vector3();
    this._chaseVel = new THREE.Vector3();
    this._chaseLook = new THREE.Vector3();
    this._heading = new THREE.Vector3(0, 0, -1);
    this._initialized = false;
    this.orbit = { azimuth: 0, elevation: 0.25, distance: 2.4, dragging: false };
    this._vibT = 0;
    this._shake = 0;
    this.lastClearance = Infinity;
    this._transition = 0;
    this._fromPos = new THREE.Vector3();
    this._fromQuat = new THREE.Quaternion();
    this._fromFov = 70;
    this.output = this.fpvCamera;
    this._lastAspect = aspect;
    this.setAspect(aspect);
  }

  setAspect(aspect) {
    // a page loaded in a hidden / zero-size window reports 0/0: keep the last usable aspect
    if (!(aspect > 0 && isFinite(aspect))) aspect = this._lastAspect > 0 && isFinite(this._lastAspect) ? this._lastAspect : 16 / 10;
    this._lastAspect = aspect;
    for (const c of [this.fpvCamera, this.extCamera]) c.aspect = aspect;
    this._applyFov();
  }

  _applyFov() {
    const hfov = THREE.MathUtils.degToRad(this.settings.fov);
    const vfov = 2 * Math.atan(Math.tan(hfov / 2) / this._lastAspect);
    this.fpvCamera.fov = THREE.MathUtils.radToDeg(vfov);
    this.fpvCamera.updateProjectionMatrix();
    this.extCamera.fov = this.settings.chaseFov;
    this.extCamera.updateProjectionMatrix();
  }

  configure(s) {
    Object.assign(this.settings, s);
    this._applyFov();
  }

  // Toggle FPV <-> third person. Returns new mode. Never touches the simulation.
  toggle() {
    this._beginTransition();
    this.mode = this.mode === 'fpv' ? 'third' : 'fpv';
    if (this.mode === 'third') this._initialized = false;
    return this.mode;
  }

  setMode(mode) {
    if (mode === this.mode) return;
    this._beginTransition();
    this.mode = mode;
    if (mode === 'third') this._initialized = false;
  }

  cycleThirdStyle() {
    const i = THIRD_PERSON_STYLES.indexOf(this.thirdStyle);
    this.thirdStyle = THIRD_PERSON_STYLES[(i + 1) % THIRD_PERSON_STYLES.length];
    this._initialized = false;
    return this.thirdStyle;
  }

  _beginTransition() {
    this._fromPos.copy(this.output.position);
    this._fromQuat.copy(this.output.quaternion);
    this._fromFov = this.output.fov;
    this._transition = 0.22;
  }

  resetFollow() { this._initialized = false; }

  // dronePos/droneQuat: interpolated render transform. motors: MotorSystem (for vibration).
  update(dt, dronePos, droneQuat, velocity, motors, propwash = 0) {
    if (this.mode === 'fpv') this._updateFPV(dt, dronePos, droneQuat, motors, propwash);
    else this._updateThird(dt, dronePos, droneQuat, velocity);
    const cam = this.mode === 'fpv' ? this.fpvCamera : this.extCamera;
    if (this._transition > 0) {
      // short blend between rigs; purely visual, flight input is never delayed
      this._transition = Math.max(0, this._transition - dt);
      const t = 1 - this._transition / 0.22;
      const s = t * t * (3 - 2 * t);
      this.extCamera.position.lerpVectors(this._fromPos, cam.position, s);
      this.extCamera.quaternion.slerpQuaternions(this._fromQuat, cam.quaternion, s);
      if (cam !== this.extCamera) {
        this.extCamera.fov = THREE.MathUtils.lerp(this._fromFov, cam.fov, s);
        this.extCamera.updateProjectionMatrix();
      }
      this.output = s >= 1 ? cam : this.extCamera;
      if (s >= 1) this._applyFov();
    } else {
      this.output = cam;
    }
    this._updateNear(this.output, dronePos, dt);
    this.output.updateMatrixWorld();
    return this.output;
  }

  // Dynamic near plane. Depth precision is set mostly by the near distance: with a fixed 3 cm near
  // plane, ground layers a few centimetres apart (runway on grass, decals, pads) z-fight once they
  // are more than ~100 m away, i.e. whenever the drone flies high. The near plane is pushed out to
  // ~40 % of the distance to the closest collider (ground, walls, trees, gates, cables), so nothing
  // the camera can approach is ever clipped, and it snaps back in instantly when something gets close.
  _updateNear(cam, dronePos, dt) {
    if (!this.collision) return;
    let clear = this.collision.clearance(cam.position, 6);
    this.lastClearance = clear;
    if (cam === this.extCamera) clear = Math.min(clear, Math.max(0, cam.position.distanceTo(dronePos) - 0.3));
    let target = THREE.MathUtils.clamp(clear * 0.4, 0.02, 2.0);
    // very wide FPV lenses can see the drone's own props a few centimetres away
    if (cam === this.fpvCamera && this.settings.fov > 135) target = Math.min(target, 0.04);
    const cur = cam.near;
    const next = target < cur ? target : cur + (target - cur) * Math.min(1, dt * 4);
    if (Math.abs(next - cur) > cur * 0.01) {
      cam.near = next;
      cam.updateProjectionMatrix();
    }
  }

  _updateFPV(dt, pos, quat, motors, propwash) {
    const cam = this.fpvCamera;
    _v.copy(this.cameraOffset).applyQuaternion(quat);
    cam.position.copy(pos).add(_v);
    _qTilt.setFromAxisAngle(AXIS_X, THREE.MathUtils.degToRad(this.settings.tilt));
    cam.quaternion.copy(quat).multiply(_qTilt);
    // Vibration from the actual flight state, as smooth band-limited noise (never per-frame random
    // jumps): fast micro-jitter from prop/motor imbalance that grows with load, a slow wobble from
    // frame flex, turbulence and propwash, and a decaying jolt after impacts.
    const amp = this.settings.vibration;
    if (amp > 0 && motors) {
      this._vibT += dt;
      const t = this._vibT;
      const load = Math.min(1, motors.averageRpm / 30000);
      const hf = (0.00022 + 0.001 * load * load) * amp;
      const lf = (0.00035 * load + 0.005 * propwash) * amp + this._shake;
      const rx = hf * smoothNoise(t * 47, 1) + lf * smoothNoise(t * 4.3, 2);
      const ry = (hf * smoothNoise(t * 41, 3) + lf * smoothNoise(t * 3.7, 4)) * 0.5;
      const rz = hf * smoothNoise(t * 53, 5) + lf * smoothNoise(t * 5.1, 6);
      _e.set(rx, ry, rz);
      _q.setFromEuler(_e);
      cam.quaternion.multiply(_q);
    }
    this._shake *= Math.exp(-dt * 7);
  }

  // Short camera jolt after a collision (radians of wobble amplitude); purely visual.
  addShake(amount) { this._shake = Math.min(0.03, this._shake + amount); }

  _updateThird(dt, pos, quat, velocity) {
    const cam = this.extCamera;
    const s = this.settings;
    const style = this.thirdStyle;
    // heading: horizontal travel direction blended with the drone's facing; ignores flips
    _v.set(0, 0, -1).applyQuaternion(quat); _v.y = 0;
    if (_v.lengthSq() < 0.01) { _v.set(0, 1, 0).applyQuaternion(quat); _v.y = 0; _v.negate(); }
    _v.normalize();
    const hv = _v2.set(velocity.x, 0, velocity.z);
    const sp = hv.length();
    if (sp > 2) _v.lerp(hv.multiplyScalar(1 / sp), Math.min(0.85, (sp - 2) / 10)).normalize();
    const headingRate = style === 'cinematic' ? 1.2 : 3.5;
    this._heading.lerp(_v, 1 - Math.exp(-dt * headingRate)).normalize();

    let desired = new THREE.Vector3();
    let look = new THREE.Vector3().copy(pos);
    if (style === 'los') {
      desired.copy(this.pilotPosition);
      cam.fov = THREE.MathUtils.clamp(70 - pos.distanceTo(desired) * 0.25, 18, 70);
      cam.updateProjectionMatrix();
    } else if (style === 'orbit') {
      const o = this.orbit;
      const ce = Math.cos(o.elevation);
      desired.set(Math.sin(o.azimuth) * ce, Math.sin(o.elevation), Math.cos(o.azimuth) * ce).multiplyScalar(o.distance).add(pos);
    } else {
      const dist = style === 'cinematic' ? s.chaseDistance * 2.2 : s.chaseDistance;
      const height = style === 'cinematic' ? s.chaseHeight * 0.4 : s.chaseHeight;
      desired.copy(pos).addScaledVector(this._heading, -dist);
      desired.y += height + Math.tan(THREE.MathUtils.degToRad(s.chaseAngle)) * dist;
      look.addScaledVector(this._heading, style === 'cinematic' ? 1.2 : 0.6);
      look.addScaledVector(velocity, style === 'cinematic' ? 0.12 : 0.04);
    }

    // keep the camera out of walls/terrain: cast from the drone towards the desired spot
    if (this.collision && style !== 'los') {
      const dir = _v.copy(desired).sub(pos);
      const len = dir.length();
      if (len > 1e-3) {
        dir.divideScalar(len);
        const hit = this.collision.raycast(pos, dir, len + 0.25);
        if (hit < len + 0.25) desired.copy(pos).addScaledVector(dir, Math.max(0.25, hit - 0.25));
      }
      const gh = this.collision.groundHeight(desired.x, desired.z);
      if (desired.y < gh + 0.25) desired.y = gh + 0.25;
    }

    if (!this._initialized) {
      this._chasePos.copy(desired);
      this._chaseVel.set(0, 0, 0);
      this._chaseLook.copy(look);
      this._initialized = true;
    }
    if (style === 'los' || style === 'orbit') {
      this._chasePos.copy(desired);
    } else {
      // critically damped spring
      const k = style === 'cinematic' ? s.chaseStiffness * 0.35 : s.chaseStiffness;
      const w = k, zeta = 1;
      const x = _v.copy(this._chasePos).sub(desired);
      const acc = _v2.copy(x).multiplyScalar(-w * w).addScaledVector(this._chaseVel, -2 * zeta * w);
      this._chaseVel.addScaledVector(acc, dt);
      this._chasePos.addScaledVector(this._chaseVel, dt);
      // never lag further than a few metres behind a fast drone
      const lag = this._chasePos.distanceTo(desired);
      const maxLag = 3 + s.chaseDistance;
      if (lag > maxLag) this._chasePos.lerp(desired, 1 - maxLag / lag);
    }
    this._chaseLook.lerp(look, 1 - Math.exp(-dt * (style === 'cinematic' ? 4 : 14)));
    cam.position.copy(this._chasePos);
    _m.lookAt(cam.position, this._chaseLook, UP);
    cam.quaternion.setFromRotationMatrix(_m);
  }

  onPointer(dx, dy) {
    if (this.mode !== 'third' || this.thirdStyle !== 'orbit') return;
    this.orbit.azimuth -= dx * 0.006;
    this.orbit.elevation = THREE.MathUtils.clamp(this.orbit.elevation + dy * 0.005, -0.4, 1.4);
  }

  onWheel(delta) {
    if (this.mode !== 'third') return;
    if (this.thirdStyle === 'orbit') this.orbit.distance = THREE.MathUtils.clamp(this.orbit.distance * (1 + delta * 0.001), 0.6, 12);
    else this.settings.chaseDistance = THREE.MathUtils.clamp(this.settings.chaseDistance * (1 + delta * 0.001), 0.6, 8);
  }
}
