import * as THREE from 'three';
import { applyPatch, defaultPatchUniforms, getPatch } from '../render/ShaderPatches.js';

// Heightfield terrain: render mesh and collision use the same triangulation, so the drone
// lands exactly on what is drawn. The material blends a ground layer (planar UVs) with a
// triplanar rock layer on steep slopes to avoid texture stretching on cliffs.

// ---- deterministic gradient noise ----
function makeNoise(seed) {
  const perm = new Uint8Array(512);
  const p = Array.from({ length: 256 }, (_, i) => i);
  let s = seed >>> 0;
  for (let i = 255; i > 0; i--) { s = (s * 1664525 + 1013904223) >>> 0; const j = s % (i + 1); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const grad = (h, x, y) => { const a = (h & 7) * Math.PI / 4; return Math.cos(a) * x + Math.sin(a) * y; };
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  return (x, y) => {
    const X = Math.floor(x) & 255, Y = Math.floor(y) & 255;
    const xf = x - Math.floor(x), yf = y - Math.floor(y);
    const u = fade(xf), v = fade(yf);
    const aa = perm[perm[X] + Y], ab = perm[perm[X] + Y + 1], ba = perm[perm[X + 1] + Y], bb = perm[perm[X + 1] + Y + 1];
    const x1 = grad(aa, xf, yf) + (grad(ba, xf - 1, yf) - grad(aa, xf, yf)) * u;
    const x2 = grad(ab, xf, yf - 1) + (grad(bb, xf - 1, yf - 1) - grad(ab, xf, yf - 1)) * u;
    return x1 + (x2 - x1) * v;
  };
}

export function fbm(noise, x, y, oct = 5, lac = 2, gain = 0.5) {
  let a = 0.5, f = 1, s = 0, n = 0;
  for (let i = 0; i < oct; i++) { s += a * noise(x * f, y * f); n += a; a *= gain; f *= lac; }
  return s / n;
}

export function ridged(noise, x, y, oct = 5) {
  let a = 0.5, f = 1, s = 0, n = 0;
  for (let i = 0; i < oct; i++) { const v = 1 - Math.abs(noise(x * f, y * f)); s += a * v * v; n += a; a *= 0.5; f *= 2.03; }
  return s / n;
}

export { makeNoise };

// Sample heightFn on a grid and build geometry + heights array.
export function buildHeightfield(heightFn, { size, res, center = [0, 0] }) {
  const nx = res, nz = res;
  const cell = size / (res - 1);
  const ox = center[0] - size / 2, oz = center[1] - size / 2;
  const heights = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) heights[j * nx + i] = heightFn(ox + i * cell, oz + j * cell);
  return { heights, nx, nz, cell, originX: ox, originZ: oz };
}

export function heightfieldGeometry(hf, { blendFn = null, sink = null } = {}) {
  const { heights, nx, nz, cell, originX, originZ } = hf;
  const pos = new Float32Array(nx * nz * 3), nor = new Float32Array(nx * nz * 3), uv = new Float32Array(nx * nz * 2);
  const blend = new Float32Array(nx * nz);
  const H = (i, j) => heights[Math.min(nz - 1, Math.max(0, j)) * nx + Math.min(nx - 1, Math.max(0, i))];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i;
    const x = originX + i * cell, z = originZ + j * cell;
    let y = heights[k];
    if (sink && sink(x, z)) y -= 4;
    pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
    const dx = (H(i + 1, j) - H(i - 1, j)) / (2 * cell), dz = (H(i, j + 1) - H(i, j - 1)) / (2 * cell);
    const l = Math.hypot(dx, 1, dz);
    nor[k * 3] = -dx / l; nor[k * 3 + 1] = 1 / l; nor[k * 3 + 2] = -dz / l;
    uv[k * 2] = x; uv[k * 2 + 1] = z;
    if (blendFn) blend[k] = blendFn(x, y, z, nor[k * 3 + 1]);
  }
  const idx = new Uint32Array((nx - 1) * (nz - 1) * 6);
  let t = 0;
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const v00 = j * nx + i, v10 = v00 + 1, v01 = v00 + nx, v11 = v01 + 1;
    // same split as CollisionSystem.heightfieldAt: (00,10,11) and (00,11,01), wound CCW from above
    idx[t++] = v00; idx[t++] = v11; idx[t++] = v10;
    idx[t++] = v00; idx[t++] = v01; idx[t++] = v11;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('aBlend', new THREE.BufferAttribute(blend, 1));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

const TERRAIN_VERT_PARS = 'attribute float aBlend;\nvarying float vBlend;\n';
const TERRAIN_FRAG_PARS = /* glsl */`
varying float vBlend;
uniform sampler2D rockMap;
uniform sampler2D rockNormal;
uniform sampler2D rockArm;
uniform float rockScale;
float tRock = 0.0;
vec3 tTw = vec3(0.0);
vec2 tUvX, tUvY, tUvZ;
`;

// rock weight: vertex blend sharpened by a noise mask so the transition is not a smooth gradient
const TERRAIN_COLOR = /* glsl */`
#include <color_fragment>
{
  vec3 Nw = normalize( vFpvWorldNormal );
  float mask = texture2D( fpvNoise, vFpvWorldPos.xz * 0.045 ).a;
  tRock = smoothstep( 0.35, 0.65, vBlend + ( mask - 0.5 ) * 0.45 );
  tTw = pow( abs( Nw ), vec3( 4.0 ) );
  tTw /= ( tTw.x + tTw.y + tTw.z );
  tUvX = vFpvWorldPos.zy * rockScale; tUvY = vFpvWorldPos.xz * rockScale; tUvZ = vFpvWorldPos.xy * rockScale;
  if ( tRock > 0.001 ) {
    vec4 rc = texture2D( rockMap, tUvX ) * tTw.x + texture2D( rockMap, tUvY ) * tTw.y + texture2D( rockMap, tUvZ ) * tTw.z;
    diffuseColor.rgb = mix( diffuseColor.rgb, rc.rgb * mix( 0.85, 1.1, mask ), tRock );
  }
}
`;

const TERRAIN_ROUGH = /* glsl */`
if ( tRock > 0.001 ) {
  vec4 ra = texture2D( rockArm, tUvX ) * tTw.x + texture2D( rockArm, tUvY ) * tTw.y + texture2D( rockArm, tUvZ ) * tTw.z;
  #ifdef USE_ROUGHNESSMAP
    texelRoughness = mix( texelRoughness, ra, tRock );
  #endif
  roughnessFactor = mix( roughnessFactor, ra.g, tRock );
}
#include <normal_fragment_begin>
`;

const TERRAIN_NORMAL = /* glsl */`
if ( tRock > 0.001 ) {
  vec3 Nw = normalize( vFpvWorldNormal );
  vec3 nX = texture2D( rockNormal, tUvX ).xyz * 2.0 - 1.0;
  vec3 nY = texture2D( rockNormal, tUvY ).xyz * 2.0 - 1.0;
  vec3 nZ = texture2D( rockNormal, tUvZ ).xyz * 2.0 - 1.0;
  // UDN triplanar blend (after Ben Golus) into world space
  nX = vec3( nX.xy + Nw.zy, abs( Nw.x ) );
  nY = vec3( nY.xy + Nw.xz, abs( Nw.y ) );
  nZ = vec3( nZ.xy + Nw.xy, abs( Nw.z ) );
  vec3 wn = normalize( nX.zyx * tTw.x + nY.xzy * tTw.y + nZ.xyz * tTw.z );
  vec3 vn = normalize( ( viewMatrix * vec4( wn, 0.0 ) ).xyz );
  normal = normalize( mix( normal, vn, tRock ) );
}
#include <clearcoat_normal_fragment_begin>
`;

export function terrainMaterial(groundMat, rockMat, rockTile = 7) {
  const m = new THREE.MeshStandardMaterial({
    map: groundMat.map, normalMap: groundMat.normalMap, roughnessMap: groundMat.roughnessMap,
    roughness: 1, metalness: 0,
  });
  m.name = 'terrain';
  const gp = getPatch(groundMat);
  const u = { ...defaultPatchUniforms() };
  for (const [k, v] of Object.entries(gp.uniforms)) u[k] = { value: Array.isArray(v.value) ? v.value.slice() : v.value };
  u.fpvGrime.value = [0, 0, 0, 0];
  const extra = {
    rockMap: { value: rockMat.map }, rockNormal: { value: rockMat.normalMap }, rockArm: { value: rockMat.roughnessMap },
    rockScale: { value: 1 / rockTile },
  };
  const hook = (shader) => {
    Object.assign(shader.uniforms, extra);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + TERRAIN_VERT_PARS)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBlend = aBlend;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + TERRAIN_FRAG_PARS)
      .replace('#include <color_fragment>', TERRAIN_COLOR)
      .replace('#include <normal_fragment_begin>', TERRAIN_ROUGH)
      .replace('#include <clearcoat_normal_fragment_begin>', TERRAIN_NORMAL);
  };
  hook.cacheKey = 'terrain';
  applyPatch(m, { arm: true, weather: true, detail: true, antiTile: true }, u, hook);
  return m;
}
