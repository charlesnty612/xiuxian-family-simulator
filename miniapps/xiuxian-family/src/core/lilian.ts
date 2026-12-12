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
  addLifeRecord, findFamilyNoBaby, getRole1, lilianSettle, randInt, randInt1,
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
  if (roleIds.length === 0) return "至少选派 1 人。";
  const maxNum = Math.max(1, Math.min(LILIAN_MAX_MEMBERS, num(row.number2) || LILIAN_MAX_MEMBERS));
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

export interface LilianSettleResult {
  ok: boolean;
  text: string;
  members: Array<{ id: number; name: string; tianz: number; bao: number; baoIds: number[] }>;
  totalBao: number;
  tiers: Array<{ step: number; pin: number }>;
}

/**
 * 归来结算：`lilianSettle` 负责天资与每人宝数（含「总数 0 强制 1 件」），本函数补掉宝与生平。
 * 结算后删除该行（队伍回程）；同一行重复结算返回失败且不改档。
 */
export function settleLilian(
  data: SaveData, deps: SettlementDeps, lilianId: number,
): LilianSettleResult {
  const empty: LilianSettleResult = { ok: false, text: "", members: [], totalBao: 0, tiers: [] };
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
  const lines = members.map((m) => m.name + "：天资 +" + m.tianz + "，宝物 " + m.bao + " 件");
  return {
    ok: true,
    text: "「" + String(row.name ?? "历练地") + "」归来：" + lines.join("；") + "（合计 " + loot.length + " 件宝物入仓）。",
    members,
    totalBao: loot.length,
    tiers,
  };
}

void parseNeed;
