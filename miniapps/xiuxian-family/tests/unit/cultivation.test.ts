/**
 * 修炼功法仙峰单测：装配/撤装对称、升级扣费与门槛、容量边界、一键分配、仙峰升级重算、锁定判定、窗口冒烟。
 * 样本值取自真实生成表（1101 长生诀 exp12/need 3|5、30101 紫云峰 add100/need 2|20 等），断言多为关系型，
 * 避免把整表值抄进期望。既有 P0 测试不改动。
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { newSave, addMember, depsWith, seqRandom } from "./fixture-helpers.js";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import { getRole1, getRole3 } from "../../src/core/settlement.js";
import {
  equipGongfa, gongfaCapacity, gongfaOccupants, gongfaFenpei, gongfaPool, gongfaUpRowFor,
  isGongfaLocked, num, onekeyCancelGongfa, unequipGongfa, upgradeGongfa,
} from "../../src/core/gongfa.js";
import {
  buyGongfaApplier, buyGongfaCandidates, buyGongfaHandler, domain, gongBuyRows, BUY_GONGFA_RATE_ID,
} from "../../src/core/events/domain/cultivation.js";
import { applyEventOption, clearDomainEvents, domainApplierOf, registerDomainEvents, slotOf } from "../../src/core/events/index.js";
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
    const res = gongfaFenpei(data, deps, 1);
    expect(res).toEqual({ assigned: 3, gongfaCount: 1 });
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

  it("一人可同时装备五类功法：一键分配按类别各自填槽，不会第一类用完候选后面全空", () => {
    const { data, deps, member } = setupGongfa();
    data.jzttInfo.lv = 6; // 1101/1102(真元)、1103(杀伐)、1105(气血)、1107(炼体)、1108(步法) 全解锁
    const ids = [member({ tianz: 90 }), member({ tianz: 50 }), member({ tianz: 10 })];
    const res = gongfaFenpei(data, deps, 1);
    for (const id of ids) {
      const pos = getRole1(data, id)!.gongfaPos;
      const equippedKinds = [1, 2, 3, 4, 5].filter((k) => pos[k] > 0);
      expect(equippedKinds).toEqual([1, 2, 3, 4, 5]);
      expect(new Set([pos[1], pos[2], pos[3], pos[4], pos[5]]).size).toBe(5);
      expect(getRole3(data, id)!.gongfa.length).toBe(5);
    }
    expect(res.assigned).toBe(15);
    expect(res.gongfaCount).toBeGreaterThanOrEqual(5);
  });

  it("一键分配没有可用功法时如实返回 0 人 0 部（不伪装成功）", () => {
    const data = newSave();
    const deps = depsWith(7);
    data.jzttInfo.id = 201; data.jzttInfo.lv = 1;
    const a = addMember(data, { stamp: 1, tianz: 90, jinjie: 2, age: 25 }, { gongfa: [], gongfaAdd: {} });
    data.gfInfo.objs["1105"] = { id: 1105, lv: 1, num: [] }; // 门槛 lv2：当前 lv1 锁定
    const res = gongfaFenpei(data, deps, 1);
    expect(res).toEqual({ assigned: 0, gongfaCount: 0 });
    expect(getRole3(data, a)!.gongfa).toEqual([]);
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
    data.base.shenyuan = 0;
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

// ===================== P1 第二批：type 29 购买功法（追加用例，既有断言不改） =====================

function buyCtx(data: ReturnType<typeof newSave>, rollSeq: number[], date = { year: 16, month: 1, day: 11 }) {
  return { data, deps: { config: defaultGameConfig, rng: seqRandom(rollSeq) }, date };
}

function setupBuy() {
  const data = newSave();
  data.jzttInfo.id = 201;
  data.jzttInfo.lv = 50;           // 通用池功法 lv 5..50 全部解锁
  data.base.diamond = 500;
  const member = addMember(data, { stamp: 1, tianz: 1, flairId: 1, jinjie: 5, age: 20 }, { gongfa: [], gongfaAdd: {} });
  return { data, member };
}

describe("type 29 购买功法：判定", () => {
  it("domain 形状与槽位登记：line=功法线，handler/applier 覆盖 29", () => {
    expect(domain.line).toBe("功法线");
    expect(typeof domain.handlers[29]).toBe("function");
    expect(typeof domain.appliers[29]).toBe("function");
    expect(typeof buyGongfaHandler).toBe("function");
    expect(BUY_GONGFA_RATE_ID).toBe(536);
  });

  it("未命中：概率掷点超过 rate", () => {
    const { data } = setupBuy();
    // randInt1(1,10000) 由 seq 0.9 得 9000 > rate(222)
    expect(buyGongfaHandler(buyCtx(data, [0.9]))).toBeNull();
  });

  it("未命中：总月数未达 lz_event_rate 536 的 num", () => {
    const { data } = setupBuy();
    expect(buyGongfaHandler(buyCtx(data, [0], { year: 1, month: 1, day: 11 }))).toBeNull();
  });

  it("未命中：图腾等级不足使候选功法为空", () => {
    const { data } = setupBuy();
    data.jzttInfo.lv = 1;            // 低于通用池最低门槛 lv=5
    expect(buyGongfaCandidates(buyCtx(data, [0]))).toEqual([]);
    expect(buyGongfaHandler(buyCtx(data, [0]))).toBeNull();
  });

  it("命中：返回 29 包、价目选项+放弃项，且不写盘", () => {
    const { data, member } = setupBuy();
    const before = JSON.stringify(data.gfInfo);
    const snapshot = JSON.stringify({ gold: data.base.gold, diamond: data.base.diamond, tuiyuan: data.base.tuiyan });
    // seq：门槛掷点 → 成员下标 → 功法下标（与原文取值序一致）
    const packet = buyGongfaHandler(buyCtx(data, [0, 0, 0]));
    expect(packet).not.toBeNull();
    expect(packet!.type).toBe(29);
    expect(packet!.roleIds).toEqual([member]);
    const payload = packet!.payload!;
    expect(payload.requiresPlayerChoice).toBe(true);
    const gongId = num(payload.details!.gongId);
    expect(gongId).toBeGreaterThan(0);
    const rows = gongBuyRows(defaultGameConfig, gongId);
    expect(rows.length).toBeGreaterThan(0);
    expect(payload.options.length).toBe(rows.length + 1);
    expect(payload.options[payload.options.length - 1].id).toBe("decline");
    for (const opt of payload.options.slice(0, rows.length)) {
      expect(opt.applySpec?.gongId).toBe(gongId);
      expect(opt.applySpec?.roleId).toBe(member);
      expect(Array.isArray(opt.cost)).toBe(true);
    }
    // 处理器不写盘：功法池与资源均未变
    expect(JSON.stringify(data.gfInfo)).toBe(before);
    expect(JSON.stringify({ gold: data.base.gold, diamond: data.base.diamond, tuiyuan: data.base.tuiyan })).toBe(snapshot);
  });

  it("候选只含未持功法；购买后该功法退出候选", () => {
    const { data } = setupBuy();
    const all = buyGongfaCandidates(buyCtx(data, [0]));
    expect(all.length).toBeGreaterThan(0);
    const gongId = num(all[0].id);
    data.gfInfo.objs[String(gongId)] = { id: gongId, lv: 1, num: [] };
    const after = buyGongfaCandidates(buyCtx(data, [0]));
    expect(after.some((g) => num(g.id) === gongId)).toBe(false);
  });
});

describe("type 29 购买功法：结算", () => {
  function hitPacket(data: ReturnType<typeof newSave>) {
    const packet = buyGongfaHandler(buyCtx(data, [0, 0, 0]));
    expect(packet).not.toBeNull();
    return packet!;
  }
  function bestOption(packet: NonNullable<ReturnType<typeof buyGongfaHandler>>) {
    const payload = packet.payload!;
    const rates = payload.details!.rates as number[];
    const ix = rates.indexOf(Math.max(...rates));
    return { opt: payload.options[ix], row: gongBuyRows(defaultGameConfig, num(payload.details!.gongId))[ix] };
  }

  it("费用不足：不扣费、不进池，返回失败文案", () => {
    const { data } = setupBuy();
    data.base.diamond = 0;
    data.base.shenyuan = 0;
    const packet = hitPacket(data);
    const { opt, row } = bestOption(packet);
    const res = buyGongfaApplier({ data, deps: { config: defaultGameConfig, rng: seqRandom([0]) }, date: { year: 16, month: 1, day: 11 } }, packet, opt.id);
    expect(res.ok).toBe(false);
    expect(data.base.diamond).toBe(0);
    expect(data.gfInfo.objs[String(num(packet.payload!.details!.gongId))]).toBeUndefined();
    expect(res.next).toBeUndefined();
    expect(row).toBeDefined();
  });

  it("购买成功：按档位 need 扣费并把功法幂等建行进池", () => {
    const { data } = setupBuy();
    const packet = hitPacket(data);
    const { opt, row } = bestOption(packet);
    const gongId = num(packet.payload!.details!.gongId);
    const needType = num((row.need as string).split("|")[0]);
    const needAmount = num((row.need as string).split("|")[1]);
    const before = needType === 2 ? data.base.diamond : data.base.gold;
    // 掷点 0 → randInt(1,100)=1 ≤ rate 必成
    const res = buyGongfaApplier({ data, deps: { config: defaultGameConfig, rng: seqRandom([0]) }, date: { year: 16, month: 1, day: 11 } }, packet, opt.id);
    expect(res.ok).toBe(true);
    expect(data.gfInfo.objs[String(gongId)]).toEqual({ id: gongId, lv: 1, num: [] });
    const after = needType === 2 ? data.base.diamond : data.base.gold;
    expect(before - after).toBe(needAmount);
    expect(res.next).toBeUndefined();
  });

  it("购买失败：掷点超过 rate 时仍扣费但不进池", () => {
    const { data } = setupBuy();
    const packet = hitPacket(data);
    const { opt } = bestOption(packet);
    const gongId = num(packet.payload!.details!.gongId);
    const before = data.base.diamond;
    // 掷点 0.999 → randInt(1,100)=100，高于任意 rate（表内 rate 上限 90）
    const res = buyGongfaApplier({ data, deps: { config: defaultGameConfig, rng: seqRandom([0.999]) }, date: { year: 16, month: 1, day: 11 } }, packet, opt.id);
    expect(res.ok).toBe(false);
    expect(data.base.diamond).toBeLessThan(before);
    expect(data.gfInfo.objs[String(gongId)]).toBeUndefined();
  });

  it("放弃购买：不扣费、不进池", () => {
    const { data } = setupBuy();
    const packet = hitPacket(data);
    const gongId = num(packet.payload!.details!.gongId);
    const before = JSON.stringify({ d: data.base.diamond, g: data.base.gold, t: data.base.tuiyan });
    const res = buyGongfaApplier({ data, deps: { config: defaultGameConfig, rng: seqRandom([0]) }, date: { year: 16, month: 1, day: 11 } }, packet, "decline");
    expect(res.ok).toBe(true);
    expect(data.gfInfo.objs[String(gongId)]).toBeUndefined();
    expect(JSON.stringify({ d: data.base.diamond, g: data.base.gold, t: data.base.tuiyan })).toBe(before);
  });

  it("已持有同一功法时重复结算：拒绝且不再扣费", () => {
    const { data } = setupBuy();
    const packet = hitPacket(data);
    const { opt } = bestOption(packet);
    const gongId = num(packet.payload!.details!.gongId);
    const first = buyGongfaApplier({ data, deps: { config: defaultGameConfig, rng: seqRandom([0]) }, date: { year: 16, month: 1, day: 11 } }, packet, opt.id);
    expect(first.ok).toBe(true);
    const diamondAfterFirst = data.base.diamond;
    const second = buyGongfaApplier({ data, deps: { config: defaultGameConfig, rng: seqRandom([0]) }, date: { year: 16, month: 1, day: 11 } }, packet, opt.id);
    expect(second.ok).toBe(false);
    expect(data.base.diamond).toBe(diamondAfterFirst);
    expect(data.gfInfo.objs[String(gongId)].lv).toBe(1);
  });
});

describe("购买后进池与装配口径（复用 gongfa.ts）", () => {
  function purchased() {
    const { data, member } = setupBuy();
    const packet = buyGongfaHandler(buyCtx(data, [0, 0, 0]))!;
    const rates = packet.payload!.details!.rates as number[];
    const ix = rates.indexOf(Math.max(...rates));
    const gongId = num(packet.payload!.details!.gongId);
    const res = buyGongfaApplier({ data, deps: { config: defaultGameConfig, rng: seqRandom([0]) }, date: { year: 16, month: 1, day: 11 } }, packet, packet.payload!.options[ix].id);
    expect(res.ok).toBe(true);
    return { data, member, gongId };
  }

  it("通用池功法（guard_id=0）进入功法池且不锁定，图腾专属池仍并存", () => {
    const { data, gongId } = purchased();
    data.gfInfo.objs["1101"] = { id: 1101, lv: 1, num: [] };  // 图腾 201 专属池对照
    const deps = depsWith(3);
    const pool = gongfaPool(data, deps);
    const bought = pool.find((g) => g.id === gongId);
    expect(bought).toBeDefined();
    expect(bought!.locked).toBe(false);
    expect(pool.some((g) => g.id === 1101)).toBe(true);
  });

  it("装配/撤装对称：gongfaAdd 为该功法行增量，撤装钳回 0", () => {
    const { data, member, gongId } = purchased();
    const deps = depsWith(3);
    expect(equipGongfa(data, deps, gongId, member, 0)).toBe("ok");
    const firstRow = gongfaUpRowFor(defaultGameConfig, gongId, 1)!;
    const bag = getRole3(data, member)!.gongfaAdd as Record<string, number>;
    const keys = ["att", "hp", "def", "speed", "exp"];
    const nonZero = keys.filter((k) => num((firstRow as unknown as Record<string, unknown>)[k]) !== 0);
    expect(nonZero.length).toBe(1);
    expect(bag[nonZero[0]]).toBe(num((firstRow as unknown as Record<string, unknown>)[nonZero[0]]));
    expect(data.gfInfo.objs[String(gongId)].num[0]).toBe(member);
    expect(unequipGongfa(data, deps, gongId, member)).toBe(true);
    expect(bag[nonZero[0]]).toBe(0);
    expect(data.gfInfo.objs[String(gongId)].num[0]).toBe(0);
  });

  it("一键分配把已购通用功法纳入填槽", () => {
    const { data, member, gongId } = purchased();
    const deps = depsWith(3);
    gongfaFenpei(data, deps, 1);
    const occupants = gongfaOccupants(data, gongId);
    expect(occupants).toContain(member);
    expect(getRole1(data, member)!.gongfaPos[1]).toBe(gongId);
  });
});


describe("领域登记接线：registerDomainEvents + applyEventOption 路由", () => {
  it("登记后槽位 29 归功法线，结算走本线 applier，清理可复原", () => {
    registerDomainEvents(domain);
    const slot = slotOf(29)!;
    expect(slot.implemented).toBe(true);
    expect(slot.ownerLine).toBe("功法线");
    expect(slot.reason).toBe("");
    const { data } = setupBuy();
    const packet = buyGongfaHandler(buyCtx(data, [0, 0, 0]))!;
    const gongId = num(packet.payload!.details!.gongId);
    const before = data.base.diamond;
    // 放弃项：领域结算器路径生效（内置 switch 对 29 只会回「尚未实现结算」）
    const res = applyEventOption(
      { data, deps: { config: defaultGameConfig, rng: seqRandom([0]) }, date: { year: 16, month: 1, day: 11 } },
      packet, "decline",
    );
    expect(res.ok).toBe(true);
    expect(data.base.diamond).toBe(before);
    expect(data.gfInfo.objs[String(gongId)]).toBeUndefined();
    clearDomainEvents();
    // 集成后槽位 29 的静态基线已是「已实现（功法线接续）」：清理只摘掉处理器/结算器，不改槽位元信息。
    expect(slot.implemented).toBe(true);
    expect(slot.handler ?? null).toBeNull();
    expect(domainApplierOf(29)).toBeNull();
  });

  it("经 applyEventOption 成功购入：扣费并在功法池建行", () => {
    registerDomainEvents(domain);
    const { data } = setupBuy();
    const packet = buyGongfaHandler(buyCtx(data, [0, 0, 0]))!;
    const payload = packet.payload!;
    const rates = payload.details!.rates as number[];
    const ix = rates.indexOf(Math.max(...rates));
    const gongId = num(payload.details!.gongId);
    const res = applyEventOption(
      { data, deps: { config: defaultGameConfig, rng: seqRandom([0]) }, date: { year: 16, month: 1, day: 11 } },
      packet, payload.options[ix].id,
    );
    expect(res.ok).toBe(true);
    expect(data.gfInfo.objs[String(gongId)]).toEqual({ id: gongId, lv: 1, num: [] });
    clearDomainEvents();
  });
});

describe("集成：功法锁只对 kind==1 按图腾等级判（原作 WGongfa）", () => {
  // 原作 bindTips：let o = i.lv > jzttInfo.lv && 1 == i.kind —— 锁图标/可点性只对 kind==1；
  // kind==2 是 lz_gong_buy 的 50 部通用池，不受图腾等级限制。
  const buyPool = (defaultGameConfig.rows("lz_gong") as unknown as Array<Record<string, unknown>>).filter((r) => num(r.guard_id) === 0);

  it("通用池（kind==2）在低等级图腾下不锁，专属池（kind==1）仍按 lv 锁", () => {
    const data = newSave();
    const deps = depsWith(7);
    data.jzttInfo.id = 201;
    data.jzttInfo.lv = 1;
    // 通用池里挑一行 lv 明显高于图腾等级（lz_gong_buy 池 lv 5..50）
    const common = buyPool.find((r) => num(r.lv) > 1)!;
    data.gfInfo.objs[String(num(common.id))] = { id: num(common.id), lv: 1, num: [] };
    expect(isGongfaLocked(data, deps, num(common.id))).toBe(false);
    // 专属池 1102（kind==1、lv 门槛 6）在 lv=1 时仍锁
    data.gfInfo.objs["1102"] = { id: 1102, lv: 1, num: [] };
    expect(isGongfaLocked(data, deps, 1102)).toBe(true);
    // 图腾升级到 6 后专属功法解锁
    data.jzttInfo.lv = 6;
    expect(isGongfaLocked(data, deps, 1102)).toBe(false);
  });

  it("换到低等级图腾后，已购通用功法仍可装备（不再被误锁）", () => {
    const data = newSave();
    const deps = depsWith(9);
    const common = buyPool.find((r) => num(r.lv) > 1)!;
    const gongId = num(common.id);
    data.gfInfo.objs[String(gongId)] = { id: gongId, lv: 1, num: [] };
    const member = addMember(data, { stamp: 1, tianz: 50, jinjie: 5, age: 20 }, { gongfa: [], gongfaAdd: {} });
    // 先在高等级图腾下装好
    data.jzttInfo.id = 201;
    data.jzttInfo.lv = 40;
    expect(equipGongfa(data, deps, gongId, member, 0)).toBe("ok");
    expect(unequipGongfa(data, deps, gongId, member)).toBe(true);
    // 换成低等级图腾（同一图腾降到 lv1；等价于换低等级图腾的等级面）
    data.jzttInfo.lv = 1;
    expect(equipGongfa(data, deps, gongId, member, 0)).toBe("ok");
  });
});


