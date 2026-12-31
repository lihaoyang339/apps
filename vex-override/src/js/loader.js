// Match Load 装填（SPEC 第 11 节）
// ---------------------------------------------------------------
// 在 Worker 里运行（纯逻辑，元素刚体由 ElementSystem 生成）：
// - **手动装填已按队伍要求删除**，改成自动刷新：每 matchLoad.interval 秒（默认 10s）往本方的每个
//   Loader 里补一组立着的 Cup + Pin（Cup 在下，Pin 插在 Cup 上半里）；Loader 里有东西就跳过。
// - 生成后处于静止休眠状态，被车碰到才进入物理；不做从上方掉落的过程。
// - 补什么样的一组由「装填状态 1–4」决定（键盘 1/2/3/4、手柄十字键；AI 会自己动态切换）：
//   Cup 透明 / 不透明面朝上、Pin 队色端 / 黄色端朝上、或者换成双黄 Pin。见 controls.config.js → LOAD_MODES。
// - 元素只能由本方车从 Loader 底部取走（见 gameElements.js findGrabbable / insideOpponentLoader）。

// 依赖：js/field.js、js/config/controls.config.js
VEX.define("js/loader.js", ["js/field.js", "js/config/controls.config.js"], function () {
'use strict';
const { loaderBox } = VEX.req("js/field.js");
const { LOAD_MODES } = VEX.req("js/config/controls.config.js");

const AX = { x: 0, y: 0, z: 0, ax: 0, ay: 1, az: 0 };

/**
 * 装填状态（键盘 1–4 / 手柄十字键，见 controls.config.js → LOAD_MODES）→ 生成参数。
 * field.matchLoad.pinType 给出本方的队色 Pin 类型（红 RY / 蓝 BY）。
 * 返回 { colors: Pin 类型, up: 朝上的那一端的颜色, cupUp: 'clear' | 'gray' }
 */
function loadSpec(field, alliance, mode, pinColors) {
  // mode 也可以直接是 { cup, pin, up }（单人模式设置页里给每个 Loader 单独设的一组）
  // pinColors：指定 Pin 类型（Skills 的 Match Load 是有数的红黄 / 蓝黄 Pin，没有双黄 Pin）
  const m = mode && typeof mode === 'object' ? mode : (LOAD_MODES[mode] || LOAD_MODES[0]);
  const team = pinColors || field.matchLoad.pinType[alliance] || 'RY';
  const colors = m.pin === 'YY' && !pinColors ? 'YY' : team;
  return { colors, up: m.up === 'Y' ? 'Y' : colors[0], cupUp: m.cup === 'gray' ? 'gray' : 'clear' };
}

class MatchLoader {
  constructor(field, elements) {
    this.field = field;
    this.el = elements;
    this.boxes = field.loaders.map((l) => ({ loader: l, box: loaderBox(field, l) }));
  }

  /** 本方（alliance）名下的全部 Loader */
  mine(alliance) {
    return this.boxes.filter((b) => b.loader.alliance === alliance);
  }

  /** Loader 里是否已有元素（被抓着的不算） */
  occupied(b) {
    return this.contents(b).length > 0;
  }

  /** Loader 里现在放着的元素（被抓着的不算） */
  contents(b) {
    const B = b.box, out = [];
    for (const e of this.el.list) {
      if (!e.body || e.state === 2) continue;       // EL_HELD
      const a = this.el.axisOf(e, AX);
      if (a.x >= B.x0 && a.x <= B.x1 && a.z >= B.z0 && a.z <= B.z1 && a.y <= B.h) out.push(e);
    }
    return out;
  }

  /**
   * 在指定的 Loader 里生成一组（调用方负责先查 occupied / 刚体数上限）。
   * mode：装填状态 0–3（LOAD_MODES 下标），或 { cup, pin, up }；pinColors：指定 Pin 类型（可选）；返回 { ok, loader, els }
   */
  fill(b, mode, canSpawn, pinColors) {
    if (!canSpawn) return { ok: false, reason: 'full' };
    const s = loadSpec(this.field, b.loader.alliance, mode, pinColors);
    const els = this.el.spawnLoadUnit(s.colors, s.up, s.cupUp, b.box.loadX, b.box.loadZ);
    return { ok: true, loader: b.loader, els };
  }
}
return { MatchLoader, loadSpec };
});
