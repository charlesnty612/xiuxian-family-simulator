import type { EventPacket } from "../../../core/events/types.js";
import { defaultGameConfig } from "../../../core/configRuntime.js";
import { statLabel } from "./labels.js";

const XIANLU_LABEL: Record<number, string> = {
  28: "引气", 24: "凝聚", 20: "道基", 16: "结丹", 12: "洞天",
};

/** 按事件类型 / 仙路 kind 的展示分支：把 payload.details 译成可读明细行。 */
export function eventDetailLines(
  packet: EventPacket,
  roleName: (id: number) => string,
): string[] {
  const d = (packet.payload?.details ?? {}) as Record<string, unknown>;
  const ids = (v: unknown): number[] => (Array.isArray(v) ? (v as number[]) : []);
  switch (packet.type) {
    case 9: {
      const gains = (d.gains ?? {}) as Record<string, number>;
      return Object.entries(gains).map(([k, v]) => (statLabel(k) ?? k) + " +" + v);
    }
    case 10: {
      const t = typeof d.targetId === "number" ? roleName(d.targetId) : "";
      return ["对象：" + t, "天资区间倍率：" + String(d.flo ?? "") + "~" + String(d.fhi ?? "")];
    }
    case 13: {
      const elder = typeof d.elderId === "number" ? roleName(d.elderId) : "";
      return ["指点者：" + elder, "受教晚辈：" + ids(d.juniorIds).map(roleName).join("、")];
    }
    case 20: {
      const t = typeof d.targetId === "number" ? roleName(d.targetId) : "";
      return ["推演对象：" + t, "消耗：" + String(d.cost ?? 300) + " 推演点"];
    }
    case 21: {
      const t = typeof d.targetId === "number" ? roleName(d.targetId) : "";
      return [
        "方向：" + (XIANLU_LABEL[packet.kind ?? 0] ?? "仙路"),
        "对象：" + t,
        "已掷骰：" + String(d.dice ?? "") + "/100（30 以内成行）",
      ];
    }
    case 23: {
      return ["赴席成员：" + ids(d.partyIds).map(roleName).join("、"), "全族月耗灵石：" + String(d.aliveUse ?? 0)];
    }
    case 24: {
      const per = (d.per as Array<{ id: number; times: number; cost: number }> | undefined) ?? [];
      return [
        "准入门槛（全族月耗×50）：" + String(d.needGold ?? 0) + " 灵石",
        ...per.map((p) => roleName(p.id) + " ×" + p.times + " 次（" + p.cost + " 灵石）"),
      ];
    }
    case 27: {
      const gains = (d.gains ?? {}) as Record<string, number>;
      return Object.entries(gains).map(([k, v]) => (statLabel(k) ?? k) + " +" + v);
    }
    case 28: {
      return ["参悟成员：" + ids(d.chosenIds).map(roleName).join("、"), "消耗：" + String(d.cost ?? 0) + " 神源"];
    }
    default:
      return (packet.roleIds ?? []).map((id) => roleName(id));
  }
}

export function eventKindTag(packet: EventPacket): string {
  if (packet.type === 21) return "仙路·" + (XIANLU_LABEL[packet.kind ?? 0] ?? String(packet.kind ?? ""));
  return "";
}

/** 从 img 单元格取值：表里是 0 / 数字 / 形如 "512aa" 的索引键；只取前导数字。 */
function imgNumberOf(raw: unknown): number {
  if (typeof raw === "number") return Number.isFinite(raw) && raw > 0 ? Math.trunc(raw) : 0;
  if (typeof raw === "string") {
    const m = /^(\d+)/.exec(raw.trim());
    if (m) return Number(m[1]);
  }
  return 0;
}

/**
 * 事件插图 img（0＝无图，不占位）。
 *
 * 原文依据：奇遇类事件由 `SJHomeTufa.tuengEvent` 逐行取 `lz_event_rate[kind+500]` 并把该行
 * 作为 `lz_event_rate_t` 传进事件窗；lz_event_rate 的 img 列即插图索引
 * （512aa/513aa/514aa/516aa/517aa/518aa 六张本地素材，其余行 img=0）。
 * 本地事件包不带 rate 行，故按 packet.kind 回查 rate 表；另允许领域线在
 * payload.details.img 显式指定（多步包换屏后仍能带图）。两者都没有 → 0，横幅整体不渲染。
 */
export function eventImgOf(packet: EventPacket): number {
  const d = (packet.payload?.details ?? {}) as Record<string, unknown>;
  const explicit = imgNumberOf(d.img);
  if (explicit > 0) return explicit;
  const kind = typeof packet.kind === "number" ? Math.trunc(packet.kind) : 0;
  if (kind <= 0) return 0;
  const row = defaultGameConfig.row("lz_event_rate", kind + 500) as
    | { kind?: unknown; img?: unknown }
    | undefined;
  // 只在行的 kind 与包内 kind 一致时采用，避免 id 错位取到别的行。
  if (!row || Math.trunc(Number(row.kind)) !== kind) return 0;
  return imgNumberOf(row.img);
}
