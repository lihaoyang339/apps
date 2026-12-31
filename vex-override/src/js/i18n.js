// 中英文界面切换（SPEC 15.5）：所有界面文字走语言表，默认中文
// ---------------------------------------------------------------

// 依赖：（无）
VEX.define("js/i18n.js", [], function () {
'use strict';
const STORAGE_KEY = 'vexsim.lang';

const TABLES = {
  zh: {
    'app.title': 'VEX Override DR4B 训练模拟器',
    'boot.loading': '正在加载…',
    'boot.failed': '启动失败：',
    'layout.placeholder': '场地布局为占位数据',
    'layout.invalid': '场地布局校验失败：',
    'perf.bodies': '回传刚体数',
    'perf.physics': '物理',
    'perf.render': '渲染',
    'perf.perStep': 'ms/步',
    'perf.speed': '车速',
    'tb.coords': '坐标',
    'tb.perf': '性能',
    'dev.start': '起点',
    'dev.spot': '点位',
    'dev.loader': 'Loader',
    'dev.toggle': 'Toggle',
    'dev.midfield': 'Midfield（|x|+|y|≤{r}）',
    'dev.auton': 'Autonomous Line（{eq}）',
    'dev.redSide': '红方一侧',
    'dev.blueSide': '蓝方一侧',
    'start.red-left': '红方·左',
    'start.red-right': '红方·右',
    'start.blue-left': '蓝方·左',
    'start.blue-right': '蓝方·右',
  },
  en: {
    'app.title': 'VEX Override DR4B Trainer',
    'boot.loading': 'Loading…',
    'boot.failed': 'Failed to start: ',
    'layout.placeholder': 'Field layout is placeholder data',
    'layout.invalid': 'Field layout check failed: ',
    'perf.bodies': 'Bodies sent',
    'perf.physics': 'Physics',
    'perf.render': 'Render',
    'perf.perStep': 'ms/step',
    'perf.speed': 'Speed',
    'tb.coords': 'Coords',
    'tb.perf': 'Perf',
    'dev.start': 'Start',
    'dev.spot': 'Spot',
    'dev.loader': 'Loader',
    'dev.toggle': 'Toggle',
    'dev.midfield': 'Midfield (|x|+|y|≤{r})',
    'dev.auton': 'Autonomous Line ({eq})',
    'dev.redSide': 'Red side',
    'dev.blueSide': 'Blue side',
    'start.red-left': 'Red · Left',
    'start.red-right': 'Red · Right',
    'start.blue-left': 'Blue · Left',
    'start.blue-right': 'Blue · Right',
  },
};

let lang = 'zh';
try { const s = localStorage.getItem(STORAGE_KEY); if (s && TABLES[s]) lang = s; } catch (e) { /* 默认中文 */ }
const listeners = new Set();

/** 取文字；vars 用于替换 {name} 占位 */
function t(key, vars) {
  let s = (TABLES[lang] && TABLES[lang][key]) ?? TABLES.zh[key] ?? key;
  if (vars) for (const k of Object.keys(vars)) s = s.replaceAll(`{${k}}`, vars[k]);
  return s;
}

function getLang() { return lang; }

function setLang(l) {
  if (!TABLES[l] || l === lang) return;
  lang = l;
  try { localStorage.setItem(STORAGE_KEY, l); } catch (e) { /* 忽略 */ }
  document.documentElement.lang = l === 'zh' ? 'zh-CN' : 'en';
  for (const f of listeners) f(l);
}

/** 语言切换时回调（界面重绘文字） */
function onLangChange(f) { listeners.add(f); return () => listeners.delete(f); }

/** 给模块追加语言条目（各模块自带的文字也走语言表） */
function addStrings(tables) {
  for (const l of Object.keys(tables)) Object.assign(TABLES[l] || (TABLES[l] = {}), tables[l]);
}
return { t, getLang, setLang, onLangChange, addStrings };
});
