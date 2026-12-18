import { afterEach, describe, expect, it } from "vitest";
import {
  autoPrestigeEnabled, balanceSnapshot, configureBalance, estateGuaranteeMonth,
  PLAYABLE_BALANCE, resetBalance, shopGongfaLvDivisor,
} from "../../src/core/balance.js";
import { autoPromotePrestige } from "../../src/core/prestige.js";
import { createSettlementEvents, settleOneDay } from "../../src/core/timeSettlement.js";
import { buyGongfaCandidates, buyGongfaHandler } from "../../src/core/events/domain/cultivation.js";
import { domain as economyDomain } from "../../src/core/events/domain/economy.js";
import type { EventContext } from "../../src/core/events/types.js";
import { addMember, depsWith, newSave, seqRandom } from "./fixture-helpers.js";

afterEach(() => resetBalance());

function ctxOf(data: ReturnType<typeof newSave>, seq: number[], date: { year: number; month: number; day: number }): EventContext {
  return { data, deps: { config: depsWith(1).config, rng: seqRandom(seq) }, date } as EventContext;
}
/** 确定性 RNG 序列：0 → 最小掷点（必过概率）；0.999 → 最大掷点（必不过概率）。 */
const MISS = 0.999;

describe("平衡层：自动升阶 / 产业保底 / 功法坊市等级压缩", () => {
  it("默认口径不变：三项均关闭/空/1", () => {
    expect(balanceSnapshot().autoPrestige).toBe(false);
    expect(balanceSnapshot().estateUnlockMonths).toEqual({});
    expect(balanceSnapshot().shopGongfaLvDiv).toBe(1);
    expect(autoPrestigeEnabled()).toBe(false);
    expect(estateGuaranteeMonth(3)).toBe(0);
    expect(shopGongfaLvDivisor()).toBe(1);
  });

  it("configureBalance 校验：产业保底只收 2..8 的正整数月，非法压缩除数回落 1", () => {
    configureBalance({
      estateUnlockMonths: { 1: 10, 2: 20, 3: -5, 4: 88.9, 8: 349, 9: 30, x: 60 } as Record<number, number>,
      shopGongfaLvDiv: 0,
    });
    expect(balanceSnapshot().estateUnlockMonths).toEqual({ 2: 20, 4: 88, 8: 349 });
    expect(estateGuaranteeMonth(8)).toBe(349);
    expect(estateGuaranteeMonth(3)).toBe(0);
    expect(shopGongfaLvDivisor()).toBe(1);
    configureBalance({ shopGongfaLvDiv: 7.9 });
    expect(shopGongfaLvDivisor()).toBe(7);
    configureBalance({ estateUnlockMonths: undefined as unknown as Record<number, number> });
    expect(balanceSnapshot().estateUnlockMonths).toEqual({});
  });

  it("线上 PLAYABLE_BALANCE：自动升阶开启，产业保底日程与功法压缩除数落位", () => {
    configureBalance(PLAYABLE_BALANCE);
    expect(autoPrestigeEnabled()).toBe(true);
    expect(shopGongfaLvDivisor()).toBe(5);
    for (const [kind, month] of [[3, 49], [4, 109], [5, 169], [6, 229], [7, 289], [8, 349]] as const) {
      expect(estateGuaranteeMonth(kind)).toBe(month);
    }
  });
});

describe("评价自动升阶", () => {
  it("autoPromotePrestige 连升多阶并按阶发奖；声势不足后停止", () => {
    const data = newSave();
    const deps = depsWith(7);
    addMember(data, { stamp: 1, tianz: 1, flairId: 1, age: 20 });
    data.shijiaInfo.titId = 1;
    data.shijiaInfo.impetus = 542;
    const beforeDiamond = data.base.diamond;
    const beforeTuiyan = data.base.tuiyan;
    const res = autoPromotePrestige(data, deps);
    // 门槛：2 阶 50 / 3 阶 100 / 4 阶 150 / 5 阶 200 / 6 阶 300 / 7 阶 400 / 8 阶 500 / 9 阶 600 → 542 声势升到 8 阶
    expect(res.ups).toBe(7);
    expect(res.titId).toBe(8);
    expect(data.shijiaInfo.titId).toBe(8);
    // 阶 2..5 各发 仙晶50/推演点50，阶 6..8 各发 仙晶60/推演点60
    expect(data.base.diamond - beforeDiamond).toBe(4 * 50 + 3 * 60);
    expect(data.base.tuiyan - beforeTuiyan).toBe(4 * 50 + 3 * 60);
    const again = autoPromotePrestige(data, deps);
    expect(again.ups).toBe(0);
    expect(again.titId).toBe(8);
  });

  it("每日结算仅在 autoPrestige 开启时自动升阶（默认手动口径不变）", () => {
    const data = newSave();
    addMember(data, { stamp: 1, tianz: 1, flairId: 1, age: 20, jinjie: 1 });
    data.shijiaInfo.titId = 1;
    data.shijiaInfo.impetus = 120;
    const deps = depsWith(3);
    const events = createSettlementEvents();
    settleOneDay({ data, deps, events }, { year: 5, month: 1, day: 2 });
    expect(data.shijiaInfo.titId).toBe(1);
    configureBalance({ autoPrestige: true });
    settleOneDay({ data, deps, events }, { year: 5, month: 1, day: 3 });
    // 门槛 50 / 100 两阶可达，下一阶 150 > 120
    expect(data.shijiaInfo.titId).toBe(3);
  });
});

describe("产业首次解锁保底", () => {
  it("未到保底月不触发；到月后无视评价阶与成员境界/年龄门槛，必出该 kind 机缘", () => {
    configureBalance({ estateUnlockMonths: { 3: 49 } });
    // 总月数 48（第 4 年末）：未到月
    const early = newSave();
    addMember(early, { stamp: 1, tianz: 1, flairId: 1, age: 20, jinjie: 1 });
    early.shijiaInfo.titId = 1;
    expect(economyDomain.handlers[2]!(ctxOf(early, [MISS], { year: 4, month: 12, day: 11 }))).toBeNull();

    // 总月数 49：到月；成员仅 20 岁 / 境 1、评价阶 1（远低于行内 last_lv=3 / last_realm=12），仍保底给出药园机缘
    const data = newSave();
    addMember(data, { stamp: 1, tianz: 1, flairId: 1, age: 20, jinjie: 1 });
    data.shijiaInfo.titId = 1;
    const packet = economyDomain.handlers[2]!(ctxOf(data, [MISS, 0, 0], { year: 5, month: 1, day: 11 }));
    expect(packet).not.toBeNull();
    expect(packet!.type).toBe(2);
    expect(packet!.kind).toBe(3);
    expect(packet!.payload!.details?.guaranteed).toBe(true);
    expect(packet!.payload!.details?.estateKind).toBe(3);
    // 保底只保留能成功拿到药园（102）的档位：全部选项 rate > 0
    for (const opt of packet!.payload!.options) {
      expect(Number(opt.applySpec?.rate)).toBeGreaterThan(0);
    }
    // 处理器不写盘
    expect(data.chanyInfo.objs["102"]).toBeUndefined();
  });

  it("保底取行优先挑有可负担选项的行：资源清零时不会弹出全禁用选项", () => {
    configureBalance({ estateUnlockMonths: { 3: 49 } });
    const data = newSave();
    addMember(data, { stamp: 1, tianz: 1, flairId: 1, age: 20, jinjie: 1 });
    data.shijiaInfo.titId = 1;
    data.base.gold = 0;
    data.base.diamond = 0;
    data.base.tuiyan = 0;
    data.base.shenyuan = 0; // 神源可替灵石/仙晶付费，一并清零才是真正付不起
    // 末位行 rng=1：未过滤时选中表内最后一行（仅付费档，全禁用）；过滤后可负担行里最后一行仍应有可用选项
    const packet = economyDomain.handlers[2]!(ctxOf(data, [MISS, 0, 1], { year: 5, month: 1, day: 11 }));
    expect(packet).not.toBeNull();
    expect(packet!.payload!.options.some((o) => !o.disabled)).toBe(true);
    expect(packet!.payload!.details?.guaranteed).toBe(true);
  });

  it("该产业建成后不再保底，恢复原作概率门槛（掷点不中即无事件）", () => {
    configureBalance({ estateUnlockMonths: { 3: 49 } });
    const data = newSave();
    addMember(data, { stamp: 1, tianz: 1, flairId: 1, age: 20, jinjie: 1 });
    data.shijiaInfo.titId = 1;
    data.chanyInfo.objs["102"] = { id: 102, count: 1, lock: [], add: 0 } as never;
    expect(economyDomain.handlers[2]!(ctxOf(data, [MISS, MISS], { year: 5, month: 1, day: 11 }))).toBeNull();
  });

  it("保底机缘可结算：选中必成档后写入场所并重算月收", () => {
    configureBalance({ estateUnlockMonths: { 3: 49 } });
    const data = newSave();
    const targetId = addMember(data, { stamp: 1, tianz: 1, flairId: 1, age: 20, jinjie: 1 });
    data.shijiaInfo.titId = 1;
    // 第 1 个随机数让灵田门槛落空，后两个 0 锁定首个保底行与首名候选人（表中首行是免费 100% 得药园）
    const packet = economyDomain.handlers[2]!(ctxOf(data, [MISS, 0, 0], { year: 5, month: 1, day: 11 }))!;
    expect(packet).not.toBeNull();
    const opt = packet.payload!.options.find((o) => !o.disabled && (o.cost ?? []).length === 0)!;
    expect(opt).toBeDefined();
    expect(Number(opt.applySpec?.rate)).toBeGreaterThan(0);
    const res = economyDomain.appliers[2]!(
      { data, deps: { config: depsWith(1).config, rng: seqRandom([0]) }, date: { year: 5, month: 1, day: 11 } } as EventContext,
      packet,
      opt.id,
    );
    expect(res.ok).toBe(true);
    expect(Number(data.chanyInfo.objs["102"]?.count)).toBe(1);
    expect(Number(data.base.goldAdd)).toBeGreaterThan(0);
    expect(String(data.roleInfo4.roleSp[String(targetId)] ?? "")).toContain("|sp4-");
  });
});

describe("功法坊市：通用功法图腾等级压缩", () => {
  function shopData() {
    const data = newSave();
    data.jzttInfo.id = 201;
    data.jzttInfo.lv = 4;
    data.gfInfo.objs = {};
    addMember(data, { stamp: 1, tianz: 1, flairId: 1, jinjie: 5, age: 20 }, { gongfa: [], gongfaAdd: {} });
    return data;
  }
  const shopCtx = (data: ReturnType<typeof newSave>, seq: number[] = [0]): EventContext =>
    ({ data, deps: { config: depsWith(1).config, rng: seqRandom(seq) }, date: { year: 20, month: 1, day: 11 } } as EventContext);

  it("默认口径：图腾 4 级时候选为空；压缩后图腾 4 级开放前 20 部，5 级 25 部，10 级 50 部", () => {
    const data = shopData();
    expect(buyGongfaCandidates(shopCtx(data))).toEqual([]);
    configureBalance({ shopGongfaLvDiv: 5 });
    // 真实试玩档图腾长期停在 1 级：压缩后仍有第一档 5 部可买（旧口径候选为空）
    data.jzttInfo.lv = 1;
    const lv1 = buyGongfaCandidates(shopCtx(data));
    expect(lv1.length).toBe(5);
    expect(lv1.every((g) => Number(g.kind) === 2 && Number(g.lv) <= 5)).toBe(true);
    data.jzttInfo.lv = 4;
    const lv4 = buyGongfaCandidates(shopCtx(data));
    expect(lv4.length).toBe(20);
    expect(lv4.every((g) => Number(g.kind) === 2 && Number(g.lv) <= 20)).toBe(true);
    data.jzttInfo.lv = 5;
    expect(buyGongfaCandidates(shopCtx(data)).length).toBe(25);
    data.jzttInfo.lv = 10;
    expect(buyGongfaCandidates(shopCtx(data)).length).toBe(50);
  });

  it("压缩后功法坊市处理器在图腾 4 级 / 总月数 229 时能正常产出事件包", () => {
    configureBalance({ shopGongfaLvDiv: 5 });
    const data = shopData();
    const packet = buyGongfaHandler(shopCtx(data, [0, 0, 0]));
    expect(packet).not.toBeNull();
    expect(packet!.type).toBe(29);
    const gongId = Number(packet!.payload!.details?.gongId);
    expect(gongId).toBeGreaterThanOrEqual(4001);
    expect(gongId).toBeLessThanOrEqual(4020);
  });
});
