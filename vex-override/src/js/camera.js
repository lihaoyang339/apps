// 三种视角（SPEC 第 10 节）：红方固定、蓝方固定、第三人称（跟在车后方）
// + 主菜单的 3D 展台（orbit）：界面处于 MENU 状态时，相机以半径 2.5m、高 1.2m 绕机器人几何中心低速转圈，带一点呼吸感起伏
// ---------------------------------------------------------------
// 渲染循环里不新建对象：所有向量在构造时预分配。

// 依赖：（无）
VEX.define("js/camera.js", [], function () {
'use strict';
const VIEWS = ['red', 'blue', 'chase', 'fpv'];
// 第一人称（队伍要求）：相机装在车上 —— 车身中心往后一点、高过两根固定杆，往车头前方的地面看，
// 钩爪和要抓的元素都在画面下半部分。只跟偏航（不跟车身俯仰 / 翻滚，免得晕），没有平滑（像装死在车上）。
const FPV = { back: 0.10, up: 0.46, ahead: 0.60, lookY: 0.03, fov: 68 };

// 站位视角的机位（队伍要求：离场地近一点，同时要看得到本方左右两个装填桶）。
// **队伍要求（双人模式）：固定视角的大小、远近统一** —— 机位不再随视口宽高比变化，
// 单人、上下分屏、左右分屏用的是同一个机位、同一个注视点，所以场地在屏幕上的远近、大小完全一样；
// 只有竖直视野角按宽高比微调（把本方两个 Loader 和远端围栏收进画面），并且夹在 FOV_RANGE 里，
// 保证两个玩家（两个视口尺寸相同）看到的画面逐像素一致。按红方写（蓝方左右镜像）：
//   d：离本方围栏内沿多远（m）；H：相机高度（m）；lx：看向场内哪一点的 x（场地中心 = 0，负 = 本方一侧）
const STATION = { d: 1.0, H: 3.2, lx: -0.3 };
// 竖直视野角的上下限。队伍要求「视角尽可能最大」= 画面尽可能占满视口：
// 取的是「能把本方两个 Loader 和远端围栏都收进画面」的**最小**视野角（视野角越小、场地在屏幕上越大），
// 上限放宽到 78°，这样左右分屏（视口又窄又高，需要约 68°）也不会把 Loader 和围栏裁出画面。
const FOV_RANGE = [36, 78];
// 取景留边：原来留 4%，现在只留 1.5%，画面更满

// ---- 真实驾驶员站位（队伍要求「真实模拟比赛」；设置 →「视角 / 手感」→ 站位视角 = 真实站位）----
// 人站在本方联盟站里，眼高约 1.6m、离围栏内沿约 0.55m（数值在 controls.config.js → feel，可调）。
// 和高位俯视不一样：不为了装下整个场地去拉大视野角 —— 视野按人眼聚焦区给，看不到的地方靠「转头」：
// 视线自动平滑跟着自己的车（像真人一直盯着自己的车），再加上鼠标左右转头。
const REAL = {
  hfov: 74,              // 想要的水平视野角（°），竖直视野角按视口宽高比反算
  fovRange: [40, 72],    // 竖直视野角上下限（左右分屏这种窄视口会顶到上限）
  lookY: 0.05,           // 场地中心那个参考注视点的高度（m）
  aimY: 0.15,            // 盯车时看车身哪个高度（m，离地）
  tau: 0.35,             // 视线跟车的平滑时间常数（s）：像人眼跟随，不是死锁在车上
  keep: 0.8,             // 想看的方向离车超过「半视野 × keep」就把视线往车那边拉（车不出画面）
  hard: 0.95,            // 平滑之后再兜底一次：车离画面中心最多「半视野 × hard」
};
// 鼠标转头：基础幅度（°，再乘 feel.headScale）和平滑时间常数（s）
const HEAD_DEG = { real: 20, high: 8, chase: 6, fpv: 25 };
const HEAD_TAU = 0.15;

/** 光标在视口里的横向位置 nx（-1 左边缘 … 0 中间 … 1 右边缘）→ 转头量 -1..1：中间 20% 死区，之后 smoothstep 缓入 */
function headCurve(nx) {
  const a = Math.min(1, Math.abs(nx || 0));
  if (a <= 0.2) return 0;
  const u = (a - 0.2) / 0.8;
  return Math.sign(nx) * u * u * (3 - 2 * u);
}
/** 真实站位的竖直视野角（°）：按想要的水平视野角和视口宽高比反算，夹在 REAL.fovRange 里 */
function realFov(aspect) {
  const v = 2 * Math.atan(Math.tan(REAL.hfov * Math.PI / 360) / Math.max(0.1, aspect)) * 180 / Math.PI;
  return Math.max(REAL.fovRange[0], Math.min(REAL.fovRange[1], v));
}
/** 角度差折到 (-π, π] */
function wrapAngle(a) {
  a = (a + Math.PI) % (2 * Math.PI);
  if (a < 0) a += 2 * Math.PI;
  return a - Math.PI;
}
const clampAbs = (v, m) => (v > m ? m : v < -m ? -m : v);

/** 站位视角要装进画面的点（红方一侧，世界坐标 m）：本方两个 Loader 的八个角 + 远端围栏的三个点 */
function stationPoints(field) {
  const inner = field.inner / 1000, L = field.loader;
  const pts = [];
  for (const l of field.loaders) {
    if (l.alliance !== 'red') continue;
    const zc = -l.pos[1] / 1000;
    for (const x of [-inner, -inner + L.depth / 1000]) for (const dz of [-1, 1]) for (const y of [0, L.height / 1000]) pts.push([x, y, zc + dz * L.width / 2000]);
  }
  for (const z of [-inner, 0, inner]) pts.push([inner, 0.3, z]);
  return pts;
}

const MARGIN = 0.985;

/** 这组点从 cam 看向 look、视野角 fov、宽高比 aspect 时是否都在画面里（留 MARGIN 的边） */
function fits(pts, cam, look, fov, aspect) {
  let fx = look[0] - cam[0], fy = look[1] - cam[1], fz = look[2] - cam[2];
  const fl = Math.hypot(fx, fy, fz); fx /= fl; fy /= fl; fz /= fl;
  let rx = -fz, rz = fx;                                  // right = f × up（up = +Y）
  const rl = Math.hypot(rx, rz); rx /= rl; rz /= rl;
  const ux = -rz * fy, uy = rz * fx - rx * fz, uz = rx * fy;   // up = right × f
  const t = Math.tan(fov * Math.PI / 360);
  for (const p of pts) {
    const dx = p[0] - cam[0], dy = p[1] - cam[1], dz = p[2] - cam[2];
    const zc = dx * fx + dy * fy + dz * fz;
    if (zc <= 0.05) return false;
    if (Math.abs((dx * rx + dz * rz) / zc / (t * aspect)) > MARGIN) return false;
    if (Math.abs((dx * ux + dy * uy + dz * uz) / zc / t) > MARGIN) return false;
  }
  return true;
}

class CameraRig {
  constructor(THREE, camera, field) {
    this.THREE = THREE;
    this.camera = camera;
    this.field = field;
    this.mode = 0;
    this.own = 'red';              // 这个玩家所属联盟（决定视角切换顺序，见 order）
    this.snap = true;
    this._pos = new THREE.Vector3();
    this._look = new THREE.Vector3();
    this._curLook = new THREE.Vector3();
    this._off = new THREE.Vector3();
    this.override = null;          // 回放 / 自由摆放时可临时接管
    this.onChange = null;
    this.orbit = false;            // 主菜单展台
    this.orbitRadius = 2.5;        // m
    this.orbitHeight = 1.2;        // m
    this.orbitSpeed = 0.14;        // rad/s（约 45 秒一圈）
    this._orbitT = 0;
    this._orbitA = 0;
    this._stationPts = stationPoints(field);
    this._stationCache = new Map();  // 宽高比（两位小数）→ { d, H, lx, fov }
    // 站位视角模式和真实站位参数（main.js 按设置 →「视角 / 手感」写进来，见 controls.config.js → feel）
    this.station = 'real';           // 'real' 真实驾驶员站位 / 'high' 高位俯视
    this.eyeHeight = 1.6;
    this.eyeBack = 0.55;
    this.track = 0.65;
    this._rYaw = NaN;                // 真实站位：平滑后的视线方向（rad）
    this._rPitch = 0;
    // 鼠标转头
    this.headScale = 1;
    this.headTarget = 0;             // 光标给的转头量 -1..1（见 headCurve）；main.js 写
    this._head = 0;                  // 平滑后的转头角（rad）
    this._tmp = new THREE.Vector3();
  }

  /** 视线绕竖直轴转 a（rad，正 = 往画面右边转）：机位不动，只转「头」 */
  _turnHead(pos, look, a) {
    if (!a) return;
    const dx = look.x - pos.x, dz = look.z - pos.z;
    const c = Math.cos(a), s = Math.sin(a);
    look.x = pos.x + dx * c - dz * s;
    look.z = pos.z + dx * s + dz * c;
  }

  /** 每帧把转头角往目标推（指数平滑） */
  _updateHead(dt, kind) {
    const want = clampAbs(this.headTarget || 0, 1) * HEAD_DEG[kind] * (this.headScale == null ? 1 : this.headScale) * Math.PI / 180;
    this._head += (want - this._head) * (1 - Math.exp(-Math.max(0, dt) / HEAD_TAU));
    if (Math.abs(this._head - want) < 1e-5) this._head = want;
  }

  /**
   * 真实驾驶员站位：机位 = 联盟站里人的眼睛；视线 = 场地中心和自己的车之间（按 track），
   * 保证车在画面里，平滑跟随，再叠加鼠标转头。s：红方 -1 / 蓝方 +1。
   */
  _updateReal(dt, s, inner, robot) {
    const cam = this.camera;
    const px = s * (inner + this.eyeBack), py = this.eyeHeight, pz = 0;
    this._pos.set(px, py, pz);
    const fov = realFov(cam.aspect);
    const halfV = fov * Math.PI / 360, halfH = Math.atan(Math.tan(halfV) * cam.aspect);
    const k = Math.max(0, Math.min(1, this.track == null ? 0.65 : this.track));
    const has = !!robot && Number.isFinite(robot.x);
    const rx = has ? robot.x : 0, rz = has ? robot.z : 0, ry = has ? robot.y + REAL.aimY : REAL.lookY;
    // 想看的点：场地中心 (0, lookY, 0) 和车之间按 k 插值
    const tx = rx * k, tz = rz * k, ty = REAL.lookY + (ry - REAL.lookY) * k;
    let yaw = Math.atan2(tz - pz, tx - px);
    let pitch = Math.atan2(ty - py, Math.hypot(tx - px, tz - pz));
    const rYaw = Math.atan2(rz - pz, rx - px);
    const rPitch = Math.atan2(ry - py, Math.hypot(rx - px, rz - pz));
    if (has) {
      yaw = rYaw + clampAbs(wrapAngle(yaw - rYaw), halfH * REAL.keep);
      pitch = rPitch + clampAbs(pitch - rPitch, halfV * REAL.keep);
    }
    if (this.snap || !Number.isFinite(this._rYaw)) { this._rYaw = yaw; this._rPitch = pitch; }
    else {
      const a = 1 - Math.exp(-Math.max(0, dt) / REAL.tau);
      this._rYaw += wrapAngle(yaw - this._rYaw) * a;
      this._rPitch += (pitch - this._rPitch) * a;
    }
    if (has) {   // 平滑会滞后：车开得快的时候再兜底一次，别让车跑出画面
      this._rYaw = rYaw + clampAbs(wrapAngle(this._rYaw - rYaw), halfH * REAL.hard);
      this._rPitch = rPitch + clampAbs(this._rPitch - rPitch, halfV * REAL.hard);
    }
    const fy = this._rYaw + this._head, cp = Math.cos(this._rPitch);
    this._curLook.set(px + Math.cos(fy) * cp, py + Math.sin(this._rPitch), pz + Math.sin(fy) * cp);
    cam.position.copy(this._pos);
    cam.lookAt(this._curLook);
    if (this._setFov(fov)) cam.updateProjectionMatrix();
    this.snap = false;
  }

  /**
   * 这个宽高比下的站位机位（红方坐标）：机位固定（统一远近 / 大小），只算能装下
   * 本方两个 Loader 和远端围栏的最小视野角，夹在 FOV_RANGE 里。每个宽高比算一次、缓存。
   */
  _station(aspect) {
    const key = Math.round(aspect * 100);
    let st = this._stationCache.get(key);
    if (st) return st;
    const { d, H, lx } = STATION;
    const inner = this.field.inner / 1000;
    let fov = FOV_RANGE[0];
    while (fov < FOV_RANGE[1] && !fits(this._stationPts, [-(inner + d), H, 0], [lx, 0, 0], fov, aspect)) fov += 0.5;
    st = { d, H, lx, fov };
    this._stationCache.set(key, st);
    return st;
  }

  /** 主菜单展台：开 / 关。开的时候从当前相机方位接着转，不跳 */
  setOrbit(on) {
    if (on === this.orbit) return;
    this.orbit = on;
    this.snap = !on;               // 关掉展台回到比赛视角时直接到位
    this._orbitStart = on;
  }

  get name() { return VIEWS[this.mode]; }

  /**
   * 这个玩家的视角顺序（队伍要求：两个玩家都能自由切换自己的固定视角和跟车视角）：
   * 本方联盟站（固定）→ 跟车 → 第一人称 → 对方联盟站（固定）→ 回到本方。
   */
  get order() {
    const own = this.own || 'red';
    return [own, 'chase', 'fpv', own === 'red' ? 'blue' : 'red'];
  }

  /** 这一局这个玩家是哪一方：视角顺序以它为准，并立刻回到本方联盟站视角 */
  setOwn(alliance) {
    this.own = alliance === 'blue' ? 'blue' : 'red';
    this.set(this.own);
  }

  next() {
    const ord = this.order;
    const i = ord.indexOf(this.name);
    this.set(ord[(i + 1) % ord.length]);
  }

  set(name) {
    const i = VIEWS.indexOf(name);
    if (i >= 0) { this.mode = i; this.snap = true; if (this.onChange) this.onChange(this.name); }
  }

  /**
   * @param robotPos 机器人位置（世界系，m） @param headingDeg GPS heading @param speed 车速（m/s，水平）
   * speed 目前不参与取景 —— 队伍要求取消「跟速度缩放」，镜头距离和视野固定。
   */
  update(dt, robotPos, headingDeg, speed = 0) {
    if (this.override) return;       // 回放 / 自由摆放 / 调试时由外部接管相机
    const cam = this.camera;
    if (this.orbit) { this._updateOrbit(dt, robotPos); return; }
    const inner = this.field.inner / 1000;
    const name = VIEWS[this.mode];
    if (name === 'red' || name === 'blue') {
      const s = name === 'red' ? -1 : 1;
      if (this.station === 'real') {
        this._updateHead(dt, 'real');
        this._updateReal(dt, s, inner, robotPos);
        return;
      }
      // 高位俯视：站在本方 Alliance Station（红方左墙外 x<0，蓝方右墙外 x>0）上方看场地：机位见 STATION（离场地近、看得到本方左右两个 Loader），
      // 按视口宽高比自适应（单人、上下分屏、左右分屏各不一样）
      this._updateHead(dt, 'high');
      const st = this._station(cam.aspect);
      this._pos.set(s * (inner + st.d), st.H, 0);
      this._look.set(-s * st.lx, 0, 0);
      cam.position.copy(this._pos);
      this._curLook.copy(this._look);
      this._turnHead(this._pos, this._curLook, this._head);   // 鼠标转头
      cam.lookAt(this._curLook);
      if (this._setFov(st.fov)) cam.updateProjectionMatrix();
      this.snap = false;
      return;
    }
    if (name === 'fpv') {
      const yaw = -headingDeg * Math.PI / 180;
      const sy = Math.sin(yaw), cy = Math.cos(yaw);           // 车后方 = 本体 +Z
      this._pos.set(robotPos.x + sy * FPV.back, robotPos.y + FPV.up, robotPos.z + cy * FPV.back);
      this._curLook.set(robotPos.x - sy * FPV.ahead, robotPos.y + FPV.lookY, robotPos.z - cy * FPV.ahead);
      this._updateHead(dt, 'fpv');
      this._turnHead(this._pos, this._curLook, this._head);
      cam.position.copy(this._pos);
      cam.lookAt(this._curLook);
      if (this._setFov(FPV.fov)) cam.updateProjectionMatrix();
      this.snap = false;
      return;
    }
    // 第三人称：只跟随偏航，不跟随俯仰 / 翻滚。
    // 距离、高度按队伍要求调过三次：先拉远 → 再拉近 → 现在镜头往下压（后方 1.45m、高 1.18m、看车头前方 0.85m 的地面），
    // 升降起升到 1m 以上时抓取口仍在画面里（俯角 26°、视野 50°，画面上沿约在相机高度以上 0.25m）。
    // 取景固定，不随车速变化（队伍要求取消移动时的视角缩放）。
    // 队伍要求（对不准地上的 Pin / Cup）：镜头往下压 —— 注视点从车身上方 0.3m 下移到车头前方的地面，
    // 同时稍微抬高、拉近机位，车身挡住的那一块地面变小。俯角从约 20° 变成约 26°。
    const yaw = -headingDeg * Math.PI / 180;
    const back = 1.45, up = 1.18, ahead = 0.85;          // 原来 1.55 / 1.12 / 0.65
    void speed;
    // 车后方 = 本体 +Z
    this._off.set(Math.sin(yaw) * back, up, Math.cos(yaw) * back);
    this._pos.copy(robotPos).add(this._off);
    this._look.set(robotPos.x - Math.sin(yaw) * ahead, robotPos.y + 0.05, robotPos.z - Math.cos(yaw) * ahead);
    const k = this.snap ? 1 : 1 - Math.exp(-dt * 6);
    cam.position.lerp(this._pos, k);
    this._curLook.lerp(this._look, this.snap ? 1 : 1 - Math.exp(-dt * 10));
    // 鼠标转头：在平滑后的注视点上再转（不污染跟随的平滑状态）
    this._updateHead(dt, 'chase');
    this._tmp.copy(this._curLook);
    this._turnHead(cam.position, this._tmp, this._head);
    cam.lookAt(this._tmp);
    if (this._setFov(this._fovFor(cam.aspect))) cam.updateProjectionMatrix();
    this.snap = false;
  }

  /** 跟车视角的竖直视野角：正常屏幕 50°；视口很宽（上下分屏，宽高比 > 1.9）时收窄到最少 39°，左右不会空出一大片 */
  _fovFor(aspect) {
    return aspect > 1.9 ? Math.max(39, 50 - (aspect - 1.9) * 12) : 50;
  }

  /** 展台：绕机器人几何中心（车身中部往上 0.25m）转圈；高度和注视点有轻微的呼吸起伏 */
  _updateOrbit(dt, robotPos) {
    const cam = this.camera;
    if (this._orbitStart) {        // 从当前相机方位接着转
      this._orbitA = Math.atan2(cam.position.z - robotPos.z, cam.position.x - robotPos.x);
      this._orbitStart = false;
    }
    this._orbitT += dt;
    this._orbitA += dt * this.orbitSpeed;
    const t = this._orbitT, R = this.orbitRadius;
    const breathe = Math.sin(t * 0.55) * 0.07;
    this._pos.set(robotPos.x + Math.cos(this._orbitA) * R, this.orbitHeight + breathe, robotPos.z + Math.sin(this._orbitA) * R);
    this._look.set(robotPos.x, robotPos.y + 0.25 + Math.sin(t * 0.55 + 0.8) * 0.02, robotPos.z);
    // 刚进展台时平滑过去，之后贴着轨道走
    const k = 1 - Math.exp(-dt * 2.5);
    cam.position.lerp(this._pos, k);
    this._curLook.lerp(this._look, k);
    cam.lookAt(this._curLook);
    if (this._setFov(42)) cam.updateProjectionMatrix();
  }

  /** 设置视野角；变化小于 0.05° 就不动（避免每帧重算投影矩阵）。返回是否变了 */
  _setFov(v) {
    if (Math.abs(this.camera.fov - v) < 0.05) return false;
    this.camera.fov = v;
    return true;
  }
}
return { CameraRig, headCurve, realFov, wrapAngle, REAL, HEAD_DEG };
});
