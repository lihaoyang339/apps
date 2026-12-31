import * as THREE from 'three';
import { RenderSystem, QUALITY_PRESETS } from '../render/RenderSystem.js';
import { DroneModel } from '../render/DroneModel.js';
import { CameraSystem } from '../camera/CameraSystem.js';
import { InputManager, DEFAULT_KEYS } from '../input/InputManager.js';
import { Simulation, SIM_DT } from '../sim/Simulation.js';
import { EnvironmentManager } from '../world/EnvironmentManager.js';
import { OSD } from '../hud/OSD.js';
import { Telemetry } from '../game/Telemetry.js';
import { VideoLink } from '../game/VideoLink.js';
import { AudioManager } from '../audio/AudioManager.js';
import { RaceManager, GhostPlayer } from '../game/RaceManager.js';
import { TrainingManager, EXERCISES } from '../game/TrainingManager.js';
import { TrickTracker } from '../game/TrickTracker.js';
import { Settings } from '../settings/Settings.js';
import { UI } from '../ui/UI.js';
import { setLanguage as i18nSetLanguage, t } from '../i18n/I18n.js';

// Application shell: owns the systems, runs the frame loop (fixed-step simulation,
// variable-rate rendering) and the menu / session state machine.

const WIND = { off: [0, 0], light: [1.5, 1.2], moderate: [4, 3], strong: [7, 5.5] };
const MAX_STEPS_PER_FRAME = 120;

export class App {
  constructor() {
    this.settings = new Settings();
    i18nSetLanguage(this.settings.get('language'), { silent: true });
    document.getElementById('loading-text').textContent = t('loading.starting');
    const viewport = document.getElementById('viewport');
    this.rs = new RenderSystem(viewport);
    this.osd = new OSD(viewport);
    this.input = new InputManager();
    this.audio = new AudioManager();
    this.env = new EnvironmentManager(this.rs);
    const g = this.settings.get('drone');
    this.sim = new Simulation(g.preset, this._droneOverrides());
    this.sim.collision = this.env.collision;
    this.telemetry = new Telemetry(this.sim);
    this.video = new VideoLink(this.sim);
    this.cameras = new CameraSystem(this.rs.aspect || window.innerWidth / window.innerHeight);
    this.cameras.collision = this.env.collision;
    this.rs.setCamera(this.cameras.output);
    this.rs.onResize = (w, h) => this.cameras.setAspect(w / h);
    this.drone = new DroneModel(this.sim.cfg, (m, flags) => { this.rs.materials.register(m, flags || {}); this.rs.registerMaterial(m); return m; });
    this.rs.scene.add(this.drone.group);
    this.tricks = new TrickTracker(this.sim, (name) => { if (this.session?.mode === 'free') this.osd.flash(name, 1.2, '#ffd36a'); });
    this.ui = new UI(this);
    this.state = 'boot';
    this.session = null;
    this.race = null;
    this.training = null;
    this.ghost = null;
    this.paused = false;
    this.acc = 0;
    this.last = performance.now();
    this.renderPos = new THREE.Vector3();
    this.renderQuat = new THREE.Quaternion();
    this._prevThrottle = 0;
    this._prevClimb = 0;
    this._groundTimer = 0;
    this._menuOrbit = 0;
    this.perf = { simMs: 0, frameMs: 0 };
    this.assetManifest = null;
    fetch('assets/manifest.json').then((r) => r.json()).then((m) => { this.assetManifest = m; }).catch(() => {});

    this._wireSimEvents();
    this._wireInput();
    this.applyInputSettings();
    this.applyCameraSettings();
    this.applyDroneSettings();
    this.applyAssistSettings();
    window.__fpv = this; // debugging / automated QA hooks
  }

  applyAssistSettings() {
    this.sim.assist.configure(this.settings.get('flight.assist'));
  }

  setLanguagePreference(lang) {
    const changed = i18nSetLanguage(lang);
    this.settings.set('language', lang);
    this.ui.refreshLanguage();
    this.osd.visible = true;
    return changed;
  }

  async boot() {
    this.applyGraphics(false);
    await this.loadEnvironment(this.settings.get('environment'));
    this.toMenu();
    requestAnimationFrame((t) => this.frame(t));
  }

  _droneOverrides() {
    const d = this.settings.get('drone');
    const o = {};
    if (d.mass) o.mass = d.mass;
    if (d.maxThrustPerMotor) o.maxThrustPerMotor = d.maxThrustPerMotor;
    if (d.capacityAh) o.capacityAh = d.capacityAh;
    return o;
  }

  // ---------------- settings application ----------------
  applyDroneSettings() {
    const S = this.settings;
    const d = S.get('drone');
    if (this.sim.cfg.presetId !== d.preset || JSON.stringify(this._lastOverrides) !== JSON.stringify(this._droneOverrides())) {
      this._lastOverrides = this._droneOverrides();
      this.sim.setConfig(d.preset, this._lastOverrides);
    }
    this.sim.fc.rates = structuredClone(S.get('rates'));
    this.sim.fc.pids = structuredClone(S.get('pids'));
    this.sim.fc.applyFilterSettings();
    this.sim.fc.throttle = { ...S.get('throttle'), airmode: S.get('flight.airmode') };
    this.sim.crashProfile = S.get('flight.crash');
    this.drone?.setPropColor(d.propColor);
    this.cameras.cameraOffset.fromArray(this.sim.cfg.cameraOffset);
  }

  applyCameraSettings() {
    const c = this.settings.get('camera');
    this.cameras.configure({ fov: c.fov, tilt: c.tilt, vibration: c.vibration, chaseDistance: c.chaseDistance, chaseHeight: c.chaseHeight, chaseAngle: c.chaseAngle, chaseFov: c.chaseFov });
    this.cameras.thirdStyle = c.thirdStyle;
    this.drone?.setCameraTilt(c.tilt);
    const profile = { digital: 1, analog: 2, clean: 0 }[c.profile] ?? 2;
    this.video.configure({ powerMw: c.vtxPower, distance: c.linkDistance });
    // Each lens/sensor effect has its own strength; the analog profile exaggerates fringing.
    this.rs.post.setCameraEffects({
      k1: c.distortion, k2: c.distortion * 0.22, distort: c.distortion > 0.001, profile,
      ca: (c.chromatic ?? 0.3) * (profile === 2 ? 0.05 : 0.025),
      vignette: c.vignette ?? 0.22,
      noise: profile === 1 ? (c.sensorNoise ?? 0.45) * 0.06 : 0,
      exposureShutter: c.exposureShutter !== false,
      scanlines: c.scanlines ?? 0.5, color: c.analogColor === false ? 0 : 1,
    });
  }

  defaultKeys() { return DEFAULT_KEYS; }

  applyInputSettings() {
    const S = this.settings;
    this.input.keys = structuredClone(S.get('input.keys'));
    this.input.gamepadCfg = { ...structuredClone(S.get('input.gamepad')) };
    this.input.configureKeyboard(S.get('input.keyboard'));
  }

  applyGraphics(reload) {
    const g = this.settings.get('graphics');
    const q = { ...QUALITY_PRESETS.high, ...g };
    const { texturesChanged } = this.rs.applyQuality(q);
    this.rs.post.configure({ toneMapping: g.toneMapping, exposureComp: g.exposureComp, autoExposure: g.autoExposure });
    for (const c of [this.cameras.fpvCamera, this.cameras.extCamera]) { c.far = g.viewDistance; c.updateProjectionMatrix(); }
    if (this.rs.scene.fog) this.rs.scene.fog.density = Math.max(this.rs.scene.fog.density, 1.2 / g.viewDistance);
    if (reload && (texturesChanged || this.env.info) && this.state !== 'boot') {
      if (texturesChanged) this.rs.materials.disposeAll();
      this._reloadPending = true;
    }
  }

  async loadEnvironment(id) {
    const loading = document.getElementById('loading');
    const fill = document.getElementById('loading-fill');
    const text = document.getElementById('loading-text');
    loading.classList.remove('hidden');
    if (this.state !== 'boot') loading.classList.add('overlay');
    this._endSession();
    const q = { ...QUALITY_PRESETS.high, ...this.settings.get('graphics') };
    const t0 = performance.now();
    try {
      const info = await this.env.load(id, q, (p, msg) => { fill.style.width = `${Math.round(p * 100)}%`; text.textContent = msg; });
      this.envInfo = info;
      this.loadTime = performance.now() - t0;
      // registered after load so the drone and world share the same CSM setup
      this.drone.group.traverse((o) => { if (o.isMesh && !o.material.isMeshBasicMaterial) this.rs.registerMaterial(o.material); });
      this.audio.setAmbience(info.ambience);
      this._applyWind();
      this.telemetry.setHome(new THREE.Vector3(...info.pilot));
      this.sim.setHome(new THREE.Vector3(...info.pilot));
      this.cameras.pilotPosition.set(...info.pilot);
      this.video.setEnvironment(info, this.env.collision);
      const s = info.spawns[0];
      this.sim.setSpawn(new THREE.Vector3(...s.p), s.yaw);
      this.sim.reset();
      this._syncRender(1);
      this.rs.post.resetHistory();
    } catch (e) {
      console.error(e);
      text.textContent = t('loading.failed', { error: e.message });
      throw e;
    } finally {
      setTimeout(() => loading.classList.add('hidden'), 150);
    }
  }

  _applyWind() {
    const w = WIND[this.settings.get('flight.wind')] || WIND.off;
    const dir = new THREE.Vector3(0.8, 0, 0.6).normalize();
    const shelter = this.envInfo?.id === 'warehouse' ? 0.3 : 1;
    this.sim.setWind(dir.multiplyScalar(w[0] * shelter), w[1] * shelter);
  }

  // ---------------- events ----------------
  _wireSimEvents() {
    this.sim.on('impact', (c) => {
      this.cameras.addShake(Math.min(0.02, c.speed * 0.0016) * (c.major ? 1.6 : 1));
      this.audio.impact(c.speed, c.material, c.major);
      this.video.impact(c.speed);
      this.sim.lastImpactTime = this.sim.time;
    });
    this.sim.on('brush', () => this.audio.brush());
    this.sim.on('crash', (info) => {
      this.osd.flash(t('osd.crashFlash', { speed: (info.speed * 3.6).toFixed(0) }), 2.2, '#ff5a4a');
      this.video.crash(info.speed);
    });
    // Any disarm (crash, landing, finish, manual) returns the throttle to a safe zero and
    // re-arms the non-centering throttle gate, so re-arming can never inherit a high throttle.
    this.sim.on('disarm', () => this.input.resetThrottle());
  }

  _wireInput() {
    this.input.on('blur', () => { if (this.state === 'flying' && !this.paused) this.pause(); });
    this.input.on('gamepad', (e) => { this.ui.toast(e.connected ? t('toast.controllerConnected', { id: e.id.slice(0, 40) }) : t('toast.controllerDisconnected')); if (!e.connected && this.state === 'flying' && !this.paused) this.pause(); });
    const canvas = this.rs.renderer.domElement;
    let dragging = false, lx = 0, ly = 0;
    canvas.addEventListener('pointerdown', (e) => { dragging = true; lx = e.clientX; ly = e.clientY; });
    window.addEventListener('pointerup', () => { dragging = false; });
    window.addEventListener('pointermove', (e) => { if (dragging && this.state === 'flying') { this.cameras.onPointer(e.clientX - lx, e.clientY - ly); lx = e.clientX; ly = e.clientY; } });
    canvas.addEventListener('wheel', (e) => { if (this.state === 'flying') { this.cameras.onWheel(e.deltaY); e.preventDefault(); } }, { passive: false });
    // the first user gesture unlocks audio
    const unlock = () => { this.audio.start().then(() => { this.audio.setVolumes(this.settings.get('audio')); this.audio.setAmbience(this.envInfo?.ambience); }); };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
  }

  _handleActions() {
    for (const a of this.input.consumeActions()) {
      if (a === 'pause') {
        if (this.state === 'flying') { this.paused ? this.resume() : this.pause(); }
        else if (this.state === 'menu' && this.ui.screen === 'menu') this.ui.showMenu();
        continue;
      }
      if (a === 'fullscreen') { this.toggleFullscreen(); continue; }
      if (this.state !== 'flying' || this.paused) continue;
      switch (a) {
        case 'camera': {
          const m = this.cameras.toggle();
          this.ui.toast(m === 'fpv' ? t('toast.fpvCamera') : t('toast.thirdPerson', { style: t('styles.' + this.cameras.thirdStyle) }));
          this.rs.post.resetHistory();
          break;
        }
        case 'cameraStyle':
          if (this.cameras.mode === 'third') { const s = this.cameras.cycleThirdStyle(); this.settings.set('camera.thirdStyle', s); this.ui.toast(t('toast.thirdPerson', { style: t('styles.' + s) })); }
          break;
        case 'reset': this.requestReset(); break;
        case 'monitor': {
          const v = !this.settings.get('input.keyboard.showMonitor');
          this.settings.set('input.keyboard.showMonitor', v);
          this.input.configureKeyboard({ showMonitor: v });
          this.ui.toast(v ? t('toast.inputMonitorOn') : t('toast.inputMonitorOff'));
          break;
        }
        case 'help': this.ui.showHelp(true, this.input.keys); clearTimeout(this._helpTimer); this._helpTimer = setTimeout(() => this.ui.showHelp(false), 10000); break;
        case 'arm': this.sim.fc.armed ? this.sim.disarm() : this._tryArm(true); break;
        case 'armOn': this._tryArm(true); break;
        case 'armOff': this.sim.disarm(); break;
        case 'flightMode': {
          if (this.sim.droneMode === 'normal') break;
          const m = this.sim.fc.mode === 'acro' ? 'angle' : 'acro';
          this.settings.set('flight.mode', m);
          this.sim.fc.mode = m;
          this.ui.toast(m === 'acro' ? t('toast.acroMode') : t('toast.angleMode'));
          break;
        }
        case 'returnHome': {
          if (this.sim.droneMode !== 'normal' || !this.sim.fc.armed) break;
          this.sim.assist.requestRTH();
          this.ui.toast(t('toast.returnHome'));
          break;
        }
        case 'tiltUp': case 'tiltDown': {
          const tilt = Math.max(0, Math.min(70, this.settings.get('camera.tilt') + (a === 'tiltUp' ? 5 : -5)));
          this.settings.set('camera.tilt', tilt);
          this.applyCameraSettings();
          this.ui.toast(t('toast.cameraTilt', { deg: tilt }));
          break;
        }
        case 'osd': this.osd.visible = !this.osd.visible; break;
      }
    }
  }

  _tryArm(fromSwitch = false) {
    if (this.sim.crashed) return;
    if (this.race && !this.race.canArm()) return;
    if (!fromSwitch) {
      const hot = this.sim.droneMode === 'normal' ? (this.sim.sticks.climb ?? 0) > 0.35 : this.sim.sticks.throttle > 0.25;
      if (hot) return;
    }
    if (this.sim.arm()) this.ui.toast(t('toast.armed'));
  }

  toggleFullscreen() {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
    else document.exitFullscreen?.();
  }

  // ---------------- session management ----------------
  async startSession(opts) {
    const envId = opts.env || this.settings.get('environment');
    if (!this.envInfo || this.envInfo.id !== envId || this._reloadPending) {
      this._reloadPending = false;
      await this.loadEnvironment(envId);
    }
    this._endSession();
    this.session = { ...opts, env: envId };
    const info = this.envInfo;
    let spawn = info.spawns[opts.spawn || 0];
    // Normal Drone Mode is a free-flight assisted mode; racing and training are FPV disciplines.
    const droneMode = this.settings.get('flight.droneMode') === 'normal' && opts.mode === 'free' ? 'normal' : 'fpv';
    this.session.droneMode = droneMode;
    this.applyAssistSettings();
    this.sim.setDroneMode(droneMode);
    const mode = this.settings.get('flight.mode');
    this._autoMode = droneMode === 'fpv' && mode === 'auto';
    if (droneMode === 'fpv' && mode !== 'auto') this.sim.fc.mode = mode;
    if (opts.mode === 'race' || opts.mode === 'tt') {
      const key = opts.mode === 'race' ? 'race' : (info.courses.timeTrial ? 'timeTrial' : 'race');
      const course = info.courses[key];
      const cg = info.courseGates[key];
      const laps = opts.mode === 'race' ? opts.laps || 3 : 1;
      const raceLogic = key === 'race' ? 'race' : 'timeTrial';
      const recordKey = opts.mode === 'race' ? `race:${envId}:${laps}` : `tt:${envId}`;
      spawn = { p: course.start.p, yaw: course.start.yaw };
      this.race = new RaceManager({
        sim: this.sim, gates: cg.set, startIndex: cg.start, count: cg.count, course, mode: raceLogic, laps,
        audio: this.audio, osd: this.osd, settings: this.settings, recordKey,
        onFinish: (r) => this._onRaceFinish(r),
      });
      if (this.race.ghost && opts.mode === 'tt') this._createGhost(this.race.ghost);
    } else if (opts.mode === 'train') {
      this.training = new TrainingManager({
        sim: this.sim, scene: this.rs.scene, collision: this.env.collision, origin: info.training.origin,
        register: (m, f) => { this.rs.materials.register(m, f || {}); this.rs.registerMaterial(m); return m; },
        audio: this.audio, osd: this.osd,
        onComplete: (id) => { const t = this.settings.records.training || {}; t[id] = true; this.settings.records.training = t; this.settings.submit('noop', { time: 0 }); localStorage.setItem('fpvsim.records.v1', JSON.stringify(this.settings.records)); },
      });
      const ex = this.training.start(opts.exercise);
      spawn = this.training.spawnFor();
      if (mode === 'auto') { this.sim.fc.mode = ex.mode; this._autoMode = false; }
    }
    this.sim.assist.setHome(this.sim.home);
    this.sim.setSpawn(new THREE.Vector3(...(spawn.p.toArray ? spawn.p.toArray() : spawn.p)), spawn.yaw);
    this.sim.crashProfile = this.settings.get('flight.crash');
    this.sim.reset();
    this.video.reset();
    this.input.resetThrottle();
    this.cameras.setMode('fpv');
    this.cameras.resetFollow();
    this.tricks.reset();
    this.state = 'flying';
    this.paused = false;
    this.acc = 0;
    this.input.enabled = true;
    this.ui.clear();
    this.ui.showHelp(this.input.activeSource === 'keyboard', this.input.keys);
    clearTimeout(this._helpTimer);
    this._helpTimer = setTimeout(() => this.ui.showHelp(false), 12000);
    this.rs.post.resetHistory();
    this._syncRender(1);
  }

  _createGhost(ghost) {
    const ghostModel = new DroneModel(this.sim.cfg, (m) => m);
    const mat = new THREE.MeshBasicMaterial({ color: 0x7fc8ff, transparent: true, opacity: 0.35, depthWrite: false });
    ghostModel.group.traverse((o) => { if (o.isMesh) { o.material = mat; o.castShadow = false; } });
    ghostModel.group.scale.setScalar(1.6);
    this.rs.scene.add(ghostModel.group);
    this.ghost = new GhostPlayer(ghost, ghostModel.group);
    this.ghost.model = ghostModel;
  }

  _endSession() {
    if (this.race) { this.race.dispose(); this.race = null; }
    if (this.training) { this.training.dispose(); this.training = null; }
    if (this.ghost) { this.rs.scene.remove(this.ghost.mesh); this.ghost = null; }
    this.ui.hideHud();
  }

  _onRaceFinish(r) {
    this.sim.disarm('finish');
    const title = this.session.mode === 'race'
      ? t(r.laps.length > 1 ? 'results.raceComplete' : 'results.raceCompleteOne', { n: r.laps.length })
      : t('results.ttComplete');
    setTimeout(() => { if (this.state === 'flying') { this.paused = true; this.input.enabled = false; this.ui.showResults(r, title); } }, 900);
  }

  // R: crashed, disarmed or landed -> reset now. Airborne -> ask for a second press within 2 s
  // (unless instant reset is enabled), so a stray key press never kills a good flight.
  requestReset() {
    const sim = this.sim;
    const landed = sim.physics.groundDistance < 0.15 && sim.speed < 0.5;
    const now = performance.now();
    if (sim.crashed || !sim.fc.armed || landed || this.settings.get('input.keyboard.instantReset') || (this._resetAsk && now - this._resetAsk < 2000) || this.race?.state === 'finished' || this.training?.exercise?.done) {
      this._resetAsk = 0;
      this.resetDrone();
      return;
    }
    this._resetAsk = now;
    this.osd.flash(t('osd.pressRAgain'), 2, '#ffcc33');
  }

  resetDrone() {
    let respawn = null;
    if (this.race) {
      if (this.race.state === 'finished') { this.restart(); return; }
      respawn = this.race.respawnPoint();
    }
    if (this.training?.exercise?.done) { this.training.start(this.training.exercise.id); }
    if (respawn) {
      const sp = this.sim.spawn.position.clone(), sy = this.sim.spawn.quaternion.clone();
      this.sim.setSpawn(respawn.p, respawn.yaw);
      this.sim.reset({ keepBattery: true });
      this.sim.spawn.position.copy(sp); this.sim.spawn.quaternion.copy(sy);
    } else {
      this.sim.reset({ keepBattery: !this.settings.get('flight.resetBattery') });
    }
    this.video.reset();
    this.input.resetThrottle();
    this.cameras.resetFollow();
    this.tricks.reset();
    this.rs.post.resetHistory();
    this._syncRender(1);
  }

  restart() {
    const s = this.session;
    if (!s) return;
    this.startSession(s);
  }

  pause() {
    if (this.state !== 'flying') return;
    this.paused = true;
    this.input.enabled = false;
    this.input.clearInputs();
    this.ui.showPause();
  }

  resume(keepFlying = false) {
    if (keepFlying && this.race) { this.race.dispose(); this.race = null; this.ui.updateRaceHud(null); if (this.ghost) { this.rs.scene.remove(this.ghost.mesh); this.ghost = null; } }
    this.paused = false;
    this.input.clearInputs();
    this.input.enabled = true;
    this.ui.clear();
    this.last = performance.now();
    this.acc = 0;
  }

  toMenu() {
    this._endSession();
    this.session = null;
    this.state = 'menu';
    this.paused = false;
    this.input.enabled = false;
    this.sim.reset();
    this.cameras.setMode('third');
    this.ui.showMenu();
  }

  // ---------------- frame loop ----------------
  frame(now) {
    requestAnimationFrame((t) => this.frame(t));
    const dt = Math.min(0.1, Math.max(0.0005, (now - this.last) / 1000));
    this.last = now;
    const hover = Math.min(0.6, Math.max(0.12, (Math.sqrt(this.sim.cfg.hoverThrustFraction) - this.sim.fc.throttle.idle) / (1 - this.sim.fc.throttle.idle) + 0.015));
    this.input.update(dt, hover, this.sim.fc.mode === 'angle');
    this._handleActions();

    const flying = this.state === 'flying' && !this.paused;
    if (flying) {
      if (this._autoMode) this.sim.fc.mode = this.input.activeSource === 'keyboard' ? 'angle' : 'acro';
      // `autopilot` is a QA hook: a function returning sticks, used by automated browser tests
      const st = this.autopilot ? this.autopilot(this.sim, dt) : this.input.sticks;
      this.sim.sticks.roll = st.roll; this.sim.sticks.pitch = st.pitch; this.sim.sticks.yaw = st.yaw; this.sim.sticks.throttle = st.throttle;
      this.sim.sticks.climb = st.climb ?? 0;
      // auto-arm: throttle raised from idle (gated by race countdown and crash state)
      const normal = this.sim.droneMode === 'normal';
      if (!this.sim.fc.armed && !this.sim.crashed && this.input.gamepadCfg.armAxis == null) {
        if (normal ? (this._prevClimb < 0.03 && (st.climb ?? 0) >= 0.03) : (this._prevThrottle < 0.03 && st.throttle >= 0.03)) this._tryArm();
      }
      this._prevThrottle = st.throttle;
      this._prevClimb = st.climb ?? 0;
      // auto-disarm after sitting on the ground at zero throttle
      const idleCmd = normal ? (st.climb ?? 0) < 0.02 : st.throttle < 0.02;
      if (this.sim.fc.armed && idleCmd && this.sim.physics.groundDistance < 0.08 && this.sim.speed < 0.2) {
        this._groundTimer += dt;
        if (this._groundTimer > 4) this.sim.disarm('idle');
      } else this._groundTimer = 0;
      const t0 = performance.now();
      this.sim.updateGroundProbe();
      this.acc += dt;
      let steps = 0;
      if (this.freezeSim) this.acc = 0; // QA: hold an exact pose for benchmarks / matched screenshots
      while (this.acc >= SIM_DT && steps < MAX_STEPS_PER_FRAME) { this.sim.step(); this.acc -= SIM_DT; steps++; }
      if (steps >= MAX_STEPS_PER_FRAME) this.acc = 0; // drop time rather than spiral
      this.perf.simMs = performance.now() - t0;
      this.race?.update(dt);
      this.training?.update(dt);
      this.tricks.update(dt);
      if (this.ghost && this.race?.state === 'running') this.ghost.update(this.race.time);
    }
    this._syncRender(flying ? this.acc / SIM_DT : 1);
    this.drone.update(dt, this.paused ? new Float64Array(4) : this.sim.motors.omega);

    // cameras
    let cam;
    if (this.state === 'menu') {
      this._menuOrbit += dt * 0.04;
      const c = this.cameras.extCamera;
      const sp = this.sim.spawn.position;
      const R = 22;
      c.position.set(sp.x + Math.sin(this._menuOrbit) * R, sp.y + 7 + Math.sin(this._menuOrbit * 0.7) * 2, sp.z + Math.cos(this._menuOrbit) * R);
      c.lookAt(sp.x, sp.y + 2, sp.z - 8);
      c.updateMatrixWorld();
      cam = c;
      this.cameras.output = c;
    } else {
      cam = this.cameras.update(dt, this.renderPos, this.renderQuat, this.sim.physics.velocity, this.sim.motors, this.sim.physics.propwash);
    }
    this.rs.setCamera(cam);
    this.drone.group.visible = this.cameras.mode !== 'fpv' || this.state !== 'flying' || this.cameras._transition > 0 || this.cameras.settings.fov > 135;
    this.env.update(cam.position);

    // RC link (OSD LQ / RSSI), video link, post camera effects
    this.telemetry.updateLink(dt, this.env.collision);
    const indoor = this.env.isIndoor(this.renderPos);
    const video = this.video.update(dt, this.env.collision, { indoor, current: this.sim.fc.armed ? this.sim.battery.current : 0 });
    const fpvView = this.cameras.mode === 'fpv' && this.state === 'flying';
    const post = this.rs.post.camera;
    const analog = fpvView && post.profile === 2;
    post.fpv = fpvView;
    post.signal = fpvView ? video.digitalSignal : 1;
    post.video = video;
    this.osd.setComposited(analog);
    post.osd = analog && this.osd.visible ? this.osd.canvas : null;

    // HUD
    if (this.state === 'flying') {
      const gh = this.env.collision.groundHeight(this.sim.physics.position.x, this.sim.physics.position.z);
      const tel = this.telemetry.update({ groundHeight: isFinite(gh) ? gh : 0, armHint: this.race && !this.race.canArm() ? t('osd.waitGo') : (this.input.activeSource === 'keyboard' ? t('osd.armThrottle') : t('osd.armButton')) });
      this.osd.opts = this.settings.get('osd');
      tel.precision = this.input.precisionActive;
      this.osd.draw(tel, dt, fpvView ? { tilt: this.cameras.settings.tilt, vfov: this.cameras.fpvCamera.fov } : null);
      if (this.input.keyboardCfg.showMonitor) this.osd.drawInputMonitor(this._monitorData());
      if (this.race) {
        this.ui.updateRaceHud(this.race.status());
        this._drawGateMarker(cam);
      }
      if (this.training) this.ui.updateTrainingHud(this.training.exercise);
    } else this.osd.clear();
    if (this.settings.get('graphics.showFps')) {
      const f = this.rs.frame;
      const T = this.rs.post.timer;
      const gpu = T.supported ? `gpu ${T.avgTotal.toFixed(1)} ms  [` + Object.entries(T.avg).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(' ') + ']' : 'gpu timer n/a';
      const ins = this.rs.internalSize;
      const mode = this.rs.upscaling + (this.rs.upscaling === 'adaptive' ? ` ${Math.round(this.rs._dynScale * 100)}%` : '') + (this.rs.adaptive.cpuBound ? ' (cpu-bound)' : '');
      this.ui.updatePerf(`${f.fps.toFixed(0)} FPS  ${f.frameMs?.toFixed(1) ?? '-'} ms\n${gpu}\nsim ${this.perf.simMs.toFixed(2)} ms  render cpu ${f.cpu.toFixed(1)} ms\n${f.drawCalls} draws  ${(f.triangles / 1e6).toFixed(2)}M tris\n3D ${ins.x}×${ins.y} → out ${this.rs.drawSize.x}×${this.rs.drawSize.y}  ${mode}`);
    } else this.ui.updatePerf(null);

    // audio (analog receivers hiss when the picture breaks up)
    this.audio.setStatic(analog && !this.paused ? Math.max(video.lost * 0.8, Math.max(0, (video.noise - 0.35) / 0.65) ** 1.5 * 0.6) : 0);
    this.audio.update(dt, { omegas: this.sim.motors.omega, armed: this.sim.fc.armed, airspeed: this.sim.speed, indoor, propwash: this.sim.physics.propwash, paused: this.paused || this.state !== 'flying', clearance: this.cameras.lastClearance });

    this.rs.render(dt);
    if (this._captureResolve) {
      // read back in the same task as the draw (no preserveDrawingBuffer needed)
      const url = this.rs.renderer.domElement.toDataURL('image/png');
      const r = this._captureResolve; this._captureResolve = null; r(url);
    }
    if (this._benchSink) this._benchSink(dt);
  }

  // ---------------- QA / benchmark hooks (used by automated browser tests) ----------------
  captureFrame() { return new Promise((resolve) => { this._captureResolve = resolve; }); }

  async saveCapture(name) {
    const url = await this.captureFrame();
    const res = await fetch('/__qa/save?name=' + encodeURIComponent(name), { method: 'POST', body: url });
    return res.ok ? (await res.text()) : 'save failed';
  }

  // Measures `seconds` of frames: frame-interval stats from rAF and GPU time from timer queries.
  benchmark(seconds = 4) {
    return new Promise((resolve) => {
      const frames = [];
      const T = this.rs.post.timer;
      const g0 = T.history.length;
      const secAvg = {};
      let n = 0;
      this._benchSink = (dt) => {
        frames.push(dt * 1000);
        for (const [k, v] of Object.entries(T.last)) secAvg[k] = (secAvg[k] || 0) + v;
        n++;
        if (frames.reduce((a, b) => a + b, 0) >= seconds * 1000) {
          this._benchSink = null;
          const sorted = frames.slice().sort((a, b) => a - b);
          const avg = frames.reduce((a, b) => a + b, 0) / frames.length;
          const p99 = sorted[Math.floor(sorted.length * 0.99)];
          const gpu = T.history.slice(g0);
          const gs = gpu.slice().sort((a, b) => a - b);
          resolve({
            frames: frames.length, avgFrameMs: +avg.toFixed(2), avgFps: +(1000 / avg).toFixed(1), low1Fps: +(1000 / p99).toFixed(1),
            gpuAvgMs: gpu.length ? +(gpu.reduce((a, b) => a + b, 0) / gpu.length).toFixed(2) : null,
            gpuP95Ms: gs.length ? +gs[Math.floor(gs.length * 0.95)].toFixed(2) : null,
            gpuSections: Object.fromEntries(Object.entries(secAvg).map(([k, v]) => [k, +(v / n).toFixed(2)])),
            cpuRenderMs: +this.rs.frame.cpu.toFixed(2),
            internal: { ...this.rs.internalSize }, output: { x: this.rs.drawSize.x, y: this.rs.drawSize.y },
          });
        }
      };
    });
  }

  // Requested commands vs. flight-controller response, all read from live state.
  _monitorData() {
    const fc = this.sim.fc;
    const deg = 180 / Math.PI;
    const om = this.sim.motors.omega;
    const omMax = this.sim.motors.omegaMaxAt(this.sim.battery.voltage);
    return {
      source: this.input.activeSource,
      precision: this.input.precisionActive,
      mode: fc.mode,
      armed: fc.armed,
      channels: [
        { name: 'THR', cmd: this.sim.sticks.throttle, unit: '%', response: (om[0] + om[1] + om[2] + om[3]) / 4 / omMax, responseLabel: 'motor' },
        { name: 'YAW', cmd: this.sim.sticks.yaw, setpoint: fc.setpoint[2] * deg, actual: fc.gyro[2] * deg },
        { name: 'PIT', cmd: this.sim.sticks.pitch, setpoint: fc.setpoint[1] * deg, actual: fc.gyro[1] * deg },
        { name: 'ROL', cmd: this.sim.sticks.roll, setpoint: fc.setpoint[0] * deg, actual: fc.gyro[0] * deg },
      ],
    };
  }

  _syncRender(alpha) {
    const ph = this.sim.physics;
    const a = Math.min(1, Math.max(0, alpha));
    this.renderPos.lerpVectors(this.sim.prevPosition, ph.position, a);
    this.renderQuat.slerpQuaternions(this.sim.prevQuaternion, ph.quaternion, a);
    this.drone.group.position.copy(this.renderPos);
    this.drone.group.quaternion.copy(this.renderQuat);
  }

  // Off-screen pointer to the next gate, drawn on the OSD canvas.
  _drawGateMarker(cam) {
    const target = this.race.nextGateCenter();
    if (!target) return;
    const v = target.clone().project(cam);
    const behind = v.z > 1;
    const W = this.osd.w, H = this.osd.h;
    let x = (v.x * 0.5 + 0.5) * W, y = (-v.y * 0.5 + 0.5) * H;
    const c = this.osd.octx;
    const onScreen = !behind && x > 40 && x < W - 40 && y > 40 && y < H - 40;
    c.save();
    if (onScreen) {
      c.strokeStyle = 'rgba(77,255,136,0.85)';
      c.lineWidth = 2;
      c.beginPath(); c.moveTo(x, y - 18); c.lineTo(x + 8, y - 28); c.lineTo(x - 8, y - 28); c.closePath(); c.stroke();
      const d = target.distanceTo(this.sim.physics.position);
      c.font = '600 12px "SF Mono", Menlo, monospace'; c.fillStyle = 'rgba(77,255,136,0.95)'; c.textAlign = 'center';
      c.fillText(`${d.toFixed(0)} m`, x, y - 36);
    } else {
      let dx = x - W / 2, dy = y - H / 2;
      if (behind) { dx = -dx; dy = -dy; }
      const ang = Math.atan2(dy, dx);
      const r = Math.min(W, H) * 0.42;
      const px = W / 2 + Math.cos(ang) * r, py = H / 2 + Math.sin(ang) * r;
      c.translate(px, py); c.rotate(ang);
      c.fillStyle = 'rgba(77,255,136,0.85)';
      c.beginPath(); c.moveTo(14, 0); c.lineTo(-6, 9); c.lineTo(-6, -9); c.closePath(); c.fill();
    }
    c.restore();
  }
}
