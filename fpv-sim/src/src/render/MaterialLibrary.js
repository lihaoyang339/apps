import * as THREE from 'three';
import { applyPatch, defaultPatchUniforms, getPatch } from './ShaderPatches.js';

// PBR material library. All textures are local CC0 files (Poly Haven, ambientCG)
// fetched by tools/fetch_assets.py. Geometry UVs are generated in metres; `tile`
// is the real-world size of one texture repeat, so scale stays consistent across
// every environment.

const BASE = 'assets/textures/';

// weather: [macroStrength, grimeHeight, grimeStrength, streak, dust]
export const MATERIAL_SPECS = {
  concreteWall:   { tex: 'concrete_wall_006', tile: 3.2, hero: true, detail: [5, 0.45], weather: [0.13, 1.1, 0.7, 0.55, 0.25] },
  concretePanel:  { large: true, tex: 'concrete_wall_004', tile: 4.0, detail: [5, 0.4], weather: [0.12, 1.0, 0.6, 0.6, 0.25] },
  concreteDark:   { tex: 'concrete_wall_006', tile: 2.7, color: 0x8d8a86, detail: [5, 0.45], weather: [0.15, 1.2, 0.8, 0.7, 0.3] },
  concreteFloor:  { tex: 'concrete_floor_worn_001', tile: 4.2, hero: true, antiTile: 0.9, detail: [5, 0.5], weather: [0.16, 0, 0, 0, 0] },
  concreteSlab:   { tex: 'concrete_floor_worn_001', tile: 3.6, color: 0xb9b5ae, detail: [5, 0.5], weather: [0.14, 0.6, 0.55, 0.4, 0.4] },
  hangarFloor:    { large: true, tex: 'hangar_concrete_floor', tile: 4.0, antiTile: 0.8, detail: [5, 0.4], weather: [0.12, 0, 0, 0, 0] },
  asphalt:        { large: true, tex: 'asphalt_02', tile: 5.0, antiTile: 1.0, detail: [6, 0.45], weather: [0.18, 0, 0, 0, 0] },
  corrugatedWorn: { large: true, tex: 'worn_corrugated_iron', tile: 2.4, detail: [4, 0.3], weather: [0.12, 1.4, 0.55, 0.7, 0] },
  corrugatedRust: { large: true, tex: 'rusty_corrugated_iron', tile: 2.4, detail: [4, 0.3], weather: [0.1, 1.2, 0.5, 0.5, 0] },
  rust:           { tex: 'rust_coarse_01', tile: 1.6, detail: [5, 0.35], weather: [0.1, 0, 0, 0.3, 0.2] },
  paintedTank:    { tex: 'rusty_metal_02', tile: 3.0, detail: [5, 0.3], weather: [0.08, 1.5, 0.5, 0.8, 0.2] },
  steelPainted:   { tex: 'green_metal_rust', tile: 1.8, detail: [5, 0.3], weather: [0.08, 0, 0, 0.3, 0.3] },
  steelGrey:      { tex: 'green_metal_rust', tile: 1.8, color: 0x7f8486, saturation: 0.15, detail: [5, 0.3], weather: [0.1, 0, 0, 0.3, 0.35] },
  shutter:        { tex: 'painted_metal_shutter', tile: 3.0, detail: [4, 0.3], weather: [0.1, 1.0, 0.5, 0.6, 0] },
  steelPlate:     { tex: 'metal_plate', tile: 1.4, detail: [4, 0.3], weather: [0.08, 0, 0, 0, 0.3] },
  containerGreen: { tex: 'container_side', tile: 2.6, detail: [4, 0.3], weather: [0.08, 0.8, 0.45, 0.6, 0.3] },
  containerRed:   { tex: 'rusty_painted_metal', tile: 2.6, detail: [4, 0.3], weather: [0.08, 0.8, 0.45, 0.6, 0.3] },
  brick:          { large: true, tex: 'red_brick_03', tile: 2.2, detail: [4, 0.35], weather: [0.12, 1.2, 0.6, 0.6, 0.2] },
  gravel:         { tex: 'gravel_floor', tile: 3.0, antiTile: 0.9, detail: [5, 0.4], weather: [0.18, 0, 0, 0, 0] },
  rubble:         { tex: 'concrete_debris', tile: 2.2, detail: [4, 0.4], weather: [0.15, 0, 0, 0, 0] },
  forestGround:   { large: true, tex: 'forrest_ground_01', tile: 4.0, antiTile: 1.0, detail: [5, 0.4], weather: [0.2, 0, 0, 0, 0] },
  rock:           { large: true, tex: 'rock_face_03', tile: 7.0, detail: [6, 0.4], weather: [0.18, 0, 0, 0, 0] },
  mossyRock:      { large: true, tex: 'rocky_terrain_02', tile: 6.0, antiTile: 0.8, detail: [5, 0.4], weather: [0.18, 0, 0, 0, 0] },
  bark:           { tex: 'pine_bark', tile: 1.4, detail: [4, 0.4], weather: [0.12, 0, 0, 0, 0] },
  planks:         { tex: 'weathered_brown_planks', tile: 2.0, detail: [4, 0.3], weather: [0.1, 0, 0, 0.3, 0.3] },
  grass:          { large: true, tex: 'Grass004', tile: 2.2, onlyRes: '1k', antiTile: 1.0, weather: [0.22, 0, 0, 0, 0] },
};

export class MaterialLibrary {
  constructor(renderer) {
    this.renderer = renderer;
    this.maxAniso = renderer.capabilities.getMaxAnisotropy();
    this.textureRes = '2k';     // '1k' | '2k' | '4k'
    this.detailNormals = true;
    this.textures = new Map();  // url -> Promise<Texture>
    this.materials = new Map(); // name -> material
    this.all = new Set();       // every material that needs CSM / patch registration
    this.loader = new THREE.ImageBitmapLoader();
    this.loader.setOptions({ imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    this.pending = 0;
  }

  setQuality({ textureRes, detailNormals }) {
    const changed = textureRes !== this.textureRes || detailNormals !== this.detailNormals;
    this.textureRes = textureRes;
    this.detailNormals = detailNormals;
    return changed;
  }

  // Texture budget: large, close-range surfaces get 2K on High; small props stay at 1K.
  // Ultra raises hero surfaces to 4K and everything else to 2K.
  _resFor(spec) {
    if (spec.onlyRes) return spec.onlyRes;
    if (this.textureRes === '4k') return spec.hero ? '4k' : '2k';
    if (this.textureRes === '2k') return spec.large || spec.hero ? '2k' : '1k';
    return '1k';
  }

  loadTexture(url, srgb) {
    const key = url + (srgb ? '#s' : '#l');
    if (this.textures.has(key)) return this.textures.get(key);
    this.pending++;
    const p = new Promise((resolve, reject) => {
      this.loader.load(url, (bitmap) => {
        const tex = new THREE.Texture(bitmap);
        tex.flipY = false;
        tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.anisotropy = this.maxAniso;
        tex.generateMipmaps = true;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.needsUpdate = true;
        this.pending--;
        resolve(tex);
      }, undefined, (err) => { this.pending--; reject(err); });
    });
    this.textures.set(key, p);
    return p;
  }

  async get(name) {
    if (this.materials.has(name)) return this.materials.get(name);
    const spec = MATERIAL_SPECS[name];
    if (!spec) throw new Error('Unknown material ' + name);
    const res = this._resFor(spec);
    const dir = BASE + spec.tex + '/';
    const [map, normalMap, arm] = await Promise.all([
      this.loadTexture(`${dir}diff_${res}.jpg`, true),
      this.loadTexture(`${dir}nor_gl_${res}.jpg`, false),
      this.loadTexture(`${dir}arm_${res}.jpg`, false),
    ]);
    const rep = 1 / spec.tile;
    const m = [map, normalMap, arm].map((t) => {
      const c = t.clone();
      c.repeat.set(rep, rep);
      c.needsUpdate = true;
      return c;
    });
    const mat = new THREE.MeshStandardMaterial({
      map: m[0], normalMap: m[1], roughnessMap: m[2],
      roughness: spec.roughness ?? 1, metalness: spec.metalness ?? 1,
      color: spec.color ?? 0xffffff,
    });
    mat.name = name;
    const u = defaultPatchUniforms();
    const w = spec.weather || [0.1, 0, 0, 0, 0];
    u.fpvMacro.value = [1 / 23, w[0], w[4], w[3]];
    u.fpvGrime.value = [w[1], w[2], spec.grimeBase ?? 0, 0];
    u.fpvAntiTile.value = spec.antiTile || 0;
    const det = spec.detail || [4, 0];
    u.fpvDetail.value = [det[0], det[1], 9, 0];
    applyPatch(mat, {
      arm: true,
      weather: true,
      detail: this.detailNormals && det[1] > 0,
      antiTile: (spec.antiTile || 0) > 0,
    }, u);
    this.materials.set(name, mat);
    this.all.add(mat);
    return mat;
  }

  // Variation of a library material sharing its textures (tint, grime base height, etc.)
  async variant(name, key, overrides = {}) {
    const id = `${name}:${key}`;
    if (this.materials.has(id)) return this.materials.get(id);
    const base = await this.get(name);
    const mat = new THREE.MeshStandardMaterial({
      map: base.map, normalMap: base.normalMap, roughnessMap: base.roughnessMap,
      color: overrides.color ?? base.color, roughness: overrides.roughness ?? base.roughness,
      metalness: overrides.metalness ?? base.metalness, side: overrides.side ?? base.side,
    });
    mat.name = id;
    const bp = getPatch(base);
    const u = structuredCloneUniforms(bp.uniforms);
    if (overrides.grimeBase !== undefined) u.fpvGrime.value[2] = overrides.grimeBase;
    if (overrides.grimeStrength !== undefined) u.fpvGrime.value[1] = overrides.grimeStrength;
    if (overrides.macro !== undefined) u.fpvMacro.value[1] = overrides.macro;
    applyPatch(mat, bp.flags, u);
    this.materials.set(id, mat);
    this.all.add(mat);
    return mat;
  }

  // Non-textured materials (rubber, glass, plastics, emissive); still CSM-registered.
  simple(name, params, flags = {}) {
    if (this.materials.has(name)) return this.materials.get(name);
    const Ctor = params.physical ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
    const p = { ...params };
    delete p.physical;
    const mat = new Ctor(p);
    mat.name = name;
    applyPatch(mat, { weather: !!flags.weather, maskAlpha: !!flags.maskAlpha, arm: !!flags.arm });
    this.materials.set(name, mat);
    this.all.add(mat);
    return mat;
  }

  // Adopt materials coming from glTF files: use their ARM texture once, register for CSM.
  adopt(material, flags = {}) {
    if (this.all.has(material)) return material;
    const r = material.roughnessMap, mm = material.metalnessMap;
    const packed = r && (r === mm || (mm && r.source === mm.source));
    if (packed) {
      material.metalnessMap = null;
      material.aoMap = null;
    }
    if (material.map) material.map.anisotropy = this.maxAniso;
    applyPatch(material, { arm: !!packed, weather: !!flags.weather, detail: false, maskAlpha: !!flags.maskAlpha });
    this.all.add(material);
    return material;
  }

  register(material, flags = {}) {
    if (!getPatch(material)) applyPatch(material, flags);
    this.all.add(material);
    return material;
  }

  forget(material) { this.all.delete(material); }

  // Upload textures to the GPU ahead of time to avoid first-frame hitches.
  async warmup() {
    const texs = await Promise.all([...this.textures.values()]);
    for (const t of texs) this.renderer.initTexture(t);
  }

  disposeAll() {
    for (const m of this.materials.values()) m.dispose();
    this.materials.clear();
    for (const p of this.textures.values()) p.then((t) => { t.dispose(); t.image?.close?.(); }).catch(() => {});
    this.textures.clear();
    this.all.clear();
  }
}

function structuredCloneUniforms(u) {
  const out = {};
  for (const [k, v] of Object.entries(u)) {
    out[k] = { value: Array.isArray(v.value) ? v.value.slice() : v.value };
  }
  return out;
}
