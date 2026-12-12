
/**
 * 成员排序口径（P1 成员线，对应原作 XXSJPaixuhun）：
 * - 五维：tianz 天资 / jinjie 境界 / age 年龄 / tabId 辈分 / body 灵根；
 *   每维正序（1/3/5/7/9）与逆序（2/4/6/8/10），旧编码 1..10 与排序方向表一致，
 *   并提供以维度名调用的现代面（sortRolesBy）。
 * - 四维综合（atkPaixu 的 roleInfo2 面与 baowu3/baowu4）：主分 att+hp+def+speed，
 *   依次比 xx_rate → bj_rate → pf_rate → ft_rate → mm_rate，最后 id 决胜。
 * 方向约定：desc＝从高到低（数值大者居前），asc＝从低到高。
 * 原作 chanye/atkPaixu 中「n 为真时 d-f（降序）、n 为假时 f-d（升序）」，
 * 且 id 列表 [2,4,6,7,10] 为升序档——本模块 asc/desc 与之一一对应。
 * 纯函数：不改输入数组，缺行按 0 处理。
 */
import type { SaveData, RoleInfo1Row, RoleInfo2Row } from "./types.js";
import { getRole1 } from "./settlement.js";

export type RoleSortDim = "tianz" | "jinjie" | "age" | "tabId" | "body";
export type SortDir = "desc" | "asc";

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function r1Of(data: SaveData, id: number): RoleInfo1Row | undefined {
  return data.roleInfo1.objs[String(id)] ?? getRole1(data, id);
}

function r2Of(data: SaveData, id: number): RoleInfo2Row | undefined {
  return data.roleInfo2.objs[String(id)];
}

export function roleDimValue(data: SaveData, roleId: number, dim: RoleSortDim): number {
  const r = r1Of(data, roleId);
  if (!r) return 0;
  return num(r[dim]);
}

/** 四维综合主分 = att+hp+def+speed（缺行按 0）。 */
export function roleFourSum(data: SaveData, roleId: number): number {
  const r2 = r2Of(data, roleId);
  if (!r2) return 0;
  return num(r2.att) + num(r2.hp) + num(r2.def) + num(r2.speed);
}

const RATE_KEYS = ["xx_rate", "bj_rate", "pf_rate", "ft_rate", "mm_rate"] as const;

/**
 * 四维综合比较（baowu3 口径）：主分相同依次比 xx_rate→bj_rate→pf_rate→ft_rate→mm_rate，
 * 再比 id（原文 e.id-t.id，即 id 大者居前）。dir=desc 时整体取反（从高到低）。
 */
export function compareFourDim(data: SaveData, aId: number, bId: number, dir: SortDir = "desc"): number {
  const a = r2Of(data, aId);
  const b = r2Of(data, bId);
  const sumA = roleFourSum(data, aId);
  const sumB = roleFourSum(data, bId);
  let cmp = 0;
  if (sumA !== sumB) cmp = sumB - sumA;
  else {
    for (const k of RATE_KEYS) {
      const va = a ? num(a[k]) : 0;
      const vb = b ? num(b[k]) : 0;
      if (va !== vb) {
        cmp = vb - va;
        break;
      }
    }
    if (cmp === 0) cmp = bId - aId;
  }
  return dir === "desc" ? cmp : -cmp;
}

/**
 * 五维排序（chanye 口径）：按 roleInfo1 字段值比较，正/逆序由 dir 决定。
 * 同值时按 id 决胜保持确定性：desc 时 id 大者居前（与原文 e-f 的隐含序一致的确定化）。
 */
export function compareByDim(data: SaveData, aId: number, bId: number, dim: RoleSortDim, dir: SortDir = "desc"): number {
  const va = roleDimValue(data, aId, dim);
  const vb = roleDimValue(data, bId, dim);
  if (va !== vb) return dir === "desc" ? vb - va : va - vb;
  return dir === "desc" ? bId - aId : aId - bId;
}

const DIM_BY_CODE: Record<number, RoleSortDim> = {
  1: "tianz",
  2: "tianz",
  3: "jinjie",
  4: "jinjie",
  5: "age",
  6: "age",
  7: "tabId",
  8: "tabId",
  9: "body",
  10: "body",
};

/** 旧编码 1..10 → 维度与方向（原文 [2,4,6,7,10] 为升序档，其余降序）。 */
export function sortCodeToDimDir(code: number): { dim: RoleSortDim; dir: SortDir } | null {
  const dim = DIM_BY_CODE[code];
  if (!dim) return null;
  const ascCodes = new Set([2, 4, 6, 8, 10]);
  return { dim, dir: ascCodes.has(code) ? "asc" : "desc" };
}

/** 按旧编码 1..10 排序 id 列表（不改进输入数组）。code 非法时按 id 升序兜底。 */
export function sortRoleIdsByCode(data: SaveData, ids: readonly number[], code: number): number[] {
  const dd = sortCodeToDimDir(code);
  const out = [...ids];
  if (!dd) return out.sort((a, b) => a - b);
  out.sort((a, b) => compareByDim(data, a, b, dd.dim, dd.dir));
  return out;
}

/** 按维度名 + 方向排序 id 列表（现代面）。 */
export function sortRolesBy(data: SaveData, ids: readonly number[], dim: RoleSortDim, dir: SortDir = "desc"): number[] {
  return [...ids].sort((a, b) => compareByDim(data, a, b, dim, dir));
}

/** 四维综合排序 id 列表（atkPaixu roleInfo2 口径）。 */
export function sortRolesByFourDim(data: SaveData, ids: readonly number[], dir: SortDir = "desc"): number[] {
  return [...ids].sort((a, b) => compareFourDim(data, a, b, dir));
}

/** 对全部成员按维度排序（过滤死亡/胚胎由调用方决定；此处按 objs 全量）。 */
export function sortedMemberIds(data: SaveData, dim: RoleSortDim, dir: SortDir = "desc"): number[] {
  const ids = Object.keys(data.roleInfo1.objs).map(Number).filter((n) => Number.isFinite(n));
  return sortRolesBy(data, ids, dim, dir);
}
