/**
 * 经营线（产业/图腾/评价/库房）公式与边界回归。
 * 期望值一律由生成表行在运行时推导，不手抄表值；桩配置实现 unlock/guard_lv 分组，
 * 同时覆盖默认 defaultGameConfig 下 unlock 兜底路径。
 */
import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { createElement } from "react";
import type { GameConfig } from "../../src/core/configRuntime.js";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import { createSeededRandom } from "../../src/core/random.js";
import type { SaveData } from "../../src/core/types.js";
import {
  assignEstateRole, clearEstateAssignments, ensureEstateRow, estateAddOf, estateCandidates,
  estateUnlockNeed, initEstateRoleset, listEstates, refreshEstateIncome, removeEstateRole, unlockEstateSlot,
} from "../../src/core/estate.js";
import { addProp, ensurePropRow, listProps, propNum, removeProp, sellProp } from "../../src/core/propStore.js";
import {
  addImpetus, canPromotePrestige, nextTitleRow, prestigeStars, promotePrestige,
} from "../../src/core/prestige.js";
import {
  autoSelectQiwu, listQiwuProps, settleQiwuSacrifice, totemSelectLimit,
} from "../../src/core/totem.js";
import { initGoldAdd } from "../../src/core/settlement.js";
import { monthRefresh, createSettlementEvents } from "../../src/core/timeSettlement.js";
import { windows } from "../../src/ui/windows/economy.registry.js";
import { addMember, depsWith, newSave } from "./fixture-helpers.js";
import lzEstate from "../../src/data/generated/tables/lz_estate.json";
import lzUnlock from "../../src/data/generated/tables/lz_estate_unlock.json";
import lzRealm from "../../src/data/generated/tables/lz_realm.json";
import lzProp from "../../src/data/generated/tables/lz_prop.json";
import lzClan from "../../src/data/generated/tables/lz_clan_title.json";
import lzGuardLv from "../../src/data/generated/tables/lz_guard_lv.json";
import lzGuard from "../../src/data/generated/tables/lz_guard.json";

type Row = Record<string, unknown> & { id: number };
const estateRows = lzEstate.rows as Row[];
const unlockRows = lzUnlock.rows as Row[];
const realmRows = lzRealm.rows as Row[];
const propRows = lzProp.rows as Row[];
const clanRows = lzClan.rows as Row[];
const guardLvRows = lzGuardLv.rows as Row[];
const guardRows = lzGuard.rows as Row[];

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}
function pairs(v: unknown): Array<[number, number]> {
  if (typeof v !== "string") return [];
  const p = v.split("|").map((s) => parseInt(s, 10));
  const out: Array<[number, number]> = [];
  for (let i = 0; i + 1 < p.length; i += 2) out.push([p[i] as number, p[i + 1] as number]);
  return out;
}

/** 子集桩配置：实现分组接口（unlock 按 estate_id、guard_lv 按 guard_id），其余表按需。 */
function makeStubConfig(): GameConfig {
  const tables: Record<string, Row[]> = {
    lz_estate: estateRows,
    lz_estate_unlock: unlockRows,
    lz_realm: realmRows,
    lz_prop: propRows,
    lz_clan_title: clanRows,
    lz_guard_lv: guardLvRows,
    lz_guard: guardRows,
  };
  const byId = new Map<string, Map<number, Row>>();
  for (const [name, rows] of Object.entries(tables)) {
    const m = new Map<number, Row>();
    for (const r of rows) m.set(r.id, r);
    byId.set(name, m);
  }
  const groupList = (table: string, key: string | number, field: string): Row[] =>
    (tables[table] ?? []).filter((r) => String(r[field]) === String(key));
  return {
    row: ((table: string, id: number) => byId.get(table)?.get(id)) as never,
    rows: ((table: string) => tables[table] ?? []) as never,
    where: ((table: string, pred: (r: Row) => boolean) => (tables[table] ?? []).filter(pred)) as never,
    group: ((table: string, key: string | number, field: string) => groupList(table, key, field)) as never,
    groupRow: ((table: string, key: string | number, field: string, idx: number) => groupList(table, key, field)[idx]) as never,
    tableNames: () => Object.keys(tables),
    hasFullBaseline: () => false,
  } as GameConfig;
}

function stubDeps() {
  return { config: makeStubConfig(), rng: createSeededRandom(42) };
}

function member(data: SaveData, jinjie: number, extra: Record<string, unknown> = {}): number {
  return addMember(data, { jinjie, stamp: 1, xing: "测", ming: "员", embryonic: 0, death: 0, ...extra } as never);
}

/** 取 estate_add 互不相同的三个境界行 id（降序）。 */
function threeRealms(): Array<{ id: number; add: number }> {
  const seen = new Map<number, number>();
  for (const r of [...realmRows].sort((a, b) => num(b.estate_add) - num(a.estate_add))) {
    const add = num(r.estate_add);
    if (add > 0 && !seen.has(add)) seen.set(add, r.id);
    if (seen.size === 3) break;
  }
  return [...seen.entries()].map(([add, id]) => ({ id, add })).sort((a, b) => b.add - a.add);
}

describe("estate: unlock & expand", () => {
  it("unlock price comes from table; paid slot deducts and opens", () => {
    const data = newSave();
    const deps = stubDeps();
    const row = ensureEstateRow(data, deps, 101);
    row.count = 2;
    // 六岗预置：免费岗 0、付费岗 -1
    expect(row.lock.slice(0, 3)).toEqual([0, 0, -1]);
    const needRow = unlockRows.find((r) => r.estate_id === 101 && num(r.num) === 3);
    const need = pairs(needRow?.need)[0] as [number, number];
    expect(estateUnlockNeed(deps, 101, 2)).toEqual(need);
    const before = data.base.diamond;
    const res = unlockEstateSlot(data, deps, 101, 2);
    expect(res.ok).toBe(true);
    expect(data.base.diamond).toBe(before - need[1]);
    expect(row.lock[2]).toBe(0);
    // 已解锁岗再解失败
    expect(unlockEstateSlot(data, deps, 101, 2).ok).toBe(false);
  });

  it("unlock fails without funds and without estate count", () => {
    const data = newSave();
    const deps = stubDeps();
    const noCount = ensureEstateRow(data, deps, 103);
    expect(unlockEstateSlot(data, deps, 103, 2).ok).toBe(false);
    noCount.count = 1;
    data.base.diamond = 0;
    const need = pairs(unlockRows.find((r) => r.estate_id === 103 && num(r.num) === 3)?.need)[0] as [number, number];
    void need;
    expect(unlockEstateSlot(data, deps, 103, 2).ok).toBe(false);
    expect(noCount.lock[2]).toBe(-1);
  });

  it("fallback unlock table also works under defaultGameConfig (unregistered table)", () => {
    const data = newSave();
    const deps = depsWith(7);
    const row = ensureEstateRow(data, deps as never, 101);
    expect(row.lock.slice(0, 3)).toEqual([0, 0, -1]);
    const need = pairs(unlockRows.find((r) => r.estate_id === 101 && num(r.num) === 3)?.need)[0] as [number, number];
    expect(estateUnlockNeed(deps as never, 101, 2)).toEqual(need);
  });
});

describe("estate: assign/remove symmetry & rolelock", () => {
  it("assign adds estate_add, remove subtracts symmetrically; duplicates blocked by rolelock", () => {
    const data = newSave();
    const deps = stubDeps();
    const [hi] = threeRealms();
    const a = member(data, (hi as { id: number }).id);
    const row = ensureEstateRow(data, deps, 101);
    row.count = 2;
    const addOf = estateAddOf(data, deps, a);
    expect(addOf).toBe(num(realmRows.find((r) => r.id === (hi as { id: number }).id)?.estate_add));

    expect(assignEstateRole(data, deps, 101, 2, a).ok).toBe(false); // locked slot
    expect(assignEstateRole(data, deps, 101, 0, a).ok).toBe(true);
    expect(row.lock[0]).toBe(a);
    expect(row.add).toBe(addOf);
    expect(data.chanyInfo.rolelock).toContain(a);
    // 重复派人：另一空位再派同一人应失败
    expect(assignEstateRole(data, deps, 101, 1, a).ok).toBe(false);
    // 月收入复用 settlement 公式：floor(output*count*(1+add/100)) + duishouAdd
    const est = estateRows.find((r) => r.id === 101);
    const expectIncome = Math.floor(num(est?.output) * 2 * (1 + addOf / 100)) + num(data.base.duishouAdd);
    expect(data.base.goldAdd).toBe(expectIncome);
    expect(refreshEstateIncome(data, deps)).toBe(expectIncome);

    expect(removeEstateRole(data, deps, 101, 0).ok).toBe(true);
    expect(row.add).toBe(0);
    expect(row.lock[0]).toBe(0);
    expect(data.chanyInfo.rolelock).not.toContain(a);
    expect(removeEstateRole(data, deps, 101, 0).ok).toBe(false); // empty slot
  });

  it("swap occupant: old member released, add recomputed", () => {
    const data = newSave();
    const deps = stubDeps();
    const [hi, mid] = threeRealms();
    const a = member(data, (hi as { id: number }).id);
    const b = member(data, (mid as { id: number }).id);
    const row = ensureEstateRow(data, deps, 101);
    row.count = 1;
    expect(assignEstateRole(data, deps, 101, 0, a).ok).toBe(true);
    expect(assignEstateRole(data, deps, 101, 0, b).ok).toBe(true);
    expect(row.lock[0]).toBe(b);
    expect(row.add).toBe(estateAddOf(data, deps, b));
    expect(data.chanyInfo.rolelock).toEqual([b]);
  });

  it("candidates exclude unstamped / embryonic / dead / already assigned", () => {
    const data = newSave();
    const deps = stubDeps();
    const ok = member(data, 1);
    addMember(data, { jinjie: 1, stamp: 0, xing: "未", ming: "觉", embryonic: 0, death: 0 } as never);
    addMember(data, { jinjie: 1, stamp: 1, xing: "胚", ming: "胎", embryonic: 1, death: 0 } as never);
    addMember(data, { jinjie: 1, stamp: 1, xing: "已", ming: "故", embryonic: 0, death: 1 } as never);
    expect(estateCandidates(data)).toEqual([ok]);
    const row = ensureEstateRow(data, deps, 101);
    row.count = 1;
    expect(assignEstateRole(data, deps, 101, 0, ok).ok).toBe(true);
    expect(estateCandidates(data)).toEqual([]);
  });
});

describe("estate: clear & auto-assign deterministic", () => {
  it("clearArr zeroes add and releases all; initRoleset fills by member add desc x estate score desc", () => {
    const data = newSave();
    const deps = stubDeps();
    const [hi, mid, lo] = threeRealms() as Array<{ id: number; add: number }>;
    const mHi = member(data, hi.id);
    const mMid = member(data, mid.id);
    const mLo = member(data, lo.id);
    const r101 = ensureEstateRow(data, deps, 101);
    const r102 = ensureEstateRow(data, deps, 102);
    r101.count = 2; // score 2*5=10
    r102.count = 3; // score 3*10=30 -> filled first
    expect(assignEstateRole(data, deps, 101, 0, mLo).ok).toBe(true);
    expect(clearEstateAssignments(data, deps).ok).toBe(true);
    expect(r101.lock[0]).toBe(0);
    expect(r101.add).toBe(0);
    expect(data.chanyInfo.rolelock).toEqual([]);

    expect(initEstateRoleset(data, deps).ok).toBe(true);
    // 102 先填 hi/mid 两空岗，101 再填 lo 一岗，游标耗尽即止
    expect(r102.lock[0]).toBe(mHi);
    expect(r102.lock[1]).toBe(mMid);
    expect(r101.lock[0]).toBe(mLo);
    expect(r102.add).toBe(hi.add + mid.add);
    expect(r101.add).toBe(lo.add);
    expect([...data.chanyInfo.rolelock].sort((x, y) => x - y)).toEqual([mHi, mMid, mLo].sort((x, y) => x - y));
    const est101 = estateRows.find((r) => r.id === 101);
    const est102 = estateRows.find((r) => r.id === 102);
    const expectIncome =
      Math.floor(num(est102?.output) * 3 * (1 + r102.add / 100)) +
      Math.floor(num(est101?.output) * 2 * (1 + r101.add / 100));
    expect(data.base.goldAdd).toBe(expectIncome);
  });
});

describe("propStore: inventory & sell", () => {
  it("add/remove with idempotent row creation; insufficient removal is all-or-nothing", () => {
    const data = newSave();
    const deps = stubDeps();
    expect(propNum(data, 4101)).toBe(0);
    expect(addProp(data, 4101, 3)).toBe(true);
    expect(ensurePropRow(data, 4101).num).toBe(3); // idempotent: no overwrite
    expect(addProp(data, 4101, 0)).toBe(false);
    expect(removeProp(data, 4101, 4)).toBe(false);
    expect(propNum(data, 4101)).toBe(3);
    expect(removeProp(data, 4101, 2)).toBe(true);
    expect(propNum(data, 4101)).toBe(1);
    const views = listProps(data, deps.config, 1);
    expect(views.map((v) => v.id)).toEqual([4101]);
  });

  it("sell pays table award and deducts stock; corpse sells too", () => {
    const data = newSave();
    const deps = stubDeps();
    addProp(data, 4101, 2);
    addProp(data, 4201, 1);
    const qiwuAward = pairs(propRows.find((r) => r.id === 4101)?.award)[0] as [number, number];
    const before = data.base.diamond;
    const r1 = sellProp(data, deps.config, 4101, 2);
    expect(r1.ok).toBe(true);
    expect(r1.gained).toEqual([qiwuAward[0], qiwuAward[1] * 2]);
    expect(data.base.diamond).toBe(before + qiwuAward[1] * 2);
    expect(propNum(data, 4101)).toBe(0);

    const corpseAward = pairs(propRows.find((r) => r.id === 4201)?.award)[0] as [number, number];
    const r2 = sellProp(data, deps.config, 4201, 1);
    expect(r2.ok).toBe(true);
    expect(data.base.diamond).toBe(before + qiwuAward[1] * 2 + corpseAward[1]);
    expect(sellProp(data, deps.config, 4201, 1).ok).toBe(false); // out of stock
  });
});

describe("totem: qiwu sacrifice", () => {
  function totemData() {
    const data = newSave();
    data.jzttInfo.id = 201;
    data.jzttInfo.lv = 1;
    data.jzttInfo.exp = 0;
    data.jzttInfo.qwTime = 0;
    return data;
  }

  it("auto-select: cooldown 0 + first open, prop id desc expanded, cap titId+3", () => {
    const data = totemData();
    const deps = stubDeps();
    data.shijiaInfo.titId = 1; // cap 4
    expect(totemSelectLimit(data)).toBe(4);
    const qiwu = [...propRows.filter((r) => num(r.type) === 1)].sort((a, b) => b.id - a.id);
    const top = qiwu[0] as Row;
    const second = qiwu[1] as Row;
    addProp(data, num(top.id), 3);
    addProp(data, num(second.id), 2);
    // 展开序（id 降序，同种多件连排）前 4 件
    expect(autoSelectQiwu(data, deps, true)).toEqual([num(top.id), num(top.id), num(top.id), num(second.id)]);
    expect(autoSelectQiwu(data, deps, false)).toEqual([]); // not first open
    data.jzttInfo.qwTime = 5;
    expect(autoSelectQiwu(data, deps, true)).toEqual([]); // cooling
    expect(listQiwuProps(data, deps).map((v) => v.propId)).toEqual([num(top.id), num(second.id)]);
  });

  it("settle: pays tuiyan by use_award, grants guard_exp, deducts stock, sets 30d cooldown", () => {
    const data = totemData();
    const deps = stubDeps();
    const p = propRows.find((r) => r.id === 4101) as Row;
    const ua = pairs(p.use_award)[0] as [number, number];
    addProp(data, 4101, 3);
    const beforeTuiyan = data.base.tuiyan;
    const res = settleQiwuSacrifice(data, deps, [4101, 4101]);
    expect(res.ok).toBe(true);
    expect(res.gained).toEqual([ua[0], ua[1] * 2]);
    expect(data.base.tuiyan).toBe(beforeTuiyan + ua[1] * 2);
    expect(res.expGain).toBe(num(p.guard_exp) * 2);
    expect(data.jzttInfo.exp).toBe(num(p.guard_exp) * 2); // below lv2 threshold
    expect(propNum(data, 4101)).toBe(1);
    expect(data.jzttInfo.qwTime).toBe(30);
    // cooling blocks a second settle
    expect(settleQiwuSacrifice(data, deps, [4101]).ok).toBe(false);
    expect(propNum(data, 4101)).toBe(1);
  });

  it("settle guards: over-cap / insufficient stock / non-qiwu leave data untouched; month refresh clears cooldown", () => {
    const data = totemData();
    const deps = stubDeps();
    data.shijiaInfo.titId = 1; // cap 4
    addProp(data, 4101, 10);
    addProp(data, 4201, 5); // corpse is not qiwu
    const goldBefore = data.base.gold;
    expect(settleQiwuSacrifice(data, deps, [4101, 4101, 4101, 4101, 4101]).ok).toBe(false);
    expect(settleQiwuSacrifice(data, deps, [4201]).ok).toBe(false);
    expect(settleQiwuSacrifice(data, deps, []).ok).toBe(false);
    expect(propNum(data, 4101)).toBe(10);
    expect(data.base.gold).toBe(goldBefore);
    expect(data.jzttInfo.qwTime).toBe(0);

    data.jzttInfo.qwTime = 30;
    monthRefresh(data, deps as never, { year: 1, month: 2, day: 1 }, createSettlementEvents());
    expect(data.jzttInfo.qwTime).toBe(0);
  });

  it("totem levels up by incremental guard_exp thresholds (existing tutenGainExp reused)", () => {
    const data = totemData();
    const deps = stubDeps();
    // 找一件 guard_exp 足够跨过 lv1->lv2 门槛的奇物（门槛取 guard_lv 分组第 2 行，即 lv=2 的 guard_exp）
    const lv2Row = guardLvRows.filter((r) => num(r.guard_id) === 201).sort((a, b) => num(a.lv) - num(b.lv))[1] as Row;
    const needExp = num(lv2Row.guard_exp);
    const rich = [...propRows.filter((r) => num(r.type) === 1)].sort((a, b) => num(b.guard_exp) - num(a.guard_exp))[0] as Row;
    const richCopy = { ...rich };
    data.jzttInfo.exp = needExp - num(richCopy.guard_exp);
    addProp(data, num(richCopy.id), 1);
    const res = settleQiwuSacrifice(data, deps, [num(richCopy.id)]);
    expect(res.ok).toBe(true);
    expect((res.levelUps ?? 0) >= 1).toBe(true);
    expect(data.jzttInfo.lv).toBeGreaterThan(1);
  });
});

describe("prestige: impetus, promote & award", () => {
  it("addImpetus clamps at 0; promote pays next-rank award table and raises stars", () => {
    const data = newSave();
    const deps = stubDeps();
    expect(addImpetus(data, -999)).toBe(0);
    const next = clanRows.find((r) => r.id === 2) as Row;
    expect(nextTitleRow(data, deps)?.id).toBe(2);
    expect(canPromotePrestige(data, deps)).toBe(false);
    addImpetus(data, num(next.impetus));
    expect(canPromotePrestige(data, deps)).toBe(true);
    const award = pairs(next.award);
    const before = { diamond: data.base.diamond, tuiyan: data.base.tuiyan };
    const res = promotePrestige(data, deps);
    expect(res.upped).toBe(true);
    expect(data.shijiaInfo.titId).toBe(2);
    const pair2 = award.find(([t]) => t === 2) as [number, number];
    const pair3 = award.find(([t]) => t === 3) as [number, number];
    expect(data.base.diamond).toBe(before.diamond + pair2[1]);
    expect(data.base.tuiyan).toBe(before.tuiyan + pair3[1]);
    expect(res.gained).toEqual(expect.arrayContaining([[2, pair2[1]], [3, pair3[1]]]));
    expect(prestigeStars(data, deps)).toBe(num(clanRows.find((r) => r.id === 2)?.star));
    // impetus not deducted by promotion
    expect(data.shijiaInfo.impetus).toBe(num(next.impetus));
  });

  it("promote fails below threshold and at max rank without touching resources", () => {
    const data = newSave();
    const deps = stubDeps();
    const before = data.base.diamond;
    expect(promotePrestige(data, deps).upped).toBe(false);
    expect(data.base.diamond).toBe(before);
    data.shijiaInfo.titId = 30;
    data.shijiaInfo.impetus = 999999;
    expect(promotePrestige(data, deps).upped).toBe(false);
    expect(data.base.diamond).toBe(before);
  });
});

describe("windows: registry shape & renderToString smoke", () => {
  it("five window ids match contract; entry group 经营 with no unlock gate on the four entries", () => {
    expect(windows.map((w) => w.id).sort()).toEqual(
      ["economy.estate", "economy.kufang", "economy.prestige", "economy.resource", "economy.totem"].sort(),
    );
    const withEntry = windows.filter((w) => w.entry !== undefined);
    expect(withEntry.every((w) => w.entry?.group === "经营")).toBe(true);
    expect(withEntry.every((w) => w.entry?.openId === undefined)).toBe(true);
    expect(windows.find((w) => w.id === "economy.resource")?.entry).toBeUndefined();
  });

  it("all five windows renderToString without throwing on a populated save", () => {
    const data = newSave();
    const deps = stubDeps();
    data.jzttInfo.id = 201;
    const m = member(data, 1);
    void m;
    const r101 = ensureEstateRow(data, deps, 101);
    r101.count = 2;
    addProp(data, 4101, 3);
    addProp(data, 4201, 1);
    const ctx = {
      data,
      mutate: (fn: () => void) => fn(),
      close: () => undefined,
      open: () => undefined,
      payload: undefined,
      refresh: () => undefined,
    };
    for (const w of windows) {
      const html = renderToString(createElement(() => w.render(ctx as never)));
      expect(html.length).toBeGreaterThan(0);
      expect(html).toContain(w.title.split("（")[0] as string);
    }
    const totemHtml = renderToString(createElement(() => windows.find((w) => w.id === "economy.totem")!.render(ctx as never)));
    expect(totemHtml).toContain("奇物祭");
    expect(totemHtml).not.toContain("牲祭并");
    const resourceHtml = renderToString(createElement(() => windows.find((w) => w.id === "economy.resource")!.render(ctx as never)));
    expect(resourceHtml).toContain("灵石");
    expect(resourceHtml).toContain("推演点");
    expect(listEstates(data, deps).length).toBe(estateRows.length);
    expect(defaultGameConfig.tableNames()).toContain("lz_estate");
  });
});

describe("rework: totem pre-select & multi-settle; estate display == initGoldAdd", () => {
  it("pre-select count == min(expanded stock count, titId+3)", () => {
    const data = newSave();
    const deps = stubDeps();
    data.jzttInfo.id = 201;
    data.jzttInfo.lv = 1;
    data.jzttInfo.qwTime = 0;
    data.shijiaInfo.titId = 2; // cap 5
    const qiwu = [...propRows.filter((r) => num(r.type) === 1)].sort((a, b) => b.id - a.id);
    const top = qiwu[0] as Row;
    const second = qiwu[1] as Row;
    addProp(data, num(top.id), 2);
    addProp(data, num(second.id), 2); // expanded stock = 4 < cap 5
    expect(autoSelectQiwu(data, deps, true).length).toBe(Math.min(4, totemSelectLimit(data)));
    addProp(data, num(top.id), 10); // expanded stock = 14 > cap 5
    expect(autoSelectQiwu(data, deps, true).length).toBe(Math.min(14, totemSelectLimit(data)));
  });

  it("multi-item settle pays summed tuiyan & exp, deducts all stock, sets cooldown", () => {
    const data = newSave();
    const deps = stubDeps();
    data.jzttInfo.id = 201;
    data.jzttInfo.lv = 1;
    data.jzttInfo.exp = 0;
    data.jzttInfo.qwTime = 0;
    data.shijiaInfo.titId = 5; // cap 8
    const a = propRows.find((r) => r.id === 4101) as Row;
    const b = propRows.find((r) => r.id === 4104) as Row;
    const ua = pairs(a.use_award)[0] as [number, number];
    const ub = pairs(b.use_award)[0] as [number, number];
    addProp(data, 4101, 5);
    addProp(data, 4104, 5);
    const beforeTuiyan = data.base.tuiyan;
    const picked = [4101, 4104, 4101, 4104];
    const res = settleQiwuSacrifice(data, deps, picked);
    expect(res.ok).toBe(true);
    const expectTuiyan = ua[1] * 2 + ub[1] * 2;
    const expectExp = num(a.guard_exp) * 2 + num(b.guard_exp) * 2;
    expect(data.base.tuiyan).toBe(beforeTuiyan + expectTuiyan);
    expect(res.gained).toEqual([3, expectTuiyan]);
    expect(res.expGain).toBe(expectExp);
    expect(data.jzttInfo.exp).toBe(expectExp); // thresholds not crossed (lv stays 1 or 2 handled by exp)
    expect(propNum(data, 4101)).toBe(3);
    expect(propNum(data, 4104)).toBe(3);
    expect(data.jzttInfo.qwTime).toBe(30);
  });

  it("listEstates income equals initGoldAdd single-item term (settlement.ts:284)", () => {
    const data = newSave();
    const deps = stubDeps();
    const m = member(data, 1);
    void m;
    const views = () => listEstates(data, deps);
    const r101 = ensureEstateRow(data, deps, 101);
    const r102 = ensureEstateRow(data, deps, 102);
    r101.count = 2;
    r102.count = 3;
    const taken = newSave();
    void taken;
    assignEstateRoleSafe(data, deps);
    const before = initGoldAdd(data, deps as never);
    const sumShown = views().reduce((s, v) => s + v.income, 0);
    const expectAfter = before - num(data.base.duishouAdd);
    expect(sumShown).toBe(expectAfter);
    // single-item: listEstates.income == floor(output*count*(1+add/100)) with duishouAdd excluded
    for (const v of views()) {
      const est = estateRows.find((r) => r.id === v.id);
      const single = v.count > 0 ? Math.floor(num(est?.output) * v.count * (1 + v.add / 100)) : 0;
      expect(v.income).toBe(single);
    }
  });
});

function assignEstateRoleSafe(data: SaveData, deps: ReturnType<typeof stubDeps>): void {
  const row = ensureEstateRow(data, deps, 101);
  const cands = estateCandidates(data);
  const first = cands[0];
  if (first !== undefined) assignEstateRole(data, deps, 101, 0, first);
  void row;
}
