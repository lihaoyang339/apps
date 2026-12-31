// 字符影院 · 界面逻辑
'use strict';
(async function () {
const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));
const BASE = location.href.replace(/[^/]*$/, '');
const api = makeHttpApi();
const st0 = await api.state();
const THEMES = st0.ok ? st0.data.themes : {};
if (navigator.userAgent.includes('AppleWebKit') && !navigator.userAgent.includes('Chrome')) document.body.classList.add('native');

// ------------------------------------------------------------ 设置（本机记忆）
const store = {
  get(k, d) { try { const v = localStorage.getItem('acv.' + k); return v ? JSON.parse(v) : d; } catch (_) { return d; } },
  set(k, v) { try { localStorage.setItem('acv.' + k, JSON.stringify(v)); } catch (_) {} },
};
const LOOK0 = { cols: 160, fps: 24, mode: 'ascii', color: 'color', theme: 'phosphor', brightness: 0, contrast: 1, gamma: 1, invert: false };
const look = Object.assign({}, LOOK0, store.get('look', {}));
const sound = Object.assign({ source: 'original', file: '', volume: 1, offsetMs: 0 }, store.get('sound', {}));
const ui = Object.assign({ lib: false, insp: true, loop: false }, store.get('ui', {}));
let current = null;     // 当前片库条目
let items = [];

// ------------------------------------------------------------ 渲染器
const lut = new Uint8Array(await (await fetch(BASE + 'lut')).arrayBuffer());
const canvas = $('#screen');
let R;
try { R = new AsciiRenderer(canvas, lut); }
catch (e) { R = new AsciiRenderer2D(canvas, lut); console.warn('WebGL2 不可用，改用 CPU 渲染', e); }
var step = 1, cw = null, works = [];   // 当前步骤、当前作品、我的作品
const video = $('#video'), audio = $('#audio');

// 声音走 WebAudio，音量可以超过 100%
let actx = null, gain = null;
function ensureAudioGraph() {
  if (actx) return;
  try {
    actx = new AudioContext();
    gain = actx.createGain();
    actx.createMediaElementSource(audio).connect(gain);
    gain.connect(actx.destination);
  } catch (_) { actx = null; }
}
function applyVolume() {
  if (gain) gain.gain.value = sound.volume; else audio.volume = Math.min(1, sound.volume);
}

// ------------------------------------------------------------ 舞台布局（避开面板，平滑过渡）
let box = { x: 0, y: 0, w: 10, h: 10 }, boxT = null;
function targetBox() {
  const W = innerWidth, H = innerHeight, imm = document.body.classList.contains('imm');
  const aspect = currentAspect();
  let l = 16, r = 16, t = 80, b = 96;
  if (imm) { l = r = t = b = 0; }
  else {
    if (document.body.classList.contains('show-lib')) l = 16 + 284 + 16;
    if (document.body.classList.contains('show-insp')) r = 16 + 336 + 16;
  }
  const aw = Math.max(100, W - l - r), ah = Math.max(100, H - t - b);
  let w = aw, h = aw / aspect;
  if (h > ah) { h = ah; w = ah * aspect; }
  return { x: l + (aw - w) / 2, y: t + (ah - h) / 2, w, h };
}
function currentAspect() {
  if (current && video.videoWidth) return video.videoWidth / video.videoHeight;
  if (current && current.width) return current.width / current.height;
  return 16 / 9;
}
const stage = $('#stage');
function layoutStage(dt) {
  boxT = targetBox();
  const k = dt == null ? 1 : 1 - Math.pow(0.0008, dt);
  for (const p of ['x', 'y', 'w', 'h']) box[p] += (boxT[p] - box[p]) * k;
  stage.style.transform = `translate(${box.x}px, ${box.y}px)`;
  stage.style.width = box.w + 'px'; stage.style.height = box.h + 'px';
  const dpr = devicePixelRatio || 1;
  const cw = Math.round(box.w * dpr), ch = Math.round(box.h * dpr);
  if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
}

// ------------------------------------------------------------ 待机画面：程序生成的流动光场 + 标题
const idle = document.createElement('canvas');
const ictx = idle.getContext('2d');
function drawIdle(ctx, w, h, t) {
  if (idle.width !== w || idle.height !== h) { idle.width = w; idle.height = h; }
  const img = ictx.createImageData(w, h), d = img.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w - 0.5, v = (y / h - 0.5) * h / w * 2;
      const r = Math.sqrt(u * u + v * v);
      const a = Math.sin(u * 7 + t * 0.6) + Math.sin(v * 9 - t * 0.45) + Math.sin(r * 18 - t * 1.3) + Math.sin((u + v) * 5 + t * 0.3);
      const k = 0.5 + a / 8;
      const fall = Math.max(0, 1 - r * 1.35);
      const i = (y * w + x) * 4;
      d[i] = 255 * k * fall * (0.55 + 0.45 * Math.sin(t * 0.21));
      d[i + 1] = 255 * Math.pow(k, 1.4) * fall;
      d[i + 2] = 255 * (1 - k) * fall * 0.9;
      d[i + 3] = 255;
    }
  }
  ictx.putImageData(img, 0, 0);
  ictx.save();
  ictx.fillStyle = '#fff';
  ictx.textAlign = 'center'; ictx.textBaseline = 'middle';
  ictx.font = `800 ${Math.round(h * 0.34)}px -apple-system, "PingFang SC", "Noto Sans CJK SC", sans-serif`;
  ictx.globalAlpha = 0.92;
  ictx.fillText('字符影院', w / 2, h * 0.47 + Math.sin(t * 0.8) * h * 0.02);
  ictx.restore();
  ctx.drawImage(idle, 0, 0);
}

// ------------------------------------------------------------ 主循环
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  layoutStage(dt);
  const s = Object.assign({}, look, { themeColors: THEMES[look.theme] });
  const ready = current && !stillOn && video.readyState >= 2 && video.videoWidth;
  const stillReady = current && stillOn && still.complete && still.naturalWidth;
  const info = R.render(ready
    ? (ctx, w, h) => ctx.drawImage(video, 0, 0, w, h)
    : stillReady ? (ctx, w, h) => ctx.drawImage(still, 0, 0, w, h)
    : (ctx, w, h) => drawIdle(ctx, w, h, now / 1000), currentAspect(), s);
  $('#gridVal').textContent = `× ${info.rows} 行`;
  syncTransport();
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------ 控件：分段 / 滑杆 / 开关
function segInit(id, value, onChange) {
  const el = $('#' + id), btns = $$(`#${id} button`), thumb = el.querySelector('.thumb');
  const place = (v, anim) => {
    const i = Math.max(0, btns.findIndex((b) => b.dataset.v === v));
    btns.forEach((b, j) => b.classList.toggle('on', j === i));
    const w = (el.clientWidth - 6) / btns.length;
    thumb.style.setProperty('--w', w + 'px');
    thumb.style.setProperty('--x', i * w + 'px');
    if (anim) { el.classList.remove('moving'); void el.offsetWidth; el.classList.add('moving'); }
  };
  btns.forEach((b) => b.addEventListener('click', () => { place(b.dataset.v, true); onChange(b.dataset.v); }));
  new ResizeObserver(() => place(el.querySelector('button.on')?.dataset.v || value)).observe(el);
  place(value);
  return place;
}
function rangeInit(id, value, fmt, onInput) {
  const el = $('#' + id), out = $('#' + id.replace(/^(\w+)$/, '$1') + 'Val');
  const paint = () => {
    const p = (el.value - el.min) / (el.max - el.min) * 100;
    el.style.setProperty('--p', p + '%');
  };
  el.value = value; paint();
  const show = () => { const t = fmt(+el.value); const o = $(`#${fmtTarget[id] || id + 'Val'}`); if (o) o.innerHTML = t; };
  show();
  el.addEventListener('input', () => { paint(); show(); onInput(+el.value); });
  return (v) => { el.value = v; paint(); show(); };
}
const fmtTarget = { brightness: 'brightVal', volume: 'volVal', offset: 'offVal', cols: 'colsVal' };
const saveLook = () => store.set('look', look);
const saveSound = () => store.set('sound', sound);

const setCols = rangeInit('cols', look.cols, (v) => v, (v) => { look.cols = v; markChips(); saveLook(); });
function markChips() { $$('.chips button').forEach((b) => b.classList.toggle('on', +b.dataset.cols === look.cols)); updateNote(); }
$$('.chips button').forEach((b) => b.addEventListener('click', () => { look.cols = +b.dataset.cols; setCols(look.cols); markChips(); saveLook(); }));
markChips();

const placeMode = segInit('mode', look.mode, (v) => { look.mode = v; saveLook(); updateNote(); });
const placeFps = segInit('fps', String(look.fps || 24), (v) => { look.fps = +v; saveLook(); });
const placeColor = segInit('color', look.color, (v) => { look.color = v; $('#themes').classList.toggle('open', v === 'theme'); applyAccent(); saveLook(); });
$('#themes').classList.toggle('open', look.color === 'theme');
for (const [k, t] of Object.entries(THEMES)) {
  const b = document.createElement('button');
  b.dataset.k = k; b.title = t.name; b.dataset.name = t.name;
  b.style.setProperty('--fg', `rgb(${t.fg})`); b.style.setProperty('--bg', `rgb(${t.bg})`);
  b.addEventListener('click', () => { look.theme = k; markTheme(); applyAccent(); saveLook(); });
  $('#themes').appendChild(b);
}
function markTheme() { $$('#themes button').forEach((b) => b.classList.toggle('on', b.dataset.k === look.theme)); }
markTheme();

const pct = (v) => (v >= 0 ? '+' : '') + Math.round(v * 100);
const setBright = rangeInit('brightness', look.brightness, pct, (v) => { look.brightness = v; saveLook(); });
const setContrast = rangeInit('contrast', look.contrast, (v) => v.toFixed(2) + '×', (v) => { look.contrast = v; saveLook(); });
const setGamma = rangeInit('gamma', look.gamma, (v) => v.toFixed(2), (v) => { look.gamma = v; saveLook(); });
const inv = $('#invert');
const paintInv = () => inv.classList.toggle('on', !!look.invert);
inv.addEventListener('click', () => { look.invert = !look.invert; paintInv(); saveLook(); });
paintInv();
$('#resetLook').addEventListener('click', () => {
  Object.assign(look, { brightness: 0, contrast: 1, gamma: 1, invert: false });
  setBright(0); setContrast(1); setGamma(1); paintInv(); saveLook();
});

// 强调色跟随主题
function applyAccent() {
  const root = document.documentElement.style;
  document.body.classList.toggle('paper', look.color === 'theme' && look.theme === 'paper');
  if (look.color === 'theme' && look.theme !== 'paper') {
    const f = THEMES[look.theme].fg;
    root.setProperty('--accent', `rgb(${f})`);
    const l = (0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]) / 255;
    root.setProperty('--accent-ink', l > 0.55 ? '#08110c' : '#fff');
  } else { root.removeProperty('--accent'); root.removeProperty('--accent-ink'); }
}
applyAccent();

// 声音
const placeSrc = segInit('asrc', sound.source, (v) => { sound.source = v; saveSound(); paintCustom(); loadAudio(); });
function paintCustom() {
  $('#customRow').classList.toggle('hidden-soft', sound.source !== 'custom');
  $('#customName').textContent = sound.file ? sound.file.split('/').pop() : '未选择音频';
}
paintCustom();
if (sound.file) api.post('allow', { path: sound.file });
$('#pickAudio').addEventListener('click', async () => {
  const r = await api.post('pickaudio');
  if (r.ok && r.data) { sound.file = r.data; saveSound(); paintCustom(); loadAudio(); }
});
const setVol = rangeInit('volume', sound.volume, (v) => Math.round(v * 100) + '%', (v) => { sound.volume = v; applyVolume(); saveSound(); });
const setOff = rangeInit('offset', sound.offsetMs, (v) => (v > 0 ? '+' : '') + v + ' ms', (v) => { sound.offsetMs = v; saveSound(); syncAudio(true); });

function updateNote() {
  const n = $('#termNote');
  const heavy = (look.mode === 'full' || look.color === 'color') && look.cols > 180;
  n.classList.toggle('warn', heavy);
  n.textContent = heavy
    ? '彩色 / 满字符在终端里数据量大，超过 180 列可能掉帧，建议 120–160 列。'
    : '终端用 256 色显示。导出的文件发给任何人，双击用浏览器就能看（Mac/Windows 都行）；拖进终端用 bash 运行则在终端里播放。';
}
updateNote();

// ------------------------------------------------------------ 面板开关
function paintPanels() {
  document.body.classList.toggle('show-lib', ui.lib);
  document.body.classList.toggle('show-insp', ui.insp && step === 2);
  $('#tLib').classList.toggle('on', ui.lib);
  $('#tInsp').classList.toggle('on', ui.insp && step === 2);
  $('#loopBtn').classList.toggle('on', ui.loop);
  video.loop = ui.loop;
  store.set('ui', ui);
}
$('#tLib').addEventListener('click', () => { ui.lib = !ui.lib; paintPanels(); });
$('#tInsp').addEventListener('click', () => { if (step !== 2) { if (cw) editWork(); else if (current) go(2); return; } ui.insp = !ui.insp; paintPanels(); });
$('#loopBtn').addEventListener('click', () => { ui.loop = !ui.loop; paintPanels(); });
paintPanels();

// 玻璃高光跟随指针
document.addEventListener('pointermove', (e) => {
  const g = e.target.closest && e.target.closest('.glass');
  if (g) { const r = g.getBoundingClientRect(); g.style.setProperty('--mx', (e.clientX - r.left) + 'px'); g.style.setProperty('--my', (e.clientY - r.top) + 'px'); }
  if (document.body.classList.contains('imm')) wake();
});

// ------------------------------------------------------------ 提示与进度
function toast(msg, err, action) {
  const t = document.createElement('div');
  t.className = 'toast glass' + (err ? ' err' : '');
  const s = document.createElement('span'); s.textContent = msg; t.appendChild(s);
  if (action) { const a = document.createElement('button'); a.className = 'act'; a.textContent = action.label; a.onclick = action.run; t.appendChild(a); }
  $('#toasts').appendChild(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 400); }, err ? 7000 : 4200);
}
const hud = {
  show(title, sub, pct) {
    $('#hud').classList.remove('hidden');
    $('#hudTitle').textContent = title; $('#hudSub').textContent = sub || '';
    const ring = $('.ring');
    if (pct == null || pct <= 0) { ring.classList.add('spin'); }
    else { ring.classList.remove('spin'); $('#ringFg').style.strokeDashoffset = 94.25 * (1 - Math.min(1, pct)); }
  },
  hide() { $('#hud').classList.add('hidden'); },
};
let busy = false;
onProgress = (p) => {
  const titles = { fetch: '下载中', import: '导入中', install: '安装工具', build: '生成终端画面', export: '导出中' };
  hud.show(titles[p.stage] || '处理中', (p.text || '') + (p.pct > 0 && p.pct < 1 ? `  ${Math.round(p.pct * 100)}%` : ''), p.pct);
};
$('#hudCancel').addEventListener('click', () => api.post('cancel'));

async function job(title, fn) {
  if (busy) { toast('正在处理上一个任务，请稍等'); return null; }
  busy = true; hud.show(title, '', 0);
  try {
    const r = await fn();
    if (!r.ok) {
      if (r.error === 'NEED_TOOLS') { openSheet(); return null; }
      toast(r.error, true); return null;
    }
    return r.data;
  } finally { busy = false; hud.hide(); }
}

// ------------------------------------------------------------ 工具安装
async function toolsOk(needYt) {
  const r = await api.state();
  return r.ok && r.data.tools.ffmpeg && (!needYt || r.data.tools.ytdlp);
}
async function openSheet() {
  const r = await api.state();
  const st = r.ok ? r.data.tools : {};
  paintTool('#toolFF', !!st.ffmpeg); paintTool('#toolYT', !!st.ytdlp);
  $('#sheetErr').textContent = '';
  $('#sheetWrap').classList.remove('hidden');
}
function paintTool(sel, ok, text) {
  const el = $(sel);
  el.classList.toggle('ok', ok);
  el.querySelector('.pill').textContent = text || (ok ? '已就绪' : '未安装');
}
function toolsProgress(p) {
  const ff = /ffmpeg/.test(p.text || ''), sel = ff ? '#toolFF' : '#toolYT';
  const el = $(sel);
  el.classList.add('busy');
  el.querySelector('.bar i').style.width = Math.round((p.pct || 0) * 100) + '%';
  paintTool(sel, false, Math.round((p.pct || 0) * 100) + '%');
}
$('#sheetLater').addEventListener('click', () => $('#sheetWrap').classList.add('hidden'));
$('#sheetInstall').addEventListener('click', async () => {
  const b = $('#sheetInstall'); b.disabled = true; b.textContent = '安装中…'; $('#sheetErr').textContent = '';
  const r = await api.runJob('install', {}, toolsProgress);
  b.disabled = false; b.textContent = '用 Homebrew 安装';
  $$('.tool').forEach((t) => t.classList.remove('busy'));
  if (!r.ok) { $('#sheetErr').textContent = r.error; return; }
  paintTool('#toolFF', !!r.data.ffmpeg); paintTool('#toolYT', !!r.data.ytdlp);
  setTimeout(() => $('#sheetWrap').classList.add('hidden'), 700);
  toast('工具已就绪，可以开始了');
  if (pendingInput) { const p = pendingInput; pendingInput = null; start(p); }
});

// ------------------------------------------------------------ 输入：链接 / 文件
let pendingInput = null;
function parseInput(text) {
  const m = /https?:\/\/[^\s"'<>，。）)】]+/.exec(text || '');
  if (m) return { kind: 'url', value: m[0] };
  const p = (text || '').trim().replace(/^['"]|['"]$/g, '').replace(/\\(.)/g, '$1');
  if (p.startsWith('/')) return { kind: 'file', value: p };
  return null;
}
async function start(input) {
  if (!input) { toast('没认出链接，请粘贴完整的视频地址', true); return; }
  if (!(await toolsOk(input.kind === 'url'))) { pendingInput = input; openSheet(); return; }
  const data = await job(input.kind === 'url' ? '下载中' : '导入中',
    () => input.kind === 'url' ? api.runJob('fetch', { url: input.value }) : api.runJob('import', { path: input.value }));
  if (data) { $('#url').value = ''; await refreshLibrary(); load(data, true); go(2); }
}
$('#omni').addEventListener('submit', (e) => {
  e.preventDefault();
  start(parseInput($('#url').value.trim()));
});
async function pickVideo() {
  if (!(await toolsOk(false))) { openSheet(); return; }
  const data = await job('导入中', () => api.runJob('pick', {}));
  if (data) { await refreshLibrary(); load(data, true); go(2); }
}
$('#pickVideo').addEventListener('click', pickVideo);

$('#wPaste')?.addEventListener('click', async () => {
  try {
    const t = await navigator.clipboard.readText();
    const p = parseInput(t);
    if (p) { $('#url').value = p.value; start(p); return; }
  } catch (_) {}
  $('#url').focus();
});
// 不在输入框时直接 ⌘V：自动识别链接
document.addEventListener('paste', (e) => {
  if (document.activeElement === $('#url')) return;
  const t = e.clipboardData.getData('text');
  const p = parseInput(t);
  if (p) { e.preventDefault(); $('#url').value = p.value; start(p); }
});

// 拖放
let dragDepth = 0;
addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth++; $('#drop').classList.remove('hidden'); });
addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('#drop').classList.add('hidden'); } });
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => {
  e.preventDefault(); dragDepth = 0; $('#drop').classList.add('hidden');
  const f = e.dataTransfer.files[0];
  if (f) { uploadFile(f); return; }
  const t = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text');
  start(parseInput(t));
});

async function uploadFile(f) {
  if (!(await toolsOk(false))) { openSheet(); return; }
  if (busy) { toast('正在处理上一个任务，请稍等'); return; }
  busy = true; hud.show('导入中', f.name, 0);
  try {
    const r = await fetch(BASE + 'api/upload?name=' + encodeURIComponent(f.name), { method: 'POST', body: f }).then((x) => x.json());
    if (!r.ok) { toast(r.error, true); return; }
    await refreshLibrary(); load(r.data, true); go(2);
  } catch (e) { toast('导入失败：' + e.message, true); return; }
  finally { busy = false; hud.hide(); }
}

// ------------------------------------------------------------ 片库
const fmtT = (s) => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
const fmtMB = (n) => (n / 1048576).toFixed(n < 10485760 ? 2 : 1) + ' MB';
function workSub(w) {
  const st = w.settings || {};
  return `${w.cols}×${w.rows} · ${w.style || ''}` + (w.image ? '' : ` · ${st.fps}fps · ${fmtT(w.duration)}`) + (w.size ? ` · ${fmtMB(w.size)}` : '');
}
async function refreshLibrary() {
  const r = await api.state();
  items = r.ok ? r.data.library : [];
  works = r.ok ? (r.data.works || []) : [];
  const list = $('#libList'); list.innerHTML = '';
  $('#libEmpty').classList.toggle('hidden', works.length > 0);
  $('#libCount').textContent = works.length ? works.length + ' 个' : '';
  for (const w of works) {
    const el = document.createElement('div');
    el.className = 'item' + (cw && cw.wid === w.wid ? ' on' : '');
    el.dataset.wid = w.wid;
    const th = document.createElement('div'); th.className = 'th';
    th.style.backgroundImage = `url("${BASE}wthumb/${w.wid}")`;
    th.dataset.dur = w.image ? '照片' : fmtT(w.duration);
    const meta = document.createElement('div'); meta.className = 'meta';
    const t = document.createElement('div'); t.className = 't'; t.textContent = w.title;
    const sb = document.createElement('div'); sb.className = 's';
    sb.textContent = (w.kind === 'url' ? (safeHost(w.source) || '网络') : '本地') + ' · ' + workSub(w);
    const acts = document.createElement('div'); acts.className = 'acts';
    const mk = (label, cls, fn, title) => { const b = document.createElement('button'); b.textContent = label; if (cls) b.className = cls; if (title) b.title = title; b.onclick = (e) => { e.stopPropagation(); fn(); }; return b; };
    acts.append(mk('▶ 播放', 'pri', () => { openWork(w); playTerm(); }), mk('导出', '', () => { openWork(w); exportFile(); }),
                mk('改设置', '', () => { openWork(w); editWork(); }, '用这个视频换个设置再分析'));
    meta.append(t, sb, acts);
    const del = document.createElement('button'); del.className = 'del'; del.textContent = '×'; del.title = '删除这个作品';
    del.onclick = async (e) => {
      e.stopPropagation();
      await api.post('wremove', { wid: w.wid });
      if (cw && cw.wid === w.wid) { cw = null; if (step === 4) go(current ? 2 : 1); }
      refreshLibrary();
    };
    el.append(th, meta, del);
    el.onclick = () => openWork(w);
    list.appendChild(el);
  }
}
const safeHost = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (_) { return ''; } };

// ------------------------------------------------------------ 播放
function load(m, autoplay) {
  current = m; store.set('last', m.id);
  stillOn = false; stillT = -1;
  document.body.classList.toggle('is-image', !!m.image);
  if (m.image) {               // 照片：静帧预览，没有声音和进度
    video.pause(); video.removeAttribute('src'); video.load();
    audio.removeAttribute('src'); audio.load();
    stillOn = true; loadStill(0);
  } else {
  video.src = BASE + 'media/' + m.id + '?v=' + encodeURIComponent(m.file);
  video.loop = ui.loop;
  loadAudio();
  }
  document.title = m.title + ' · 字符影院';
  if (autoplay && !m.image) video.play().catch(() => {});
}
function unload() {
  current = null; video.removeAttribute('src'); video.load(); audio.removeAttribute('src'); audio.load();
  document.title = '字符影院';
}
function loadAudio() {
  const t = video.currentTime || 0;
  if (!current || sound.source === 'none') { audio.removeAttribute('src'); audio.load(); return; }
  if (sound.source === 'custom') {
    if (!sound.file) { audio.removeAttribute('src'); audio.load(); return; }
    audio.src = BASE + 'audio?f=' + encodeURIComponent(sound.file);
  } else {
    audio.src = BASE + 'media/' + current.id + '?a=1&v=' + encodeURIComponent(current.file);
  }
  audio.addEventListener('loadedmetadata', () => { syncAudio(true); if (!video.paused) audio.play().catch(() => {}); }, { once: true });
  void t;
}
function syncAudio(force) {
  if (!audio.src || !current) return;
  const target = video.currentTime - sound.offsetMs / 1000;
  if (target < 0) { if (!audio.paused) audio.pause(); audio.currentTime = 0; return; }
  if (audio.duration && target > audio.duration) { if (!audio.paused) audio.pause(); return; }
  if (force || Math.abs(audio.currentTime - target) > 0.12) audio.currentTime = target;
  if (!video.paused && audio.paused) audio.play().catch(() => {});
}
video.addEventListener('play', () => { ensureAudioGraph(); applyVolume(); if (actx && actx.state === 'suspended') actx.resume(); syncAudio(true); document.body.classList.add('playing'); });
video.addEventListener('pause', () => { audio.pause(); document.body.classList.remove('playing'); });
video.addEventListener('seeked', () => syncAudio(true));
video.addEventListener('ended', () => { audio.pause(); document.body.classList.remove('playing'); });
setInterval(() => { if (!video.paused) syncAudio(false); }, 400);
// 预览播放不了的格式（如 webm/flv）：改用静帧预览，终端播放不受影响
const still = new Image();
let stillOn = false, stillT = -1;
video.addEventListener('error', () => {
  if (!current || !video.error) return;
  stillOn = true; loadStill(Math.min(2, (current.duration || 0) / 3));
  toast('这个格式无法动态预览，已改为静帧预览（拖动进度条换画面）；终端播放不受影响');
});
function loadStill(t) {
  if (!current) return;
  stillT = t;
  still.src = BASE + 'api/frame?id=' + current.id + '&t=' + t.toFixed(2) + '&w=640';
}

function togglePlay() {
  if (!current || stillOn) return;
  if (video.paused) video.play().catch(() => {}); else video.pause();
}
$('#playBtn').addEventListener('click', togglePlay);

// 进度条
const scrub = $('#scrub');
function syncTransport() {
  const d = (stillOn ? 0 : video.duration) || (current && current.duration) || 0, t = stillOn ? Math.max(0, stillT) : (video.currentTime || 0);
  const p = d ? t / d : 0;
  $('#fill').style.width = p * 100 + '%';
  $('#knob').style.left = p * 100 + '%';
  $('#tCur').textContent = fmtT(t); $('#tDur').textContent = fmtT(d);
  if (video.buffered.length && d) $('#buffered').style.width = video.buffered.end(video.buffered.length - 1) / d * 100 + '%';
}
function scrubAt(e) {
  const r = scrub.getBoundingClientRect();
  const p = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
  const d = (stillOn ? 0 : video.duration) || (current && current.duration) || 0;
  $('#tip').style.left = p * 100 + '%'; $('#tip').textContent = fmtT(p * d);
  return p * d;
}
scrub.addEventListener('pointermove', scrubAt);
scrub.addEventListener('pointerdown', (e) => {
  if (!current) return;
  scrub.setPointerCapture(e.pointerId); scrub.classList.add('drag');
  const seek = (t) => { if (stillOn) loadStill(t); else video.currentTime = t; };
  seek(scrubAt(e));
  const mv = (ev) => { if (!stillOn) seek(scrubAt(ev)); };
  const up = (ev) => { if (stillOn && ev) seek(scrubAt(ev)); scrub.classList.remove('drag'); scrub.removeEventListener('pointermove', mv); scrub.removeEventListener('pointerup', up); };
  scrub.addEventListener('pointermove', mv); scrub.addEventListener('pointerup', up);
});

// 复制 / 截图 / 沉浸
$('#copyBtn').addEventListener('click', async () => {
  const txt = R.frameText(look);
  try { await navigator.clipboard.writeText(txt); toast(`已复制当前帧（${txt.split('\n').length} 行文字）`); }
  catch (_) { toast('复制失败', true); }
});
$('#shotBtn').addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = canvas.toDataURL('image/png');
  a.download = ((current && current.title) || '字符影院') + ' ' + fmtT(video.currentTime).replace(/:/g, '-') + '.png';
  a.click();
});
let wakeTimer = 0;
function wake() {
  document.body.classList.add('wake');
  clearTimeout(wakeTimer); wakeTimer = setTimeout(() => document.body.classList.remove('wake'), 1800);
}
function toggleImm() { document.body.classList.toggle('imm'); wake(); }
$('#immBtn').addEventListener('click', toggleImm);

// 终端
function termArgs() { return [current.id, Object.assign({}, look), Object.assign({}, sound)]; }

// ------------------------------------------------------------ 四步流程：1 输入链接 → 2 设置 → 3 分析并储存 → 4 播放 / 导出
function go(n) {
  if (n === 2 && !current) n = 1;
  if (n === 4 && !cw) n = current ? 2 : 1;
  step = n;
  document.body.classList.remove('step-1', 'step-2', 'step-4');
  document.body.classList.add('step-' + n);
  $$('#steps button').forEach((b) => {
    const k = +b.dataset.step;
    b.classList.toggle('on', k === n || (n === 4 && k === 3 && false));
    b.classList.toggle('done', k < n);
    b.disabled = (k === 2 && !current) || (k === 3 && !current) || (k === 4 && !cw);
  });
  // 设置面板只在第 2 步出现
  document.body.classList.toggle('show-insp', n === 2 && ui.insp);
  $('#tInsp').classList.toggle('on', n === 2 && ui.insp);
  $('#backBtn span').textContent = n === 4 ? '修改设置' : '换视频';
  if (n === 4 && cw) {
    $('#rTitle').textContent = '已存进「我的作品」：' + cw.title;
    $('#rSub').textContent = workSub(cw) + ' · 随时可以在「我的作品」里再次播放 / 导出';
  }
  if (n === 1) { $('#url').focus(); }
  $$('.item').forEach((el) => el.classList.toggle('on', !!cw && el.dataset.wid === cw.wid));
}
$$('#steps button').forEach((b) => b.addEventListener('click', () => {
  const k = +b.dataset.step;
  if (k === 1) { cw = null; go(1); }
  else if (k === 2 || k === 3) go(2);
  else go(4);
}));
$('#backBtn').addEventListener('click', () => { if (step === 4) editWork(); else { cw = null; go(1); } });
$('#wWorks').addEventListener('click', () => { ui.lib = true; paintPanels(); });

// 把设置控件同步成某个作品的设置
function applySettings(st, au) {
  Object.assign(look, LOOK0, st || {});
  look.invert = !!look.invert;
  setCols(look.cols); markChips(); placeMode(look.mode); placeFps(String(look.fps)); placeColor(look.color);
  $('#themes').classList.toggle('open', look.color === 'theme'); markTheme(); applyAccent();
  setBright(look.brightness); setContrast(look.contrast); setGamma(look.gamma); paintInv();
  if (au) {
    Object.assign(sound, { source: au.source || 'original', file: au.file || '', offsetMs: au.offsetMs || 0 });
    if (au.volume != null) sound.volume = au.volume;
    placeSrc(sound.source); paintCustom(); setVol(sound.volume); setOff(sound.offsetMs);
    if (sound.file) api.post('allow', { path: sound.file });
  }
  saveLook(); saveSound();
}
function openWork(w) {
  cw = w;
  const m = items.find((x) => x.id === w.item);
  if (m) { if (!current || current.id !== m.id) load(m, false); }
  else { current = null; video.removeAttribute('src'); video.load(); stillOn = true; still.src = BASE + 'wthumb/' + w.wid; }
  applySettings(w.settings, w.audio);
  if (m) loadAudio();
  go(4);
}
async function editWork() {
  if (!cw) { go(2); return; }
  if (!current || current.id !== cw.item) {
    // 原视频已被删掉：按链接重新获取
    if (cw.kind !== 'url') { toast('原视频文件不在了，请重新选择这个文件', true); return; }
    const w = cw;
    const data = await job('重新下载原视频', () => api.runJob('fetch', { url: w.source }));
    if (!data) return;
    await refreshLibrary(); load(data, true);
  }
  go(2);
}
async function analyze() {
  if (!current) return;
  video.pause();
  const [id, settings, au] = termArgs();
  const w = await job('分析中', () => api.runJob('analyze', { id, settings, audio: au }));
  if (!w) return;
  await refreshLibrary();
  cw = works.find((x) => x.wid === w.wid) || w;
  if (cw.item !== current.id) { const m = items.find((x) => x.id === cw.item); if (m) load(m, false); }
  go(4);
  toast('分析完成，已存进「我的作品」');
}
$('#genCta').addEventListener('click', analyze);
async function playTerm() {
  if (!cw) { if (step === 2) return analyze(); return; }
  video.pause();
  const r = await job('打开终端', () => api.runJob('wplay', { wid: cw.wid, volume: sound.volume }));
  if (r) toast(`已在终端播放（${r.cols}×${r.rows}）。终端里按空格暂停，q 退出`);
}
async function exportFile() {
  if (!cw) return;
  const r = await job('导出中', () => api.runJob('wexport', { wid: cw.wid }));
  if (!r) return;
  const mb = fmtMB;
  let msg = `已导出「${r.file.split('/').pop()}」：${mb(r.size)}`;
  if (r.orig) msg += `，原视频 ${mb(r.orig)}（${Math.round(r.size / r.orig * 100)}%）`;
  if (r.note) msg += `。为了比原视频小，已自动${r.note}`;
  if (r.orig && !r.smaller) msg += '。仍比原视频大，可以再降低分辨率或改用「黑白/主题」色彩';
  msg += '。发给别人双击就能用浏览器看';
  toast(msg, false, { label: '在访达中显示', run: () => api.post('reveal', { path: r.file }) });
}
$('#exportCta').addEventListener('click', exportFile);
$('#clearCache').addEventListener('click', async () => { await api.post('clear'); toast('终端缓存已清理'); });

// ------------------------------------------------------------ 快捷键
addEventListener('keydown', (e) => {
  if (e.target.closest && e.target.closest('input:not([type=range])')) { if (e.key === 'Escape') e.target.blur(); return; }
  if (e.metaKey || e.ctrlKey) return;
  const k = e.key.toLowerCase();
  if (k === ' ') { e.preventDefault(); togglePlay(); }
  else if (k === 'arrowleft') { video.currentTime = Math.max(0, video.currentTime - 5); }
  else if (k === 'arrowright') { video.currentTime = Math.min(video.duration || 0, video.currentTime + 5); }
  else if (k === 'f') toggleImm();
  else if (k === 'enter') { e.preventDefault(); if (step === 2) analyze(); }
  else if (k === 't') { if (step === 4) playTerm(); }
  else if (k === 'e') { if (step === 4) exportFile(); }
  else if (k === 'escape' && document.body.classList.contains('imm')) toggleImm();
  else if (k === 'l') { ui.lib = !ui.lib; paintPanels(); }
  else if (k === 'i') { $('#tInsp').click(); }
  else if (k === '[') { look.cols = Math.max(60, look.cols - 20); setCols(look.cols); markChips(); saveLook(); }
  else if (k === ']') { look.cols = Math.min(400, look.cols + 20); setCols(look.cols); markChips(); saveLook(); }
});

// ------------------------------------------------------------ 启动
await refreshLibrary();
go(1);
layoutStage(null);
requestAnimationFrame(frame);
if (!(await toolsOk(false))) setTimeout(openSheet, 600);

// ------------------------------------------------------------ 后台接口（本地 perl 服务）
var onProgress;
function makeHttpApi() {
  const post = (name, body) => fetch(BASE + 'api/' + name, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })
    .then((r) => r.json()).catch((e) => ({ ok: false, error: '后台没有响应：' + e.message }));
  const state = () => fetch(BASE + 'api/state').then((r) => r.json()).catch((e) => ({ ok: false, error: e.message }));
  // 启动后台任务，轮询直到完成
  async function runJob(name, body, onP) {
    const r = await post(name, body);
    if (!r.ok) return r;
    for (;;) {
      await new Promise((ok) => setTimeout(ok, 350));
      const s = await state();
      if (!s.ok) continue;
      const j = s.data.job;
      if (!j) { if (!s.data.busy) return { ok: false, error: '任务意外结束' }; continue; }
      if (j.state === 'running') { (onP || onProgress || (() => {}))(j); continue; }
      await post('ack');
      if (j.state === 'done') return { ok: true, data: j.result };
      return { ok: false, error: j.error || '失败' };
    }
  }
  return { post, state, runJob };
}
})();
