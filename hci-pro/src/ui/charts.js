// Small dependency-free SVG charts (the app runs offline inside a WKWebView).
(() => {
const SVGNS = "http://www.w3.org/2000/svg";
const tooltip = () => document.getElementById("tooltip");

function el(tag, attrs = {}, parent) {
  const n = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
}

function hhmm(t) {
  const d = new Date(t * 1000);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function showTip(evt, html) {
  const tip = tooltip();
  tip.innerHTML = html;
  tip.style.display = "block";
  tip.style.left = `${evt.clientX + 12}px`;
  tip.style.top = `${evt.clientY - 28}px`;
}
const hideTip = () => (tooltip().style.display = "none");

function frame(container) {
  container.innerHTML = "";
  const w = container.clientWidth || 600;
  const h = container.clientHeight || 220;
  const svg = el("svg", { viewBox: `0 0 ${w} ${h}` }, container);
  return { svg, w, h, pad: { l: 38, r: 10, t: 10, b: 24 } };
}

function emptyChart(container, text) {
  container.innerHTML = `<div class="empty">${text}</div>`;
}

function timeAxis(svg, x, t0, t1, y, stepH = 3) {
  const axis = el("g", { class: "axis" }, svg);
  const start = new Date(t0 * 1000);
  start.setMinutes(0, 0, 0);
  for (let t = start.getTime() / 1000; t <= t1; t += 3600) {
    const d = new Date(t * 1000);
    if (t < t0 || d.getHours() % stepH) continue;
    const tx = el("text", { x: x(t), y, "text-anchor": "middle" }, axis);
    tx.textContent = `${d.getHours()}:00`;
  }
}

// points: [{t, v, lo, hi}]
function lineChart(container, { points, t0, t1, color = "var(--accent)", unit = "bpm", yCap = Infinity, step = 10, digits = 0 }) {
  if (!points.length) return emptyChart(container, "这一天没有数据");
  const { svg, w, h, pad } = frame(container);
  const lo = Math.min(...points.map((p) => p.lo ?? p.v));
  const hi = Math.max(...points.map((p) => p.hi ?? p.v));
  const yMin = Math.floor((lo - step / 2) / step) * step;
  const yMax = Math.min(yCap, Math.ceil((hi + step / 2) / step) * step);
  const x = (t) => pad.l + ((t - t0) / (t1 - t0)) * (w - pad.l - pad.r);
  const y = (v) => h - pad.b - ((v - yMin) / (yMax - yMin)) * (h - pad.t - pad.b);

  const grid = el("g", { class: "grid" }, svg);
  const axis = el("g", { class: "axis" }, svg);
  const ticks = Math.round((yMax - yMin) / step);
  for (let i = 0; i <= ticks; i++) {
    if (ticks > 8 && i % 2) continue;
    const v = yMin + i * step;
    el("line", { x1: pad.l, x2: w - pad.r, y1: y(v), y2: y(v) }, grid);
    el("text", { x: pad.l - 6, y: y(v) + 4, "text-anchor": "end" }, axis).textContent = v.toFixed(digits);
  }
  timeAxis(svg, x, t0, t1, h - 6);

  // Break the line where the ring was off for more than 90 minutes.
  const runs = [];
  for (const p of points) {
    const last = runs.at(-1);
    if (!last || p.t - last.at(-1).t > 90 * 60) runs.push([p]);
    else last.push(p);
  }
  for (const run of runs) {
    if (run[0].lo !== undefined) {
      const band = run.map((p) => `${x(p.t)},${y(p.hi)}`).concat(run.slice().reverse().map((p) => `${x(p.t)},${y(p.lo)}`));
      el("polygon", { points: band.join(" "), fill: color, "fill-opacity": 0.13 }, svg);
    }
    el("polyline", {
      points: run.map((p) => `${x(p.t)},${y(p.v)}`).join(" "),
      fill: "none", stroke: color, "stroke-width": 2, "stroke-linejoin": "round",
    }, svg);
  }
  for (const p of points) {
    const c = el("circle", { cx: x(p.t), cy: y(p.v), r: 3, fill: color }, svg);
    const hit = el("circle", { cx: x(p.t), cy: y(p.v), r: 9, fill: "transparent" }, svg);
    const range = p.lo !== undefined ? `（${p.lo}–${p.hi}）` : p.note ? `　${p.note}` : "";
    hit.addEventListener("mousemove", (e) => { c.setAttribute("r", 5); showTip(e, `${hhmm(p.t)}　${p.v.toFixed(digits)} ${unit}${range}`); });
    hit.addEventListener("mouseleave", () => { c.setAttribute("r", 3); hideTip(); });
  }
}

function barChart(container, { values, color = "var(--blue)", unit = "步" }) {
  if (!values.some((v) => v > 0)) return emptyChart(container, "这一天没有步数记录");
  const { svg, w, h, pad } = frame(container);
  const max = Math.max(...values);
  const step = Math.pow(10, Math.floor(Math.log10(max)));
  const yMax = Math.ceil(max / step) * step;
  const bw = (w - pad.l - pad.r) / values.length;
  const y = (v) => h - pad.b - (v / yMax) * (h - pad.t - pad.b);
  const grid = el("g", { class: "grid" }, svg);
  const axis = el("g", { class: "axis" }, svg);
  for (let i = 0; i <= 4; i++) {
    const v = (yMax / 4) * i;
    el("line", { x1: pad.l, x2: w - pad.r, y1: y(v), y2: y(v) }, grid);
    el("text", { x: pad.l - 6, y: y(v) + 4, "text-anchor": "end" }, axis).textContent = Math.round(v);
  }
  values.forEach((v, i) => {
    const bx = pad.l + i * bw;
    if (i % 3 === 0) el("text", { x: bx + bw / 2, y: h - 6, "text-anchor": "middle" }, axis).textContent = `${i}:00`;
    const r = el("rect", {
      x: bx + bw * 0.15, y: y(v), width: bw * 0.7, height: Math.max(0, y(0) - y(v)), rx: 3, fill: color,
    }, svg);
    r.addEventListener("mousemove", (e) => showTip(e, `${i}:00–${i + 1}:00　${v} ${unit}`));
    r.addEventListener("mouseleave", hideTip);
  });
}

const STAGES = {
  awake: { label: "清醒", color: "var(--awake)", row: 0 },
  light: { label: "浅睡", color: "var(--light)", row: 1 },
  deep: { label: "深睡", color: "var(--deep)", row: 2 },
};

function sleepChart(container, sleep) {
  if (!sleep) return emptyChart(container, "没有估算出这一晚的睡眠（可能戒指没戴，或数据还没同步）");
  const { svg, w, h, pad } = frame(container);
  pad.l = 46;
  const t0 = sleep.start, t1 = sleep.end;
  const x = (t) => pad.l + ((t - t0) / (t1 - t0)) * (w - pad.l - pad.r);
  const rowH = (h - pad.t - pad.b) / 3;
  const axis = el("g", { class: "axis" }, svg);
  const grid = el("g", { class: "grid" }, svg);
  for (const s of Object.values(STAGES)) {
    const cy = pad.t + rowH * s.row + rowH / 2;
    el("text", { x: pad.l - 8, y: cy + 4, "text-anchor": "end" }, axis).textContent = s.label;
    el("line", { x1: pad.l, x2: w - pad.r, y1: cy, y2: cy, "stroke-dasharray": "2 4" }, grid);
  }
  timeAxis(svg, x, t0, t1, h - 6, (t1 - t0) > 6 * 3600 ? 2 : 1);
  for (const [a, b, stage] of sleep.segments) {
    const s = STAGES[stage];
    const r = el("rect", {
      x: x(a), y: pad.t + rowH * s.row + 4, width: Math.max(1, x(b) - x(a)), height: rowH - 8, rx: 3, fill: s.color,
    }, svg);
    const mins = Math.round((b - a) / 60);
    r.addEventListener("mousemove", (e) => showTip(e, `${s.label}　${hhmm(a)}–${hhmm(b)}（${mins} 分钟）`));
    r.addEventListener("mouseleave", hideTip);
  }
}

// Trend on a 10-minute grid: Gaussian-weighted mean of the readings around each grid time (the
// ring measures every 15-30 minutes and single readings jump around), and the weighted spread as
// the band. Grid times with no reading within `reach` are dropped, so long gaps break the line.
function smoothSeries(points, sigma, reach = 2 * sigma, step = 600) {
  const out = [];
  const tA = Math.ceil(points[0].t / step) * step, tB = points.at(-1).t;
  const grid = [points[0].t];
  for (let t = tA; t < tB; t += step) grid.push(t);
  if (tB > points[0].t) grid.push(tB);
  for (const t of grid) {
    let sw = 0, sv = 0, near = Infinity;
    const ws = [];
    for (const p of points) {
      const d = p.t - t;
      near = Math.min(near, Math.abs(d));
      if (Math.abs(d) > 3 * sigma) continue;
      const wgt = Math.exp(-(d * d) / (2 * sigma * sigma));
      sw += wgt; sv += wgt * p.v; ws.push([wgt, p.v]);
    }
    if (near > reach || !sw) continue;
    const mean = sv / sw;
    const sd = Math.sqrt(ws.reduce((a, [wgt, v]) => a + wgt * (v - mean) ** 2, 0) / sw);
    out.push({ t, med: mean, lo: mean - sd, hi: mean + sd });
  }
  return out;
}

// Smooth path through points (Catmull-Rom as cubic Béziers), clamped so it never overshoots far.
function smoothPath(pts) {
  if (pts.length < 3) return "M" + pts.map((p) => `${p[0]},${p[1]}`).join(" L");
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${p2[0]},${p2[1]}`;
  }
  return d;
}

function splitRuns(points, gap) {
  const runs = [];
  for (const p of points) {
    const last = runs.at(-1);
    if (!last || p.t - last.at(-1).t > gap) runs.push([p]);
    else last.push(p);
  }
  return runs;
}

// Hover anywhere over the plot: a vertical guide snaps to the nearest reading.
function crosshair(svg, { x, y, pad, w, h, points, render, color }) {
  const guide = el("line", { y1: pad.t, y2: h - pad.b, class: "guide", visibility: "hidden" }, svg);
  const dot = el("circle", { r: 4.5, fill: color, stroke: "var(--surface)", "stroke-width": 2, visibility: "hidden" }, svg);
  const hit = el("rect", { x: pad.l, y: pad.t, width: w - pad.l - pad.r, height: h - pad.t - pad.b, fill: "transparent" }, svg);
  hit.addEventListener("mousemove", (e) => {
    const box = svg.getBoundingClientRect();
    const mx = ((e.clientX - box.left) / box.width) * w;
    const p = points.reduce((a, b) => (Math.abs(x(b.t) - mx) < Math.abs(x(a.t) - mx) ? b : a));
    guide.setAttribute("x1", x(p.t)); guide.setAttribute("x2", x(p.t));
    dot.setAttribute("cx", x(p.t)); dot.setAttribute("cy", y(p.v));
    guide.setAttribute("visibility", "visible"); dot.setAttribute("visibility", "visible");
    showTip(e, render(p));
  });
  hit.addEventListener("mouseleave", () => {
    guide.setAttribute("visibility", "hidden"); dot.setAttribute("visibility", "hidden"); hideTip();
  });
}

// points: [{t, v, lo, hi}] single measurements. shade: [[t0, t1, label]] e.g. the night's sleep.
function trendChart(container, { points, t0, t1, color = "var(--accent)", unit = "bpm", shade = [], sigma = 20 * 60 }) {
  if (!points.length) return emptyChart(container, "这段时间没有数据");
  const { svg, w, h, pad } = frame(container);
  const stats = smoothSeries(points, sigma, 50 * 60);
  const lo = Math.min(...stats.map((s) => s.lo), ...points.map((p) => p.v));
  const hi = Math.max(...stats.map((s) => s.hi), ...points.map((p) => p.v));
  const yMin = Math.floor((lo - 4) / 10) * 10, yMax = Math.ceil((hi + 4) / 10) * 10;
  const x = (t) => pad.l + ((t - t0) / (t1 - t0)) * (w - pad.l - pad.r);
  const y = (v) => h - pad.b - ((v - yMin) / (yMax - yMin)) * (h - pad.t - pad.b);

  for (const [a, b, label] of shade) {
    const xa = Math.max(pad.l, x(a)), xb = Math.min(w - pad.r, x(b));
    if (xb <= xa) continue;
    el("rect", { x: xa, y: pad.t, width: xb - xa, height: h - pad.t - pad.b, class: "shade" }, svg);
    if (xb - xa > 40) el("text", { x: xa + 6, y: pad.t + 13, class: "shade-label" }, svg).textContent = label;
  }
  const grid = el("g", { class: "grid" }, svg);
  const axis = el("g", { class: "axis" }, svg);
  const step = yMax - yMin > 60 ? 20 : 10;
  for (let v = yMin; v <= yMax; v += step) {
    el("line", { x1: pad.l, x2: w - pad.r, y1: y(v), y2: y(v) }, grid);
    el("text", { x: pad.l - 6, y: y(v) + 4, "text-anchor": "end" }, axis).textContent = v;
  }
  timeAxis(svg, x, t0, t1, h - 6, (t1 - t0) > 12 * 3600 ? 3 : (t1 - t0) > 5 * 3600 ? 2 : 1);

  const runs = splitRuns(stats, 11 * 60);
  for (const run of runs) {
    if (run.length > 1) {
      const top = run.map((s) => [x(s.t), y(s.hi)]), bottom = run.map((s) => [x(s.t), y(s.lo)]).reverse();
      const band = smoothPath(top) + " L" + smoothPath(bottom).slice(1) + " Z";
      el("path", { d: band, fill: color, "fill-opacity": 0.12, stroke: "none" }, svg);
    }
  }
  for (const p of points) el("circle", { cx: x(p.t), cy: y(p.v), r: 2, fill: color, "fill-opacity": 0.35 }, svg);
  for (const run of runs) {
    if (run.length === 1) el("circle", { cx: x(run[0].t), cy: y(run[0].med), r: 3, fill: color }, svg);
    else el("path", { d: smoothPath(run.map((s) => [x(s.t), y(s.med)])), fill: "none", stroke: color,
      "stroke-width": 2.5, "stroke-linecap": "round" }, svg);
  }
  crosshair(svg, { x, y, pad, w, h, points, color,
    render: (p) => `${hhmm(p.t)}　<b>${p.v}</b> ${unit}` + (p.lo !== undefined && p.lo !== p.hi ? `<span class="tip-sub">（这次测量 ${p.lo}–${p.hi}）</span>` : "") });
}

// Hypnogram: one track per stage, each period drawn on its stage's track and joined by thin
// steps, so the night reads left to right like the official app's chart.
function hypnogram(container, sleep) {
  if (!sleep) return emptyChart(container, "没有这一晚的睡眠记录（可能戒指没戴，或数据还没同步）");
  const { svg, w, h, pad } = frame(container);
  pad.l = 46;
  const t0 = sleep.start, t1 = sleep.end;
  const x = (t) => pad.l + ((t - t0) / (t1 - t0)) * (w - pad.l - pad.r);
  const rowH = (h - pad.t - pad.b) / 3;
  const cy = (stage) => pad.t + rowH * STAGES[stage].row + rowH / 2;
  const axis = el("g", { class: "axis" }, svg);
  const grid = el("g", { class: "grid" }, svg);
  for (const [k, s] of Object.entries(STAGES)) {
    el("text", { x: pad.l - 8, y: cy(k) + 4, "text-anchor": "end" }, axis).textContent = s.label;
    el("line", { x1: pad.l, x2: w - pad.r, y1: cy(k), y2: cy(k) }, grid);
  }
  timeAxis(svg, x, t0, t1, h - 6, (t1 - t0) > 6 * 3600 ? 2 : 1);
  const bar = Math.min(22, rowH * 0.62);
  sleep.segments.forEach(([a, b, stage], i) => {
    const next = sleep.segments[i + 1];
    if (next && next[0] === b) el("line", { x1: x(b), x2: x(b), y1: cy(stage), y2: cy(next[2]), class: "hyp-step" }, svg);
  });
  for (const [a, b, stage] of sleep.segments) {
    const s = STAGES[stage];
    const r = el("rect", { x: x(a), y: cy(stage) - bar / 2, width: Math.max(2, x(b) - x(a)), height: bar, rx: 4, fill: s.color }, svg);
    r.addEventListener("mousemove", (e) => showTip(e, `${s.label}　${hhmm(a)}–${hhmm(b)}<span class="tip-sub">（${Math.round((b - a) / 60)} 分钟）</span>`));
    r.addEventListener("mouseleave", hideTip);
  }
}

// Stacked bars, one per item: items [{label, sub, parts: [{v, color, name}]}], fmt(v) for labels.
function stackedBars(container, { items, fmt, empty = "没有数据" }) {
  if (!items.some((it) => it.parts.some((p) => p.v > 0))) return emptyChart(container, empty);
  const { svg, w, h, pad } = frame(container);
  pad.l = 10; pad.b = 34; pad.t = 22;
  const max = Math.max(...items.map((it) => it.parts.reduce((a, p) => a + p.v, 0)));
  const slot = (w - pad.l - pad.r) / items.length;
  const bw = Math.min(46, slot * 0.56);
  const y = (v) => h - pad.b - (v / max) * (h - pad.t - pad.b);
  const axis = el("g", { class: "axis" }, svg);
  items.forEach((it, i) => {
    const cx = pad.l + slot * i + slot / 2;
    let acc = 0;
    it.parts.forEach((p, j) => {
      if (!p.v) return;
      const top = y(acc + p.v), bottom = y(acc);
      const r = el("rect", { x: cx - bw / 2, y: top, width: bw, height: Math.max(0, bottom - top - (j ? 1.5 : 0)),
        rx: 3, fill: p.color, class: it.active ? "" : "dim" }, svg);
      r.addEventListener("mousemove", (e) => showTip(e, `${it.label}　${p.name} ${fmt(p.v)}`));
      r.addEventListener("mouseleave", hideTip);
      acc += p.v;
    });
    if (acc) el("text", { x: cx, y: y(acc) - 6, "text-anchor": "middle", class: "bar-total" }, svg).textContent = fmt(acc);
    el("text", { x: cx, y: h - 18, "text-anchor": "middle" }, axis).textContent = it.label;
    if (it.sub) el("text", { x: cx, y: h - 4, "text-anchor": "middle" }, axis).textContent = it.sub;
    if (it.onClick) {
      const hit = el("rect", { x: cx - slot / 2, y: pad.t, width: slot, height: h - pad.t, fill: "transparent", style: "cursor:pointer" }, svg);
      hit.addEventListener("click", it.onClick);
      svg.insertBefore(hit, svg.firstChild);
    }
  });
}

window.Charts = { lineChart, barChart, sleepChart, trendChart, hypnogram, stackedBars, hhmm, STAGES };
})();
