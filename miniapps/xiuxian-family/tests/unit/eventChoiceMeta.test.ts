/**
 * 事件抉择卡语义拆解（V2 §5.1）回归：parseChoiceMeta 是显示层纯函数，
 * 只拆文案、不改事件包与结算。本测试锁住四件事：
 * - 成功率、收益/代价、备注各归各位；
 * - 消耗签与备注里的「需 X 灵石」不重复渲染；
 * - 左侧竖条色：有代价 / 有风险 / 拒绝档 → 朱砂，稳妥 → 青玉；
 * - 事件印章与关联族人 id 的取法。
 */
import { describe, expect, it } from "vitest";
import { eventRoleIdsOf, eventSealOf, parseChoiceMeta } from "../../src/ui/windows/events/choiceMeta.js";
import type { EventOption, EventPacket } from "../../src/core/events/types.js";

function opt(over: Partial<EventOption>): EventOption {
  return { id: "x:1", label: "选项", ...over };
}

describe("event choiceMeta: 语义拆解", () => {
  it("成功率被抽成数值，其余片段归入收益 / 备注", () => {
    const meta = parseChoiceMeta(opt({
      detail: "成功率 85%",
      rewardPreview: "声势 +30 — 需 84 仙晶",
      cost: [{ type: 2, amount: 84 }],
    }));
    expect(meta.rate).toBe(85);
    expect(meta.rateTone).toBe("success");
    expect(meta.gains).toContain("声势 +30");
    expect(meta.costs).toHaveLength(1);
    expect(meta.costs[0]).toMatchObject({ type: 2, amount: 84 });
    // 消耗签已画出「仙晶×84」，备注里同资源的「需 84 仙晶」不再重复
    expect(meta.notes).not.toContain("需 84 仙晶");
  });

  it("消耗与备注不是同一笔时，备注保留", () => {
    const meta = parseChoiceMeta(opt({
      detail: "需 70560 灵石",
      cost: [{ type: 1, amount: 84 }],
    }));
    expect(meta.notes).toContain("需 70560 灵石");
  });

  it("低成功率 / 有代价 / 拒绝档 → 朱砂竖条，稳妥档 → 青玉", () => {
    expect(parseChoiceMeta(opt({ detail: "成功率 40%" })).tone).toBe("cinnabar");
    expect(parseChoiceMeta(opt({ detail: "成功率 100%", cost: [{ type: 2, amount: 1 }] })).tone).toBe("cinnabar");
    expect(parseChoiceMeta(opt({ detail: "成功率 100%", applySpec: { decline: true } })).tone).toBe("cinnabar");
    expect(parseChoiceMeta(opt({ detail: "成功率 100%" })).tone).toBe("jade");
    expect(parseChoiceMeta(opt({})).tone).toBe("jade");
  });

  it("成功率分档：≥70 青玉、40–69 赭黄、<40 深绯", () => {
    expect(parseChoiceMeta(opt({ detail: "成功率 70%" })).rateTone).toBe("success");
    expect(parseChoiceMeta(opt({ detail: "成功率 69%" })).rateTone).toBe("warn");
    expect(parseChoiceMeta(opt({ detail: "成功率 39%" })).rateTone).toBe("danger");
  });

  it("内部字段键译名后再拆（flair +7 → 天资 +7）", () => {
    const meta = parseChoiceMeta(opt({ rewardPreview: "flair +7" }));
    expect(meta.gains).toContain("天资 +7");
  });

  it("零消耗不进消耗签", () => {
    const meta = parseChoiceMeta(opt({ cost: [{ type: 2, amount: 0 }] }));
    expect(meta.costs).toHaveLength(0);
  });
});

describe("event choiceMeta: 印章与关联族人", () => {
  it("事件类型 → 印章；未登记的类型回落「奇遇」", () => {
    expect(eventSealOf({ type: 1 } as EventPacket)).toMatchObject({ text: "姻缘", tone: "gold" });
    expect(eventSealOf({ type: 6 } as EventPacket)).toMatchObject({ text: "危机", tone: "danger" });
    expect(eventSealOf({ type: 999 } as EventPacket).text).toBe("奇遇");
  });

  it("关联族人：roleIds + 明细常见字段去重，只留正整数", () => {
    const packet = {
      type: 1,
      roleIds: [7, 7, 0],
      payload: { details: { targetId: 9, elderId: 11, juniorIds: [12, -3], partyIds: [7, 13], per: [{ id: 14 }, { id: "x" }] } },
    } as unknown as EventPacket;
    expect(eventRoleIdsOf(packet)).toEqual([7, 9, 11, 12, 13, 14]);
  });
});
