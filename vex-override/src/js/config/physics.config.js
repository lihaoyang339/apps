// 物理参数（SPEC 第 7 节）
// ---------------------------------------------------------------
// 单位：SI（m、kg、s、N）；角度用 °。
// 【推测】= SPEC 未给出、由本实现假设；这些值都能在调参面板（tuning.js）里实时修改并保存。

// 依赖：（无）
VEX.define("js/config/physics.config.js", [], function () {
'use strict';
const PHYSICS = {
  gravity: 9.81,
  defaultHz: 120,            // 默认物理频率；实际频率由画质档位决定（js/config/graphics.config.js → physicsHz）
  maxSubSteps: 8,            // 每个 Worker tick 最多补几步（防止“死亡螺旋”）
  maxFrameTime: 0.1,         // 单次 tick 最多补的真实时间（秒）
  snapshotBuffers: 2,        // Worker → 主线程 Float32Array 双缓冲
  maxBodies: 256,            // 回传缓冲可容纳的刚体数上限
  solverIterations: 6,       // Rapier 求解器迭代次数【推测】
  poseEpsilon: 1e-5,         // 位姿变化阈值（小于此值视为没动，不回传）

  // ---- 场地 ----
  floorFriction: 0.6,        // 地胶摩擦（对元素、车身碰撞体）【推测】
  wallFriction: 0.3,         // 围栏摩擦【推测】
  goalFriction: 0.4,         // Goal 摩擦【推测】

  // ---- 7.1 游戏元素 ----
  element: {
    // 塑料件（队伍要求 2026-10-22「塑料 Pin / Cup 那种滑的感觉」）：和接触方的摩擦系数相乘（Multiply）——
    //   塑料对塑料 0.5 × 0.5 = 0.25、对地胶 0.5 × 0.6 = 0.30、对 Goal 0.20、对车身 0.20、对围栏 0.15、对爪子的橡胶滚轮 0.5 × 1.0 = 0.5。
    //   以前是取较小值（Min，一律 0.35）：塑料之间、塑料对 Goal 都太涩，推一下不滑、从堆叠上滑不下来。
    friction: 0.5,           // 【推测】
    frictionCombine: 'multiply',
    restitution: 0.15,       // 【推测】
    linearDamping: 0.02,     // 【推测】原 0.05：塑料件在地胶上推一下能滑一段
    angularDamping: 0.8,     // Cup / 单元的角阻尼（队伍要求不容易推倒，从 0.3 调高）【推测】
    pinAngularDamping: 1.5,  // 单独 Pin 的角阻尼：实物 Pin 是八棱形，横躺时滚不远；圆角圆柱碰撞体用阻尼近似这种滚动阻力【推测】
  },

  // ---- 车身 ----
  chassisFriction: 0.4,      // 车身（非轮子）碰撞体摩擦【推测】
  chassisRestitution: 0.05,
  rollerFriction: 1.0,       // 爪子前端橡胶滚轮的摩擦【推测】（元素摩擦按相乘组合：对塑料约 0.5）

  // ---- 7.2 半吸附堆叠（全部可在调参面板调）----
  // 队伍要求「放 Pin / Cup 更容易」，所以把吸附范围整体放宽（原来 0.06 / 0.07 / 0.018 / 12）
  stacking: {
    // 夹着放（gameElements.placeHeld）：夹着 Pin / Cup 对准 Goal 放下去，不松爪就自动算放进去、从爪子上解下来。
    // 队伍 2026-12-04 要求取消：夹着的东西只有按键张开爪子才会放下（然后按物理落进去）。改回 true 恢复。
    placeWhileHeld: false,
    // 10-20 晚队伍要求：放置也要对准了放，用物理而不是隔空吸附 ——
    //   松手后元素按物理自己往下落，离 Goal / 下面那个元素的接触面还高的时候不会被吸过去；
    //   落到（离接触面 ≤ snapHeight）的时候水平偏差 ≤ maxLateralOffset、倾斜 ≤ maxTiltDeg 才插进去
    //   （最后 snapTime 秒补完插入那一小段、锁定）。12mm = Goal 插孔半径 30mm − Pin 端部半径 17.8mm，
    //   也就是真的 Pin 尖能掉进插孔的范围；再偏就落在口沿上，按物理滑落 / 翻倒。
    snapRadius: 0.03,        // 只看这个水平半径以内的 Goal / 堆叠顶（m）
    snapHeight: 0.03,        // 离接触面多高以内算「落到了」（m）；原 0.02（队伍要求「吸附加一点」：0.02 → 0.03）
    maxLateralOffset: 0.02,  // 水平偏差阈值（m）：对准到 20mm 以内就插进去；原 0.012（队伍要求放宽）
    maxTiltDeg: 14,          // 倾斜阈值（°）；原 12（跟着水平阈值一起放宽一点）
    captureRadius: 0.035,    // 引导力的作用范围（m，guideForce > 0 时才用）
    snapTime: 0.06,          // 【已停用】原来插入用固定时间插值；现在按 slideAccel 滑进去
    slideAccel: 6.5,         // 锥面滑进去的加速度（m/s²）= 重力减去塑料锥面的摩擦【推测】；插到底约 0.15 秒（从静止开始）
    knockImpulse: 0.08,      // 撞散阈值（N·s）：锁定元素受到超过该冲量的撞击时整摞散落【推测】
    // 撞散（SPEC 7.2）。队伍曾要求关掉（放进 Goal 的不会被撞下来）；2026-12-06 又要求加回来：「我有可能会不小心把塔撞翻」。
    //   车撞上去（接触力 ≥ knockImpulse / dt ≈ 10N）、升降臂 / 夹着的东西撞上去（质量 × 速度 ≥ knockImpulse，或压进去 > 10mm）、
    //   别的元素砸上去（元素吃到的冲量 ≥ knockImpulse）→ 被撞的那件和它上面的整摞变回动态，按物理倒；
    //   只是晃了一下、停稳后（resettleTime）还端端正正站在 Goal 上的重新锁回去，照样算分。false = 撞不动（只作为叠加的基底）。
    knockable: true,
    resettleTime: 0.4,       // 撞散后停稳多久再判断「还站着没倒」（s）
    // 引导力（队伍要求「得分吸附加一点」）：贴着接触面、偏差在 captureRadius 以内时往插孔中心推（速度增益 1/s）。
    // 原来是 0（纯物理）；3 大约 0.3 秒内把偏心的元素拉到中间。
    guideForce: 3,
  },

  // ---- 队伍要求：碰过的、躺在地上的 Pin / Cup 自动消失（设置 →「比赛」里的开关，默认关）----
  // 「碰过」= 被本方车（车身、轮子、升降臂、钩爪）碰到过、被抓过，或者被鼠标拖过；
  // 「躺在地上」= 动态（没在 Goal 里、没被抓着）、轴线与竖直方向夹角 ≥ tiltDeg、中心离地 ≤ maxHeight。
  // 连续躺满 lyingSeconds 秒（模拟时间，暂停 / 慢动作同样作用）就从场上移除。
  despawn: {
    lyingSeconds: 10,
    tiltDeg: 45,             // 【推测】比 45° 还斜就算「躺着」（抓取门槛是 35°）
    maxHeight: 0.1,          // m【推测】躺在地上的 Pin / Cup 中心离地约 0.04m；搭在 Goal 顶上的约 0.12m 以上，不算
    checkInterval: 0.25,     // 检查间隔（s，模拟时间）
  },

  // ---- 7.3 Toggle ----
  toggle: {
    mass: 0.35,              // kg【推测】
    restoreTorque: 0.25,     // 回正力矩系数（N·m / rad）：轻微，让它停在最近的稳定朝向【推测】
    restoreZoneDeg: 25,      // 距稳定角多少度以内才施加回正力矩（推到一半可以停在中间）【推测】
    // 吸附（队伍要求）：从当前稳定面转过 snapDeg 以上，就自动转完剩下的角度、落到下一面（不用推满 120°）。
    // 25°：车尾的水平铝件往后一退，在 Toggle 上半部能推它转 28° 左右（车退到底），够触发；
    // 吸附时 Toggle 暂时穿过车、当场转完；车上的零件离开它之后才恢复碰撞（field.js → ToggleSystem），
    // 所以一次后退只翻一面、开走时也不会被杆勾回去。
    snapDeg: 25,
    snapTime: 0.15,          // 吸附转完剩下角度大约用多久（秒）
    damping: 0.02,           // 铰链阻尼（N·m·s / rad）【推测】
    setToleranceDeg: 3,      // 判定“完全贴合并平行”的角度容差（°）【推测】
    friction: 0.4,
  },

  // ---- 7.4 碰撞分组（Rapier collision groups / solver groups 的位）----
  groups: {
    STATIC: 0x0001,          // 场地静态物体（地面、围栏、Goal）
    CHASSIS: 0x0002,         // 车身、轮子（动态）
    LIFT: 0x0004,            // 升降臂 / 钩爪子碰撞体（运动学计算位置）
    ELEMENT: 0x0008,         // 动态 Pin / Cup
    HELD: 0x0010,            // 被钩爪抓着的元素（运动学）
    LOCKED: 0x0020,          // 已吸附锁定的堆叠元素（运动学）
    TOGGLE: 0x0040,          // Toggle（动态 + 铰链）
    // Loader（A9 竖管）单独一组：只挡底盘和场上的元素，**不挡升降 / 钩爪**。
    // A9 的管子只有 102mm 宽，钩爪张开时两指外沿约 119mm，按实体碰撞根本伸不进底部开口；
    // 规则手册没写清楚底部怎么取，这里让钩爪能伸进开口去抓（钩爪会和透明管壁穿模），元素照样关在管子里。
    LOADER: 0x0080,
  },
};
return { PHYSICS };
});
