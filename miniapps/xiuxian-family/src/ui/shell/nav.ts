import type { GlyphName } from "../components/index.js";
import type { WindowDescriptor, WindowEntry, WindowGroup } from "./types.js";
import { WINDOW_GROUPS } from "./registry.js";

/**
 * 底部主栏槽位优先级表（改造规范 §7.2）。
 *
 * 主栏固定 4 个高频直出槽：成员 / 功法 / 产业 / 对手；第 5 槽是「更多」，
 * 点开竖排单列抽屉，收纳其余全部可见入口（含未解锁灰显项）。
 * 槽位只取「已解锁」的入口；未解锁的高频入口不进主栏，留在抽屉里并写可读解锁条件。
 */

export type MainSlotKey = "member" | "gongfa" | "estate" | "rival" | "more";

export interface MainSlotDef {
  key: MainSlotKey;
  /** 槽位展示名（更多槽由 FeatureBar 固定写「更多」）。 */
  label: string;
  group: WindowGroup;
  match: (entry: WindowEntry) => boolean;
}

/** 主栏槽位顺序：成员 → 功法 → 产业 → 对手。 */
export const MAIN_SLOTS: readonly MainSlotDef[] = [
  { key: "member", label: "成员", group: "成员", match: (e) => e.label === "成员" },
  { key: "gongfa", label: "功法", group: "修炼", match: (e) => e.label === "功法" },
  { key: "estate", label: "产业", group: "经营", match: (e) => e.label === "产业" },
  { key: "rival", label: "对手", group: "对外", match: (e) => e.label === "对手" },
];

/** 抽屉分组顺序：修炼 / 经营 / 对外 / 装备 / 成员 / 系统。 */
export const DRAWER_GROUPS: readonly WindowGroup[] = WINDOW_GROUPS;

/** 归一后的功能入口（与注册表 entry 一一对应，可用性由 unlock 层判定）。 */
export interface ResolvedNavEntry {
  descriptor: WindowDescriptor;
  group: WindowGroup;
  label: string;
  order: number;
  locked: boolean;
  remain: number;
}

/** 入口是否命中某个主栏槽位（组 + 标签双匹配）。 */
export function matchesSlot(def: MainSlotDef, entry: WindowEntry): boolean {
  return entry.group === def.group && def.match(entry);
}

/**
 * 把入口分到主栏槽位与抽屉。
 * - 主栏：每个槽位取第一条「已解锁且可见」的入口；
 * - 抽屉：其余可见入口按 DRAWER_GROUPS 分组，未解锁项保留并灰显。
 */
export function splitNav(
  entries: readonly ResolvedNavEntry[],
): { main: Array<{ def: MainSlotDef; entry: ResolvedNavEntry }>; drawer: Array<{ group: WindowGroup; list: ResolvedNavEntry[] }> } {
  const main: Array<{ def: MainSlotDef; entry: ResolvedNavEntry }> = [];
  const usedIds = new Set<string>();
  for (const def of MAIN_SLOTS) {
    const entry = entries.find((e) => !e.locked && e.descriptor.entry && matchesSlot(def, e.descriptor.entry));
    if (entry) {
      main.push({ def, entry });
      usedIds.add(entry.descriptor.id);
    }
  }
  const drawer = DRAWER_GROUPS.map((group) => ({
    group,
    list: entries.filter((e) => !usedIds.has(e.descriptor.id) && e.group === group),
  })).filter((g) => g.list.length > 0);
  return { main, drawer };
}

/**
 * 无 openId 入口的语义图标映射（实机验收 P1-5）：
 * 从统一线性图标里按标签选最贴切的一个，不全部用星标兜底。未命中走 empty 占位。
 */
const LABEL_GLYPH: Record<string, GlyphName> = {
  成员: "user",
  改名: "refresh",
  功法: "star",
  仙峰: "star",
  宝物: "bag",
  产业: "bag",
  图腾: "filter",
  评价: "info",
  库房: "bag",
  邮件: "info",
  设置: "settings",
  帮助: "info",
  乾坤宝箱: "bag",
  福利: "star",
};

/** 入口标签 → 兜底线性图标；未登记标签返回 empty。 */
export function glyphForLabel(label: string): GlyphName {
  return LABEL_GLYPH[label] ?? "empty";
}
