/**
 * 窗口关闭钮的引导锚点（UI/UX 改造 · 基座）
 *
 * 背景：`UI-UX改造规范.md` §5 要求「标题条与关闭钮由外壳统一渲染，窗口内容不得重复」。
 * 改造前，`gongfa-close` / `xianfeng-close` / `baowu-assign-close` / `totem-close` /
 * `prestige-close` / `marriage-close` / `linggen-close` 这些 GUIDE_TARGETS 锚点是挂在
 * 各窗口自己画的那个「关闭」按钮上的；窗口内容不再画关闭钮之后，锚点必须由外壳关闭钮补回，
 * 否则 `guide/index.ts` 里「关闭窗口」这几步会找不到目标而退化成屏幕中央气泡。
 *
 * 口径：只映射已存在于 `src/ui/guide/index.ts` GUIDE_TARGETS 的锚点名，一个都不新增；
 * 拿不到锚点时返回 undefined（关闭钮照常渲染，只是没有引导锚点）。
 * 纯函数，不读存档、不碰 DOM。
 */

const CLOSE_ANCHOR_BY_WINDOW: Readonly<Record<string, string>> = {
  "cultivation.gongfa": "gongfa-close",
  "cultivation.peak": "xianfeng-close",
  "baowu.baowu": "baowu-assign-close",
  "economy.totem": "totem-close",
  "economy.prestige": "prestige-close",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** 事件包阶段（领域线在 payload.details.stage 标注）：只用于引导锚点，不改结算。 */
function stageOf(packet: unknown): string {
  if (!isRecord(packet)) return "";
  const inner = isRecord(packet.payload) ? packet.payload : undefined;
  const details = inner && isRecord(inner.details) ? inner.details : undefined;
  const stage = details?.stage;
  return typeof stage === "string" ? stage : "";
}

/**
 * 给定窗口 id 与打开时的 payload，返回外壳关闭钮应挂的 data-guide-id。
 * 事件弹窗按包类型/阶段区分（与改造前 EventWindow 的 guideAnchorOf(packet,"close") 口径一致）。
 */
export function closeAnchorFor(windowId: string, payload: unknown): string | undefined {
  const fixed = CLOSE_ANCHOR_BY_WINDOW[windowId];
  if (fixed) return fixed;
  if (windowId !== "events.popup" || !isRecord(payload)) return undefined;
  if (payload.type === 3) return "linggen-close";
  if (payload.type !== 1) return undefined;
  return stageOf(payload) === "wedding" ? "marriage-close" : undefined;
}
