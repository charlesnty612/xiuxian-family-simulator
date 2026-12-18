/**
 * 平衡层（修为曲线）：默认关闭时恒 1（原作数值不改），开启后按「本层门槛 / 第 2 层门槛」归一。
 * 突变验证：把 expGainScale 的 expCurve 判定去掉（无条件生效）→ 第 1 条红。
 */
import { afterEach, describe, expect, it } from "vitest";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import {
  balanceSnapshot, configureBalance, eventChainRule, evilRealmDrop, expGainScale, incomeScale, monthlyUseScale, populationCap,
  resetBalance, unlockMonthsFor, visitRealmOverCap, PLAYABLE_BALANCE,
} from "../../src/core/balance.js";
import { getRole3, initGoldAdd, lingshiCostRole } from "../../src/core/settlement.js";
import { wubiUnlockMonths, wubiUnlockText, checkWubiInfoAdd, isWubiUnlocked, WUBI_OPEN_ID } from "../../src/core/wubi.js";
import { detectUnlocks, unlockStateFor } from "../../src/ui/shell/unlock.js";
import { nextLockedEntry } from "../../src/ui/shell/domains.js";
import { addMember, depsWith, newSave } from "./fixture-helpers.js";

const cfg = defaultGameConfig;
const req = (id: number): number => Number((cfg.row("lz_realm", id) as { exp?: number } | undefined)?.exp ?? 0);

afterEach(() => resetBalance());

describe("平衡层：修为曲线", () => {
  it("默认关闭：任何境界倍率都是 1（原作数值逐字不变）", () => {
    expect(balanceSnapshot()).toEqual({ expCurve: false, expSpeed: 1, familyCap: 0, useScale: 1, incomeScale: 1, expBands: [], openMonths: {}, evilRealmShift: 0, evilRealmShiftDiv: 0, visitMaxRealmOver: 0, eventChainSkipDays: [], eventChainSkipExempt: [], autoPrestige: false, estateUnlockMonths: {}, shopGongfaLvDiv: 1, clearAnjiOnRealmUp: false });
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

describe("平衡层：系统解锁月份覆盖（openMonths）", () => {
  it("默认不改表值；覆盖只作用于列出的 openId，非法值回落表值", () => {
    const table = Number((cfg.row("lz_open", 100008) as { num?: number } | undefined)?.num ?? 0);
    expect(table).toBeGreaterThan(0);
    expect(unlockMonthsFor(100008, table)).toBe(table);
    configureBalance({ openMonths: { 100008: 96, 100004: 0 } });
    expect(unlockMonthsFor(100008, table)).toBe(96);
    expect(unlockMonthsFor(100004, 90)).toBe(90); // 0 视为未配置
    expect(unlockMonthsFor(100011, 900)).toBe(900);
    resetBalance();
    expect(unlockMonthsFor(100008, table)).toBe(table);
  });

  it("unlockStateFor / detectUnlocks 按覆盖后的月份放行（未配置时仍按表值）", () => {
    configureBalance({ openMonths: { 100008: 96 } });
    const locked = unlockStateFor(100008, 95, cfg);
    expect(locked.kind).toBe("locked");
    if (locked.kind === "locked") expect(locked.remain).toBe(1);
    expect(unlockStateFor(100008, 96, cfg).kind).toBe("open");
    // 未覆盖的 100011 仍按原表（900 月）锁定
    expect(unlockStateFor(100011, 96, cfg).kind).toBe("locked");

    const data = newSave();
    const early = detectUnlocks(data, 96, cfg);
    expect(early.toRegister.map((r) => r.id)).toContain(100008);
    expect(early.toRegister.map((r) => r.id)).not.toContain(100011);
    const before = detectUnlocks(data, 95, cfg);
    expect(before.toRegister.map((r) => r.id)).not.toContain(100008);
  });

  it("武比解锁月份/文案/配对解锁口径与覆盖一致", () => {
    const table = wubiUnlockMonths(cfg);
    expect(table).toBeGreaterThan(0);
    configureBalance({ openMonths: { [WUBI_OPEN_ID]: 48 } });
    expect(wubiUnlockMonths(cfg)).toBe(48);
    expect(wubiUnlockText(cfg)).toContain("第 4 年");
    const data = newSave();
    expect(isWubiUnlocked(data)).toBe(false);
    expect(checkWubiInfoAdd(data, depsWith(7))).toEqual([]);
    (data.base.openIcon as number[]).push(WUBI_OPEN_ID);
    addMember(data, { age: 20, stamp: 1 });
    addMember(data, { age: 22, stamp: 1 });
    expect(checkWubiInfoAdd(data, depsWith(7))).toHaveLength(2);
    expect(data.wubiInfo.wubirole).toHaveLength(1);
  });

  it("整域未解锁时预告取最早解锁项：近期待解锁页签不被远期项抢走文案", () => {
    const mk = (windowId: string, remain: number, locked = true, visible = true) =>
      ({ windowId, label: windowId, visible, locked, remain, descriptor: {} as never });
    // 远期 84 月、隐藏项 10 月（不可见）、已解锁项 0 月、但最近的是 1 月后的武比
    const entries = [mk("duishou", 84), mk("hid", 10, true, false), mk("open", 0, false), mk("wubi", 1)];
    expect(nextLockedEntry(entries)?.windowId).toBe("wubi");
    expect(nextLockedEntry([mk("a", 30), mk("b", 12)])?.windowId).toBe("b");
    expect(nextLockedEntry([mk("open", 0, false)])).toBeNull();
  });

  it("线上 PLAYABLE_BALANCE：结局后的三个系统前移进百年流程，境 31+ 分段加速", () => {
    configureBalance(PLAYABLE_BALANCE);
    // 三系统都在 100 年传承结局（1200 月）之前解锁
    for (const id of [100012, 100014, 100013]) {
      const row = cfg.row("lz_open", id) as { num?: number } | undefined;
      expect(unlockMonthsFor(id, Number(row?.num ?? 0))).toBeLessThan(12 * 100);
    }
    expect(unlockStateFor(100014, 839, cfg).kind).toBe("locked");
    expect(unlockStateFor(100014, 840, cfg).kind).toBe("open");
    expect(unlockStateFor(100013, 899, cfg).kind).toBe("locked");
    expect(unlockStateFor(100013, 900, cfg).kind).toBe("open");
    // 天降神物 100012 是 type=0：264 月起登记 openIcon，但不出现在新功能弹窗
    const det = detectUnlocks(newSave(), 264, cfg);
    expect(det.toRegister.map((r) => r.id)).toContain(100012);
    expect(det.toPopup.map((r) => r.id)).not.toContain(100012);
    expect(detectUnlocks(newSave(), 263, cfg).toRegister.map((r) => r.id)).not.toContain(100012);
    // 境 31+ 分段速度 0.010：倍率 = 门槛比 × 0.010
    expect(balanceSnapshot().expBands).toEqual([[1, 0.08], [11, 0.072], [31, 0.01]]);
    expect(expGainScale(cfg, 31)).toBeCloseTo((req(32) / req(2)) * 0.01, 6);
  });
});

describe("平衡层：除恶敌境下移（evilRealmShift）", () => {
  it("默认恒 0（原作口径）；开启后按基准 + 每 div 境再 -1，非法值不产生负偏移", () => {
    expect(evilRealmDrop(10)).toBe(0);
    expect(evilRealmDrop(60)).toBe(0);
    configureBalance({ evilRealmShift: 3, evilRealmShiftDiv: 20 });
    expect(evilRealmDrop(5)).toBe(3);
    expect(evilRealmDrop(19)).toBe(3);
    expect(evilRealmDrop(20)).toBe(4);
    expect(evilRealmDrop(39)).toBe(4);
    expect(evilRealmDrop(60)).toBe(6);
    configureBalance({ evilRealmShift: -5, evilRealmShiftDiv: -1 });
    expect(evilRealmDrop(60)).toBe(0);
    configureBalance({ evilRealmShift: 3, evilRealmShiftDiv: 0 });
    expect(evilRealmDrop(60)).toBe(3);
  });

  it("线上 PLAYABLE_BALANCE：下移 3 境 + 每 20 境多 1 境", () => {
    expect(PLAYABLE_BALANCE.evilRealmShift).toBe(3);
    expect(PLAYABLE_BALANCE.evilRealmShiftDiv).toBe(20);
    configureBalance(PLAYABLE_BALANCE);
    expect(evilRealmDrop(10)).toBe(3);
    expect(evilRealmDrop(39)).toBe(4);
    expect(evilRealmDrop(60)).toBe(6);
  });
});

describe("平衡层：访敌兽潮越级上限（visitMaxRealmOver）", () => {
  it("默认恒 0（原作不过滤）；非法/负值按 0 处理，正数向下取整", () => {
    expect(visitRealmOverCap()).toBe(0);
    configureBalance({ visitMaxRealmOver: -2 });
    expect(visitRealmOverCap()).toBe(0);
    configureBalance({ visitMaxRealmOver: 3.9 });
    expect(visitRealmOverCap()).toBe(3);
  });

  it("线上 PLAYABLE_BALANCE：越级上限 2 境", () => {
    expect(PLAYABLE_BALANCE.visitMaxRealmOver).toBe(2);
    configureBalance(PLAYABLE_BALANCE);
    expect(visitRealmOverCap()).toBe(2);
  });
});

describe("平衡层：事件链减密跳过日（eventChainSkipDays / eventChainSkipExempt）", () => {
  it("默认空数组 = 原作口径：eventChainRule 返回空，快照为默认值", () => {
    expect(eventChainRule()).toEqual({ skipDays: [], exempt: [] });
    expect(balanceSnapshot().eventChainSkipDays).toEqual([]);
    expect(balanceSnapshot().eventChainSkipExempt).toEqual([]);
  });

  it("非法值钳制：只收有限 number，取整后在范围内去重升序；非数组回落 []", () => {
    configureBalance({
      eventChainSkipDays: [21, 11, 21, 0, 31, 1.9, Number.NaN, "11" as unknown as number, Infinity],
      eventChainSkipExempt: [31, 1, 17, 1, 33, 0, 99, 2.7, "3" as unknown as number],
    });
    expect(balanceSnapshot().eventChainSkipDays).toEqual([1, 11, 21]);
    expect(balanceSnapshot().eventChainSkipExempt).toEqual([1, 2, 17, 31]);
    expect(eventChainRule()).toEqual({ skipDays: [1, 11, 21], exempt: [1, 2, 17, 31] });
    // 非数组 / 全越界 → 回落空数组（默认原作口径）
    configureBalance({ eventChainSkipDays: "11" as unknown as number[], eventChainSkipExempt: [-1, 40, 0] });
    expect(eventChainRule()).toEqual({ skipDays: [], exempt: [] });
    // 显式 undefined 也按「清空为默认」处理
    configureBalance({ eventChainSkipDays: undefined, eventChainSkipExempt: undefined });
    expect(eventChainRule()).toEqual({ skipDays: [], exempt: [] });
  });

  it("缺省字段保留现值；传入数组被复制，外部修改不影响快照；resetBalance 归零", () => {
    const days = [11, 21];
    configureBalance({ eventChainSkipDays: days, eventChainSkipExempt: [1, 6] });
    days.push(1);
    expect(balanceSnapshot().eventChainSkipDays).toEqual([11, 21]);
    const snap = balanceSnapshot();
    snap.eventChainSkipDays!.push(99);
    snap.eventChainSkipExempt!.push(99);
    expect(eventChainRule()).toEqual({ skipDays: [11, 21], exempt: [1, 6] });
    // 未传两个字段时保留现值
    configureBalance({ familyCap: 39 });
    expect(eventChainRule()).toEqual({ skipDays: [11, 21], exempt: [1, 6] });
    resetBalance();
    expect(eventChainRule()).toEqual({ skipDays: [], exempt: [] });
  });

  it("线上 PLAYABLE_BALANCE：跳过 11/21 日，豁免 21 类核心/高纠结/成长事件", () => {
    expect(PLAYABLE_BALANCE.eventChainSkipDays).toEqual([11, 21]);
    expect(PLAYABLE_BALANCE.eventChainSkipExempt).toEqual([1, 2, 3, 5, 6, 8, 9, 14, 15, 16, 17, 18, 19, 20, 22, 23, 27, 29, 30, 31, 32]);
    configureBalance(PLAYABLE_BALANCE);
    expect(eventChainRule()).toEqual({
      skipDays: [11, 21],
      exempt: [1, 2, 3, 5, 6, 8, 9, 14, 15, 16, 17, 18, 19, 20, 22, 23, 27, 29, 30, 31, 32],
    });
    // 轻决策重复事件不在豁免内（降为每月仅 1 日判定）
    for (const t of [4, 11, 12, 13, 24, 25, 26]) {
      expect(eventChainRule().exempt).not.toContain(t);
    }
  });
});
