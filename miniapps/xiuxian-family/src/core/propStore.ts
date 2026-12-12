/**
 * 库房道具库存（kfInfo 行 {id, num}）：增减、出售；奇物/尸体只能卖或祭，无直接使用路径。
 * 数值全部经 GameConfig 读真实生成表 lz_prop，不手抄表值。
 * 资源口径与 settlement.ts 的 addConst 一致，名字取 core/resourceLabels.ts 单点
 * （原作 xxGoldStrgt：1 灵石 2 仙晶 3 推演点 4 神源 5 黑曜宝玉）。
 */
import type { GameConfig } from "./configRuntime.js";
import { parseNeed } from "./configRuntime.js";
import { RESOURCE_LABELS } from "./resourceLabels.js";
import { addConst } from "./settlement.js";
import type { SaveData } from "./types.js";

export interface EconomyDeps { config: GameConfig; rng?: unknown }

/** 资源显示名：全仓单点（core/resourceLabels.ts）。旧表把 type5 写成「大阵宝玉」，原文为「黑曜宝玉」。 */
export const RESOURCE_NAMES: Record<number, string> = RESOURCE_LABELS;

export function resourceName(type: number): string {
  return RESOURCE_NAMES[type] ?? ("资源" + type);
}

export interface PropTableRow {
  id: number;
  type: number;
  name: string;
  grade: number;
  use_award?: number | string;
  useAward?: unknown;
  guard_exp?: number;
  award?: number | string;
  [key: string]: unknown;
}

function numOf(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/** award/use_award 串（"2|6"）→ [type, count]；非法返回 null。 */
export function parseAwardPair(v: unknown): [number, number] | null {
  const p = parseNeed(v);
  if (p.length < 2) return null;
  const t = p[0] ?? 0;
  const c = p[1] ?? 0;
  if (!Number.isFinite(t) || !Number.isFinite(c)) return null;
  return [t, c];
}

export function propTableRow(config: GameConfig, propId: number): PropTableRow | undefined {
  return config.row("lz_prop", propId) as unknown as PropTableRow | undefined;
}

/** 幂等补建库存行（createNewObj2 语义）：已存在不覆盖。 */
export function ensurePropRow(data: SaveData, propId: number): { id: number; num: number } {
  const key = String(propId);
  const existing = data.kfInfo.objs[key];
  if (existing) return existing;
  const row = { id: propId, num: 0 };
  data.kfInfo.objs[key] = row;
  return row;
}

export function propNum(data: SaveData, propId: number): number {
  const row = data.kfInfo.objs[String(propId)];
  return row ? numOf(row.num) : 0;
}

/** 入库（count 须为正整数）。返回是否成功。 */
export function addProp(data: SaveData, propId: number, count: number): boolean {
  if (!Number.isInteger(count) || count <= 0) return false;
  ensurePropRow(data, propId).num += count;
  return true;
}

/** 出库；库存不足整体失败不部分扣除。 */
export function removeProp(data: SaveData, propId: number, count: number): boolean {
  if (!Number.isInteger(count) || count <= 0) return false;
  const row = data.kfInfo.objs[String(propId)];
  if (!row || numOf(row.num) < count) return false;
  row.num -= count;
  return true;
}

export interface PropView {
  id: number;
  type: number;
  name: string;
  grade: number;
  num: number;
  /** 出售价 [资源类型, 单价]；表里缺失为 null。 */
  sell: [number, number] | null;
  /** 祭产 [资源类型, 数量]（奇物祭/牲祭用），缺失为 null。 */
  useAward: [number, number] | null;
  guardExp: number;
}

/** 当前库存视图（仅 num>0；type 过滤可选）。按 id 升序。 */
export function listProps(data: SaveData, config: GameConfig, type?: number): PropView[] {
  const out: PropView[] = [];
  for (const row of Object.values(data.kfInfo.objs)) {
    const n = numOf(row.num);
    if (n <= 0) continue;
    const t = propTableRow(config, row.id);
    if (!t) continue;
    if (type !== undefined && numOf(t.type) !== type) continue;
    out.push({
      id: row.id,
      type: numOf(t.type),
      name: typeof t.name === "string" ? t.name : ("道具" + row.id),
      grade: numOf(t.grade),
      num: n,
      sell: parseAwardPair(t.award),
      useAward: parseAwardPair(t.use_award),
      guardExp: numOf(t.guard_exp),
    });
  }
  out.sort((a, b) => a.id - b.id);
  return out;
}

export interface SellResult {
  ok: boolean;
  reason?: string;
  /** 实际到账 [资源类型, 总量]。 */
  gained?: [number, number];
}

/** 出售 count 件：按 lz_prop.award 对表加资源并扣库存（单机本地直发）。 */
export function sellProp(data: SaveData, config: GameConfig, propId: number, count = 1): SellResult {
  if (!Number.isInteger(count) || count <= 0) return { ok: false, reason: "出售数量须为正整数" };
  const t = propTableRow(config, propId);
  if (!t) return { ok: false, reason: "未知道具" };
  const sell = parseAwardPair(t.award);
  if (!sell) return { ok: false, reason: "该道具不可出售" };
  if (!removeProp(data, propId, count)) return { ok: false, reason: "库房该道具数量不足" };
  const gained: [number, number] = [sell[0], sell[1] * count];
  addConst(data, gained);
  return { ok: true, gained };
}
