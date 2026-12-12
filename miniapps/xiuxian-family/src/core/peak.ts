/**
 * 仙峰核心（对应原作 WXianFeng 数值面）：槽位占用、手动分配/撤人、按表升级、一键分配。
 * 容量与加成取当前行 lz_peak（groupRow(id, lv-1) 口径，与 settlement.changeRoleExpGet 一致）；
 * 升级须同满足评价阶 need_lv 与消耗 need；升级后对槽内成员即时重算修为（afterLvUp）。
 */
import type { GameConfig, ConfigRow } from "./configRuntime.js";
import type { SaveData, RoleInfo1Row } from "./types.js";
import type { RandomSource } from "./random.js";
import {
  changeRoleExpGet,
  checkConst,
  findFamilyNoBaby,
  getRole1,
  peakOccupants,
  useConst,
} from "./settlement.js";

export interface PeakDeps { config: GameConfig; rng: RandomSource }

export function num(v: unknown): number { return typeof v === "number" && Number.isFinite(v) ? v : 0; }

/**
 * 仙峰行定位（双口径兼容）：
 * - 行-id 口径（P0 settlement 与既有 fixtures 约定）：xFInfo.id 为当前行 id（如 30101），升级＝id 进位到同 order 下一行、lv 保持 1，
 *   这样 P0 的 groupRow("lz_peak", id, "id", lv-1) 与 changeRoleExpGet 仍命中当前行。
 * - order 口径（原作 createNewObj2("xFInfo", order)）：xFInfo.id 为 order（1..27），lv 为行下标+1。
 * 两种建行方式都可被本模块读取/升级；集成时建议全仓统一为行-id 口径（见回传集成清单）。
 */
export function peakRowsFor(config: GameConfig, peakId: number): readonly ConfigRow[] {
  const direct = config.row("lz_peak", peakId);
  if (direct) {
    const byOrder = config.group("lz_peak", num(direct.order), "order");
    return byOrder.length ? byOrder : [direct];
  }
  return config.group("lz_peak", peakId, "order");
}
export function peakCurrentIndex(config: GameConfig, peakId: number, lv: number): number {
  const direct = config.row("lz_peak", peakId);
  if (direct) {
    const rows = peakRowsFor(config, peakId);
    const ix = rows.findIndex((r) => num(r.id) === peakId);
    return ix >= 0 ? ix : Math.max(0, lv - 1);
  }
  return Math.max(0, lv - 1);
}
export function peakRowFor(config: GameConfig, peakId: number, lv: number): ConfigRow | undefined {
  const rows = peakRowsFor(config, peakId);
  return rows[peakCurrentIndex(config, peakId, lv)] ?? rows[0];
}
export function peakNextRowFor(config: GameConfig, peakId: number, lv: number): ConfigRow | undefined {
  const rows = peakRowsFor(config, peakId);
  return rows[peakCurrentIndex(config, peakId, lv) + 1];
}
export function peakRows(config: GameConfig, peakId: number): readonly ConfigRow[] {
  return peakRowsFor(config, peakId);
}

/** 评价阶门槛：当前家族评价阶 titId 是否达到该行 need_lv。 */
export function peakTitleOk(data: SaveData, deps: PeakDeps, peakId: number, lv: number): boolean {
  const row = peakRowFor(deps.config, peakId, lv);
  if (!row) return false;
  return num(data.shijiaInfo.titId) >= num(row.need_lv);
}

export function peakCapacityFor(data: SaveData, deps: PeakDeps, peakId: number): number {
  const xf = data.xFInfo.objs[String(peakId)];
  const row = peakRowFor(deps.config, peakId, xf ? xf.lv : 1);
  return row ? num(row.num) : 0;
}
export function peakOccupantsOf(data: SaveData, peakId: number): number[] {
  return peakOccupants(data, peakId);
}

function clearMemberPeak(data: SaveData, deps: PeakDeps, roleId: number): void {
  const r1 = getRole1(data, roleId);
  if (!r1) return;
  const prev = num(r1.peak);
  if (prev) {
    const xf = data.xFInfo.objs[String(prev)];
    if (xf && Array.isArray(xf.num)) {
      for (let t = 0; t < xf.num.length; t++) if (xf.num[t] === roleId) xf.num[t] = 0;
    }
  }
  for (const xf of Object.values(data.xFInfo.objs)) {
    if (!Array.isArray(xf.num)) continue;
    for (let t = 0; t < xf.num.length; t++) if (xf.num[t] === roleId) xf.num[t] = 0;
  }
  r1.peak = 0;
  changeRoleExpGet(data, deps, roleId);
}

export type AssignPeakResult = "ok" | "no-peak" | "no-role" | "bad-slot" | "full";

/**
 * 手动分配：目标槽已有人则替换（先撤旧人）；成员此前占别峰则先撤出；
 * 一人一峰、峰可多人；槽位须在当前行容量 num 内，越界拒绝不改状态。
 */
export function assignPeakMember(data: SaveData, deps: PeakDeps, peakId: number, slot: number, roleId: number): AssignPeakResult {
  const xf = data.xFInfo.objs[String(peakId)];
  if (!xf) return "no-peak";
  const r1 = getRole1(data, roleId);
  if (!r1) return "no-role";
  if (!Number.isInteger(slot) || slot < 0) return "bad-slot";
  const cap = peakCapacityFor(data, deps, peakId);
  if (slot >= cap) return "full";
  if (!Array.isArray(xf.num)) xf.num = [];
  while (xf.num.length < cap) xf.num.push(0);
  const occupant = xf.num[slot];
  if (occupant && occupant !== roleId) clearMemberPeak(data, deps, occupant);
  if (num(r1.peak) !== peakId) clearMemberPeak(data, deps, roleId);
  else {
    for (let t = 0; t < xf.num.length; t++) if (xf.num[t] === roleId && t !== slot) xf.num[t] = 0;
  }
  xf.num[slot] = roleId;
  r1.peak = peakId;
  changeRoleExpGet(data, deps, roleId);
  return "ok";
}

/** 撤人：清峰槽与成员 peak 并即时重算其修为；不在峰上则幂等返回 false。 */
export function removePeakMember(data: SaveData, deps: PeakDeps, peakId: number, slot: number): boolean {
  const xf = data.xFInfo.objs[String(peakId)];
  if (!xf || !Array.isArray(xf.num)) return false;
  const rid = xf.num[slot];
  if (!rid) return false;
  clearMemberPeak(data, deps, rid);
  return true;
}

/** 一键取消辅助：全员撤峰并清槽（含残留占用），成员修为即时重算。 */
export function onekeyCancelPeak(data: SaveData, deps: PeakDeps): void {
  for (const xf of Object.values(data.xFInfo.objs)) {
    if (!Array.isArray(xf.num)) xf.num = [];
    for (let t = 0; t < xf.num.length; t++) {
      const rid = xf.num[t];
      if (!rid) continue;
      xf.num[t] = 0;
      const r1 = getRole1(data, rid);
      if (r1) {
        r1.peak = 0;
        changeRoleExpGet(data, deps, rid);
      }
    }
  }
  for (const r1 of Object.values(data.roleInfo1.objs)) {
    if (num(r1.peak) !== 0) {
      r1.peak = 0;
      changeRoleExpGet(data, deps, r1.id);
    }
  }
}

export type UpgradePeakResult = "ok" | "no-peak" | "maxed" | "title-locked" | "cannot-afford";

/**
 * 按下一行 need_lv（评价阶）与 need（消耗）对表升级：评价阶不足或资源不足均拒绝且不扣费；
 * 成功后 lv 钳至该峰行数，并对槽内成员即时重算修为（afterLvUp）。
 */
export function upgradePeak(data: SaveData, deps: PeakDeps, peakId: number): UpgradePeakResult {
  const xf = data.xFInfo.objs[String(peakId)];
  if (!xf) return "no-peak";
  const rows = peakRowsFor(deps.config, peakId);
  if (rows.length === 0) return "no-peak";
  const ix = peakCurrentIndex(deps.config, peakId, xf.lv);
  const next = rows[ix + 1];
  if (!next) return "maxed";
  if (num(data.shijiaInfo.titId) < num(next.need_lv)) return "title-locked";
  const needRaw = next.need;
  let need: [number, number] | null = null;
  if (typeof needRaw === "string" && needRaw.includes("|")) {
    const p = needRaw.split("|").map((s) => parseInt(s, 10));
    if (p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])) need = [p[0], p[1]];
  }
  if (need) {
    if (!checkConst(data, need)) return "cannot-afford";
    if (!useConst(data, need)) return "cannot-afford";
  }
  const occupants = peakOccupants(data, peakId);
  if (deps.config.row("lz_peak", peakId)) {
    // 行-id 口径：id 进位到下一行、lv 保持 1，并同步槽内成员的 peak 归属与表键
    xf.id = num(next.id);
    xf.lv = 1;
    delete data.xFInfo.objs[String(peakId)];
    data.xFInfo.objs[String(xf.id)] = xf;
    for (const rid of occupants) {
      const r1 = getRole1(data, rid);
      if (r1) r1.peak = xf.id;
    }
  } else {
    xf.lv = ix + 2;
  }
  for (const rid of occupants) changeRoleExpGet(data, deps, rid);
  return "ok";
}

export type PeakSortDim = 1 | 2 | 3;

/** xianfengFenpei 维度比较器（原作口径）：1 天资降/2 境界降/3 年岁轻；并列 id 升序确定化。未知维度回退天资。 */
export function peakFenpeiComparator(dim: number): (a: RoleInfo1Row, b: RoleInfo1Row) => number {
  const tie = (a: RoleInfo1Row, b: RoleInfo1Row) => a.id - b.id;
  if (dim === 2) return (a, b) => (b.jinjie - a.jinjie) || tie(a, b);
  if (dim === 3) return (a, b) => (a.age - b.age) || tie(a, b);
  return (a, b) => (b.tianz - a.tianz) || tie(a, b);
}

export function peakCandidates(data: SaveData): RoleInfo1Row[] {
  return findFamilyNoBaby(data).filter((r) => !!r.stamp);
}

/**
 * 一键分配：先显式清空全员 peak 与全部峰槽（含容量外残留占用，修原作残留问题）再重算；
 * 候选同功法口径；峰按当前行 add 降序（并列 id 升序）依次填满容量槽，同步 changeRoleExpGet。
 */
export function fenpeiXianfengSorted(data: SaveData, deps: PeakDeps, sortDim?: number): void {
  for (const r1 of Object.values(data.roleInfo1.objs)) r1.peak = 0;
  for (const xf of Object.values(data.xFInfo.objs)) {
    if (!Array.isArray(xf.num)) xf.num = [];
    for (let t = 0; t < xf.num.length; t++) xf.num[t] = 0;
  }
  const dim = sortDim ?? (num(data.sortType.xianfengfpSort) || 1);
  const candidates = [...peakCandidates(data)].sort(peakFenpeiComparator(dim));
  const peaks = Object.values(data.xFInfo.objs).map((xf) => {
    const row = peakRowFor(deps.config, xf.id, xf.lv);
    return { xf, add: row ? num(row.add) : 0, cap: row ? num(row.num) : 0 };
  }).sort((a, b) => (b.add - a.add) || (a.xf.id - b.xf.id));
  let cursor = 0;
  for (const p of peaks) {
    let slot = 0;
    for (let i = cursor; i < candidates.length; i++) {
      const c = candidates[i];
      c.peak = p.xf.id;
      p.xf.num[slot] = c.id;
      cursor += 1;
      slot += 1;
      changeRoleExpGet(data, deps, c.id);
      if (slot >= p.cap) break;
    }
  }
  for (const c of candidates) changeRoleExpGet(data, deps, c.id);
}

export { changeRoleExpGet };
