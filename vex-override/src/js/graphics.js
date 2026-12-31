// 画质档位（SPEC 第 14 节，按队伍要求做成 低 / 中 / 高 三档）：渲染管线、阴影、分辨率 + 设置里的「画质」选项卡
// ---------------------------------------------------------------
// 档位数值在 js/config/graphics.config.js。三条渲染路径：
//   高（msaa）：renderer.render() —— 场景画进 4× MSAA 的 HDR 缓冲，再做色调映射输出（原来的画质，一点不降）；
//   中（fxaa）：场景画进不带 MSAA 的 HDR 缓冲 → 色调映射 + sRGB → FXAA → 屏幕（FXAA 要在色调映射之后做）；
//   低（none）：场景画进不带 MSAA 的 HDR 缓冲 → 色调映射输出。
// 高档的 MSAA 是建渲染器时定的（antialias: true），中 / 低档不走它，所以三档可以随时切换、立即生效。
// THREE / TSL 由调用方注入（只在主线程用）。

// 依赖：js/config/graphics.config.js、js/ui.js、js/i18n.js
VEX.define("js/graphics.js", ["js/config/graphics.config.js", "js/ui.js", "js/i18n.js"], function () {
'use strict';
const { GRAPHICS } = VEX.req("js/config/graphics.config.js");
const { el, tx } = VEX.req("js/ui.js");
const { t, addStrings, onLangChange } = VEX.req("js/i18n.js");

addStrings({
  zh: {
    'set.gfx': '画质',
    'gfx.tier': '画质预设', 'gfx.low': '低', 'gfx.medium': '中', 'gfx.high': '高', 'gfx.custom': '自定义',
    'gfx.tierD': '一键套用低 / 中 / 高三档；下面任意一项改过、和三档都对不上就显示「自定义」。「高」就是原来的画面，「低」对设备要求最低（老电脑、手机）。',
    'gfx.resD': '画面按屏幕像素的多少倍渲染。高分屏上调低能明显提升帧率，代价是画面变糊。',
    'gfx.aaD': 'MSAA 4× 边缘最干净、最贵；FXAA 是便宜的后处理（有点糊）；关掉最省。',
    'gfx.shadowD': '实时阴影：车和元素投下真实的影子（要显卡）。假阴影：在底下贴一块暗斑，几乎不花性能。',
    'gfx.hzD': '物理引擎每秒算多少步。越高碰撞越稳（尤其是堆叠、翻 Toggle），越吃 CPU；60 Hz 适合老电脑。',
    'gfx.blurD': '菜单、HUD 面板后面的毛玻璃模糊。弱显卡上每帧都要重新模糊，关掉能省不少。',
    'gfx.shadow.on': '实时阴影',
    'gfx.note': '切换立即生效。「高」就是原来的画面；「低」对设备要求最低（老电脑、手机用）。不管哪一档，静止的画面都不会重画，比较省电。',
    'gfx.col.item': '项目', 'gfx.res': '渲染分辨率', 'gfx.aa': '抗锯齿', 'gfx.shadow': '阴影', 'gfx.fps': '帧率上限', 'gfx.hz': '物理频率', 'gfx.blur': '界面毛玻璃',
    'gfx.fpsNote': '帧率上限单独设置，和画质档位无关：画质调低就是为了帧率更高，所以哪一档都不封顶。想省电 / 降温时手动选 30 或 60。',
    'gfx.res.v': '≤ {v}× 像素比', 'gfx.aa.msaa': 'MSAA 4×', 'gfx.aa.fxaa': 'FXAA', 'gfx.aa.none': '关',
    'gfx.shadow.v': '实时 {v}', 'gfx.shadow.blob': '假阴影（贴图）', 'gfx.fps.none': '不限', 'gfx.on': '开', 'gfx.off': '关',
    'gfx.tip.low': '老电脑 / 手机', 'gfx.tip.medium': '集显笔记本', 'gfx.tip.high': '独显 / 新电脑',
    'perf.tier': '画质', 'perf.draws': 'draw call', 'perf.idle': '静止 · 不重画',
    'gfx.env': '场馆环境光照', 'gfx.envD': '用一张室内场馆的环境图给所有东西打环境光和反射（铝件、挡板、塑料的高光）。关掉就是原来的灯光。',
    'gfx.venue': '场馆环境', 'gfx.venueD': '场地外面画出场馆：只有地面和墙最省；完整的再加两边的 Alliance Station、顶灯和观众席。', 'gfx.venue.simple': '地面 + 墙', 'gfx.venue.full': '完整场馆',
    'gfx.tone': '色调映射', 'gfx.toneD': '把高动态范围的画面压到屏幕上的方式。AgX（SPEC 指定）高光柔和、颜色偏淡；ACES 对比更强（原来的画面）；Neutral 颜色最接近原色。', 'gfx.tone.agx': 'AgX', 'gfx.tone.aces': 'ACES', 'gfx.tone.neutral': 'Neutral',
    'gfx.exposure': '曝光', 'gfx.exposureD': '画面整体亮度（色调映射 AgX 的曝光）。屏幕偏暗 / 偏亮时调。',
  },
  en: {
    'set.gfx': 'Graphics',
    'gfx.tier': 'Quality preset', 'gfx.low': 'Low', 'gfx.medium': 'Medium', 'gfx.high': 'High', 'gfx.custom': 'Custom',
    'gfx.tierD': 'Applies Low / Medium / High in one go; once any item below no longer matches a tier it shows "Custom". "High" is the original look, "Low" is the lightest (older laptops, phones).',
    'gfx.resD': 'Renders at this multiple of the screen\'s pixels. Lowering it on a high-DPI screen gives a big frame-rate boost at the cost of sharpness.',
    'gfx.aaD': 'MSAA 4× gives the cleanest edges and costs the most; FXAA is a cheap post-process (slightly soft); off is cheapest.',
    'gfx.shadowD': 'Real-time: robots and elements cast real shadows (GPU-heavy). Blob: a dark patch underneath, almost free.',
    'gfx.hzD': 'Physics steps per second. Higher is more stable (stacking, flipping Toggles) but uses more CPU; 60 Hz suits older machines.',
    'gfx.blurD': 'Frosted-glass blur behind menus and HUD panels. Weak GPUs have to re-blur every frame, so turning it off saves a lot.',
    'gfx.shadow.on': 'Real-time',
    'gfx.note': 'Takes effect immediately. "High" is the original look; "Low" is the lightest (older laptops, phones). On every tier a still picture is not redrawn, which saves power.',
    'gfx.col.item': 'Item', 'gfx.res': 'Render resolution', 'gfx.aa': 'Anti-aliasing', 'gfx.shadow': 'Shadows', 'gfx.fps': 'Frame-rate cap', 'gfx.hz': 'Physics rate', 'gfx.blur': 'Frosted-glass UI',
    'gfx.fpsNote': 'The frame-rate cap is separate from the quality tier: lowering quality is how you get more frames, so no tier is capped. Pick 30 or 60 to save power or keep the device cool.',
    'gfx.res.v': '≤ {v}× pixel ratio', 'gfx.aa.msaa': 'MSAA 4×', 'gfx.aa.fxaa': 'FXAA', 'gfx.aa.none': 'Off',
    'gfx.shadow.v': 'Real-time {v}', 'gfx.shadow.blob': 'Blob (fake)', 'gfx.fps.none': 'None', 'gfx.on': 'On', 'gfx.off': 'Off',
    'gfx.tip.low': 'Old laptops / phones', 'gfx.tip.medium': 'Integrated-GPU laptops', 'gfx.tip.high': 'Dedicated GPU / new machines',
    'perf.tier': 'Quality', 'perf.draws': 'draw calls', 'perf.idle': 'still · not redrawing',
    'gfx.env': 'Venue lighting', 'gfx.envD': 'Lights everything with an indoor-venue environment map (ambient light and reflections on aluminium, panels, plastic). Off = the original lighting.',
    'gfx.venue': 'Venue', 'gfx.venueD': 'Draws the venue around the field: floor and walls only is cheapest; full adds both alliance stations, ceiling lights and bleachers.', 'gfx.venue.simple': 'Floor + walls', 'gfx.venue.full': 'Full venue',
    'gfx.tone': 'Tone mapping', 'gfx.toneD': 'How the HDR image is mapped to the screen. AgX (SPEC) has soft highlights and paler colors; ACES has more contrast (the original look); Neutral keeps colors closest to their base.', 'gfx.tone.agx': 'AgX', 'gfx.tone.aces': 'ACES', 'gfx.tone.neutral': 'Neutral',
    'gfx.exposure': 'Exposure', 'gfx.exposureD': 'Overall brightness (AgX tone-mapping exposure). Adjust if the picture looks too dark or bright.',
  },
});

/** 手机 / 平板（主要指针是手指）：默认低档 */
function isMobile() {
  try { return window.matchMedia('(pointer: coarse)').matches; } catch (e) { return false; }
}

function loadTier() {
  try { const v = localStorage.getItem(GRAPHICS.storageKey); if (v && GRAPHICS.tiers[v]) return v; } catch (e) { /* 忽略 */ }
  return isMobile() ? GRAPHICS.mobileTier : GRAPHICS.defaultTier;
}

function saveTier(v) {
  try { localStorage.setItem(GRAPHICS.storageKey, v); } catch (e) { /* 忽略 */ }
}

const GFX_KEYS = ['pixelRatio', 'aa', 'shadows', 'physicsHz', 'uiBlur', 'venue', 'envLight'];
/** 这组画面设置正好是哪一档（low / medium / high），都对不上就是 'custom' */
function presetOf(v) {
  for (const n of GRAPHICS.order) if (GFX_KEYS.every((k) => GRAPHICS.tiers[n][k] === v[k])) return n;
  return 'custom';
}
/** 读自定义画面：{ preset, values }。没存过就用默认档（旧存档的档位名也认） */
function loadGfx() {
  const values = { ...GRAPHICS.tiers[loadTier()] };
  try {
    const raw = JSON.parse(localStorage.getItem(GRAPHICS.customKey) || 'null');
    if (raw && raw.values) for (const k of GFX_KEYS) if (GRAPHICS.options[k].includes(raw.values[k])) values[k] = raw.values[k];
  } catch (e) { /* 忽略 */ }
  return { preset: presetOf(values), values };
}
function saveGfx(values) {
  try {
    localStorage.setItem(GRAPHICS.customKey, JSON.stringify({ values }));
    const p = presetOf(values);
    if (p !== 'custom') saveTier(p);
  } catch (e) { /* 忽略 */ }
}

/** 帧率上限（单独设置，和画质档位无关）：0 = 不限 */
function loadFps() {
  try { const v = Number(localStorage.getItem(GRAPHICS.fps.storageKey)); if (GRAPHICS.fps.options.includes(v) && localStorage.getItem(GRAPHICS.fps.storageKey) !== null) return v; } catch (e) { /* 忽略 */ }
  return GRAPHICS.fps.default;
}
function saveFps(v) {
  try { localStorage.setItem(GRAPHICS.fps.storageKey, String(v)); } catch (e) { /* 忽略 */ }
}

/**
 * FXAA（Timothy Lottes 的 FXAA 精简版，5 + 4 次采样）。inputNode 必须是已经做完色调映射、sRGB 的画面
 * （FXAA 按人眼亮度找边缘）。返回 vec4 节点。
 */
function fxaa(TSL, inputNode) {
  const { Fn, vec2, vec3, vec4, float, dot, min, max, abs, clamp, uv, select, screenSize, convertToTexture } = TSL;
  const tex = convertToTexture(inputNode);
  return Fn(() => {
    const px = vec2(1, 1).div(screenSize);
    const p = uv();
    const L = vec3(0.299, 0.587, 0.114);
    const cM = tex.sample(p);
    const lNW = dot(tex.sample(p.add(vec2(-1, -1).mul(px))).rgb, L);
    const lNE = dot(tex.sample(p.add(vec2(1, -1).mul(px))).rgb, L);
    const lSW = dot(tex.sample(p.add(vec2(-1, 1).mul(px))).rgb, L);
    const lSE = dot(tex.sample(p.add(vec2(1, 1).mul(px))).rgb, L);
    const lM = dot(cM.rgb, L);
    const lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
    const lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
    const dir = vec2(lSW.add(lSE).sub(lNW.add(lNE)), lNW.add(lSW).sub(lNE.add(lSE)));
    const reduce = max(lNW.add(lNE).add(lSW).add(lSE).mul(0.25 / 8), float(1 / 128));
    const rcpMin = float(1).div(min(abs(dir.x), abs(dir.y)).add(reduce));
    const d = clamp(dir.mul(rcpMin), vec2(-8, -8), vec2(8, 8)).mul(px);
    const a = tex.sample(p.add(d.mul(1 / 3 - 0.5))).rgb.add(tex.sample(p.add(d.mul(2 / 3 - 0.5))).rgb).mul(0.5);
    const b = a.mul(0.5).add(tex.sample(p.add(d.mul(-0.5))).rgb.add(tex.sample(p.add(d.mul(0.5))).rgb).mul(0.25));
    const lB = dot(b, L);
    return vec4(select(lB.lessThan(lMin).or(lB.greaterThan(lMax)), a, b), cM.a);
  })();
}

/**
 * 渲染控制器：按档位切换渲染路径、分辨率、阴影。
 * 返回 { apply(name) → 档位参数, render(), resize(), name, tier }
 */
function createGraphics(T, renderer, scene, camera, sun) {
  const { THREE, TSL } = T;
  const pipelines = {};
  let name = null, tier = null, current = null;

  /** aa = 'msaa' 时直接 renderer.render()（null）；其余建一次、之后复用 */
  function pipelineFor(aa) {
    if (aa === 'msaa') return null;
    if (pipelines[aa]) return pipelines[aa];
    const scenePass = TSL.pass(scene, camera, { samples: 0 });
    let pl;
    if (aa === 'fxaa') {
      const out = TSL.renderOutput(scenePass, renderer.toneMapping, THREE.SRGBColorSpace);
      pl = new THREE.RenderPipeline(renderer, fxaa(TSL, out));
      pl.outputColorTransform = false;             // 色调映射已经在 FXAA 之前做过了
    } else {
      pl = new THREE.RenderPipeline(renderer, scenePass);
    }
    pipelines[aa] = pl;
    return pl;
  }

  function resize() {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, tier.pixelRatio));
    renderer.setSize(window.innerWidth, window.innerHeight, false);
  }

  /** 应用画面设置：arg 是档位名（'low' | 'medium' | 'high'）或者五项的值 { pixelRatio, aa, shadows, physicsHz, uiBlur } */
  function apply(arg) {
    const base = GRAPHICS.tiers[GRAPHICS.defaultTier];
    const v = typeof arg === 'string' ? (GRAPHICS.tiers[arg] || base) : (arg || base);
    tier = {};
    for (const k of GFX_KEYS) tier[k] = v[k] !== undefined ? v[k] : base[k];
    name = presetOf(tier);
    resize();
    // 开关实时阴影用 renderer.shadowMap.enabled（它在材质缓存键里，切换后材质重新编译、去掉阴影采样）。
    // 不能改 sun.castShadow：three.js r186 运行中把它关掉会销毁阴影节点，下一帧还在用 → 报错，而且再打开后阴影出不来（实测）
    renderer.shadowMap.enabled = tier.shadows;
    sun.shadow.needsUpdate = true;
    document.body.classList.toggle('fx-lite', !tier.uiBlur);
    current = pipelineFor(tier.aa);
    return tier;
  }

  /** 换色调映射（设置 →「画面」）：FXAA 那条管线里写死了色调映射，要重建；材质也要重新编译 */
  function setToneMapping(tm) {
    if (renderer.toneMapping === tm) return;
    renderer.toneMapping = tm;
    for (const k of Object.keys(pipelines)) { if (pipelines[k].dispose) pipelines[k].dispose(); delete pipelines[k]; }
    scene.traverse((o) => { if (o.material) for (const m of (Array.isArray(o.material) ? o.material : [o.material])) m.needsUpdate = true; });
    current = pipelineFor(tier.aa);
  }

  function render() {
    if (current) current.render();
    else renderer.render(scene, camera);
  }

  /**
   * 双人分屏：views = [{ camera, x, y, w, h }]（CSS 像素，原点在左上角 —— WebGPURenderer 的视口 y 从上往下量）。
   * 每个视口直接 renderer.render（带 4× MSAA 的那条路径；中 / 低档的后处理管线是整屏的，分屏时不用）。
   * 阴影贴图每帧只算一次（第一个视口），第二个视口直接用。
   */
  function renderSplit(views) {
    renderer.setScissorTest(true);
    for (let i = 0; i < views.length; i++) {
      const v = views[i];
      renderer.setViewport(v.x, v.y, v.w, v.h);
      renderer.setScissor(v.x, v.y, v.w, v.h);
      renderer.render(scene, v.camera);
    }
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, window.innerWidth, window.innerHeight);
  }

  return { apply, render, renderSplit, resize, setToneMapping, get name() { return name; }, get tier() { return tier; } };
}

/**
 * 设置面板里的「画质」选项卡：三档分段按钮 + 各档内容对照表。
 * ctrl：{ get() → 当前档位名, set(name) }
 */
function graphicsSettingsTab(ctrl) {
  /** 三档对比表（设置 →「画面」里放在画质那一行下面）：返回 { node, refresh } */
  const tierTable = () => {
    const table = el('table', 'keys gfx-table');
    const refresh = () => {
      const cur = ctrl.get();
      table.innerHTML = '';
      const head = el('tr', null, null, [el('th', null, { text: t('gfx.col.item') })]);
      for (const k of GRAPHICS.order) {
        const th = el('th', k === cur ? 'cur' : null, { text: t('gfx.' + k) });
        th.append(el('div', 'muted small', { text: t('gfx.tip.' + k) }));
        head.append(th);
      }
      table.append(head);
      const row = (labelKey, fmt) => {
        const tr = el('tr', null, null, [el('td', null, { text: t(labelKey) })]);
        for (const k of GRAPHICS.order) tr.append(el('td', k === cur ? 'cur' : null, { text: fmt(GRAPHICS.tiers[k]) }));
        table.append(tr);
      };
      row('gfx.res', (x) => t('gfx.res.v', { v: x.pixelRatio }));
      row('gfx.aa', (x) => t('gfx.aa.' + x.aa));
      row('gfx.shadow', (x) => (x.shadows ? t('gfx.shadow.v', { v: GRAPHICS.shadowMapSize }) : t('gfx.shadow.blob')));
      row('gfx.hz', (x) => x.physicsHz + ' Hz');
      row('gfx.blur', (x) => t(x.uiBlur ? 'gfx.on' : 'gfx.off'));
      row('gfx.venue', (x) => t('gfx.venue.' + x.venue));
      row('gfx.env', (x) => t(x.envLight ? 'gfx.on' : 'gfx.off'));
    };
    refresh();
    return { node: table, refresh };
  };
  return {
    key: 'set.gfx',
    ctrl,
    tierTable,
    build(node) {
      const seg = el('div', 'seg');
      const btns = GRAPHICS.order.map((k) => {
        const b = el('button', null, { onclick: () => { ctrl.set(k); refresh(); } }, [tx('gfx.' + k)]);
        b.dataset.value = k;
        seg.append(b);
        return b;
      });
      const table = el('table', 'keys gfx-table');
      const refresh = () => {
        const cur = ctrl.get();
        for (const b of btns) b.classList.toggle('active', b.dataset.value === cur);
        table.innerHTML = '';
        const head = el('tr', null, null, [el('th', null, { text: t('gfx.col.item') })]);
        for (const k of GRAPHICS.order) {
          const th = el('th', k === cur ? 'cur' : null, { text: t('gfx.' + k) });
          th.append(el('div', 'muted small', { text: t('gfx.tip.' + k) }));
          head.append(th);
        }
        table.append(head);
        const row = (labelKey, fmt) => {
          const tr = el('tr', null, null, [el('td', null, { text: t(labelKey) })]);
          for (const k of GRAPHICS.order) tr.append(el('td', k === cur ? 'cur' : null, { text: fmt(GRAPHICS.tiers[k]) }));
          table.append(tr);
        };
        row('gfx.res', (x) => t('gfx.res.v', { v: x.pixelRatio }));
        row('gfx.aa', (x) => t('gfx.aa.' + x.aa));
        row('gfx.shadow', (x) => (x.shadows ? t('gfx.shadow.v', { v: GRAPHICS.shadowMapSize }) : t('gfx.shadow.blob')));
        row('gfx.hz', (x) => x.physicsHz + ' Hz');
        row('gfx.blur', (x) => t(x.uiBlur ? 'gfx.on' : 'gfx.off'));
      };
      onLangChange(refresh);
      refresh();
      // 帧率上限：单独一行，不跟档位走
      const fpsSeg = el('div', 'seg');
      const fpsBtns = GRAPHICS.fps.options.map((v) => {
        const b = el('button', null, { onclick: () => { ctrl.setFps(v); syncFps(); } }, [v > 0 ? String(v) : tx('gfx.fps.none')]);
        b.dataset.value = String(v);
        fpsSeg.append(b);
        return b;
      });
      const syncFps = () => { const cur = String(ctrl.getFps()); for (const b of fpsBtns) b.classList.toggle('active', b.dataset.value === cur); };
      syncFps();
      node.append(
        el('div', 'row', null, [el('span', 'lbl', null, [tx('gfx.tier')]), seg]),
        el('div', 'muted small', null, [tx('gfx.note')]),
        table,
        el('div', 'row gfx-fps-row', null, [el('span', 'lbl', null, [tx('gfx.fps')]), fpsSeg]),
        el('div', 'muted small', null, [tx('gfx.fpsNote')]),
      );
    },
  };
}

return { loadTier, saveTier, loadGfx, saveGfx, presetOf, loadFps, saveFps, isMobile, fxaa, createGraphics, graphicsSettingsTab };
});
