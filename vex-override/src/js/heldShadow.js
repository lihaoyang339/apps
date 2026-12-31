// 抓着的元素的下投影（队伍要求：堆叠时看得出对没对齐）
// ---------------------------------------------------------------
// 钩爪抓着 Pin / Cup 时，在它正下方「第一个会接住它的面」上画一块影子：
//   下面有元素（堆叠的顶上那一个）→ 画在那个元素的顶上；下面是空 Goal → 画在 Goal 口上；都没有 → 画在地上。
// 影子 = 抓着那件的底面轮廓（一圈细边 + 中间渐变的暗斑），所以影子和下面那件的边对齐了，放下去就是对齐的；
// 影子有一半悬在空中，就说明偏了。和太阳光的斜影不一样，这个是严格竖直往下投的。
// 「哪件是抓着的」：抓着的元素刚性挂在钩爪上，在钩爪坐标系里中心离夹持中心很近（竖直方向 −8cm 以上）；
// 下面堆着的那些中心至少低半个元素高，所以按钩爪坐标系里的高度就能分开，不用 Worker 额外发消息。
// 渲染循环里不新建对象。

// 依赖：js/robot.js、js/field.js、js/gameElements.js、js/config/robot.config.js、js/config/field.config.js
VEX.define("js/heldShadow.js", ["js/robot.js", "js/field.js", "js/gameElements.js", "js/config/robot.config.js", "js/config/field.config.js"], function () {
'use strict';
const { liftNodes, liftThetaFromHeight } = VEX.req("js/robot.js");
const { goalShape } = VEX.req("js/field.js");
const { elementDims, makeBlobMaterial } = VEX.req("js/gameElements.js");
const { ROBOT } = VEX.req("js/config/robot.config.js");
const { FIELD, ELEMENTS } = VEX.req("js/config/field.config.js");

const HELD_MIN_Y = -0.08;     // 钩爪坐标系里中心高于这个（m，相对夹持中心）、水平离得近的才算「抓着的」
const HELD_MAX_R = 0.06;      // 抓着的元素中心离夹持中心的水平距离上限（m）

function createHeldShadow(THREE) {
  const L = ROBOT.lift;
  const D = elementDims(ELEMENTS);
  const R = Math.max(D.pinFlangeRc, D.cupR);           // 底面轮廓半径（Pin 法兰 / Cup 口沿差不多都是 40mm）
  const goals = (FIELD.goals || []).map((g) => {
    const s = goalShape(FIELD, g);
    return { x: g.pos[0] / 1000, z: -g.pos[1] / 1000, top: s.H, r: s.Af1 / 2 };
  });

  const group = new THREE.Group();
  group.name = 'held-shadow';
  group.visible = false;
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), makeBlobMaterial(THREE, 0.75));
  blob.scale.set(R * 2.3, 1, R * 2.3);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x0b0c0f, transparent: true, opacity: 0.85, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(R - 0.0035, R, 48).rotateX(-Math.PI / 2), ringMat);
  for (const m of [blob, ring]) { m.renderOrder = 3; group.add(m); }

  const nodes = { ay: 0, az: 0, by: 0, bz: 0, cy: 0, cz: 0, clawY: 0, clawZ: 0, front: 0, top: 0 };
  const grip = new THREE.Vector3(), p = new THREE.Vector3(), l = new THREE.Vector3();
  const q = new THREE.Quaternion(), inv = new THREE.Quaternion();
  const heldX = new Float64Array(4), heldZ = new Float64Array(4);
  const half = (kind) => (kind === 'pin' ? D.pinHalf : D.cupHalf);

  /**
   * 每帧（抓着东西时）调用。robot：车的外观 group（位姿已更新）；liftH：快照里的钩爪高度；held：抓着几件；
   * ids：场上元素 id；kindOf(id) → 'pin' | 'cup'。返回这一帧外观有没有变。
   */
  function update(robot, liftH, held, physics, ids, kindOf) {
    if (!(held > 0)) { if (group.visible) { group.visible = false; return true; } return false; }
    liftNodes(L, liftThetaFromHeight(L, liftH), nodes);
    grip.set(0, nodes.clawY / 1000, nodes.clawZ / 1000).applyQuaternion(robot.quaternion).add(robot.position);
    inv.copy(robot.quaternion).invert();
    // 1) 找抓着的那几件：底面最低处、水平中心
    let bottom = Infinity, nh = 0, cx = 0, cz = 0;
    for (let k = 0; k < ids.length; k++) {
      const id = ids[k];
      if (!physics.getPose(id, p, q)) continue;
      l.set(p.x - grip.x, p.y - grip.y, p.z - grip.z).applyQuaternion(inv);
      if (l.y < HELD_MIN_Y || l.y > 0.35 || Math.hypot(l.x, l.z) > HELD_MAX_R) continue;
      const ay = Math.abs(1 - 2 * (q.x * q.x + q.z * q.z));
      const b = p.y - ay * half(kindOf(id)) - (1 - ay) * R;
      if (b < bottom) { bottom = b; cx = p.x; cz = p.z; }
      if (nh < 4) { heldX[nh] = p.x; heldZ[nh] = p.z; nh++; }
    }
    if (!nh) { if (group.visible) { group.visible = false; return true; } return false; }
    // 2) 正下方第一个接得住的面：其他元素的顶、空 Goal 口、地面
    let top = 0;
    for (let k = 0; k < ids.length; k++) {
      const id = ids[k];
      if (!physics.getPose(id, p, q)) continue;
      let isHeld = false;
      for (let j = 0; j < nh; j++) if (Math.abs(p.x - heldX[j]) < 1e-6 && Math.abs(p.z - heldZ[j]) < 1e-6) { isHeld = true; break; }
      if (isHeld) continue;
      const dx = p.x - cx, dz = p.z - cz;
      if (dx * dx + dz * dz > (2 * R) * (2 * R)) continue;     // 底面轮廓和它不重叠
      const ay = Math.abs(1 - 2 * (q.x * q.x + q.z * q.z));
      const t = p.y + ay * half(kindOf(id)) + (1 - ay) * R;
      if (t <= bottom + 0.01 && t > top) top = t;
    }
    for (const g of goals) {
      const dx = g.x - cx, dz = g.z - cz;
      if (dx * dx + dz * dz < (g.r + R) * (g.r + R) && g.top <= bottom + 0.01 && g.top > top) top = g.top;
    }
    const y = top + 0.003;
    const moved = !group.visible || Math.abs(group.position.x - cx) > 1e-4 || Math.abs(group.position.z - cz) > 1e-4 || Math.abs(group.position.y - y) > 1e-4;
    group.position.set(cx, y, cz);
    group.visible = true;
    return moved;
  }

  function hide() { if (group.visible) { group.visible = false; return true; } return false; }
  function dispose() { for (const m of [blob, ring]) { m.geometry.dispose(); m.material.dispose(); } }
  return { group, update, hide, dispose };
}

return { createHeldShadow, HELD_MIN_Y };
});
