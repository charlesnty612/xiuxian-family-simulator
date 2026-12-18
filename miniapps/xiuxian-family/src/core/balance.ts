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
  /**
   * 概率链「减密跳过日」：在原本作链日（每月 1/11/21 日，day % 10 === 1）中，这些日子只跑
   * eventChainSkipExempt 白名单类型的判定；其余概率链类型当日不掷骰、不消耗 RNG。
   * 1 日恒不跳过（保 1/1 岁首与天降神物 33）；空数组 = 原作口径（不跳过任何链日）。
   * 第 6 轮：PLAYABLE 取 [11, 21]，完整 1..32 链只在每月 1 日运行，11/21 日只跑高价值豁免。
   */
  eventChainSkipDays: number[];
  /**
   * 跳过日（eventChainSkipDays）仍按 type 升序照常判定的白名单（首命中即停）。
   * 空数组 = 跳过日直接返回空；PLAYABLE 保护缘分/产业/生育/猎兽/奇物/三线入门与精进/切磋/
   * 印记/推演/除恶/功法/访敌等核心与高纠结事件。
   */
  eventChainSkipExempt: number[];
  /**
   * 声势达标自动升阶并领奖（每日结算时连升到底，奖励按阶直接发放）。
   * false = 原作口径（需在评价窗手动点「升阶领奖」）；PLAYABLE 开启，避免名气够了却永远卡在 1 阶。
   */
  autoPrestige: boolean;
  /**
   * 产业保底解锁日程（lz_estate_event.kind → 总月数）：
   * 到月仍未建成的产业，下一次概率链日必出一次该 kind 的产业机缘（忽略评价阶与成员年龄/境界门槛，
   * 选项只保留能成功获得该产业的档位；成功后恢复原作概率与门槛，继续随机获得更多场所）。
   * 空对象 = 原作口径。
   */
  estateUnlockMonths: Record<number, number>;
  /**
   * 功法坊市（lz_gong_buy 通用功法）图腾等级压缩除数：
   * >1 时所需图腾等级 = ceil(lz_gong.lv / div)（5 级一档：5/10/.../50 → 1/2/.../10）；
   * 1 = 原作口径（逐部按 lz_gong.lv 门控，神柳需图腾 5–50 级才买得到全部 50 部）。
   */
  shopGongfaLvDiv: number;
  /**
   * 境界提升一级后自动清空暗疾（roleInfo1.anji = 0）。
   * false = 原作口径（暗疾只能靠图腾 6 级「消除暗疾」事件祛除）；PLAYABLE 开启，给前期暗疾一个自然消退路径。
   */
  clearAnjiOnRealmUp: boolean;
}

const DEFAULTS: BalanceOptions = {
  expCurve: false, expSpeed: 1, familyCap: 0, useScale: 1, incomeScale: 1, expBands: [], openMonths: {},
  evilRealmShift: 0, evilRealmShiftDiv: 0, visitMaxRealmOver: 0, eventChainSkipDays: [], eventChainSkipExempt: [],
  autoPrestige: false, estateUnlockMonths: {}, shopGongfaLvDiv: 1, clearAnjiOnRealmUp: false,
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
  // 第 6 轮：事件过密（每 4.5 秒一个停表选择弹窗）。每月 1/11/21 三个原链日保留 1 日完整跑 1..32 概率链；
  // 11/21 日只跑高价值/核心/成长白名单（缘分/产业/生育/图腾守护/猎兽/奇物/体能/丹符器入门与精进/切磋/印记/推演/除恶/吃席/古籍/功法/访敌），
  // 其余 7 类轻决策事务事件（宝物/奇物商人/增进感情/指点后辈/炼化灵石/出售丹药/出售符箓）降为每月仅 1 日机会。
  // 注：宝物不参与战力、吃席给四维、图腾守护/吃席/体能/古籍/推演给月修或属性，剔除会同时拉低胜率与突破；
  // 炼化灵石/指点后辈只给月修但吃资源，实测剔除后突破数与胜率不降。
  // 定时型（7/10/21/28/33 与出生公告）不受影响；DEFAULTS 为空数组 = 原作口径逐字不变。
  eventChainSkipDays: [11, 21],
  eventChainSkipExempt: [1, 2, 3, 5, 6, 8, 9, 14, 15, 16, 17, 18, 19, 20, 22, 23, 27, 29, 30, 31, 32],
  // 第 7 轮：评价阶/产业/功法三处进度卡点修复。
  // - 评价阶原需手动点「升阶领奖」，35 年攒 540 声势仍停在 1 阶 → 每日自动升阶发奖；
  // - 产业原按 last_lv≤评价阶 + 表内 100~1800 月 / 0.33% 概率门控，灵市/仙坊/神宝阁要 58/100/150 年 →
  //   第 5/10/15/20/25/30 年各给一次未建成产业的保底机缘（只触发尚未建成的那一座，建成后照旧走随机）；
  // - 功法坊市 50 部通用功法表内要求图腾 5..50 级，图腾 4 级时候选为空、35 年功法池只有 4 部 →
  //   通用功法图腾门槛压缩为 5 级一档（1..10 级），图腾 4 级即可购买 20 部中的任一部，图腾专属池仍按原等级逐部解锁。
  autoPrestige: true,
  estateUnlockMonths: { 3: 49, 4: 109, 5: 169, 6: 229, 7: 289, 8: 349 },
  shopGongfaLvDiv: 5,
  // 暗疾原只靠图腾 6 级概率触发「消除暗疾」事件祛除，前期图腾远不到 6 级且还要求至少 3 人暗疾≥10 → 实际无解；
  // 开启后每提升一级境界自动清空该成员暗疾。
  clearAnjiOnRealmUp: true,
};
let options: BalanceOptions = { ...DEFAULTS };

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/** 整数列表钳制：仅接受有限 number，Math.trunc 后落入 [lo, hi]，去重升序；非法/非数组 → []。 */
function clampIntList(v: unknown, lo: number, hi: number): number[] {
  if (!Array.isArray(v)) return [];
  const set = new Set<number>();
  for (const item of v) {
    if (typeof item !== "number" || !Number.isFinite(item)) continue;
    const n = Math.trunc(item);
    if (n >= lo && n <= hi) set.add(n);
  }
  return [...set].sort((a, b) => a - b);
}

function hasOwnKey(next: Partial<BalanceOptions>, key: keyof BalanceOptions): boolean {
  return Object.prototype.hasOwnProperty.call(next, key);
}

export function configureBalance(next: Partial<BalanceOptions>): void {
  const skipDays = hasOwnKey(next, "eventChainSkipDays")
    ? clampIntList(next.eventChainSkipDays, 1, 30)
    : [...options.eventChainSkipDays];
  const skipExempt = hasOwnKey(next, "eventChainSkipExempt")
    ? clampIntList(next.eventChainSkipExempt, 1, 32)
    : [...options.eventChainSkipExempt];
  const estateUnlockMonths: Record<number, number> = {};
  if (hasOwnKey(next, "estateUnlockMonths")) {
    const raw = next.estateUnlockMonths;
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      for (const [k, v] of Object.entries(raw)) {
        const kind = Math.trunc(Number(k));
        const month = Math.trunc(Number(v));
        if (Number.isFinite(kind) && kind >= 2 && kind <= 8 && Number.isFinite(month) && month > 0) {
          estateUnlockMonths[kind] = month;
        }
      }
    }
  } else {
    for (const [k, v] of Object.entries(options.estateUnlockMonths)) estateUnlockMonths[Number(k)] = v;
  }
  const rawDiv = hasOwnKey(next, "shopGongfaLvDiv") ? Number(next.shopGongfaLvDiv) : options.shopGongfaLvDiv;
  const shopGongfaLvDiv = Number.isFinite(rawDiv) && rawDiv >= 1 ? Math.floor(rawDiv) : 1;
  options = {
    ...options, ...next,
    openMonths: { ...(next.openMonths ?? options.openMonths) },
    eventChainSkipDays: skipDays,
    eventChainSkipExempt: skipExempt,
    autoPrestige: hasOwnKey(next, "autoPrestige") ? next.autoPrestige === true : options.autoPrestige,
    estateUnlockMonths,
    shopGongfaLvDiv,
    clearAnjiOnRealmUp: hasOwnKey(next, "clearAnjiOnRealmUp") ? next.clearAnjiOnRealmUp === true : options.clearAnjiOnRealmUp,
  };
}

export function resetBalance(): void {
  options = { ...DEFAULTS, openMonths: {}, eventChainSkipDays: [], eventChainSkipExempt: [], estateUnlockMonths: {} };
}

export function balanceSnapshot(): BalanceOptions {
  return {
    ...options,
    openMonths: { ...options.openMonths },
    eventChainSkipDays: [...options.eventChainSkipDays],
    eventChainSkipExempt: [...options.eventChainSkipExempt],
    estateUnlockMonths: { ...options.estateUnlockMonths },
  };
}

export interface EventChainRule {
  /** 原链日中跳过的日子（1 日恒不跳过；升序、去重） */
  skipDays: number[];
  /** 跳过日仍照常判定的 type 白名单（升序、去重） */
  exempt: number[];
}

/** 事件链减密规则快照（非法值已在 configure 时钳制，这里再钳一次并返回副本，调用方改不动内部状态）。 */
export function eventChainRule(): EventChainRule {
  return {
    skipDays: clampIntList(options.eventChainSkipDays, 1, 30),
    exempt: clampIntList(options.eventChainSkipExempt, 1, 32),
  };
}

/** 是否启用声势达标自动升阶领奖（默认 false = 原作手动）。 */
export function autoPrestigeEnabled(): boolean {
  return options.autoPrestige === true;
}

/** 产业 kind 的保底解锁总月数；未配置返回 0。 */
export function estateGuaranteeMonth(kind: number): number {
  const v = options.estateUnlockMonths[Math.trunc(kind)];
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

/** 功法坊市通用功法图腾等级压缩除数；未配置/非法返回 1（原作口径）。 */
export function shopGongfaLvDivisor(): number {
  const v = Math.floor(num(options.shopGongfaLvDiv));
  return v > 1 ? v : 1;
}

/** 境界提升后是否自动清空暗疾（默认 false = 原作仅图腾守护事件可祛疾）。 */
export function clearAnjiOnRealmUpEnabled(): boolean {
  return options.clearAnjiOnRealmUp === true;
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
