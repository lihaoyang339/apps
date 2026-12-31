// 字符影院 · 实时字符渲染（WebGL2）
// 原理同终端版：每格上下 2 个像素 → 查 256×256 表挑字符；满字符模式直接画上下两色。
'use strict';

const VS = `#version 300 es
in vec2 p; out vec2 uv;
void main(){ uv = vec2(p.x*0.5+0.5, 0.5-p.y*0.5); gl_Position = vec4(p,0.,1.); }`;

const FS = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform sampler2D uSrc, uLut, uAtlas;
uniform vec2 uGrid;          // 列, 行
uniform int uMode;           // 0 字符, 1 满字符
uniform int uColor;          // 0 黑白, 1 彩色, 2 主题
uniform vec3 uFg, uBg;
uniform float uBright, uContrast, uGamma, uInvert, uGlyphs;
vec3 adj(vec3 c){
  c = clamp((c-0.5)*uContrast + 0.5 + uBright, 0., 1.);
  c = pow(c, vec3(uGamma));
  return mix(c, 1.-c, uInvert);
}
float lum(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
void main(){
  vec2 g = uv * uGrid;
  vec2 cell = floor(g); vec2 f = fract(g);
  vec2 px = vec2(uGrid.x, uGrid.y*2.);
  vec3 ct = adj(texture(uSrc, (vec2(cell.x, cell.y*2.) + 0.5)/px).rgb);
  vec3 cb = adj(texture(uSrc, (vec2(cell.x, cell.y*2.+1.) + 0.5)/px).rgb);
  vec3 bg = uColor==2 ? uBg : vec3(0.02, 0.024, 0.03);
  if (uMode == 1) {
    vec3 c = f.y < 0.5 ? ct : cb;
    float l = lum(c);
    if (uColor == 0) c = vec3(l);
    else if (uColor == 2) c = mix(uBg, uFg, l);
    o = vec4(c, 1.);
    return;
  }
  float lt = floor(lum(ct)*255.+0.5), lb = floor(lum(cb)*255.+0.5);
  float idx = texture(uLut, (vec2(lb, lt)+0.5)/256.).r * 255. - 32.;
  float a = texture(uAtlas, vec2((idx + f.x)/uGlyphs, f.y)).a;
  vec3 fg;
  if (uColor == 0) fg = vec3(0.94);
  else if (uColor == 2) fg = uFg;
  else { vec3 m = (ct+cb)*0.5; fg = m / max(max(m.r, m.g), max(m.b, 1e-4)); }
  o = vec4(mix(bg, fg, a), 1.);
}`;

class AsciiRenderer {
  constructor(canvas, lutBytes) {
    this.canvas = canvas;
    const gl = this.gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true, premultipliedAlpha: false });
    if (!gl) throw new Error('WebGL2 不可用');
    const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x);
      if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
    const pr = this.pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(pr); gl.useProgram(pr);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    this.u = {};
    for (const n of ['uSrc', 'uLut', 'uAtlas', 'uGrid', 'uMode', 'uColor', 'uFg', 'uBg', 'uBright', 'uContrast', 'uGamma', 'uInvert', 'uGlyphs'])
      this.u[n] = gl.getUniformLocation(pr, n);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.lut = lutBytes;
    this.tSrc = this._tex(0, gl.NEAREST);
    this.tLut = this._tex(1, gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 256, 256, 0, gl.RED, gl.UNSIGNED_BYTE, lutBytes);
    this.tAtlas = this._tex(2, gl.LINEAR);
    this._buildAtlas();
    gl.uniform1i(this.u.uSrc, 0); gl.uniform1i(this.u.uLut, 1); gl.uniform1i(this.u.uAtlas, 2);
    // 采样画布：cols × rows*2 像素
    this.src = document.createElement('canvas');
    this.sctx = this.src.getContext('2d', { willReadFrequently: true });
  }
  _tex(unit, filter) {
    const gl = this.gl, t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  _buildAtlas() {
    // 95 个可打印 ASCII 字符横排成一张图集（白字透明底）
    const gw = 32, gh = 64, n = 95;
    const c = document.createElement('canvas'); c.width = gw * n; c.height = gh;
    const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = `500 ${Math.round(gh * 0.74)}px Menlo, "SF Mono", "DejaVu Sans Mono", monospace`;
    for (let i = 0; i < n; i++) x.fillText(String.fromCharCode(32 + i), i * gw + gw / 2, gh * 0.53);
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.tAtlas);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    this.glyphs = n;
  }
  // 网格尺寸：终端格子约 1:2，所以 行 = 列 × 高/宽 / 2
  grid(cols, aspect) {
    const pxh = Math.max(2, Math.round(cols / aspect / 2) * 2);
    return { cols, rows: pxh / 2, pxh };
  }
  // drawSource(ctx, w, h) 把一帧画进采样画布
  render(drawSource, aspect, s) {
    const { cols, rows, pxh } = this.grid(s.cols, aspect);
    if (this.src.width !== cols || this.src.height !== pxh) { this.src.width = cols; this.src.height = pxh; }
    this.sctx.imageSmoothingEnabled = true; this.sctx.imageSmoothingQuality = 'high';
    drawSource(this.sctx, cols, pxh);
    const gl = this.gl, cv = this.canvas;
    gl.viewport(0, 0, cv.width, cv.height);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tSrc);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.src);
    const th = s.themeColors || { fg: [92, 255, 150], bg: [2, 14, 7] };
    gl.uniform2f(this.u.uGrid, cols, rows);
    gl.uniform1i(this.u.uMode, s.mode === 'full' ? 1 : 0);
    gl.uniform1i(this.u.uColor, s.color === 'mono' ? 0 : s.color === 'color' ? 1 : 2);
    gl.uniform3f(this.u.uFg, th.fg[0] / 255, th.fg[1] / 255, th.fg[2] / 255);
    gl.uniform3f(this.u.uBg, th.bg[0] / 255, th.bg[1] / 255, th.bg[2] / 255);
    gl.uniform1f(this.u.uBright, s.brightness); gl.uniform1f(this.u.uContrast, s.contrast);
    gl.uniform1f(this.u.uGamma, s.gamma); gl.uniform1f(this.u.uInvert, s.invert ? 1 : 0);
    gl.uniform1f(this.u.uGlyphs, this.glyphs);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return { cols, rows };
  }
  // 当前帧转成纯文本（复制用）
  frameText(s) {
    const { width: w, height: h } = this.src;
    const d = this.sctx.getImageData(0, 0, w, h).data;
    const adj = (v) => { let x = (v / 255 - 0.5) * s.contrast + 0.5 + s.brightness; x = Math.min(1, Math.max(0, x)); x = Math.pow(x, s.gamma); return s.invert ? 1 - x : x; };
    const L = (i) => 0.2126 * adj(d[i]) + 0.7152 * adj(d[i + 1]) + 0.0722 * adj(d[i + 2]);
    const lines = [];
    for (let y = 0; y + 1 < h; y += 2) {
      let s2 = '';
      for (let x = 0; x < w; x++) {
        const t = Math.round(L((y * w + x) * 4) * 255), b = Math.round(L(((y + 1) * w + x) * 4) * 255);
        s2 += String.fromCharCode(this.lut[(t << 8) | b]);
      }
      lines.push(s2.replace(/\s+$/, ''));
    }
    return lines.join('\n');
  }
}

// 没有 WebGL2 时的备用渲染（CPU + Canvas2D），效果相同，只是更吃 CPU
class AsciiRenderer2D {
  constructor(canvas, lutBytes) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d'); this.lut = lutBytes;
    this.src = document.createElement('canvas');
    this.sctx = this.src.getContext('2d', { willReadFrequently: true });
    this.px = document.createElement('canvas'); this.pctx = this.px.getContext('2d');
  }
  grid(cols, aspect) { return AsciiRenderer.prototype.grid.call(this, cols, aspect); }
  frameText(s) { return AsciiRenderer.prototype.frameText.call(this, s); }
  render(drawSource, aspect, s) {
    const { cols, rows, pxh } = this.grid(s.cols, aspect);
    if (this.src.width !== cols || this.src.height !== pxh) { this.src.width = cols; this.src.height = pxh; }
    this.sctx.imageSmoothingEnabled = true; this.sctx.imageSmoothingQuality = 'high';
    drawSource(this.sctx, cols, pxh);
    const img = this.sctx.getImageData(0, 0, cols, pxh), d = img.data;
    const adj = new Float32Array(256);
    for (let v = 0; v < 256; v++) { let x = (v / 255 - 0.5) * s.contrast + 0.5 + s.brightness; x = Math.min(1, Math.max(0, x)); x = Math.pow(x, s.gamma); adj[v] = s.invert ? 1 - x : x; }
    const th = s.themeColors, cv = this.canvas, c = this.ctx, W = cv.width, H = cv.height;
    const bg = s.color === 'theme' ? th.bg : [5, 6, 8];
    if (s.mode === 'full') {
      for (let i = 0; i < d.length; i += 4) {
        let r = adj[d[i]], g = adj[d[i + 1]], b = adj[d[i + 2]];
        const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        if (s.color === 'mono') r = g = b = l;
        else if (s.color === 'theme') { r = (th.bg[0] + (th.fg[0] - th.bg[0]) * l) / 255; g = (th.bg[1] + (th.fg[1] - th.bg[1]) * l) / 255; b = (th.bg[2] + (th.fg[2] - th.bg[2]) * l) / 255; }
        d[i] = r * 255; d[i + 1] = g * 255; d[i + 2] = b * 255; d[i + 3] = 255;
      }
      if (this.px.width !== cols || this.px.height !== pxh) { this.px.width = cols; this.px.height = pxh; }
      this.pctx.putImageData(img, 0, 0);
      c.imageSmoothingEnabled = false; c.drawImage(this.px, 0, 0, W, H);
      return { cols, rows };
    }
    c.fillStyle = `rgb(${bg})`; c.fillRect(0, 0, W, H);
    const cw = W / cols, ch = H / rows;
    c.font = `500 ${ch * 0.86}px Menlo, "SF Mono", "DejaVu Sans Mono", monospace`;
    c.textBaseline = 'middle';
    const L = (i) => 0.2126 * adj[d[i]] + 0.7152 * adj[d[i + 1]] + 0.0722 * adj[d[i + 2]];
    for (let y = 0; y < rows; y++) {
      const ty = (2 * y) * cols * 4, by = (2 * y + 1) * cols * 4, cy = (y + 0.53) * ch;
      if (s.color !== 'color') {
        let line = '';
        for (let x = 0; x < cols; x++) line += String.fromCharCode(this.lut[(Math.round(L(ty + x * 4) * 255) << 8) | Math.round(L(by + x * 4) * 255)]);
        c.fillStyle = s.color === 'theme' ? `rgb(${th.fg})` : '#eee';
        c.textAlign = 'left';
        // 逐字符放置，保证和网格对齐
        for (let x = 0; x < cols; x++) { const k = line[x]; if (k !== ' ') c.fillText(k, x * cw, cy); }
      } else {
        for (let x = 0; x < cols; x++) {
          const a = ty + x * 4, b = by + x * 4;
          const code = this.lut[(Math.round(L(a) * 255) << 8) | Math.round(L(b) * 255)];
          if (code === 32) continue;
          const r = (adj[d[a]] + adj[d[b]]) / 2, g = (adj[d[a + 1]] + adj[d[b + 1]]) / 2, bl = (adj[d[a + 2]] + adj[d[b + 2]]) / 2;
          const m = Math.max(r, g, bl, 1e-4);
          c.fillStyle = `rgb(${r / m * 255 | 0},${g / m * 255 | 0},${bl / m * 255 | 0})`;
          c.fillText(String.fromCharCode(code), x * cw, cy);
        }
      }
    }
    return { cols, rows };
  }
}
window.AsciiRenderer = AsciiRenderer;
window.AsciiRenderer2D = AsciiRenderer2D;
