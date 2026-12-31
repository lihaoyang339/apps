import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { CSM } from 'three/examples/jsm/csm/CSM.js';
import { PostFX } from './PostFX.js';
import { MaterialLibrary } from './MaterialLibrary.js';
import { installHook, setSharedNoiseTexture } from './ShaderPatches.js';
import { makeNoiseTexture } from './ProceduralTextures.js';

// Internal 3D render scale relative to the native output (canvas) resolution.
export const UPSCALE_MODES = { native: 1.0, quality: 0.85, balanced: 0.75, performance: 0.67 };
export const ADAPTIVE_STEPS = [0.6, 0.67, 0.75, 0.85, 1.0];

// Tuned from measurements at 2940x1838 output on an M3 MacBook Air (see docs/UPSCALING_REPORT.md):
// the scene is GPU-bound there, mostly in scene shading, MSAA resolve, GTAO and bloom.
export const QUALITY_PRESETS = {
  low:    { upscaling: 'custom',      renderScale: 0.5,  msaa: 0, fxaa: true,  shadowCascades: 2, shadowSize: 1024, shadowFar: 140, ao: false, bloom: false, motionBlur: 'low',    textureRes: '1k', detailNormals: false, viewDistance: 700,  vegetation: 0.35 },
  medium: { upscaling: 'performance', renderScale: 0.67, msaa: 2, fxaa: false, shadowCascades: 3, shadowSize: 1024, shadowFar: 220, ao: false, bloom: false, motionBlur: 'medium', textureRes: '1k', detailNormals: true,  viewDistance: 1000, vegetation: 0.6 },
  high:   { upscaling: 'adaptive',    renderScale: 0.75, msaa: 2, fxaa: false, shadowCascades: 3, shadowSize: 2048, shadowFar: 300, ao: true,  bloom: true,  motionBlur: 'medium', textureRes: '2k', detailNormals: true,  viewDistance: 1500, vegetation: 0.85 },
  ultra:  { upscaling: 'native',      renderScale: 1.0,  msaa: 4, fxaa: false, shadowCascades: 4, shadowSize: 2048, shadowFar: 420, ao: true,  bloom: true,  motionBlur: 'medium', textureRes: '4k', detailNormals: true,  viewDistance: 2200, vegetation: 1.0 },
};

const hdrLoader = new HDRLoader();

export class RenderSystem {
  constructor(container) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false, alpha: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.domElement.id = 'gl';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.materials = new MaterialLibrary(this.renderer);
    this.noise = makeNoiseTexture(256);
    setSharedNoiseTexture(this.noise);
    this.post = new PostFX(this.renderer);
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.quality = { ...QUALITY_PRESETS.high };
    this.csm = null;
    this.activeCamera = null;
    this.sunDirection = new THREE.Vector3(0.4, 0.8, 0.3).normalize();
    this.sunColor = new THREE.Color(1, 0.96, 0.9);
    this.sunIlluminance = 3;
    this.envTexture = null;
    this.background = null;
    this.hemi = new THREE.HemisphereLight(0xbfd4ff, 0x4a4036, 0);
    this.scene.add(this.hemi);
    this.frame = { cpu: 0, gpu: 0, fps: 0, drawCalls: 0, triangles: 0 };
    this._fpsAcc = 0; this._fpsFrames = 0;
    this._dynScale = 0.85;
    this.adaptive = { lastEval: 0, upVotes: 0, budget: 1000 / 60, intervals: [], cpuBound: false, changes: 0, stable: 0, backoff: 4, probing: false, gpuTimerTrusted: false };
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  setCamera(camera) {
    this.activeCamera = camera;
    if (this.csm) { this.csm.camera = camera; this.csm.updateFrustums(); }
  }

  applyQuality(q) {
    const prev = this.quality;
    this.quality = { ...q };
    this.post.configure({ msaa: q.msaa, fxaa: q.fxaa, ao: q.ao, bloom: q.bloom, motionBlur: q.motionBlur, upscaleFilter: q.upscaleFilter || 'bicubic', sharpness: q.sharpness ?? 0.35 });
    if (!q.ao) this.post.disableAO();
    if (!q.bloom) this.post.disableBloom();
    for (const m of this.materials.all) this._setupAlpha(m);
    const shadowChanged = !this.csm || prev.shadowCascades !== q.shadowCascades || prev.shadowSize !== q.shadowSize || prev.shadowFar !== q.shadowFar;
    if (shadowChanged && this.activeCamera) this._buildCSM();
    this.resize();
    return { texturesChanged: this.materials.setQuality({ textureRes: q.textureRes, detailNormals: q.detailNormals }) };
  }

  _buildCSM() {
    const q = this.quality;
    if (this.csm) {
      this.csm.remove();
      this.csm.dispose();
    }
    this.csm = new CSM({
      maxFar: q.shadowFar,
      cascades: q.shadowCascades,
      mode: 'practical',
      parent: this.scene,
      shadowMapSize: q.shadowSize,
      lightDirection: this.sunDirection.clone().negate(),
      lightIntensity: this.sunIlluminance,
      lightNear: 1,
      lightFar: 1200,
      lightMargin: 250,
      shadowBias: -0.0002,
      camera: this.activeCamera,
    });
    this.csm.fade = true;
    this.csm.lights.forEach((l, i) => {
      l.color.copy(this.sunColor);
      l.shadow.normalBias = 0.035;
      l.shadow.radius = 2;
      // far cascades only draw large casters (layer 2); small props, gates and foliage cards
      // still shadow the near field, which is where their shadows are actually resolvable
      if (i >= 2) { l.shadow.camera.layers.disableAll(); l.shadow.camera.layers.enable(2); }
    });
    this.registerMaterials();
  }

  // Every lit material must be set up for CSM, otherwise it would receive light from all cascade lights.
  registerMaterials() {
    for (const m of this.materials.all) this._setupAlpha(m);
    if (!this.csm) return;
    for (const m of this.materials.all) {
      this.csm.setupMaterial(m);
      installHook(m);
    }
  }

  registerMaterial(m) {
    this.materials.all.add(m);
    this._setupAlpha(m);
    if (this.csm) { this.csm.setupMaterial(m); installHook(m); }
  }

  // Alpha-tested foliage/fences: with MSAA, alpha-to-coverage antialiases the cut-out edges
  // (MSAA alone does not), which matters most when the scene is rendered below native resolution.
  _setupAlpha(m) {
    if (!(m.alphaTest > 0) || m.transparent) return;
    const want = (this.quality.msaa || 0) > 0;
    if (m.alphaToCoverage !== want) { m.alphaToCoverage = want; m.needsUpdate = true; }
  }

  // Load sky (4K background) and lighting (1K, sun removed and converted to a directional light).
  async loadSky(id, { backgroundRes = '4k', envIntensity = 1, sunScale = 1, fogDensity = 0.0012, fogTint = [1, 1, 1] } = {}) {
    const base = 'assets/hdri/' + id;
    const [lightTex, bgTex] = await Promise.all([
      new HDRLoader().setDataType(THREE.FloatType).loadAsync(`${base}_1k.hdr`),
      hdrLoader.loadAsync(`${base}_${backgroundRes}.hdr`),
    ]);
    const info = this._extractSun(lightTex);
    lightTex.mapping = THREE.EquirectangularReflectionMapping;
    lightTex.needsUpdate = true;
    const envRT = this.pmrem.fromEquirectangular(lightTex);
    lightTex.dispose();
    if (this.envTexture) this.envTexture.dispose();
    this.envTexture = envRT.texture;
    bgTex.mapping = THREE.EquirectangularReflectionMapping;
    if (this.background) this.background.dispose();
    this.background = bgTex;
    this.scene.environment = this.envTexture;
    this.scene.background = this.background;
    this.scene.environmentIntensity = envIntensity;
    this.scene.backgroundIntensity = 1;
    this.sunDirection.copy(info.direction);
    this.sunColor.copy(info.color);
    this.sunIlluminance = info.illuminance * sunScale;
    const fog = new THREE.Color().setRGB(info.horizon[0] * fogTint[0], info.horizon[1] * fogTint[1], info.horizon[2] * fogTint[2], THREE.LinearSRGBColorSpace);
    this.scene.fog = new THREE.FogExp2(fog, fogDensity);
    this.fogColor = fog;
    this._buildCSM();
    return info;
  }

  setSunElevationOverride(dir) {
    this.sunDirection.copy(dir).normalize();
    if (this.csm) this.csm.lightDirection.copy(this.sunDirection).negate();
  }

  // Finds the sun in an unclipped HDR, removes its energy from the IBL texture and returns
  // direction, colour and illuminance for an equivalent directional light.
  _extractSun(tex) {
    const { width: W, height: H, data } = tex.image;
    const lum = (i) => 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    let skySum = 0, skyN = 0, maxL = 0;
    for (let y = 0; y < H / 2; y++) for (let x = 0; x < W; x += 4) {
      const l = lum((y * W + x) * 4);
      if (l > maxL) maxL = l;
      skySum += l; skyN++;
    }
    const skyAvg = skySum / skyN;
    const clampL = Math.max(skyAvg * 12, 8);
    const E = [0, 0, 0];
    const dir = new THREE.Vector3();
    const tmp = new THREE.Vector3();
    const horizon = [0, 0, 0]; let hn = 0;
    for (let y = 0; y < H; y++) {
      const v = 1 - (y + 0.5) / H;
      const theta = (v - 0.5) * Math.PI;
      const cosT = Math.cos(theta);
      const dOmega = (2 * Math.PI / W) * (Math.PI / H) * cosT;
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        if (theta > 0.005 && theta < 0.09) { horizon[0] += data[i]; horizon[1] += data[i + 1]; horizon[2] += data[i + 2]; hn++; }
        const l = lum(i);
        if (l <= clampL) continue;
        const s = clampL / l;
        const u = (x + 0.5) / W;
        const phi = (u - 0.5) * 2 * Math.PI;
        tmp.set(Math.cos(phi) * cosT, Math.sin(theta), Math.sin(phi) * cosT);
        for (let c = 0; c < 3; c++) {
          const excess = data[i + c] * (1 - s);
          E[c] += excess * dOmega;
          data[i + c] *= s;
        }
        dir.addScaledVector(tmp, (l - clampL) * dOmega);
      }
    }
    if (dir.lengthSq() < 1e-9) dir.set(0.3, 0.8, 0.2);
    dir.normalize();
    const illum = 0.2126 * E[0] + 0.7152 * E[1] + 0.0722 * E[2];
    const color = illum > 0 ? new THREE.Color().setRGB(E[0] / illum, E[1] / illum, E[2] / illum, THREE.LinearSRGBColorSpace) : new THREE.Color(1, 1, 1);
    // keep the light colour normalized to max channel 1 and fold the rest into intensity
    const mx = Math.max(color.r, color.g, color.b);
    color.multiplyScalar(1 / mx);
    return {
      direction: dir, color, illuminance: Math.max(0.5, illum * mx),
      horizon: horizon.map((c) => c / Math.max(1, hn)), skyAverage: skyAvg, maxLuminance: maxL,
    };
  }

  get upscaling() { return this.quality.upscaling || 'custom'; }

  // Internal render scale for the current mode (adaptive mode drives it from GPU frame time).
  currentRenderScale() {
    const m = this.upscaling;
    if (m === 'adaptive') return this._dynScale;
    if (UPSCALE_MODES[m] !== undefined) return UPSCALE_MODES[m];
    return this.quality.renderScale ?? 1;
  }

  // The canvas always runs at the native device resolution (capped at 2x DPR); only the internal
  // 3D render targets are scaled, and PostFX upscales into the full-resolution output.
  resize() {
    let w = this.container.clientWidth || window.innerWidth;
    let h = this.container.clientHeight || window.innerHeight;
    if (!w || !h) {
      // hidden / minimised: keep the last valid size, but make sure a pipeline exists at all
      // (a page that starts in a hidden window would otherwise never create its render targets)
      if (this.post.sceneTarget) return;
      w = window.screen?.width || 1280;
      h = window.screen?.height || 800;
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = w + 'px';
    this.renderer.domElement.style.height = h + 'px';
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.post.setSize(size.x, size.y, this.currentRenderScale());
    this.drawSize = size;
    this.aspect = w / h;
    this.post.resetHistory();
    this.onResize?.(w, h);
  }

  applyRenderScale() { this.post.setRenderScale(this.currentRenderScale()); }

  get internalSize() { return { x: this.post.width, y: this.post.height }; }

  render(dt) {
    const cam = this.activeCamera;
    if (!cam) return;
    if (!this.post.sceneTarget) { this.resize(); if (!this.post.sceneTarget) return; }
    const t0 = performance.now();
    if (this.csm) this.csm.update();
    this.renderer.info.reset();
    this.renderer.info.autoReset = false;
    this.post.render(this.scene, cam, dt);
    const info = this.renderer.info.render;
    this.frame.drawCalls = info.calls;
    this.frame.triangles = info.triangles;
    this.frame.cpu = performance.now() - t0;
    this._fpsAcc += dt; this._fpsFrames++;
    if (this._fpsAcc >= 0.5) {
      this.frame.fps = this._fpsFrames / this._fpsAcc;
      this.frame.frameMs = (this._fpsAcc / this._fpsFrames) * 1000;
      this._fpsAcc = 0; this._fpsFrames = 0;
    }
    this._trackInterval(dt);
    if (this.upscaling === 'adaptive') this._adaptResolution();
  }

  _trackInterval(dt) {
    const a = this.adaptive;
    a.intervals.push(dt * 1000);
    if (a.intervals.length > 240) a.intervals.shift();
    // display refresh budget: median frame interval of the fastest frames seen
    if (a.intervals.length >= 120 && a.intervals.length % 60 === 0) {
      const sorted = a.intervals.slice().sort((x, y) => x - y);
      const fast = sorted[Math.floor(sorted.length * 0.1)];
      a.budget = fast < 9 ? 1000 / 120 : fast < 12 ? 1000 / 90 : 1000 / 60;
    }
  }

  // Adaptive render scale.
  // GPU timer queries are used only when they pass a plausibility check (on ANGLE-Metal they report
  // values far above the real frame time, so they are ignored there). Otherwise the controller uses
  // frame intervals: it steps down when frames miss the display budget and periodically probes one
  // step up, backing off exponentially if the probe causes misses. Discrete steps + hysteresis
  // avoid oscillation; render targets are reallocated only when the step changes.
  _adaptResolution() {
    const a = this.adaptive;
    const now = performance.now();
    if (now - a.lastEval < 1000) return;
    a.lastEval = now;
    const recent = a.intervals.slice(-50).sort((x, y) => x - y);
    if (recent.length < 20) return;
    const frameMs = recent[Math.floor(recent.length * 0.5)];
    const slowMs = recent[Math.floor(recent.length * 0.9)];
    const T = this.post.timer;
    const gpuMs = T.supported && T.avgTotal > 0 && T.avgTotal < frameMs * 1.25 ? T.avgTotal : null;
    a.gpuTimerTrusted = gpuMs !== null;
    let i = ADAPTIVE_STEPS.indexOf(this._dynScale);
    if (i < 0) { i = 3; this._dynScale = ADAPTIVE_STEPS[i]; }
    const missing = frameMs > a.budget * 1.08 || slowMs > a.budget * 1.6;
    a.cpuBound = gpuMs !== null && missing && gpuMs < a.budget * 0.6;
    let next = i;
    if (missing && !a.cpuBound) {
      if (i > 0) next = i - 1;
      if (a.probing) { a.backoff = Math.min(32, (a.backoff || 4) * 2); a.probing = false; }
      a.stable = 0;
    } else if (gpuMs !== null) {
      const s0 = ADAPTIVE_STEPS[i], s1 = ADAPTIVE_STEPS[Math.min(i + 1, ADAPTIVE_STEPS.length - 1)];
      if (i < ADAPTIVE_STEPS.length - 1 && gpuMs * (s1 * s1) / (s0 * s0) < a.budget * 0.8) a.upVotes = (a.upVotes || 0) + 1; else a.upVotes = 0;
      if (a.upVotes >= 2) { next = i + 1; a.upVotes = 0; }
    } else {
      // no trustworthy GPU time: probe upwards after a run of on-budget seconds
      a.stable = (a.stable || 0) + 1;
      a.probing = false;
      if (i < ADAPTIVE_STEPS.length - 1 && a.stable >= (a.backoff || 4)) { next = i + 1; a.stable = 0; a.probing = true; }
    }
    if (next !== i) {
      this._dynScale = ADAPTIVE_STEPS[next];
      a.changes++;
      a.log = (a.log || []).concat([{ t: Math.round(now), scale: this._dynScale, frameMs: +frameMs.toFixed(1), reason: next < i ? 'miss' : (gpuMs !== null ? 'gpu headroom' : 'probe') }]).slice(-20);
      this.applyRenderScale();
    }
  }

  clearScene(keep = []) {
    const keepSet = new Set(keep);
    for (const child of [...this.scene.children]) {
      if (keepSet.has(child) || child === this.hemi) continue;
      if (this.csm && this.csm.lights.some((l) => l === child || l.target === child)) continue;
      this.scene.remove(child);
      child.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
      });
    }
  }
}
