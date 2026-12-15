import type { GameConfig } from "../../core/configRuntime.js";
import type { GlyphName } from "../components/index.js";
import { guideAnchorForWindow } from "./guideAnchors.js";
import { entryAvailability } from "./unlock.js";
import type { WindowDescriptor } from "./types.js";

/**
 * 导航归一（V2 §1.1）：底部固定 5 个一级域 + 顶栏「消息/福利」聚合页签。
 *
 * - 底栏不再有「更多」抽屉：每个域点开即进入该域第一个已解锁子系统，域内用顶部 Tabs 切换子系统；
 * - 域内子系统按注册表 id 显式登记（不按 group 猜），顺序即页签顺序；
 * - 远期未解锁项（剩余 > FAR_LOCK_MONTHS）不在页签里平铺，只留一条「下一个即将解锁」预告（V2 §3.2）。
 */

/** 底部一级域。 */
export type DomainKey = "family" | "cultivation" | "industry" | "vault" | "world";

/** 顶栏「消息/福利」聚合入口（不是底部域，但共用同一套页签条）。 */
export const WELFARE_KEY = "welfare";

export type NavKey = DomainKey | typeof WELFARE_KEY;

export interface DomainDef {
  key: NavKey;
  label: string;
  glyph: GlyphName;
  /** 域内子系统窗口 id，按页签顺序。 */
  windowIds: readonly string[];
}

export const DOMAINS: readonly DomainDef[] = [
  {
    key: "family",
    label: "家族",
    glyph: "user",
    // V2.1 §4：家族编年史是只读子页签（无 entry，始终可见）。
    // 第 4 批 R20：家族志向排在「评价」之后（第 30 年前入口隐藏）；R19：百年大劫在其后（第 70 年前隐藏）。
    windowIds: ["roster.memberDetail", "roster.rename", "economy.totem", "economy.prestige", "family.faction", "family.crisis", "paiming.panel", "family.chronicle"],
  },
  {
    key: "cultivation",
    label: "修炼",
    glyph: "star",
    windowIds: ["cultivation.gongfa", "cultivation.peak", "facility.dimai", "facility.lingwen", "facility.dazhen"],
  },
  {
    key: "industry",
    label: "产业",
    glyph: "bag",
    windowIds: ["economy.estate", "liandan.pool", "baowu.lianqi", "zhifu.pool"],
  },
  {
    key: "vault",
    label: "宝库",
    glyph: "bag",
    windowIds: ["baowu.baowu", "economy.kufang", "economy.resource", "qiankun.panel"],
  },
  {
    key: "world",
    label: "外界",
    glyph: "star",
    windowIds: ["duishou.panel", "lilian.panel", "wubi.panel", "zudi.panel"],
  },
];

/** 顶栏「消息/福利」：邮件 / 签到 / 成就三页签（V2 §1.1）。 */
export const WELFARE_DOMAIN: DomainDef = {
  key: WELFARE_KEY,
  label: "消息",
  glyph: "info",
  windowIds: ["youjian.panel", "qiandao.panel", "chengjiu.panel"],
};

/** 远期功能渐进隐藏阈值：剩余超过 60 个月（5 年）的未解锁子系统不进页签。 */
export const FAR_LOCK_MONTHS = 60;

export interface DomainEntry {
  windowId: string;
  label: string;
  descriptor: WindowDescriptor;
  /** 解锁判定后仍可见（type=2 未解锁 / minMonths 未到期会隐藏）。 */
  visible: boolean;
  locked: boolean;
  /** 距离解锁还差多少个月（已解锁为 0）。 */
  remain: number;
  /** 引导锚点（feature-xxx），无则 undefined。 */
  anchor?: string;
}

export function domainOfWindow(windowId: string): DomainDef | null {
  for (const def of DOMAINS) {
    if (def.windowIds.includes(windowId)) return def;
  }
  if (WELFARE_DOMAIN.windowIds.includes(windowId)) return WELFARE_DOMAIN;
  return null;
}

/**
 * 解析某个域（或福利页签）的子系统入口。
 * 没有 entry 的窗口（如资源明细）视为始终开放；其余走 unlock.entryAvailability。
 */
export function resolveDomainEntries(
  def: DomainDef,
  descriptorsById: ReadonlyMap<string, WindowDescriptor>,
  months: number,
  config: GameConfig,
): DomainEntry[] {
  const out: DomainEntry[] = [];
  for (const windowId of def.windowIds) {
    const descriptor = descriptorsById.get(windowId);
    if (!descriptor) continue;
    const entry = descriptor.entry;
    if (!entry) {
      out.push({ windowId, label: descriptor.title, descriptor, visible: true, locked: false, remain: 0, anchor: guideAnchorForWindow(windowId) });
      continue;
    }
    const avail = entryAvailability(entry, months, config);
    out.push({
      windowId,
      label: entry.label,
      descriptor,
      visible: avail.visible,
      locked: avail.locked,
      remain: avail.remain,
      anchor: guideAnchorForWindow(windowId),
    });
  }
  return out;
}

/** 域内第一个「可见且已解锁」的子系统（底部域按钮的默认落点）。 */
export function firstOpenEntry(entries: readonly DomainEntry[]): DomainEntry | null {
  return entries.find((e) => e.visible && !e.locked) ?? null;
}

export interface DomainTabView {
  tabs: DomainEntry[];
  /** 下一个即将解锁的子系统（页签里不展示，只给预告条）。 */
  next: DomainEntry | null;
}

/**
 * 页签可见性（V2 §3.2）：
 * - 已解锁的全部进页签；
 * - 未解锁但剩余 ≤ FAR_LOCK_MONTHS 的进页签（灰显 + 可读条件）；
 * - 更远期的只留「下一个即将解锁」预告条（剩余最小的那一个）。
 */
export function splitDomainTabs(entries: readonly DomainEntry[]): DomainTabView {
  const visible = entries.filter((e) => e.visible);
  const tabs = visible.filter((e) => !e.locked || e.remain <= FAR_LOCK_MONTHS);
  const far = visible.filter((e) => e.locked && e.remain > FAR_LOCK_MONTHS).sort((a, b) => a.remain - b.remain);
  return { tabs, next: far[0] ?? null };
}

/**
 * 整域都未解锁时，底栏点该域给出的「最早解锁」预告项：
 * 在全部可见且锁定的子系统里取剩余月数最小者（含剩余 ≤ FAR_LOCK_MONTHS 的页签项与远期项），
 * 而不是只看远期预告条——否则近在眼前的子系统会被更晚的远期项抢走文案。
 */
export function nextLockedEntry(entries: readonly DomainEntry[]): DomainEntry | null {
  let best: DomainEntry | null = null;
  for (const e of entries) {
    if (!e.visible || !e.locked) continue;
    if (!best || e.remain < best.remain) best = e;
  }
  return best;
}

/** 总月数 → 可读解锁条件：按月折成年，不足一年按一年计。 */
export function unlockConditionText(remain: number): string {
  const years = Math.max(1, Math.ceil(remain / 12));
  return "约 " + years + " 年后开启";
}

/**
 * 引导锚点 → 该锚点所属域（供壳层在锚点不在 DOM 时自动打开对应域）。
 * 未命中返回 null（例如窗内按钮锚点）。
 */
export function domainKeyForAnchor(anchor: string | null | undefined): NavKey | null {
  if (!anchor) return null;
  for (const def of [...DOMAINS, WELFARE_DOMAIN]) {
    for (const windowId of def.windowIds) {
      if (guideAnchorForWindow(windowId) === anchor) return def.key;
    }
  }
  return null;
}

/** 锚点 → 承载它的子系统窗口 id。 */
export function windowIdForAnchor(anchor: string | null | undefined): string | null {
  if (!anchor) return null;
  for (const def of [...DOMAINS, WELFARE_DOMAIN]) {
    for (const windowId of def.windowIds) {
      if (guideAnchorForWindow(windowId) === anchor) return windowId;
    }
  }
  return null;
}

/**
 * 新功能开放弹窗的入口指引（体验打磨第 18 批）：
 * - 时间加速（100010）不是页签入口而是顶栏时间条上的「加速」按钮；
 * - 其余按窗口 entry.openId 找到注册窗口，再由 domainOfWindow 给出「域 → 页签」：
 *   消息域写「顶栏「消息」→ xx」，底部五域写「底栏「域」→ 页签」；
 * - 找不到返回空串（由窗口回落为通用说明）。
 */
export function featureWhereText(openId: number, windows: readonly WindowDescriptor[]): string {
  if (openId === 100010) return "顶栏时间条「加速」按钮";
  const win = windows.find((w) => w.entry?.openId === openId);
  if (!win || !win.entry) return "";
  const label = win.entry.label;
  const domain = domainOfWindow(win.id);
  if (!domain) return "「" + label + "」";
  if (domain.key === WELFARE_KEY) return "顶栏「消息」→ " + label;
  return "底栏「" + domain.label + "」→ " + label;
}

