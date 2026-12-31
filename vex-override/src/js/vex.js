// 极简模块系统 + 启动器（SPEC 第 0 节：不用框架、不用打包工具）
// ---------------------------------------------------------------
// 为什么不用 ES 模块：队伍要求「双击 index.html 就能开、不联网、不上服务器」，而 file:// 协议下
// 浏览器会拦掉 ES 模块（模块请求的 origin 是 null，被 CORS 拒绝），经典脚本 <script src> 不受影响。
// 所以每个文件用 VEX.define('路径', [依赖], function () { ... return { 导出 }; }) 包一层，
// index.html 里按依赖顺序用普通 <script src> 加载。改完源码刷新页面即可，没有构建步骤。
//
// Worker 也靠它：file:// 下不能 new Worker('文件路径')，所以 physics.js 用 VEX.bundleSource()
// 把 Worker 要用的那些模块的工厂函数源码拼成一个 Blob URL（同一个函数换个上下文照样跑）。
//
// 注意：模块 id 就是文件路径（'js/robot.js'），VEX.req 会顺带检查「用到的模块写没写进依赖列表」。

(function () {
  'use strict';

  // 这段函数在页面里直接执行一次；拼 Worker 时会被 Function.prototype.toString() 放进 Blob 开头再执行一次
  function boot() {
    const VEX = self.VEX = self.VEX || {
      mods: Object.create(null),    // id → 工厂函数
      deps: Object.create(null),    // id → 依赖 id 列表
      cache: Object.create(null),   // id → 导出对象
      stack: [],                    // 正在执行的模块（环检测 + 依赖检查）
    };
    if (VEX.booted) return VEX;
    VEX.booted = true;

    VEX.define = function (id, deps, factory) {
      VEX.mods[id] = factory;
      VEX.deps[id] = deps || [];
    };

    VEX.req = function (id) {
      if (id in VEX.cache) return VEX.cache[id];
      const f = VEX.mods[id];
      if (!f) throw new Error('没有这个模块：' + id + '（检查 index.html 里的 <script> 加载顺序）');
      if (VEX.stack.indexOf(id) >= 0) throw new Error('模块循环引用：' + VEX.stack.join(' → ') + ' → ' + id);
      const caller = VEX.stack[VEX.stack.length - 1];
      if (caller && VEX.deps[caller].indexOf(id) < 0) {
        throw new Error(caller + ' 用到了 ' + id + '，但没写进它的依赖列表');
      }
      VEX.stack.push(id);
      const exp = f() || {};
      VEX.stack.pop();
      VEX.cache[id] = exp;
      return exp;
    };

    /** 入口 + 它的所有依赖，按依赖顺序（被依赖的在前） */
    VEX.closure = function (entry) {
      const seen = Object.create(null), out = [];
      (function walk(id) {
        if (seen[id]) return;
        seen[id] = true;
        const deps = VEX.deps[id];
        if (!deps) throw new Error('没有这个模块：' + id);
        for (let i = 0; i < deps.length; i++) walk(deps[i]);
        out.push(id);
      })(entry);
      return out;
    };

    /** 把入口要用到的模块拼成一个可以直接跑的经典脚本（Worker Blob 的内容） */
    VEX.bundleSource = function (entry) {
      const ids = VEX.closure(entry);
      let src = '(' + boot.toString() + ')();\n';
      for (let i = 0; i < ids.length; i++) {
        src += 'VEX.define(' + JSON.stringify(ids[i]) + ', ' + JSON.stringify(VEX.deps[ids[i]])
             + ', ' + VEX.mods[ids[i]].toString() + ');\n';
      }
      src += 'VEX.req(' + JSON.stringify(entry) + ');\n';
      return src;
    };

    return VEX;
  }

  self.VEX = boot();
})();
