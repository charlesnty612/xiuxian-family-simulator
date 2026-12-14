import type { FeedItemInput } from "./feedStore.js";

/**
 * 普通事件静默化（V2.1 §1）：只影响**展示**——是否弹窗，不碰任何结算。
 *
 * 口径（与 `core/events` 的契约对齐）：
 * - 只有 `payload.requiresPlayerChoice === false` 的自动型包才可静默：这类包在事件处理器阶段
 *   就已经落盘（见 `EventWindow.wasExecuted` 的注释），弹窗只是播报，静默不会漏结算；
 * - 需要玩家抉择的包（`requiresPlayerChoice !== false`）一律照常弹窗暂停——重要抉择不静默；
 * - 带 `payload.openWindow` 的包（天降神物直开窗）不静默：它本来就要开自己的窗口；
 * - 关键高光包不静默：印记觉醒（type 7，每年 6/6 一次）仍弹窗。
 *
 * 静默后写入 `EventFeed` 一条动态，玩家可在主屏看到发生了什么。
 */

/** 仍要弹窗的自动型事件类型（关键高光，不静默）。 */
export const KEY_EVENT_TYPES: readonly number[] = [7];

export interface SilenceCandidate {
  type: number;
  kind?: number;
  roleIds?: number[];
  payload?: unknown;
}

export interface SilencePrefs {
  silentEvents: boolean;
}

function payloadOf(packet: SilenceCandidate | null | undefined): Record<string, unknown> | null {
  const p = packet?.payload;
  if (!p || typeof p !== "object") return null;
  return p as Record<string, unknown>;
}

/** 自动型包（处理器阶段已落盘，弹窗仅播报）。 */
export function isAutoPacket(packet: SilenceCandidate | null | undefined): boolean {
  return payloadOf(packet)?.requiresPlayerChoice === false;
}

/** 包自带直开窗（不走通用事件弹窗）。 */
export function hasOwnWindow(packet: SilenceCandidate | null | undefined): boolean {
  const target = payloadOf(packet)?.openWindow;
  return typeof target === "string" && target !== "";
}

/** 本包是否属于「静默后仍要弹窗」的关键事件。 */
export function isKeyEvent(packet: SilenceCandidate | null | undefined): boolean {
  if (!packet || typeof packet.type !== "number") return false;
  return KEY_EVENT_TYPES.includes(packet.type);
}

/** 是否静默本包（纯函数：只看包形状与偏好）。 */
export function shouldSilenceEvent(
  packet: SilenceCandidate | null | undefined,
  prefs: SilencePrefs,
): boolean {
  if (!prefs.silentEvents) return false;
  if (!isAutoPacket(packet)) return false;
  if (hasOwnWindow(packet)) return false;
  if (isKeyEvent(packet)) return false;
  return true;
}

function firstLine(text: unknown): string {
  if (typeof text !== "string") return "";
  const line = text.split("\n").map((s) => s.trim()).find((s) => s.length > 0);
  return line ?? "";
}

/**
 * 静默事件的动态流条目（纯函数）：标题 + 一句结果/正文，关联首名涉事族人。
 * 没有任何可读文案时返回 null（宁可不写，也不写空行）。
 */
export function silentFeedItem(
  packet: SilenceCandidate | null | undefined,
  date: { year: number; month: number; day: number },
): FeedItemInput | null {
  const payload = payloadOf(packet);
  if (!packet || !payload) return null;
  const title = typeof payload.title === "string" ? payload.title.trim() : "";
  if (title === "") return null;
  const detail = firstLine(payload.successText) || firstLine(payload.body);
  const roleId = Array.isArray(packet.roleIds)
    ? packet.roleIds.find((id): id is number => typeof id === "number" && Number.isFinite(id) && id > 0)
    : undefined;
  return {
    kind: "event",
    tone: "ink",
    text: detail ? title + "：" + detail : title,
    windowId: roleId !== undefined ? "roster.memberDetail" : undefined,
    roleId,
    year: date.year,
    month: date.month,
    day: date.day,
  };
}
