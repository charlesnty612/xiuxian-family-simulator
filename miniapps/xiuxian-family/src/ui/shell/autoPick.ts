/**
 * 事件自动选择（V2.2）：轮换掉「每个抉择事件都要点一下」的打断感。
 *
 * 只在**展示层**生效：结算仍然走会话注入的 `payload.onApply`（与事件弹窗同一条
 * `applyEventOption` 路径），本模块只回答两件事——「这一屏该选哪一项」与「把多步链跑完」。
 * 任何一步没真正落盘（例如资源不足）就把结果交回主界面，由它照常弹窗让玩家改选。
 *
 * 选择规则（顺序固定，便于解释与测试）：
 * 1. 自动型包（`requiresPlayerChoice=false`）与无选项包不参与，返回 null；
 * 2. 可用选项带 `applySpec.autoLeave`（奇物商人买过 1 件后的离店档）时优先选它，自动/Bot 买 1 件即收手；
 * 3. 缘分相遇包带 `details.correct`（1/2）时优先选正确选项（`meet:1` / `meet:2`）；
 * 4. 其余取第一个「可点且非婉拒」的选项（婉拒 = `applySpec.decline`：不予理会 / 暂缓 / 离开）；
 * 5. 全是婉拒档时取第一个可点项（开着自动选择就是不想被问），全被禁用才返回 null。
 */
import type { ApplyEventResult, EventPacket } from "../../core/events/types.js";
import { GUIDE_COMPLETE, GUIDE_GROUP1_DONE } from "../guide/index.js";
import type { FeedItemInput } from "./feedStore.js";

/** 多步链的安全上限（相遇→婚礼→结算最长 3 步，留冗余；防止结算器意外自循环）。 */
export const AUTO_PICK_MAX_STEPS = 6;

interface PacketLike {
  type?: unknown;
  kind?: unknown;
  roleIds?: unknown;
  payload?: unknown;
}

interface OptionLike {
  id: string;
  label?: unknown;
  disabled?: unknown;
  applySpec?: unknown;
}

function payloadOf(packet: PacketLike | null | undefined): Record<string, unknown> | null {
  const p = packet?.payload;
  if (!p || typeof p !== "object") return null;
  return p as Record<string, unknown>;
}

/** 本包的选项（只留 id 为非空字符串的项；形状不符的一律忽略）。 */
export function optionsOf(packet: PacketLike | null | undefined): OptionLike[] {
  const raw = payloadOf(packet)?.options;
  if (!Array.isArray(raw)) return [];
  const out: OptionLike[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const id = (item as { id?: unknown }).id;
    if (typeof id !== "string" || id === "") continue;
    out.push(item as OptionLike);
  }
  return out;
}

/** 婉拒 / 放弃档（结算器读 `applySpec.decline`，与事件窗口判定婉拒同一口径）。 */
export function isDeclineOption(option: OptionLike | null | undefined): boolean {
  const spec = option?.applySpec;
  if (!spec || typeof spec !== "object") return false;
  return (spec as { decline?: unknown }).decline === true;
}

/** 买后收手档：奇物商人逐件链的离店选项带 `applySpec.autoLeave = true`。 */
function isAutoLeaveOption(option: OptionLike | null | undefined): boolean {
  const spec = option?.applySpec;
  if (!spec || typeof spec !== "object") return false;
  return (spec as { autoLeave?: unknown }).autoLeave === true;
}

/** 本包可用选项里的 autoLeave 档 id（供 Bot/idle 策略与测试共用）；没有或全禁用时返回 null。 */
export function autoLeaveOptionId(packet: PacketLike | null | undefined): string | null {
  const usable = optionsOf(packet).filter((o) => o.disabled !== true);
  const leave = usable.find((o) => isAutoLeaveOption(o));
  return leave ? leave.id : null;
}

/**
 * 本屏该自动选哪一项；null＝不自动选（自动型包 / 无选项 / 全被禁用）。
 * 纯函数：只看包形状，不读存档、不读偏好、不碰时钟。
 */
export function autoChoiceId(packet: PacketLike | null | undefined): string | null {
  const payload = payloadOf(packet);
  if (!payload) return null;
  if (payload.requiresPlayerChoice === false) return null;
  const options = optionsOf(packet);
  const usable = options.filter((o) => o.disabled !== true);
  if (usable.length === 0) return null;
  // 买后收手（奇物商人逐件链）：优先选带 autoLeave 的离店档，保持「自动只买 1 件」的节奏。
  const leave = usable.find((o) => isAutoLeaveOption(o));
  if (leave) return leave.id;
  // 缘分相遇包带正确答案（details.correct 1/2）：优先按正确答案选，别把好姻缘自动推掉。
  const details = payload.details;
  const correct = details && typeof details === "object" ? (details as { correct?: unknown }).correct : undefined;
  if (correct === 1 || correct === 2) {
    const wanted = "meet:" + correct;
    const hit = usable.find((o) => o.id === wanted);
    if (hit) return hit.id;
  }
  const gainful = usable.find((o) => !isDeclineOption(o));
  return (gainful ?? usable[0]).id;
}

/** 包自带直开窗（天降神物等）：本来就不走通用事件弹窗，不在此列。 */
export function packetOpensWindow(packet: PacketLike | null | undefined): boolean {
  const target = payloadOf(packet)?.openWindow;
  return typeof target === "string" && target !== "";
}

/**
 * 引导门禁：只挡「引导真的要玩家亲手点的那两个事件包」，其余一概不挡。
 *
 * 口径来自 `guide/index.ts` 的 GUIDE_STEPS 实际绑定：
 * - 组1（开局 13 步）未走完（guideId<1000）→ 全部不自动：组1 里就有「点时间条」「关事件窗」这类动作；
 * - 组2 缘分（step1 圈 event-marriage-choice、step2 圈婚礼档）→ 事件 type 1 在 yindao2 未收口时交给玩家；
 * - 组4 孕育（step1 圈 linggen-strengthen）→ 事件 type 3 在 yindao4 未收口时交给玩家；
 * - 组3 宝物 / 组5 图腾 / 组6 评价都只圈窗口里的按钮，不碰事件选项，所以它们的进度**不影响**自动选择
 *   （未触发时进度就是 0，按「全部收口才生效」会让功能对中期存档长期失效）。
 * 只读存档，不改任何字段。
 */
export function guideGroupDone(data: unknown, field: string): boolean {
  if (!data || typeof data !== "object") return false;
  const yindao = (data as { yindao?: unknown }).yindao;
  if (!yindao || typeof yindao !== "object") return false;
  const v = Number((yindao as Record<string, unknown>)[field]);
  return Number.isFinite(v) && v >= GUIDE_COMPLETE;
}

/** 开局引导（组1）是否走完：guideId≥1000。 */
export function openingGuideSettled(data: unknown): boolean {
  if (!data || typeof data !== "object") return false;
  const config = (data as { config?: unknown }).config;
  if (!config || typeof config !== "object") return false;
  const guideId = Number((config as { guideId?: unknown }).guideId);
  return Number.isFinite(guideId) && guideId >= GUIDE_GROUP1_DONE;
}

/** 本包是否被引导占用（要被玩家自己点）。纯函数。 */
export function blockedByGuide(packet: PacketLike | null | undefined, data: unknown): boolean {
  if (!openingGuideSettled(data)) return true;
  const type = packet?.type;
  if (type === 1) return !guideGroupDone(data, "yindao2");
  if (type === 3) return !guideGroupDone(data, "yindao4");
  return false;
}

export interface AutoPickGate {
  /** 偏好开关（设置窗 / 事件窗里的「自动选择」）。 */
  enabled: boolean;
  /** 存档（只读）：用于判断这包是不是引导要点的。 */
  data: unknown;
}

/** 本包是否交给自动选择（纯函数）。 */
export function shouldAutoPick(packet: PacketLike | null | undefined, gate: AutoPickGate): boolean {
  if (!gate.enabled) return false;
  if (packetOpensWindow(packet)) return false;
  if (blockedByGuide(packet, gate.data)) return false;
  return autoChoiceId(packet) !== null;
}

export interface AutoPickOutcome {
  /** 整条链都按规则落定（true 时主界面不再弹窗）。 */
  ok: boolean;
  /** 结算器抛错（调用方负责回退到弹窗，并把错误写进 console）。 */
  failed: boolean;
  /** 实际执行的步数。 */
  steps: number;
  /** 依次选中的选项 id / 名称（动态流文案用）。 */
  optionIds: string[];
  optionLabels: string[];
  /** 最后一次结算的文案（未落定时也带回，便于留下痕迹）。 */
  text: string;
  /** 停止时的包（多步链最后一步之后的包）。 */
  packet: EventPacket;
  error?: unknown;
}

function settledByResult(result: ApplyEventResult): boolean {
  // `wrote` 缺省时按 ok 判断（与事件窗口 wasExecuted 的口径一致）。
  if (result.wrote === true) return true;
  if (result.wrote === false) return false;
  return result.ok === true;
}

/**
 * 按规则把一屏（或多步链）跑完。
 *
 * `apply` 必须是会话注入的结算器（`payload.onApply`）；中途任何一步抛错、没写盘、
 * 或规则给不出选项，都立刻停下并把 ok=false 交回调用方——宁可弹窗问人，也不硬往下猜。
 */
export function runAutoPick(
  packet: EventPacket,
  apply: (packet: EventPacket, optionId: string) => ApplyEventResult,
  opts: { maxSteps?: number } = {},
): AutoPickOutcome {
  const maxSteps = Math.max(1, Math.floor(opts.maxSteps ?? AUTO_PICK_MAX_STEPS));
  const optionIds: string[] = [];
  const optionLabels: string[] = [];
  let current: EventPacket = packet;
  let text = "";
  for (let step = 0; step < maxSteps; step += 1) {
    const optionId = autoChoiceId(current);
    if (optionId === null) break;
    const option = optionsOf(current).find((o) => o.id === optionId) ?? null;
    let result: ApplyEventResult;
    try {
      result = apply(current, optionId);
    } catch (error) {
      return { ok: false, failed: true, steps: optionIds.length, optionIds, optionLabels, text, packet: current, error };
    }
    optionIds.push(optionId);
    optionLabels.push(typeof option?.label === "string" ? option.label : optionId);
    text = typeof result.text === "string" ? result.text : text;
    // 与事件窗 eventStepView 同口径：先认「还有下一步」，再判落定。
    // 多步事件的中间步（相遇选对 → 婚礼、祈求根基 → 再选）按契约「中间步不写盘」，
    // 返回的是 ok=true/next=true 且不带 wrote；若先判写盘会把整条链误判成没落定。
    const nextPacket = result.packet;
    const nextHasOptions = !!nextPacket && optionsOf(nextPacket).length > 0 && payloadOf(nextPacket)?.requiresPlayerChoice !== false;
    if (result.next === true && nextHasOptions) {
      current = nextPacket as EventPacket;
      continue;
    }
    if (!settledByResult(result)) {
      // 停在这一屏：调用方用它开弹窗（这一屏还没进幂等闸，玩家可以换档重试）。
      return { ok: false, failed: false, steps: optionIds.length, optionIds, optionLabels, text, packet: current };
    }
    return { ok: true, failed: false, steps: optionIds.length, optionIds, optionLabels, text, packet: nextPacket ?? current };
  }
  if (optionIds.length === 0) {
    return { ok: false, failed: false, steps: 0, optionIds, optionLabels, text, packet };
  }
  // 到上限仍在推进：视为未收口，交回弹窗（不假设还能继续自动选）。
  return { ok: false, failed: false, steps: optionIds.length, optionIds, optionLabels, text, packet: current };
}

function firstLine(text: unknown): string {
  if (typeof text !== "string") return "";
  const line = text.split("\n").map((s) => s.trim()).find((s) => s.length > 0);
  return line ?? "";
}

/**
 * 自动选择后的动态流条目：标题 + 选中档位 + 一句结果，关联首名涉事族人。
 * 没有任何可读文案时返回 null（宁可不写，也不写空行）。
 */
export function autoPickFeedItem(
  packet: EventPacket,
  outcome: Pick<AutoPickOutcome, "text" | "optionLabels">,
  date: { year: number; month: number; day: number },
): FeedItemInput | null {
  const payload = payloadOf(packet);
  if (!payload) return null;
  const title = typeof payload.title === "string" ? payload.title.trim() : "";
  if (title === "") return null;
  const picked = outcome.optionLabels.length > 0 ? outcome.optionLabels[outcome.optionLabels.length - 1] : "";
  const detail = firstLine(outcome.text) || firstLine(payload.successText) || firstLine(payload.failureText);
  const head = "自动选择·" + title + (picked ? "（" + picked + "）" : "");
  const roleIds = Array.isArray(packet.roleIds) ? packet.roleIds : [];
  const roleId = roleIds.find((id): id is number => typeof id === "number" && Number.isFinite(id) && id > 0);
  return {
    kind: "event",
    tone: "ink",
    text: detail ? head + "：" + detail : head,
    windowId: roleId !== undefined ? "roster.memberDetail" : undefined,
    roleId,
    year: date.year,
    month: date.month,
    day: date.day,
  };
}
