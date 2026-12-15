import { defaultGameConfig } from "../../core/configRuntime.js";
import { resourceLabel } from "../../core/resourceLabels.js";
import type { SaveData } from "../../core/types.js";
import { baowuStockOf } from "./events/baowuGain.js";

/**
 * 事件结算前后的「战利品」差分（第 12 轮：战斗胜利战果条）。
 *
 * `ApplyEventResult` 只回 `{ ok/text/packet/next/wrote }`，不带奖励明细；战斗类事件
 * （6 猎兽 / 16 切磋 / 22 除恶 / 30 全员访敌）把道具、资源、声势直接原地写进存档，
 * 因此战果只能在结算入口前后各取一份只读快照再做差分。
 *
 * 这里只读存档、不写存档，也不调用 core 里会补默认值的函数（那会顺手改存档结构）。
 * 差分只保留正增量（掉落入账），负增量（切磋败北扣仙晶、声势回落）不当作「战利品」展示；
 * 但快照本身是有符号的，测试/上层可自行比较。展示名走 core 的资源名与配置表，不写第二份常量。
 */

export type LootKind = "resource" | "prop" | "baowu" | "impetus";

export interface LootItem {
  /** 稳定键：res-<type> / prop-<id> / baowu-<id> / impetus（React key 与 testid 后缀）。 */
  key: string;
  kind: LootKind;
  /** 资源类型 1..5 / 道具 id / 宝物 id / 声势固定 0。 */
  id: number;
  name: string;
  /** 正增量（>0）。 */
  delta: number;
  /** 宝物品阶（lz_bao.pin 1..6；其它类别缺省）。 */
  pin?: number;
}

export interface LootSnapshot {
  /** 资源类型 1..5 -> 数量（1 灵石 2 仙晶 3 推演点 4 神源 5 黑曜宝玉）。 */
  resources: Record<number, number>;
  /** 道具库存：lz_prop id -> 数量（kfInfo.objs）。 */
  props: Map<number, number>;
  /** 宝物库存：lz_bao id -> 数量（baowuInfo.objs）。 */
  baowu: Map<number, number>;
  /** 声势（shijiaInfo.impetus）。 */
  impetus: number;
}

export interface LootConfigSource {
  row: (table: string, id: number) => unknown;
}

export interface LootDiffOptions {
  /** 配置源（默认 defaultGameConfig），只用于按 id 查道具/宝物中文名。 */
  config?: LootConfigSource;
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/** 道具库存快照：lz_prop id → num（只读；缺行/缺字段按 0，不修补存档）。 */
export function propStockOf(data: SaveData): Map<number, number> {
  const out = new Map<number, number>();
  const objs = data.kfInfo?.objs ?? {};
  for (const key of Object.keys(objs)) {
    const row = objs[key];
    if (!row) continue;
    const id = num(row.id) || Number(key);
    if (!Number.isFinite(id) || id <= 0) continue;
    out.set(id, num(row.num));
  }
  return out;
}

/** 结算前/后的只读快照（数值全部拷贝，不复用存档对象的引用）。 */
export function takeLootSnapshot(data: SaveData): LootSnapshot {
  const base = data.base;
  return {
    resources: {
      1: num(base?.gold),
      2: num(base?.diamond),
      3: num(base?.tuiyan),
      4: num(base?.shenyuan),
      5: num(data.dazhenInfo?.num),
    },
    props: propStockOf(data),
    baowu: baowuStockOf(data),
    impetus: num(data.shijiaInfo?.impetus),
  };
}

function tableName(config: LootConfigSource, table: string, id: number, fallback: string): {
  name: string;
  row: Record<string, unknown> | undefined;
} {
  try {
    const raw = config.row(table, id);
    if (raw && typeof raw === "object") {
      const row = raw as Record<string, unknown>;
      const name = typeof row.name === "string" && row.name !== "" ? row.name : "";
      return { name: name || fallback, row };
    }
  } catch {
    /* 表缺失/异常时回落占位名，不影响战果条渲染与结算 */
  }
  return { name: fallback, row: undefined };
}

/**
 * 结算后比结算前多出来的战利品（只取正增量，过滤 0 与负值）。
 * 顺序固定：资源 1..5 → 道具 id 升序 → 宝物（品阶降序、数量降序、id 升序）→ 声势。
 * 纯函数：不读墙钟、不碰 DOM、不写存档；名称解析失败回落「道具 #id / 宝物 #id」。
 */
export function diffLootGains(
  before: LootSnapshot,
  after: LootSnapshot,
  options: LootDiffOptions = {},
): LootItem[] {
  const config = options.config ?? defaultGameConfig;
  const items: LootItem[] = [];

  for (const type of [1, 2, 3, 4, 5]) {
    const delta = (after.resources[type] ?? 0) - (before.resources[type] ?? 0);
    if (!(delta > 0)) continue;
    items.push({ key: "res-" + type, kind: "resource", id: type, name: resourceLabel(type), delta });
  }

  const propIds = [...after.props.keys()].sort((a, b) => a - b);
  for (const id of propIds) {
    const delta = (after.props.get(id) ?? 0) - (before.props.get(id) ?? 0);
    if (!(delta > 0)) continue;
    const { name } = tableName(config, "lz_prop", id, "道具 #" + id);
    items.push({ key: "prop-" + id, kind: "prop", id, name, delta });
  }

  const baowuGains: LootItem[] = [];
  const baoIds = [...after.baowu.keys()].sort((a, b) => a - b);
  for (const id of baoIds) {
    const delta = (after.baowu.get(id) ?? 0) - (before.baowu.get(id) ?? 0);
    if (!(delta > 0)) continue;
    const { name, row } = tableName(config, "lz_bao", id, "宝物 #" + id);
    const pinRaw = Math.round(num(row?.pin));
    const pin = pinRaw >= 1 && pinRaw <= 6 ? pinRaw : undefined;
    const item: LootItem = { key: "baowu-" + id, kind: "baowu", id, name, delta };
    if (pin !== undefined) item.pin = pin;
    baowuGains.push(item);
  }
  baowuGains.sort((a, b) => (b.pin ?? 0) - (a.pin ?? 0) || b.delta - a.delta || a.id - b.id);
  items.push(...baowuGains);

  const impDelta = after.impetus - before.impetus;
  if (impDelta > 0) {
    items.push({ key: "impetus", kind: "impetus", id: 0, name: "声势", delta: impDelta });
  }
  return items;
}

/** 战果条数量后缀：资源/声势用「+N」，道具/宝物（件数）用「×N」。 */
export function lootDeltaText(item: Pick<LootItem, "kind" | "delta">): string {
  return item.kind === "resource" || item.kind === "impetus"
    ? "+" + String(item.delta)
    : "×" + String(item.delta);
}

/** 该选项是否为战斗档：6/16/22 看 applySpec.fight，30 看约定的 fight 档；婉拒不算。 */
export function isBattleOption(
  eventType: number,
  option: { id: string; applySpec?: Record<string, unknown> } | undefined,
): boolean {
  if (!option) return false;
  if (option.applySpec?.decline === true) return false;
  if (eventType === 30) return option.id === "fight";
  if (eventType === 6 || eventType === 16 || eventType === 22) return option.applySpec?.fight === true;
  return false;
}

export type PayoffOutcome = "win" | "loss" | "gain";

export interface PayoffView {
  outcome: PayoffOutcome;
  /** 左侧印章字：胜 / 败 / 得。 */
  seal: string;
  /** 标题：战果 / 战报 / 收获。 */
  title: string;
  items: LootItem[];
  /** 战果为空时的占位说明。 */
  emptyText: string;
}

/**
 * 结果区该不该出战果卡、以及卡片口径（纯函数）：
 * - 婉拒/搁置（declined）或没有落定 → 不出卡；
 * - 战斗档（battle=true）：胜负都出卡（胜→金印「胜·战果」，败→朱砂印「败·战报」），
 *   战利品 chips 只列正增量；败北无正向掉落时显示「未有斩获」；
 * - 非战斗但确有正向资源/道具入账 → 青玉「得·收获」卡；没有任何正向入账则不出卡。
 */
export function payoffOf(params: {
  battle: boolean;
  ok: boolean;
  declined: boolean;
  items: readonly LootItem[];
}): PayoffView | null {
  const { battle, ok, declined, items } = params;
  if (declined) return null;
  if (battle) {
    return ok
      ? { outcome: "win", seal: "胜", title: "战果", items: [...items], emptyText: "此战未获战利品" }
      : { outcome: "loss", seal: "败", title: "战报", items: [...items], emptyText: "未有斩获" };
  }
  if (items.length === 0) return null;
  return { outcome: "gain", seal: "得", title: "收获", items: [...items], emptyText: "" };
}
