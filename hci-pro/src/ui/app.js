const { lineChart, barChart, trendChart, hypnogram, stackedBars, hhmm, STAGES } = window.Charts;
const $ = (id) => document.getElementById(id);
const safe = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[character]));
const showUiError = (message) => {
  const target = document.getElementById("device-summary");
  if (target) target.textContent = `界面错误：${message}`;
};
// 轻提示：右下角浮一条，2.6 秒后自己消失
function notice(message) {
  let box = document.getElementById("notice-toast");
  if (!box) {
    box = document.createElement("div");
    box.id = "notice-toast";
    document.body.appendChild(box);
  }
  box.textContent = String(message ?? "");
  box.classList.add("on");
  clearTimeout(notice.timer);
  notice.timer = setTimeout(() => box.classList.remove("on"), 2600);
}
window.addEventListener("error", (event) => showUiError(event.message));
window.addEventListener("unhandledrejection", (event) => showUiError(String(event.reason?.message || event.reason)));

// 破坏性操作统一走二次确认：第一次点击把按钮变成确认态，3 秒内再点一次才真正执行。
// 不依赖原生 confirm()，pywebview 的 WKWebView 与浏览器行为一致；超时自动还原。
const confirmTimers = new Map();
function confirmAction(key, btn, prompt, run) {
  if (confirmTimers.has(key)) {
    const { timer, original } = confirmTimers.get(key);
    clearTimeout(timer);
    confirmTimers.delete(key);
    btn.classList.remove("confirming");
    btn.textContent = original;
    run();
    return;
  }
  const original = btn.textContent;
  btn.textContent = prompt;
  btn.classList.add("confirming");
  const timer = setTimeout(() => {
    confirmTimers.delete(key);
    if (btn.isConnected) { btn.textContent = original; btn.classList.remove("confirming"); }
  }, 3000);
  confirmTimers.set(key, { timer, original });
}

// ---- API bridge (pywebview), with a mock for previewing the UI in a browser ----
let api = null;
function ready() {
  return new Promise((resolve) => {
    if (window.pywebview?.api) return resolve(window.pywebview.api);
    window.addEventListener("pywebviewready", () => resolve(window.pywebview.api));
    setTimeout(async () => {
      if (window.pywebview?.api) return;
      try {
        const mock = await (await fetch("mock.json")).json();
        resolve(mockApi(mock));
      } catch { /* no bridge and no mock: stay idle */ }
    }, 1200);
  });
}
function mockApi(m) {
  const punchMock = m.punch || punchDemo();
  return {
    state: async () => m.state,
    set_config: async (c) => Object.assign(m.state.config, c),
    sync: async () => true,
    measure: async () => true,
    set_lamp: async () => "off",
    set_coin: async (on) => (m.state.coin = { ...(m.state.coin || {}), enabled: on, armed: on, light: on ? "steady" : null, state: on ? "listening" : "off" }),
    set_coin_config: async (c) => (m.state.coin = { ...(m.state.coin || {}), thresholds: { ...(m.state.coin?.thresholds || {}), ...c } }),
    arm_coin: async () => (m.state.coin = { ...(m.state.coin || {}), armed: true, light: "steady", state: "listening" }),
    set_spo2_auto: async (m) => (m.state.spo2_auto_min = m),
    vitals: async (d) => (m.vitals || {})[d] || [],
    set_autostart: async (on) => (m.state.autostart = on),
    apps: async () => m.apps || [],
    open_accessibility: async () => true,
    pause_hotkey: async () => true,
    resume_gestures: async () => true,
    lab_samples: async () => ({ connected: false, streaming: false, samples: [], rssi: m.rssi || [] }),
    trial: async (l) => ({ label: l, real: 0, false: 0 }),
    record_posture: async () => ({ ok: false, error: "预览模式没有戒指" }),
    clear_posture: async () => true,
    set_input_device: async (device) => {
      m.state.watch = { ...(m.state.watch || {}), active_device: device, connected: false };
      return device;
    },
    record_watch_gesture: async () => ({ ok: false, error: "预览模式没有手表" }),
    clear_watch_gesture: async () => true,
    watch_sample_wave: async () => ({ ok: false, error: "预览模式没有手表" }),
    trim_watch_sample: async () => ({ ok: false, error: "预览模式不能修改样本" }),
    add_watch_gesture: async () => ({ ok: false, error: "预览模式不能新增" }),
    update_watch_gesture: async () => ({ ok: true }),
    delete_watch_gesture: async () => ({ ok: true }),
    reset_watch_gestures: async () => ({ ok: true }),
    set_watch_enabled: async (enabled) => enabled,
    set_watch_boot_action: async (action) => ({ ok: true, action }),
    set_watch_mode: async (mode) => mode,
    set_watch_threshold: async (value) => {
      m.state.watch = { ...(m.state.watch || {}), threshold: value };
      return value;
    },
    reconnect_watch: async () => m.state.watch || {},
    watch_frames: async () => ({ frames: [], cursor: 0, connected: false }),
    punch_state: async () => punchMock,
    punch_arm: async (on) => {
      punchMock.live.armed = !!on;
      return { armed: !!on };
    },
    punch_clear: async () => {
      punchMock.board = { records: [], board: [], stats: { count: 0, best: null, average: null, today_best: null, today_count: 0, tier: null }, last: null };
      return punchMock.board;
    },
    days: async () => m.days,
    day: async (d) => m.day[d] || { summary: { measurements: [], steps_hourly: Array(24).fill(0), steps_total: 0, hr: null }, sleep: null },
  };
}

// ---- formatting ----
const fmtMin = (m) => (m >= 60 ? `${Math.floor(m / 60)} 小时 ${m % 60} 分` : `${m} 分钟`);
const ago = (t) => {
  if (!t) return "从未";
  const s = Date.now() / 1000 - t;
  if (s < 60) return "刚刚";
  if (s < 3600) return `${Math.floor(s / 60)} 分钟前`;
  if (s < 86400) return `${Math.floor(s / 3600)} 小时前`;
  return new Date(t * 1000).toLocaleString("zh-CN");
};
const card = (label, value, sub = "") =>
  `<div class="card"><div class="card-label">${label}</div><div class="card-value">${value}</div><div class="card-sub">${sub}</div></div>`;
const dayBounds = (date) => {
  const t0 = new Date(`${date}T00:00:00`).getTime() / 1000;
  return [t0, t0 + 86400];
};
const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const hrPoints = (meas) => meas.map((m) => ({ t: (m.t + m.end) / 2, v: Math.round(m.avg), lo: m.min, hi: m.max }));

// ---- navigation ----
let currentPage = "overview";
let workspaceDevice = null;
let punchLastT = 0;
let punchSignature = "";
let punchSeen = false;
let punchPhase = "idle";   // idle | count | live | done
let punchRoundStart = 0;
const WATCH_MODES = { music: "音乐模式", video: "刷视频模式", ppt: "PPT 模式", shortcut: "快捷键模式" };
const RING_PAGES = new Set(["overview", "actions", "posture", "guards", "hr", "sleep", "steps", "spo2", "temp", "coin", "settings", "lab"]);
const WATCH_PAGES = new Set(["watch-studio", "watch-record", "watch-actions", "punch"]);
function activatePage(name) {
  const wasPunch = currentPage === "punch";
  currentPage = name;
  document.querySelectorAll(".nav").forEach((n) => n.classList.toggle("active", n.dataset.page === name));
  document.querySelectorAll(".page").forEach((p) => p.classList.toggle("active", p.id === `page-${name}`));
  document.querySelector("main").scrollTop = 0;  // 切页回到顶部，不再停在上一页的滚动位置
  if (wasPunch && name !== "punch" && api) {
    // 离开小游戏就退出挑战，手势识别立刻恢复正常。
    api.punch_arm(false).then(() => { punchLastT = 0; punchSeen = false; }).catch(() => {});
  }
  if (name === "punch") punchSignature = "";
  renderPage();
}
document.querySelectorAll(".nav").forEach((b) => b.addEventListener("click", () => activatePage(b.dataset.page)));
function syncWorkspace(device, force = false) {
  const changed = workspaceDevice !== device;
  workspaceDevice = device;
  $("ring-nav").hidden = device !== "ring";
  $("watch-nav").hidden = device !== "watch";
  $("ring-mode-switch").hidden = device !== "ring";
  $("watch-mode-switch").hidden = device !== "watch";
  $("brand-mark").src = device === "watch" ? "img/watch.svg" : "img/ring.png";
  document.querySelectorAll("#device-seg button").forEach((b) => b.classList.toggle("on", b.dataset.k === device));
  const allowed = device === "ring" ? RING_PAGES : WATCH_PAGES;
  if (force || changed || !allowed.has(currentPage)) {
    activatePage(device === "ring" ? "overview" : "watch-actions");
  }
}

// ---- live state ----
let state = null;
let configLoaded = false;
let lastGestureT = null;
let measuringSeen = false;

function renderEvents(listId, events, filter) {
  const items = filter ? events.filter(filter) : events;
  $(listId).innerHTML = items.length
    ? items.slice(0, 40).map((e) => `<li><time>${hhmm(e.t)}</time><span>${e.text}</span></li>`).join("")
    : `<li class="empty">暂无</li>`;
}

function renderStatus() {
  renderLidPower(state.lid_power);
  const s = state.status;
  const w = state.watch || {};
  const inputDevice = w.active_device || s.input_device || "ring";
  const inputConnected = inputDevice === "watch" ? !!w.connected : !!s.connected;
  const inputGesturesEnabled = inputDevice === "watch" ? !!w.enabled : !!state.config.enabled;
  const charge = !s.charging ? "" : s.battery >= 100 ? " · 已充满" : " · 充电中";
  $("conn-label").textContent = inputDevice === "watch"
    ? (w.connected ? "手表已连接" : w.connecting ? "正在连接手表…" : "手表未连接")
    : s.connected ? `戒指已连接${s.battery != null ? ` · ${s.battery}%` : ""}${charge}` : "戒指未连接（手机蓝牙关了吗？）";
  $("conn-label").classList.toggle("on", inputConnected);
  $("ov-device").textContent = inputDevice === "watch" ? "MPU-6050 · SIX-AXIS WATCH" : "BLACKSHARK RING 2";
  $("ov-conn").textContent = inputConnected
    ? (inputDevice === "watch" ? "手表已连接" : "戒指已连接") + (inputGesturesEnabled ? "" : " · 手势已关闭")
    : inputDevice === "watch" && w.connecting ? "手表连接中" : "未连接";
  $("ov-battery").textContent = inputDevice === "watch"
    ? (w.connected ? `陀螺仪识别 · ${Number(w.sample_hz || 0).toFixed(1)} Hz` : w.error || "给 ESP32-C3 通电后会持续扫描")
    : !s.connected
      ? (state.config.enabled ? "手机蓝牙开着的话，戒指会被手机连走" : "手势关闭时不读取戒指任何数据")
      : s.charging ? (s.battery >= 100 ? "已充满，可以戴回去了"
        : s.charge_full_in_min ? `正在充电，约 ${s.charge_full_in_min} 分钟充满` : "正在充电")
      : s.hid ? "" : "手势通道未就绪";
  $("ov-hero").classList.toggle("live", inputConnected);
  $("ov-batt-num").textContent = s.battery ?? "—";
  $("ov-batt-bar").style.width = `${s.battery ?? 0}%`;
  $("ov-batt-bar").classList.toggle("low", s.battery != null && s.battery <= 20);
  renderAway();
  renderLamp();
  renderCoin();
  renderWatchWorkspace();
  $("ov-mode").textContent = state.config.enabled ? state.modes[state.config.mode] : "已关闭";
  const fresh = s.live_hr_at && Date.now() / 1000 - s.live_hr_at < 30;
  const lastHr = s.last_hr_measure;
  $("ov-hr").textContent = s.measuring === "hr" ? (fresh ? s.live_hr : "…") : lastHr ? lastHr.bpm : fresh ? s.live_hr : "—";
  $("ov-hr-sub").textContent =
    s.measuring === "hr" ? "测量中…（保持手指不动）" : lastHr ? `${ago(lastHr.t)}测量` : s.live_hr_at ? `戒指自动测量 · ${ago(s.live_hr_at)}` : "还没有测过";
  $("ov-steps").textContent = s.today_steps != null ? s.today_steps.toLocaleString() : "—";
  $("ov-sync").textContent = s.syncing ? "同步中…" : `上次同步 ${ago(s.last_sync)}`;
  $("btn-sync").disabled = s.syncing || !s.connected;
  const curState = state.config.enabled ? state.config.mode : "off";
  if (curState !== renderedMode) renderModeDependent();
  if (configLoaded) renderPostureLive();
  if (!hotkeyRecording) {
    $("hk-rec").textContent = state.config.hotkey.length ? hkLabel(state.config.hotkey) : "未设置";
  }
  $("ax-banner").hidden = s.accessibility;
  const left = s.storm_until ? Math.ceil(s.storm_until - Date.now() / 1000) : 0;
  $("storm-banner").hidden = left <= 0;
  if (left > 0) $("storm-text").textContent = `短时间内信号太多，手势暂停中，还剩 ${left} 秒`;
  $("s-autostart").checked = state.autostart;
  const v = s.last_vitals;
  $("ov-spo2").textContent = v ? v.spo2 : "—";
  $("ov-spo2-sub").textContent = s.measuring === "spo2" ? "测量中…（约 30 秒）" : v ? `${ago(v.t)} · 心率 ${v.hr}` : "还没有测过";
  document.querySelectorAll(".measure-btn").forEach((b) => {
    b.disabled = !!s.measuring || !s.connected;
    const label = b.dataset.kind === "hr" ? "测心率" : "测血氧";
    b.textContent = s.measuring === b.dataset.kind ? "测量中…" : label;
  });
  if (document.activeElement !== $("spo2-auto")) $("spo2-auto").value = String(state.spo2_auto_min);
  if (s.measuring) measuringSeen = true;
  else if (measuringSeen) {
    measuringSeen = false;
    if (["spo2", "overview", "hr"].includes(currentPage)) loadDays().then(renderPage);
  }
  renderEvents("ov-events", state.events);
  renderEvents("g-events", state.events, (e) => e.text.includes("手势"));

  const g = s.last_gesture;
  if (g && g.t !== lastGestureT) {
    if (lastGestureT !== null) pulse(g.count);
    lastGestureT = g.t;
  }
}

function pulse(count) {
  const p = $("pulse");
  p.textContent = `收到手势 ×${count}`;
  p.classList.add("hit");
  clearTimeout(pulse.timer);
  pulse.timer = setTimeout(() => {
    p.classList.remove("hit");
    p.textContent = "等待手势";
  }, 1500);
}

const WATCH_MIN_SAMPLES = 3;
let watchRecording = null;
let watchRecordingStep = "";
let watchThresholdLoaded = false;
let watchGestureSignature = "";
let watchActionMappingSignature = "";

const WATCH_SHORTCUT_PRESETS = {
  "keys:Fn": "Fn", "keys:Escape": "Esc", "keys:Enter": "回车",
  "keys:cmd+Enter": "⌘ 回车", "keys:shift+Enter": "⇧ 回车",
  "keys:cmd+KeyC": "复制", "keys:cmd+KeyV": "粘贴",
  "keys:cmd+KeyW": "关闭窗口", "keys:cmd+KeyQ": "退出 App",
  "keys:cmd+KeyX": "剪切", "keys:cmd+KeyA": "全选",
  "keys:cmd+KeyZ": "撤销", "keys:cmd+shift+KeyZ": "重做",
  "keys:cmd+KeyF": "查找", "keys:cmd+KeyS": "保存",
  "keys:cmd+Backspace": "删除到行首", "keys:cmd+KeyM": "最小化窗口",
  "keys:ctrl+cmd+KeyF": "切换全屏", "keys:cmd+KeyT": "新建标签页",
  "keys:ctrl+shift+Tab": "上一个标签页", "keys:ctrl+Tab": "下一个标签页",
  "keys:cmd+Backquote": "切换窗口", "keys:cmd+KeyH": "隐藏当前 App",
  "keys:cmd+KeyN": "新建窗口",
  "keys:ArrowUp": "↑ 上方向键", "keys:ArrowDown": "↓ 下方向键",
  "keys:ArrowLeft": "← 左方向键", "keys:ArrowRight": "→ 右方向键",
  scroll_up: "向上滚动", scroll_down: "向下滚动",
  "keys:PageUp": "向上翻页", "keys:PageDown": "向下翻页",
  "keys:cmd+ArrowUp": "滚到顶部", "keys:cmd+ArrowDown": "滚到底部",
  "keys:Backspace": "退格",
};

function watchActionChoices(mode) {
  return ["none", ...(state.mode_actions[mode] || []).filter((key) => key !== "none" && key !== "knob")];
}

async function recordWatchSamples(gesture) {
  watchRecording = gesture.id;
  const target = Math.max(WATCH_MIN_SAMPLES, gesture.examples + 1);
  let count = gesture.examples;
  watchGestureSignature = "";
  try {
    while (true) {
      watchRecordingStep = target <= WATCH_MIN_SAMPLES
        ? `第 ${count + 1}/${WATCH_MIN_SAMPLES} 个样本`
        : "追加样本";
      renderWatchWorkspace();
      const result = await api.record_watch_gesture(gesture.id);
      if (!result.ok) {
        notice(result.error || "没有录入成功");
        break;
      }
      if (result.duplicate) {
        notice("这次动作与已有样本几乎一样，请再做一次");
        continue;
      }
      count = result.examples;
      if (count < WATCH_MIN_SAMPLES) continue;
      if (result.wave?.length) openWatchWaveEditor({
        id: gesture.id,
        name: gesture.name,
        index: result.example_index ?? count - 1,
        total: count,
        wave: result.wave,
        stats: result.stats,
      });
      break;
    }
  } finally {
    watchRecording = null;
    watchRecordingStep = "";
    watchGestureSignature = "";
    await poll();
  }
}

function renderWatchGestures(w, inputDevice) {
  const box = $("watch-gestures");
  if (!box || document.activeElement?.matches?.("#watch-gestures input, #watch-gestures select")) return;
  const signature = JSON.stringify(w.gestures.map((gesture) => ({
    id: gesture.id, name: gesture.name, examples: gesture.examples, raw_frames: gesture.raw_frames,
  }))) + `:${inputDevice}:${w.connected}:${watchRecording || w.recording || ""}:${w.record_ready}`;
  if (signature === watchGestureSignature) return;
  watchGestureSignature = signature;
  box.innerHTML = w.gestures.length ? "" : '<div class="empty-state"><p>还没有手表手势。添加一个名称，或恢复常用方向。</p></div>';
  const disabled = !w.connected || inputDevice !== "watch";
  for (const gesture of w.gestures) {
    const active = watchRecording === gesture.id || w.recording === gesture.id;
    const card = document.createElement("div");
    card.className = `watch-gesture${active ? " recording" : ""}`;
    card.dataset.gesture = gesture.id;
    const head = document.createElement("div");
    head.className = "watch-gesture-head";
    const name = document.createElement("input");
    name.value = gesture.name;
    name.maxLength = 20;
    name.title = "点进去可以改名";
    name.addEventListener("change", async () => {
      const result = await api.update_watch_gesture(gesture.id, { name: name.value.trim() });
      if (!result.ok) notice(result.error || "改名失败");
      watchGestureSignature = "";
      await poll();
    });
    head.appendChild(name);
    card.appendChild(head);
    if (gesture.guide) {
      const guide = document.createElement("p");
      guide.className = "muted";
      guide.textContent = gesture.guide;
      card.appendChild(guide);
    }
    const count = document.createElement("div");
    count.className = "count";
    const missing = WATCH_MIN_SAMPLES - gesture.examples;
    count.textContent = missing > 0
      ? `已录入 ${gesture.examples}/${WATCH_MIN_SAMPLES} 个样本 · 还差 ${missing} 个`
      : `已录入 ${gesture.examples} 个样本 · ${gesture.raw_frames || 0} 帧六轴数据`;
    card.appendChild(count);
    const actions = document.createElement("div");
    actions.className = "actions";
    const record = document.createElement("button");
    record.className = "btn primary";
    record.textContent = active ? "正在录入…" : missing > 0 ? `录入 ${missing} 个样本` : "追加样本";
    record.classList.toggle("ready", active && !!w.record_ready);
    record.disabled = disabled || !!watchRecording || !!w.recording;
    record.addEventListener("click", () => recordWatchSamples(gesture));
    actions.appendChild(record);
    if (gesture.examples) {
      const wave = document.createElement("button");
      wave.className = "btn";
      wave.textContent = "波形";
      wave.title = "查看最近一次样本的波形，可截取保留长度";
      wave.addEventListener("click", async () => {
        const result = await api.watch_sample_wave(gesture.id);
        if (!result.ok) notice(result.error || "读取样本失败");
        else openWatchWaveEditor(result);
      });
      actions.appendChild(wave);
      const clear = document.createElement("button");
      clear.className = "btn";
      clear.textContent = "清除样本";
      clear.disabled = !!watchRecording || !!w.recording;
      clear.addEventListener("click", () => confirmAction(`watch-clear:${gesture.id}`, clear, "确认清除样本？", async () => {
        const result = await api.clear_watch_gesture(gesture.id);
        if (!result.ok) notice(result.error || "清除失败");
        watchGestureSignature = "";
        await poll();
      }));
      actions.appendChild(clear);
    }
    if (!gesture.guide) {
      const remove = document.createElement("button");
      remove.className = "btn danger";
      remove.textContent = "删除手势";
      remove.disabled = !!watchRecording || !!w.recording;
      remove.addEventListener("click", () => confirmAction(`watch-delete:${gesture.id}`, remove, "确认删除手势？", async () => {
        const result = await api.delete_watch_gesture(gesture.id);
        if (!result.ok) notice(result.error || "删除失败");
        watchGestureSignature = "";
        await poll();
      }));
      actions.appendChild(remove);
    }
    card.appendChild(actions);
    box.appendChild(card);
  }
}

// ---- watch sample waveform editor ----
// 用主题变量而不是写死浅色值：深浅色主题下波形配色都能和全局一致
const GYRO_COLORS = { x: "var(--accent)", y: "var(--sensor)", z: "var(--blue)" };
const ACCEL_COLORS = { x: "var(--temp)", y: "var(--deep)", z: "var(--light)" };

function openWatchWaveEditor(data) {
  const wave = data.wave || [];
  if (!wave.length) { notice("这个样本没有波形数据"); return; }
  document.getElementById("watch-wave-overlay")?.remove();
  const overlay = document.createElement("div");
  overlay.id = "watch-wave-overlay";
  overlay.innerHTML = `
    <div class="wave-modal">
      <div class="wave-head">
        <b>波形 · ${safe(data.name)}</b>
        <span class="muted" id="wave-sub"></span>
        <button class="btn" id="wave-close">关闭</button>
      </div>
      <div class="wave-body">
        <div class="wave-legend" id="wave-legend"></div>
        <div id="wave-chart"></div>
        <div class="wave-hint muted">在图上按住拖动选择要保留的区间，松开后点“保存截取”；重新拖动可以重选。</div>
      </div>
      <div class="wave-foot">
        <span class="muted" id="wave-sel">未选择区间（保留完整样本）</span>
        <button class="btn primary" id="wave-save" disabled>保存截取</button>
        <button class="btn" id="wave-reset">重置选择</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);
  const svgNS = "http://www.w3.org/2000/svg";
  const chart = overlay.querySelector("#wave-chart");
  const sub = overlay.querySelector("#wave-sub");
  const selLabel = overlay.querySelector("#wave-sel");
  const saveBtn = overlay.querySelector("#wave-save");
  const W = 720, PAD_L = 46, PAD_R = 14, PLOT_W = W - PAD_L - PAD_R;
  const rows = [
    { key: "gyro", title: "角速度 °/s", colors: GYRO_COLORS, h: 128 },
    { key: "accel", title: "加速度 g", colors: ACCEL_COLORS, h: 104 },
  ];
  let selStart = -1, selEnd = -1, dragging = false;
  let currentWave = wave;

  const legend = overlay.querySelector("#wave-legend");
  legend.innerHTML = rows.map((row) =>
    `<span class="wave-legend-row"><i>${row.title}</i>` +
    Object.entries(row.colors).map(([axis, color]) =>
      `<i><svg width="10" height="10"><rect width="10" height="3" y="3.5" rx="1.5" style="fill:${color}"/></svg>${axis}</i>`
    ).join("") + "</span>"
  ).join("");

  function draw() {
    const n = currentWave.length;
    const totalH = rows.reduce((sum, row) => sum + row.h, 0) + (rows.length - 1) * 22;
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("width", W);
    svg.setAttribute("height", totalH + 8);
    svg.style.touchAction = "none";
    let y = 4;
    const rowRanges = [];
    for (const row of rows) {
      const values = currentWave.flatMap((point) => point[row.key]);
      const min = Math.min(...values), max = Math.max(...values);
      const pad = Math.max((max - min) * 0.12, 0.001);
      const lo = min - pad, hi = max + pad;
      rowRanges.push({ lo, hi, y, h: row.h });
      const scale = (value) => y + row.h - ((value - lo) / (hi - lo)) * row.h;
      const plot = document.createElementNS(svgNS, "g");
      const zeroY = scale(0);
      if (lo < 0 && hi > 0) {
        plot.innerHTML += `<line x1="${PAD_L}" y1="${zeroY}" x2="${W - PAD_R}" y2="${zeroY}" stroke="var(--line)" stroke-dasharray="3 4"/>`;
      }
      for (const axis of [0, 1, 2]) {
        const path = currentWave.map((point, i) =>
          `${i ? "L" : "M"}${(PAD_L + (i / (n - 1)) * PLOT_W).toFixed(1)},${scale(point[row.key][axis]).toFixed(1)}`
        ).join("");
        const el = document.createElementNS(svgNS, "path");
        el.setAttribute("d", path);
        el.setAttribute("fill", "none");
        el.style.stroke = row.colors["xyz"[axis]];
        el.setAttribute("stroke-width", "1.4");
        plot.appendChild(el);
      }
      const frame = document.createElementNS(svgNS, "rect");
      frame.setAttribute("x", PAD_L); frame.setAttribute("y", y);
      frame.setAttribute("width", PLOT_W); frame.setAttribute("height", row.h);
      frame.setAttribute("fill", "none"); frame.setAttribute("stroke", "var(--line)");
      plot.appendChild(frame);
      const t0 = document.createElementNS(svgNS, "text");
      t0.setAttribute("x", 4); t0.setAttribute("y", y + 11);
      t0.setAttribute("class", "wave-tick"); t0.textContent = row.title;
      plot.appendChild(t0);
      const maxT = document.createElementNS(svgNS, "text");
      maxT.setAttribute("x", 4); maxT.setAttribute("y", y + 24);
      maxT.setAttribute("class", "wave-tick"); maxT.textContent = max.toFixed(1);
      plot.appendChild(maxT);
      const minT = document.createElementNS(svgNS, "text");
      minT.setAttribute("x", 4); minT.setAttribute("y", y + row.h - 4);
      minT.setAttribute("class", "wave-tick"); minT.textContent = min.toFixed(1);
      plot.appendChild(minT);
      svg.appendChild(plot);
      y += row.h + 22;
    }
    const shade = document.createElementNS(svgNS, "rect");
    shade.setAttribute("fill", "var(--sensor)"); shade.setAttribute("opacity", "0.14");
    shade.setAttribute("visibility", "hidden");
    shade.setAttribute("y", rowRanges[0].y);
    shade.setAttribute("height", rowRanges[rowRanges.length - 1].y + rowRanges[rowRanges.length - 1].h - rowRanges[0].y);
    shade.setAttribute("id", "wave-shade");
    svg.appendChild(shade);
    chart.innerHTML = "";
    chart.appendChild(svg);

    const xToIndex = (clientX) => {
      const rect = svg.getBoundingClientRect();
      const ratio = (clientX - rect.left - PAD_L * (rect.width / W)) / (PLOT_W * (rect.width / W));
      return Math.max(0, Math.min(n - 1, Math.round(ratio * (n - 1))));
    };
    const updateShade = () => {
      if (selStart < 0) { shade.setAttribute("visibility", "hidden"); return; }
      const a = Math.min(selStart, selEnd), b = Math.max(selStart, selEnd);
      shade.setAttribute("x", PAD_L + (a / (n - 1)) * PLOT_W);
      shade.setAttribute("width", Math.max(2, ((b - a) / (n - 1)) * PLOT_W));
      shade.setAttribute("visibility", "visible");
    };
    svg.addEventListener("pointerdown", (event) => {
      dragging = true;
      selStart = selEnd = xToIndex(event.clientX);
      svg.setPointerCapture(event.pointerId);
      updateShade(); updateSelLabel();
    });
    svg.addEventListener("pointermove", (event) => {
      if (!dragging) return;
      selEnd = xToIndex(event.clientX);
      updateShade(); updateSelLabel();
    });
    svg.addEventListener("pointerup", () => { dragging = false; });
    updateShade();
  }

  function updateSelLabel() {
    if (selStart < 0) {
      selLabel.textContent = "未选择区间（保留完整样本）";
      saveBtn.disabled = true;
      return;
    }
    const a = Math.min(selStart, selEnd), b = Math.max(selStart, selEnd);
    const seconds = (currentWave[b].t - currentWave[a].t).toFixed(2);
    selLabel.textContent = `保留第 ${a + 1}–${b + 1} 帧（${b - a + 1} 帧 · ${seconds} 秒）`;
    saveBtn.disabled = false;
  }

  saveBtn.addEventListener("click", async () => {
    const a = Math.min(selStart, selEnd), b = Math.max(selStart, selEnd);
    const result = await api.trim_watch_sample(data.id, data.index, a, b + 1);
    if (!result.ok) { notice(result.error || "截取失败"); return; }
    watchGestureSignature = "";
    if (result.quality_ok === false) notice("样本已截取，但截取后的动作质量偏低，识别可能变差");
    else notice(`已截取样本，保留 ${result.frames} 帧`);
    if (result.wave?.length) {
      currentWave = result.wave;
      selStart = selEnd = -1;
      draw(); updateSelLabel();
    } else {
      overlay.remove();
    }
    await poll();
  });
  overlay.querySelector("#wave-reset").addEventListener("click", () => {
    selStart = selEnd = -1; draw(); updateSelLabel();
  });
  const close = () => overlay.remove();
  overlay.querySelector("#wave-close").addEventListener("click", close);
  overlay.addEventListener("click", (event) => { if (event.target === overlay) close(); });
  document.addEventListener("keydown", function esc(event) {
    if (event.key === "Escape") { close(); document.removeEventListener("keydown", esc); }
  });
  const stats = data.stats || {};
  sub.textContent = `样本 ${data.index + 1}/${data.total} · ${currentWave.length} 帧` +
    (stats.peak_gyro ? ` · 峰值 ${Math.round(stats.peak_gyro)}°/s` : "");
  draw();
}

function renderWatchModes(w) {
  const box = $("watch-sidebar-modes");
  if (!box) return;
  const current = w.enabled ? w.mode : "off";
  box.innerHTML = [...Object.entries(WATCH_MODES), ["off", "关闭"]]
    .map(([key, label]) => `<button data-watch-mode="${key}" class="${key === current ? "on" : ""}"><i class="mode-dot"></i>${label}</button>`)
    .join("");
  box.querySelectorAll("button").forEach((button) =>
    button.addEventListener("click", async () => {
      if (button.dataset.watchMode === "off") {
        state.watch.enabled = await api.set_watch_enabled(false);
      } else {
        state.watch.mode = await api.set_watch_mode(button.dataset.watchMode);
        state.watch.enabled = await api.set_watch_enabled(true);
      }
      renderWatchWorkspace();
    })
  );
}

function watchActionCell(current, onSet, mode) {
  const cell = document.createElement("div");
  cell.className = "action-cell";
  const choices = watchActionChoices(mode);
  const select = document.createElement("select");
  select.innerHTML = choices.map((key) => {
    const label = key === "app" ? "打开 / 返回指定软件"
      : key === "keys" ? "按快捷键"
        : state.actions[key] || key;
    return `<option value="${key}">${label}</option>`;
  }).join("");
  if (mode === "shortcut") {
    const group = document.createElement("optgroup");
    group.label = "常用快捷键";
    for (const [value, label] of Object.entries(WATCH_SHORTCUT_PRESETS)) {
      group.appendChild(new Option(label, value));
    }
    select.appendChild(group);
  }
  const kind = mode === "shortcut" && Object.hasOwn(WATCH_SHORTCUT_PRESETS, current)
    ? current : kindOf(current);
  select.value = kind;
  if (select.value !== kind) {
    select.insertAdjacentHTML("beforeend", `<option value="${kind}">${state.actions[kind] || kind}</option>`);
    select.value = kind;
  }
  select.addEventListener("change", () => {
    const value = select.value;
    const first = installedApps.find((item) => item.id === "com.google.Chrome") || installedApps[0];
    onSet(value === "app" ? `app:${first ? first.id : "com.apple.Safari"}` : value === "keys" ? "keys:cmd+Tab" : value);
  });
  cell.appendChild(select);
  if (kind === "app") {
    const appSelect = document.createElement("select");
    appSelect.innerHTML = installedApps.map((item) => `<option value="${item.id}">${item.name}</option>`).join("") ||
      `<option value="${current.slice(4)}">${current.slice(4)}</option>`;
    appSelect.value = current.slice(4);
    appSelect.addEventListener("change", () => onSet(`app:${appSelect.value}`));
    cell.appendChild(appSelect);
  } else if (kind === "keys") {
    const button = document.createElement("button");
    button.className = "key-rec";
    button.textContent = prettyCombo(current.slice(5));
    button.addEventListener("click", () => recordKeys(button, (combo) => onSet(`keys:${combo}`)));
    cell.appendChild(button);
  }
  return cell;
}

function renderWatchActionMapping(w) {
  const box = $("watch-action-mapping");
  if (!box) return;
  if (document.activeElement?.closest?.("#watch-action-mapping")) return;
  const signature = JSON.stringify({
    mode: w.mode,
    bootActions: w.boot_actions,
    gestures: w.gestures.map((gesture) => [gesture.id, gesture.name, gesture.examples, gesture.actions]),
  });
  if (signature === watchActionMappingSignature && currentPage !== "watch-actions") return;
  watchActionMappingSignature = signature;
  try {
    box.className = "map-table plain";
    box.innerHTML = `<div class="map-row head"><div class="map-label">手势</div><div class="map-col">${WATCH_MODES[w.mode]}指令</div></div>`;
    for (const [press, label] of [["short", "短按"], ["double", "双击"], ["hold", "长按"]]) {
      const row = document.createElement("div");
      row.className = "map-row";
      row.innerHTML = `<div class="map-label"><b>BOOT · ${label}</b></div>`;
      row.appendChild(watchActionCell(w.boot_actions?.[press] || "none", async (action) => {
        const result = await api.set_watch_boot_action(action, press);
        if (!result.ok) notice(result.error || "BOOT 键绑定保存失败");
        watchActionMappingSignature = "";
        await poll();
      }, "shortcut"));
      box.appendChild(row);
    }
    const recorded = w.gestures.filter((gesture) => gesture.examples > 0 || (w.mode === "shortcut" && gesture.guide));
    if (!recorded.length) {
      box.innerHTML += '<div class="empty-state"><p>还没有录入手势。先到“手势录入”页录入样本，这里就会自动列出来。</p></div>';
      return;
    }
    for (const gesture of recorded) {
      const row = document.createElement("div");
      row.className = "map-row";
      row.innerHTML = `<div class="map-label"><b>${safe(gesture.name)}</b>${gesture.examples ? "" : ' <span class="muted">待录入</span>'}</div>`;
      row.appendChild(watchActionCell(gesture.actions?.[w.mode] || "none", async (action) => {
        const result = await api.update_watch_gesture(gesture.id, { actions: { [w.mode]: action } });
        if (!result.ok) notice(result.error || "指令保存失败");
        watchActionMappingSignature = "";
        await poll();
      }, w.mode));
      box.appendChild(row);
    }
  } catch (error) {
    console.error(error);
    box.insertAdjacentHTML("beforeend", `<div class="map-row"><div class="map-label">动作表渲染失败</div><div class="muted">${safe(error.message)}</div></div>`);
  }
}

function renderWatchWorkspace() {
  const s = state.status;
  const w = state.watch;
  if (!w) return;
  const inputDevice = w.active_device || "ring";
  syncWorkspace(inputDevice);
  $("device-summary").textContent = `${inputDevice === "watch" ? "MPU-6050" : "黑鲨 Ring 2"} · ${inputDevice === "watch" ? (w.enabled ? "手势开启" : "手势关闭") : (state.config.enabled ? "手势开启" : "手势关闭")}`;
  const watchState = $("watch-device-state");
  watchState.textContent = w.connected ? "已连接" : w.connecting ? "连接中" : "未连接";
  watchState.className = `state-pill ${w.connected ? "on" : w.connecting ? "warn" : ""}`;
  $("watch-hz").textContent = w.connected ? `${Number(w.sample_hz || 0).toFixed(1)} Hz` : "—";
  $("watch-gyro").textContent = w.gyro ? `${w.gyro[0].toFixed(1)} / ${w.gyro[1].toFixed(1)} / ${w.gyro[2].toFixed(1)} °/s` : "—";
  $("watch-accel").textContent = w.accel ? `${w.accel[0].toFixed(2)} / ${w.accel[1].toFixed(2)} / ${w.accel[2].toFixed(2)} g` : "—";
  $("watch-error").textContent = w.error || (inputDevice !== "watch" ? "切换到手表后开始扫描" : w.connected ? "数据流正常" : "持续扫描中");
  $("watch-reconnect").disabled = inputDevice !== "watch";
  $("watch-action-mode").textContent = w.enabled
    ? `${WATCH_MODES[w.mode] || w.mode} · ${w.gestures.filter((gesture) => gesture.examples > 0).length} 个已录入手势`
    : `手表手势已关闭 · ${WATCH_MODES[w.mode] || w.mode}配置`;
  renderWatchModes(w);

  const recordingGuide = w.gestures.find((gesture) => gesture.id === watchRecording)?.guide;
  $("watch-rec-status").textContent = watchRecording
    ? `${watchRecordingStep} · ${recordingGuide || w.record_hint || "做一次手势，做完停一下"}`
    : !w.connected
      ? "先连接手表"
      : inputDevice !== "watch"
        ? "切换为手表控制后才能录入"
        : "可以录入";
  $("watch-rec-status").classList.toggle("ready", !!w.record_ready);
  renderWatchGestures(w, inputDevice);
  const ev = w.last_event;
  $("watch-last").textContent = ev ? ev.text : "还没有动作";
  $("watch-scores").textContent = w.scores?.length
    ? w.scores.map((item) => `${item.name || item.id}: ${Number(item.score).toFixed(4)}`).join(" · ")
    : "—";
  $("watch-margin").textContent = w.margin == null ? "—" : Number(w.margin).toFixed(4);
  if (!watchThresholdLoaded && document.activeElement !== $("watch-threshold")) {
    watchThresholdLoaded = true;
    $("watch-threshold").value = w.threshold;
    $("watch-threshold-val").textContent = Number(w.threshold).toFixed(2);
  }
  renderWatchActionMapping(w);
}

async function poll() {
  try {
    state = await api.state();
    // Keep edits that haven't reached the backend yet from flickering back.
    Object.assign(state.config, pendingChanges);
    if (!configLoaded) {
      buildConfigUI();
      configLoaded = true;
    }
    renderStatus();
  } catch (e) {
    console.error(e);
  }
}

// ---- gesture settings ----
let saveTimer = null;
let pendingChanges = {};
function saveConfig(changes) {
  Object.assign(state.config, changes);
  Object.assign(pendingChanges, changes);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    const batch = pendingChanges;
    pendingChanges = {};
    state.config = Object.assign(await api.set_config(batch), pendingChanges);
  }, 250);
}

// Every mode keeps its own settings in config.mode_settings[mode]: mapping, posture_maps,
// use_posture, instant and the timing / guard values. Only a few settings are global.
const MODE_KEYS = ["mapping", "posture_maps", "use_posture", "instant", "merge_s", "gap_s", "cooldown_s",
  "ignore_while_typing", "input_quiet_s", "ignore_while_pointing", "pointer_quiet_s", "ignore_looking_away", "ignore_looking_down", "ignore_airpods_down", "ignore_when_locked",
  "storm_guard", "storm_pause_s", "ignore_hand_down", "only_in_target_app"];
const curMode = () => state.config.mode;
const ms = () => state.config.mode_settings[curMode()];
const getSetting = (key) => (MODE_KEYS.includes(key) ? ms()[key] : state.config[key]);
function saveSetting(key, value) {
  if (!MODE_KEYS.includes(key)) return saveConfig({ [key]: value });
  const all = state.config.mode_settings;
  saveConfig({ mode_settings: { ...all, [curMode()]: { ...all[curMode()], [key]: value } } });
}

function slider(container, s) {
  const wrap = document.createElement("div");
  wrap.className = "slider";
  const val = getSetting(s.key);
  wrap.innerHTML = `<div class="slider-top"><span>${s.label}</span><b>${val} ${s.unit}</b></div>
    <input type="range" min="${s.min}" max="${s.max}" step="${s.step}" value="${val}">
    ${s.hint ? `<div class="muted">${s.hint}</div>` : ""}`;
  const input = wrap.querySelector("input");
  input.addEventListener("input", () => {
    const v = s.step >= 1 ? parseInt(input.value) : parseFloat(input.value);
    wrap.querySelector("b").textContent = `${v} ${s.unit}`;
    saveSetting(s.key, v);
  });
  container.appendChild(wrap);
}

const kindOf = (a) => (a.startsWith("app:") ? "app" : a.startsWith("keys:") ? "keys" : a);
const COUNTS = () => Array.from({ length: state.max_gestures }, (_, i) => i + 1);
const EMPTY_MAP = () => Object.fromEntries(COUNTS().map((n) => [n, "none"]));
const recordedPostures = () => state.config.postures.filter((p) => p.vec);
// The mappings that are live in the current mode: the plain one, or the recorded postures' ones.
function liveMappings() {
  const m = ms();
  return m.use_posture ? recordedPostures().map((p) => m.posture_maps[p.id] || EMPTY_MAP()) : [m.mapping];
}
// Panels for settings nothing can trigger stay hidden.
const usedActions = () => new Set(liveMappings().flatMap((m) => Object.values(m)).map(kindOf));
const maxUsedCount = () =>
  Math.max(0, ...liveMappings().flatMap((m) => Object.entries(m).filter(([, a]) => a !== "none").map(([n]) => +n)));

// Guard rules: a switch, and its number only while the switch is on.
const GUARD_RULES = [
  { key: "shortcut_watch_guard", title: "联动手表，过滤普通抬手",
    desc: "戒指和手表戴在同一只手。收到戒指手势时，用手表刚采到的转腕数据判断。手表离线时，戒指照常工作。",
    modes: ["shortcut"] },
  { key: "only_in_target_app", title: "只在视频 / PPT 软件在前台时响应", desc: "浏览器、哔哩哔哩、抖音、爱奇艺、播放器；Keynote、PowerPoint、WPS、预览。别的软件在前台时，按键只会打乱它", modes: ["video", "ppt"] },
  { key: "ignore_hand_down", title: "放下手或甩手时不响应", desc: "做完手势读一下手：手指朝地超过 60°，或手在用力甩动，就当作误触忽略。正常手势不受影响；代价是动作晚约 1 秒执行，戒指灯闪一下" },
  { key: "ignore_while_typing", title: "打字时不响应", desc: "敲键盘的动作本身会让戒指误触", num:
    { key: "input_quiet_s", label: "停止打字后多久才响应", min: 0, max: 10, step: 0.5, unit: "秒", hint: "0 秒时只要手势一到就响应，打字本身可能误触" } },
  { key: "ignore_while_pointing", title: "鼠标 / 触控板移动时不响应", desc: "手在鼠标或触控板上滑动时戒指也会误触", num:
    { key: "pointer_quiet_s", label: "停止移动后多久才响应", min: 0, max: 10, step: 0.5, unit: "秒", hint: "0 秒时只要手势一到就响应，实测误触多在移动后 0.2 秒内" } },
  { key: "ignore_looking_away", title: "没看屏幕时不响应", desc: "SideEye 看到你转头离开屏幕，或画面里没有你的脸时，手势不执行", status: "away" },
  { key: "ignore_airpods_down", title: "低头时不响应（AirPods）", desc: "戴着 AirPods 时，用它的头部角度判断你在低头，手势不执行。不需要摄像头，也不需要 SideEye", status: "air" },
  { key: "ignore_looking_down", title: "低头写字时不响应（SideEye）", desc: "SideEye 用摄像头判断你在低头时，手势不执行。AirPods 正在判断时以 AirPods 为准", status: "down" },
  { key: "ignore_when_locked", title: "锁屏或熄屏时不响应", desc: "睡觉时戒指也会误触" },
  { key: "only_while_playing", title: "没在放音乐时不切歌", desc: "只管切歌、音量；播放 / 暂停不受影响", modes: ["music"] },
  { key: "storm_guard", title: "连续乱触时暂停", desc: "1 分钟内收到 5 次手势，就暂停一会儿", num:
    { key: "storm_pause_s", label: "暂停多久", min: 5, max: 120, step: 5, unit: "秒" } },
];

function renderGuards() {
  const box = $("guard-rules");
  box.innerHTML = "";
  for (const r of GUARD_RULES.filter((r) => !r.modes || r.modes.includes(curMode()))) {
    const on = getSetting(r.key);
    const row = document.createElement("div");
    row.className = "rule";
    row.innerHTML = `<label class="switch-row"><div><div class="row-title">${r.title}</div>
      ${r.desc ? `<div class="muted">${r.desc}</div>` : ""}${r.status ? `<div class="muted sideeye-status" data-kind="${r.status}"></div>` : ""}</div><input type="checkbox" class="switch"></label>`;
    const input = row.querySelector("input");
    input.checked = on;
    input.addEventListener("change", () => {
      saveSetting(r.key, input.checked);
      renderGuards();
    });
    if (on && r.num) slider(row, r.num);
    box.appendChild(row);
  }
  renderSideEyeStatus();

  // Rhythm settings, only those that matter for what is mapped.
  const t = $("guard-timing");
  t.innerHTML = "";
  if (maxUsedCount() >= 2) {
    slider(t, { key: "gap_s", label: "两次手势之间最长间隔", min: 2, max: 10, step: 0.5, unit: "秒",
      hint: "超过这个时间，下一次手势就算新的一轮" });
  }
  slider(t, { key: "cooldown_s", label: "执行完后的冷却", min: 0, max: 5, step: 0.5, unit: "秒", hint: "冷却期间的手势会被忽略" });
  if (usedActions().has("prev")) {
    slider(t, { key: "prev_presses", label: "“上一首”键按几下退一首", min: 1, max: 3, step: 1, unit: "下",
      hint: "酷狗音乐 = 1；Apple Music / Spotify 播放超过 3 秒后需要 2" });
  }
}

// Mode-dependent pages: everything is shown for the mode currently selected in the sidebar.
function renderModeDependent() {
  const cfg = state.config;
  renderModeSwitches();
  const name = state.modes[cfg.mode];
  document.querySelectorAll(".mode-chip").forEach((el) => (el.textContent = cfg.enabled ? `· ${name}` : `· ${name}（已关闭）`));
  document.querySelectorAll(".off-note").forEach((el) => (el.hidden = cfg.enabled));
  document.querySelectorAll(".mode-name").forEach((el) => (el.textContent = name));
  renderMapping();
  renderGuards();
}

function buildConfigUI() {
  const cfg = state.config;
  renderModeDependent();
  renderPostureList();
  $("knob-gain").value = cfg.knob_gain;
  $("knob-gain-val").textContent = `${cfg.knob_gain} %/°`;
  $("knob-invert").checked = cfg.knob_invert;
  $("s-auto-mode").checked = cfg.auto_mode;
  $("s-away-lock").checked = cfg.away_lock;
  renderKnob();
  $("knob-full").value = cfg.knob_full_deg;
  $("knob-full-val").textContent = `${cfg.knob_full_deg}°`;
  $("knob-max").value = cfg.knob_max;
  $("knob-max-val").textContent = `${cfg.knob_max}%`;
  api.apps().then((apps) => {
    installedApps = apps;
    renderMapping();
  });
}

// ---- modes & mapping editor ----
let renderedMode = null;
let installedApps = [];
const appName = (id) => installedApps.find((a) => a.id === id)?.name || id.split(".").at(-1);

function seg(el, options, value, onPick) {
  el.innerHTML = Object.entries(options)
    .map(([k, v]) => `<button data-k="${k}" class="${k === value ? "on" : ""}">${v}</button>`).join("");
  el.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => onPick(b.dataset.k)));
}

function renderModeSwitches() {
  const cur = state.config.enabled ? state.config.mode : "off";
  renderedMode = cur;
  $("mode-list").innerHTML = Object.entries(state.states)
    .map(([k, label]) => `<button data-k="${k}" class="${k === cur ? "on" : ""}"><i class="mode-dot"></i>${label.replace("手势已关闭", "关闭")}</button>`)
    .join("");
  $("mode-list").querySelectorAll("button").forEach((b) =>
    b.addEventListener("click", () => {
      const st = b.dataset.k;
      if (st === cur) return;
      saveConfig(st === "off" ? { enabled: false } : { enabled: true, mode: st });
      renderModeDependent();
    })
  );
}

const KEY_NAMES = { cmd: "⌘", shift: "⇧", alt: "⌥", ctrl: "⌃", ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓",
  Space: "空格", Enter: "回车", Tab: "Tab", Escape: "Esc", Backspace: "⌫", Delete: "⌦", PageUp: "PageUp", PageDown: "PageDown" };
const prettyCombo = (combo) =>
  combo.split("+").map((k) => KEY_NAMES[k] || k.replace(/^Key|^Digit/, "")).join(" ");

// One action picker (plus its parameter for "open app" / "shortcut"), bound to a getter / setter.
function actionCell(current, onSet, allowed = state.mode_actions[curMode()]) {
  const A = state.actions;
  const label = { app: "打开 / 返回指定软件", keys: "按快捷键", mode: A.mode };
  const opts = [...new Set(["none", ...allowed])]
    .map((k) => `<option value="${k}">${label[k] || A[k]}</option>`).join("");
  const cell = document.createElement("div");
  cell.className = "action-cell";
  cell.innerHTML = `<select>${opts}</select>`;
  const sel = cell.querySelector("select");
  const kind = kindOf(current);
  sel.value = kind;
  if (sel.value !== kind) {  // stored action not offered in this mode: still show it
    sel.insertAdjacentHTML("beforeend", `<option value="${kind}">${A[kind] || kind}</option>`);
    sel.value = kind;
  }
  sel.addEventListener("change", () => {
    const v = sel.value;
    const first = installedApps.find((a) => a.id === "com.google.Chrome") || installedApps[0];
    onSet(v === "app" ? `app:${first ? first.id : "com.apple.Safari"}` : v === "keys" ? "keys:cmd+Tab" : v);
  });
  if (kind === "app") {
    const appSel = document.createElement("select");
    appSel.innerHTML = installedApps.map((a) => `<option value="${a.id}">${a.name}</option>`).join("") ||
      `<option>${current.slice(4)}</option>`;
    appSel.value = current.slice(4);
    appSel.addEventListener("change", () => onSet(`app:${appSel.value}`));
    cell.appendChild(appSel);
  }
  if (kind === "keys") {
    const btn = document.createElement("button");
    btn.className = "key-rec";
    btn.textContent = prettyCombo(current.slice(5));
    btn.addEventListener("click", () => recordKeys(btn, (combo) => onSet(`keys:${combo}`)));
    cell.appendChild(btn);
  }
  return cell;
}

const dots = (n) => `<span class="map-count">${'<span class="dot"></span>'.repeat(n)}</span><span class="muted">${n} 次</span>`;

function renderMapping() {
  if (!state) return;
  const m = ms();
  seg($("g-trigger"), { plain: "不分姿态", posture: "按姿态" }, m.use_posture ? "posture" : "plain", (v) => {
    saveSetting("use_posture", v === "posture");
    renderMapping();
    renderGuards();
  });
  const table = $("g-mapping");
  table.innerHTML = "";
  const recorded = recordedPostures();
  const save = (key, value) => {
    saveSetting(key, value);
    renderMapping();
    renderGuards();
  };

  if (!m.use_posture) {
    $("g-trigger-note").textContent = "不管手怎么放，做几次手势就执行对应的动作。";
    table.className = "map-table plain";
    for (const n of COUNTS()) {
      const row = document.createElement("div");
      row.className = "map-row";
      row.innerHTML = `<div class="map-label">${dots(n)}</div>`;
      row.appendChild(actionCell(m.mapping[n] || "none", (act) => save("mapping", { ...ms().mapping, [n]: act })));
      table.appendChild(row);
    }
  } else if (!recorded.length) {
    $("g-trigger-note").innerHTML = "还没录任何姿态。先去 <a href=\"#\" data-goto=\"posture\">姿态</a> 页录掌心朝下 / 朝上 / 侧立。";
    table.className = "map-table";
  } else {
    $("g-trigger-note").textContent = "看做手势时手怎么放：同样做一次，不同姿态执行不同动作。没认出姿态时不执行，免得做错方向。";
    table.className = "map-table posture";
    table.style.setProperty("--cols", recorded.length);
    const head = document.createElement("div");
    head.className = "map-row head";
    head.innerHTML = `<div class="map-label"></div>` + recorded.map((p) => `<div class="map-col">${p.name}</div>`).join("");
    table.appendChild(head);
    for (const n of COUNTS()) {
      const row = document.createElement("div");
      row.className = "map-row";
      row.innerHTML = `<div class="map-label">${dots(n)}</div>`;
      for (const p of recorded) {
        const cur = (m.posture_maps[p.id] || EMPTY_MAP())[n] || "none";
        row.appendChild(actionCell(cur, (act) => {
          const maps = ms().posture_maps;
          save("posture_maps", { ...maps, [p.id]: { ...(maps[p.id] || EMPTY_MAP()), [n]: act } });
        }));
      }
      table.appendChild(row);
    }
  }
  document.querySelectorAll("[data-goto]").forEach((a) =>
    a.addEventListener("click", (e) => {
      e.preventDefault();
      document.querySelector(`.nav[data-page="${a.dataset.goto}"]`).click();
    })
  );

  $("g-respond-label").textContent = m.instant ? "立即响应" : "等做完再执行";
  document.querySelectorAll('input[name="g-respond"]').forEach((r) => {
    r.checked = (r.value === "instant") === m.instant;
    r.onchange = () => {
      saveSetting("instant", r.value === "instant");
      $("g-respond-label").textContent = r.value === "instant" ? "立即响应" : "等做完再执行";
    };
  });
  $("g-respond").hidden = maxUsedCount() < 2 || curMode() === "shortcut";  // shortcut mode always fires at once
  renderConditionalPanels();
}

function renderConditionalPanels() {
  const used = usedActions();
  $("apps-panel").hidden = !used.has("cycle");
  $("knob-panel").hidden = !used.has("knob");
  const vecs = Object.fromEntries(state.config.postures.map((p) => [p.id, p.vec]));
  $("knob-relative").hidden = !!(vecs.p1 && vecs.p2);
  $("knob-abs").hidden = !(vecs.p1 && vecs.p2);
  const apps = state.config.apps;
  $("g-apps").innerHTML = apps.length
    ? apps.map((id, i) => `<li><span class="ord">${i + 1}</span>${appName(id)}<button data-i="${i}" title="移除">×</button></li>`).join("")
    : `<li class="muted">还没有添加</li>`;
  $("g-apps").querySelectorAll("button").forEach((b) =>
    b.addEventListener("click", () => {
      saveConfig({ apps: apps.filter((_, i) => i !== +b.dataset.i) });
      renderConditionalPanels();
    })
  );
  $("g-app-add").innerHTML =
    `<option value="">＋ 添加软件…</option>` +
    installedApps.filter((a) => !apps.includes(a.id)).map((a) => `<option value="${a.id}">${a.name}</option>`).join("");
  $("g-app-add").onchange = (e) => {
    if (!e.target.value) return;
    saveConfig({ apps: [...apps, e.target.value] });
    renderConditionalPanels();
  };
}

function renderPostureList() {
  const cfg = state.config;
  const cur = state.status.posture;
  $("posture-list").innerHTML = cfg.postures
    .map((p) => `<div class="posture-row${cur && cur.id === p.id ? " current" : ""}" data-pid="${p.id}">
        <input value="${p.name}" maxlength="12">
        <span class="state ${p.vec ? "ok" : "muted"}">${p.vec ? "已录制" : "未录制"}</span>
        <button class="btn" data-act="rec">记录当前姿态</button>
        ${p.vec ? '<button class="btn" data-act="clear">清除</button>' : ""}
      </div>`)
    .join("");
  const refresh = async () => {
    state = await api.state();
    renderPostureList();
    renderMapping();
  };
  document.querySelectorAll("#posture-list .posture-row").forEach((row) => {
    const pid = row.dataset.pid;
    row.querySelector("input").addEventListener("change", (e) => {
      const name = e.target.value.trim();
      if (!name) return renderPostureList();
      saveConfig({ postures: state.config.postures.map((p) => (p.id === pid ? { ...p, name } : p)) });
      renderMapping();
    });
    row.querySelector('[data-act="rec"]').addEventListener("click", async (e) => {
      e.target.disabled = true;
      e.target.textContent = "保持不动…";
      postureMsg = "";
      const r = await api.record_posture(pid);
      postureMsg = r.ok ? "" : r.error;
      await refresh();
    });
    row.querySelector('[data-act="clear"]')?.addEventListener("click", (e) =>
      confirmAction(`posture-clear:${pid}`, e.currentTarget, "确认清除姿态？", async () => {
        await api.clear_posture(pid);
        await refresh();
      }));
  });
  renderPostureLive();
}

let postureMsg = "";
function renderPostureLive() {
  const cur = state.status.posture;
  const fresh = cur && Date.now() / 1000 - cur.t < 5;
  $("posture-live").innerHTML = postureMsg
    ? `<span style="color:var(--accent)">${postureMsg}</span>`
    : !state.status.connected
      ? '<span class="muted">戒指未连接</span>'
      : !cur
        ? '<span class="muted">还没读过姿态：录姿态或做一次手势时才会读取</span>'
        : `最近一次姿态：${cur.name || "未识别"} <span class="muted">（${ago(cur.t)}，相似度 ${cur.cos > 0 ? cur.cos.toFixed(2) : "—"}，加速度 ${cur.vec.join(" / ")}）</span>`;
  document.querySelectorAll("#posture-list .posture-row").forEach((row) =>
    row.classList.toggle("current", !!(fresh && cur.id === row.dataset.pid))
  );
}

// ---- global hotkey ----
let hotkeyRecording = false;
const HK_NAMES = { MetaLeft: "左⌘", MetaRight: "右⌘", AltLeft: "左⌥", AltRight: "右⌥",
  ShiftLeft: "左⇧", ShiftRight: "右⇧", ControlLeft: "左⌃", ControlRight: "右⌃" };
const hkLabel = (codes) => codes.map((c) => HK_NAMES[c] || KEY_NAMES[c] || c.replace(/^Key|^Digit/, "")).join(" + ");

function recordHotkey(btn, configKey) {
  // Modifier-only combos (right ⌘ + right ⌥) never produce a normal key press, so the combo is
  // whatever was held at the peak, taken once every key is released.
  hotkeyRecording = true;
  api.pause_hotkey(true);
  btn.classList.add("listening");
  btn.textContent = "按下组合键…";
  const held = new Set();
  let peak = [];
  const finish = (codes) => {
    window.removeEventListener("keydown", down, true);
    window.removeEventListener("keyup", up, true);
    btn.classList.remove("listening");
    hotkeyRecording = false;
    api.pause_hotkey(false);
    if (codes) {
      saveConfig({ [configKey]: codes });
      btn.textContent = hkLabel(codes);
    }
  };
  const down = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.code === "Escape" && held.size === 0) return finish(null);
    held.add(e.code);
    if (held.size > peak.length) peak = [...held];
    btn.textContent = hkLabel(peak);
  };
  const up = (e) => {
    e.preventDefault();
    held.delete(e.code);
    if (held.size === 0 && peak.length) finish(peak.slice(0, 4));
  };
  window.addEventListener("keydown", down, true);
  window.addEventListener("keyup", up, true);
}
$("hk-rec").addEventListener("click", () => !hotkeyRecording && recordHotkey($("hk-rec"), "hotkey"));
$("hk-clear").addEventListener("click", () => saveConfig({ hotkey: [] }));

function recordKeys(btn, done) {
  btn.classList.add("listening");
  btn.textContent = "请按下快捷键…（Esc 取消）";
  const onKey = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (["Meta", "Shift", "Alt", "Control"].includes(e.key)) return;
    window.removeEventListener("keydown", onKey, true);
    btn.classList.remove("listening");
    const mods = [e.metaKey && "cmd", e.ctrlKey && "ctrl", e.altKey && "alt", e.shiftKey && "shift"].filter(Boolean);
    if (e.code === "Escape" && !mods.length) return renderMapping();  // cancelled: redraw the cell
    done([...mods, e.code].join("+"));
  };
  window.addEventListener("keydown", onKey, true);
}

$("btn-ax").addEventListener("click", () => api.open_accessibility());
$("knob-gain").addEventListener("input", (e) => {
  $("knob-gain-val").textContent = `${e.target.value} %/°`;
  saveConfig({ knob_gain: parseFloat(e.target.value) });
});
$("knob-invert").addEventListener("change", (e) => saveConfig({ knob_invert: e.target.checked }));
document.querySelectorAll("#knob-style-seg button").forEach((b) =>
  b.addEventListener("click", () => { saveConfig({ knob_style: b.dataset.k }); renderKnob(); }));
document.querySelectorAll("#knob-step-seg button").forEach((b) =>
  b.addEventListener("click", () => { saveConfig({ knob_step: parseInt(b.dataset.k) }); renderKnob(); }));
function renderKnob() {
  const cfg = state.config;
  const step = cfg.knob_style !== "continuous";
  document.querySelectorAll("#knob-style-seg button").forEach((b) => b.classList.toggle("on", b.dataset.k === cfg.knob_style));
  document.querySelectorAll("#knob-step-seg button").forEach((b) => b.classList.toggle("on", +b.dataset.k === cfg.knob_step));
  $("knob-step-box").hidden = !step;
  $("knob-cont-box").hidden = step;
}
$("knob-full").addEventListener("input", (e) => {
  $("knob-full-val").textContent = `${e.target.value}°`;
  saveConfig({ knob_full_deg: parseFloat(e.target.value) });
});
$("knob-max").addEventListener("input", (e) => {
  $("knob-max-val").textContent = `${e.target.value}%`;
  saveConfig({ knob_max: parseInt(e.target.value) });
});
$("btn-resume").addEventListener("click", async () => {
  await api.resume_gestures();
  $("storm-banner").hidden = true;
});
$("s-auto-mode").addEventListener("change", (e) => saveConfig({ auto_mode: e.target.checked }));
$("s-away-lock").addEventListener("change", (e) => { saveConfig({ away_lock: e.target.checked }); renderAway(); });
document.querySelectorAll("#away-margin-seg button").forEach((b) =>
  b.addEventListener("click", () => { saveConfig({ away_margin: b.dataset.k }); renderAway(); }));

document.querySelectorAll("#lamp-seg button").forEach((b) =>
  b.addEventListener("click", async () => { state.status.lamp = await api.set_lamp(b.dataset.k); renderLamp(); }));

function renderLamp() {
  const mode = state.status.lamp || "off";
  document.querySelectorAll("#lamp-seg button").forEach((b) => b.classList.toggle("on", b.dataset.k === mode));
  if (state.coin?.enabled) {
    $("lamp-readout").textContent = "掷硬币模式正在使用戒指灯：关闭掷硬币后按这里的设置显示";
    return;
  }
  $("lamp-readout").textContent = mode === "off" ? "" : !state.status.connected ? "戒指没连上，连上后开始亮"
    : !["steady", "pulse"].includes(mode) && state.status.measuring ? "正在测量，测完接着亮" : "亮着";
}

// ---- coin mode ----
const COIN_STATES = {
  off: "未开启", disconnected: "戒指未连接", waiting_measurement: "正在测量，暂时等待",
  syncing: "正在同步，稍后监听", idle: "已开启 · 未监听", listening: "正在监听",
  moving: "检测到运动…", result: "已出结果", ready: "已停止（省电）",
};
const COIN_FACES = { heads: "正面", tails: "反面" };
let coinSlidersLoaded = false;

function renderCoin() {
  const c = state?.coin;
  if (!c) return;
  if (document.activeElement !== $("coin-on")) $("coin-on").checked = !!c.enabled;
  $("coin-state").textContent = COIN_STATES[c.state] || c.state;
  $("coin-row").dataset.state = c.state;
  const face = c.result && COIN_FACES[c.result.face];
  $("coin-face").textContent = face || (c.state === "moving" ? "检测到大幅运动"
    : c.state === "ready" ? "已停止"
    : c.state === "listening" ? "等待抛掷" : "还没有结果");
  $("coin-face-sub").textContent = face
    ? `${ago(c.result.t)} · 峰值 ${Number(c.result.peak_g || 0).toFixed(2)} g${c.state === "ready" ? " · 已停止" : ""}`
    : c.state === "disconnected" ? "连上戒指后才出结果"
    : c.state === "waiting_measurement" ? "不会取消正在进行的测量"
    : c.state === "syncing" ? "同步完自动开始"
    : c.state === "moving" ? "等手停下来再判定"
    : c.state === "ready" ? "出结果后已自动关灯；点“再抛一次”重新监听"
    : c.state === "idle" ? "点“开始监听”后才读取加速度；监听时灯会闪"
    : c.enabled ? "抛一下戒指试试" : "开启后抛一下戒指";
  const bits = [];
  if (c.rate_hz) bits.push(`采样 ${c.rate_hz.toFixed(2)} 次/秒`);
  const m = c.last_motion;
  if (m && m.g != null) {
    const why = m.reason
      ? ` · ${({ impact: "冲击", tumble: "翻转", freefall: "失重", no_freefall: "没有离手失重", no_settle: "没稳定" }[m.reason] || m.reason)}`
      : "";
    bits.push(`最近动作 峰值 ${Number(m.g).toFixed(2)} g · 变化 ${Number(m.delta || 0).toFixed(2)} g · 方向 ${Math.round(m.angle || 0)}°${why}`);
  }
  if (c.enabled) {
    const light = c.light === "pulse" ? "规律闪烁（正面）"
      : c.light === "steady" ? (c.state === "result" ? "工厂闪烁（反面）" : "工厂闪烁（监听）")
      : "关闭（省电）";
    bits.push(`灯：${light}`);
  }
  if (c.factory?.on) {
    const why = c.factory.reasons?.length ? `（${c.factory.reasons.join("、")}）` : "";
    bits.push(`测试模式：开${why}`);
  }
  $("coin-diag").textContent = bits.join(" · ");
  const arm = $("coin-arm");
  const measuring = !!state.status.measuring;
  arm.disabled = !((c.state === "idle" || c.state === "ready") && !measuring);
  arm.textContent = measuring ? "正在测量…"
    : c.state === "idle" ? "开始监听"
    : c.state === "ready" ? "再抛一次"
    : c.state === "listening" ? "正在监听…"
    : c.state === "result" ? "5 秒后自动停止"
    : c.state === "moving" ? "检测中…"
    : c.state === "syncing" ? "同步中…"
    : c.state === "disconnected" ? "戒指未连接"
    : "先开启模式";
  $("coin-arm-note").textContent = measuring ? "不会取消正在进行的测量"
    : c.state === "idle" ? "开启后不会自动监听；点一下才打开传感器"
    : c.state === "ready" ? "出结果后已关灯并停止读取，省电"
    : c.state === "listening" ? "等约 2 秒再抛；约 5–8 秒出结果，亮 5 秒后关灯"
    : "";
  if (!coinSlidersLoaded && c.thresholds) {
    coinSlidersLoaded = true;
    $("coin-motion").value = c.thresholds.motion_g;
    $("coin-motion-val").textContent = `${Number(c.thresholds.motion_g).toFixed(1)} g`;
    $("coin-cool").value = c.thresholds.cooldown_s;
    $("coin-cool-val").textContent = `${Number(c.thresholds.cooldown_s).toFixed(0)} 秒`;
  }
}

$("coin-on").addEventListener("change", async (e) => {
  $("coin-on").disabled = true;
  const r = await api.set_coin(e.target.checked);
  if (state) state.coin = r;
  $("coin-on").disabled = false;
  renderCoin();
});
$("coin-arm").addEventListener("click", async () => {
  $("coin-arm").disabled = true;
  const r = await api.arm_coin();
  if (state) state.coin = r;
  renderCoin();
});
$("coin-motion").addEventListener("input", (e) => {
  $("coin-motion-val").textContent = `${parseFloat(e.target.value).toFixed(1)} g`;
});
$("coin-motion").addEventListener("change", async (e) => {
  const r = await api.set_coin_config({ motion_g: parseFloat(e.target.value) });
  if (state) state.coin = r;
  coinSlidersLoaded = false;  // redraw with the backend's clamped value
  renderCoin();
});
$("coin-cool").addEventListener("input", (e) => {
  $("coin-cool-val").textContent = `${parseInt(e.target.value)} 秒`;
});
$("coin-cool").addEventListener("change", async (e) => {
  const r = await api.set_coin_config({ cooldown_s: parseInt(e.target.value) });
  if (state) state.coin = r;
  coinSlidersLoaded = false;
  renderCoin();
});

$("btn-away-calibrate").addEventListener("click", async () => { await api.calibrate_presence(); });

function renderAway() {
  const cfg = state.config;
  $("away-detail").hidden = !cfg.away_lock;
  document.querySelectorAll("#away-margin-seg button").forEach((b) => b.classList.toggle("on", b.dataset.k === cfg.away_margin));
  const p = state.status.presence;
  let text = "还没收到戒指信号：戒指连上后开始测";
  if (p && p.rssi != null) {
    text = `当前信号 ${p.level ?? p.rssi} dBm`;
    text += p.calibrating ? " · 正在记录你在电脑前的信号，保持别动约 10 秒…"
      : p.baseline != null
      ? ` · 你在电脑前时约 ${p.baseline} dBm（${p.fixed ? "你校准的" : "自动学的"}）· 低于 ${p.threshold} dBm 算离开`
      : ` · 正在学你在电脑前时的信号：打一会儿字就好（${p.learned}/10），或者点“以现在为准”`;
  }
  $("away-readout").textContent = text;
}
$("s-autostart").addEventListener("change", async (e) => (state.autostart = await api.set_autostart(e.target.checked)));
document.querySelectorAll(".measure-btn").forEach((b) =>
  b.addEventListener("click", async () => {
    document.querySelectorAll(".measure-btn").forEach((x) => (x.disabled = true));
    await api.measure(b.dataset.kind);
  })
);
$("spo2-auto").addEventListener("change", async (e) => (state.spo2_auto_min = await api.set_spo2_auto(parseInt(e.target.value))));
$("btn-sync").addEventListener("click", async () => {
  $("btn-sync").disabled = true;
  await api.sync();
});

let lidPowerPending = false;

function renderLidPower(power) {
  const button = $("lid-power");
  const phase = power?.phase || "off";
  const labels = {
    off: "合盖运行", starting: "等待授权…", enabling: "正在开启…",
    on: "关闭合盖运行", stopping: "恢复电源设置…",
  };
  const status = {
    off: "",
    starting: "请在 macOS 提示中授权",
    enabling: "正在应用电源设置",
    on: "合盖可继续运行，屏幕可休眠",
    stopping: "正在恢复原电源设置",
  };
  button.textContent = labels[phase];
  button.disabled = !power || lidPowerPending || !["off", "on"].includes(phase);
  button.setAttribute("aria-pressed", String(phase === "on"));
  button.title = "合盖继续运行 AI 或播放音乐。每次启动 HCI Pro 后首次开启需管理员授权，系统支持时会启用低电量模式。";
  $("lid-power-status").textContent = power?.error || status[phase];
}

$("lid-power").addEventListener("click", async () => {
  if (lidPowerPending) return;
  lidPowerPending = true;
  $("lid-power").disabled = true;
  try {
    state.lid_power = await api.toggle_lid_power();
  } catch {
    notice("无法切换合盖运行");
  } finally {
    lidPowerPending = false;
    renderLidPower(state.lid_power);
    poll();
  }
});

document.querySelectorAll("#device-seg button").forEach((b) =>
  b.addEventListener("click", async () => {
    const device = b.dataset.k;
    state.watch.active_device = await api.set_input_device(device);
    state.status.input_device = state.watch.active_device;
    syncWorkspace(device, true);
    renderWatchWorkspace();
    poll();
  })
);
$("watch-reconnect").addEventListener("click", async () => {
  state.watch = await api.reconnect_watch();
  renderWatchWorkspace();
});
$("watch-threshold").addEventListener("input", (e) => {
  $("watch-threshold-val").textContent = Number(e.target.value).toFixed(2);
});
$("watch-threshold").addEventListener("change", async (e) => {
  state.watch.threshold = await api.set_watch_threshold(parseFloat(e.target.value));
  watchThresholdLoaded = false;
  renderWatchWorkspace();
});
$("watch-add-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = $("watch-new-name");
  const result = await api.add_watch_gesture(input.value);
  if (!result.ok) return notice(result.error || "新增失败");
  input.value = "";
  watchGestureSignature = "";
  await poll();
});
$("watch-reset-gestures").addEventListener("click", (e) =>
  confirmAction("watch-reset", e.currentTarget, "确认恢复常用方向？", async () => {
    const result = await api.reset_watch_gestures();
    if (!result.ok) notice(result.error || "恢复失败");
    watchGestureSignature = "";
    await poll();
  }));

// ---- day pages ----
let days = [];
const selected = { hr: null, sleep: null, steps: null, spo2: null, temp: null };

async function loadDays() {
  days = await api.days();
  if (!days.includes(todayStr())) days.push(todayStr());
  for (const k of Object.keys(selected)) if (!selected[k] || !days.includes(selected[k])) selected[k] = days.at(-1);
  document.querySelectorAll(".date-nav").forEach((nav) => {
    const key = nav.dataset.for;
    nav.innerHTML = `<button class="btn" data-d="-1">‹</button><select></select><button class="btn" data-d="1">›</button>`;
    const sel = nav.querySelector("select");
    const label = key === "sleep" ? (d) => `${d.slice(5)} 早上醒来的那晚` : (d) => (d === todayStr() ? `今天 ${d.slice(5)}` : d);
    sel.innerHTML = days.map((d) => `<option value="${d}">${label(d)}</option>`).join("");
    sel.value = selected[key];
    sel.addEventListener("change", () => { selected[key] = sel.value; renderPage(); });
    nav.querySelectorAll("button").forEach((b) =>
      b.addEventListener("click", () => {
        const i = days.indexOf(selected[key]) + parseInt(b.dataset.d);
        if (i < 0 || i >= days.length) return;
        selected[key] = sel.value = days[i];
        renderPage();
      })
    );
  });
}

const shiftDay = (date, n) => {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const WEEKDAY = "日一二三四五六";
const dayCache = new Map();
async function getDay(date) {
  // Past days don't change; today's data does until the day is over.
  if (date !== todayStr() && dayCache.has(date)) return dayCache.get(date);
  const d = await api.day(date);
  if (date !== todayStr()) dayCache.set(date, d);
  return d;
}
// Sleep periods to shade on a day's heart-rate chart: the night ending that morning and the one
// starting that evening.
async function sleepShades(date) {
  const out = [];
  for (const d of [date, shiftDay(date, 1)]) {
    if (!days.includes(d)) continue;
    const { sleep } = await getDay(d);
    if (sleep) out.push([sleep.start, sleep.end, "睡眠"]);
  }
  return out;
}
const pct = (part, total) => `${Math.round((part / Math.max(1, total)) * 100)}%`;
const bpm = (v) => `${Math.round(v)}<small> bpm</small>`;

async function renderHr() {
  const date = selected.hr;
  const { summary } = await getDay(date);
  const hr = summary.hr;
  $("hr-cards").innerHTML = hr
    ? card("静息心率", bpm(hr.resting), "最安静的 10% 测量的平均") + card("平均", bpm(hr.avg)) +
      card("最低", bpm(hr.min)) + card("最高", bpm(hr.max))
    : card("心率", "—", "这一天没有心率数据");
  $("hr-cards").style.setProperty("--n", hr ? 4 : 1);
  $("hr-legend").textContent = hr ? `${hr.count} 次测量 · 粗线是趋势，阴影是常见范围，淡点是单次测量` : "";
  const [t0, t1] = dayBounds(date);
  trendChart($("hr-chart"), { points: hrPoints(summary.measurements), t0,
    t1: date === todayStr() ? Math.min(t1, Math.max(t0 + 6 * 3600, Date.now() / 1000 + 1800)) : t1,
    shade: await sleepShades(date) });
}

async function renderSleep() {
  const date = selected.sleep;
  const { sleep } = await getDay(date);
  if (sleep) {
    const hrSub = [sleep.hr_min ? `最低 ${sleep.hr_min} bpm` : "", sleep.spo2_avg ? `血氧 ${Math.round(sleep.spo2_avg)}%` : ""]
      .filter(Boolean).join(" · ");
    $("sleep-cards").innerHTML =
      card("总睡眠", fmtMin(sleep.total_min), `${hhmm(sleep.start)} 入睡 · ${hhmm(sleep.end)} 醒来` +
        (sleep.awake_min ? ` · 中途醒 ${fmtMin(sleep.awake_min)}` : "")) +
      card("深睡", fmtMin(sleep.deep_min), `占 ${pct(sleep.deep_min, sleep.total_min)}`) +
      card("浅睡", fmtMin(sleep.light_min), `占 ${pct(sleep.light_min, sleep.total_min)}`) +
      card("睡眠心率", sleep.hr_avg ? bpm(sleep.hr_avg) : "—", hrSub);
    $("sleep-cards").style.setProperty("--n", 4);
    $("sleep-note").textContent = SLEEP_NOTES[sleep.source] || "";
    $("sleep-range").innerHTML = Object.values(STAGES)
      .filter((s) => s.label !== "清醒" || sleep.awake_min)
      .map((s) => `<span class="legend"><i style="background:${s.color}"></i>${s.label}</span>`).join("");
  } else {
    $("sleep-cards").innerHTML = card("睡眠", "—", "这一晚没有睡眠记录");
    $("sleep-cards").style.setProperty("--n", 1);
    $("sleep-note").textContent = "";
    $("sleep-range").textContent = "";
  }
  hypnogram($("sleep-chart"), sleep);

  // Heart rate during the night: the measurements of both calendar days the night spans.
  if (sleep) {
    const meas = [];
    for (const d of [shiftDay(date, -1), date]) if (days.includes(d)) meas.push(...(await getDay(d)).summary.measurements);
    const pts = hrPoints(meas).filter((p) => p.t >= sleep.start && p.t <= sleep.end);
    $("sleep-hr-legend").textContent = pts.length ? `${pts.length} 次测量` : "";
    trendChart($("sleep-hr-chart"), { points: pts, t0: sleep.start, t1: sleep.end, color: "var(--deep)", sigma: 25 * 60 });
  } else {
    $("sleep-hr-legend").textContent = "";
    $("sleep-hr-chart").innerHTML = '<div class="empty">—</div>';
  }

  const week = [];
  for (let n = -6; n <= 0; n++) {
    const d = shiftDay(date, n);
    const s = days.includes(d) ? (await getDay(d)).sleep : null;
    const wd = new Date(`${d}T12:00:00`).getDay();
    week.push({ label: d.slice(5).replace("-", "/"), sub: `周${WEEKDAY[wd]}`, active: d === date,
      onClick: s ? () => { selected.sleep = d; document.querySelector('.date-nav[data-for="sleep"] select').value = d; renderSleep(); } : null,
      parts: s ? [{ v: s.deep_min, color: STAGES.deep.color, name: "深睡" }, { v: s.light_min, color: STAGES.light.color, name: "浅睡" }] : [] });
  }
  stackedBars($("sleep-week-chart"), { items: week, fmt: (m) => `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`, empty: "最近 7 晚没有睡眠记录" });
}

const SLEEP_NOTES = {
  ring: "分期来自戒指自己的睡眠记录：戒指每 15 分钟只给一个“深睡 / 浅睡”判断，不单独记录清醒和快速眼动，所以图是按 15 分钟分块的，深睡比例也会比专业设备偏高。记录中断超过 1 分钟的时段算作中途醒来。",
  estimate: "这一晚没有同步到戒指的睡眠记录，下面是本软件根据心率和每分钟步数估算的结果（安静不动且佩戴中视为睡眠，心率最低的时段视为深睡），仅供参考。",
};

async function renderSpo2() {
  const date = selected.spo2;
  const rows = await api.vitals(date);
  const last = rows.at(-1);
  if (rows.length) {
    $("spo2-cards").style.setProperty("--n", 4);
    const vals = rows.map((r) => r.spo2);
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    $("spo2-cards").innerHTML =
      card("最近一次", `${last.spo2}<small> %</small>`, `${hhmm(last.t)} 测量`) +
      card("平均", `${avg.toFixed(1)}<small> %</small>`, `${rows.length} 次测量`) +
      card("最低", `${Math.min(...vals)}<small> %</small>`, Math.min(...vals) < 94 ? "低于 94%，留意一下" : "正常范围") +
      card("血压（估算）", `${last.systolic}/${last.diastolic}<small> mmHg</small>`, `心率 ${last.hr} bpm · 疲劳度 ${last.fatigue ?? "—"}`);
  } else {
    $("spo2-cards").innerHTML = card("血氧", "—", "这一天没有测量记录，点右上角测一次");
    $("spo2-cards").style.setProperty("--n", 1);
  }
  const [t0, t1] = dayBounds(date);
  lineChart($("spo2-chart"), {
    points: rows.map((r) => ({ t: r.t, v: r.spo2 })),
    t0, t1: date === todayStr() ? Math.max(t0 + 6 * 3600, Date.now() / 1000) : t1,
    color: "var(--blue)", unit: "%", yCap: 100,
  });
  $("spo2-table").innerHTML = rows.length
    ? `<tr><th>时间</th><th>血氧</th><th>心率</th><th>血压</th><th>疲劳</th></tr>` +
      rows.slice().reverse().map((r) =>
        `<tr><td>${hhmm(r.t)}</td><td><b>${r.spo2}%</b></td><td>${r.hr} bpm</td><td>${r.systolic}/${r.diastolic}</td><td>${r.fatigue}</td></tr>`
      ).join("")
    : `<tr><td class="empty">暂无</td></tr>`;
}

const deg = (v) => `${v.toFixed(1)}<small> °C</small>`;

async function renderTemp() {
  const date = selected.temp;
  const { summary } = await getDay(date);
  const temp = summary.temp;
  $("temp-cards").innerHTML = temp
    ? card("最近一次", deg(temp.latest.body), `${hhmm(temp.latest.t)} · 皮肤 ${temp.latest.skin.toFixed(1)} °C`) +
      card("平均", deg(temp.avg), `${temp.count} 条记录`) + card("最低", deg(temp.min)) +
      card("最高", deg(temp.max))
    : card("体温", "—", "这一天没有记录，戴着戒指同步一次就有了");
  $("temp-cards").style.setProperty("--n", temp ? 4 : 1);
  $("temp-legend").textContent = temp ? "每个点是一个 15 分钟，戴着时才有" : "";
  const [t0, t1] = dayBounds(date);
  lineChart($("temp-chart"), {
    points: (temp?.points || []).map((p) => ({ t: p.t, v: p.body, note: `皮肤 ${p.skin.toFixed(1)} °C` })),
    t0, t1: date === todayStr() ? Math.max(t0 + 6 * 3600, Date.now() / 1000) : t1,
    color: "var(--temp)", unit: "°C", step: 0.5, digits: 1,
  });
}

async function renderSteps() {
  const { summary } = await api.day(selected.steps);
  const hourly = summary.steps_hourly;
  const peak = hourly.indexOf(Math.max(...hourly));
  const active = hourly.filter((v) => v > 100).length;
  $("steps-cards").innerHTML =
    card("总步数", summary.steps_total.toLocaleString()) +
    card("最活跃", summary.steps_total ? `${peak}:00` : "—", summary.steps_total ? `${hourly[peak].toLocaleString()} 步` : "") +
    card("活跃小时", `${active}<small> 小时</small>`, "超过 100 步的小时数");
  barChart($("steps-chart"), { values: hourly, color: "var(--amber)" });
}

async function renderOverview() {
  const today = todayStr();
  const { summary, sleep } = await getDay(today);
  const [t0] = dayBounds(today);
  const pts = hrPoints(summary.measurements);
  $("ov-hr-range").textContent = summary.hr ? `静息 ${Math.round(summary.hr.resting)} · ${summary.hr.min}–${summary.hr.max} bpm` : "";
  trendChart($("ov-hr-chart"), { points: pts, t0, t1: Math.max(t0 + 6 * 3600, Date.now() / 1000 + 1800),
    shade: sleep ? [[sleep.start, sleep.end, "睡眠"]] : [] });
  const temp = summary.temp;
  $("ov-temp").textContent = temp ? temp.latest.body.toFixed(1) : "—";
  $("ov-temp-sub").textContent = temp ? `${hhmm(temp.latest.t)} 记录 · 今天 ${temp.min.toFixed(1)}–${temp.max.toFixed(1)}` : "今天还没有记录";
  $("ov-sleep-src").textContent = sleep ? (sleep.source === "ring" ? "来自戒指" : "估算") : "";
  $("ov-sleep").innerHTML = sleep
    ? `<div class="mini-sleep"><div><div class="big">${fmtMin(sleep.total_min)}</div>
        <div class="muted">${hhmm(sleep.start)} 入睡 · ${hhmm(sleep.end)} 醒来</div></div>
        <div><div class="muted">深睡</div><b>${fmtMin(sleep.deep_min)}</b></div>
        <div><div class="muted">浅睡</div><b>${fmtMin(sleep.light_min)}</b></div>
        <div><div class="muted">睡眠心率</div><b>${sleep.hr_avg ? Math.round(sleep.hr_avg) + " bpm" : "—"}</b></div></div>
        <div class="mini-stage">${sleep.segments.map(([a, b, st]) => `<i style="flex:${b - a};background:${STAGES[st].color}"></i>`).join("")}</div>`
    : `<div class="muted">还没有昨晚的睡眠数据。戴着戒指睡一晚、同步之后这里会出现结果。</div>`;
}

// ---- 拳击力度小游戏 ----
const PUNCH_ARC = 653.45;   // 2πr，r = 104
const PUNCH_TIERS = [
  [95, "var(--accent)"], [87, "var(--temp)"], [76, "var(--amber)"], [63, "var(--sensor)"],
  [48, "var(--blue)"], [32, "var(--deep)"], [15, "var(--muted)"], [0, "var(--faint)"],
];
const punchColor = (score) => (PUNCH_TIERS.find(([floor]) => (score ?? 0) >= floor) || PUNCH_TIERS.at(-1))[1];
const punchSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function punchWhen(t) {
  if (!t) return "—";
  const d = new Date(t * 1000);
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const today = new Date();
  return d.toDateString() === today.toDateString() ? hm : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}

function punchTierName(score) {
  if (score >= 95) return "拆迁队长";
  if (score >= 87) return "铁拳";
  if (score >= 76) return "重炮手";
  if (score >= 63) return "沙袋杀手";
  if (score >= 48) return "街头选手";
  if (score >= 32) return "试探拳";
  if (score >= 15) return "软绵绵";
  return "热身中";
}

function punchDemo() {
  // 只在没有 pywebview 桥（预览模式）时用来撑满界面，真机永远走 Python。
  const now = Math.floor(Date.now() / 1000);
  const raw = [[91, 4.6, 0.86, 300], [83, 3.9, 0.72, 900], [71, 3.2, 0.60, 1800],
               [64, 2.8, 0.51, 3000], [53, 2.3, 0.42, 5400], [47, 2.0, 0.36, 9000]];
  const records = raw.map(([score, g, impulse, ago]) => ({
    t: now - ago, score, peak_g: g, impulse, duration: 0.3, tier: punchTierName(score),
  }));
  const board = [...records].sort((a, b) => b.score - a.score).map((r, i) => ({ rank: i + 1, ...r }));
  return {
    board: {
      records: [...records].reverse(),
      board,
      stats: { count: records.length, best: 91, average: 68.2, today_best: 91, today_count: 4, tier: { name: punchTierName(91), color: punchColor(91), floor: 87 } },
      last: records[0],
    },
    live: { armed: false, done: false, connected: true, hits: 0, gyro: [12, 4, -6], accel: [0.02, 0.1, 0.99], sample_hz: 50, age: 0.04 },
  };
}

function setPunchDial(score, tier, meta) {
  const arena = $("punch-arena");
  if (!arena) return;
  arena.style.setProperty("--punch-color", punchColor(score));
  const big = $("punch-score");
  big.textContent = score == null ? "0" : String(score);
  big.classList.toggle("idle", score == null);
  $("punch-tier").textContent = tier || "还没出拳";
  $("punch-meta").textContent = meta;
  $("punch-arc").style.strokeDashoffset = String(PUNCH_ARC * (1 - (score || 0) / 100));
}

function punchFlash(from, to) {
  const arena = $("punch-arena");
  arena.classList.remove("hit");
  void arena.offsetWidth;   // 强制回流，同一个动画才能重复播
  arena.classList.add("hit");
  clearTimeout(punchFlash.timer);
  punchFlash.timer = setTimeout(() => arena.classList.remove("hit"), 800);
  cancelAnimationFrame(punchFlash.raf);
  const started = performance.now();
  const out = $("punch-score");
  const step = (now) => {
    const k = Math.min(1, (now - started) / 470);
    const eased = 1 - Math.pow(1 - k, 3);
    out.textContent = String(Math.round(from + (to - from) * eased));
    if (k < 1) punchFlash.raf = requestAnimationFrame(step);
  };
  punchFlash.raf = requestAnimationFrame(step);
}

function renderPunchBoard(board) {
  const records = board.records || [];
  const rows = board.board || [];
  const signature = `${records.length}:${records[0]?.t || 0}:${records[0]?.score || 0}:${rows[0]?.t || 0}`;
  if (signature === punchSignature) return;
  punchSignature = signature;
  $("punch-board").innerHTML = rows.length
    ? rows.map((r) => `
      <li class="pb-row${r.rank === 1 ? " first" : r.rank <= 3 ? " top" : ""}">
        <span class="pb-rank">${r.rank}</span>
        <span class="pb-score">${r.score}</span>
        <span class="pb-tier">${safe(r.tier)}</span>
        <span class="pb-time">${punchWhen(r.t)}</span>
        <i class="pb-bar" style="width:${r.score}%;color:${punchColor(r.score)}"></i>
      </li>`).join("")
    : `<li class="empty">还没有成绩，出第一拳吧</li>`;
  $("punch-history").innerHTML = records.length
    ? records.map((r) => `
      <li class="ph-row">
        <span class="ph-when">${punchWhen(r.t)}</span>
        <span class="ph-tier">${safe(r.tier)}</span>
        <span class="ph-score">${r.score}</span>
      </li>`).join("")
    : `<li class="empty">暂无记录</li>`;
}

function punchShowCount(text, isGo) {
  const box = $("punch-count");
  box.hidden = false;
  box.firstElementChild.textContent = text;
  box.classList.toggle("go-text", !!isGo);
  box.classList.remove("go");
  void box.offsetWidth;
  box.classList.add("go");
}

function punchStopCountdown() {
  $("punch-count").hidden = true;
  $("punch-arena").dataset.phase = punchPhase === "done" ? "done" : "idle";
}

async function punchStartRound() {
  if (!api) return;
  punchPhase = "count";
  punchSeen = false;
  $("punch-count").hidden = false;
  $("punch-arena").dataset.phase = "count";
  setPunchDial(null, "准备出拳", "站好别动，听口令");
  $("punch-live-bar").style.width = "0%";
  $("punch-state").textContent = "准备中";
  $("punch-arm").textContent = "取消倒计时";

  for (const [index, step] of [[0, "3"], [1, "2"], [2, "1"], [3, "走"]]) {
    if (punchPhase !== "count") return;
    punchShowCount(step, index === 3);
    await punchSleep(index === 3 ? 420 : 680);
  }
  if (punchPhase !== "count") return;

  $("punch-count").hidden = true;
  punchPhase = "live";
  punchRoundStart = Date.now() / 1000;
  $("punch-arena").dataset.phase = "live";
  setPunchDial(null, "出拳！", "这一拳就是成绩");
  try {
    await api.punch_arm(true);
  } catch (e) {
    notice("手表那边没能开始，检查一下连接");
    punchPhase = "idle";
  }
  renderPunch();
}

function punchCancelRound() {
  punchPhase = "idle";
  punchStopCountdown();
  if (api) api.punch_arm(false).catch(() => {});
  $("punch-arena").dataset.phase = "idle";
  renderPunch();
}

async function renderPunch() {
  if (!api || currentPage !== "punch") return;
  let data;
  try {
    data = await api.punch_state();
  } catch (e) {
    console.error(e);
    return;
  }
  const live = data.live || {};
  const board = data.board || {};
  const stats = board.stats || {};
  const armed = !!live.armed;
  const connected = !!live.connected;
  const last = board.last;

  // 倒计时中不改阶段，等倒计时自己收尾。
  if (punchPhase !== "count") {
    const fresh = last && punchRoundStart && last.t >= punchRoundStart - 0.5;
    if (fresh && punchPhase !== "done") {
      punchPhase = "done";
      $("punch-arena").dataset.phase = "done";
    } else if (punchPhase === "live" && !armed) {
      // 后端已经结算并退出（挥拳尾巴过去后自动收）
      punchPhase = fresh ? "done" : "idle";
      $("punch-arena").dataset.phase = punchPhase;
    }
  }

  const phase = punchPhase;
  if (phase !== "count") $("punch-arena").dataset.phase = phase;
  $("punch-state").textContent = !connected ? "手表未连接"
    : phase === "count" ? "准备中"
    : phase === "live" ? "出拳！"
    : phase === "done" ? "本轮成绩" : "未开始";
  $("punch-state").classList.toggle("on", connected && (phase === "live" || phase === "done"));

  const arm = $("punch-arm");
  arm.textContent = phase === "count" ? "取消倒计时"
    : phase === "live" ? "取消这一拳"
    : phase === "done" ? "再打一拳" : "开始挑战";
  arm.disabled = !connected && phase === "idle";
  arm.classList.toggle("primary", phase === "idle" || phase === "done");

  // 实时加速度：|a| 的合力，1 g 是静止。
  const accel = live.accel || [0, 0, 1];
  const magnitude = Math.hypot(accel[0] || 0, accel[1] || 0, accel[2] || 0);
  const showLive = phase === "live" || phase === "count";
  $("punch-live-num").textContent = magnitude.toFixed(2);
  $("punch-live-bar").style.width = `${Math.min(100, Math.max(0, (magnitude - 1) / 6) * 100)}%`;
  $("punch-live-text").textContent = !connected ? "手表未连接，先确认 ESP32 在广播"
    : phase === "count" ? "准备…听口令"
    : phase === "live" ? "出拳！只要一次大波动"
    : "点“开始挑战”，听口令出拳";
  if (!showLive && phase === "idle") {
    $("punch-live-num").textContent = "1.00";
    $("punch-live-bar").style.width = "0%";
  }

  if (last && phase !== "count") {
    if (last.t !== punchLastT) {
      const from = punchSeen ? Number($("punch-score").textContent) || 0 : 0;
      punchLastT = last.t;
      setPunchDial(last.score, last.tier,
        `峰值 ${Number(last.peak_g || 0).toFixed(1)} g · 冲量 ${Number(last.impulse || 0).toFixed(2)} g·s`);
      if (punchSeen) punchFlash(from, last.score);
      punchSeen = true;
    }
  } else if (!last && phase !== "count") {
    setPunchDial(null, "还没出拳", "峰值 — g · 冲量 — g·s");
  }

  const cards = [
    card("最佳成绩", stats.best == null ? "—" : `${stats.best}<small> 分</small>`,
      stats.tier ? `称号：${stats.tier.name}` : "还没有成绩"),
    card("今日最佳", stats.today_best == null ? "—" : `${stats.today_best}<small> 分</small>`,
      `今天打了 ${stats.today_count || 0} 拳`),
    card("平均力度", stats.average == null ? "—" : `${stats.average}<small> 分</small>`,
      `累计 ${stats.count || 0} 拳`),
  ].join("");
  const cardsBox = $("punch-cards");
  if (cardsBox.dataset.sig !== cards) {
    cardsBox.innerHTML = cards;
    cardsBox.dataset.sig = cards;
  }
  renderPunchBoard(board);
}

$("punch-arm").addEventListener("click", async () => {
  if (!api) return;
  if (punchPhase === "count") return punchCancelRound();
  if (punchPhase === "live") return punchCancelRound();
  await punchStartRound();
});

$("punch-clear").addEventListener("click", (e) => {
  if (!api) return;
  confirmAction("punch-clear", e.currentTarget, "再点一次确认清空", async () => {
    try {
      await api.punch_clear();
    } catch (err) {
      return notice("清空失败");
    }
    punchSignature = "";
    punchLastT = 0;
    punchRoundStart = 0;
    punchPhase = "idle";
    punchSeen = false;
    $("punch-arena").dataset.phase = "idle";
    renderPunch();
  });
});

async function renderPage() {
  if (!api) return;
  try {
    if (currentPage === "overview") await renderOverview();
    if (currentPage === "hr") await renderHr();
    if (currentPage === "sleep") await renderSleep();
    if (currentPage === "steps") await renderSteps();
    if (currentPage === "spo2") await renderSpo2();
    if (currentPage === "temp") await renderTemp();
    if (currentPage === "coin") renderCoin();
    if (currentPage === "punch") await renderPunch();
    if (currentPage === "watch-actions") {
      watchActionMappingSignature = "";
      renderWatchWorkspace();
    } else if (currentPage === "watch-record") {
      renderWatchWorkspace();
    }
  } catch (e) {
    console.error(e);
  }
}

(async () => {
  api = await ready();
  await poll();
  await loadDays();
  renderPage();
  setInterval(poll, 1000);
  // 拳击页要更快，才能看到实时挥速和出拳后的反馈。
  setInterval(() => { if (currentPage === "punch") renderPunch(); }, 350);
  // Refresh the day views when a sync finishes.
  let lastSync = state?.status.last_sync;
  setInterval(async () => {
    if (state && state.status.last_sync !== lastSync) {
      lastSync = state.status.last_sync;
      await loadDays();
      renderPage();
    }
  }, 2000);
  window.addEventListener("resize", () => { clearTimeout(renderPage.t); renderPage.t = setTimeout(renderPage, 150); });
})();

// ---- accelerometer lab ----
function renderTrial(t) {
  document.querySelectorAll("#trial-seg button").forEach((b) => b.classList.toggle("on", b.dataset.k === t.label));
  $("trial-count").textContent = t.saved ? `已保存 ${t.saved}`
    : t.label ? `正在记录：${t.label === "real" ? "真手势" : "误触动作"} · 真手势 ${t.real} 次 · 误触 ${t.false} 次` : "";
}
document.querySelectorAll("#trial-seg button").forEach((b) =>
  b.addEventListener("click", async () => renderTrial(await api.trial(b.dataset.k === "stop" ? null : b.dataset.k))));

const lab = { buf: [], last: 0, base: null, timer: null, rssi: [] };
const vlen = (v) => Math.hypot(v[0], v[1], v[2]);
const tiltDeg = (v, b) => {
  const c = (v[0] * b[0] + v[1] * b[1] + v[2] * b[2]) / (vlen(v) * vlen(b) || 1);
  return (Math.acos(Math.max(-1, Math.min(1, c))) * 180) / Math.PI;
};

async function labPoll() {
  if (currentPage !== "lab") return stopLab();
  const r = await api.lab_samples(lab.last);
  $("lab-conn").textContent = !r.connected ? "戒指未连接" : r.streaming ? "测试模式已开启" : "正在打开测试模式…";
  if (r.trial) renderTrial(r.trial);
  for (const s of r.samples) {
    lab.last = Math.max(lab.last, s[0]);
    lab.buf.push(s);
  }
  lab.rssi = r.rssi || [];
  renderRssi();
  const cut = Date.now() / 1000 - 30;
  lab.buf = lab.buf.filter((s) => s[0] >= cut);
  renderLab();
}

function renderLab() {
  const cur = lab.buf.at(-1);
  if (!cur) {
    $("lab-chart").innerHTML = '<div class="empty">等待戒指加速度数据…戒指未连接或测试模式未开启时这里不会有曲线</div>';
    return;
  }
  const v = cur.slice(1, 4);
  if (!lab.base) lab.base = v;
  $("lab-xyz").textContent = v.join(" / ");
  $("lab-g").textContent = (vlen(v) / 1024).toFixed(2);
  $("lab-tilt").textContent = tiltDeg(v, lab.base).toFixed(0);
  const dts = lab.buf.slice(1).map((s, i) => s[0] - lab.buf[i][0]);
  if (dts.length) {
    const avg = dts.reduce((a, b) => a + b, 0) / dts.length;
    $("lab-rate").textContent = `${(1 / avg).toFixed(2)} 次/秒`;
    $("lab-rate-sub").textContent = `间隔 ${avg.toFixed(2)} 秒（${Math.min(...dts).toFixed(2)}–${Math.max(...dts).toFixed(2)}），最近一个 ${(Date.now() / 1000 - cur[0]).toFixed(1)} 秒前`;
  }
  drawLabChart();
}

function drawLabChart() {
  const el = $("lab-chart");
  const w = el.clientWidth || 600, h = el.clientHeight || 220, pad = 30;
  const t1 = Date.now() / 1000, t0 = t1 - 30;
  const x = (t) => pad + ((t - t0) / 30) * (w - pad - 8);
  const y = (v) => h / 2 - (v / 1400) * (h / 2 - 12);  // raw axis values, about +-1.4 g
  const ya = (deg) => h - 8 - (deg / 180) * (h - 20);  // tilt 0..180
  const line = (pts, color) =>
    `<polyline fill="none" style="stroke:${color}" stroke-width="1.75" points="${pts.map(([t, v]) => `${x(t).toFixed(1)},${v.toFixed(1)}`).join(" ")}"/>`;
  const b = lab.base || [0, 0, 1];
  el.innerHTML = `<svg viewBox="0 0 ${w} ${h}">
    <line x1="${pad}" x2="${w}" y1="${h / 2}" y2="${h / 2}" stroke="var(--line)"/>
    ${line(lab.buf.map((s) => [s[0], y(s[1])]), "var(--accent)")}
    ${line(lab.buf.map((s) => [s[0], y(s[2])]), "var(--deep)")}
    ${line(lab.buf.map((s) => [s[0], y(s[3])]), "var(--blue)")}
    ${line(lab.buf.map((s) => [s[0], ya(tiltDeg(s.slice(1, 4), b))]), "var(--amber)")}
  </svg>`;
}

function startLab() {
  if (!lab.timer) lab.timer = setInterval(labPoll, 300);
}
function stopLab() {
  if (lab.timer && document.querySelector("#trial-seg button.on")) api.trial(null);  // leaving mid-experiment saves it
  clearInterval(lab.timer);
  lab.timer = null;
}

const STAGE_CLASS = { probing: "busy", recognized: "busy", blocked: "warn", done: "ok", failed: "bad" };
const OUTCOME_TEXT = {
  locked: "锁屏或熄屏", typing: "刚在打字", pointer: "刚动过鼠标", looking_away: "没在看屏幕", looking_down: "在低头看下面", airpods_down: "AirPods 判断你在低头",
  watch_motion: "手表未检测到明显转腕", hand_down: "像是在放下手", swing: "手在用力甩", unmapped: "这个姿态没设动作", no_music: "Mac 没在放音乐",
  wrong_app: "前台不是对应的软件", storm: "短时间信号太多", knob_exit: "退出音量调节",
  "unclear:ambiguous": "姿态在两个之间，分不清", "unclear:moving": "手还在动，读不准姿态",
};
function renderSideEyeStatus() {
  const seeing = state.status.sideeye_watching, air = state.status.airpods;
  const AIR = { ready: [true, "正在生效：AirPods 在判断"], learning: [false, "AirPods 已连接：看着屏幕动一下触控板就开始生效"],
    absent: [false, "现在没有生效：没戴支持头部追踪的 AirPods"], off: [false, "现在没有生效：手势已关闭"] };
  for (const el of document.querySelectorAll(".sideeye-status")) {
    let [on, text] = seeing ? [true, "正在生效：SideEye 在看"] : [false, "现在没有生效：SideEye 没有运行、已暂停，或没打开 Work with BS Ring"];
    if (el.dataset.kind === "air") [on, text] = AIR[air] || [false, "正在检查 AirPods…"];
    if (el.dataset.kind === "down" && air === "ready" && getSetting("ignore_airpods_down")) [on, text] = [true, "AirPods 正在判断，这条暂时让给它"];
    el.textContent = text;
    el.style.color = on ? "" : "var(--warn, #e0a030)";
  }
}

function renderGestureState() {
  renderSideEyeStatus();
  const ev = state?.status.gesture_event;
  const fresh = ev && Date.now() / 1000 - ev.t < 10;
  $("gesture-state").dataset.stage = fresh ? STAGE_CLASS[ev.stage] : "";
  $("gs-label").textContent = fresh ? ev.label : "没有检测到动作";
  $("gs-detail").textContent = fresh ? (OUTCOME_TEXT[ev.detail] || ev.detail) : "";
  $("gs-ago").textContent = fresh ? `${Math.max(0, Date.now() / 1000 - ev.t).toFixed(0)} 秒前` : "";
}

function renderRssi() {
  renderGestureState();
  const p = state?.status.presence;
  $("lab-rssi").textContent = p?.level ?? p?.rssi ?? "—";
  $("lab-rssi-sub").textContent = !p || p.rssi == null ? "还没收到信号"
    : p.baseline != null ? `在电脑前约 ${p.baseline} · 低于 ${p.threshold} 算离开` : `正在学在电脑前的信号（${p.learned}/10）`;
  const el = $("rssi-chart");
  const w = el.clientWidth || 600, h = el.clientHeight || 140, pad = 34;
  const t1 = Date.now() / 1000, t0 = t1 - 300;
  const x = (t) => pad + ((t - t0) / 300) * (w - pad - 8);
  const y = (v) => 8 + ((-40 - v) / 60) * (h - 24);  // -40..-100 dBm
  const hline = (v, color, label) => v == null ? "" :
    `<line x1="${pad}" x2="${w - 8}" y1="${y(v)}" y2="${y(v)}" style="stroke:${color}" stroke-dasharray="4 4"/>
     <g class="axis"><text x="${pad - 6}" y="${y(v) + 4}" text-anchor="end">${label}</text></g>`;
  const pts = lab.rssi.filter(([t]) => t >= t0);
  el.innerHTML = `<svg viewBox="0 0 ${w} ${h}">
    ${[-50, -70, -90].map((v) => `<line x1="${pad}" x2="${w - 8}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line-soft)"/>
      <g class="axis"><text x="${pad - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text></g>`).join("")}
    ${hline(p?.baseline, "var(--faint)", "")}
    ${hline(p?.threshold, "var(--warn)", "")}
    <polyline fill="none" style="stroke:var(--blue)" stroke-width="1.75"
      points="${pts.map(([t, v]) => `${x(t).toFixed(1)},${y(Math.max(-100, Math.min(-40, v))).toFixed(1)}`).join(" ")}"/>
  </svg>${pts.length ? "" : '<div class="empty">暂无蓝牙信号曲线</div>'}`;
}

$("lab-zero").addEventListener("click", () => (lab.base = lab.buf.at(-1)?.slice(1, 4) || lab.base));
document.querySelector('[data-page="lab"]').addEventListener("click", startLab);
