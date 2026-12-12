/**
 * 资源显示名的唯一来源（全仓单点）。
 *
 * 依据（APK 反编译原文，只读）：
 * - `APK分析中间产物/modules/XXSJSonStr.ts` 的
 *   `xxGoldStrgt(s){return["","灵石","仙晶","推演点","神源","黑曜宝玉"][s]||""}`
 *   —— 1 灵石 2 仙晶 3 推演点 4 神源 5 黑曜宝玉。
 * - `APK分析中间产物/modules/XXSJUncleFather.ts` 的 `useConst` 失败日志同样是
 *   「灵石不足」「元宝不足（type2）」「推演点不足」「神源不足」「黑曜宝玉不足」。
 * - 全仓原文 modules/ 目录检索「金币」「大阵宝玉」命中 0 处：这两个词不是原作用词，
 *   是本移植早期自造的别名，故统一按原文用词（与顶部资源条同名）。
 *
 * 分层：本文件位于 core，不 import 任何 ui；ui/shell/resources.ts 反向 re-export 这个名字，
 * 事件消耗文案（events/helpers.ts）、库房（propStore.ts）、评价与资源说明窗都取同一张表。
 */
export const RESOURCE_LABELS: Record<number, string> = {
  1: "灵石",
  2: "仙晶",
  3: "推演点",
  4: "神源",
  5: "黑曜宝玉",
};

/** 资源类型 → 显示名（未知类型回落「资源N」，与原作 xxGoldStrgt 的 `||""` 语义对齐为可读占位）。 */
export function resourceLabel(type: number): string {
  return RESOURCE_LABELS[type] ?? "资源" + type;
}
