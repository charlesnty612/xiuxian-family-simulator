/**
 * 炼器（P2-A）：家族/成员的炼器系数、晋阶与宝物四维补差预览。
 *
 * 原文依据（只读反编译）：
 * - `XXSJUnclelFun.setRoleInfoPageBao`：装备注入时系数取 **成员本人** 的炼器品阶
 *   `l = lz_refiner[roleInfo1.lianqi].value / 100`（无炼器品阶时 `l` 保持 1），
 *   仅对 pageSt=`["att","hp","def","speed"]` 四维做 `floor(宝物值 × l)`，其余字段直加；
 * - `XXSJUnclelFun.addFamilyLianqi(roleId, newId, oldId=null)`：晋阶时
 *   `i = lz_refiner[newId].value/100 - lz_refiner[oldId].value/100`（oldId 为空时减 1），
 *   对本人已装备的 type1/type2 宝物按 `floor(i × 宝物值)` 补差/扣差，再 `setRoleInfoPage`。
 * - `WTufashijian84.addlianqi`：`addFamilyLianqi(id, 旧品阶+1, 旧品阶)` 后 `roleInfo1.lianqi++`；
 *   `init` 先免费 +1，再可付 `lz_refiner[当前品阶].need` 再 +1（need 首项为 0 时按钮隐藏）。
 * - `WTufashijian81`（初入炼器）：视频档 → `lianqi=1` + `addFamilyLianqi(id,1)` + 生平 `[13, age, 1]`；
 *   另一档 `randInt(1,1000)<=300` 才成功。
 * - `SJHomeTufa.intoLianqi/updateLianqi`：门槛 `lz_event_rate[538]/[539]` + `getNewOpen(100008)`；
 *   候选 `sjFamilylianqi`（stamp>0、非胚胎、非死亡、lianqi<=0）与
 *   `sjLianqiRoleUpInfo`（存活、lianqi>0、`lz_refiner[lianqi+1]` 存在且 `jinjie >= next.realm_id`）。
 *
 * 重要口径：**原文的补差是按人（该成员本人）**，`addFamilyLianqi` 里的 Family 指「作用在族人的宝物上」。
 * `src/core/baowu.ts` 的 `reapplyLianqiValue` 是本移植给宝物线提供的**全族变体**（炼器师晋阶后统一重算全族），
 * 两者不是同一函数：本文件只按原文对**该成员**补差，不调用全族变体。
 *
 * 拥有者：「炼器」子 Agent。宝物线只 import `familyLianqiValue`/`roleLianqiValue`，不得修改本文件。
 */
import type { ConfigRow } from "./configRuntime.js";
import { parseNeed } from "./configRuntime.js";
import {
  applyRolePage, checkConst, getRole1, getRole3, useConst,
} from "./settlement.js";
import type { SettlementDeps } from "./settlement.js";
import type { RoleInfo1Row, SaveData } from "./types.js";
import { RESOURCE_LABELS } from "./resourceLabels.js";

/** 无炼器品阶时的基准系数（百分比，100 = 不放大）。 */
export const LIANQI_BASE = 100;
/** 炼器品阶表（原作 lz_refiner，10 行：一品..神品）。 */
export const LIANQI_TABLE = "lz_refiner";
/** 原文 `pageSt` 中受炼器系数影响的四维（顺序与 body 1..4 型一致）。 */
export const LIANQI_STAT_KEYS = ["att", "hp", "def", "speed"] as const;
export type LianqiStatKey = (typeof LIANQI_STAT_KEYS)[number];

/** 初次入门的解锁图标（原作 `SJHomeTufa.intoLianqi` 的 `getNewOpen(100008)`）。 */
export const LIANQI_OPEN_ID = 100008;

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}
function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

/** 资源消耗（与事件 EventResourceCost 同形，core 不 import events 类型）。 */
export interface LianqiNeed {
  type: number;
  amount: number;
  label: string;
}

export interface LianqiTierInfo {
  id: number;
  name: string;
  value: number;
  grade: number;
  realmId: number;
  need: LianqiNeed[];
  /** 本族该品阶的存活成员数（不含胚胎/死亡）。 */
  count: number;
}

export interface LianqiDeltaItem {
  slot: number;
  baowuId: number;
  name: string;
  stats: Record<LianqiStatKey, number>;
}

export interface LianqiDeltaPreview {
  roleId: number;
  from: number;
  to: number;
  fromValue: number;
  toValue: number;
  /** 百分比系数差（to - from，单位与 100 基准一致）。 */
  delta: number;
  /** 四维合计补差（floor 后逐件求和）。 */
  stats: Record<LianqiStatKey, number>;
  items: LianqiDeltaItem[];
}

export interface LianqiPromoteResult {
  ok: boolean;
  text: string;
  from: number;
  to: number;
  /** 本次总系数变化（免费档=一阶差；付费档=两阶差之和）。 */
  delta: number;
}

function emptyStats(): Record<LianqiStatKey, number> {
  return { att: 0, hp: 0, def: 0, speed: 0 };
}

/** lz_refiner 品阶行（只走注入 config，不手抄表值）。 */
export function lianqiTierRow(deps: SettlementDeps, tier: number): ConfigRow | undefined {
  if (!Number.isFinite(tier) || tier <= 0) return undefined;
  return deps.config.row(LIANQI_TABLE, tier);
}

export function lianqiTierName(deps: SettlementDeps, tier: number): string {
  if (tier <= 0) return "未入门";
  const row = lianqiTierRow(deps, tier);
  return row ? str(row.name) || `${tier}品炼器师` : `${tier}品炼器师`;
}

/** 品阶系数（百分比）；无行时回落基准 100。 */
export function lianqiTierValue(deps: SettlementDeps, tier: number): number {
  const row = lianqiTierRow(deps, tier);
  return row ? num(row.value) : LIANQI_BASE;
}

/** 该品阶晋升所需的资源（原作 need 为 "资源类型|数量"；0 或空表示免费/无付费档）。 */
export function lianqiNeedOf(deps: SettlementDeps, tier: number): LianqiNeed[] {
  const row = lianqiTierRow(deps, tier);
  if (!row) return [];
  const p = parseNeed(row.need);
  if (p.length < 2 || p[0] <= 0 || p[1] <= 0) return [];
  return [{ type: p[0], amount: p[1], label: RESOURCE_LABELS[p[0]] ?? `资源${p[0]}` }];
}

/** 初入炼器候选（原作 `sjFamilylianqi`）：stamp>0、非胚胎、非死亡、lianqi<=0。 */
export function lianqiCandidates(data: SaveData): RoleInfo1Row[] {
  return Object.values(data.roleInfo1.objs).filter(
    (r) => r.stamp > 0 && !r.embryonic && !r.death && num(r.lianqi) <= 0,
  );
}

/** 炼器精进候选（原作 `sjLianqiRoleUpInfo`）：存活、lianqi>0、有下一阶且境界达到下一阶 realm_id。 */
export function lianqiUpCandidates(data: SaveData, deps: SettlementDeps): RoleInfo1Row[] {
  const out: RoleInfo1Row[] = [];
  for (const r of Object.values(data.roleInfo1.objs)) {
    if (r.death) continue;
    const cur = num(r.lianqi);
    if (cur <= 0) continue;
    const next = lianqiTierRow(deps, cur + 1);
    if (!next) continue;
    if (num(r.jinjie) < num(next.realm_id)) continue;
    out.push(r);
  }
  return out;
}

/**
 * 某成员本人的炼器系数（百分比）：`lz_refiner[roleInfo1.lianqi].value`，无品阶或查不到时为 100。
 * 宝物线装备注入与卸装对称都读它（与原文 `setRoleInfoPageBao` 一致）。
 */
export function roleLianqiValue(data: SaveData, deps: SettlementDeps, roleId: number): number {
  const r = getRole1(data, roleId);
  if (!r) return LIANQI_BASE;
  const tier = num(r.lianqi);
  if (tier <= 0) return LIANQI_BASE;
  return lianqiTierValue(deps, tier);
}

/**
 * 家族炼器系数（百分比）：全族无在世炼器师时返回 100；否则取族内最高 `lz_refiner.value`。
 * 只用于界面展示与差额底数；**实际装备注入按人**，见 `roleLianqiValue`。
 */
export function familyLianqiValue(data: SaveData, deps: SettlementDeps): number {
  let best = 0;
  for (const r of Object.values(data.roleInfo1.objs)) {
    if (r.death) continue;
    const tier = num(r.lianqi);
    if (tier <= 0) continue;
    const row = lianqiTierRow(deps, tier);
    if (!row) continue;
    best = Math.max(best, num(row.value));
  }
  return best > 0 ? best : LIANQI_BASE;
}

/** 各品阶一览（10 品 + 每品存活人数）；供窗口展示。 */
export function listLianqiTiers(data: SaveData, deps: SettlementDeps): LianqiTierInfo[] {
  const counts = new Map<number, number>();
  for (const r of Object.values(data.roleInfo1.objs)) {
    if (r.death || r.embryonic) continue;
    const tier = num(r.lianqi);
    if (tier > 0) counts.set(tier, (counts.get(tier) ?? 0) + 1);
  }
  return [...deps.config.rows(LIANQI_TABLE)]
    .sort((a, b) => num(a.id) - num(b.id))
    .map((row) => {
      const id = num(row.id);
      return {
        id,
        name: str(row.name) || `${id}品炼器师`,
        value: num(row.value),
        grade: num(row.grade),
        realmId: num(row.realm_id),
        need: lianqiNeedOf(deps, id),
        count: counts.get(id) ?? 0,
      };
    });
}

/**
 * 晋阶系数差（百分比）：原作 `i = lz_refiner[to].value/100 - lz_refiner[from].value/100`；
 * `from<=0`（oldId 为空）时减 1，即 100/100。
 */
export function lianqiDelta(deps: SettlementDeps, from: number, to: number): number {
  const toRow = lianqiTierRow(deps, to);
  if (!toRow) return 0;
  const fromValue = from > 0 ? lianqiTierValue(deps, from) : LIANQI_BASE;
  return num(toRow.value) / 100 - fromValue / 100;
}

/**
 * 对某成员已装备的 type1/type2 宝物按系数差补差（原作 `addFamilyLianqi` 的逐人循环）。
 * delta>0 直接加；delta<0 走 applyRolePage 的 subtract 口径（每项钳 0）。
 */
export function applyLianqiDeltaToRole(
  data: SaveData, deps: SettlementDeps, roleId: number, delta: number,
): void {
  if (!Number.isFinite(delta) || delta === 0) return;
  const r3 = getRole3(data, roleId);
  if (!r3) return;
  const bag = (r3.baowu ?? {}) as Record<string, unknown>;
  for (const slot of [1, 2] as const) {
    const baowuId = num(bag[String(slot)]);
    if (baowuId <= 0) continue;
    const row = deps.config.row("lz_bao", baowuId);
    if (!row) continue;
    const add: Record<string, number> = {};
    let any = false;
    for (const key of LIANQI_STAT_KEYS) {
      const v = Math.floor(delta * num(row[key]));
      if (v !== 0) {
        add[key] = v;
        any = true;
      }
    }
    if (!any) continue;
    if (delta > 0) {
      applyRolePage(data, add, roleId);
    } else {
      const abs: Record<string, number> = {};
      for (const key of LIANQI_STAT_KEYS) abs[key] = -num(add[key]);
      applyRolePage(data, abs, roleId, true);
    }
  }
}

/** 某成员从 from 品晋到 to 品的四维补差预览（逐件 floor(差值 × 宝物四维)）。 */
export function lianqiDeltaPreview(
  data: SaveData, deps: SettlementDeps, roleId: number, from: number, to: number,
): LianqiDeltaPreview {
  const delta = lianqiDelta(deps, from, to);
  const stats = emptyStats();
  const items: LianqiDeltaItem[] = [];
  const r3 = getRole3(data, roleId);
  const bag = (r3?.baowu ?? {}) as Record<string, unknown>;
  for (const slot of [1, 2] as const) {
    const baowuId = num(bag[String(slot)]);
    if (baowuId <= 0) continue;
    const row = deps.config.row("lz_bao", baowuId);
    if (!row) continue;
    const item = emptyStats();
    let any = false;
    for (const key of LIANQI_STAT_KEYS) {
      const v = Math.floor(delta * num(row[key]));
      item[key] = v;
      stats[key] += v;
      if (v !== 0) any = true;
    }
    if (any) items.push({ slot, baowuId, name: str(row.name) || `#${baowuId}`, stats: item });
  }
  return {
    roleId,
    from,
    to,
    fromValue: from > 0 ? lianqiTierValue(deps, from) : LIANQI_BASE,
    toValue: lianqiTierValue(deps, to),
    delta,
    stats,
    items,
  };
}

function promoteOnce(data: SaveData, deps: SettlementDeps, roleId: number, from: number, to: number): number {
  const r1 = getRole1(data, roleId);
  if (!r1) return 0;
  const delta = lianqiDelta(deps, from, to);
  // 原文顺序：先把差额落到本人已装备宝物，再 lianqi++。
  applyLianqiDeltaToRole(data, deps, roleId, delta);
  r1.lianqi = to;
  return delta;
}

/**
 * 晋升：免费档 +1 阶；`paid=true` 时再按**当前品阶**的 need 付费 +1（共 +2，等同原文
 * `WTufashijian84` 的「进入即免费 +1，付当前阶 need 再 +1」）。满级封顶；先校验再扣费再落盘。
 */
export function promoteLianqi(
  data: SaveData, deps: SettlementDeps, roleId: number, opts: { paid?: boolean } = {},
): LianqiPromoteResult {
  const r1 = getRole1(data, roleId);
  if (!r1) return { ok: false, text: "成员不存在。", from: 0, to: 0, delta: 0 };
  const from = Math.max(0, num(r1.lianqi));
  const freeTo = from + 1;
  if (!lianqiTierRow(deps, freeTo)) {
    return { ok: false, text: "已至最高炼器品阶。", from, to: from, delta: 0 };
  }
  const name = `${str(r1.xing)}${str(r1.ming)}` || `#${roleId}`;
  if (opts.paid) {
    if (from <= 0) return { ok: false, text: "尚未入门炼器，不能付费精进。", from, to: from, delta: 0 };
    const need = lianqiNeedOf(deps, from);
    if (need.length === 0) return { ok: false, text: "本阶无付费精进档。", from, to: from, delta: 0 };
    const paidTo = from + 2;
    if (!lianqiTierRow(deps, paidTo)) return { ok: false, text: "已至最高炼器品阶。", from, to: from, delta: 0 };
    const cost = need[0];
    if (!checkConst(data, [cost.type, cost.amount])) {
      return { ok: false, text: `资源不足：${cost.label} ${cost.amount}。`, from, to: from, delta: 0 };
    }
    // 先扣费（useConst 自带钳 0），全部校验通过后才落两阶的补差。
    if (!useConst(data, [cost.type, cost.amount])) {
      return { ok: false, text: "资源不足，付费精进失败。", from, to: from, delta: 0 };
    }
    const d1 = promoteOnce(data, deps, roleId, from, freeTo);
    const d2 = promoteOnce(data, deps, roleId, freeTo, paidTo);
    return {
      ok: true,
      text: `${name} 炼器精进：${lianqiTierName(deps, from)} → ${lianqiTierName(deps, paidTo)}（耗 ${cost.label} ${cost.amount}）。`,
      from,
      to: paidTo,
      delta: Math.round((d1 + d2) * 100) / 100,
    };
  }
  const delta = promoteOnce(data, deps, roleId, from, freeTo);
  return {
    ok: true,
    text: `${name} 炼器精进：${lianqiTierName(deps, from)} → ${lianqiTierName(deps, freeTo)}。`,
    from,
    to: freeTo,
    delta: Math.round(delta * 100) / 100,
  };
}
