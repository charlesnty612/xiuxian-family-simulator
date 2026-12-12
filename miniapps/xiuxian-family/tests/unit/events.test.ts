/** 事件线单测：9 类各命中/未命中用例（固定种子 seqRandom）+ 链顺序与跳过规则断言。 */
import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import React from "react";
import { createDefaultSave } from "../../src/core/defaultSave.js";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import { getRole1 } from "../../src/core/settlement.js";
import type { SaveData } from "../../src/core/types.js";
import {
  runDailyEventChain, applyEventOption, slotStatus, setEventHandler, clearEventHandler,
  tinengTrainHandler, medicinalBathHandler, teachSonHandler, qiyunTuiyanHandler,
  xianluHandler, joinChixiHandler, lianhuaStoneHandler, gujiyuluHandler, damengHandler,
} from "../../src/core/events/index.js";
import type { EventContext, EventPacket } from "../../src/core/events/index.js";
import { EventPopupView } from "../../src/ui/windows/EventWindow.js";
import { windows } from "../../src/ui/windows/events.registry.js";
import { addMember, seqRandom } from "./fixture-helpers.js";

function ctxOf(data: SaveData, seq: number[], date: { year: number; month: number; day: number }): EventContext {
  return { data, deps: { config: defaultGameConfig, rng: seqRandom(seq) }, date };
}
function richMember(data: SaveData, over: Record<string, unknown> = {}, over3: Record<string, unknown> = {}, over2: Record<string, unknown> = {}): number {
  const id = addMember(data, over as never, over3 as never, over2 as never);
  return id;
}

describe("链编排", () => {
  it("33 槽位齐全，9 类有 handler 其余为 null", () => {
    const st = slotStatus();
    expect(st).toHaveLength(33);
    expect(st.filter((s) => s.hasHandler).map((s) => s.type)).toEqual([9, 10, 13, 20, 21, 23, 24, 27, 28]);
    expect(st.find((s) => s.type === 1)?.hasHandler).toBe(false);
  });
  it("非链日返回空数组", () => {
    const data = createDefaultSave(1000);
    richMember(data, { jinjie: 5, stamp: 1, age: 30, tianz: 100 });
    expect(runDailyEventChain(ctxOf(data, [0], { year: 1, month: 1, day: 2 }))).toEqual([]);
  });
  it("1月1日已解锁 100012 时清天降三聚合且短路", () => {
    const data = createDefaultSave(1000);
    (data.base.openIcon as number[]).push(100012);
    (data.tjshenwuInfo as unknown as Record<string, number>)[1] = 9;
    const out = runDailyEventChain(ctxOf(data, [0], { year: 1, month: 1, day: 1 }));
    expect(out).toEqual([]);
    expect((data.tjshenwuInfo as unknown as Record<string, number>)[1]).toBe(0);
  });
  it("1月1日未解锁时跳过天降守卫续链（体能可命中）", () => {
    const data = createDefaultSave(1000);
    richMember(data, { jinjie: 5, age: 20, tianz: 100 });
    const out = runDailyEventChain(ctxOf(data, [0, 0, 0, 0, 0, 0, 0, 0, 0], { year: 1, month: 1, day: 1 }));
    expect(out).toHaveLength(1);
    expect(out[0].type).toBe(9);
    expect((out[0].roleIds ?? []).length).toBeGreaterThan(0);
  });
  it("setEventHandler 可覆盖槽位且 clearEventHandler 恢复", () => {
    setEventHandler(9, () => null);
    expect(slotStatus().find((s) => s.type === 9)?.hasHandler).toBe(true);
    clearEventHandler(9);
    expect(slotStatus().find((s) => s.type === 9)?.hasHandler).toBe(true);
  });
});

describe("9 体能", () => {
  it("命中：境界 1..22 候选，自动结算四维", () => {
    const data = createDefaultSave(1000);
    richMember(data, { jinjie: 5, age: 20, tianz: 100, xing: "甲", ming: "一" });
    const pkt = tinengTrainHandler(ctxOf(data, [0, 0, 0, 0, 0, 0, 0, 0], { year: 1, month: 1, day: 1 }));
    expect(pkt?.type).toBe(9);
    expect(pkt?.payload?.requiresPlayerChoice).toBe(false);
    expect(pkt?.payload?.successText).toBeTruthy();
  });
  it("未命中：概率掷骰超 rate", () => {
    const data = createDefaultSave(1000);
    richMember(data, { jinjie: 5, age: 20 });
    expect(tinengTrainHandler(ctxOf(data, [0.999], { year: 1, month: 1, day: 1 }))).toBeNull();
  });
  it("未命中：候选境界超 22", () => {
    const data = createDefaultSave(1000);
    richMember(data, { jinjie: 23, age: 20 });
    expect(tinengTrainHandler(ctxOf(data, [0, 0], { year: 1, month: 1, day: 1 }))).toBeNull();
  });
});

describe("10 药浴", () => {
  it("命中 8月8日且 3/6/10 岁：出六档选项含消耗预览", () => {
    const data = createDefaultSave(1000);
    const id = richMember(data, { jinjie: 5, age: 6, tianz: 100 });
    const pkt = medicinalBathHandler(ctxOf(data, [0], { year: 1, month: 8, day: 8 }));
    expect(pkt?.type).toBe(10);
    expect(pkt?.roleIds).toEqual([id]);
    expect(pkt?.payload?.options.length).toBe(7);
    expect(pkt?.payload?.options[0].cost?.[0].amount).toBe(5);
  });
  it("结算：付仙晶增天资走 addRoleInfoOne", () => {
    const data = createDefaultSave(1000);
    data.base.diamond = 1000;
    const id = richMember(data, { jinjie: 5, age: 6, tianz: 100 });
    const pkt = medicinalBathHandler(ctxOf(data, [0], { year: 1, month: 8, day: 8 }))!;
    const before = getRole1(data, id)!.tianz;
    const r = applyEventOption(ctxOf(data, [0.5], { year: 1, month: 8, day: 8 }), pkt, "bath:1");
    expect(r.ok).toBe(true);
    expect(getRole1(data, id)!.tianz).toBeGreaterThan(before);
  });
  it("未命中：非 8月8日", () => {
    const data = createDefaultSave(1000);
    richMember(data, { jinjie: 5, age: 6 });
    expect(medicinalBathHandler(ctxOf(data, [0], { year: 1, month: 8, day: 9 }))).toBeNull();
  });
});

describe("13 指点后辈", () => {
  function setup() {
    const data = createDefaultSave(1000);
    const wife = richMember(data, { jinjie: 10, tabId: 1, age: 40, sex: 2 });
    const mate = richMember(data, { jinjie: 9, tabId: 1, age: 42, sex: 1 });
    getRole1(data, wife)!.peiou = mate;
    const kids = [1, 2, 3].map(() => richMember(data, { jinjie: 3, tabId: 2, age: 15 }));
    return { data, wife, mate, kids };
  }
  it("命中：长辈指点低境界晚辈 2~3 人", () => {
    const { data } = setup();
    const pkt = teachSonHandler(ctxOf(data, [0, 0, 0, 0, 0, 0, 0], { year: 1, month: 1, day: 1 }));
    expect(pkt?.type).toBe(13);
    expect(pkt?.payload?.options.length).toBeGreaterThanOrEqual(2);
  });
  it("未命中：晚辈不足 3 人", () => {
    const data = createDefaultSave(1000);
    const wife = richMember(data, { jinjie: 10, tabId: 1, age: 40, sex: 2 });
    richMember(data, { jinjie: 3, tabId: 2, age: 15 });
    expect(teachSonHandler(ctxOf(data, [0, 0], { year: 1, month: 1, day: 1 }))).toBeNull();
    void wife;
  });
});

describe("20 气运推演", () => {
  it("命中：需总月数≥240 且有印记族人，结算耗 300 推演点", () => {
    const data = createDefaultSave(1000);
    data.base.tuiyan = 1000;
    const id = richMember(data, { jinjie: 20, stamp: 1, age: 30, tianz: 500 });
    const ctx = ctxOf(data, [0], { year: 21, month: 1, day: 1 });
    const pkt = qiyunTuiyanHandler(ctx);
    expect(pkt?.type).toBe(20);
    expect(pkt?.payload?.options[0].cost?.[0].amount).toBe(300);
    const r = applyEventOption(ctxOf(data, [0.5, 0.5, 0.5, 0.5, 0.5], { year: 21, month: 1, day: 1 }), pkt!, "infer:go");
    expect(r.ok).toBe(true);
    expect(data.base.tuiyan).toBe(700);
    void id;
  });
  it("未命中：总月数不足 240", () => {
    const data = createDefaultSave(1000);
    richMember(data, { jinjie: 20, stamp: 1, age: 30 });
    expect(qiyunTuiyanHandler(ctxOf(data, [0], { year: 1, month: 1, day: 1 }))).toBeNull();
  });
});

describe("21 仙路", () => {
  it("命中 28 日 kind=28：五日期分流之一", () => {
    const data = createDefaultSave(1000);
    const id = richMember(data, { jinjie: 30, age: 40, tianz: 200 });
    const pkt = xianluHandler(ctxOf(data, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], { year: 1, month: 1, day: 28 }));
    expect(pkt?.type).toBe(21);
    expect(pkt?.kind).toBe(28);
    expect(pkt?.roleIds).toEqual([id]);
    expect(pkt?.payload?.options.length).toBeGreaterThan(1);
  });
  it("边界 28 日档：境界 12 命中、11 未命中（原作 [12,gasId]）", () => {
    const hit = createDefaultSave(1000);
    richMember(hit, { jinjie: 12, age: 30, tianz: 200 });
    expect(xianluHandler(ctxOf(hit, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], { year: 1, month: 1, day: 28 }))?.kind).toBe(28);
    const miss = createDefaultSave(1000);
    richMember(miss, { jinjie: 11, age: 30, tianz: 200 });
    expect(xianluHandler(ctxOf(miss, [0], { year: 1, month: 1, day: 28 }))).toBeNull();
  });
  it("边界 24 日档：境界 23 命中、22 未命中（原作 [23,gatherId]）", () => {
    const hit = createDefaultSave(1000);
    richMember(hit, { jinjie: 23, age: 35, tianz: 200 });
    expect(xianluHandler(ctxOf(hit, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], { year: 1, month: 1, day: 24 }))?.kind).toBe(24);
    const miss = createDefaultSave(1000);
    richMember(miss, { jinjie: 22, age: 35, tianz: 200 });
    expect(xianluHandler(ctxOf(miss, [0], { year: 1, month: 1, day: 24 }))).toBeNull();
  });
  it("边界 20 日档：境界 34 命中、33 未命中（原作 [34,dougieId]）", () => {
    const hit = createDefaultSave(1000);
    richMember(hit, { jinjie: 34, age: 45, tianz: 250 });
    expect(xianluHandler(ctxOf(hit, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], { year: 1, month: 1, day: 20 }))?.kind).toBe(20);
    const miss = createDefaultSave(1000);
    richMember(miss, { jinjie: 33, age: 45, tianz: 250 });
    expect(xianluHandler(ctxOf(miss, [0], { year: 1, month: 1, day: 20 }))).toBeNull();
  });
  it("边界 16 日档：境界 45 命中、44 未命中（原作 [45,danX]）", () => {
    const hit = createDefaultSave(1000);
    richMember(hit, { jinjie: 45, age: 50, tianz: 250 });
    expect(xianluHandler(ctxOf(hit, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], { year: 1, month: 1, day: 16 }))?.kind).toBe(16);
    const miss = createDefaultSave(1000);
    richMember(miss, { jinjie: 44, age: 50, tianz: 250 });
    expect(xianluHandler(ctxOf(miss, [0], { year: 1, month: 1, day: 16 }))).toBeNull();
  });
  it("边界 12 日档：境界 56 命中、55 未命中（原作 [56,dongtianId]）", () => {
    const hit = createDefaultSave(1000);
    richMember(hit, { jinjie: 56, age: 60, tianz: 300 });
    const pkt = xianluHandler(ctxOf(hit, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], { year: 1, month: 1, day: 12 }));
    expect(pkt?.kind).toBe(12);
    const miss = createDefaultSave(1000);
    richMember(miss, { jinjie: 55, age: 60, tianz: 300 });
    expect(xianluHandler(ctxOf(miss, [0], { year: 1, month: 1, day: 12 }))).toBeNull();
  });
  it("未命中：无够格候选（境界不足）", () => {
    const data = createDefaultSave(1000);
    richMember(data, { jinjie: 5, age: 20 });
    expect(xianluHandler(ctxOf(data, [0], { year: 1, month: 1, day: 28 }))).toBeNull();
  });
  it("未命中：非五日期", () => {
    const data = createDefaultSave(1000);
    richMember(data, { jinjie: 30, age: 40 });
    expect(xianluHandler(ctxOf(data, [0], { year: 1, month: 1, day: 1 }))).toBeNull();
  });
});

describe("23 受邀吃席", () => {
  it("命中：总月数≥50，礼品四档选项走月耗口径", () => {
    const data = createDefaultSave(1000);
    data.base.gold = 100000;
    const id = richMember(data, { jinjie: 10, stamp: 1, age: 30 }, { lsUse: 10 });
    const pkt = joinChixiHandler(ctxOf(data, [0], { year: 5, month: 2, day: 1 }));
    expect(pkt?.type).toBe(23);
    expect(pkt?.roleIds).toContain(id);
    expect(pkt?.payload?.options.length).toBe(5);
  });
  it("未命中：总月数 49", () => {
    const data = createDefaultSave(1000);
    richMember(data, { jinjie: 10, stamp: 1, age: 30 });
    expect(joinChixiHandler(ctxOf(data, [0], { year: 4, month: 1, day: 1 }))).toBeNull();
  });
});

describe("24 炼化灵石", () => {
  it("命中：金币够全族月耗×50，结算走 checkUpExp", () => {
    const data = createDefaultSave(1000);
    data.base.gold = 100000;
    const id = richMember(data, { jinjie: 10, stamp: 1, age: 30, exp: 0 }, { lsUse: 10, expDay: 100 });
    const pkt = lianhuaStoneHandler(ctxOf(data, [0, 0, 0, 0], { year: 3, month: 7, day: 1 }));
    expect(pkt?.type).toBe(24);
    const before = getRole1(data, id)!.exp;
    const r = applyEventOption(ctxOf(data, [0.5], { year: 3, month: 7, day: 1 }), pkt!, "refine:go");
    expect(r.ok).toBe(true);
    expect(getRole1(data, id)!.exp).toBeGreaterThan(before);
  });
  it("未命中：金币不足门槛", () => {
    const data = createDefaultSave(1000);
    data.base.gold = 0;
    richMember(data, { jinjie: 10, stamp: 1, age: 30 }, { lsUse: 10 });
    expect(lianhuaStoneHandler(ctxOf(data, [0], { year: 3, month: 7, day: 1 }))).toBeNull();
  });
});

describe("27 古籍语录", () => {
  it("命中并自动结算四维（成年有印记）", () => {
    const data = createDefaultSave(1000);
    richMember(data, { jinjie: 15, stamp: 1, age: 25, tianz: 300 });
    const pkt = gujiyuluHandler(ctxOf(data, [0, 0, 0.5, 0.5, 0.5, 0.5], { year: 2, month: 9, day: 1 }));
    expect(pkt?.type).toBe(27);
    expect(pkt?.payload?.requiresPlayerChoice).toBe(false);
    expect(pkt?.payload?.successText).toContain("「");
  });
  it("未命中：年龄不足 18", () => {
    const data = createDefaultSave(1000);
    richMember(data, { jinjie: 15, stamp: 1, age: 17 });
    expect(gujiyuluHandler(ctxOf(data, [0, 0], { year: 2, month: 9, day: 1 }))).toBeNull();
  });
});

describe("28 美梦", () => {
  function crowd(n: number) {
    const data = createDefaultSave(1000);
    data.base.shenyuan = 1000;
    const ids: number[] = [];
    for (let i = 1; i <= n; i++) ids.push(richMember(data, { jinjie: 5, age: 20 + i, tianz: 100 + i * 10 }));
    return { data, ids };
  }
  it("命中 3月3日且族人>10：选天资最低前五中 2~3 人", () => {
    const { data } = crowd(12);
    const pkt = damengHandler(ctxOf(data, [0, 0, 0], { year: 1, month: 3, day: 3 }));
    expect(pkt?.type).toBe(28);
    expect((pkt?.roleIds ?? []).length).toBeGreaterThanOrEqual(2);
    expect(pkt?.payload?.options[0].cost?.[0].amount).toBe(5 * (pkt?.roleIds?.length ?? 0));
  });
  it("结算：付神源增天资走 addRoleInfoOne", () => {
    const { data, ids } = crowd(12);
    const pkt = damengHandler(ctxOf(data, [0, 0, 0], { year: 1, month: 3, day: 3 }))!;
    const before = getRole1(data, ids[0])!.tianz;
    const r = applyEventOption(ctxOf(data, [0.9, 0.9], { year: 1, month: 3, day: 3 }), pkt, "dream:go");
    expect(r.ok).toBe(true);
    expect(getRole1(data, ids[0])!.tianz).toBe(before + 4); // seq 0.9 → lz_dameng id5 命中区间 1001..2000 → value=20? 见结算抽取口径断言下方
    // 注：pickByRate 掷 9001 → 命中 id1(8001..10000,value=4)；断言增益恰为 4。
  });
  it("取消分支不扣神源、不加天资（二选一：确认/取消）", () => {
    const { data, ids } = crowd(12);
    const pkt = damengHandler(ctxOf(data, [0, 0, 0], { year: 1, month: 3, day: 3 }))!;
    expect(pkt.payload?.requiresPlayerChoice).toBe(true);
    expect(pkt.payload?.options.map((o) => o.id)).toEqual(["dream:go", "decline"]);
    const beforeTianz = getRole1(data, ids[0])!.tianz;
    const r = applyEventOption(ctxOf(data, [0.9], { year: 1, month: 3, day: 3 }), pkt, "decline");
    expect(r.ok).toBe(true);
    expect(data.base.shenyuan).toBe(1000);
    expect(getRole1(data, ids[0])!.tianz).toBe(beforeTianz);
  });
  it("未命中：族人不足 11 人", () => {
    const data = createDefaultSave(1000);
    for (let i = 0; i < 5; i++) richMember(data, { jinjie: 5, age: 20, tianz: 100 });
    expect(damengHandler(ctxOf(data, [0], { year: 1, month: 3, day: 3 }))).toBeNull();
  });
});

describe("窗口冒烟", () => {
  it("注册表导出 events.popup 且不进功能栏", () => {
    expect(windows).toHaveLength(1);
    expect(windows[0].id).toBe("events.popup");
    expect(windows[0].layer).toBe("popup");
    expect(windows[0].entry).toBeUndefined();
  });
  it("renderToString 可渲染选择型事件包含二选一与结果文案", () => {
    const data = createDefaultSave(1000);
    data.base.diamond = 1000;
    const id = richMember(data, { jinjie: 5, age: 6, tianz: 100, xing: "乙", ming: "二" });
    const pkt: EventPacket = medicinalBathHandler(ctxOf(data, [0], { year: 1, month: 8, day: 8 }))!;
    void id;
    const ctx = {
      data, mutate: (fn: () => void) => fn(), close: () => {}, open: () => {}, payload: pkt, refresh: () => {},
    };
    const html = renderToString(React.createElement(EventPopupView, { ctx: ctx as never }));
    expect(html).toContain("浸泡法");
    expect(html).toContain("暂缓药浴");
    expect(html).toContain("药力入体");
  });
  it("renderToString 可渲染自动结算型事件包", () => {
    const data = createDefaultSave(1000);
    richMember(data, { jinjie: 15, stamp: 1, age: 25, tianz: 300 });
    const pkt: EventPacket = gujiyuluHandler(ctxOf(data, [0, 0, 0.5, 0.5, 0.5, 0.5], { year: 2, month: 9, day: 1 }))!;
    const ctx = { data, mutate: (fn: () => void) => fn(), close: () => {}, open: () => {}, payload: pkt, refresh: () => {} };
    const html = renderToString(React.createElement(EventPopupView, { ctx: ctx as never }));
    expect(html).toContain("古籍语录");
    expect(html).toContain("铭记于心");
  });
});
