// 把整个模拟器打成一个 HTML 文件（发给别人双击就能开，互联网联机用邀请码，不需要服务器）
// 用法：node tools/build-single.mjs [输出路径]   默认 dist/VEX-Override-Sim.html
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.resolve(process.argv[2] || path.join(root, 'dist', 'VEX-Override-Sim.html'));
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const dataUri = (rel) => {
  const ext = path.extname(rel).slice(1).toLowerCase();
  const mime = ext === 'png' ? 'image/png' : ext === 'svg' ? 'image/svg+xml' : 'application/octet-stream';
  return `data:${mime};base64,${fs.readFileSync(path.join(root, rel)).toString('base64')}`;
};
// 内联脚本里出现 </script 或 <!-- 会提前结束 / 打乱 <script> 的解析
const safeJs = (src) => src.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');

let html = read('index.html');
let scripts = 0;

html = html.replace(/<link rel="stylesheet" href="([^"]+)">/g, (_, href) => {
  const css = read(href).replace(/url\((['"]?)([^)'"]+)\1\)/g, (m, q, u) => {
    if (/^(data:|https?:|#)/.test(u)) return m;
    return `url("${dataUri(path.join(path.dirname(href), u))}")`;
  });
  return `<style>\n${css}\n</style>`;
});
html = html.replace(/(<link rel="(?:icon|apple-touch-icon)"[^>]*href=")([^"]+)(")/g, (_, a, href, b) => a + dataUri(href) + b);
html = html.replace(/<script src="([^"]+)"><\/script>/g, (_, src) => {
  scripts++;
  return `<script>/* ${src} */\n${safeJs(read(src))}\n</script>`;
});
html = html.replace(/\s*<!-- 启动器（--auto-exit）[^\n]*\n\s*<script>if \(\/\^https\?[^\n]*<\/script>/, '');

const left = html.match(/(?:src|href)="(?!data:|#|https?:)[^"]+"/g);
if (left) throw new Error('还有没内联的外部文件：' + left.join(', '));

fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, html);
console.log(`${path.relative(root, out)}  ${(fs.statSync(out).size / 1048576).toFixed(1)} MB  ${scripts} 个脚本`);
