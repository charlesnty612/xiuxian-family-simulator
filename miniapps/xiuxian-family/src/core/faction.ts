/**
 * 家族志向（第 4 批 R20 · M4 流派分化）。
 *
 * 现状问题：第 30 年前后家族已立住脚跟，此后直到百年结局都没有需要「表态」的抉择——
 * 所有路线只是在等同一套数值自然长大，玩到三十年和玩到一百年，家族的「活法」没有分别。
 * 这里在第 30 年给家族定一条志向：二选一、不可更改，从此在修为 / 月收 / 四维三个数值轴上
 * 获得互斥加成，并被写进结局落款：
 *
 * - 「聚财兴家」：产业月收 +30%，全族修为 +10%（厚禄养族：家底殷实，修行也添一分从容）；
 * - 「问道长生」：全族修为 +30%，四维 +20%（道体同修：破境更早，斗法也更占上风）。
 *
 * 红线（保 Bot 4 组逐字节基线）：
 * - 三个乘子（settlement.ts 的 changeRoleExpGet / initGoldAdd / getShowRoleAttInfo）在未定志时
 *   走原始表达式、不做任何乘法（倍率读取返回 null，见 factionRules.ts）。
 * - 只在玩家于窗口里确认定志时写状态（`factionChoose` 一个写入口）；`factionView` 与结局落款纯读。
 *   无头 Bot 从不打开窗口 → 不写任何字段。
 * - 不改事件链、不掷 rng、不动任何既有结算公式的结构。
 * - 状态只写既有 base 分键内的可选字段（factionId / factionYear，缺省＝未立志），
 *   不新增第 44 个 xxsj_* 顶层键。
 */
import { incomeScale, monthlyUseScale } from "./balance.js";
import { defaultGameConfig, type GameConfig } from "./configRuntime.js";
import { createSeededRandom } from "./random.js";
import { changeRoleExpGet, getRole3, initGoldAdd } from "./settlement.js";
import {
  FACTION_ATTENTION_YEARS, FACTION_ID_FIELD, FACTION_OPEN_YEAR, FACTION_ROUTES, FACTION_YEAR_FIELD, factionAttention,
  factionExpScale, factionIdOf, factionIncomeScale, factionRouteOf, factionStatsScale, factionYearOf,
  type FactionId, type FactionRouteDef, type FactionScale,
} from "./factionRules.js";
import type { SaveData } from "./types.js";

export {
  FACTION_ATTENTION_YEARS, FACTION_ID_FIELD, FACTION_OPEN_YEAR, FACTION_ROUTES, FACTION_YEAR_FIELD, factionAttention,
  factionExpScale, factionIdOf, factionIncomeScale, factionRouteOf, factionStatsScale, factionYearOf,
};
export type { FactionId, FactionRouteDef, FactionScale };

/** 与 endings.ts 的 ENDING_LEGACY_FIELD 同值（不 import endings，避免 core 内循环依赖）。 */
const LEGACY_YEAR_KEY = "endingLegacy";

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/** 在世非胚胎族人（带印记、境界与是否满级仙路标记）。 */
function aliveRows(data: SaveData): Array<{ id: number; stamp: number; jinjie: number; isXl: number }> {
  const out: Array<{ id: number; stamp: number; jinjie: number; isXl: number }> = [];
  for (const row of Object.values(data.roleInfo1.objs)) {
    if (!row || num(row.death) || num(row.embryonic)) continue;
    const id = num(row.id);
    out.push({ id, stamp: num(row.stamp), jinjie: num(row.jinjie), isXl: num(getRole3(data, id)?.isXl) });
  }
  return out;
}

/** 带符号百分数文案（正 "+30%"、负 "−15%"）。 */
export function signedPct(pct: number): string {
  const p = Math.floor(num(pct));
  return p >= 0 ? "+" + p + "%" : "−" + Math.abs(p) + "%";
}

/** 一条志向的加成 / 减益文案（由 pct 生成，避免与数值两处漂移）。 */
export function factionBonuses(route: FactionRouteDef): string[] {
  const out: string[] = [];
  if (route.expPct !== 0) out.push("全族修为获取 " + signedPct(route.expPct));
  if (route.incomePct !== 0) out.push("产业月收 " + signedPct(route.incomePct));
  if (route.statsPct !== 0) out.push("全族四维 " + signedPct(route.statsPct));
  return out;
}

/** 与 initGoldAdd 同式的未乘倍率月收（只读）。 */
function rawMonthlyIncome(data: SaveData, config: GameConfig): number {
  let total = 0;
  for (const row of Object.values(data.chanyInfo.objs)) {
    const est = config.row("lz_estate", row.id);
    if (est && row.count > 0) total += Math.floor(num(est.output) * row.count * (1 + row.add / 100));
  }
  return total + num(data.base.duishouAdd);
}

/** 全族月耗（与 lingshiCostRole 同式：lz_realm.use × monthlyUseScale，逐人 floor；满级仙路 isXl<0 不计）。 */
function monthlyUpkeepOf(living: ReadonlyArray<{ jinjie: number; isXl: number }>, config: GameConfig): number {
  let total = 0;
  for (const m of living) {
    if (m.isXl < 0) continue;
    const row = config.row("lz_realm", m.jinjie);
    if (row) total += Math.floor(num((row as Record<string, unknown>).use) * monthlyUseScale());
  }
  return total;
}

export interface FactionRouteView {
  def: FactionRouteDef;
  chosen: boolean;
  /** 产业月收（未乘志向的基准）：当前 → 定志后（与 initGoldAdd 同式；未涉及月收的路线两者相等）。 */
  incomeNow: number;
  incomeAfter: number;
  /** 全族月修合计：当前 → 定志后（逐人 floor 估算，与实际 changeRoleExpGet 口径一致）。 */
  expDayNow: number;
  expDayAfter: number;
  bonuses: string[];
}

export interface FactionView {
  /** 第 30 年起开放。 */
  open: boolean;
  year: number;
  chosen: FactionRouteDef | null;
  chosenYear: number;
  /** 传承结局已达成并记下的年份（未达成 0）。晚于它才补选的志向不改写百年落款。 */
  legacyYear: number;
  alive: number;
  /** 现在能否定志（开放、未定、族中有人）。 */
  canChoose: boolean;
  /** 不能定志的原因（未到年份 / 已定志 / 族中无人）。 */
  reason?: string;
  /** 当前实际月收（含志向倍率；与 base.goldAdd 同口径）与全族月耗。 */
  monthlyIncome: number;
  monthlyUpkeep: number;
  routes: FactionRouteView[];
}

/** 汇总当前志向视图（纯读：不写存档、不掷随机）。 */
export function factionView(data: SaveData, config: GameConfig = defaultGameConfig): FactionView {
  const year = Math.floor(num(data.base.year));
  const open = year >= FACTION_OPEN_YEAR;
  const chosen = factionRouteOf(data.base?.[FACTION_ID_FIELD]) ?? null;
  const legacyYear = Math.max(0, Math.floor(num(data.base?.[LEGACY_YEAR_KEY])));
  const living = aliveRows(data);
  const alive = living.length;
  let reason: string | undefined;
  if (!open) reason = "机缘未至";
  else if (chosen) reason = "已定志";
  else if (alive === 0) reason = "族中无人";
  const canChoose = reason === undefined;

  const rawIncome = rawMonthlyIncome(data, config);
  const baseIncome = Math.floor(rawIncome * incomeScale());
  // 全族月修：逐人 floor 后求和；预测也逐人 floor（与实际 changeRoleExpGet 口径一致，不是先求和再乘）。
  const expDays: number[] = [];
  for (const m of living) {
    if (m.stamp <= 0) continue;
    expDays.push(Math.max(0, Math.floor(num(getRole3(data, m.id)?.expDay))));
  }
  const expDayNow = expDays.reduce((s, v) => s + v, 0);

  const routes: FactionRouteView[] = FACTION_ROUTES.map((def) => {
    const incomeAfter = def.incomePct !== 0
      ? Math.floor((rawIncome * incomeScale() * (100 + def.incomePct)) / 100)
      : baseIncome;
    const expDayAfter = def.expPct !== 0
      ? expDays.reduce((s, v) => s + Math.floor((v * (100 + def.expPct)) / 100), 0)
      : expDayNow;
    return {
      def,
      chosen: chosen !== null && chosen.id === def.id,
      incomeNow: baseIncome,
      incomeAfter,
      expDayNow,
      expDayAfter,
      bonuses: factionBonuses(def),
    };
  });
  const chosenView = chosen ? routes.find((r) => r.chosen) : undefined;
  const monthlyIncome = chosenView ? chosenView.incomeAfter : baseIncome;

  return {
    open,
    year,
    chosen,
    chosenYear: factionYearOf(data),
    legacyYear,
    alive,
    canChoose,
    reason,
    monthlyIncome,
    monthlyUpkeep: monthlyUpkeepOf(living, config),
    routes,
  };
}

export interface FactionActionResult {
  ok: boolean;
  /** 失败 / 拒绝原因（未写盘）。 */
  reason?: string;
  text: string;
}

/**
 * 定下家族志向（唯一写入口）：写入 factionId / factionYear，并立即按新志向重算：
 * - 全族在世有印记成员的 expDay（changeRoleExpGet，口径同设施升级的全族重算）；
 * - 产业月收 goldAdd（initGoldAdd）。
 * 四维在 getShowRoleAttInfo 里每次现算，无需落盘。
 * 未到第 30 年 / 已定志 / 族中无人 / 未知 id 一律拒绝且不写盘。
 */
export function factionChoose(data: SaveData, id: string, config: GameConfig = defaultGameConfig): FactionActionResult {
  const def = factionRouteOf(id);
  if (!def) return { ok: false, reason: "未知", text: "没有这项志向。" };
  const view = factionView(data, config);
  if (!view.open) return { ok: false, reason: "机缘未至", text: "第 " + FACTION_OPEN_YEAR + " 年起方可定下家族志向。" };
  if (view.chosen) return { ok: false, reason: "已定志", text: "家族志向已定，不可更改。" };
  if (view.alive === 0) return { ok: false, reason: "族中无人", text: "族中无人，无志可定。" };
  data.base[FACTION_ID_FIELD] = def.id;
  data.base[FACTION_YEAR_FIELD] = view.year;
  const deps = { config, rng: createSeededRandom(1) };
  for (const m of aliveRows(data)) {
    if (m.stamp <= 0) continue;
    changeRoleExpGet(data, deps, m.id);
  }
  initGoldAdd(data, deps);
  return { ok: true, text: "家族志向已定：「" + def.name + "」——" + def.tagline + "。" };
}

/**
 * 结局窗「家族志向」一行（纯读）。
 * byYear：百年封卷 / 灭族年份。晚于它才补选的志向不改写已成的落款（按「未立志」显示）。
 */
export function factionEndingLine(data: SaveData, byYear?: number): { label: string; value: string } {
  const route = factionRouteOf(data.base?.[FACTION_ID_FIELD]);
  if (!route) return { label: "家族志向", value: "未立志" };
  const y = factionYearOf(data);
  if (typeof byYear === "number" && y > byYear) return { label: "家族志向", value: "未立志" };
  return { label: "家族志向", value: route.name + (y > 0 ? "（第 " + y + " 年定志）" : "") };
}

/** 结局正文里追加的一句（纯读；未定志或晚于封卷年份才补选则不写）。 */
export function factionEndingNote(data: SaveData, byYear?: number): string {
  const route = factionRouteOf(data.base?.[FACTION_ID_FIELD]);
  if (!route) return "";
  if (typeof byYear === "number" && factionYearOf(data) > byYear) return "";
  return route.endingNote;
}
