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
  /**
   * 系统解锁月份覆盖（lz_open.id → 总月数）。空对象 = 全按原作表值（默认）。
   * 用途：把功能解锁对齐到加速后的修为/家族节奏，避免「炼器第 50 年、历练第 75 年才见」。
   * 只覆盖明确的 id，未列出的仍走生成表原值。
   */
  openMonths: Record<number, number>;
  /**
   * 除恶（事件 22）敌方境界下移基准：enemyRealm = [最强出战者-1-drop, 最强出战者-1-drop+危险级]。
   * 0 = 原作口径（同境界恶修面板约为族人的 2.5~3 倍，胜率仅个位数）；配合 `evilRealmShiftDiv` 随境界再下移。
   */
  evilRealmShift: number;
  /** 除恶敌方境界额外下移：每 maxJinjie 个境界再 -1（0 = 不额外下移）。 */
  evilRealmShiftDiv: number;
  /**
   * 访敌（事件 30）兽潮抽样上限：匹配行中凶兽自身境界（lz_chita.realm_id）最多可高出兽潮基准平均境界多少境。
   * 0 = 原作口径（不额外过滤）。表内部分行的 realm_id 比触发档位高 7~10 境、面板约为同档 2~3 倍，
   * 6 只全部有放回抽样时会成片出现「必败兽潮」；过滤后危险年份明显减少（见 PLAYTEST_LOG 第 5 轮）。
   */
  visitMaxRealmOver: number;
}

const DEFAULTS: BalanceOptions = {
  expCurve: false, expSpeed: 1, familyCap: 0, useScale: 1, incomeScale: 1, expBands: [], openMonths: {},
  evilRealmShift: 0, evilRealmShiftDiv: 0, visitMaxRealmOver: 0,
};

/**
 * 线上可玩性平衡配置（main.tsx 与无头试玩脚本共用同一份，避免调参漂移）。
 * 数值口径见 V2重构进度存档 §12.3 / §13.4：三段修为锚点、39 人上限、月耗 0.3、月收 0.7。
 * openMonths 见 PLAYTEST_LOG 第 1 轮：把炼丹/武比/制符/炼器/历练/灵纹前移到开局 2~16 分钟；
 * 第 2 轮把原表锁在百年结局之后的天降神物/神秘祖地/大阵拉回百年流程（第 23/70/76 年），
 * 并把境 31+ 的分段速度从 0.004 调到 0.010（原速下境 34 与境 40 都在 100 年结局后才达标；
 * 调整后 34 境约第 69 年、40 境约第 92 年，「一方望族」可在传承结局前达成）。
 * 单测与取证默认不启用（resetBalance 后全部回到 DEFAULTS）。
 */
export const PLAYABLE_BALANCE: Readonly<BalanceOptions> = {
  expCurve: true,
  expSpeed: 0.06,
  expBands: [[1, 0.08], [11, 0.072], [31, 0.010]],
  familyCap: 39,
  useScale: 0.3,
  incomeScale: 0.7,
  openMonths: {
    100004: 30,  // 炼丹：第 2.5 年（约 2.1 分钟）
    100015: 48,  // 武比：第 4 年（约 3.3 分钟）
    100006: 72,  // 制符：第 6 年（约 5 分钟）
    100008: 96,  // 炼器：第 8 年（约 6.6 分钟）
    100011: 144, // 历练：第 12 年（约 10 分钟）
    100009: 240, // 灵纹：第 20 年（约 16.5 分钟）
    100012: 264, // 天降神物：第 22 年末（约 20 分钟；次年岁首首次显现）
    100014: 840, // 神秘祖地：第 70 年末（约 81 分钟；34 境约第 69 年达标）
    100013: 900, // 大阵：第 75 年末（约 89 分钟；此时祖地已有黑曜宝玉产出）
  },
  // 第 4 轮：除恶原是「必输陷阱」（同境界恶修战力约族人 2.5~3 倍，主种子胜率 6%）；
  // 下移 3 境 + 每 20 境再下移 1 境后，危险等级真正对应胜率：些许 ~86% / 轻度 ~65% / 中度 ~47% / 高度 ~22%。
  evilRealmShift: 3,
  evilRealmShiftDiv: 20,
  // 第 5 轮：访敌兽潮越级兽王行（realm_id 高出触发档 2 境以上）不参与抽样；
  // 配合迎战改派最强 6 人后，150 年逐年样本胜率均值 48.7% → 68.8%，全败年份 10/30 → 5/30。
  visitMaxRealmOver: 2,
};
let options: BalanceOptions = { ...DEFAULTS };

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

export function configureBalance(next: Partial<BalanceOptions>): void {
  options = { ...options, ...next, openMonths: { ...(next.openMonths ?? options.openMonths) } };
}

export function resetBalance(): void {
  options = { ...DEFAULTS, openMonths: {} };
}

export function balanceSnapshot(): BalanceOptions {
  return { ...options, openMonths: { ...options.openMonths } };
}

/** 某功能实际生效的解锁总月数：命中 openMonths 覆盖则用覆盖值，否则返回表值。 */
export function unlockMonthsFor(openId: number, tableMonths: number): number {
  const over = options.openMonths;
  if (over && Object.prototype.hasOwnProperty.call(over, openId)) {
    const v = num(over[openId]);
    if (v > 0) return Math.floor(v);
  }
  return tableMonths;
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

/**
 * 除恶（事件 22）敌方境界下移量：evilRealmShift + floor(maxJinjie / evilRealmShiftDiv)。
 * 默认两值皆 0 → 返回 0，事件公式与原作逐字一致（单测不受影响）。
 */
export function evilRealmDrop(maxJinjie: number): number {
  const base = Math.max(0, Math.floor(num(options.evilRealmShift)));
  const div = Math.floor(num(options.evilRealmShiftDiv));
  const step = div > 0 ? Math.floor(Math.max(0, num(maxJinjie)) / div) : 0;
  return base + step;
}

/**
 * 访敌（事件 30）兽潮抽样允许的越级上限（境）；0 = 原作不过滤（默认）。
 * 非正数/非法值一律按 0 处理，保证默认口径下 buildVisitEnemies 与原作逐字一致。
 */
export function visitRealmOverCap(): number {
  const v = Math.floor(num(options.visitMaxRealmOver));
  return v > 0 ? v : 0;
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
