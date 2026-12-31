// 入口、渲染循环、模块装配（SPEC 第 2、3 节）
// ---------------------------------------------------------------
// 主线程只管渲染、输入、UI；物理、比赛计时、Match Load 和自动程序在 physicsWorker.js。
// 渲染循环里不新建对象：临时向量 / 四元数全部预分配；界面文字更新放在渲染循环之外的定时器里。
// 渲染优化（所有画质档都生效，画面不变）：
//   - 场地 / 机器人按材质合并、重复零件实例化（draw call 从 400 多降到几十，见 meshMerge.js）；
//   - 按需重画：这一帧车、元素、Toggle、镜头都没动就不画（屏幕保留上一帧），静止时 GPU 基本不干活；
//   - 阴影按需更新：光源和阴影相机是固定的，只有投影的东西动了才重算阴影贴图；
//   - 画布声明为不透明（场景背景本来就不透明），浏览器合成时省一次混合；
//   - 加载时预编译着色器，第一次出现阴影 / 透明物体时不卡。

// 入口：页面加载完这些脚本后立刻执行（它不被别的模块依赖，所以不用包成 VEX.define）
(function () {
'use strict';
const THREE = VEX.req("lib/three/build/three.webgpu.js");
const TSL = VEX.req("lib/three/build/three.tsl.js");
const { FIELD, ELEMENTS, MATCH, SKILLS } = VEX.req("js/config/field.config.js");
const { ROBOT, applyDriveMotor } = VEX.req("js/config/robot.config.js");
const { CASCADE, validateCascade } = VEX.req("js/config/cascade.config.js");
/** 车型 → 参数（SPEC 6.0）：'dr4b'（我们队的车）/ 'cascade'（级联升降） */
const robotFor = (type) => (type === 'cascade' ? CASCADE : ROBOT);
const { PHYSICS } = VEX.req("js/config/physics.config.js");
const { GRAPHICS } = VEX.req("js/config/graphics.config.js");
const { buildFieldView, createToggleViews, goalShape, loaderBox } = VEX.req("js/field.js");
const { createRobotView, liftNodes, liftThetaFromHeight, liftHeightFromTheta, liftThetaRange, flipperBar } = VEX.req("js/robot.js");
const { parseLayout, validateLayout, createElementViews, createElementDragger, makeBlobGeometry, makeBlobMaterial } = VEX.req("js/gameElements.js");
const { PhysicsProxy, SNAP, ROBOT_FIELDS, MATCH_FIELDS, MATCH_FLAG, robotBlock } = VEX.req("js/physics.js");
const { PHASE, PHASE_KEYS } = VEX.req("js/match.js");
const { checkStart } = VEX.req("js/startPose.js");
const { Input, loadControls, captureDevice } = VEX.req("js/input.js");
const { LOAD_MODES } = VEX.req("js/config/controls.config.js");
const { CameraRig, headCurve } = VEX.req("js/camera.js");
const { createHeldShadow } = VEX.req("js/heldShadow.js");
const { TouchControls, enterFullscreenLandscape } = VEX.req("js/touchControls.js");
const { createSettings } = VEX.req("js/settings.js");
const { createPresetsDrawer, loadMatchOpts, matchSettingsTab } = VEX.req("js/setup.js");
const { createSoloSetup } = VEX.req("js/soloSetup.js");
const { loadLastSetup, saveLastSetup, loadCustomFor } = VEX.req("js/presets.js");
const { createHud, createMatchOverlay, createSummary, createShell, createPauseMenu, createPlayerTags, createLoadPicker, toast } = VEX.req("js/ui.js");
const { createPadUI } = VEX.req("js/padUI.js");
const { byId: planById, buildPlan } = VEX.req("js/autonPresets.js");
const { translate } = VEX.req("js/autonLang.js");

/**
 * AI 自己的自动程序：难度越高用越激进的那套开局方案（按 AI 的联盟 / 起点生成，转译成指令交给 Worker）。
 * 方案里写了 setStart(...) 的（困难 / 动态用的「③ 斜开局」），AI 就自己把车摆到那个开局位姿（队伍 2026-12-07
 * 「AI 对战的自动会自己调整起始位置」）；place(start, alliance, side) 按 js/startPose.js 查合规，不合规退回默认起点。
 */
const AI_PLAN_BY_LEVEL = { easy: 'toggleOnly', medium: 'safe', hard: 'angledA', dynamic: 'angledA' };
function aiProgram(level, alliance = 'blue', side = 'left', place = null) {
  const plan = planById(AI_PLAN_BY_LEVEL[level] || 'safe');
  const code = buildPlan(plan, { alliance, side });
  const r = translate(code, plan.lang);
  return { lang: plan.lang, code, steps: r.steps, start: r.start && place ? place(r.start, alliance, side) : null };
}
const { t, addStrings } = VEX.req("js/i18n.js");
const { audio, unlock: unlockAudio } = VEX.req("js/audio.js");
const { loadGfx, saveGfx, loadFps, saveFps, createGraphics, graphicsSettingsTab } = VEX.req("js/graphics.js");
const { createAutonEditor, createMinimap, loadStore } = VEX.req("js/autonUI.js");
const { driverFor, currentScale, BUTTONS: V5_BTN } = VEX.req("js/driverCode.js");
const { createControllerOverlay, overlayDefaultShow } = VEX.req("js/controllerOverlay.js");
const { createVenueEnvMap, buildVenue } = VEX.req("js/environment.js");
const { lanParams, newRoomCode, createLanClient, applyInput, createLanSetup, createLanLobby, createNetTag, createP2PLink, createP2PPanel } = VEX.req("js/netplay.js");
const { createDrivePredictor, wrapAngle } = VEX.req("js/prediction.js");

// ---------- 局域网联机（?lan=host|join&room=XXXX）----------
// 房主：本地物理照常跑，快照 / 事件转发给客机；客机：不建物理 Worker，只渲染房主发来的位姿。
const LAN = lanParams();
if (LAN && LAN.role === 'host' && !LAN.room) LAN.room = newRoomCode();
const lanGuest = !!(LAN && LAN.role === 'join');
const lanHost = !!(LAN && LAN.role === 'host');
let net = null;                    // netplay.js 的连接（建房 / 加入后创建）
let lanLobby = null;               // 等待队友 / 连接状态面板
let lanStarting = false;
let predictor = null;              // 客机：自己那辆车的本地预测（js/prediction.js）
// 房主：客机开的那辆车的输入（字段和 Input.state 一样，netplay.js 的 applyInput 写入）
const lanRemoteInput = {
  left: 0, right: 0, driveMode: -1, lift: 0, armL: 0, armR: 0,
  clawToggleCount: 0, clawOpenCount: 0, clawCloseCount: 0, clawSoftCount: 0,
  loadMode: 0, loadModeSeq: 0, uprightCount: 0, uprightElsCount: 0, continueCount: 0,
};
let lanLastInputAt = 0;            // 房主：最近一次收到客机输入的时间（收不到就松油门，见 onSnapshot）
/** 把客机输入回零（保留「按一下」的计数，避免计数回退误触发钩爪 / 扶正） */
function stopRemoteInput() {
  lanRemoteInput.left = 0; lanRemoteInput.right = 0; lanRemoteInput.lift = 0; lanRemoteInput.driveMode = -1;
  lanRemoteInput.armL = 0; lanRemoteInput.armR = 0;
}
// 房主转发给客机的 Worker 事件（调试 / 探针类不转）
const LAN_EVENTS = new Set(['score', 'phase', 'autonResult', 'matchResult', 'spawned', 'despawned', 'impacts', 'autonLine', 'loadMode', 'toast', 'violation']);

const STAGE = 6;
// 场馆环境光照强度（SPEC 14.2）和曝光（设置 →「画面」里可调，存 localStorage）
const ENV_INTENSITY = 0.45;
// 存档键换成 v2：上一版默认 AgX（画面发灰），换版本后旧存档里的 AgX / 曝光不再生效，回到默认 ACES
const EXPOSURE_KEY = 'vexsim.exposure.v2', TONE_KEY = 'vexsim.tonemap.v2';
function loadTone() { try { const v = localStorage.getItem(TONE_KEY); if (v === 'aces' || v === 'neutral' || v === 'agx') return v; } catch (e) { /* 忽略 */ } return 'aces'; }
function saveTone(v) { try { localStorage.setItem(TONE_KEY, v); } catch (e) { /* 忽略 */ } }
const toneConst = (THREE, v) => (v === 'aces' ? THREE.ACESFilmicToneMapping : v === 'neutral' ? THREE.NeutralToneMapping : THREE.AgXToneMapping);
function loadExposure() { try { const v = Number(localStorage.getItem(EXPOSURE_KEY)); if (v >= 0.5 && v <= 2) return v; } catch (e) { /* 忽略 */ } return 1.05; }
function saveExposure(v) { try { localStorage.setItem(EXPOSURE_KEY, String(v)); } catch (e) { /* 忽略 */ } }
const bootEl = document.getElementById('boot');
const uiRoot = document.getElementById('ui');

addStrings({
  zh: {
    'mo.pressStart': '按「▶ 开始比赛」开始',
    'layout.info': '场地布局：{n} 个元素（js/config/fieldLayout.js）',
    'phys.hz': '物理频率', 'phys.solver': '求解器迭代', 'phys.gravity': '重力', 'phys.snapR': '放置对准容差',
    'phys.toggleSnap': 'Toggle 吸附角', 'phys.despawn': '躺地消失时间', 'phys.backend': '渲染后端',
    'ai.tag': 'AI · {lv}', 'ai.vs': 'AI 对战 · {lv}',
    'upright.car.done': '一键扶正：车身已扶正，可以继续开', 'upright.car.none': '一键扶正：车没倒，不用扶',
    'upright.els.done': '扶正元素：扶起 {n} 个元素', 'upright.els.none': '扶正元素：附近没有倒着的元素',
    'pause.setup': '开局设置',
    'casc.errBase': 'Cascade 配置有误：底座段 {v}" 超过 18"（起始高度），不能开始比赛', 'casc.errTop': 'Cascade 配置有误：桅杆最高点 {v}" 超过 50"，不能开始比赛', 'casc.errOverlap': 'Cascade 配置有误：每段伸出量要小于段长（相邻两段要重叠）',
  },
  en: {
    'mo.pressStart': 'Press “▶ Start match” to begin',
    'layout.info': 'Field layout: {n} elements (js/config/fieldLayout.js)',
    'phys.hz': 'Physics rate', 'phys.solver': 'Solver iterations', 'phys.gravity': 'Gravity', 'phys.snapR': 'Placement tolerance',
    'phys.toggleSnap': 'Toggle snap angle', 'phys.despawn': 'Lying despawn time', 'phys.backend': 'Renderer',
    'ai.tag': 'AI · {lv}', 'ai.vs': 'VS AI · {lv}',
    'upright.car.done': 'Upright: robot righted, ready to drive', 'upright.car.none': 'Upright: robot is not tipped over',
    'upright.els.done': 'Upright: stood up {n} element(s)', 'upright.els.none': 'Upright: nothing tipped over nearby',
    'pause.setup': 'Match setup',
    'casc.errBase': 'Cascade config error: base stage {v}" exceeds 18" (starting height) — cannot start', 'casc.errTop': 'Cascade config error: mast top {v}" exceeds 50" — cannot start', 'casc.errOverlap': 'Cascade config error: each stage must extend less than its length (stages must overlap)',
  },
});

async function main() {
  bootEl.textContent = t('boot.loading');
  document.title = t('app.title');

  // ---------- 场地布局（5.6）：读取 + 校验 ----------
  // 布局是 js/config/fieldLayout.js 这个模块（数据就写在里面，省掉一次 fetch —— file:// 下不能 fetch）
  const layout = VEX.req('js/config/fieldLayout.js');
  const parsed = parseLayout(layout, FIELD, ELEMENTS);
  const check = validateLayout(parsed.items, FIELD, parsed.errors);
  if (!check.ok) console.error('[fieldLayout]', t('layout.invalid'), check.errors);

  // ---------- 渲染器：优先 WebGPU，不支持时自动退回 WebGL ----------
  const canvas = document.getElementById('view');
  // antialias：高画质档的 4× MSAA（中 / 低档走自己的渲染管线，不用它，见 graphics.js）；
  // alpha: false：场景背景本来就不透明，画布声明成不透明后浏览器合成页面时不用再做混合
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: true, alpha: false });
  await renderer.init();
  const backendName = renderer.backend && renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL';
  // 色调映射用 AgX（SPEC 14.2），曝光在设置 →「画面」里可调
  renderer.toneMapping = toneConst(THREE, loadTone());
  renderer.toneMappingExposure = loadExposure();
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.info.autoReset = false;       // 一帧里可能有好几次 render（后处理），draw call 按帧自己清零

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x15171b);
  // 场馆环境光照（SPEC 14.2）：室内场馆 HDRI 做环境光和反射；顶上的方向光模拟场馆灯、产生实时阴影
  const venueEnv = createVenueEnvMap(THREE);
  scene.environmentIntensity = ENV_INTENSITY;
  const venue = buildVenue(THREE, FIELD);
  scene.add(venue.group);
  const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.03, 60);
  const camera2 = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.03, 60);   // 双人模式 P2 的相机

  // 灯光
  const hemi = new THREE.HemisphereLight(0xe9f0ff, 0x3a3530, 1.25);
  scene.add(hemi);
  /** 场馆环境光照开关（设置 →「画面」，按档位）：开 = HDRI 环境光 + 弱一点的半球光；关 = 原来的半球光（没有环境反射） */
  let envOn = null;
  function applyEnvLight(on) {
    if (envOn === on) return;
    envOn = on;
    scene.environment = on ? venueEnv : null;
    hemi.intensity = on ? 0.6 : 1.25;
    scene.traverse((o) => { if (o.material) for (const m of (Array.isArray(o.material) ? o.material : [o.material])) m.needsUpdate = true; });
  }
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(-1.8, 5.5, 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(GRAPHICS.shadowMapSize, GRAPHICS.shadowMapSize);
  const sc = sun.shadow.camera;
  sc.left = -2.2; sc.right = 2.2; sc.top = 2.2; sc.bottom = -2.2; sc.near = 1; sc.far = 12;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.01;
  // 光源和阴影相机都是固定的，镜头怎么动阴影贴图都不变：只在投影的东西（车、元素、Toggle）动了的帧重算
  sun.shadow.autoUpdate = false;
  scene.add(sun);

  // ---------- 画质档位（第 14 节：低 / 中 / 高）----------
  const graphics = createGraphics({ THREE, TSL }, renderer, scene, camera, sun);
  // 画面设置是五项自定义值（设置 →「画面」）；低 / 中 / 高只是预设，tierName 是对得上的那一档或 'custom'
  let gfxValues = loadGfx().values;
  let tier = graphics.apply(gfxValues);
  let tierName = graphics.name;
  venue.setQuality(gfxValues.venue || 'full');
  applyEnvLight(gfxValues.envLight !== false);

  // ---------- 开局设置（8.1）：沿用上一次的设置；打开页面时先进主菜单（3D 展台） ----------
  // baseSetup：主菜单里配置好的（场地布局设置 / 预设槽，存 localStorage）；setup：当前正在跑的这一局（模式、自动阶段由菜单项决定）
  const last = loadLastSetup();
  let baseSetup = last.setup;
  let setup = baseSetup;
  let autonCode = last.code;             // 自动程序代码（阶段 8 的编辑框编辑；随预设一起保存）
  let matchOpts = loadMatchOpts();
  const otherAlliance = (a) => (a === 'red' ? 'blue' : 'red');
  /** 开局设置里拖出来的自定义起点（只给 P1；按 js/startPose.js 再查一遍，不合规就退回默认起点） */
  const customStart = (s) => {
    if (!s.start) return null;
    const r = checkStart({ field: FIELD, robot: robotFor(s.robot || 'dr4b'), elements: ELEMENTS, layout, alliance: s.alliance, side: s.side,
      x: s.start.x, y: s.start.y, heading: s.start.heading });
    return r.ok ? r.pose : null;
  };
  const startFor = (s, i, alliance) => {
    const p = s.auton && s.programs ? s.programs[i] : null;
    return (p && p.start) || (i === 0 && customStart(s)) || FIELD.startPositions[`${alliance}-${s.side}`];
  };
  /** 这一局每辆车的车型：P1 用开局设置里选的；双人对战 P2 用对战设置里选的；AI 对手固定 DR4B */
  const robotTypes = (s) => [s.robot || 'dr4b', s.players === 2 && !s.ai ? (s.p2Robot || 'dr4b') : 'dr4b'];
  // Skills 场地：所有 Goal 开局是空的（手册 RSC4.3），其余元素和对战一样
  const skillsLayout = { ...layout, goals: {} };
  const buildConfig = (s) => ({
    field: FIELD, elements: ELEMENTS, robot: robotFor(robotTypes(s)[0]), robots: robotTypes(s).map(robotFor), physics: PHYSICS,
    layout: s.skills ? skillsLayout : layout,
    hz: tier.physicsHz, stage: STAGE,
    setup: { mode: s.mode, auton: s.auton, skills: s.skills || null },
    skills: s.skills ? SKILLS : null, skillsLoadOrder: s.skillsOrder || 'red',
    alliance: s.alliance, preloadUp: s.preloadUp,
    // 单人模式设置页里给本方两个 Loader 单独设的那一组（按 1–4 换装填状态之前一直按它补）
    loadCustom: s.load ? loadCustomFor(FIELD, s.alliance, s.load) : null,
    // 自动程序里写了合规的 setStart(...)（编辑器里已经按 js/startPose.js 查过）就摆在那儿，否则默认起点
    start: startFor(s, 0, s.alliance),
    match: MATCH, waitForContinue: matchOpts.waitForContinue, despawn: matchOpts.despawnLying, feel: feelForWorker(),
    // 双人对战 / AI 对战：1 号车是另一方，起点在同一侧（左 / 右）的对面象限
    players: s.players === 2 ? 2 : 1,
    p2: s.players === 2 ? { alliance: otherAlliance(s.alliance), start: startFor(s, 1, otherAlliance(s.alliance)) } : null,
    // AI 对战：1 号车交给 js/aiOpponent.js（难度在开局设置页的「AI 对手」卡里选，见 soloSetup.js）
    ai: s.ai ? { enabled: true, level: s.ai.level } : null,
    // 自动程序（自动段测试 / 双人对战开了自动阶段时由编辑器转译好）：每辆车一份指令，没有就是 null（车停着）
    auton: s.programs ? s.programs.map((p) => (p && p.steps && p.steps.length ? { steps: p.steps } : null)) : null,
  });

  // ---------- 场地、机器人、元素、Toggle 外观 ----------
  // 地胶不用法线贴图：大平面上的法线贴图靠屏幕导数算切线，镜头一动光照就一闪一闪（队伍反馈），拼图接缝画在颜色贴图里
  scene.add(buildFieldView(THREE, FIELD, { stage: STAGE }));
  // 容量：场上初始 37 Pin + 36 Cup + Preload + Match Load（计时模式每方 10 + 10；无限训练不限量，受物理回传上限约束）
  const elementViews = createElementViews({ THREE, TSL }, { elements: ELEMENTS }, { pins: 160, cups: 160, bodies: PHYSICS.maxBodies });
  scene.add(elementViews.pins, elementViews.cups, elementViews.cupsClear, elementViews.blobs);
  const toggleView = createToggleViews(THREE, FIELD, ELEMENTS.colors);
  scene.add(toggleView.mesh);
  // 元素的接触阴影常开（对准 Pin / Cup 用）；开了实时阴影就把它调淡一点
  elementViews.setBlobs(true, tier.shadows ? 0.5 : 1);
  const blobGeo = makeBlobGeometry(THREE), blobMat = makeBlobMaterial(THREE, 0.65);
  /**
   * 一辆车的外观 + 假阴影 + 相机（单人模式只有 P1；双人模式再加 P2，见 applyReady）。
   * id：物理回传 id（Worker 最先登记车：0 = P1，1 = P2）；联机客机上自己的车是 1 号，所以 id 和槽位不总是一样。
   * block：快照头部里这辆车的数据块（SNAP.ROBOT / SNAP.ROBOT2）。
   */
  function makeSlot(id, alliance, cam, cameraRig, type = 'dr4b', block = id) {
    const view = createRobotView(THREE, robotFor(type), alliance);
    scene.add(view.group);
    // 低画质档关掉实时阴影后，车底下的假阴影（元素的在 elementViews.blobs 里）；底盘 0.31 × 0.41m，渐变边缘淡出，所以取大一圈
    const blob = new THREE.Mesh(blobGeo, blobMat);
    blob.scale.set(0.62, 1, 0.78);
    blob.renderOrder = -1;
    blob.visible = !tier.shadows;
    scene.add(blob);
    return { i: id, alliance, type, view, blob, camera: cam, rig: cameraRig, block: robotBlock(block), lastLift: NaN, lastClaw: NaN,
      pos: new THREE.Vector3(), camPrev: new Float64Array(16) };
  }
  function dropSlot(sl) { scene.remove(sl.view.group); sl.view.dispose(); scene.remove(sl.blob); }

  // 渲染循环的状态（Worker 事件、换场地时也会用到，所以放在前面）
  const euler = new THREE.Euler();
  // 联机客机本地预测用的临时量（每帧复用）
  const _predPos = new THREE.Vector3(), _predQuat = new THREE.Quaternion(), _predYaw = new THREE.Quaternion();
  // 抓着的元素跟着预测的车走：权威车姿态的逆 × 元素姿态 = 元素在车上的相对姿态，再乘上预测的车姿态
  const _authInv = new THREE.Matrix4(), _predM = new THREE.Matrix4(), _elM = new THREE.Matrix4(), _one = new THREE.Vector3(1, 1, 1);
  const _elP = new THREE.Vector3(), _elQ = new THREE.Quaternion(), _elS = new THREE.Vector3(), _loc = new THREE.Vector3();
  const Y_AXIS = new THREE.Vector3(0, 1, 0);
  // 帧率上限（单独设置，和画质档位无关）对应的最短帧间隔；0 = 不限
  let fpsCap = loadFps();
  let minFrameMs = fpsCap > 0 ? 1000 / fpsCap : 0;
  let forceRender = 3;                                          // 接下来至少再画几帧（换场地、切画质、窗口变化等）
  function requestRender(n = 1) { if (n > forceRender) forceRender = n; }

  // ---------- 输入 ----------
  const controls = loadControls();
  const input = new Input(controls, { snapKeyboard: lanGuest });
  // 双人对战 / AI 对战的第二个玩家；单人模式不用它。两个人共用一个键盘时它读 P2 那套键位（IJKL / 方向键）
  const input2 = new Input(controls, { keyboard: false, keymap: 'keyboard2' });
  // 联机客机：状态一变就发输入（不等渲染帧；后台标签页里 rAF 停了也能把最后一下按键发出去）
  input.onChange = () => { if (lanGuest && net) net.sendInput(input.state); };
  /**
   * 双人对战：把检测到的两个设备分给两个玩家（两个手柄、键盘 + 手柄、两个人共用一个键盘都行）。
   * d：{ kind: 'keyboard' | 'gamepad', index, keymap, name }
   *   只有一个人用键盘（键盘 + 手柄）→ 他用**标准键位**，和单人完全一样（WASD + I/K + J/L）；
   *   两个人共用一个键盘 → 一人一半：检测阶段已经按「按了哪个键」分好了 keyboard1 / keyboard2。
   */
  function assignDevices(devices) {
    const ds = devices || [];
    const shared = ds.filter((d) => d && d.kind === 'keyboard').length > 1;   // 两个人共用一个键盘
    const set = (inp, d, half) => {
      inp.useKeyboard = !d || d.kind === 'keyboard';
      inp.useGamepad = !d || d.kind === 'gamepad';
      inp.padIndex = d && d.kind === 'gamepad' ? d.index : -1;
      inp.setKeymap(shared ? (d && d.keymap) || half : 'keyboard');
      inp.device = d || null;
    };
    set(input, ds[0], 'keyboard1');
    set(input2, ds[1], 'keyboard2');
  }
  /** 回到单人：键盘（P1 键位）+ 手柄 + 触控都给 P1 */
  function resetDevices() {
    input.useKeyboard = true; input.useGamepad = true; input.padIndex = -1; input.device = null;
    input.setKeymap('keyboard');
    input2.useKeyboard = false; input2.useGamepad = true; input2.padIndex = -1; input2.device = null;
    input2.setKeymap('keyboard2');
  }

  // ---------- 物理 Worker ----------
  // 联机客机不跑本地物理：remote 模式下位姿从房主的 WebSocket 来（见 netplay.js）
  const physics = new PhysicsProxy(PHYSICS.maxBodies, { remote: lanGuest });
  physics.input = input.state;
  const toggleIds = [];
  const elMeta = new Map();             // 元素 id → { kind, colors, cupUp }（轨迹小地图画 Pin / Cup 用）
  let phase = -1;                       // 当前比赛阶段（PHASE）
  let autonResult = null;

  // ---------- 相机 + 车的外观（每个玩家一套）----------
  const rig = new CameraRig(THREE, camera, FIELD);
  const rig2 = new CameraRig(THREE, camera2, FIELD);
  const slots = [makeSlot(0, setup.alliance, camera, rig, setup.robot)];

  // ---------- 视角 / 手感（设置 →「视角 / 手感」，参数在 controls.feel）----------
  // 抓着的元素的下投影（堆叠对齐用，见 heldShadow.js）：每个人类玩家一个（AI 那辆车不画）
  const heldShadows = [createHeldShadow(THREE), createHeldShadow(THREE)];
  for (const g of heldShadows) scene.add(g.group);
  const kindOf = (id) => { const mt = elMeta.get(id); return mt ? mt.kind : 'pin'; };
  /** 把手感设置应用到两台相机上（启动时、设置里改了之后） */
  function applyFeel() {
    const f = controls.feel;
    for (const r of [rig, rig2]) {
      r.station = f.station === 'high' ? 'high' : 'real';
      r.eyeHeight = f.eyeHeight; r.eyeBack = f.eyeBack; r.track = f.track;
      r.headScale = f.headScale;
      r.snap = true;
    }
    // 操控延迟 / 底盘惯性 / 升降晃动：在 Worker 里按物理步做（固定步长，和帧率无关）
    if (typeof physics !== 'undefined' && physics) physics.send({ type: 'feel', feel: feelForWorker() });
    requestRender(2);
  }
  // ---------- 实车手感：队伍 usercontrol（js/driverCode.js）----------
  // 每个玩家一份：自动程序编辑框里 P1 / P2 那份程序有 usercontrol 就用它，没有就用队伍实车那一份
  const drivers = [null, null];
  function refreshDrivers() {
    let st = null;
    try { st = loadStore(); } catch (e) { st = null; }
    const upIdx = [].concat(controls.gamepad.liftUp || []);
    const liftUpButtons = Object.keys(V5_BTN).filter((n) => upIdx.indexOf(V5_BTN[n]) >= 0);
    for (let i = 0; i < 2; i++) {
      const p = st && st.progs[i];
      drivers[i] = driverFor(p && p.lang === 'cpp' ? p.code : '', { liftUpButtons, defaultStopping: controls.driveStopping || ROBOT.drive.codeDefaultStopping });
    }
    input.setDriver(drivers[0]);
    input2.setDriver(drivers[1]);
  }
  function driverInfo() {
    const d = drivers[0];
    if (!d || controls.driveFrom === 'sim') return t('drv.off');
    const sc = currentScale(d);
    return t('drv.infoFmt', {
      src: t(d.source === 'team' ? 'drv.infoTeam' : 'drv.infoPasted'),
      mode: (d.tank ? 'tank' : 'arcade') + '(Axis' + d.axesUsed.join('/') + ')',
      l: d.leftMotors, r: d.rightMotors, ms: Math.round(d.periodMs), n: d.motorCount,
      cur: sc < 1 ? t('drv.cur', { p: Math.round(sc * 100) }) : '', lift: d.liftLearned ? t('drv.lift') : '',
      stop: t('drv.stop', { b: d.defaultBrake + (d.isPros ? ' (PROS)' : '') }),
    });
  }
  refreshDrivers();
  /** 底盘马达（设置里的绿 / 蓝）：主线程的配置（预测、AI、自动程序换算、声音用）和 Worker 里正在跑的车一起换 */
  function applyDriveMotorSetting() {
    applyDriveMotor(ROBOT.drive, controls.driveMotor);
    applyDriveMotor(CASCADE.drive, controls.driveMotor);
    if (typeof physics !== 'undefined' && physics) physics.send({ type: 'driveMotor', value: controls.driveMotor });
  }
  applyDriveMotorSetting();
  function feelForWorker() {
    const f = controls.feel;
    const out = { inputDelay: f.inputDelay || 0, driveInertia: f.driveInertia || 0, liftSway: f.liftSway == null ? 1 : f.liftSway };
    // 实车手感：马达多于 8 个时 V5 主控给每个马达的电流变少（底盘堵转扭矩跟着降）
    if (controls.driveFrom !== 'sim') out.stallScale = [currentScale(drivers[0]), currentScale(drivers[1])];
    // 联机房主：1 号车（客机）去掉人为的操控延迟 / 底盘惯性 —— 网络往返和插值已经让手感变慢
    if (lanHost) { out.inputDelay2 = 0; out.driveInertia2 = 0; }
    return out;
  }
  applyFeel();
  // 鼠标转头：只看光标在哪（不抢指针、不用 pointer lock）；光标离开窗口 / 窗口失焦就回正
  let mouseIn = false, mouseX = 0, mouseY = 0;
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    mouseIn = true; mouseX = e.clientX; mouseY = e.clientY;
  });
  document.addEventListener('mouseout', (e) => { if (!e.relatedTarget) mouseIn = false; });
  // 比赛 / 训练中鼠标一段时间不动就隐藏光标（菜单、暂停、面板打开时不隐藏）；一动就出来
  const CURSOR_HIDE_MS = 2500;
  let lastMouseMove = performance.now();
  window.addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch') lastMouseMove = performance.now(); }, { passive: true });
  setInterval(() => {
    const playing = shell.state === 'game' && !userPaused && !anyPanelOpen();
    document.body.classList.toggle('cursor-hidden', playing && performance.now() - lastMouseMove > CURSOR_HIDE_MS);
  }, 250);
  window.addEventListener('blur', () => { mouseIn = false; });
  /**
   * 每帧：光标位置 → 两台相机的转头目标。
   *   'cursor'：分屏时只动光标所在那一半的玩家（横向位置按那个视口算）；单人时按整个窗口
   *   'p1'：只给 P1，按整个窗口宽度算；'off'：都不转
   */
  function updateHeadTargets(uiMode) {
    const mode = controls.feel.head;
    let h1 = 0, h2 = 0;
    if (!uiMode && mouseIn && mode !== 'off') {
      const W = window.innerWidth, H = window.innerHeight;
      if (isSplit() && mode === 'cursor') {
        const lr = splitLayout === 'h';                          // 左右分屏：P1 在左；上下分屏：P1 在上
        const p2 = lr ? mouseX >= W / 2 : mouseY >= H / 2;
        const x0 = lr && p2 ? W / 2 : 0, w = lr ? W / 2 : W;
        const v = headCurve(((mouseX - x0) / Math.max(1, w)) * 2 - 1);
        if (p2) h2 = v; else h1 = v;
      } else h1 = headCurve((mouseX / Math.max(1, W)) * 2 - 1);
    }
    rig.headTarget = h1; rig2.headTarget = h2;
  }
  let splitLayout = 'v';                // 双人分屏：'v' 上下（P1 上）/ 'h' 左右（P1 左）
  const splitViews = [{ camera, x: 0, y: 0, w: 1, h: 1 }, { camera: camera2, x: 0, y: 0, w: 1, h: 1 }];
  /** 这一局要不要分屏：双人对战才分屏；AI 对战 / 局域网联机虽然场上也是两辆车，但人独占整个画面 */
  const isSplit = () => slots.length === 2 && !(setup && setup.ai) && !(setup && setup.lan);
  /** 两个视口的位置和两台相机的宽高比（窗口变化、进出双人模式时调用） */
  function updateAspects() {
    const W = window.innerWidth, H = window.innerHeight;
    if (isSplit()) {
      const [a, b] = splitViews;
      if (splitLayout === 'h') { const w = Math.floor(W / 2); Object.assign(a, { x: 0, y: 0, w, h: H }); Object.assign(b, { x: w, y: 0, w: W - w, h: H }); }
      else { const h = Math.floor(H / 2); Object.assign(a, { x: 0, y: 0, w: W, h }); Object.assign(b, { x: 0, y: h, w: W, h: H - h }); }
      camera.aspect = a.w / a.h; camera2.aspect = b.w / b.h;
      camera2.updateProjectionMatrix();
    } else camera.aspect = W / H;
    camera.updateProjectionMatrix();
    requestRender(2);
  }

  // ---------- 界面：外壳（主菜单 / 比赛外框）、暂停菜单、设置、场地布局、机器人配置、手机按键、HUD ----------
  const perf = el('div', 'perf panel hidden');
  uiRoot.appendChild(perf);
  const devLayer = el('div', 'dev-layer hidden');
  uiRoot.appendChild(devLayer);

  const touch = new TouchControls(uiRoot, input, controls, (a) => handleAction(a));
  const settings = createSettings(uiRoot, {
    input, input2, touch, fullscreen: enterFullscreenLandscape,
    onFeel: () => applyFeel(),
    onDriver: () => { refreshDrivers(); applyFeel(); },
    onDriveMotor: () => applyDriveMotorSetting(),
    driverInfo,
    onOverlay: () => { ctlPads.applyOpts(controls.overlay); requestRender(); },
    exposure: { get: () => renderer.toneMappingExposure, set: (v) => { renderer.toneMappingExposure = v; saveExposure(v); requestRender(2); } },
    tone: { get: loadTone, set: (v) => { saveTone(v); graphics.setToneMapping(toneConst(THREE, v)); requestRender(3); } },
    physicsInfo: () => [
      ['phys.hz', tier.physicsHz + ' Hz'], ['phys.solver', PHYSICS.solverIterations], ['phys.gravity', PHYSICS.gravity + ' m/s²'],
      ['phys.snapR', '±' + Math.round(PHYSICS.stacking.maxLateralOffset * 1000) + ' mm'], ['phys.toggleSnap', PHYSICS.toggle.snapDeg + '°'],
      ['phys.despawn', PHYSICS.despawn.lyingSeconds + ' s'], ['phys.backend', backendName],
    ],
  }, {
    graphics: graphicsSettingsTab({
      get: () => tierName, set: (n) => { if (GRAPHICS.tiers[n]) applyGfx({ ...GRAPHICS.tiers[n] }); },
      getVal: (k) => gfxValues[k], setVal: (k, v) => applyGfx({ ...gfxValues, [k]: v }),
      getFps: () => fpsCap, setFps: (v) => { fpsCap = v; saveFps(v); minFrameMs = v > 0 ? 1000 / v : 0; lastFrameAt = 0; requestRender(2); },
    }),
    physics: matchSettingsTab((o) => {
      matchOpts = o;
      physics.send({ type: 'matchOpts', waitForContinue: o.waitForContinue });
      physics.send({ type: 'despawn', value: o.despawnLying });
    }, PHYSICS.despawn.lyingSeconds),
  });
  const hud = createHud(uiRoot, { toggleIds: FIELD.toggles.map((x) => x.id), alliance: setup.alliance });
  const overlay = createMatchOverlay(uiRoot, () => input.pressContinue());
  const summary = createSummary(uiRoot, { again: () => play(setup), setup: () => { toMenu(); soloUI.open(setup.kind || 'solo'); } });
  /** 主菜单改了开局设置：存下来、重新布置场地（展台上立刻能看到） */
  const setBase = (s, code) => {
    baseSetup = s;
    if (code !== undefined) autonCode = code;
    saveLastSetup(baseSetup, autonCode);
    shell.refreshPlate();
    restart(baseSetup);
  };
  // 单人模式设置页：队伍 / 机器人 / Loader 装填 / 规则 / 起点，底栏 返回 / 设置 / 训练 / 开始
  const sameSetup = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const soloUI = createSoloSetup(uiRoot, {
    field: FIELD, elements: ELEMENTS, layout, robotFor, robotStats,
    getSetup: () => baseSetup,
    captureDevice: (o) => captureDevice({ ...o, controls }),
    // 拖出来的起始位置只对这一局生效（队伍 2026-12-07）：开这一局用它，存下来的设置里不留，下次打开还是默认起点
    // kind：solo / auton / versus / ai / skills（同一个设置页，按模式多几张卡片）；save = 要存回主菜单的那份（Skills 不改队伍 / 起点）
    onPlay: (s, mode, kind, extra, save) => {
      baseSetup = { ...(save || s), start: null };
      saveLastSetup(baseSetup, autonCode);
      shell.refreshPlate();
      startKind({ ...s, mode, kind }, kind, extra);
    },
    onBack: (s) => { if (!sameSetup({ ...s, start: null }, baseSetup)) setBase({ ...s, start: null, mode: baseSetup.mode }); },
    // 设置盖在这一页上面；关掉后刷新参数条（底盘马达齿轮盒可能换了）
    onSettings: () => {
      const m = settings.modal, prev = m.onClose;
      m.onClose = () => { m.onClose = prev; if (prev) prev(); if (soloUI.isOpen) soloUI.refresh(); };
      settings.open();
    },
  });
  // 自动程序编辑器（队伍要求：自动段测试先输入自动程序）+ 比赛里的轨迹小地图
  const autonEditor = createAutonEditor(uiRoot, {
    toast: (text, bad) => toast(uiRoot, text, bad),
    // 升降马达角度 → 爪高（编辑器的转译结果里显示用）：按 P1 选的车型换算（DR4B 连杆角 / Cascade 绕线轮）
    liftMM: (deg) => {
      const L = robotFor(baseSetup.robot).lift, [th0, th1] = liftThetaRange(L);
      return liftHeightFromTheta(L, Math.min(th1, Math.max(th0, th0 + deg / L.gearRatio * Math.PI / 180)));
    },
  });
  const minimap = createMinimap(uiRoot, { field: FIELD, colors: ELEMENTS.colors, robot: { width: ROBOT.chassis.width, length: ROBOT.startSize } });
  // 机器人预设槽里的「自动程序」= 编辑器里 P1 的程序
  const presetsUI = createPresetsDrawer(uiRoot, {
    field: FIELD, robotSketch: robotSketch(), robotSpecs: robotSpecs(),
    getSetup: () => baseSetup, getCode: () => autonEditor.serialize(),
    onLoad: (s, code) => { autonEditor.deserialize(code); setBase(s, code); },
    toast: (text) => toast(uiRoot, text),
  });
  const shell = createShell(uiRoot, {
    onNav: (id) => navigate(id),
    onPause: () => setPaused(true),
    onStart: () => physics.send({ type: 'matchStart' }),
    onView: () => rig.next(),
    getPlate: () => baseSetup,
  });
  const pauseMenu = createPauseMenu(uiRoot, {
    resume: () => setPaused(false),
    speed: (s) => setSpeed(s),
    view: () => rig.next(),
    restart: () => play(setup),
    reset: () => play(setup),
    home: () => {
      const guest = setup.lan && setup.lan.role === 'guest';
      physics.send({ type: 'resetRobot', robot: guest ? 1 : 0, start: guest && setup.p2 ? setup.p2.start : startFor(setup, 0, setup.alliance) });
    },
    settings: () => settings.open(),
    controls: () => settings.open('bindings'),
    perf: () => { perf.classList.toggle('hidden'); syncPauseToggles(); },
    coords: () => { devLayer.classList.toggle('hidden'); syncPauseToggles(); },
    menu: () => toMenu(),
  });
  const syncPauseToggles = () => pauseMenu.setToggles(!perf.classList.contains('hidden'), !devLayer.classList.contains('hidden'));
  /** AI 方案里的 setStart → 合规的开局位姿（AI 固定开 DR4B），不合规 = null（用默认起点） */
  const placeAiStart = (st, alliance, side) => {
    const r = checkStart({ field: FIELD, robot: ROBOT, elements: ELEMENTS, layout, alliance, side, x: st.x, y: st.y, heading: st.h });
    return r.ok ? r.pose : null;
  };
  /** 开局设置页点了「开始 / 训练 / 下一步」：按模式开一局（要写自动程序的先打开编辑器） */
  function startKind(s, kind, extra) {
    const other = otherAlliance(s.alliance);
    if (kind === 'versus') {
      // 双人对战：两个人的设备在设置页「玩家 2」卡里检测好了；开了自动阶段就两个人各写各的自动程序
      splitLayout = extra.layout;
      assignDevices(extra.devices);
      const v = { ...s, mode: 'timed', players: 2, p2Robot: extra.p2Robot };
      if (!v.auton) { play(v); return; }
      autonEditor.open({ players: 2, side: v.side, alliances: [v.alliance, other], onStart: ({ programs, trail }) => play({ ...v, programs, trail }) });
      return;
    }
    resetDevices();
    if (kind === 'ai') {
      // AI 对战：自动阶段选「关」就直接从手动阶段开打；开着就先写自己的自动程序，AI 按难度挑开局方案和起点
      const a = { ...s, mode: 'timed', players: 2, ai: { level: extra.level } };
      if (!a.auton) { play(a); return; }
      autonEditor.open({
        players: 1, side: a.side, alliances: [a.alliance],
        onStart: ({ programs, trail }) => play({ ...a, programs: [programs[0], aiProgram(extra.level, other, a.side, placeAiStart)], trail }),
      });
      return;
    }
    const needCode = (kind === 'auton' || (kind === 'skills' && s.skills === 'auton')) && s.mode === 'timed';
    if (needCode) {
      autonEditor.open({ players: 1, side: s.side, alliances: [s.alliance], onStart: ({ programs, trail }) => play({ ...s, auton: true, programs, trail }) });
      return;
    }
    play(s);
  }
  const ptags = createPlayerTags(uiRoot);
  // 局域网联机：建房 / 加入房间（带 ?lan=… 重新加载整个页面，见 netplay.js）
  const lanUI = createLanSetup(uiRoot, {
    alliance: baseSetup.alliance,
    onHost: (room, alliance) => location.assign(`${location.pathname}?lan=host&room=${room}&alliance=${alliance}`),
    onJoin: (room, server) => location.assign(`${location.pathname}?lan=join&room=${room}${server ? '&server=' + encodeURIComponent(server) : ''}`),
    onP2P: (role, alliance) => location.assign(`${location.pathname}?lan=${role}&p2p=1${role === 'host' ? '&room=' + newRoomCode() + '&alliance=' + alliance : ''}`),
  });
  // 屏幕遥控器（SPEC 9.4）：每个人类玩家一个，实时同步摇杆和按键
  const ctlPads = createControllerOverlay(uiRoot, controls.overlay);
  const padInfo = [{ clock: '', phase: '', liftIn: null, auto: false, alliance: 'red', show: false }, { clock: '', phase: '', liftIn: null, auto: false, alliance: 'blue', show: false }];
  const overlayOn = () => (controls.overlay.show == null ? overlayDefaultShow() : !!controls.overlay.show);
  ptags.show(false);
  const keyLabel = (code) => (code ? code.replace(/^Key|^Digit/, '') : '');
  const devInfo = (inp) => {
    const d = inp.device;
    if (!d) return { device: inp.useKeyboard ? 'keyboard' : 'gamepad', label: '' };
    // 两个人共用一个键盘时标签上写清楚用的是哪半边（P1 键位 / P2 键位）；只有一个人用键盘就是标准键位
    const kbLabel = () => t(inp.keymapName === 'keyboard1' ? 'ptag.keys1' : inp.keymapName === 'keyboard2' ? 'ptag.keys2' : 'ptag.keyboard');
    return { device: d.kind, label: d.kind === 'gamepad' ? t('vs.padName', { name: d.name }) : kbLabel() };
  };
  /** 这个玩家的「切换视角」键（手柄玩家没有键盘键可写） */
  const viewKeyOf = (inp) => (inp.useKeyboard ? keyLabel(((controls[inp.keymapName] || {}).view || [])[0]) : '');
  const refreshTags = () => {
    if (slots.length !== 2) return;
    const d1 = devInfo(input), d2 = devInfo(input2);
    ptags.update([
      { ...d1, alliance: slots[0].alliance, view: rig.name, viewKey: d1.device === 'keyboard' ? viewKeyOf(input) : '' },
      { ...d2, alliance: slots[1].alliance, view: rig2.name, viewKey: d2.device === 'keyboard' ? viewKeyOf(input2) : '' },
    ]);
  };
  rig.onChange = refreshTags;
  rig2.onChange = refreshTags;
  const rotateHint = el('div', 'rotate-hint');
  rotateHint.textContent = t('rotate.hint');
  uiRoot.appendChild(rotateHint);

  // AI 对战：屏幕左下角的小标签（难度 + AI 正在干什么），方便看出 AI 的决策
  const aiTag = (() => {
    const lv = el('b', 'ai-lv');
    const node = el('span', 'ai-node');
    const mode = el('span', 'ai-mode');
    const root = el('div', 'ai-tag hidden');
    root.append(el('span', 'ai-dot'), lv, node, mode);   // 注意：main.js 里的 el() 只认 (tag, class)
    uiRoot.appendChild(root);
    return {
      show(level) { lv.textContent = t('ai.lv.' + level); root.classList.remove('hidden'); },
      hide() { root.classList.add('hidden'); },
      set(st) {
        if (!st) return;
        lv.textContent = t('ai.lv.' + st.level);
        node.textContent = t('ai.node.' + st.node);
        mode.textContent = st.level === 'dynamic' ? t('ai.mode.' + st.mode) + ' ' + (st.lead >= 0 ? '+' : '') + st.lead : '';
        root.classList.toggle('rage', st.mode === 'rage');
      },
    };
  })();

  // 装填状态选择器（键盘 1–4 / 手柄十字键）：切换时弹出四种样式的图示
  const loadPicker = createLoadPicker(uiRoot, LOAD_MODES);
  const pickerHalf = (i) => {
    if (slots.length !== 2 || !document.body.classList.contains('versus')) return '';
    return splitLayout === 'h' ? (i === 0 ? 'left' : 'right') : (i === 0 ? 'top' : 'bottom');
  };
  input.onLoadMode = (m) => { if (shell.state === 'game') loadPicker.show(m, { alliance: slots[0] ? slots[0].alliance : setup.alliance, device: input.useKeyboard ? 'keyboard' : 'gamepad', half: pickerHalf(0) }); };
  input2.onLoadMode = (m) => { if (shell.state === 'game' && slots[1]) loadPicker.show(m, { alliance: slots[1].alliance, device: input2.useKeyboard ? 'keyboard' : 'gamepad', half: pickerHalf(1) }); };

  // 手柄操作界面（队伍要求）：主菜单 / 面板 / 暂停时，手柄摇杆选中、A 确认、B 取消
  const padUI = createPadUI({
    controls,
    pads: () => Input.gamepads(),
    active: () => shell.state === 'menu' || userPaused || anyPanelOpen(),
    layers: () => [
      ...[...uiRoot.querySelectorAll('.modal-wrap')].filter((n) => !n.classList.contains('hidden')),
      pauseMenu.isOpen ? pauseMenu.root : null,
      presetsUI.isOpen ? presetsUI.root : null,
      shell.state === 'menu' ? shell.menu : null,
    ].filter(Boolean),
    cancel: () => handleAction('pause'),
  });

  // ---------- 界面状态：主菜单（展台）/ 比赛 ----------
  let userPaused = false;
  /** 物理暂停 = 比赛中按了暂停；主菜单里物理照常跑（元素能落稳），只是锁住操控输入 */
  function syncPause() {
    const inGame = shell.state === 'game';
    physics.setPaused(userPaused && inGame);
    pauseMenu.show(userPaused && inGame);
    input.setLocked(!inGame);
    input2.setLocked(!inGame);
  }
  /**
   * 双人对战：两个玩家各用自己的设备、各一个视口（分屏）；
   * AI 对战：场上也是两辆车，但第二辆由 Worker 里的 AI 开，界面不分屏（人独占整个画面）。
   * 局域网联机：也不分屏（两个人各看自己的屏幕），P2 的输入来自网络。
   */
  function setVersus(on, split = true) {
    physics.input2 = lanHost ? lanRemoteInput : (on && split ? input2.state : null);
    const b = document.body.classList;
    b.toggle('versus', on && split);
    b.toggle('split-h', on && split && splitLayout === 'h');
    b.toggle('split-v', on && split && splitLayout !== 'h');
    b.toggle('vs-ai', on && !split && !(setup && setup.lan) && !lanHost);
    ctlPads.setMode(on && split ? (splitLayout === 'h' ? 'split-h' : 'split-v') : 'single');
    ptags.show(on && split);
    if (on && split) refreshTags();
  }
  // 队伍要求：暂停、返回（中止比赛）不再放音效
  function setPaused(p) {
    userPaused = p;
    syncPause();
    if (p) audio.silenceMotors();
  }
  function setSpeed(s) { physics.setTimeScale(s); pauseMenu.setSpeed(s); }
  function enterGame() {
    presetsUI.close();
    userPaused = false;
    shell.setState('game');
    rig.setOrbit(false);
    rig.setOwn(setup.alliance);
    if (slots[1]) rig2.setOwn(slots[1].alliance);
    setVersus(setup.players === 2, !setup.ai && !setup.lan);
    syncPause();
    updateToolbar();
  }
  async function toMenu() {
    if (LAN) { leaveLan(); return; }        // 联机：退出房间、回到不带 ?lan= 的主菜单
    audio.silenceMotors();
    userPaused = false;
    if (summary.modal.isOpen) summary.modal.close();
    shell.setState('menu');
    setVersus(false);
    resetDevices();
    aiTag.hide();
    rig.setOrbit(true);
    setSpeed(1);
    syncPause();
    await restart(baseSetup);
  }
  /** 联机：断开连接，重新加载成普通主菜单 */
  function leaveLan() {
    if (net) { net.close(); net = null; }
    location.assign(LAN && LAN.home ? LAN.home : location.pathname);
  }
  /** 开一局：按 s 重新布置场地、进入比赛界面；计时模式直接开始倒计时 */
  async function play(s) {
    // 联机客机：「重新开始」由房主重建世界，新的 start 消息到达时统一应用（见 applyLanStart）
    if (lanGuest) { if (net) net.sendRestart(); return; }
    // Cascade 配置校验（SPEC 6.3b）：底座段 ≤ 18"、桅杆最高点 ≤ 50"，不满足就报错、不开始
    for (const ty of robotTypes(s)) {
      if (ty !== 'cascade') continue;
      const errs = validateCascade(CASCADE);
      if (errs.length) { toast(uiRoot, errs.map((e) => t(e.key, { v: e.v })).join('；'), true); return; }
    }
    refreshDrivers();                 // 自动程序编辑框里的程序可能刚改过：手动阶段照新的 usercontrol
    applyFeel();
    const ready = await restart(s);
    if (!ready) return;
    enterGame();
    // 联机房主：把新世界（setup + 刚体表 + 比分）发给客机，再开始计时，保证客机先拿到 start 再收到阶段事件
    if (lanHost && net && net.peerPresent) lanHostStarted(ready);
    if (s.mode === 'timed') physics.send({ type: 'matchStart' });
  }
  function navigate(id) {
    if (id === 'practice' || id === 'field') { presetsUI.close(); soloUI.open('solo'); }
    else if (id === 'auton' || id === 'versus' || id === 'ai' || id === 'skills') { presetsUI.close(); soloUI.open(id); }
    else if (id === 'free') play({ ...baseSetup, mode: 'free' });
    else if (id === 'lan') { presetsUI.close(); lanUI.open(); }
    else if (id === 'robot') presetsUI.isOpen ? presetsUI.close() : presetsUI.open();
    else if (id === 'controls') settings.open('bindings');
    else if (id === 'settings') settings.open();
  }
  /** 有没有打开着的面板 / 抽屉（手柄导航、锁输入都看它） */
  function anyPanelOpen() {
    return settings.modal.isOpen || soloUI.isOpen
      || lanUI.modal.isOpen || (lanLobby && lanLobby.modal.isOpen)
      || autonEditor.modal.isOpen || summary.modal.isOpen || presetsUI.isOpen;
  }
  function handleAction(a) {
    if (a === 'view') { if (shell.state === 'game') rig.next(); }
    else if (a === 'pause') {
      if (settings.modal.isOpen) { settings.modal.close(); return; }
      if (soloUI.isOpen) { soloUI.close(true); return; }
      if (lanUI.modal.isOpen) { lanUI.modal.close(); return; }
      if (lanLobby && lanLobby.modal.isOpen) { lanLobby.modal.close(); return; }
      if (autonEditor.modal.isOpen) { autonEditor.close(); return; }
      if (summary.modal.isOpen) { summary.modal.close(); return; }
      if (presetsUI.isOpen) { presetsUI.close(); return; }
      if (shell.state === 'game') setPaused(!userPaused);
    }
  }
  input.onAction = handleAction;
  // P2（手柄）：视角键切换自己的视角，暂停键和 P1 的 Esc 一样
  input2.onAction = (a) => { if (a === 'view') { if (shell.state === 'game') rig2.next(); } else handleAction(a); };
  // 浏览器要求音频必须由用户手势启动：第一次点击 / 按键时唤醒 AudioContext（15.3）
  window.addEventListener('pointerdown', unlockAudio, { once: true, passive: true });
  window.addEventListener('keydown', unlockAudio, { once: true, passive: true });
  // 手机：第一次触摸时进入全屏并锁定横屏（9.3）
  window.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch' && touch.visible && !document.fullscreenElement) enterFullscreenLandscape();
  }, { passive: true });
  // 「按键继续」（8.2 第 4 步）：Enter / 空格，或点提示面板上的按钮；主菜单里 Enter = 快速练习
  let waitingContinue = false;
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    const enter = e.code === 'Enter' || e.code === 'NumpadEnter';
    if (shell.state === 'menu' && enter && !e.defaultPrevented && !settings.modal.isOpen && !soloUI.isOpen && !autonEditor.modal.isOpen && !presetsUI.isOpen && !e.target.closest('input, textarea, select')) {
      navigate('practice'); e.preventDefault(); return;
    }
    if (!waitingContinue) return;
    if (enter || e.code === 'Space') { input.pressContinue(); e.preventDefault(); }
  });

  /** 比赛外框的「开始比赛」按钮（计时模式赛前）；暂停菜单里 重新开始 / 重置场地 / 车回起点 */
  function updateToolbar() {
    const timed = setup.mode === 'timed';
    shell.setStartVisible(timed && phase === PHASE.PRE);
    pauseMenu.setMode(timed);
  }

  /** 机器人侧视缩略图用的尺寸（mm）：爪高 300mm 时的连杆节点 */
  function robotSketch() {
    const L = ROBOT.lift;
    const nodes = liftNodes(L, liftThetaFromHeight(L, 300), {});
    const fb = flipperBar(ROBOT);
    let flipper = null;
    if (fb) {
      const a = -fb.rx, hl = fb.half[2] * 1000;
      flipper = { z0: fb.z * 1000 - Math.cos(a) * hl, y0: fb.y * 1000 - Math.sin(a) * hl, z1: fb.z * 1000 + Math.cos(a) * hl, y1: fb.y * 1000 + Math.sin(a) * hl };
    }
    return {
      len: ROBOT.startSize, railBottom: ROBOT.chassis.railBottom, railTop: ROBOT.chassis.railTop, wheelR: ROBOT.drive.wheelDiameter / 2,
      towerZ: L.towerZ, towerTop: L.pivotHeight + 30, pivot: L.pivotHeight, barSpacing: L.barSpacing,
      nodes, clawDrop: L.clawDrop, clawReach: L.clawReach || 0, flipper,
    };
  }
  /**
   * 单人模式设置页的参数条（按当前底盘马达齿轮盒换算的理论值）：
   * speed ft/s = 轮子空载转速 × 轮周长；turn °/s = 两侧反转时 2v / 轮距；up / down 满程升降秒数；reach 爪高范围（英寸）
   */
  function robotStats(type) {
    const rc = robotFor(type), D = rc.drive, L = rc.lift;
    const v = D.motorFreeRpm * D.gearDriving / D.gearDriven / 60 * Math.PI * D.wheelDiameter;   // mm/s
    return { speed: v / 304.8, turn: 2 * v / D.trackWidth * 180 / Math.PI, up: L.timeUp, down: L.timeDown, reach: [L.clawMin / 25.4, L.clawMax / 25.4] };
  }
  /** 机器人规格卡的参数说明 */
  function robotSpecs() {
    const L = ROBOT.lift, D = ROBOT.drive, IN = 25.4, F = L.flipper;
    const inch = (mm) => +(mm / IN).toFixed(2) + '"';
    return [
      ['spec.size', `${inch(ROBOT.startSize)} × ${Math.round(ROBOT.chassis.width)} mm`],
      ['spec.drive', `${D.motorsPerSide * 2} × V5 · ${inch(D.trackWidth)}`],
      ['spec.wheels', `${inch(D.wheelDiameter)} omni ×4 · traction ×2`],
      ['spec.lift', `${inch(L.clawMin)} – ${inch(L.clawMax)}`],
      ['spec.liftTime', `${L.timeUp} s / ${L.timeDown} s`],
      ['spec.claw', `${ROBOT.claw.closedWidth}–${ROBOT.claw.openWidth} mm`],
      ...(F ? [['spec.flipper', `${F.length} mm · ${F.angleDeg}°`]] : []),
    ];
  }

  if (layout.placeholder) {
    const note = el('div', 'corner-note panel');
    note.textContent = t('layout.placeholder');
    uiRoot.appendChild(note);
  }
  if (!check.ok) {
    const bad = el('div', 'error-banner panel');
    bad.textContent = t('layout.invalid') + check.errors.join('；');
    uiRoot.appendChild(bad);
  }
  const dev = createDevOverlay(devLayer, camera);

  // ---------- Worker 事件 ----------
  function onPhase(p) {
    phase = p;
    updateToolbar();
    // 阶段音效（15.3，按真实比赛来）
    if (p === PHASE.PRE) overlay.flash(t('mo.pressStart'), 0, 'hint');
    else if (p === PHASE.COUNTDOWN) { overlay.hideBig(); audio.tick(); minimap.reset(); }
    else if (p === PHASE.AUTON) { overlay.flash(t('mo.auton'), 1200); audio.autonStart(); }
    else if (p === PHASE.GAP) audio.autonEnd();
    else if (p === PHASE.DRIVER) { overlay.hidePanel(); overlay.flash(t('mo.driver'), 1200); audio.whistle(); }
    else if (p === PHASE.GRACE) { overlay.flash(t('mo.disabled'), 0, 'warn'); audio.buzzer(); }
    else if (p === PHASE.OVER) overlay.hideBig();
    else if (p === PHASE.FREE) { overlay.hideBig(); overlay.hidePanel(); }
  }
  let lastScoreTotal = -1;
  physics.onEvent = (msg) => {
    switch (msg.type) {
      case 'score': {
        // 得分涨了给一声（吸附到位 / 计分变化），和记分牌的跳动动画配一对
        const tot = msg.score.red.total + msg.score.blue.total + (msg.score.red.autoBonus || 0) + (msg.score.blue.autoBonus || 0);
        if (lastScoreTotal >= 0 && tot > lastScoreTotal) audio.snap();
        lastScoreTotal = tot;
        hud.setScore(msg);
        break;
      }
      case 'phase': onPhase(msg.phase); break;
      case 'skillsPool': hud.setPool(msg.pool); break;
      case 'autonResult': autonResult = msg.result; overlay.showAuton(msg.result, setup.alliance, matchOpts.waitForContinue); break;
      case 'matchResult': overlay.hidePanel(); overlay.hideBig(); summary.open(msg.result, setup.alliance, recordBest(msg.result)); break;
      case 'spawned':
        for (const it of msg.items) {
          physics.forget(it.id);                  // id 可能是回收来的（消失的元素空出来的），清掉旧的插值采样
          if (!elementViews.add(it)) console.warn('[外观] 元素实例数已满，新元素不显示', it);
          elMeta.set(it.id, { kind: it.kind, colors: it.colors, cupUp: it.cupUp });
        }
        requestRender();
        break;
      case 'despawned':
        // 队伍要求的「碰过的、躺在地上超过 10 秒的元素消失」：拿掉外观，id 留给以后的新元素
        for (const id of msg.ids) { elementViews.remove(id); physics.forget(id); elMeta.delete(id); }
        requestRender();
        break;
      case 'impacts': playImpacts(msg.list); break;
      case 'autonLine': minimap.setLine(msg.i, msg.line, msg.done); break;
      case 'aiState': aiTag.set(msg.state); break;
      case 'loadMode':
        // AI 自己换了装填状态：提示一下（人自己按 1–4 时是本地弹图示，不走这里）
        if (setup.ai && slots[1] && msg.alliance === slots[1].alliance) {
          toast(uiRoot, t('ai.hud') + ' · ' + t(LOAD_MODES[msg.mode].key));
        }
        break;
      case 'toast': toast(uiRoot, t(msg.key, msg.vars || undefined), msg.bad); break;
      case 'violation': toast(uiRoot, t('hud.viol'), true); audio.warn(); break;
      case 'fullCheck': if (msg.same) console.info(`[计分] ${msg.label}：全场计算与增量结果一致`, msg.full); break;
      case 'error': console.error('[physicsWorker]', msg.message); break;
      default: break;
    }
    // 联机房主：把事件转发给客机（客机走同一条 onEvent 处理链，见 netplay.js）
    if (lanHost && net && LAN_EVENTS.has(msg.type)) net.sendEvent(msg);
  };

  /** 新的物理世界就绪：重建元素外观、机器人颜色、视角、HUD */
  function applyReady(ready) {
    elementViews.clear();
    elMeta.clear();
    toggleIds.length = 0;
    for (const b of ready.bodyTable) {
      if (b.kind === 'pin' || b.kind === 'cup') { elementViews.add({ id: b.id, kind: b.kind, ...b.meta }); elMeta.set(b.id, { kind: b.kind, colors: b.meta && b.meta.colors, cupUp: b.meta && b.meta.cupUp }); }
      else if (b.kind === 'toggle') toggleIds[b.index] = b.id;
    }
    // 轨迹小地图：自动测试（有自动程序）且开关打开时才有
    minimap.setup(!!(setup.programs && setup.trail), setup.alliance, setup.players === 2 ? 2 : 1);
    // 车：按这一局的人数、队伍增删 / 换色（双人对战 P2 是另一方）
    const guestSide = !!(setup.lan && setup.lan.role === 'guest');
    const want = setup.players === 2 ? [setup.alliance, otherAlliance(setup.alliance)] : [setup.alliance];
    const types = robotTypes(setup);
    // 联机客机：物理世界里 1 号车才是自己，所以画面槽位 0 ← 回传 id 1、槽位 1 ← id 0
    const ids = guestSide ? want.map((_, i) => 1 - i) : want.map((_, i) => i);
    for (let i = 0; i < want.length; i++) {
      const sl = slots[i], id = ids[i];
      const cam = i === 0 ? camera : camera2, cmrig = i === 0 ? rig : rig2;
      if (!sl) slots.push(makeSlot(id, want[i], cam, cmrig, types[i], id));
      else if (sl.alliance !== want[i] || sl.type !== types[i] || sl.i !== id) { dropSlot(sl); slots[i] = makeSlot(id, want[i], sl.camera, sl.rig, types[i], id); }
      else { sl.lastLift = NaN; sl.lastClaw = NaN; }
    }
    while (slots.length > want.length) dropSlot(slots.pop());
    // 队号牌只挂在 P1 自己的车上（单人模式设置页填的队号；联机不挂）
    slots.forEach((sl, i) => sl.view.setTeam(i === 0 && !setup.lan ? setup.team || '' : ''));
    updateAspects();
    requestRender(3);
    hud.setAlliance(setup.alliance);
    hud.setSkills(setup.skills || null);
    if (physics.lastScore) hud.setScore(physics.lastScore);
    rig.setOwn(setup.alliance);
    if (slots[1]) rig2.setOwn(slots[1].alliance);
    if (setup.ai) aiTag.show(setup.ai.level); else aiTag.hide();
    autonResult = null;
    overlay.hidePanel();
    onPhase(ready.phase);
  }

  /** 按（新的）开局设置重新布置整个场地 */
  let restarting = false;
  async function restart(s) {
    if (restarting) return null;
    restarting = true;
    try {
      setup = s;
      userPaused = false;
      syncPause();
      if (summary.modal.isOpen) summary.modal.close();
      const ready = await physics.reset(buildConfig(setup));
      applyReady(ready);
      syncPause();
      return ready;
    } finally { restarting = false; }
  }

  const ready = await physics.init(buildConfig(setup));
  applyReady(ready);

  // 8.3 自由摆放：无限训练里拖动 Pin / Cup
  const dragger = createElementDragger(THREE, canvas, camera, elementViews, physics, () => phase === PHASE.FREE && !physics.paused);

  window.addEventListener('resize', () => {
    graphics.resize();
    updateAspects();
    requestRender(2);
  });
  document.addEventListener('visibilitychange', () => {
    physics.send({ type: 'visibility', hidden: document.hidden });
    // 联机客机：切到后台时 rAF 会停，立刻把「松油门」发出去，别让 1 号车一直开
    if (lanGuest && net) net.sendInput(document.hidden ? { ...input.state, left: 0, right: 0, lift: 0, armL: 0, armR: 0 } : input.state, true);
    if (!document.hidden) requestRender(2);
  });

  // 着色器预编译（14.1）：在加载画面后面先完整画一帧（阴影、透明物体、后处理的渲染管线都在这一帧编译掉），
  // 进入之后第一次出现阴影 / 透明物体不会卡一下。
  // 注意：不用 renderer.compileAsync —— three.js r186 里用它预编译过的透明物体，之后画出来的阴影会不一样
  // （实测与原来的画面逐像素比对，透明的 Cup / 亚克力后面的阴影有 1.4% 的像素变暗），直接画一帧没有这个问题。
  sun.shadow.needsUpdate = true;
  graphics.render();

  bootEl.classList.add('hidden');
  shell.setState('menu');
  rig.setOrbit(true);
  syncPause();

  // ---------- 局域网联机：连接 / 等队友 / 开局 ----------
  /** 房主：把刚建好的世界发给客机（必须在 matchStart 之前调用，客机先收到 start 再收阶段事件） */
  function lanHostStarted(ready) {
    if (!lanHost || !net || !net.peerPresent || !ready) return;
    net.sendStart(setup, ready, physics.lastScore);
    physics.send({ type: 'resync' });        // 保证客机拿到每个刚体的初始位姿（包括已经睡着的元素）
    if (lanLobby) lanLobby.close();
    lanStarting = false;
  }
  /** 房主：队友加入 → 自动开一局（计时模式、无自动阶段；房主开 0 号车，客机开 1 号车） */
  function startLanHost() {
    if (!lanHost || lanStarting || !net || !net.peerPresent) return;
    lanStarting = true;
    if (lanLobby) lanLobby.setStatus('joined');
    const s = {
      ...baseSetup, mode: 'timed', auton: false, players: 2,
      alliance: LAN.alliance || baseSetup.alliance,
      p2Robot: baseSetup.p2Robot || 'dr4b', ai: null,
      lan: { role: 'host', room: LAN.room },
    };
    play(s).then(() => {
      // 正好赶上场地在重建（restart 还没结束）时 play 会直接返回：等一下再开，别卡在「队友已加入，正在开始…」
      if (lanHost && net && net.peerPresent && !net.started) { lanStarting = false; setTimeout(startLanHost, 800); }
    }).catch((e) => { lanStarting = false; console.error('[lan]', e); });
  }
  /** 客机：房主开始 / 重开了一局 */
  function applyLanStart(msg) {
    const hs = msg.setup || {};
    const hostAlliance = hs.alliance === 'blue' ? 'blue' : 'red';
    const guestAlliance = hostAlliance === 'red' ? 'blue' : 'red';
    // 客机本地把「自己的车」当成 P1 来渲染：队伍、车型互换，物理 id 用 1（见 applyReady）
    setup = {
      ...hs,
      alliance: guestAlliance,
      robot: hs.p2Robot || 'dr4b',
      p2Robot: hs.robot || 'dr4b',
      lan: { role: 'guest', room: LAN.room },
    };
    // 本地预测：和房主 Worker 里的 1 号车用同一套底盘参数
    predictor = createDrivePredictor(robotFor(setup.robot).drive);
    const ready = msg.ready || { bodyTable: [], phase: -1 };
    physics.applyRemoteReady(ready);
    if (msg.score) physics.lastScore = msg.score;
    applyReady(ready);
    userPaused = false;
    if (summary.modal.isOpen) summary.modal.close();
    if (lanLobby) lanLobby.close();
    enterGame();
  }
  /** 房主：客机的控制消息（只放行几个安全的） */
  function handleGuestControl(msg) {
    if (!lanHost || !msg) return;
    if (msg.type === 'restart') { play(setup); return; }
    if (msg.type === 'pause') { physics.send({ type: 'pause', value: !!msg.value }); return; }
    if (msg.type === 'timeScale') { const v = +msg.value; if (Number.isFinite(v) && v > 0 && v <= 1) physics.send({ type: 'timeScale', value: v }); return; }
    if (msg.type === 'matchStart') { physics.send({ type: 'matchStart' }); return; }
    if (msg.type === 'resetRobot') {
      physics.send({ type: 'resetRobot', robot: 1, start: (setup.p2 && setup.p2.start) || msg.start });
    }
  }
  if (LAN) {
    const netRole = lanHost ? 'host' : 'guest';
    const netTag = createNetTag(uiRoot);
    lanLobby = createLanLobby(uiRoot, { role: netRole, room: LAN.room, onCancel: leaveLan, p2p: LAN.p2p });
    // 互联网联机：先交换邀请码把 WebRTC 打通，再走和局域网一样的流程
    let p2pLink = null;
    if (LAN.p2p) { try { p2pLink = createP2PLink(); } catch (e) { console.error('[p2p]', e); } }
    if (!LAN.p2p) { lanLobby.open(); lanLobby.setStatus(lanHost ? 'waiting' : 'connecting'); }
    net = createLanClient({
      role: netRole, room: LAN.room, server: LAN.server, link: p2pLink, maxBodies: PHYSICS.maxBodies, alliance: LAN.alliance || baseSetup.alliance,
      onNetStats: (st) => netTag.set(st, lanGuest ? physics.remoteBuffer : 0),
      onStatus: (kind, vars) => {
        if (kind === 'error') { if (lanLobby) lanLobby.setStatus('error', vars); return; }
        if (kind === 'joined') {
          if (lanLobby) lanLobby.setStatus(net.peerPresent ? 'joined' : (lanHost ? 'waiting' : 'waitHost'));
          if (lanHost && net.peerPresent) startLanHost();
          return;
        }
        if (kind === 'closed') {
          if (lanGuest) { toast(uiRoot, t('lan.hostLeft'), true); setTimeout(leaveLan, 1500); }
          else { stopRemoteInput(); if (shell.state === 'game') toast(uiRoot, t('lan.peerLeft'), true); else if (lanLobby) lanLobby.setStatus('waiting'); }
        }
      },
      onPeer: (event) => {
        if (!lanHost) {
          // 客机：房主断开 → 提示后退出联机（服务器不会关客机自己的连接，只能靠 peer 事件）
          if (event === 'left') { toast(uiRoot, t('lan.hostLeft'), true); setTimeout(leaveLan, 1500); }
          return;
        }
        if (event === 'joined') startLanHost();
        else if (event === 'left') {
          lanStarting = false;
          stopRemoteInput();                       // 队友走了：别让 1 号车保持最后的油门
          if (shell.state === 'game') toast(uiRoot, t('lan.peerLeft'), true);
          else if (lanLobby) { lanLobby.open(); lanLobby.setStatus('waiting'); }
        }
      },
      onStart: applyLanStart,
      onSnapshot: (f) => {
        physics.consumeRemote(f);
        // 客机本地预测的权威基准：快照头部里的 GPS / 航向 / 左右轮速 + 房主确认的输入序号
        if (predictor && net) {
          predictor.anchor(f, robotBlock(1), f[SNAP.SIM_HI] + f[SNAP.SIM_LO], net.lastAck, performance.now() / 1000);
        }
      },
      onEvent: (msg) => physics.dispatchRemoteEvent(msg),
      onInput: (s) => { applyInput(lanRemoteInput, s); lanLastInputAt = performance.now(); },
      onControl: handleGuestControl,
    });
    if (lanHost) physics.onSnapshot = (f, n) => {
      // 客机输入断了（切后台 / 掉线但连接还在）：0.5 秒收不到就松油门
      if (lanLastInputAt && performance.now() - lanLastInputAt > 500) stopRemoteInput();
      if (net) net.sendSnapshot(f, n);
    };
    physics.remoteSend = (msg) => { if (lanGuest && net) net.sendControl(msg); };
    if (p2pLink) {
      createP2PPanel(uiRoot, {
        role: netRole, link: p2pLink, onCancel: leaveLan,
        onOpen: () => { lanLobby.open(); lanLobby.setStatus('joined'); net.connect(); },
      }).open();
    } else if (LAN.p2p) { lanLobby.open(); lanLobby.setStatus('error', { key: 'p2p.err.rtc' }); }
    else net.connect();
  }

  // ---------- 画质切换（设置 →「画质」）----------
  function applyTier(n) { if (GRAPHICS.tiers[n]) applyGfx({ ...GRAPHICS.tiers[n] }); }
  /** 应用并保存一组画面设置（五项值） */
  function applyGfx(values) {
    gfxValues = values;
    saveGfx(values);
    tier = graphics.apply(values);
    tierName = graphics.name;
    venue.setQuality(values.venue || 'full');
    applyEnvLight(values.envLight !== false);
    const blob = !tier.shadows;                   // 车底下的假阴影只在关实时阴影的档位用
    elementViews.setBlobs(true, tier.shadows ? 0.5 : 1);   // 元素的接触阴影常开
    for (const sl of slots) { sl.blob.visible = blob; if (blob) placeBlob(sl); }
    physics.send({ type: 'hz', value: tier.physicsHz });
    requestRender(3);
  }

  // ---------- 渲染循环 ----------
  let lastT = performance.now();
  let lastFrameAt = 0, lastRenderAt = 0;
  let fpsFrames = 0, fpsTime = 0, fps = 0, renderMs = 0, drawCalls = 0, idle = false;
  const R0 = SNAP.ROBOT;

  /** 这个玩家的镜头这一帧有没有动（第三人称跟车镜头是渐近的，差到 10 微米以下就算停了） */
  function cameraMoved(sl) {
    const cam = sl.camera, prev = sl.camPrev;
    cam.updateMatrixWorld();
    const e = cam.matrixWorld.elements;
    let moved = false;
    for (let i = 0; i < 16; i++) if (Math.abs(e[i] - prev[i]) > 1e-5) { moved = true; break; }
    if (moved) for (let i = 0; i < 16; i++) prev[i] = e[i];
    return moved;
  }

  // ---------- 声音：电机（每辆车左右轮组 + 升降）、碰撞 ----------
  // 底盘满速（m/s）：马达空载转速 × 外部传动比 × 轮周长；升降满速约 0.55 m/s（爪子竖直速度）
  const driveVmax = () => ROBOT.drive.motorFreeRpm * ROBOT.drive.gearDriving / ROBOT.drive.gearDriven / 60 * Math.PI * ROBOT.drive.wheelDiameter / 1000;
  const LIFT_VMAX = 0.55;
  let motorT = 0, motorsOn = false;
  function updateMotorSounds(now) {
    if (now - motorT < 33) return;              // 30 次 / 秒足够（声音参数本身带平滑）
    motorT = now;
    const on = shell.state === 'game' && !userPaused && !physics.paused;
    if (!on) { if (motorsOn) { audio.silenceMotors(); motorsOn = false; } return; }
    motorsOn = true;
    const h = physics.latest;
    for (let k = 0; k < slots.length; k++) {
      const b = slots[k].block;
      const DRIVE_VMAX = driveVmax();
      audio.motors(k, Math.min(1.2, Math.abs(h[b + ROBOT_FIELDS.LEFT_V]) / DRIVE_VMAX), Math.min(1.2, Math.abs(h[b + ROBOT_FIELDS.RIGHT_V]) / DRIVE_VMAX),
        h[b + ROBOT_FIELDS.CMD], Math.min(1.2, Math.abs(h[b + ROBOT_FIELDS.LIFT_V]) / LIFT_VMAX));
    }
    if (slots.length < 2) audio.silenceMotors(1);
  }
  const _snd = new THREE.Vector3();
  const IMPACT_KIND = ['metal', 'plastic', 'toggle'];
  /** Worker 报来的撞击 → 碰撞声：左右声道按撞击点在 P1 镜头里的左右位置，远的小声一点 */
  function playImpacts(list) {
    if (shell.state !== 'game' || userPaused) return;
    camera.updateMatrixWorld();
    for (let k = 0; k < list.length; k += 4) {
      _snd.set(list[k + 2], 0.1, list[k + 3]);
      const dist = _snd.distanceTo(camera.position);
      _snd.applyMatrix4(camera.matrixWorldInverse);
      const pan = _snd.x / (Math.abs(_snd.z) + 0.6);
      const near = Math.max(0.25, Math.min(1, 1.6 - dist / 3.5));
      audio.impact(IMPACT_KIND[list[k]] || 'plastic', list[k + 1], pan, near);
    }
  }

  // ---------- 轨迹小地图：每帧记轨迹点，约 15 次 / 秒重画（只在自动测试、开关打开时）----------
  const mmEls = [];
  const _mp = { x: 0, y: 0, z: 0 };
  const _mq = { x: 0, y: 0, z: 0, w: 1, set(x, y, z, w) { this.x = x; this.y = y; this.z = z; this.w = w; } };
  const mmRobots = [{ x: 0, y: 0, h: 0, alliance: 'red' }, { x: 0, y: 0, h: 0, alliance: 'blue' }];
  const mmState = { robots: mmRobots, elements: mmEls, toggles: null };
  let mmT = 0;
  // 轨迹点：每个物理快照记一次（和渲染帧无关：帧率上限、窗口在后台时也不会漏点）
  physics.onHeader = (h) => {
    if (!minimap.visible || shell.state !== 'game') return;
    const mp = h[SNAP.MATCH + MATCH_FIELDS.PHASE] | 0;
    if (mp <= PHASE.PRE || mp === PHASE.OVER) return;
    for (let k = 0; k < slots.length; k++) {
      const b = slots[k].block;
      minimap.sample(k, h[b + ROBOT_FIELDS.GPS_X], h[b + ROBOT_FIELDS.GPS_Y], slots[k].alliance, mp === PHASE.AUTON);
    }
  };
  function updateMinimap(now) {
    if (!minimap.visible || shell.state !== 'game' || physics.headerCount === 0) return;
    if (now - mmT < 66) return;
    const h = physics.latest;
    for (let k = 0; k < slots.length; k++) {
      const b = slots[k].block, r = mmRobots[k];
      r.x = h[b + ROBOT_FIELDS.GPS_X]; r.y = h[b + ROBOT_FIELDS.GPS_Y]; r.h = h[b + ROBOT_FIELDS.HEADING]; r.alliance = slots[k].alliance;
    }
    mmT = now;
    let n = 0;
    for (const [id, m] of elMeta) {
      if (!physics.getPose(id, _mp, _mq)) continue;
      const e = mmEls[n] || (mmEls[n] = { kind: '', colors: '', cupUp: '', x: 0, y: 0, z: 0, ux: 0, uy: 0, uz: 1 });
      const qx = _mq.x, qy = _mq.y, qz = _mq.z, qw = _mq.w;
      e.kind = m.kind; e.colors = m.colors || 'YY'; e.cupUp = m.cupUp;
      e.x = _mp.x * 1000; e.y = -_mp.z * 1000; e.z = _mp.y;
      // 本体 +Y 轴（Pin 的 colors[0] 那头 / Cup 的轴线）：GPS x、GPS y、竖直
      e.ux = 2 * (qx * qy - qw * qz); e.uy = -2 * (qy * qz + qw * qx); e.uz = 1 - 2 * (qx * qx + qz * qz);
      n++;
    }
    mmEls.length = n;
    mmState.robots = slots.length === 2 ? mmRobots : mmRobots.slice(0, 1);
    mmState.toggles = physics.lastScore ? physics.lastScore.toggles : null;
    minimap.draw(mmState);
  }

  function placeBlob(sl) {
    const g = sl.view.group;
    sl.blob.position.set(g.position.x, 0.0025, g.position.z);
    euler.setFromQuaternion(g.quaternion, 'YXZ');
    sl.blob.rotation.y = euler.y;
  }

  let lastUiMode = null;
  function frame() {
    // 菜单 / 面板 / 暂停时手柄交给界面导航（padUI）；比赛中交还给车
    const uiMode = shell.state !== 'game' || userPaused || anyPanelOpen();
    if (uiMode !== lastUiMode) { lastUiMode = uiMode; input.setUiOnly(uiMode); input2.setUiOnly(uiMode); }
    updateHeadTargets(uiMode);
    input.poll();                                 // 手柄的按键边沿检测每一帧都要做（包括被帧率上限跳过的帧）
    if (slots.length === 2 && !lanGuest) input2.poll();        // 双人对战：P2 的手柄（联机时 P2 在另一台电脑上）
    // 联机客机：把自己的输入发给房主（房主写进物理世界的 P2 输入区）
    if (lanGuest && net) net.sendInput(input.state);
    const now = performance.now();
    padUI.poll(now);
    // 帧率上限（低 / 中档）：按固定节拍累加，不管显示器是 60 / 120 / 144Hz，平均帧率都正好是上限
    if (minFrameMs > 0) {
      if (now - lastFrameAt < minFrameMs - 2) return;
      lastFrameAt += minFrameMs;
      if (now - lastFrameAt > minFrameMs) lastFrameAt = now;       // 卡顿过后不补帧
    }
    let dt = (now - lastT) / 1000;
    lastT = now;
    if (dt > 0.25) dt = 0.25;

    physics.update(dt);

    // 机器人位姿 + 升降 / 钩爪（每辆车）：只在收到新位姿 / 插值没走完 / 升降钩爪变了的时候改
    // 联机客机：自己的车用本地预测（js/prediction.js），输入当场就动，不等房主回包
    let moved = false;
    const predictOwn = !!(lanGuest && predictor && net && net.started && !physics.paused && shell.state === 'game');
    const phaseNow = physics.headerCount > 0 ? (physics.latest[SNAP.MATCH + MATCH_FIELDS.PHASE] | 0) : -1;
    const manualNow = phaseNow === PHASE.DRIVER || phaseNow === PHASE.FREE;
    for (let k = 0; k < slots.length; k++) {
      const sl = slots[k];
      const fresh = physics.needsUpdate(sl.i);
      sl.usePred = false;
      let posed = false;
      if (k === 0 && predictOwn) {
        const pr = predictor.tick(now / 1000, net.inputLog, manualNow, dt);
        if (pr && physics.latestPose(sl.i, _predPos, _predQuat)) {
          const g = sl.view.group;
          const hAuth = physics.latest[sl.block + ROBOT_FIELDS.HEADING] * Math.PI / 180;
          _predYaw.setFromAxisAngle(Y_AXIS, -wrapAngle(pr.h - hAuth));
          if (pr.changed || fresh) moved = true;
          g.position.set(pr.x, _predPos.y, pr.z);
          g.quaternion.copy(_predYaw).multiply(_predQuat);
          sl.usePred = true; sl.predHeading = pr.h / Math.PI * 180; sl.predSpeed = pr.v;
          _authInv.compose(_predPos, _predQuat, _one).invert();      // 最新权威车姿态（逆）
          _predM.compose(g.position, g.quaternion, _one);           // 预测的车姿态
          posed = true;
        }
      }
      if (!posed && fresh && physics.getPose(sl.i, sl.view.group.position, sl.view.group.quaternion)) moved = true;
      const lift = physics.headerAt(sl.block + ROBOT_FIELDS.LIFT_H), claw = physics.headerAt(sl.block + ROBOT_FIELDS.CLAW);
      // 翻 Toggle 的转臂角度（快照头部 SNAP.ARMS，每辆车两个）
      const armL = physics.latest[SNAP.ARMS + sl.i * 2], armR = physics.latest[SNAP.ARMS + sl.i * 2 + 1];
      const sway = physics.headerAt(sl.block + ROBOT_FIELDS.SWAY);       // 两级升降左右晃动（mm）
      if (physics.headerCount > 0 && (lift !== sl.lastLift || claw !== sl.lastClaw || armL !== sl.lastArmL || armR !== sl.lastArmR || sway !== sl.lastSway)) {   // 换场地后第一个快照到之前不动它
        sl.lastLift = lift; sl.lastClaw = claw; sl.lastArmL = armL; sl.lastArmR = armR; sl.lastSway = sway;
        sl.view.update(lift, claw, armL, armR, sway);
        moved = true;
      }
      // 吸取式钩爪：吸取中滚轮往里转（快照头部 SNAP.INTAKE 的第 i 位）
      if (physics.headerCount > 0 && !physics.paused && (((physics.latest[SNAP.INTAKE] | 0) >> sl.i) & 1)) { sl.view.spin(dt); moved = true; }
    }
    // 元素：只更新有变化 / 正在插值的实例
    if (elementViews.update(physics)) moved = true;
    // 联机客机：自己车上抓着的元素也跟着预测的车走（不然车先动、Pin 晚半拍跟上，看起来像从爪子里滑出去）
    if (slots[0] && slots[0].usePred && physics.latest[slots[0].block + ROBOT_FIELDS.HELD] > 0) {
      const ids = elementViews.ids;
      for (let k = 0; k < ids.length; k++) {
        const id = ids[k];
        if (!physics.latestPose(id, _elP, _elQ)) continue;
        _loc.copy(_elP).applyMatrix4(_authInv);                     // 元素在车上的位置（车体坐标：−Z 车头）
        if (Math.abs(_loc.x) > 0.16 || _loc.z > -0.04 || _loc.z < -0.42 || _loc.y < -0.25 || _loc.y > 1.5) continue;   // 只认钩爪那一块
        _elM.compose(_elP, _elQ, _one).premultiply(_authInv).premultiply(_predM);
        _elM.decompose(_elP, _elQ, _elS);
        if (elementViews.setPose(id, _elP, _elQ)) moved = true;
      }
    }
    // Toggle
    if (toggleView.update(physics, toggleIds)) moved = true;
    // 抓着的元素的下投影：每个人类玩家的车一个；AI 那辆车不画
    const shadowOn = shell.state === 'game' && controls.feel.aimShadow === true && physics.headerCount > 0;
    for (let k = 0; k < heldShadows.length; k++) {
      const sl = slots[k], g = heldShadows[k];
      if (!shadowOn || !sl || !(k === 0 || isSplit())) { if (g.hide()) moved = true; continue; }
      if (g.update(sl.view.group, physics.headerAt(sl.block + ROBOT_FIELDS.LIFT_H),
        physics.headerAt(sl.block + ROBOT_FIELDS.HELD), physics, elementViews.ids, kindOf)) moved = true;
    }
    let camMoved = false;
    const cams = isSplit() ? slots.length : 1;          // AI 对战只有人那一台相机在用
    for (let k = 0; k < slots.length; k++) {
      const sl = slots[k];
      if (moved && sl.blob.visible) placeBlob(sl);
      sl.pos.copy(sl.view.group.position);
      if (k >= cams) continue;
      // 自己那辆车用本地预测的航向 / 速度，镜头不会比车慢半拍
      const hd = sl.usePred ? sl.predHeading : physics.latest[sl.block + ROBOT_FIELDS.HEADING];
      const sp = sl.usePred ? Math.abs(sl.predSpeed) : physics.latest[sl.block + ROBOT_FIELDS.SPEED];
      sl.rig.update(dt, sl.pos, hd, sp);
      if (cameraMoved(sl)) camMoved = true;
    }

    // 按需重画：什么都没动就不画（屏幕上保留上一帧）；另有一个很慢的保底重画
    if (moved || camMoved || forceRender > 0 || now - lastRenderAt >= GRAPHICS.idleRedrawMs) {
      if (moved || forceRender > 0) sun.shadow.needsUpdate = true;
      renderer.info.reset();
      const t0 = performance.now();
      if (isSplit()) graphics.renderSplit(splitViews);   // 双人对战：两个视口各画一遍
      else graphics.render();
      renderMs += (performance.now() - t0 - renderMs) * 0.1;
      drawCalls = renderer.info.render.drawCalls;
      lastRenderAt = now;
      if (forceRender > 0) forceRender--;
      fpsFrames++;
    }
    fpsTime += dt;
    if (fpsTime >= 0.5) { fps = fpsFrames / fpsTime; idle = fpsFrames <= 2; fpsFrames = 0; fpsTime = 0; }
    updateMotorSounds(now);
    updateMinimap(now);
    updateControllerPads();
  }
  /** 屏幕遥控器：每帧把两个玩家的输入换成遥控器上的摇杆 / 按键（只在变化时改 DOM） */
  function updateControllerPads() {
    const game = shell.state === 'game', on = overlayOn();
    for (let k = 0; k < 2; k++) {
      const pad = ctlPads.pads[k], sl = slots[k];
      const vis = game && on && !!sl && (k === 0 || isSplit());
      if (!vis) { pad.hide(); continue; }
      const inf = padInfo[k];
      inf.alliance = sl.alliance; inf.show = true;
      inf.liftIn = physics.headerCount > 0 ? physics.headerAt(sl.block + ROBOT_FIELDS.LIFT_H) / 25.4 : null;
      (k === 0 ? input : input2).padView(pad.view);
      pad.update(inf);
    }
  }
  renderer.setAnimationLoop(frame);

  // ---------- 界面文字：放在渲染循环之外（每 0.1 秒一次），内容没变就不碰 DOM ----------
  const M0 = SNAP.MATCH;
  let lastClock = '', lastPhaseKey = '', lastCls = null, lastBanner = null, lastCount = '', endgameSeen = false;
  let statusTick = 0;
  setInterval(() => {
    const h = physics.latest;
    // 主菜单底部 / 比赛右上角的简易性能指示（0.5 秒一次）
    if ((statusTick++ % 5) === 0) shell.setPerf({ fps, idle, backend: backendName, hz: h[SNAP.HZ], stepMs: h[SNAP.STEP_MS] });
    if (!perf.classList.contains('hidden')) {
      perf.innerHTML =
        `<b>${backendName}</b> · ${t('perf.tier')} ${t('gfx.' + tierName)} · ${idle ? t('perf.idle') : fps.toFixed(0) + ' FPS'}<br>` +
        `${t('perf.physics')} ${h[SNAP.HZ] | 0}Hz · ${h[SNAP.STEP_MS].toFixed(2)} ${t('perf.perStep')}<br>` +
        `${t('perf.render')} ${renderMs.toFixed(2)} ms · ${drawCalls} ${t('perf.draws')}<br>` +
        `${t('perf.bodies')} <b>${physics.lastCount}</b><br>` +
        `${t('perf.speed')} ${h[R0 + ROBOT_FIELDS.SPEED].toFixed(2)} m/s · ${h[R0 + ROBOT_FIELDS.HEADING].toFixed(0)}°`;
    }
    if (!devLayer.classList.contains('hidden')) dev.update(h);

    // 比赛状态（Worker 按模拟时间计时，写在快照头部）
    if (!physics.started) return;
    const mp = h[M0 + MATCH_FIELDS.PHASE] | 0;
    if (mp < 0) return;
    const clock = h[M0 + MATCH_FIELDS.CLOCK];
    const flags = h[M0 + MATCH_FIELDS.FLAGS] | 0;
    const endgame = mp === PHASE.DRIVER && (flags & MATCH_FLAG.ENDGAME) !== 0;
    const key = endgame ? 'hud.phase.endgame' : 'hud.phase.' + PHASE_KEYS[mp];
    const text = mp === PHASE.FREE ? '∞' : mp === PHASE.COUNTDOWN ? String(Math.ceil(clock - 1e-6)) : fmtClock(clock);
    const cls = mp === PHASE.AUTON ? 'auton' : endgame ? 'endgame' : (mp === PHASE.GRACE || mp === PHASE.OVER) ? 'over' : '';
    if (text !== lastClock || key !== lastPhaseKey || cls !== lastCls) { hud.setClock(text, key, cls); lastClock = text; lastPhaseKey = key; lastCls = cls; }
    for (const inf of padInfo) { inf.clock = text; inf.phase = t(key); inf.auto = mp === PHASE.AUTON; }
    // 倒计时大字 + 每一下的滴答
    // 只显示 3 / 2 / 1，而且每个数字 1.1 秒后自己消失：阶段切换的消息比快照先到时，这里还会读到「倒计时、剩 0 秒」，
    // 以前会把 0 一直挂在屏幕上（盖掉「自动阶段」的提示之后再也没人清）
    if (mp === PHASE.COUNTDOWN) { const n = Math.ceil(clock - 1e-6), c = String(n); if (n >= 1 && c !== lastCount) { overlay.flash(c, 1100, 'count'); lastCount = c; audio.tick(); } }
    else lastCount = '';
    // 进入 Endgame：大字提示一次
    if (endgame && !endgameSeen) { overlay.flash(t('mo.endgame'), 1500, 'warn'); endgameSeen = true; audio.endgame(); }
    if (mp !== PHASE.DRIVER) endgameSeen = false;
    // 横幅：越线（自动阶段 / 间隔）> Midfield 高度警告
    const viol = (flags & (setup.alliance === 'red' ? MATCH_FLAG.VIOL_RED : MATCH_FLAG.VIOL_BLUE)) !== 0;
    let banner = '', bcls = '';
    if (viol && (mp === PHASE.AUTON || mp === PHASE.GAP)) banner = t('hud.viol');
    else if (flags & MATCH_FLAG.HEIGHT_WARN) { banner = t('hud.height'); bcls = 'warn'; }
    if (banner !== lastBanner) { hud.setBanner(banner, bcls); lastBanner = banner; }
    waitingContinue = (flags & MATCH_FLAG.WAIT_CONTINUE) !== 0;
  }, 100);

  // 调试 / 自动化验收用的句柄
  window.__sim = {
    THREE, renderer, scene, camera, camera2, physics, input, input2, rig, rig2, slots, get robotView() { return slots[0].view; }, elementViews, toggleView, ready, backendName, layoutCheck: check, layout, touch,
    aiProgram, loadPicker, padUI, assignDevices, resetDevices,
    autonEditor, minimap, elMeta, get net() { return net; }, get predictor() { return predictor; },
    settings, setPaused, setSpeed, hud, overlay, summary, soloUI, presetsUI, shell, pauseMenu, restart, play, toMenu, navigate, dragger, graphics, applyTier, requestRender,
    rig, rig2, heldShadows,
    get setup() { return setup; }, get phase() { return phase; }, get autonResult() { return autonResult; },
    get tier() { return tierName; }, get perfStats() { return { fps, renderMs, drawCalls, idle }; },
  };
}

/**
 * 历史最高分（SPEC 15.2）：按「有 / 没有自动阶段」分开记（满分上限不一样），存 localStorage。
 * 返回 { best, prev, isNew }，赛后总结里显示。
 */
function recordBest(result) {
  const KEY = 'vexsim.best.v1';
  const own = result.alliance || 'red';
  const total = result[own] ? result[own].total : 0;
  const slot = result.skills ? 'skills-' + result.skills : result.autonOn ? 'auton' : 'driver';
  let all = {};
  try { all = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { all = {}; }
  const prev = all[slot] && typeof all[slot].total === 'number' ? all[slot].total : null;
  const isNew = prev === null ? total > 0 : total > prev;   // 0 分不算「新纪录」
  if (isNew) {
    all[slot] = { total, at: Date.now() };
    try { localStorage.setItem(KEY, JSON.stringify(all)); } catch (e) { /* 忽略 */ }
  }
  return { best: isNew ? total : prev === null ? total : prev, prev, isNew };
}

/** 计时器显示 m:ss（向上取整，和比赛计时器一样） */
function fmtClock(s) {
  const c = Math.max(0, Math.ceil(s - 1e-6));
  const m = Math.floor(c / 60), ss = c % 60;
  return m + ':' + (ss < 10 ? '0' : '') + ss;
}

// ---------- 开发者叠加层：显示所有坐标（阶段 2 验收：所有坐标与第 5 节一致） ----------
function createDevOverlay(layer, camera) {
  const labels = [];
  const v = new THREE.Vector3();
  const add = (text, x, y, h, cls) => {
    const d = el('div', 'dev-label' + (cls ? ' ' + cls : ''));
    d.textContent = text;
    layer.appendChild(d);
    labels.push({ d, x: x / 1000, y: h / 1000, z: -y / 1000 });
    return d;
  };
  for (const g of FIELD.goals) add(`${g.id} (${g.pos[0]}, ${g.pos[1]})`, g.pos[0], g.pos[1], goalShape(FIELD, g).H * 1000 + 60);
  FIELD.spots.forEach((p, i) => add(`${t('dev.spot')}${i + 1} (${p[0]}, ${p[1]})`, p[0], p[1], 20));
  for (const tg of FIELD.toggles) add(`${t('dev.toggle')} ${tg.id} (${tg.pos[0]}, ${tg.pos[1]})`, tg.pos[0], tg.pos[1], FIELD.toggle.axisHeight + 60);
  for (const l of FIELD.loaders) { const b = loaderBox(FIELD, l); add(`${t('dev.loader')} ${l.id} (${l.pos[0]}, ${l.pos[1]})`, l.pos[0], l.pos[1], b.h * 1000 + 40); }
  for (const k of Object.keys(FIELD.startPositions)) {
    const s = FIELD.startPositions[k];
    add(`${t('dev.start')} ${t('start.' + k)} (${s.pos[0]}, ${s.pos[1]}) ${s.heading}°`, s.pos[0], s.pos[1], 480);
  }
  const r = FIELD.midfield.radius;
  add(t('dev.midfield', { r }), 0, r, 10);
  const L = FIELD.autonLine;
  add(t('dev.auton', { eq: `${L.a}x + ${L.b}y + ${L.c} = 0` }), -1200, 1200, 10);
  add(t('dev.redSide'), -900, -300, 10);
  add(t('dev.blueSide'), 300, 900, 10);
  const robotLabel = add('', 0, 0, 0, 'robot');

  return {
    update(h) {
      const R0 = SNAP.ROBOT;
      robotLabel.textContent = `🤖 (${h[R0 + ROBOT_FIELDS.GPS_X].toFixed(0)}, ${h[R0 + ROBOT_FIELDS.GPS_Y].toFixed(0)}) ${h[R0 + ROBOT_FIELDS.HEADING].toFixed(1)}°`;
      const rl = labels[labels.length - 1];
      rl.x = h[R0 + ROBOT_FIELDS.GPS_X] / 1000; rl.z = -h[R0 + ROBOT_FIELDS.GPS_Y] / 1000; rl.y = 0.5;
      const w = window.innerWidth, hh = window.innerHeight;
      for (const L2 of labels) {
        v.set(L2.x, L2.y, L2.z).project(camera);
        const vis = v.z < 1 && v.x > -1.2 && v.x < 1.2 && v.y > -1.2 && v.y < 1.2;
        L2.d.style.display = vis ? '' : 'none';
        if (vis) L2.d.style.transform = `translate(${((v.x + 1) / 2 * w).toFixed(0)}px, ${((1 - v.y) / 2 * hh).toFixed(0)}px) translate(-50%, -100%)`;
      }
    },
  };
}

function el(tag, cls) { const e = document.createElement(tag); if (cls) e.className = cls; return e; }

main().catch((err) => {
  console.error(err);
  bootEl.classList.remove('hidden');
  bootEl.innerHTML = `<div class="err">${t('boot.failed')}${(err && err.stack) || err}</div>`;
});
})();
