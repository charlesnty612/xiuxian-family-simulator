import type { EventPacket } from "../../../core/events/types.js";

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
      return Object.entries(gains).map(([k, v]) => k + " +" + v);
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
        "准入门槛（全族月耗×50）：" + String(d.needGold ?? 0) + " 金币",
        ...per.map((p) => roleName(p.id) + " ×" + p.times + " 次（" + p.cost + " 金币）"),
      ];
    }
    case 27: {
      const gains = (d.gains ?? {}) as Record<string, number>;
      return Object.entries(gains).map(([k, v]) => k + " +" + v);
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
