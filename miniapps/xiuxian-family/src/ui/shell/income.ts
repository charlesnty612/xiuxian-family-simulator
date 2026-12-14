import type { GameConfig } from "../../core/configRuntime.js";
import type { SaveData } from "../../core/types.js";

/**
 * 灵石月净增率估算（V2 §1.4）：**只读**，不调用任何写存档算子。
 *
 * 口径（复刻 `initGoldAdd` / `lingshiCostRole` / `monthLsUseSettle` 的公式，但只读字段 + 只读查表）：
 * - 月收入 = Σ 已获得产业 `floor(lz_estate.output × count × (1 + add/100))` + `base.duishouAdd`；
 * - 月耗   = Σ 在世非胚胎成员月耗（优先读 `roleInfo3.lsUse` 缓存，缺失时按 `lz_realm.use` 只读重算；
 *            `isXl < 0` 满级仙路不参与扣费）；
 * - 净增   = 收入 − 月耗；`paid` 是按「够付才扣」的保守实付口径（仅用于说明，不改任何字段）。
 *
 * 一次性灵石事件（奖励 / 采购 / 邮件附件等）不计入经常性月收支。
 */

export interface MonthlyNetGold {
  income: number;
  expense: number;
  net: number;
  paidExpense: number;
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function rowNumber(config: GameConfig, table: string, id: number, field: string): number {
  try {
    const row = config.row(table, id) as Record<string, unknown> | undefined;
    return row ? num(row[field]) : 0;
  } catch {
    return 0;
  }
}

/** 预计月收入（灵石/月）。 */
export function estimateMonthlyIncome(data: SaveData, config: GameConfig): number {
  let income = 0;
  const rows = data.chanyInfo?.objs ?? {};
  for (const key of Object.keys(rows)) {
    const row = rows[key];
    if (!row) continue;
    const count = num(row.count);
    if (count <= 0) continue;
    const output = rowNumber(config, "lz_estate", num(row.id), "output");
    if (output <= 0) continue;
    income += Math.floor(output * count * (1 + num(row.add) / 100));
  }
  income += num(data.base?.duishouAdd);
  return income;
}

/** 预计月耗（灵石/月，满负荷口径）。 */
export function estimateMonthlyExpense(data: SaveData, config: GameConfig): number {
  let expense = 0;
  const r1 = data.roleInfo1?.objs ?? {};
  const r3 = data.roleInfo3?.objs ?? {};
  for (const key of Object.keys(r1)) {
    const m = r1[key];
    if (!m || m.death || m.embryonic) continue;
    const info = r3[key] ?? r3[String(m.id)];
    if (!info) continue;
    if (num(info.isXl) < 0) continue;
    const cached = info.lsUse;
    const use = typeof cached === "number" && Number.isFinite(cached) ? cached : rowNumber(config, "lz_realm", num(m.jinjie), "use");
    if (use > 0) expense += use;
  }
  return expense;
}

/** 灵石月净增率。 */
export function estimateMonthlyNetGold(data: SaveData, config: GameConfig): MonthlyNetGold {
  const income = estimateMonthlyIncome(data, config);
  const expense = estimateMonthlyExpense(data, config);

  // 保守实付口径：按月耗降序「够付才扣」，只用余额 + 本月收入做能力判定，不改任何字段。
  const costs: number[] = [];
  const r1 = data.roleInfo1?.objs ?? {};
  const r3 = data.roleInfo3?.objs ?? {};
  for (const key of Object.keys(r1)) {
    const m = r1[key];
    if (!m || m.death || m.embryonic) continue;
    const info = r3[key] ?? r3[String(m.id)];
    if (!info || num(info.isXl) < 0) continue;
    const cached = info.lsUse;
    const use = typeof cached === "number" && Number.isFinite(cached) ? cached : rowNumber(config, "lz_realm", num(m.jinjie), "use");
    if (use > 0) costs.push(use);
  }
  costs.sort((a, b) => b - a);
  let remaining = income + num(data.base?.gold);
  let paid = 0;
  for (const c of costs) {
    if (remaining >= c) {
      remaining -= c;
      paid += c;
    }
  }

  return { income, expense, net: income - expense, paidExpense: paid };
}
