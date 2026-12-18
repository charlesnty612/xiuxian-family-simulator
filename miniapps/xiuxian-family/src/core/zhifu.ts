/**
 * 制符线（P2-A）数值面：符师品阶、符力池、符箓（lz_tally）选配与对敌削弱结算。
 *
 * 依据原文模块与函数（逐条核对，见回传「与原文差异」）：
 * - 品阶表 lz_talisman（10 行，id=l v=1..10）：fuli 为晋入该品时全局符力增量，need 为「付费晋阶」价，
 *   award 为出售所得「资源类型|数量」，rate 为该品出售成功率（1..100）。
 * - 符箓表 lz_tally（24 行，type 1..4，真表无 type9）：need_fuli 为运转该符消耗的符力，
 *   add 为对敌削弱百分比，des 为原文说明文案，order 为展示序。
 * - 存档面 data.zhifu = { fuNum, fuli, pos[], attDes, defDes, hpDes, spDes }；
 *   四个 *Des 是**对敌削弱百分比**，由战斗层 battle.applyZhifuEnemy 读取（本线不改战斗）。
 *
 * 口径（原文 WZhifu1）：
 * - 已选符箓上限 6 道（`selInfo.length>=6` 拒绝）；`costDan = Σ need_fuli`；
 *   未选则先判 `pos.length>=6`、再判 `fuli < costDan + need_fuli`；已选则移除并减。
 * - 展示序：已选在前（按 pos 内顺序），其余按 order 升序（`e==i ? order差 : i-e`）。
 * - 结算 endShow：type1→hpDes、type2→attDes、type3→defDes、type4→spDes，
 *   每次结算先归零再按当前 pos 累加（整表重算）；原文另有一个 type9→局部变量的死分支，
 *   真表无 type9 行，本实现**不给它任何语义**（既不写入任何字段，也不影响其它类型）。
 *   结算**不触发**月修重算（原文 endShow 不调 changeRoleExpGet）。
 *
 * 纯函数 + 缺字段补默认；随机不在本模块（选符/结算是确定性操作，事件线的随机走 deps.rng）。
 */
import type { GameConfig } from "./configRuntime.js";
import { parseNeed } from "./configRuntime.js";
import { bestLoadout } from "./loadoutOptimizer.js";
import { addLifeRecord, checkConst, getRole1, useConst } from "./settlement.js";
import type { RoleInfo1Row, SaveData } from "./types.js";

export interface ZhifuDeps {
  config: GameConfig;
}

/** 已选符箓上限（原文 WZhifu1.bindInfo 的 6 槽）。 */
export const ZHIFU_SLOT_MAX = 6;
/** 制符功能解锁号（lz_open 100006；SJHomeTufa.intoFudao/updateFudao 的 getNewOpen 口径）。 */
export const ZHIFU_OPEN_ID = 100006;

export interface ZhifuState {
  fuNum: number;
  fuli: number;
  pos: number[];
  attDes: number;
  defDes: number;
  hpDes: number;
  spDes: number;
}

export interface TalismanRow {
  id: number;
  name: string;
  realm_id: number;
  lv: number;
  grade: number;
  fuli: number;
  /** 付费晋阶价（"资源类型|数量"；0 表示该品无付费档）。 */
  need: unknown;
  /** 出售所得（"资源类型|数量"）。 */
  award: unknown;
  /** 出售成功率（1..100）。 */
  rate: number;
}

export interface TallyRow {
  id: number;
  type: number;
  name: string;
  grade: number;
  need_fuli: number;
  add: number;
  des: string;
  order: number;
}

export interface ZhifuOpResult {
  ok: boolean;
  reason?: string;
  cost?: number;
}

export interface ZhifuEffects {
  hpDes: number;
  attDes: number;
  defDes: number;
  spDes: number;
}

/** 符箓 type → 结算字段（type 1→hpDes、2→attDes、3→defDes、4→spDes；其余类型无语义）。 */
export const TALLY_EFFECT_KEY: Record<number, keyof ZhifuEffects> = {
  1: "hpDes",
  2: "attDes",
  3: "defDes",
  4: "spDes",
};

function numOf(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function strOf(v: unknown): string {
  return typeof v === "string" ? v : "";
}

/** pos 归一：兼容旧档里的字符串/0 值，保序去重并裁到上限。 */
function intArr(v: unknown): number[] {
  if (!Array.isArray(v)) return [];
  const out: number[] = [];
  for (const raw of v) {
    const n = numOf(raw);
    if (n > 0 && !out.includes(n)) out.push(n);
  }
  return out.slice(0, ZHIFU_SLOT_MAX);
}

/** 缺字段补默认（旧档/半成品包）：就地补齐 data.zhifu，返回可直接读写的状态视图。 */
export function ensureZhifu(data: SaveData): ZhifuState {
  const z = data.zhifu as unknown as Record<string, unknown>;
  const pos = intArr(z.pos);
  z.pos = pos;
  z.fuNum = numOf(z.fuNum);
  z.fuli = numOf(z.fuli);
  z.attDes = numOf(z.attDes);
  z.defDes = numOf(z.defDes);
  z.hpDes = numOf(z.hpDes);
  z.spDes = numOf(z.spDes);
  return data.zhifu as unknown as ZhifuState;
}

/** 品阶表（按 id 升序＝1 品到神品）；lz_talisman 已登记进 configRuntime。 */
export function zhifuTiers(deps: ZhifuDeps): TalismanRow[] {
  const rows = deps.config.rows("lz_talisman") as unknown as TalismanRow[];
  return [...rows].sort((a, b) => numOf(a.id) - numOf(b.id));
}

/** 某一品阶行（id 即品阶；原作 lz_talisman.xxTablegt(zhifu)）。 */
export function zhifuTier(deps: ZhifuDeps, level: number): TalismanRow | undefined {
  return zhifuTiers(deps).find((r) => numOf(r.id) === numOf(level));
}

/** 符箓表（按 order 升序，order 相同按 id）。 */
export function tallyRows(deps: ZhifuDeps): TallyRow[] {
  const rows = deps.config.rows("lz_tally") as unknown as TallyRow[];
  return [...rows].sort((a, b) => (numOf(a.order) - numOf(b.order)) || (numOf(a.id) - numOf(b.id)));
}

export function tallyRow(deps: ZhifuDeps, tallyId: number): TallyRow | undefined {
  const rows = deps.config.rows("lz_tally") as unknown as TallyRow[];
  return rows.find((r) => numOf(r.id) === numOf(tallyId));
}

/** 符师（存活且 zhifu>0）——原作 XXSJUnclelFun.sjzhifuRoleInfo(true) 的口径，事件 26 的候选池。 */
export function zhifuRoleList(data: SaveData): RoleInfo1Row[] {
  const out: RoleInfo1Row[] = [];
  for (const r of Object.values(data.roleInfo1.objs)) {
    if (numOf(r.death) === 1) continue;
    if (numOf(r.zhifu) <= 0) continue;
    out.push(r);
  }
  return out;
}

/**
 * 入门候选（原作 sjFamilyzhifu）：stamp>0 且非胚胎、非死亡、zhifu<=0。
 * 注意原文对 embryonic/death 用的是「!= 1」判定（0 或未定义都算通过），这里保持一致。
 */
export function zhifuCandidates(data: SaveData): RoleInfo1Row[] {
  const out: RoleInfo1Row[] = [];
  for (const r of Object.values(data.roleInfo1.objs)) {
    if (numOf(r.stamp) <= 0) continue;
    if (numOf(r.embryonic) === 1) continue;
    if (numOf(r.death) === 1) continue;
    if (numOf(r.zhifu) > 0) continue;
    out.push(r);
  }
  return out;
}

/**
 * 晋升候选（原作 sjzhifuRoleUpInfo）：存活、zhifu>0、下一品行存在且 jinjie >= 下一品 realm_id。
 * 原文只查 death，不查 stamp/embryonic；满级（无下一品行）自然不入候选。
 */
export function zhifuUpCandidates(data: SaveData, deps: ZhifuDeps): RoleInfo1Row[] {
  const out: RoleInfo1Row[] = [];
  for (const r of Object.values(data.roleInfo1.objs)) {
    if (numOf(r.death) === 1) continue;
    const level = numOf(r.zhifu);
    if (level <= 0) continue;
    const next = zhifuTier(deps, level + 1);
    if (!next) continue;
    if (numOf(r.jinjie) < numOf(next.realm_id)) continue;
    out.push(r);
  }
  return out;
}

/** 各品人数（原作 sjzhifuRoleInfo(false) 的分组 map：品阶 → 成员 id 列表）。 */
export function zhifuRoleGroups(data: SaveData): Map<number, number[]> {
  const groups = new Map<number, number[]>();
  for (const r of zhifuRoleList(data)) {
    const level = numOf(r.zhifu);
    const arr = groups.get(level) ?? [];
    arr.push(r.id);
    groups.set(level, arr);
  }
  return groups;
}

export function zhifuNameOf(data: SaveData, roleId: number): string {
  const r = getRole1(data, roleId);
  if (!r) return "#" + roleId;
  const full = strOf(r.xing) + strOf(r.ming);
  return full !== "" ? full : "#" + roleId;
}

/**
 * 付费晋阶价（原作 WTufashijian46 的 `i.need`，i ＝**当前**品阶行）：
 * need 为 "资源类型|数量"，首段为 0（真表为数字 0）时无付费档。
 */
export function zhifuNeedCost(deps: ZhifuDeps, level: number): [number, number] | null {
  const row = zhifuTier(deps, level);
  if (!row) return null;
  const p = parseNeed(row.need);
  if (p.length < 2) return null;
  const type = numOf(p[0]);
  const amount = numOf(p[1]);
  if (type <= 0 || amount <= 0) return null;
  return [type, amount];
}

/** 付费晋阶是否付得起（窗口置灰用，不改存档）。 */
export function canPayZhifuUp(data: SaveData, deps: ZhifuDeps, level: number): boolean {
  const cost = zhifuNeedCost(deps, level);
  if (!cost) return false;
  return checkConst(data, cost);
}

/**
 * 入门（原作 WTufashijian43 两个档位共用的落盘体）：
 * zhifu=1、zhifu.fuNum+=1、zhifu.fuli += lz_talisman.values[0].fuli，并写生平 [12, age, zhifu]。
 * 守卫按 sjFamilyzhifu 候选口径，命中才写；不满足时不改任何字段。
 */
export function grantZhifu(data: SaveData, deps: ZhifuDeps, roleId: number): ZhifuOpResult {
  const role = getRole1(data, roleId);
  if (!role) return { ok: false, reason: "成员不存在" };
  if (numOf(role.death) === 1) return { ok: false, reason: "该成员已故" };
  if (numOf(role.embryonic) === 1) return { ok: false, reason: "胚胎不可授符" };
  if (numOf(role.stamp) <= 0) return { ok: false, reason: "尚未觉醒印记" };
  if (numOf(role.zhifu) > 0) return { ok: false, reason: "该成员已是符箓师" };
  const first = zhifuTiers(deps)[0];
  if (!first) return { ok: false, reason: "符箓品阶表不可用" };
  const state = ensureZhifu(data);
  role.zhifu = 1;
  state.fuNum += 1;
  state.fuli += numOf(first.fuli);
  addLifeRecord(data, role.id, [12, numOf(role.age), numOf(role.zhifu)]);
  return { ok: true, cost: 0 };
}

/**
 * 晋阶（原作 WTufashijian46.addzhifu）：
 * zhifu++ 且 zhifu.fuli += 新.fuli - 旧.fuli，并写生平 [12, age, 新 zhifu]。
 * paid=true 时先按**当前**品阶 need 扣费（useConst，扣不动则整体不改）；
 * 满级（无下一品行）或该品无付费档时拒绝。
 *
 * 与原文差异：原文免费档（btn_2，实为广告回调档）只写生平、由广告回调加品；
 * 本单机版把「免费 +1」直接落在本函数，并把生平记为新品阶（原文记的是升级前的旧值）。
 */
export function upZhifu(data: SaveData, deps: ZhifuDeps, roleId: number, opts: { paid?: boolean } = {}): ZhifuOpResult {
  const role = getRole1(data, roleId);
  if (!role) return { ok: false, reason: "成员不存在" };
  if (numOf(role.death) === 1) return { ok: false, reason: "该成员已故" };
  const level = numOf(role.zhifu);
  if (level <= 0) return { ok: false, reason: "该成员尚未入符道" };
  const cur = zhifuTier(deps, level);
  const next = zhifuTier(deps, level + 1);
  if (!next) return { ok: false, reason: "已至最高品阶" };
  const state = ensureZhifu(data);
  let cost = 0;
  if (opts.paid) {
    const need = zhifuNeedCost(deps, level);
    if (!need) return { ok: false, reason: "当前品阶无付费晋阶档" };
    if (!useConst(data, need)) return { ok: false, reason: "资源不足，无法付费晋阶" };
    cost = need[1];
  }
  role.zhifu = numOf(next.id) || level + 1;
  state.fuli += numOf(next.fuli) - numOf(cur ? cur.fuli : 0);
  addLifeRecord(data, role.id, [12, numOf(role.age), numOf(role.zhifu)]);
  return { ok: true, cost };
}

/** 已用符力（Σ 已选符箓 need_fuli；未在表中的 id 记 0）。 */
export function tallyCost(data: SaveData, deps: ZhifuDeps): number {
  const state = ensureZhifu(data);
  let sum = 0;
  for (const id of state.pos) {
    const row = tallyRow(deps, id);
    if (row) sum += numOf(row.need_fuli);
  }
  return sum;
}

/** 剩余符力（fuli 为上限，已用为 tallyCost）。 */
export function tallyFree(data: SaveData, deps: ZhifuDeps): number {
  const state = ensureZhifu(data);
  return state.fuli - tallyCost(data, deps);
}

/**
 * 展示序（原作 WZhifu1.initData 的排序）：已选在前（按 pos 内顺序），其余按 order 升序。
 * 比较器照抄原文 `e==i ? a.order-b.order : i-e`（t 为 a、s 为 b）。
 */
export function tallyOrdered(data: SaveData, deps: ZhifuDeps): TallyRow[] {
  const state = ensureZhifu(data);
  const all = tallyRows(deps);
  return [...all].sort((a, b) => {
    const ia = state.pos.indexOf(numOf(a.id));
    const ib = state.pos.indexOf(numOf(b.id));
    if (ia === ib) return numOf(a.order) - numOf(b.order);
    return ib - ia;
  });
}

/**
 * 点选/取消一道符（原作 WZhifu1.bindInfo 的 toggle 回调）：
 * 已选 → 移除并退还该符力；未选 → 先判 6 道上限、再判 `fuli < 已用 + need_fuli`，
 * 均通过才加入。拒绝时不改存档，reason 直接可展示。
 */
export function toggleTally(data: SaveData, deps: ZhifuDeps, tallyId: number): ZhifuOpResult {
  const row = tallyRow(deps, tallyId);
  if (!row) return { ok: false, reason: "无此符箓" };
  const state = ensureZhifu(data);
  const id = numOf(row.id);
  const ix = state.pos.indexOf(id);
  if (ix >= 0) {
    state.pos.splice(ix, 1);
    return { ok: true, cost: tallyCost(data, deps) };
  }
  if (state.pos.length >= ZHIFU_SLOT_MAX) {
    return { ok: false, reason: "至多同时运转 " + ZHIFU_SLOT_MAX + " 道符箓，请先取消一道", cost: tallyCost(data, deps) };
  }
  const used = tallyCost(data, deps);
  const need = numOf(row.need_fuli);
  if (state.fuli < used + need) {
    return { ok: false, reason: "符力不足：尚需 " + (used + need - state.fuli) + " 点符力", cost: used };
  }
  state.pos.push(id);
  return { ok: true, cost: used + need };
}

/** 按当前 pos 重算四个对敌削弱百分比（不写盘，供预览）。 */
export function tallyEffects(data: SaveData, deps: ZhifuDeps): ZhifuEffects {
  const state = ensureZhifu(data);
  const out: ZhifuEffects = { hpDes: 0, attDes: 0, defDes: 0, spDes: 0 };
  for (const id of state.pos) {
    const row = tallyRow(deps, id);
    if (!row) continue;
    const add = numOf(row.add);
    const key = TALLY_EFFECT_KEY[numOf(row.type)];
    // type 9（原文 endShow 里的局部变量死分支）：真表无此行，不赋任何语义。
    if (key) out[key] += add;
  }
  return out;
}

/**
 * 结算（原作 WZhifu1.endShow）：把当前 pos 的四个削弱面写入 data.zhifu 并返回。
 * 整表重算（先归零再累加），因此取消某道符后重新结算即恢复。不触发月修重算。
 */
export function settleTally(data: SaveData, deps: ZhifuDeps): ZhifuEffects & { cost: number; count: number } {
  const state = ensureZhifu(data);
  const fx = tallyEffects(data, deps);
  state.hpDes = fx.hpDes;
  state.attDes = fx.attDes;
  state.defDes = fx.defDes;
  state.spDes = fx.spDes;
  return { ...fx, cost: tallyCost(data, deps), count: state.pos.length };
}

// ---------------- 一键最优配置 ----------------

export interface TallyOptimalSelection {
  ids: number[];
  cost: number;
  total: number;
  effects: ZhifuEffects;
}

/**
 * 纯计算：按当前符力在 6 槽内求「四类削弱合计最大」的符箓组合（不改存档）。
 * 只统计有效类型（type∈{1,2,3,4}）且 add>0 的符箓；并列规则见 loadoutOptimizer。
 */
export function bestTallySelection(deps: ZhifuDeps, fuli: number): TallyOptimalSelection {
  const candidates = tallyRows(deps)
    .filter((r) => TALLY_EFFECT_KEY[numOf(r.type)] !== undefined && numOf(r.add) > 0)
    .map((r) => ({ id: numOf(r.id), cost: numOf(r.need_fuli), value: numOf(r.add), order: numOf(r.order) }));
  const pick = bestLoadout(candidates, fuli, ZHIFU_SLOT_MAX);
  const effects: ZhifuEffects = { hpDes: 0, attDes: 0, defDes: 0, spDes: 0 };
  for (const id of pick.ids) {
    const row = tallyRow(deps, id);
    if (!row) continue;
    const key = TALLY_EFFECT_KEY[numOf(row.type)];
    if (key) effects[key] += numOf(row.add);
  }
  return { ids: pick.ids, cost: pick.cost, total: pick.value, effects };
}

export interface OptimalTallyResult extends ZhifuOpResult {
  ids: number[];
  total: number;
  effects?: ZhifuEffects;
  text: string;
}

/**
 * 一键最优配置：把 pos 替换为最优组合并立即结算（写入四类对敌削弱），
 * 等价「清空手选 + 逐项点选最优符箓 + 点结算符箓」；符力不足或无有效符箓时不改存档。
 */
export function autoPickTally(data: SaveData, deps: ZhifuDeps): OptimalTallyResult {
  const state = ensureZhifu(data);
  const sel = bestTallySelection(deps, state.fuli);
  if (sel.ids.length === 0) {
    const valid = tallyRows(deps).filter((r) => TALLY_EFFECT_KEY[numOf(r.type)] !== undefined && numOf(r.add) > 0);
    if (valid.length === 0) {
      return { ok: false, reason: "符箓表为空", ids: [], cost: 0, total: 0, text: "符箓表为空，暂无可配置符箓。" };
    }
    const cheapest = valid.reduce((m, r) => Math.min(m, numOf(r.need_fuli)), Infinity);
    return {
      ok: false, reason: "符力不足", ids: [], cost: 0, total: 0,
      text: `符力不足：当前符力 ${state.fuli}，至少需 ${cheapest} 才能运转符箓。`,
    };
  }
  state.pos = [...sel.ids];
  const settled = settleTally(data, deps);
  return {
    ok: true,
    ids: sel.ids,
    cost: settled.cost,
    total: sel.total,
    effects: { hpDes: settled.hpDes, attDes: settled.attDes, defDes: settled.defDes, spDes: settled.spDes },
    text: `已一键最优配置 ${sel.ids.length} 道符箓（符力 ${settled.cost}/${state.fuli}，合计削弱 ${sel.total}%）：对敌削弱 生命 -${settled.hpDes}%、攻击 -${settled.attDes}%、防御 -${settled.defDes}%、速度 -${settled.spDes}%。`,
  };
}

export interface ZhifuSummary {
  fuNum: number;
  fuli: number;
  used: number;
  free: number;
  slots: number[];
  effects: ZhifuEffects;
  roleCount: number;
  unlocked: boolean;
}

/** 窗口查询面：一次取齐顶部额度、槽位、结算面与解锁态。 */
export function zhifuSummary(data: SaveData, deps: ZhifuDeps): ZhifuSummary {
  const state = ensureZhifu(data);
  const used = tallyCost(data, deps);
  const openIcon = (data.base.openIcon ?? []) as unknown[];
  return {
    fuNum: state.fuNum,
    fuli: state.fuli,
    used,
    free: state.fuli - used,
    slots: [...state.pos],
    effects: {
      hpDes: state.hpDes,
      attDes: state.attDes,
      defDes: state.defDes,
      spDes: state.spDes,
    },
    roleCount: zhifuRoleList(data).length,
    unlocked: openIcon.includes(ZHIFU_OPEN_ID),
  };
}
