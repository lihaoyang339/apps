import * as THREE from 'three';

// Runtime-generated textures for things that are geometric by nature
// (carbon twill, chain-link, grating, PCB) or are pure utility (noise, prop blur).

function canvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function hash(x, y, seed) {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

// periodic value noise for tileable textures
function vnoise(x, y, period, seed) {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const p = (v) => ((v % period) + period) % period;
  const a = hash(p(x0), p(y0), seed), b = hash(p(x0 + 1), p(y0), seed);
  const c = hash(p(x0), p(y0 + 1), seed), d = hash(p(x0 + 1), p(y0 + 1), seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function fbm(x, y, basePeriod, octaves, seed) {
  let sum = 0, amp = 0.5, norm = 0, f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += amp * vnoise(x * f, y * f, basePeriod * f, seed + o * 17);
    norm += amp; amp *= 0.5; f *= 2;
  }
  return sum / norm;
}

export function makeNoiseTexture(size = 256) {
  const data = new Uint8Array(size * size * 4);
  const configs = [[8, 5, 11], [4, 5, 23], [16, 4, 37], [32, 3, 51]];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    for (let c = 0; c < 4; c++) {
      const [period, oct, seed] = configs[c];
      const v = fbm((x / size) * period, (y / size) * period, period, oct, seed);
      data[i + c] = Math.max(0, Math.min(255, Math.round(((v - 0.5) * 1.6 + 0.5) * 255)));
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

// 2x2 twill carbon weave: albedo, tangent-space normal (OpenGL convention), packed ARM.
export function makeCarbonTextures(size = 512, tows = 16) {
  const h = new Float32Array(size * size);
  const dir = new Uint8Array(size * size);
  const towSize = size / tows;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = Math.floor(x / towSize), j = Math.floor(y / towSize);
    const horizontal = ((i + j) % 4) < 2;
    const u = (x % towSize) / towSize, v = (y % towSize) / towSize;
    const across = horizontal ? v : u;
    const along = horizontal ? (x / towSize) % 2 : (y / towSize) % 2;
    // rounded tow profile, dipping where it passes under the crossing tows
    const profile = Math.sin(Math.PI * across);
    const dip = 0.25 * (0.5 - 0.5 * Math.cos(Math.PI * along));
    const fiber = 0.04 * Math.sin((horizontal ? y : x) * 2.1 + hash(i, j, 3) * 6);
    h[y * size + x] = Math.pow(profile, 0.6) * (0.8 + dip) + fiber;
    dir[y * size + x] = horizontal ? 1 : 0;
  }
  const albedo = canvas(size), normal = canvas(size), arm = canvas(size);
  const ac = albedo.getContext('2d'), nc = normal.getContext('2d'), rc = arm.getContext('2d');
  const ai = ac.createImageData(size, size), ni = nc.createImageData(size, size), ri = rc.createImageData(size, size);
  const strength = 2.2;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const k = y * size + x;
    const xl = (x - 1 + size) % size, xr = (x + 1) % size, yu = (y - 1 + size) % size, yd = (y + 1) % size;
    const dx = (h[y * size + xr] - h[y * size + xl]) * strength;
    const dy = (h[yd * size + x] - h[yu * size + x]) * strength;
    let nx = -dx, ny = dy, nz = 1;
    const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const o = k * 4;
    ni.data[o] = (nx * 0.5 + 0.5) * 255;
    ni.data[o + 1] = (ny * 0.5 + 0.5) * 255;
    ni.data[o + 2] = (nz * 0.5 + 0.5) * 255;
    ni.data[o + 3] = 255;
    const tone = 0.035 + 0.02 * h[k] + (dir[k] ? 0.006 : 0);
    const c = Math.round(Math.pow(tone, 1 / 2.2) * 255);
    ai.data[o] = c; ai.data[o + 1] = c; ai.data[o + 2] = c + 2; ai.data[o + 3] = 255;
    // AO in valleys, roughness slightly higher between tows
    ri.data[o] = Math.round((0.75 + 0.25 * Math.min(1, h[k])) * 255);
    ri.data[o + 1] = Math.round((0.32 + 0.18 * (1 - Math.min(1, h[k]))) * 255);
    ri.data[o + 2] = 0;
    ri.data[o + 3] = 255;
  }
  ac.putImageData(ai, 0, 0); nc.putImageData(ni, 0, 0); rc.putImageData(ri, 0, 0);
  const mk = (cv, srgb) => {
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 8;
    return t;
  };
  return { map: mk(albedo, true), normalMap: mk(normal, false), armMap: mk(arm, false) };
}

// Radial blur disc for spinning props (alpha), with faint blade-pass banding.
export function makePropBlurTexture(size = 256, tint = [0.75, 0.78, 0.82]) {
  const c = canvas(size);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (x + 0.5) / size * 2 - 1, dy = (y + 0.5) / size * 2 - 1;
    const r = Math.hypot(dx, dy);
    const ang = Math.atan2(dy, dx);
    let a = 0;
    if (r < 1 && r > 0.12) {
      const chord = 1 - 0.55 * r;                 // blades taper towards the tip
      const edge = Math.min(1, (1 - r) * 25);
      const band = 0.85 + 0.15 * Math.sin(ang * 3 + r * 4);
      a = 0.33 * chord * edge * band;
    }
    const o = (y * size + x) * 4;
    img.data[o] = tint[0] * 255; img.data[o + 1] = tint[1] * 255; img.data[o + 2] = tint[2] * 255;
    img.data[o + 3] = Math.round(a * 255);
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function makeLabelTexture(lines, opts = {}) {
  const w = opts.width || 512, h = opts.height || 256;
  const c = canvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = opts.bg || '#1b1d22';
  ctx.fillRect(0, 0, w, h);
  if (opts.stripe) { ctx.fillStyle = opts.stripe; ctx.fillRect(0, h * 0.72, w, h * 0.1); }
  ctx.fillStyle = opts.fg || '#e8e8e8';
  ctx.textBaseline = 'middle';
  lines.forEach((l, i) => {
    ctx.font = `${l.weight || 600} ${l.size || 48}px "Helvetica Neue", Arial, sans-serif`;
    ctx.fillText(l.text, l.x ?? 24, l.y ?? (40 + i * 60));
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// Simple green PCB with copper traces and pads.
export function makePCBTexture(size = 256, seed = 1) {
  const c = canvas(size);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#0f3d22';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = 'rgba(160,190,120,0.35)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 70; i++) {
    let x = hash(i, 1, seed) * size, y = hash(i, 2, seed) * size;
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let s = 0; s < 3; s++) {
      if (hash(i, s + 3, seed) > 0.5) x += (hash(i, s + 9, seed) - 0.5) * 80; else y += (hash(i, s + 9, seed) - 0.5) * 80;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.fillStyle = '#c9b27a';
  for (let i = 0; i < 40; i++) ctx.fillRect(hash(i, 5, seed) * size, hash(i, 6, seed) * size, 4, 3);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Chain-link fence (alpha-tested), 1 tile = 10 x 10 cm diamonds.
export function makeChainLinkTexture(size = 256) {
  const c = canvas(size);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  ctx.strokeStyle = '#d0d4d6';
  ctx.lineWidth = size * 0.022;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(size, size);
  ctx.moveTo(size, 0); ctx.lineTo(0, size);
  ctx.moveTo(-size / 2, size / 2); ctx.lineTo(size / 2, size * 1.5);
  ctx.moveTo(size / 2, -size / 2); ctx.lineTo(size * 1.5, size / 2);
  ctx.moveTo(size / 2, -size / 2); ctx.lineTo(-size / 2, size / 2);
  ctx.moveTo(size * 1.5, size / 2); ctx.lineTo(size / 2, size * 1.5);
  ctx.stroke();
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// Bar grating for catwalks (alpha-tested).
export function makeGratingTexture(size = 256) {
  const c = canvas(size);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = '#9a9a96';
  const bars = 8;
  for (let i = 0; i < bars; i++) ctx.fillRect(i * (size / bars), 0, size / bars * 0.22, size);
  for (let j = 0; j < 2; j++) ctx.fillRect(0, j * size / 2, size, size * 0.03);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// Oil stain / dirt blotch decal (alpha).
export function makeStainTexture(size = 256, seed = 4, color = [20, 18, 16]) {
  const c = canvas(size);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = x / size * 2 - 1, dy = y / size * 2 - 1;
    const r = Math.hypot(dx, dy);
    const n = fbm(x / size * 4, y / size * 4, 4, 5, seed);
    const a = Math.max(0, Math.min(1, (1 - r) * 1.6 - 0.3 + (n - 0.5) * 1.4));
    const o = (y * size + x) * 4;
    img.data[o] = color[0]; img.data[o + 1] = color[1]; img.data[o + 2] = color[2];
    img.data[o + 3] = Math.round(Math.pow(a, 1.4) * 200);
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Foliage cards. Conifer: a drooping branch spray with needles. Broadleaf: leaf cluster.
export function makeFoliageTexture(kind = 'conifer', size = 512, seed = 7) {
  const c = canvas(size);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  const rnd = (i) => hash(i, seed, 91);
  if (kind === 'conifer') {
    // main stem from bottom centre to top, side twigs, needles as short strokes
    const stems = [];
    const main = { x0: size * 0.5, y0: size * 0.98, x1: size * 0.5, y1: size * 0.04 };
    stems.push(main);
    for (let i = 0; i < 16; i++) {
      const t = 0.1 + (i / 16) * 0.82;
      const y = main.y0 + (main.y1 - main.y0) * t;
      const side = i % 2 ? 1 : -1;
      const len = size * (0.38 - t * 0.25) * (0.8 + rnd(i) * 0.4);
      stems.push({ x0: size * 0.5, y0: y, x1: size * 0.5 + side * len, y1: y - len * 0.45 });
    }
    ctx.lineCap = 'round';
    let k = 0;
    for (const s of stems) {
      ctx.strokeStyle = '#5e4a34';
      ctx.lineWidth = s === main ? size * 0.012 : size * 0.006;
      ctx.beginPath(); ctx.moveTo(s.x0, s.y0); ctx.lineTo(s.x1, s.y1); ctx.stroke();
      const L = Math.hypot(s.x1 - s.x0, s.y1 - s.y0);
      const n = Math.floor(L / 2.2);
      const ux = (s.x1 - s.x0) / L, uy = (s.y1 - s.y0) / L;
      for (let j = 0; j < n; j++) {
        const t = j / n;
        const px = s.x0 + (s.x1 - s.x0) * t, py = s.y0 + (s.y1 - s.y0) * t;
        for (const side of [-1, 1]) {
          k++;
          const nl = size * (0.028 + 0.02 * rnd(k)) * (1 - t * 0.35);
          const ang = 0.9 + 0.35 * rnd(k + 5);
          const ca = Math.cos(ang * side), sa = Math.sin(ang * side);
          const dx = ux * ca - uy * sa, dy = ux * sa + uy * ca;
          // conifer needles: dark but not black (albedo roughly 0.08-0.2 in linear green)
          const g = 115 + rnd(k + 9) * 60;
          ctx.strokeStyle = `rgb(${Math.round(g * 0.5)},${Math.round(g)},${Math.round(g * 0.52)})`;
          ctx.lineWidth = size * 0.006;
          ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + dx * nl, py + dy * nl); ctx.stroke();
        }
      }
    }
  } else {
    // broadleaf cluster: overlapping ellipse leaves with a midrib
    for (let i = 0; i < 70; i++) {
      const a = rnd(i) * Math.PI * 2;
      const r = Math.sqrt(rnd(i + 100)) * size * 0.4;
      const x = size / 2 + Math.cos(a) * r, y = size / 2 + Math.sin(a) * r * 0.9;
      const L = size * (0.07 + rnd(i + 200) * 0.05);
      const rot = rnd(i + 300) * Math.PI * 2;
      const g = 0.55 + rnd(i + 400) * 0.45;
      ctx.save();
      ctx.translate(x, y); ctx.rotate(rot);
      ctx.fillStyle = `rgb(${Math.round(48 * g)},${Math.round(92 * g)},${Math.round(36 * g)})`;
      ctx.beginPath(); ctx.ellipse(0, 0, L, L * 0.45, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = `rgba(150,170,90,0.4)`;
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(-L, 0); ctx.lineTo(L, 0); ctx.stroke();
      ctx.restore();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Worn road paint stripe (alpha), tiled along its length (u) — 1 tile = 1 m of line.
export function makeWornPaintTexture(color = [235, 235, 225], seed = 3, size = 256) {
  const c = canvas(size, size / 4);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size / 4);
  const h = size / 4;
  for (let y = 0; y < h; y++) for (let x = 0; x < size; x++) {
    const n = fbm(x / size * 8, y / h * 2, 8, 4, seed);
    const n2 = fbm(x / size * 32, y / h * 8, 32, 3, seed + 5);
    const edge = Math.min(1, Math.min(y, h - 1 - y) / 3);
    const a = Math.max(0, Math.min(1, (n * 0.7 + n2 * 0.5 - 0.25) * 2.2)) * edge;
    const o = (y * size + x) * 4;
    img.data[o] = color[0]; img.data[o + 1] = color[1]; img.data[o + 2] = color[2];
    img.data[o + 3] = Math.round(a * 235);
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// Kraft cardboard: fibre noise, faint corrugation ribs, packing tape and a stencil mark.
export function makeCardboardTexture(size = 512, seed = 21) {
  const c = canvas(size);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const n = fbm(x / size * 16, y / size * 16, 16, 4, seed);
    const rib = 0.03 * Math.sin((x / size) * Math.PI * 2 * 60);
    const v = 0.86 + (n - 0.5) * 0.18 + rib;
    const o = (y * size + x) * 4;
    img.data[o] = Math.round(176 * v); img.data[o + 1] = Math.round(134 * v); img.data[o + 2] = Math.round(88 * v); img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // tape strip across the middle with slightly glossy, translucent look
  ctx.fillStyle = 'rgba(205,170,120,0.85)';
  ctx.fillRect(0, size * 0.44, size, size * 0.12);
  ctx.fillStyle = 'rgba(255,240,210,0.18)';
  ctx.fillRect(0, size * 0.46, size, size * 0.02);
  // stencil print
  ctx.fillStyle = 'rgba(40,30,25,0.55)';
  ctx.font = `700 ${Math.round(size * 0.07)}px Arial, sans-serif`;
  ctx.fillText('THIS SIDE UP', size * 0.08, size * 0.25);
  ctx.font = `600 ${Math.round(size * 0.05)}px Arial, sans-serif`;
  ctx.fillText('LOT 7-' + (100 + seed), size * 0.08, size * 0.82);
  ctx.strokeStyle = 'rgba(60,40,30,0.35)';
  ctx.lineWidth = size * 0.006;
  ctx.strokeRect(size * 0.62, size * 0.7, size * 0.28, size * 0.2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
