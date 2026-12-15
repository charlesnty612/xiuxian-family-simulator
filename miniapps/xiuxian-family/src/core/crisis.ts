/**
 * 百年大劫（第 4 批 R19 · M4 终局张力）。
 *
 * 现状问题：传承结局只看「立族满 100 年 + 还有活人」，和经营好坏无关；第 76 年大阵解锁后
 * 再无新系统，最后 30 年只剩一句「距百年传承还剩 N 年」。这里给第 70 年之后加一件必须提前
 * 准备、会被写进结局的大事：
 *
 * - 第 70 年起家族域出现「百年大劫」页签（`family.crisis`）。劫期只有三十年：第 70 年劫云初现，
 *   第 100 年劫云过境，过期不候。劫势随年份分三档：初显（70~79 年）/ 渐盛（80~89 年）/
 *   滔天（90~99 年）。劫势越盛，成功率越低，但成功后的天恩也越厚（全族各进 1 / 2 / 3 境）
 *   ——早渡稳、晚渡险，玩家自己挑。
 * - 渡劫成功率 = 基础 20 + 境界加成（最高境界高出劫势基准每 1 境 +3，±30 封顶）
 *   − 劫势罚（0 / 15 / 30）+ 准备（护山大阵 / 渡劫丹 / 祭天 / 焚修各 +12），钳在 5~95。
 * - 四项准备各只办一次、花费不可退。前三项花资源；「焚修护道」不花资源，代价是修为最高的 3 人
 *   各跌一境、修为清零——和应劫失败的折损同一口径，只是提前、确定地付给三个人：买成功率，
 *   还是留着老祖。
 * - 应劫只能一次；也可以「散财避劫」（花钱买个平安，没有天恩）；也可以什么都不做。
 * - 成功：全族在世族人各进 N 境（走既有 addExp/upJingjie，口径与日常突破一致），声势 +200×档。
 *   失败：修为最高的 6 人各跌一境（四维按所跌境界行扣回、修为清零），声势 −200。
 * - 不引入族人死亡：失败只折损修为，家族还在。
 *
 * 红线（保 Bot 4 组逐字节基线）：
 * - 只在玩家于窗口里做选择时写状态（`crisisChooseRite` / `crisisFace` / `crisisAvoid` 三个写入口）；
 *   `crisisView` 与结局落款是纯读。无头 Bot 从不打开窗口 → 不写任何字段。
 * - 不进事件链、不 emit 事件包、不调 `deps.rng`（应劫的掷骰用本模块自带的、由存档要点派生的
 *   确定性种子；同一存档状态重开得到同一结果，不能靠读档重掷）。
 * - 不改结局 kind 与触发条件，只在 legacy 结局追加一行「百年大劫」与一句正文。
 * - 状态只写既有 base 分键内的可选字段（缺省 0＝未应劫），不新增第 44 个 xxsj_* 顶层键。
 */
import { defaultGameConfig, type GameConfig } from "./configRuntime.js";
import { createSeededRandom, type RandomSource } from "./random.js";
import { addImpetus } from "./prestige.js";
import {
  addExp, applyRolePage, checkConst, getRole1, getRole3, lingshiCostRole, upJingjie, useConst,
} from "./settlement.js";
import type { SaveData } from "./types.js";

/** 大劫页签开放的年份（此前入口隐藏）。 */
export const CRISIS_OPEN_YEAR = 70;
/** 劫势封顶年份（与传承结局门槛同值；单测里断言等于 LEGACY_END_YEAR，本模块不 import endings 以免循环依赖）。 */
export const CRISIS_PEAK_YEAR = 100;
/** 劫期截止年份：第 100 年起劫云过境，不能再筹备 / 应劫 / 避劫。 */
export const CRISIS_CLOSE_YEAR = 100;

export const CRISIS_BASE_ODDS = 20;
export const CRISIS_REALM_STEP = 3;
export const CRISIS_REALM_CAP = 30;
export const CRISIS_PREP_ODDS = 12;
export const CRISIS_ODDS_MIN = 5;
export const CRISIS_ODDS_MAX = 95;
/** 渡劫失败时折损修为的人数（修为最高的 6 人）。 */
export const CRISIS_FAIL_COUNT = 6;
/** 焚修护道折损修为的人数（修为最高的 3 人）。 */
export const CRISIS_BURN_COUNT = 3;
export const CRISIS_SUCCESS_IMPETUS = 200;
export const CRISIS_FAIL_IMPETUS = 200;

/** base 分键内的状态字段（全部可选；缺省 0）。 */
export const CRISIS_STAGE_FIELD = "crisisStage";
export const CRISIS_YEAR_FIELD = "crisisYear";
export const CRISIS_PREP_FIELD = "crisisPrep";
export const CRISIS_GAIN_FIELD = "crisisGain";
export const CRISIS_ROLL_FIELD = "crisisRoll";
export const CRISIS_ODDS_FIELD = "crisisOdds";
export const CRISIS_RAISED_FIELD = "crisisRaised";
export const CRISIS_FALLEN_FIELD = "crisisFallen";
export const CRISIS_BURNED_FIELD = "crisisBurned";
/** 红点提醒窗口：每档劫势的头 5 年与最后一年（纯读，不写存档）。 */
export const CRISIS_ATTENTION_YEARS = 5;

/** 0 未应劫 / 1 渡劫成功 / 2 渡劫失败 / 3 散财避劫。 */
export type CrisisStage = 0 | 1 | 2 | 3;
export type CrisisTier = 1 | 2 | 3;
export type CrisisCostType = 1 | 2 | 3 | 4;
export interface CrisisCost { type: CrisisCostType; amount: number }

export interface CrisisTierInfo { tier: CrisisTier; name: string; penalty: number; gain: number; desc: string }

export const CRISIS_TIERS: Readonly<Record<CrisisTier, CrisisTierInfo>> = {
  1: { tier: 1, name: "初显", penalty: 0, gain: 1, desc: "劫云初现，天威尚浅：渡劫最稳，天恩也薄。" },
  2: { tier: 2, name: "渐盛", penalty: 15, gain: 2, desc: "劫云压境，天威渐盛：成功率降 15%，成功则全族各进 2 境。" },
  3: { tier: 3, name: "滔天", penalty: 30, gain: 3, desc: "劫云滔天，天威如狱：成功率降 30%，成功则全族各进 3 境。" },
};

export type CrisisRiteId = "array" | "pill" | "heaven" | "burn";

interface CrisisRiteDef { id: CrisisRiteId; bit: number; name: string; desc: string }

/** 四项准备（各只办一次；bit 记进 crisisPrep 位掩码）。 */
export const CRISIS_RITES: readonly CrisisRiteDef[] = [
  { id: "array", bit: 1, name: "加固护山大阵", desc: "以灵石重铸山门阵基，护住渡劫时的族人。" },
  { id: "pill", bit: 2, name: "炼制渡劫丹", desc: "耗神源开炉炼丹，渡劫时多一分回转余地。" },
  { id: "heaven", bit: 4, name: "祭天祈福", desc: "奉上仙晶祭告天地，求一线天机。" },
  { id: "burn", bit: 8, name: "焚修护道", desc: "焚尽修为最高的 3 人当前境界的修为，为全族挡下一分天威。" },
];

export const CRISIS_PILL_SHENYUAN = 30000;
export const CRISIS_HEAVEN_DIAMOND = 150;
export const CRISIS_ARRAY_MONTHS = 40;
export const CRISIS_ARRAY_MIN_GOLD = 30000;
export const CRISIS_AVOID_MONTHS = 60;
export const CRISIS_AVOID_MIN_GOLD = 50000;
export const CRISIS_AVOID_DIAMOND = 150;

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function aliveRows(data: SaveData): Array<{ id: number; jinjie: number }> {
  const out: Array<{ id: number; jinjie: number }> = [];
  for (const row of Object.values(data.roleInfo1.objs)) {
    if (!row || num(row.death) || num(row.embryonic)) continue;
    out.push({ id: num(row.id), jinjie: num(row.jinjie) });
  }
  return out;
}

function maxJinjieOf(data: SaveData): number {
  let max = 0;
  for (const r of aliveRows(data)) if (r.jinjie > max) max = r.jinjie;
  return max;
}

export function crisisStageOf(data: SaveData): CrisisStage {
  const v = Math.floor(num(data.base[CRISIS_STAGE_FIELD]));
  return v === 1 || v === 2 || v === 3 ? v : 0;
}

function prepMaskOf(data: SaveData): number {
  const v = Math.floor(num(data.base[CRISIS_PREP_FIELD]));
  return v >= 0 && v <= 15 ? v : 0;
}

/** 修为最高的 N 名可跌境的在世族人（境界降序、同境 id 升序；初入道者不在其列）。 */
function topByRealm(data: SaveData, count: number): Array<{ id: number; jinjie: number }> {
  return aliveRows(data)
    .filter((r) => r.jinjie > 1)
    .sort((a, b) => (b.jinjie - a.jinjie) || (a.id - b.id))
    .slice(0, count);
}

/** 焚修后的最高境界：前三各跌一境，最高境界取「原最高 −1」与「第四名」里的大者。 */
function maxAfterBurn(data: SaveData): number {
  const rows = aliveRows(data).filter((r) => r.jinjie > 1).sort((a, b) => (b.jinjie - a.jinjie) || (a.id - b.id));
  if (rows.length === 0) return maxJinjieOf(data);
  const first = rows[0]!.jinjie - 1;
  const fourth = rows.length > CRISIS_BURN_COUNT ? rows[CRISIS_BURN_COUNT]!.jinjie : 0;
  return Math.max(first, fourth);
}

/** 劫势档位：70~79 初显 / 80~89 渐盛 / 90 起滔天（100 年后仍按滔天）。 */
export function crisisTierOf(year: number): CrisisTier {
  const y = Math.floor(num(year));
  if (y < 80) return 1;
  if (y < 90) return 2;
  return 3;
}

/** 劫势基准境界：第 70 年 30 境，每两年涨 1 境，第 100 年 45 境（之后不再涨）。 */
export function crisisThreatOf(year: number): number {
  const y = clamp(Math.floor(num(year)), CRISIS_OPEN_YEAR, CRISIS_PEAK_YEAR);
  return 30 + Math.floor((y - CRISIS_OPEN_YEAR) / 2);
}

/** 月收（没有产业时为 0）。 */
function monthlyGold(data: SaveData): number {
  return Math.max(0, Math.floor(num(data.base.goldAdd)));
}

/** 某项准备的花费。焚修不花资源（代价是境界），返回空表。 */
export function crisisRiteCost(data: SaveData, riteId: CrisisRiteId): CrisisCost[] {
  if (riteId === "array") {
    return [{ type: 1, amount: Math.max(CRISIS_ARRAY_MIN_GOLD, monthlyGold(data) * CRISIS_ARRAY_MONTHS) }];
  }
  if (riteId === "pill") return [{ type: 4, amount: CRISIS_PILL_SHENYUAN }];
  if (riteId === "heaven") return [{ type: 2, amount: CRISIS_HEAVEN_DIAMOND }];
  return [];
}

/** 散财避劫的花费：灵石 60 个月月收（至少 5 万）+ 仙晶 150。 */
export function crisisAvoidCost(data: SaveData): CrisisCost[] {
  return [
    { type: 1, amount: Math.max(CRISIS_AVOID_MIN_GOLD, monthlyGold(data) * CRISIS_AVOID_MONTHS) },
    { type: 2, amount: CRISIS_AVOID_DIAMOND },
  ];
}

function affordable(data: SaveData, cost: readonly CrisisCost[]): boolean {
  return cost.every((c) => checkConst(data, [c.type, c.amount]));
}

function pay(data: SaveData, cost: readonly CrisisCost[]): boolean {
  if (!affordable(data, cost)) return false;
  for (const c of cost) useConst(data, [c.type, c.amount]);
  return true;
}

export interface CrisisRiteView {
  id: CrisisRiteId;
  name: string;
  desc: string;
  cost: CrisisCost[];
  done: boolean;
  affordable: boolean;
  /** 不可办的原因（已办 / 资源不足 / 无人可焚 / 大劫已了结 / 劫云已过境）。 */
  reason?: string;
}

export interface CrisisBurnView {
  /** 将被焚修的族人（修为最高的至多 3 人）。 */
  targets: Array<{ id: number; jinjie: number }>;
  /** 焚修后的最高境界。 */
  maxAfter: number;
  /** 焚修后的境界加成（焚修会让最高境界下降，净成功率 = 当前 + 12 + (realmAfter − oddsRealm)）。 */
  realmAfter: number;
}

export interface CrisisView {
  /** 第 70 年起开放。 */
  open: boolean;
  /** 第 100 年起劫云过境：不能再筹备 / 应劫 / 避劫。 */
  passed: boolean;
  year: number;
  /** 距劫云过境还差多少年。 */
  yearsLeft: number;
  stage: CrisisStage;
  stageYear: number;
  tier: CrisisTierInfo;
  threat: number;
  maxJinjie: number;
  alive: number;
  /** 渡劫成功率（5~95）。 */
  odds: number;
  oddsBase: number;
  oddsRealm: number;
  oddsTier: number;
  oddsPrep: number;
  rites: CrisisRiteView[];
  burn: CrisisBurnView;
  avoidCost: CrisisCost[];
  avoidAffordable: boolean;
  avoidReason?: string;
  canFace: boolean;
  canAvoid: boolean;
  successImpetus: number;
  failImpetus: number;
  failCount: number;
  /** 结果（stage≠0 时）：成功时全族进境数与受益人数；失败时折损者 id。 */
  gain: number;
  raised: number;
  fallen: number[];
  /** 焚修护道折损者 id（办过才有）。 */
  burned: number[];
  roll: number;
  /** 应劫当时的成功率（stage≠0 时有值，供结果卡核对掷骰）。 */
  settledOdds: number;
}

function idList(raw: unknown, limit: number): number[] {
  return Array.isArray(raw)
    ? raw.map((v) => Math.floor(num(v))).filter((v) => v > 0).slice(0, limit)
    : [];
}

/** 汇总当前大劫视图（纯读：不写存档、不掷随机）。 */
export function crisisView(data: SaveData): CrisisView {
  const year = Math.floor(num(data.base.year));
  const stage = crisisStageOf(data);
  const open = year >= CRISIS_OPEN_YEAR;
  const passed = year >= CRISIS_CLOSE_YEAR;
  const tier = CRISIS_TIERS[crisisTierOf(year)];
  const threat = crisisThreatOf(year);
  const maxJinjie = maxJinjieOf(data);
  const alive = aliveRows(data).length;
  const mask = prepMaskOf(data);
  const doneCount = CRISIS_RITES.filter((r) => (mask & r.bit) !== 0).length;
  const oddsBase = CRISIS_BASE_ODDS;
  const oddsRealm = clamp((maxJinjie - threat) * CRISIS_REALM_STEP, -CRISIS_REALM_CAP, CRISIS_REALM_CAP);
  const oddsTier = -tier.penalty;
  const oddsPrep = doneCount * CRISIS_PREP_ODDS;
  const odds = clamp(oddsBase + oddsRealm + oddsTier + oddsPrep, CRISIS_ODDS_MIN, CRISIS_ODDS_MAX);
  const settled = stage !== 0;
  const burnTargets = topByRealm(data, CRISIS_BURN_COUNT);
  const burnMaxAfter = maxAfterBurn(data);
  const burn: CrisisBurnView = {
    targets: burnTargets,
    maxAfter: burnMaxAfter,
    realmAfter: clamp((burnMaxAfter - threat) * CRISIS_REALM_STEP, -CRISIS_REALM_CAP, CRISIS_REALM_CAP),
  };
  const rites: CrisisRiteView[] = CRISIS_RITES.map((r) => {
    const cost = crisisRiteCost(data, r.id);
    const done = (mask & r.bit) !== 0;
    const ok = r.id === "burn" ? burnTargets.length > 0 : affordable(data, cost);
    let reason: string | undefined;
    if (done) reason = "已办过";
    else if (settled) reason = "大劫已了结";
    else if (!open) reason = "大劫未至";
    else if (passed) reason = "劫云已过境";
    else if (!ok) reason = r.id === "burn" ? "无人可焚" : "资源不足";
    return { id: r.id, name: r.name, desc: r.desc, cost, done, affordable: ok, reason };
  });
  const avoidCost = crisisAvoidCost(data);
  const avoidAffordable = affordable(data, avoidCost);
  let avoidReason: string | undefined;
  if (settled) avoidReason = "大劫已了结";
  else if (!open) avoidReason = "大劫未至";
  else if (passed) avoidReason = "劫云已过境";
  else if (!avoidAffordable) avoidReason = "资源不足";
  return {
    open,
    passed,
    year,
    yearsLeft: Math.max(0, CRISIS_CLOSE_YEAR - year),
    stage,
    stageYear: Math.floor(num(data.base[CRISIS_YEAR_FIELD])),
    tier,
    threat,
    maxJinjie,
    alive,
    odds,
    oddsBase,
    oddsRealm,
    oddsTier,
    oddsPrep,
    rites,
    burn,
    avoidCost,
    avoidAffordable,
    avoidReason,
    canFace: open && !settled && !passed,
    canAvoid: open && !settled && !passed && avoidAffordable,
    successImpetus: CRISIS_SUCCESS_IMPETUS * tier.tier,
    failImpetus: CRISIS_FAIL_IMPETUS,
    failCount: Math.min(CRISIS_FAIL_COUNT, aliveRows(data).filter((r) => r.jinjie > 1).length),
    gain: Math.max(0, Math.floor(num(data.base[CRISIS_GAIN_FIELD]))),
    raised: Math.max(0, Math.floor(num(data.base[CRISIS_RAISED_FIELD]))),
    fallen: idList(data.base[CRISIS_FALLEN_FIELD], CRISIS_FAIL_COUNT),
    burned: idList(data.base[CRISIS_BURNED_FIELD], CRISIS_BURN_COUNT),
    roll: Math.max(0, Math.floor(num(data.base[CRISIS_ROLL_FIELD]))),
    settledOdds: clamp(Math.floor(num(data.base[CRISIS_ODDS_FIELD])), 0, 100),
  };
}

/**
 * 是否需要提醒玩家（红点 / 待办入口，纯读）：大劫未了结，且处在每档劫势的头 5 年或最后一年。
 * 提醒只在劫势换档与临近截止时亮——看没看见、应不应劫，此后都是玩家自己的取舍。
 */
export function crisisAttention(data: SaveData): boolean {
  const year = Math.floor(num(data.base.year));
  if (year < CRISIS_OPEN_YEAR || year >= CRISIS_CLOSE_YEAR) return false;
  if (crisisStageOf(data) !== 0) return false;
  const intoTier = (year - CRISIS_OPEN_YEAR) % 10;
  return intoTier < CRISIS_ATTENTION_YEARS || year >= CRISIS_CLOSE_YEAR - 1;
}

export interface CrisisActionResult {
  ok: boolean;
  /** 失败原因（未写盘）。 */
  reason?: string;
  text: string;
}

function riteDefOf(riteId: string): CrisisRiteDef | undefined {
  return CRISIS_RITES.find((r) => r.id === riteId);
}

/**
 * 让一名族人跌一境：与 upJingjie 的 applyRolePage(next) 严格对偶——把所跌境界那一行整行扣回（钳 0），
 * 修为清零，按新境界重算灵石消耗。返回是否真的跌了（初入道者不动）。
 */
function dropOneRealm(data: SaveData, deps: Parameters<typeof lingshiCostRole>[1], id: number): boolean {
  const r1 = getRole1(data, id);
  if (!r1 || !(r1.jinjie > 1)) return false;
  const lost = deps.config.row("lz_realm", r1.jinjie) as Record<string, unknown> | undefined;
  r1.jinjie = r1.jinjie - 1;
  r1.exp = 0;
  if (lost) applyRolePage(data, lost, id, true);
  lingshiCostRole(data, deps, id);
  const r3 = getRole3(data, id);
  // 满级（isXl=-1）者跌境后回到正常扣费口径，下月结算自会重算。
  if (r3 && num(r3.isXl) < 0) r3.isXl = 1;
  return true;
}

/** 办一项准备：扣费并记位掩码；已办 / 资源不足 / 大劫已了结 / 劫云已过境一律拒绝且不写盘。 */
export function crisisChooseRite(data: SaveData, riteId: string, config: GameConfig = defaultGameConfig): CrisisActionResult {
  const def = riteDefOf(riteId);
  if (!def) return { ok: false, reason: "未知", text: "没有这项准备。" };
  const view = crisisView(data);
  if (!view.open) return { ok: false, reason: "大劫未至", text: "大劫未至，无需准备。" };
  if (view.stage !== 0) return { ok: false, reason: "大劫已了结", text: "大劫已了结，不再筹备。" };
  if (view.passed) return { ok: false, reason: "劫云已过境", text: "劫云已过境，再筹备也无用了。" };
  if ((prepMaskOf(data) & def.bit) !== 0) return { ok: false, reason: "已办过", text: "「" + def.name + "」已经办过。" };
  if (def.id === "burn") {
    if (view.burn.targets.length === 0) return { ok: false, reason: "无人可焚", text: "族中无人修为可焚。" };
    const deps = { config, rng: createSeededRandom(1) };
    const burned: number[] = [];
    for (const t of view.burn.targets) {
      if (dropOneRealm(data, deps, t.id)) burned.push(t.id);
    }
    data.base[CRISIS_BURNED_FIELD] = burned;
    data.base[CRISIS_PREP_FIELD] = prepMaskOf(data) | def.bit;
    const after = crisisView(data);
    return { ok: true, text: "「" + def.name + "」已成：" + burned.length + " 位老祖各跌一境，渡劫成功率升至 " + after.odds + "%。" };
  }
  const cost = crisisRiteCost(data, def.id);
  if (!pay(data, cost)) return { ok: false, reason: "资源不足", text: "资源不足，「" + def.name + "」未能办成。" };
  data.base[CRISIS_PREP_FIELD] = prepMaskOf(data) | def.bit;
  const after = crisisView(data);
  return { ok: true, text: "「" + def.name + "」已成，渡劫成功率升至 " + after.odds + "%。" };
}

/** 应劫掷骰的种子：由存档要点派生（同一状态重开得到同一结果，不能读档重掷）。 */
export function crisisSeed(data: SaveData): number {
  const year = Math.floor(num(data.base.year));
  const month = Math.floor(num(data.base.month));
  const day = Math.floor(num(data.base.day));
  const h = (year * 1000003 + month * 10007 + day * 101 + maxJinjieOf(data) * 9176
    + prepMaskOf(data) * 131 + aliveRows(data).length * 7 + Math.floor(num(data.base.gold)) % 9973) >>> 0;
  return h;
}

/** 连续进 N 境所需修为（按 lz_realm 逐行累加；到顶则为 0）。 */
function expForGain(config: GameConfig, jinjie: number, gain: number): number {
  let need = 0;
  let cur = jinjie;
  for (let i = 0; i < gain; i++) {
    const next = config.row("lz_realm", cur + 1) as { id?: unknown; exp?: unknown } | undefined;
    if (!next || num(next.id) <= 1) break;
    need += num(next.exp);
    cur += 1;
  }
  return need;
}

export interface CrisisFaceResult extends CrisisActionResult {
  success: boolean;
  roll: number;
  odds: number;
  /** 成功：全族各进几境、受益人数；失败：折损者 id。 */
  gain: number;
  raised: number;
  fallen: number[];
}

/**
 * 应劫：只能一次。成功 → 全族在世族人各进 N 境（走既有 addExp/upJingjie），声势 +200×档；
 * 失败 → 修为最高的 6 人各跌一境（四维按所跌境界行扣回、修为清零），声势 −200。
 * 掷骰用本模块自带的确定性种子（`rng` 仅供测试注入），绝不触碰会话 `deps.rng`。
 */
export function crisisFace(data: SaveData, config: GameConfig, rng?: RandomSource): CrisisFaceResult {
  const view = crisisView(data);
  const fail = (reason: string, text: string): CrisisFaceResult =>
    ({ ok: false, reason, text, success: false, roll: 0, odds: view.odds, gain: 0, raised: 0, fallen: [] });
  if (!view.open) return fail("大劫未至", "大劫未至。");
  if (view.stage !== 0) return fail("大劫已了结", "大劫已了结，不能再应劫。");
  if (view.passed) return fail("劫云已过境", "劫云已过境，无从应劫。");
  const roll = Math.floor((rng ?? createSeededRandom(crisisSeed(data))).next() * 100) + 1;
  const success = roll <= view.odds;
  const deps = { config, rng: createSeededRandom(1) };
  const year = view.year;
  const tier = view.tier;
  let raised = 0;
  let fallen: number[] = [];
  let text: string;
  if (success) {
    for (const m of aliveRows(data)) {
      const before = m.jinjie;
      const fixed = expForGain(config, before, tier.gain);
      if (fixed <= 0) continue;
      addExp(data, deps, m.id, { mult: 0, fixed });
      upJingjie(data, deps, m.id);
      if (num(getRole1(data, m.id)?.jinjie) > before) raised += 1;
    }
    addImpetus(data, CRISIS_SUCCESS_IMPETUS * tier.tier);
    text = "渡劫成功！全族 " + raised + " 人各进 " + tier.gain + " 境，声势 +" + (CRISIS_SUCCESS_IMPETUS * tier.tier) + "。";
  } else {
    const ranked = topByRealm(data, CRISIS_FAIL_COUNT);
    for (const m of ranked) {
      if (dropOneRealm(data, deps, m.id)) fallen.push(m.id);
    }
    addImpetus(data, -CRISIS_FAIL_IMPETUS);
    text = "渡劫失败……" + fallen.length + " 位护法修为倒退一境，声势 −" + CRISIS_FAIL_IMPETUS + "。";
  }
  data.base[CRISIS_STAGE_FIELD] = success ? 1 : 2;
  data.base[CRISIS_YEAR_FIELD] = year;
  data.base[CRISIS_GAIN_FIELD] = success ? tier.gain : 0;
  data.base[CRISIS_ROLL_FIELD] = roll;
  data.base[CRISIS_ODDS_FIELD] = view.odds;
  data.base[CRISIS_RAISED_FIELD] = raised;
  data.base[CRISIS_FALLEN_FIELD] = fallen;
  return { ok: true, success, roll, odds: view.odds, gain: success ? tier.gain : 0, raised, fallen, text };
}

/** 散财避劫：花灵石与仙晶买个平安——不掷骰、无天恩、无折损，结局落款「散财避劫」。 */
export function crisisAvoid(data: SaveData): CrisisActionResult {
  const view = crisisView(data);
  if (!view.open) return { ok: false, reason: "大劫未至", text: "大劫未至。" };
  if (view.stage !== 0) return { ok: false, reason: "大劫已了结", text: "大劫已了结。" };
  if (view.passed) return { ok: false, reason: "劫云已过境", text: "劫云已过境，无从避劫。" };
  if (!pay(data, crisisAvoidCost(data))) return { ok: false, reason: "资源不足", text: "资源不足，避劫未成。" };
  data.base[CRISIS_STAGE_FIELD] = 3;
  data.base[CRISIS_YEAR_FIELD] = view.year;
  return { ok: true, text: "已散财避劫：全族闭门自守，无人折损，也没有天恩。" };
}

/** 结局窗「百年大劫」一行（纯读）。 */
export function crisisEndingLine(data: SaveData): { label: string; value: string } {
  const stage = crisisStageOf(data);
  const year = Math.floor(num(data.base[CRISIS_YEAR_FIELD]));
  const gain = Math.max(0, Math.floor(num(data.base[CRISIS_GAIN_FIELD])));
  const raised = Math.max(0, Math.floor(num(data.base[CRISIS_RAISED_FIELD])));
  const fallen = idList(data.base[CRISIS_FALLEN_FIELD], CRISIS_FAIL_COUNT).length;
  const burned = idList(data.base[CRISIS_BURNED_FIELD], CRISIS_BURN_COUNT).length;
  const burnNote = burned > 0 ? "（焚修 " + burned + " 人）" : "";
  if (stage === 1) return { label: "百年大劫", value: "第 " + year + " 年渡劫成功，" + raised + " 人各进 " + gain + " 境" + burnNote };
  if (stage === 2) return { label: "百年大劫", value: "第 " + year + " 年渡劫失败，" + fallen + " 人各跌一境" + burnNote };
  if (stage === 3) return { label: "百年大劫", value: "第 " + year + " 年散财避劫，全族无恙" + burnNote };
  return { label: "百年大劫", value: "未应劫" };
}

/** 结局正文里追加的一句（纯读）。 */
export function crisisEndingNote(data: SaveData): string {
  const stage = crisisStageOf(data);
  const year = Math.floor(num(data.base[CRISIS_YEAR_FIELD]));
  const gain = Math.max(0, Math.floor(num(data.base[CRISIS_GAIN_FIELD])));
  if (stage === 1) return "第 " + year + " 年百年大劫，族人齐心渡劫成功，各进 " + gain + " 境。";
  if (stage === 2) return "第 " + year + " 年百年大劫，渡劫未成，几位护法修为倒退。";
  if (stage === 3) return "第 " + year + " 年百年大劫，家族散财避劫，平安无事。";
  return Math.floor(num(data.base.year)) >= CRISIS_CLOSE_YEAR
    ? "百年大劫过境，家族未敢应劫。"
    : "百年大劫来临时，家族未敢应劫。";
}
