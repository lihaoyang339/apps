// DR4B 机器人（底盘 + 升降 + 钩爪）——SPEC 第 6、7 节
// ---------------------------------------------------------------
// 本模块顶层不导入 three / rapier：
//   - Worker 里用 RobotPhysics（RAPIER 由调用方注入）：底盘单刚体 + 每轮施力 + 马达模型；
//     DR4B 升降与钩爪是纯运动学（6.3、6.4），它们的碰撞体是车体刚体上的子碰撞体。
//   - 主线程用 createRobotView(THREE, ...) 建外观，连杆按正向运动学摆放。
// 多车接口：一辆车 = 一个 RobotPhysics 实例；计分 / Midfield / 碰撞都按机器人列表处理。
// 本体坐标：原点在底盘中心、地面高度；+X 右、+Y 上、-Z 车头。

// 依赖：js/field.js、js/gameElements.js、js/meshMerge.js、js/vexParts.js
VEX.define("js/robot.js", ["js/field.js", "js/gameElements.js", "js/meshMerge.js", "js/vexParts.js"], function () {
'use strict';
const { interactionGroups, headingFromQuat, headingToYaw } = VEX.req("js/field.js");
const { poseMul, poseInv, quatFromTo } = VEX.req("js/gameElements.js");
const { mergeByMaterial, mergeGeometries } = VEX.req("js/meshMerge.js");
const VP = VEX.req("js/vexParts.js");

const DEG = Math.PI / 180;
const RPM = 2 * Math.PI / 60;

// 车的运动上限（见 clampMotion）：正常开约 1.15 m/s、原地转约 8 rad/s，这里留足余量，
// 只用来削掉「碰撞体嵌进几何后穿透修正弹飞」这类异常速度。
const MAX_SPEED = 4.0;      // m/s
const MAX_SPIN = 16;        // rad/s

// 升降质心偏移的等效力矩里，质心加速度的截断值（m/s²，见 _comOffsetTorque）
const COM_ACC_CLAMP = 40;

// ================= 共享：DR4B 正向运动学 =================

/** 爪子高度 h(mm) → 连杆角 θ(rad)。h = h0 + (L1+L2)·sinθ + g − clawDrop（两级反向，高度叠加） */
function liftThetaFromHeight(lift, hMm) {
  if (lift.type === 'cascade') return (hMm - lift.clawMin) / cascadeK(lift);
  const span = lift.bar1Length + lift.bar2Length;
  const s = (hMm + lift.clawDrop - lift.pivotHeight - lift.gearOffset) / span;
  return Math.asin(Math.max(-1, Math.min(1, s)));
}

/** θ(rad) → 爪子高度 h(mm) */
function liftHeightFromTheta(lift, theta) {
  if (lift.type === 'cascade') return lift.clawMin + theta * cascadeK(lift);
  return lift.pivotHeight + (lift.bar1Length + lift.bar2Length) * Math.sin(theta) + lift.gearOffset - lift.clawDrop;
}

/**
 * Cascade 的「θ」= 绕线轮转过的角度（rad），θ = 0 时钩爪在最低。钩爪伸出量 e = θ × 绕线轮半径 × N（每段一根提升绳，
 * 绕线轮收 1 圈 → 第 1 段升一个周长，第 N 段升 N 个周长）。升降马达角度 = θ × 减速比（autonRunner / autonLang 的编码器换算照旧）。
 * 返回 dh/dθ（mm/rad）。
 */
function cascadeK(lift) { return (lift.spoolDiameter / 2) * lift.segments; }

/** Cascade 第 k 段（1…N，N = 滑架）在伸出量 e（mm）时的顶端高度（mm）；k = 0 是底座段 */
function cascadeSegTop(lift, k, e) { return lift.baseTop + (k === 0 ? 0 : e * k / lift.segments); }

/** 升降角度范围 [θmin, θmax] */
function liftThetaRange(lift) {
  return [liftThetaFromHeight(lift, lift.clawMin), liftThetaFromHeight(lift, lift.clawMax)];
}

/**
 * DR4B 各节点在本体坐标中的位置（mm），写入 out（预分配对象）。本体坐标：+X 右、+Y 上、−Z 车头。
 *   a：一级抬升杆末端（齿轮 A，在固定杆的后上方）
 *   b：二级抬升杆枢轴（齿轮 B，在 A 正上方 gearOffset 处，两个齿轮在这段里啮合反向）
 *   c：二级连杆末端（托架位置）
 *   claw：爪子夹持中心；front：最前点 z（指尖）；top：最高点 y
 * 两级转动方向相反，所以爪子全程保持水平（两个平行四边形级联）。
 */
function liftNodes(lift, theta, out, clawFront = 50) {
  if (lift.type === 'cascade') {
    // Cascade：钩爪沿桅杆直线上下，前后不动；「连接处」= 转臂的固定立柱（不随升降动）
    const e = theta * cascadeK(lift);
    const A = lift.toggleArm;
    out.ay = out.by = A && A.mountY != null ? A.mountY : 290;
    out.az = out.bz = A && A.mountZ != null ? A.mountZ : 138;
    out.clawY = lift.clawMin + e;
    out.cy = out.clawY + lift.clawDrop;
    out.cz = lift.mastZ;
    out.clawZ = lift.mastZ - (lift.clawReach || 0);
    out.front = out.clawZ - clawFront;
    out.top = lift.baseTop + e;                 // 第 N 段（滑架）顶端
    return out;
  }
  const L1 = lift.bar1Length, L2 = lift.bar2Length;
  const s = Math.sin(theta), c = Math.cos(theta);
  out.az = lift.towerZ + L1 * c;              // 一级：从固定杆向后（+Z）上方伸出
  out.ay = lift.pivotHeight + L1 * s;
  out.bz = out.az;                            // 中间齿轮段：垂直距离 gearOffset
  out.by = out.ay + lift.gearOffset;
  out.cz = out.bz - L2 * c;                   // 二级：从齿轮段向前（−Z）上方伸出
  out.cy = out.by + L2 * s;
  out.clawY = out.cy - lift.clawDrop;
  out.clawZ = out.cz - (lift.clawReach || 0);
  out.front = out.clawZ - clawFront;
  out.top = out.cy + lift.carriageHeight;
  return out;
}

// ================= 共享：车体部件表（外观与碰撞体同一份数据） =================

// 同一级的两根连杆分别贴在哪两个横向平面上（离固定杆中心 ±）：一级在外侧、二级在内侧；
// 连接处的竖板也贴在这两个平面上（外观与碰撞体共用这份偏移）
const BAR_PLANE_OFF = 0.012;
// DR4B 手腕（腕部马达 = 碰撞体 bracket）中心在手掌平面后面多少（m）：手掌半厚 12mm + 手腕半深 15mm，整个在手掌后面
// DR4B 手掌（clawBase）往后让 20mm（2026-12-07）：原来手掌前表面离夹着的 Pin 锥台只有 1–3mm，松爪时 Pin 一晃就被手掌顶歪、掉不进 Goal
const PALM_BACK = 0.02;
const WRIST_BEHIND_PALM = 0.027 + PALM_BACK;
// 两级升降左右晃动在各部件上的份额（见 RobotPhysics._stepSway）
const SWAY_SHARE = { lower: 0.25, jointV: 0.5, jointBeam: 0.5, gearA: 0.5, gearB: 0.5, upper: 0.75, car: 1, carMotor: 1, brace: 1, carPlate: 1, arm: 1, bracket: 1, clawBase: 1, finger: 1, roller: 1 };
// 前端关节马达（固定杆枢轴 / 二级末端外侧那几个圆盘）的半径与厚度（m），外观与包络共用
const JOINT_MOTOR_R = 0.024, JOINT_MOTOR_T = 0.03, TOWER_HALF = 0.0125;
// 中间齿轮段：轮毂 / 关节马达相对齿轮盘的横向偏移、齿轮盘与马达的厚度（m）
const GEAR_HUB_OFF = 0.016, GEAR_MOTOR_OFF = 0.012, GEAR_DISC_T = 0.02, GEAR_MOTOR_T = 0.03;

/**
 * 车体静态部件表（本体坐标，m）。**外观（createRobotView）与碰撞体（_buildChassisColliders）都读这一份**，
 * 保证「碰撞箱和建模一致」（队伍要求）：每项在两边各生成一个同尺寸的盒子，改尺寸只改这里。
 *   at：部件中心（= THREE.Mesh.position = collider 的 translation，本体坐标）
 *   half：半尺寸（= BoxGeometry 边长的一半 = ColliderDesc.cuboid 的半长）
 *   mat：外观材质（'alu' | 'steel' | 'black'）
 * 不在表里的：轮子（外观是圆柱 + 滚子，碰撞体是零摩擦圆柱，见 _buildWheels / createRobotView）、
 * 升降臂与钩爪（会动，见 _buildLiftColliders 与 _liftPartPoses）。
 */
function chassisParts(rc) {
  const mm = 0.001;
  const ch = rc.chassis, L = rc.lift;
  const halfLen = rc.startSize / 2 * mm;              // 前后半长
  const ro = ch.railOuter * mm, rw = ch.railWidth * mm;
  const y0 = ch.railBottom * mm, y1 = ch.railTop * mm;
  const railH = y1 - y0, railMidY = (y0 + y1) / 2;
  const beamW = ro - rw;                              // 横梁左右半长（两侧梁内沿之间）
  const tH = (L.pivotHeight + 30) * mm;               // 塔架顶高
  const parts = [];
  const add = (name, half, at, mat, rotY) => parts.push(rotY ? { name, half, at, mat, rotY } : { name, half, at, mat });

  // 左右侧梁：外侧板 + 内侧板 + 顶板（真车是 C 型槽，中间空着、里面是轮子）
  for (const s of [-1, 1]) {
    add('railOuter', [0.003, railH / 2, halfLen], [s * (ro - 0.003), railMidY, 0], 'alu');
    add('railInner', [0.003, railH / 2, halfLen], [s * (ro - rw + 0.003), railMidY, 0], 'alu');
    add('railTop', [rw / 2, 0.002, halfLen], [s * (ro - rw / 2), y1, 0], 'alu');
    if (L.type === 'cascade') continue;          // Cascade 没有 DR4B 的固定杆（桅杆底座段见下面）
    // 固定杆：25×25 的竖柱 + 它外侧那个枢轴马达（见 createRobotView 的关节马达），碰撞体取两者的包络
    const tx0 = L.towerX * mm, mcx = tx0 + BAR_PLANE_OFF;
    const x0 = Math.min(tx0 - TOWER_HALF, mcx - JOINT_MOTOR_T / 2), x1 = Math.max(tx0 + TOWER_HALF, mcx + JOINT_MOTOR_T / 2);
    add('tower', [(x1 - x0) / 2, (tH - y1) / 2, JOINT_MOTOR_R], [s * (x0 + x1) / 2, y1 + (tH - y1) / 2, L.towerZ * mm], 'alu');
    // 前 Toggle 拨杆（lift.frontToggle）：从固定杆前面水平伸到车头前沿外 reach。和车身是一个刚体，车往前撞墙时一起顶 Toggle
    const FT = L.frontToggle;
    if (FT) {
      const zBack = L.towerZ * mm - JOINT_MOTOR_R - 0.003, zTip = -halfLen - FT.reach * mm;   // 根部让开升降上下走的关节马达 3mm
      add('frontToggle', [FT.width * mm / 2, FT.thick * mm / 2, (zBack - zTip) / 2], [s * tx0, FT.height * mm, (zBack + zTip) / 2], 'alu');
    }
  }
  add('backBeam', [beamW, 0.0125, ch.backDepth * mm / 2], [0, y0 + 0.02, halfLen - ch.backDepth * mm / 2], 'alu');
  add('midBeam', [beamW, 0.02, ch.midBeam * mm / 2], [0, y0 + 0.02, 0], 'alu');
  add('rearBar', [beamW, 0.01, 0.015], [0, y1 - 0.01, halfLen - 0.015], 'alu');
  // 前横梁（队伍要求，稳定底盘）：1" 方管，架在两侧梁顶上、两根固定杆根部之间，把左右底盘连起来。
  // 不放在车头最前沿 —— 那里会挡住 Short / Tall Goal（放的时候 Goal 要伸进两侧梁之间约 7cm）；离地 95–120mm，Alliance Goal（82.5mm）也从下面过
  // 横梁压在侧梁顶板（y1 ± 2mm）上面，不和顶板重叠 —— 重叠的话对面车的侧梁钻进两侧梁之间时会卡在横梁底下。
  const beamZ = (ch.frontBeamZ != null ? ch.frontBeamZ : L.towerZ) * mm;
  if (L.type !== 'cascade' && ch.frontBeam !== false) add('frontBeam', [beamW, 0.0127, 0.0127], [0, y1 + 0.002 + 0.0127, beamZ], 'alu');
  // 车底 V 形对位板（chassis.goalGuide，队伍 2026-12-06）：两片斜板（rotY 绕竖轴转），内表面过同一个顶点 V 往车头张开；
  // 顶点在横梁下面，用两根支柱吊在横梁上。Goal 只碰得到斜板内表面（顶点那一段被 Goal 自己的宽度挡在外面）。
  const GG = ch.goalGuide;
  if (GG) {
    const al = GG.halfAngleDeg * Math.PI / 180, sa = Math.sin(al), ca = Math.cos(al);
    const seatZ = GG.seatZ != null ? GG.seatZ : (L.type === 'cascade' ? L.mastZ : L.towerZ) - (L.clawReach || 0);   // 默认 = 爪子夹持中心
    const apexZ = (seatZ + GG.seatAcrossFlats / 2 / sa) * mm;       // 八边形贴上两片板时，中心离顶点 = 半对边 / sin
    const len = GG.mouth * mm / sa, th = GG.thick * mm;
    const gy0 = GG.bottom * mm, gy1 = GG.top * mm;
    for (const s of [-1, 1]) {
      // 内表面从顶点 (0, apexZ) 沿 (s·sin, −cos) 走 len；板中心再往外让半个板厚
      const cx = s * (len / 2 * sa + th / 2 * ca), cz = apexZ - len / 2 * ca + th / 2 * sa;
      add('goalGuide', [len / 2, (gy1 - gy0) / 2, th / 2], [cx, (gy0 + gy1) / 2, cz], 'poly', s * (Math.PI / 2 - al));
    }
    if (ch.frontBeam !== false) {
      const by = y1 + 0.002, sx = 0.012;                               // 支柱：从板上沿到横梁下表面，立在斜板上
      for (const s of [-1, 1]) add('guideStandoff', [0.004, (by - gy1) / 2, 0.004], [s * sx, (gy1 + by) / 2, apexZ - sx * ca / sa], 'steel');
    }
    // 开口两端各一块小角码，把斜板外端固定到侧梁内侧（Cascade 没有前横梁吊着，全靠它；DR4B 也加上，更结实）
    //   角码在开口端往里一点（不出车头），从斜板外表面横到侧梁内侧
    const ri = (ch.railOuter - ch.railWidth) * mm, bz = Math.max(apexZ - len * ca + 0.008, -halfLen + 0.006);
    const mx = (apexZ - bz) * sa / ca + th / ca;
    if (ri > mx) for (const s of [-1, 1]) add('guideBracket', [(ri - mx) / 2, (gy1 - gy0) / 2 - 0.004, 0.006], [s * (mx + ri) / 2, (gy0 + gy1) / 2, bz], 'steel');
  }
  if (L.type === 'cascade') {
    // Cascade 桅杆的固定底座段（SPEC 6.3b）：左右两根竖直 C 型槽立在侧梁之间，底下、顶上各一根横梁（都在竖槽后面，
    // 活动段在前面上下滑，碰不到它们）；底下那根同时把左右底盘连起来
    const bw = L.uprightW * mm / 2, bd = L.uprightD * mm / 2, bx = L.uprightX[0] * mm, mz = L.mastZ * mm;
    const by0 = L.baseBottom * mm, by1 = L.baseTop * mm;
    for (const s of [-1, 1]) add('mastBase', [bw, (by1 - by0) / 2, bd], [s * bx, (by0 + by1) / 2, mz], 'alu');
    add('mastFoot', [beamW, 0.0127, 0.0127], [0, y1 + 0.0127, mz + bd + 0.0127], 'alu');
    add('mastCap', [bx + bw, 0.0127, 0.0127], [0, by1 - 0.0127, mz + bd + 0.0127], 'alu');
    // 转臂的固定立柱（车尾两侧，立在侧梁顶上，转臂马达装在它外侧）：位置取 DR4B 爪子最低时连接处的位置
    const A = L.toggleArm;
    if (A) {
      const py1 = (A.mountY + A.pivotY + 25) * mm, px = (ch.railOuter - 9) * mm;
      const pz = (A.mountZ + A.pivotZ) * mm - armMotorOff(A) * Math.sin(A.axisYawDeg * Math.PI / 180);   // 对着转臂马达
      for (const s of [-1, 1]) add('armPost', [0.00635, (py1 - y1) / 2, 0.0127], [s * px, (y1 + py1) / 2, pz], 'alu');
    }
  }
  // 主控 + 电池（车尾上方的黑盒子）。碰撞体取「黑盒子 + 顶面那条队色饰条」的包络
  add('brain', [0.055, 0.017, 0.035], [0, y1 + 0.022, halfLen - 0.05], 'black');
  // 底盘中间不封板（队伍要求）：两侧梁之间镂空，得分地台（Goal 底座）能开进来。
  // 曾经加过一块腹部板（robot.config.js → chassis.belly*）防止 Goal 钻进来把车顶起来，现已删除。
  return parts;
}

/**
 * 中间齿轮段一个关节（齿轮盘 + 轮毂 + 关节马达 —— 三个同轴圆盘）的碰撞包络：圆柱，轴沿 X。
 * 圆盘半径最大的是齿轮盘（= lift.gearRadius），所以包络半径取它；轴向从齿轮盘内侧面盖到轮毂 / 马达外侧面。
 */
function gearStack(rc) {
  const tx = rc.lift.towerX / 1000;
  const hubT = rc.drive.wheelWidth / 1000 * 1.05;              // 轮毂厚度 = 轮毂几何（hubGeo）的厚度
  const x0 = tx - GEAR_DISC_T / 2;                             // 齿轮盘内侧面
  const x1 = Math.max(tx + GEAR_HUB_OFF + hubT / 2, tx + GEAR_MOTOR_OFF + GEAR_MOTOR_T / 2);
  return { r: rc.lift.gearRadius / 1000, hh: (x1 - x0) / 2, cx: (x0 + x1) / 2 };
}

/**
 * 一级 / 二级连接处的竖板（每侧两块，外观与碰撞体共用这一份尺寸）：厚 12、前后 60（mm）。
 * 上沿在齿轮段中点（ay + g/2）上方 75mm；下沿一直盖到最下面那根一级连杆的末端（ay − 杆距）再往下 16mm ——
 * 连杆比枢轴多伸出 10mm，升到最低时斜着的杆角离枢轴约 15mm，整个杆头都包在板里。
 * 队伍要求往下延长：原来上下各 75mm，下沿够不到那根杆（默认尺寸下往下加长了 41mm）。
 * 返回半尺寸 half 和板中心相对齿轮段中点的高度 dy（m）。
 */
/**
 * 一级 / 二级连接处的横梁（队伍要求：原来中间一根粗梁，改成上下两根细梁；外观与碰撞体共用）：
 * 1/2" 见方的细铝管，左右贯通两侧的外竖板，分别贴着竖板的上沿和下沿。
 * 返回 [上, 下] 两根：{ half, y }（y = 中心相对齿轮段中点的高度，m）。
 */
function jointBeams(lift) {
  const jp = jointPlate(lift), w = 0.0127;
  const half = [0.143, w / 2, w / 2];
  return [
    { half, y: jp.dy + jp.half[1] - w / 2 },
    { half, y: jp.dy - jp.half[1] + w / 2 },
  ];
}

function jointPlate(lift) {
  const top = 0.075;
  const bottom = Math.max(0.075, (lift.barSpacing + lift.gearOffset / 2) / 1000 + 0.016);
  return { half: [0.006, (top + bottom) / 2, 0.03], dy: (top - bottom) / 2 };
}

/**
 * Cascade 滑架（第 N 段下端）上挂钩爪的零件（相对钩爪夹持中心 / 桅杆的位置，m）：外观与碰撞体共用。
 *   plate：滑架横板（贴在第 N 段两根竖槽前面）；arm：从横板往前伸到手腕的方管；wristDy：手腕相对夹持中心的高度
 */
function cascadeCarriage(rc) {
  const L = rc.lift, C = rc.claw, mm = 0.001;
  const xN = L.uprightX[L.segments] * mm, hw = L.uprightW * mm / 2, hd = L.uprightD * mm / 2;
  const fl = C.fingerLength * mm;
  const palmBack = -(L.clawReach || 0) * mm + fl / 2 + 0.012;      // 手掌后表面相对桅杆中心的 z
  const plateZ = -hd - 0.004;                                        // 横板中心（竖槽前面）
  const wristDy = L.clawDrop * mm / 2 + 0.005;                      // 同 DR4B：(cy + clawY)/2 + 0.005 − clawY
  const armFront = palmBack + 0.03, armBack = plateZ - 0.004;        // 臂从横板前面伸到手腕后面
  return {
    plate: { half: [xN + hw, 0.025, 0.004], dy: L.clawDrop * mm - 0.01, dz: plateZ },
    arm: { half: [0.0127, 0.0127, (armBack - armFront) / 2], dy: wristDy + 0.01, dz: (armFront + armBack) / 2 },
    wristDy,
  };
}

/**
 * 翻 Toggle 的铝件（队伍要求，lift.flipper；外观与碰撞体共用这一份）：左右各一根，贴在连接处外侧竖板的外面，
 * 从根部往车尾伸出（angleDeg = 0 水平；> 0 往上翘）。连接处整组只平移不转，所以杆的朝向恒定：绕 X 转 rx = −angle。
 * 返回（m）：半尺寸 half（左右厚、截面高、沿杆长）、中心的 |x|、中心相对连接处中心（ay + g/2, az）的 y / z、
 * rx，以及杆最靠车尾的点相对连接处中心的 z（rearZ，算水平投影用）。没配 flipper 时返回 null。
 */
function flipperBar(rc) {
  const F = rc.lift.flipper;
  if (!F) return null;
  const mm = 0.001, a = F.angleDeg * Math.PI / 180;
  const half = [F.width * mm / 2, F.height * mm / 2, F.length * mm / 2];
  const z = F.rootZ * mm + Math.cos(a) * half[2];
  return {
    half, rx: -a, z,
    x: rc.lift.towerX * mm + BAR_PLANE_OFF + jointPlate(rc.lift).half[0] + half[0],
    y: F.rootY * mm + Math.sin(a) * half[2],
    rearZ: z + Math.abs(Math.cos(a)) * half[2] + Math.abs(Math.sin(a)) * half[1],
  };
}

/**
 * 二级末端托架的交叉斜撑（队伍要求：去掉原来托架上的横梁，改成一个叉叉；外观与碰撞体共用这一份）。
 * 两根扁铝条（宽 1/2"、厚 5mm）在左右两个二级末端连接件之间交叉：一根从左上（上面那根二级连杆的枢轴）
 * 到右下（下面那根的枢轴），另一根反过来；一前一后错开一个板厚，交叉点用螺丝固定。
 * 爪子的前伸臂从交叉点往前伸到手腕。返回（m，相对托架原点 = 上面那根二级连杆的末端 (cy, cz)）：
 *   half：斜撑半尺寸（沿杆 / 截面宽 / 厚）；y：交叉点高度；ang：斜撑与水平面的夹角；z：[前一根, 后一根] 的 z；
 *   arm：{ half, z }：前伸臂（从斜撑前表面到手掌后沿）的半尺寸和中心 z。
 */
function carriageBrace(rc) {
  const L = rc.lift, mm = 0.001;
  const tx = L.towerX * mm, sp = L.barSpacing * mm;
  const t = 0.005, w = 0.0127;
  const palmDz = -(L.clawReach || 0) * mm + rc.claw.fingerLength * mm / 2;   // 手掌平面相对托架的 z
  const armFront = -t, armBack = palmDz + PALM_BACK + 0.006;                              // 斜撑前表面 → 手掌后沿（手腕马达背面）
  return {
    half: [Math.hypot(2 * tx, sp) / 2, w / 2, t / 2], y: -sp / 2, ang: Math.atan2(sp, 2 * tx), z: [-t / 2, t / 2],
    arm: { half: [0.016, 0.011, Math.max(0.005, (armFront - armBack) / 2)], z: (armFront + armBack) / 2 },
  };
}

/** 一个分量按加 / 减速度上限往目标走（上限 ≤ 0 = 不限） */
function rampAxis(v, goal, up, down, dt) {
  const speeding = Math.abs(goal) > Math.abs(v) && (v === 0 || Math.sign(goal) === Math.sign(v));
  const step = (speeding ? up : down) * dt;
  if (!(step > 0)) return goal;
  return goal > v ? Math.min(goal, v + step) : Math.max(goal, v - step);
}

/**
 * 左右轮组目标线速度的斜坡（t = [左, 右]，m/s，原地改写）。拆成前进分量 (L+R)/2 和转向分量 (L−R)/2 分别斜坡：
 *   前进按 drive.accelLimit / decelLimit（满升时重心高，前后急停会翻车）；
 *   转向按 drive.turnAccelLimit / turnDecelLimit（原地转急停不会让车前后翻，轮子能停多快就停多快 —— 松开转向车立刻停转）。
 * 没配 turn* 时转向和前进用同一组上限。js/prediction.js 里有一份一样的（客机预测）。
 */
function rampDrive(t, goalL, goalR, d, dt) {
  const tu = d.turnAccelLimit != null ? d.turnAccelLimit : d.accelLimit;
  const td = d.turnDecelLimit != null ? d.turnDecelLimit : d.decelLimit;
  const f = rampAxis((t[0] + t[1]) / 2, (goalL + goalR) / 2, d.accelLimit, d.decelLimit, dt);
  const r = rampAxis((t[0] - t[1]) / 2, (goalL - goalR) / 2, tu, td, dt);
  t[0] = f + r; t[1] = f - r;
}

/**
 * 底盘一侧马达的控制方式（队伍代码怎么指挥马达，见 js/driverCode.js → sideMode）：
 *   VEL   速度模式（VEXcode setVelocity + spin、PROS move_velocity）：马达自带的速度环把转速拉到目标
 *   VOLT  电压模式（VEXcode spin(fwd, x, volt)、PROS move / move_voltage）：直接给电压
 *   COAST / BRAKE / HOLD  停住（目标为 0 时按刹车方式：滑行 / 短路刹车 / 锁位置）
 * 一侧所有马达的模式编进一个数：modeL + 8 × modeR（输入缓冲里 DRIVE_MODE 那一格）。
 */
const DRIVE_MODE = { VEL: 0, VOLT: 1, COAST: 2, BRAKE: 3, HOLD: 4 };
const DM = DRIVE_MODE;

/**
 * V5 11W 智能马达的参数（每一步按当前齿轮盒、电流分配算一次）。依据见 docs/MOTOR_MODEL.md：
 *   wr  额定转速（rad/s，马达输出轴）：固件把速度封顶在这里（速度模式、电压模式都是）
 *   w0  不受限的空载转速 = wr × freeSpeedRatio（≈1.22）：马达本身能转得比额定快，所以带载也能保持额定转速
 *   S   电流上限（2.5A）对应的扭矩 = 标称堵转扭矩；τ0 = 2S 是不限流时的堵转扭矩
 * 由此：0–0.6 额定转速扭矩恒为 S（限流），之后沿 2S(u − ω/w0) 线性下降，额定转速处还剩 0.36S（KB：能带 35% 堵转扭矩保持额定转速）。
 */
function v5MotorParams(d, stallScale, out) {
  const P = out || {};
  P.wr = d.motorFreeRpm * Math.PI / 30;
  P.w0 = P.wr * (d.freeSpeedRatio || 1);
  P.S = d.motorStallTorque * (stallScale || 1);
  P.kp = d.velocityKp; P.ki = d.velocityKi || 0;
  P.kh = d.holdStiffness || 0;                      // HOLD：每弧度位置误差给多少 S
  P.c0 = d.coastDrag ? d.coastDrag[0] : 0;          // COAST：齿轮箱阻力（S 的倍数）= c0 + c1 × |ω| / wr
  P.c1 = d.coastDrag ? d.coastDrag[1] : 0;
  return P;
}

/**
 * V5 马达一个物理步：返回马达输出轴扭矩（N·m，与转速同号 = 驱动，异号 = 制动）。
 * st：这一侧马达的状态 { i（速度环积分，归一化）, pos（转角 rad）, hold（HOLD 锁住的转角，null = 没锁） }
 * cmd：VEL 时是目标速度 / 额定（−1..1），VOLT 时是电压 / 满电压（−1..1）；停住的三种模式忽略 cmd。
 */
function v5MotorTorque(st, mode, cmd, w, P, dt) {
  const { wr, w0, S } = P;
  st.pos += w * dt;
  if (mode !== DM.HOLD) st.hold = null;
  if (mode !== DM.VEL) st.i = 0;
  let u;                                            // 等效电压（−1..1）
  if (mode === DM.COAST) {
    // 绕组断开：马达不出力，只剩齿轮箱（马达内 18:1 / 6:1 齿轮）被轮子倒拖的阻力。低速段线性过渡，免得在 0 附近来回抖
    const a = Math.abs(w);
    const drag = S * (P.c0 * Math.min(1, a / (0.05 * wr)) + P.c1 * a / wr);
    return w > 0 ? -drag : w < 0 ? drag : 0;
  }
  if (mode === DM.HOLD && st.hold == null && Math.abs(w) < 0.1 * wr) st.hold = st.pos;
  if (mode === DM.HOLD && st.hold != null) {
    // 锁位置：先刹到接近停（下面按速度环目标 0 处理），转速低于额定 10% 时记下转角，之后 PD 拉回去（被推开会往回顶，直到电流上限）【推测】
    const kd = 2 * S * (1 + P.kp) / w0;             // 阻尼和速度环同一个量级
    let tau = -P.kh * S * (st.pos - st.hold) - kd * w;
    if (tau > S) tau = S; else if (tau < -S) tau = -S;
    return tau;
  }
  if (mode === DM.HOLD) u = -P.kp * w / w0;       // HOLD 还没锁住：速度环拉到 0
  else if (mode === DM.BRAKE) u = 0;                     // 短路刹车：绕组两端接在一起，反电动势自己产生制动电流
  else if (mode === DM.VOLT) {
    u = cmd > 1 ? 1 : cmd < -1 ? -1 : cmd;
    // 固件把转速封顶在额定值：电压给满也只到额定转速（KB：Motor will not exceed its rated speed）
    const cap = (wr + P.kp * (wr - Math.abs(w))) / w0;
    if (cap < 1 && Math.abs(u) > cap) u = Math.sign(u) * Math.max(0, cap);
  } else {
    // 速度环（马达内部 10ms 一次）：前馈 + PI。目标先封顶在额定转速
    const tgt = (cmd > 1 ? 1 : cmd < -1 ? -1 : cmd) * wr;
    const e = (tgt - w) / w0;
    let iN = st.i + e * dt * P.ki;
    if (iN > 0.3) iN = 0.3; else if (iN < -0.3) iN = -0.3;
    u = tgt / w0 + P.kp * e + iN;
    // 抗积分饱和：电压或电流已经顶满时积分不再累加（不然急停后积分会把车往回拽一截）
    const t0 = 2 * S * (u - w / w0);
    if (u < 1 && u > -1 && t0 < S && t0 > -S) st.i = iN;
  }
  if (u > 1) u = 1; else if (u < -1) u = -1;
  let tau = 2 * S * (u - w / w0);                   // 直流电机：扭矩 ∝ 电流 ∝ (电压 − 反电动势)
  if (tau > S) tau = S; else if (tau < -S) tau = -S; // 电流上限 2.5A
  return tau;
}

// ================= Worker 侧：物理 =================

// 预分配临时量（物理步里不新建对象）
const _t = { x: 0, y: 0, z: 0 };
const _q = { x: 0, y: 0, z: 0, w: 1 };
const _v = { x: 0, y: 0, z: 0 };
const _w = { x: 0, y: 0, z: 0 };
const _c = { x: 0, y: 0, z: 0 };
const _n = { x: 0, y: 0, z: 0 };
const _I = { elements: new Float32Array(6) };
const _M = new Float64Array(9);
const _nodes = { ay: 0, az: 0, by: 0, bz: 0, cy: 0, cz: 0, clawY: 0, clawZ: 0, front: 0, top: 0 };
const _vec = { x: 0, y: 0, z: 0 };
const _rot = { x: 0, y: 0, z: 0, w: 1 };
const _vel = { x: 0, y: 0, z: 0 };
const _body7 = new Float64Array(7);
const _pred7 = new Float64Array(7);
const _claw7 = new Float64Array(7);
const _intakeG = {};
const _pulls = [];
const _clawLocal7 = new Float64Array(7);
const _held7 = new Float64Array(7);
const _part7 = new Float64Array(7);
const _partA7 = new Float64Array(7);
const _partB7 = new Float64Array(7);
const _inv7 = new Float64Array(7);
const _axEl = { x: 0, y: 0, z: 0, ax: 0, ay: 1, az: 0 };
const _corr7 = new Float64Array(7);
const _castPos = { x: 0, y: 0, z: 0 };
const _castRot = { x: 0, y: 0, z: 0, w: 1 };
const _castVel = { x: 0, y: 0, z: 0 };
const _ip = { x: 0, y: 0, z: 0 };
const _ic = { x: 0, y: 0, z: 0 };
const _fpx = new Float64Array(4);
const _fpz = new Float64Array(4);
const _shapeCt = { distance: 0, point1: { x: 0, y: 0, z: 0 }, point2: { x: 0, y: 0, z: 0 }, normal1: { x: 0, y: 0, z: 0 }, normal2: { x: 0, y: 0, z: 0 } };

function quatToMat(q, m) {
  const x = q.x, y = q.y, z = q.z, w = q.w;
  m[0] = 1 - 2 * (y * y + z * z); m[1] = 2 * (x * y - z * w); m[2] = 2 * (x * z + y * w);
  m[3] = 2 * (x * y + z * w); m[4] = 1 - 2 * (x * x + z * z); m[5] = 2 * (y * z - x * w);
  m[6] = 2 * (x * z - y * w); m[7] = 2 * (y * z + x * w); m[8] = 1 - 2 * (x * x + y * y);
}

/** 旋转矩阵（三列 = 本体 x / y / z 轴在父坐标系里的方向）→ 四元数 out[3..6] */
function matColsToQuat(cx, cy, cz, out, o = 3) {
  const m00 = cx[0], m10 = cx[1], m20 = cx[2], m01 = cy[0], m11 = cy[1], m21 = cy[2], m02 = cz[0], m12 = cz[1], m22 = cz[2];
  const tr = m00 + m11 + m22;
  let x, y, z, w;
  if (tr > 0) { const S = Math.sqrt(tr + 1) * 2; w = 0.25 * S; x = (m21 - m12) / S; y = (m02 - m20) / S; z = (m10 - m01) / S; }
  else if (m00 > m11 && m00 > m22) { const S = Math.sqrt(1 + m00 - m11 - m22) * 2; w = (m21 - m12) / S; x = 0.25 * S; y = (m01 + m10) / S; z = (m02 + m20) / S; }
  else if (m11 > m22) { const S = Math.sqrt(1 + m11 - m00 - m22) * 2; w = (m02 - m20) / S; x = (m01 + m10) / S; y = 0.25 * S; z = (m12 + m21) / S; }
  else { const S = Math.sqrt(1 + m22 - m00 - m11) * 2; w = (m10 - m01) / S; x = (m02 + m20) / S; y = (m12 + m21) / S; z = 0.25 * S; }
  out[o] = x; out[o + 1] = y; out[o + 2] = z; out[o + 3] = w;
  return out;
}

/**
 * 翻 Toggle 的转臂（lift.toggleArm，队伍照片 + main.cpp 的 tgl / tgr）在车体坐标里的几何（m）。外观和物理共用。
 *   s = −1 左（tgl）/ +1 右（tgr）；phiDeg = 马达转角（0 = 竖直；正转 = 上端往「车内偏车尾」那边转下去）；
 *   jointY / jointZ = 一级 / 二级连接处中心（齿轮段中点）的高度、前后位置（m）。
 * 转轴水平，指向「车外偏车尾 axisYawDeg」：a = (s·cosψ, 0, sinψ)；转动平面里的水平方向 w = (−s·sinψ, 0, cosψ)（车内偏车尾）。
 * 铝件方向 u = cosφ·上 + sinφ·w。返回 out：{ p:[x,y,z] 转轴中心, u, xa（铝件本体 x 轴，沿转轴）, q7: 铝件位姿（平移 + 四元数，
 *   本体 x = 沿转轴、y = 沿杆、z = 转动平面里垂直于杆）, ends: [[x,y,z],[x,y,z]] 两头胶轮中心 }
 */
/** 胶轮中心 / 马达中心沿转轴离铝件中心的距离（m）：胶轮在外（+x），马达在里（−x） */
const armRollerOff = (A) => (A.barWidth / 2 + A.rollerW / 2 - 3) / 1000;
const armMotorOff = (A) => (A.barWidth / 2 + (A.hubGap || 6) + (A.motorLen || 28) / 2) / 1000;
function armGeom(A, s, phiDeg, jointY, jointZ, out) {
  const mm = 0.001, psi = A.axisYawDeg * Math.PI / 180, ph = phiDeg * Math.PI / 180;
  const wx = -s * Math.sin(psi), wz = Math.cos(psi);
  const c = Math.cos(ph), sn = Math.sin(ph);
  const u = [sn * wx, c, sn * wz];
  // 本体 x = 转轴方向，两侧都指向「外侧 + 车尾」（左右镜像）：+x 一侧是铝件外面（胶轮），−x 一侧是马达
  const xa = [s * wz, 0, -s * wx];
  const za = [xa[1] * u[2] - xa[2] * u[1], xa[2] * u[0] - xa[0] * u[2], xa[0] * u[1] - xa[1] * u[0]];
  const p = [s * A.pivotX * mm, jointY + A.pivotY * mm, jointZ + A.pivotZ * mm];
  const hl = A.length * mm / 2;
  out = out || { q7: new Float64Array(7), ends: [[0, 0, 0], [0, 0, 0]] };
  out.p = p; out.u = u; out.xa = xa;
  out.q7[0] = p[0]; out.q7[1] = p[1]; out.q7[2] = p[2];
  matColsToQuat(xa, u, za, out.q7, 3);
  for (let k = 0; k < 2; k++) { const sg = k === 0 ? 1 : -1; for (let j = 0; j < 3; j++) out.ends[k][j] = p[j] + sg * hl * u[j]; }
  return out;
}

class RobotPhysics {
  /**
   * @param R RAPIER 模块（注入）
   * @param world Rapier World
   * @param cfg { robot, physics, field, elements }
   * @param id 机器人编号（多车接口）
   */
  constructor(R, world, cfg, id) {
    this.R = R;
    this.world = world;
    this.cfg = cfg;
    this.id = id;
    this.alliance = 'red';
    const rc = cfg.robot;
    const G = cfg.physics.groups;
    this.groups = G;

    this.body = world.createRigidBody(R.RigidBodyDesc.dynamic().setCcdEnabled(true).setCanSleep(true));

    // 可复用的 Rapier 原始向量（避免每步 intoRaw 分配）
    this._raw = null;
    this._rawCom = null;
    this._rawInertia = null;
    this._rawFrame = null;
    try {
      this._raw = R.VectorOps.intoRaw({ x: 0, y: 0, z: 0 });
      this._rawCom = R.VectorOps.intoRaw({ x: 0, y: 0, z: 0 });
      this._rawInertia = R.VectorOps.intoRaw({ x: 0, y: 0, z: 0 });
      this._rawFrame = R.RotationOps.intoRaw({ x: 0, y: 0, z: 0, w: 1 });
    } catch (e) { /* 退回公开 API */ }

    // ---- 碰撞体 ----
    // 车身、轮子：CHASSIS 组；不和自己抓着的元素（HELD）检测
    this.chassisGroups = interactionGroups(G.CHASSIS, 0xffff & ~G.HELD);
    this._buildChassisColliders();
    this._buildWheels();
    this._buildLiftColliders();
    this._buildArms();
    // 形状投射的查询分组：用 CHASSIS 身份（场地静态物体、锁定元素的过滤位都接受它），只看静态物体和锁定元素
    this._castGroups = interactionGroups(G.CHASSIS, G.STATIC | G.LOCKED);
    this._castGroupsHeld = this._castGroups;
    this.elements = null;                        // ElementSystem（由 Worker 注入，钩爪抓放用）
    this.held = null;                            // { body, rel: Float64Array(7) }：挂在钩爪上的元素刚体及其相对钩爪的位姿
    this.lastGrab = { t: 0, ok: false, pin: -1 };

    // ---- 状态 ----
    this.cmdL = 0; this.cmdR = 0;                // 左右轮组速度指令 -1..1
    this.cmdMode = [DM.VEL, DM.VEL];             // 左右轮组马达的控制方式（DRIVE_MODE）
    this.motorSt = [{ i: 0, pos: 0, hold: null }, { i: 0, pos: 0, hold: null }];   // 左右马达状态（v5MotorTorque）
    this._motorP = {};
    this.sideVel = new Float64Array(2);          // 左右轮组线速度（m/s）
    this.sideTarget = new Float64Array(2);       // 左右轮组的目标线速度（m/s，按加减速度上限斜坡变化）
    this._vPost = new Float64Array(6);           // 施加车轮冲量后的线速度 / 角速度
    this.liftVelY = 0;                           // 钩爪竖直速度（m/s，车体坐标）
    this.sway = 0; this.swayV = 0;               // 两级升降左右晃动：爪子处的横向偏移（m）和速度（lift.sway）
    this.swayScale = 1;                          // 晃动强度倍数（设置里的「升降晃动」，0 = 关）
    this._swayPrevV = null;
    this.liftBlocked = false;                    // 升降被形状投射挡住
    this.enabled = true;                         // 0:00 后失能（阶段 6）
    this.violation = false;                      // 自动阶段越线等违规（阶段 6 由比赛流程设置）
    this.impact = [];                            // impactParts() 的输出（预分配、复用）
    this._impN = 0; this._iux = 0; this._iuy = 0; this._iuz = 0;
    // 围栏接触检测回调（预分配）
    this._touchP = false; this._perimWall = -1;
    this._perimMan = (m) => {
      if (this._touchP) return;
      for (let k = 0; k < m.numContacts(); k++) if (m.contactDist(k) <= 0.003) { this._touchP = true; return; }
    };
    this._perimCb = (other) => {
      if (this._touchP) return;
      const c = this.world.getCollider(other);
      const p = c && c.parent();
      if (p && p.handle === this.body.handle) this.world.narrowPhase.contactPair(this._perimWall, other, this.world.bodies, this._perimMan);
    };

    // 升降（6.3）
    const L = rc.lift;
    const [tmin, tmax] = liftThetaRange(L);
    this.thetaMin = tmin; this.thetaMax = tmax;
    this.liftH = L.clawMin;                      // 钩爪高度（mm）
    this.theta = tmin;
    this.liftOmega = 0;                          // θ 角速度（rad/s）
    this.liftCmd = 0;                            // +1 上 / -1 下 / 0 松开
    this.liftHold = true;

    // 钩爪（6.4）
    this.claw = 1;                               // 1 张开 0 闭合
    this.clawTarget = 1;
    this.clawToggleSeen = 0;
    this.clawOpenSeen = 0; this.clawCloseSeen = 0;
    this.clawSoftSeen = 0;
    this.intakeSoft = false;                     // B：慢慢吸取（滚轮慢转，元素坐得更稳、不容易被甩出去）
    this._relTo = new Float64Array(7);           // 近距离吸附：从实际相对位姿插值到居中夹持

    this._comH = -1;
    this._vPrevC = new Float64Array(3);
    this._aF = new Float64Array(3);
    this._aWheel = new Float64Array(3);          // 本步车轮力产生的质心加速度
    this._hasPrevV = false;
    this.updateMass(true);
    this._updateLiftColliders();
  }

  // ---------- DR4B 升降臂与钩爪的子碰撞体（6.3）：挂在车体刚体上，每步按当前高度更新位置 ----------
  // 尺寸与 createRobotView 画出来的连杆 / 齿轮 / 连接板 / 爪子逐块一致（队伍要求：碰撞箱和建模一致）。
  _buildLiftColliders() {
    const R = this.R, L = this.cfg.robot.lift, C = this.cfg.robot.claw, G = this.groups;
    const bt = L.barThickness / 1000, sp = L.barSpacing / 1000;
    // 连杆外观是 BoxGeometry(bt, bt×1.6, 长度+0.02)、枢轴在一端 → 碰撞体同长（原来是 长度，短了 20mm）
    const half1 = (L.bar1Length + 20) / 2000, half2 = (L.bar2Length + 20) / 2000;
    // 7.4：升降臂属于“运动学物体”，不和被抓元素、锁定元素检测；和场地、动态元素、Toggle 碰撞
    // 双人模式：升降臂也和另一辆车的车身 / 升降臂碰撞（同一个刚体上的碰撞体之间 Rapier 本来就不检测，所以不会碰到自己）
    this.liftGroups = interactionGroups(G.LIFT, G.STATIC | G.ELEMENT | G.TOGGLE | G.CHASSIS | G.LIFT);
    // 钩爪（手指 / 手掌 / 滚轮）有碰撞体积（队伍要求：会把 Pin / Cup 撞翻）：和场地、Toggle、散落的元素碰撞；
    // 被吸进来夹住的元素是 HELD 组，不和它们碰，所以合拢夹住时不会互相顶开
    this.fingerGroups = interactionGroups(G.LIFT, G.STATIC | G.TOGGLE | G.ELEMENT);
    const ph = this.cfg.physics;
    this.liftParts = [];
    const push = (part) => { this.liftParts.push(part); return part; };
    const mk = (kind, hx, hy, hz, side, k, groups) => push({
      kind, side, k, local: new Float64Array(7), cast: false,
      shape: new R.Cuboid(hx, hy, hz),
      collider: this.world.createCollider(R.ColliderDesc.cuboid(hx, hy, hz).setDensity(0)
        .setFriction(ph.chassisFriction).setCollisionGroups(groups).setSolverGroups(groups), this.body),
    });
    // 圆盘类零件（齿轮、关节马达）：圆柱轴沿 X（碰撞体朝向在 _liftPartPoses 里设成绕 Z 转 90°）
    const mkCyl = (kind, r, hh, side, k, groups, cast) => push({
      kind, side, k, local: new Float64Array(7), cast: !!cast,
      shape: new R.Cylinder(hh, r),
      // 爪子的橡胶滚轮比铝件、塑料件涩得多（和塑料元素相乘后约 0.5）
      collider: this.world.createCollider(R.ColliderDesc.cylinder(hh, r).setDensity(0)
        .setFriction(kind === 'roller' ? (ph.rollerFriction || 1.0) : ph.chassisFriction).setCollisionGroups(groups).setSolverGroups(groups), this.body),
    });
    // 两指最前端的橡胶滚轮（竖直轴的圆柱）
    const mkRollers = () => {
      const rr = (C.rollerDiameter || 0) / 2000, rh = (C.rollerWidth || 0) / 2000;
      this.rollerR = rr;
      this.rollerDy = (C.rollerSpacing || 0) / 2000;            // 上下两个轮子相对夹持中心的高度
      if (rr > 0 && rh > 0) for (const s of [-1, 1]) for (const k of [0, 1]) mkCyl('roller', rr, rh, s, k, this.fingerGroups, true);
    };
    if (L.type === 'cascade') { this._buildCascadeColliders(mk); mkRollers(); return; }
    // 中间一对反向齿轮：外观是齿轮盘 + 轮毂 + 关节马达一叠同轴圆盘，碰撞体用同尺寸的包络圆柱（gearStack）
    const gs = gearStack(this.cfg.robot);
    this.gearX = gs.cx;                        // 齿轮段的横向位置（_liftPartPoses 用）
    const jp = jointPlate(L);
    this.jointDy = jp.dy;                      // 连接处竖板中心相对齿轮段中点的高度（_liftPartPoses 用）
    const fb = flipperBar(this.cfg.robot);
    this.flipper = fb;                         // 翻 Toggle 的斜铝件（_liftPartPoses / 水平投影用）
    if (fb) this._flipQ = [Math.sin(fb.rx / 2), Math.cos(fb.rx / 2)];
    for (const s of [-1, 1]) {
      for (const k of [0, 1]) {
        mk('lower', bt / 2, bt * 0.8, half1, s, k, this.liftGroups);   // 一级：向后伸
        mk('upper', bt / 2, bt * 0.8, half2, s, k, this.liftGroups);   // 二级：向前伸
      }
      // 一级 / 二级的连接处（队伍要求）：两侧各两块竖板，分别贴在两根下连杆、两根上连杆所在的平面上，
      // 从最下面一根连杆的末端一直连到最上面一根连杆的枢轴（覆盖两个 k 高度的连接点），尺寸见 jointPlate。
      // 2026-12-07 连杆加长后，升到中间高度时连接处伸出车尾约 5cm：车尾贴墙升降时由碰撞把车往前顶开，不参与防穿模投射（不然一碰墙升降就卡死）
      for (const k of [0, 1]) mk('jointV', jp.half[0], jp.half[1], jp.half[2], s, k, this.liftGroups);
      // 翻 Toggle 的铝件：碰场地 / 元素 / Toggle。不参与升降的防穿模投射 —— 车尾贴着墙升降时，
      // 它碰到围栏由碰撞把车往前顶开一点，而不是让升降一碰墙就卡死
      if (fb) mk('flipper', fb.half[0], fb.half[1], fb.half[2], s, 0, this.liftGroups);
      mkCyl('gearA', gs.r, gs.hh, s, 0, this.liftGroups, false);
      mkCyl('gearB', gs.r, gs.hh, s, 0, this.liftGroups, false);
      mkCyl('carMotor', JOINT_MOTOR_R, JOINT_MOTOR_T / 2, s, 0, this.liftGroups, true);   // 二级末端外侧的关节马达
      mk('car', bt * 0.7, sp / 2 + 0.015, 0.015, s, 0, this.liftGroups);     // 二级末端连接件
    }
    // 连接处的横梁（队伍要求）：上下两根细梁把左右竖板连起来，尺寸见 jointBeams
    this.jointBeams = jointBeams(L);
    for (const k of [0, 1]) { const b = this.jointBeams[k]; mk('jointBeam', b.half[0], b.half[1], b.half[2], 0, k, this.liftGroups); }
    // 托架（队伍要求：原来的横梁去掉了，改成交叉斜撑，见 carriageBrace）：两根斜撑 + 两侧立板 + 前伸臂，各自一个碰撞体
    const br = carriageBrace(this.cfg.robot);
    this.brace = br;
    this._braceQ = [Math.sin(-br.ang / 2), Math.cos(-br.ang / 2), Math.sin(br.ang / 2), Math.cos(br.ang / 2)];
    for (const k of [0, 1]) mk('brace', br.half[0], br.half[1], br.half[2], 0, k, this.liftGroups).cast = true;
    for (const s of [-1, 1]) mk('carPlate', 0.004, 0.0275, 0.0175, s, 0, this.liftGroups).cast = true;
    mk('arm', br.arm.half[0], br.arm.half[1], br.arm.half[2], 0, 0, this.liftGroups).cast = true;
    // 爪子：托架 → 前伸臂 / 腕部 → 手掌 → 两根水平朝前的手指（左右开合）
    const fl = C.fingerLength / 1000, fh = C.fingerHeight / 2000, ft = C.fingerThickness / 1000;
    const wf = ft / 2;
    // 手腕（前伸臂 + 腕部马达 = 外观里那一块）：尺寸取这一块的包络。按 liftGroups（会碰元素）——
    // 爪子里抓着元素时，元素在手掌前方 40mm 开外（clawReach 把爪子前移过），碰不到这里，抓取手感不受影响。
    mk('bracket', 0.025, 0.025, 0.015, 0, 0, this.liftGroups).cast = true;
    // 手掌、手指、滚轮都有碰撞体积（吸取式钩爪，见 robot.config.js → claw）
    mk('clawBase', C.openWidth / 2000 + ft * 2, fh + 0.006, 0.012, 0, 0, this.fingerGroups).cast = true;
    mk('finger', wf, fh, fl / 2, -1, 0, this.fingerGroups).cast = true;
    mk('finger', wf, fh, fl / 2, 1, 0, this.fingerGroups).cast = true;
    mkRollers();
  }

  /**
   * Cascade 升降的子碰撞体（SPEC 6.3b）：每个活动段左右两根竖槽各一个盒子 + 滑架横板 + 前伸臂 + 和 DR4B 一样的手腕 / 手掌 / 手指。
   * 尺寸和 createRobotView 画的一样（队伍要求：碰撞箱和建模一致）。底座段不动，在 chassisParts 里。
   */
  _buildCascadeColliders(mk) {
    const L = this.cfg.robot.lift, C = this.cfg.robot.claw, mm = 0.001;
    const hw = L.uprightW * mm / 2, hd = L.uprightD * mm / 2, hl = L.segLength * mm / 2;
    for (let k = 1; k <= L.segments; k++) for (const s of [-1, 1]) mk('casSeg', hw, hl, hd, s, k, this.liftGroups).cast = true;
    const cg = cascadeCarriage(this.cfg.robot);
    this.casCarriage = cg;
    mk('casCar', cg.plate.half[0], cg.plate.half[1], cg.plate.half[2], 0, 0, this.liftGroups).cast = true;
    mk('casArm', cg.arm.half[0], cg.arm.half[1], cg.arm.half[2], 0, 0, this.liftGroups).cast = true;
    const fl = C.fingerLength * mm, fh = C.fingerHeight * mm / 2, ft = C.fingerThickness * mm;
    mk('bracket', 0.025, 0.025, 0.015, 0, 0, this.liftGroups).cast = true;
    mk('clawBase', C.openWidth * mm / 2 + ft * 2, fh + 0.006, 0.012, 0, 0, this.fingerGroups).cast = true;
    mk('finger', ft / 2, fh, fl / 2, -1, 0, this.fingerGroups).cast = true;
    mk('finger', ft / 2, fh, fl / 2, 1, 0, this.fingerGroups).cast = true;
  }

  /** Cascade 各部件的位姿（_liftPartPoses 里调用）：第 k 段伸出 e·k/N，钩爪沿桅杆直线上下 */
  _cascadePartPoses(theta, claw, apply) {
    const L = this.cfg.robot.lift, C = this.cfg.robot.claw, mm = 0.001;
    const e = theta * cascadeK(L), N = L.segments;
    const mz = L.mastZ * mm, hl = L.segLength * mm / 2;
    const clawY = (L.clawMin + e) * mm, clawZ = (L.mastZ - (L.clawReach || 0)) * mm;
    const gap = (C.closedWidth + (C.openWidth - C.closedWidth) * claw) * mm;
    const fl = C.fingerLength * mm, ft = C.fingerThickness * mm;
    const palmZ = clawZ + fl / 2;
    const cg = this.casCarriage;
    for (let i = 0; i < this.liftParts.length; i++) {
      const p = this.liftParts[i], o = p.local;
      o[3] = 0; o[4] = 0; o[5] = 0; o[6] = 1;
      let share = 1;
      switch (p.kind) {
        case 'casSeg':   // 第 k 段的左 / 右竖槽：顶端 = 底座顶 + e·k/N
          o[0] = p.side * L.uprightX[p.k] * mm; o[1] = cascadeSegTop(L, p.k, e) * mm - hl; o[2] = mz;
          share = p.k / N; break;
        case 'casCar':   // 滑架横板（第 N 段下端前面）
          o[0] = 0; o[1] = clawY + cg.plate.dy; o[2] = mz + cg.plate.dz; break;
        case 'casArm':   // 前伸臂：滑架横板 → 手腕
          o[0] = 0; o[1] = clawY + cg.arm.dy; o[2] = mz + cg.arm.dz; break;
        case 'bracket':  // 手腕（同 DR4B）
          o[0] = 0; o[1] = clawY + cg.wristDy; o[2] = palmZ - 0.004; break;
        case 'clawBase':
          o[0] = 0; o[1] = clawY; o[2] = palmZ; break;
        case 'finger':
          o[0] = p.side * (gap / 2 + ft / 2); o[1] = clawY; o[2] = clawZ; break;
        case 'roller':   // 指尖的滚轮（前缘和指尖齐平）
          o[0] = p.side * (gap / 2 + ft / 2); o[1] = clawY + (p.k === 0 ? -this.rollerDy : this.rollerDy); o[2] = clawZ - fl / 2 + this.rollerR; break;
      }
      if (this.sway) o[0] += this.sway * share;
      if (apply) {
        _vec.x = o[0]; _vec.y = o[1]; _vec.z = o[2];
        p.collider.setTranslationWrtParent(_vec);
        _rot.x = o[3]; _rot.y = o[4]; _rot.z = o[5]; _rot.w = o[6];
        p.collider.setRotationWrtParent(_rot);
      }
    }
  }

  /** 按 θ、爪子开度算出每个升降部件在车体坐标里的位姿（写入 part.local）；apply = 同时写进碰撞体 */
  _liftPartPoses(theta, claw, apply) {
    if (this.cfg.robot.lift.type === 'cascade') { this._cascadePartPoses(theta, claw, apply); return; }
    const L = this.cfg.robot.lift, C = this.cfg.robot.claw;
    const mm = 0.001;
    const L1 = L.bar1Length * mm, L2 = L.bar2Length * mm, sp = L.barSpacing * mm;
    const h0 = L.pivotHeight * mm, tz = L.towerZ * mm, tx = L.towerX * mm, g = L.gearOffset * mm;
    const s = Math.sin(theta), c = Math.cos(theta);
    const az = tz + L1 * c, ay = h0 + L1 * s;        // 一级末端（齿轮 A）
    const bz = az, by = ay + g;                       // 二级枢轴（齿轮 B）
    const cz = bz - L2 * c, cy = by + L2 * s;         // 二级末端（托架）
    const clawZ = cz - (L.clawReach || 0) * mm;
    const clawY = cy - L.clawDrop * mm;
    const gap = (C.closedWidth + (C.openWidth - C.closedWidth) * claw) * mm;
    const fl = C.fingerLength * mm, ft = C.fingerThickness * mm;
    const palmZ = clawZ + fl / 2;                     // 手掌平面（手指从这里向前伸出 fl）
    const qB = Math.sin(theta / 2), qC = Math.cos(theta / 2);   // 绕 X 转 θ
    const q90 = Math.SQRT1_2;                                   // 绕 Z 转 90°：圆柱轴 Y → X（齿轮盘）
    const gx = this.gearX || tx;                                // 齿轮段横向位置（gearStack）
    for (let i = 0; i < this.liftParts.length; i++) {
      const p = this.liftParts[i], o = p.local;
      o[3] = 0; o[4] = 0; o[5] = 0; o[6] = 1;
      switch (p.kind) {
        case 'lower': // 一级：枢轴在固定杆，向后（+Z）上方伸出，绕 X 转 −θ
          o[0] = p.side * (tx + BAR_PLANE_OFF);
          o[1] = h0 - p.k * sp + (L1 / 2) * s;
          o[2] = tz + (L1 / 2) * c;
          o[3] = -qB; o[6] = qC; break;
        case 'upper': // 二级：枢轴在齿轮段，向前（−Z）上方伸出，绕 X 转 +θ
          o[0] = p.side * (tx - BAR_PLANE_OFF);
          o[1] = by - p.k * sp + (L2 / 2) * s;
          o[2] = bz - (L2 / 2) * c;
          o[3] = qB; o[6] = qC; break;
        case 'gearA': // 中间齿轮盘 A（外观在 ay / az）
          o[0] = p.side * gx; o[1] = ay; o[2] = az; o[5] = q90; o[6] = q90; break;
        case 'gearB': // 中间齿轮盘 B（外观在 by / bz）
          o[0] = p.side * gx; o[1] = by; o[2] = bz; o[5] = q90; o[6] = q90; break;
        case 'jointV': // 连接处竖板：贴在两根下连杆（k=0）/ 两根上连杆（k=1）所在的平面上
          o[0] = p.side * (tx + (p.k === 0 ? BAR_PLANE_OFF : -BAR_PLANE_OFF));
          o[1] = ay + g / 2 + this.jointDy; o[2] = az; break;
        case 'jointBeam': // 连接处横梁：k = 0 上面那根、k = 1 下面那根（贴着竖板上下沿）
          o[0] = 0; o[1] = ay + g / 2 + this.jointBeams[p.k].y; o[2] = az; break;
        case 'flipper': { // 翻 Toggle 的斜铝件：跟着连接处平移，朝向恒定
          const fb = this.flipper;
          o[0] = p.side * fb.x; o[1] = ay + g / 2 + fb.y; o[2] = az + fb.z;
          o[3] = this._flipQ[0]; o[6] = this._flipQ[1]; break;
        }
        case 'car':   // 二级末端的连接件
          o[0] = p.side * tx; o[1] = cy - sp / 2; o[2] = cz; break;
        case 'carMotor': // 二级末端外侧的关节马达（圆盘，外观在 coupler 外侧）
          o[0] = p.side * (tx + BAR_PLANE_OFF); o[1] = cy - sp / 2; o[2] = cz; o[5] = q90; o[6] = q90; break;
        case 'brace': {  // 交叉斜撑：k = 0 前面那根（左上 → 右下，绕 Z 转 −ang），k = 1 后面那根（绕 Z 转 +ang）
          const br = this.brace;
          o[0] = 0; o[1] = cy + br.y; o[2] = cz + br.z[p.k];
          o[5] = this._braceQ[p.k * 2]; o[6] = this._braceQ[p.k * 2 + 1]; break;
        }
        case 'carPlate':  // 托架两侧立板（夹住二级连杆的前端）
          o[0] = p.side * (tx + BAR_PLANE_OFF); o[1] = cy; o[2] = cz; break;
        case 'arm':       // 前伸臂：从斜撑交叉点往前伸到手腕
          o[0] = 0; o[1] = cy + this.brace.y; o[2] = cz + this.brace.arm.z; break;
        case 'bracket':   // 手腕（前伸臂 + 腕部马达）
          // 手腕贴在手掌后面（2026-12-07：clawDrop 改小后手腕跟着降到夹着的 Pin 法兰以下，松爪时会把 Pin 从后下方顶歪）
          o[0] = 0; o[1] = (cy + clawY) / 2 + 0.005; o[2] = palmZ + WRIST_BEHIND_PALM; break;
        case 'clawBase':  // 手掌（爪座）
          o[0] = 0; o[1] = clawY; o[2] = palmZ + PALM_BACK; break;
        case 'finger':
          o[0] = p.side * (gap / 2 + ft / 2); o[1] = clawY; o[2] = clawZ; break;
        case 'roller':    // 指尖的橡胶滚轮（竖直轴，前缘和指尖齐平：不加长整车，起始尺寸仍在 18" 以内）
          o[0] = p.side * (gap / 2 + ft / 2); o[1] = clawY + (p.k === 0 ? -this.rollerDy : this.rollerDy); o[2] = clawZ - fl / 2 + this.rollerR; break;
      }
      // 左右晃动：沿着连杆链分配（固定杆 0、一级 1/4、连接处 1/2、二级 3/4、托架和爪子全部）
      if (this.sway) o[0] += this.sway * (SWAY_SHARE[p.kind] || 0);
      if (apply) {
        _vec.x = o[0]; _vec.y = o[1]; _vec.z = o[2];
        p.collider.setTranslationWrtParent(_vec);
        _rot.x = o[3]; _rot.y = o[4]; _rot.z = o[5]; _rot.w = o[6];
        p.collider.setRotationWrtParent(_rot);
      }
    }
  }

  _updateLiftColliders() { this._liftPartPoses(this.theta, this.claw, true); }

  // 翻 Toggle 的转臂（lift.toggleArm）：每侧一个运动学刚体（L 型铝 + 两头胶轮），跟着车和升降走、绕自己的转轴转。
  // 用运动学刚体（而不是车身上的子碰撞体）是因为它转得快：子碰撞体只能「瞬移」，碰到 Toggle 时没有速度，拨不动；
  // 运动学刚体每步给下一位姿，Rapier 按位移算出速度，接触时能把 Toggle 真的拨过去。
  _buildArms() {
    const A = this.cfg.robot.lift.toggleArm;
    this.armAngle = new Float64Array(2);          // 左（tgl）/ 右（tgr）的马达转角（°，不回绕）
    this.armCmd = new Float64Array(2);            // 转速指令 −1..1（正 = 正转）
    this.arms = null;
    if (!A) return;
    const R = this.R, G = this.groups, mm = 0.001;
    this.armAngle[0] = this.armAngle[1] = A.stowDeg || 0;
    const groups = interactionGroups(G.LIFT, G.TOGGLE | G.ELEMENT);
    const hl = A.length * mm / 2;
    // 胶轮圆柱的轴（本体 y）要沿铝件本体 x（转轴方向）：绕 z 转 90°
    const rq = { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 };
    this.arms = [-1, 1].map((s) => {
      const body = this.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased());
      const mkc = (desc) => this.world.createCollider(desc.setFriction(0.9).setRestitution(0.05).setCollisionGroups(groups).setSolverGroups(groups), body);
      mkc(R.ColliderDesc.cuboid(A.barWidth * mm / 2, hl, A.barThick * mm / 2));
      const ro = armRollerOff(A);
      for (const sg of [1, -1]) mkc(R.ColliderDesc.cylinder(A.rollerW * mm / 2, A.rollerR * mm).setTranslation(ro, sg * hl, 0).setRotation(rq));
      // 马达（在铝件里面，不转）：绕自己的轴转不变的包络圆柱，放在转动的刚体上也和外观对得上
      if (A.motorLen) mkc(R.ColliderDesc.cylinder(A.motorLen * mm / 2, A.motorSize * mm * 0.58).setTranslation(-armMotorOff(A), 0, 0).setRotation(rq));
      return { s, body, g: { q7: new Float64Array(7), ends: [[0, 0, 0], [0, 0, 0]] }, w7: new Float64Array(7) };
    });
    this._syncArms(false);
  }

  /**
   * 两级升降的左右晃动（lift.sway）：爪子那一点的横向加速度（车体 x 方向）推着一个弱阻尼弹簧振子。
   * 加速度用爪子点的世界速度做差分（包含转弯的向心加速度），再投到车体 x 轴上。开动时加一点随机抖动。
   */
  _stepSway(dt) {
    const S = this.cfg.robot.lift.sway;
    if (!S || !(this.swayScale > 0)) { this.sway = 0; this.swayV = 0; return; }
    const b = this.body, L = this.cfg.robot.lift;
    b.translation(_t); b.rotation(_q); b.linvel(_v); b.angvel(_w);
    quatToMat(_q, _M);
    // 爪子点（车体坐标）→ 相对车体原点的世界偏移 r
    this._clawLocal(this.theta, _clawLocal7);
    const lx = _clawLocal7[0], ly = _clawLocal7[1], lz = _clawLocal7[2];
    const rx = _M[0] * lx + _M[1] * ly + _M[2] * lz, ry = _M[3] * lx + _M[4] * ly + _M[5] * lz, rz = _M[6] * lx + _M[7] * ly + _M[8] * lz;
    const vx = _v.x + _w.y * rz - _w.z * ry, vy = _v.y + _w.z * rx - _w.x * rz, vz = _v.z + _w.x * ry - _w.y * rx;
    let a = 0;
    if (this._swayPrevV) {
      const p = this._swayPrevV;
      // 车体 x 轴（世界）= 旋转矩阵第一列
      a = ((vx - p[0]) * _M[0] + (vy - p[1]) * _M[3] + (vz - p[2]) * _M[6]) / dt;
      p[0] = vx; p[1] = vy; p[2] = vz;
    } else this._swayPrevV = [vx, vy, vz];
    if (!Number.isFinite(a)) a = 0;
    a = Math.max(-40, Math.min(40, a));
    const hf = Math.max(0, Math.min(1, (this.liftH - L.clawMin) / (L.clawMax - L.clawMin)));
    const f = (S.freqLow + (S.freqHigh - S.freqLow) * hf) * 2 * Math.PI;
    const defl = S.defl / 1000 * (0.3 + 0.7 * hf) * this.swayScale;
    // 惯性：车往右加速，爪子相对车往左甩 → 目标偏移和加速度反号
    let target = -a * defl;
    // 开动时的随机抖动（马达、地面不平）：按车速 / 指令大小
    const drive = this.enabled ? (Math.abs(this.cmdL) + Math.abs(this.cmdR)) / 2 : 0;
    if (drive > 0.05) target += (Math.random() * 2 - 1) * S.jitter / 1000 * (0.4 + hf) * drive * this.swayScale * 6;
    const acc = -2 * S.damping * f * this.swayV - f * f * (this.sway - target);
    this.swayV += acc * dt;
    this.sway += this.swayV * dt;
    const lim = S.maxMM / 1000 * this.swayScale;
    if (this.sway > lim) { this.sway = lim; this.swayV = Math.min(0, this.swayV); }
    if (this.sway < -lim) { this.sway = -lim; this.swayV = Math.max(0, this.swayV); }
  }

  _decaySway(dt) {
    if (!this.sway && !this.swayV) return;
    this.swayV *= Math.exp(-dt * 6); this.sway *= Math.exp(-dt * 6);
    if (Math.abs(this.sway) < 1e-5) { this.sway = 0; this.swayV = 0; }
  }

  /** 转臂马达：i = 0 左（tgl）/ 1 右（tgr），v = 转速指令 −1..1 */
  setArmCommand(i, v) { this.armCmd[i] = Math.max(-1, Math.min(1, v || 0)); }

  _stepArms(dt) {
    const A = this.cfg.robot.lift.toggleArm;
    if (!A || !this.arms) return;
    const wmax = A.motorRpm * 6;                    // °/s
    for (let i = 0; i < 2; i++) if (this.enabled && this.armCmd[i]) this.armAngle[i] += this.armCmd[i] * wmax * dt;
  }

  /** 连接处中心（齿轮段中点）的高度 / 前后（m，车体坐标） */
  _jointYZ(theta) {
    const L = this.cfg.robot.lift, mm = 0.001;
    if (L.type === 'cascade') return [L.toggleArm.mountY * mm, L.toggleArm.mountZ * mm];   // 转臂装在固定立柱上
    return [L.pivotHeight * mm + L.bar1Length * mm * Math.sin(theta) + L.gearOffset * mm / 2, L.towerZ * mm + L.bar1Length * mm * Math.cos(theta)];
  }

  /** 两根转臂的几何（车体坐标，m）：[左, 右]，见 armGeom */
  armGeometry() {
    const A = this.cfg.robot.lift.toggleArm;
    if (!A || !this.arms) return [];
    const [jy, jz] = this._jointYZ(this.theta);
    return this.arms.map((a, i) => armGeom(A, a.s, this.armAngle[i], jy, jz, a.g));
  }

  _syncArms(predict) {
    if (!this.arms) return;
    this._bodyPose(_body7);
    const base = predict ? this._predictPose(_pred7) : _body7;
    const geo = this.armGeometry();
    for (let i = 0; i < this.arms.length; i++) {
      const a = this.arms[i];
      poseMul(base, geo[i].q7, a.w7);
      _vec.x = a.w7[0]; _vec.y = a.w7[1]; _vec.z = a.w7[2];
      _rot.x = a.w7[3]; _rot.y = a.w7[4]; _rot.z = a.w7[5]; _rot.w = a.w7[6];
      if (predict) { a.body.setNextKinematicTranslation(_vec); a.body.setNextKinematicRotation(_rot); }
      else { a.body.setTranslation(_vec, true); a.body.setRotation(_rot, true); }
    }
  }

  /** 预测本步积分后的车体位姿（用施加车轮冲量后的速度）→ out7。要求 _body7 已是当前位姿 */
  _predictPose(out, dt = this._lastDt || 1 / 120) {
    const p = this._vPost;
    this.body.worldCom(_c);
    const rx = _body7[0] - _c.x, ry = _body7[1] - _c.y, rz = _body7[2] - _c.z;
    out[0] = _body7[0] + (p[0] + (p[4] * rz - p[5] * ry)) * dt;
    out[1] = _body7[1] + (p[1] + (p[5] * rx - p[3] * rz)) * dt;
    out[2] = _body7[2] + (p[2] + (p[3] * ry - p[4] * rx)) * dt;
    const wx = p[3], wy = p[4], wz = p[5];
    const wl = Math.hypot(wx, wy, wz);
    let dx = 0, dy = 0, dz = 0, dw = 1;
    if (wl > 1e-9) { const a = wl * dt / 2, sn = Math.sin(a) / wl; dx = wx * sn; dy = wy * sn; dz = wz * sn; dw = Math.cos(a); }
    const qx = _body7[3], qy = _body7[4], qz = _body7[5], qw = _body7[6];
    out[3] = dw * qx + dx * qw + dy * qz - dz * qy;
    out[4] = dw * qy - dx * qz + dy * qw + dz * qx;
    out[5] = dw * qz + dx * qy - dy * qx + dz * qw;
    out[6] = dw * qw - dx * qx - dy * qy - dz * qz;
    return out;
  }

  /** 爪子坐标系（夹持中心）在车体坐标里的位姿 → out7。两级反向，爪子始终水平（不跟着连杆转） */
  _clawLocal(theta, out) {
    const L = this.cfg.robot.lift, mm = 0.001;
    const s = Math.sin(theta), c = Math.cos(theta);
    out[0] = this.sway || 0;                       // 左右晃动：爪子处偏移 sway
    out[3] = 0; out[4] = 0; out[5] = 0; out[6] = 1;
    if (L.type === 'cascade') { out[1] = liftHeightFromTheta(L, theta) * mm; out[2] = (L.mastZ - (L.clawReach || 0)) * mm; return out; }
    out[1] = L.pivotHeight * mm + (L.bar1Length + L.bar2Length) * mm * s + L.gearOffset * mm - L.clawDrop * mm;
    out[2] = L.towerZ * mm + (L.bar1Length - L.bar2Length) * mm * c - (L.clawReach || 0) * mm;
    out[3] = 0; out[4] = 0; out[5] = 0; out[6] = 1;
    return out;
  }

  /** 车体当前位姿 → out7 */
  _bodyPose(out) {
    const b = this.body;
    b.translation(_t); b.rotation(_q);
    out[0] = _t.x; out[1] = _t.y; out[2] = _t.z; out[3] = _q.x; out[4] = _q.y; out[5] = _q.z; out[6] = _q.w;
    return out;
  }

  /**
   * 形状投射防穿模（6.3）：升降从 θ0 走到 θ1 时，钩爪 / 托架 / 手指以及抓着的元素是否会压进 Goal、围栏、锁定元素。
   * 返回允许走到的比例 0..1（1 = 不会碰到）。
   */
  _liftCastFraction(theta0, theta1) {
    this._bodyPose(_body7);
    let frac = 1;
    const filter = this._castGroups;
    // 升降部件
    for (let pass = 0; pass < 2; pass++) {
      this._liftPartPoses(pass === 0 ? theta0 : theta1, this.claw, false);
      for (let i = 0; i < this.liftParts.length; i++) {
        const p = this.liftParts[i];
        if (!p.cast) continue;
        const dst = pass === 0 ? p.castA || (p.castA = new Float64Array(7)) : p.castB || (p.castB = new Float64Array(7));
        poseMul(_body7, p.local, dst);
      }
    }
    for (let i = 0; i < this.liftParts.length; i++) {
      const p = this.liftParts[i];
      if (!p.cast) continue;
      const f = this._castOne(p.shape, p.castA, p.castB, filter);
      if (f < frac) frac = f;
    }
    // 抓着的元素：跟着钩爪平移
    if (this.held && this.elements) {
      this._clawLocal(theta0, _partA7); this._clawLocal(theta1, _partB7);
      const dy = _partB7[1] - _partA7[1];
      const cols = this.elements.bodyColliders(this.held.body);
      for (let i = 0; i < cols.length; i++) {
        const c = cols[i];
        c.translation(_t); c.rotation(_q);
        _part7[0] = _t.x; _part7[1] = _t.y; _part7[2] = _t.z; _part7[3] = _q.x; _part7[4] = _q.y; _part7[5] = _q.z; _part7[6] = _q.w;
        // 车体的竖直方向（本体 +Y）在世界中的方向
        const qx = _body7[3], qy = _body7[4], qz = _body7[5], qw = _body7[6];
        const ux = 2 * (qx * qy - qz * qw), uy = 1 - 2 * (qx * qx + qz * qz), uz = 2 * (qy * qz + qx * qw);
        _partA7.set(_part7);
        _partB7.set(_part7); _partB7[0] += ux * dy; _partB7[1] += uy * dy; _partB7[2] += uz * dy;
        const f = this._castOne(c.shape, _partA7, _partB7, this._castGroupsHeld);
        if (f < frac) frac = f;
      }
    }
    // 恢复碰撞体位姿（_liftPartPoses 只写了 local，没动碰撞体）
    this._liftPartPoses(this.theta, this.claw, false);
    return frac;
  }

  _castOne(shape, a7, b7, filter) {
    _castPos.x = a7[0]; _castPos.y = a7[1]; _castPos.z = a7[2];
    _castRot.x = a7[3]; _castRot.y = a7[4]; _castRot.z = a7[5]; _castRot.w = a7[6];
    _castVel.x = b7[0] - a7[0]; _castVel.y = b7[1] - a7[1]; _castVel.z = b7[2] - a7[2];
    if (_castVel.x * _castVel.x + _castVel.y * _castVel.y + _castVel.z * _castVel.z < 1e-12) return 1;
    const hit = this.world.castShape(_castPos, _castRot, _castVel, shape, 0, 1, false, undefined, filter, undefined, this.body); // stopAtPenetration=false：起点已接触时，朝离开方向运动不算碰撞
    if (!hit) return 1;
    return Math.max(0, hit.time_of_impact);
  }

  // 车身碰撞体：全部来自 chassisParts(rc) —— 与外观逐块同尺寸（队伍要求：碰撞箱和建模一致）。
  // 侧梁是 C 型槽（两块竖板 + 顶板，中间空着放轮子），所以这里的碰撞体也是三块薄板，不是一整块实心梁。
  // 原来两侧还有「外侧护板」（从侧梁外沿一直铺到 18" 边界的护板），队伍要求删除：它是整车最宽的部分
  // （±228.6mm），导致车开不到 Loader 前面、抓取口伸不进去。删掉后整车宽 = 侧梁外沿 ×2。
  _buildChassisColliders() {
    const R = this.R, rc = this.cfg.robot, ph = this.cfg.physics;
    this.halfLen = rc.startSize / 2000;                // 前后半长
    this.halfWid = rc.chassis.width / 2000;
    this.chassisColliders = [];
    // 前 Toggle 拨杆不和（别的车的）升降 / 爪子碰：两车迎面顶住时，拨杆正好捅进对方的 DR4B 连杆中间，倒车要卡 1 秒才分得开
    const G = ph.groups;
    const barGroups = interactionGroups(G.CHASSIS, 0xffff & ~G.HELD & ~G.LIFT);
    for (const p of chassisParts(rc)) {
      const cd = R.ColliderDesc.cuboid(p.half[0], p.half[1], p.half[2])
        .setTranslation(p.at[0], p.at[1], p.at[2])
        .setDensity(0).setFriction(ph.chassisFriction).setRestitution(ph.chassisRestitution)
        .setCollisionGroups(p.name === 'frontToggle' ? barGroups : this.chassisGroups);
      if (p.rotY) cd.setRotation({ x: 0, y: Math.sin(p.rotY / 2), z: 0, w: Math.cos(p.rotY / 2) });
      // V 形对位板：聚碳酸酯，摩擦取两者较小（Goal 才挤得动车往中间走）
      if (p.name === 'goalGuide') cd.setFriction(rc.chassis.goalGuide.friction).setFrictionCombineRule(R.CoefficientCombineRule.Min);
      this.chassisColliders.push(this.world.createCollider(cd, this.body));
    }
    // 侧梁槽里的「实心芯」（只有碰撞体，不画）：真车槽里装着轮子、链条，别的东西插不进去。
    // 只有三块薄板时，槽缝底下是空的，别的车的薄板 / 散落的 Pin 理论上能卡进槽缝里（防两辆车咬在一起）。
    const ch = rc.chassis, mm = 0.001;
    const ro = ch.railOuter * mm, rw = ch.railWidth * mm, y0 = ch.railBottom * mm, y1 = ch.railTop * mm;
    // 单独放在 railCores 里（chassisColliders 和零件表一一对应，外观 / 测试都按那份对）
    this.railCores = [];
    for (const sd of [-1, 1]) {
      const c = this.world.createCollider(R.ColliderDesc.cuboid(rw / 2 - 0.006, (y1 - y0) / 2 - 0.002, this.halfLen)
        .setTranslation(sd * (ro - rw / 2), (y0 + y1) / 2, 0)
        .setDensity(0).setFriction(ph.chassisFriction).setRestitution(ph.chassisRestitution)
        .setCollisionGroups(this.chassisGroups), this.body);
      this.railCores.push(c);
    }
    // 底盘左 / 右前角的导向轮（chassis.frontRollers）：竖直轴的圆柱、零摩擦 —— 贴着墙 / Loader 时滚着蹭过去
    this.frontRollers = [];
    const FR = ch.frontRollers;
    if (FR) {
      const r = FR.diameter * mm / 2;
      for (const sd of [-1, 1]) {
        const c = this.world.createCollider(R.ColliderDesc.cylinder(FR.thick * mm / 2, r)
          .setTranslation(sd * (FR.outer * mm - r), FR.height * mm, -this.halfLen + FR.fromFront * mm)
          .setDensity(0).setFriction(0).setRestitution(0.05)
          .setCollisionGroups(this.chassisGroups), this.body);
        this.frontRollers.push(c);
      }
    }
  }

  // 六个轮子：零摩擦圆柱（纵向 / 侧向力由我们自己在接地点施加）
  _buildWheels() {
    const R = this.R, d = this.cfg.robot.drive;
    const r = d.wheelDiameter / 2000, hw = d.wheelWidth / 2000;
    const tx = d.trackWidth / 2000, tz = d.wheelBase / 2000;
    const rot = { x: 0, y: 0, z: Math.sin(Math.PI / 4), w: Math.cos(Math.PI / 4) }; // 圆柱轴 Y → X
    this.wheels = [];
    // 顺序：左前、左中、左后、右前、右中、右后；中间为胶轮
    const zs = [-tz, 0, tz];
    for (let side = 0; side < 2; side++) {
      const x = side === 0 ? -tx : tx;
      for (let k = 0; k < 3; k++) {
        const z = zs[k];
        const traction = k === 1;
        const col = this.world.createCollider(R.ColliderDesc.cylinder(hw, r).setTranslation(x, r, z).setRotation(rot)
          .setDensity(0).setFriction(0).setFrictionCombineRule(R.CoefficientCombineRule.Min)
          .setRestitution(0).setRestitutionCombineRule(R.CoefficientCombineRule.Min)
          .setCollisionGroups(this.chassisGroups), this.body);
        const mu = traction ? d.traction : d.omni;
        this.wheels.push({
          side, traction, lx: x, ly: r, lz: z, collider: col,
          longMu: mu.longMu, latMu: mu.latMu,
          N: 0,                 // 上一步的法向载荷（N）
          rx: 0, ry: 0, rz: 0,  // 接地点相对质心（世界系）
          vLong: 0, latAcc: 0,
        });
      }
    }
    // 取接触冲量用的回调（预分配，避免每步新建闭包）
    this._wi = 0;
    this._acc = 0;
    this._dtCur = 1 / 120;
    this._manifoldCb = (m, flipped) => {
      m.normal(_n);
      if (Math.abs(_n.y) < 0.5) return;            // 只算“向上支撑”的接触
      const k = m.numContacts();
      for (let i = 0; i < k; i++) this._acc += m.contactImpulse(i);
    };
    // 直接用 narrowPhase 的句柄接口（跳过 World.contactPairsWith 里每次新建的包装闭包）
    this._pairCb = (otherHandle) => {
      this.world.narrowPhase.contactPair(this.wheels[this._wi].collider.handle, otherHandle, this.world.bodies, this._manifoldCb);
    };
    this.setSolverIterations(this.world.numSolverIterations);
  }

  /**
   * Rapier 0.20 的子步求解器在接触点上累计的法向冲量 = 真实值 × (n+1)/n（n = 求解器迭代次数，实测：
   * n=1,2,4,6,8 时静止车重之和分别为 2.0、1.5、1.25、1.167、1.125 倍）。这里乘 n/(n+1) 还原真实法向载荷。
   */
  setSolverIterations(n) {
    this.loadScale = n / (n + 1);
  }

  /** 由升降高度 h 用公式算出车体质心高度（m）：最低位 comLow，满升 comHigh，中间线性（6.3） */
  comHeight() {
    const L = this.cfg.robot.lift;
    const u = (this.liftH - L.clawMin) / (L.clawMax - L.clawMin);
    return (L.comLow + (L.comHigh - L.comLow) * u) / 1000;
  }

  /**
   * 质量属性（6.3 重心）。
   * 实现说明：SPEC 要求“每步更新车体刚体的质心（Rapier 的质量属性）”。实测 Rapier 0.20 在运行中修改刚体的
   * 本体质心时会保持世界质心不动、让刚体原点下沉，车体会陷进地面再弹起（一个 6.5kg 平板质心上移 229mm 时下沉 34mm、
   * 瞬间改变时弹跳 58mm），无法使用。所以 Rapier 里的质量属性只在这里设一次（质心取最低位 comLow），
   * 升降造成的质心偏移 δ 用它的精确等效力矩加到车体上（见 _comOffsetTorque）：重力矩 δ×mg + 惯性力矩 δ×(−m·a)，
   * 翻车依然完全由底盘刚体受力产生。
   */
  updateMass(force) {
    const rc = this.cfg.robot, L = rc.lift;
    const m = rc.mass;
    const w = rc.startSize / 1000;
    const ixz = this._tiltInertia();
    // 升降时俯仰 / 侧翻惯量跟着变：变化超过 0.5% 才重设（只改惯量、不改质心，Rapier 不会让车下沉）
    if (!force && this._ixz && Math.abs(ixz - this._ixz) < 0.005 * this._ixz) return;
    this._ixz = ixz;
    const iy = m * (w * w + w * w) / 12 * (rc.drive.yawInertiaScale || 1);   // 转弯惯性（队伍要求）
    this._comBase = L.comLow / 1000;
    const b = this.body;
    b.setAdditionalMassProperties(m, { x: 0, y: this._comBase, z: 0 }, { x: ixz, y: iy, z: ixz }, { x: 0, y: 0, z: 0, w: 1 }, true);
    if (force) this._vPrevCom = null;
  }

  /**
   * 前后翻 / 侧翻方向的转动惯量（绕 Rapier 质心 = 最低位质心那一点，kg·m²），随升降高度变（2026-12-06）。
   * 以前用一个固定的方块近似（≈0.26），满升时只有真实值的约 1/8：车被马达一推就快速后仰、直接翻过去，
   * 和队伍实车「满升开停只会前后摇、不会翻」对不上。DR4B 的质量其实分成两坨：底盘（马达、电池、主控，贴地）
   * 和升降顶上那一坨（爪子、滚轮马达、上层连杆），满升时两坨上下隔 1 米多 —— 惯量主要来自这段距离：
   *   两质点：I_cm = m · s(1−s) · d²（s = 顶上那坨占的比例 lift.liftMassShare，d = 两坨的高度差）
   *   d 由当前质心高度反推：H = y_底盘 + s · d（y_底盘 = lift.chassisComY），所以质心公式不变、两者自洽
   *   再加平行轴：Rapier 绕最低位质心转，真实质心高出 δ → + m·δ²
   * 满升（H = 16"）：d ≈ 1.12m（顶上那坨在 ≈1.19m，和最高伸展 1.21m 对得上），I ≈ 2.2；最低位 ≈ 0.2。
   * 有了这个，「急加速 / 急停 → 只晃不翻」由物理自己算出来，不用人为斜坡（推导见 docs/MOTOR_MODEL.md）。
   */
  _tiltInertia() {
    const rc = this.cfg.robot, L = rc.lift, m = rc.mass;
    const w = rc.startSize / 1000;
    const H = this.comHeight();
    const share = Math.min(0.9, Math.max(0.05, L.liftMassShare || 0.3));
    const yc = (L.chassisComY != null ? L.chassisComY : 70) / 1000;
    const d = Math.max(0, (H - yc) / share);
    const delta = H - L.comLow / 1000;
    const Icm = m * share * (1 - share) * d * d
      + m * (1 - share) * (w * w + 0.1 * 0.1) / 12      // 底盘本身：一块 18"×4" 的板
      + m * share * 0.3 * 0.3 / 12;                     // 顶上那坨本身：约 30cm 长
    return Icm + m * delta * delta;
  }

  /**
   * 质心偏移的等效力矩（每步施加）：真实质心 = Rapier 质心 + δ，δ = R·(0, comHeight − comLow, 0)。
   * 作用在真实质心上的重力与惯性力 F = m(g − a) 对 Rapier 质心的力矩 = δ × F。a 取上一步质心加速度（轻微平滑）。
   */
  _comOffsetTorque(dt) {
    const b = this.body;
    const m = this.cfg.robot.mass;
    const dh = this.comHeight() - this._comBase;
    b.linvel(_v); b.rotation(_q);
    const pv = this._vPrevC, aw = this._aWheel;
    // 质心加速度 = 本步车轮力产生的加速度（已知、无滞后）+ 其余外力（碰撞、地面支持力等）产生的加速度（上一步实测残差）
    let ax = aw[0], ay = aw[1], az = aw[2];
    if (this._hasPrevV) {
      // _v 是施加本步车轮冲量之后的速度；减掉本步车轮冲量 = 上一步结束时的速度
      ax += (_v.x - aw[0] * dt - pv[0]) / dt;
      ay += (_v.y - aw[1] * dt - pv[1]) / dt;
      az += (_v.z - aw[2] * dt - pv[2]) / dt;
    }
    // 加速度截断：撞击是单步内完成的速度突变，有限差分算出来的加速度能到 100+ m/s²，
    // 直接乘进等效力矩会让车被撞一下猛地抬起来（实测满升全速撞 Goal：离地 51mm、倾斜 19°）。
    // 正常开 / 急停的加速度上限是 drive.accelLimit = 4.5 m/s²，离 40 很远，
    // 所以截断不影响「满升急停会翻车」这类判定，只削掉撞击尖峰。
    const AC = COM_ACC_CLAMP;
    if (ax > AC) ax = AC; else if (ax < -AC) ax = -AC;
    if (ay > AC) ay = AC; else if (ay < -AC) ay = -AC;
    if (az > AC) az = AC; else if (az < -AC) az = -AC;
    pv[0] = _v.x; pv[1] = _v.y; pv[2] = _v.z;     // 本步施加车轮冲量后的速度（下一步的基准）
    this._hasPrevV = true;
    if (dh <= 1e-5) return;
    const qx = _q.x, qy = _q.y, qz = _q.z, qw = _q.w;
    const dx = 2 * (qx * qy - qz * qw) * dh, dy = (1 - 2 * (qx * qx + qz * qz)) * dh, dz = 2 * (qy * qz + qx * qw) * dh;
    const g = this.cfg.physics.gravity;
    const Fx = -m * ax, Fy = m * (-g - ay), Fz = -m * az;
    const tx = dy * Fz - dz * Fy, ty = dz * Fx - dx * Fz, tz = dx * Fy - dy * Fx;
    this._applyImpulse(0, 0, 0, tx * dt, ty * dt, tz * dt);
  }

  /**
   * 摇晃阻尼（2026-12-06）：车前后 / 左右晃（绕水平轴转）时，泡棉地垫被轮子压下去又弹回来、铝件和升降连杆变形，
   * 都会吃掉能量；刚体模型里没有这些，满升车晃起来会像不倒翁一样一下一下摇很久、叠上急停就翻。
   * 这里只对绕水平轴的角速度加阻尼力矩 −c·ω（不碍转向），且只在有轮子着地时加（腾空翻滚时没有地垫可吸能）。
   * c = drive.tiltDamping（N·m·s）【推测：没有实测，见 TODO_DATA】
   */
  _tiltDamping(dt) {
    const c = this.cfg.robot.drive.tiltDamping || 0;
    if (!(c > 0)) return;
    let grounded = false;
    for (const w of this.wheels) if (w.N > 0) { grounded = true; break; }
    if (!grounded) return;
    const b = this.body;
    b.angvel(_w); b.rotation(_q);
    const ux = 2 * (_q.x * _q.y - _q.z * _q.w), uy = 1 - 2 * (_q.x * _q.x + _q.z * _q.z), uz = 2 * (_q.y * _q.z + _q.x * _q.w);
    const wu = _w.x * ux + _w.y * uy + _w.z * uz;
    const hx = _w.x - wu * ux, hy = _w.y - wu * uy, hz = _w.z - wu * uz;
    // 隐式：一步最多把水平角速度减到 0（c·dt 比惯量大时也不会反向）
    const k = Math.min(1, c * dt / Math.max(1e-3, this._ixz || 0.2));
    const I = this._ixz || 0.2;
    this._applyImpulse(0, 0, 0, -hx * k * I, -hy * k * I, -hz * k * I);
  }

  /** 放到起点（GPS mm、heading °），清零速度，升降回最低、起始尺寸 */
  placeAt(gx, gy, heading, keepLift = false) {
    const yaw = headingToYaw(heading);
    const th0 = this.theta, h0 = this.liftH;
    const b = this.body;
    _t.x = gx / 1000; _t.y = 0.002; _t.z = -gy / 1000;
    b.setTranslation(_t, true);
    _rot.x = 0; _rot.y = Math.sin(yaw / 2); _rot.z = 0; _rot.w = Math.cos(yaw / 2);
    b.setRotation(_rot, true);
    _vec.x = 0; _vec.y = 0; _vec.z = 0;
    b.setLinvel(_vec, true);
    b.setAngvel(_vec, true);
    this.liftH = keepLift ? h0 : this.cfg.robot.lift.clawMin;
    this.theta = keepLift ? th0 : this.thetaMin;
    this.liftOmega = 0;
    for (const w of this.wheels) { w.N = 0; w.latAcc = 0; }
    this._hasPrevV = false;
    this._aF.fill(0);
    this.sideTarget.fill(0);
    for (const m of this.motorSt) { m.i = 0; m.pos = 0; m.hold = null; }
    this._updateLiftColliders();
    if (this.held) this._syncHeld(false);
    if (this.arms) { const A = this.cfg.robot.lift.toggleArm; this.armAngle[0] = this.armAngle[1] = A.stowDeg || 0; this.armCmd.fill(0); }
    this._syncArms(false);
  }

  /**
   * 一键扶正（队伍要求）：把车从翻倒状态切回正常可行驶 —— 位置（x / z）与朝向（heading）保留，
   * 侧倾 / 翻滚清零、速度清零、升降回最低位，抓着的元素跟着回到钩爪里。
   * 实现就是「在车现在的位置上重新放一次车」（和「车回起点」用的是同一套 placeAt）。
   */
  rightSelf() {
    this._bodyPose(_body7);
    const heading = headingFromQuat(_body7[3], _body7[4], _body7[5], _body7[6]);
    this.placeAt(_body7[0] * 1000, -_body7[2] * 1000, heading);
  }

  /** 车身倾角（°）：本体 +Y 与世界 +Y 的夹角。0 = 正着，90 = 侧躺，180 = 底朝天 */
  tiltDeg() {
    this.body.rotation(_q);
    const upY = 1 - 2 * (_q.x * _q.x + _q.z * _q.z);
    return Math.acos(Math.max(-1, Math.min(1, upY))) / DEG;
  }

  /** 底盘指令：l / r = −1..1；mode = 左右马达的控制方式（modeL + 8 × modeR，见 DRIVE_MODE；不给 = 速度模式） */
  setDrive(l, r, mode) {
    this.cmdL = Math.max(-1, Math.min(1, l || 0));
    this.cmdR = Math.max(-1, Math.min(1, r || 0));
    // 不给模式（AI、自动程序、没有代码的模拟器灵敏度模式）：转的时候速度环，指令为 0 时 brake（VEXcode 停车的默认）
    const m = mode == null || mode < 0 ? -1 : mode | 0;
    for (let i = 0; i < 2; i++) {
      const c = i ? this.cmdR : this.cmdL;
      let k = m < 0 ? (c === 0 ? DM.BRAKE : DM.VEL) : (i ? (m >> 3) & 7 : m & 7);
      if (k > DM.HOLD) k = DM.VEL;
      if (c !== 0 && k >= DM.COAST) k = DM.VEL;     // 停住的模式却给了非 0 指令（例如困难档的底盘惯性还没衰减完）→ 速度环
      this.cmdMode[i] = k;
    }
  }
  setLiftCommand(v) { v = Math.max(-1, Math.min(1, v || 0)); this.liftCmd = Math.abs(v) < 0.05 ? 0 : v; } // 带大小：灵敏度 / 自动程序可以给部分速度
  /** 钩爪开合键（边沿事件：按一下切换开 / 合）。allow = false 时只记下计数、不动作（自动阶段 / 失能时按的键不会攒到之后才生效） */
  setClawToggle(count, allow = true) {
    if (count === this.clawToggleSeen) return;
    this.clawToggleSeen = count;
    this.intakeSoft = false;
    if (allow) this.clawTarget = this.clawTarget > 0.5 ? 0 : 1;
  }
  /** 钩爪 张开 / 夹住 两个键（队伍实车：R1 张开、L1 夹住；边沿事件）。allow = false 时只记计数 */
  setClawOpenClose(openCount, closeCount, allow = true) {
    if (openCount !== this.clawOpenSeen) { this.clawOpenSeen = openCount; this.intakeSoft = false; if (allow) this.clawTarget = 1; }
    if (closeCount !== this.clawCloseSeen) { this.clawCloseSeen = closeCount; this.intakeSoft = false; if (allow) this.clawTarget = 0; }
  }
  /** B：慢慢吸取 —— 开始吸取，但滚轮按 softSpeed 慢转（边沿事件）。allow = false 时只记计数 */
  setClawSoft(count, allow = true) {
    if (count === this.clawSoftSeen) return;
    this.clawSoftSeen = count;
    this.intakeSoft = true;
    if (allow) this.clawTarget = 0;
  }
  /** 直接设置钩爪目标（自动程序用）：0 闭合 1 张开 */
  setClawTarget(v) { this.clawTarget = v <= 0 ? 0 : 1; }

  /** 松开并放下抓着的元素（车被放回起点时，元素留在原处） */
  dropHeld() {
    if (this.held) this._release();
    this.claw = 1; this.clawTarget = 1;
  }

  /** 车的最高点离地高度（mm，本体坐标）：升降托架顶部与 18" 起始尺寸取大 */
  heightMm() {
    liftNodes(this.cfg.robot.lift, this.theta, _nodes, this.cfg.robot.claw.fingerLength / 2);
    let top = Math.max(_nodes.top, this.cfg.robot.startSize);
    const A = this.cfg.robot.lift.toggleArm;
    if (A && this.arms) for (const g of this.armGeometry()) for (const e of g.ends) top = Math.max(top, e[1] * 1000 + A.rollerR);
    return top;
  }

  /** 车的任一碰撞体是否接触给定的碰撞体之一（自动阶段越线：接触对方一侧的元素） */
  touchesColliders(cols) {
    if (!this._touchCb) {
      this._touchHit = false; this._touchTarget = -1;
      this._touchMan = (m) => { for (let k = 0; k < m.numContacts(); k++) if (m.contactDist(k) <= 0.002) { this._touchHit = true; return; } };
      this._touchCb = (other) => {
        if (this._touchHit) return;
        const c = this.world.getCollider(other);
        const p = c && c.parent();
        if (p && p.handle === this.body.handle) this.world.narrowPhase.contactPair(this._touchTarget, other, this.world.bodies, this._touchMan);
      };
    }
    for (let i = 0; i < cols.length; i++) {
      this._touchHit = false;
      this._touchTarget = cols[i].handle;
      this.world.narrowPhase.contactPairsWith(this._touchTarget, this._touchCb);
      if (this._touchHit) return true;
    }
    return false;
  }

  /** 升降臂 / 钩爪是否与给定碰撞体重叠（它们和锁定元素之间没有接触对，7.4），用于越线判定 */
  liftOverlaps(cols) {
    for (let i = 0; i < cols.length; i++) {
      for (let k = 0; k < this.liftParts.length; k++) {
        const ct = this.liftParts[k].collider.contactCollider(cols[i], 0.002, _shapeCt);
        if (ct && ct.distance < 0.002) return true;
      }
    }
    return false;
  }

  // ---------- 每步：施力前 ----------
  preStep(dt) {
    const b = this.body;
    const cmdL = this.enabled ? this.cmdL : 0, cmdR = this.enabled ? this.cmdR : 0;
    this._lastDt = dt;
    if (b.isSleeping()) {
      if (cmdL === 0 && cmdR === 0 && this.liftCmd === 0 && this.claw === this.clawWant && !(this.intakeOn && !this.held) && !this.armCmd[0] && !this.armCmd[1]) {
        if (this.held) this._syncHeld(false);
        this._syncArms(false);
        return;
      }
      b.wakeUp();
    }
    this._stepLift(dt);
    this._stepClaw(dt);
    this._stepArms(dt);
    this._updateLiftColliders();                    // 子碰撞体按当前高度 / 开度更新位置
    // 施力前的速度（_driveForces 提前返回时用）
    b.linvel(_v); b.angvel(_w);
    const p = this._vPost;
    p[0] = _v.x; p[1] = _v.y; p[2] = _v.z; p[3] = _w.x; p[4] = _w.y; p[5] = _w.z;
    this._driveForces(dt, cmdL, cmdR);
    this._comOffsetTorque(dt);                      // 升降造成的质心偏移（6.3 重心）
    this._tiltDamping(dt);                          // 前后 / 左右摇晃的阻尼（地垫泡棉 + 结构变形）
    // 抓着放：夹着的东西已经对准、放到 Goal / 堆叠顶上了 → 算放进去，从钩爪上解下来（爪子先保持夹着的样子，
    // 按一下张开再开走；见 gameElements.placeHeld）。队伍 2026-12-04 要求取消，默认关（physics.stacking.placeWhileHeld）
    if (this.held && !this.held.to && this.elements && this.cfg.physics.stacking.placeWhileHeld && this.elements.placeHeld(this.held.body)) {
      this.held = null;
      this._placedHold = true;
    }
    if (this.held) this._syncHeld(true, dt);
    this._syncArms(true);
  }

  // ---------- 底盘：每个轮子的接地点单独施力（6.2） ----------
  _driveForces(dt, cmdL, cmdR) {
    const b = this.body, d = this.cfg.robot.drive;
    b.translation(_t); b.rotation(_q); b.linvel(_v); b.angvel(_w); b.worldCom(_c);
    b.effectiveWorldInvInertia(_I);
    const invM = b.invMass();
    const E = _I.elements; // [m11 m12 m13 m22 m23 m33]
    const a11 = E[0], a12 = E[1], a13 = E[2], a22 = E[3], a23 = E[4], a33 = E[5];
    quatToMat(_q, _M);
    const M = _M;
    // 本体轴（世界系）：右 = 第 0 列，后 = 第 2 列
    const rX = M[0], rY = M[3], rZ = M[6];
    // 纵向：车头方向在水平面上的投影
    let lx = -M[2], lz = -M[8];
    const ln = Math.hypot(lx, lz);
    if (ln < 1e-4) { this._aWheel.fill(0); return; } // 车几乎竖起来了：轮子不可能着地
    lx /= ln; lz /= ln;
    const sx = lz, sz = -lx;                        // 横向（水平面内，垂直于纵向）
    const R = d.wheelDiameter / 2000;

    // 1) 每个轮子：接地点、相对质心的力臂、接地点纵向速度
    let vx = _v.x, vy = _v.y, vz = _v.z, wx = _w.x, wy = _w.y, wz = _w.z;
    const sideV0 = this.sideVel;
    sideV0[0] = 0; sideV0[1] = 0;
    for (let i = 0; i < 6; i++) {
      const w = this.wheels[i];
      const cx = _t.x + M[0] * w.lx + M[1] * w.ly + M[2] * w.lz;
      const cy = _t.y + M[3] * w.lx + M[4] * w.ly + M[5] * w.lz;
      const cz = _t.z + M[6] * w.lx + M[7] * w.ly + M[8] * w.lz;
      // 轮平面内指向最下方的方向：d = -up + (up·axle)·axle
      let dx = rY * rX, dy = -1 + rY * rY, dz = rY * rZ;
      const dn = Math.hypot(dx, dy, dz) || 1;
      dx /= dn; dy /= dn; dz /= dn;
      w.rx = cx + R * dx - _c.x; w.ry = cy + R * dy - _c.y; w.rz = cz + R * dz - _c.z;
      const ux = vx + (wy * w.rz - wz * w.ry);
      const uz = vz + (wx * w.ry - wy * w.rx);
      w.vLong = ux * lx + uz * lz;
      sideV0[w.side] += w.vLong / 3;
      w.latAcc = 0;
    }

    // 2) 马达模型（V5 11W，见 v5MotorTorque）：每侧 2 个马达共同驱动 3 个轮子
    const g = d.gearDriven / d.gearDriving;          // 马达转速 / 轮转速 = 36/48；轮上扭矩 = 马达扭矩 × 36/48
    const P = v5MotorParams(d, this.stallScale, this._motorP);   // V5 主控马达多于 8 个时每个马达电流变少（见 driverCode.currentScale）
    let Jx = 0, Jy = 0, Jz = 0, Lx = 0, Ly = 0, Lz = 0; // 总冲量、总角冲量
    // 可选的人为加 / 减速度斜坡（drive.accelLimit 等，默认 0 = 关：实车没有这个，加减速全由马达、轮胎附着和翻车力矩决定）
    const vMax = P.wr / g * R;
    rampDrive(this.sideTarget, cmdL * vMax, cmdR * vMax, d, dt);
    for (let side = 0; side < 2; side++) {
      const wMotor = (sideV0[side] / R) * g;
      const tau = v5MotorTorque(this.motorSt[side], this.cmdMode[side], this.sideTarget[side] / vMax, wMotor, P, dt);
      const Fside = d.motorsPerSide * tau * g / R;
      let Nsum = 0;
      for (let i = side * 3; i < side * 3 + 3; i++) Nsum += this.wheels[i].N;
      if (Nsum <= 1e-6) continue;
      for (let i = side * 3; i < side * 3 + 3; i++) {
        const w = this.wheels[i];
        if (w.N <= 0) continue;
        let F = Fside * w.N / Nsum;                  // 同一侧轮子机械相连：按载荷分配
        const cap = w.longMu * w.N;                  // 纵向附着极限
        if (F > cap) F = cap; else if (F < -cap) F = -cap;
        // 滚动阻力
        const vr = w.vLong / 0.05;
        F -= d.rollingResistance * w.N * (vr > 1 ? 1 : vr < -1 ? -1 : vr);
        const J = F * dt;
        const jx = J * lx, jz = J * lz;
        // 作用到局部速度副本（与 Rapier applyImpulse 等价）
        const tx = w.ry * jz, ty = w.rz * jx - w.rx * jz, tz = -w.ry * jx;
        vx += jx * invM; vz += jz * invM;
        wx += a11 * tx + a12 * ty + a13 * tz;
        wy += a12 * tx + a22 * ty + a23 * tz;
        wz += a13 * tx + a23 * ty + a33 * tz;
        Jx += jx; Jz += jz; Lx += tx; Ly += ty; Lz += tz;
      }
    }

    // 3) 侧向摩擦：序贯冲量，让每个着地轮的侧向滑动速度趋于 0，受 μ·N·dt 限制
    const iters = d.frictionIterations;
    for (let it = 0; it < iters; it++) {
      for (let i = 0; i < 6; i++) {
        const w = this.wheels[i];
        if (w.N <= 0) continue;
        const ux = vx + (wy * w.rz - wz * w.ry);
        const uz = vz + (wx * w.ry - wy * w.rx);
        const vLat = ux * sx + uz * sz;
        // 有效质量：K = 1/m + (r×s)·I⁻¹(r×s)
        const cxs = w.ry * sz, cys = w.rz * sx - w.rx * sz, czs = -w.ry * sx;
        const ix = a11 * cxs + a12 * cys + a13 * czs;
        const iy = a12 * cxs + a22 * cys + a23 * czs;
        const iz = a13 * cxs + a23 * cys + a33 * czs;
        const K = invM + cxs * ix + cys * iy + czs * iz;
        if (K <= 0) continue;
        let lambda = -vLat / K;
        const maxI = w.latMu * w.N * dt;
        const old = w.latAcc;
        let acc = old + lambda;
        if (acc > maxI) acc = maxI; else if (acc < -maxI) acc = -maxI;
        lambda = acc - old;
        w.latAcc = acc;
        if (lambda === 0) continue;
        const jx = lambda * sx, jz = lambda * sz;
        vx += jx * invM; vz += jz * invM;
        wx += ix * lambda; wy += iy * lambda; wz += iz * lambda;
        Jx += jx; Jz += jz; Lx += cxs * lambda; Ly += cys * lambda; Lz += czs * lambda;
      }
    }

    // 4) 一次性把总冲量交给 Rapier（不直接设速度）
    this._applyImpulse(Jx, Jy, Jz, Lx, Ly, Lz);
    this._aWheel[0] = Jx * invM / dt; this._aWheel[1] = Jy * invM / dt; this._aWheel[2] = Jz * invM / dt;
    this.sideVel[0] = sideV0[0]; this.sideVel[1] = sideV0[1];
    // 施加完车轮冲量后的速度（用于预测本步积分后的车体位姿，让抓着的元素不滞后）
    const pv = this._vPost;
    pv[0] = vx; pv[1] = vy; pv[2] = vz; pv[3] = wx; pv[4] = wy; pv[5] = wz;
  }

  _applyImpulse(jx, jy, jz, lx, ly, lz) {
    const b = this.body;
    const raw = this._raw;
    if (raw && b.rawSet && b.rawSet.rbApplyImpulse) {
      raw.x = jx; raw.y = jy; raw.z = jz;
      b.rawSet.rbApplyImpulse(b.handle, raw, true);
      raw.x = lx; raw.y = ly; raw.z = lz;
      b.rawSet.rbApplyTorqueImpulse(b.handle, raw, true);
    } else {
      _vec.x = jx; _vec.y = jy; _vec.z = jz; b.applyImpulse(_vec, true);
      _vec.x = lx; _vec.y = ly; _vec.z = lz; b.applyTorqueImpulse(_vec, true);
    }
  }

  // ---------- 升降（6.3）：纯运动学，h 由马达模型给出的速度逐步积分 ----------
  _stepLift(dt) {
    const L = this.cfg.robot.lift;
    const span = this.thetaMax - this.thetaMin;
    const wUp = span / Math.max(0.05, L.timeUp - L.accelTime);    // 满程时间符合配置（梯形速度曲线）
    const wDown = span / Math.max(0.05, L.timeDown - L.accelTime);
    const cmd = this.enabled ? this.liftCmd : 0;
    let target = cmd > 0 ? wUp * cmd : cmd < 0 ? wDown * cmd : 0;
    const wMax = cmd >= 0 ? wUp : wDown;
    const acc = wMax / Math.max(1e-3, L.accelTime);
    const dec = cmd === 0 ? Math.max(wUp, wDown) / Math.max(1e-3, L.stopTime) : acc;
    // 接近端点时减速，正好停在端点
    const toTop = this.thetaMax - this.theta, toBot = this.theta - this.thetaMin;
    const vTop = Math.sqrt(Math.max(0, 2 * acc * toTop)), vBot = Math.sqrt(Math.max(0, 2 * acc * toBot));
    if (target > vTop) target = vTop;
    if (target < -vBot) target = -vBot;
    let w = this.liftOmega;
    const rate = (Math.abs(target) > Math.abs(w) && Math.sign(target) === Math.sign(w || target)) ? acc : dec;
    if (w < target) { w += rate * dt; if (w > target) w = target; }
    else if (w > target) { w -= rate * dt; if (w < target) w = target; }
    let th = this.theta + w * dt;
    if (th >= this.thetaMax) { th = this.thetaMax; if (w > 0) w = 0; }
    if (th <= this.thetaMin) { th = this.thetaMin; if (w < 0) w = 0; }
    // 防穿模：先用形状投射检查下一个位置会不会压进 Goal、围栏等静态物体（及锁定元素）；会就停在接触位置
    this.liftBlocked = false;
    if (th !== this.theta) {
      const f = this._liftCastFraction(this.theta, th);
      this.lastCastFrac = f;
      if (f < 1) {
        th = this.theta + (th - this.theta) * Math.max(0, f - 0.05); // 停在接触位置（留一点余量）
        w = 0;
        this.liftBlocked = true;
      }
    }
    this.liftVelY = (liftHeightFromTheta(L, th) - this.liftH) / 1000 / dt; // 钩爪竖直速度（m/s，车体坐标）
    this.theta = th;
    this.liftOmega = w;
    this.liftH = liftHeightFromTheta(L, th);
    this.updateMass(false);
  }

  // ---------- 吸取式钩爪（队伍要求 2026-10-20，替代 6.4 的「合到底判定抓取」）----------
  // clawTarget = 0 表示「吸取 + 合爪」（10-21 队伍要求：按下合爪子 = 吸取 + 合抓）：滚轮往里滚、爪子合拢；
  // 口里（两边滚轮之间）的 Pin / Cup 立刻夹住，正前方贴着滚轮的受滚轮摩擦（物理冲量）往口里卷，合拢的过程中卷进口里的也夹住；
  // 什么都没夹到就合到底（滚轮还在转）。不隔空吸东西（10-20 晚队伍要求：吸附调小、用物理）。
  // clawTarget = 1：停止吸取、爪子张开，开始张开的那一刻放下抓着的东西。
  /** 吸取开着吗 */
  get intakeOn() { return this.clawTarget === 0; }
  /**
   * 爪子现在要去的开度：夹着东西 = 刚好夹住；停止吸取 = 张开；
   * 吸取中还空着 = 张着等（claw.intakeOpen，队伍 2026-12-07 的新车：按着吸取一直往前开，碰到滚轮的就被卷进来夹住），
   * 关掉 intakeOpen 就是原来的「空着合到底」
   */
  get clawWant() {
    if (this._placedHold) return this.claw;      // 抓着放进去了：爪子停在原来夹着的口径，等按一下张开
    if (this.held) return this._gripClawMin();
    return this.clawTarget === 0 && !this.cfg.robot.claw.intakeOpen ? 0 : 1;
  }

  _stepClaw(dt) {
    const c = this.cfg.robot.claw;
    if (this.clawTarget !== 0) this._placedHold = false;
    if (this.clawTarget !== 0 && this.held) this._release();   // 停止吸取：放下，交给物理
    if (this.clawTarget === 0 && !this.held && !this._placedHold) this._tryIntake(dt);
    const want = this.clawWant;
    if (this.claw < want) this.claw = Math.min(want, this.claw + dt / c.openTime);
    else if (this.claw > want) this.claw = Math.max(want, this.claw - dt / c.closeTime);
  }

  /** 吸取区几何（钩爪坐标系，米）：滚轮中心、指尖连线、手掌平面 */
  _intakeGeom(out) {
    const C = this.cfg.robot.claw, mm = 0.001;
    const gap = (C.closedWidth + (C.openWidth - C.closedWidth) * this.claw) * mm;
    const fl = C.fingerLength * mm, ft = C.fingerThickness * mm;
    out.gapHalf = gap / 2;
    out.rollerX = gap / 2 + ft / 2;
    out.tipZ = -fl / 2 + (C.rollerDiameter || 0) * mm / 2;   // 滚轮中心所在的 z（前缘和指尖齐平）
    out.palmZ = fl / 2;
    out.rollerR = (C.rollerDiameter || 0) * mm / 2;
    out.margin = (C.intakeMargin || 0) * mm;
    out.angle = (C.intakeAngleDeg == null ? 20 : C.intakeAngleDeg) * Math.PI / 180;
    out.hy = C.grabZone.halfY * mm;
    // Pin 按最粗的地方（法兰）算：下面那个滚轮正好在法兰附近的高度
    out.pinR = Math.max(this.cfg.elements.pin.taperDiameter, this.cfg.elements.pin.flangeDiameter || 0) * mm / 2;
    out.cupR = this.cfg.elements.cup.rimDiameter * mm / 2;
    out.maxTiltCos = Math.cos((C.grabMaxTiltDeg == null ? 90 : C.grabMaxTiltDeg) * Math.PI / 180);
    out.alliance = this.alliance;
    return out;
  }

  /**
   * 吸取：已经卷进两指之间的 Pin / Cup 夹住；正前方贴着滚轮的，按滚轮表面速度施加摩擦冲量往里卷。
   * 冲量 = 质量 × (目标速度 − 当前速度) × rollerGrip，每步最多改变 rollerMaxDv（m/s）—— 软胶轮打滑，不会一下拽进来。
   */
  _tryIntake(dt) {
    const el = this.elements;
    if (!el) return;
    this._bodyPose(_body7);
    this._clawWorld(_body7, this.theta, _claw7);
    poseInv(_claw7, _inv7);
    _pulls.length = 0;
    const found = el.findIntake(_inv7, this._intakeGeom(_intakeG), _pulls);
    if (found) { this._grabFound(found); return; }
    if (!_pulls.length) return;
    const C = this.cfg.robot.claw;
    const soft = this.intakeSoft ? (C.softSpeed == null ? 0.35 : C.softSpeed) : 1;   // B：慢慢吸取
    const vs = (C.rollerSurfaceSpeed == null ? 0.5 : C.rollerSurfaceSpeed) * soft;
    const grip = C.rollerGrip == null ? 0.35 : C.rollerGrip;
    const maxDv = (C.rollerMaxDv == null ? 0.06 : C.rollerMaxDv) * soft * (dt || 1 / 120) * 120;
    this.body.linvel(_v);
    const qx = _claw7[3], qy = _claw7[4], qz = _claw7[5], qw = _claw7[6];
    for (const pl of _pulls) {
      const e = el.list[pl.idx];
      const b = e.body;
      if (!b || !b.isDynamic()) continue;            // 锁在 Goal 上 / 装填区里的不卷（直接开进去，进了两指之间就夹）
      // 钩爪坐标里的卷入方向 = 接触点滚轮表面的切向（往两指正中、往手掌）
      const dx = pl.tx, dz = pl.tz;
      // 转到世界（绕钩爪姿态旋转）
      const tx = 2 * (qy * dz), ty = 2 * (qz * dx - qx * dz), tz = 2 * (-qy * dx);
      const wx = dx + qw * tx + (qy * tz - qz * ty);
      const wz = dz + qw * tz + (qx * ty - qy * tx);
      b.linvel(_w);
      let ix = (_v.x + wx * vs - _w.x) * grip, iz = (_v.z + wz * vs - _w.z) * grip;
      const il = Math.hypot(ix, iz);
      if (il > maxDv) { ix *= maxDv / il; iz *= maxDv / il; }
      const m = b.mass();
      _vec.x = ix * m; _vec.y = 0; _vec.z = iz * m;
      b.applyImpulse(_vec, true);
      e.touched = true;
    }
  }

  /**
   * 夹着东西时爪子至少要张到多大（0 = 可以完全合上）。
   * 只影响外观：手指的碰撞体不和元素检测（6.4），合过头的话手指会从 Cup 的壳里穿过去
   * （闭合间距 38mm、Cup 直径 80mm）。夹 Pin+Cup 时按 Cup 的外径停住。
   */
  _gripClawMin() {
    const h = this.held;
    if (!h || !this.elements) return 0;
    const C = this.cfg.robot.claw, E = this.cfg.elements;
    const idxs = this.elements.bodyEls.get(h.body.handle);
    if (!idxs || !idxs.length) return 0;
    let d = 0;
    for (let i = 0; i < idxs.length; i++) {
      const e = this.elements.list[idxs[i]];
      d = Math.max(d, e.kind === 'cup' ? E.cup.rimDiameter : E.pin.diameter);
    }
    const span = (C.openWidth - C.closedWidth) / 1000;
    if (span <= 0) return 0;
    // 吸取式钩爪：夹东西的是指尖的滚轮 —— 两边滚轮内缘的间距 = 两指间距 + 指厚 − 滚轮直径，
    // 合到滚轮压进元素表面 rollerSqueeze 为止；没有滚轮的老式手指按手指内侧夹住
    let need;
    if (C.rollerDiameter > 0) need = (d - 2 * (C.rollerSqueeze || 0) - C.fingerThickness + C.rollerDiameter) / 1000;
    else need = (d + (C.gripClearance || 0)) / 1000;
    return Math.max(0, Math.min(1, (need - C.closedWidth / 1000) / span));
  }

  /** 钩爪世界位姿（夹持中心）→ out7；pred = 用预测的车体位姿 */
  _clawWorld(bodyPose7, theta, out) {
    this._clawLocal(theta, _clawLocal7);
    return poseMul(bodyPose7, _clawLocal7, out);
  }

  // 抓取判定：先看钩爪判定区；判定区里没有时（assistRadius > 0）再按「近距离吸附」半径找一圈
  // （SPEC 6.4 原本是「只有已经在判定区内才抓住，不做靠近就吸过来」；近距离吸附是队伍要求的改动）
  _tryGrab() {
    const el = this.elements;
    this.lastGrab.ok = false;
    this.lastGrab.assist = false;
    this.lastGrab.pin = -1;
    if (!el) return;
    this._bodyPose(_body7);
    this._clawWorld(_body7, this.theta, _claw7);
    poseInv(_claw7, _inv7);
    const C = this.cfg.robot.claw, z = C.grabZone;
    const found = el.findGrabbable(_inv7, z.halfX / 1000, z.halfY / 1000, z.halfZ / 1000,
      (C.assistRadius || 0) / 1000, this.alliance,
      Math.cos((C.grabMaxTiltDeg == null ? 90 : C.grabMaxTiltDeg) * Math.PI / 180));
    if (!found) return;
    this._grabFound(found);
  }

  /** 把找到的元素挂到钩爪上（吸取 / 判定区抓取共用）。调用前 _inv7 = 钩爪世界位姿的逆 */
  _grabFound(found) {
    const el = this.elements;
    this.lastGrab.pin = found.idx;
    this.lastGrab.assist = found.assist;
    const body = el.grab(found.idx);
    if (!body) return;
    // 记录被抓刚体相对钩爪的位姿（保持原来的相对位置）
    body.translation(_t); body.rotation(_q);
    _held7[0] = _t.x; _held7[1] = _t.y; _held7[2] = _t.z;
    _held7[3] = _q.x; _held7[4] = _q.y; _held7[5] = _q.z; _held7[6] = _q.w;
    const rel0 = poseMul(_inv7, _held7, new Float64Array(7));   // 扶正之前的实际相对位姿
    const rel = Float64Array.from(rel0);
    // 队伍要求：能抓的只有基本立着的（|轴线与竖直方向夹角| ≤ claw.grabMaxTiltDeg，在 findGrabbable
    // 里就已经把太斜的滤掉了），抓到之后一律扶正成垂直。做法：把元素轴从世界转到钩爪坐标系，
    // 求把它转到钩爪 +Y 的旋转，补到相对位姿的旋转上。（钩爪本身始终水平，所以「钩爪 +Y」= 垂直地面。）
    const a = el.axisOf(el.list[found.idx], _axEl);
    const q = _inv7;
    const tx = 2 * (q[4] * a.az - q[5] * a.ay), ty = 2 * (q[5] * a.ax - q[3] * a.az), tz = 2 * (q[3] * a.ay - q[4] * a.ax);
    const axl = a.ax + q[6] * tx + (q[4] * tz - q[5] * ty);
    const ayl = a.ay + q[6] * ty + (q[5] * tx - q[3] * tz);
    const azl = a.az + q[6] * tz + (q[3] * ty - q[4] * tx);
    const sgn = ayl >= 0 ? 1 : -1;                 // 保留原来朝上的那一端
    const c = quatFromTo(axl, ayl, azl, 0, sgn, 0);
    _corr7[0] = 0; _corr7[1] = 0; _corr7[2] = 0;
    _corr7[3] = c.x; _corr7[4] = c.y; _corr7[5] = c.z; _corr7[6] = c.w;
    poseMul(_corr7, rel, rel);                     // rel ← 扶正之后（poseMul 允许 out 与 b 是同一个数组）
    const to = Float64Array.from(rel);
    // 两指合拢会把夹住的东西推到两指正中（左右 x 对中），和真车一样；前后、高度保持抓到时的位置
    // （前后也拉到正中的话，贴着墙的那一摞会被硬拖着穿过旁边的 Cup，把车别歪）。
    // 吸附抓取（判定区外、近距离吸过来的）三个方向都拉到夹持中心。
    to[0] = 0;
    if (found.assist) { to[1] = 0; to[2] = 0; }
    this._lastCorrect = Math.acos(Math.min(1, Math.abs(ayl))) * 180 / Math.PI;   // 调试用：扶正前的倾角
    // 用短短的插值动画走过去（assistTime），不瞬移
    this.held = { body, rel: Float64Array.from(rel0), from: Float64Array.from(rel0), to, t: 0 };
    this.lastGrab.ok = true;
  }

  /** 当前钩爪世界位姿 → out7 */
  clawWorldNow(out) {
    this._bodyPose(_body7);
    return this._clawWorld(_body7, this.theta, out);
  }

  /** 预先把一个元素刚体挂到钩爪上（6.5 Preload）：rel 为相对钩爪的位姿 */
  attachHeld(body, rel) {
    this.held = { body, rel: Float64Array.from(rel) };
    this.claw = 0; this.clawTarget = 0;
    this._placedHold = false;
    this._syncHeld(false);
  }

  // 松开：解除挂载，物体改回动态刚体，初速度 = 松开瞬间钩爪那一点的速度（含车的平移和转动）
  _release() {
    const h = this.held;
    this.held = null;
    if (!h || !this.elements) return;
    const b = this.body;
    b.linvel(_v); b.angvel(_w); b.worldCom(_c);
    h.body.translation(_t);
    // 钩爪点速度 = v + ω × (p − com) + 升降竖直速度（车体 +Y 方向）
    const rx = _t.x - _c.x, ry = _t.y - _c.y, rz = _t.z - _c.z;
    b.rotation(_q);
    const qx = _q.x, qy = _q.y, qz = _q.z, qw = _q.w;
    const ux = 2 * (qx * qy - qz * qw), uy = 1 - 2 * (qx * qx + qz * qz), uz = 2 * (qy * qz + qx * qw);
    const vy = this.liftVelY || 0;
    _vel.x = _v.x + (_w.y * rz - _w.z * ry) + ux * vy;
    _vel.y = _v.y + (_w.z * rx - _w.x * rz) + uy * vy;
    _vel.z = _v.z + (_w.x * ry - _w.y * rx) + uz * vy;
    this.elements.release(h.body, _vel, _w);
  }

  /**
   * 让抓着的元素跟着钩爪：运动学刚体的下一位姿 = 预测的车体位姿（本步积分后） ⊗ 钩爪 ⊗ 相对位姿。
   * 预测用施加完车轮冲量后的速度，抓着时物体不抖动、不滞后。
   */
  _syncHeld(predict, dt) {
    const h = this.held;
    if (!h) return;
    // 吸附抓取：把相对位姿从实际值平滑拉到夹持位置（assistTime 秒），拉完就是普通挂载
    if (h.to) {
      h.t += dt || (1 / 120);
      const C = this.cfg.robot.claw;
      const u0 = Math.min(1, h.t / Math.max(1e-3, C.intakeTime || C.assistTime));
      const u = u0 * u0 * (3 - 2 * u0);
      for (let i = 0; i < 3; i++) h.rel[i] = h.from[i] + (h.to[i] - h.from[i]) * u;
      let ax = h.from[3], ay = h.from[4], az = h.from[5], aw = h.from[6];
      let bx = h.to[3], by = h.to[4], bz = h.to[5], bw = h.to[6];
      if (ax * bx + ay * by + az * bz + aw * bw < 0) { bx = -bx; by = -by; bz = -bz; bw = -bw; }
      const k0 = 1 - u, k1 = u;
      const qx = ax * k0 + bx * k1, qy = ay * k0 + by * k1, qz = az * k0 + bz * k1, qw = aw * k0 + bw * k1;
      const l = 1 / Math.hypot(qx, qy, qz, qw);
      h.rel[3] = qx * l; h.rel[4] = qy * l; h.rel[5] = qz * l; h.rel[6] = qw * l;
      if (u0 >= 1) h.to = null;
    }
    this._bodyPose(_body7);
    if (predict) {
      const p = this._vPost;
      this.body.worldCom(_c);
      // 位置：原点速度 = v + ω × (原点 − 质心)
      const rx = _body7[0] - _c.x, ry = _body7[1] - _c.y, rz = _body7[2] - _c.z;
      _pred7[0] = _body7[0] + (p[0] + (p[4] * rz - p[5] * ry)) * dt;
      _pred7[1] = _body7[1] + (p[1] + (p[5] * rx - p[3] * rz)) * dt;
      _pred7[2] = _body7[2] + (p[2] + (p[3] * ry - p[4] * rx)) * dt;
      // 姿态：q' = exp(ω dt / 2) ⊗ q
      const wx = p[3], wy = p[4], wz = p[5];
      const wl = Math.hypot(wx, wy, wz);
      let dx = 0, dy = 0, dz = 0, dw = 1;
      if (wl > 1e-9) { const a = wl * dt / 2, s = Math.sin(a) / wl; dx = wx * s; dy = wy * s; dz = wz * s; dw = Math.cos(a); }
      const qx = _body7[3], qy = _body7[4], qz = _body7[5], qw = _body7[6];
      _pred7[3] = dw * qx + dx * qw + dy * qz - dz * qy;
      _pred7[4] = dw * qy - dx * qz + dy * qw + dz * qx;
      _pred7[5] = dw * qz + dx * qy - dy * qx + dz * qw;
      _pred7[6] = dw * qw - dx * qx - dy * qy - dz * qz;
      this._clawWorld(_pred7, this.theta, _claw7);
    } else {
      this._clawWorld(_body7, this.theta, _claw7);
    }
    // 握持力有限（队伍要求：快速转向时 Pin / Cup 会从爪子里甩出去；B 慢慢吸取时抓得更牢）：
    //   抓着的东西要跟着钩爪走，需要的向心加速度 = ω²·r，超过 slipAccel 就脱离、按物理飞出去。
    if (!h.to) {
      this.body.angvel(_w);
      const wm = Math.hypot(_w.x, _w.y, _w.z);
      const rr = (this.cfg.robot.startSize / 2 + (this.cfg.robot.lift.clawReach || 0)) / 1000;
      const C = this.cfg.robot.claw;
      const lim = (C.slipAccel == null ? 8 : C.slipAccel) * (this.intakeSoft ? (C.softHold || 1.8) : 1);
      if (wm * wm * rr > lim) { this._release(); return; }
    }
    poseMul(_claw7, h.rel, _held7);
    _vec.x = _held7[0]; _vec.y = _held7[1]; _vec.z = _held7[2];
    _rot.x = _held7[3]; _rot.y = _held7[4]; _rot.z = _held7[5]; _rot.w = _held7[6];
    if (predict) {
      h.body.setNextKinematicTranslation(_vec);
      h.body.setNextKinematicRotation(_rot);
    } else {
      h.body.setTranslation(_vec, true);
      h.body.setRotation(_rot, true);
    }
  }

  // ---------- 每步：物理步之后 ----------
  postStep(dt) {
    // 读取每个轮子的法向载荷（上一步接触冲量 / dt），供下一步的附着极限使用
    const b = this.body;
    if (b.isSleeping()) { this._swayPrevV = null; this._decaySway(dt); return; }
    this._stepSway(dt);
    this._dtCur = dt;
    for (let i = 0; i < 6; i++) {
      this._wi = i;
      this._acc = 0;
      this.world.narrowPhase.contactPairsWith(this.wheels[i].collider.handle, this._pairCb);
      this.wheels[i].N = this._acc / dt * this.loadScale;
    }
  }

  /**
   * 限速（防「卡了模型被卡飞」）。车是单个刚体、每个轮子单独施力，抓取口又伸到车头外面将近 300mm；
   * 一旦某个碰撞体嵌进静态几何（Goal / Loader / 围栏），穿透修正会以很大的力臂猛地推一下，
   * 表现出来就是车突然飞出去。正常开最多 1.15 m/s、原地转最快约 8 rad/s，
   * 所以把上限设在远高于正常值的位置，只会削掉异常弹飞，平时手感不受影响。
   */
  clampMotion() {
    const b = this.body;
    if (b.isSleeping()) return;
    b.linvel(_v);
    const s2 = _v.x * _v.x + _v.y * _v.y + _v.z * _v.z;
    if (s2 > MAX_SPEED * MAX_SPEED) {
      const k = MAX_SPEED / Math.sqrt(s2);
      _v.x *= k; _v.y *= k; _v.z *= k;
      b.setLinvel(_v, true);
    }
    b.angvel(_w);
    const w2 = _w.x * _w.x + _w.y * _w.y + _w.z * _w.z;
    if (w2 > MAX_SPIN * MAX_SPIN) {
      const k = MAX_SPIN / Math.sqrt(w2);
      _w.x *= k; _w.y *= k; _w.z *= k;
      b.setAngvel(_w, true);
    }
  }

  /** 车掉出场地了（钻进地面以下 / 飞出围栏很远）——返回 true 时调用方应该把车放回起点 */
  fellOut() {
    const b = this.body;
    b.translation(_t);
    if (_t.y < -0.25) return true;
    const lim = this.cfg.field.inner / 1000 + 1.5;
    return Math.abs(_t.x) > lim || Math.abs(_t.z) > lim;
  }

  /** 写入快照头部的机器人块 */
  writeState(f, o) {
    const b = this.body;
    b.translation(_t); b.rotation(_q); b.linvel(_v); b.angvel(_w);
    f[o + 0] = this.liftH;
    f[o + 1] = this.claw;
    f[o + 2] = this.theta;
    f[o + 3] = Math.hypot(_v.x, _v.z);
    f[o + 4] = headingFromQuat(_q.x, _q.y, _q.z, _q.w);
    f[o + 5] = _t.x * 1000;
    f[o + 6] = -_t.z * 1000;
    f[o + 7] = -_w.y / DEG;
    f[o + 8] = this.sideVel[0];
    f[o + 9] = this.sideVel[1];
    f[o + 10] = this.footprint();
    const heldEls = this.held && this.elements ? this.elements.bodyEls.get(this.held.body.handle) : null;
    f[o + 11] = heldEls ? heldEls.length : 0;
    // 车身倾角（°）：本体 +Y 与世界 +Y 的夹角（一键扶正的判定也用它）
    f[o + 12] = this.tiltDeg();
    f[o + 13] = (this.sway || 0) * 1000;         // 升降左右晃动：爪子处偏移（mm），外观用
    // 电机声音用：驾驶指令大小、钩爪竖直速度
    f[o + 14] = this.enabled ? (Math.abs(this.cmdL) + Math.abs(this.cmdR)) / 2 : 0;
    f[o + 15] = this.liftVelY || 0;
  }

  /**
   * 撞散检测用：正在运动的升降部件和抓着的元素的碰撞体及其世界速度（车体速度 + 升降竖直速度），写入 this.impact。
   * 返回个数；车和升降都没动时返回 0。
   */
  impactParts() {
    const b = this.body;
    b.linvel(_v); b.angvel(_w);
    const lv = this.liftVelY;
    if (_v.x * _v.x + _v.y * _v.y + _v.z * _v.z < 0.0009 && _w.x * _w.x + _w.y * _w.y + _w.z * _w.z < 0.01 && Math.abs(lv) < 0.01) return 0;
    b.rotation(_q); b.worldCom(_ic);
    const qx = _q.x, qy = _q.y, qz = _q.z, qw = _q.w;
    this._iux = 2 * (qx * qy - qz * qw) * lv; this._iuy = (1 - 2 * (qx * qx + qz * qz)) * lv; this._iuz = 2 * (qy * qz + qx * qw) * lv;
    this._impN = 0;
    for (let i = 0; i < this.liftParts.length; i++) if (this.liftParts[i].cast) this._impactAdd(this.liftParts[i].collider);
    if (this.held && this.elements) {
      const cols = this.elements.bodyColliders(this.held.body);
      for (let i = 0; i < cols.length; i++) this._impactAdd(cols[i]);
    }
    return this._impN;
  }

  // 碰撞体中心处的速度 = v + ω × (p − 质心) + 升降竖直速度
  _impactAdd(c) {
    c.translation(_ip);
    const rx = _ip.x - _ic.x, ry = _ip.y - _ic.y, rz = _ip.z - _ic.z;
    const out = this.impact;
    if (this._impN >= out.length) out.push({ collider: null, vx: 0, vy: 0, vz: 0 });
    const o = out[this._impN++];
    o.collider = c;
    o.vx = _v.x + (_w.y * rz - _w.z * ry) + this._iux;
    o.vy = _v.y + (_w.z * rx - _w.x * rz) + this._iuy;
    o.vz = _v.z + (_w.x * ry - _w.y * rx) + this._iuz;
  }

  /** 水平投影多边形（GPS mm，写入 px/py，返回点数）：底盘矩形 + 升降前伸（5.5「车的任何部分」） */
  footprintPolygon(px, py) {
    const b = this.body;
    b.translation(_t); b.rotation(_q);
    quatToMat(_q, _M);
    const halfWid = this.cfg.robot.chassis.width / 2000;      // 左右半宽（收窄过）
    const halfLen = this.cfg.robot.startSize / 2000;          // 前后半长
    liftNodes(this.cfg.robot.lift, this.theta, _nodes, this.cfg.robot.claw.fingerLength / 2);
    let front = Math.min(-halfLen, _nodes.front / 1000);
    let back = this.flipper ? Math.max(halfLen, _nodes.az / 1000 + this.flipper.rearZ) : halfLen;   // 斜铝件伸出车尾
    let hw = halfWid;
    const FR = this.cfg.robot.chassis.frontRollers;
    if (FR) hw = Math.max(hw, FR.outer / 1000);                 // 前角导向轮比底盘宽一点
    // 翻 Toggle 的转臂：两头胶轮伸到哪儿，水平投影就包到哪儿（转下去时会伸出车尾 / 车侧）
    const A = this.cfg.robot.lift.toggleArm;
    if (A && this.arms) {
      const rr = A.rollerR / 1000;
      for (const g of this.armGeometry()) for (const e of g.ends) {
        hw = Math.max(hw, Math.abs(e[0]) + rr);
        back = Math.max(back, e[2] + rr); front = Math.min(front, e[2] - rr);
      }
    }
    _fpx[0] = -hw; _fpx[1] = hw; _fpx[2] = hw; _fpx[3] = -hw;
    _fpz[0] = front; _fpz[1] = front; _fpz[2] = back; _fpz[3] = back;
    for (let i = 0; i < 4; i++) {
      const lx = _fpx[i], lz = _fpz[i];
      px[i] = (_t.x + _M[0] * lx + _M[2] * lz) * 1000;
      py[i] = -(_t.z + _M[6] * lx + _M[8] * lz) * 1000;
    }
    return 4;
  }

  /** 车是否接触围栏（12.4 AWP 第 3 条）：围栏碰撞体与本车任一碰撞体有接触点（距离 ≤ 3mm） */
  touchingPerimeter(walls) {
    if (!walls || !walls.length) return false;
    this._touchP = false;
    for (let i = 0; i < walls.length; i++) {
      this._perimWall = walls[i].handle;
      this.world.narrowPhase.contactPairsWith(this._perimWall, this._perimCb);
      if (this._touchP) return true;
    }
    return false;
  }

  /** 当前水平投影的最大边长（mm）：底盘（前后 18" / 左右 chassis.width）与升降前伸量取包络（调试面板显示，不判违规） */
  footprint() {
    const L = this.cfg.robot.lift;
    liftNodes(L, this.theta, _nodes, this.cfg.robot.claw.fingerLength / 2);
    const halfLen = this.cfg.robot.startSize / 2;
    const front = Math.min(-halfLen, _nodes.front);
    let back = Math.max(halfLen, _nodes.cz + 20);
    if (this.flipper) back = Math.max(back, _nodes.az + this.flipper.rearZ * 1000);   // 斜铝件伸出车尾
    return Math.max(back - front, this.cfg.robot.chassis.width);
  }

  // ---------- 调试 ----------
  debugImpulse(p, j) {
    const b = this.body;
    b.translation(_t); b.rotation(_q);
    quatToMat(_q, _M);
    const M = _M;
    const px = _t.x + M[0] * p[0] + M[1] * p[1] + M[2] * p[2];
    const py = _t.y + M[3] * p[0] + M[4] * p[1] + M[5] * p[2];
    const pz = _t.z + M[6] * p[0] + M[7] * p[1] + M[8] * p[2];
    const jx = M[0] * j[0] + M[1] * j[1] + M[2] * j[2];
    const jy = M[3] * j[0] + M[4] * j[1] + M[5] * j[2];
    const jz = M[6] * j[0] + M[7] * j[1] + M[8] * j[2];
    b.wakeUp();
    b.applyImpulseAtPoint({ x: jx, y: jy, z: jz }, { x: px, y: py, z: pz }, true);
  }

  debugState() {
    const b = this.body;
    const t = b.translation(), q = b.rotation(), v = b.linvel(), w = b.angvel();
    return {
      pos: [t.x, t.y, t.z], quat: [q.x, q.y, q.z, q.w], linvel: [v.x, v.y, v.z], angvel: [w.x, w.y, w.z],
      heading: headingFromQuat(q.x, q.y, q.z, q.w), mass: b.mass(), com: b.worldCom(),
      wheelN: this.wheels.map((w2) => +w2.N.toFixed(2)), sideVel: [...this.sideVel],
      liftH: this.liftH, theta: this.theta, claw: this.claw, sleeping: b.isSleeping(),
      cmd: [this.cmdL, this.cmdR], enabled: this.enabled,
      liftBlocked: this.liftBlocked, lastCastFrac: this.lastCastFrac,
    };
  }
}

// ================= 主线程侧：外观 =================

// 中间一对齿轮的齿数（外观）；二级那个错开半个齿，两个齿轮的齿正好咬在一起
const GEAR_TEETH = 40;

/**
 * 建机器人外观。THREE 由调用方注入。返回 { group, update(liftH, claw), dispose() }。
 * 连杆按真实几何（两级 DR4B）画出来，由高度 h 用正向运动学摆放。
 *
 * 外观按 VEX V5 官方零件的样子画（js/vexParts.js）：铝件 / 钢件带 1/2" 方孔、V5 智能马达（绿色齿轮盒）、
 * 3.25" 全向轮（两排交错滚子）和胶轮（胎纹 + 辐条轮毂）、带齿的高强度齿轮、V5 主控触摸屏、结构件上的螺丝。
 * **每个零件的外形尺寸和位置都和原来一样**（和碰撞体一一对应，见 chassisParts / _buildLiftColliders），只换了外貌：
 * 螺丝头、固定杆侧面的马达端面是零厚度的贴花，一点不凸出。
 *
 * 渲染优化（draw call 20 次左右）：
 *   - 不会动的（底盘、轮子、主控）放进 staticGroup，按材质合并成几个网格；
 *   - 跟着托架整体平移的（托架、立板、连接件、前伸臂、腕部、手掌）放进 carrGroup，
 *     跟着一级末端平移的（连接处竖板 + 横梁）放进 jointGroup，各自合并后整组移动；
 *   - 成组重复、但各自绕自己的枢轴转的（连杆、齿轮、轮毂、关节马达、手指）用 InstancedMesh，每帧只改实例矩阵；
 *   - 方孔是贴图（铝件、钢件各一个材质），马达等多色塑料件用顶点色，都不额外加 draw call；
 *     贴花（螺丝头等）每组合成一个网格，不投影。
 */
/**
 * V 形对位板的外观（白板，局部坐标同碰撞盒：x 沿板长、y 高、z 板厚，中心在原点）：
 * 顶点那头满高，上沿在后 60% 顺着弧线收到 45% 高，开口端倒圆角；一排三个减重孔。
 * apexAtPlusX：顶点在 +x 那头（左边那片板，见 chassisParts 的 rotY）
 */
function guidePlateGeo(THREE, half, apexAtPlusX) {
  const hl = half[0], hh = half[1], ht = half[2];
  const sh = new THREE.Shape();
  // u：离顶点的距离（0 … 2hl），画的时候顶点在 −x
  const X = (u) => u - hl;
  const low = -hh + 0.45 * 2 * hh, r = Math.min(0.008, (low + hh) / 2);
  sh.moveTo(X(0), -hh);
  sh.lineTo(X(2 * hl - r), -hh);
  sh.quadraticCurveTo(X(2 * hl), -hh, X(2 * hl), -hh + r);
  sh.lineTo(X(2 * hl), low - r);
  sh.quadraticCurveTo(X(2 * hl), low, X(2 * hl - r), low);
  sh.bezierCurveTo(X(1.4 * hl), low, X(1.05 * hl), hh, X(0.65 * hl), hh);
  sh.lineTo(X(0), hh);
  sh.lineTo(X(0), -hh);
  const hr = Math.min(0.0055, hh * 0.3);
  for (const f of [0.18, 0.42, 0.66]) {
    const hole = new THREE.Path();
    hole.absarc(X(f * 2 * hl), -hh * 0.15, hr * (f > 0.6 ? 0.8 : 1), 0, Math.PI * 2, true);
    sh.holes.push(hole);
  }
  const geo = new THREE.ExtrudeGeometry(sh, { depth: ht * 2, bevelEnabled: true, bevelThickness: ht * 0.25, bevelSize: ht * 0.25, bevelSegments: 1, curveSegments: 10 });
  geo.translate(0, 0, -ht);
  if (apexAtPlusX) geo.rotateY(Math.PI);
  return geo;
}

function createRobotView(THREE, rc, alliance = 'red') {
  const group = new THREE.Group();
  group.name = 'robot';
  const mm = 0.001;
  const d = rc.drive, L = rc.lift;
  const CASC = L.type === 'cascade';                 // Cascade 车型（SPEC 6.3b）：升降换成级联桅杆，其余同 DR4B
  const holes = VP.holeTexture(THREE);
  // VEX 铝件（阳极氧化银）、钢件（镀锌灰）：带 1/2" 方孔贴图（方孔让远看平均暗一点，底色比原来稍亮来补）
  const alu = new THREE.MeshStandardMaterial({ color: 0xd3d6db, metalness: 0.55, roughness: 0.4, map: holes });
  const steel = new THREE.MeshStandardMaterial({ color: 0x8a9098, metalness: 0.6, roughness: 0.4, map: holes });
  const black = new THREE.MeshStandardMaterial({ color: 0x1b1c1f, roughness: 0.7 });
  // V 形对位板：白色聚碳酸酯 / HDPE 板（队伍照片里那种），不透明、微亮
  const polyMat = new THREE.MeshStandardMaterial({ color: 0xf1f1ec, roughness: 0.42, metalness: 0 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.9 });
  const omniMat = new THREE.MeshStandardMaterial({ color: 0x3c3f45, roughness: 0.6 });
  const accent = new THREE.MeshStandardMaterial({ color: alliance === 'blue' ? 0x2a55d4 : 0xd42a2a, roughness: 0.5, map: holes });
  const plastic = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.05 });   // V5 马达等多色塑料件（顶点色）
  const gearMat = new THREE.MeshStandardMaterial({ color: 0x868b93, roughness: 0.5, metalness: 0.1 });        // 高强度齿轮（灰色塑料）
  // 贴花（螺丝头、马达端面）：零厚度、顶点色，深度偏移让它画在所贴的表面前面
  const decalMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.3, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  // 连接处竖板和连杆贴在同一个平面上（面重合）：竖板带一点深度偏移画在前面，重合的地方不闪烁（比贴花的偏移小）
  const plateMat = steel.clone();
  plateMat.polygonOffset = true; plateMat.polygonOffsetFactor = -1; plateMat.polygonOffsetUnits = -1;
  // 固定杆（杆 + 枢轴马达的包络盒）：升降在中低位时，二级末端的关节马达正好在盒子里、端面和盒子外侧面重合 ——
  // 固定杆往后推一点深度，重合的地方稳定显示马达端面，不闪烁
  const towerMat = alu.clone();
  towerMat.polygonOffset = true; towerMat.polygonOffsetFactor = 1; towerMat.polygonOffsetUnits = 2;
  const screenTex = VP.brainScreenTexture(THREE);
  const screenMat = new THREE.MeshStandardMaterial({ map: screenTex, emissive: 0xffffff, emissiveMap: screenTex, emissiveIntensity: 0.45, roughness: 0.25 });
  const add = (geo, mat, x, y, z, parent) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true; m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  const inst = (geo, mat, n, name) => {
    const m = new THREE.InstancedMesh(geo, mat, n);
    m.castShadow = true; m.receiveShadow = true;
    m.frustumCulled = false;
    m.name = 'robot-' + name;
    group.add(m);
    return m;
  };
  // 贴花：每个组收集起来合成一个网格（不投影：贴在表面上，影子就是那个表面的）
  const decalList = new Map();
  const decal = (parent, geo) => {
    if (!decalList.has(parent)) decalList.set(parent, []);
    decalList.get(parent).push({ geo });
  };
  const screw = (parent, at, axis, sign) => decal(parent, VP.screwHead(THREE, at, axis, sign));
  const flushDecals = () => {
    for (const [parent, geos] of decalList) add(mergeGeometries(THREE, geos), decalMat, 0, 0, 0, parent).castShadow = false;
    decalList.clear();
  };
  const rows = VP.holeRows;
  const pick = (w, i) => { const r = rows(w); return r[i < 0 ? r.length + i : i]; };   // 第 i 排孔（负数从另一头数）的中心

  // ---- 底盘：一块块都来自 chassisParts(rc)（碰撞体用的是同一份数据，改尺寸只改那一处），外观换成带方孔的 VEX 铝件 ----
  const staticGroup = new THREE.Group();
  group.add(staticGroup);
  const mats = { alu, steel, black };
  const parts = chassisParts(rc);
  for (const p of parts) {
    if (p.name === 'brain') {
      // 主控（V5 Brain）：黑盒子 + 顶面触摸屏 + 后沿一条队色饰条（碰撞体是两者的包络）
      add(new THREE.BoxGeometry(0.11, 0.03, 0.07), black, p.at[0], p.at[1] - 0.002, p.at[2], staticGroup);
      const scr = new THREE.PlaneGeometry(0.094, 0.046);
      scr.rotateX(-Math.PI / 2);
      add(scr, screenMat, p.at[0], p.at[1] + 0.0132, p.at[2] - 0.0095, staticGroup).castShadow = false;
      add(VP.flatUV(new THREE.BoxGeometry(0.11, 0.004, 0.012), VP.PLAIN), accent, p.at[0], p.at[1] + 0.015, p.at[2] + 0.025, staticGroup).castShadow = false;
      continue;
    }
    if (p.mat === 'poly') {
      // V 形对位板（队伍照片的样子）：白板，靠顶点那段满高，往开口那头上沿顺着一条弧线收低、端头倒圆角，
      // 中间一排减重圆孔。外形都在碰撞盒（half）以内
      const m = add(guidePlateGeo(THREE, p.half, p.at[0] < 0), polyMat, p.at[0], p.at[1], p.at[2], staticGroup);
      m.rotation.y = p.rotY || 0;
      continue;
    }
    if (p.name === 'guideStandoff') {
      add(new THREE.CylinderGeometry(p.half[0], p.half[0], p.half[1] * 2, 6), steel, p.at[0], p.at[1], p.at[2], staticGroup);
      continue;
    }
    const mat = p.name === 'tower' ? towerMat : mats[p.mat] || alu;
    add(VP.channelBox(THREE, p.half[0] * 2, p.half[1] * 2, p.half[2] * 2), mat, p.at[0], p.at[1], p.at[2], staticGroup);
  }
  // 螺丝：侧梁和固定杆、横梁连接的地方，都打在方孔的位置上
  const part = (name, side) => parts.find((q) => q.name === name && (side === undefined || Math.sign(q.at[0]) === side));
  const towerZ = (CASC ? L.mastZ : L.towerZ) * mm, tx0 = (CASC ? 0 : L.towerX) * mm;
  for (const s of [-1, 1]) {
    const ro = part('railOuter', s), ri = part('railInner', s), tw = part('tower', s);
    const len = ro.half[2] * 2, hy = ro.half[1] * 2;
    const nearest = (z) => rows(len).reduce((b, v) => (Math.abs(v - z) < Math.abs(b - z) ? v : b));
    const zs = [pick(len, 0), nearest(towerZ), nearest(0.0001), nearest(-0.0001), nearest(part('backBeam').at[2]), pick(len, -1)];
    zs.forEach((z, i) => screw(staticGroup, [ro.at[0] + s * ro.half[0], ro.at[1] + pick(hy, i % 2 ? 1 : -2), z], 'x', s));
    for (const z of zs.slice(2, 5)) screw(staticGroup, [ri.at[0] - s * ri.half[0], ri.at[1] + pick(hy, 3), z], 'x', -s);
    if (!tw) continue;                                 // Cascade：没有固定杆
    // 固定杆：外侧面底部两颗、马达下面两颗；内侧面底部两颗
    const th = tw.half[1] * 2, tzw = tw.half[2] * 2;
    const yBot = tw.at[1] + pick(th, 0), yTop = tw.at[1] + pick(th, -7);
    for (const dz of [pick(tzw, 0), pick(tzw, -1)]) {
      screw(staticGroup, [tw.at[0] + s * tw.half[0], yBot, tw.at[2] + dz], 'x', s);
      screw(staticGroup, [tw.at[0] + s * tw.half[0], yTop, tw.at[2] + dz], 'x', s);
      screw(staticGroup, [tw.at[0] - s * tw.half[0], yBot, tw.at[2] + dz], 'x', -s);
    }
    // 固定杆枢轴上的关节马达整个在固定杆的包络盒里，盒子外侧面就是马达的输出端面：只画贴在那里的端面（贴花）。
    // 马达机身在盒子里看不见，不画 —— 画了的话机身端面和盒子侧面重合，会闪烁
    const face = VP.v5MotorFace(THREE, JOINT_MOTOR_R).rotateZ(-s * Math.PI / 2);   // 端面朝车外
    decal(staticGroup, face.translate(s * (tx0 + BAR_PLANE_OFF + JOINT_MOTOR_T / 2), L.pivotHeight * mm, towerZ));
  }
  for (const name of ['backBeam', 'midBeam']) {
    const b = part(name), w = b.half[0] * 2, dz = b.half[2] * 2;
    for (const x of [pick(w, 0), pick(w, -1)]) for (const z of name === 'backBeam' ? [pick(dz, 0), pick(dz, -1)] : [pick(dz, 1)]) {
      screw(staticGroup, [b.at[0] + x, b.at[1] + b.half[1], b.at[2] + z], 'y', 1);
    }
  }
  flushDecals();

  // ---- 轮子：3.25" 胶轮（中间）和 3.25" 全向轮（前后），外沿都正好是原来的轮子半径、宽度不变 ----
  const wr = d.wheelDiameter / 2 * mm, ww = d.wheelWidth * mm;
  const tx = d.trackWidth / 2 * mm, tz = d.wheelBase / 2 * mm;
  const tireGeo = VP.tractionTire(THREE, wr, 0.027, ww);
  const tireHubGeo = VP.spokedDisc(THREE, 0.027, 0.02, 5, 0.0045, 0.0165);
  const bossGeo = VP.flatUV(new THREE.CylinderGeometry(0.008, 0.008, ww * 1.05, 16).rotateZ(Math.PI / 2), VP.PLAIN);
  const omniCoreGeo = VP.spokedDisc(THREE, 0.026, 0.02, 6, 0.004, 0.016);
  // 两排滚子横向盖到 ±11.4mm：和原来全向轮的宽度（轮宽 × 0.9）一样
  const rollerGeo = VP.omniRollers(THREE, wr, 0.007, 0.0047, 0.019, 8);
  const omniBossGeo = VP.flatUV(new THREE.CylinderGeometry(0.006, 0.006, 0.022, 14).rotateZ(Math.PI / 2), VP.PLAIN);
  for (const s of [-1, 1]) {
    for (const z of [-tz, 0, tz]) {
      const x = s * tx;
      if (z === 0) {
        add(tireGeo, rubber, x, wr, z, staticGroup);
        add(tireHubGeo, omniMat, x, wr, z, staticGroup);
        add(bossGeo, steel, x, wr, z, staticGroup);
      } else {
        add(omniCoreGeo, omniMat, x, wr, z, staticGroup);
        add(rollerGeo, rubber, x, wr, z, staticGroup);
        add(omniBossGeo, steel, x, wr, z, staticGroup);
      }
    }
  }
  mergeByMaterial(THREE, staticGroup, 'robot-static');

  const C = rc.claw;
  const fl = C.fingerLength * mm, fh = C.fingerHeight * mm, ft = C.fingerThickness * mm;
  // DR4B 的连杆 / 齿轮段 / 托架（Cascade 车型没有这些，见下面 buildCascadeView）
  let jointGroup = null, bars1 = null, bars2 = null, barScrews = null, gears = null, gearHubs = null, carrGroup = null;
  let sp = 0, bar1Len = 0, bar2Len = 0;
  if (!CASC) {
    // ---- 一级 / 二级结构的连接处（队伍要求）：每侧两块竖板 + 一根横梁，整组跟着一级末端（齿轮段）平移 ----
    // 竖板分别贴在两根下连杆、两根上连杆所在的平面上，从最下面一根连杆的末端连到最上面一根连杆的枢轴（尺寸见 jointPlate）
    const bt = 0.012;
    sp = L.barSpacing * mm;
    jointGroup = new THREE.Group();
    group.add(jointGroup);
    const jp = jointPlate(L), plateH = jp.half[1] * 2, plateD = jp.half[2] * 2;
    const plateGeo = VP.channelBox(THREE, jp.half[0] * 2, plateH, plateD);
    for (const s of [-1, 1]) {
      for (const k of [0, 1]) add(plateGeo, plateMat, s * (tx0 + (k === 0 ? BAR_PLANE_OFF : -BAR_PLANE_OFF)), jp.dy, 0, jointGroup);
    }
    // 横梁（队伍要求）：上下两根细梁，贴着竖板的上沿和下沿（尺寸见 jointBeams）
    for (const b of jointBeams(L)) add(VP.channelBox(THREE, b.half[0] * 2, b.half[1] * 2, b.half[2] * 2), alu, 0, b.y, 0, jointGroup);
    // 竖板外侧面：最上、最下一排孔各两颗螺丝
    for (const s of [-1, 1]) for (const k of [0, 1]) {
      const x = s * (tx0 + (k === 0 ? BAR_PLANE_OFF : -BAR_PLANE_OFF)) + s * jp.half[0];
      for (const y of [pick(plateH, 0), pick(plateH, -1)]) for (const z of [pick(plateD, 1), pick(plateD, -2)]) screw(jointGroup, [x, jp.dy + y, z], 'x', s);
    }
    // 翻 Toggle 的铝件（队伍要求，尺寸见 flipperBar）：贴在外侧竖板外面，根部两排孔各两颗螺丝穿过竖板
    const fb = flipperBar(rc);
    if (fb) {
      const fGeo = VP.channelBox(THREE, fb.half[0] * 2, fb.half[1] * 2, fb.half[2] * 2);
      const c = Math.cos(fb.rx), sn = Math.sin(fb.rx);
      const along = rows(fb.half[2] * 2), across = rows(fb.half[1] * 2);
      for (const s of [-1, 1]) {
        add(fGeo, alu, s * fb.x, fb.y, fb.z, jointGroup).rotation.x = fb.rx;
        for (const zz of along.slice(0, 2)) for (const yy of across) {
          screw(jointGroup, [s * (fb.x + fb.half[0]), fb.y + yy * c - zz * sn, fb.z + yy * sn + zz * c], 'x', s);
        }
      }
    }
    flushDecals();
    mergeByMaterial(THREE, jointGroup, 'robot-joint');

    // ---- 两级连杆（DR4B：一级向后 → 中间齿轮段 → 二级向前，反向折叠）：带方孔的铝方管，两端枢轴有螺丝 ----
    bar1Len = L.bar1Length * mm; bar2Len = L.bar2Length * mm;
    // 枢轴在原点，dir = +1 向后（+Z）/ −1 向前（−Z）伸出
    const barGeo = (len, dir) => VP.channelBox(THREE, bt, bt * 1.6, len + 0.02).translate(0, 0, dir * len / 2);
    bars1 = inst(barGeo(bar1Len, 1), alu, 4, 'bars1');  // 实例顺序：s = -1 的 k = 0、1，s = +1 的 k = 0、1
    bars2 = inst(barGeo(bar2Len, -1), alu, 4, 'bars2');
    // 连杆两端枢轴的螺丝（两个侧面各一颗，贴花）：每根杆两个实例（枢轴端、另一端）。0–7 = 一级，8–15 = 二级
    const screwPair = mergeGeometries(THREE, [-1, 1].map((sx) => ({ geo: VP.screwHead(THREE, [sx * bt / 2, 0, 0], 'x', sx) })));
    barScrews = inst(screwPair, decalMat, 16, 'bar-screws');
    barScrews.castShadow = false;
    // 中间一对反向齿轮（队伍说明里的 Gear Drive）：在垂直距离 gearOffset 里啮合，把一级运动反向传给二级。
    // 齿顶半径 = 原来的圆盘半径 gearOffset/2，两个齿轮的齿顶正好相切、齿对着齿槽。实例 0、1 = 齿轮 A（左、右），2、3 = 齿轮 B（左、右）
    gears = inst(VP.vexGear(THREE, L.gearRadius * mm, GEAR_DISC_T, GEAR_TEETH), gearMat, 4, 'gears');
    // 齿轮段的轮毂（黑色塑料套，两端面中间是方形轴孔）
    gearHubs = inst(VP.hubSpacer(THREE, wr * 0.55, ww * 1.05), plastic, 4, 'gear-hubs');

    // ---- 末端爪子（装在二级末端，全程保持水平）：托架上的零件整组跟着 (cy, cz) 平移 ----
    const clawDrop = L.clawDrop * mm, clawReach = (L.clawReach || 0) * mm;
    const palmDz = -clawReach + fl / 2;           // 手掌平面相对托架（二级末端）的 z：palmZ − cz
    carrGroup = new THREE.Group();
    group.add(carrGroup);
    const couplerGeo = VP.channelBox(THREE, bt * 1.4, sp + 0.03, 0.03);
    for (const s of [-1, 1]) add(couplerGeo, steel, s * tx0, -sp / 2, 0, carrGroup);          // 二级末端连接件
    // 托架：两侧立板（夹住二级连杆的前端）+ 交叉斜撑（队伍要求：原来的横梁去掉，改成一个叉叉，尺寸见 carriageBrace）
    add(VP.channelBox(THREE, 0.008, 0.055, 0.035), steel, -tx0 - BAR_PLANE_OFF, 0, 0, carrGroup);
    add(VP.channelBox(THREE, 0.008, 0.055, 0.035), steel, tx0 + BAR_PLANE_OFF, 0, 0, carrGroup);
    const br = carriageBrace(rc);
    const braceGeo = VP.channelBox(THREE, br.half[0] * 2, br.half[1] * 2, br.half[2] * 2);
    for (const k of [0, 1]) add(braceGeo, alu, 0, br.y, br.z[k], carrGroup).rotation.z = k === 0 ? -br.ang : br.ang;
    // 前伸臂：从斜撑交叉点往前伸到手腕马达背面
    add(VP.channelBox(THREE, br.arm.half[0] * 2, br.arm.half[1] * 2, br.arm.half[2] * 2), alu, 0, br.y, br.arm.z, carrGroup);
    // 腕部：一个 V5 马达（输出面朝 +X：绿色齿轮盒）+ 端盖，连接前伸臂和手掌
    const wristDy = -clawDrop / 2 + 0.005;         // (cy + clawY)/2 + 0.005 − cy
    const wrist = VP.v5MotorBox(THREE, 0.05, 0.05, 0.03);
    add(wrist.body, plastic, 0, wristDy, palmDz + WRIST_BEHIND_PALM, carrGroup);
    decal(carrGroup, wrist.face.translate(0, wristDy, palmDz + WRIST_BEHIND_PALM));
    // 端盖（从马达盒前后各凸出 6mm，和原来一样）：涂成马达机身的黑色，看起来就是 V5 马达圆弧形的外壳
    add(VP.tint(THREE, new THREE.CylinderGeometry(0.021, 0.021, 0.034, 24), 0x1b1c20), plastic, 0, wristDy, palmDz + WRIST_BEHIND_PALM, carrGroup).rotation.z = Math.PI / 2;
    // 手掌（爪座）：钢件
    add(VP.channelBox(THREE, C.openWidth * mm + ft * 4, fh + 0.012, 0.024), steel, 0, -clawDrop, palmDz + PALM_BACK, carrGroup);
    // 斜撑：两根杆靠近两端各一颗（钉在连接件上），交叉点一颗（前伸臂的固定点被臂挡住，钉在交叉点两侧）；手掌正面两端各一颗
    const palmW = C.openWidth * mm + ft * 4;
    for (const k of [0, 1]) {
      const a = k === 0 ? -br.ang : br.ang, zf = br.z[k] - br.half[2];     // 这根杆的前表面
      const d = br.half[0] - 0.022;
      for (const sgn of [-1, 1]) screw(carrGroup, [sgn * d * Math.cos(a), br.y + sgn * d * Math.sin(a), zf], 'z', -1);
    }
    for (const sgn of [-1, 1]) screw(carrGroup, [sgn * 0.03 * Math.cos(br.ang), br.y - sgn * 0.03 * Math.sin(br.ang), br.z[0] - br.half[2]], 'z', -1);
    for (const x of [pick(palmW, 0), pick(palmW, -1)]) screw(carrGroup, [x, -clawDrop, palmDz + PALM_BACK - 0.012], 'z', -1);
    flushDecals();
    mergeByMaterial(THREE, carrGroup, 'robot-carriage');
  }
  const casc = CASC ? buildCascadeView() : null;
  // 两指：队色板（带方孔）+ 指尖的橡胶夹持垫（开合时左右平移）
  const fingers = inst(VP.channelBox(THREE, ft, fh, fl), accent, 2, 'fingers');
  const fingerPads = inst(new THREE.BoxGeometry(ft * 0.5, fh * 0.92, fl * 0.55), rubber, 2, 'finger-pads');
  // 吸取式钩爪：两指最前端的橡胶滚轮（竖直轴，吸取时往里转）+ 钩爪下方带动开合的小马达
  const rollR = (C.rollerDiameter || 40) * mm / 2, rollW = (C.rollerWidth || 25) * mm;
  const clawRollerGeo = VP.tractionTire(THREE, rollR, rollR * 0.78, rollW, 22);   // 软胶外圈
  clawRollerGeo.rotateZ(Math.PI / 2);              // 轮轴 X → Y（竖直）
  const rollDy = (C.rollerSpacing || 0) * mm / 2;
  const flexRubber = new THREE.MeshStandardMaterial({ color: 0x9da2a8, roughness: 0.85 });   // 灰色软胶（照片）
  const rollers = inst(clawRollerGeo, flexRubber, 4, 'claw-rollers');
  // 轮毂：灰色带 6 个辐条孔的轮芯（照片里那种），中间的链轮（红色）和竖轴
  const hubGeo = VP.spokedDisc(THREE, rollR * 0.79, rollW * 0.92, 6, rollR * 0.15, rollR * 0.5);
  hubGeo.rotateZ(Math.PI / 2);
  const rollerHubs = inst(VP.tint(THREE, hubGeo, 0x9aa0a6), plastic, 4, 'claw-roller-hubs');
  const sprocketGeo = VP.vexGear(THREE, rollR * 0.42, 0.006, 18);
  sprocketGeo.rotateZ(Math.PI / 2);
  const sprockets = inst(VP.tint(THREE, sprocketGeo, 0xd8302f), plastic, 2, 'claw-sprockets');
  const shaftGeo = VP.tint(THREE, new THREE.CylinderGeometry(0.004, 0.004, rollDy * 2 + rollW, 8), 0x8a8f96);
  const rollerShafts = inst(shaftGeo, plastic, 2, 'claw-roller-shafts');
  const cmG = VP.v5MotorBox(THREE, 0.034, 0.024, 0.04);   // 5.5W 小马达（带动两条手臂开合）
  const clawMotor = inst(mergeGeometries(THREE, [{ geo: cmG.body }, { geo: cmG.face }]), plastic, 1, 'claw-motor');
  let rollerSpin = 0;
  const rollerAt = [[0, 0, 0], [0, 0, 0]];          // 每边滚轮竖轴的位置（夹持中心高度）
  const putRoller = (i) => {
    const p = rollerAt[i], a = i === 0 ? -rollerSpin : rollerSpin;   // 左边顺时针、右边逆时针（俯视）= 都往里卷
    for (let k = 0; k < 2; k++) {
      o.position.set(p[0], p[1] + (k === 0 ? -rollDy : rollDy), p[2]);
      o.rotation.set(0, a, 0);
      o.updateMatrix();
      rollers.setMatrixAt(i * 2 + k, o.matrix);
      rollerHubs.setMatrixAt(i * 2 + k, o.matrix);
    }
    o.position.set(p[0], p[1], p[2]);
    o.rotation.set(0, a, 0);
    o.updateMatrix();
    sprockets.setMatrixAt(i, o.matrix);
    rollerShafts.setMatrixAt(i, o.matrix);
  };
  // 关节马达（V5 智能马达，绿色齿轮盒朝外）：中间齿轮段（实例 0、1）+ 二级末端（2、3）；
  // 固定杆枢轴那两个整个在固定杆的包络盒里，只画了盒子外侧面上的端面（见上面底盘部分）。
  // 横向偏移必须留够：马达中心 ±(towerX + 12) = ±137mm，加圆柱半长 15mm 到 ±152mm —— 要留在
  // 底盘半宽（chassis.width/2 = 155mm）以内，否则整车变宽就开不进 Loader 开口（净宽 324mm）。
  const motors = CASC ? null : inst(VP.v5Motor(THREE, JOINT_MOTOR_R, JOINT_MOTOR_T), plastic, 4, 'motors');

  // ---- 翻 Toggle 的转臂（lift.toggleArm，队伍照片：连接处外侧的小马达 + 绿色齿轮 + L 型铝 + 两头白色软胶轮）----
  // 外观和物理共用 armGeom：每侧一个组放在转轴中心、朝向 = 铝件本体坐标（x 沿转轴、y 沿杆）；小马达不跟着转
  const TA = L.toggleArm;
  const armViews = [];
  if (TA) {
    const al = TA.length * mm, aw = TA.barWidth * mm, at = TA.barThick * mm, rr = TA.rollerR * mm, rw = TA.rollerW * mm;
    const white = new THREE.MeshStandardMaterial({ color: 0xeceff2, roughness: 0.85 });
    const green = new THREE.MeshStandardMaterial({ color: 0x2f9e57, roughness: 0.5 });
    const barG = VP.channelBox(THREE, aw, al, at);
    const rollerG = new THREE.CylinderGeometry(rr, rr, rw, 20).rotateZ(Math.PI / 2);      // 轴沿本体 x（转轴方向）
    const hub = (TA.hubGap || 6) * mm, ml = (TA.motorLen || 28) * mm, ms = (TA.motorSize || 42) * mm;
    const gearG = VP.vexGear(THREE, 0.022, hub * 0.7, 36);
    const motorG = VP.v5MotorBox(THREE, ml, ms, ms);                                       // 5.5W 小马达（比 V5 11W 小）
    for (const s of [-1, 1]) {
      const g = new THREE.Group();
      add(barG, alu, 0, 0, 0, g);
      for (const sg of [1, -1]) add(rollerG, white, armRollerOff(TA), sg * al / 2, 0, g);   // 胶轮装在铝件外侧
      add(gearG, green, -aw / 2 - hub / 2, 0, 0, g);                                       // 绿色齿轮：铝件和马达之间
      group.add(g);
      const mg = new THREE.Group();                                                           // 小马达：在里面，固定在连接处，不转
      add(motorG.body, plastic, -armMotorOff(TA), 0, 0, mg);
      group.add(mg);
      armViews.push({ s, g, mg, geo: null });
    }
  }
  // ---- 底盘左 / 右前角的导向轮（chassis.frontRollers）：竖直立柱 + 水平放的灰色滑轮 ----
  const FRc = rc.chassis.frontRollers;
  if (FRc) {
    const r = FRc.diameter * mm / 2, hz = -rc.startSize * mm / 2 + FRc.fromFront * mm;
    const pulleyG = VP.spokedDisc(THREE, r, FRc.thick * mm, 6, 0.004, r * 0.6).rotateZ(Math.PI / 2);   // spokedDisc 的轴沿 X → 转成竖直
    const postG = new THREE.CylinderGeometry(0.003, 0.003, 0.09, 8);
    for (const sd of [-1, 1]) {
      const x = sd * (FRc.outer * mm - r);
      add(pulleyG, gearMat, x, FRc.height * mm, hz, group);
      add(postG, steel, x, FRc.height * mm + 0.02, hz, group);
    }
  }

  /**
   * Cascade 桅杆的外观（SPEC 6.3b / 14.2）：每个活动段左右两根 C 型槽（一组，整组上下平移）、滑架横板 + 前伸臂 + 手腕 + 手掌、
   * 每段一根提升绳（细圆柱，长度随伸出量变），底座后面的绕线轮 + 两个升降马达。底座段和转臂立柱在 chassisParts 里（上面画过）。
   * 尺寸和碰撞体一样（_buildCascadeColliders / cascadeCarriage）。
   */
  function buildCascadeView() {
    const N = L.segments, hw = L.uprightW * mm, hd = L.uprightD * mm, segL = L.segLength * mm, mz = L.mastZ * mm;
    const segGroups = [];
    const upGeo = VP.channelBox(THREE, hw, segL, hd);
    for (let k = 1; k <= N; k++) {
      const g = new THREE.Group();
      // 静止位置：第 k 段顶端和底座顶齐平；update 里整组往上平移 e·k/N
      for (const s of [-1, 1]) add(upGeo, k === N ? steel : alu, s * L.uprightX[k] * mm, L.baseTop * mm - segL / 2, mz, g);
      for (const s of [-1, 1]) for (const yy of [0.02, segL - 0.02]) screw(g, [s * L.uprightX[k] * mm, L.baseTop * mm - yy, mz - hd / 2], 'z', -1);
      flushDecals();
      group.add(g);
      segGroups.push(g);
    }
    // 滑架：横板 + 前伸臂 + 手腕马达 + 手掌（整组跟着钩爪高度走，原点在 (0, clawY, mastZ)）
    const cg = cascadeCarriage(rc);
    const car = new THREE.Group();
    add(VP.channelBox(THREE, cg.plate.half[0] * 2, cg.plate.half[1] * 2, cg.plate.half[2] * 2), steel, 0, cg.plate.dy, cg.plate.dz, car);
    add(VP.channelBox(THREE, cg.arm.half[0] * 2, cg.arm.half[1] * 2, cg.arm.half[2] * 2), alu, 0, cg.arm.dy, cg.arm.dz, car);
    const palmZ = -(L.clawReach || 0) * mm + fl / 2;
    const wrist = VP.v5MotorBox(THREE, 0.05, 0.05, 0.03);
    add(wrist.body, plastic, 0, cg.wristDy, palmZ - 0.004, car);
    decal(car, wrist.face.translate(0, cg.wristDy, palmZ - 0.004));
    add(VP.tint(THREE, new THREE.CylinderGeometry(0.021, 0.021, 0.034, 24), 0x1b1c20), plastic, 0, cg.wristDy, palmZ - 0.004, car).rotation.z = Math.PI / 2;
    add(VP.channelBox(THREE, C.openWidth * mm + ft * 4, fh + 0.012, 0.024), steel, 0, 0, palmZ, car);
    flushDecals();
    group.add(car);
    // 提升绳：第 k 段的绳从第 k−1 段顶上的滑轮垂下来，拴在第 k 段底端（cascade 穿绳，每段一根）
    const ropeMat = new THREE.MeshStandardMaterial({ color: 0xf0e6c8, roughness: 0.8 });
    const ropeGeo = new THREE.CylinderGeometry(0.0015, 0.0015, 1, 6).translate(0, 0.5, 0);   // 从原点往上 1m，按长度缩放
    const ropes = [];
    for (let k = 1; k <= N; k++) {
      const m = add(ropeGeo, ropeMat, (L.uprightX[k] + 4) * mm, 0, mz + hd / 2 + 0.003, group);
      m.castShadow = false;
      const pul = add(new THREE.CylinderGeometry(0.009, 0.009, 0.006, 14).rotateZ(Math.PI / 2), gearMat, (L.uprightX[k] + 4) * mm, 0, mz + hd / 2 + 0.003, group);
      ropes.push({ k, m, pul });
    }
    // 绕线轮 + 两个升降马达（底座后面、侧梁顶上，不动）
    const spoolY = (rc.chassis.railTop + 45) * mm, spoolZ = mz + hd / 2 + 0.05;
    add(new THREE.CylinderGeometry(L.spoolDiameter / 2 * mm, L.spoolDiameter / 2 * mm, 0.07, 20).rotateZ(Math.PI / 2), gearMat, 0, spoolY, spoolZ, group);
    const lm = VP.v5MotorBox(THREE, 0.03, 0.05, 0.05);
    for (const s of [-1, 1]) add(lm.body, plastic, s * 0.06, spoolY, spoolZ, group);
    const e0 = { last: NaN };
    return {
      update(liftH, sw) {
        const e = (liftH - L.clawMin) * mm;
        if (e === e0.last && sw === e0.sw) return;
        e0.last = e; e0.sw = sw;
        for (let k = 1; k <= N; k++) segGroups[k - 1].position.set(sw * k / N, e * k / N, 0);
        car.position.set(sw, L.clawMin * mm + e, mz);
        for (const r of ropes) {
          const top = cascadeSegTop(L, r.k - 1, e * 1000) * mm;          // 上一段顶端的滑轮
          const bot = (cascadeSegTop(L, r.k, e * 1000) - L.segLength) * mm + 0.01;   // 这一段底端
          r.m.position.y = bot; r.m.scale.y = Math.max(0.001, top - bot);
          r.m.position.x = (L.uprightX[r.k] + 4) * mm + sw * (r.k - 0.5) / N;
          r.pul.position.set((L.uprightX[r.k] + 4) * mm + sw * (r.k - 1) / N, top, r.pul.position.z);
        }
      },
    };
  }

  const o = new THREE.Object3D();
  const put = (mesh, i, x, y, z, rx, rz) => {
    o.position.set(x, y, z);
    o.rotation.set(rx || 0, 0, rz || 0);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
  };
  const nodes = { ay: 0, az: 0, by: 0, bz: 0, cy: 0, cz: 0, clawY: 0, clawZ: 0, front: 0, top: 0 };
  const h0 = L.pivotHeight * mm;
  const gearPhase = Math.PI / GEAR_TEETH;        // 齿轮 B 错开半个齿
  // 连杆 + 两端枢轴的螺丝：far = 另一端枢轴在杆上的位置（带方向），绕 X 转 rx 之后是 (0, −far·sin rx, far·cos rx)
  const putBar = (bars, i, si, x, y, z, rx, far) => {
    put(bars, i, x, y, z, rx);
    put(barScrews, si, x, y, z, rx);
    put(barScrews, si + 1, x, y - far * Math.sin(rx), z + far * Math.cos(rx), rx);
  };
  const _armQ = new THREE.Quaternion();
  function update(liftH, claw, armL, armR, swayMM) {
    const sw = (swayMM || 0) * mm;                // 两级升降左右晃动：爪子处偏移（m），按 SWAY_SHARE 分到各部件
    const th = liftThetaFromHeight(L, liftH);
    liftNodes(L, th, nodes);
    if (CASC) { casc.update(liftH, sw); updateArmsAndClaw(nodes, claw, armL, armR, sw); return; }
    const az = nodes.az * mm, ay = nodes.ay * mm;
    const bz = nodes.bz * mm, by = nodes.by * mm;
    const cz = nodes.cz * mm, cy = nodes.cy * mm;
    const clawZ = nodes.clawZ * mm, clawY = nodes.clawY * mm;
    let i = 0;
    for (const s of [-1, 1]) {
      for (const k of [0, 1]) {
        // 一级：枢轴在固定杆，向后伸出，绕 X 转 −θ；二级：枢轴在齿轮段，向前伸出，绕 X 转 +θ
        putBar(bars1, i, 2 * i, s * (tx0 + BAR_PLANE_OFF) + sw * SWAY_SHARE.lower, h0 - k * sp, towerZ, -th, bar1Len);
        putBar(bars2, i, 8 + 2 * i, s * (tx0 - BAR_PLANE_OFF) + sw * SWAY_SHARE.upper, by - k * sp, bz, th, -bar2Len);
        i++;
      }
    }
    // 中间齿轮：A 跟一级转、B 跟二级反向转（正好是一对啮合的反向齿轮）；马达的齿轮盒盖朝车外
    for (let j = 0; j < 2; j++) {
      const s = j === 0 ? -1 : 1;
      const sj = sw * SWAY_SHARE.jointV;
      put(gears, j, s * tx0 + sj, ay, az, -th);
      put(gearHubs, j, s * (tx0 + GEAR_HUB_OFF) + sj, ay, az, -th);
      put(gears, 2 + j, s * tx0 + sj, by, bz, th + gearPhase);
      put(gearHubs, 2 + j, s * (tx0 + GEAR_HUB_OFF) + sj, by, bz, th);
      put(motors, j, s * (tx0 + GEAR_MOTOR_OFF) + sj, by, bz, 0, -s * Math.PI / 2);
      put(motors, 2 + j, s * (tx0 + BAR_PLANE_OFF) + sw, cy - sp / 2, cz, 0, -s * Math.PI / 2);
    }
    // 一级 / 二级的连接处：两块竖板 + 横梁，跟着一级末端（齿轮段）走
    jointGroup.position.set(sw * SWAY_SHARE.jointV, (ay + by) / 2, az);
    carrGroup.position.set(sw, cy, cz);
    bars1.instanceMatrix.needsUpdate = true;
    bars2.instanceMatrix.needsUpdate = true;
    barScrews.instanceMatrix.needsUpdate = true;
    gears.instanceMatrix.needsUpdate = true;
    gearHubs.instanceMatrix.needsUpdate = true;
    motors.instanceMatrix.needsUpdate = true;
    updateArmsAndClaw(nodes, claw, armL, armR, sw);
  }
  /** 转臂 + 两指（DR4B / Cascade 共用）：nodes 是 liftNodes 的结果（mm） */
  function updateArmsAndClaw(nodes, claw, armL, armR, sw) {
    const az = nodes.az * mm, ay = nodes.ay * mm, by = nodes.by * mm;
    const clawZ = nodes.clawZ * mm, clawY = nodes.clawY * mm;
    for (const av of armViews) {
      const phi = av.s < 0 ? (armL == null ? TA.stowDeg || 0 : armL) : (armR == null ? TA.stowDeg || 0 : armR);
      av.geo = armGeom(TA, av.s, phi, (ay + by) / 2, az, av.geo);
      const q = av.geo.q7;
      av.g.position.set(q[0], q[1], q[2]);
      av.g.quaternion.set(q[3], q[4], q[5], q[6]);
      const g0 = armGeom(TA, av.s, 0, (ay + by) / 2, az);
      av.mg.position.set(g0.q7[0], g0.q7[1], g0.q7[2]);
      _armQ.set(g0.q7[3], g0.q7[4], g0.q7[5], g0.q7[6]);
      av.mg.quaternion.copy(_armQ);
    }
    const gap = (C.closedWidth + (C.openWidth - C.closedWidth) * claw) * mm;
    put(fingers, 0, sw - gap / 2 - ft / 2, clawY, clawZ);
    put(fingers, 1, sw + gap / 2 + ft / 2, clawY, clawZ);
    put(fingerPads, 0, sw - gap / 2, clawY, clawZ);
    put(fingerPads, 1, sw + gap / 2, clawY, clawZ);
    fingers.instanceMatrix.needsUpdate = true;
    fingerPads.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < 2; i++) {
      const sx = i === 0 ? -1 : 1;
      rollerAt[i][0] = sw + sx * (gap / 2 + ft / 2); rollerAt[i][1] = clawY; rollerAt[i][2] = clawZ - fl / 2 + rollR;
      putRoller(i);
    }
    rollers.instanceMatrix.needsUpdate = true;
    rollerHubs.instanceMatrix.needsUpdate = true;
    sprockets.instanceMatrix.needsUpdate = true;
    rollerShafts.instanceMatrix.needsUpdate = true;
    put(clawMotor, 0, sw, clawY - fh / 2 - 0.014, clawZ + fl / 2 - 0.022);
    clawMotor.instanceMatrix.needsUpdate = true;
  }
  /** 吸取中：滚轮往里转（每帧调用；dt 秒） */
  function spin(dt) {
    rollerSpin = (rollerSpin + dt * (C.rollerSpinRps || 6) * Math.PI * 2) % (Math.PI * 2);
    putRoller(0); putRoller(1);
    rollers.instanceMatrix.needsUpdate = true;
    rollerHubs.instanceMatrix.needsUpdate = true;
    sprockets.instanceMatrix.needsUpdate = true;
  }
  update(L.clawMin, 1);

  // 队号牌（单人模式设置页里填的队号）：联盟色底、白字，贴在两侧侧梁外面；没填就不挂
  let plates = null, plateTex = null, plateText = '';
  function setTeam(team) {
    team = team || '';
    if (team === plateText) return;
    plateText = team;
    if (plates) {
      for (const p of plates) group.remove(p);
      plates[0].geometry.dispose(); plates[0].material.dispose(); plateTex.dispose();
      plates = null; plateTex = null;
    }
    if (!team || typeof document === 'undefined') return;
    const ch = rc.chassis, pw = 0.22, ph = (ch.railTop - ch.railBottom - 6) * mm;
    const cv = document.createElement('canvas');
    cv.width = 512; cv.height = Math.round(512 * ph / pw);
    const g = cv.getContext('2d');
    g.fillStyle = alliance === 'blue' ? '#1f4fd0' : '#d01f2a';
    g.fillRect(0, 0, cv.width, cv.height);
    g.fillStyle = '#ffffff';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    let fs = cv.height * 0.78;
    g.font = `800 ${fs}px "Arial Black", Arial, sans-serif`;
    const w = g.measureText(team).width, maxW = cv.width * 0.9;
    if (w > maxW) { fs *= maxW / w; g.font = `800 ${fs}px "Arial Black", Arial, sans-serif`; }
    g.fillText(team, cv.width / 2, cv.height / 2 + fs * 0.04);
    plateTex = new THREE.CanvasTexture(cv);
    plateTex.colorSpace = THREE.SRGBColorSpace;
    plateTex.anisotropy = 4;
    const geo = new THREE.PlaneGeometry(pw, ph);
    const mat = new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
    const y = (ch.railTop + ch.railBottom) / 2 * mm, x = ch.railOuter * mm + 0.0015;
    plates = [1, -1].map((sd) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(sd * x, y, 0);
      m.rotation.y = sd * Math.PI / 2;
      m.name = 'teamPlate';
      group.add(m);
      return m;
    });
  }

  function dispose() {
    setTeam('');
    const done = new Set();
    group.traverse((m) => {
      if (!m.isMesh) return;
      for (const r of [m.geometry, m.material]) if (r && !done.has(r)) { done.add(r); r.dispose(); }
      if (m.isInstancedMesh) m.dispose();
    });
    screenTex.dispose();                           // 方孔贴图是共用的（缓存），不释放
  }
  return { group, update, spin, dispose, setTeam };
}
return { liftThetaFromHeight, liftHeightFromTheta, liftThetaRange, liftNodes, cascadeK, cascadeSegTop, cascadeCarriage, chassisParts, rampDrive, DRIVE_MODE, v5MotorParams, v5MotorTorque, gearStack, jointPlate, jointBeams, flipperBar, carriageBrace, RobotPhysics, createRobotView };
});
