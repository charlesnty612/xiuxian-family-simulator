import type { RandomSource } from "./random.js";
import { mathRandomSource } from "./random.js";
import type { BaseState } from "./types.js";

/**
 * 确定性日/月/年时钟（P0 基座）。
 *
 * 时间模型（报告 §7.1）：按天推进，30 天为一月，12 月为一年（第 13 月进位年）。
 * 每日步长由可注入的 DayStepProvider 给出（厘秒即 0.01s 单位）：
 * 一天的真实毫秒数 = stepCs * 10 / speedMultiplier。
 * 原作默认步长随存活人数查 lz_numcd 表（0.15–0.43 秒/天）。
 * 集成后默认由 configRuntime 的 NumcdDayStepProvider 提供真实 20 档（见 defaultDayStepProvider 注），
 * 本文件的 LinearDayStepProvider 仅作未注入时的保底，注入入口仍为 options.dayStepProvider。
 *
 * 暂停语义对齐原作三标志（任一为真即停表）：手动停表 stopGame、
 * 强制停表 timeStop、引导停表 yindaoStop —— 本时钟以暂停原因集合表达，
 * 集合非空即暂停；resume 只移除指定原因，不误放其他窗口的暂停。
 * 加速语义：原作 qTime>0 时“等效两倍”，本时钟以 speedMultiplier 表达，
 * setAccelerated(true) 即设为 FAST_SPEED_MULTIPLIER。
 */

export const DAYS_PER_MONTH = 30;
export const MONTHS_PER_YEAR = 12;
/** 原作基础 tick 为 0.01 秒；步长以厘秒计价，故 1cs = 10ms。 */
export const CS_TO_MS = 10;
/** 加速倍率：原作 qTime 加速等效两倍。 */
export const FAST_SPEED_MULTIPLIER = 2;

export interface GameDate {
  year: number;
  month: number;
  day: number;
}

export type DayStepContext = GameDate & { aliveCount: number };

/** 日步长表提供者：给定时点的人数与日期，返回一天的厘秒步长（>0）。 */
export interface DayStepProvider {
  dayStepCentiseconds(ctx: DayStepContext): number;
}

/**
 * P0 fallback 步长：仅用报告已证区间端点（1–5 人 15cs，96 人以上 43cs）
 * 线性插值；真实 20 档以生成数据注入为准，此处不冒充原表。
 */
export class LinearDayStepProvider implements DayStepProvider {
  dayStepCentiseconds(ctx: DayStepContext): number {
    const alive = Math.max(1, Math.floor(ctx.aliveCount) || 1);
    if (alive <= 5) return 15;
    if (alive >= 96) return 43;
    return Math.round(15 + ((alive - 5) / 91) * 28);
  }
}

/**
 * 默认步长（集成后）：真实 lz_numcd 20 档（NumcdDayStepProvider）。
 * 此处经动态注册避免 clock -> configRuntime 的循环依赖别名问题：
 * configRuntime 在模块加载后调用 setDefaultDayStepProvider 覆盖本值；
 * 未覆盖时回退线性插值（仅保底，不冒充原表）。
 */
export let defaultDayStepProvider: DayStepProvider = new LinearDayStepProvider();
export function setDefaultDayStepProvider(p: DayStepProvider): void { defaultDayStepProvider = p; }

export type PauseReason = "manual" | "timeStop" | "guide";

export interface ClockEvents {
  onDay?: (date: GameDate) => void;
  onMonthEnd?: (ended: GameDate) => void;
  onYearEnd?: (ended: GameDate) => void;
}

export interface ClockOptions {
  date?: GameDate;
  dayStepProvider?: DayStepProvider;
  aliveCount?: number | (() => number);
  rng?: RandomSource;
  /** 每次进位新的一天消耗一次随机数时调用（供上层做确定性日 roll）。 */
  onDailyRoll?: (roll: number, date: GameDate) => void;
  events?: ClockEvents;
}

/** 纯函数：date 前进 n 天后的日期（不触发事件回调）。 */
export function advanceDate(date: GameDate, days: number): GameDate {
  let { year, month, day } = date;
  let remain = Math.max(0, Math.floor(days));
  while (remain > 0) {
    const step = Math.min(remain, DAYS_PER_MONTH - day + 1);
    day += step;
    remain -= step;
    if (day > DAYS_PER_MONTH) {
      day -= DAYS_PER_MONTH;
      month += 1;
      if (month > MONTHS_PER_YEAR) {
        month = 1;
        year += 1;
      }
    }
  }
  return { year, month, day };
}

export class GameClock {
  private date: GameDate;
  private accumulatorMs = 0;
  private readonly pauseReasons = new Set<PauseReason>();
  private speedMultiplier = 1;
  private readonly dayStepProvider: DayStepProvider;
  private readonly aliveCountSource: () => number;
  private readonly rng: RandomSource;
  private readonly onDailyRoll?: (roll: number, date: GameDate) => void;
  private readonly events: ClockEvents;

  constructor(options: ClockOptions = {}) {
    this.date = normalizeDate(options.date ?? { year: 1, month: 1, day: 1 });
    this.dayStepProvider = options.dayStepProvider ?? defaultDayStepProvider;
    const alive = options.aliveCount ?? 1;
    this.aliveCountSource = typeof alive === "function" ? alive : () => alive;
    this.rng = options.rng ?? mathRandomSource;
    this.onDailyRoll = options.onDailyRoll;
    this.events = options.events ?? {};
  }

  getDate(): GameDate {
    return { ...this.date };
  }

  /** 读档恢复：直接以存档日期覆盖（并清零未满一天的累积片段时间）。 */
  restore(date: GameDate): void {
    this.date = normalizeDate(date);
    this.accumulatorMs = 0;
  }

  /** 与存档 base 子集互转：恢复走 fromBase，推进后用 syncToBase 写回。 */
  static fromBase(base: Pick<BaseState, "year" | "month" | "day">, options: ClockOptions = {}): GameClock {
    return new GameClock({ ...options, date: { year: base.year, month: base.month, day: base.day } });
  }

  syncToBase(base: Pick<BaseState, "year" | "month" | "day">): void {
    base.year = this.date.year;
    base.month = this.date.month;
    base.day = this.date.day;
  }

  // ---- 暂停/继续 ----
  pause(reason: PauseReason = "manual"): void {
    this.pauseReasons.add(reason);
  }

  resume(reason: PauseReason = "manual"): void {
    this.pauseReasons.delete(reason);
  }

  togglePause(reason: PauseReason = "manual"): boolean {
    if (this.pauseReasons.has(reason)) this.pauseReasons.delete(reason);
    else this.pauseReasons.add(reason);
    return this.isPaused();
  }

  isPaused(): boolean {
    return this.pauseReasons.size > 0;
  }

  getPauseReasons(): readonly PauseReason[] {
    return [...this.pauseReasons];
  }

  // ---- 加速 ----
  setSpeedMultiplier(multiplier: number): void {
    this.speedMultiplier = multiplier > 0 ? multiplier : 1;
  }

  getSpeedMultiplier(): number {
    return this.speedMultiplier;
  }

  setAccelerated(on: boolean): void {
    this.speedMultiplier = on ? FAST_SPEED_MULTIPLIER : 1;
  }

  isAccelerated(): boolean {
    return this.speedMultiplier > 1;
  }

  /** 当前一天的步长（厘秒）与折算毫秒，两次调用对同一时点定义稳定。 */
  currentDayStepCentiseconds(): number {
    const cs = this.dayStepProvider.dayStepCentiseconds({
      ...this.date,
      aliveCount: this.aliveCountSource(),
    });
    return cs > 0 ? cs : 1;
  }

  currentDayIntervalMs(): number {
    return (this.currentDayStepCentiseconds() * CS_TO_MS) / this.speedMultiplier;
  }

  /**
   * 推进流逝时间 dtMs（毫秒）：未暂停时按当前步长折算进位天数。
   * 返回本次实际推进的天数。暂停时累积片段时间不前进。
   */
  tick(dtMs: number): number {
    if (this.isPaused() || dtMs <= 0) return 0;
    this.accumulatorMs += dtMs;
    let advanced = 0;
    for (;;) {
      const interval = this.currentDayIntervalMs();
      if (this.accumulatorMs < interval) break;
      this.accumulatorMs -= interval;
      this.advanceOneDay();
      advanced += 1;
    }
    return advanced;
  }

  /** 确定性直进 n 天（忽略暂停与流逝时间），逐日触发事件回调。 */
  advanceDays(days: number): GameDate[] {
    const visited: GameDate[] = [];
    const n = Math.max(0, Math.floor(days));
    for (let i = 0; i < n; i++) {
      this.advanceOneDay();
      visited.push({ ...this.date });
    }
    return visited;
  }

  /** 消耗一次注入随机源并返回 roll（供需要日随机判定的上层逻辑）。 */
  rollDaily(): number {
    return this.rng.next();
  }

  private advanceOneDay(): void {
    // Carry first (day>30 -> next month; month>12 -> next year), matching the
    // original XXSJTimefhF.timeCount(): flags settle on the NEW date, then the
    // refresh hooks run year -> month -> day, each receiving the NEW date as
    // (day, month, year) in the original. Fixture TIME-002/003 pin this order;
    // onDailyRoll is an injected-random tap consumed once per new day and runs
    // with the day hook (it is not a settlement hook).
    this.date.day += 1;
    let monthCarried = false;
    let yearCarried = false;
    if (this.date.day > DAYS_PER_MONTH) {
      this.date.day = 1;
      monthCarried = true;
      this.date.month += 1;
      if (this.date.month > MONTHS_PER_YEAR) {
        this.date.month = 1;
        this.date.year += 1;
        yearCarried = true;
      }
    }
    const current = { ...this.date };
    if (yearCarried) this.events.onYearEnd?.({ ...current });
    if (monthCarried) this.events.onMonthEnd?.({ ...current });
    this.events.onDay?.({ ...current });
    if (this.onDailyRoll) this.onDailyRoll(this.rng.next(), { ...current });
  }
}

export function normalizeDate(date: GameDate): GameDate {
  let year = Math.max(1, Math.floor(date.year) || 1);
  let month = Math.min(MONTHS_PER_YEAR, Math.max(1, Math.floor(date.month) || 1));
  let day = Math.min(DAYS_PER_MONTH, Math.max(1, Math.floor(date.day) || 1));
  // 超界值归一化进位（容忍脏存档的 day=31 等写法）。
  const overflowDays = Math.floor(date.day) - day;
  if (overflowDays > 0) {
    const advanced = advanceDate({ year, month, day }, overflowDays);
    year = advanced.year;
    month = advanced.month;
    day = advanced.day;
  }
  return { year, month, day };
}
