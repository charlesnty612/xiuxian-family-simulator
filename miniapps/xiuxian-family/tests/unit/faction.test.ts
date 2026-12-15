// @vitest-environment jsdom
/**
 * 第 4 批 R20：家族志向（M4-3 流派分化）回归。
 *
 * - 规则与倍率（纯读）：两条互斥路线、未定志 / 脏值一律 null（原值直通）、定志后精确整数比。
 * - 结算乘子落点：未定志时三出口与原表达式逐位一致；「问道长生」乘全族月修（floor ×1.3）与四维
 *   （floor ×1.2，含大阵加成后同乘）、不动月收；「聚财兴家」乘月收（floor ×1.3）与全族月修
 *   （floor ×1.1）、不动四维。
 * - 定志入口：未到 30 年 / 已定志 / 族中无人 / 未知 id 一律拒绝且不写盘；成功写 base 可选字段、
 *   立即重算在世有印记成员的 expDay 与月收，不新增顶层键（仍 43 个）。
 * - 视图预览（逐人 floor、月收 / 月耗 / 百年落款年份）、结局落款（传承永远一行；灭族定志才写；
 *   百年落款定卷后才补选的不改写落款；旧档未立志落款「未立志」）。
 * - 入口 / 红点 / 待办 / 帮助：第 30 年 1 月（349 月）前隐藏；红点只在第 30–34 年未定志时亮。
 * - jsdom 真挂载：锁定态、路线卡与预览（含大劫账单与要留意）、家底一行、确认框（danger、正文写明
 *   加成与不可更改、补立不追溯）、取消不写盘、确认后落盘 + toast + 已定志态（金印 / 年份 / 已定志
 *   与未选 Tag / 按钮消失 / 当前月收月修）、百年落款定卷后的补选提示。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import {
  FACTION_ATTENTION_YEARS, FACTION_ID_FIELD, FACTION_OPEN_YEAR, FACTION_ROUTES, FACTION_YEAR_FIELD,
  factionAttention, factionBonuses, factionChoose, factionEndingLine, factionEndingNote, factionExpScale,
  factionIdOf, factionIncomeScale, factionRouteOf, factionStatsScale, factionView, factionYearOf,
  type FactionId, type FactionRouteDef,
} from "../../src/core/faction.js";
import { endingInfoOf, settleEnding } from "../../src/core/endings.js";
import {
  changeRoleExpGet, getRole3, getShowRoleAttInfo, initGoldAdd,
} from "../../src/core/settlement.js";
import type { SaveData } from "../../src/core/types.js";
import { formatNumber } from "../../src/ui/components/index.js";
import { answerConfirm, getPendingConfirm, getToasts, resetFeedback } from "../../src/ui/feedback/index.js";
import { playSfx } from "../../src/ui/audio/index.js";
import { badgeForDomain, badgeForWindow, computeBadges, todoItems } from "../../src/ui/shell/badges.js";
import { DOMAINS, resolveDomainEntries } from "../../src/ui/shell/domains.js";
import type { WindowContext, WindowDescriptor } from "../../src/ui/shell/types.js";
import { entryAvailability, totalMonths } from "../../src/ui/shell/unlock.js";
import { windowHelpFor } from "../../src/ui/shell/windowHelp.js";
import { FactionWindow } from "../../src/ui/windows/FactionWindow.js";
import { FACTION_MIN_MONTHS, FACTION_WINDOW_ID, windows } from "../../src/ui/windows/faction.registry.js";
import { addMember, depsWith, newSave } from "./fixture-helpers.js";

vi.mock("../../src/ui/audio/index.js", () => ({ playSfx: vi.fn() }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const cfg = defaultGameConfig;
const BODY_ID = cfg.rows("lz_body")[0]!.id;
const WEALTH_NAME = "聚财兴家";
const DAO_NAME = "问道长生";
const WEALTH_NOTE = "家族以财立身，产业兴旺、子弟从容。";
const DAO_NOTE = "家族以道传家，族人潜心修行、向道而行。";

function realmRow(id: number): Record<string, number> {
  return cfg.row("lz_realm", id) as Record<string, number>;
}

function at(data: SaveData, year: number, month = 1, day = 1): SaveData {
  data.base.year = year;
  data.base.month = month;
  data.base.day = day;
  return data;
}

/** 加一名在世族人；四维按当前境界行给底数（可被 over2 覆盖）。 */
function member(
  data: SaveData,
  over: Record<string, unknown> = {},
  over2: Record<string, unknown> = {},
  over3: Record<string, unknown> = {},
): number {
  const jinjie = Number(over.jinjie ?? 10);
  const row = realmRow(jinjie);
  return addMember(
    data,
    { xing: "王", ming: "甲", stamp: 1, embryonic: 0, death: 0, age: 30, jinjie, exp: 0, tianz: 100, body: BODY_ID, ...over } as never,
    { isXl: 1, expDay: 100, ...over3 } as never,
    { att: row.att, hp: row.hp, def: row.def, speed: row.speed, ...over2 } as never,
  );
}

/** 有月修基数的成员：天资印记 lz_flair[1]（exp=1）+ 功法修为 exp，并先按未定志口径算一次 expDay。 */
function earnMember(
  data: SaveData,
  deps: ReturnType<typeof depsWith>,
  exp: number,
  over: Record<string, unknown> = {},
): { id: number; expDay: number } {
  const id = member(data, { jinjie: 1, flairId: 1, stamp: 1, ...over }, {}, { gongfaAdd: { exp }, expDay: 0 });
  const expDay = changeRoleExpGet(data, deps, id);
  return { id, expDay };
}

/** 产业月收原始合计 28（101：output×2×1.1 + 102：output×1）＋对手上缴 7 —— 与 fixtures-settlement RES-006 同夹具。 */
function withEstates(data: SaveData): SaveData {
  data.chanyInfo.objs["101"] = { id: 101, count: 2, lock: [], add: 10 };
  data.chanyInfo.objs["102"] = { id: 102, count: 1, lock: [], add: 0 };
  data.base.duishouAdd = 7;
  return data;
}

function uiCtx(data: SaveData, refresh: () => void = () => {}): WindowContext {
  return { data, mutate: (fn) => fn(), close: () => {}, open: () => {}, payload: undefined, refresh };
}

function render(element: ReactElement): { host: HTMLElement; root: ReturnType<typeof createRoot> } {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => {
    root.render(element);
  });
  return { host, root };
}

async function clickAsync(host: HTMLElement, testId: string): Promise<void> {
  const btn = host.querySelector('[data-testid="' + testId + '"]') as HTMLButtonElement | null;
  expect(btn, testId).not.toBeNull();
  await act(async () => {
    btn!.click();
  });
}

async function answer(yes: boolean): Promise<void> {
  await act(async () => {
    answerConfirm(yes);
  });
}

const textOf = (host: HTMLElement, testId: string): string =>
  host.querySelector('[data-testid="' + testId + '"]')?.textContent ?? "";

const realmUse = (j: number): number => Number((cfg.row("lz_realm", j) as Record<string, unknown>).use ?? 0);

beforeEach(() => {
  resetFeedback();
  vi.clearAllMocks();
});

afterEach(() => {
  resetFeedback();
  document.body.innerHTML = "";
});

describe("家族志向 · 规则表与倍率（纯读）", () => {
  it("两条互斥路线：聚财兴家（月收 +30%、修为 +10%）/ 问道长生（修为 +30%、四维 +20%）", () => {
    expect(FACTION_ROUTES).toHaveLength(2);
    expect(FACTION_ROUTES.map((r) => r.id)).toEqual(["wealth", "dao"]);
    const ids: FactionId[] = FACTION_ROUTES.map((r) => r.id);
    expect(ids).toEqual(["wealth", "dao"]);
    expect(FACTION_ROUTES.map((r) => r.name)).toEqual([WEALTH_NAME, DAO_NAME]);
    expect(factionRouteOf("wealth")).toBe(FACTION_ROUTES[0]);
    expect(factionRouteOf("dao")).toBe(FACTION_ROUTES[1]);
    expect(factionRouteOf("nope")).toBeUndefined();
    expect(factionRouteOf("")).toBeUndefined();
    expect(factionRouteOf(null)).toBeUndefined();
    expect(factionRouteOf(1)).toBeUndefined();

    const wealth = factionRouteOf("wealth")!;
    const dao = factionRouteOf("dao")!;
    expect([wealth.expPct, wealth.incomePct, wealth.statsPct]).toEqual([10, 30, 0]);
    expect([dao.expPct, dao.incomePct, dao.statsPct]).toEqual([30, 0, 20]);
    // 两条路线都必须有实打实的加成；互斥点在「月收 vs 四维」，且两条都带一点修为。
    expect(wealth.expPct).toBeGreaterThan(0);
    expect(dao.expPct).toBeGreaterThan(0);
    expect(dao.expPct).toBeGreaterThan(wealth.expPct);
    expect(wealth.incomePct).toBeGreaterThan(0);
    expect(dao.incomePct).toBe(0);
    expect(wealth.statsPct).toBe(0);
    expect(dao.statsPct).toBeGreaterThan(0);
    expect(wealth.tagline).toBe("广置产业，厚禄养族");
    expect(dao.tagline).toBe("潜心修行，以道传家");
    expect(wealth.desc).not.toBe(dao.desc);
    expect(wealth.endingNote).toBe(WEALTH_NOTE);
    expect(dao.endingNote).toBe(DAO_NOTE);
    // 「要留意」如实披露两条路线的联动与代价。
    expect(wealth.caveat).toContain("护山大阵与散财避劫按 40 / 60 个月月收计价");
    expect(dao.caveat).toContain("月耗");
    expect(dao.caveat).toContain("断供停修");
  });

  it("factionBonuses 由 pct 生成：文案与数值一处出（正负号均可）", () => {
    expect(factionBonuses(factionRouteOf("wealth")!)).toEqual(["全族修为获取 +10%", "产业月收 +30%"]);
    expect(factionBonuses(factionRouteOf("dao")!)).toEqual(["全族修为获取 +30%", "全族四维 +20%"]);
    const fake = { ...factionRouteOf("wealth")!, expPct: 5, incomePct: 0, statsPct: 7 } as FactionRouteDef;
    expect(factionBonuses(fake)).toEqual(["全族修为获取 +5%", "全族四维 +7%"]);
    const neg = { ...factionRouteOf("wealth")!, expPct: -15, incomePct: 0, statsPct: 0 } as FactionRouteDef;
    expect(factionBonuses(neg)).toEqual(["全族修为获取 −15%"]);
  });

  it("未定志 / 脏值：三个倍率一律 null（原值直通），年份归零", () => {
    const d = at(newSave(), 30);
    expect(factionIdOf(d)).toBeNull();
    expect(factionYearOf(d)).toBe(0);
    expect(factionExpScale(d)).toBeNull();
    expect(factionIncomeScale(d)).toBeNull();
    expect(factionStatsScale(d)).toBeNull();

    for (const dirty of ["nope", "", 123, null, { id: "wealth" }] as unknown[]) {
      d.base[FACTION_ID_FIELD] = dirty;
      expect(factionIdOf(d), String(dirty)).toBeNull();
      expect(factionExpScale(d), String(dirty)).toBeNull();
      expect(factionIncomeScale(d), String(dirty)).toBeNull();
      expect(factionStatsScale(d), String(dirty)).toBeNull();
      expect(factionYearOf(d), String(dirty)).toBe(0);
    }
  });

  it("定志后倍率：wealth → 修为 110/100、月收 130/100、四维 null；dao → 修为 130/100、四维 120/100、月收 null", () => {
    const w = at(newSave(), 30);
    w.base[FACTION_ID_FIELD] = "wealth";
    w.base[FACTION_YEAR_FIELD] = 30;
    expect(factionIdOf(w)).toBe("wealth");
    expect(factionYearOf(w)).toBe(30);
    expect(factionExpScale(w)).toEqual({ num: 110, den: 100 });
    expect(factionIncomeScale(w)).toEqual({ num: 130, den: 100 });
    expect(factionStatsScale(w)).toBeNull();

    const d = at(newSave(), 30);
    d.base[FACTION_ID_FIELD] = "dao";
    d.base[FACTION_YEAR_FIELD] = 31;
    expect(factionExpScale(d)).toEqual({ num: 130, den: 100 });
    expect(factionIncomeScale(d)).toBeNull();
    expect(factionStatsScale(d)).toEqual({ num: 120, den: 100 });

    // 年份脏值按 0 处理。
    d.base[FACTION_YEAR_FIELD] = -5;
    expect(factionYearOf(d)).toBe(0);
    d.base[FACTION_YEAR_FIELD] = "31";
    expect(factionYearOf(d)).toBe(0);
  });

  it("红点提醒窗口：第 30–34 年未定志提醒，第 35 年起不再催；定志即灭", () => {
    expect(FACTION_ATTENTION_YEARS).toBe(5);
    const d = newSave();
    const seen: Record<number, boolean> = {};
    for (const y of [28, 29, 30, 31, 34, 35, 36, 70]) {
      at(d, y);
      seen[y] = factionAttention(d);
    }
    expect(seen).toEqual({ 28: false, 29: false, 30: true, 31: true, 34: true, 35: false, 36: false, 70: false });

    at(d, 30);
    d.base[FACTION_ID_FIELD] = "dao";
    expect(factionAttention(d)).toBe(false);
  });
});

describe("家族志向 · 结算乘子落点（精确 floor）", () => {
  it("未定志：三个出口与原表达式逐位一致（倍率 null 直通）", () => {
    const d = withEstates(at(newSave(), 30));
    const deps = depsWith(1);
    const a = earnMember(d, deps, 101);
    const b = earnMember(d, deps, 37);
    const dims0 = getShowRoleAttInfo(d, deps, a.id);
    const gold0 = initGoldAdd(d, deps);
    expect(gold0).toBe(28);
    expect(factionExpScale(d)).toBeNull();
    // 重算一遍：同值（没有倍率参与）。
    expect(changeRoleExpGet(d, deps, a.id)).toBe(a.expDay);
    expect(changeRoleExpGet(d, deps, b.id)).toBe(b.expDay);
    expect(getShowRoleAttInfo(d, deps, a.id)).toEqual(dims0);
    expect(initGoldAdd(d, deps)).toBe(gold0);
    expect(Object.keys(d).length).toBe(43);
  });

  it("问道长生：全族月修精确 ×1.3、四维精确 ×1.2 向下取整；月收不变", () => {
    const d = withEstates(at(newSave(), 30));
    const deps = depsWith(1);
    const a = earnMember(d, deps, 101);
    const b = earnMember(d, deps, 37);
    expect(a.expDay).toBeGreaterThan(0);
    expect(b.expDay).toBeGreaterThan(0);
    // 四维取带零头的数：101 / 205 / 33 / 17；大阵生命 +10% 与志向倍率复合。
    const s = member(d, { jinjie: 1, flairId: 1, stamp: 1 }, { att: 101, hp: 205, def: 33, speed: 17 }, { gongfaAdd: { exp: 0 } });
    d.dazhenInfo.addArr = [10, 0, 0, 0]; // addArr[0] 加生命：与志向倍率复合
    const dims0 = getShowRoleAttInfo(d, deps, s);
    expect([dims0.att, dims0.hp, dims0.def, dims0.speed]).toEqual([101, 225, 33, 17]);
    const goldAdd0 = initGoldAdd(d, deps);
    expect(goldAdd0).toBe(28);
    d.base.goldAdd = 1; // 故意写成脏值：定志会重算月收（dao 不乘月收 → 回到 28）。

    const res = factionChoose(d, "dao", cfg);
    expect(res.ok).toBe(true);
    expect(getRole3(d, a.id)!.expDay).toBe(Math.floor((a.expDay * 130) / 100));
    expect(getRole3(d, b.id)!.expDay).toBe(Math.floor((b.expDay * 130) / 100));
    // 月收：dao 的 incomePct=0 → 原值重算，不是 1。
    expect(d.base.goldAdd).toBe(goldAdd0);
    // 四维：raw × (1 + 大阵%) 之后再 ×1.2 再 floor。
    const dims1 = getShowRoleAttInfo(d, deps, s);
    expect([dims1.att, dims1.hp, dims1.def, dims1.speed]).toEqual([121, 270, 39, 20]);
    expect(dims1.att).toBe(Math.floor((101 * 120) / 100));
    expect(dims1.hp).toBe(Math.floor(((205 * 1.1) * 120) / 100));
    expect(dims1.def).toBe(Math.floor((33 * 120) / 100));
    expect(dims1.speed).toBe(Math.floor((17 * 120) / 100));
    // 率值（会心 / 闪避等）不乘四维倍率。
    expect(dims1.bj_rate).toBe(dims0.bj_rate);
    expect(dims1.pf_rate).toBe(dims0.pf_rate);
  });

  it("聚财兴家：月收精确 ×1.3、全族月修精确 ×1.1 向下取整；四维不变", () => {
    const d = withEstates(at(newSave(), 30));
    const deps = depsWith(1);
    const a = earnMember(d, deps, 101);
    const b = earnMember(d, deps, 37);
    const s = member(d, { jinjie: 1, flairId: 1, stamp: 1 }, { att: 101, hp: 205, def: 33, speed: 17 }, { gongfaAdd: { exp: 0 } });
    d.dazhenInfo.addArr = [10, 0, 0, 0];
    const dims0 = getShowRoleAttInfo(d, deps, s);
    expect([dims0.att, dims0.hp, dims0.def, dims0.speed]).toEqual([101, 225, 33, 17]);
    expect(initGoldAdd(d, deps)).toBe(28);

    const res = factionChoose(d, "wealth", cfg);
    expect(res.ok).toBe(true);
    // 月收：floor(28 × 1.3) = 36，不是 37。
    expect(d.base.goldAdd).toBe(36);
    // 月修：逐人 floor ×1.1。
    expect(getRole3(d, a.id)!.expDay).toBe(Math.floor((a.expDay * 110) / 100));
    expect(getRole3(d, b.id)!.expDay).toBe(Math.floor((b.expDay * 110) / 100));
    // 四维：wealth 的 statsPct=0 → 原值，不被倍率碰。
    expect(getShowRoleAttInfo(d, deps, s)).toEqual(dims0);
  });
});

describe("家族志向 · 定志入口 factionChoose", () => {
  it("未到第 30 年 / 已定志 / 族中无人 / 未知 id：一律拒绝且不写盘", () => {
    // 未知 id。
    const early = at(newSave(), 29);
    member(early);
    let snap = JSON.stringify(early);
    let res = factionChoose(early, "nope", cfg);
    expect(res).toMatchObject({ ok: false, reason: "未知" });
    expect(res.text).toBe("没有这项志向。");
    expect(JSON.stringify(early)).toBe(snap);

    // 未到第 30 年。
    res = factionChoose(early, "wealth", cfg);
    expect(res).toMatchObject({ ok: false, reason: "机缘未至" });
    expect(res.text).toBe("第 30 年起方可定下家族志向。");
    expect(JSON.stringify(early)).toBe(snap);
    expect(factionIdOf(early)).toBeNull();

    // 无人。
    const empty = at(newSave(), 30);
    snap = JSON.stringify(empty);
    res = factionChoose(empty, "dao", cfg);
    expect(res).toMatchObject({ ok: false, reason: "族中无人" });
    expect(res.text).toBe("族中无人，无志可定。");
    expect(JSON.stringify(empty)).toBe(snap);

    // 已定志不可更改。
    const d = at(newSave(), 30);
    member(d);
    expect(factionChoose(d, "wealth", cfg).ok).toBe(true);
    snap = JSON.stringify(d);
    res = factionChoose(d, "dao", cfg);
    expect(res).toMatchObject({ ok: false, reason: "已定志" });
    expect(res.text).toBe("家族志向已定，不可更改。");
    expect(JSON.stringify(d)).toBe(snap);
    expect(d.base[FACTION_ID_FIELD]).toBe("wealth");
  });

  it("成功定志：写 base.factionId / factionYear，不新增顶层键（仍 43 个），JSON 往返视图一致", () => {
    const d = at(newSave(), 30);
    member(d);
    const keys = Object.keys(d).sort();
    expect(keys).toHaveLength(43);

    const res = factionChoose(d, "dao", cfg);
    expect(res.ok).toBe(true);
    expect(res.text).toBe("家族志向已定：「" + DAO_NAME + "」——潜心修行，以道传家。");
    expect(d.base[FACTION_ID_FIELD]).toBe("dao");
    expect(d.base[FACTION_YEAR_FIELD]).toBe(30);
    expect(Object.keys(d).sort()).toEqual(keys);
    // 志向状态只在既有 base 分键内，不另起顶层键。
    expect(Object.keys(d).some((k) => k.toLowerCase().includes("faction"))).toBe(false);
    expect(Object.keys(d.base)).toContain(FACTION_ID_FIELD);
    expect(Object.keys(d.base)).toContain(FACTION_YEAR_FIELD);

    const round = JSON.parse(JSON.stringify(d)) as SaveData;
    expect(factionView(round, cfg)).toEqual(factionView(d, cfg));
    expect(factionIdOf(round)).toBe("dao");
  });

  it("定志即重算：只重算在世且有印记的成员；月收被重算（不是沿用脏值）", () => {
    const d = at(newSave(), 30);
    const deps = depsWith(1);
    const a = earnMember(d, deps, 101);
    const b = earnMember(d, deps, 37);
    const dead = member(d, { death: 1, flairId: 1, stamp: 1 }, {}, { gongfaAdd: { exp: 50 }, expDay: 999 });
    const embryo = member(d, { embryonic: 1, flairId: 1, stamp: 1 }, {}, { gongfaAdd: { exp: 50 }, expDay: 999 });
    const noStamp = member(d, { flairId: 1, stamp: 0 }, {}, { gongfaAdd: { exp: 50 }, expDay: 999 });

    const res = factionChoose(d, "dao", cfg);
    expect(res.ok).toBe(true);
    expect(getRole3(d, a.id)!.expDay).toBe(Math.floor((a.expDay * 130) / 100));
    expect(getRole3(d, b.id)!.expDay).toBe(Math.floor((b.expDay * 130) / 100));
    for (const id of [dead, embryo, noStamp]) {
      expect(getRole3(d, id)!.expDay, "id " + id).toBe(999);
    }

    // wealth：月收按当前产业重算为 36（不需要先手动点产业）。
    const w = withEstates(at(newSave(), 30));
    member(w);
    w.base.goldAdd = 123456;
    expect(factionChoose(w, "wealth", cfg).ok).toBe(true);
    expect(w.base.goldAdd).toBe(36);
  });

  it("老档补选：第 45 年、无任何志向字段的旧档仍可定志，年份记为 45，红点不再催", () => {
    const d = at(newSave(), 45);
    member(d);
    expect(factionAttention(d)).toBe(false);
    const view = factionView(d, cfg);
    expect(view.open).toBe(true);
    expect(view.canChoose).toBe(true);
    const res = factionChoose(d, "dao", cfg);
    expect(res.ok).toBe(true);
    expect(d.base[FACTION_YEAR_FIELD]).toBe(45);
    expect(factionEndingLine(d).value).toBe(DAO_NAME + "（第 45 年定志）");
  });
});

describe("家族志向 · 视图预览 factionView（纯读）", () => {
  it("第 30 年前：open=false、机缘未至；两条路线仍给出预览", () => {
    const d = at(newSave(), 29);
    member(d);
    const v = factionView(d, cfg);
    expect(v.open).toBe(false);
    expect(v.canChoose).toBe(false);
    expect(v.reason).toBe("机缘未至");
    expect(v.chosen).toBeNull();
    expect(v.routes).toHaveLength(2);
  });

  it("第 30 年未定志：月收 / 月修预览逐人 floor、与结算同式；家底含月耗；只统计在世有印记成员", () => {
    const d = withEstates(at(newSave(), 30));
    const deps = depsWith(1);
    const a = earnMember(d, deps, 101);
    const b = earnMember(d, deps, 37);
    // 已故成员不计入月修合计、也不计月耗。
    member(d, { death: 1, flairId: 1, stamp: 1 }, {}, { gongfaAdd: { exp: 50 }, expDay: 500 });
    const snap = JSON.stringify(d);

    const v = factionView(d, cfg);
    expect(JSON.stringify(d)).toBe(snap); // 纯读
    expect(v.open).toBe(true);
    expect(v.year).toBe(30);
    expect(v.alive).toBe(2);
    expect(v.canChoose).toBe(true);
    expect(v.reason).toBeUndefined();
    expect(v.chosen).toBeNull();
    expect(v.chosenYear).toBe(0);
    expect(v.legacyYear).toBe(0);
    expect(v.monthlyIncome).toBe(28);
    expect(v.monthlyUpkeep).toBe(realmUse(1) * 2);

    const sum = a.expDay + b.expDay;
    const wealth = v.routes.find((r) => r.def.id === "wealth")!;
    const dao = v.routes.find((r) => r.def.id === "dao")!;
    expect(wealth.chosen).toBe(false);
    expect(dao.chosen).toBe(false);
    expect(wealth.incomeNow).toBe(28);
    expect(wealth.incomeAfter).toBe(36);
    expect(wealth.expDayNow).toBe(sum);
    // 逐人 floor，不是先求和再乘。
    expect(wealth.expDayAfter).toBe(Math.floor((a.expDay * 110) / 100) + Math.floor((b.expDay * 110) / 100));
    expect(wealth.bonuses).toEqual(["全族修为获取 +10%", "产业月收 +30%"]);
    expect(dao.incomeNow).toBe(28);
    expect(dao.incomeAfter).toBe(28);
    expect(dao.expDayNow).toBe(sum);
    expect(dao.expDayAfter).toBe(Math.floor((a.expDay * 130) / 100) + Math.floor((b.expDay * 130) / 100));
    expect(dao.bonuses).toEqual(["全族修为获取 +30%", "全族四维 +20%"]);
  });

  it("已定志：chosen 命中、不可再选、月收取实际值；族中无人不可选", () => {
    const d = withEstates(at(newSave(), 40));
    member(d);
    expect(factionChoose(d, "wealth", cfg).ok).toBe(true);
    const v = factionView(d, cfg);
    expect(v.open).toBe(true);
    expect(v.chosen?.id).toBe("wealth");
    expect(v.chosenYear).toBe(40);
    expect(v.canChoose).toBe(false);
    expect(v.reason).toBe("已定志");
    expect(v.routes.map((r) => [r.def.id, r.chosen])).toEqual([["wealth", true], ["dao", false]]);
    // 定志后 monthlyIncome 反映已生效的月收倍率（与 base.goldAdd 同口径）。
    expect(v.monthlyIncome).toBe(36);
    expect(d.base.goldAdd).toBe(36);

    const empty = at(newSave(), 30);
    const ve = factionView(empty, cfg);
    expect(ve.open).toBe(true);
    expect(ve.alive).toBe(0);
    expect(ve.canChoose).toBe(false);
    expect(ve.reason).toBe("族中无人");
  });
});

describe("家族志向 · 结局落款", () => {
  it("传承结局：永远追加「家族志向」一行（未立志 / 志名 + 定志年份），正文追加一句路线落款", () => {
    const plain = at(newSave(), 100);
    member(plain, { jinjie: 30 });
    expect(settleEnding(plain, cfg)?.kind).toBe("legacy");
    const info0 = endingInfoOf(plain, cfg)!;
    expect(info0.lines.at(-1)).toEqual({ label: "家族志向", value: "未立志" });
    expect(info0.lines.map((l) => l.label)).toEqual(["家族年数", "在世族人", "最高境界", "当前年份", "百年大劫", "家族志向"]);
    expect(factionEndingNote(plain)).toBe("");
    expect(info0.body).toContain("此后山高水长，家族仍可继续经营。");

    const d = at(newSave(), 30);
    member(d, { jinjie: 30 });
    expect(factionChoose(d, "wealth", cfg).ok).toBe(true);
    at(d, 100);
    expect(settleEnding(d, cfg)?.kind).toBe("legacy");
    const info = endingInfoOf(d, cfg)!;
    expect(info.lines.at(-1)).toEqual({ label: "家族志向", value: WEALTH_NAME + "（第 30 年定志）" });
    expect(factionEndingLine(d)).toEqual({ label: "家族志向", value: WEALTH_NAME + "（第 30 年定志）" });
    expect(factionEndingNote(d)).toBe(WEALTH_NOTE);
    expect(info.body).toContain(WEALTH_NOTE);
    // 路线落款在「百年大劫」落款之前，结尾仍是「此后山高水长…」。
    expect(info.body.indexOf(WEALTH_NOTE)).toBeLessThan(info.body.indexOf("此后山高水长"));
    expect(info.body.endsWith("此后山高水长，家族仍可继续经营。")).toBe(true);
  });

  it("百年落款定卷后才补选的志向不改写落款（byYear 护栏）：落款仍「未立志」、正文不追加", () => {
    const d = at(newSave(), 100);
    member(d, { jinjie: 30 });
    expect(settleEnding(d, cfg)?.kind).toBe("legacy");
    expect(d.base.endingLegacy).toBe(100);
    at(d, 105);
    expect(factionChoose(d, "dao", cfg).ok).toBe(true);
    expect(d.base[FACTION_YEAR_FIELD]).toBe(105);

    // 落款（byYear=100）不认 105 年的补选。
    const info = endingInfoOf(d, cfg)!;
    expect(info.lines.at(-1)).toEqual({ label: "家族志向", value: "未立志" });
    expect(info.body).not.toContain(DAO_NOTE);
    expect(info.body.endsWith("此后山高水长，家族仍可继续经营。")).toBe(true);
    expect(factionEndingLine(d, 100)).toEqual({ label: "家族志向", value: "未立志" });
    expect(factionEndingNote(d, 100)).toBe("");
    // 不带 byYear 时按当前存档现读（第 105 年定志）。
    expect(factionEndingLine(d)).toEqual({ label: "家族志向", value: DAO_NAME + "（第 105 年定志）" });
    // 视图把百年落款年份交给窗口，用于「不改写落款」的提示。
    expect(factionView(d, cfg).legacyYear).toBe(100);
    // 第 100 年当年定志（factionYear=100）仍计入落款。
    expect(factionEndingLine(d, 105).value).toBe(DAO_NAME + "（第 105 年定志）");
  });

  it("灭族结局：未定志不写志向行；定过志才写。旧档缺 factionYear 只写志名", () => {
    const plain = at(newSave(), 30);
    member(plain, { jinjie: 5, death: 1 });
    expect(settleEnding(plain, cfg)?.kind).toBe("extinct");
    expect(endingInfoOf(plain, cfg)!.lines.some((l) => l.label === "家族志向")).toBe(false);

    const d = at(newSave(), 30);
    member(d, { jinjie: 5, death: 1 });
    // 定志需要「族中有人」：先给一名在世成员，定志后再让其故去。
    const aliveId = member(d, { jinjie: 5 });
    expect(factionChoose(d, "dao", cfg).ok).toBe(true);
    d.roleInfo1.objs[String(aliveId)]!.death = 1;
    at(d, 45);
    expect(settleEnding(d, cfg)?.kind).toBe("extinct");
    const info = endingInfoOf(d, cfg)!;
    expect(info.lines.some((l) => l.label === "家族志向" && l.value === DAO_NAME + "（第 30 年定志）")).toBe(true);
    expect(info.body).not.toContain(DAO_NOTE);

    // 旧档只有 factionId 缺 factionYear。
    const legacyId = at(newSave(), 100);
    member(legacyId, { jinjie: 30 });
    legacyId.base[FACTION_ID_FIELD] = "wealth";
    expect(settleEnding(legacyId, cfg)?.kind).toBe("legacy");
    expect(endingInfoOf(legacyId, cfg)!.lines.at(-1)).toEqual({ label: "家族志向", value: WEALTH_NAME });
  });
});

describe("家族志向 · 入口、红点与帮助（纯读接线）", () => {
  it("页签门槛：第 30 年 1 月（349 月）前隐藏，之后与家族域其它页签并列（排在百年大劫之前）", () => {
    const desc = windows[0] as WindowDescriptor;
    expect(desc.id).toBe(FACTION_WINDOW_ID);
    expect(desc.title).toBe("家族志向");
    expect(FACTION_OPEN_YEAR).toBe(30);
    expect(FACTION_MIN_MONTHS).toBe(totalMonths(FACTION_OPEN_YEAR, 1));
    expect(FACTION_MIN_MONTHS).toBe(349);
    const entry = desc.entry!;
    expect(entry.group).toBe("成员");
    expect(entry.label).toBe("志向");
    expect(entry.order).toBe(12);
    expect(entryAvailability(entry, 348, cfg).visible).toBe(false);
    expect(entryAvailability(entry, 349, cfg)).toMatchObject({ visible: true, locked: false });

    const family = DOMAINS.find((d) => d.key === "family")!;
    expect(family.windowIds).toContain(FACTION_WINDOW_ID);
    expect(family.windowIds.indexOf(FACTION_WINDOW_ID)).toBeLessThan(family.windowIds.indexOf("family.crisis"));

    const map = new Map<string, WindowDescriptor>([[desc.id, desc]]);
    const before = resolveDomainEntries(family, map, 348, cfg).find((e) => e.windowId === FACTION_WINDOW_ID)!;
    const after = resolveDomainEntries(family, map, 349, cfg).find((e) => e.windowId === FACTION_WINDOW_ID)!;
    expect(before.visible).toBe(false);
    expect(after.visible).toBe(true);
    expect(after.label).toBe("志向");
    expect(resolveDomainEntries(family, map, totalMonths(30, 2), cfg).find((e) => e.windowId === FACTION_WINDOW_ID)!.visible).toBe(true);
  });

  it("红点与待办：第 30–34 年未定志亮（家族域 + 志向页签 + 待办「家族志向待定」），定志 / 过窗 / 未到年皆灭", () => {
    const deps = depsWith(7);
    const d = at(newSave(), 30);
    member(d, { jinjie: 15 });
    const counts = computeBadges(d, deps);
    expect(counts.faction).toBe(1);
    expect(counts.family).toBe(counts.crisis + counts.faction);
    expect(counts.family).toBe(1);
    expect(counts.total).toBe(counts.welfare + counts.family + counts.cultivation + counts.industry + counts.vault + counts.world);
    expect(badgeForWindow(FACTION_WINDOW_ID, counts)).toBe(1);
    expect(badgeForDomain("family", counts)).toBe(1);
    expect(todoItems(counts).find((t) => t.key === "faction")).toEqual({
      key: "faction", label: "家族志向待定", count: 1, windowId: FACTION_WINDOW_ID, tone: "warn",
    });

    const at_ = (year: number): number => computeBadges(at(d, year), deps).faction;
    expect(at_(29)).toBe(0);
    expect(at_(30)).toBe(1);
    expect(at_(34)).toBe(1);
    expect(at_(35)).toBe(0);
    expect(at_(60)).toBe(0);

    // 定志即灭。
    at(d, 30);
    expect(factionChoose(d, "dao", cfg).ok).toBe(true);
    const after = computeBadges(d, deps);
    expect(after.faction).toBe(0);
    expect(badgeForWindow(FACTION_WINDOW_ID, after)).toBe(0);
    expect(todoItems(after).some((t) => t.key === "faction")).toBe(false);

    // 第 70 年大劫提醒照常（不受志向影响，且此时已过志向提醒窗口）。
    const crisisD = at(newSave(), 70);
    member(crisisD, { jinjie: 30 });
    const cc = computeBadges(crisisD, deps);
    expect(cc.faction).toBe(0);
    expect(cc.crisis).toBe(1);
    expect(badgeForWindow(FACTION_WINDOW_ID, cc)).toBe(0);
    expect(badgeForWindow("family.crisis", cc)).toBe(1);
  });

  it("帮助文案：由路线表动态生成（名字 + 加成 + 不可更改 + 即时生效 + 结局落款 / 补选不改写）", () => {
    const help = windowHelpFor("family.faction");
    expect(help).toHaveLength(2);
    expect(help[0]).toBe(
      "第 " + FACTION_OPEN_YEAR + " 年 1 月起可定下家族志向，二选一、一经定下不可更改："
        + WEALTH_NAME + "（全族修为获取 +10%、产业月收 +30%） / " + DAO_NAME + "（全族修为获取 +30%、全族四维 +20%）。",
    );
    expect(help[1]).toContain("定志即时生效");
    expect(help[1]).toContain("结局落款");
    expect(help[1]).toContain("不改写落款");
  });
});

describe("FactionWindow（jsdom 真挂载）", () => {
  it("第 30 年前：只给「机缘未至」锁定态，没有任何可点的动作", () => {
    const d = at(newSave(), 29);
    member(d);
    const { host, root } = render(createElement(FactionWindow, { ctx: uiCtx(d) }));
    try {
      expect(textOf(host, "faction-window")).toContain("机缘未至");
      expect(textOf(host, "faction-window")).toContain("第 30 年起");
      expect(host.querySelector('[data-testid="faction-routes"]')).toBeNull();
      expect(host.querySelector('[data-testid^="faction-choose-"]')).toBeNull();
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("第 30 年未定志：导语 + 家底 + 两张路线卡（加成 / 预览 / 大劫账单 / 要留意 / 按钮）+ 警示条", () => {
    const d = withEstates(at(newSave(), 30));
    const deps = depsWith(1);
    const a = earnMember(d, deps, 101);
    const b = earnMember(d, deps, 37);
    const sum = a.expDay + b.expDay;
    const wealthAfter = Math.floor((a.expDay * 110) / 100) + Math.floor((b.expDay * 110) / 100);
    const daoAfter = Math.floor((a.expDay * 130) / 100) + Math.floor((b.expDay * 130) / 100);
    const { host, root } = render(createElement(FactionWindow, { ctx: uiCtx(d) }));
    try {
      expect(textOf(host, "faction-intro")).toContain("家族行至第 30 年");
      expect(textOf(host, "faction-econ")).toContain("当前家底：产业月收 28 灵石/月");
      expect(textOf(host, "faction-econ")).toContain("全族月耗约 " + formatNumber(realmUse(1) * 2) + " 灵石/月");
      expect(textOf(host, "faction-econ")).toContain("断供停修");
      expect(host.querySelector('[data-testid="faction-late-note"]')).toBeNull();

      expect(host.querySelectorAll(".wx-faction-route").length).toBe(2);
      expect(host.querySelector('[data-testid="faction-route-wealth"]')?.getAttribute("data-chosen")).toBe("false");
      expect(host.querySelector('[data-testid="faction-route-dao"]')?.getAttribute("data-chosen")).toBe("false");
      expect(textOf(host, "faction-route-wealth")).toContain(WEALTH_NAME);
      expect(textOf(host, "faction-route-wealth")).toContain("广置产业，厚禄养族");
      expect(textOf(host, "faction-bonuses-wealth")).toContain("全族修为获取 +10%");
      expect(textOf(host, "faction-bonuses-wealth")).toContain("产业月收 +30%");
      expect(textOf(host, "faction-preview-wealth")).toContain("产业月收：28/月");
      expect(textOf(host, "faction-preview-wealth")).toContain("约 36/月");
      expect(textOf(host, "faction-preview-wealth")).toContain("全族月修合计：约 " + formatNumber(sum));
      expect(textOf(host, "faction-preview-wealth")).toContain("约 " + formatNumber(wealthAfter));
      // 大劫两笔按月收计价的灵石账单：第 30 年月收 28 / 36 都在 3 万 / 5 万底价之下。
      expect(textOf(host, "faction-crisis-bills-wealth")).toContain("大劫账单：护山大阵 3万 → 约 3万 灵石");
      expect(textOf(host, "faction-crisis-bills-wealth")).toContain("散财避劫 5万 → 约 5万 灵石");
      expect(textOf(host, "faction-caveat-wealth")).toContain("护山大阵与散财避劫按 40 / 60 个月月收计价");
      expect(textOf(host, "faction-caveat-wealth")).toContain("也跟着涨");

      expect(textOf(host, "faction-route-dao")).toContain(DAO_NAME);
      expect(textOf(host, "faction-route-dao")).toContain("潜心修行，以道传家");
      expect(textOf(host, "faction-bonuses-dao")).toContain("全族修为获取 +30%");
      expect(textOf(host, "faction-bonuses-dao")).toContain("全族四维 +20%");
      expect(textOf(host, "faction-preview-dao")).toContain("全族月修合计：约 " + formatNumber(sum));
      expect(textOf(host, "faction-preview-dao")).toContain("约 " + formatNumber(daoAfter));
      expect(textOf(host, "faction-preview-dao")).toContain("×1.2");
      expect(host.querySelector('[data-testid="faction-crisis-bills-dao"]')).toBeNull();
      expect(textOf(host, "faction-caveat-dao")).toContain("月耗");
      expect(textOf(host, "faction-caveat-dao")).toContain("断供停修");

      expect(textOf(host, "faction-warn")).toContain("不可更改");
      expect(textOf(host, "faction-warn")).toContain("互斥");
      expect(host.querySelector('[data-testid="faction-chosen"]')).toBeNull();

      const wBtn = host.querySelector('[data-testid="faction-choose-wealth"]') as HTMLButtonElement;
      const dBtn = host.querySelector('[data-testid="faction-choose-dao"]') as HTMLButtonElement;
      expect(wBtn.disabled).toBe(false);
      expect(dBtn.disabled).toBe(false);
      expect(wBtn.textContent).toContain("定下此志");
      // 两条路线卡按钮同为 secondary（不偏袒、不抢主操作；危险语义留给确认框）。
      expect(wBtn.className).not.toContain("wx-btn-primary");
      expect(dBtn.className).not.toContain("wx-btn-primary");
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("点「定下此志」先弹确认框（danger、写明加成与不可更改）；取消不写盘、不出 toast", async () => {
    const d = withEstates(at(newSave(), 30));
    member(d, { jinjie: 1, flairId: 1, stamp: 1 }, {}, { gongfaAdd: { exp: 100 } });
    initGoldAdd(d, depsWith(1));
    const snapshot = JSON.stringify(d);
    const { host, root } = render(createElement(FactionWindow, { ctx: uiCtx(d) }));
    try {
      await clickAsync(host, "faction-choose-wealth");
      const opts = getPendingConfirm()!;
      expect(opts.title).toBe("定下「" + WEALTH_NAME + "」之志？");
      expect(opts.danger).toBe(true);
      expect(opts.confirmLabel).toBe("定志");
      expect(opts.cancelLabel).toBe("再想想");
      expect(opts.body).toBe(
        "全族修为获取 +10%、产业月收 +30%。以财立身：产业兴旺，家底殷实，族人衣食无忧，修行也添一分从容。志向一经定下，不可更改。",
      );
      expect(JSON.stringify(d)).toBe(snapshot);

      await answer(false);
      expect(JSON.stringify(d)).toBe(snapshot);
      expect(getToasts().length).toBe(0);
      expect(vi.mocked(playSfx)).toHaveBeenCalledWith("cancel");
      // 取消后按钮恢复可用，可以再点。
      const again = host.querySelector('[data-testid="faction-choose-wealth"]') as HTMLButtonElement;
      expect(again.disabled).toBe(false);
      expect(host.querySelector('[data-testid="faction-chosen"]')).toBeNull();
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("确认定志（聚财兴家）：写盘 + 重算月收与月修 + toast + 已定志态（金印 / 年份 / 已定志与未选 Tag / 当前数值 / 按钮消失）", async () => {
    const d = withEstates(at(newSave(), 30));
    const deps = depsWith(1);
    const a = earnMember(d, deps, 101);
    const b = earnMember(d, deps, 37);
    initGoldAdd(d, deps);
    const refresh = vi.fn();
    const { host, root } = render(createElement(FactionWindow, { ctx: uiCtx(d, refresh) }));
    try {
      await clickAsync(host, "faction-choose-wealth");
      expect(getPendingConfirm()).not.toBeNull();
      await answer(true);

      expect(d.base[FACTION_ID_FIELD]).toBe("wealth");
      expect(d.base[FACTION_YEAR_FIELD]).toBe(30);
      expect(d.base.goldAdd).toBe(36);
      expect(getRole3(d, a.id)!.expDay).toBe(Math.floor((a.expDay * 110) / 100));
      expect(getRole3(d, b.id)!.expDay).toBe(Math.floor((b.expDay * 110) / 100));
      expect(refresh).toHaveBeenCalled();
      expect(getToasts().some((t) => t.kind === "success" && t.message === "家族志向已定：「" + WEALTH_NAME + "」——广置产业，厚禄养族。")).toBe(true);
      expect(vi.mocked(playSfx)).toHaveBeenCalledWith("levelup");

      // 已定志态。
      expect(host.querySelector('[data-testid="faction-intro"]')).toBeNull();
      expect(textOf(host, "faction-chosen-name")).toBe(WEALTH_NAME);
      expect(textOf(host, "faction-chosen-meta")).toContain("第 30 年定志");
      expect(textOf(host, "faction-chosen-meta")).toContain("不可更改");
      expect(textOf(host, "faction-chosen-bonuses")).toContain("已生效：全族修为获取 +10%");
      expect(textOf(host, "faction-chosen-bonuses")).toContain("已生效：产业月收 +30%");
      const expAfter = Math.floor((a.expDay * 110) / 100) + Math.floor((b.expDay * 110) / 100);
      expect(textOf(host, "faction-chosen-econ")).toContain("当前：产业月收 36 灵石/月");
      expect(textOf(host, "faction-chosen-econ")).toContain("全族月修合计 约 " + formatNumber(expAfter));
      expect(textOf(host, "faction-chosen-note")).toContain("加成即时生效");
      expect(host.querySelector('[data-testid="faction-warn"]')).toBeNull();
      expect(host.querySelectorAll('[data-testid^="faction-choose-"]').length).toBe(0);

      const wCard = host.querySelector('[data-testid="faction-route-wealth"]')!;
      const dCard = host.querySelector('[data-testid="faction-route-dao"]')!;
      expect(wCard.getAttribute("data-chosen")).toBe("true");
      expect(wCard.className).toContain("wx-faction-route-chosen");
      expect(wCard.textContent).toContain("已定志");
      expect(dCard.getAttribute("data-chosen")).toBe("false");
      expect(dCard.className).toContain("wx-faction-route-dim");
      expect(dCard.textContent).toContain("未选");
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("确认框正文随路线而变（问道长生：修为 + 四维）；确认后走月修与四维倍率，月收不变", async () => {
    const d = at(newSave(), 30);
    const deps = depsWith(1);
    const a = earnMember(d, deps, 99);
    const att0 = getShowRoleAttInfo(d, deps, a.id).att;
    const { host, root } = render(createElement(FactionWindow, { ctx: uiCtx(d) }));
    try {
      await clickAsync(host, "faction-choose-dao");
      const opts = getPendingConfirm()!;
      expect(opts.title).toBe("定下「" + DAO_NAME + "」之志？");
      expect(opts.body).toContain("全族修为获取 +30%、全族四维 +20%");
      expect(opts.body).toContain("志向一经定下，不可更改。");
      expect(opts.body.endsWith("志向一经定下，不可更改。")).toBe(true);
      await answer(true);
      expect(getRole3(d, a.id)!.expDay).toBe(Math.floor((a.expDay * 130) / 100));
      expect(getShowRoleAttInfo(d, deps, a.id).att).toBe(Math.floor((att0 * 120) / 100));
      expect(textOf(host, "faction-chosen-name")).toBe(DAO_NAME);
      expect(textOf(host, "faction-chosen-bonuses")).toContain("已生效：全族修为获取 +30%");
      expect(textOf(host, "faction-chosen-bonuses")).toContain("已生效：全族四维 +20%");
      expect(d.base.goldAdd).toBe(0); // 无产业 → 月收 0，不被 dao 影响
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("第 30 年之后补选：确认框追加「补立不追溯」；百年落款定卷后窗口提示不改写落款", async () => {
    // 45 年补选（尚未百年）。
    const d = at(newSave(), 45);
    member(d, { jinjie: 1, flairId: 1, stamp: 1 }, {}, { gongfaAdd: { exp: 100 } });
    const { host, root } = render(createElement(FactionWindow, { ctx: uiCtx(d) }));
    try {
      expect(host.querySelector('[data-testid="faction-late-note"]')).toBeNull();
      await clickAsync(host, "faction-choose-dao");
      const opts = getPendingConfirm()!;
      expect(opts.body.endsWith("志向一经定下，不可更改。第 45 年补立，乘数自此刻生效，不追溯。")).toBe(true);
      await answer(false);
    } finally {
      act(() => root.unmount());
      host.remove();
    }

    // 百年落款已定卷（endingLegacy=100），第 105 年才补选。
    const late = at(newSave(), 105);
    member(late, { jinjie: 30 });
    late.base.endingLegacy = 100;
    const r2 = render(createElement(FactionWindow, { ctx: uiCtx(late) }));
    try {
      expect(textOf(r2.host, "faction-late-note")).toContain("百年传承落款已在第 100 年定卷");
      expect(textOf(r2.host, "faction-late-note")).toContain("不改写百年落款");
      const before = textOf(r2.host, "faction-econ");
      expect(before).toContain("当前家底");
      await clickAsync(r2.host, "faction-choose-wealth");
      const opts = getPendingConfirm()!;
      expect(opts.title).toBe("定下「" + WEALTH_NAME + "」之志？");
      expect(opts.body).toContain("第 105 年补立，乘数自此刻生效，不追溯。");
      await answer(true);
      expect(late.base[FACTION_ID_FIELD]).toBe("wealth");
      expect(late.base[FACTION_YEAR_FIELD]).toBe(105);
      // 百年落款仍读旧志：落款一行还是「未立志」，正文不追加路线落款句。
      const info = endingInfoOf(late, cfg)!;
      expect(info.kind).toBe("legacy");
      expect(info.lines.at(-1)).toEqual({ label: "家族志向", value: "未立志" });
      expect(info.body).not.toContain(WEALTH_NOTE);
      expect(factionEndingLine(late, 100)).toEqual({ label: "家族志向", value: "未立志" });
      expect(textOf(r2.host, "faction-chosen-name")).toBe(WEALTH_NAME);
      expect(textOf(r2.host, "faction-chosen-meta")).toContain("第 105 年定志");
    } finally {
      act(() => r2.root.unmount());
      r2.host.remove();
    }
  });

  it("第 30 年族中无人：只给「族中无人」锁定态，无按钮", () => {
    const d = at(newSave(), 30);
    const { host, root } = render(createElement(FactionWindow, { ctx: uiCtx(d) }));
    try {
      expect(textOf(host, "faction-window")).toContain("族中无人");
      expect(host.querySelector('[data-testid^="faction-choose-"]')).toBeNull();
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("老档已定志直接挂载：金印 + 定志年份 + 无按钮", () => {
    const d = at(newSave(), 45);
    member(d);
    expect(factionChoose(d, "dao", cfg).ok).toBe(true);
    const { host, root } = render(createElement(FactionWindow, { ctx: uiCtx(d) }));
    try {
      expect(textOf(host, "faction-chosen-name")).toBe(DAO_NAME);
      expect(textOf(host, "faction-chosen-meta")).toContain("第 45 年定志");
      expect(host.querySelectorAll('[data-testid^="faction-choose-"]').length).toBe(0);
      // 两条路线都还在（一明一暗），便于回看未选的那条。
      expect(host.querySelectorAll(".wx-faction-route").length).toBe(2);
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });
});
