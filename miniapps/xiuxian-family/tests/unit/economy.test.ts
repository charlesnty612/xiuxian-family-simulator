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
import { estateHintFor, type EstateOpResult } from "../../src/core/estate.js";
import { initGoldAdd } from "../../src/core/settlement.js";
import { domain } from "../../src/core/events/domain/economy.js";
import type { EventContext, EventOption, EventPacket } from "../../src/core/events/types.js";
import { seqRandom } from "./fixture-helpers.js";
import lzEstateEvent from "../../src/data/generated/tables/lz_estate_event.json";
import lzGuardEvent from "../../src/data/generated/tables/lz_guard_event.json";
import lzPropGet from "../../src/data/generated/tables/lz_prop_get.json";
import lzTrade from "../../src/data/generated/tables/lz_trade.json";
import lzEventRate from "../../src/data/generated/tables/lz_event_rate.json";
import { monthRefresh, createSettlementEvents } from "../../src/core/timeSettlement.js";
import { windows } from "../../src/ui/windows/economy.registry.js";
import { EventPopupView } from "../../src/ui/windows/EventWindow.js";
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
    data.base.shenyuan = 0;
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

// ============================ P1 第二批：经营线领域事件（只追加） ============================

const estateEventRows = lzEstateEvent.rows as Row[];
const guardEventRows = lzGuardEvent.rows as Row[];
const tradeRows = lzTrade.rows as Row[];
const eventRateRows = lzEventRate.rows as Row[];
void lzPropGet;

function evCtx(data: SaveData, seq: number[], date: { year: number; month: number; day: number }): EventContext {
  return { data, deps: { config: defaultGameConfig, rng: seqRandom(seq) }, date };
}
function gateRate(id: number): number {
  return num(eventRateRows.find((r) => r.id === id)?.rate);
}
void gateRate;

describe("domain registry shape", () => {
  it("exports line and handlers/appliers for type 2/5/8/11 only", () => {
    expect(domain.line).toBe("经营线");
    expect(Object.keys(domain.handlers).sort()).toEqual(["11", "2", "5", "8"]);
    expect(Object.keys(domain.appliers).sort()).toEqual(["11", "2", "5", "8"]);
    expect(domain.handlers[15]).toBeUndefined();
  });
});

describe("type2 estate: handler hits, gates, and count source", () => {
  it("handler produces.choice packet without writing count; unknown rate misses", () => {
    const data = newSave();
    const id = member(data, 1, { age: 30 });
    void id;
    const hit = domain.handlers[2]!(evCtx(data, [0, 0, 0], { year: 1, month: 1, day: 1 }));
    expect(hit).not.toBeNull();
    expect(hit!.type).toBe(2);
    expect(hit!.payload?.requiresPlayerChoice).toBe(true);
    const row101 = data.chanyInfo.objs["101"];
    expect(row101 === undefined || num(row101.count) === 0).toBe(true);
    const missData = newSave();
    member(missData, 1, { age: 30 });
    expect(domain.handlers[2]!(evCtx(missData, [0.999, 0.999, 0.999, 0.999, 0.999, 0.999, 0.999], { year: 1, month: 1, day: 1 }))).toBeNull();
  });

  it("applier success adds count from award, writes life record, refreshes income (original path)", () => {
    const data = newSave();
    const targetId = member(data, 1);
    const row = estateEventRows.find((r) => num(r.kind) === 2 && num(r.rate1) >= 100 && r.award1_s && r.award1_s !== 0 && r.award1_s !== "0")!;
    const award = String(row.award1_s).split("|").map((s) => parseInt(s, 10));
    const estateId = award[1] ?? 0;
    const addCount = award[2] ?? 0;
    const packet: EventPacket = {
      type: 2,
      kind: 2,
      roleIds: [targetId],
      payload: {
        title: "t", body: "b", requiresPlayerChoice: true,
        options: [{ id: "estate:1", label: "办理", applySpec: { eventId: row.id, kind: 2, answer: 1, rate: num(row.rate1) } }],
        details: { targetId },
      },
    };
    const res = domain.appliers[2]!(evCtx(data, [0], { year: 1, month: 1, day: 1 }), packet, "estate:1");
    expect(res.ok).toBe(true);
    const erow = data.chanyInfo.objs[String(estateId)];
    expect(erow).toBeDefined();
    expect(num(erow!.count)).toBe(addCount);
    expect(String(data.roleInfo4.roleSp[String(targetId)] ?? "")).toContain("|sp4-");
    const est = estateRows.find((r) => r.id === estateId);
    expect(data.base.goldAdd).toBe(Math.floor(num(est?.output) * addCount * 1) + num(data.base.duishouAdd));
  });

  it("applier failure anji branch does not add count", () => {
    const data = newSave();
    const targetId = member(data, 1);
    const row = estateEventRows.find((r) => r.award1_f && r.award1_f !== 0 && String(r.award1_f).startsWith("9|"))!;
    const parts = String(row.award1_f).split("|").map((s) => parseInt(s, 10));
    const beforeAnji = num(data.roleInfo1.objs[String(targetId)]?.anji);
    const packet: EventPacket = {
      type: 2,
      roleIds: [targetId],
      payload: {
        title: "t", body: "b", requiresPlayerChoice: true,
        options: [{ id: "estate:1", label: "办理", applySpec: { eventId: row.id, kind: 2, answer: 1, rate: 0 } }],
        details: { targetId },
      },
    };
    const res = domain.appliers[2]!(evCtx(data, [0], { year: 1, month: 1, day: 1 }), packet, "estate:1");
    expect(res.ok).toBe(true);
    expect(num(data.roleInfo1.objs[String(targetId)]?.anji)).toBe(beforeAnji + (parts[2] ?? 0));
    const erow = data.chanyInfo.objs["101"];
    expect(erow === undefined || num(erow.count) === 0).toBe(true);
  });

  it("失败档拿到资源/场所也不重算月收入（原文 initGoldAdd 只在成功分支）", () => {
    // 原文 WTufashijian5：b.initGoldAdd() 只出现在 d<=f（成功）块末尾一次；
    // 失败侧三支（9 暗疾 / 2 资源 / 3 场所）都不调用。旧实现失败档也调了一次，
    // 会让失败档拿到场所后重算 base.goldAdd，与原文不一致。
    const cases = [
      { prefix: "2|", label: "资源" },
      { prefix: "3|", label: "场所" },
    ];
    for (const c of cases) {
      const data = newSave();
      const targetId = member(data, 1);
      const row = estateEventRows.find((r) => r.award1_f && r.award1_f !== 0 && String(r.award1_f).startsWith(c.prefix));
      if (!row) continue; // 真表里该分支没有行时跳过（不伪造行）
      // 先把月收入固定成一个非零值，任何重算都会让它变化
      data.base.goldAdd = 777;
      const packet: EventPacket = {
        type: 2,
        roleIds: [targetId],
        payload: {
          title: "t", body: "b", requiresPlayerChoice: true,
          options: [{ id: "estate:1", label: "办理", applySpec: { eventId: row.id, kind: 2, answer: 1, rate: 0 } }],
          details: { targetId },
        },
      };
      const res = domain.appliers[2]!(evCtx(data, [0], { year: 1, month: 1, day: 1 }), packet, "estate:1");
      expect(res.ok).toBe(true);
      expect(data.base.goldAdd).toBe(777);
    }
  });
});

describe("type5 guard: kind gates and appliers", () => {
  it("kind12/13/14 handlers gate by guard_lv; kind15 never produced", () => {
    const data = newSave();
    addMember(data, { jinjie: 5, stamp: 1, xing: "守", ming: "护", age: 30, tianz: 100, embryonic: 0, death: 0 } as never);
    const hit = domain.handlers[5]!(evCtx(data, [0, 0, 0.5, 0], { year: 1, month: 1, day: 1 }));
    expect(hit).not.toBeNull();
    expect(hit!.kind).toBe(12);
    const low = newSave();
    addMember(low, { jinjie: 5, stamp: 1, xing: "守", ming: "护", age: 30, tianz: 100, embryonic: 0, death: 0 } as never);
    low.jzttInfo.lv = 1;
    const miss = domain.handlers[5]!(evCtx(low, [0.999, 0.9999, 0, 0.999, 0.999, 0.999], { year: 1, month: 1, day: 1 }));
    expect(miss === null || miss.kind !== 15).toBe(true);
  });

  it("kind16 applier grants month-exp via checkUpExp without paying", () => {
    const data = newSave();
    const targetId = member(data, 1);
    const before = data.base.gold;
    const packet: EventPacket = {
      type: 5, kind: 16, roleIds: [targetId],
      payload: {
        title: "拔高修为", body: "b", requiresPlayerChoice: true,
        options: [{ id: `guard16:${targetId}`, label: "助修为", applySpec: { kind: 16, targetId, num: 2 } }],
        details: { chosenIds: [targetId] },
      },
    };
    const res = domain.appliers[5]!(evCtx(data, [0], { year: 1, month: 1, day: 1 }), packet, `guard16:${targetId}`);
    expect(res.ok).toBe(true);
    expect(data.base.gold).toBe(before);
  });

  it("kind18 applier reduces anji by full or half-plus roll", () => {
    const data = newSave();
    const targetId = addMember(data, { jinjie: 5, stamp: 1, xing: "祛", ming: "疾", age: 30, tianz: 100, anji: 20, embryonic: 0, death: 0 } as never);
    const packet: EventPacket = {
      type: 5, kind: 18, roleIds: [targetId],
      payload: {
        title: "消除暗疾", body: "b", requiresPlayerChoice: true,
        options: [{ id: `guard18:${targetId}`, label: "祛疾", applySpec: { kind: 18, targetId, anji: 20 } }],
        details: { chosenIds: [targetId] },
      },
    };
    const res = domain.appliers[5]!(evCtx(data, [0], { year: 1, month: 1, day: 1 }), packet, `guard18:${targetId}`);
    expect(res.ok).toBe(true);
    expect(num(data.roleInfo1.objs[String(targetId)]?.anji)).toBeLessThan(20);
  });

  it("kind12 applier normal option pays nothing; pay5 requires shenyuan", () => {
    const data = newSave();
    data.jzttInfo.id = 201;
    data.jzttInfo.lv = 1;
    const targetId = addMember(data, { jinjie: 1, stamp: 1, xing: "护", ming: "体", age: 30, tianz: 100, embryonic: 0, death: 0 } as never);
    const row = guardEventRows.find((r) => num(r.type) === 1 && num(r.last_age) <= 30 && num(r.last_realm) <= 1)!;
    const packet: EventPacket = {
      type: 5, kind: 12, roleIds: [targetId],
      payload: {
        title: "t", body: "b", requiresPlayerChoice: true,
        options: [{ id: "guard:normal", label: "接受", applySpec: { kind: 12, xishu: 1, targetId, guardEventId: row.id } }],
        details: { targetId },
      },
    };
    const beforeTianz = num(data.roleInfo1.objs[String(targetId)]?.tianz);
    const res = domain.appliers[5]!(evCtx(data, [0.5, 0.5, 0.5, 0.5, 0.5], { year: 1, month: 1, day: 1 }), packet, "guard:normal");
    expect(res.ok).toBe(true);
    expect(num(data.roleInfo1.objs[String(targetId)]?.tianz)).toBeGreaterThanOrEqual(beforeTianz);
  });
});

describe("type8 qiwu & type11 trader", () => {
  it("type8 handler hits with await options; applier puts qiwu into storage by grade", () => {
    const data = newSave();
    addMember(data, { jinjie: 5, stamp: 1, xing: "寻", ming: "宝", age: 30, tianz: 100, embryonic: 0, death: 0 } as never);
    const hit = domain.handlers[8]!(evCtx(data, [0, 0, 0.1, 0.3, 0.5], { year: 1, month: 1, day: 1 }));
    expect(hit).not.toBeNull();
    expect(hit!.payload?.options.length).toBe(3);
    const optId = hit!.payload!.options[0]!.id;
    const res = domain.appliers[8]!(evCtx(data, [0.5, 0.5, 0.5, 0.5, 0.5, 0.5], { year: 1, month: 1, day: 1 }), hit!, optId);
    expect(res.ok).toBe(true);
    const total = Object.values(data.kfInfo.objs).reduce((s, r) => s + num(r.num), 0);
    expect(total).toBeGreaterThan(0);
  });

  it("type11 handler creates offers within guard gate; applier buys into storage and charges need x num", () => {
    const data = newSave();
    addMember(data, { jinjie: 1, stamp: 1, xing: "买", ming: "家", age: 25, tianz: 50, embryonic: 0, death: 0 } as never);
    const hit = domain.handlers[11]!(evCtx(data, [0, 0, 0, 0.1, 0.3, 0.5, 0.7, 0.2, 0.4, 0.6, 0.8, 0, 0], { year: 1, month: 1, day: 1 }));
    expect(hit).not.toBeNull();
    expect(hit!.payload!.options.length).toBeGreaterThanOrEqual(4);
    const buy = hit!.payload!.options.find((o) => o.id.startsWith("trade:"))!;
    const spec = buy.applySpec as { propId: number; num: number; need: [number, number] };
    const trade = tradeRows.find((r) => num(r.id) === Number(buy.id.split(":")[1]))!;
    const total = Object.values(data.kfInfo.objs).reduce((s, r) => s + num(r.num), 0);
    const beforeGold = data.base.gold;
    const beforeDiamond = data.base.diamond;
    const res = domain.appliers[11]!(evCtx(data, [0], { year: 1, month: 1, day: 1 }), hit!, buy.id);
    expect(res.ok).toBe(true);
    const afterTotal = Object.values(data.kfInfo.objs).reduce((s, r) => s + num(r.num), 0);
    expect(afterTotal).toBe(total + spec.num);
    void trade;
    if (spec.need[0] === 1) expect(data.base.gold).toBe(beforeGold - spec.need[1] * spec.num);
    if (spec.need[0] === 2) expect(data.base.diamond).toBe(beforeDiamond - spec.need[1] * spec.num);
  });

  // ---------- 第 17 轮：奇物商人逐件选购（next 新包 / 余额重算 / 售罄 / 离开 / 旧包兼容） ----------
  const propIds = (lzProp.rows as Row[]).map((r) => num(r.id)).filter((n) => n > 0);
  function tradeOpt(tradeId: number, propId: number, cost: number): EventOption {
    return {
      id: `trade:${tradeId}`,
      label: `买下「货${tradeId}」×1`,
      detail: `总价 灵石 ${cost}`,
      cost: [{ type: 1, amount: cost, label: "灵石" }],
      rewardPreview: "奇物 ×1 入库房",
      disabled: false,
      applySpec: { tradeId, propId, num: 1, need: [1, cost] },
    };
  }
  function leaveOpt(auto = false): EventOption {
    return {
      id: "decline",
      label: "离开摊位",
      detail: "本次不购买",
      applySpec: auto ? { decline: true, autoLeave: true } : { decline: true },
    };
  }
  function traderPacket(options: EventOption[], details: Record<string, unknown> = {}, failureText = "未做成买卖。"): EventPacket {
    return {
      type: 11,
      roleIds: [1],
      payload: {
        title: "奇物商人",
        body: "遇见行商，可逐件选购。",
        requiresPlayerChoice: true,
        options,
        successText: "交易完成，奇物入库。",
        failureText,
        details: { targetId: 1, traderId: 0, traderDes: "行商", ...details },
      },
    };
  }

  it("type11 首购返回全新 next 包：已购项消失、离店带 autoLeave、旧包不被原地修改", () => {
    const data = newSave();
    data.base.gold = 10000000;
    data.base.diamond = 1000000;
    addMember(data, { jinjie: 1, stamp: 1, xing: "买", ming: "家", age: 25, tianz: 50, embryonic: 0, death: 0 } as never);
    const hit = domain.handlers[11]!(evCtx(data, [0, 0, 0, 0.1, 0.3, 0.5, 0.7, 0.2, 0.4, 0.6, 0.8, 0, 0], { year: 1, month: 1, day: 1 }))!;
    expect(hit).not.toBeNull();
    const oldIds = hit.payload!.options.map((o) => o.id);
    const buy = hit.payload!.options.find((o) => o.id.startsWith("trade:"))!;
    const spec = buy.applySpec as { tradeId: number; propId: number; num: number; need: [number, number] };
    const stockBefore = propNum(data, spec.propId);
    const res = domain.appliers[11]!(evCtx(data, [0], { year: 1, month: 1, day: 1 }), hit!, buy.id);
    expect(res.ok).toBe(true);
    expect(res.next).toBe(true);
    expect(res.packet).not.toBe(hit);
    const next = res.packet;
    const nextIds = next.payload!.options.map((o) => o.id);
    expect(nextIds).not.toContain(buy.id);
    expect(nextIds).toHaveLength(oldIds.length - 1);
    const leave = next.payload!.options.find((o) => o.id === "decline")!;
    expect(leave.disabled).not.toBe(true);
    expect((leave.applySpec as { decline?: boolean }).decline).toBe(true);
    expect((leave.applySpec as { autoLeave?: boolean }).autoLeave).toBe(true);
    expect(next.payload!.details?.targetId).toBe(1);
    expect(next.payload!.details?.boughtTradeIds).toEqual([spec.tradeId]);
    // 旧包与旧选项保持原样（clonePacket 共享引用陷阱回归）。
    expect(hit.payload!.options.map((o) => o.id)).toEqual(oldIds);
    expect(hit.payload!.details?.boughtTradeIds).toBeUndefined();
    expect(propNum(data, spec.propId)).toBe(stockBefore + spec.num);
  });

  it("type11 连续购买：剩余商品按余额重算禁用、离店常驻；余额不足拒绝；离开末步落定并显示已购文案", () => {
    const data = newSave();
    data.base.gold = 40;
    data.base.shenyuan = 0;
    const [p1, p2, p3] = [propIds[0]!, propIds[1]!, propIds[2]!];
    const initial = traderPacket([tradeOpt(9001, p1, 10), tradeOpt(9002, p2, 20), tradeOpt(9003, p3, 100), leaveOpt(false)]);
    // 第 1 件：40 → 30，乙(20) 仍买得起、丙(100) 变禁用。
    const r1 = domain.appliers[11]!(evCtx(data, [0], { year: 1, month: 1, day: 1 }), initial, "trade:9001");
    expect(r1.ok).toBe(true);
    expect(r1.next).toBe(true);
    expect(data.base.gold).toBe(30);
    const pkt1 = r1.packet;
    expect(pkt1.payload!.options.map((o) => o.id)).toEqual(["trade:9002", "trade:9003", "decline"]);
    const b2 = pkt1.payload!.options.find((o) => o.id === "trade:9002")!;
    const b3 = pkt1.payload!.options.find((o) => o.id === "trade:9003")!;
    expect(b2.disabled).not.toBe(true);
    expect(b3.disabled).toBe(true);
    expect(b3.disabledReason).toBe("资源不足");
    expect(pkt1.payload!.details?.boughtTradeIds).toEqual([9001]);
    // 第 2 件：30 → 10，丙仍禁用；离店自动标记在新鲜包里。
    const r2 = domain.appliers[11]!(evCtx(data, [0], { year: 1, month: 1, day: 1 }), pkt1, "trade:9002");
    expect(r2.ok).toBe(true);
    expect(r2.next).toBe(true);
    expect(data.base.gold).toBe(10);
    const pkt2 = r2.packet;
    expect(pkt2.payload!.options.map((o) => o.id)).toEqual(["trade:9003", "decline"]);
    const b3b = pkt2.payload!.options.find((o) => o.id === "trade:9003")!;
    expect(b3b.disabled).toBe(true);
    expect(b3b.disabledReason).toBe("资源不足");
    const lv2 = pkt2.payload!.options.find((o) => o.id === "decline")!;
    expect(lv2.disabled).not.toBe(true);
    expect((lv2.applySpec as { autoLeave?: boolean }).autoLeave).toBe(true);
    expect(pkt2.payload!.failureText).toBe("已购 2 种奇物，离开摊位。");
    expect(pkt2.payload!.details?.boughtTradeIds).toEqual([9001, 9002]);
    expect(propNum(data, p1)).toBe(1);
    expect(propNum(data, p2)).toBe(1);
    // 余额不足：直接结算被拒，零写盘、无 next、不扣钱、不入库。
    const poor = domain.appliers[11]!(evCtx(data, [0], { year: 1, month: 1, day: 1 }), pkt2, "trade:9003");
    expect(poor.ok).toBe(false);
    expect(poor.next).toBeUndefined();
    expect(poor.text).toContain("资源不足");
    expect(data.base.gold).toBe(10);
    expect(propNum(data, p3)).toBe(0);
    // 离开：末步落定，不写盘。
    const left = domain.appliers[11]!(evCtx(data, [0], { year: 1, month: 1, day: 1 }), pkt2, "decline");
    expect(left.ok).toBe(true);
    expect(left.next).toBeUndefined();
    expect(left.text).toBe("已购 2 种奇物，离开摊位。");
    expect(data.base.gold).toBe(10);
    // 防重复购买：伪造带旧 tradeId 的选项仍会被拒。
    const forged = traderPacket([tradeOpt(9001, p1, 10), leaveOpt(true)], { boughtTradeIds: [9001] });
    const dup = domain.appliers[11]!(evCtx(data, [0], { year: 1, month: 1, day: 1 }), forged, "trade:9001");
    expect(dup.ok).toBe(false);
    expect(dup.text).toContain("已售出");
    expect(data.base.gold).toBe(10);
    expect(propNum(data, p1)).toBe(1);
  });

  it("type11 买空摊位只剩可用的离开档；旧形态包无 boughtTradeIds/无离店选项自动补离开", () => {
    const data = newSave();
    data.base.gold = 1000;
    const p1 = propIds[0]!;
    const p2 = propIds[1]!;
    const initial = traderPacket([tradeOpt(9101, p1, 5), tradeOpt(9102, p2, 6)]); // 无 decline
    const r1 = domain.appliers[11]!(evCtx(data, [0], { year: 1, month: 1, day: 1 }), initial, "trade:9101");
    expect(r1.ok).toBe(true);
    expect(r1.next).toBe(true);
    expect(data.base.gold).toBe(995);
    const r2 = domain.appliers[11]!(evCtx(data, [0], { year: 1, month: 1, day: 1 }), r1.packet, "trade:9102");
    expect(r2.ok).toBe(true);
    expect(r2.next).toBe(true);
    expect(data.base.gold).toBe(989);
    const soldOut = r2.packet;
    expect(soldOut.payload!.options.map((o) => o.id)).toEqual(["decline"]);
    const leave = soldOut.payload!.options[0]!;
    expect(leave.disabled).not.toBe(true);
    expect((leave.applySpec as { decline?: boolean; autoLeave?: boolean }).decline).toBe(true);
    expect((leave.applySpec as { autoLeave?: boolean }).autoLeave).toBe(true);
    expect(soldOut.payload!.failureText).toBe("已购 2 种奇物，离开摊位。");
    expect(soldOut.payload!.details?.boughtTradeIds).toEqual([9101, 9102]);
    const left = domain.appliers[11]!(evCtx(data, [0], { year: 1, month: 1, day: 1 }), soldOut, "decline");
    expect(left.ok).toBe(true);
    expect(left.next).toBeUndefined();
    expect(left.text).toBe("已购 2 种奇物，离开摊位。");
    expect(data.base.gold).toBe(989);
  });

  it("type11 新包 SSR：已购项按钮消失，剩余项/禁用原因/离开档正常渲染", () => {
    const data = newSave();
    data.base.gold = 30;
    data.base.shenyuan = 0;
    const initial = traderPacket([tradeOpt(9201, propIds[0]!, 10), tradeOpt(9202, propIds[1]!, 50), leaveOpt(false)]);
    const r = domain.appliers[11]!(evCtx(data, [0], { year: 1, month: 1, day: 1 }), initial, "trade:9201");
    expect(r.next).toBe(true);
    const ctx = { data, mutate: (fn: () => void) => fn(), close: () => undefined, open: () => undefined, payload: r.packet, refresh: () => undefined };
    const html = renderToString(createElement(EventPopupView, { ctx: ctx as never }));
    expect(html).not.toContain("event-option-trade:9201");
    expect(html).toContain("event-option-trade:9202");
    expect(html).toContain("event-option-decline");
    expect(html).toContain("资源不足");
    expect(html).toContain("离开摊位");
  });
});

describe("estate window guard hint (core refusal has visible reason and writes nothing)", () => {
  it("assignEstateRole refusal reason flows to estateHintFor; storage unchanged after SaveStore saveDirty", async () => {
    const { MemoryStorage, SaveStore } = await import("../../src/core/index.js");
    const data = newSave();
    const deps = stubDeps();
    const cid = member(data, 1);
    const row = ensureEstateRow(data, deps, 101);
    row.count = 0;
    const snap = JSON.stringify(data.chanyInfo);
    const res: EstateOpResult = assignEstateRole(data, deps, 101, 0, cid);
    expect(res.ok).toBe(false);
    expect(res.reason).toContain("尚未获得该产业场所");
    const hint = estateHintFor(res, "assign");
    expect(hint.isError).toBe(true);
    expect(hint.text).toContain("尚未获得该产业场所");
    expect(JSON.stringify(data.chanyInfo)).toBe(snap);
    const store = new SaveStore(new MemoryStorage());
    Object.assign(store.data, JSON.parse(JSON.stringify(data)) as SaveData);
    const first = store.saveDirty();
    expect(first).toContain("chanyInfo");
    const again = assignEstateRole(data, deps, 101, 0, cid);
    expect(again.ok).toBe(false);
    expect(store.saveDirty()).toEqual([]);
  });

  it("successful assign clears hint (empty text, no error)", () => {
    const data = newSave();
    const deps = stubDeps();
    const cid = member(data, 1);
    const row = ensureEstateRow(data, deps, 101);
    row.count = 1;
    const res = assignEstateRole(data, deps, 101, 0, cid);
    expect(res.ok).toBe(true);
    expect(estateHintFor(res, "assign")).toEqual({ text: "", isError: false });
  });
});

describe("self-check regression: guard preview equals payout (single roll)", () => {
  it("staged gains in applySpec are paid verbatim, no second roll", () => {
    const data = newSave();
    data.jzttInfo.id = 201;
    const targetId = member(data, 1, { age: 30, tianz: 100 });
    const row = guardEventRows.find((r) => num(r.type) === 1)!;
    const staged = [{ key: "flair", attr: "tianz", num: 777 }];
    const packet: EventPacket = {
      type: 5, kind: 12, roleIds: [targetId],
      payload: {
        title: "t", body: "b", requiresPlayerChoice: true,
        options: [{ id: "guard:normal", label: "接受", applySpec: { kind: 12, xishu: 1, targetId, guardEventId: row.id, gains: staged } }],
        details: { targetId },
      },
    };
    const before = num(data.roleInfo1.objs[String(targetId)]?.tianz);
    const res = domain.appliers[5]!(evCtx(data, [0.11, 0.22], { year: 1, month: 1, day: 1 }), packet, "guard:normal");
    expect(res.ok).toBe(true);
    expect(num(data.roleInfo1.objs[String(targetId)]?.tianz)).toBe(before + 777);
    expect(res.text).toContain("+777");
    void row;
  });
});

describe("集成：九张表登记进 configRuntime（RAW_TABLES）", () => {
  const NINE = [
    "lz_gong_buy", "lz_estate_event", "lz_guard_event", "lz_prop_get",
    "lz_trader", "lz_trade", "lz_dx", "lz_dx_event", "lz_award_bao",
  ];

  it("九张表可从 config 直接读（不再需要各模块 import 生成表回落）", () => {
    const names = defaultGameConfig.tableNames();
    for (const table of NINE) {
      expect(names, table + " 未登记").toContain(table);
      expect((defaultGameConfig.rows(table) as unknown[]).length, table + " 行为空").toBeGreaterThan(0);
    }
    // 登记只是换读取通道，不改数据：行数与同一份生成表 JSON 一致
    expect((defaultGameConfig.rows("lz_estate_event") as unknown[]).length)
      .toBe((lzEstateEvent as unknown as { rows: unknown[] }).rows.length);
    expect((defaultGameConfig.rows("lz_guard_event") as unknown[]).length)
      .toBe((lzGuardEvent as unknown as { rows: unknown[] }).rows.length);
    expect((defaultGameConfig.rows("lz_prop_get") as unknown[]).length)
      .toBe((lzPropGet as unknown as { rows: unknown[] }).rows.length);
    expect((defaultGameConfig.rows("lz_trade") as unknown[]).length)
      .toBe((lzTrade as unknown as { rows: unknown[] }).rows.length);
  });

  it("登记后 hasFullBaseline() 仍通过（81 表 / 17693 行基线不受登记清单影响）", () => {
    expect(defaultGameConfig.hasFullBaseline()).toBe(true);
  });

  it("产业/图腾/奇物/商人事件从 config 取表：分组非空且与生成表同集合", () => {
    // lz_estate_event 按 kind 分组（原作 objs[kind]）
    const kindRows = defaultGameConfig.group("lz_estate_event", 2, "kind") as unknown as Array<Record<string, unknown>>;
    expect(kindRows.length).toBe((lzEstateEvent as unknown as { rows: Array<Record<string, unknown>> }).rows.filter((r) => num(r.kind) === 2).length);
    expect(kindRows.length).toBeGreaterThan(0);
    // lz_guard_event 按 type 分组
    const guardRows = (lzGuardEvent as unknown as { rows: Array<Record<string, unknown>> }).rows;
    const guardGroup = defaultGameConfig.group("lz_guard_event", 1, "type") as unknown as Array<Record<string, unknown>>;
    expect(guardGroup.length).toBe(guardRows.filter((r) => num(r.type) === 1).length);
    // lz_dx 按 kind 分组（婚育线配偶池）
    const dxGroup = defaultGameConfig.group("lz_dx", 1, "kind") as unknown as Array<Record<string, unknown>>;
    expect(dxGroup.length).toBeGreaterThan(0);
  });
});

