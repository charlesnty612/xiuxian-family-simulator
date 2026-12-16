import { describe, expect, it } from "vitest";
import { createDefaultSave } from "../../src/core/defaultSave.js";
import {
  SHENYUAN_SUBSTITUTE_RATE, checkConst, checkConstAll, useConst, useConstAll,
} from "../../src/core/settlement.js";
import { crisisAvoid, crisisAvoidCost } from "../../src/core/crisis.js";
import {
  ACCELERATION_DURATION_MS, applyLocalAcceleration, canActivateAcceleration,
} from "../../src/ui/windows/JiasuWindow.js";
import { totalMonthsOf } from "../../src/ui/shell/unlock.js";

/**
 * 神源替代规则：灵石（type 1）或仙晶（type 2）不足时，可用神源补足差额。
 * 汇率固定 1 神源 = 100 仙晶 = 1000 灵石；整枚神源兑开，用不完的零头留在原币种。
 * 多笔费用共用神源池，必须合并预检 + 原子扣费，不能在扣到一半时才失败。
 */

function saveWith(over: { gold?: number; diamond?: number; shenyuan?: number }): ReturnType<typeof createDefaultSave> {
  const data = createDefaultSave(1000);
  if (over.gold !== undefined) data.base.gold = over.gold;
  if (over.diamond !== undefined) data.base.diamond = over.diamond;
  if (over.shenyuan !== undefined) data.base.shenyuan = over.shenyuan;
  return data;
}

describe("神源替代：汇率与单笔 checkConst/useConst", () => {
  it("汇率常量：1 神源 = 1000 灵石 = 100 仙晶", () => {
    expect(SHENYUAN_SUBSTITUTE_RATE).toEqual({ 1: 1000, 2: 100 });
  });

  it("checkConst：灵石不足时按差额折算神源，够则通过、不够则拒绝", () => {
    const data = saveWith({ gold: 200, shenyuan: 1 });
    expect(checkConst(data, [1, 200])).toBe(true); // 自身余额够，不动神源
    expect(checkConst(data, [1, 1200])).toBe(true); // 缺 1000 → 1 神源
    expect(checkConst(data, [1, 1201])).toBe(false); // 缺 1001 → 需 2 神源
    data.base.shenyuan = 0;
    expect(checkConst(data, [1, 200])).toBe(true);
    expect(checkConst(data, [1, 201])).toBe(false);
  });

  it("checkConst：仙晶不足时按 1 神源 = 100 仙晶折算", () => {
    const data = saveWith({ diamond: 10, shenyuan: 1 });
    expect(checkConst(data, [2, 110])).toBe(true); // 缺 100 → 1 神源
    expect(checkConst(data, [2, 111])).toBe(false); // 缺 101 → 需 2 神源
  });

  it("useConst：灵石够时只扣灵石，不动神源", () => {
    const data = saveWith({ gold: 100, shenyuan: 5 });
    expect(useConst(data, [1, 100])).toBe(true);
    expect(data.base.gold).toBe(0);
    expect(data.base.shenyuan).toBe(5);
  });

  it("useConst：灵石不足时兑开整枚神源并找零，价值不浪费", () => {
    const data = saveWith({ gold: 0, shenyuan: 2 });
    expect(useConst(data, [1, 10])).toBe(true);
    expect(data.base.shenyuan).toBe(1);
    expect(data.base.gold).toBe(990); // 1 神源兑 1000 灵石，付 10 留 990
  });

  it("useConst：仙晶不足时兑开神源，找零留在仙晶", () => {
    const data = saveWith({ diamond: 0, shenyuan: 2 });
    expect(useConst(data, [2, 150])).toBe(true);
    expect(data.base.shenyuan).toBe(0); // 150 仙晶需 2 神源（200 仙晶）
    expect(data.base.diamond).toBe(50);
  });

  it("灵石、仙晶、神源都不足：拒绝且分文不动", () => {
    const data = saveWith({ gold: 0, diamond: 0, shenyuan: 0 });
    expect(checkConst(data, [1, 1])).toBe(false);
    expect(checkConst(data, [2, 1])).toBe(false);
    expect(useConst(data, [1, 1])).toBe(false);
    expect(useConst(data, [2, 1])).toBe(false);
    expect(data.base.gold).toBe(0);
    expect(data.base.diamond).toBe(0);
    expect(data.base.shenyuan).toBe(0);
  });
});

describe("神源替代：多笔费用合并预检与原子扣费", () => {
  it("单看每笔都够、合计不够时，整体拒绝且不先扣第一笔", () => {
    const data = saveWith({ gold: 0, diamond: 0, shenyuan: 2 });
    const costs: Array<[number, number]> = [[1, 1500], [2, 100]];
    // 灵石缺 1500 需 2 神源；仙晶缺 100 需 1 神源：单看都 ≤ 2，合计需 3。
    expect(checkConst(data, [1, 1500])).toBe(true);
    expect(checkConst(data, [2, 100])).toBe(true);
    expect(checkConstAll(data, costs)).toBe(false);
    expect(useConstAll(data, costs)).toBe(false);
    expect(data.base.gold).toBe(0);
    expect(data.base.diamond).toBe(0);
    expect(data.base.shenyuan).toBe(2);
  });

  it("合计够时两笔一起扣清，零头留在各自币种", () => {
    const data = saveWith({ gold: 0, diamond: 0, shenyuan: 3 });
    const costs: Array<[number, number]> = [[1, 1500], [2, 100]];
    expect(checkConstAll(data, costs)).toBe(true);
    expect(useConstAll(data, costs)).toBe(true);
    expect(data.base.gold).toBe(500); // 2 神源兑 2000 灵石，付 1500 留 500
    expect(data.base.diamond).toBe(0); // 1 神源兑 100 仙晶，全付
    expect(data.base.shenyuan).toBe(0);
  });

  it("危机避劫（灵石+仙晶双费用）共用神源池：差 1 神源时拒绝且不部分扣费，补足后成功", () => {
    const data = createDefaultSave(1000);
    data.base.year = 72;
    data.base.month = 1;
    data.base.day = 1;
    data.base.goldAdd = 0;
    data.base.gold = 0;
    data.base.diamond = 0;
    data.shijiaInfo.impetus = 1000;
    const cost = crisisAvoidCost(data);
    const goldCost = cost.find((c) => c.type === 1)!.amount;
    const diamondCost = cost.find((c) => c.type === 2)!.amount;
    const goldShen = Math.ceil(goldCost / 1000);
    const diamondShen = Math.ceil(diamondCost / 100);
    expect(goldShen + diamondShen).toBeGreaterThan(1);

    data.base.shenyuan = goldShen + diamondShen - 1;
    const before = JSON.stringify(data);
    const denied = crisisAvoid(data);
    expect(denied.ok).toBe(false);
    expect(denied.reason).toBe("资源不足");
    expect(JSON.stringify(data)).toBe(before);

    data.base.shenyuan = goldShen + diamondShen;
    const ok = crisisAvoid(data);
    expect(ok.ok).toBe(true);
    expect(data.base.shenyuan).toBe(0);
    expect(data.base.gold).toBe(goldShen * 1000 - goldCost);
    expect(data.base.diamond).toBe(diamondShen * 100 - diamondCost);
  });
});

describe("神源替代：时间加速（10 仙晶）", () => {
  it("仙晶为 0、神源 1：可购买并按 100 仙晶兑开，扣 10 仙晶后找零 90", () => {
    const data = createDefaultSave(1000);
    data.base.year = 3;
    data.base.month = 1;
    data.base.diamond = 0;
    data.base.shenyuan = 1;
    data.infoOt.qTime = 0;
    const check = canActivateAcceleration(data, totalMonthsOf(data));
    expect(check.ok).toBe(true);
    expect(applyLocalAcceleration(data)).toBe(true);
    expect(data.base.shenyuan).toBe(0);
    expect(data.base.diamond).toBe(90);
    expect(data.infoOt.qTime).toBe(ACCELERATION_DURATION_MS);
  });

  it("仙晶与神源都为 0：拒绝购买且不写 qTime", () => {
    const data = createDefaultSave(1000);
    data.base.year = 3;
    data.base.month = 1;
    data.base.diamond = 0;
    data.base.shenyuan = 0;
    data.infoOt.qTime = 0;
    const check = canActivateAcceleration(data, totalMonthsOf(data));
    expect(check.ok).toBe(false);
    expect(check.reason).toContain("仙晶不足");
    expect(applyLocalAcceleration(data)).toBe(false);
    expect(data.infoOt.qTime).toBe(0);
  });
});
