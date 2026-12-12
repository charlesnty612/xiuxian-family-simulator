/**
 * 修炼功法仙峰单测：装配/撤装对称、升级扣费与门槛、容量边界、一键分配、仙峰升级重算、锁定判定、窗口冒烟。
 * 样本值取自真实生成表（1101 长生诀 exp12/need 3|5、30101 紫云峰 add100/need 2|20 等），断言多为关系型，
 * 避免把整表值抄进期望。既有 P0 测试不改动。
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { newSave, addMember, depsWith } from "./fixture-helpers.js";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import { getRole1, getRole3 } from "../../src/core/settlement.js";
import {
  equipGongfa, gongfaCapacity, gongfaOccupants, gongfaFenpei, isGongfaLocked,
  num, onekeyCancelGongfa, unequipGongfa, upgradeGongfa,
} from "../../src/core/gongfa.js";
import {
  assignPeakMember, fenpeiXianfengSorted, onekeyCancelPeak, peakCapacityFor,
  peakOccupantsOf, removePeakMember, upgradePeak,
} from "../../src/core/peak.js";
import { GongfaWindow } from "../../src/ui/windows/GongfaWindow.js";
import { PeakWindow } from "../../src/ui/windows/PeakWindow.js";
import { windows } from "../../src/ui/windows/cultivation.registry.js";

function setupGongfa() {
  const data = newSave();
  const deps = depsWith(7);
  data.jzttInfo.id = 201; data.jzttInfo.lv = 1;
  const member = (over: Parameters<typeof addMember>[1] = {}, over3: Parameters<typeof addMember>[2] = {}) =>
    addMember(data, { stamp: 1, tianz: 1, flairId: 1, body: 1, ...over }, { gongfa: [], gongfaAdd: {}, ...over3 });
  data.gfInfo.objs["1101"] = { id: 1101, lv: 1, num: [] }; // type1 真元，图腾 lv 门槛 0
  data.gfInfo.objs["1102"] = { id: 1102, lv: 1, num: [] }; // type1，门槛 lv6
  data.gfInfo.objs["1103"] = { id: 1103, lv: 1, num: [] }; // type2，门槛 lv3
  data.gfInfo.objs["1105"] = { id: 1105, lv: 1, num: [] }; // type3，门槛 lv2
  data.gfInfo.objs["1107"] = { id: 1107, lv: 1, num: [] }; // type4，门槛 lv4
  data.gfInfo.objs["1108"] = { id: 1108, lv: 1, num: [] }; // type5，门槛 lv5
  return { data, deps, member };
}

describe("gongfa equip/unequip symmetry", () => {
  it("equip then unequip restores gongfaAdd to zero and clears slot/pos/list", () => {
    const { data, deps, member } = setupGongfa();
    const a = member();
    expect(equipGongfa(data, deps, 1101, a, 0)).toBe("ok");
    expect(getRole3(data, a)!.gongfaAdd.exp).toBe(12);
    expect(getRole1(data, a)!.gongfaPos[1]).toBe(1101);
    expect(getRole3(data, a)!.gongfa).toEqual([1101]);
    expect(data.gfInfo.objs["1101"].num[0]).toBe(a);
    expect(gongfaOccupants(data, 1101)).toEqual([a]);
    expect(unequipGongfa(data, deps, 1101, a)).toBe(true);
    expect(getRole3(data, a)!.gongfaAdd.exp).toBe(0);
    expect(getRole1(data, a)!.gongfaPos[1]).toBe(-1);
    expect(getRole3(data, a)!.gongfa).toEqual([]);
    expect(data.gfInfo.objs["1101"].num[0]).toBe(0);
    expect(unequipGongfa(data, deps, 1101, a)).toBe(false);
  });

  it("capacity boundary: slot beyond row num is rejected, last slot ok", () => {
    const { data, deps, member } = setupGongfa();
    const cap = gongfaCapacity(defaultGameConfig, 1101, 1);
    expect(cap).toBeGreaterThan(0);
    const a = member();
    expect(equipGongfa(data, deps, 1101, a, cap)).toBe("full");
    expect(equipGongfa(data, deps, 1101, a, cap - 1)).toBe("ok");
    expect(data.gfInfo.objs["1101"].num[cap]).toBeUndefined();
    expect(equipGongfa(data, deps, 1101, a, -1)).toBe("bad-slot");
  });

  it("equipment has no headcount cap beyond row num; same gongfa twice is idempotent", () => {
    const { data, deps, member } = setupGongfa();
    const a = member(); const b = member(); const c = member(); const d = member();
    expect(equipGongfa(data, deps, 1101, a, 0)).toBe("ok");
    expect(equipGongfa(data, deps, 1101, b, 1)).toBe("ok");
    expect(equipGongfa(data, deps, 1101, c, 2)).toBe("ok");
    expect(equipGongfa(data, deps, 1101, a, 0)).toBe("ok");
    expect(getRole3(data, a)!.gongfaAdd.exp).toBe(12);
    expect(equipGongfa(data, deps, 1101, d, 0)).toBe("ok");
    expect(getRole3(data, a)!.gongfaAdd.exp).toBe(0);
    expect(getRole1(data, a)!.gongfaPos[1]).toBe(-1);
    expect(getRole3(data, a)!.gongfa).toEqual([]);
    expect(getRole3(data, d)!.gongfaAdd.exp).toBe(12);
    expect(data.gfInfo.objs["1101"].num[0]).toBe(d);
  });

  it("onekeyCancel clears every member slot and add bag", () => {
    const { data, deps, member } = setupGongfa();
    const a = member(); const b = member();
    equipGongfa(data, deps, 1101, a, 0);
    equipGongfa(data, deps, 1101, b, 1);
    onekeyCancelGongfa(data, deps);
    for (const id of [a, b]) {
      expect(getRole3(data, id)!.gongfaAdd.exp).toBe(0);
      expect(getRole3(data, id)!.gongfa).toEqual([]);
      expect(getRole1(data, id)!.gongfaPos).toEqual([-1, -1, -1, -1, -1, -1]);
    }
    expect(data.gfInfo.objs["1101"].num.every((v) => v === 0)).toBe(true);
  });
});

describe("gongfa lock by totem level", () => {
  it("locked when jzttInfo.lv insufficient or no totem chosen; equip refused without side effects", () => {
    const { data, deps, member } = setupGongfa();
    const a = member();
    expect(isGongfaLocked(data, deps, 1101)).toBe(false);
    expect(isGongfaLocked(data, deps, 1102)).toBe(true);
    expect(equipGongfa(data, deps, 1102, a, 0)).toBe("locked");
    expect(getRole3(data, a)!.gongfa).toEqual([]);
    expect(getRole3(data, a)!.gongfaAdd.exp).toBeUndefined();
    data.jzttInfo.lv = 6;
    expect(isGongfaLocked(data, deps, 1102)).toBe(false);
    expect(equipGongfa(data, deps, 1102, a, 0)).toBe("ok");
    data.jzttInfo.id = 0;
    expect(isGongfaLocked(data, deps, 1101)).toBe(true);
  });
});

describe("gongfa upgrade cost", () => {
  it("deducts next-row need from tuiyan and advances lv; insufficient balance refuses", () => {
    const { data, deps, member } = setupGongfa();
    const a = member();
    equipGongfa(data, deps, 1101, a, 0);
    data.base.tuiyan = 3;
    expect(upgradeGongfa(data, deps, 1101)).toBe("cannot-afford");
    expect(data.gfInfo.objs["1101"].lv).toBe(1);
    expect(data.base.tuiyan).toBe(3);
    data.base.tuiyan = 5;
    expect(upgradeGongfa(data, deps, 1101)).toBe("ok");
    expect(data.base.tuiyan).toBe(0);
    expect(data.gfInfo.objs["1101"].lv).toBe(2);
    expect(getRole3(data, a)!.gongfaAdd.exp).toBe(24);
  });

  it("locked gongfa cannot upgrade; unknown gongfa reported", () => {
    const { data, deps } = setupGongfa();
    data.base.tuiyan = 999;
    expect(upgradeGongfa(data, deps, 1102)).toBe("locked");
    expect(upgradeGongfa(data, deps, 999999)).toBe("no-gongfa");
  });
});

describe("gongfa one-key assignment", () => {
  it("candidates only alive non-embryo stamped; tianz-desc fills stronger gongfa first", () => {
    const { data, deps, member } = setupGongfa();
    const dead = member({ death: 1, tianz: 999 });
    const embryo = member({ embryonic: 1, tianz: 998 });
    const nostamp = member({ stamp: 0, tianz: 997 });
    const hi = member({ tianz: 90 });
    const mid = member({ tianz: 50 });
    const lo = member({ tianz: 10 });
    gongfaFenpei(data, deps, 1);
    expect(getRole3(data, dead)!.gongfa).toEqual([]);
    expect(getRole3(data, embryo)!.gongfa).toEqual([]);
    expect(getRole3(data, nostamp)!.gongfa).toEqual([]);
    expect(data.gfInfo.objs["1101"].num[0]).toBe(hi);
    expect(data.gfInfo.objs["1101"].num[1]).toBe(mid);
    expect(data.gfInfo.objs["1101"].num[2]).toBe(lo);
    expect(getRole1(data, hi)!.gongfaPos[1]).toBe(1101);
    expect(getRole3(data, hi)!.gongfaAdd.exp).toBe(12);
    // 锁定功法（1102）无人装配
    expect(gongfaOccupants(data, 1102)).toEqual([]);
  });

  it("sort dims 2/3/4 reorder candidates deterministically (id tie-break)", () => {
    const { data, deps, member } = setupGongfa();
    const a = member({ jinjie: 5, age: 30, tianz: 1 });
    const b = member({ jinjie: 9, age: 20, tianz: 2 });
    const c = member({ jinjie: 1, age: 10, tianz: 3 });
    gongfaFenpei(data, deps, 2);
    expect(data.gfInfo.objs["1101"].num.slice(0, 3)).toEqual([b, a, c]);
    gongfaFenpei(data, deps, 3);
    expect(data.gfInfo.objs["1101"].num.slice(0, 3)).toEqual([c, b, a]);
  });
});

describe("peak manual assign and remove", () => {
  function setupPeak() {
    const data = newSave();
    const deps = depsWith(7);
    data.xFInfo.objs["30101"] = { id: 30101, lv: 1, num: [] };
    data.shijiaInfo.titId = 1;
    data.base.diamond = 100;
    const member = (over: Parameters<typeof addMember>[1] = {}) =>
      addMember(data, { stamp: 1, tianz: 1, flairId: 1, body: 1, ...over }, { gongfa: [], gongfaAdd: {} });
    return { data, deps, member };
  }

  it("assign, replace occupant, move across peaks, one member one peak", () => {
    const { data, deps, member } = setupPeak();
    const a = member(); const b = member();
    expect(assignPeakMember(data, deps, 30101, 0, a)).toBe("ok");
    expect(getRole1(data, a)!.peak).toBe(30101);
    expect(peakOccupantsOf(data, 30101)).toEqual([a]);
    expect(assignPeakMember(data, deps, 30101, 0, b)).toBe("ok");
    expect(getRole1(data, a)!.peak).toBe(0);
    expect(getRole1(data, b)!.peak).toBe(30101);
    expect(peakOccupantsOf(data, 30101)).toEqual([b]);
    data.xFInfo.objs["30201"] = { id: 30201, lv: 1, num: [] };
    expect(assignPeakMember(data, deps, 30201, 0, b)).toBe("ok");
    expect(getRole1(data, b)!.peak).toBe(30201);
    expect(peakOccupantsOf(data, 30101)).toEqual([]);
    expect(assignPeakMember(data, deps, 30201, 99, a)).toBe("full");
    expect(assignPeakMember(data, deps, 30101, -1, a)).toBe("bad-slot");
    expect(assignPeakMember(data, deps, 999999, 0, a)).toBe("no-peak");
  });

  it("remove clears slot and member peak; idempotent when empty", () => {
    const { data, deps, member } = setupPeak();
    const a = member();
    assignPeakMember(data, deps, 30101, 0, a);
    expect(removePeakMember(data, deps, 30101, 0)).toBe(true);
    expect(getRole1(data, a)!.peak).toBe(0);
    expect(peakOccupantsOf(data, 30101)).toEqual([]);
    expect(removePeakMember(data, deps, 30101, 0)).toBe(false);
  });

  it("upgrade gated by titId and need cost; occupants expDay recomputed after upgrade", () => {
    const { data, deps, member } = setupPeak();
    const a = member();
    assignPeakMember(data, deps, 30101, 0, a);
    const before = getRole3(data, a)!.expDay;
    expect(before).toBeGreaterThan(0);
    expect(upgradePeak(data, deps, 30101)).toBe("title-locked");
    expect(data.xFInfo.objs["30101"].lv).toBe(1);
    data.shijiaInfo.titId = 2;
    data.base.diamond = 10;
    expect(upgradePeak(data, deps, 30101)).toBe("cannot-afford");
    data.base.diamond = 20;
    expect(upgradePeak(data, deps, 30101)).toBe("ok");
    expect(data.base.diamond).toBe(0);
    expect(getRole1(data, a)!.peak).toBe(30102);
    expect(data.xFInfo.objs["30101"]).toBeUndefined();
    expect(getRole1(data, a)!.peak).toBe(30102);
    expect(peakCapacityFor(data, deps, 30102)).toBe(3);
    const after = getRole3(data, a)!.expDay;
    expect(after).toBeGreaterThan(before);
  });

  it("one-key fenpei clears residuals first, peaks by add desc, candidates by tianz desc", () => {
    const { data, deps, member } = setupPeak();
    const m1 = member({ tianz: 10 });
    const m2 = member({ tianz: 30 });
    const m3 = member({ tianz: 20 });
    const noStamp = member({ stamp: 0, tianz: 99 });
    data.xFInfo.objs["30201"] = { id: 30201, lv: 1, num: [] };
    // 残留：m1 名义占 30101 但槽位为空（原作残留形态）
    getRole1(data, m1)!.peak = 30101;
    expect(assignPeakMember(data, deps, 30201, 0, m2)).toBe("ok");
    fenpeiXianfengSorted(data, deps, 1);
    // 双峰当前行 add 同为 100：并列按 id 升序，30101 先填满 3 人，30201 留空；残留 m1 已被清掉重排
    expect(getRole1(data, m2)!.peak).toBe(30101);
    expect(getRole1(data, m3)!.peak).toBe(30101);
    expect(getRole1(data, m1)!.peak).toBe(30101);
    expect(getRole1(data, noStamp)!.peak).toBe(0);
    expect(peakOccupantsOf(data, 30101)).toEqual([m2, m3, m1]);
    expect(peakOccupantsOf(data, 30201)).toEqual([]);
    // 全员 peak 与槽位一致（无残留）
    for (const id of [m1, m2, m3]) {
      expect(data.xFInfo.objs[String(getRole1(data, id)!.peak)].num).toContain(id);
    }
  });

  it("onekeyCancelPeak clears all peaks and recomputes expDay", () => {
    const { data, deps, member } = setupPeak();
    const a = member(); const b = member();
    assignPeakMember(data, deps, 30101, 0, a);
    assignPeakMember(data, deps, 30101, 1, b);
    onekeyCancelPeak(data, deps);
    expect(getRole1(data, a)!.peak).toBe(0);
    expect(getRole1(data, b)!.peak).toBe(0);
    expect(peakOccupantsOf(data, 30101)).toEqual([]);
    expect(num(getRole3(data, a)!.gongfaAdd.exp)).toBe(0);
  });
});

describe("windows smoke", () => {
  function fakeCtx(data: ReturnType<typeof newSave>) {
    return { data, mutate: (fn: () => void) => fn(), close: () => undefined, open: () => undefined, payload: undefined, refresh: () => undefined };
  }
  it("registry ids and entries match contract", () => {
    expect(windows.map((w) => w.id)).toEqual(["cultivation.gongfa", "cultivation.peak"]);
    for (const w of windows) {
      expect(w.entry?.group).toBe("修炼");
      expect(w.entry?.openId).toBeUndefined();
      expect(typeof w.render).toBe("function");
    }
  });

  it("GongfaWindow renderToString does not throw (locked + unlocked states)", () => {
    const { data, member } = setupGongfa();
    member();
    const html = renderToString(createElement(GongfaWindow, { ctx: fakeCtx(data) }));
    expect(html).toContain("功法");
    expect(html).toContain("一键分配");
    data.jzttInfo.lv = 99;
    const html2 = renderToString(createElement(GongfaWindow, { ctx: fakeCtx(data) }));
    expect(html2).toContain("气血");
  });

  it("PeakWindow renderToString does not throw", () => {
    const data = newSave();
    data.xFInfo.objs["30101"] = { id: 30101, lv: 1, num: [] };
    addMember(data, { stamp: 1, tianz: 1, flairId: 1 }, { gongfa: [], gongfaAdd: {} });
    const html = renderToString(createElement(PeakWindow, { ctx: fakeCtx(data) }));
    expect(html).toContain("仙峰");
    expect(html).toContain("一键分配");
  });
});
