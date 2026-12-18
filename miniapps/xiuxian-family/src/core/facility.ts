/**
 * 家族设施（P2-A）：地脉 / 灵纹 / 大阵 三窗的薄封装。
 *
 * 数值面一律委托 settlement，本模块不重写公式，只做查表视图、费用文案、四维映射与升级后的月修重算：
 * - 地脉 WdmaiPosition.showView：cur = lz_vein[diMaiInfo.id]、next = lz_vein[id+1]，
 *   useConst(next.need) 后 id += 1（超表钳到 lz_vein 行数），再 refreshRoleXlian
 *   —— 此处由 upgradeDimai 调 settlement.dimaiUpgrade，成功后逐人 changeRoleExpGet。
 * - 灵纹 WLingwen.pageShow：next = lz_lingwen[lwid+1]，useConst(next.need) 后取
 *   roll = xxSjNumgt(0,100)，按 lz_lingwensj 逐档累减（e -= rate，命中即取该档 count），
 *   lwid += count，再 refreshRoleXlian。档位与费用逐行读表，不写死 70/20/10 与 "4|5"。
 * - 大阵 WDazhen.initPage：cur = lz_dz.objs[type][lvArr[type-1]]，next = 同组 lv+1，
 *   扣 [5, next.need] 后 lvArr[type-1]++、addArr[type-1] = next.add；大阵只影响四维
 *   （getShowRoleAttInfo 现算），故升级不重算月修。
 *
 * 约束：查表只走 deps.config（不手抄表值、不 import 生成表 JSON）；随机只走 deps.rng
 * （整区间用 settlement.randInt，禁 Math.random）；资源只用 settlement 的 addConst/useConst/checkConst。
 */
import type { GameConfig } from "./configRuntime.js";
import { parseNeed } from "./configRuntime.js";
import type { RandomSource } from "./random.js";
import { resourceLabel } from "./resourceLabels.js";
import {
  changeRoleExpGet,
  checkConst,
  dazhenUpgrade,
  dimaiUpgrade,
  randInt,
  useConst,
} from "./settlement.js";
import type { SaveData } from "./types.js";

export interface FacilityDeps { config: GameConfig; rng: RandomSource }

function num(v: unknown): number { return typeof v === "number" && Number.isFinite(v) ? v : 0; }

/**
 * 大阵 addArr 下标 → 四维字段（与 settlement.getShowRoleAttInfo 同口径）：
 * [0]→hp、[1]→att、[2]→def、[3]→speed；lz_dz.type 1..4 依次对应这四维，互不重叠。
 */
export const DAZHEN_ATTR_KEYS = ["hp", "att", "def", "speed"] as const;
export type DazhenAttrKey = (typeof DAZHEN_ATTR_KEYS)[number];
export const DAZHEN_ATTR_LABELS: Record<DazhenAttrKey, string> = {
  hp: "气血",
  att: "攻击",
  def: "防御",
  speed: "速度",
};

/** 数字缩写（对应原作 xxNumShowgt 的可读面）：≥1亿 用「亿」、≥1万 用「万」，其余取整。 */
export function formatNumber(v: unknown): string {
  const n = num(v);
  const a = Math.abs(n);
  if (a >= 1e8) return trim(n / 1e8) + "亿";
  if (a >= 1e4) return trim(n / 1e4) + "万";
  return String(Math.floor(n));
}
function trim(x: number): string {
  return String(Math.round(x * 100) / 100);
}

/**
 * 费用解析：原表 need 形如 "1|10"（灵石 10）、"4|5"（神源 5）；大阵为 [5, need] 二元组。
 * 解析不出二元组时返回 null（视图按「免费」处理，不阻止升级）。
 */
export function parseCost(v: unknown): [number, number] | null {
  if (Array.isArray(v) && v.length >= 2) {
    const t = num(v[0]);
    const c = num(v[1]);
    return Number.isFinite(t) && Number.isFinite(c) ? [t, c] : null;
  }
  const p = parseNeed(v);
  if (p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])) return [p[0], p[1]];
  return null;
}

/** 费用文案：资源名取 core/resourceLabels 单点，「1|10」→「灵石 10」。 */
export function formatNeed(v: unknown): string {
  const cost = parseCost(v);
  return cost ? resourceLabel(cost[0]) + " " + formatNumber(cost[1]) : "免费";
}

/** 玩家持有量（仅用于费用不足的原因文案；判定仍走 settlement.checkConst）。 */
export function resourceHeld(data: SaveData, type: number): number {
  switch (type) {
    case 1: return num(data.base.gold);
    case 2: return num(data.base.diamond);
    case 3: return num(data.base.tuiyan);
    case 4: return num(data.base.shenyuan);
    case 5: return num(data.dazhenInfo?.num);
    default: return 0;
  }
}

/**
 * 基础资源直付判定（不走神源补差）：只比较该项原始资源的持有量是否足额，
 * 供待办纳入 / 明细等「基础资源不够就不提示」的场景使用；无费用视为免费通过。
 */
export function baseCostAffordable(data: SaveData, cost: [number, number] | null): boolean {
  if (!cost) return true;
  return resourceHeld(data, cost[0]) >= cost[1];
}

function shortfall(data: SaveData, cost: [number, number]): string {
  return resourceLabel(cost[0]) + "不足（需 " + formatNumber(cost[1]) +
    "，现有 " + formatNumber(resourceHeld(data, cost[0])) + "）";
}

export type UpgradeBlock = "maxed" | "cannot-afford" | "bad-type";

/** 缺字段补默认（旧档兼容）：diMaiInfo.id 缺省 1（表首行「无」＝未建）、lwid 缺省 0。 */
function ensureDimai(data: SaveData): SaveData["diMaiInfo"] {
  if (!data.diMaiInfo) data.diMaiInfo = { id: 1, lwid: 0 };
  if (!Number.isFinite(data.diMaiInfo.id) || data.diMaiInfo.id < 1) data.diMaiInfo.id = 1;
  if (!Number.isFinite(data.diMaiInfo.lwid) || data.diMaiInfo.lwid < 0) data.diMaiInfo.lwid = 0;
  return data.diMaiInfo;
}

function ensureDazhen(data: SaveData): SaveData["dazhenInfo"] {
  if (!data.dazhenInfo) data.dazhenInfo = { lvArr: [0, 0, 0, 0], addArr: [0, 0, 0, 0], num: 0 };
  if (!Array.isArray(data.dazhenInfo.lvArr)) data.dazhenInfo.lvArr = [0, 0, 0, 0];
  if (!Array.isArray(data.dazhenInfo.addArr)) data.dazhenInfo.addArr = [0, 0, 0, 0];
  return data.dazhenInfo;
}

/**
 * 全族月修重算（原文 XXSJUnclelFun.refreshRoleXlian）：
 * `stamp<=0 || (1!=embryonic && 1!=death && changeRoleExpGet(id))` ——跳过无印记、胚胎、已故成员，
 * 其余逐人重算，返回重算人数（与 liandan.ts 的 refreshRoleXlian 同口径）。
 */
function refreshAllRoleExp(data: SaveData, deps: FacilityDeps): number {
  let n = 0;
  for (const r1 of Object.values(data.roleInfo1.objs)) {
    if (num(r1.stamp) <= 0) continue;
    if (num(r1.embryonic) === 1 || num(r1.death) === 1) continue;
    changeRoleExpGet(data, deps, r1.id);
    n += 1;
  }
  return n;
}

/** 一行的通用展示面（地脉 / 灵纹共用）。 */
export interface FacilityStep {
  id: number;
  label: string;
  add: number;
  /** 相对当前行的加成差（next.add - cur.add）。 */
  gain: number;
  /** 原表 need 原样（集成按原文展示时可复用）。 */
  need: string;
  cost: [number, number] | null;
  costLabel: string;
  /** 原始资源是否够付（不把神源补差算入）。 */
  baseAffordable: boolean;
}

export interface DimaiView {
  id: number;
  label: string;
  add: number;
  next?: FacilityStep;
  maxed: boolean;
  canUpgrade: boolean;
  blockReason?: string;
}

/** 地脉视图（WdmaiPosition.showView）：当前行 lz_vein[id]、下一行 lz_vein[id+1]。 */
export function dimaiView(data: SaveData, deps: FacilityDeps): DimaiView {
  const cfg = deps.config;
  const id = num(data.diMaiInfo?.id) || 1;
  const cur = cfg.row("lz_vein", id);
  const nextRow = cfg.row("lz_vein", id + 1);
  const add = num(cur?.add);
  const view: DimaiView = {
    id,
    label: cur ? dimaiLabel(cur) : "未建",
    add,
    maxed: !nextRow,
    canUpgrade: false,
  };
  if (nextRow) {
    const cost = parseCost(nextRow.need);
    view.next = {
      id: num(nextRow.id),
      label: dimaiLabel(nextRow),
      add: num(nextRow.add),
      gain: num(nextRow.add) - add,
      need: typeof nextRow.need === "string" ? nextRow.need : "",
      cost,
      costLabel: formatNeed(nextRow.need),
      baseAffordable: baseCostAffordable(data, cost),
    };
    view.canUpgrade = !cost || checkConst(data, cost);
    if (!view.canUpgrade && cost) view.blockReason = shortfall(data, cost);
  } else {
    view.blockReason = "地脉已达最高阶";
  }
  return view;
}

function dimaiLabel(row: Record<string, unknown> & { id: number }): string {
  const title = String(row.title ?? "");
  const lv = num(row.lv);
  return lv > 0 ? title + " " + lv + " 级" : title;
}

export interface DimaiUpgradeOutcome {
  ok: boolean;
  reason?: UpgradeBlock;
  id: number;
  /** 本次重算月修的人数（0 表示未发生）。 */
  refreshed: number;
}

/**
 * 地脉升阶：委托 settlement.dimaiUpgrade（扣 need、id 前进），成功后按原文
 * refreshRoleXlian 逐人 changeRoleExpGet。资源不足 / 满级均不扣费不改档。
 */
export function upgradeDimai(data: SaveData, deps: FacilityDeps): DimaiUpgradeOutcome {
  const info = ensureDimai(data);
  const nextRow = deps.config.row("lz_vein", info.id + 1);
  if (!nextRow) return { ok: false, reason: "maxed", id: info.id, refreshed: 0 };
  const cost = parseCost(nextRow.need);
  if (cost && !checkConst(data, cost)) {
    return { ok: false, reason: "cannot-afford", id: info.id, refreshed: 0 };
  }
  if (!dimaiUpgrade(data, deps)) {
    return { ok: false, reason: "cannot-afford", id: info.id, refreshed: 0 };
  }
  // WdmaiPosition.showView：t.id > lz_vein.length 时钳到表长（正常路径 id 已等于下一行 id）。
  const len = deps.config.rows("lz_vein").length;
  if (info.id > len) info.id = len;
  const refreshed = refreshAllRoleExp(data, deps);
  return { ok: true, id: info.id, refreshed };
}

/** 当前灵纹加成：命中行取 add；lwid 超表时钳末行（与 changeRoleExpGet 同口径）；lwid=0 为未建。 */
export function lingwenAddOf(config: GameConfig, lwid: number): number {
  const row = config.row("lz_lingwen", lwid);
  if (row) return num(row.add);
  if (lwid > 0) {
    const all = config.rows("lz_lingwen");
    const last = all[all.length - 1];
    if (last) return num(last.add);
  }
  return 0;
}

export interface LingwenTier { rate: number; count: number }

export interface LingwenView {
  lwid: number;
  add: number;
  tiers: LingwenTier[];
  next?: FacilityStep;
  maxed: boolean;
  canUpgrade: boolean;
  blockReason?: string;
}

/** 灵纹视图（WLingwen.pageShow）：当前 lwid / 加成、lz_lingwensj 三档概率与 +count、下一行费用。 */
export function lingwenView(data: SaveData, deps: FacilityDeps): LingwenView {
  const cfg = deps.config;
  const lwid = num(data.diMaiInfo?.lwid);
  const add = lingwenAddOf(cfg, lwid);
  const tiers = cfg.rows("lz_lingwensj").map((r) => ({ rate: num(r.rate), count: num(r.count) }));
  const nextRow = cfg.row("lz_lingwen", lwid + 1);
  const view: LingwenView = { lwid, add, tiers, maxed: !nextRow, canUpgrade: false };
  if (nextRow) {
    const cost = parseCost(nextRow.need);
    view.next = {
      id: num(nextRow.id),
      label: num(nextRow.id) + " 阶",
      add: num(nextRow.add),
      gain: num(nextRow.add) - add,
      need: typeof nextRow.need === "string" ? nextRow.need : "",
      cost,
      costLabel: formatNeed(nextRow.need),
      baseAffordable: baseCostAffordable(data, cost),
    };
    view.canUpgrade = !cost || checkConst(data, cost);
    if (!view.canUpgrade && cost) view.blockReason = shortfall(data, cost);
  } else {
    view.blockReason = "灵纹已达最高阶";
  }
  return view;
}

/**
 * 灵纹取档（WLingwen.pageShow 的累减循环）：roll 与各档 rate 累减，命中即取该档 count。
 * 等价口径（真表 70/20/10）：roll ≤ 70 → +1、71..90 → +3、91..100 → +10；
 * 档位逐行读表，改表即改档，不写死阈值。
 */
export function rollLingwenGain(tiers: readonly LingwenTier[], roll: number): number {
  let e = roll;
  let gain = 1;
  for (const t of tiers) {
    e -= num(t.rate);
    gain = num(t.count);
    if (e <= 0) break;
  }
  return gain;
}

export interface LingwenUpgradeOutcome {
  ok: boolean;
  reason?: UpgradeBlock;
  /** 本次实际取用的 roll（0..100 闭区间，对应 xxSjNumgt(0,100)）。 */
  roll: number;
  /** 本次 +count（升了几阶）。 */
  count: number;
  lwid: number;
  add: number;
  refreshed: number;
}

/**
 * 灵纹升阶：扣下一行 need（逐行读表）→ 取档累加 lwid → 逐人重算月修。
 * roll 可注入（测试用）；不传则走 deps.rng 的 randInt(0,100)。
 * 原文不封顶 lwid，超表部分由 lingwenAddOf / changeRoleExpGet 钳末行。
 */
export function upgradeLingwen(data: SaveData, deps: FacilityDeps, roll?: number): LingwenUpgradeOutcome {
  const info = ensureDimai(data);
  const tiers = deps.config.rows("lz_lingwensj").map((r) => ({ rate: num(r.rate), count: num(r.count) }));
  const nextRow = deps.config.row("lz_lingwen", info.lwid + 1);
  if (!nextRow) {
    return { ok: false, reason: "maxed", roll: 0, count: 0, lwid: info.lwid, add: lingwenAddOf(deps.config, info.lwid), refreshed: 0 };
  }
  const cost = parseCost(nextRow.need);
  if (cost && !checkConst(data, cost)) {
    return { ok: false, reason: "cannot-afford", roll: 0, count: 0, lwid: info.lwid, add: lingwenAddOf(deps.config, info.lwid), refreshed: 0 };
  }
  if (cost && !useConst(data, cost)) {
    return { ok: false, reason: "cannot-afford", roll: 0, count: 0, lwid: info.lwid, add: lingwenAddOf(deps.config, info.lwid), refreshed: 0 };
  }
  const r = clampRoll(roll ?? randInt(deps.rng, 0, 100));
  const gain = rollLingwenGain(tiers, r);
  info.lwid += gain;
  const refreshed = refreshAllRoleExp(data, deps);
  return { ok: true, roll: r, count: gain, lwid: info.lwid, add: lingwenAddOf(deps.config, info.lwid), refreshed };
}

function clampRoll(roll: number): number {
  const v = Math.round(num(roll));
  return Math.min(100, Math.max(0, v));
}

export interface DazhenTypeView {
  type: number;
  name: string;
  attr: DazhenAttrKey;
  attrLabel: string;
  lv: number;
  add: number;
  next?: { lv: number; add: number; gain: number; need: number; costLabel: string; baseAffordable: boolean };
  maxed: boolean;
  canUpgrade: boolean;
  blockReason?: string;
}

export interface DazhenView { num: number; types: DazhenTypeView[] }

/** 大阵视图（WDazhen.initPage）：四型各自当前级 / 下一级 / [5, need] 费用。 */
export function dazhenView(data: SaveData, deps: FacilityDeps): DazhenView {
  const cfg = deps.config;
  const lvArr = data.dazhenInfo?.lvArr ?? [0, 0, 0, 0];
  const addArr = data.dazhenInfo?.addArr ?? [0, 0, 0, 0];
  const types: DazhenTypeView[] = [];
  for (let i = 0; i < DAZHEN_ATTR_KEYS.length; i++) {
    const type = i + 1;
    const attr = DAZHEN_ATTR_KEYS[i];
    const lv = num(lvArr[i]);
    const curRow = cfg.groupRow("lz_dz", type, "type", lv);
    const nextRow = cfg.groupRow("lz_dz", type, "type", lv + 1);
    const fallback = cfg.group("lz_dz", type, "type")[0];
    const name = String(curRow?.name ?? fallback?.name ?? "大阵" + type);
    const add = curRow ? num(curRow.add) : num(addArr[i]);
    const v: DazhenTypeView = {
      type,
      name,
      attr,
      attrLabel: DAZHEN_ATTR_LABELS[attr],
      lv,
      add,
      maxed: !nextRow,
      canUpgrade: false,
    };
    if (nextRow) {
      const need = num(nextRow.need);
      const cost: [number, number] = [5, need];
      v.next = { lv: num(nextRow.lv), add: num(nextRow.add), gain: num(nextRow.add) - add, need, costLabel: formatNeed(cost), baseAffordable: baseCostAffordable(data, cost) };
      v.canUpgrade = checkConst(data, cost);
      if (!v.canUpgrade) v.blockReason = shortfall(data, cost);
    } else {
      v.blockReason = "已达最高等级";
    }
    types.push(v);
  }
  return { num: num(data.dazhenInfo?.num), types };
}

export interface DazhenUpgradeOutcome {
  ok: boolean;
  reason?: UpgradeBlock;
  lv: number;
  add: number;
}

/**
 * 大阵升阶：委托 settlement.dazhenUpgrade（扣 [5, need]、lvArr/addArr 前进）。
 * 黑曜宝玉不足 / 满级均不扣费；大阵只加四维，不重算月修（四维由 getShowRoleAttInfo 现算）。
 */
export function upgradeDazhen(data: SaveData, deps: FacilityDeps, type: number): DazhenUpgradeOutcome {
  const info = ensureDazhen(data);
  const idx = Math.round(num(type)) - 1;
  if (!Number.isInteger(idx) || idx < 0 || idx > DAZHEN_ATTR_KEYS.length - 1) {
    return { ok: false, reason: "bad-type", lv: 0, add: 0 };
  }
  const lv = num(info.lvArr[idx]);
  const nextRow = deps.config.groupRow("lz_dz", idx + 1, "type", lv + 1);
  if (!nextRow) return { ok: false, reason: "maxed", lv, add: num(info.addArr[idx]) };
  const cost: [number, number] = [5, num(nextRow.need)];
  if (!checkConst(data, cost)) return { ok: false, reason: "cannot-afford", lv, add: num(info.addArr[idx]) };
  if (!dazhenUpgrade(data, deps, idx + 1)) {
    return { ok: false, reason: "cannot-afford", lv, add: num(info.addArr[idx]) };
  }
  return { ok: true, lv: num(info.lvArr[idx]), add: num(info.addArr[idx]) };
}
