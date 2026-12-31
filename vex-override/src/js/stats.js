// 本场统计（SPEC 15.2 的一部分）：计时模式结束后的记分界面里显示
// ---------------------------------------------------------------
// 纯逻辑（不依赖 three / rapier / DOM）：在物理 Worker 里按模拟时间记录，比赛结束时汇总，随 matchResult 发给主线程。
//   - 放入次数：松手后吸附进 Goal 的次数（一次可以是 1 Pin、1 Cup 或 Pin + Cup）；
//   - 平均每次放入间隔：相邻两次放入之间的用时（第一次从该阶段开始算起；自动、手动阶段分开算）；
//   - 抓取 → 放入平均用时：从钩爪抓起到吸附进 Goal；
//   - Toggle 翻转次数：Toggle 停稳后的颜色和上一次停稳的颜色不同，算翻了一次（只算自动 / 手动阶段里的）；
//   - 每分钟得分：本方总分 ÷ 自动 + 手动阶段的时长。
// 历史最高分存在主线程（localStorage），不在这里。

// 依赖：（无）
VEX.define("js/stats.js", [], function () {
'use strict';

class MatchStats {
  /**
   * @param alliance 本方颜色 'red' | 'blue'
   * @param toggleIds Toggle 编号列表；initialColor：开局颜色（用来判断第一次翻转）
   */
  constructor(alliance, toggleIds, initialColor) {
    this.alliance = alliance;
    this.scoring = false;        // 当前是否计入（自动 / 手动阶段，以及 0:00 后的宽限期里落下来的放入）
    this.timing = false;         // 当前是否计时（自动 / 手动阶段）
    this.lastT = 0;              // 上一次放入（或阶段开始）的时刻
    this.activeTime = 0;
    this.placements = [];        // { t, goal, pins, cups, carry, cycle }
    this.grabs = 0;
    this.toggleFlips = 0;
    this.toggleFlipsOwn = 0;
    this.toggleLast = {};
    for (const id of toggleIds || []) this.toggleLast[id] = initialColor || null;
  }

  /** 进入新阶段。timing：这一阶段是否计时（自动 / 手动）；scoring：是否计入放入 / 翻转；t：模拟时间 */
  phase(timing, scoring, t) {
    if (timing) this.lastT = t;              // 每个计时阶段的第一次放入从阶段开始算
    this.timing = timing;
    this.scoring = scoring;
  }

  step(dt) { if (this.timing) this.activeTime += dt; }

  grab() { if (this.scoring) this.grabs++; }

  /** 一次放入：els = 这次吸附进去的元素（{ kind }），carry = 抓取到放入的秒数（不知道就是 null） */
  placed(t, goal, els, carry) {
    if (!this.scoring) return;
    let pins = 0, cups = 0;
    for (const e of els) { if (e.kind === 'pin') pins++; else cups++; }
    this.placements.push({ t, goal, pins, cups, carry, cycle: t - this.lastT });
    this.lastT = t;
  }

  /** Toggle 停稳后的状态变化（state = null 表示没停稳 / 被车碰着） */
  toggle(id, state) {
    if (!state) return;
    const prev = this.toggleLast[id];
    this.toggleLast[id] = state;
    if (!this.scoring || prev === state) return;
    this.toggleFlips++;
    if (state === this.alliance) this.toggleFlipsOwn++;
  }

  /** 汇总。ownTotal：本方最终总分（含 Auto Bonus） */
  summary(ownTotal) {
    const P = this.placements;
    const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
    const cycles = P.map((p) => p.cycle);
    const carries = P.filter((p) => p.carry !== null && p.carry !== undefined).map((p) => p.carry);
    const minutes = this.activeTime / 60;
    return {
      placements: P.length,
      pins: P.reduce((n, p) => n + p.pins, 0),
      cups: P.reduce((n, p) => n + p.cups, 0),
      avgCycle: mean(cycles),
      bestCycle: cycles.length ? Math.min(...cycles) : null,
      avgCarry: mean(carries),
      grabs: this.grabs,
      toggleFlips: this.toggleFlips,
      toggleFlipsOwn: this.toggleFlipsOwn,
      activeTime: this.activeTime,
      ptsPerMin: minutes > 0 ? ownTotal / minutes : null,
    };
  }
}

return { MatchStats };
});
