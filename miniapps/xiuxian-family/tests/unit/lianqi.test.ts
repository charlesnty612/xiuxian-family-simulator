/**
 * 炼器线单测（P2-A）：
 * - 系数兜底/取值（本人 vs 全族最高）、晋阶 delta 只影响本人、负差扣减钳 0、满级封顶；
 * - 付费档 useConst 语义（校验→扣费→两阶补差）与资源不足不落盘；
 * - type 31/32 判定不写盘、applier 写盘、31 的 30% 骰用确定种子；
 * - 窗口与注册表契约、renderToString 冒烟。
 *
 * 表值不手抄：宝物行按 type 从默认配置动态挑选，期望值由 `floor(delta × 行四维)` 计算。
 * 突变验证（见文件末尾注释）：把补差公式改半后本文件的精确断言会失败，恢复后复绿。
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { addMember, depsWith, newSave, seqRandom } from "./fixture-helpers.js";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import type { ConfigRow } from "../../src/core/configRuntime.js";
import { getRole1, getRole3 } from "../../src/core/settlement.js";
import {
  applyLianqiDeltaToRole, familyLianqiValue, lianqiCandidates, lianqiDelta, lianqiDeltaPreview,
  lianqiNeedOf, lianqiTierRow, lianqiTierValue, lianqiUpCandidates, listLianqiTiers, promoteLianqi,
  roleLianqiValue,
} from "../../src/core/lianqi.js";
import {
  INTO_LIANQI_RATE_ID, UPDATE_LIANQI_RATE_ID, domain, intoLianqiApplier, intoLianqiHandler,
  lianqiUnlocked, updateLianqiApplier, updateLianqiHandler,
} from "../../src/core/events/domain/lianqi.js";
import {
  applyEventOption, clearDomainEvents, domainApplierOf, registerDomainEvents,
} from "../../src/core/events/index.js";
import { LianqiWindow } from "../../src/ui/windows/LianqiWindow.js";
import { windows } from "../../src/ui/windows/lianqi.registry.js";

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function openLianqi(data: ReturnType<typeof newSave>): void {
  data.base.openIcon = [100008];
  data.jzttInfo.lv = 1;
}

function evCtx(data: ReturnType<typeof newSave>, seq: number[]) {
  return { data, deps: { config: defaultGameConfig, rng: seqRandom(seq) }, date: { year: 16, month: 1, day: 11 } };
}

function baowuOfType(type: number, needStat = "att"): ConfigRow {
  const row = defaultGameConfig.rows("lz_bao").find((r) => num(r.type) === type && num(r[needStat]) > 0);
  if (!row) throw new Error("lz_bao 缺少 type " + type + " 的样本行");
  return row;
}

function equip(data: ReturnType<typeof newSave>, roleId: number, row: ConfigRow): void {
  const r3 = getRole3(data, roleId)!;
  r3.baowu[String(num(row.type))] = num(row.id);
  const r2 = data.roleInfo2.objs[String(roleId)] as unknown as Record<string, number>;
  for (const key of ["att", "hp", "def", "speed"]) r2[key] = num(row[key]);
}

describe("炼器系数：兜底与取值", () => {
  it("无品阶/查不到品阶时本人与全族都回落到 100", () => {
    const data = newSave();
    const deps = depsWith(1);
    const a = addMember(data, { stamp: 1, age: 20 });
    expect(roleLianqiValue(data, deps, a)).toBe(100);
    expect(roleLianqiValue(data, deps, 999999)).toBe(100);
    expect(familyLianqiValue(data, deps)).toBe(100);
    expect(lianqiTierValue(deps, 99)).toBe(100);
    expect(lianqiTierRow(deps, 0)).toBeUndefined();
  });

  it("本人取本人品阶，全族取在世最高品阶", () => {
    const data = newSave();
    const deps = depsWith(1);
    const a = addMember(data, { stamp: 1, age: 20, lianqi: 1 });
    const b = addMember(data, { stamp: 1, age: 30, lianqi: 6 });
    expect(roleLianqiValue(data, deps, a)).toBe(lianqiTierValue(deps, 1));
    expect(roleLianqiValue(data, deps, b)).toBe(lianqiTierValue(deps, 6));
    expect(familyLianqiValue(data, deps)).toBe(lianqiTierValue(deps, 6));
    // 死亡成员不计入全族系数
    getRole1(data, b)!.death = 1;
    expect(familyLianqiValue(data, deps)).toBe(lianqiTierValue(deps, 1));
  });

  it("十品一览含 10 行与各品存活人数", () => {
    const data = newSave();
    const deps = depsWith(1);
    addMember(data, { stamp: 1, lianqi: 1 });
    addMember(data, { stamp: 1, lianqi: 1 });
    addMember(data, { stamp: 1, lianqi: 10 });
    addMember(data, { stamp: 1, lianqi: 1, death: 1 });
    addMember(data, { stamp: 1, lianqi: 1, embryonic: 1 });
    const tiers = listLianqiTiers(data, deps);
    expect(tiers.length).toBe(10);
    expect(tiers.map((t) => t.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(tiers.find((t) => t.id === 1)!.count).toBe(2);
    expect(tiers.find((t) => t.id === 10)!.count).toBe(1);
    expect(tiers.find((t) => t.id === 2)!.count).toBe(0);
  });
});

describe("晋阶补差：按人、只影响本人、扣减钳 0", () => {
  it("0→1 品按原文 delta=1.05-1 补差，且只改本人", () => {
    const data = newSave();
    const deps = depsWith(2);
    const row = baowuOfType(1);
    const a = addMember(data, { stamp: 1, age: 20, jinjie: 1 }, {}, { att: num(row.att), speed: num(row.speed) });
    const b = addMember(data, { stamp: 1, age: 21, jinjie: 1 }, {}, { att: num(row.att), speed: num(row.speed) });
    equip(data, a, row);
    equip(data, b, row);
    const delta = lianqiDelta(deps, 0, 1);
    expect(delta).toBeCloseTo(0.05, 10);
    const res = promoteLianqi(data, deps, a);
    expect(res.ok).toBe(true);
    expect(getRole1(data, a)!.lianqi).toBe(1);
    expect(num(data.roleInfo2.objs[String(a)].att)).toBe(num(row.att) + Math.floor(delta * num(row.att)));
    expect(num(data.roleInfo2.objs[String(a)].speed)).toBe(num(row.speed) + Math.floor(delta * num(row.speed)));
    // 同装备的另一人不受影响
    expect(num(data.roleInfo2.objs[String(b)].att)).toBe(num(row.att));
    expect(getRole1(data, b)!.lianqi).toBe(0);
    // 预览与实际补差一致
    const preview = lianqiDeltaPreview(data, deps, b, 0, 1);
    expect(preview.stats.att).toBe(Math.floor(delta * num(row.att)));
    expect(preview.stats.speed).toBe(Math.floor(delta * num(row.speed)));
  });

  it("负差补差分项扣减并钳 0（不减成负数）", () => {
    const data = newSave();
    const deps = depsWith(3);
    const row = baowuOfType(1);
    const a = addMember(data, { stamp: 1, age: 20, lianqi: 2 }, {}, { att: 10, speed: 5 });
    equip(data, a, row);
    // equip 会把四维置为宝物原值；再人为压到很低，用负差扣减验证分项钳 0。
    const r2 = data.roleInfo2.objs[String(a)] as unknown as Record<string, number>;
    r2.att = 10;
    r2.speed = 5;
    applyLianqiDeltaToRole(data, deps, a, -lianqiDelta(deps, 0, 1));
    expect(num(data.roleInfo2.objs[String(a)].att)).toBe(0);
    expect(num(data.roleInfo2.objs[String(a)].speed)).toBe(0);
  });
});

describe("晋升：免费档、付费再升档、满级封顶", () => {
  it("付费档按当前阶 need 扣费后再升两阶（免费+付费）", () => {
    const data = newSave();
    const deps = depsWith(4);
    const a = addMember(data, { stamp: 1, age: 20, jinjie: 5, lianqi: 1 });
    data.base.shenyuan = 9;
    const need = lianqiNeedOf(deps, 1);
    expect(need.length).toBe(1);
    expect(need[0].type).toBe(4);
    const res = promoteLianqi(data, deps, a, { paid: true });
    expect(res.ok).toBe(true);
    expect(res.from).toBe(1);
    expect(res.to).toBe(3);
    expect(getRole1(data, a)!.lianqi).toBe(3);
    expect(data.base.shenyuan).toBe(9 - need[0].amount);
  });

  it("付费档资源不足时不扣费、不升阶", () => {
    const data = newSave();
    const deps = depsWith(5);
    const a = addMember(data, { stamp: 1, age: 20, jinjie: 5, lianqi: 1 });
    data.base.shenyuan = 0;
    const res = promoteLianqi(data, deps, a, { paid: true });
    expect(res.ok).toBe(false);
    expect(res.text).toContain("资源不足");
    expect(getRole1(data, a)!.lianqi).toBe(1);
    expect(data.base.shenyuan).toBe(0);
  });

  it("满级封顶：10 品不再晋升；9 品无付费档（need=0）", () => {
    const data = newSave();
    const deps = depsWith(6);
    const a = addMember(data, { stamp: 1, age: 20, jinjie: 80, lianqi: 10 });
    expect(promoteLianqi(data, deps, a).ok).toBe(false);
    expect(getRole1(data, a)!.lianqi).toBe(10);
    const b = addMember(data, { stamp: 1, age: 20, jinjie: 80, lianqi: 9 });
    expect(lianqiNeedOf(deps, 9)).toEqual([]);
    const res = promoteLianqi(data, deps, b, { paid: true });
    expect(res.ok).toBe(false);
    expect(getRole1(data, b)!.lianqi).toBe(9);
  });

  it("候选：初入炼器要印记，精进要境界达到下一阶 realm_id", () => {
    const data = newSave();
    const deps = depsWith(7);
    const noStamp = addMember(data, { stamp: 0, age: 20 });
    const baby = addMember(data, { stamp: 1, age: 1, embryonic: 1 });
    const dead = addMember(data, { stamp: 1, age: 20, death: 1 });
    const ready = addMember(data, { stamp: 1, age: 20 });
    const ids = lianqiCandidates(data).map((r) => r.id);
    expect(ids).toEqual([ready]);
    expect(ids).not.toContain(noStamp);
    expect(ids).not.toContain(baby);
    expect(ids).not.toContain(dead);

    const req = num(lianqiTierRow(deps, 4)!.realm_id); // 三→四的境界门槛按表读取，不手抄
    const lowRealm = addMember(data, { stamp: 1, age: 20, jinjie: req - 1, lianqi: 3 });
    const enough = addMember(data, { stamp: 1, age: 20, jinjie: req, lianqi: 3 });
    const maxed = addMember(data, { stamp: 1, age: 20, jinjie: 80, lianqi: 10 });
    const upIds = lianqiUpCandidates(data, deps).map((r) => r.id);
    expect(upIds).toContain(enough);
    expect(upIds).not.toContain(lowRealm);
    expect(upIds).not.toContain(maxed);
    expect(req).toBeGreaterThan(0);
  });
});

describe("type 31 初入炼器", () => {
  it("未命中：概率掷点超 rate、未解锁、无候选", () => {
    const data = newSave();
    openLianqi(data);
    addMember(data, { stamp: 1, age: 18 });
    expect(intoLianqiHandler(evCtx(data, [0.9]))).toBeNull(); // 9000 > rate 222
    const noOpen = newSave();
    addMember(noOpen, { stamp: 1, age: 18 });
    expect(lianqiUnlocked(noOpen)).toBe(false);
    expect(intoLianqiHandler(evCtx(noOpen, [0]))).toBeNull();
    const noCand = newSave();
    openLianqi(noCand);
    addMember(noCand, { stamp: 0, age: 18 });
    expect(intoLianqiHandler(evCtx(noCand, [0]))).toBeNull();
  });

  it("命中：返回 31 包与两档选项，且不写盘", () => {
    const data = newSave();
    openLianqi(data);
    const role = addMember(data, { stamp: 1, age: 18 });
    const before = JSON.stringify(data);
    const packet = intoLianqiHandler(evCtx(data, [0, 0]));
    expect(packet).not.toBeNull();
    expect(packet!.type).toBe(31);
    expect(packet!.roleIds).toEqual([role]);
    expect(packet!.payload!.options.map((o) => o.id)).toEqual(["accept", "try"]);
    expect(JSON.stringify(data)).toBe(before);
    expect(INTO_LIANQI_RATE_ID).toBe(538);
  });

  it("免费档直接入门并写生平；试手气按确定种子成功/失败", () => {
    const data = newSave();
    openLianqi(data);
    const role = addMember(data, { stamp: 1, age: 18 });
    const packet = intoLianqiHandler(evCtx(data, [0, 0]))!;
    const res = intoLianqiApplier(evCtx(data, [0]), packet, "accept");
    expect(res.ok).toBe(true);
    expect(getRole1(data, role)!.lianqi).toBe(1);
    expect(data.roleInfo4.roleSp[String(role)]).toContain("sp13");

    // 0.2 → randInt(1,1000)=201 ≤300 成功
    const data2 = newSave();
    openLianqi(data2);
    const role2 = addMember(data2, { stamp: 1, age: 18 });
    const p2 = intoLianqiHandler(evCtx(data2, [0, 0]))!;
    const okRes = intoLianqiApplier(evCtx(data2, [0.2]), p2, "try");
    expect(okRes.ok).toBe(true);
    expect(getRole1(data2, role2)!.lianqi).toBe(1);

    // 0.5 → 501 >300 失败且不写盘
    const data3 = newSave();
    openLianqi(data3);
    const role3 = addMember(data3, { stamp: 1, age: 18 });
    const p3 = intoLianqiHandler(evCtx(data3, [0, 0]))!;
    const snapshot = JSON.stringify(data3);
    const badRes = intoLianqiApplier(evCtx(data3, [0.5]), p3, "try");
    expect(badRes.ok).toBe(false);
    expect(badRes.wrote).toBeUndefined();
    expect(getRole1(data3, role3)!.lianqi).toBe(0);
    expect(JSON.stringify(data3)).toBe(snapshot);
  });
});

describe("type 32 炼器精进", () => {
  function setup32(shenyuan: number) {
    const data = newSave();
    openLianqi(data);
    const role = addMember(data, { stamp: 1, age: 20, jinjie: 5, lianqi: 1 });
    data.base.shenyuan = shenyuan;
    return { data, role };
  }

  it("命中：返回 32 包；付费档资源不足禁用并给原因，且不写盘", () => {
    const { data } = setup32(0);
    const before = JSON.stringify(data);
    const packet = updateLianqiHandler(evCtx(data, [0, 0]));
    expect(packet).not.toBeNull();
    expect(packet!.type).toBe(32);
    const ids = packet!.payload!.options.map((o) => o.id);
    expect(ids).toContain("free");
    expect(ids).toContain("paid");
    const paid = packet!.payload!.options.find((o) => o.id === "paid")!;
    expect(paid.disabled).toBe(true);
    expect(paid.disabledReason).toContain("资源不足");
    const need = lianqiNeedOf(depsWith(1), 1)[0];
    expect(paid.cost).toEqual([{ type: need.type, amount: need.amount, label: need.label }]);
    expect(JSON.stringify(data)).toBe(before);
    expect(UPDATE_LIANQI_RATE_ID).toBe(539);
  });

  it("免费档 +1、付费档扣费再 +1；资源不足不写盘", () => {
    const { data, role } = setup32(9);
    const packet = updateLianqiHandler(evCtx(data, [0, 0]))!;
    const freeRes = updateLianqiApplier(evCtx(data, [0]), packet, "free");
    expect(freeRes.ok).toBe(true);
    expect(getRole1(data, role)!.lianqi).toBe(2);

    const { data: d2, role: r2 } = setup32(9);
    const p2 = updateLianqiHandler(evCtx(d2, [0, 0]))!;
    const paidAmount = lianqiNeedOf(depsWith(1), 1)[0].amount;
    const paidRes = updateLianqiApplier(evCtx(d2, [0]), p2, "paid");
    expect(paidRes.ok).toBe(true);
    expect(getRole1(d2, r2)!.lianqi).toBe(3);
    expect(d2.base.shenyuan).toBe(9 - paidAmount);

    const { data: d3, role: r3 } = setup32(0);
    const p3 = updateLianqiHandler(evCtx(d3, [0, 0]))!;
    const badRes = updateLianqiApplier(evCtx(d3, [0]), p3, "paid");
    expect(badRes.ok).toBe(false);
    expect(getRole1(d3, r3)!.lianqi).toBe(1);
    expect(d3.base.shenyuan).toBe(0);
  });

  it("未命中：门槛/解锁/候选任一不满足都返回 null", () => {
    const { data } = setup32(0);
    expect(updateLianqiHandler(evCtx(data, [0.9]))).toBeNull();
    const locked = newSave();
    addMember(locked, { stamp: 1, age: 20, jinjie: 5, lianqi: 1 });
    expect(updateLianqiHandler(evCtx(locked, [0]))).toBeNull();
    const noCand = newSave();
    openLianqi(noCand);
    addMember(noCand, { stamp: 1, age: 20, jinjie: 5, lianqi: 10 });
    expect(updateLianqiHandler(evCtx(noCand, [0]))).toBeNull();
  });

  it("经 applyEventOption 走领域结算器并落盘，同一包只结算一次", () => {
    const { data, role } = setup32(0);
    registerDomainEvents(domain);
    try {
      expect(domainApplierOf(32)).toBeTruthy();
      const packet = updateLianqiHandler(evCtx(data, [0, 0]))!;
      const res = applyEventOption(evCtx(data, [0]), packet, "free");
      expect(res.ok).toBe(true);
      expect(getRole1(data, role)!.lianqi).toBe(2);
      const again = applyEventOption(evCtx(data, [0]), packet, "free");
      expect(again.ok).toBe(false);
      expect(getRole1(data, role)!.lianqi).toBe(2);
    } finally {
      clearDomainEvents();
    }
  });
});

describe("窗口与注册表", () => {
  function fakeCtx(data: ReturnType<typeof newSave>) {
    return { data, mutate: (fn: () => void) => fn(), close: () => undefined, open: () => undefined, payload: undefined, refresh: () => undefined };
  }

  it("registry 契约：id/title/entry 与 openId", () => {
    expect(windows.map((w) => w.id)).toEqual(["baowu.lianqi"]);
    const w = windows[0];
    expect(w.title).toBe("炼器");
    expect(w.entry).toEqual({ group: "经营", label: "炼器", order: 22, openId: 100008 });
    expect(typeof w.render).toBe("function");
  });

  it("renderToString：空档与有炼器师都不抛错，且给出晋升/补差信息", () => {
    const empty = newSave();
    const htmlEmpty = renderToString(createElement(LianqiWindow, { ctx: fakeCtx(empty) }));
    expect(htmlEmpty).toContain("炼器");
    expect(htmlEmpty).toContain("族中尚无炼器师");

    const data = newSave();
    openLianqi(data);
    const row = baowuOfType(1);
    const role = addMember(data, { stamp: 1, age: 20, jinjie: 5, lianqi: 1 }, {}, { att: num(row.att), speed: num(row.speed) });
    equip(data, role, row);
    data.base.shenyuan = 0;
    const html = renderToString(createElement(LianqiWindow, { ctx: fakeCtx(data) }));
    expect(html).toContain("一品炼器师");
    expect(html).toContain("免费晋升");
    expect(html).toContain("四维补差");
    expect(html).toContain("资源不足");
    expect(html).toContain(row.name as string);
  });
});

// ===================== 突变验证说明 =====================
// 2026-12-13：临时把 src/core/lianqi.ts `applyLianqiDeltaToRole` 的补差公式
//   Math.floor(delta * num(row[key]))  →  Math.floor(delta * num(row[key]) / 2)
// 运行 `npx vitest run tests/unit/lianqi.test.ts`：18 例中 1 例失败，
// 失败断言为「0→1 品按原文 delta=1.05-1 补差，且只改本人」的四维精确值：
//   AssertionError: expected 615 to be 630（宝物 att=600，原补差 +30、突变补差 +15）。
// 说明该用例确实锁住「按原文 delta、按人补差」的系数，而非只测非零。
// 已恢复原公式并复跑 18/18 通过，突变版本未留在工作区。
