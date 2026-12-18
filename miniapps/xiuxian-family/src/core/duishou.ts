/**
 * 对手家族（P2-B 对外线）核心数值面。
 *
 * 原文依据（只读反编译 modules/WDuishou*.ts、XXSJUnclelFun.ts、PNWLoginl.ts）：
 * - 建行与分表：PNWLoginl.attainSet（range→dsInfo 表映射 {1:1,2:1,3:2,4:2,5:3,6:3}，
 *   对 lz_enmity_clan 全量 createNewObj2；duisNum=已了结家族数）。
 * - 家族池分页：WDuishou.refreshPage（页=range，页 n 需 base.duisNum >= 前置家族行数累计）、
 *   WDuishou.checkFirst（定位第一个未了结家族所在页）。
 * - 列表排序：WDuishou.refreshPageInfo（state 序 [0,2,1]）、
 *   WDuishou.refreshPageInfo 的 n.active = 0==s || 0!=state（每页只露第一个未了结家族 + 已了结家族）。
 * - 成员惰性生成：XXSJUnclelFun.initDsInfods / getWinDsInfo（state==0 且 role 为空时才生成）。
 * - 家族详情：WDuishou.refreshShowInfo（clan_title 星级/称号、guard、mode 决定显示哪个按钮）。
 * - 四行动：WDuishou1.init / endEven（per 公式、神源翻倍、qb/tcz/cs/tl 置 1/2、失败扣声势）。
 * - 收服/剿灭：WDuishou5.init/initEnemy/endEven + WDuishou7/8（胜则 state=mode 且清空 role；
 *   type1 收服→占峰 xFInfo；type2 剿灭→base.duishouAdd += output 且 initGoldAdd；败则扣声势）。
 *
 * 存档面只用既有 dsInfo1/2/3 与 base.duisNum/base.duishouAdd，不新增分键；
 * 随机全部走注入 rng，查表全部走 deps.config（缺登记表按生成表 JSON 回落，见回传）。
 */
import type { GameConfig } from "./configRuntime.js";
import { visitRealmOverCap } from "./balance.js";
import {
  addLifeRecord, applyRolePage, checkConst, getRole1, initGoldAdd, randInt, randInt1, useConst, xxGtStage,
} from "./settlement.js";
import type { RandomSource } from "./random.js";
import type { SaveData } from "./types.js";
import { addProp } from "./propStore.js";
import { addBaowu } from "./marriage.js";
import { addImpetus } from "./prestige.js";
import { ensureEstateRow } from "./estate.js";
import { runBattle, type BattleEnemySpec } from "./battleFlow.js";
import lzEnmityMemberJson from "../data/generated/tables/lz_enmity_member.json";
import lzChitaJson from "../data/generated/tables/lz_chita.json";

export interface DuishouDeps { config: GameConfig; rng: RandomSource }

type Row = Record<string, unknown> & { id: number };

function numOf(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}
function strOf(v: unknown): string {
  return typeof v === "string" ? v : "";
}
/** 表里 "a|b|c" 形式的奖励串 → 数字数组（原作直接按下标取 award[1..5]）。 */
function intList(v: unknown): number[] {
  if (Array.isArray(v)) return v.map((x) => numOf(x));
  if (typeof v === "string") return v.split("|").map((s) => parseInt(s, 10)).filter((n) => Number.isFinite(n));
  if (typeof v === "number") return [v];
  return [];
}

// ---------------------------------------------------------------------------
// 表访问（lz_enmity_member / lz_chita 尚未登记进冻结的 configRuntime，按生成表 JSON 回落）
// ---------------------------------------------------------------------------

const FALLBACK: Record<string, Row[]> = {
  lz_enmity_member: (lzEnmityMemberJson as unknown as { rows: Row[] }).rows,
  lz_chita: (lzChitaJson as unknown as { rows: Row[] }).rows,
};

function tableRowsOf(deps: DuishouDeps, table: string): Row[] {
  const fromCfg = deps.config.rows(table) as Row[];
  if (fromCfg && fromCfg.length > 0) return fromCfg;
  return FALLBACK[table] ?? [];
}
function tableRowOf(deps: DuishouDeps, table: string, id: number): Row | undefined {
  const fromCfg = deps.config.row(table, id) as Row | undefined;
  if (fromCfg) return fromCfg;
  return tableRowsOf(deps, table).find((r) => numOf(r.id) === id);
}
function tableGroupOf(deps: DuishouDeps, table: string, key: string | number, field: string): Row[] {
  const fromCfg = deps.config.group(table, key, field) as Row[];
  if (fromCfg && fromCfg.length > 0) return fromCfg;
  return tableRowsOf(deps, table).filter((r) => String(r[field]) === String(key));
}

// ---------------------------------------------------------------------------
// 存档行与分表
// ---------------------------------------------------------------------------

/** 家族池 → dsInfo 表号（原作 PNWLoginl.attainSet：t={1:1,2:1,3:2,4:2,5:3,6:3}）。 */
const DS_TABLE_BY_RANGE: Record<number, 1 | 2 | 3> = { 1: 1, 2: 1, 3: 2, 4: 2, 5: 3, 6: 3 };
export const DS_TABLE_NAMES = ["dsInfo1", "dsInfo2", "dsInfo3"] as const;

/** 对手成员行（原作 initDsInfods 生成的结构）。 */
export interface DuishouMember {
  id: number;
  sex: number;
  age: number;
  /** 驻颜（原作 30% 概率 1，否则 null；本地用 0 表示无） */
  zhuyan: number;
  /** 立绘年龄档（xxGtStage） */
  stage: number;
  /** 立绘部件位相 1..10，原作 buwei[3]=buwei[6] 强制同号 */
  buwei: Record<string, number>;
  att: number;
  hp: number;
  def: number;
  speed: number;
  /** 刺杀得手后置 1（原作 i.role[n].death=1） */
  death: number;
  [key: string]: unknown;
}

/**
 * dsInfo1/2/3 的行。六维语义（全部有原文出处）：
 * - state：0 未了结 / 1 已收服 / 2 已剿灭（WDuishou5.fun：胜则 state=type；WDuishou.refreshPageInfo 排序 [0,2,1]）
 * - qb：「窃宝」行动结果 0 未行 / 1 得手 / 2 失手（WDuishou1.endEven 置 1/2；refreshShowInfo 用 lbl_1/lbl_2 展示）
 * - tcz：「天才战」行动结果，同上
 * - cs：「刺杀」行动结果，同上
 * - tl：「套路」行动结果，同上
 * - role：对手成员数组；未了结时惰性生成，收服/剿灭后清空（WDuishou5.fun：t.state=this.type, t.role=[]）
 */
export interface DuishouRow {
  id: number;
  state: number;
  qb: number;
  tcz: number;
  cs: number;
  tl: number;
  role: DuishouMember[];
  [key: string]: unknown;
}

export interface DuishouClan {
  id: number;
  range: number;
  name: string;
  lv: number;
  guard: string;
  grade: number;
  /** 1 占峰家族（收服后占其峰）/ 2 产出来源（剿灭后岁入归我） */
  mode: number;
  peak: number;
  output: number;
}

function clanOfRow(row: Row): DuishouClan {
  return {
    id: numOf(row.id),
    range: numOf(row.range),
    name: strOf(row.name),
    lv: numOf(row.lv),
    guard: strOf(row.guard),
    grade: numOf(row.grade),
    mode: numOf(row.mode),
    peak: numOf(row.peak),
    output: numOf(row.output),
  };
}

function containerOf(data: SaveData, table: (typeof DS_TABLE_NAMES)[number]) {
  const box = data[table] as unknown as { objs: Record<string, DuishouRow>; obj?: DuishouRow };
  if (!box.objs) box.objs = {};
  return box;
}

/** 家族池全量（lz_enmity_clan，96 行）。 */
export function clanRows(deps: DuishouDeps): DuishouClan[] {
  return tableRowsOf(deps, "lz_enmity_clan").map(clanOfRow);
}

export function clanRowOf(deps: DuishouDeps, clanId: number): DuishouClan | undefined {
  const row = tableRowOf(deps, "lz_enmity_clan", clanId);
  return row ? clanOfRow(row) : undefined;
}

/** 家族所属 dsInfo 表号（range 决定；range 越界按 dsInfo1 兜底）。 */
export function dsTableOf(clan: { range: number }): 1 | 2 | 3 {
  return DS_TABLE_BY_RANGE[numOf(clan.range)] ?? 1;
}

/** 按 id 取行（原作 XXSJUnclelFun.getDsInfo：dsInfo1→2→3 顺序查找，不存在返回空）。 */
export function getDsRow(data: SaveData, clanId: number): DuishouRow | undefined {
  for (const table of DS_TABLE_NAMES) {
    const box = data[table] as unknown as { objs?: Record<string, DuishouRow> } | undefined;
    const objs = box?.objs;
    if (!objs) continue;
    const direct = objs[String(clanId)];
    if (direct) return direct;
    for (const row of Object.values(objs)) if (numOf(row.id) === clanId) return row;
  }
  return undefined;
}

/**
 * 惰性补建存档行（幂等，不覆盖已有；不新增分键）。
 * 原作 PNWLoginl.attainSet 只在 dsInfo1 为空时一次性建全部 96 行；本实现逐家族补建缺失行，
 * 对「半初始化存档」同样安全，且重复调用无副作用（见回传差异登记）。
 */
export function ensureDuishouData(data: SaveData, deps: DuishouDeps): number {
  let created = 0;
  const clans = clanRows(deps);
  for (const clan of clans) {
    if (getDsRow(data, clan.id)) continue;
    const box = containerOf(data, ("dsInfo" + dsTableOf(clan)) as (typeof DS_TABLE_NAMES)[number]);
    const template = box.obj ?? { id: 0, state: 0, qb: 0, tcz: 0, cs: 0, tl: 0, role: [] };
    box.objs[String(clan.id)] = {
      ...template,
      id: clan.id,
      state: 0,
      qb: 0,
      tcz: 0,
      cs: 0,
      tl: 0,
      role: [],
    } as DuishouRow;
    created += 1;
  }
  const base = data.base as unknown as Record<string, unknown>;
  if (typeof base.duisNum !== "number" || !Number.isFinite(base.duisNum)) {
    let settled = 0;
    for (const table of DS_TABLE_NAMES) {
      for (const row of Object.values(containerOf(data, table).objs)) if (numOf(row.state) !== 0) settled += 1;
    }
    base.duisNum = settled;
  }
  if (typeof base.duishouAdd !== "number" || !Number.isFinite(base.duishouAdd)) base.duishouAdd = 0;
  return created;
}

/** 取行（缺失则按表补建，createNewObj2 语义）。 */
export function dsRowOf(data: SaveData, deps: DuishouDeps, clanId: number): DuishouRow | undefined {
  const existing = getDsRow(data, clanId);
  if (existing) return existing;
  const clan = clanRowOf(deps, clanId);
  if (!clan) return undefined;
  ensureDuishouData(data, deps);
  return getDsRow(data, clanId);
}

function memberRowsOf(deps: DuishouDeps, clanId: number): Row[] {
  return tableGroupOf(deps, "lz_enmity_member", clanId, "clan_id");
}

export function memberRowOf(deps: DuishouDeps, memberId: number): Row | undefined {
  return tableRowOf(deps, "lz_enmity_member", memberId);
}

/**
 * 惰性生成对手成员（原作 XXSJUnclelFun.initDsInfods，由 getWinDsInfo 在 state==0 且 role 为空时触发）：
 * 每人 id/sex/age、驻颜 30%、stage=xxGtStage、buwei 10 位随机 1..5（buwei[3]=buwei[6]）、
 * 四维在 [x1,x2] 闭区间取整随机（原作 xxSjNumgt=round(random*(hi-lo)+lo)）。
 * 幂等：role 非空直接返回，不重掷。
 */
export function initClanMembers(data: SaveData, deps: DuishouDeps, clanId: number): DuishouRow | undefined {
  const row = dsRowOf(data, deps, clanId);
  if (!row) return undefined;
  if (!Array.isArray(row.role)) row.role = [];
  if (row.role.length > 0) return row;
  const members = memberRowsOf(deps, clanId);
  const list: DuishouMember[] = [];
  for (const m of members) {
    const age = numOf(m.age);
    const zhuyan = deps.rng.next() <= 0.3 ? 1 : 0;
    const buwei: Record<string, number> = {};
    for (let slot = 1; slot <= 10; slot++) buwei[String(slot)] = randInt(deps.rng, 1, 5);
    buwei["3"] = buwei["6"];
    list.push({
      id: numOf(m.id),
      sex: numOf(m.sex),
      age,
      zhuyan,
      stage: xxGtStage(age, zhuyan === 1),
      buwei,
      att: randInt(deps.rng, numOf(m.att1), numOf(m.att2)),
      hp: randInt(deps.rng, numOf(m.hp1), numOf(m.hp2)),
      def: randInt(deps.rng, numOf(m.def1), numOf(m.def2)),
      speed: randInt(deps.rng, numOf(m.speed1), numOf(m.speed2)),
      death: 0,
    });
  }
  row.role = list;
  return row;
}

/** 取行并保证成员已生成（家族详情/战斗入口用）。 */
export function clanWithMembers(data: SaveData, deps: DuishouDeps, clanId: number): DuishouRow | undefined {
  const row = dsRowOf(data, deps, clanId);
  if (!row) return undefined;
  if (numOf(row.state) === 0 && (!Array.isArray(row.role) || row.role.length === 0)) {
    return initClanMembers(data, deps, clanId) ?? row;
  }
  return row;
}

// ---------------------------------------------------------------------------
// 分页 / 解锁 / 排序
// ---------------------------------------------------------------------------

/** 页码范围（升序；原文按 lz_enmity_clan.objs 键序 = range 1..6）。 */
export function rangeKeys(deps: DuishouDeps): number[] {
  const keys = [...new Set(clanRows(deps).map((c) => c.range))].filter((n) => n > 0);
  return keys.sort((a, b) => a - b);
}

export function clansOfRange(deps: DuishouDeps, range: number): DuishouClan[] {
  return clanRows(deps).filter((c) => c.range === range);
}

/** 页 range 的解锁门槛：前置各页家族行数累计（WDuishou.refreshPage 的 s）。 */
export function rangeBaseCount(deps: DuishouDeps, range: number): number {
  return rangeKeys(deps)
    .filter((r) => r < range)
    .reduce((sum, r) => sum + clansOfRange(deps, r).length, 0);
}

export interface RangeUnlock {
  range: number;
  unlocked: boolean;
  /** 门槛（前置家族累计数） */
  need: number;
  /** 已了结家族数（base.duisNum） */
  have: number;
  /** 未解锁原因文案（已解锁为 null） */
  reason: string | null;
}

export function rangeUnlock(data: SaveData, deps: DuishouDeps, range: number): RangeUnlock {
  const need = rangeBaseCount(deps, range);
  const have = numOf(data.base.duisNum);
  const unlocked = have >= need;
  return {
    range,
    unlocked,
    need,
    have,
    reason: unlocked ? null : ("还需了结 " + (need - have) + " 家对手才能踏入此地"),
  };
}

/** state 排序序（WDuishou.refreshPageInfo：sort 用 [0,2,1]）。 */
const STATE_ORDER = [0, 2, 1];

/** 按 state 序 [0,2,1] 排家族（同序保持表序，等价 JS 稳定排序）。 */
export function sortedClansOfRange(data: SaveData, deps: DuishouDeps, range: number): DuishouClan[] {
  const weight = (clan: DuishouClan): number => {
    const state = numOf(getDsRow(data, clan.id)?.state);
    const ix = STATE_ORDER.indexOf(state);
    return ix < 0 ? STATE_ORDER.length : ix;
  };
  return clansOfRange(deps, range)
    .map((clan, index) => ({ clan, index, w: weight(clan) }))
    .sort((a, b) => (a.w - b.w) || (a.index - b.index))
    .map((e) => e.clan);
}

/** 当前可交涉家族：该页排序后第一个未了结家族（WDuishou.checkFirst / n.active 的首行语义）。 */
export function frontierClanId(data: SaveData, deps: DuishouDeps, range: number): number | null {
  for (const clan of sortedClansOfRange(data, deps, range)) {
    if (numOf(getDsRow(data, clan.id)?.state) === 0) return clan.id;
  }
  return null;
}

// ---------------------------------------------------------------------------
// 四行动（WDuishou1）
// ---------------------------------------------------------------------------

export type DuishouActionKey = "qb" | "tcz" | "cs" | "tl";

export const ACTION_KEYS: readonly DuishouActionKey[] = ["qb", "tcz", "cs", "tl"];

/** 行动名（原文文案取 xxStrHelpgt(107)[type][0]；本地自撰平替）。 */
export const ACTION_LABEL: Record<DuishouActionKey, string> = {
  qb: "窃宝",
  tcz: "天才战",
  cs: "刺杀",
  tl: "套路",
};

/** 神源翻倍消耗（WDuishou1.shenyuanAward=[4,10]：资源类型 4 神源 10）。 */
export const SHENYUAN_COST: [number, number] = [4, 10];

/**
 * 行动成功率百分比（WDuishou1.init）：
 * per = floor((titId - clan.lv) / (titId + clan.lv) * 10000) / 100，低于 40 钳到 40；
 * 花 10 神源翻倍（endEven: t && (s *= 2)）。
 */
export function successPercent(data: SaveData, clan: DuishouClan): number {
  const titId = numOf(data.shijiaInfo.titId);
  const lv = numOf(clan.lv);
  const sum = titId + lv;
  const raw = sum === 0 ? 0 : Math.floor(((titId - lv) / sum) * 10000) / 100;
  return raw <= 40 ? 40 : raw;
}

export interface DuishouAward {
  kind: "prop" | "baowu" | "estate" | "kill";
  id: number;
  name: string;
  num: number;
}

export interface DuishouActionResult {
  key: DuishouActionKey;
  /** 是否已执行（写了存档）；资源不足/条件不满足为 false，可安全重试 */
  performed: boolean;
  /** 掷骰是否成功（performed=false 时恒 false） */
  ok: boolean;
  rate: number;
  text: string;
  awards: DuishouAward[];
  /** 行动后的 qb/tcz/cs/tl 值（0/1/2） */
  state: number;
}

/**
 * 四行动硬条件（结算与界面共用）：家族未了结（state==0）、该行动未试过（值 0）。
 * 「须先了结本页前序家族」属原文的界面可见性（WDuishou.refreshPageInfo 的 n.active），
 * 只隐藏按钮、不拦结算，故单独放在 frontierBlockReason，由窗口叠加为禁用理由。
 * 未建行时按 state=0 处理（存档行惰性补建，与 getDsRow 的缺行语义一致）。
 */
export function actionBlockReason(data: SaveData, deps: DuishouDeps, clanId: number, key: DuishouActionKey): string | null {
  const clan = clanRowOf(deps, clanId);
  if (!clan) return "对手家族不在名册";
  const row = getDsRow(data, clanId);
  if (numOf(row?.state) !== 0) return "该家族已了结";
  const used = numOf(row?.[key]);
  if (used !== 0) return used === 1 ? "此计已成，不必再行" : "此计已败露，无法再行";
  return null;
}

/** 界面可见性门槛（原文每页只露首行未了结家族）：非当前可交涉家族给禁用理由。 */
export function frontierBlockReason(data: SaveData, deps: DuishouDeps, clanId: number): string | null {
  const clan = clanRowOf(deps, clanId);
  if (!clan) return "对手家族不在名册";
  const frontier = frontierClanId(data, deps, clan.range);
  if (frontier !== null && frontier !== clanId) return "须先了结本页前序家族";
  return null;
}

/** 行动预期收益文案（数值全部来自原表口径）。 */
export function actionPreview(clan: DuishouClan, key: DuishouActionKey): string {
  if (key === "qb") return "窃得奇物 3~6 件（品阶 " + clan.grade + " 的奇物）";
  if (key === "tcz") return "夺来宝物 1~3 件（按本族评价阶的宝物概率段抽取）";
  if (key === "cs") return "刺杀其 1 名巅峰战力（该成员永久阵亡）";
  return "夺来产业 1~3 处（品阶 " + clan.grade + "）";
}

/**
 * 四行动结算（WDuishou1.endEven）。
 * 掷骰：per >= 100*random 为成功；成功按 type 发奖，失败只扣声势（def={1:-1,...}，impetus += -1*titId，钳 0）。
 * qb 走 kfInfo（奇物 lz_prop.type==1 且 grade==家族品阶）、tcz 走 baowuInfo（lz_award_bao 按评价阶分段 →
 * lz_bao[step][pin]）、cs 置对手成员 death=1、tl 走 chanyInfo.count++。
 */
export function doAction(
  data: SaveData, deps: DuishouDeps, clanId: number, key: DuishouActionKey,
  opts: { shenyuan?: boolean } = {},
): DuishouActionResult {
  const rate0 = 40;
  const clan = clanRowOf(deps, clanId);
  const baseFail = (text: string): DuishouActionResult => ({
    key, performed: false, ok: false, rate: rate0, text, awards: [], state: 0,
  });
  if (!clan) return baseFail("对手家族不在名册。");
  const row = clanWithMembers(data, deps, clanId);
  if (!row) return baseFail("对手家族不在名册。");
  const blocked = actionBlockReason(data, deps, clanId, key);
  if (blocked) return baseFail(blocked);
  if (opts.shenyuan && !checkConst(data, SHENYUAN_COST)) return baseFail("神源不足，无法加倍用计。");
  if (opts.shenyuan) useConst(data, SHENYUAN_COST);

  const baseRate = successPercent(data, clan);
  const rate = opts.shenyuan ? baseRate * 2 : baseRate;
  const roll = deps.rng.next() * 100;
  const win = rate >= roll;
  row[key] = win ? 1 : 2;
  const titId = numOf(data.shijiaInfo.titId);
  const awards: DuishouAward[] = [];
  const parts: string[] = [];

  if (win) {
    if (key === "qb") {
      const pool = tableRowsOf(deps, "lz_prop").filter((r) => numOf(r.type) === 1 && numOf(r.grade) === clan.grade);
      if (pool.length > 0) {
        const count = randInt(deps.rng, 3, 6);
        for (let i = 0; i < count; i++) {
          const hit = pool[randInt(deps.rng, 0, pool.length - 1)];
          const id = numOf(hit.id);
          addProp(data, id, 1);
          const name = strOf(hit.name) || ("奇物#" + id);
          const exist = awards.find((a) => a.kind === "prop" && a.id === id);
          if (exist) exist.num += 1;
          else awards.push({ kind: "prop", id, name, num: 1 });
        }
        parts.push("奇物 " + awards.reduce((n, a) => n + a.num, 0) + " 件已入库存");
      } else {
        parts.push("其库中并无可窃之物");
      }
    } else if (key === "tcz") {
      const bands = tableGroupOf(deps, "lz_award_bao", titId, "lv");
      const count = randInt(deps.rng, 1, 3);
      let got = 0;
      for (let i = 0; i < count; i++) {
        if (bands.length === 0) break;
        const bandRoll = randInt(deps.rng, 1, 10000);
        const band = bands.find((b) => numOf(b.rate1) <= bandRoll && bandRoll <= numOf(b.rate2));
        if (!band) continue;
        const stepRows = tableGroupOf(deps, "lz_bao", numOf(band.bao_step), "step")
          .filter((r) => numOf(r.pin) === numOf(band.bao_pin));
        if (stepRows.length === 0) continue;
        const hit = stepRows[randInt(deps.rng, 0, stepRows.length - 1)];
        const id = numOf(hit.id);
        addBaowu(data, id, 1);
        const name = strOf(hit.name) || ("宝物#" + id);
        const exist = awards.find((a) => a.kind === "baowu" && a.id === id);
        if (exist) exist.num += 1;
        else awards.push({ kind: "baowu", id, name, num: 1 });
        got += 1;
      }
      parts.push(got > 0 ? "夺来宝物 " + got + " 件已入库" : "其藏珍阁门禁森严，空手而回");
    } else if (key === "cs") {
      const alive = row.role.filter((m) => !numOf(m.death));
      if (alive.length > 0) {
        const victim = row.role[randInt(deps.rng, 0, row.role.length - 1)];
        victim.death = 1;
        const vrow = memberRowOf(deps, victim.id);
        awards.push({ kind: "kill", id: victim.id, name: strOf(vrow?.name) || ("对手#" + victim.id), num: 1 });
        parts.push("其「" + (strOf(vrow?.name) || ("对手#" + victim.id)) + "」遇刺身亡");
      } else {
        parts.push("其族中已无可刺之人");
      }
    } else {
      const pool = tableRowsOf(deps, "lz_estate").filter((r) => numOf(r.grade) === clan.grade);
      if (pool.length > 0) {
        const count = randInt(deps.rng, 1, 3);
        for (let i = 0; i < count; i++) {
          const hit = pool[randInt(deps.rng, 0, pool.length - 1)];
          const id = numOf(hit.id);
          const erow = ensureEstateRow(data, deps, id);
          erow.count = numOf(erow.count) + 1;
          const name = strOf(hit.name) || ("产业#" + id);
          const exist = awards.find((a) => a.kind === "estate" && a.id === id);
          if (exist) exist.num += 1;
          else awards.push({ kind: "estate", id, name, num: 1 });
        }
        parts.push("夺来产业 " + awards.reduce((n, a) => n + a.num, 0) + " 处");
      } else {
        parts.push("其名下并无产业可夺");
      }
    }
  } else {
    // 失败：声势 -= titId（WDuishou3：impetus += award*titId，award=-1，下限 0）
    addImpetus(data, -titId);
    parts.push("计谋败露，声势 -" + titId);
  }

  const label = ACTION_LABEL[key];
  const head = label + "（胜算约 " + rate + "%）" + (win ? "得手" : "失手");
  return {
    key,
    performed: true,
    ok: win,
    rate,
    text: head + "：" + parts.join("；") + "。",
    awards,
    state: numOf(row[key]),
  };
}

// ---------------------------------------------------------------------------
// 收服 / 剿灭（WDuishou5）
// ---------------------------------------------------------------------------

export interface DuishouBattleOption {
  clanId: number;
  /** 1 收服（占峰）/ 2 剿灭（岁入归我）——与 clan.mode 对应，原文 btn_4/btn_5 只在 state==0 且 mode 匹配时出现 */
  mode: 1 | 2;
  label: string;
  note: string;
  enabled: boolean;
  reason: string | null;
}

/** 该家族可用的收服/剿灭入口（mode 1 → 收服占峰；mode 2 → 剿灭岁入）。 */
export function battleOptionOf(data: SaveData, deps: DuishouDeps, clanId: number): DuishouBattleOption | null {
  const clan = clanRowOf(deps, clanId);
  if (!clan) return null;
  const row = dsRowOf(data, deps, clanId);
  const mode = clan.mode === 1 ? 1 : 2;
  const label = mode === 1 ? "收服" : "剿灭";
  const peakRow = clan.peak > 0 ? tableRowOf(deps, "lz_peak", clan.peak) : undefined;
  const note = mode === 1
    ? ("收服后其山门「" + (strOf(peakRow?.name) || ("峰#" + clan.peak)) + "」归我族")
    : ("剿灭后其岁入 " + clan.output + " 灵石并入我族月俸");
  if (!row || numOf(row.state) !== 0) {
    return { clanId, mode, label, note, enabled: false, reason: "该家族已了结" };
  }
  const frontier = frontierBlockReason(data, deps, clanId);
  if (frontier) {
    return { clanId, mode, label, note, enabled: false, reason: frontier };
  }
  if (battleEnemiesOf(data, deps, clanId).length === 0) {
    return { clanId, mode, label, note, enabled: false, reason: "其族中已无可战之人" };
  }
  if (autoDefenders(data, deps).length === 0) {
    return { clanId, mode, label, note, enabled: false, reason: "族中无可出战之人" };
  }
  return { clanId, mode, label, note, enabled: true, reason: null };
}

/** 敌方队伍：其全部存活成员（WDuishou5.initEnemy：角色行四维 + 成员表特性）。 */
export function battleEnemiesOf(data: SaveData, deps: DuishouDeps, clanId: number): BattleEnemySpec[] {
  const row = getDsRow(data, clanId);
  if (!row || !Array.isArray(row.role)) return [];
  return row.role
    .filter((m) => !numOf(m.death))
    .map((m) => {
      const t = memberRowOf(deps, m.id);
      return {
        name: strOf(t?.name) || ("对手#" + m.id),
        stats: {
          att: numOf(m.att),
          hp: numOf(m.hp),
          def: numOf(m.def),
          speed: numOf(m.speed),
          bj_rate: numOf(t?.bj_rate), bj_value: numOf(t?.bj_value),
          xx_rate: numOf(t?.xx_rate), xx_value: numOf(t?.xx_value),
          ft_rate: numOf(t?.ft_rate), ft_value: numOf(t?.ft_value),
          mm_rate: numOf(t?.mm_rate), mm_value: numOf(t?.mm_value),
          pf_rate: numOf(t?.pf_rate),
        },
      };
    });
}

/** 可出战成员（存活且非胚胎），按角色排序码（sortType.jmSort）排序 id。 */
export function defenderIds(data: SaveData): number[] {
  const ids: number[] = [];
  for (const r of Object.values(data.roleInfo1.objs)) {
    if (!r || numOf(r.death) || numOf(r.embryonic)) continue;
    ids.push(numOf(r.id));
  }
  return ids;
}

/** 自动编排 6 人（原文 WDuishou5「一键」：getJMSFRoleInfo + atkPaixu(jmSort) 取前 6）。 */
export function autoDefenders(data: SaveData, deps: DuishouDeps, limit = 6): number[] {
  // deps 保留在签名里与全仓核心模块口径一致（排序只读 roleInfo1，不查表）
  void deps;
  const ids = defenderIds(data);
  if (ids.length === 0) return [];
  const code = numOf(data.sortType.jmSort) || 1;
  const sorted = sortByCode(data, ids, code);
  return sorted.slice(0, limit);
}

/**
 * 按旧排序码排序（原作 XXSJPaixuhun.atkPaixu 的字段口径：tianz/jinjie/age/tabId/body）。
 * 直接复用 roleSort 的 compareByDim 口径，避免第二套排序实现。
 */
function sortByCode(data: SaveData, ids: readonly number[], code: number): number[] {
  const dims: Record<number, "tianz" | "jinjie" | "age" | "tabId" | "body"> = {
    1: "tianz", 2: "tianz", 3: "jinjie", 4: "jinjie", 5: "age", 6: "age", 7: "tabId", 8: "tabId", 9: "body", 10: "body",
  };
  const dim = dims[code] ?? "jinjie";
  const asc = code === 2 || code === 4 || code === 6 || code === 7 || code === 10;
  const arr = [...ids];
  arr.sort((a, b) => {
    const ra = getRole1(data, a) as unknown as Record<string, number> | undefined;
    const rb = getRole1(data, b) as unknown as Record<string, number> | undefined;
    const va = numOf(ra?.[dim]);
    const vb = numOf(rb?.[dim]);
    return asc ? va - vb : vb - va;
  });
  return arr;
}

/**
 * 访敌迎战出战名单：族中「好手」按 境界降序 → 四维和（roleInfo2）降序 → id 升序 取前 limit 人。
 * 与 autoDefenders 的区别：后者沿用名册排序偏好（默认 jmSort=1 天资降序），会把高天资幼童排进出战名单；
 * 兽潮压境这类生死战要派真正的战力（境界/面板），否则「自动出战 6 人」几乎必败（见 PLAYTEST_LOG 第 5 轮）。
 */
export function visitDefenders(data: SaveData, deps: DuishouDeps, limit = 6): number[] {
  void deps;
  const ids = defenderIds(data);
  if (ids.length === 0) return [];
  const statSum = (id: number): number => {
    const r2 = data.roleInfo2?.objs?.[String(id)] as unknown as Record<string, unknown> | undefined;
    return numOf(r2?.att) + numOf(r2?.hp) + numOf(r2?.def) + numOf(r2?.speed);
  };
  const arr = [...ids];
  arr.sort((a, b) => {
    const ja = numOf(getRole1(data, a)?.jinjie);
    const jb = numOf(getRole1(data, b)?.jinjie);
    if (jb !== ja) return jb - ja;
    const sa = statSum(a);
    const sb = statSum(b);
    if (sb !== sa) return sb - sa;
    return a - b;
  });
  return arr.slice(0, limit);
}

export interface DuishouBattleSettle {
  ok: boolean;
  text: string;
  lines: string[];
  state: number;
  duisNum: number;
  duishouAdd: number;
  peakId: number;
}

/** 四维键映射（WDuishou5.sxType：s_att→att …）。 */
const STAT_OF: Record<string, "att" | "hp" | "def" | "speed"> = {
  s_att: "att", s_hp: "hp", s_def: "def", s_speed: "speed",
  f_att: "att", f_hp: "hp", f_def: "def", f_speed: "speed",
};

/** 洗牌（原作 XXSJUncleFather.checkSJhpList，Fisher–Yates，注入 rng）。 */
function shuffle<T>(rng: RandomSource, arr: T[]): T[] {
  for (let i = 0; i < arr.length; i++) {
    const j = Math.floor(rng.next() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/** 收服（mode1）占峰：建 xFInfo 行（幂等）。 */
function ensurePeakRow(data: SaveData, peakId: number): boolean {
  if (peakId <= 0) return false;
  const key = String(peakId);
  const box = data.xFInfo as unknown as { objs: Record<string, { id: number; lv: number; num: number[] }> };
  if (!box.objs) box.objs = {};
  if (box.objs[key]) return false;
  box.objs[key] = { id: peakId, lv: 1, num: [] };
  return true;
}

/**
 * 收服/剿灭战后落盘（WDuishou5.endEven + WDuishou.refreshShowInfo 的按钮回调）：
 * 胜：state=mode、role=[]、base.duisNum+1、参与者生平 [7/8, age, clanId]（mode1 收服 sp7 / mode2 剿灭 sp8）、
 *     mode1 占峰（xFInfo）/ mode2 base.duishouAdd += output 且 initGoldAdd；
 * 负：不写奖励，只扣声势 titId（可重试）；
 * 胜负都按原文给 1..3 名参战者属性（胜 2 项 s_*、负 1 项 f_*，值取 lz_realm 行）。
 */
export function settleDuishouBattle(
  data: SaveData, deps: DuishouDeps, clanId: number, mode: 1 | 2, win: boolean, roleIds: readonly number[],
): DuishouBattleSettle {
  const clan = clanRowOf(deps, clanId);
  const row = dsRowOf(data, deps, clanId);
  const empty: DuishouBattleSettle = {
    ok: false, text: "对手家族不在名册。", lines: [], state: 0,
    duisNum: numOf(data.base.duisNum), duishouAdd: numOf(data.base.duishouAdd), peakId: 0,
  };
  if (!clan || !row) return empty;

  const ids = [...new Set(roleIds)].filter((id) => getRole1(data, id) !== undefined);
  const lines: string[] = [];
  const titId = numOf(data.shijiaInfo.titId);

  // 参战者属性奖励（无论胜负都给；原文 1..3 人，洗牌后依次给）
  if (ids.length > 0) {
    const pickCount = randInt1(deps.rng, 1, Math.min(3, ids.length));
    const order = shuffle(deps.rng, ids);
    for (let i = 0; i < pickCount; i++) {
      const rid = order[i];
      const r1 = getRole1(data, rid);
      if (!r1) continue;
      const realm = deps.config.row("lz_realm", numOf(r1.jinjie));
      const keys = win ? ["s_att", "s_hp", "s_def", "s_speed"] : ["f_att", "f_hp", "f_def", "f_speed"];
      shuffle(deps.rng, keys);
      const gains: string[] = [];
      for (let t = 0; t < (win ? 2 : 1); t++) {
        const key = keys[t];
        const v = numOf(realm ? (realm as unknown as Record<string, unknown>)[key] : 0);
        if (v <= 0) continue;
        applyRolePage(data, { [STAT_OF[key]]: v }, rid);
        gains.push(STAT_OF[key] + " +" + v);
      }
      if (gains.length > 0) lines.push((r1.xing || "") + (r1.ming || "") + "：" + gains.join("、"));
    }
  }

  let peakId = 0;
  if (win) {
    row.state = mode;
    row.role = [];
    data.base.duisNum = numOf(data.base.duisNum) + 1;
    for (const rid of ids) {
      const r1 = getRole1(data, rid);
      if (r1) addLifeRecord(data, rid, [mode === 1 ? 7 : 8, numOf(r1.age), clanId]);
    }
    if (mode === 1) {
      ensurePeakRow(data, clan.peak);
      peakId = clan.peak;
    } else {
      const out = numOf(clan.output);
      if (out > 0) {
        data.base.duishouAdd = numOf(data.base.duishouAdd) + out;
        initGoldAdd(data, deps);
      }
    }
  } else {
    addImpetus(data, -titId);
  }

  const peakRow = clan.peak > 0 ? tableRowOf(deps, "lz_peak", clan.peak) : undefined;
  const head = win
    ? (mode === 1
      ? (clan.name + " 举族归附，「" + (strOf(peakRow?.name) || ("峰#" + clan.peak)) + "」纳入我族")
      : (clan.name + " 山门覆灭，岁入 " + clan.output + " 灵石并入我族月俸"))
    : (clan.name + " 之战失利，声势 -" + titId + "（可整备再战）");
  return {
    ok: win,
    text: head + (lines.length > 0 ? "；" + lines.join("；") : "") + "。",
    lines,
    state: numOf(row.state),
    duisNum: numOf(data.base.duisNum),
    duishouAdd: numOf(data.base.duishouAdd),
    peakId,
  };
}

export interface DuishouAutoWin {
  clanId: number;
  name: string;
  range: number;
  mode: 1 | 2;
  text: string;
}

export interface DuishouAutoBlock {
  clanId: number;
  name: string;
  range: number;
  reason: string;
}

export interface DuishouAutoResult {
  ok: boolean;
  wins: number;
  conquered: DuishouAutoWin[];
  blocked: DuishouAutoBlock[];
  text: string;
}

/**
 * 一键交涉（平推）：从各已解锁地域的「当前可交涉」家族起，按与手动征讨相同的
 * 出战名单（autoDefenders）与战斗数值面（battleFlow.runBattle）逐个试打。
 * 打得过就按该家族 mode 收服/剿灭并继续推进（胜利可能解锁新地域，随后一并纳入）；
 * 打不过 / 无法开战则不结算败局，记下停手原因并结束该家族。
 * 同一次点击内每家只判定一次；全部可打的打完即止。
 */
export function autoNegotiateDuishou(data: SaveData, deps: DuishouDeps): DuishouAutoResult {
  ensureDuishouData(data, deps);
  const conquered: DuishouAutoWin[] = [];
  const blocked: DuishouAutoBlock[] = [];
  const failed = new Set<number>();
  for (let guard = 0; guard < 256; guard++) {
    let progressed = false;
    const ranges = rangeKeys(deps).filter((rk) => rangeUnlock(data, deps, rk).unlocked);
    for (const range of ranges) {
      const clanId = frontierClanId(data, deps, range);
      if (clanId === null || failed.has(clanId)) continue;
      const clan = clanRowOf(deps, clanId);
      if (!clan) continue;
      // 成员惰性生成：与窗口详情同路径（否则首次开战会误判「其族中已无可战之人」）。
      clanWithMembers(data, deps, clanId);
      const option = battleOptionOf(data, deps, clanId);
      if (!option) continue;
      if (!option.enabled) {
        failed.add(clanId);
        blocked.push({ clanId, name: clan.name, range, reason: option.reason ?? "无法交涉" });
        continue;
      }
      const defenders = autoDefenders(data, deps, 6);
      const enemies = battleEnemiesOf(data, deps, clanId);
      if (defenders.length === 0 || enemies.length === 0) {
        failed.add(clanId);
        blocked.push({
          clanId, name: clan.name, range,
          reason: defenders.length === 0 ? "族中无可出战之人" : "其族中已无可战之人",
        });
        continue;
      }
      let outcome: ReturnType<typeof runBattle>;
      try {
        outcome = runBattle(data, deps, { kind: "duishou", roleIds: defenders, enemies }, deps.rng);
      } catch {
        failed.add(clanId);
        blocked.push({ clanId, name: clan.name, range, reason: "战斗数据不可用" });
        continue;
      }
      if (outcome.winner !== "role") {
        failed.add(clanId);
        blocked.push({ clanId, name: clan.name, range, reason: "打不过" });
        continue;
      }
      const settled = settleDuishouBattle(data, deps, clanId, option.mode, true, defenders);
      if (!settled.ok) {
        failed.add(clanId);
        blocked.push({ clanId, name: clan.name, range, reason: "结算未成" });
        continue;
      }
      conquered.push({ clanId, name: clan.name, range, mode: option.mode, text: settled.text });
      progressed = true;
      break; // 重算解锁地域与新的当前可交涉家族
    }
    if (!progressed) break;
  }
  const wins = conquered.length;
  const fmtBlocked = (list: DuishouAutoBlock[]): string =>
    list.slice(0, 3).map((b) => "「" + b.name + "」" + b.reason).join("、")
      + (list.length > 3 ? " 等 " + list.length + " 家" : "");
  let text: string;
  if (wins > 0) {
    const names = conquered.slice(0, 3)
      .map((c) => (c.mode === 1 ? "收服" : "剿灭") + "「" + c.name + "」")
      .join("、");
    text = "一键交涉成功 " + wins + " 家：" + names + (wins > 3 ? " 等" : "") + "。";
    if (blocked.length > 0) text += "未继续：" + fmtBlocked(blocked) + "。";
  } else if (blocked.length > 0) {
    text = "一键交涉未出手：" + fmtBlocked(blocked) + "。";
  } else {
    text = "当前没有可交涉的家族。";
  }
  return { ok: wins > 0, wins, conquered, blocked, text };
}

// ---------------------------------------------------------------------------
// 展示面（窗口直接用；纯函数，便于 renderToString 与单测）
// ---------------------------------------------------------------------------

const STATE_TEXT: Record<number, string> = { 0: "未了结", 1: "已收服", 2: "已剿灭" };
const ACT_TEXT: Record<number, string> = { 0: "未行", 1: "得手", 2: "失手" };

export interface DuishouClanView {
  id: number;
  name: string;
  grade: number;
  lv: number;
  guard: string;
  mode: number;
  modeText: string;
  peakName: string;
  output: number;
  state: number;
  stateText: string;
  /** 原文 n.active 口径：本页首行或已了结家族 */
  listed: boolean;
  frontier: boolean;
  successRate: number;
}

export interface DuishouRangeView {
  range: number;
  label: string;
  unlocked: boolean;
  reason: string | null;
  need: number;
  have: number;
  clans: DuishouClanView[];
}

/** 地域名（原文 xxStrHelpgt(106)[range]；本地按 range 序号命名，不做原文字串复制）。 */
export function rangeLabel(range: number): string {
  const names = ["", "近畿", "东岭", "南疆", "西漠", "北渊", "海外"];
  return names[range] ?? ("地域" + range);
}

export interface DuishouOverview {
  duisNum: number;
  total: number;
  settled: number;
  ranges: DuishouRangeView[];
}

/** 窗口总览：分页 + 解锁 + 家族状态（纯函数，内部仅补建缺失存档行）。 */
export function duishouOverview(data: SaveData, deps: DuishouDeps): DuishouOverview {
  ensureDuishouData(data, deps);
  const all = clanRows(deps);
  const ranges: DuishouRangeView[] = [];
  for (const range of rangeKeys(deps)) {
    const unlock = rangeUnlock(data, deps, range);
    const frontier = frontierClanId(data, deps, range);
    const sorted = sortedClansOfRange(data, deps, range);
    const clans = sorted.map((clan, index) => {
      const row = getDsRow(data, clan.id);
      const state = numOf(row?.state);
      const peakRow = clan.peak > 0 ? tableRowOf(deps, "lz_peak", clan.peak) : undefined;
      return {
        id: clan.id,
        name: clan.name,
        grade: clan.grade,
        lv: clan.lv,
        guard: clan.guard,
        mode: clan.mode,
        modeText: clan.mode === 1 ? "占峰" : "岁入",
        peakName: strOf(peakRow?.name),
        output: clan.output,
        state,
        stateText: STATE_TEXT[state] ?? ("态" + state),
        listed: index === 0 || state !== 0,
        frontier: frontier === clan.id,
        successRate: successPercent(data, clan),
      };
    });
    ranges.push({
      range,
      label: rangeLabel(range),
      unlocked: unlock.unlocked,
      reason: unlock.reason,
      need: unlock.need,
      have: unlock.have,
      clans,
    });
  }
  return {
    duisNum: numOf(data.base.duisNum),
    total: all.length,
    settled: all.filter((c) => numOf(getDsRow(data, c.id)?.state) !== 0).length,
    ranges,
  };
}

export interface DuishouMemberView {
  id: number;
  name: string;
  age: number;
  realmName: string;
  realmGrade: number;
  att: number;
  hp: number;
  def: number;
  speed: number;
  zhuyan: boolean;
  stage: number;
  /** 部位位相 1..10（原文立绘部件；文本面只展示取值） */
  buwei: number[];
  /** 成员表给出的四维区间（lz_enmity_member.att1~att2 等） */
  rangeText: string;
  traits: string;
  dead: boolean;
}

export interface DuishouActionView {
  key: DuishouActionKey;
  label: string;
  state: number;
  stateText: string;
  enabled: boolean;
  reason: string | null;
  rate: number;
  doubleRate: number;
  cost: { type: number; amount: number; label: string; affordable: boolean };
  preview: string;
}

export interface DuishouClanDetail {
  clan: DuishouClanView;
  guard: string;
  output: number;
  peakName: string;
  tierName: string;
  tierStar: number;
  members: DuishouMemberView[];
  aliveMembers: number;
  actions: DuishouActionView[];
  battle: DuishouBattleOption | null;
  defenders: number[];
}

function traitText(row: Row | undefined): string {
  if (!row) return "";
  const parts: string[] = [];
  const push = (label: string, rate: unknown, value: unknown) => {
    const r = numOf(rate);
    const v = numOf(value);
    if (r > 0 && v > 0) parts.push(label + " " + r + "%×" + v);
  };
  push("暴击", row.bj_rate, row.bj_value);
  push("吸血", row.xx_rate, row.xx_value);
  push("反弹", row.ft_rate, row.ft_value);
  push("免疫", row.mm_rate, row.mm_value);
  // 破防只有概率无倍值（lz_enmity_member.pf_rate），单独成项
  if (numOf(row.pf_rate) > 0) parts.push("破防 " + numOf(row.pf_rate) + "%");
  return parts.join("、");
}

/** 家族详情（含四行动可用性与收服/剿灭入口）。 */
export function clanDetail(data: SaveData, deps: DuishouDeps, clanId: number): DuishouClanDetail | null {
  const clan = clanRowOf(deps, clanId);
  if (!clan) return null;
  const row = clanWithMembers(data, deps, clanId);
  if (!row) return null;
  const state = numOf(row.state);
  const peakRow = clan.peak > 0 ? tableRowOf(deps, "lz_peak", clan.peak) : undefined;
  const tier = tableRowOf(deps, "lz_clan_title", clan.lv);
  const members: DuishouMemberView[] = (row.role ?? []).map((m) => {
    const t = memberRowOf(deps, m.id);
    const realmId = numOf(t?.realm_id);
    const realm = deps.config.row("lz_realm", realmId);
    return {
      id: m.id,
      name: strOf(t?.name) || ("对手#" + m.id),
      age: numOf(m.age),
      realmName: strOf(realm?.name),
      realmGrade: numOf(realm?.grade),
      att: numOf(m.att),
      hp: numOf(m.hp),
      def: numOf(m.def),
      speed: numOf(m.speed),
      zhuyan: numOf(m.zhuyan) === 1,
      stage: numOf(m.stage),
      buwei: Array.from({ length: 10 }, (_, i) => numOf(m.buwei?.[String(i + 1)])),
      rangeText: t
        ? "攻 " + numOf(t.att1) + "~" + numOf(t.att2)
          + " / 血 " + numOf(t.hp1) + "~" + numOf(t.hp2)
          + " / 防 " + numOf(t.def1) + "~" + numOf(t.def2)
          + " / 速 " + numOf(t.speed1) + "~" + numOf(t.speed2)
        : "",
      traits: traitText(t),
      dead: numOf(m.death) === 1,
    };
  });
  const rate = successPercent(data, clan);
  const frontierReason = frontierBlockReason(data, deps, clanId);
  const actions: DuishouActionView[] = ACTION_KEYS.map((key) => {
    const reason = actionBlockReason(data, deps, clanId, key) ?? frontierReason;
    return {
      key,
      label: ACTION_LABEL[key],
      state: numOf(row[key]),
      stateText: ACT_TEXT[numOf(row[key])] ?? "未行",
      enabled: reason === null,
      reason,
      rate,
      doubleRate: rate * 2,
      cost: {
        type: SHENYUAN_COST[0], amount: SHENYUAN_COST[1], label: "神源",
        affordable: checkConst(data, SHENYUAN_COST),
      },
      preview: actionPreview(clan, key),
    };
  });
  const clanView: DuishouClanView = {
    id: clan.id,
    name: clan.name,
    grade: clan.grade,
    lv: clan.lv,
    guard: clan.guard,
    mode: clan.mode,
    modeText: clan.mode === 1 ? "占峰" : "岁入",
    peakName: strOf(peakRow?.name),
    output: clan.output,
    state,
    stateText: STATE_TEXT[state] ?? ("态" + state),
    listed: true,
    frontier: frontierClanId(data, deps, clan.range) === clanId,
    successRate: rate,
  };
  return {
    clan: clanView,
    guard: clan.guard,
    output: clan.output,
    peakName: strOf(peakRow?.name),
    tierName: strOf(tier?.title),
    tierStar: numOf(tier?.star),
    members,
    aliveMembers: members.filter((m) => !m.dead).length,
    actions,
    battle: battleOptionOf(data, deps, clanId),
    defenders: autoDefenders(data, deps),
  };
}

// ---------------------------------------------------------------------------
// 事件 30「全员访敌」的敌势（SJHomeTufa.allEnemyNumEven）
// ---------------------------------------------------------------------------

/** 访敌敌势（WZhandou 的 enemy 项 + 展示用名称/境界）。 */
export interface DuishouVisitEnemy {
  id: number;
  name: string;
  realm: number;
  grade: number;
  att: number;
  hp: number;
  def: number;
  speed: number;
  bj_rate: number; bj_value: number;
  xx_rate: number; xx_value: number;
  ft_rate: number; ft_value: number;
  mm_rate: number; mm_value: number;
  pf_rate: number;
}

export interface DuishouVisitWave {
  enemies: DuishouVisitEnemy[];
  avgRealm: number;
  /** 败北暗疾上限（原文 WTufashijian77：floor(sum(lz_chita.max)/6)） */
  anjiNum: number;
  /** 取材依据：参与取平均的族中好手（前 6 名有印记成员） */
  sampleIds: number[];
}

/** 有印记的存活成员（原作 XXSJUnclelFun.findFamilyonStamp：death=0、embryonic=0、stamp>0）。 */
export function stampedMembers(data: SaveData): Array<{ id: number; jinjie: number; age: number }> {
  const out: Array<{ id: number; jinjie: number; age: number }> = [];
  for (const r of Object.values(data.roleInfo1.objs)) {
    if (!r) continue;
    if (numOf(r.death) || numOf(r.embryonic)) continue;
    if (numOf(r.stamp) <= 0) continue;
    out.push({ id: numOf(r.id), jinjie: numOf(r.jinjie), age: numOf(r.age) });
  }
  return out;
}

/**
 * 敌势生成（SJHomeTufa.allEnemyNumEven）：
 * 取族中前 6 名有印记成员（原文 e.sort(chanye1(3)) 即按境界降序）算平均境界并钳 1..88，
 * 用 lz_chita 的 realm_id1<=avg<=realm_id2 过滤后每只随机一行，共 6 只；
 * 四维按行内区间随机、特性直接取行值；暗疾上限=floor(6 只 max 之和 / 6)。
 * 无印记成员或无匹配行时返回 null（原文此处会除零得 NaN，本地按未命中处理）。
 */
export function buildVisitEnemies(data: SaveData, deps: DuishouDeps): DuishouVisitWave | null {
  const stamped = stampedMembers(data);
  if (stamped.length === 0) return null;
  const top = [...stamped].sort((a, b) => b.jinjie - a.jinjie).slice(0, 6);
  const sum = top.reduce((n, r) => n + r.jinjie, 0);
  let avg = Math.floor(sum / top.length);
  if (avg <= 1) avg = 1;
  else if (avg >= 88) avg = 88;
  let rows = tableRowsOf(deps, "lz_chita")
    .filter((r) => numOf(r.realm_id1) <= avg && avg <= numOf(r.realm_id2));
  if (rows.length === 0) return null;
  // 平衡层：过滤 realm_id 高出触发档太多的越级凶兽（默认上限 0 = 不过滤，原作口径）。
  // 若过滤后为空，退回到匹配行中境界最低的一档，保证兽潮始终有敌可出。
  const overCap = visitRealmOverCap();
  if (overCap > 0) {
    const kept = rows.filter((r) => numOf(r.realm_id) <= avg + overCap);
    if (kept.length > 0) {
      rows = kept;
    } else {
      const minRealm = Math.min(...rows.map((r) => numOf(r.realm_id)));
      rows = rows.filter((r) => numOf(r.realm_id) === minRealm);
    }
  }
  const enemies: DuishouVisitEnemy[] = [];
  let maxSum = 0;
  for (let i = 0; i < 6; i++) {
    const t = rows[randInt(deps.rng, 0, rows.length - 1)];
    maxSum += numOf(t.max);
    enemies.push({
      id: numOf(t.id),
      name: strOf(t.name) || ("凶兽#" + numOf(t.id)),
      realm: numOf(t.realm_id),
      grade: numOf(t.grade),
      att: randInt(deps.rng, numOf(t.att1), numOf(t.att2)),
      hp: randInt(deps.rng, numOf(t.hp1), numOf(t.hp2)),
      def: randInt(deps.rng, numOf(t.def1), numOf(t.def2)),
      speed: randInt(deps.rng, numOf(t.speed1), numOf(t.speed2)),
      bj_rate: numOf(t.bj_rate), bj_value: numOf(t.bj_value),
      xx_rate: numOf(t.xx_rate), xx_value: numOf(t.xx_value),
      ft_rate: numOf(t.ft_rate), ft_value: numOf(t.ft_value),
      mm_rate: numOf(t.mm_rate), mm_value: numOf(t.mm_value),
      pf_rate: numOf(t.pf_rate),
    });
  }
  return {
    enemies,
    avgRealm: avg,
    anjiNum: Math.floor(maxSum / 6),
    sampleIds: top.map((r) => r.id),
  };
}

/** 访敌敌势 → 战斗数值面（battle.FighterStats 同形）。 */
export function visitEnemyStats(e: DuishouVisitEnemy) {
  return {
    att: e.att, hp: e.hp, def: e.def, speed: e.speed,
    bj_rate: e.bj_rate, bj_value: e.bj_value,
    xx_rate: e.xx_rate, xx_value: e.xx_value,
    ft_rate: e.ft_rate, ft_value: e.ft_value,
    mm_rate: e.mm_rate, mm_value: e.mm_value,
    pf_rate: e.pf_rate,
  };
}

/** lz_chita 行（applier 落地奖励时按 id 取 award 串用）。 */
export function chitaRowOf(deps: DuishouDeps, id: number): Row | undefined {
  return tableRowOf(deps, "lz_chita", id);
}

/** 兽尸奖励串（[?, 道具id, 数量, 6?, 0, 声势]）。 */
export function chitaAwardOf(deps: DuishouDeps, id: number): number[] {
  const row = chitaRowOf(deps, id);
  return row ? intList(row.award) : [];
}
