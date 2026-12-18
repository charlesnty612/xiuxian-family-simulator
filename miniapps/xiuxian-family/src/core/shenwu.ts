/**
 * 天降神物（P2-C）：年度显物 + 仙晶迎请 + 三项年度聚合。
 *
 * 原文出处（只读反编译 APK分析中间产物/modules）：
 * - `WTianjiangshenwu.load`：`lz_shenwu.objs` 按 grade 分组，
 *   `tt1 = objs[1]+objs[2]+objs[3]+objs[4]+objs[5]`（每 grade 三行：type1/2/3，
 *   故共 15 行），`tt6 = objs[6]`（3 行）。
 * - `WTianjiangshenwu.shoushenwu`：`t = randInt(1,2)`、`e = 6 - t`；
 *   从 tt1 不重复抽 e 个下标、从 tt6 不重复抽 t 个下标 → 共 6 件；
 *   每件 `createNewObj2("tjshenwuInfo", id)` 建行 `{id, you:0}`。
 * - `WTianjiangshenwu.shouViewbind`：非 6 级且未领 → 付费档消耗 `[2, need]`（2 = 仙晶）；
 *   6 级 → 激励视频档（ggPlayVido）。
 * - `WTianjiangshenwu.dealResult`：`you = 1`；`tjshenwuInfo[type] += number`；再按 type 立即生效：
 *   type1 = 族内非婴成员中 `roleInfo3.expDay > 0` 者 `exp += floor(expDay * number/100)`；
 *   type2 = 全员 `exp += number`；
 *   type3 = `n = min(randInt(3,5), 人数)` 抽 n 人 `tianz += number`（走 addRoleInfoOne），
 *   并在 WTianjiangshenwu1 里展示这批成员。
 * - 年度落点 `dealTufa6`（timeSettlement.settleOneDay 已按原文口径实现清聚合；
 *   本模块的 prepareShenwuYear 由事件 33 handler 调用，见 events/domain/shenwu.ts）。
 *
 * 本地差异（逐条登记进回传台账）：
 * 1) 6 级「激励视频档」→ 免费必成（单机不做广告层，need=0 本身即免费）。
 * 2) 领取后的成员展示：原作另开 WTianjiangshenwu1 窗，本移植合并进 ShenwuWindow 一处，不另开窗。
 * 3) type3 候选池沿用原文 `findFamilynoBaby()`（存活且非胚胎），**不**附加 stamp 过滤
 *    —— settlement.tianjiangReceive 的池多了一道 `stamp` 条件，与原文有差，故本模块不复用它。
 * 4) `number` 的文案与品阶名（lz_shenwu 无效果/品阶名字段，原作文案取自静态串表 203，静态未知）自撰。
 * 5) 类型 3 聚合 `[3]` 原文只累加、月结未引用（静态未知），本模块同样只累加。
 *
 * 资源增减走 settlement.addConst/useConst/checkConst；成员数值走 addRoleInfoOne 等既有函数；
 * 随机一律走注入 rng；表值一律走 configRuntime（不手抄）。
 */
import type { ConfigRow, GameConfig } from "./configRuntime.js";
import type { RandomSource } from "./random.js";
import {
  addRoleInfoOne, checkConst, findFamilyNoBaby, getRole3, randDistinct, randInt, useConst,
} from "./settlement.js";
import type { SaveData } from "./types.js";

/** 窗口 id（事件 33 直开窗；不挂功能栏入口）。 */
export const SHENWU_WINDOW_ID = "shenwu.panel";

/** 解锁门槛：lz_open.id = 100012（type=0，不在功能栏上，原文 lz_open 行）。 */
export const SHENWU_OPEN_ID = 100012;

export interface ShenwuDeps {
  config: GameConfig;
  rng: RandomSource;
}

/** lz_shenwu 行（id/name/type/grade/number/need；18 行，type1/2/3 各 grade1..6）。 */
export type ShenwuRow = ConfigRow & {
  name: string;
  type: number;
  grade: number;
  number: number;
  need: number;
};

export interface ShenwuOffer {
  row: ShenwuRow;
  /** 0 = 未迎请，1 = 已迎请（原文 tjshenwuInfo 行字段 you）。 */
  you: number;
}

export interface ShenwuReceiveResult {
  ok: boolean;
  text: string;
  /** 本次派发的 number（聚合增量 = granted，type3 时为天资增量）。 */
  granted: number;
  /** type3 领取后受益成员 id（供窗口展示；其余类型不返回）。 */
  members?: number[];
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/** tjshenwuInfo 容器（43 键内既有键；旧档/半损档缺字段时由本模块补齐）。 */
function bagOf(data: SaveData): Record<string, unknown> {
  const holder = data as unknown as { tjshenwuInfo?: unknown };
  if (!holder.tjshenwuInfo || typeof holder.tjshenwuInfo !== "object") holder.tjshenwuInfo = {};
  return holder.tjshenwuInfo as Record<string, unknown>;
}

function objsOf(data: SaveData): Record<string, unknown> {
  ensureShenwu(data);
  return bagOf(data).objs as Record<string, unknown>;
}

/**
 * 补齐 tjshenwuInfo 默认值（不新增分键）：objs / obj / [1] / [2] / [3]。
 * 幂等：已有数值不覆盖；非法行剔除；行内 id/you 缺失按容器键与 0 补齐。
 */
export function ensureShenwu(data: SaveData): void {
  const bag = bagOf(data);
  if (!bag.objs || typeof bag.objs !== "object") bag.objs = {};
  const objs = bag.objs as Record<string, unknown>;
  for (const key of Object.keys(objs)) {
    const row = objs[key] as { id?: unknown; you?: unknown } | null;
    if (!row || typeof row !== "object") {
      delete objs[key];
      continue;
    }
    if (typeof row.id !== "number" || !Number.isFinite(row.id)) row.id = Number(key) || 0;
    if (typeof row.you !== "number" || !Number.isFinite(row.you)) row.you = 0;
  }
  const obj = bag.obj as { id?: unknown; you?: unknown } | undefined;
  if (!obj || typeof obj !== "object") bag.obj = { id: 0, you: 0 };
  for (const k of [1, 2, 3]) {
    if (typeof bag[k] !== "number" || !Number.isFinite(bag[k] as number)) bag[k] = 0;
  }
}

function rowOf(config: GameConfig, id: number): ShenwuRow | undefined {
  return config.row<ShenwuRow>("lz_shenwu", id);
}

/** createNewObj2 口径的幂等建行：已存在不覆盖（保留 you）。 */
function createOffer(data: SaveData, id: number): void {
  const objs = objsOf(data);
  if (!objs[String(id)]) objs[String(id)] = { id, you: 0 };
}

/**
 * 年度显物（原文 dealTufa6 → WTianjiangshenwu.init/shoushenwu）：
 * 清 objs 与三项聚合，按 e = 6 - t（t = randInt(1,2)）从 tt1（grade1..5）抽 e 件、
 * 从 tt6（grade6）抽 t 件，共 6 件；每件建行 {id, you:0}。
 */
export function prepareShenwuYear(data: SaveData, deps: ShenwuDeps): void {
  ensureShenwu(data);
  const bag = bagOf(data);
  bag.objs = {};
  bag[1] = 0;
  bag[2] = 0;
  bag[3] = 0;
  const cfg = deps.config;
  // 原文 tt1 = concat(objs[1..5])：分组顺序，不是全表顺序（表是 type 优先排列，
  // 每个 grade 三行 type1/2/3，故 tt1 = 15 行、tt6 = 3 行）。
  const tt1 = [1, 2, 3, 4, 5].flatMap((g) => cfg.group<ShenwuRow>("lz_shenwu", g, "grade"));
  const tt6 = cfg.group<ShenwuRow>("lz_shenwu", 6, "grade");
  if (tt1.length === 0 && tt6.length === 0) return;
  const t = randInt(deps.rng, 1, 2);
  const e = 6 - t;
  if (e > 0 && tt1.length > 0) {
    for (const ix of randDistinct(deps.rng, 0, tt1.length - 1, Math.min(e, tt1.length))) {
      createOffer(data, tt1[ix].id);
    }
  }
  if (t > 0 && tt6.length > 0) {
    for (const ix of randDistinct(deps.rng, 0, tt6.length - 1, Math.min(t, tt6.length))) {
      createOffer(data, tt6[ix].id);
    }
  }
}

/**
 * 本年显物列表（按 objs 键序；整数键在 JS 里按数值升序枚举，与原文 for..in 一致）。
 * 表外行跳过（脏档兜底）。
 */
export function shenwuOffers(data: SaveData, deps: ShenwuDeps): ShenwuOffer[] {
  const objs = objsOf(data);
  const out: ShenwuOffer[] = [];
  for (const key of Object.keys(objs)) {
    const entry = objs[key] as { id?: unknown; you?: unknown } | null;
    if (!entry || typeof entry !== "object") continue;
    const id = Number(entry.id ?? key) || 0;
    const row = rowOf(deps.config, id);
    if (!row) continue;
    out.push({ row, you: num(entry.you) });
  }
  return out;
}

/**
 * 迎请消耗（原文 shouViewbind）：非 6 级 = [2, need]（仙晶）；6 级 = null（免费档）。
 * 表外行返回 null（窗口按免费展示，领取时仍会被 receiveShenwu 拒绝）。
 */
export function shenwuCost(
  data: SaveData,
  deps: ShenwuDeps,
  id: number,
): { type: number; amount: number } | null {
  void data;
  const row = rowOf(deps.config, id);
  if (!row) return null;
  if (num(row.grade) === 6) return null;
  return { type: 2, amount: num(row.need) };
}

function gradeWord(grade: number): string {
  const words = ["一", "二", "三", "四", "五", "六"];
  const w = words[grade - 1];
  return w ? w + "品" : grade + " 级";
}

/** 品阶名（原文用 sjlblGradest 显示品阶；表里只有 grade 数字，本地自撰）。 */
export function shenwuGradeLabel(grade: number): string {
  return gradeWord(grade);
}

/** 效果类型名（原文效果文案取静态串表 203，静态未知；本地按 type 自撰）。 */
export function shenwuTypeLabel(type: number): string {
  if (type === 1) return "修炼增速";
  if (type === 2) return "修为直增";
  if (type === 3) return "天资福泽";
  return "神物";
}

/** 效果预览文案（取 type + number，自撰，不照搬原作文案）。 */
export function shenwuEffectText(row: ShenwuRow): string {
  const type = num(row.type);
  const n = num(row.number);
  if (type === 1) return "全族当月修炼所得额外提升 " + n + "%（按各人当月修为基数，本月生效）";
  if (type === 2) return "全族每人立得修为 " + n;
  if (type === 3) return "随机 3~5 名族人各得天资 " + n;
  return "效果未知（表外类型 " + type + "）。";
}

/** 领取结果文案（自撰；含表内 name 与 number）。 */
export function shenwuGrantText(row: ShenwuRow, members: number[]): string {
  const type = num(row.type);
  const n = num(row.number);
  const name = row.name || "神物";
  if (type === 1) return name + "降下灵光，族中当月修炼所得提升 " + n + "%。";
  if (type === 2) return name + "化入族运，全族每人得修为 " + n + "。";
  if (type === 3) return name + "洒下福泽，" + members.length + " 名族人各得天资 " + n + "。";
  return name + "已迎入族中。";
}

/**
 * 迎请（原文 dealResult）：校验「本年显物 + 未领 + 资源足」→ 落 you=1、
 * 聚合 `[type] += number`，再按 type 立即生效。
 * type3 用注入 rng 抽人（n = min(randInt(3,5), 人数)，不重复），并把受益成员回传。
 */
export function receiveShenwu(
  data: SaveData,
  deps: ShenwuDeps,
  id: number,
): ShenwuReceiveResult {
  const objs = objsOf(data);
  const entry = objs[String(id)] as { id?: unknown; you?: unknown } | undefined;
  if (!entry) return { ok: false, text: "这件神物本年未曾显现。", granted: 0 };
  if (num(entry.you) > 0) return { ok: false, text: "此神物本年已迎请，不可重复。", granted: 0 };
  const row = rowOf(deps.config, id);
  if (!row) return { ok: false, text: "神物条目缺失，无法迎请。", granted: 0 };
  const cost = shenwuCost(data, deps, id);
  if (cost) {
    if (!checkConst(data, [cost.type, cost.amount])) {
      return { ok: false, text: "仙晶不足，需 " + cost.amount + " 枚方能迎请。", granted: 0 };
    }
    if (!useConst(data, [cost.type, cost.amount])) {
      return { ok: false, text: "仙晶不足，迎请未成。", granted: 0 };
    }
  }
  entry.you = 1;
  const bag = bagOf(data);
  const type = num(row.type);
  const number = num(row.number);
  bag[type] = num(bag[type]) + number;

  let members: number[] | undefined;
  if (type === 1) {
    // 原文：findFamilynoBaby 全员，仅 roleInfo3.expDay > 0 者按 floor(expDay * number/100) 加修为。
    const factor = number / 100;
    for (const r of findFamilyNoBaby(data)) {
      const r3 = getRole3(data, r.id);
      if (r3 && num(r3.expDay) > 0) r.exp = num(r.exp) + Math.floor(num(r3.expDay) * factor);
    }
  } else if (type === 2) {
    for (const r of findFamilyNoBaby(data)) r.exp = num(r.exp) + number;
  } else if (type === 3) {
    const pool = findFamilyNoBaby(data).map((r) => r.id);
    // 原文先掷 1..2 之外的 3..5，再与人数取 min；人数 0 时不再抽下标。
    const rolled = randInt(deps.rng, 3, 5);
    const n = Math.min(rolled, pool.length);
    const picks = n > 0
      ? randDistinct(deps.rng, 0, pool.length - 1, n)
        .map((ix) => pool[ix])
        .filter((v): v is number => typeof v === "number")
      : [];
    for (const pid of picks) addRoleInfoOne(data, deps, { tianz: number }, pid);
    members = picks;
    // 受益人名单随已迎请行落盘（可选字段，仍在既有 tjshenwuInfo 键内，不新增存档键）：
    // 关闭/重开窗口或刷新后，已迎请卡仍能在卡内就地显示这批受益成员；旧档无此字段照常显示「已迎请」。
    (entry as Record<string, unknown>).members = picks.slice();
  }
  return { ok: true, text: shenwuGrantText(row, members ?? []), granted: number, members };
}

/** 一键迎请的单项成功结果（字段口径与 receiveShenwu 返回一致）。 */
export interface ShenwuAutoWin {
  id: number;
  name: string;
  grade: number;
  type: number;
  text: string;
  granted: number;
  members: number[];
}

export interface ShenwuAutoSkip {
  id: number;
  name: string;
  reason: string;
}

export interface ShenwuAutoResult {
  ok: boolean;
  text: string;
  wins: ShenwuAutoWin[];
  skipped: ShenwuAutoSkip[];
  /** 本次实际扣除的仙晶总数（六品免费档不计）。 */
  spent: number;
  /** 本次因仙晶不足用神源补差而实际扣除的神源总数。 */
  spentShenyuan: number;
}

/**
 * 一键迎请：按显物列表顺序，把所有未迎请且资源足够的神物逐件交给 receiveShenwu 结算。
 * - 已迎请的跳过（不计入 skipped）；
 * - 仙晶不足等失败只记 skipped 与原因，不中断后续（排在后面的免费六品天赐仍会迎请）；
 * - 逐件调用 receiveShenwu，扣费、聚合、按 type 生效、type3 抽人（走注入 rng）与落盘口径完全一致。
 */
export function autoReceiveShenwu(data: SaveData, deps: ShenwuDeps): ShenwuAutoResult {
  const offers = shenwuOffers(data, deps);
  const wins: ShenwuAutoWin[] = [];
  const skipped: ShenwuAutoSkip[] = [];
  let spent = 0;
  let spentShenyuan = 0;
  for (const offer of offers) {
    const row = offer.row;
    if (num(offer.you) > 0) continue;
    const name = row.name || "神物";
    const beforeDiamond = data.base.diamond;
    const beforeShenyuan = data.base.shenyuan;
    const r = receiveShenwu(data, deps, row.id);
    if (r.ok) {
      // 付费档走 checkConst/useConst：仙晶够就扣仙晶，不足时用神源补差（并找零）。按实际差额统计两种消耗。
      spent += Math.max(0, beforeDiamond - data.base.diamond);
      spentShenyuan += Math.max(0, beforeShenyuan - data.base.shenyuan);
      wins.push({
        id: row.id, name, grade: num(row.grade), type: num(row.type),
        text: r.text, granted: r.granted, members: r.members ?? [],
      });
    } else {
      skipped.push({ id: row.id, name, reason: r.text });
    }
  }
  if (wins.length === 0) {
    if (skipped.length === 0) {
      return {
        ok: false,
        text: offers.length === 0 ? "本年神物尚未显现，暂无可迎请的神物。" : "本年神物已全部迎请。",
        wins, skipped, spent: 0, spentShenyuan: 0,
      };
    }
    const detail = skipped.map((s) => s.name + "（" + s.reason + "）").join("；");
    return { ok: false, text: "一键迎请未成：" + detail, wins, skipped, spent: 0, spentShenyuan: 0 };
  }
  const paid: string[] = [];
  if (spent > 0) paid.push("仙晶 " + spent);
  if (spentShenyuan > 0) paid.push("神源 " + spentShenyuan);
  let text = "已迎请 " + wins.length + " 件：" + wins.map((w) => w.name).join("、") + "；" + (paid.length > 0 ? "共耗" + paid.join("、") : "未耗仙晶");
  if (skipped.length > 0) {
    text += "；跳过 " + skipped.length + " 件：" + skipped.map((s) => s.name + "（" + s.reason + "）").join("；");
  }
  text += "。";
  return { ok: true, text, wins, skipped, spent, spentShenyuan };
}

/** 解锁判定：base.openIcon 含 100012（lz_open 行 type=0，不上功能栏）。 */
export function isShenwuUnlocked(data: SaveData): boolean {
  const open = (data.base.openIcon ?? []) as unknown[];
  return open.some((v) => Number(v) === SHENWU_OPEN_ID);
}
