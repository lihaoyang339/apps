// 静态网格合并（SPEC 14.1「静态场地合并」；机器人同样适用）
// ---------------------------------------------------------------
// 每个 Mesh 就是一次 draw call，阴影 pass 里投影的再算一次；原来场地 + 机器人一共 200 多个 Mesh，
// 每帧 400 多次 draw call，主线程光提交这些就要好几毫秒（弱 CPU / 手机上更多）。
// 这里把一个 Group 里「材质相同、阴影开关相同」的网格烘焙成一个网格：顶点按各自的变换预先算好，
// 法线按法线矩阵变换，材质对象原样复用 —— 着色完全一样，只是 draw call 少了。
// 只用于不会再单独移动的部件（会动的整组放进同一个 Group 里一起合并，再整体移动 Group）。
// THREE 由调用方注入；本文件不依赖 three（Worker 打包进来也不会执行这里的代码）。

// 依赖：（无）
VEX.define("js/meshMerge.js", [], function () {
'use strict';

/**
 * 把若干 { geo, m }（geo：BufferGeometry，m：Matrix4，相对合并后网格的变换；m 省略 = 不变换）合成一个带索引的几何体。
 * 保留 position / normal，以及所有部件都有的 uv、color（顶点色）；变换含镜像（行列式 < 0）时翻转三角形绕序。
 */
function mergeGeometries(THREE, parts) {
  let vCount = 0, iCount = 0;
  let hasUv = true, hasColor = true;
  for (const p of parts) {
    const n = p.geo.attributes.position.count;
    vCount += n;
    iCount += p.geo.index ? p.geo.index.count : n;
    if (!p.geo.attributes.uv) hasUv = false;
    if (!p.geo.attributes.color) hasColor = false;
  }
  const pos = new Float32Array(vCount * 3);
  const nor = new Float32Array(vCount * 3);
  const uv = hasUv ? new Float32Array(vCount * 2) : null;
  const col = hasColor ? new Float32Array(vCount * 3) : null;
  const I = new THREE.Matrix4();
  const idx = vCount > 65535 ? new Uint32Array(iCount) : new Uint16Array(iCount);
  const v = new THREE.Vector3();
  const nm = new THREE.Matrix3();
  let vo = 0, io = 0;
  for (const part of parts) {
    const geo = part.geo, m = part.m || I;
    nm.getNormalMatrix(m);
    const P = geo.attributes.position, N = geo.attributes.normal, U = geo.attributes.uv, C = geo.attributes.color;
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(m);
      pos[(vo + i) * 3] = v.x; pos[(vo + i) * 3 + 1] = v.y; pos[(vo + i) * 3 + 2] = v.z;
      if (N) {
        v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize();
        nor[(vo + i) * 3] = v.x; nor[(vo + i) * 3 + 1] = v.y; nor[(vo + i) * 3 + 2] = v.z;
      }
      if (uv) { uv[(vo + i) * 2] = U.getX(i); uv[(vo + i) * 2 + 1] = U.getY(i); }
      if (col) { col[(vo + i) * 3] = C.getX(i); col[(vo + i) * 3 + 1] = C.getY(i); col[(vo + i) * 3 + 2] = C.getZ(i); }
    }
    const flip = m.determinant() < 0;
    const count = geo.index ? geo.index.count : P.count;
    for (let i = 0; i < count; i += 3) {
      const a = geo.index ? geo.index.getX(i) : i;
      const b = geo.index ? geo.index.getX(i + 1) : i + 1;
      const c = geo.index ? geo.index.getX(i + 2) : i + 2;
      idx[io++] = vo + a;
      idx[io++] = vo + (flip ? c : b);
      idx[io++] = vo + (flip ? b : c);
    }
    vo += P.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  if (uv) g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (col) g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/**
 * 把 root 下面所有普通 Mesh 按（材质、投影、接收阴影、renderOrder）分桶合并，结果作为 root 的直接子节点。
 * 实例网格、多材质网格、userData.noMerge 的网格保持原样。返回合并后的网格列表。
 * 注意：合并前各网格的位置 / 旋转必须已经摆好（这里读它们当前的矩阵）。
 */
function mergeByMaterial(THREE, root, name) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map();
  const victims = [];
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || Array.isArray(o.material) || o.userData.noMerge) return;
    const key = o.material.uuid + '|' + (o.castShadow ? 1 : 0) + (o.receiveShadow ? 1 : 0) + '|' + o.renderOrder;
    let b = buckets.get(key);
    if (!b) buckets.set(key, (b = { material: o.material, cast: o.castShadow, receive: o.receiveShadow, order: o.renderOrder, parts: [] }));
    b.parts.push({ geo: o.geometry, m: new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld) });
    victims.push(o);
  });
  for (const o of victims) o.removeFromParent();
  // 合并后空掉的子 Group 也拿掉
  for (let i = root.children.length - 1; i >= 0; i--) {
    const c = root.children[i];
    if (!c.isMesh && c.children.length === 0 && c.isGroup) root.remove(c);
  }
  const out = [];
  let k = 0;
  for (const b of buckets.values()) {
    const mesh = new THREE.Mesh(mergeGeometries(THREE, b.parts), b.material);
    mesh.castShadow = b.cast;
    mesh.receiveShadow = b.receive;
    mesh.renderOrder = b.order;
    mesh.name = (name || root.name || 'merged') + '#' + (k++);
    root.add(mesh);
    out.push(mesh);
  }
  // 原来的几何体没上传过 GPU，丢给 GC 即可；共享的几何体（车轮等）也一样
  return out;
}

return { mergeGeometries, mergeByMaterial };
});
