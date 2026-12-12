/**
 * 七产业（lz_estate 101–107）：解锁扩建、六岗派人/撤人、一键取消、一键安排。
 * 依据原作 WChanye / XXSJUnclelFun.getCYRoleInfo 与报告 §7.5：
 * - 槽位 lock[6]：0 空位（已解锁）/ 成员 id（在岗）/ -1 未解锁；解锁价对 lz_estate_unlock（按 estate_id+num）。
 * - 派人 add 累加成员境界行 lz_realm.estate_add，撤人对称减；rolelock 维护已派人全集防重复派人。
 * - clearArr 一键取消：全部在岗下岗、add 归零；initRoleset 一键安排：成员按 estate_add 降序、
 *   产业按 count×output 降序依次填空岗。候选 = 已觉醒印记且非胚胎非死亡且未被 rolelock 占用。
 * - 宗门月收入复用 settlement.initGoldAdd，不重写公式。
 *
 * 注：lz_estate_unlock 尚未注册进冻结的 configRuntime（见回传集成清单）；本模块优先走
 * config 分组接口，分组为空时兜底读同一生成表 JSON（同一事实源，非手抄数值）。
 */
import type { GameConfig } from "./configRuntime.js";
import { parseNeed } from "./configRuntime.js";
import lzEstateUnlockJson from "../data/generated/tables/lz_estate_unlock.json";
import { getRole1, initGoldAdd, useConst } from "./settlement.js";
import type { SaveData } from "./types.js";

export interface EstateDeps { config: GameConfig; rng: unknown }

interface UnlockRow { id: number; estate_id: number; num: number; need: number | string; [key: string]: unknown }

const FALLBACK_UNLOCK_ROWS = (lzEstateUnlockJson as unknown as { rows: UnlockRow[] }).rows;

function numOf(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

export type EstateSaveRow = SaveData["chanyInfo"]["objs"][string];

/** 按 estate_id 取解锁行（num 升序；num 用 1-based 表示第几岗，槽位下标 = num-1）。 */
export function estateUnlockRows(deps: EstateDeps, estateId: number): UnlockRow[] {
  const fromCfg = deps.config.group("lz_estate_unlock", estateId, "estate_id") as unknown as UnlockRow[];
  const rows = fromCfg.length > 0 ? [...fromCfg] : FALLBACK_UNLOCK_ROWS.filter((r) => r.estate_id === estateId);
  rows.sort((a, b) => numOf(a.num) - numOf(b.num));
  return rows;
}

/** 解锁价 [资源类型, 数量]；免费岗（need 首段 <=0）返回 [0, 0]。 */
export function estateUnlockNeed(deps: EstateDeps, estateId: number, slot: number): [number, number] {
  const row = estateUnlockRows(deps, estateId)[slot];
  if (!row) return [0, 0];
  const p = parseNeed(row.need);
  if (p.length >= 2) return [p[0] ?? 0, p[1] ?? 0];
  return [0, 0];
}

/** 成员境界行 estate_add（产业派人加成百分比）。 */
export function estateAddOf(data: SaveData, deps: EstateDeps, roleId: number): number {
  const r1 = getRole1(data, roleId);
  if (!r1) return 0;
  const realm = deps.config.row("lz_realm", numOf(r1.jinjie));
  return realm ? numOf(realm.estate_add) : 0;
}

/** 幂等补建产业行（createNewObj2 语义）：已存在不覆盖；新建按解锁表预置六岗（免费岗 0、付费岗 -1）。 */
export function ensureEstateRow(data: SaveData, deps: EstateDeps, estateId: number): EstateSaveRow {
  const key = String(estateId);
  const existing = data.chanyInfo.objs[key];
  if (existing) {
    if (!Array.isArray(existing.lock)) existing.lock = [];
    return existing;
  }
  const lock: number[] = [];
  for (let slot = 0; slot < 6; slot++) {
    const need = estateUnlockNeed(deps, estateId, slot);
    lock.push(need[0] <= 0 ? 0 : -1);
  }
  const row: EstateSaveRow = { id: estateId, count: 0, lock, add: 0 };
  data.chanyInfo.objs[key] = row;
  return row;
}

/** 幂等补建全部七产业行，返回产业 id 数组（表序）。 */
export function ensureAllEstateRows(data: SaveData, deps: EstateDeps): number[] {
  const ids: number[] = [];
  for (const est of deps.config.rows("lz_estate")) {
    const id = numOf(est.id);
    if (id > 0) {
      ensureEstateRow(data, deps, id);
      ids.push(id);
    }
  }
  return ids;
}

export function getEstateRow(data: SaveData, estateId: number): EstateSaveRow | undefined {
  return data.chanyInfo.objs[String(estateId)];
}

function syncRolelock(data: SaveData): void {
  const assigned = new Set<number>();
  for (const row of Object.values(data.chanyInfo.objs)) {
    for (const v of row.lock ?? []) if (v > 0) assigned.add(v);
  }
  data.chanyInfo.rolelock = data.chanyInfo.rolelock.filter((id) => assigned.has(id));
  for (const id of assigned) {
    if (!data.chanyInfo.rolelock.includes(id)) data.chanyInfo.rolelock.push(id);
  }
}

/** 可派人候选（getCYRoleInfo 口径）：stamp>0、非胚胎、非死亡、未被 rolelock 占用。 */
export function estateCandidates(data: SaveData): number[] {
  const out: number[] = [];
  for (const r of Object.values(data.roleInfo1.objs)) {
    if (data.chanyInfo.rolelock.includes(r.id)) continue;
    if (numOf(r.stamp) <= 0) continue;
    if (numOf(r.embryonic) === 1 || numOf(r.death) === 1) continue;
    out.push(r.id);
  }
  return out;
}

function isCandidate(data: SaveData, roleId: number): boolean {
  return estateCandidates(data).includes(roleId);
}

export interface EstateOpResult { ok: boolean; reason?: string; cost?: [number, number] }
export type EstateOpKind = "assign" | "remove" | "unlock" | "clear" | "auto";
export interface EstateHint { text: string; isError: boolean }

/**
 * 产业窗操作提示（纯函数）：把核心守卫的拒绝原因格式化为窗口可见提示。
 * 成功返回空文本（窗口不渲染提示行）；失败含核心 reason（如尚未获得该产业场所）。
 * EstateWindow 在每次 mutate 后用它更新提示行，保证被拒时玩家能看到原因；核心整体拒绝不写盘。
 */
export function estateHintFor(result: EstateOpResult, kind: EstateOpKind): EstateHint {
  if (result.ok) return { text: "", isError: false };
  const reason = result.reason && result.reason.length > 0 ? result.reason : "操作未成功";
  const verb: Record<EstateOpKind, string> = {
    assign: "派人未成",
    remove: "撤人未成",
    unlock: "扩建未成",
    clear: "一键取消未成",
    auto: "一键安排未成",
  };
  return { text: verb[kind] + "：" + reason, isError: true };
}

/**
 * 解锁/扩建一岗：仅 -1 未解锁岗可解，价格对表并经 useConst 扣费（不足整体失败）；
 * 须已获得该产业场所（count>0，与原作点击守卫一致）。
 */
export function unlockEstateSlot(data: SaveData, deps: EstateDeps, estateId: number, slot: number): EstateOpResult {
  const row = ensureEstateRow(data, deps, estateId);
  if (!Number.isInteger(slot) || slot < 0 || slot >= row.lock.length) return { ok: false, reason: "无效岗位" };
  if (row.lock[slot] !== -1) return { ok: false, reason: "该岗位已解锁" };
  if (numOf(row.count) <= 0) return { ok: false, reason: "尚未获得该产业场所" };
  const cost = estateUnlockNeed(deps, estateId, slot);
  if (cost[0] > 0 && cost[1] > 0 && !useConst(data, cost)) return { ok: false, reason: "灵石/仙晶不足" };
  row.lock[slot] = 0;
  return { ok: true, cost };
}

/**
 * 派人到一岗（slot 须为已解锁空位或 occupied 换人）：成员须为候选（rolelock 防重复），
 * add 累加该成员 estate_add；换人时旧成员对称减去。完成后刷新宗门月收入。
 */
export function assignEstateRole(data: SaveData, deps: EstateDeps, estateId: number, slot: number, roleId: number): EstateOpResult {
  const row = ensureEstateRow(data, deps, estateId);
  if (!Number.isInteger(slot) || slot < 0 || slot >= row.lock.length) return { ok: false, reason: "无效岗位" };
  if (row.lock[slot] === -1) return { ok: false, reason: "该岗位尚未解锁" };
  if (numOf(row.count) <= 0) return { ok: false, reason: "尚未获得该产业场所" };
  if (!getRole1(data, roleId)) return { ok: false, reason: "成员不存在" };
  const occupant = row.lock[slot] ?? 0;
  if (occupant === roleId) return { ok: true };
  if (!isCandidate(data, roleId)) return { ok: false, reason: "该成员不可派工（未觉醒印记、胚胎/已故或已在岗）" };
  if (occupant > 0) {
    row.add = numOf(row.add) - estateAddOf(data, deps, occupant);
    row.lock[slot] = 0;
    data.chanyInfo.rolelock = data.chanyInfo.rolelock.filter((id) => id !== occupant);
  }
  row.lock[slot] = roleId;
  row.add = numOf(row.add) + estateAddOf(data, deps, roleId);
  if (!data.chanyInfo.rolelock.includes(roleId)) data.chanyInfo.rolelock.push(roleId);
  initGoldAdd(data, deps as never);
  return { ok: true };
}

/** 撤下一岗（slot 在岗成员下岗，add 对称减去）；空位/未解锁返回失败。 */
export function removeEstateRole(data: SaveData, deps: EstateDeps, estateId: number, slot: number): EstateOpResult {
  const row = ensureEstateRow(data, deps, estateId);
  if (!Number.isInteger(slot) || slot < 0 || slot >= row.lock.length) return { ok: false, reason: "无效岗位" };
  const occupant = row.lock[slot] ?? 0;
  if (occupant <= 0) return { ok: false, reason: occupant === 0 ? "该岗位空置" : "该岗位尚未解锁" };
  row.add = numOf(row.add) - estateAddOf(data, deps, occupant);
  if (row.add < 0) row.add = 0;
  row.lock[slot] = 0;
  data.chanyInfo.rolelock = data.chanyInfo.rolelock.filter((id) => id !== occupant);
  initGoldAdd(data, deps as never);
  return { ok: true };
}

/** 一键取消（clearArr）：全部在岗下岗、lock 在岗位归 0（-1 保持）、add 归零、rolelock 重建。 */
export function clearEstateAssignments(data: SaveData, deps: EstateDeps): EstateOpResult {
  for (const row of Object.values(data.chanyInfo.objs)) {
    for (let i = 0; i < row.lock.length; i++) {
      if ((row.lock[i] ?? 0) > 0) row.lock[i] = 0;
    }
    row.add = 0;
  }
  syncRolelock(data);
  initGoldAdd(data, deps as never);
  return { ok: true };
}

/**
 * 一键安排（initRoleset）：先全清；候选按 estate_add 降序（稳定序保持建档序），
 * 产业（count>0）按 count×output 降序依次填已解锁空岗，游标跨产业续进，已派满或候选耗尽即止。
 */
export function initEstateRoleset(data: SaveData, deps: EstateDeps): EstateOpResult {
  ensureAllEstateRows(data, deps);
  clearEstateAssignments(data, deps);
  const candidates = estateCandidates(data)
    .map((id) => ({ id, add: estateAddOf(data, deps, id) }))
    .sort((a, b) => b.add - a.add)
    .map((c) => c.id);
  const estates = Object.values(data.chanyInfo.objs)
    .filter((row) => numOf(row.count) > 0)
    .map((row) => {
      const est = deps.config.row("lz_estate", row.id);
      return { row, score: numOf(row.count) * (est ? numOf(est.output) : 0) };
    })
    .sort((a, b) => b.score - a.score);
  let cursor = 0;
  for (const { row } of estates) {
    for (let slot = 0; slot < row.lock.length && cursor < candidates.length; slot++) {
      if (row.lock[slot] !== 0) continue;
      const roleId = candidates[cursor] as number;
      cursor += 1;
      row.lock[slot] = roleId;
      row.add = numOf(row.add) + estateAddOf(data, deps, roleId);
      data.chanyInfo.rolelock.push(roleId);
    }
    if (cursor >= candidates.length) break;
  }
  initGoldAdd(data, deps as never);
  return { ok: true };
}

export interface EstateView {
  id: number;
  name: string;
  unit: string;
  grade: number;
  output: number;
  count: number;
  add: number;
  lock: number[];
  /** 单产业月收入（即 initGoldAdd 内单项公式，供展示）。 */
  income: number;
}

/** 产业展示行（幂等补建后读表）；income 与 initGoldAdd 单项同式。 */
export function listEstates(data: SaveData, deps: EstateDeps): EstateView[] {
  ensureAllEstateRows(data, deps);
  const out: EstateView[] = [];
  for (const est of deps.config.rows("lz_estate")) {
    const id = numOf(est.id);
    const row = data.chanyInfo.objs[String(id)];
    if (!row) continue;
    const output = numOf(est.output);
    const count = numOf(row.count);
    const add = numOf(row.add);
    out.push({
      id,
      name: typeof est.name === "string" ? est.name : ("产业" + id),
      unit: typeof est.unit === "string" ? est.unit : "",
      grade: numOf(est.grade),
      output,
      count,
      add,
      lock: [...row.lock],
      income: count > 0 ? Math.floor(output * count * (1 + add / 100)) : 0,
    });
  }
  return out;
}

/** 刷新宗门月收入（复用 settlement.initGoldAdd）。 */
export function refreshEstateIncome(data: SaveData, deps: EstateDeps): number {
  ensureAllEstateRows(data, deps);
  return initGoldAdd(data, deps as never);
}
