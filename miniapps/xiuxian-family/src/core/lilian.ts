/**
 * 历练（P2-B）：派遣、天数递减（由 timeSettlement.dayRefresh 负责）、归来结算与掉宝。
 *
 * 原文依据（只读反编译 modules/）：
 * - `XXSJTimefhF.dayRefresh`：`for(e in l.lilianInfo.objs) days>0 && days--` —— 只递减，不在此结算；
 * - `WLilian2.showWLilian2({renides, lz_lilian_t})`：
 *   逐人 `tianz += add_flair`（`addRoleInfoOne`）；每人宝数 `randInt(award_bao_num1, award_bao_num2)`；
 *   总数 0 时强制随机 1 人 +1 件；掉落按 `lz_lilian_award`（按 lilian_id 分组）掷 1..10000，
 *   从首行起只要 `rate1 <= roll` 就继续往后取（即取「最后一个 rate1<=roll」的行）定 `bao_step/bao_pin`，
 *   再从 `lz_bao` 同 `step`+`pin` 的行里随机取一件 `addBWInfoById(id,1)` 入仓；
 *   得宝写生平 `sp2`：`addNewRoleInfoSp(id,[2,age,...baoIds])`。
 *
 * 本地口径（登记进 tests/fixtures/P2-本地兜底与已知差异.md）：
 * - 生成表 `lz_bao` 只有 rows（无嵌套 objs），故「objs[step][pin]」等价为「筛 step==a && pin==b 的行」；
 * - `lilianInfo` 一行 = 一个历练地的一支队伍（键为 `lz_lilian` 行 id）；同一历练地同时只能有一队；
 * - 结算完成后删除该行（队伍回程），结果由调用方展示；`finish` 仅作「结算中」防重入位。
 */
import { parseNeed } from "./configRuntime.js";
import type { ConfigRow, GameConfig } from "./configRuntime.js";
import { addBaowu } from "./marriage.js";
import type { RandomSource } from "./random.js";
import {
  addConst, addLifeRecord, findFamilyNoBaby, getRole1, getShowRoleAttInfo, lilianSettle, randInt, randInt1,
  type SettlementDeps,
} from "./settlement.js";
import type { SaveData } from "./types.js";

/** 宽松数值（与 gongfa.ts / peak.ts 同款本地小工具，避免跨模块耦合）。 */
function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

export const LILIAN_WINDOW_ID = "lilian.panel";
export const LILIAN_OPEN_ID = 100011;
/** 可派人数上限（原作 `lz_lilian.number1..number2` 的上界为 3，窗口一次最多派 3 人）。 */
export const LILIAN_MAX_MEMBERS = 3;

export interface LilianRun {
  id: number;
  pos: number[];
  days: number;
  finish: number;
}

export interface LilianState {
  objs: Record<string, LilianRun>;
  sort: number;
}

/** 读档补默认：lilianInfo 行缺字段时补 0/空数组（不改 defaultSave.ts）。 */
export function ensureLilianState(data: SaveData): LilianState {
  const raw = data.lilianInfo as unknown as { objs?: Record<string, Partial<LilianRun>>; sort?: number };
  if (!raw.objs) raw.objs = {};
  if (typeof raw.sort !== "number") raw.sort = 3;
  for (const key of Object.keys(raw.objs)) {
    const row = raw.objs[key]!;
    if (typeof row.id !== "number") row.id = Number(key) || 0;
    if (!Array.isArray(row.pos)) row.pos = [];
    if (typeof row.days !== "number") row.days = 0;
    if (typeof row.finish !== "number") row.finish = 0;
  }
  return raw as LilianState;
}

export function lilianList(config: GameConfig): ConfigRow[] {
  return [...config.rows("lz_lilian")].sort((a, b) => num(a.id) - num(b.id));
}

export function lilianRowOf(config: GameConfig, lilianId: number): ConfigRow | undefined {
  return config.row("lz_lilian", lilianId);
}

/** 境界门槛文案（`need_name` 是原作写好的境界名）。 */
export function lilianGateText(row: ConfigRow | undefined): string {
  if (!row) return "—";
  const name = typeof row.need_name === "string" ? row.need_name : "";
  return name || ("境界 " + num(row.realm_id));
}

/** 该历练地单队人数上限（表 number2，钳 1..LILIAN_MAX_MEMBERS）。 */
function lilianCap(row: ConfigRow): number {
  return Math.max(1, Math.min(LILIAN_MAX_MEMBERS, num(row.number2) || LILIAN_MAX_MEMBERS));
}

/** 派遣候选：在世且非胚胎（`findFamilyNoBaby` 口径），且不在任何一支队伍里。 */
export function lilianCandidates(data: SaveData, lilianId: number): number[] {
  const st = ensureLilianState(data);
  const busy = new Set<number>();
  for (const [key, run] of Object.entries(st.objs)) {
    if (Number(key) === lilianId) continue;
    for (const id of run.pos) if (id > 0) busy.add(id);
  }
  const own = st.objs[String(lilianId)];
  if (own) for (const id of own.pos) if (id > 0) busy.add(id);
  const out: number[] = [];
  for (const r of findFamilyNoBaby(data)) if (!busy.has(r.id)) out.push(r.id);
  return out;
}

/** 派遣被拒原因（null＝可派）。 */
export function dispatchBlockReason(data: SaveData, config: GameConfig, lilianId: number, roleIds: number[]): string | null {
  const row = lilianRowOf(config, lilianId);
  if (!row) return "历练地不存在。";
  const st = ensureLilianState(data);
  const exist = st.objs[String(lilianId)];
  if (exist && exist.days > 0) return "该历练地已有队伍在途，归来后方可再派。";
  if (exist && exist.days <= 0 && exist.finish === 0) return "该历练地已有归来队伍待结算，先结算后再派遣。";
  if (exist) return "该历练地队伍正在结算中。";
  if (roleIds.length === 0) return "至少选派 1 人。";
  const maxNum = lilianCap(row);
  if (roleIds.length > maxNum) return "该历练地最多 " + maxNum + " 人。";
  const gate = num(row.realm_id);
  for (const id of roleIds) {
    const r = getRole1(data, id);
    if (!r) return "成员不存在。";
    if (r.death || r.embryonic) return "成员不在世或尚未出世。";
    if (num(r.jinjie) < gate) return (String(r.xing ?? "") + String(r.ming ?? "")) + " 境界不足（需 " + lilianGateText(row) + "）。";
    const other = lilianCandidates(data, lilianId).includes(id);
    if (!other) return "成员已在其它历练队伍中。";
  }
  if (new Set(roleIds).size !== roleIds.length) return "同一成员不能重复派遣。";
  return null;
}

/**
 * 派遣：建/替换该历练地的队伍行，天数取 `lz_lilian.day`（原作 120–300）。
 * 不消耗资源（原文无消耗），不写分键（lilianInfo 已在 43 键内）。
 */
export function dispatchLilian(
  data: SaveData, config: GameConfig, lilianId: number, roleIds: number[],
): { ok: boolean; text: string } {
  const reason = dispatchBlockReason(data, config, lilianId, roleIds);
  if (reason) return { ok: false, text: reason };
  const row = lilianRowOf(config, lilianId)!;
  const st = ensureLilianState(data);
  const days = Math.max(1, num(row.day));
  const pos = [0, 0, 0];
  roleIds.slice(0, 3).forEach((id, i) => { pos[i] = id; });
  st.objs[String(lilianId)] = { id: lilianId, pos, days, finish: 0 };
  return { ok: true, text: "已派出 " + roleIds.length + " 人前往「" + String(row.name ?? "历练地") + "」，预计 " + days + " 天归来。" };
}

/** 在途队伍（days>0）。 */
export function activeRuns(data: SaveData): LilianRun[] {
  const st = ensureLilianState(data);
  return Object.values(st.objs).filter((r) => r.days > 0).sort((a, b) => a.days - b.days);
}

/** 已归来待结算队伍（days<=0 且 finish==0）。 */
export function returnedRuns(data: SaveData): LilianRun[] {
  const st = ensureLilianState(data);
  return Object.values(st.objs).filter((r) => r.days <= 0 && r.finish === 0);
}

/** 掉落阶品：[step, pin]（原作取「最后一个 rate1<=roll」的行；无命中取首行）。 */
export function rollLootTier(config: GameConfig, lilianId: number, rng: RandomSource): { step: number; pin: number } | null {
  const rows = config.where("lz_lilian_award", (r) => num(r.lilian_id) === lilianId);
  if (rows.length === 0) return null;
  const roll = randInt1(rng, 1, 10000);
  let hit = rows[0];
  for (const r of rows) {
    if (num(r.rate1) <= roll) hit = r;
    else break;
  }
  return { step: num(hit.bao_step), pin: num(hit.bao_pin) };
}

/** 同阶品的宝物候选（原作 `lz_bao.objs[step][pin]`；本地表无嵌套 objs，按列筛）。 */
export function lootCandidates(config: GameConfig, step: number, pin: number): number[] {
  return config
    .where("lz_bao", (r) => num(r.step) === step && num(r.pin) === pin)
    .map((r) => num(r.id));
}

/** 每次历练归来的资源奖励（按成员逐人累计）：灵石 / 仙晶 / 推演点 / 神源。 */
export interface LilianResourceReward {
  gold: number;
  diamond: number;
  shenyuan: number;
  tuiyan: number;
}

/**
 * 历练归来资源奖励（确定性、不耗 RNG）：
 * - 灵石：max(100, 历练地境界门槛 × 100) × 人数；
 * - 仙晶：max(1, floor(境界门槛 / 5)) × 人数；
 * - 推演点：max(1, floor(境界门槛 / 10)) × 人数（新增推演点获取途径）；
 * - 神源：max(1, floor(境界门槛 / 20)) × 人数。
 * 境界门槛越高、随行人数越多，带回的资源越多；每次归来必得四种资源。
 */
export function lilianResourceReward(row: ConfigRow, memberCount: number): LilianResourceReward {
  const realm = Math.max(1, num(row.realm_id));
  const members = Math.max(1, Math.ceil(num(memberCount)));
  return {
    gold: Math.max(100, realm * 100) * members,
    diamond: Math.max(1, Math.floor(realm / 5)) * members,
    shenyuan: Math.max(1, Math.floor(realm / 20)) * members,
    tuiyan: Math.max(1, Math.floor(realm / 10)) * members,
  };
}

export interface LilianSettleResult {
  ok: boolean;
  text: string;
  members: Array<{ id: number; name: string; tianz: number; bao: number; baoIds: number[] }>;
  totalBao: number;
  tiers: Array<{ step: number; pin: number }>;
  resources: LilianResourceReward;
}

/**
 * 归来结算：`lilianSettle` 负责天资与每人宝数（含「总数 0 强制 1 件」），本函数补掉宝与生平。
 * 结算后删除该行（队伍回程）；同一行重复结算返回失败且不改档。
 */
export function settleLilian(
  data: SaveData, deps: SettlementDeps, lilianId: number,
): LilianSettleResult {
  const empty: LilianSettleResult = { ok: false, text: "", members: [], totalBao: 0, tiers: [], resources: { gold: 0, diamond: 0, shenyuan: 0, tuiyan: 0 } };
  const st = ensureLilianState(data);
  const run = st.objs[String(lilianId)];
  if (!run) return { ...empty, text: "该历练地没有可结算的队伍。" };
  if (run.days > 0) return { ...empty, text: "队伍尚未归来（还剩 " + run.days + " 天）。" };
  if (run.finish !== 0) return { ...empty, text: "该队伍已结算。" };
  const row = lilianRowOf(deps.config, lilianId);
  if (!row) return { ...empty, text: "历练地数据缺失。" };
  const memberIds = run.pos.filter((id) => id > 0);
  if (memberIds.length === 0) {
    delete st.objs[String(lilianId)];
    return { ...empty, text: "队伍名单为空，已解散。" };
  }
  run.finish = 1;
  const settled = lilianSettle(data, deps, memberIds, {
    add_flair: num(row.add_flair),
    award_bao_num1: num(row.award_bao_num1),
    award_bao_num2: num(row.award_bao_num2),
  });
  // 逐件掉落：先定阶品，再从同 step/pin 的宝物里随机取一件入仓。
  const loot: number[] = [];
  const tiers: Array<{ step: number; pin: number }> = [];
  for (let i = 0; i < settled.total; i++) {
    const tier = rollLootTier(deps.config, lilianId, deps.rng);
    if (!tier) break;
    const cands = lootCandidates(deps.config, tier.step, tier.pin);
    if (cands.length === 0) continue;
    const id = cands[randInt(deps.rng, 0, cands.length - 1)];
    addBaowu(data, id, 1);
    loot.push(id);
    tiers.push(tier);
  }
  // 按成员顺序分配掉落并写生平 sp2（原作 addNewRoleInfoSp(id,[2,age,...ids])）。
  const members: LilianSettleResult["members"] = [];
  let cursor = 0;
  for (const id of memberIds) {
    const r = getRole1(data, id);
    const count = settled.perMember[id] ?? 0;
    const mine = loot.slice(cursor, cursor + count);
    cursor += count;
    if (count > 0 && mine.length > 0 && r) addLifeRecord(data, id, [2, num(r.age), ...mine]);
    members.push({
      id,
      name: (String(r?.xing ?? "") + String(r?.ming ?? "")) || ("#" + id),
      tianz: settled.flairGains[id] ?? 0,
      bao: count,
      baoIds: mine,
    });
  }
  delete st.objs[String(lilianId)];
  // 每次归来必得灵石 / 仙晶 / 推演点 / 神源（按历练地门槛与队伍人数确定性发放，不占随机序列）。
  const resources = lilianResourceReward(row, memberIds.length);
  addConst(data, [1, resources.gold]);
  addConst(data, [2, resources.diamond]);
  addConst(data, [3, resources.tuiyan]);
  addConst(data, [4, resources.shenyuan]);
  const lines = members.map((m) => m.name + "：天资 +" + m.tianz + "，宝物 " + m.bao + " 件");
  return {
    ok: true,
    text: "「" + String(row.name ?? "历练地") + "」归来：" + lines.join("；") + "（合计 " + loot.length + " 件宝物入仓；获得 灵石 +" + resources.gold + "、仙晶 +" + resources.diamond + "、推演点 +" + resources.tuiyan + "、神源 +" + resources.shenyuan + "）。",
    members,
    totalBao: loot.length,
    tiers,
    resources,
  };
}

/* ------------------------------------------------------------------ */
/* 批量调度（第 11 轮 M4-1）：一键按推荐阵容派满 + 归来一键「结算并再派」 */
/* ------------------------------------------------------------------ */

/** 单名族人综合战力（攻/命/防/速四维合计，与历练窗候选展示同口径）；只读、不耗 RNG。 */
export function lilianPower(data: SaveData, deps: SettlementDeps, roleId: number): number {
  const att = getShowRoleAttInfo(data, deps, roleId);
  return num(att.att) + num(att.hp) + num(att.def) + num(att.speed);
}

function lilianMemberName(data: SaveData, id: number): string {
  const r = getRole1(data, id);
  return (String(r?.xing ?? "") + String(r?.ming ?? "")) || ("#" + id);
}

/**
 * 推荐阵容（纯读、不耗 RNG）：该历练地当前可派且过门槛的成员里，
 * 按战力降序（同战力 id 升序）取至多 number2 人；地点已有队伍（在途/待结算/结算中）时返回空。
 */
export function recommendedLilianLineup(data: SaveData, deps: SettlementDeps, lilianId: number): number[] {
  const row = lilianRowOf(deps.config, lilianId);
  if (!row) return [];
  const st = ensureLilianState(data);
  if (st.objs[String(lilianId)]) return [];
  const eligible = lilianCandidates(data, lilianId).filter(
    (id) => dispatchBlockReason(data, deps.config, lilianId, [id]) === null,
  );
  return eligible
    .map((id) => ({ id, power: lilianPower(data, deps, id) }))
    .sort((a, b) => (b.power - a.power) || (a.id - b.id))
    .slice(0, lilianCap(row))
    .map((x) => x.id);
}

export interface LilianBatchDispatchEntry {
  lilianId: number;
  name: string;
  memberIds: number[];
  /** 该地单队人数上限（人数不足时为实际派出人数）。 */
  cap: number;
}

export type LilianBatchSkipKind = "active" | "returned" | "gate" | "busy" | "error";

export interface LilianBatchSkip {
  lilianId: number;
  name: string;
  kind: LilianBatchSkipKind;
  reason: string;
}

export interface LilianBatchPlan {
  dispatch: LilianBatchDispatchEntry[];
  skipped: LilianBatchSkip[];
  memberTotal: number;
  skipByKind: Partial<Record<LilianBatchSkipKind, number>>;
}

export interface LilianBatchOptions {
  /**
   * 预览「结算并再派」：把归来待结算队伍视为已结算、地点空出且成员释放（纯读，不写档、不耗 RNG）。
   * 结算只加天资/宝物，不改四维战力，因此预览阵容与实际结算后再派一致。
   */
  assumeSettledReturned?: boolean;
}

function addSkip(
  skipped: LilianBatchSkip[],
  skipByKind: Partial<Record<LilianBatchSkipKind, number>>,
  lilianId: number,
  name: string,
  kind: LilianBatchSkipKind,
  reason: string,
): void {
  skipped.push({ lilianId, name, kind, reason });
  skipByKind[kind] = (skipByKind[kind] ?? 0) + 1;
}

/**
 * 批量派遣计划（纯读、不耗 RNG）：
 * - 按门槛从高到低（同门槛 id 升序）遍历 24 个历练地，高门槛先用最强的人，
 *   避免「简单地点把高手挑走、难地点没人达标」；
 * - 已占用地点（在途/待结算）跳过；全体在世非胚胎成员里无量级达标者跳过（gate）；
 *   有达标者但都已入队跳过（busy）；否则按推荐阵容取至多 cap 人，成员不重复入队；
 * - assumeSettledReturned=true 时先忽略归来待结算队伍（释放地点与成员），供「结算并再派」预览。
 */
export function planBatchLilian(
  data: SaveData, deps: SettlementDeps, opts: LilianBatchOptions = {},
): LilianBatchPlan {
  const config = deps.config;
  const st = ensureLilianState(data);
  const busy = new Set<number>();
  for (const run of Object.values(st.objs)) {
    const returned = run.days <= 0 && run.finish === 0;
    if (opts.assumeSettledReturned && returned) continue;
    for (const id of run.pos) if (id > 0) busy.add(id);
  }
  const rows = [...lilianList(config)].sort(
    (a, b) => (num(b.realm_id) - num(a.realm_id)) || (num(a.id) - num(b.id)),
  );
  const alive = findFamilyNoBaby(data).sort((a, b) => a.id - b.id);
  const powerCache = new Map<number, number>();
  const powerOf = (id: number): number => {
    const hit = powerCache.get(id);
    if (hit !== undefined) return hit;
    const p = lilianPower(data, deps, id);
    powerCache.set(id, p);
    return p;
  };
  const dispatch: LilianBatchDispatchEntry[] = [];
  const skipped: LilianBatchSkip[] = [];
  const skipByKind: Partial<Record<LilianBatchSkipKind, number>> = {};
  for (const row of rows) {
    const lilianId = num(row.id);
    const name = String(row.name ?? "");
    const exist = st.objs[String(lilianId)];
    if (exist) {
      const returned = exist.days <= 0 && exist.finish === 0;
      if (!(opts.assumeSettledReturned && returned)) {
        if (returned) addSkip(skipped, skipByKind, lilianId, name, "returned", "归来待结算，先结算再派");
        else if (exist.days > 0) addSkip(skipped, skipByKind, lilianId, name, "active", "队伍在途（剩 " + exist.days + " 天）");
        else addSkip(skipped, skipByKind, lilianId, name, "active", "队伍结算中");
        continue;
      }
    }
    const gate = num(row.realm_id);
    const eligible = alive.filter((r) => num(r.jinjie) >= gate);
    if (eligible.length === 0) {
      addSkip(skipped, skipByKind, lilianId, name, "gate", "无人达到" + lilianGateText(row) + "门槛");
      continue;
    }
    const free = eligible.filter((r) => !busy.has(num(r.id)));
    if (free.length === 0) {
      addSkip(skipped, skipByKind, lilianId, name, "busy", "达标族人已全部在队中");
      continue;
    }
    const cap = lilianCap(row);
    const chosen = free
      .map((r) => ({ id: num(r.id), power: powerOf(num(r.id)) }))
      .sort((a, b) => (b.power - a.power) || (a.id - b.id))
      .slice(0, cap)
      .map((x) => x.id);
    for (const id of chosen) busy.add(id);
    dispatch.push({ lilianId, name, memberIds: chosen, cap });
  }
  const memberTotal = dispatch.reduce((sum, e) => sum + e.memberIds.length, 0);
  return { dispatch, skipped, memberTotal, skipByKind };
}

const SKIP_KIND_LABEL: Record<LilianBatchSkipKind, string> = {
  active: "在途",
  returned: "待结算",
  gate: "无人达标",
  busy: "无空闲族人",
  error: "派遣失败",
};

/** 跳过原因汇总（只列非零类别），如「在途 2、待结算 1、无人达标 12」。 */
export function lilianBatchSkipText(skipped: readonly LilianBatchSkip[]): string {
  const order: LilianBatchSkipKind[] = ["active", "returned", "gate", "busy", "error"];
  const counts: Partial<Record<LilianBatchSkipKind, number>> = {};
  for (const s of skipped) counts[s.kind] = (counts[s.kind] ?? 0) + 1;
  return order.filter((k) => (counts[k] ?? 0) > 0).map((k) => SKIP_KIND_LABEL[k] + " " + counts[k]).join("、");
}

export interface LilianBatchDispatchResult {
  ok: boolean;
  dispatched: LilianBatchDispatchEntry[];
  skipped: LilianBatchSkip[];
  memberTotal: number;
  text: string;
}

/**
 * 一键按推荐阵容派满：与「逐地手动点推荐阵容→派遣」完全等价
 * （对 plan.dispatch 里每个地点，按同一阵容逐个调用 dispatchLilian；不耗 RNG）。
 */
export function dispatchRecommendedBatchLilian(
  data: SaveData, deps: SettlementDeps, opts: LilianBatchOptions = {},
): LilianBatchDispatchResult {
  const plan = planBatchLilian(data, deps, opts);
  const dispatched: LilianBatchDispatchEntry[] = [];
  const skipped: LilianBatchSkip[] = [...plan.skipped];
  const skipByKind: Partial<Record<LilianBatchSkipKind, number>> = { ...plan.skipByKind };
  let memberTotal = 0;
  for (const entry of plan.dispatch) {
    const res = dispatchLilian(data, deps.config, entry.lilianId, entry.memberIds);
    if (res.ok) {
      dispatched.push(entry);
      memberTotal += entry.memberIds.length;
    } else {
      addSkip(skipped, skipByKind, entry.lilianId, entry.name, "error", res.text);
    }
  }
  const ok = dispatched.length > 0;
  const skipText = lilianBatchSkipText(skipped);
  const text = ok
    ? "一键派满：已派 " + dispatched.length + " 支历练队（" + memberTotal + " 人）"
      + (skipped.length > 0 ? "；跳过 " + skipped.length + " 地（" + skipText + "）" : "") + "。"
    : "暂无可一键派满的历练地"
      + (skipped.length > 0 ? "（跳过 " + skipped.length + " 地：" + skipText + "）" : "") + "。";
  return { ok, dispatched, skipped, memberTotal, text };
}

export interface LilianSettleRedispatchResult {
  ok: boolean;
  settledCount: number;
  settled: Array<{ lilianId: number; name: string; ok: boolean; text: string }>;
  dispatched: LilianBatchDispatchEntry[];
  skipped: LilianBatchSkip[];
  memberTotal: number;
  returnedLeft: number;
  text: string;
  /** 逐项明细：各队归来结算文案 + 再派地点与成员。 */
  details: string[];
}

/**
 * 归来一键「结算并再派」：先按历练地 id 升序逐队 settleLilian（与手动逐队结算同 RNG 口径），
 * 再对空出的地点/释放的成员执行一次一键派满。结算失败的行保留，不吞奖励。
 */
export function settleAndRedispatchLilian(
  data: SaveData, deps: SettlementDeps,
): LilianSettleRedispatchResult {
  const ids = returnedRuns(data).map((r) => r.id).filter((id) => id > 0).sort((a, b) => a - b);
  if (ids.length === 0) {
    return {
      ok: false, settledCount: 0, settled: [], dispatched: [], skipped: [], memberTotal: 0,
      returnedLeft: returnedRuns(data).length, text: "当前没有归来待结算的历练队伍。", details: [],
    };
  }
  const settled: LilianSettleRedispatchResult["settled"] = [];
  const details: string[] = [];
  let settledCount = 0;
  for (const id of ids) {
    const res = settleLilian(data, deps, id);
    const row = lilianRowOf(deps.config, id);
    const name = String(row?.name ?? ("#" + id));
    settled.push({ lilianId: id, name, ok: res.ok, text: res.text });
    if (res.ok) {
      settledCount += 1;
      details.push(res.text);
    }
  }
  const batch = dispatchRecommendedBatchLilian(data, deps);
  for (const entry of batch.dispatched) {
    details.push("再派「" + entry.name + "」：" + entry.memberIds.map((id) => lilianMemberName(data, id)).join("、"));
  }
  const returnedLeft = returnedRuns(data).length;
  const ok = settledCount > 0;
  let text = "";
  if (ok) {
    text = batch.dispatched.length > 0
      ? "历练队已归来并再出发：结算 " + settledCount + " 支，再派 " + batch.dispatched.length + " 支（" + batch.memberTotal + " 人）"
        + (batch.skipped.length > 0 ? "，跳过 " + batch.skipped.length + " 地" : "") + "。"
      : "已结算 " + settledCount + " 支归来队伍；暂无可再派的历练地。";
  } else {
    text = settled.find((s) => !s.ok)?.text || "归来结算未成功。";
  }
  return {
    ok, settledCount, settled, dispatched: batch.dispatched, skipped: batch.skipped,
    memberTotal: batch.memberTotal, returnedLeft, text, details,
  };
}

void parseNeed;
