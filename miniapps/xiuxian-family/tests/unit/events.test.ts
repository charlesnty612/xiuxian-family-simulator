/** 事件线单测：9 类各命中/未命中用例（固定种子 seqRandom）+ 链顺序与跳过规则断言。 */
import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import React from "react";
import { createDefaultSave } from "../../src/core/defaultSave.js";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import { getRole1 } from "../../src/core/settlement.js";
import { formatLifeRecords } from "../../src/core/roster.js";
import type { SaveData } from "../../src/core/types.js";
import {
  runDailyEventChain, applyEventOption, slotStatus, setEventHandler, clearEventHandler,
  tinengTrainHandler, medicinalBathHandler, teachSonHandler, qiyunTuiyanHandler,
  xianluHandler, joinChixiHandler, lianhuaStoneHandler, gujiyuluHandler, damengHandler,
} from "../../src/core/events/index.js";
import type { EventContext, EventPacket } from "../../src/core/events/index.js";
import { EventPopupView, settleOption } from "../../src/ui/windows/EventWindow.js";
import { windows } from "../../src/ui/windows/events.registry.js";
import { addMember, newSave, seqRandom } from "./fixture-helpers.js";
import { createSeededRandom } from "../../src/core/random.js";

function ctxOf(data: SaveData, seq: number[], date: { year: number; month: number; day: number }): EventContext {
  return { data, deps: { config: defaultGameConfig, rng: seqRandom(seq) }, date };
}
function richMember(data: SaveData, over: Record<string, unknown> = {}, over3: Record<string, unknown> = {}, over2: Record<string, unknown> = {}): number {
  const id = addMember(data, over as never, over3 as never, over2 as never);
  return id;
}

describe("链编排", () => {
  it("33 槽位齐全：33 类已实现（内置 9 + 领域 24），未登记时 hasHandler 只有内置 9", () => {
    const st = slotStatus();
    expect(st).toHaveLength(33);
    // P2-A 追加 9 类（宝物 4、炼器 31/32、炼丹 14/15/25、制符 17/18/26）后共 28 类已实现；
    // P2-B 追加 4 类（猎兽 6、切磋 16、除恶 22、全员访敌 30）后共 32 类；
    // P2-C 追加 1 类（天降神物 33），33 槽位全部已实现，不再有「该事件尚未实现结算」的槽位。
    // 处理器仍由 registerDomainEvents 挂到 registry（槽位表只登记元信息）。
    expect(st.filter((s) => s.implemented).map((s) => s.type)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33,
    ]);
    // 未调用 registerDomainEvents 的进程里，registry 只有内置 9 类
    expect(st.filter((s) => s.hasHandler).map((s) => s.type)).toEqual([9, 10, 13, 20, 21, 23, 24, 27, 28]);
    expect(st.find((s) => s.type === 1)?.hasHandler).toBe(false);
  });
  it("非链日返回空数组", () => {
    const data = createDefaultSave(1000);
    richMember(data, { jinjie: 5, stamp: 1, age: 30, tianz: 100 });
    expect(runDailyEventChain(ctxOf(data, [0], { year: 1, month: 1, day: 2 }))).toEqual([]);
  });
  it("1月1日已解锁 100012 时清天降三聚合并产出直开窗包（P2-C 接入后不再短路成空）", () => {
    // P2-C：天降神物 33 已登记为已实现，年度守卫由 33 处理器承接——清三项聚合与掷 6 件都在
    // 处理器内完成，再返回带 payload.openWindow 的包（壳层据此直开 shenwu.panel）。
    // 此前本用例断言「清聚合且返回空数组」，那是未接入时的占位行为。
    registerAllDomainEvents();
    const data = createDefaultSave(1000);
    (data.base.openIcon as number[]).push(100012);
    (data.tjshenwuInfo as unknown as Record<string, number>)[1] = 9;
    // 年度显物要「不重复抽 6 件」，seqRandom 全 0 的退化源会让去重抽取取不满；
    // 这里用真实种子源（与生产同一条 rng 契约）跑。
    const out = runDailyEventChain({
      data, date: { year: 1, month: 1, day: 1 },
      deps: { config: defaultGameConfig, rng: createSeededRandom(20261213) },
    });
    expect(out).toHaveLength(1);
    expect(out[0].type).toBe(33);
    expect((out[0].payload as { openWindow?: string }).openWindow).toBe("shenwu.panel");
    expect((data.tjshenwuInfo as unknown as Record<string, number>)[1]).toBe(0);
    // 年度显物：6 件（3 类各 6 档里按 t=randInt(1,2) 分档抽），全部未领取。
    const objs = (data.tjshenwuInfo as unknown as { objs: Record<string, { id: number; you: number }> }).objs;
    expect(Object.keys(objs)).toHaveLength(6);
    expect(Object.values(objs).every((o) => o.you === 0)).toBe(true);
    clearDomainEvents();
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
  it("凶档：已扣 300 推演点却返回 ok=false，必须报 wrote 并挡住二次结算", () => {
    // lz_infer 的「凶」行 rate1..rate2 = 1..1000，骰序最大值 29000，故 rng=0 ⇒ 骰点 1 必落凶档。
    resetSettledEventPackets();
    const data = createDefaultSave(1000);
    data.base.tuiyan = 1000;
    richMember(data, { jinjie: 20, stamp: 1, age: 30, tianz: 500 });
    const mk = ctxOf(data, [0, 0, 0, 0, 0, 0, 0, 0], { year: 21, month: 1, day: 1 });
    const pkt = qiyunTuiyanHandler(mk)!;
    const ctx = ctxOf(data, [0, 0, 0, 0, 0, 0, 0, 0], { year: 21, month: 1, day: 1 });
    const first = applyEventOption(ctx, pkt, "infer:go");
    expect(first.ok).toBe(false);            // 凶档语义为负
    expect(first.wrote).toBe(true);          // 但钱已经扣了、负值已经写进角色行
    expect(data.base.tuiyan).toBe(700);
    expect(isEventPacketSettled(pkt)).toBe(true);
    const tuiyan = data.base.tuiyan;
    const second = applyEventOption(ctxOf(data, [0, 0, 0, 0, 0, 0, 0, 0], { year: 21, month: 1, day: 1 }), pkt, "infer:go");
    expect(second.text).toBe("该事件已结算。");
    expect(data.base.tuiyan).toBe(tuiyan);   // 不再二次扣费
    resetSettledEventPackets();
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

describe("第 10 轮 M3-2：药浴/仙路 sp16–sp21 生平写入", () => {
  function richData(): SaveData {
    const data = createDefaultSave(1000);
    data.base.gold = 1e9; data.base.diamond = 1e9; data.base.tuiyan = 1e9; data.base.shenyuan = 1e9;
    return data;
  }
  const rowName = (table: string, id: number): string =>
    String((defaultGameConfig.row(table, id) as { name?: unknown } | undefined)?.name ?? "");

  it("药浴：结算追加 sp16-{age}-{bathId}-{gain}，格式化带药浴名与增益", () => {
    resetSettledEventPackets();
    const data = richData();
    const id = richMember(data, { jinjie: 5, age: 6, tianz: 100 });
    const pkt = medicinalBathHandler(ctxOf(data, [0], { year: 1, month: 8, day: 8 }))!;
    const opt = pkt.payload!.options.find((o) => o.id === "bath:1")!;
    expect(opt).toBeTruthy();
    const before = getRole1(data, id)!.tianz;
    const res = applyEventOption(ctxOf(data, [0.5], { year: 1, month: 8, day: 8 }), pkt, "bath:1");
    expect(res.ok).toBe(true);
    const gain = getRole1(data, id)!.tianz - before;
    expect(gain).toBeGreaterThan(0);
    expect(data.roleInfo4.roleSp[String(id)]).toContain("|sp16-6-1-" + String(gain));
    const texts = formatLifeRecords(data, defaultGameConfig, id);
    expect(texts).toContain("6岁，以「" + rowName("lz_bath", 1) + "」药浴调养，天资有所增进（+" + String(gain) + "）。");
    // 同一包再结算被幂等闸拦下，生平不重复追加。
    const again = applyEventOption(ctxOf(data, [0.5], { year: 1, month: 8, day: 8 }), pkt, "bath:1");
    expect(again.ok).toBe(false);
    expect(again.text).toBe("该事件已结算。");
    expect(data.roleInfo4.roleSp[String(id)]!.split("|sp16-").length - 1).toBe(1);
  });

  it("仙路 kind 16 结丹：追加 sp17-{age}，格式化「结丹功成」", () => {
    resetSettledEventPackets();
    const data = richData();
    const id = richMember(data, { jinjie: 50, age: 55, tianz: 300 }, { lsUse: 1 });
    const pkt = xianluHandler(ctxOf(data, [0], { year: 1, month: 1, day: 16 }))!;
    expect(pkt.kind).toBe(16);
    const opt = pkt.payload!.options.find((o) => o.id.startsWith("xianlu:16:tier:") && !o.disabled)!;
    expect(opt).toBeTruthy();
    const res = applyEventOption(ctxOf(data, [0], { year: 1, month: 1, day: 16 }), pkt, opt.id);
    expect(res.ok).toBe(true);
    expect(data.roleInfo4.roleSp[String(id)]).toBe("|sp17-55");
    expect(formatLifeRecords(data, defaultGameConfig, id)).toEqual(["55岁，结丹功成。"]);
  });

  it("仙路 kind 28 采气：追加 sp18-{age}-{pickId}，格式化为 lz_gas 表名", () => {
    resetSettledEventPackets();
    const data = richData();
    const id = richMember(data, { jinjie: 30, age: 40, tianz: 200 });
    const pkt = xianluHandler(ctxOf(data, [0], { year: 1, month: 1, day: 28 }))!;
    const opt = pkt.payload!.options.find((o) => o.id.startsWith("xianlu:28:") && !o.disabled)!;
    const pickId = Number((opt.applySpec as { pickId?: number }).pickId);
    const res = applyEventOption(ctxOf(data, [0], { year: 1, month: 1, day: 28 }), pkt, opt.id);
    expect(res.ok).toBe(true);
    expect(data.roleInfo4.roleSp[String(id)]).toBe("|sp18-40-" + String(pickId));
    expect(formatLifeRecords(data, defaultGameConfig, id)).toEqual(
      ["40岁，采气修行，得「" + rowName("lz_gas", pickId) + "」。"],
    );
  });

  it("仙路 kind 24 元气：sp19 的 attempts 与 gatherId 与 tier 档位/表行对齐", () => {
    resetSettledEventPackets();
    const data = richData();
    const id = richMember(data, { jinjie: 30, age: 41, tianz: 200 }, { lsUse: 1 });
    const pkt = xianluHandler(ctxOf(data, [0], { year: 1, month: 1, day: 24 }))!;
    expect(pkt.kind).toBe(24);
    const opt = pkt.payload!.options.find((o) => o.id.startsWith("xianlu:24:tier:") && !o.disabled)!;
    const spec = opt.applySpec as { pickId: number; tierId: number; attempts: number };
    const tier = defaultGameConfig.row("lz_gather_num", spec.tierId) as { num?: unknown };
    expect(spec.attempts).toBe(Number(tier.num));
    const res = applyEventOption(ctxOf(data, [0], { year: 1, month: 1, day: 24 }), pkt, opt.id);
    expect(res.ok).toBe(true);
    expect(data.roleInfo4.roleSp[String(id)]).toBe("|sp19-41-" + String(spec.attempts) + "-" + String(spec.pickId));
    expect(formatLifeRecords(data, defaultGameConfig, id)).toEqual(
      ["41岁，经" + String(spec.attempts) + "次尝试，体内元气凝成「" + rowName("lz_gather", spec.pickId) + "」。"],
    );
  });

  it("仙路 kind 20 构筑：追加 sp20-{age}-{pickId}，格式化为 lz_dougie 表名", () => {
    resetSettledEventPackets();
    const data = richData();
    const id = richMember(data, { jinjie: 40, age: 45, tianz: 250 });
    const pkt = xianluHandler(ctxOf(data, [0], { year: 1, month: 1, day: 20 }))!;
    expect(pkt.kind).toBe(20);
    const opt = pkt.payload!.options.find((o) => o.id.startsWith("xianlu:20:") && !o.disabled)!;
    const pickId = Number((opt.applySpec as { pickId?: number }).pickId);
    const res = applyEventOption(ctxOf(data, [0], { year: 1, month: 1, day: 20 }), pkt, opt.id);
    expect(res.ok).toBe(true);
    expect(data.roleInfo4.roleSp[String(id)]).toBe("|sp20-45-" + String(pickId));
    expect(formatLifeRecords(data, defaultGameConfig, id)).toEqual(
      ["45岁，构筑「" + rowName("lz_dougie", pickId) + "」以固道基。"],
    );
  });

  it("仙路 kind 12 洞天：追加 sp21-{age}-{pickId}，格式化为 lz_dongtian 表名", () => {
    resetSettledEventPackets();
    const data = richData();
    const id = richMember(data, { jinjie: 60, age: 62, tianz: 300 }, { lsUse: 1 });
    const pkt = xianluHandler(ctxOf(data, [0], { year: 1, month: 1, day: 12 }))!;
    expect(pkt.kind).toBe(12);
    const opt = pkt.payload!.options.find((o) => o.id.startsWith("xianlu:12:tier:") && !o.disabled)!;
    const pickId = Number((opt.applySpec as { pickId?: number }).pickId);
    const res = applyEventOption(ctxOf(data, [0], { year: 1, month: 1, day: 12 }), pkt, opt.id);
    expect(res.ok).toBe(true);
    expect(data.roleInfo4.roleSp[String(id)]).toBe("|sp21-62-" + String(pickId));
    expect(formatLifeRecords(data, defaultGameConfig, id)).toEqual(
      ["62岁，开辟「" + rowName("lz_dongtian", pickId) + "」作修行洞天。"],
    );
  });

  it("空 roleSp 的旧档：缺该族人记录也能写入并正常格式化", () => {
    resetSettledEventPackets();
    const data = richData();
    const id = richMember(data, { jinjie: 5, age: 10, tianz: 100 });
    delete data.roleInfo4.roleSp[String(id)];
    expect(data.roleInfo4.roleSp[String(id)]).toBeUndefined();
    const pkt = medicinalBathHandler(ctxOf(data, [0], { year: 1, month: 8, day: 8 }))!;
    const res = applyEventOption(ctxOf(data, [0.5], { year: 1, month: 8, day: 8 }), pkt, "bath:1");
    expect(res.ok).toBe(true);
    expect(data.roleInfo4.roleSp[String(id)]).toMatch(/^\|sp16-10-1-\d+$/);
    expect(formatLifeRecords(data, defaultGameConfig, id)).toHaveLength(1);
    expect(formatLifeRecords(data, defaultGameConfig, id)[0]).toContain("10岁，以「");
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
  it("命中：灵石够全族月耗×50，结算走 checkUpExp", () => {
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
  it("未命中：灵石不足门槛", () => {
    const data = createDefaultSave(1000);
    data.base.gold = 0;
    data.base.shenyuan = 0;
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
  it("renderToString 可渲染选择型事件：未选前只出选项，结果文案被闸住", () => {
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
    // 2026-12-12 集成修正：选择型包在玩家选择前不再无条件渲染 successText/failureText（原作结算窗选完才切文案页）。
    expect(pkt.payload?.successText).toBeTruthy();
    expect(html).not.toContain("药力入体");
    expect(html).not.toContain("data-testid=\"event-success\"");
    expect(html).not.toContain("data-testid=\"event-failure\"");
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

// ===================== 第二批：事件框架扩展（多步包 / 领域登记 / 出生公告） =====================
// 追加用例：既有 36 例的断言一律未改；本段只新增 import 与 describe。
import { afterEach } from "vitest";
import { MemoryStorage } from "../../src/core/index.js";
import { GameSession } from "../../src/app/GameSession.js";
import {
  slotOf, registerDomainEvents, clearDomainEvents, registeredDomainTypes,
  setEventApplier, clearEventApplier, getEventApplier,
  registerAllDomainEvents, DOMAIN_EVENT_TYPES, isEventPacketSettled, resetSettledEventPackets,
} from "../../src/core/events/index.js";
import { carryOnApply, eventStepView, resultTexts, wasExecuted } from "../../src/ui/windows/EventWindow.js";
import { configureBalance, resetBalance } from "../../src/core/balance.js";
import { h6 as huntHandler } from "../../src/core/events/domain/battleEvents.js";

/** 测试隔离：领域登记与自定义结算器在每条用例后复原到基线。 */
afterEach(() => {
  clearDomainEvents();
  for (let t = 1; t <= 33; t++) clearEventApplier(t);
});

function stepPacket(title: string, optionIds: string[]): EventPacket {
  return {
    type: 1,
    payload: {
      title, body: title + "·正文", requiresPlayerChoice: true,
      options: optionIds.map((id) => ({ id, label: id })),
    },
  };
}

describe("第二批：资源显示名单点（同一类型只有一个名字）", () => {
  it("资源条、事件消耗、库房三处同名，且不出现「金币」「大阵宝玉」", async () => {
    const { costOf } = await import("../../src/core/events/helpers.js");
    const { resourceName } = await import("../../src/core/propStore.js");
    const { RESOURCE_LABELS } = await import("../../src/core/resourceLabels.js");
    const { getResourceView } = await import("../../src/ui/shell/resources.js");
    const data = createDefaultSave(1000);
    const bar = getResourceView(data);
    // 原作 XXSJSonStr.xxGoldStrgt = ["","灵石","仙晶","推演点","神源","黑曜宝玉"]
    expect(RESOURCE_LABELS).toEqual({ 1: "灵石", 2: "仙晶", 3: "推演点", 4: "神源", 5: "黑曜宝玉" });
    for (const type of [1, 2, 3, 4, 5]) {
      expect(costOf(type, 1).label).toBe(RESOURCE_LABELS[type]);
      expect(resourceName(type)).toBe(RESOURCE_LABELS[type]);
    }
    expect(bar.map((r) => r.label)).toEqual([1, 2, 3, 4, 5].map((t) => RESOURCE_LABELS[t]));
    // 旧别名（events/helpers 曾用「金币」「大阵宝玉」）不得再出现在任何一处消耗文案里
    const labels = [1, 2, 3, 4, 5].map((t) => costOf(t, 1).label).concat([1, 2, 3, 4, 5].map(resourceName));
    expect(labels).not.toContain("金币");
    expect(labels).not.toContain("大阵宝玉");
  });

  it("资源说明窗渲染出的文案不含旧别名", async () => {
    const { ResourceWindowView } = await import("../../src/ui/windows/ResourceWindow.js");
    const data = createDefaultSave(1000);
    const html = renderToString(
      React.createElement(ResourceWindowView, { ctx: { data, mutate: () => {}, close: () => {}, open: () => {}, payload: null, refresh: () => {} } as never }),
    );
    expect(html).toContain("灵石");
    expect(html).not.toContain("金币");
    expect(html).not.toContain("大阵宝玉");
    // P3 收尾：来源/用途列曾混进「宗门月收入」「（P2 衔接）」「猎兽上线后」这类开发口径，
    // 与家族口径、玩家能懂的时间点不一致；这里锁住资源说明窗不再出现。
    expect(html).toContain("家族月收入");
    expect(html).not.toContain("宗门");
    expect(html).not.toContain("P2");
    expect(html).not.toContain("上线");
  });

  it("type 24 炼化灵石窗口的正文与选项文案不出现「金币」", async () => {
    // 单点化只改 costOf 还不够：内置事件的选项 detail、正文、失败提示、事件明细里都写死过「金币」，
    // 同一窗口里就仍是「消耗 灵石 36 … 灵石不足？不，金币不足」。这条用例把可见文案一起锁住。
    const { COST_LABEL } = await import("../../src/core/events/helpers.js");
    expect(COST_LABEL[1]).toBe("灵石");
    const data = createDefaultSave(1000);
    data.base.gold = 100000;
    data.base.tuiyan = 100000;
    data.base.shenyuan = 100000;
    // 与「24 炼化灵石 命中」用例同构造：总月数≥50、灵石≥全族月耗×50、池内有印记族人。
    data.base.gold = 100000;
    richMember(data, { jinjie: 10, stamp: 1, age: 30, exp: 0 }, { lsUse: 10, expDay: 100 });
    // 24 炼化灵石：选项 detail「不耗灵石」+ 正文「折合 N 灵石」
    const refine = lianhuaStoneHandler(ctxOf(data, [0, 0, 0, 0], { year: 3, month: 7, day: 1 }));
    const texts: string[] = [];
    if (refine) {
      texts.push(refine.payload?.body ?? "");
      for (const o of refine.payload?.options ?? []) texts.push(o.label, o.detail ?? "", o.disabledReason ?? "");
    }
    const joined = texts.join("|");
    expect(joined.length).toBeGreaterThan(0);
    expect(joined).not.toContain("金币");
    expect(joined).not.toContain("大阵宝玉");
  });
});

describe("第二批：结果文案三态与已执行判据", () => {
  const p = { requiresPlayerChoice: true, successText: "成了。", failureText: "未成。" };
  it("婉拒（ok=true 但点了 decline）：只出 failureText，不出 successText", () => {
    const t = resultTexts(p, { applied: true, ok: true, declined: true });
    expect(t.success).toBeNull();
    expect(t.failure).toBe("未成。");
  });
  it("成功落定：只出 successText", () => {
    const t = resultTexts(p, { applied: true, ok: true, declined: false });
    expect(t.success).toBe("成了。");
    expect(t.failure).toBeNull();
  });
  it("失败落定：只出 failureText", () => {
    const t = resultTexts(p, { applied: true, ok: false, declined: false });
    expect(t.success).toBeNull();
    expect(t.failure).toBe("未成。");
  });
  it("未落定（选项还留着）：两句都不出", () => {
    const t = resultTexts(p, { applied: false, ok: false, declined: false });
    expect(t.success).toBeNull();
    expect(t.failure).toBeNull();
  });
  it("自动型包：无需选择也出 successText；失败句仍要 applied 才出", () => {
    const auto = { requiresPlayerChoice: false, successText: "已觉醒。", failureText: "分歧" };
    expect(resultTexts(auto, { applied: false, ok: null, declined: false }).success).toBe("已觉醒。");
    expect(resultTexts(auto, { applied: false, ok: null, declined: false }).failure).toBeNull();
  });
  it("wasExecuted：没写盘的失败不算执行，写盘或已登记才算", () => {
    expect(wasExecuted(false, { ok: false, text: "资源不足", packet: stepPacket("x", ["a"]) }, true)).toBe(false);
    expect(wasExecuted(false, { ok: false, wrote: true, text: "凶", packet: stepPacket("x", ["a"]) }, true)).toBe(true);
    expect(wasExecuted(true, { ok: false, text: "已结算", packet: stepPacket("x", ["a"]) }, true)).toBe(true);
    expect(wasExecuted(false, { ok: true, text: "ok", packet: stepPacket("x", ["a"]) }, false)).toBe(true);
  });
});

describe("第二批：多步事件包", () => {
  it("结算器返回 next:true 时用返回包继续显示选项；末步显示结果文案", () => {
    const first = stepPacket("相遇", ["meet:yes"]);
    const second = stepPacket("婚礼", ["wed:grand"]);
    const step1 = eventStepView(first, { ok: true, text: "相识已定", packet: second, next: true });
    expect(step1.packet).toBe(second);
    expect(step1.settled).toBe(false); // 清掉已结算态，选项继续显示
    expect(step1.result).toBeNull();
    const data = createDefaultSave(1000);
    const ctx = { data, mutate: (fn: () => void) => fn(), close: () => {}, open: () => {}, payload: step1.packet, refresh: () => {} };
    const html = renderToString(React.createElement(EventPopupView, { ctx: ctx as never }));
    expect(html).toContain("婚礼");
    expect(html).toContain("wed:grand");
    // 末步不带 next：停在当前包并显示结果文案
    const last = eventStepView(second, { ok: true, text: "婚礼礼成", packet: second });
    expect(last.packet).toBe(second);
    expect(last.settled).toBe(true);
    expect(last.result).toBe("婚礼礼成");
  });
  it("多步推进把注入的结算器带到下一步包，第二步仍走会话结算器", () => {
    const first = stepPacket("相遇", ["meet:yes"]);
    const second = stepPacket("婚礼", ["wed:grand"]);
    const injected = (_p: EventPacket, optionId: string) => ({ ok: true, text: "会话结算:" + optionId, packet: second });
    const carried = carryOnApply(second, injected);
    expect(carried).not.toBe(second);
    expect(carried.payload?.onApply).toBe(injected);
    expect(carried.payload?.title).toBe("婚礼");
    // 已自带 onApply 的包不覆盖；无注入时原样返回
    const ownPayload = second.payload!;
    const own: EventPacket = { ...second, payload: { ...ownPayload, onApply: injected } };
    expect(carryOnApply(own, () => ({ ok: true, text: "别的", packet: own }))).toBe(own);
    expect(carryOnApply(first, undefined)).toBe(first);
  });
  it("next:true 但返回包无选项时按末步处理，显示结果文案", () => {
    const first = stepPacket("相遇", ["meet:yes"]);
    const empty = stepPacket("相遇", []);
    const view = eventStepView(first, { ok: true, text: "自此相守", packet: empty, next: true });
    expect(view.packet).toBe(first);
    expect(view.settled).toBe(true);
    expect(view.result).toBe("自此相守");
  });
  it("领域结算器两步流转：applyEventOption 优先登记结算器并原样带回 next 与下一步包", () => {
    const data = createDefaultSave(1000);
    const ctx = ctxOf(data, [0], { year: 1, month: 1, day: 1 });
    const first = stepPacket("相遇", ["meet:yes"]);
    const second = stepPacket("婚礼", ["wed:grand"]);
    registerDomainEvents({
      line: "婚育血脉",
      handlers: {},
      appliers: {
        1: (_c, packet, optionId) => (optionId === "meet:yes"
          ? { ok: true, text: "相识已定", packet: second, next: true }
          : { ok: true, text: "婚礼礼成", packet }),
      },
    });
    const r1 = applyEventOption(ctx, first, "meet:yes");
    expect(r1.next).toBe(true);
    expect(r1.packet).toBe(second);
    const r2 = applyEventOption(ctx, r1.packet, "wed:grand");
    expect(r2.next).toBeUndefined();
    expect(r2.text).toBe("婚礼礼成");
    expect(eventStepView(r1.packet, r2).settled).toBe(true);
  });
});

describe("第二批：自定义结算器优先级", () => {
  it("登记后优先于内置 switch，注销后回落内置（type 10 药浴）", () => {
    const data = createDefaultSave(1000);
    data.base.diamond = 1000;
    const id = richMember(data, { jinjie: 5, age: 6, tianz: 100 });
    const ctx = ctxOf(data, [0], { year: 1, month: 8, day: 8 });
    const pkt = medicinalBathHandler(ctx) as EventPacket;
    expect(pkt.type).toBe(10);
    const tianzBefore = getRole1(data, id)!.tianz;
    let calls = 0;
    setEventApplier(10, (_c, p) => { calls += 1; return { ok: true, text: "领域结算接管:" + p.type, packet: p }; });
    expect(getEventApplier(10)).not.toBeNull();
    const custom = applyEventOption(ctx, pkt, "bath:1");
    expect(calls).toBe(1);
    expect(custom.text).toBe("领域结算接管:10");
    // 内置药浴未执行：不扣仙晶、不加天资
    expect(data.base.diamond).toBe(1000);
    expect(getRole1(data, id)!.tianz).toBe(tianzBefore);
    // 注销后回落内置结算（同一个包已被幂等闸标记为已结算，故这里用等价的另一份包模拟「另一次事件」；
    // 同一包重复结算是新增的 guard 用例，见 applyEventOption 幂等段）
    clearEventApplier(10);
    expect(getEventApplier(10)).toBeNull();
    const pkt2: EventPacket = { ...pkt, payload: { ...pkt.payload!, options: [...pkt.payload!.options] } };
    const builtin = applyEventOption(ctx, pkt2, "bath:1");
    expect(builtin.ok).toBe(true);
    expect(getRole1(data, id)!.tianz).toBeGreaterThan(tianzBefore);
  });
});

describe("第二批：领域事件登记 registerDomainEvents", () => {
  it("登记处理器与结算器、槽位元信息改为已实现，重复登记幂等，可清理复原", () => {
    // 2026-12-12 集成后：槽位 3 在静态表里已是「已实现（婚育血脉）」，未登记时只是没有处理器；
    // 本用例验证的是登记/幂等/清理三项，故基线断言改为「已实现但无处理器」。
    expect(slotStatus().find((s) => s.type === 3)).toMatchObject({ implemented: true, hasHandler: false });
    expect(slotOf(3)?.ownerLine).toBe("婚育血脉");
    const handler = (_ctx: EventContext): EventPacket | null => null;
    const applier = (_ctx: EventContext, packet: EventPacket) => ({ ok: true, text: "领域结算", packet });
    const first = registerDomainEvents({ line: "婚育血脉", handlers: { 3: handler }, appliers: { 3: applier } });
    expect(first).toEqual({ line: "婚育血脉", types: [3] });
    const slot = slotOf(3)!;
    expect(slot.implemented).toBe(true);
    expect(slot.ownerLine).toBe("婚育血脉");
    expect(slot.reason).toBe("");
    expect(slot.handler).toBe(handler);
    const st = slotStatus().find((s) => s.type === 3)!;
    expect(st.implemented).toBe(true);
    expect(st.hasHandler).toBe(true);
    expect(getEventApplier(3)).toBe(applier);
    // 重复登记幂等：结果不变、槽位不重复、仍只一条
    const second = registerDomainEvents({ line: "婚育血脉", handlers: { 3: handler }, appliers: { 3: applier } });
    expect(second).toEqual(first);
    expect(slotStatus().filter((s) => s.type === 3)).toHaveLength(1);
    expect(registeredDomainTypes()).toEqual([3]);
    // 清理复原到本模块加载时的槽位基线（已实现 + 归婚育血脉 + 无处理器/无结算器）
    clearDomainEvents();
    const back = slotStatus().find((s) => s.type === 3)!;
    expect(back.implemented).toBe(true);
    expect(back.hasHandler).toBe(false);
    expect(slotOf(3)!.ownerLine).toBe("婚育血脉");
    expect(slotOf(3)!.reason).toBe("");
    expect(slotOf(3)!.handler ?? null).toBeNull();
    expect(getEventApplier(3)).toBeNull();
    expect(registeredDomainTypes()).toEqual([]);
  });
  it("type 越界/非函数/空归属线直接报错，且不污染其他槽位", () => {
    expect(() => registerDomainEvents({ line: "x", handlers: { 34: () => null } })).toThrow(/out of range/);
    expect(() => registerDomainEvents({ line: "x", handlers: { 0: () => null } })).toThrow(/out of range/);
    expect(() => registerDomainEvents({ line: "x", handlers: { 3: undefined as never } })).toThrow(/must be a function/);
    expect(() => registerDomainEvents({ line: "   ", handlers: {} })).toThrow(/line/);
    expect(slotStatus().find((s) => s.type === 3)?.hasHandler).toBe(false);
    expect(registeredDomainTypes()).toEqual([]);
  });
  it("清理后槽位与内置 9 类处理器完整复原", () => {
    registerDomainEvents({ line: "婚育血脉", handlers: { 3: () => null }, appliers: { 3: (_c, p) => ({ ok: true, text: "", packet: p }) } });
    registerDomainEvents({ line: "成员线接续", handlers: { 7: () => null, 19: () => null } });
    clearDomainEvents();
    expect(slotStatus().filter((s) => s.hasHandler).map((s) => s.type)).toEqual([9, 10, 13, 20, 21, 23, 24, 27, 28]);
    expect(registeredDomainTypes()).toEqual([]);
  });
});

describe("第二批：出生公告 ctx.bornIds", () => {
  function birthPacket(): EventPacket {
    return {
      type: 3,
      payload: {
        title: "出生公告", body: "一名新生儿平安出世。", requiresPlayerChoice: false, options: [], successText: "母子平安。",
      },
    };
  }
  function chainDay(data: SaveData, extra: { bornIds?: number[] } = {}): EventPacket[] {
    return runDailyEventChain({ ...ctxOf(data, [0, 0, 0, 0, 0, 0, 0, 0, 0], { year: 1, month: 1, day: 1 }), ...extra });
  }
  it("bornIds 非空且 type 3 有处理器：出生公告排在最前，当日链照跑且不重复发公告", () => {
    const data = createDefaultSave(1000);
    const kid = richMember(data, { jinjie: 5, age: 20, tianz: 100 });
    const seen: number[][] = [];
    registerDomainEvents({
      line: "婚育血脉",
      // 与真实 fertilityHandler 同语义：bornIds 非空才发公告，空则继续走生育门槛（本例无候选 ⇒ null）。
      handlers: {
        3: (c) => {
          const born = c.bornIds ?? [];
          seen.push([...born]);
          return born.length > 0 ? birthPacket() : null;
        },
      },
    });
    const out = chainDay(data, { bornIds: [kid] });
    // 出生公告优先，但不吞当日：1 月 1 日是概率链日，成员 1 人时体能（type 9）命中。
    expect(out.map((p) => p.type)).toEqual([3, 9]);
    expect(out[0].payload?.title).toBe("出生公告");
    // 出生包只发一次：链里那次 type 3 判定拿到的是「bornIds 已清空」的 ctx，
    // 否则会把同一个公告重复发第二遍（旧实现用 return 短路，反而不会重复，但也吞掉了整天）。
    expect(out.filter((p) => p.type === 3)).toHaveLength(1);
    // 处理器被调两次：① 出生公告（bornIds=[kid]）；② 当日链走到 type 3 时的常规判定（bornIds 已清空）。
    // 第二次拿到空 bornIds ⇒ 不会把同一个公告再发一遍（这就是「清空再续链」的必要性）。
    expect(seen).toEqual([[kid], []]);
  });

  it("出生日恰逢 6 月 6 日：出生公告在前，type 7 印记觉醒当日仍然触发", () => {
    // 原作：出生窗走 SJHomehMap.openBirthBaby（cache.sons 队列），不在 1102/dealReceive 链内，
    // 故 6/6 出生当天既弹出生窗、也照常跑定时型印记觉醒。旧实现出生日直接 return 会整天吞掉 type 7。
    const data = createDefaultSave(1000);
    const kid = richMember(data, { jinjie: 1, age: 4, tianz: 120 });
    registerAllDomainEvents();
    const out = runDailyEventChain({ ...ctxOf(data, [0, 0, 0, 0, 0, 0], { year: 1, month: 6, day: 6 }), bornIds: [kid] });
    expect(out.map((p) => p.type)).toEqual([3, 7]);
    expect(out[0].payload?.title).toBe("新生儿");
    expect(out[1].payload?.title).toBe("印记觉醒");
  });
  it("非链日（1月2日）也先发出生公告", () => {
    const data = createDefaultSave(1000);
    const kid = richMember(data, { jinjie: 5, age: 20, tianz: 100 });
    registerDomainEvents({ line: "婚育血脉", handlers: { 3: () => birthPacket() } });
    const out = runDailyEventChain({ ...ctxOf(data, [0], { year: 1, month: 1, day: 2 }), bornIds: [kid] });
    expect(out.map((p) => p.type)).toEqual([3]);
  });
  it("type 3 无处理器：bornIds 非空不报错，照常走概率链（体能命中）", () => {
    const data = createDefaultSave(1000);
    const kid = richMember(data, { jinjie: 5, age: 20, tianz: 100 });
    const out = chainDay(data, { bornIds: [kid] });
    expect(out.map((p) => p.type)).toEqual([9]);
  });
  it("type 3 处理器返回 null：不吞当日，照常续链", () => {
    const data = createDefaultSave(1000);
    const kid = richMember(data, { jinjie: 5, age: 20, tianz: 100 });
    registerDomainEvents({ line: "婚育血脉", handlers: { 3: () => null } });
    const out = chainDay(data, { bornIds: [kid] });
    expect(out.map((p) => p.type)).toEqual([9]);
  });
});

describe("第二批：GameSession 出生公告接线", () => {
  it("把 dayRefresh 产出的 bornIds 传进链；链后保留、次日开头清空（同一天不重复发）", () => {
    // P2-C 收口：旧实现在链后立刻 length=0，同日新增消费者（成就/邮件/统计）只能读到空。
    // 现在把清空挪到「每个游戏日开头」，链跑完保留当日新生儿；次日开头清掉，不会重复公告。
    const session = new GameSession({ storage: new MemoryStorage() });
    session.newGame();
    session.start();
    const data = session.data;
    // 造一个当日出世的胚胎：dayRefresh 先 day--，<=0 时清胚胎标记、删行、把 id 推进 events.bornIds。
    const kidId = addMember(data, { jinjie: 1, age: 0, embryonic: 1 } as never);
    (data.embryonicRole.objs as Record<string, { id: number; day: number }>)[String(kidId)] = { id: kidId, day: 1 };
    const seen: number[][] = [];
    registerDomainEvents({
      line: "婚育血脉",
      handlers: { 3: (c) => { seen.push([...(c.bornIds ?? [])]); return null; } },
    });
    session.advanceDays(1);
    expect(session.getDate()).toEqual({ year: 1, month: 1, day: 2 });
    expect(seen[0]).toEqual([kidId]);
    // 链后保留：同日后续消费者仍能读到本日新生儿。
    expect(session.settlementEvents.bornIds).toEqual([kidId]);
    // 次日开头清空：bornIds 归零 ⇒ 次日链的出生公告前置判定不会命中，昨日新生儿不会被再公告
    // （type 3 处理器此时根本不会被调用，故只断言集合已空）。
    session.advanceDays(1);
    expect(session.settlementEvents.bornIds).toEqual([]);
    expect(seen).toHaveLength(1);
    session.stopAutosave();
  });
});

// ===================== 集成（四条领域线登记 / 末步幂等闸） =====================

describe("集成：四条领域线登记进游戏", () => {
  it("registerAllDomainEvents 一次登记全部领域线：槽位已实现、处理器与结算器齐全", () => {
    const results = registerAllDomainEvents();
    // 顺序即 DOMAIN_LINES 的登记顺序：P1 四条 + P2-A 四条 + P2-B 战斗事件线（对手家族线随 30 号事件接入）
    // + P2-C 天降神物线（33 直开窗）。
    expect(results.map((r) => r.line)).toEqual([
      "婚育血脉", "成员线", "经营线", "功法线", "宝物线", "炼器线", "炼丹线", "制符线", "战斗事件线", "对手家族", "天降神物",
    ]);
    expect(registeredDomainTypes()).toEqual([...DOMAIN_EVENT_TYPES]);
    for (const type of DOMAIN_EVENT_TYPES) {
      const st = slotStatus().find((s) => s.type === type)!;
      expect(st, "type " + type + " 槽位").toMatchObject({ implemented: true, hasHandler: true });
      expect(slotOf(type)?.reason, "type " + type + " 未实现原因应清空").toBe("");
      // type 7 印记觉醒是自动结算型：处理期即落盘、包内无选项，按契约不需要 applier。
      // type 33 天降神物同样是自动型：年度清聚合与显物在处理器内完成，领取写在自己的窗口里，
      // 不经过事件选项流，故也没有 applier。
      if (type !== 7 && type !== 33) expect(getEventApplier(type), "type " + type + " 领域结算器").not.toBeNull();
    }
    // 重复登记幂等：类型集合不变
    registerAllDomainEvents();
    expect(registeredDomainTypes()).toEqual([...DOMAIN_EVENT_TYPES]);
  });

  it("GameSession 构造即完成登记（真机入口，不依赖调用方记得登记）", () => {
    const session = new GameSession({ storage: new MemoryStorage() });
    expect(registeredDomainTypes()).toEqual([...DOMAIN_EVENT_TYPES]);
    expect(session.data).toBeTruthy();
    session.stopAutosave();
  });

  it("已登记类型不再回落「该事件尚未实现结算」；未登记类型仍回落", () => {
    registerAllDomainEvents();
    const data = createDefaultSave(1000);
    const ctx = { data, deps: { config: defaultGameConfig, rng: seqRandom([0]) }, date: { year: 1, month: 1, day: 2 } };
    const declinePkt: EventPacket = {
      type: 29,
      payload: {
        title: "功法坊市", body: "…", requiresPlayerChoice: true,
        options: [{ id: "decline", label: "暂不购买", applySpec: { decline: true } }],
      },
    };
    expect(applyEventOption(ctx, declinePkt, "decline").text).not.toContain("尚未实现结算");
    // 未登记类型改用 33 天降神物（P2-C 才接）：6/16/22/30 已在本批登记，不能再当「未实现」样本。
    const p2: EventPacket = {
      type: 33,
      payload: { title: "天降神物", body: "…", requiresPlayerChoice: true, options: [{ id: "x", label: "x" }] },
    };
    expect(applyEventOption(ctx, p2, "x").text).toContain("尚未实现结算");
  });
});

describe("集成：applyEventOption 末步幂等闸", () => {
  it("同一个包结算两次只落盘一次，第二次回「该事件已结算」", () => {
    resetSettledEventPackets();
    const data = createDefaultSave(1000);
    data.base.diamond = 1000;
    const id = richMember(data, { jinjie: 5, age: 6, tianz: 100 });
    const pkt: EventPacket = medicinalBathHandler(ctxOf(data, [0], { year: 1, month: 8, day: 8 }))!;
    const ctx = { data, deps: { config: defaultGameConfig, rng: seqRandom([0, 0, 0]) }, date: { year: 1, month: 8, day: 8 } };
    const before = getRole1(data, id)!.tianz;
    const first = applyEventOption(ctx, pkt, "bath:1");
    expect(first.ok).toBe(true);
    expect(isEventPacketSettled(pkt)).toBe(true);
    const afterFirst = getRole1(data, id)!.tianz;
    expect(afterFirst).toBeGreaterThan(before);
    const diamondAfterFirst = data.base.diamond;
    const second = applyEventOption(ctx, pkt, "bath:1");
    expect(second.ok).toBe(false);
    expect(second.text).toBe("该事件已结算。");
    expect(getRole1(data, id)!.tianz).toBe(afterFirst);
    expect(data.base.diamond).toBe(diamondAfterFirst);
    resetSettledEventPackets();
    expect(isEventPacketSettled(pkt)).toBe(false);
  });

  it("写盘后返回 ok=false（wrote:true）的包也登记，第二次不再执行", () => {
    resetSettledEventPackets();
    const data = createDefaultSave(1000);
    let writes = 0;
    // 模拟 type 20 气运推演「凶」档：先扣费/写负值，再因语义为负返回 ok=false。
    setEventApplier(20, (_ctx, pkt) => {
      writes += 1;
      data.base.tuiyan -= 300;
      return { ok: false, wrote: true, text: "气运「凶」：天资 -20。", packet: pkt };
    });
    const pkt: EventPacket = {
      type: 20,
      payload: { title: "气运推演", body: "…", requiresPlayerChoice: true, options: [{ id: "infer", label: "推演" }] },
    };
    const ctx = { data, deps: { config: defaultGameConfig, rng: seqRandom([0]) }, date: { year: 1, month: 1, day: 2 } };
    const first = applyEventOption(ctx, pkt, "infer");
    expect(first.ok).toBe(false);
    expect(first.wrote).toBe(true);
    expect(writes).toBe(1);
    expect(isEventPacketSettled(pkt)).toBe(true);
    const tuiyanAfterFirst = data.base.tuiyan;
    const second = applyEventOption(ctx, pkt, "infer");
    expect(second.text).toBe("该事件已结算。");
    expect(writes).toBe(1);
    expect(data.base.tuiyan).toBe(tuiyanAfterFirst);
    resetSettledEventPackets();
  });

  it("中间步 next:true 也记入幂等表，下一步包是新对象可继续结算", () => {
    resetSettledEventPackets();
    const data = createDefaultSave(1000);
    const first = stepPacket("相遇", ["meet:yes"]);
    const second = stepPacket("婚礼", ["wed:grand"]);
    setEventApplier(1, () => ({ ok: true, text: "相识", packet: second, next: true }));
    const ctx = { data, deps: { config: defaultGameConfig, rng: seqRandom([0]) }, date: { year: 1, month: 1, day: 2 } };
    const step1 = applyEventOption(ctx, first, "meet:yes");
    expect(step1.next).toBe(true);
    expect(isEventPacketSettled(first)).toBe(true);
    expect(isEventPacketSettled(second)).toBe(false);
    const step2 = applyEventOption(ctx, second, "wed:grand");
    expect(step2.ok).toBe(true);
    expect(applyEventOption(ctx, first, "meet:yes").ok).toBe(false);
  });
});

describe("集成：奇物商人逐件选购多步链（next 新包 / 幂等 / 离开）", () => {
  it("买 1 件 → next 新包；重放旧包被幂等闸拦截；新包可继续买并离开落定", () => {
    registerAllDomainEvents();
    resetSettledEventPackets();
    const data = createDefaultSave(1000);
    data.base.gold = 100;
    const targetId = richMember(data, { jinjie: 5, age: 20, tianz: 100 });
    const propRows = defaultGameConfig.rows("lz_prop") as Array<{ id: number }>;
    const p1 = propRows[0]!.id;
    const p2 = propRows[1]!.id;
    const pkt: EventPacket = {
      type: 11,
      roleIds: [targetId],
      payload: {
        title: "奇物商人",
        body: "可逐件选购。",
        requiresPlayerChoice: true,
        successText: "交易完成，奇物入库。",
        failureText: "未做成买卖。",
        details: { targetId, traderId: 0, traderDes: "行商" },
        options: [
          { id: "trade:1", label: "买下甲", cost: [{ type: 1, amount: 10, label: "灵石" }], applySpec: { tradeId: 1, propId: p1, num: 1, need: [1, 10] } },
          { id: "trade:2", label: "买下乙", cost: [{ type: 1, amount: 20, label: "灵石" }], applySpec: { tradeId: 2, propId: p2, num: 1, need: [1, 20] } },
          { id: "decline", label: "离开摊位", detail: "本次不购买", applySpec: { decline: true } },
        ],
      },
    };
    const ctx = ctxOf(data, [0], { year: 20, month: 1, day: 1 });
    const step1 = applyEventOption(ctx, pkt, "trade:1");
    expect(step1.ok).toBe(true);
    expect(step1.next).toBe(true);
    expect(step1.packet).not.toBe(pkt);
    expect(isEventPacketSettled(pkt)).toBe(true);
    expect(isEventPacketSettled(step1.packet)).toBe(false);
    expect(data.base.gold).toBe(90);
    expect(step1.packet.payload!.options.map((o) => o.id)).toEqual(["trade:2", "decline"]);
    // 旧包重放被幂等闸拦截：不二次扣费/入库。
    const replay = applyEventOption(ctx, pkt, "trade:1");
    expect(replay.ok).toBe(false);
    expect(replay.text).toBe("该事件已结算。");
    expect(data.base.gold).toBe(90);
    // 新包上用旧选项 id 失败但不登记幂等，仍可继续买或离开。
    const stale = applyEventOption(ctx, step1.packet, "trade:1");
    expect(stale.ok).toBe(false);
    expect(stale.text).toContain("选项不存在");
    expect(isEventPacketSettled(step1.packet)).toBe(false);
    const step2 = applyEventOption(ctx, step1.packet, "trade:2");
    expect(step2.ok).toBe(true);
    expect(step2.next).toBe(true);
    expect(isEventPacketSettled(step1.packet)).toBe(true);
    expect(data.base.gold).toBe(70);
    expect(step2.packet.payload!.options.map((o) => o.id)).toEqual(["decline"]);
    expect(step2.packet.payload!.details?.boughtTradeIds).toEqual([1, 2]);
    const left = applyEventOption(ctx, step2.packet, "decline");
    expect(left.ok).toBe(true);
    expect(left.next).toBeUndefined();
    expect(left.text).toBe("已购 2 种奇物，离开摊位。");
    expect(isEventPacketSettled(step2.packet)).toBe(true);
    expect(data.base.gold).toBe(70);
    const leftReplay = applyEventOption(ctx, step2.packet, "decline");
    expect(leftReplay.ok).toBe(false);
    expect(leftReplay.text).toBe("该事件已结算。");
    resetSettledEventPackets();
  });
});


describe("P2-A 集成：结算器抛错不卡窗（P2 接口与边界 §6.1）", () => {
  const packet: EventPacket = {
    type: 4,
    payload: {
      title: "t", body: "b", requiresPlayerChoice: true,
      options: [{ id: "a", label: "A" }],
      failureText: "此次结算失败，未改动任何数值。",
    },
  };

  it("注入结算器抛错 → 返回失败句、ok=false，且不把异常抛给调用方", () => {
    const out = settleOption({
      packet,
      optionId: "a",
      injected: () => { throw new Error("boom"); },
      fallback: () => ({ ok: true, text: "不该走到这里", packet }),
      failureText: packet.payload?.failureText,
    });
    expect(out.error).toBeInstanceOf(Error);
    expect(out.result.ok).toBe(false);
    expect(out.result.text).toBe("此次结算失败，未改动任何数值。");
  });

  it("未注入时走回退结算；回退抛错同样被收口", () => {
    const ok = settleOption({ packet, optionId: "a", fallback: () => ({ ok: true, text: "ok", packet }) });
    expect(ok.error).toBeUndefined();
    expect(ok.result.ok).toBe(true);

    const bad = settleOption({ packet, optionId: "a", fallback: () => { throw new Error("fallback boom"); } });
    expect(bad.result.ok).toBe(false);
    expect(bad.result.text).toContain("结算未能完成");
  });
});

describe("第 6 轮：事件链减密跳过日（eventChainSkipDays / eventChainSkipExempt）", () => {
  function stubPacket(type: number): EventPacket {
    return { type, payload: { title: "桩" + type, body: "桩", requiresPlayerChoice: true, options: [{ id: "ok", label: "收下" }] } };
  }
  /** 静默 1..33 全部处理器（含内置 9 类），再按用例挂桩；afterEach 恢复默认实现与平衡层。 */
  function silenceAll(): void {
    for (let t = 1; t <= 33; t++) setEventHandler(t, () => null);
  }
  afterEach(() => {
    for (let t = 1; t <= 33; t++) clearEventHandler(t);
    resetBalance();
  });

  it("DEFAULTS 不跳过：11 日仍跑完整概率链（首命中即停），普通非链日返回空", () => {
    silenceAll();
    const calls: number[] = [];
    setEventHandler(1, () => { calls.push(1); return null; });
    setEventHandler(9, () => { calls.push(9); return stubPacket(9); });
    setEventHandler(11, () => { calls.push(11); return stubPacket(11); });
    const data = newSave();
    const out = runDailyEventChain(ctxOf(data, [0], { year: 2, month: 1, day: 11 }));
    expect(out.map((p) => p.type)).toEqual([9]);
    expect(calls).toEqual([1, 9]);
    expect(runDailyEventChain(ctxOf(data, [0], { year: 2, month: 1, day: 2 }))).toEqual([]);
  });

  it("跳过日只跑豁免白名单：非豁免 handler 不被调用（不掷骰），豁免按升序、首命中即停", () => {
    configureBalance({ eventChainSkipDays: [11, 21], eventChainSkipExempt: [2, 14, 17] });
    silenceAll();
    const calls: number[] = [];
    setEventHandler(2, () => { calls.push(2); return null; });
    setEventHandler(6, () => { calls.push(6); return stubPacket(6); });
    setEventHandler(9, () => { calls.push(9); return stubPacket(9); });
    setEventHandler(14, () => { calls.push(14); return null; });
    setEventHandler(17, () => { calls.push(17); return stubPacket(17); });
    const data = newSave();
    expect(runDailyEventChain(ctxOf(data, [0], { year: 2, month: 1, day: 11 })).map((p) => p.type)).toEqual([17]);
    expect(calls).toEqual([2, 14, 17]);
    calls.length = 0;
    expect(runDailyEventChain(ctxOf(data, [0], { year: 2, month: 1, day: 21 })).map((p) => p.type)).toEqual([17]);
    expect(calls).toEqual([2, 14, 17]);
    // 1 日仍走完整链：升序先遇非豁免的 6 即停，后面的 17 不跑
    calls.length = 0;
    expect(runDailyEventChain(ctxOf(data, [0], { year: 2, month: 1, day: 1 })).map((p) => p.type)).toEqual([6]);
    expect(calls).toEqual([2, 6]);
  });

  it("豁免只在原链日的跳过日生效；未配跳过日时 11 日仍走完整链", () => {
    configureBalance({ eventChainSkipDays: [11], eventChainSkipExempt: [2] });
    silenceAll();
    let called = 0;
    setEventHandler(2, () => { called++; return stubPacket(2); });
    const data = newSave();
    // 2 日不是链日：即便豁免有 2 也不跑
    expect(runDailyEventChain(ctxOf(data, [0], { year: 2, month: 1, day: 2 }))).toEqual([]);
    expect(called).toBe(0);
    expect(runDailyEventChain(ctxOf(data, [0], { year: 2, month: 1, day: 11 })).map((p) => p.type)).toEqual([2]);
    expect(called).toBe(1);
    // 跳过日清空：豁免列表不生效，11 日回到完整链（2 不命中时轮到 9）
    configureBalance({ eventChainSkipDays: [], eventChainSkipExempt: [2] });
    called = 0;
    setEventHandler(2, () => { called++; return null; });
    setEventHandler(9, () => stubPacket(9));
    expect(runDailyEventChain(ctxOf(data, [0], { year: 2, month: 1, day: 11 })).map((p) => p.type)).toEqual([9]);
    expect(called).toBe(1);
  });

  it("跳过日且豁免为空 → 直接返回空；豁免里有未登记 handler（31/32）也不报错", () => {
    configureBalance({ eventChainSkipDays: [11, 21], eventChainSkipExempt: [] });
    silenceAll();
    let called = 0;
    setEventHandler(9, () => { called++; return stubPacket(9); });
    const data = newSave();
    expect(runDailyEventChain(ctxOf(data, [0], { year: 2, month: 1, day: 11 }))).toEqual([]);
    expect(called).toBe(0);
    configureBalance({ eventChainSkipDays: [11, 21], eventChainSkipExempt: [31, 32] });
    expect(runDailyEventChain(ctxOf(data, [0], { year: 2, month: 1, day: 21 }))).toEqual([]);
  });

  it("1 日恒不跳过：跳过日列表写了 1，1 月 1 日仍先判天降神物 33，未命中再跑完整链", () => {
    configureBalance({ eventChainSkipDays: [1, 11, 21], eventChainSkipExempt: [] });
    silenceAll();
    setEventHandler(33, () => stubPacket(33));
    const data = newSave();
    expect(runDailyEventChain(ctxOf(data, [0], { year: 2, month: 1, day: 1 })).map((p) => p.type)).toEqual([33]);
    setEventHandler(33, () => null);
    setEventHandler(9, () => stubPacket(9));
    expect(runDailyEventChain(ctxOf(data, [0], { year: 2, month: 1, day: 1 })).map((p) => p.type)).toEqual([9]);
  });

  it("定时事件与出生公告不受跳过日影响：8/8 药浴照出；11 日有新生儿时出生公告仍排在前且当日链被节流", () => {
    configureBalance({ eventChainSkipDays: [11, 21], eventChainSkipExempt: [] });
    silenceAll();
    setEventHandler(10, () => stubPacket(10));
    setEventHandler(3, (ctx) => ((ctx.bornIds?.length ?? 0) > 0 ? stubPacket(3) : null));
    setEventHandler(9, () => stubPacket(9));
    const data = newSave();
    expect(runDailyEventChain(ctxOf(data, [0], { year: 2, month: 8, day: 8 })).map((p) => p.type)).toEqual([10]);
    const out = runDailyEventChain({ ...ctxOf(data, [0], { year: 2, month: 1, day: 11 }), bornIds: [999] });
    expect(out.map((p) => p.type)).toEqual([3]);
    // 非跳过日的出生日：公告在前，概率链照常在后
    const out1 = runDailyEventChain({ ...ctxOf(data, [0], { year: 2, month: 1, day: 1 }), bornIds: [999] });
    expect(out1.map((p) => p.type)).toEqual([3, 9]);
  });

  it("首次猎兽不会因跳过日顺延丢失：11 日不调用猎兽也不写 liesou，下一个完整链日仍命中强制首次", () => {
    configureBalance({ eventChainSkipDays: [11, 21], eventChainSkipExempt: [1, 2] });
    silenceAll();
    const data = newSave();
    const id = richMember(
      data,
      { xing: "测", ming: "者", stamp: 1, embryonic: 0, death: 0, age: 30, jinjie: 5, tianz: 100, body: defaultGameConfig.rows("lz_body")[0]!.id },
      {},
      { att: 100000, hp: 100000, def: 100000, speed: 9000 },
    );
    let huntCalls = 0;
    setEventHandler(6, (ctx) => { huntCalls++; return huntHandler(ctx); });
    // 14 年 1 月 11 日：跳过日且 6 非豁免，不调用也不落盘
    const skip = runDailyEventChain(ctxOf(data, [0], { year: 14, month: 1, day: 11 }));
    expect(skip).toEqual([]);
    expect(huntCalls).toBe(0);
    expect(data.base.liesou).toBe(0);
    // 14 年 2 月 1 日：下一个完整链日，h6 首次强制仍生效（月数 ≥ 60、liesou≤0）
    const full = runDailyEventChain(ctxOf(data, [0], { year: 14, month: 2, day: 1 }));
    expect(huntCalls).toBe(1);
    expect(full.map((p) => p.type)).toEqual([6]);
    expect(full[0]!.roleIds).toEqual([id]);
    expect((full[0]!.payload?.details as { first?: boolean } | undefined)?.first).toBe(true);
    expect(data.base.liesou).toBe(0);
  });
});
