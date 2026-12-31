// Extensions to MeshStandardMaterial via onBeforeCompile.
//  FPV_ARM        : roughnessMap holds a packed AO/Rough/Metal texture; AO + metalness read from the same texel
//                   (saves two texture units and two fetches per pixel).
//  FPV_WEATHER    : world-space macro albedo variation, ground grime on walls, rain streaks, ledge dust.
//  FPV_DETAIL     : second, higher-frequency sample of the normal map for close-range detail, faded by distance.
//  FPV_ANTI_TILE  : blends a second, rescaled/offset sample of all maps by a world noise mask (large ground surfaces).
//  FPV_MASK_ALPHA : writes alpha = 0 so motion blur can skip these pixels (the drone itself).
//  foliage        : double-sided cards keep their authored normals on both faces.

const VERT_PARS = /* glsl */`
varying vec3 vFpvWorldPos;
varying vec3 vFpvWorldNormal;
`;

const VERT_MAIN = /* glsl */`
#include <worldpos_vertex>
{
  vec4 fpvWP = vec4( transformed, 1.0 );
  vec3 fpvWN = objectNormal;
  #ifdef USE_INSTANCING
    fpvWP = instanceMatrix * fpvWP;
    fpvWN = mat3( instanceMatrix ) * fpvWN;
  #endif
  fpvWP = modelMatrix * fpvWP;
  vFpvWorldPos = fpvWP.xyz;
  vFpvWorldNormal = normalize( mat3( modelMatrix ) * fpvWN );
}
`;

const FRAG_PARS = /* glsl */`
varying vec3 vFpvWorldPos;
varying vec3 vFpvWorldNormal;
uniform sampler2D fpvNoise;
uniform vec4 fpvMacro;      // x: scale (1/m), y: strength, z: dust strength, w: streak strength
uniform vec4 fpvGrime;      // x: height (m), y: strength, z: base height, w: unused
uniform vec3 fpvGrimeColor;
uniform vec4 fpvDetail;     // x: uv scale, y: strength, z: fade distance
uniform float fpvAntiTile;
uniform float fpvAoIntensity;
float fpvTileBlend = 0.0;
float fpvRoughAdd = 0.0;
float fpvAoMul = 1.0;
`;

const MAP_FRAG = /* glsl */`
#ifdef FPV_ANTI_TILE
  fpvTileBlend = smoothstep( 0.38, 0.62, texture2D( fpvNoise, vFpvWorldPos.xz * 0.011 ).r ) * fpvAntiTile;
#endif
#ifdef USE_MAP
  vec4 sampledDiffuseColor = texture2D( map, vMapUv );
  #ifdef FPV_ANTI_TILE
    vec4 fpvAltDiffuse = texture2D( map, vMapUv * 0.437 + vec2( 0.31, 0.73 ) );
    sampledDiffuseColor = mix( sampledDiffuseColor, fpvAltDiffuse, fpvTileBlend );
  #endif
  diffuseColor *= sampledDiffuseColor;
#endif
#ifdef FPV_WEATHER
{
  vec3 wp = vFpvWorldPos;
  vec3 wn = normalize( vFpvWorldNormal );
  float n1 = texture2D( fpvNoise, wp.xz * fpvMacro.x + wp.y * 0.017 ).g;
  float n2 = texture2D( fpvNoise, ( wp.xz + wp.yy * 0.7 ) * fpvMacro.x * 3.7 ).b;
  float macro = mix( 1.0 - fpvMacro.y, 1.0 + fpvMacro.y * 0.55, n1 * 0.65 + n2 * 0.35 );
  diffuseColor.rgb *= macro;
  float vertical = 1.0 - abs( wn.y );
  // grime band at the base of walls
  float hAbove = wp.y - fpvGrime.z;
  float edgeN = texture2D( fpvNoise, vec2( wp.x + wp.z, wp.y * 0.6 ) * 0.9 ).a;
  float grime = ( 1.0 - smoothstep( 0.0, fpvGrime.x * ( 0.45 + 1.1 * edgeN ), hAbove ) ) * fpvGrime.y * vertical;
  // rain streaks running down from ledges
  float along = abs( wn.x ) > abs( wn.z ) ? wp.z : wp.x;
  float st = texture2D( fpvNoise, vec2( along * 0.9, wp.y * 0.035 ) ).r;
  float streak = smoothstep( 0.55, 0.85, st ) * fpvMacro.w * vertical;
  diffuseColor.rgb *= 1.0 - streak * 0.35;
  diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * fpvGrimeColor, grime );
  // dust on upward-facing surfaces
  float up = smoothstep( 0.75, 0.95, wn.y );
  float dustN = texture2D( fpvNoise, wp.xz * 0.21 ).a;
  float dust = up * fpvMacro.z * smoothstep( 0.35, 0.75, dustN );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.42, 0.39, 0.34 ) * ( 0.85 + 0.3 * n2 ), dust * 0.55 );
  fpvRoughAdd = grime * 0.12 + dust * 0.15 + streak * 0.05;
  fpvAoMul = 1.0 - grime * 0.35;
}
#endif
`;

const ROUGH_FRAG = /* glsl */`
float roughnessFactor = roughness;
#ifdef USE_ROUGHNESSMAP
  vec4 texelRoughness = texture2D( roughnessMap, vRoughnessMapUv );
  #ifdef FPV_ANTI_TILE
    texelRoughness = mix( texelRoughness, texture2D( roughnessMap, vRoughnessMapUv * 0.437 + vec2( 0.31, 0.73 ) ), fpvTileBlend );
  #endif
  roughnessFactor *= texelRoughness.g;
#endif
roughnessFactor = clamp( roughnessFactor + fpvRoughAdd, 0.03, 1.0 );
`;

const METAL_FRAG = /* glsl */`
float metalnessFactor = metalness;
#if defined( FPV_ARM ) && defined( USE_ROUGHNESSMAP )
  metalnessFactor *= texelRoughness.b;
#elif defined( USE_METALNESSMAP )
  vec4 texelMetalness = texture2D( metalnessMap, vMetalnessMapUv );
  metalnessFactor *= texelMetalness.b;
#endif
`;

const NORMAL_SEARCH = 'vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;';
const NORMAL_REPLACE = /* glsl */`
  vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
  #ifdef FPV_ANTI_TILE
    vec3 fpvMapN2 = texture2D( normalMap, vNormalMapUv * 0.437 + vec2( 0.31, 0.73 ) ).xyz * 2.0 - 1.0;
    mapN = normalize( mix( mapN, fpvMapN2, fpvTileBlend ) );
  #endif
  #ifdef FPV_DETAIL
  {
    vec3 detN = texture2D( normalMap, vNormalMapUv * fpvDetail.x + vec2( 0.17, 0.53 ) ).xyz * 2.0 - 1.0;
    float detFade = 1.0 - smoothstep( fpvDetail.z * 0.35, fpvDetail.z, length( vViewPosition ) );
    mapN = normalize( vec3( mapN.xy + detN.xy * fpvDetail.y * detFade, mapN.z ) );
  }
  #endif
`;

const AO_FRAG = /* glsl */`
#if defined( FPV_ARM ) && defined( USE_ROUGHNESSMAP )
{
  float ambientOcclusion = ( ( texelRoughness.r - 1.0 ) * fpvAoIntensity + 1.0 ) * fpvAoMul;
  reflectedLight.indirectDiffuse *= ambientOcclusion;
  #if defined( USE_ENVMAP ) && defined( STANDARD )
    float dotNV = saturate( dot( geometryNormal, geometryViewDir ) );
    reflectedLight.indirectSpecular *= computeSpecularOcclusion( dotNV, ambientOcclusion, material.roughness );
  #endif
}
#else
  #include <aomap_fragment>
  reflectedLight.indirectDiffuse *= fpvAoMul;
#endif
`;

const MASK_FRAG = /* glsl */`
#include <dithering_fragment>
#ifdef FPV_MASK_ALPHA
  gl_FragColor.a = 0.0;
#endif
`;

let sharedNoise = null;
export function setSharedNoiseTexture(tex) { sharedNoise = tex; }

export function defaultPatchUniforms() {
  return {
    fpvNoise: { value: sharedNoise },
    fpvMacro: { value: [1 / 23, 0.12, 0.0, 0.0] },
    fpvGrime: { value: [0.9, 0.0, 0.0, 0.0] },
    fpvGrimeColor: { value: [0.55, 0.5, 0.44] },
    fpvDetail: { value: [5.0, 0.35, 9.0, 0] },
    fpvAntiTile: { value: 0.0 },
    fpvAoIntensity: { value: 1.0 },
  };
}

// Patch state lives outside userData so materials stay JSON/clone friendly.
const patchState = new WeakMap();
export function getPatch(material) { return patchState.get(material); }

// Applies the FPV shader patch. flags: { arm, weather, detail, antiTile, maskAlpha }
// Chains any existing onBeforeCompile (e.g. CSM's) so both run.
// extraHook: material-specific shader edits (e.g. terrain layers) that must survive CSM re-setup.
export function applyPatch(material, flags = {}, uniforms = null, extraHook = null) {
  const st = patchState.get(material) || { prevHook: null };
  st.flags = { ...flags };
  st.uniforms = uniforms || st.uniforms || defaultPatchUniforms();
  if (extraHook) st.extraHook = extraHook;
  patchState.set(material, st);
  installHook(material);
  return material;
}

// Re-install after another system (CSM) replaced onBeforeCompile.
export function installHook(material) {
  const st = patchState.get(material);
  if (!st) return;
  const flags = st.flags;
  const u = st.uniforms;
  const current = material.onBeforeCompile;
  const external = current && !current.__fpv ? current : st.prevHook;
  st.prevHook = external || null;
  const extraHook = st.extraHook;
  const hook = function (shader, renderer) {
    if (external) external.call(this, shader, renderer);
    if (extraHook) extraHook(shader, renderer);
    if (!u.fpvNoise.value) u.fpvNoise.value = sharedNoise;
    Object.assign(shader.uniforms, u);
    shader.defines = shader.defines || {};
    if (flags.arm) shader.defines.FPV_ARM = '';
    if (flags.weather) shader.defines.FPV_WEATHER = '';
    if (flags.detail) shader.defines.FPV_DETAIL = '';
    if (flags.antiTile) shader.defines.FPV_ANTI_TILE = '';
    if (flags.maskAlpha) shader.defines.FPV_MASK_ALPHA = '';
    if (flags.foliage) {
      // alpha-tested cards: both faces use the authored (volumetric) normal instead of a flipped one
      shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>',
        '#include <normal_fragment_begin>\nnormal = normalize( vNormal );\nnonPerturbedNormal = normal;');
    }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_PARS)
      .replace('#include <worldpos_vertex>', VERT_MAIN);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_PARS)
      .replace('#include <map_fragment>', MAP_FRAG)
      .replace('#include <roughnessmap_fragment>', ROUGH_FRAG)
      .replace('#include <metalnessmap_fragment>', METAL_FRAG)
      .replace('#include <normal_fragment_maps>', expandNormalChunk())
      .replace('#include <aomap_fragment>', AO_FRAG)
      .replace('#include <dithering_fragment>', MASK_FRAG);
  };
  hook.__fpv = true;
  material.onBeforeCompile = hook;
  const key = Object.entries(flags).filter(([, v]) => v).map(([k]) => k).join('|');
  material.customProgramCacheKey = () => 'fpv:' + key + (external ? ':ext' : '') + (extraHook ? ':' + (extraHook.cacheKey || 'x') : '');
  material.needsUpdate = true;
}

// Clone a patched material (Material.clone() does not carry onBeforeCompile hooks).
export function clonePatched(material) {
  const c = material.clone();
  const st = patchState.get(material);
  if (st) {
    const u = {};
    for (const [k, v] of Object.entries(st.uniforms)) u[k] = { value: Array.isArray(v.value) ? v.value.slice() : v.value };
    applyPatch(c, st.flags, u, st.extraHook || null);
  }
  return c;
}

// Called when CSM was removed from a material.
export function clearExternalHook(material) {
  const st = patchState.get(material);
  if (st) st.prevHook = null;
  if (material.onBeforeCompile && !material.onBeforeCompile.__fpv) material.onBeforeCompile = () => {};
  installHook(material);
}

let normalChunkCache = null;
import { ShaderChunk } from 'three';
function expandNormalChunk() {
  if (!normalChunkCache) {
    const src = ShaderChunk.normal_fragment_maps;
    if (!src.includes(NORMAL_SEARCH)) console.warn('FPV: normal chunk signature changed; detail normals disabled');
    normalChunkCache = src.replace(NORMAL_SEARCH, NORMAL_REPLACE);
  }
  return normalChunkCache;
}
