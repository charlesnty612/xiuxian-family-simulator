import type { EventOption, EventPacket } from "../../../core/events/types.js";
import { resourceLabel } from "../../../core/resourceLabels.js";
import { eventDetailLabel, eventTextLabel } from "./labels.js";

/**
 * 事件选项的「语义拆解」（显示层纯函数，不改事件包、不改任何结算）：
 *
 * 把原来硬拼成一长串的「动作文案：成功率 100% — 声势 +30（消耗 仙晶 100）」
 * 拆成：主行动作 + 成功率 + 资源消耗 + 收益/代价标签 + 备注，
 * 由窗口渲染成有层级的「水墨抉择卡」。
 */

export type ChoiceTone = "jade" | "cinnabar";

export interface ChoiceCost {
  type: number;
  amount: number;
  label: string;
}

export interface ChoiceMeta {
  /** 成功率（0–100）；文案里没写就是 null。 */
  rate: number | null;
  /** 成功率标签色：≥70 青玉、40–69 赭黄、<40 深绯。 */
  rateTone: "success" | "warn" | "danger";
  costs: ChoiceCost[];
  /** 收益 / 代价标签（声势 +30、天资 +7 之类）。 */
  gains: string[];
  /** 其它说明（去掉成功率与收益片段后剩下的可读文本）。 */
  notes: string[];
  /** 左侧竖条色：稳妥青玉、有风险或有代价朱砂。 */
  tone: ChoiceTone;
}

const RATE_RE = /成功率\s*[：:]?\s*(\d{1,3})\s*%/g;
const GAIN_RE = /^([^\d+\-−]{1,8})\s*([+\-−]\s*\d+(?:\.\d+)?)$/;
/** 备注里「只把一笔消耗再写一遍」的句式：需 70560 灵石 / 需 84 仙晶。 */
const COST_NOTE_RE = /^需\s*([\d,]+)\s*(\S{1,4})$/;

/** 把一段文案按「— / ； / ; / ，」拆成片段。 */
function segments(text: string): string[] {
  return text
    .split(/\s*[—–\-－]\s*|\s*[；;]\s*|\s*，\s*/)
    .map((s) => s.trim())
    .filter((s) => s !== "");
}

function takeRates(text: string): { rates: number[]; rest: string } {
  const rates: number[] = [];
  const rest = text.replace(RATE_RE, (_m, n: string) => {
    const v = Number(n);
    if (Number.isFinite(v)) rates.push(Math.max(0, Math.min(100, Math.round(v))));
    return "";
  });
  return { rates, rest };
}

function rateToneOf(rate: number): ChoiceMeta["rateTone"] {
  if (rate >= 70) return "success";
  if (rate >= 40) return "warn";
  return "danger";
}

/** 解析单个选项的语义元信息。 */
export function parseChoiceMeta(opt: EventOption): ChoiceMeta {
  const detailText = eventDetailLabel(opt.detail);
  const rewardText = eventDetailLabel(opt.rewardPreview);
  const raw = [detailText, rewardText].filter((t) => t !== "").join("；");

  const { rates, rest } = takeRates(raw);
  const rate = rates.length > 0 ? rates[0] : null;

  const costs: ChoiceCost[] = (opt.cost ?? [])
    .filter((c) => Number.isFinite(c.amount) && c.amount > 0)
    .map((c) => ({ type: c.type, amount: c.amount, label: c.label ?? resourceLabel(c.type) }));

  const gains: string[] = [];
  const notes: string[] = [];
  for (const seg of segments(rest)) {
    const cleaned = eventTextLabel(seg).trim();
    if (cleaned === "") continue;
    if (GAIN_RE.test(cleaned)) {
      gains.push(cleaned.replace(/\s+/g, " "));
      continue;
    }
    // 消耗签已经把这笔开销画出来了（「7.1万 灵石」），备注里同资源同数额的「需 70560 灵石」不再重复渲染；
    // 数额不同的备注是另一条条件（如门槛），照常保留。
    const costNote = cleaned.match(COST_NOTE_RE);
    if (costNote && costs.some((c) => c.label === costNote[2] && c.amount === Number(costNote[1].replace(/,/g, "")))) continue;
    notes.push(cleaned);
  }

  const decline = !!(opt.applySpec as { decline?: boolean } | undefined)?.decline;
  const risky = decline || (rate !== null && rate < 70) || costs.length > 0;
  return {
    rate,
    rateTone: rate === null ? "success" : rateToneOf(rate),
    costs,
    gains,
    notes,
    tone: risky ? "cinnabar" : "jade",
  };
}

export interface EventSeal {
  text: string;
  tone: "jade" | "gold" | "danger" | "info";
}

/** 事件类型印章（无图事件的水墨题头用）。 */
const EVENT_SEALS: Record<number, EventSeal> = {
  1: { text: "姻缘", tone: "gold" },
  3: { text: "孕育", tone: "gold" },
  12: { text: "姻缘", tone: "gold" },
  2: { text: "产业", tone: "info" },
  5: { text: "产业", tone: "info" },
  8: { text: "产业", tone: "info" },
  11: { text: "产业", tone: "info" },
  4: { text: "宝物", tone: "jade" },
  31: { text: "器道", tone: "info" },
  32: { text: "器道", tone: "info" },
  6: { text: "危机", tone: "danger" },
  16: { text: "危机", tone: "danger" },
  22: { text: "危机", tone: "danger" },
  7: { text: "族人", tone: "info" },
  19: { text: "族人", tone: "info" },
  9: { text: "机缘", tone: "jade" },
  10: { text: "机缘", tone: "jade" },
  13: { text: "机缘", tone: "jade" },
  27: { text: "机缘", tone: "jade" },
  20: { text: "推演", tone: "info" },
  21: { text: "仙路", tone: "jade" },
  28: { text: "参悟", tone: "jade" },
  29: { text: "修行", tone: "jade" },
  14: { text: "丹道", tone: "info" },
  15: { text: "丹道", tone: "info" },
  25: { text: "丹道", tone: "info" },
  17: { text: "符道", tone: "info" },
  18: { text: "符道", tone: "info" },
  26: { text: "符道", tone: "info" },
  23: { text: "盛事", tone: "gold" },
  24: { text: "盛事", tone: "gold" },
  33: { text: "神物", tone: "gold" },
};

export function eventSealOf(packet: EventPacket): EventSeal {
  return EVENT_SEALS[packet.type] ?? { text: "奇遇", tone: "jade" };
}

/**
 * 事件关联的族人 id（角色铭牌用）：包上的 roleIds + 明细里常见的 id 字段，去重且只保留正整数。
 */
export function eventRoleIdsOf(packet: EventPacket): number[] {
  const d = (packet.payload?.details ?? {}) as Record<string, unknown>;
  const ids: number[] = [];
  const push = (v: unknown): void => {
    const n = typeof v === "number" ? Math.floor(v) : Number.NaN;
    if (Number.isFinite(n) && n > 0) ids.push(n);
  };
  for (const id of packet.roleIds ?? []) push(id);
  for (const key of ["targetId", "elderId"]) push(d[key]);
  for (const key of ["juniorIds", "chosenIds", "partyIds"]) {
    const arr = d[key];
    if (Array.isArray(arr)) for (const v of arr) push(v);
  }
  const per = d.per;
  if (Array.isArray(per)) {
    for (const p of per as Array<{ id?: unknown }>) push(p?.id);
  }
  return Array.from(new Set(ids));
}
