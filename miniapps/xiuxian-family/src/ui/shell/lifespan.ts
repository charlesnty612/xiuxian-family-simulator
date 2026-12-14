/**
 * 寿元预警（V2.1 §2）：**纯展示、只读**。
 *
 * 口径：
 * - 寿元上限只从「已有的数据」里读：先成员行（`life` / `shouyuan` / `lifespan` / `maxAge` 等），
 *   再境界行（`lz_realm` 同一批字段）；读到有限正数才算有寿元口径；
 * - 剩余寿元 = 上限 − 年龄；不足 `LIFESPAN_WARN_YEARS`（10 年）给温和预警；
 * - **读不到寿元上限就返回 null、不画角标**：宁可没有预警，也不在 UI 层凭空造一条规则
 *   （结算与寿元口径属于 `src/core/**`，本层不改）。当前存档行与 `lz_realm` 表都没有寿元字段，
 *   因此这一路在现版本不会出角标；一旦数据侧补上字段，角标自动生效。
 */

export const LIFESPAN_WARN_YEARS = 10;

/** 依次尝试的寿元上限字段名（成员行与境界行同用）。 */
export const LIFESPAN_LIMIT_KEYS = ["life", "shouyuan", "lifespan", "maxAge", "lifeMax", "ageMax"] as const;

export interface LifespanInfo {
  /** 寿元上限（岁）。 */
  limit: number;
  /** 当前年龄（岁）。 */
  age: number;
  /** 剩余寿元（岁，可能为负）。 */
  remain: number;
  /** 剩余不足 10 年。 */
  warn: boolean;
}

function rowOf(v: unknown): Record<string, unknown> | null {
  if (!v || typeof v !== "object") return null;
  return v as Record<string, unknown>;
}

function numOf(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
}

/** 从一行数据里读寿元上限；没有可用字段返回 null。 */
export function lifespanLimitOfRow(row: unknown): number | null {
  const r = rowOf(row);
  if (!r) return null;
  for (const key of LIFESPAN_LIMIT_KEYS) {
    const v = numOf(r[key]);
    if (v !== null && v > 0) return v;
  }
  return null;
}

/** 寿元上限：成员行优先，其次境界行；都没有返回 null。 */
export function lifespanLimitOf(memberRow: unknown, realmRow: unknown): number | null {
  return lifespanLimitOfRow(memberRow) ?? lifespanLimitOfRow(realmRow);
}

/**
 * 在世成员的寿元信息；已故 / 胚胎 / 缺寿元上限 / 缺年龄都返回 null（不预警）。
 */
export function lifespanInfoOf(memberRow: unknown, realmRow: unknown): LifespanInfo | null {
  const r = rowOf(memberRow);
  if (!r) return null;
  if (numOf(r.death) === 1) return null;
  if (numOf(r.embryonic) === 1) return null;
  const limit = lifespanLimitOf(r, realmRow);
  if (limit === null) return null;
  const age = numOf(r.age);
  if (age === null) return null;
  const remain = limit - age;
  return { limit, age, remain, warn: remain < LIFESPAN_WARN_YEARS };
}

/** 预警角标文案（温和提示，不写「必死」这类断言）。 */
export function lifespanWarnText(info: LifespanInfo): string {
  const remain = Math.max(0, Math.floor(info.remain));
  return "寿元将尽（余 " + remain + " 年）";
}
