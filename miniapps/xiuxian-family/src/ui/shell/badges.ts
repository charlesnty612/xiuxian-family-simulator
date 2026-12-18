import type { GameConfig } from "../../core/configRuntime.js";
import type { RandomSource } from "../../core/random.js";
import type { SaveData } from "../../core/types.js";
import { unreadCount } from "../../core/youjian.js";
import { crisisAttention } from "../../core/crisis.js";
import { factionAttention } from "../../core/factionRules.js";
import { qiandaoDays } from "../../core/qiandao.js";
import { chengjiuGroups } from "../../core/chengjiu.js";
import { liandanUpCandidates } from "../../core/liandan.js";
import { lianqiUpCandidates } from "../../core/lianqi.js";
import { zhifuUpCandidates } from "../../core/zhifu.js";
import { returnedRuns } from "../../core/lilian.js";
import { qualifiedCount } from "../../core/zudi.js";
import { BAOWU_TYPES, equippedIdOf, listBaowuStock } from "../../core/baowu.js";
import { estateCandidates } from "../../core/estate.js";
import { dazhenView, dimaiView, lingwenView, parseCost } from "../../core/facility.js";
import { gongfaPool, gongfaUpRows } from "../../core/gongfa.js";
import { checkConst, findFamilyNoBaby } from "../../core/settlement.js";
import { totalMonthsOf, unlockStateFor } from "./unlock.js";
import type { DomainKey } from "./domains.js";

/**
 * 功能是否已解锁（未解锁的功能不产生待办、不计红点）：
 * 与功能入口同一口径（lz_open 的 num + 平衡层 openMonths），避免「灵纹 20 年后才开，
 * 现在却提示可升级」这类误导。`openId` 缺省表示无解锁门槛的常驻功能。
 */
export function featureOpen(data: SaveData, config: GameConfig, openId?: number, minMonths?: number): boolean {
  const months = totalMonthsOf(data);
  if (typeof minMonths === "number" && months < minMonths) return false;
  if (openId === undefined) return true;
  try {
    const state = unlockStateFor(openId, months, config);
    return state.kind === "open" || state.kind === "registeredOnly";
  } catch {
    return false;
  }
}

/**
 * 全站待办红点（V2 §1.2）：**纯计算**，不写存档、不改 `src/core/**`。
 *
 * 口径：只调用 core 里只读的计数/视图函数（`unreadCount` / `qiandaoDays` / `chengjiuPendingCount` /
 * `returnedRuns` / 三师 `*UpCandidates` / 设施 `*View`），缺口部分（产业空岗、祖地剩余、高品宝物 + 空槽、
 * 功法可升）在这里按 core 写路径的判定链**只读重建**。
 *
 * 兜底：任何一项判定抛错都按 0 计，红点链路绝不因为脏档/缺表把壳层打崩。
 *
 * 备注：部分 core 视图函数内部会幂等补默认字段（`ensureXxx`，不发奖、不扣费、不推进进度），
 * 与窗口里已有的调用口径一致，不产生业务副作用。
 */

export interface BadgeDeps {
  config: GameConfig;
  /** 只读判定不掷随机；传占位种子即可。 */
  rng: RandomSource;
}

/** 「高品」宝物阈值：`lz_bao.pin >= 4`（表中只有 1 / 4 两档）。 */
export const HIGH_PIN = 4;

export interface BadgeCounts {
  /** 未读未领邮件数。 */
  mail: number;
  /** 今日可签到（基础礼可领 + 双倍可领）。 */
  qiandao: number;
  /** 已达成未领取的成就数。 */
  chengjiu: number;
  /** 已解锁空岗中现有人口还能补上的岗位数（可派候选为 0 时为 0）。 */
  estateFree: number;
  /** 可免费晋升的丹师 / 炼器师 / 符师数。 */
  danUp: number;
  qiUp: number;
  fuUp: number;
  /** 历练已归来待结算的队伍数。 */
  lilianBack: number;
  /** 祖地今日还能探索（0/1）。 */
  zudiLeft: number;
  /** 有余量且家族有同类型空槽的高品宝物数。 */
  baowuSpare: number;
  /** 地脉 / 灵纹 / 大阵基础资源足够（可直付，不走神源补差）的可升级数。 */
  dimaiUp: number;
  lingwenUp: number;
  dazhenUp: number;
  /** 可升级且资源充足的功法数。 */
  gongfaUp: number;
  /** 百年大劫待应对（第 70 年起、未了结的头 5 年提醒窗口内为 1；纯读，不写存档）。 */
  crisis: number;
  /** 家族志向待定（第 30–34 年、尚未定志时为 1；纯读，不写存档）。 */
  faction: number;

  /** 顶栏「消息/福利」总红点。 */
  welfare: number;
  /** 底部五域红点。 */
  family: number;
  cultivation: number;
  industry: number;
  vault: number;
  world: number;
  /** 全部可操作待办合计（V2.1 主屏待办浮标用）。 */
  total: number;
}

function safe(fn: () => number): number {
  try {
    const v = fn();
    return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
  } catch {
    return 0;
  }
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/** 产业空岗：已获得场所（count>0）里 lock 槽位为 0（已解锁空闲）的个数。 */
export function estateFreeSlots(data: SaveData): number {
  let free = 0;
  const rows = data.chanyInfo?.objs ?? {};
  for (const key of Object.keys(rows)) {
    const row = rows[key];
    if (!row || num(row.count) <= 0) continue;
    const lock = Array.isArray(row.lock) ? row.lock : [];
    for (const slot of lock) {
      if (num(slot) === 0) free += 1;
    }
  }
  return free;
}

/**
 * 产业可补空岗（待办口径）：已解锁空岗数按尚未派出的可派候选人数截断。
 * 候选为 0（现有人口已全部派出 / 无人可派）时为 0，不再产生红点与待办。
 */
export function estateTodoSlots(data: SaveData): number {
  const free = estateFreeSlots(data);
  if (free <= 0) return 0;
  try {
    const candidates = estateCandidates(data).length;
    return candidates > 0 ? Math.min(free, candidates) : 0;
  } catch {
    return 0;
  }
}

/** 高品宝物余量 × 家族同类型空槽。 */
export function baowuSpareCount(data: SaveData, deps: BadgeDeps): number {
  const stock = listBaowuStock(data, deps).filter((b) => b.spare > 0 && num(b.pin) >= HIGH_PIN);
  if (stock.length === 0) return 0;
  const alive = findFamilyNoBaby(data);
  const emptyTypes = new Set<number>();
  for (const r of alive) {
    for (const type of BAOWU_TYPES) {
      if (equippedIdOf(data, r.id, type) <= 0) emptyTypes.add(type);
    }
  }
  return stock.filter((b) => emptyTypes.has(num(b.type))).length;
}

/** 可升级且资源充足的功法数（按 `upgradeGongfa` 的校验链只读重建）。 */
export function gongfaUpCount(data: SaveData, deps: BadgeDeps): number {
  let count = 0;
  for (const g of gongfaPool(data, deps)) {
    if (g.locked) continue;
    const rows = gongfaUpRows(deps.config, g.id);
    if (rows.length === 0) continue;
    const next = rows[num(g.lv)];
    if (!next) continue;
    const cost = parseCost(next.need);
    if (cost && !checkConst(data, cost)) continue;
    count += 1;
  }
  return count;
}

/** 计算全站待办红点。 */
export function computeBadges(data: SaveData, deps: BadgeDeps): BadgeCounts {
  const mail = safe(() => {
    const c = unreadCount(data);
    return num(c.tab1) + num(c.tab2);
  });
  const qiandao = safe(() => qiandaoDays(data, deps).filter((d) => d.state === "claimable" || d.state === "double").length);
  const chengjiu = safe(() => {
    let n = 0;
    for (const group of chengjiuGroups(data, deps)) {
      for (const item of group.items) {
        if (!item.claimed) n += 1;
      }
    }
    return n;
  });
  const estateFree = safe(() => estateTodoSlots(data));
  // 未解锁的功能不产生待办（按各功能入口 openId 同一口径判定）：炼丹 100004 / 炼器 100008 / 制符 100006 /
  // 历练 100011 / 祖地 100014 / 地脉 100007 / 灵纹 100009 / 大阵 100013。
  const danUp = featureOpen(data, deps.config, 100004) ? safe(() => liandanUpCandidates(data, deps.config).length) : 0;
  const qiUp = featureOpen(data, deps.config, 100008) ? safe(() => lianqiUpCandidates(data, deps).length) : 0;
  const fuUp = featureOpen(data, deps.config, 100006) ? safe(() => zhifuUpCandidates(data, deps).length) : 0;
  const lilianBack = featureOpen(data, deps.config, 100011) ? safe(() => returnedRuns(data).length) : 0;
  const zudiLeft = featureOpen(data, deps.config, 100014)
    ? safe(() => (num(data.zudiInfo?.state) === 0 && qualifiedCount(data) > 0 ? 1 : 0))
    : 0;
  const baowuSpare = safe(() => baowuSpareCount(data, deps));
  // 设施待办按「基础资源直付」判定：神源补差仍可在设施窗内使用，但灵石不足的地脉不进待办。
  const dimaiUp = featureOpen(data, deps.config, 100007)
    ? safe(() => (dimaiView(data, deps).next?.baseAffordable ? 1 : 0))
    : 0;
  const lingwenUp = featureOpen(data, deps.config, 100009)
    ? safe(() => (lingwenView(data, deps).next?.baseAffordable ? 1 : 0))
    : 0;
  const dazhenUp = featureOpen(data, deps.config, 100013)
    ? safe(() => dazhenView(data, deps).types.filter((t) => t.next?.baseAffordable === true).length)
    : 0;
  const gongfaUp = safe(() => gongfaUpCount(data, deps));
  // 第 4 批 R19：百年大劫是玩家必须亲自取舍的事，这里只给红点与入口，不进一键收菜。
  const crisis = safe(() => (crisisAttention(data) ? 1 : 0));
  // 第 4 批 R20：家族志向（第 30–34 年未定志才提醒；过了不再催，页签一直在）。
  const faction = safe(() => (factionAttention(data) ? 1 : 0));

  const welfare = mail + qiandao + chengjiu;
  const cultivation = dimaiUp + lingwenUp + dazhenUp + gongfaUp;
  const industry = estateFree + danUp + qiUp + fuUp;
  const vault = baowuSpare;
  const world = lilianBack + zudiLeft;
  const family = crisis + faction;
  const total = welfare + cultivation + industry + vault + world + family;

  return {
    mail, qiandao, chengjiu, estateFree, danUp, qiUp, fuUp, lilianBack, zudiLeft, baowuSpare,
    dimaiUp, lingwenUp, dazhenUp, gongfaUp, crisis, faction,
    welfare, family, cultivation, industry, vault, world, total,
  };
}

/** 子系统页签红点（窗口 id → 数量）。 */
export function badgeForWindow(windowId: string, counts: BadgeCounts): number {
  switch (windowId) {
    case "youjian.panel":
      return counts.mail;
    case "qiandao.panel":
      return counts.qiandao;
    case "chengjiu.panel":
      return counts.chengjiu;
    case "economy.estate":
      return counts.estateFree;
    case "liandan.pool":
      return counts.danUp;
    case "baowu.lianqi":
      return counts.qiUp;
    case "zhifu.pool":
      return counts.fuUp;
    case "lilian.panel":
      return counts.lilianBack;
    case "zudi.panel":
      return counts.zudiLeft;
    case "baowu.baowu":
      return counts.baowuSpare;
    case "facility.dimai":
      return counts.dimaiUp;
    case "facility.lingwen":
      return counts.lingwenUp;
    case "facility.dazhen":
      return counts.dazhenUp;
    case "cultivation.gongfa":
      return counts.gongfaUp;
    case "family.crisis":
      return counts.crisis;
    case "family.faction":
      return counts.faction;
    default:
      return 0;
  }
}

/** 底部一级域红点。 */
export function badgeForDomain(key: DomainKey, counts: BadgeCounts): number {
  switch (key) {
    case "family":
      return counts.family;
    case "cultivation":
      return counts.cultivation;
    case "industry":
      return counts.industry;
    case "vault":
      return counts.vault;
    case "world":
      return counts.world;
    default:
      return 0;
  }
}

/** V2.1：主屏「待办汇总 / 一键收菜」浮标用——当前可一键处理的待办条目。 */
export interface TodoItem {
  key: string;
  label: string;
  count: number;
  /** 点击直达的子系统窗口 id。 */
  windowId: string;
  tone: "success" | "warn" | "info";
  /** 逐条明细（具体是哪些可升级 / 可装配 / 可晋升），无明细时缺省。 */
  details?: string[];
}

/**
 * 其余待办（需玩家亲自取舍的项）的逐条明细：设施可升哪几项、三师各几人可晋升、
 * 哪些高品宝物可装配、哪些功法可升级。纯读；单项判定抛错回落空数组，不影响计数。
 */
export function todoItemDetails(data: SaveData, deps: BadgeDeps, counts: BadgeCounts): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const safeList = (fn: () => string[]): string[] => {
    try {
      return fn();
    } catch {
      return [];
    }
  };
  if (counts.baowuSpare > 0) {
    out.baowu = safeList(() => {
      const stock = listBaowuStock(data, deps).filter((b) => b.spare > 0 && num(b.pin) >= HIGH_PIN);
      const alive = findFamilyNoBaby(data);
      const emptyTypes = new Set<number>();
      for (const r of alive) {
        for (const type of BAOWU_TYPES) {
          if (equippedIdOf(data, r.id, type) <= 0) emptyTypes.add(type);
        }
      }
      return stock.filter((b) => emptyTypes.has(num(b.type))).map((b) => b.name + " ×" + b.spare);
    });
  }
  if (counts.danUp + counts.qiUp + counts.fuUp > 0) {
    const lines: string[] = [];
    if (counts.danUp > 0) lines.push("丹师 " + counts.danUp + " 人可晋升");
    if (counts.qiUp > 0) lines.push("炼器师 " + counts.qiUp + " 人可晋升");
    if (counts.fuUp > 0) lines.push("符师 " + counts.fuUp + " 人可晋升");
    out.promote = lines;
  }
  if (counts.dimaiUp + counts.lingwenUp + counts.dazhenUp > 0) {
    out.facility = safeList(() => {
      const lines: string[] = [];
      if (featureOpen(data, deps.config, 100007)) {
        const dm = dimaiView(data, deps);
        const dmNext = dm.next;
        if (dmNext && dmNext.baseAffordable) {
          // 首阶地脉行没有标题（label="无"），直接写「地脉 → 黄阶 1 级」，避免「无 → …」读着别扭。
          const hasCur = !!dm.label && dm.label !== "无" && dm.label !== "未建";
          lines.push(hasCur ? "地脉：" + dm.label + " → " + dmNext.label : "地脉 → " + dmNext.label);
        }
      }
      if (featureOpen(data, deps.config, 100009)) {
        const lw = lingwenView(data, deps);
        const lwNext = lw.next;
        if (lwNext && lwNext.baseAffordable) lines.push("灵纹 → " + lwNext.label);
      }
      if (featureOpen(data, deps.config, 100013)) {
        const dz = dazhenView(data, deps);
        for (const t of dz.types) {
          const tNext = t.next;
          if (tNext && tNext.baseAffordable) lines.push("大阵·" + t.name + "：" + t.lv + " 级 → " + tNext.lv + " 级");
        }
      }
      return lines;
    });
  }
  if (counts.gongfaUp > 0) {
    out.gongfa = safeList(() => {
      const lines: string[] = [];
      for (const g of gongfaPool(data, deps)) {
        if (g.locked) continue;
        const rows = gongfaUpRows(deps.config, g.id);
        if (rows.length === 0) continue;
        if (!rows[num(g.lv)]) continue;
        const next = rows[num(g.lv)];
        const cost = next ? parseCost(next.need) : null;
        if (cost && !checkConst(data, cost)) continue;
        // 功法名在升级表行上（lz_gong 只有 kind/guard_id/type/lv）；通用池功法名一律取首行。
        const first = rows[0] as unknown as Record<string, unknown> | undefined;
        const name = typeof first?.name === "string" && first.name !== "" ? first.name : "#" + g.id;
        lines.push("功法「" + name + "」" + num(g.lv) + " 级 → " + (num(g.lv) + 1) + " 级");
      }
      // 可升功法可能几十门，明细只列前 6 条并标总数，避免刷屏。
      if (lines.length > 6) return [...lines.slice(0, 6), "等共 " + lines.length + " 门功法可升级"];
      return lines;
    });
  }
  return out;
}

export function todoItems(counts: BadgeCounts, details: Partial<Record<string, string[]>> = {}): TodoItem[] {
  const out: TodoItem[] = [];
  const push = (key: string, label: string, count: number, windowId: string, tone: TodoItem["tone"]): void => {
    const list = details[key];
    if (count > 0) out.push({ key, label, count, windowId, tone, ...(list && list.length > 0 ? { details: list } : {}) });
  };
  push("qiandao", "今日可签到", counts.qiandao, "qiandao.panel", "success");
  push("chengjiu", "成就可领取", counts.chengjiu, "chengjiu.panel", "success");
  push("mail", "未读邮件（含附件）", counts.mail, "youjian.panel", "info");
  push("lilian", "历练已归来待结算", counts.lilianBack, "lilian.panel", "warn");
  push("estate", "产业有空岗", counts.estateFree, "economy.estate", "warn");
  push("baowu", "高品宝物可装配", counts.baowuSpare, "baowu.baowu", "info");
  push(
    "promote",
    "可免费晋升三师",
    counts.danUp + counts.qiUp + counts.fuUp,
    counts.danUp > 0 ? "liandan.pool" : counts.qiUp > 0 ? "baowu.lianqi" : "zhifu.pool",
    "success",
  );
  push("facility", "地脉 / 灵纹 / 大阵可升级", counts.dimaiUp + counts.lingwenUp + counts.dazhenUp, "facility.dimai", "info");
  push("gongfa", "功法可升级", counts.gongfaUp, "cultivation.gongfa", "info");
  push("faction", "家族志向待定", counts.faction, "family.faction", "warn");
  push("crisis", "百年大劫待应对", counts.crisis, "family.crisis", "warn");
  return out;
}
