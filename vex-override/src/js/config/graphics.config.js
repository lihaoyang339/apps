// 画质档位（SPEC 第 14 节，按队伍要求做成 低 / 中 / 高 三档）
// ---------------------------------------------------------------
// 「高」= 原来的画面（一点不降），「低」= 对设备要求最低。切换即时生效，存 localStorage。
// 不分档、所有档位都生效的底层优化（合并静态网格、实例化、阴影按需更新、静止时不重绘……）见 main.js。
//
//   pixelRatio   渲染分辨率：设备像素比上限（高分屏按这个倍数渲染，不会按 3 倍）
//   aa           抗锯齿：'msaa'（4×，WebGPU 只支持 1 / 4 两种采样数）| 'fxaa'（后处理，便宜）| 'none'
//   shadows      实时阴影；false = 关掉，改用车 / 元素底下的假阴影（blob shadow，14.1）
//                阴影贴图边长各档一样（shadowMapSize）：three.js r186 切档时如果改阴影贴图尺寸，贴图会重新分配，
//                另一条渲染路径（高档直接画 / 中低档后处理）缓存里还指着旧贴图 → WebGL 报错、画面缺东西（实测）
//   physicsHz    物理频率（固定步长）
//   uiBlur       界面面板的毛玻璃（backdrop-filter）；画面每帧都在变，毛玻璃每帧都要重新模糊，弱显卡上很贵
//   venue        场馆环境（SPEC 14.2，js/environment.js）：'simple' 只有场馆地面和墙；'full' 再加 Alliance Station、顶灯、观众席
// 帧率上限不在档位里（队伍要求）：画质往低调就是为了帧率更高，不能再给低档封顶 —— 帧率单独设置，见 fps。

// 依赖：（无）
VEX.define("js/config/graphics.config.js", [], function () {
'use strict';
const GRAPHICS = {
  storageKey: 'vexsim.graphics.v1',
  defaultTier: 'high',          // 电脑默认
  mobileTier: 'low',            // 手机（触屏为主的设备）默认，SPEC 14：手机默认用低档
  order: ['low', 'medium', 'high'],
  shadowMapSize: 2048,
  tiers: {
    low: { pixelRatio: 1, aa: 'none', shadows: false, physicsHz: 60, uiBlur: false, venue: 'simple', envLight: false },
    medium: { pixelRatio: 1.5, aa: 'fxaa', shadows: true, physicsHz: 120, uiBlur: true, venue: 'full', envLight: true },
    high: { pixelRatio: 2, aa: 'msaa', shadows: true, physicsHz: 120, uiBlur: true, venue: 'full', envLight: true },
  },
  // 自定义画面（队伍要求：每一项都能单独设）：每项可选的值。低 / 中 / 高只是「一键套用」的预设，
  // 改了任意一项、和三档都对不上就显示「自定义」。自定义的值存在 customKey（旧存档只有档位名，读的时候换算成这五项）
  options: {
    pixelRatio: [0.75, 1, 1.25, 1.5, 2],
    aa: ['none', 'fxaa', 'msaa'],
    shadows: [false, true],
    physicsHz: [60, 90, 120],
    uiBlur: [false, true],
    venue: ['simple', 'full'],
    envLight: [false, true],       // 场馆环境光照（HDRI 环境光 + 反射）     // 场馆环境（SPEC 14.2）：只有地面和墙 / 再加 Alliance Station、顶灯、观众席
  },
  customKey: 'vexsim.graphics.custom.v1',
  // 帧率上限（和画质档位无关，单独设置）：0 = 不限（跟显示器刷新率）。想省电 / 降温时手动选 30 或 60
  fps: { storageKey: 'vexsim.fps.v1', options: [30, 60, 120, 0], default: 0 },
  // 画面完全静止时的保底重绘间隔（ms）：静止时本来就不重绘，这只是兜底
  idleRedrawMs: 1000,
};
return { GRAPHICS };
});
