/**
 * 宝物（P2-A）：库存、装备/卸装、一键分配、出售，以及炼器系数变化的补差入口。
 *
 * 原文依据（只读反编译，逐条对应）：
 * - `XXSJUnclelFun.addBwRole(baowuId, roleId)`：库存行存在且 `num > roleid.length`
 *   （即至少有一件未分配），且 `roleInfo3.objs[id].baowu[type]` 槽位为空；成功后
 *   `roleid.push(roleId)`、`baowu[type] = baowuId`；type1/type2 走
 *   `setRoleInfoPageBao`（乘成员本人炼器系数），type3/type4 直加 `setRoleInfoPage`。
 * - `XXSJUnclelFun.removeBwRole(baowuId, roleId)`：`roleid` 含该成员且
 *   `baowu[type] === baowuId` 才卸装，数值对称扣减（`applyRolePage` 减法钳 0），
 *   `baowu[type] = null` 并从 `roleid` 中删除。
 * - `XXSJUnclelFun.setRoleInfoPageBao`：系数 `l = lz_refiner[roleInfo1.lianqi].value / 100`
 *   （无炼器品阶时为 1），只对 pageSt = ["att","hp","def","speed"] 做 `floor(值 × l)`，
 *   其余字段（bj_rate/bj_value/xx_rate/xx_value/ft_rate/ft_value/mm_rate/mm_value/pf_rate）直加。
 * - 出售：`lz_bao.award` 形如 `"type|amount"`；卖 1 件即 `addConst` 且 `num - 1`，
 *   归零删行，并把仍归属该宝的成员槽清空、对称扣四维。
 * - 一键分配（`WBaowu.baowuFp`）：候选为存活非胚胎成员，按 `sortType.baowufpSort`
 *   （1 天资降 / 2 境界降 / 3 年龄升 / 4 四维降）排序轮填，逐件 `addBwRole`；
 *   已占用槽不覆盖、库存不足即停。
 *
 * 读档缺字段：本模块补默认（`baowuInfo.objs[id]` 缺失时按需建行、
 * `roleInfo3.objs[id].baowu ??= {}`），不新增第 44 分键。
 *
 * 跨线接口（P2 简报批准的唯一通道）：装备注入/卸装一律读 `roleLianqiValue`，
 * 该函数由「炼器」线实现，并行期间可能是返回 100 的桩，属预期。
 *
 * `reapplyLianqiValue` 的原文区别（重要）：
 * 原文 `XXSJUnclelFun.addFamilyLianqi(roleId, newId, oldId)` 是**按人**生效——
 * 只在某成员炼器品阶变化时重算**该成员**已装备的 type1/type2 宝物；
 * 本函数是负责人指定的「全族」变体：给定家族系数 old→new（百分比），遍历全族已装备的
 * type1/type2 宝物统一补差/扣差（炼器师晋阶后全族重算）。数值口径与原函数一致：
 * `floor((new - old) / 100 × 宝物四维)`，扣减钳 0。
 */
import type { ConfigRow } from "./configRuntime.js";
import { roleLianqiValue } from "./lianqi.js";
import {
  addConst, applyRolePage, findFamilyNoBaby, getRole3,
} from "./settlement.js";
import type { SettlementDeps } from "./settlement.js";
import type { SaveData } from "./types.js";
import { compareByDim, compareFourDim } from "./roleSort.js";
import { resourceLabel } from "./resourceLabels.js";

/** 四类宝物槽位（1 神兵 / 2 宝甲 / 3 灵兽 / 4 神火）。 */
export const BAOWU_TYPES = [1, 2, 3, 4] as const;

/** 槽位显示名（自撰文案；原文只有 type 数字，无独立表）。 */
export const BAOWU_TYPE_LABELS: Record<number, string> = {
  1: "神兵",
  2: "宝甲",
  3: "灵兽",
  4: "神火",
};

/** 四维键（原作 setRoleInfoPageBao 的 pageSt，顺序一致）。 */
export const BAOWU_FOUR_STATS = ["att", "hp", "def", "speed"] as const;

/** 非四维加成键（原作直加字段）。 */
export const BAOWU_RATE_KEYS = [
  "bj_rate", "bj_value", "xx_rate", "xx_value", "ft_rate", "ft_value", "mm_rate", "mm_value", "pf_rate",
] as const;

/** 属性显示名（本工程文本面自撰；数值仍取 lz_bao）。 */
export const BAOWU_STAT_LABELS: Record<string, string> = {
  att: "攻击",
  hp: "气血",
  def: "防御",
  speed: "速度",
  bj_rate: "暴击率",
  bj_value: "暴击值",
  xx_rate: "吸血率",
  xx_value: "吸血值",
  ft_rate: "反伤率",
  ft_value: "反伤值",
  mm_rate: "命中率",
  mm_value: "命中值",
  pf_rate: "破防率",
};

/** lz_bao 行（字段清单与生成表一致；这里只给类型，不抄数值）。 */
export interface BaoRow extends ConfigRow {
  type: number;
  name: string;
  step: number;
  pin: number;
  award: string;
}

/** 操作结果（与经营线 EstateOpResult 同形：ok + 文案）。 */
export interface BaowuOpResult {
  ok: boolean;
  text: string;
}

/** 宝库一行（含展示与出售信息）。 */
export interface BaowuStockItem {
  baoId: number;
  name: string;
  type: number;
  typeLabel: string;
  step: number;
  pin: number;
  /** 库存总数（原作 baowuInfo.num，含已装备名额）。 */
  num: number;
  /** 已装备该宝的成员 id 列表（原作 baowuInfo.roleid）。 */
  equipped: number[];
  /** 尚未分配的余量 = max(0, num - roleid.length)。 */
  spare: number;
  /** 单件出售所得资源类型（lz_bao.award 首值）。 */
  awardType: number;
  /** 单件出售所得数量（lz_bao.award 次值）。 */
  awardAmount: number;
}

/** 某成员某槽位的已装备条目。 */
export interface BaowuEquipItem {
  type: number;
  typeLabel: string;
  baoId: number;
  name: string;
}

/** 一键分配结果。 */
export interface BaowuAssignOutcome extends BaowuOpResult {
  assigned: Array<{ baoId: number; roleId: number }>;
}

/** 出售结果（比普通操作多带实际入账资源与是否删行）。 */
export interface BaowuSellResult extends BaowuOpResult {
  gained: number;
  awardType: number;
  removed: boolean;
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function stockKey(baoId: number | string): string {
  return String(baoId);
}

function stockRowOf(data: SaveData, baoId: number): { id: number; num: number; roleid: number[] } | undefined {
  return data.baowuInfo.objs[stockKey(baoId)] as unknown as { id: number; num: number; roleid: number[] } | undefined;
}

/**
 * 读档补默认：`baowuInfo.objs/obj`、每行的 `num/roleid`、以及成员
 * `roleInfo3.baowu` 槽位对象。只补缺、不改已有值；纯数据面，不新增分键。
 */
export function ensureBaowuDefaults(data: SaveData): void {
  const info = data.baowuInfo as unknown as {
    objs: Record<string, { id: number; num: number; roleid: number[] }>;
    obj?: { id: number; num: number; roleid: number[] };
  };
  if (!info.objs || typeof info.objs !== "object") info.objs = {};
  if (!info.obj || typeof info.obj !== "object") info.obj = { id: 0, num: 0, roleid: [] };
  for (const row of Object.values(info.objs)) {
    if (!Number.isFinite(num(row.num))) row.num = 0;
    if (!Array.isArray(row.roleid)) row.roleid = [];
  }
  for (const r3 of Object.values(data.roleInfo3.objs)) {
    const raw = r3.baowu as unknown;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) r3.baowu = {} as never;
  }
}

/** 宝库建行（原作 addBWInfoById 的数值面；本模块只用它建空行，入仓走 marriage.addBaowu）。 */
export function ensureBaowuStock(data: SaveData, baoId: number): { id: number; num: number; roleid: number[] } | undefined {
  if (!(baoId > 0)) return undefined;
  ensureBaowuDefaults(data);
  let row = stockRowOf(data, baoId);
  if (!row) {
    const proto = data.baowuInfo.obj as unknown as { id: number; num: number; roleid: number[] } | undefined;
    row = { ...(proto ?? { id: 0, num: 0, roleid: [] }), id: baoId, num: 0, roleid: [] };
    data.baowuInfo.objs[stockKey(baoId)] = row;
  }
  return row;
}

/** 取宝物表行（只走注入 config，不 import 生成表 JSON）。 */
export function baowuRow(deps: SettlementDeps, baoId: number): BaoRow | undefined {
  if (!(baoId > 0)) return undefined;
  return deps.config.row("lz_bao", baoId) as unknown as BaoRow | undefined;
}

/** 成员槽位对象（缺失时建 `{}`；成员不存在返回 null）。 */
function slotsOf(data: SaveData, roleId: number, create = false): Record<string, number | null> | null {
  const r3 = getRole3(data, roleId);
  if (!r3) return null;
  let raw = r3.baowu as unknown;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    if (!create) return null;
    raw = {};
    r3.baowu = raw as never;
  }
  return raw as Record<string, number | null>;
}

/** 槽位当前宝物 id（空槽 0）。 */
export function equippedIdOf(data: SaveData, roleId: number, type: number): number {
  const slots = slotsOf(data, roleId);
  return slots ? num(slots[String(type)]) : 0;
}

/** 类型显示名（未知类型回落「宝物槽N」）。 */
export function baoTypeLabel(type: number): string {
  return BAOWU_TYPE_LABELS[type] ?? ("宝物槽" + type);
}

/** 解析 `lz_bao.award` 的 `"type|amount"`（无效值返回 0/0）。 */
export function parseAward(v: unknown): { type: number; amount: number } {
  if (typeof v === "string" && v.includes("|")) {
    const p = v.split("|").map((s) => parseInt(s, 10));
    return { type: num(p[0]), amount: num(p[1]) };
  }
  if (typeof v === "number") return { type: v, amount: 1 };
  return { type: 0, amount: 0 };
}

/**
 * 按给定炼器系数（百分比）算一件宝物的注入增量：
 * type1/2 的四维 `floor(值 × coef/100)`，type3/4 四维直加；非四维字段一律直加。
 * 只返回非零项（`applyRolePage` 零值无副作用，返回全集也无意义）。
 */
export function baowuGainByCoef(row: BaoRow, coefPercent: number): Record<string, number> {
  const out: Record<string, number> = {};
  const scaled = num(row.type) === 1 || num(row.type) === 2;
  const factor = coefPercent / 100;
  for (const k of BAOWU_FOUR_STATS) {
    const v = num(row[k]);
    const g = scaled && coefPercent !== 100 ? Math.floor(v * factor) : v;
    if (g !== 0) out[k] = g;
  }
  for (const k of BAOWU_RATE_KEYS) {
    const v = num(row[k]);
    if (v !== 0) out[k] = v;
  }
  return out;
}

/** 成员本人炼器系数（百分比；查不到回落 100）。 */
export function roleLianqiPercent(data: SaveData, deps: SettlementDeps, roleId: number): number {
  const v = num(roleLianqiValue(data, deps, roleId));
  return v > 0 ? v : 100;
}

/** 某宝装到某成员时的实际增量（type1/2 乘该成员系数，type3/4 乘 1）。 */
export function baowuGainFor(data: SaveData, deps: SettlementDeps, baoId: number, roleId: number): Record<string, number> {
  const row = baowuRow(deps, baoId);
  if (!row) return {};
  const coef = (num(row.type) === 1 || num(row.type) === 2) ? roleLianqiPercent(data, deps, roleId) : 100;
  return baowuGainByCoef(row, coef);
}

/**
 * 面板用的逐项差异（含零值，便于窗口完整展示四维与特性）。
 * `roleId <= 0` 时按基准系数 100 估算（未选成员）。
 */
export function baowuGainPreview(
  data: SaveData, deps: SettlementDeps, baoId: number, roleId: number,
): Array<{ key: string; label: string; value: number }> {
  const row = baowuRow(deps, baoId);
  if (!row) return [];
  const coef = roleId > 0 && (num(row.type) === 1 || num(row.type) === 2)
    ? roleLianqiPercent(data, deps, roleId)
    : 100;
  const out: Array<{ key: string; label: string; value: number }> = [];
  for (const k of BAOWU_FOUR_STATS) {
    const v = num(row[k]);
    const value = coef !== 100 ? Math.floor(v * coef / 100) : v;
    out.push({ key: k, label: BAOWU_STAT_LABELS[k] ?? k, value });
  }
  for (const k of BAOWU_RATE_KEYS) {
    out.push({ key: k, label: BAOWU_STAT_LABELS[k] ?? k, value: num(row[k]) });
  }
  return out;
}

/** 宝库清单（按类型→等阶→品阶→id 稳定排序；未知表行跳过，避免出现「宝物#0」）。 */
export function listBaowuStock(data: SaveData, deps: SettlementDeps): BaowuStockItem[] {
  ensureBaowuDefaults(data);
  const out: BaowuStockItem[] = [];
  for (const [key, row] of Object.entries(data.baowuInfo.objs)) {
    const baoId = num(row.id) || Number(key);
    const table = baowuRow(deps, baoId);
    if (!table) continue;
    if (!Array.isArray(row.roleid)) row.roleid = [];
    const award = parseAward(table.award);
    const numTotal = num(row.num);
    out.push({
      baoId,
      name: table.name,
      type: num(table.type),
      typeLabel: baoTypeLabel(num(table.type)),
      step: num(table.step),
      pin: num(table.pin),
      num: numTotal,
      equipped: [...row.roleid],
      spare: Math.max(0, numTotal - row.roleid.length),
      awardType: award.type,
      awardAmount: award.amount,
    });
  }
  out.sort((a, b) => a.type - b.type || a.step - b.step || a.pin - b.pin || a.baoId - b.baoId);
  return out;
}

/** 某成员已装备清单（四槽固定顺序；空槽跳过）。 */
export function equippedBaowuOf(data: SaveData, deps: SettlementDeps, roleId: number): BaowuEquipItem[] {
  const slots = slotsOf(data, roleId);
  if (!slots) return [];
  const out: BaowuEquipItem[] = [];
  for (const type of BAOWU_TYPES) {
    const baoId = num(slots[String(type)]);
    if (!(baoId > 0)) continue;
    const row = baowuRow(deps, baoId);
    out.push({ type, typeLabel: baoTypeLabel(type), baoId, name: row ? row.name : ("宝物#" + baoId) });
  }
  return out;
}

/** 某宝当前可分配余量（num - 已装备数，钳 0）。 */
export function baowuSpare(data: SaveData, baoId: number): number {
  const row = stockRowOf(data, baoId);
  if (!row) return 0;
  return Math.max(0, num(row.num) - (Array.isArray(row.roleid) ? row.roleid.length : 0));
}

function gainSummary(gains: Record<string, number>): string {
  const parts: string[] = [];
  for (const k of [...BAOWU_FOUR_STATS, ...BAOWU_RATE_KEYS]) {
    const v = gains[k];
    if (!v) continue;
    parts.push((BAOWU_STAT_LABELS[k] ?? k) + " +" + v);
  }
  return parts.join("、");
}

/**
 * 装备（原作 addBwRole）：
 * 库存行存在且有余量（num > roleid.length）、成员存活非胚胎、槽位为空。
 * type1/2 乘该成员炼器系数，type3/4 直加；成功写入 roleid 与 baowu[type]。
 */
export function addBaoRole(data: SaveData, deps: SettlementDeps, baoId: number, roleId: number): BaowuOpResult {
  ensureBaowuDefaults(data);
  const row = baowuRow(deps, baoId);
  if (!row) return { ok: false, text: "宝物不存在或未在宝物表登记。" };
  const member = data.roleInfo1.objs[String(roleId)];
  if (!member) return { ok: false, text: "成员不存在，无法装备。" };
  if (member.death) return { ok: false, text: "该成员已故，无法装备宝物。" };
  if (member.embryonic) return { ok: false, text: "该成员尚在胚胎中，无法装备宝物。" };
  const stock = stockRowOf(data, baoId);
  if (!stock || num(stock.num) <= 0) return { ok: false, text: "宝库中已无该宝物。" };
  if (!Array.isArray(stock.roleid)) stock.roleid = [];
  if (stock.roleid.includes(roleId)) return { ok: false, text: "该成员已装备此宝物。" };
  if (num(stock.num) <= stock.roleid.length) return { ok: false, text: "库存无余量：该宝物已全部装备。" };
  const type = num(row.type);
  const slots = slotsOf(data, roleId, true);
  if (!slots) return { ok: false, text: "该成员的宝物槽数据缺失。" };
  if (num(slots[String(type)]) > 0) {
    return { ok: false, text: "该成员的" + baoTypeLabel(type) + "槽已占用，请先卸装。" };
  }
  const gains = baowuGainFor(data, deps, baoId, roleId);
  applyRolePage(data, gains, roleId);
  stock.roleid.push(roleId);
  slots[String(type)] = baoId;
  const who = member.xing + member.ming || ("#" + roleId);
  const summary = gainSummary(gains);
  return { ok: true, text: "「" + row.name + "」已装备给 " + who + (summary ? "：" + summary : "。") };
}

/** 卸装（原作 removeBwRole）：校验归属后对称扣减（钳 0）、清槽、移出 roleid。 */
export function removeBaoRole(data: SaveData, deps: SettlementDeps, baoId: number, roleId: number): BaowuOpResult {
  ensureBaowuDefaults(data);
  const row = baowuRow(deps, baoId);
  if (!row) return { ok: false, text: "宝物不存在或未在宝物表登记。" };
  const stock = stockRowOf(data, baoId);
  if (!stock || !Array.isArray(stock.roleid) || !stock.roleid.includes(roleId)) {
    return { ok: false, text: "该成员并未装备此宝物。" };
  }
  const type = num(row.type);
  const slots = slotsOf(data, roleId);
  if (!slots || num(slots[String(type)]) !== baoId) {
    return { ok: false, text: "槽位归属不一致，无法卸装。" };
  }
  const gains = baowuGainFor(data, deps, baoId, roleId);
  applyRolePage(data, gains, roleId, true);
  slots[String(type)] = null;
  const ix = stock.roleid.indexOf(roleId);
  if (ix >= 0) stock.roleid.splice(ix, 1);
  const member = data.roleInfo1.objs[String(roleId)];
  const who = member ? (member.xing + member.ming || ("#" + roleId)) : ("#" + roleId);
  return { ok: true, text: "已从 " + who + " 卸下「" + row.name + "」，属性同步扣回。" };
}

/**
 * 出售（原作 WBaowu.bindInfo.sellfun）：每售出一件，若该宝有已装备成员则先卸下一位
 * （removeBwRole → setRoleInfoPageBao(...,!0) 扣回四维并清槽）再 `num--`；
 * 卖到 0 删行。任何时刻 invariant 都是「已装备数 ≤ 库存数」，不得出现成员白拿属性。
 * 卸装顺序取 roleid 队列首位（FIFO），与原作 `i.roleid` 单件语义的批量外推一致。
 */
export function sellBaowu(data: SaveData, deps: SettlementDeps, baoId: number, count = 1): BaowuSellResult {
  ensureBaowuDefaults(data);
  const row = baowuRow(deps, baoId);
  const stock = stockRowOf(data, baoId);
  if (!row || !stock) return { ok: false, text: "宝库中没有该宝物。", gained: 0, awardType: 0, removed: false };
  const have = Math.max(0, num(stock.num));
  const n = Math.max(0, Math.min(Math.floor(num(count)), have));
  if (n <= 0) return { ok: false, text: "该宝物已无库存可出售。", gained: 0, awardType: 0, removed: false };
  const award = parseAward(row.award);
  const gained = award.amount * n;
  if (award.type > 0 && gained > 0) {
    // 走 settlement.addConst 的资源口径（1 灵石 / 2 仙晶 / 3 推演点 / 4 神源 / 5 黑曜宝玉）。
    addConst(data, [award.type, gained]);
  }
  // 先卸后售：售出 n 件须先卸下至多 n 位已装备者，保证已装备数 ≤ 剩余库存。
  if (!Array.isArray(stock.roleid)) stock.roleid = [];
  let unequipped = 0;
  const typeKey = String(num(row.type));
  while (unequipped < n && stock.roleid.length > 0) {
    const rid = stock.roleid[0]!;
    const slots = slotsOf(data, rid);
    if (slots && num(slots[typeKey]) === baoId) {
      const gains = baowuGainFor(data, deps, baoId, rid);
      applyRolePage(data, gains, rid, true);
      slots[typeKey] = null;
    }
    stock.roleid.shift();
    unequipped += 1;
  }
  stock.num = Math.max(0, have - n);
  let removed = false;
  if (stock.num <= 0) {
    // 归零删行（兜底：异常脏档下仍有残留归属时一并清槽扣回）。
    if (Array.isArray(stock.roleid)) {
      for (const rid of [...stock.roleid]) {
        const slots = slotsOf(data, rid);
        if (slots && num(slots[typeKey]) === baoId) {
          const gains = baowuGainFor(data, deps, baoId, rid);
          applyRolePage(data, gains, rid, true);
          slots[typeKey] = null;
        }
      }
    }
    delete data.baowuInfo.objs[stockKey(baoId)];
    removed = true;
  }
  const gainText = gained > 0 ? "，入账 " + resourceLabel(award.type) + "×" + gained : "";
  const unequipText = unequipped > 0 ? "（已先卸下 " + unequipped + " 位装备者并扣回属性）" : "";
  return {
    ok: true,
    text: "售出「" + row.name + "」×" + n + gainText + (removed ? "，该宝物已从宝库移除" + unequipText + "。" : unequipText + "。"),
    gained,
    awardType: award.type,
    removed,
  };
}

/** sortType.baowufpSort 的 1..4 口径 → 成员排序比较器。 */
function assignComparator(data: SaveData, code: number): (a: number, b: number) => number {
  if (code === 2) return (a, b) => compareByDim(data, a, b, "jinjie", "desc");
  if (code === 3) return (a, b) => compareByDim(data, a, b, "age", "asc");
  if (code === 4) return (a, b) => compareFourDim(data, a, b, "desc");
  return (a, b) => compareByDim(data, a, b, "tianz", "desc");
}

/**
 * 一键分配（原作 WBaowu.baowuFp）：
 * 候选存活非胚胎成员按 `sortType.baowufpSort` 排序；逐件宝物轮填到「该类型槽为空」的成员，
 * 已占用槽不覆盖；每类槽无空位或库存余量耗尽即停（其它类型继续尝试）。
 */
export function autoAssignBaowu(data: SaveData, deps: SettlementDeps, sortCode?: number): BaowuAssignOutcome {
  ensureBaowuDefaults(data);
  const code = num(sortCode) || num(data.sortType.baowufpSort) || 1;
  const ids = findFamilyNoBaby(data).map((r) => r.id);
  if (ids.length === 0) return { ok: false, text: "族中暂无存活成员，无法分配。", assigned: [] };
  ids.sort(assignComparator(data, code));
  const items = listBaowuStock(data, deps);
  if (items.length === 0) return { ok: false, text: "宝库暂无宝物，无法分配。", assigned: [] };
  const assigned: Array<{ baoId: number; roleId: number }> = [];
  for (const item of items) {
    let guard = 0;
    for (;;) {
      if (guard++ > 10000) break;
      const stock = stockRowOf(data, item.baoId);
      if (!stock || !Array.isArray(stock.roleid)) break;
      if (num(stock.num) <= stock.roleid.length) break;
      const typeKey = String(item.type);
      // find 只看槽空；addBaoRole 的其它校验失败（异常旧档）时终止本件，防止死循环。
      const target = ids.find((id) => {
        const slots = slotsOf(data, id);
        return !slots || num(slots[typeKey]) <= 0;
      });
      if (target === undefined) break;
      const r = addBaoRole(data, deps, item.baoId, target);
      if (!r.ok) break;
      assigned.push({ baoId: item.baoId, roleId: target });
    }
  }
  return {
    ok: assigned.length > 0,
    text: assigned.length > 0
      ? "一键分配完成：共装备 " + assigned.length + " 件。"
      : "没有可分配的空槽（或库存余量不足），未做改动。",
    assigned,
  };
}

/**
 * 炼器系数变化后，对**全族**已装备的 type1/type2 宝物按新旧系数补差/扣差（见文件头注释：
 * 这是负责人指定的全族变体，原文 `addFamilyLianqi` 是按人生效）。
 * `oldValue`/`newValue` 为百分比（100 基准）；差额 = `floor((new - old) / 100 × 宝物四维)`，
 * 正数加、负数扣（`applyRolePage` 减法钳 0）；非四维字段不参与（原文也只动 pageSt 四维）。
 */
export function reapplyLianqiValue(
  data: SaveData,
  deps: SettlementDeps,
  oldValue: number,
  newValue: number,
): void {
  ensureBaowuDefaults(data);
  const delta = num(newValue) - num(oldValue);
  if (delta === 0) return;
  for (const r3 of Object.values(data.roleInfo3.objs)) {
    const roleId = num(r3.id);
    if (!(roleId > 0)) continue;
    const slots = slotsOf(data, roleId);
    if (!slots) continue;
    for (const type of [1, 2] as const) {
      const baoId = num(slots[String(type)]);
      if (!(baoId > 0)) continue;
      const row = baowuRow(deps, baoId);
      if (!row || num(row.type) !== type) continue;
      const add: Record<string, number> = {};
      const sub: Record<string, number> = {};
      for (const k of BAOWU_FOUR_STATS) {
        const v = num(row[k]);
        const g = Math.floor((delta / 100) * v);
        if (g > 0) add[k] = g;
        else if (g < 0) sub[k] = -g;
      }
      if (Object.keys(add).length > 0) applyRolePage(data, add, roleId);
      if (Object.keys(sub).length > 0) applyRolePage(data, sub, roleId, true);
    }
  }
}
