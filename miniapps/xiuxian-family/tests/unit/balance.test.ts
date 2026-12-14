/**
 * 平衡层（修为曲线）：默认关闭时恒 1（原作数值不改），开启后按「本层门槛 / 第 2 层门槛」归一。
 * 突变验证：把 expGainScale 的 expCurve 判定去掉（无条件生效）→ 第 1 条红。
 */
import { afterEach, describe, expect, it } from "vitest";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import {
  balanceSnapshot, configureBalance, expGainScale, incomeScale, monthlyUseScale, populationCap, resetBalance,
} from "../../src/core/balance.js";
import { getRole3, initGoldAdd, lingshiCostRole } from "../../src/core/settlement.js";
import { addMember, depsWith, newSave } from "./fixture-helpers.js";

const cfg = defaultGameConfig;
const req = (id: number): number => Number((cfg.row("lz_realm", id) as { exp?: number } | undefined)?.exp ?? 0);

afterEach(() => resetBalance());

describe("平衡层：修为曲线", () => {
  it("默认关闭：任何境界倍率都是 1（原作数值逐字不变）", () => {
    expect(balanceSnapshot()).toEqual({ expCurve: false, expSpeed: 1, familyCap: 0, useScale: 1, incomeScale: 1, expBands: [] });
    for (const j of [1, 2, 9, 20, 40]) expect(expGainScale(cfg, j)).toBe(1);
  });

  it("开启后按境界归一：第 1 层倍率 = 1×speed，第 N 层 = 门槛比×speed", () => {
    configureBalance({ expCurve: true, expSpeed: 1.5 });
    expect(expGainScale(cfg, 1)).toBeCloseTo(1.5, 6); // 第 2 层门槛 / 自身
    expect(expGainScale(cfg, 20)).toBeCloseTo((req(21) / req(2)) * 1.5, 6);
    expect(expGainScale(cfg, 40)).toBeCloseTo((req(41) / req(2)) * 1.5, 6);
    // 越到后面倍率越大：保证「每层耗时相近」
    expect(expGainScale(cfg, 40)).toBeGreaterThan(expGainScale(cfg, 20));
  });

  it("最高境界（无下一层门槛）退化为 expSpeed，不返回 0", () => {
    configureBalance({ expCurve: true, expSpeed: 2 });
    expect(expGainScale(cfg, 88)).toBe(2);
  });

  it("人口上限 / 月耗 / 收入倍率默认都是「不干预」", () => {
    expect(populationCap()).toBe(0);
    expect(monthlyUseScale()).toBe(1);
    expect(incomeScale()).toBe(1);
    configureBalance({ familyCap: 39, useScale: 0.3, incomeScale: 0.7 });
    expect(populationCap()).toBe(39);
    expect(monthlyUseScale()).toBeCloseTo(0.3, 6);
    expect(incomeScale()).toBeCloseTo(0.7, 6);
  });

  it("月耗与产业月收确实按倍率走（结算层接线）", () => {
    const data = newSave();
    const deps = depsWith(11);
    const id = addMember(data, { jinjie: 40, age: 20, stamp: 1 });

    configureBalance({ useScale: 1 });
    lingshiCostRole(data, deps, id);
    const rawUse = getRole3(data, id)!.lsUse;
    expect(rawUse).toBeGreaterThan(0);
    configureBalance({ useScale: 0.3 });
    lingshiCostRole(data, deps, id);
    expect(getRole3(data, id)!.lsUse).toBe(Math.floor(rawUse * 0.3));

    // 两家产业的在岗人数（不走扩建流程，只验收入倍率接线）
    data.chanyInfo.objs["101"] = { id: 101, count: 3, add: 0 } as never;
    data.chanyInfo.objs["102"] = { id: 102, count: 2, add: 0 } as never;
    configureBalance({ incomeScale: 1 });
    const gold1 = initGoldAdd(data, deps);
    configureBalance({ incomeScale: 0.7 });
    const gold07 = initGoldAdd(data, deps);
    expect(gold1).toBeGreaterThan(0);
    // 收入在「求和后一次性 floor」，故精确式为 floor(原始月收 × 0.7)
    expect(gold07).toBe(Math.floor(gold1 * 0.7));
  });
});
