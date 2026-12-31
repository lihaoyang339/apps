import { Vector3, Quaternion, Matrix4 } from 'three';

// Static-world collision for the drone. Colliders are simple analytic shapes
// (boxes, capsules, spheres, heightfields, ground planes) registered by the
// environment builders, independent of the visual meshes. A 2D uniform grid
// accelerates queries.

export const SHAPE = { BOX: 0, CAPSULE: 1, SPHERE: 2, HEIGHTFIELD: 3, PLANE: 4 };

const _v = new Vector3();
const _w = new Vector3();
const _p = new Vector3();
const _d = new Vector3();
const _o = new Vector3();
const _n = new Vector3();

export class CollisionSystem {
  constructor(cellSize = 8) {
    this.cellSize = cellSize;
    this.clear();
  }

  clear() {
    this.colliders = [];
    this.grid = new Map();
    this.global = [];
    this._stamp = 1;
    this._marks = [];
  }

  _key(ix, iz) { return ix * 73856093 ^ iz * 19349663; }

  _insert(c) {
    c.id = this.colliders.length;
    this.colliders.push(c);
    this._marks.push(0);
    if (c.shape === SHAPE.HEIGHTFIELD || c.shape === SHAPE.PLANE) { this.global.push(c); return c; }
    const cs = this.cellSize;
    const x0 = Math.floor(c.min.x / cs), x1 = Math.floor(c.max.x / cs);
    const z0 = Math.floor(c.min.z / cs), z1 = Math.floor(c.max.z / cs);
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
      const k = this._key(ix, iz);
      let arr = this.grid.get(k);
      if (!arr) { arr = []; this.grid.set(k, arr); }
      arr.push(c);
    }
    return c;
  }

  // Oriented box. rotation: Quaternion (optional).
  addBox(center, size, rotation = null, opts = {}) {
    const half = new Vector3(size.x / 2, size.y / 2, size.z / 2);
    const c = { shape: SHAPE.BOX, center: center.clone(), half, material: opts.material || 'concrete', soft: !!opts.soft, tag: opts.tag || null };
    if (rotation && (Math.abs(rotation.x) + Math.abs(rotation.y) + Math.abs(rotation.z) > 1e-6)) {
      c.rot = rotation.clone();
      c.invRot = rotation.clone().invert();
      // world AABB of rotated box
      const m = new Matrix4().makeRotationFromQuaternion(rotation);
      const e = m.elements;
      const ex = Math.abs(e[0]) * half.x + Math.abs(e[4]) * half.y + Math.abs(e[8]) * half.z;
      const ey = Math.abs(e[1]) * half.x + Math.abs(e[5]) * half.y + Math.abs(e[9]) * half.z;
      const ez = Math.abs(e[2]) * half.x + Math.abs(e[6]) * half.y + Math.abs(e[10]) * half.z;
      c.min = new Vector3(center.x - ex, center.y - ey, center.z - ez);
      c.max = new Vector3(center.x + ex, center.y + ey, center.z + ez);
    } else {
      c.min = center.clone().sub(half);
      c.max = center.clone().add(half);
    }
    return this._insert(c);
  }

  addCapsule(a, b, radius, opts = {}) {
    const c = { shape: SHAPE.CAPSULE, a: a.clone(), b: b.clone(), radius, material: opts.material || 'metal', soft: !!opts.soft, tag: opts.tag || null };
    c.min = new Vector3(Math.min(a.x, b.x) - radius, Math.min(a.y, b.y) - radius, Math.min(a.z, b.z) - radius);
    c.max = new Vector3(Math.max(a.x, b.x) + radius, Math.max(a.y, b.y) + radius, Math.max(a.z, b.z) + radius);
    return this._insert(c);
  }

  addSphere(center, radius, opts = {}) {
    const c = { shape: SHAPE.SPHERE, center: center.clone(), radius, material: opts.material || 'rock', soft: !!opts.soft, tag: opts.tag || null };
    c.min = center.clone().subScalar(radius);
    c.max = center.clone().addScalar(radius);
    return this._insert(c);
  }

  addPlane(height, opts = {}) {
    return this._insert({ shape: SHAPE.PLANE, height, material: opts.material || 'asphalt', soft: false });
  }

  // heights: Float32Array (nx * nz), row-major in z. origin = world xz of sample (0,0).
  addHeightfield(heights, nx, nz, originX, originZ, cell, opts = {}) {
    return this._insert({ shape: SHAPE.HEIGHTFIELD, heights, nx, nz, originX, originZ, cell, material: opts.material || 'dirt', soft: false, materialAt: opts.materialAt || null });
  }

  // Height of a heightfield matching the rendered triangulation (diagonal from (i,j) to (i+1,j+1)).
  heightfieldAt(h, x, z, normalOut) {
    const fx = (x - h.originX) / h.cell, fz = (z - h.originZ) / h.cell;
    let ix = Math.floor(fx), iz = Math.floor(fz);
    if (ix < 0 || iz < 0 || ix >= h.nx - 1 || iz >= h.nz - 1) {
      ix = Math.min(Math.max(ix, 0), h.nx - 2); iz = Math.min(Math.max(iz, 0), h.nz - 2);
    }
    const tx = Math.min(1, Math.max(0, fx - ix)), tz = Math.min(1, Math.max(0, fz - iz));
    const H = h.heights, nx = h.nx;
    const h00 = H[iz * nx + ix], h10 = H[iz * nx + ix + 1];
    const h01 = H[(iz + 1) * nx + ix], h11 = H[(iz + 1) * nx + ix + 1];
    let y, dhdx, dhdz;
    if (tx >= tz) { // triangle (00,10,11)
      y = h00 + (h10 - h00) * tx + (h11 - h10) * tz;
      dhdx = (h10 - h00) / h.cell; dhdz = (h11 - h10) / h.cell;
    } else {        // triangle (00,11,01)
      y = h00 + (h11 - h01) * tx + (h01 - h00) * tz;
      dhdx = (h11 - h01) / h.cell; dhdz = (h01 - h00) / h.cell;
    }
    if (normalOut) normalOut.set(-dhdx, 1, -dhdz).normalize();
    return y;
  }

  // Ground height from global shapes (terrain/plane) only.
  groundHeight(x, z) {
    let best = -Infinity;
    for (const c of this.global) {
      const y = c.shape === SHAPE.PLANE ? c.height : this.heightfieldAt(c, x, z, null);
      if (y > best) best = y;
    }
    return best;
  }

  // Distance from a point to the nearest collider surface (soft foliage included), capped at maxDist.
  // Used to place the camera near plane; ground/terrain is measured at any height.
  clearance(p, maxDist = 6) {
    let best = maxDist;
    for (const c of this.global) {
      const d = c.shape === SHAPE.PLANE ? p.y - c.height : (p.y - this.heightfieldAt(c, p.x, p.z, _n)) * _n.y;
      if (d < best) best = d;
    }
    const r = Math.min(maxDist, best);
    const list = this._clearList || (this._clearList = []);
    this.query(p.x - r, p.y - r, p.z - r, p.x + r, p.y + r, p.z + r, list);
    for (const c of list) {
      let d;
      switch (c.shape) {
        case SHAPE.BOX: {
          _v.copy(p).sub(c.center);
          if (c.invRot) _v.applyQuaternion(c.invRot);
          const dx = Math.max(Math.abs(_v.x) - c.half.x, 0), dy = Math.max(Math.abs(_v.y) - c.half.y, 0), dz = Math.max(Math.abs(_v.z) - c.half.z, 0);
          d = Math.hypot(dx, dy, dz);
          break;
        }
        case SHAPE.CAPSULE: {
          _d.copy(c.b).sub(c.a);
          const len2 = _d.lengthSq();
          const t = len2 > 0 ? Math.max(0, Math.min(1, _v.copy(p).sub(c.a).dot(_d) / len2)) : 0;
          d = _w.copy(c.a).addScaledVector(_d, t).distanceTo(p) - c.radius;
          break;
        }
        case SHAPE.SPHERE: d = c.center.distanceTo(p) - c.radius; break;
        default: continue;
      }
      if (d < best) best = d;
    }
    return Math.max(0, best);
  }

  query(minX, minY, minZ, maxX, maxY, maxZ, out) {
    out.length = 0;
    const stamp = ++this._stamp;
    const marks = this._marks;
    const cs = this.cellSize;
    const x0 = Math.floor(minX / cs), x1 = Math.floor(maxX / cs);
    const z0 = Math.floor(minZ / cs), z1 = Math.floor(maxZ / cs);
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
      const arr = this.grid.get(this._key(ix, iz));
      if (!arr) continue;
      for (let i = 0; i < arr.length; i++) {
        const c = arr[i];
        if (marks[c.id] === stamp) continue;
        marks[c.id] = stamp;
        if (c.max.x < minX || c.min.x > maxX || c.max.y < minY || c.min.y > maxY || c.max.z < minZ || c.min.z > maxZ) continue;
        out.push(c);
      }
    }
    for (const g of this.global) out.push(g);
    return out;
  }

  // Sphere vs collider. Writes contact into `contact` {point, normal, depth}. Returns true on hit.
  sphereContact(c, center, r, contact) {
    switch (c.shape) {
      case SHAPE.BOX: {
        _v.copy(center).sub(c.center);
        if (c.invRot) _v.applyQuaternion(c.invRot);
        const hx = c.half.x, hy = c.half.y, hz = c.half.z;
        const cx = Math.max(-hx, Math.min(hx, _v.x));
        const cy = Math.max(-hy, Math.min(hy, _v.y));
        const cz = Math.max(-hz, Math.min(hz, _v.z));
        _d.set(_v.x - cx, _v.y - cy, _v.z - cz);
        const dist2 = _d.lengthSq();
        if (dist2 > r * r) return false;
        if (dist2 > 1e-12) {
          const dist = Math.sqrt(dist2);
          _n.copy(_d).divideScalar(dist);
          contact.depth = r - dist;
        } else {
          // centre inside the box: push out along the axis of least penetration
          const px = hx - Math.abs(_v.x), py = hy - Math.abs(_v.y), pz = hz - Math.abs(_v.z);
          if (px < py && px < pz) { _n.set(Math.sign(_v.x) || 1, 0, 0); contact.depth = px + r; }
          else if (py < pz) { _n.set(0, Math.sign(_v.y) || 1, 0); contact.depth = py + r; }
          else { _n.set(0, 0, Math.sign(_v.z) || 1); contact.depth = pz + r; }
        }
        _p.set(cx, cy, cz);
        if (c.rot) { _n.applyQuaternion(c.rot); _p.applyQuaternion(c.rot); }
        contact.normal.copy(_n);
        contact.point.copy(_p).add(c.center);
        return true;
      }
      case SHAPE.CAPSULE: {
        _d.copy(c.b).sub(c.a);
        const len2 = _d.lengthSq();
        let t = len2 > 0 ? _v.copy(center).sub(c.a).dot(_d) / len2 : 0;
        t = Math.max(0, Math.min(1, t));
        _p.copy(c.a).addScaledVector(_d, t);
        _n.copy(center).sub(_p);
        const rr = r + c.radius;
        const dist2 = _n.lengthSq();
        if (dist2 > rr * rr) return false;
        const dist = Math.sqrt(dist2);
        if (dist > 1e-9) _n.divideScalar(dist); else _n.set(0, 1, 0);
        contact.normal.copy(_n);
        contact.depth = rr - dist;
        contact.point.copy(_p).addScaledVector(_n, c.radius);
        return true;
      }
      case SHAPE.SPHERE: {
        _n.copy(center).sub(c.center);
        const rr = r + c.radius;
        const dist2 = _n.lengthSq();
        if (dist2 > rr * rr) return false;
        const dist = Math.sqrt(dist2);
        if (dist > 1e-9) _n.divideScalar(dist); else _n.set(0, 1, 0);
        contact.normal.copy(_n);
        contact.depth = rr - dist;
        contact.point.copy(c.center).addScaledVector(_n, c.radius);
        return true;
      }
      case SHAPE.PLANE: {
        const pen = c.height - (center.y - r);
        if (pen <= 0) return false;
        contact.normal.set(0, 1, 0);
        contact.depth = pen;
        contact.point.set(center.x, c.height, center.z);
        return true;
      }
      case SHAPE.HEIGHTFIELD: {
        const y = this.heightfieldAt(c, center.x, center.z, _n);
        const pen = (y - (center.y - r)) * _n.y;
        if (pen <= 0) return false;
        contact.normal.copy(_n);
        contact.depth = pen;
        contact.point.set(center.x, y, center.z);
        if (c.materialAt) contact.material = c.materialAt(center.x, center.z, _n);
        return true;
      }
    }
    return false;
  }

  // Ray cast against all solid colliders. Returns distance or Infinity. hitOut: {point, normal, collider}
  raycast(origin, dir, maxDist, hitOut = null, includeSoft = false) {
    let best = maxDist;
    let bestC = null;
    const end = _o.copy(origin).addScaledVector(dir, maxDist);
    const list = this._rayList || (this._rayList = []);
    this.query(Math.min(origin.x, end.x), Math.min(origin.y, end.y), Math.min(origin.z, end.z),
      Math.max(origin.x, end.x), Math.max(origin.y, end.y), Math.max(origin.z, end.z), list);
    for (const c of list) {
      if (c.soft && !includeSoft) continue;
      const t = this._rayShape(c, origin, dir, best);
      if (t < best) { best = t; bestC = c; }
    }
    if (bestC && hitOut) {
      hitOut.collider = bestC;
      hitOut.point.copy(origin).addScaledVector(dir, best);
    }
    return bestC ? best : Infinity;
  }

  _rayShape(c, o, d, maxT) {
    switch (c.shape) {
      case SHAPE.BOX: {
        _v.copy(o).sub(c.center); _w.copy(d);
        if (c.invRot) { _v.applyQuaternion(c.invRot); _w.applyQuaternion(c.invRot); }
        let t0 = 0, t1 = maxT;
        const hs = [c.half.x, c.half.y, c.half.z];
        const os = [_v.x, _v.y, _v.z], ds = [_w.x, _w.y, _w.z];
        for (let i = 0; i < 3; i++) {
          if (Math.abs(ds[i]) < 1e-9) { if (os[i] < -hs[i] || os[i] > hs[i]) return Infinity; continue; }
          let ta = (-hs[i] - os[i]) / ds[i], tb = (hs[i] - os[i]) / ds[i];
          if (ta > tb) { const tmp = ta; ta = tb; tb = tmp; }
          if (ta > t0) t0 = ta;
          if (tb < t1) t1 = tb;
          if (t0 > t1) return Infinity;
        }
        return t0;
      }
      case SHAPE.SPHERE: return raySphere(o, d, c.center, c.radius, maxT);
      case SHAPE.CAPSULE: return rayCapsule(o, d, c.a, c.b, c.radius, maxT);
      case SHAPE.PLANE: {
        if (Math.abs(d.y) < 1e-9) return Infinity;
        const t = (c.height - o.y) / d.y;
        return t >= 0 && t < maxT ? t : Infinity;
      }
      case SHAPE.HEIGHTFIELD: {
        const step = c.cell * 0.5;
        let prevT = 0;
        let prevAbove = o.y - this.heightfieldAt(c, o.x, o.z, null);
        if (prevAbove < 0) return 0;
        for (let t = step; t <= maxT + step; t += step) {
          const tt = Math.min(t, maxT);
          const above = o.y + d.y * tt - this.heightfieldAt(c, o.x + d.x * tt, o.z + d.z * tt, null);
          if (above < 0) {
            let lo = prevT, hi = tt;
            for (let i = 0; i < 10; i++) {
              const m = (lo + hi) / 2;
              const a = o.y + d.y * m - this.heightfieldAt(c, o.x + d.x * m, o.z + d.z * m, null);
              if (a < 0) hi = m; else lo = m;
            }
            return lo;
          }
          prevT = tt; prevAbove = above;
          if (tt >= maxT) break;
        }
        return Infinity;
      }
    }
    return Infinity;
  }
}

function raySphere(o, d, c, r, maxT) {
  const ox = o.x - c.x, oy = o.y - c.y, oz = o.z - c.z;
  const b = ox * d.x + oy * d.y + oz * d.z;
  const cc = ox * ox + oy * oy + oz * oz - r * r;
  const h = b * b - cc;
  if (h < 0) return Infinity;
  const t = -b - Math.sqrt(h);
  if (t < 0) return cc < 0 ? 0 : Infinity;
  return t < maxT ? t : Infinity;
}

// Capsule intersection (after Inigo Quilez, MIT).
function rayCapsule(o, d, a, b, r, maxT) {
  const bax = b.x - a.x, bay = b.y - a.y, baz = b.z - a.z;
  const oax = o.x - a.x, oay = o.y - a.y, oaz = o.z - a.z;
  const baba = bax * bax + bay * bay + baz * baz;
  const bard = bax * d.x + bay * d.y + baz * d.z;
  const baoa = bax * oax + bay * oay + baz * oaz;
  const rdoa = d.x * oax + d.y * oay + d.z * oaz;
  const oaoa = oax * oax + oay * oay + oaz * oaz;
  const A = baba - bard * bard;
  const B = baba * rdoa - baoa * bard;
  const C = baba * oaoa - baoa * baoa - r * r * baba;
  const h = B * B - A * C;
  if (h >= 0 && A > 1e-12) {
    const t = (-B - Math.sqrt(h)) / A;
    const y = baoa + t * bard;
    if (y > 0 && y < baba) return t >= 0 && t < maxT ? t : Infinity;
    const ocx = y <= 0 ? oax : o.x - b.x, ocy = y <= 0 ? oay : o.y - b.y, ocz = y <= 0 ? oaz : o.z - b.z;
    const bb = d.x * ocx + d.y * ocy + d.z * ocz;
    const cc = ocx * ocx + ocy * ocy + ocz * ocz - r * r;
    const hh = bb * bb - cc;
    if (hh > 0) { const t2 = -bb - Math.sqrt(hh); return t2 >= 0 && t2 < maxT ? t2 : Infinity; }
  }
  // parallel ray or no side hit: test end caps
  return Math.min(raySphere(o, d, a, r, maxT), raySphere(o, d, b, r, maxT));
}
