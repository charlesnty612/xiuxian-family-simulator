/**
 * 引导锚点 → 所在窗口（体验打磨第 55 批）。
 * 与 shell/guideAnchors.ts（功能栏入口 feature-* → 窗口）互补：这里列「窗口内部」锚点
 * （正文按钮/关闭钮）。玩家只按「下一步」没跟着切页签/关窗时，宿主据此把对应窗口切回前台，
 * 保证圈选指得到。事件弹窗锚点由事件队列驱动，不在此表；主屏锚点 time-toggle 用 isShellTargetAnchor。
 */
const WINDOW_BY_ANCHOR: Readonly<Record<string, string>> = {
  "gongfa-member-select": "cultivation.gongfa",
  "gongfa-close": "cultivation.gongfa",
  "xianfeng-window": "cultivation.peak",
  "xianfeng-auto": "cultivation.peak",
  "xianfeng-close": "cultivation.peak",
  "baowu-auto-assign": "baowu.baowu",
  "baowu-assign-close": "baowu.baowu",
  "totem-qiwu-sacrifice": "economy.totem",
  "totem-close": "economy.totem",
  "prestige-promote": "economy.prestige",
  "prestige-close": "economy.prestige",
};

/** 窗口内部锚点 → 承载该锚点的窗口 id；未登记（含空值）返回 null。 */
export function windowIdForTargetAnchor(anchor: string | null | undefined): string | null {
  if (!anchor) return null;
  return Object.prototype.hasOwnProperty.call(WINDOW_BY_ANCHOR, anchor) ? (WINDOW_BY_ANCHOR[anchor] ?? null) : null;
}

/** 主屏（时间条）锚点；被域窗口盖住时宿主收起栈顶域窗口露出它。 */
export const SHELL_TARGET_ANCHOR = "time-toggle";

/** 锚点是否为主屏时间条锚点。 */
export function isShellTargetAnchor(anchor: string | null | undefined): boolean {
  return anchor === SHELL_TARGET_ANCHOR;
}

/** 事件弹窗驱动锚点（由事件队列/窗口上下文门控，不参与自动开窗）。 */
export const EVENT_POPUP_TARGET_ANCHORS: readonly string[] = [
  "event-marriage-choice",
  "marriage-hold",
  "marriage-close",
  "linggen-strengthen",
  "linggen-close",
];
