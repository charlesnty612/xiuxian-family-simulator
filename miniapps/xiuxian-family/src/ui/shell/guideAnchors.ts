/**
 * 功能栏入口 → 引导锚点（data-guide-id）。
 *
 * G 的 GUIDE_TARGETS 用「feature-xxx」表示功能栏图标（WYingdao 圈选 node_down/Layout/spr_*），
 * 但本仓注册表 id 是「cultivation.gongfa / cultivation.peak / baowu.baowu / economy.totem /
 * economy.prestige」，语义对不上字面，故在此显式映射；未列出的入口不加锚点。
 */
const ANCHORS_BY_WINDOW_ID: Readonly<Record<string, string>> = {
  "cultivation.gongfa": "feature-gongfa",
  "cultivation.peak": "feature-xianfeng",
  "baowu.baowu": "feature-baowu",
  "economy.totem": "feature-totem",
  "economy.prestige": "feature-prestige",
};

export function guideAnchorForWindow(windowId: string): string | undefined {
  return ANCHORS_BY_WINDOW_ID[windowId];
}

export const GUIDE_ANCHOR_PAIRS: ReadonlyArray<readonly [string, string]> = Object.entries(
  ANCHORS_BY_WINDOW_ID,
);
