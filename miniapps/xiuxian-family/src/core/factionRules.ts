/**
 * 家族志向 · 规则表与倍率读取（第 4 批 R20 · M4 流派分化）。
 *
 * 为什么单独成叶模块：`settlement.ts` 的三个数值出口（changeRoleExpGet / initGoldAdd /
 * getShowRoleAttInfo）要读志向倍率，而 `faction.ts` 的定志入口又要回头调这两个重算函数——
 * 把「规则表 + 倍率」放在不依赖 settlement 的叶子模块里，依赖方向就只有单向：
 *   settlement.ts ──▶ factionRules.ts ◀── faction.ts ──▶ settlement.ts
 * 没有任何循环 import。
 *
 * 红线（保 Bot 4 组逐字节基线）：未定志（或旧档缺字段 / 未知 id）时三个倍率一律返回 `null`
 * （调用方走原始表达式、不做任何乘法）；定志后倍率是精确整数比 `{ num, den }`，
 * 由调用方按 `Math.floor((x * num) / den)` 落地。
 */
import type { SaveData } from "./types.js";

/** 志向开放的年份：第 30 年 1 月起家族域出现「志向」页签。 */
export const FACTION_OPEN_YEAR = 30;
/** 红点提醒窗口：第 30–34 年（开放后头 5 年）未定志时提醒；过了就不再催，志向页签一直在。 */
export const FACTION_ATTENTION_YEARS = 5;

/** base 分键内的可选字段（缺省＝未立志）。 */
export const FACTION_ID_FIELD = "factionId";
export const FACTION_YEAR_FIELD = "factionYear";

export type FactionId = "wealth" | "dao";

export interface FactionRouteDef {
  id: FactionId;
  /** 志向名（4 字）。 */
  name: string;
  /** 一句标语。 */
  tagline: string;
  /** 志气说明（风味，不含数值；数值由 pct 生成，避免两处漂移）。 */
  desc: string;
  /** 「要留意」一句：如实披露这条路线的联动与代价（大劫账单 / 月耗随境界上涨）。 */
  caveat: string;
  /** 全族修为获取 +N%（0 = 不涉及；负数为减益）。 */
  expPct: number;
  /** 产业月收 +N%。 */
  incomePct: number;
  /** 全族四维（攻/生命/防/速）+N%。 */
  statsPct: number;
  /** 结局落款里的一句正文（未定志时不写）。 */
  endingNote: string;
}

/**
 * 两条互斥路线：一经定下不可更改。全部是正向加成、且两条都带一点修为——
 * 纠结不在「有没有用」，而在「多要修速与四维，还是多要月收」：
 * - 聚财兴家：产业月收 +30% + 修为 +10%（厚禄养族，家底殷实，修行也添一分从容）；
 * - 问道长生：修为 +30% + 四维 +20%（道体同修，破境更早、斗法更占上风），月收不变。
 * 数值经无头 Bot 150 年对照校准（见 PLAYTEST_LOG 第 20 轮）：
 * 聚财兴家 第 100 年 43 境 / 灵石约 64 万，第 85 年首达 40 境；
 * 问道长生 第 100 年 49 境 / 灵石约 25 万，第 75 年首达 40 境（未见底停修）。
 */
export const FACTION_ROUTES: readonly FactionRouteDef[] = [
  {
    id: "wealth",
    name: "聚财兴家",
    tagline: "广置产业，厚禄养族",
    desc: "以财立身：产业兴旺，家底殷实，族人衣食无忧，修行也添一分从容。",
    caveat: "护山大阵与散财避劫按 40 / 60 个月月收计价——月收涨，这两笔灵石账单也跟着涨。",
    expPct: 10,
    incomePct: 30,
    statsPct: 0,
    endingNote: "家族以财立身，产业兴旺、子弟从容。",
  },
  {
    id: "dao",
    name: "问道长生",
    tagline: "潜心修行，以道传家",
    desc: "以道传家：全族朝夕淬炼，道体同修——破境更早、境界更高，斗法也更占上风。",
    caveat: "境界越高，全族月耗越重；此志不加月收，需留足灵石，免得断供停修。",
    expPct: 30,
    incomePct: 0,
    statsPct: 20,
    endingNote: "家族以道传家，族人潜心修行、向道而行。",
  },
];

/** 精确倍率：{ num, den } 表示 num/den；null 表示不改变（原值直通）。 */
export interface FactionScale { num: number; den: number }

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/** 按 id 取路线定义；未知 / 空返回 undefined。 */
export function factionRouteOf(id: unknown): FactionRouteDef | undefined {
  if (typeof id !== "string" || id === "") return undefined;
  return FACTION_ROUTES.find((r) => r.id === id);
}

/** 当前存档的志向 id（只认规则表里的两条之一；缺省 / 脏值一律按未定志）。 */
export function factionIdOf(data: SaveData): FactionId | null {
  const route = factionRouteOf(data.base?.[FACTION_ID_FIELD]);
  return route ? route.id : null;
}

/** 定志年份（未定志或脏值为 0）。 */
export function factionYearOf(data: SaveData): number {
  if (factionIdOf(data) === null) return 0;
  return Math.max(0, Math.floor(num(data.base?.[FACTION_YEAR_FIELD])));
}

/** 倍率：pct=0 返回 null（不改变、调用方走原表达式）；非零（可正可负）返回精确整数比。 */
function scaleOfPct(pct: number): FactionScale | null {
  const p = Math.floor(num(pct));
  if (p === 0 || 100 + p <= 0) return null;
  return { num: 100 + p, den: 100 };
}

export function factionExpScale(data: SaveData): FactionScale | null {
  const route = factionRouteOf(data.base?.[FACTION_ID_FIELD]);
  return route ? scaleOfPct(route.expPct) : null;
}

export function factionIncomeScale(data: SaveData): FactionScale | null {
  const route = factionRouteOf(data.base?.[FACTION_ID_FIELD]);
  return route ? scaleOfPct(route.incomePct) : null;
}

export function factionStatsScale(data: SaveData): FactionScale | null {
  const route = factionRouteOf(data.base?.[FACTION_ID_FIELD]);
  return route ? scaleOfPct(route.statsPct) : null;
}

/**
 * 是否该提醒玩家定志（红点 / 待办入口，纯读）：第 30–34 年且尚未定志。
 * 过了这五年不再催——志向页签一直在，定不定、何时定都是玩家自己的取舍。
 */
export function factionAttention(data: SaveData): boolean {
  if (factionIdOf(data) !== null) return false;
  const year = Math.floor(num(data.base?.year));
  return year >= FACTION_OPEN_YEAR && year < FACTION_OPEN_YEAR + FACTION_ATTENTION_YEARS;
}
