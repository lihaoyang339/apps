// 比赛状态机、计时（SPEC 8.2、8.3、12.3、12.4）
// ---------------------------------------------------------------
// 在物理 Worker 里按模拟时间运行：主线程卡顿不影响计时；暂停时计时器也暂停，慢动作时计时器同样变慢。
// 本模块是纯逻辑（不依赖 three / rapier）：越线、静止、计分这些要看物理世界的判定，由 Worker 通过 hooks 提供。
//
// 计时模式（8.2）：
//   PRE 赛前 → COUNTDOWN 倒计时 3 秒 → AUTON 自动 0:15 → GAP 间隔（3 秒 / 按键继续）→ DRIVER 手动 1:45
//   （最后 0:20 为 Endgame）→ 0:00 失能 → GRACE 宽限 5 秒（全部静止时提前结束）→ OVER 赛后总结
//   选了「没有自动」：倒计时后直接进入 DRIVER（跳过 8.2 的 2–4 步）。
// 无限训练（8.3）：FREE，没有时间限制，实时计分，Match Load 不限量。

// 依赖：js/physics.js
VEX.define("js/match.js", ["js/physics.js"], function () {
'use strict';
const { MATCH_FIELDS, MATCH_FLAG } = VEX.req("js/physics.js");

const PHASE = { PRE: 0, COUNTDOWN: 1, AUTON: 2, GAP: 3, DRIVER: 4, GRACE: 5, OVER: 6, FREE: 7 };
const PHASE_KEYS = ['pre', 'countdown', 'auton', 'gap', 'driver', 'grace', 'over', 'free'];

class MatchState {
  /**
   * @param timing  MATCH（field.config.js）
   * @param setup   { mode: 'timed'|'free', auton: bool, alliance, ... }
   * @param hooks   { onPhase(phase, prev), autonEnd() → result, matchEnd() → result, allStill() → bool }
   * @param opts    { waitForContinue: bool }（8.2 第 4 步「按键继续」开关）
   */
  constructor(timing, setup, hooks, opts = {}) {
    this.setup = setup;
    this.hooks = hooks;
    this.timed = setup.mode !== 'free';
    // Skills（'driver' | 'auton'）：倒计时后只有一段 1:00（自动 Skills 全程自动，手动 Skills 全程手动），没有间隔、Endgame、Auto Bonus
    this.skills = this.timed && (setup.skills === 'driver' || setup.skills === 'auton') ? setup.skills : null;
    this.T = this.skills ? { ...timing, auton: timing.skills || 60, driver: timing.skills || 60, endgame: 0 } : timing;
    this.autonOn = this.skills ? this.skills === 'auton' : !!setup.auton;
    this.waitForContinue = !!opts.waitForContinue;
    this.phase = this.timed ? PHASE.PRE : PHASE.FREE;
    this.t = 0;                         // 当前阶段已经过的模拟时间
    this.elapsed = 0;                   // 无限训练：总时间
    this.violation = { red: false, blue: false };
    this.endgame = false;
    this.heightWarn = false;
    this.autonResult = null;            // 自动阶段结束时的正式结算（Auto Bonus、AWP）
    this.finalResult = null;            // 比赛结束时的正式结算
  }

  /** 按「开始」（8.2 第 1 步） */
  start() {
    if (this.phase === PHASE.PRE) this._enter(PHASE.COUNTDOWN);
  }

  /** 「按键继续」（8.2 第 4 步） */
  pressContinue() {
    if (this.phase === PHASE.GAP && this.waitForContinue) this._enter(PHASE.DRIVER);
  }

  /** 每个物理步调用 */
  step(dt) {
    const T = this.T;
    switch (this.phase) {
      case PHASE.FREE:
        this.elapsed += dt;
        break;
      case PHASE.COUNTDOWN:
        this.t += dt;
        if (this.t >= T.countdown) this._enter(this.autonOn ? PHASE.AUTON : PHASE.DRIVER);
        break;
      case PHASE.AUTON:
        this.t += dt;
        if (this.t >= T.auton && this.skills) this._enter(PHASE.GRACE);   // 自动 Skills：1:00 到了直接结束
        else if (this.t >= T.auton) {
          this.autonResult = this.hooks.autonEnd();        // 3. 自动结束：立即结算 Auto Bonus 和 AWP
          this._enter(PHASE.GAP);
        }
        break;
      case PHASE.GAP:
        this.t += dt;
        if (!this.waitForContinue && this.t >= T.gap) this._enter(PHASE.DRIVER);
        break;
      case PHASE.DRIVER:
        this.t += dt;
        this.endgame = T.endgame > 0 && T.driver - this.t <= T.endgame;
        if (this.t >= T.driver) this._enter(PHASE.GRACE);   // 7. 0:00 车立即失能
        break;
      case PHASE.GRACE:
        this.t += dt;
        // 8. 5 秒到或全部静止（以先到为准）→ 锁定最终状态并计分
        if (this.t >= T.grace || (this.t > 0.25 && this.hooks.allStill())) {
          this.finalResult = this.hooks.matchEnd();
          this._enter(PHASE.OVER);
        }
        break;
      default:
        break;
    }
  }

  _enter(p) {
    const prev = this.phase;
    this.phase = p;
    this.t = 0;
    if (p !== PHASE.DRIVER) this.endgame = false;
    if (p !== PHASE.DRIVER) this.heightWarn = false;
    if (this.hooks.onPhase) this.hooks.onPhase(p, prev);
  }

  /** 手动操控是否有效（自动阶段锁定全部手动输入） */
  manualAllowed() { return this.phase === PHASE.DRIVER || this.phase === PHASE.FREE; }
  /** 车是否上电（自动阶段由自动程序控制；间隔、0:00 之后失能） */
  robotEnabled() { return this.phase === PHASE.AUTON || this.phase === PHASE.DRIVER || this.phase === PHASE.FREE; }
  /** Match Load：计时模式只在手动阶段可用；无限训练随时可用（第 11 节） */
  loadAllowed() { return this.phase === PHASE.DRIVER || this.phase === PHASE.FREE || (!!this.skills && this.phase === PHASE.AUTON); }   // Skills 整局都能装（RSC2.4）
  inAuton() { return this.phase === PHASE.AUTON; }

  /** 计时器显示的秒数 */
  clock() {
    const T = this.T;
    switch (this.phase) {
      case PHASE.PRE: return this.autonOn ? T.auton : T.driver;
      case PHASE.COUNTDOWN: return Math.max(0, T.countdown - this.t);
      case PHASE.AUTON: return Math.max(0, T.auton - this.t);
      case PHASE.GAP: return T.driver;
      case PHASE.DRIVER: return Math.max(0, T.driver - this.t);
      case PHASE.GRACE: return Math.max(0, T.grace - this.t);
      case PHASE.FREE: return this.elapsed;
      default: return 0;
    }
  }

  /** 写入快照头部的比赛状态块 */
  writeHeader(f, o) {
    f[o + MATCH_FIELDS.PHASE] = this.phase;
    f[o + MATCH_FIELDS.CLOCK] = this.clock();
    f[o + MATCH_FIELDS.MODE] = this.timed ? 0 : 1;
    let fl = 0;
    if (this.violation.red) fl |= MATCH_FLAG.VIOL_RED;
    if (this.violation.blue) fl |= MATCH_FLAG.VIOL_BLUE;
    if (this.endgame) fl |= MATCH_FLAG.ENDGAME;
    if (this.heightWarn) fl |= MATCH_FLAG.HEIGHT_WARN;
    if (this.phase === PHASE.GAP && this.waitForContinue) fl |= MATCH_FLAG.WAIT_CONTINUE;
    if (this.autonOn) fl |= MATCH_FLAG.AUTON_ON;
    if (this.skills) fl |= MATCH_FLAG.SKILLS;
    f[o + MATCH_FIELDS.FLAGS] = fl;
  }
}
return { PHASE, PHASE_KEYS, MatchState };
});
