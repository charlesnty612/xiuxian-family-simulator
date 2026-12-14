/**
 * 可玩性平衡层（V2.4 第 1 刀：修为节奏）。
 *
 * 为什么需要：生成基线 lz_realm 的逐层修为门槛从 1,440 涨到 5.63 亿，而功法/体质/灵根给的基础
 * 修为（expDay）几乎不随境界涨。原样推进时，探针实测 100 游戏年只到境 9（`tests/evidence/pace`）。
 *
 * 曲线口径：把「每层门槛 / 第 2 层门槛」当作该境界的修为倍率，使每个境界耗时 ≈ 第 2 层的耗时；
 * 再乘全局速度 expSpeed。默认 expCurve=false → 倍率恒为 1，与原作数值逐字一致（单测不受影响）。
 * 这属于「允许偏离原作数值」的可玩性重做，差异登记在 V2重构进度存档 §12。
 */
import type { GameConfig } from "./configRuntime.js";

export interface BalanceOptions {
  /** 修为曲线（按境界归一化）是否启用 */
  expCurve: boolean;
  /** 全局修为速度倍率（>0） */
  expSpeed: number;
  /** 家族在世人数上限（0 = 不限，原作无上限；重做按「39 人满编」口径收口） */
  familyCap: number;
  /** 月耗（lz_realm.use）倍率；1 = 原作数值 */
  useScale: number;
  /** 产业月收（initGoldAdd）倍率；1 = 原作数值 */
  incomeScale: number;
  /**
   * 分段修为速度：[[境界下限, 速度], ...]，按境界取「最后一个下限 ≤ 当前境界」的段。
   * 空数组 = 用 expSpeed 单值。分段是为了同时压准「30 分钟境 10 / 2 小时境 30 / 5 小时境 40」三个锚点，
   * 单一倍率做不到（门槛指数增长，见 §12.2）。
   */
  expBands: Array<[number, number]>;
}

const DEFAULTS: BalanceOptions = {
  expCurve: false, expSpeed: 1, familyCap: 0, useScale: 1, incomeScale: 1, expBands: [],
};
let options: BalanceOptions = { ...DEFAULTS };

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

export function configureBalance(next: Partial<BalanceOptions>): void {
  options = { ...options, ...next };
}

export function resetBalance(): void {
  options = { ...DEFAULTS };
}

export function balanceSnapshot(): BalanceOptions {
  return { ...options };
}

/** 在世人数上限；0 表示不限（默认，单测与取证不受影响）。 */
export function populationCap(): number {
  return options.familyCap > 0 ? Math.floor(options.familyCap) : 0;
}

/** 月耗倍率（>0）。 */
export function monthlyUseScale(): number {
  return options.useScale > 0 ? options.useScale : 1;
}

/** 产业月收倍率（>0）。 */
export function incomeScale(): number {
  return options.incomeScale > 0 ? options.incomeScale : 1;
}

function realmExp(config: GameConfig, id: number): number {
  const row = config.row("lz_realm", id) as { exp?: unknown } | undefined;
  return row ? num(row.exp) : 0;
}

/** 某境界下「获取修为」的倍率；关闭时恒 1。 */
function bandSpeed(jinjie: number): number {
  const bands = options.expBands;
  if (!Array.isArray(bands) || bands.length === 0) return options.expSpeed > 0 ? options.expSpeed : 1;
  let speed = bands[0][1];
  for (const [from, s] of bands) {
    if (num(jinjie) >= num(from)) speed = num(s);
  }
  return speed > 0 ? speed : 1;
}

export function expGainScale(config: GameConfig, jinjie: number): number {
  if (!options.expCurve) return 1;
  const speed = bandSpeed(jinjie);
  const base = realmExp(config, 2);
  const next = realmExp(config, num(jinjie) + 1);
  if (base <= 0 || next <= 0) return speed === 1 ? 1 : speed;
  return (next / base) * speed;
}
