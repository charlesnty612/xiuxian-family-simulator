/**
 * 事件处理器共用小工具：三门槛、候选抽取、境界倍率区间、资源口径。
 * 数值公式一律复用 settlement 既有函数，本文件不另算一套参数。
 */
import type { ConfigRow } from "../configRuntime.js";
import { parseNeed } from "../configRuntime.js";
import {
  findFamilyNoBaby, getRole1, getRole3, randDistinct, randInt, randInt1,
} from "../settlement.js";
import type { RoleInfo1Row, SaveData } from "../types.js";
import { RESOURCE_LABELS } from "../resourceLabels.js";
import { num, str, tableRow } from "./tables.js";
import type { EventContext, EventResourceCost } from "./types.js";

export { num, str };

/**
 * 消耗标签：直接取全仓单点 core/resourceLabels.ts（原作 xxGoldStrgt 口径）。
 * 旧表把 type1 写作「金币」、type5 写作「大阵宝玉」，与原文（灵石 / 黑曜宝玉）和顶部资源条不一致，
 * 同一窗口会出现两种叫法；原文 modules/ 检索「金币」「大阵宝玉」均为 0 命中。
 */
export const COST_LABEL: Record<number, string> = RESOURCE_LABELS;

export function costOf(type: number, amount: number): EventResourceCost {
  return { type, amount, label: COST_LABEL[type] ?? (`资源${type}`) };
}

/** need 列解析（2|5 形式），走 configRuntime.parseNeed。 */
export function needCosts(v: unknown): EventResourceCost[] {
  const p = parseNeed(v);
  if (p.length >= 2) return [costOf(p[0], p[1])];
  if (p.length === 1 && p[0] !== 0) return [costOf(p[0], 0)];
  return [];
}

/** 等级区间串（lz_realm.f_flair 2|4 形式）到二元组；单值时两端同值。 */
export function pairOf(v: unknown): [number, number] {
  if (typeof v === "string" && v.includes("|")) {
    const parts = v.split("|").map((s) => parseInt(s, 10));
    const a = parts[0] ?? 0;
    const b = parts[1] ?? a;
    return [a, b];
  }
  const n = num(v);
  return [n, n];
}

/** 原作 getTotalMonth：12*(year-1)+month，以事件日期为准。 */
export function totalMonths(ctx: EventContext): number {
  const d = ctx.date;
  const year = d?.year ?? ctx.data.base.year ?? 1;
  const month = d?.month ?? ctx.data.base.month ?? 1;
  return 12 * (Math.max(1, year) - 1) + Math.max(1, month);
}

export interface GateRow { rate: number; num: number; guard_lv: number }

/**
 * lz_event_rate 三门槛（原作每型判定函数同构）：
 * 先掷 1..10000（恒消耗一次注入 rng，与原文求值序一致），再依次判
 * rate（万分概率）→ num（总月数）→ guard_lv（jzttInfo.lv 图腾等级）。
 */
export function passGate(ctx: EventContext, rateId: number): GateRow | null {
  const row = tableRow(ctx.deps.config, "lz_event_rate", rateId) as GateRow | undefined;
  if (!row) return null;
  const roll = randInt1(ctx.deps.rng, 1, 10000);
  if (roll > num(row.rate)) return null;
  if (totalMonths(ctx) < num(row.num)) return null;
  if (num(ctx.data.jzttInfo.lv) < num(row.guard_lv)) return null;
  return row;
}

/** 候选池：存活且非胚胎族人（settlement.findFamilyNoBaby 口径）。 */
export function candidates(data: SaveData): RoleInfo1Row[] {
  return findFamilyNoBaby(data);
}

export function pickOne<T>(rng: EventContext["deps"]["rng"], arr: readonly T[]): T | undefined {
  if (arr.length === 0) return undefined;
  return arr[randInt(rng, 0, arr.length - 1)];
}

export function pickDistinct<T>(rng: EventContext["deps"]["rng"], arr: readonly T[], n: number): T[] {
  if (arr.length === 0 || n <= 0) return [];
  const k = Math.min(n, arr.length);
  return randDistinct(rng, 0, arr.length - 1, k)
    .map((ix) => arr[ix])
    .filter((v): v is T => v !== undefined);
}

export function roleName(data: SaveData, id: number): string {
  const r = getRole1(data, id);
  if (!r) return (`#${id}`);
  const full = (`${str(r.xing)}${str(r.ming)}`);
  return full || (`#${id}`);
}

/** 全族在修月耗合计（原作 getAliveUse）。 */
export function aliveUse(data: SaveData): number {
  let sum = 0;
  for (const r of candidates(data)) {
    sum += num(getRole3(data, r.id)?.lsUse);
  }
  return sum;
}

export function realmOf(ctx: EventContext, jinjie: number): ConfigRow | undefined {
  return tableRow(ctx.deps.config, "lz_realm", jinjie);
}

/** 境界倍率区间的增量抽取：两端乘倍率取整后闭区间抽取（原作口径）。 */
export function rollScaled(
  rng: EventContext["deps"]["rng"], value1: number, value2: number, factor: number,
): number {
  const lo = Math.floor(value1 * factor);
  const hi = Math.floor(value2 * factor);
  return randInt(rng, lo, hi);
}

/** 四维键（hp/att/def/speed），与体能 1..4 型同序。 */
export const STAT_KEYS = ["hp", "att", "def", "speed"] as const;
export type StatKey = (typeof STAT_KEYS)[number];

export function statFactor(realm: ConfigRow | undefined, stat: StatKey): number {
  return realm ? num(realm[`f_${stat}`]) : 0;
}

/** 区间命中抽取（rate1..rate2 万分段）：掷 1..maxRate 后找命中行。 */
export function pickByRate<T extends { rate1?: unknown; rate2?: unknown }>(
  rng: EventContext["deps"]["rng"], rows: readonly T[], maxRate?: number,
): T | undefined {
  if (rows.length === 0) return undefined;
  const hi = maxRate ?? Math.max(...rows.map((r) => num(r.rate2)));
  const roll = randInt1(rng, 1, Math.max(1, hi));
  return rows.find((r) => num(r.rate1) <= roll && roll <= num(r.rate2));
}
