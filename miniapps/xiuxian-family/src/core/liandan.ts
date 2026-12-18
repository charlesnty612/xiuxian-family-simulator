/**
 * 炼丹（P2-A）：丹道入门/晋升、丹方选配与结算、丹师池查询面。
 * 全部函数 (data, deps, ...) 形状的数值面；随机只走 deps.rng，资源只走 settlement 的
 * checkConst/useConst/addConst，查表只走 deps.config，不吃 Math.random、不手抄表值。
 *
 * 原文依据（只读反编译 modules/，逐条对应）：
 * - `XXSJUnclelFun.sjFamilyliandan`：入门候选 = stamp>0 且非胚胎非死亡且 liandan<=0；
 * - `XXSJUnclelFun.sjLianRoleUpInfo`：晋升候选 = 存活、liandan>0、lz_alchemist[liandan+1] 存在且
 *   jinjie >= 下一品 realm_id；
 * - `XXSJUnclelFun.sjLianRoleInfo(true)`：出售丹药的丹师池 = 存活且 liandan>0（**不过** stamp/胚胎）；
 * - `XXSJUnclelFun.refreshRoleXlian`：对 stamp>0 且非胚胎非死亡的族人逐个 changeRoleExpGet；
 * - `WTufashijian36.init`：视频档 → liandan=1、liandan.danNum+=1、liandan.danli += lz_alchemist.values[0].danli、
 *   addNewRoleInfoSp([6, age, liandan])；另一档 randInt(1,1000)<=300 才成功；
 * - `WTufashijian39.init/addLiandan`：打开窗口即免费 +1；旧行 need[0]!=0 时才显示付费按钮，价目取
 *   **旧品阶** need；addLiandan 的丹力增量 = 新品阶.danli - 旧品阶.danli（先取旧行再自增）；
 * - `WLiandan1.init/initData/bindInfo/endShow`：pos 即已选丹方、costDan = Σ need_danli；
 *   已选再点则移除并减成本；未选时 pos.length>=6 拒绝（最多 6 种）、danli < costDan+need 拒绝（丹力不足）；
 *   结算按 lz_pill.type 聚合：9→xlAdd、**1→hpAdd**、**2→attAdd**、3→defAdd、4→spAdd，
 *   xlAdd 变化时 refreshRoleXlian()；
 * - `SJHomeTufa.chushouDan` + `WTufashijian68.endEven`：池 length<2 不触发；数量
 *   l = (length<3 ? 2 : randInt(2,3))，不重复抽 l 人后按 liandan 降序；选人掷 1..100<=rate，
 *   成功发 lz_alchemist.award，失败发 [award[0], 3]。
 *
 * 拥有者：「炼丹」子 Agent。窗口与领域事件都只经本文件取数，不各自再算一套公式。
 */
import type { ConfigRow, GameConfig } from "./configRuntime.js";
import { parseNeed } from "./configRuntime.js";
import { resourceLabel } from "./resourceLabels.js";
import type { RoleInfo1Row, SaveData } from "./types.js";
import { bestLoadout } from "./loadoutOptimizer.js";
import {
  addConst, addLifeRecord, changeRoleExpGet, checkConst, getRole1, randInt, useConst, type SettlementDeps,
} from "./settlement.js";

/** 丹方同时可选上限（WLiandan1.bindInfo：selInfo.length>=6 拒绝）。 */
export const MAX_PILL_SLOTS = 6;
/** 炼丹功能的图标解锁 id（原作 getNewOpen(100004)）。 */
export const LIANDAN_OPEN_ICON = 100004;
/** 三门槛行：初入丹道 / 丹道精进 / 出手炼丹。 */
export const RATE_INTO_DANDAO = 523;
export const RATE_UPDATE_DANDAO = 524;
export const RATE_SELL_DAN = 533;

/** 丹方 type → 结算字段（原作 endShow 的五个分支）。 */
export const PILL_EFFECT_KEY: Record<number, keyof LiandanAdds> = {
  9: "xlAdd",
  1: "hpAdd",
  2: "attAdd",
  3: "defAdd",
  4: "spAdd",
};

export interface LiandanAdds {
  xlAdd: number;
  attAdd: number;
  defAdd: number;
  hpAdd: number;
  spAdd: number;
}

export interface LiandanState extends LiandanAdds {
  danNum: number;
  danli: number;
  pos: number[];
}

export type LiandanFailReason =
  | "no-role" | "not-eligible" | "max-tier" | "insufficient"
  | "full" | "no-pill" | "no-next" | "paid-unavailable";

export interface LiandanOpResult {
  ok: boolean;
  reason?: LiandanFailReason;
  text: string;
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}
function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function roleLabel(data: SaveData, roleId: number): string {
  const r = getRole1(data, roleId);
  if (!r) return `#${roleId}`;
  const full = `${str(r.xing)}${str(r.ming)}`;
  return full || `#${roleId}`;
}

/**
 * 缺字段补默认（旧档只有部分键时不让 UI/结算读到 undefined）。
 * 就地规范化 data.liandan：数值键归零、pos 只留正整数（去重由调用方口径保证）。
 */
export function ensureLiandanState(data: SaveData): LiandanState {
  const ld = data.liandan;
  ld.danNum = num(ld.danNum);
  ld.danli = num(ld.danli);
  ld.pos = Array.isArray(ld.pos)
    ? (ld.pos as unknown[]).map((v) => num(v)).filter((v) => v > 0)
    : [];
  ld.xlAdd = num(ld.xlAdd);
  ld.attAdd = num(ld.attAdd);
  ld.defAdd = num(ld.defAdd);
  ld.hpAdd = num(ld.hpAdd);
  ld.spAdd = num(ld.spAdd);
  return ld as unknown as LiandanState;
}

// ---------------- 品阶表查询 ----------------

export interface AlchemistTier {
  id: number;
  name: string;
  /** 晋入本品所需境界 id（lz_alchemist.realm_id） */
  realmId: number;
  lv: number;
  grade: number;
  /** 入品时给丹池的丹力 */
  danli: number;
  /** 付费晋升价目（need 形如 "4|4"=神源 4）；9/10 品为 0 → null（按钮隐藏） */
  need: [number, number] | null;
  /** 出售丹药奖励（"2|5"=仙晶 5） */
  award: [number, number] | null;
  /** 出售成功率（%，掷 1..100<=rate） */
  rate: number;
}

/** "2|5" 形式的成对解析；单值/0/空视为「无价目」。 */
function pairOf(v: unknown): [number, number] | null {
  const p = parseNeed(v);
  if (p.length >= 2) return [p[0], p[1]];
  return null;
}

export function alchemistTier(config: GameConfig, tier: number): AlchemistTier | undefined {
  if (!Number.isFinite(tier) || tier < 1) return undefined;
  const row = config.row("lz_alchemist", tier) as ConfigRow | undefined;
  if (!row) return undefined;
  return {
    id: num(row.id),
    name: str(row.name),
    realmId: num(row.realm_id),
    lv: num(row.lv),
    grade: num(row.grade),
    danli: num(row.danli),
    need: pairOf(row.need),
    award: pairOf(row.award),
    rate: num(row.rate),
  };
}

/** 全部品阶（按 id 升序）。 */
export function liandanTiers(config: GameConfig): AlchemistTier[] {
  const rows = config.rows("lz_alchemist") as ConfigRow[];
  return rows
    .map((r) => alchemistTier(config, num(r.id)))
    .filter((t): t is AlchemistTier => t !== undefined)
    .sort((a, b) => a.id - b.id);
}

/** 最高品阶 id（满级判定用）。 */
export function maxLiandanTier(config: GameConfig): number {
  return (config.rows("lz_alchemist") as ConfigRow[]).reduce((m, r) => Math.max(m, num(r.id)), 0);
}

/** 晋升价目文案（"神源 4"）；无价目时为空串。 */
export function tierNeedText(tier: AlchemistTier): string {
  if (!tier.need) return "";
  return `${resourceLabel(tier.need[0])} ${tier.need[1]}`;
}

// ---------------- 丹方表查询 ----------------

export interface PillInfo {
  id: number;
  type: number;
  name: string;
  grade: number;
  /** 选入占用的丹力 */
  cost: number;
  add: number;
  des: string;
  order: number;
}

export function pillInfo(config: GameConfig, pillId: number): PillInfo | undefined {
  if (!Number.isFinite(pillId) || pillId <= 0) return undefined;
  const row = config.row("lz_pill", pillId) as ConfigRow | undefined;
  if (!row) return undefined;
  return {
    id: num(row.id),
    type: num(row.type),
    name: str(row.name),
    grade: num(row.grade),
    cost: num(row.need_danli),
    add: num(row.add),
    des: str(row.des),
    order: num(row.order),
  };
}

/** 全部丹方（按 order、id 升序）。 */
export function pillRows(config: GameConfig): PillInfo[] {
  return (config.rows("lz_pill") as ConfigRow[])
    .map((r) => pillInfo(config, num(r.id)))
    .filter((p): p is PillInfo => p !== undefined)
    .sort((a, b) => (a.order - b.order) || (a.id - b.id));
}

/** 丹方 type → 结算字段；未知 type 返回 null（原作 endShow 的 if 链不累加）。 */
export function pillEffectKey(type: number): keyof LiandanAdds | null {
  return PILL_EFFECT_KEY[type] ?? null;
}

/**
 * 窗口列表序（WLiandan1.initData）：已选在前（按 pos 顺序），其余按 order 升序。
 */
export function liandanPillList(config: GameConfig, pos: readonly number[]): PillInfo[] {
  const all = pillRows(config);
  const chosen: PillInfo[] = [];
  for (const id of pos) {
    const hit = all.find((p) => p.id === id);
    if (hit && !chosen.includes(hit)) chosen.push(hit);
  }
  const rest = all.filter((p) => !pos.includes(p.id));
  return [...chosen, ...rest];
}

export interface PillCost {
  /** 已选种数 */
  count: number;
  /** 丹力占用合计 */
  cost: number;
}

/** 已选丹方的丹力占用（WLiandan1.initData 的 costDan）。 */
export function pillCost(config: GameConfig, pos: readonly number[]): PillCost {
  const seen = new Set<number>();
  let cost = 0;
  for (const id of pos) {
    if (seen.has(id)) continue;
    seen.add(id);
    const p = pillInfo(config, id);
    if (p) cost += p.cost;
  }
  return { count: seen.size, cost };
}

// ---------------- 选丹 / 结算 ----------------

export interface TogglePillResult extends LiandanOpResult {
  action?: "add" | "remove";
  /** 切换后的丹力占用 */
  cost?: number;
}

/**
 * 点选切换（WLiandan1.bindInfo 的 toggle 分支）：
 * 已选 → 移除并减成本；未选 → 先判 6 种上限，再判丹力是否够 costDan+need。
 * 两处拒绝都返回可读文案，由窗口直接展示（不留静默失败）。
 */
export function togglePill(data: SaveData, config: GameConfig, pillId: number): TogglePillResult {
  const state = ensureLiandanState(data);
  const pill = pillInfo(config, pillId);
  if (!pill) return { ok: false, reason: "no-pill", text: "丹方不存在。" };
  const ix = state.pos.indexOf(pillId);
  if (ix >= 0) {
    state.pos.splice(ix, 1);
    const after = pillCost(config, state.pos);
    return { ok: true, action: "remove", cost: after.cost, text: `撤下「${pill.name}」，丹力占用 ${after.cost}。` };
  }
  const cur = pillCost(config, state.pos);
  if (state.pos.length >= MAX_PILL_SLOTS) {
    return { ok: false, reason: "full", text: `最多只能同时选 ${MAX_PILL_SLOTS} 种丹方，请先撤下一种。` };
  }
  const next = cur.cost + pill.cost;
  if (state.danli < next) {
    return { ok: false, reason: "insufficient", text: `丹力不足：再选「${pill.name}」共需 ${next}，当前丹力 ${state.danli}。` };
  }
  state.pos.push(pillId);
  return { ok: true, action: "add", cost: next, text: `选入「${pill.name}」，丹力占用 ${next}/${state.danli}。` };
}

export interface LiandanSettleResult {
  ok: boolean;
  adds: LiandanAdds;
  xlChanged: boolean;
  /** 本次因 xlAdd 变化而重算月修的族人 id */
  refreshed: number[];
  text: string;
}

/**
 * 结算（WLiandan1.endShow）：按 pos 逐丹方按 type 聚合五值并写回 data.liandan；
 * xlAdd 发生变化时对全族在修成员重算月修（refreshRoleXlian）。
 */
export function settleLiandan(data: SaveData, deps: SettlementDeps): LiandanSettleResult {
  const state = ensureLiandanState(data);
  const adds: LiandanAdds = { xlAdd: 0, attAdd: 0, defAdd: 0, hpAdd: 0, spAdd: 0 };
  for (const id of state.pos) {
    const p = pillInfo(deps.config, id);
    if (!p) continue;
    const key = pillEffectKey(p.type);
    if (key) adds[key] += p.add;
  }
  const prevXl = state.xlAdd;
  state.xlAdd = adds.xlAdd;
  state.attAdd = adds.attAdd;
  state.defAdd = adds.defAdd;
  state.hpAdd = adds.hpAdd;
  state.spAdd = adds.spAdd;
  const xlChanged = state.xlAdd !== prevXl;
  const refreshed = xlChanged ? refreshRoleXlian(data, deps) : [];
  const body = `丹道加成：修炼 +${adds.xlAdd}% · 气血 +${adds.hpAdd}% · 攻击 +${adds.attAdd}% · 防御 +${adds.defAdd}% · 速度 +${adds.spAdd}%`;
  const tail = xlChanged
    ? `（修炼加成变化，${refreshed.length} 名在修族人月修已重算）`
    : "（修炼加成未变，月修不重算）";
  return { ok: true, adds, xlChanged, refreshed, text: body + tail };
}

/**
 * refreshRoleXlian：stamp>0 且非胚胎非死亡的族人逐个 changeRoleExpGet。
 * 与原文一致——不按 isXl 过滤，未在修的族人也刷新 expDay。
 */
export function refreshRoleXlian(data: SaveData, deps: SettlementDeps): number[] {
  const ids: number[] = [];
  for (const r of Object.values(data.roleInfo1.objs)) {
    if (num(r.stamp) <= 0) continue;
    if (num(r.embryonic) === 1 || num(r.death) === 1) continue;
    changeRoleExpGet(data, deps, r.id);
    ids.push(r.id);
  }
  return ids;
}

// ---------------- 丹师池 / 候选 ----------------

/** 入门候选（sjFamilyliandan）：stamp>0、非胚胎非死亡、尚未入品。 */
export function liandanCandidates(data: SaveData): RoleInfo1Row[] {
  return Object.values(data.roleInfo1.objs).filter(
    (r) => num(r.stamp) > 0 && num(r.embryonic) !== 1 && num(r.death) !== 1 && num(r.liandan) <= 0,
  );
}

/** 全部在世丹师（sjLianRoleInfo(true)）：存活且 liandan>0，不查 stamp/胚胎。 */
export function liandanRolePool(data: SaveData): RoleInfo1Row[] {
  return Object.values(data.roleInfo1.objs).filter(
    (r) => num(r.death) !== 1 && num(r.liandan) > 0,
  );
}

/** 晋升候选（sjLianRoleUpInfo）：存活、liandan>0、下一品行存在且境界达标。 */
export function liandanUpCandidates(data: SaveData, config: GameConfig): RoleInfo1Row[] {
  const out: RoleInfo1Row[] = [];
  for (const r of Object.values(data.roleInfo1.objs)) {
    if (num(r.death) === 1) continue;
    if (num(r.liandan) <= 0) continue;
    const next = alchemistTier(config, num(r.liandan) + 1);
    if (!next) continue;
    if (num(r.jinjie) >= next.realmId) out.push(r);
  }
  return out;
}

export interface LiandanTierCount {
  tier: AlchemistTier;
  count: number;
}

/** 10 品丹师与各品人数（窗口「丹师名录」用）。 */
export function liandanTierCounts(data: SaveData, config: GameConfig): LiandanTierCount[] {
  const tiers = liandanTiers(config);
  const counts = new Map<number, number>();
  for (const r of Object.values(data.roleInfo1.objs)) {
    if (num(r.death) === 1) continue;
    const t = num(r.liandan);
    if (t <= 0) continue;
    counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  return tiers.map((tier) => ({ tier, count: counts.get(tier.id) ?? 0 }));
}

// ---------------- 入门 / 晋升 ----------------

/** 丹力增量记账（addLiandan）：丹池 += 新品阶.danli - 旧品阶.danli，先取旧行再自增。 */
function gainGrade(data: SaveData, config: GameConfig, role: RoleInfo1Row, steps: number): number {
  const state = ensureLiandanState(data);
  let tier = num(role.liandan);
  for (let i = 0; i < steps; i++) {
    const oldRow = alchemistTier(config, tier);
    const nextRow = alchemistTier(config, tier + 1);
    if (!nextRow) break;
    tier += 1;
    role.liandan = tier;
    state.danli += nextRow.danli - (oldRow ? oldRow.danli : 0);
  }
  return tier;
}

/**
 * 入门（WTufashijian36 成功分支）：liandan=1、danNum+=1、danli += 一品.danli、
 * 生平记 [6, age, liandan]。
 */
export function beginLiandan(data: SaveData, deps: SettlementDeps, roleId: number): LiandanOpResult & { tier?: number } {
  const role = getRole1(data, roleId);
  if (!role) return { ok: false, reason: "no-role", text: "该族人已不在族中。" };
  const name = roleLabel(data, role.id);
  if (num(role.death) === 1 || num(role.embryonic) === 1) {
    return { ok: false, reason: "not-eligible", text: `${name} 不适合踏入丹道。` };
  }
  if (num(role.liandan) > 0) {
    return { ok: false, reason: "not-eligible", text: `${name} 已是炼丹师，无需再入门。` };
  }
  const first = alchemistTier(deps.config, 1);
  if (!first) return { ok: false, reason: "no-next", text: "丹道品阶表缺失，暂无法入门。" };
  const state = ensureLiandanState(data);
  role.liandan = 1;
  state.danNum += 1;
  state.danli += first.danli;
  addLifeRecord(data, role.id, [6, num(role.age), num(role.liandan)]);
  return {
    ok: true,
    tier: 1,
    text: `${name} 初入丹道（${first.name}），丹池丹力 +${first.danli}，现有丹师 ${state.danNum} 人 / 丹力 ${state.danli}。`,
  };
}

export interface PromoteLiandanResult extends LiandanOpResult {
  tier?: number;
  paid?: boolean;
  cost?: [number, number] | null;
}

/**
 * 晋升（WTufashijian39.init/addLiandan）：
 * - 免费一档恒可用：+1 品，丹力 += 新-旧；
 * - paid=true 时按**当前（未自增前）品阶**的 need 扣资源后再 +1（等价原作「打开即 +1、再付费 +1」），
 *   当前品阶 need 为 0（9/10 品）或没有 +2 品时该档不可用。
 */
export function promoteLiandan(
  data: SaveData, deps: SettlementDeps, roleId: number, opts: { paid?: boolean } = {},
): PromoteLiandanResult {
  const role = getRole1(data, roleId);
  if (!role) return { ok: false, reason: "no-role", text: "该族人已不在族中。" };
  const name = roleLabel(data, role.id);
  if (num(role.death) === 1 || num(role.embryonic) === 1) {
    return { ok: false, reason: "not-eligible", text: `${name} 已无法精进丹道。` };
  }
  const cur = num(role.liandan);
  if (cur <= 0) return { ok: false, reason: "not-eligible", text: `${name} 尚未踏入丹道。` };
  const oldTier = alchemistTier(deps.config, cur);
  const nextTier = alchemistTier(deps.config, cur + 1);
  if (!oldTier || !nextTier) {
    return { ok: false, reason: "max-tier", text: `${name} 已至丹道尽头（${oldTier ? oldTier.name : cur + " 品"}）。` };
  }
  const paid = !!opts.paid;
  let cost: [number, number] | null = null;
  if (paid) {
    cost = oldTier.need;
    if (!cost) {
      return { ok: false, reason: "paid-unavailable", text: `${oldTier.name} 没有可奉的晋升代价，只能免费晋一品。` };
    }
    if (!alchemistTier(deps.config, cur + 2)) {
      return { ok: false, reason: "max-tier", text: "付费连晋会超出最高品阶，只能免费晋一品。" };
    }
    if (!checkConst(data, cost)) {
      return { ok: false, reason: "insufficient", text: `${resourceLabel(cost[0])}不足：连晋两品需 ${cost[1]}。` };
    }
  }
  const state = ensureLiandanState(data);
  const before = state.danli;
  let tier = gainGrade(data, deps.config, role, 1);
  if (paid && cost) {
    useConst(data, cost);
    tier = gainGrade(data, deps.config, role, 1);
  }
  addLifeRecord(data, role.id, [6, num(role.age), num(role.liandan)]);
  const arrived = alchemistTier(deps.config, tier);
  const gain = state.danli - before;
  const price = paid && cost ? `，奉 ${resourceLabel(cost[0])} ${cost[1]}` : "";
  return {
    ok: true,
    tier,
    paid,
    cost,
    text: `${name} 晋入「${arrived ? arrived.name : tier + " 品"}」${paid ? "（连晋两品）" : ""}${price}，丹池丹力 +${gain}，现为 ${state.danli}。`,
  };
}

// ---------------- 出售丹药（25） ----------------

export interface SellDanOption {
  roleId: number;
  name: string;
  tier: AlchemistTier;
  rate: number;
  award: [number, number];
  /** 失败档奖励（原作 [award[0], 3]） */
  failAward: [number, number];
}

/** 出售丹药的候选展示行（WTufashijian68.showWTufashijian68）。 */
export function sellDanOptionOf(data: SaveData, config: GameConfig, role: RoleInfo1Row): SellDanOption | undefined {
  const tier = alchemistTier(config, num(role.liandan));
  if (!tier) return undefined;
  const award: [number, number] = tier.award ?? [2, 0];
  return {
    roleId: role.id,
    name: roleLabel(data, role.id),
    tier,
    rate: tier.rate,
    award,
    failAward: [award[0], 3],
  };
}

/**
 * 出售丹药结算（WTufashijian68.endEven）：掷 1..100 <= 该品阶 rate；
 * 成功发 award、失败发 [award[0], 3]，两档都落盘（失败也进账，只是少）。
 */
export function sellDan(
  data: SaveData, deps: SettlementDeps, roleId: number,
): { ok: boolean; roll: number; rate: number; award: [number, number]; text: string } {
  const role = getRole1(data, roleId);
  const option = role ? sellDanOptionOf(data, deps.config, role) : undefined;
  if (!role || !option) {
    return { ok: false, roll: 0, rate: 0, award: [0, 0], text: "该丹师已不在族中，无法出手丹药。" };
  }
  const roll = randInt(deps.rng, 1, 100);
  const success = roll <= option.rate;
  const award = success ? option.award : option.failAward;
  addConst(data, award);
  const price = `${resourceLabel(award[0])} ${award[1]}`;
  const text = success
    ? `${option.name} 出手「${option.tier.name}」丹药成功，得 ${price}（成功率 ${option.rate}%，掷 ${roll}）。`
    : `${option.name} 的丹药无人问津，只换得 ${price}（成功率 ${option.rate}%，掷 ${roll}）。`;
  return { ok: success, roll, rate: option.rate, award, text };
}

// ---------------- 一键最优配置 ----------------

export interface PillOptimalSelection {
  ids: number[];
  cost: number;
  total: number;
  adds: LiandanAdds;
}

/**
 * 纯计算：按当前丹力在 6 槽内求「五类加成合计最大」的丹方组合（不改存档）。
 * 只统计有结算映射（type∈{9,1,2,3,4}）且 add>0 的丹方；并列规则见 loadoutOptimizer。
 */
export function bestPillSelection(config: GameConfig, danli: number): PillOptimalSelection {
  const candidates = pillRows(config)
    .filter((p) => pillEffectKey(p.type) !== null && p.add > 0)
    .map((p) => ({ id: p.id, cost: p.cost, value: p.add, order: p.order }));
  const pick = bestLoadout(candidates, danli, MAX_PILL_SLOTS);
  const adds: LiandanAdds = { xlAdd: 0, attAdd: 0, defAdd: 0, hpAdd: 0, spAdd: 0 };
  for (const id of pick.ids) {
    const p = pillInfo(config, id);
    if (!p) continue;
    const key = pillEffectKey(p.type);
    if (key) adds[key] += p.add;
  }
  return { ids: pick.ids, cost: pick.cost, total: pick.value, adds };
}

export interface OptimalPillResult extends LiandanOpResult {
  ids: number[];
  cost: number;
  total: number;
  adds?: LiandanAdds;
  settle?: LiandanSettleResult;
}

/**
 * 一键最优配置：把 pos 替换为最优组合并立即结算，
 * 等价「清空手选 + 逐项点选最优丹方 + 点结算丹方」；丹力不足或无有效丹方时不改存档。
 */
export function autoPickPills(data: SaveData, deps: SettlementDeps): OptimalPillResult {
  const state = ensureLiandanState(data);
  const sel = bestPillSelection(deps.config, state.danli);
  if (sel.ids.length === 0) {
    const valid = pillRows(deps.config).filter((p) => pillEffectKey(p.type) !== null && p.add > 0);
    if (valid.length === 0) {
      return { ok: false, reason: "no-pill", ids: [], cost: 0, total: 0, text: "丹方表为空，暂无可配置丹方。" };
    }
    const cheapest = valid.reduce((m, p) => Math.min(m, p.cost), Infinity);
    return {
      ok: false, reason: "insufficient", ids: [], cost: 0, total: 0,
      text: `丹力不足：当前丹力 ${state.danli}，至少需 ${cheapest} 才能选入丹方。`,
    };
  }
  state.pos = [...sel.ids];
  const settle = settleLiandan(data, deps);
  return {
    ok: true,
    ids: sel.ids,
    cost: sel.cost,
    total: sel.total,
    adds: settle.adds,
    settle,
    text: `已一键最优配置 ${sel.ids.length} 张丹方（丹力 ${sel.cost}/${state.danli}，合计加成 +${sel.total}%）；${settle.text}`,
  };
}

// ---------------- 便捷读取（窗口用） ----------------

export interface LiandanSummary {
  state: LiandanState;
  cost: PillCost;
  slotsLeft: number;
  pills: PillInfo[];
  tiers: LiandanTierCount[];
}

/** 窗口一次性取数（不掷随机、不写盘，除 ensure 的缺字段补默认）。 */
export function liandanSummary(data: SaveData, config: GameConfig): LiandanSummary {
  const state = ensureLiandanState(data);
  const cost = pillCost(config, state.pos);
  return {
    state,
    cost,
    slotsLeft: Math.max(0, MAX_PILL_SLOTS - cost.count),
    pills: liandanPillList(config, state.pos),
    tiers: liandanTierCounts(data, config),
  };
}
