// @vitest-environment jsdom
/**
 * 第 4 批 R19：百年大劫（M4 终局张力）回归。
 *
 * - 纯读：劫势三档 / 劫势基准 / 成功率构成（基础 20 + 境界 ±30 − 劫势 + 准备×12，钳 5~95）、
 *   花费口径、红点提醒窗口；只读函数一律不写盘。
 * - 写入口三项：操办（各只办一次、不可退；含不花资源、烧三位老祖的「焚修护道」）、应劫（只能一次；
 *   成功全族各进 N 境，失败最高 6 人各跌一境）、散财避劫；失败一律拒绝且不写盘。
 * - 劫期截止：第 100 年劫云过境后不能再筹备 / 应劫 / 避劫。
 * - 红线：不新增顶层键（仍 43 个）、不碰会话 rng（应劫用自带确定性种子，同状态重开同结果）、
 *   结局 kind 与触发条件不变（只在 legacy 追加一行与一句正文）。
 * - jsdom 真挂载：页签门槛（第 70 年前隐藏）、确认弹窗、扣费/成功率变化、结果卡、过境锁定态。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import {
  CRISIS_ATTENTION_YEARS, CRISIS_AVOID_DIAMOND, CRISIS_AVOID_MIN_GOLD, CRISIS_AVOID_MONTHS, CRISIS_ARRAY_MIN_GOLD,
  CRISIS_ARRAY_MONTHS, CRISIS_BURNED_FIELD, CRISIS_CLOSE_YEAR, CRISIS_FALLEN_FIELD, CRISIS_GAIN_FIELD,
  CRISIS_HEAVEN_DIAMOND, CRISIS_ODDS_FIELD, CRISIS_OPEN_YEAR, CRISIS_PEAK_YEAR, CRISIS_PILL_SHENYUAN, CRISIS_PREP_FIELD,
  CRISIS_RAISED_FIELD, CRISIS_ROLL_FIELD, CRISIS_STAGE_FIELD, CRISIS_SUCCESS_IMPETUS, CRISIS_TIERS, CRISIS_YEAR_FIELD,
  crisisAttention, crisisAvoid, crisisAvoidCost, crisisChooseRite, crisisEndingLine, crisisEndingNote, crisisFace,
  crisisRiteCost, crisisSeed, crisisThreatOf, crisisTierOf, crisisView,
} from "../../src/core/crisis.js";
import { endingInfoOf, LEGACY_END_YEAR, settleEnding } from "../../src/core/endings.js";
import { getRole1, getRole3 } from "../../src/core/settlement.js";
import type { SaveData } from "../../src/core/types.js";
import { answerConfirm, getPendingConfirm, getToasts, resetFeedback } from "../../src/ui/feedback/index.js";
import { badgeForDomain, badgeForWindow, computeBadges, todoItems } from "../../src/ui/shell/badges.js";
import { DOMAINS, resolveDomainEntries } from "../../src/ui/shell/domains.js";
import type { WindowContext, WindowDescriptor } from "../../src/ui/shell/types.js";
import { entryAvailability, totalMonths } from "../../src/ui/shell/unlock.js";
import { CrisisWindow } from "../../src/ui/windows/CrisisWindow.js";
import { CRISIS_MIN_MONTHS, CRISIS_WINDOW_ID, windows } from "../../src/ui/windows/crisis.registry.js";
import { addMember, depsWith, newSave, seqRandom } from "./fixture-helpers.js";

vi.mock("../../src/ui/audio/index.js", () => ({ playSfx: vi.fn() }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const cfg = defaultGameConfig;
const BODY_ID = cfg.rows("lz_body")[0]!.id;

function realmRow(id: number): Record<string, number> {
  return cfg.row("lz_realm", id) as Record<string, number>;
}

function at(data: SaveData, year: number, month = 1, day = 1): SaveData {
  data.base.year = year;
  data.base.month = month;
  data.base.day = day;
  return data;
}

/** 加一名在世族人；四维按当前境界行给底数，方便断言进境 / 跌境的增减。 */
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

function rich(data: SaveData, gold = 1e6, diamond = 1000, shenyuan = 1e6): SaveData {
  data.base.gold = gold;
  data.base.diamond = diamond;
  data.base.shenyuan = shenyuan;
  data.base.goldAdd = 2000;
  data.shijiaInfo.impetus = 1000;
  return data;
}

function dims(data: SaveData, id: number): { att: number; hp: number; def: number; speed: number } {
  const r = data.roleInfo2.objs[String(id)];
  return { att: r.att, hp: r.hp, def: r.def, speed: r.speed };
}

function uiCtx(data: SaveData): WindowContext {
  return { data, mutate: (fn) => fn(), close: () => {}, open: () => {}, payload: undefined, refresh: () => {} };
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

/** 窗口里的应劫走自带确定性种子：挑一个掷骰结果符合预期的日子，让 UI 用例可重复。 */
function dayForOutcome(data: SaveData, wantSuccess: boolean): number {
  for (let day = 1; day <= 28; day++) {
    const probe = JSON.parse(JSON.stringify(data)) as SaveData;
    probe.base.day = day;
    if (crisisFace(probe, cfg).success === wantSuccess) return day;
  }
  throw new Error("找不到符合预期的日子");
}

const textOf = (host: HTMLElement, testId: string): string =>
  host.querySelector('[data-testid="' + testId + '"]')?.textContent ?? "";

beforeEach(() => {
  resetFeedback();
});

afterEach(() => {
  resetFeedback();
  document.body.innerHTML = "";
});

describe("百年大劫 · 劫势与成功率（纯读）", () => {
  it("劫势三档：70~79 初显 / 80~89 渐盛 / 90 起滔天；基准第 70 年 30 境、每两年 +1、第 100 年 45 境封顶", () => {
    expect(CRISIS_PEAK_YEAR).toBe(LEGACY_END_YEAR);
    expect(crisisTierOf(70)).toBe(1);
    expect(crisisTierOf(79)).toBe(1);
    expect(crisisTierOf(80)).toBe(2);
    expect(crisisTierOf(89)).toBe(2);
    expect(crisisTierOf(90)).toBe(3);
    expect(crisisTierOf(150)).toBe(3);
    expect(crisisThreatOf(70)).toBe(30);
    expect(crisisThreatOf(71)).toBe(30);
    expect(crisisThreatOf(72)).toBe(31);
    expect(crisisThreatOf(100)).toBe(45);
    expect(crisisThreatOf(140)).toBe(45);
    expect(CRISIS_TIERS[1]).toMatchObject({ penalty: 0, gain: 1 });
    expect(CRISIS_TIERS[2]).toMatchObject({ penalty: 15, gain: 2 });
    expect(CRISIS_TIERS[3]).toMatchObject({ penalty: 30, gain: 3 });
  });

  it("第 70 年前不开放：不能应劫、不能避劫、不能操办，红点为 0", () => {
    const d = rich(at(newSave(), 69));
    member(d, { jinjie: 40 });
    const v = crisisView(d);
    expect(v.open).toBe(false);
    expect(v.canFace).toBe(false);
    expect(v.canAvoid).toBe(false);
    expect(v.rites.every((r) => r.reason === "大劫未至")).toBe(true);
    const before = JSON.stringify(d);
    expect(crisisChooseRite(d, "array").ok).toBe(false);
    expect(crisisAvoid(d).ok).toBe(false);
    expect(crisisFace(d, cfg, seqRandom([0])).ok).toBe(false);
    expect(JSON.stringify(d)).toBe(before);
    expect(crisisAttention(d)).toBe(false);
  });

  it("成功率 = 基础 20 + 境界（每高 1 境 +3，±30 封顶）− 劫势 + 准备×12，钳 5~95", () => {
    const oddsOf = (year: number, jinjie: number): number => {
      const d = at(newSave(), year);
      member(d, { jinjie });
      return crisisView(d).odds;
    };
    expect(oddsOf(70, 30)).toBe(20); // 齐平基准
    expect(oddsOf(70, 40)).toBe(50); // 高 10 境
    expect(oddsOf(70, 50)).toBe(50); // 高 20 境 → 境界加成封顶 +30
    expect(oddsOf(70, 15)).toBe(5); // 低 15 境 → −45，合计钳到 5
    expect(oddsOf(80, 40)).toBe(20); // 20 + 15 − 15
    expect(oddsOf(90, 40)).toBe(5); // 20 + 0 − 30 → 钳 5
    expect(oddsOf(100, 60)).toBe(20); // 20 + 30 − 30
  });

  it("只数在世族人：已故与胚胎不计入最高境界与人数", () => {
    const d = at(newSave(), 70);
    const alive = member(d, { jinjie: 30 });
    member(d, { jinjie: 60, death: 1 });
    member(d, { jinjie: 60, embryonic: 1 });
    const v = crisisView(d);
    expect(v.alive).toBe(1);
    expect(v.maxJinjie).toBe(30);
    expect(v.odds).toBe(20);
    expect(v.failCount).toBe(1);
    expect(alive).toBeGreaterThan(0);
  });

  it("花费口径：护山大阵 max(3 万, 40 个月月收)、渡劫丹 3 万神源、祭天 150 仙晶、焚修不花资源；避劫 max(5 万, 60 个月月收) + 150 仙晶", () => {
    const d = at(newSave(), 70);
    expect(crisisRiteCost(d, "array")).toEqual([{ type: 1, amount: CRISIS_ARRAY_MIN_GOLD }]);
    expect(crisisRiteCost(d, "pill")).toEqual([{ type: 4, amount: CRISIS_PILL_SHENYUAN }]);
    expect(crisisRiteCost(d, "heaven")).toEqual([{ type: 2, amount: CRISIS_HEAVEN_DIAMOND }]);
    expect(crisisRiteCost(d, "burn")).toEqual([]);
    expect(crisisAvoidCost(d)).toEqual([
      { type: 1, amount: CRISIS_AVOID_MIN_GOLD },
      { type: 2, amount: CRISIS_AVOID_DIAMOND },
    ]);
    d.base.goldAdd = 2000;
    expect(crisisRiteCost(d, "array")).toEqual([{ type: 1, amount: 2000 * CRISIS_ARRAY_MONTHS }]);
    expect(crisisAvoidCost(d)).toEqual([
      { type: 1, amount: 2000 * CRISIS_AVOID_MONTHS },
      { type: 2, amount: CRISIS_AVOID_DIAMOND },
    ]);
  });

  it("只读函数不写盘", () => {
    const d = rich(at(newSave(), 72));
    member(d, { jinjie: 33 });
    const before = JSON.stringify(d);
    crisisView(d);
    crisisAttention(d);
    crisisEndingLine(d);
    crisisEndingNote(d);
    crisisSeed(d);
    expect(JSON.stringify(d)).toBe(before);
  });

  it("脏字段不炸：stage / prep / fallen 被写成非法值时按未应劫、无准备、无折损者处理", () => {
    const d = at(newSave(), 70);
    member(d, { jinjie: 30 });
    d.base[CRISIS_STAGE_FIELD] = 9;
    d.base[CRISIS_PREP_FIELD] = 99;
    d.base[CRISIS_FALLEN_FIELD] = "脏";
    const v = crisisView(d);
    expect(v.stage).toBe(0);
    expect(v.oddsPrep).toBe(0);
    expect(v.fallen).toEqual([]);
    expect(v.canFace).toBe(true);
  });
});

describe("百年大劫 · 三项资源准备", () => {
  it("各只办一次：扣费、记位掩码、成功率 +12；已办过再点拒绝且不重复扣费", () => {
    const d = rich(at(newSave(), 70));
    member(d, { jinjie: 30 });
    expect(crisisView(d).odds).toBe(20);

    expect(crisisChooseRite(d, "array")).toMatchObject({ ok: true });
    expect(d.base.gold).toBe(1e6 - 2000 * CRISIS_ARRAY_MONTHS);
    expect(d.base[CRISIS_PREP_FIELD]).toBe(1);
    expect(crisisView(d).odds).toBe(32);

    expect(crisisChooseRite(d, "pill")).toMatchObject({ ok: true });
    expect(d.base.shenyuan).toBe(1e6 - CRISIS_PILL_SHENYUAN);
    expect(crisisChooseRite(d, "heaven")).toMatchObject({ ok: true });
    expect(d.base.diamond).toBe(1000 - CRISIS_HEAVEN_DIAMOND);
    expect(d.base[CRISIS_PREP_FIELD]).toBe(7);
    expect(crisisView(d).odds).toBe(56);
    const after = crisisView(d);
    expect(after.rites.filter((r) => r.id !== "burn").every((r) => r.done)).toBe(true);
    expect(after.rites.find((r) => r.id === "burn")).toMatchObject({ done: false, affordable: true });

    const before = JSON.stringify(d);
    const again = crisisChooseRite(d, "array");
    expect(again.ok).toBe(false);
    expect(again.reason).toBe("已办过");
    expect(JSON.stringify(d)).toBe(before);
    expect(crisisChooseRite(d, "不存在").ok).toBe(false);
  });

  it("资源不足：拒绝且不写盘（不记位掩码、不扣费）；焚修不花资源，不受资源不足影响", () => {
    const d = rich(at(newSave(), 70), 100, 10, 100);
    member(d, { jinjie: 30 });
    const before = JSON.stringify(d);
    for (const id of ["array", "pill", "heaven"]) {
      const res = crisisChooseRite(d, id);
      expect(res.ok).toBe(false);
      expect(res.reason).toBe("资源不足");
    }
    expect(JSON.stringify(d)).toBe(before);
    const v = crisisView(d);
    expect(v.rites.filter((r) => r.id !== "burn").every((r) => !r.done && !r.affordable && r.reason === "资源不足")).toBe(true);
    expect(v.rites.find((r) => r.id === "burn")).toMatchObject({ affordable: true });
    expect(v.rites.find((r) => r.id === "burn")!.reason).toBeUndefined();
  });
});

describe("百年大劫 · 焚修护道", () => {
  it("预览：列出修为最高的 3 人与跌后的最高境界、境界加成（不写盘）", () => {
    const d = rich(at(newSave(), 70));
    // 建档序 = id 升序：1001(30) 1002(34) 1003(34) 1004(34) 1005(20) 1006(1)
    const ids = [30, 34, 34, 34, 20, 1].map((j) => member(d, { jinjie: j, ming: "境" + j }));
    const before = JSON.stringify(d);
    const v = crisisView(d);
    // 境界降序、同境 id 升序 → 1002、1003、1004；初入道者不在其列。
    expect(v.burn.targets).toEqual([{ id: ids[1], jinjie: 34 }, { id: ids[2], jinjie: 34 }, { id: ids[3], jinjie: 34 }]);
    // 三位 34 境都跌到 33 → 最高境界 33（取「原最高 −1」与第四名 20 里的大者）。
    expect(v.burn.maxAfter).toBe(33);
    expect(v.oddsRealm).toBe(12); // (34 − 30) × 3
    expect(v.burn.realmAfter).toBe(9); // (33 − 30) × 3
    expect(v.rites.find((r) => r.id === "burn")).toMatchObject({ done: false, affordable: true, cost: [] });
    expect(v.rites.find((r) => r.id === "burn")!.reason).toBeUndefined();
    expect(JSON.stringify(d)).toBe(before);
  });

  it("办成：不花资源，修为最高的 3 人各跌一境（四维整行扣回、修为清零），记位掩码 8 与折损者；再点拒绝", () => {
    const d = rich(at(newSave(), 70));
    const ids = [30, 34, 34, 34, 20].map((j) => member(d, { jinjie: j, ming: "境" + j, exp: 500 }, { att: realmRow(j).att + 777 }));
    const gold = d.base.gold;
    const res = crisisChooseRite(d, "burn", cfg);
    expect(res.ok).toBe(true);
    expect(res.text).toContain("3 位老祖各跌一境");
    expect(d.base.gold).toBe(gold);
    expect(d.base.shenyuan).toBe(1e6);
    expect(d.base.diamond).toBe(1000);
    expect(d.base[CRISIS_PREP_FIELD]).toBe(8);
    expect(d.base[CRISIS_BURNED_FIELD]).toEqual([ids[1], ids[2], ids[3]]);
    for (const id of [ids[1], ids[2], ids[3]]) {
      expect(getRole1(d, id)!.jinjie).toBe(33);
      expect(getRole1(d, id)!.exp).toBe(0);
      // 原四维 = 境界行 + 777（仅攻击）；跌一境扣回所跌那一行 → 只剩 777。
      expect(dims(d, id)).toEqual({ att: 777, hp: 0, def: 0, speed: 0 });
      expect(getRole3(d, id)!.lsUse).toBe(realmRow(33).use);
    }
    // 其余不动。
    expect(getRole1(d, ids[0])!.jinjie).toBe(30);
    expect(getRole1(d, ids[4])!.jinjie).toBe(20);
    // 成功率：20 + 境界 (33−30)×3 + 准备 12 = 41（办之前是 32：+12 再减掉跌境带来的 3）。
    expect(crisisView(d).maxJinjie).toBe(33);
    expect(crisisView(d).odds).toBe(41);
    expect(crisisView(d).burned).toEqual([ids[1], ids[2], ids[3]]);

    const before = JSON.stringify(d);
    const again = crisisChooseRite(d, "burn", cfg);
    expect(again.ok).toBe(false);
    expect(again.reason).toBe("已办过");
    expect(JSON.stringify(d)).toBe(before);
  });

  it("焚修后再应劫：成功率按跌后的最高境界算；失败时照常折损最高的 6 人，落款记「焚修 3 人」", () => {
    const d = rich(at(newSave(), 85));
    const ids = [40, 38, 36, 34, 32, 30, 28, 26].map((j) => member(d, { jinjie: j, ming: "境" + j }));
    crisisChooseRite(d, "burn", cfg);
    const v = crisisView(d);
    // 焚修前：20 + (40−37)×3 − 15 = 14；焚修后最高 39：20 + (39−37)×3 − 15 + 12 = 23。
    expect(v.maxJinjie).toBe(39);
    expect(v.odds).toBe(23);
    const res = crisisFace(d, cfg, seqRandom([0.999]));
    expect(res.success).toBe(false);
    expect(res.fallen).toEqual([ids[0], ids[1], ids[2], ids[3], ids[4], ids[5]]);
    // 焚修过的三人（现 39/37/35）仍在最高 6 人之列，再跌一境。
    expect(getRole1(d, ids[0])!.jinjie).toBe(38);
    expect(getRole1(d, ids[1])!.jinjie).toBe(36);
    expect(getRole1(d, ids[2])!.jinjie).toBe(34);
    expect(crisisEndingLine(d).value).toBe("第 85 年渡劫失败，6 人各跌一境（焚修 3 人）");
  });

  it("边界：可焚者不足 3 人时只烧有的；无人可焚时拒绝且不写盘", () => {
    const d = rich(at(newSave(), 70));
    const a = member(d, { jinjie: 20 });
    const b = member(d, { jinjie: 10 });
    member(d, { jinjie: 1 });
    member(d, { jinjie: 0 });
    member(d, { jinjie: 60, death: 1 });
    expect(crisisView(d).burn.targets.map((t) => t.id)).toEqual([a, b]);
    expect(crisisChooseRite(d, "burn", cfg).ok).toBe(true);
    expect(getRole1(d, a)!.jinjie).toBe(19);
    expect(getRole1(d, b)!.jinjie).toBe(9);
    expect(d.base[CRISIS_BURNED_FIELD]).toEqual([a, b]);

    const none = rich(at(newSave(), 70));
    member(none, { jinjie: 1 });
    member(none, { jinjie: 0 });
    const before = JSON.stringify(none);
    const res = crisisChooseRite(none, "burn", cfg);
    expect(res.ok).toBe(false);
    expect(res.reason).toBe("无人可焚");
    expect(JSON.stringify(none)).toBe(before);
    expect(crisisView(none).rites.find((r) => r.id === "burn")).toMatchObject({ affordable: false, reason: "无人可焚" });
  });
});

describe("百年大劫 · 劫期截止（第 100 年劫云过境）", () => {
  it("第 99 年仍可筹备 / 应劫 / 避劫；第 100 年起三者一律拒绝且不写盘", () => {
    const last = rich(at(newSave(), 99));
    member(last, { jinjie: 40 });
    const v99 = crisisView(last);
    expect(v99.passed).toBe(false);
    expect(v99.yearsLeft).toBe(1);
    expect(v99.canFace).toBe(true);
    expect(crisisAttention(last)).toBe(true); // 最后一年亮红点

    const d = rich(at(newSave(), 100));
    member(d, { jinjie: 40 });
    const before = JSON.stringify(d);
    const v = crisisView(d);
    expect(v.open).toBe(true);
    expect(v.passed).toBe(true);
    expect(v.yearsLeft).toBe(0);
    expect(v.canFace).toBe(false);
    expect(v.canAvoid).toBe(false);
    expect(v.rites.every((r) => r.reason === "劫云已过境")).toBe(true);
    expect(v.avoidReason).toBe("劫云已过境");
    expect(crisisChooseRite(d, "array", cfg).reason).toBe("劫云已过境");
    expect(crisisChooseRite(d, "burn", cfg).reason).toBe("劫云已过境");
    expect(crisisAvoid(d).reason).toBe("劫云已过境");
    expect(crisisFace(d, cfg, seqRandom([0])).reason).toBe("劫云已过境");
    expect(JSON.stringify(d)).toBe(before);
    expect(crisisAttention(d)).toBe(false);
    expect(crisisEndingLine(d).value).toBe("未应劫");
    expect(crisisEndingNote(d)).toBe("百年大劫过境，家族未敢应劫。");
  });

  it("筹备过的钱不退：过境后结局落款仍是「未应劫」", () => {
    const d = rich(at(newSave(), 98));
    member(d, { jinjie: 40 });
    crisisChooseRite(d, "array", cfg);
    at(d, 100);
    expect(crisisView(d).passed).toBe(true);
    expect(crisisView(d).rites[0]).toMatchObject({ done: true, reason: "已办过" });
    expect(crisisEndingLine(d).value).toBe("未应劫");
    expect(settleEnding(d, cfg)?.kind).toBe("legacy");
    expect(endingInfoOf(d, cfg)!.lines.find((l) => l.label === "百年大劫")!.value).toBe("未应劫");
  });
});

describe("百年大劫 · 应劫", () => {
  it("成功：全族在世族人各进 N 境（四维按 lz_realm 行累加），声势 +200×档；已故 / 胚胎 / 未入道 / 满级不动", () => {
    const d = rich(at(newSave(), 70));
    const a = member(d, { jinjie: 10 });
    const b = member(d, { jinjie: 20 });
    const c = member(d, { jinjie: 30, exp: 500 });
    const e = member(d, { jinjie: 1 });
    const zero = member(d, { jinjie: 0 });
    const top = member(d, { jinjie: 88 });
    const dead = member(d, { jinjie: 20, death: 1 });
    const embryo = member(d, { jinjie: 0, embryonic: 1 });

    // 满级者在世 → 最高境界 88，境界加成 +30 封顶 → 成功率 50。
    const res = crisisFace(d, cfg, seqRandom([0]));
    expect(res).toMatchObject({ ok: true, success: true, roll: 1, odds: 50, gain: 1, raised: 4 });
    expect(res.fallen).toEqual([]);

    expect(getRole1(d, a)!.jinjie).toBe(11);
    expect(getRole1(d, b)!.jinjie).toBe(21);
    expect(getRole1(d, c)!.jinjie).toBe(31);
    expect(getRole1(d, e)!.jinjie).toBe(2);
    expect(getRole1(d, zero)!.jinjie).toBe(0);
    expect(getRole1(d, top)!.jinjie).toBe(88);
    expect(getRole1(d, dead)!.jinjie).toBe(20);
    expect(getRole1(d, embryo)!.jinjie).toBe(0);

    // 四维 = 原境界行 + 新境界行；修为只扣掉新境界门槛（原有 500 修为保留）。
    expect(dims(d, a)).toEqual({
      att: realmRow(10).att + realmRow(11).att,
      hp: realmRow(10).hp + realmRow(11).hp,
      def: realmRow(10).def + realmRow(11).def,
      speed: realmRow(10).speed + realmRow(11).speed,
    });
    expect(getRole1(d, c)!.exp).toBe(500);
    expect(getRole1(d, a)!.exp).toBe(0);
    expect(getRole3(d, a)!.lsUse).toBe(realmRow(11).use);

    expect(d.shijiaInfo.impetus).toBe(1000 + CRISIS_SUCCESS_IMPETUS * 1);
    expect(d.pmdInfo.jjInfo).toEqual([a, b, c, e]);
    expect(d.base[CRISIS_STAGE_FIELD]).toBe(1);
    expect(d.base[CRISIS_YEAR_FIELD]).toBe(70);
    expect(d.base[CRISIS_GAIN_FIELD]).toBe(1);
    expect(d.base[CRISIS_RAISED_FIELD]).toBe(4);
    expect(d.base[CRISIS_ROLL_FIELD]).toBe(1);
    expect(d.base[CRISIS_ODDS_FIELD]).toBe(50);
    expect(d.base[CRISIS_FALLEN_FIELD]).toEqual([]);
  });

  it("渐盛档成功：各进 2 境；到顶者只进到满级为止", () => {
    const d = rich(at(newSave(), 85));
    const a = member(d, { jinjie: 10 });
    const near = member(d, { jinjie: 87 });
    const res = crisisFace(d, cfg, seqRandom([0]));
    expect(res).toMatchObject({ success: true, gain: 2, raised: 2 });
    expect(getRole1(d, a)!.jinjie).toBe(12);
    expect(dims(d, a).att).toBe(realmRow(10).att + realmRow(11).att + realmRow(12).att);
    expect(getRole1(d, near)!.jinjie).toBe(88);
    expect(d.shijiaInfo.impetus).toBe(1000 + CRISIS_SUCCESS_IMPETUS * 2);
  });

  it("失败：修为最高的 6 人各跌一境（四维按所跌境界行整行扣回、修为清零），声势 −200，其余不动", () => {
    const d = rich(at(newSave(), 85));
    // 建档序 = id 升序：1001(5) 1002(12) 1003(9) 1004(7) 1005(11) 1006(6) 1007(10) 1008(8)
    const ids = [5, 12, 9, 7, 11, 6, 10, 8].map((j) => member(d, { jinjie: j, ming: "境" + j }, { att: realmRow(j).att + 777 }));
    const res = crisisFace(d, cfg, seqRandom([0.999]));
    expect(res).toMatchObject({ ok: true, success: false, roll: 100, gain: 0, raised: 0 });
    // 排序：境界降序、同境 id 升序 → 12、11、10、9、8、7
    expect(res.fallen).toEqual([ids[1], ids[4], ids[6], ids[2], ids[7], ids[3]]);

    const origin = [5, 12, 9, 7, 11, 6, 10, 8];
    for (const id of res.fallen) {
      const idx = ids.indexOf(id);
      const r1 = getRole1(d, id)!;
      expect(r1.jinjie).toBe(origin[idx]! - 1);
      expect(r1.exp).toBe(0);
      // 原四维 = 境界行 + 777；跌一境扣回所跌那一行 → 只剩 777。
      expect(dims(d, id)).toEqual({ att: 777, hp: 0, def: 0, speed: 0 });
      expect(getRole3(d, id)!.lsUse).toBe(realmRow(origin[idx]! - 1).use);
    }
    // 境界最低的两人不动。
    for (const idx of [0, 5]) {
      expect(getRole1(d, ids[idx]!)!.jinjie).toBe(origin[idx]);
      expect(dims(d, ids[idx]!).att).toBe(realmRow(origin[idx]!).att + 777);
    }
    expect(d.shijiaInfo.impetus).toBe(800);
    expect(d.pmdInfo.jjInfo).toEqual([]);
    expect(d.base[CRISIS_STAGE_FIELD]).toBe(2);
    expect(d.base[CRISIS_ROLL_FIELD]).toBe(100);
    expect(d.base[CRISIS_FALLEN_FIELD]).toEqual(res.fallen);
  });

  it("失败边界：满级者跌境后回到正常扣费口径；初入道者（境界 1）不会被跌；声势钳到 0 不为负", () => {
    const d = rich(at(newSave(), 95));
    d.shijiaInfo.impetus = 150;
    const top = member(d, { jinjie: 88 }, {}, { isXl: -1 });
    const low = member(d, { jinjie: 1 });
    const res = crisisFace(d, cfg, seqRandom([0.999]));
    expect(res.success).toBe(false);
    expect(res.fallen).toEqual([top]);
    expect(getRole1(d, top)!.jinjie).toBe(87);
    expect(getRole3(d, top)!.isXl).toBe(1);
    expect(getRole1(d, low)!.jinjie).toBe(1);
    expect(d.shijiaInfo.impetus).toBe(0);
  });

  it("掷骰边界：roll ≤ 成功率算成功，roll = 成功率 + 1 算失败", () => {
    const make = (): SaveData => {
      const d = rich(at(newSave(), 70));
      member(d, { jinjie: 40 }); // 成功率 50
      return d;
    };
    expect(crisisFace(make(), cfg, seqRandom([0.49])).roll).toBe(50);
    expect(crisisFace(make(), cfg, seqRandom([0.49])).success).toBe(true);
    expect(crisisFace(make(), cfg, seqRandom([0.5])).roll).toBe(51);
    expect(crisisFace(make(), cfg, seqRandom([0.5])).success).toBe(false);
  });

  it("只能一次：了结后再应劫 / 避劫 / 操办一律拒绝且不写盘", () => {
    const d = rich(at(newSave(), 70));
    member(d, { jinjie: 30 });
    expect(crisisFace(d, cfg, seqRandom([0])).ok).toBe(true);
    const before = JSON.stringify(d);
    expect(crisisFace(d, cfg, seqRandom([0])).reason).toBe("大劫已了结");
    expect(crisisAvoid(d).reason).toBe("大劫已了结");
    expect(crisisChooseRite(d, "array").reason).toBe("大劫已了结");
    expect(JSON.stringify(d)).toBe(before);
  });

  it("不碰会话 rng：同一存档状态重开得到同一掷骰（不能读档重掷），不同状态掷骰不同", () => {
    const a = rich(at(newSave(), 78));
    member(a, { jinjie: 33 });
    const b = JSON.parse(JSON.stringify(a)) as SaveData;
    expect(crisisSeed(a)).toBe(crisisSeed(b));
    const ra = crisisFace(a, cfg);
    const rb = crisisFace(b, cfg);
    expect(ra.roll).toBe(rb.roll);
    expect(ra.success).toBe(rb.success);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));

    const c = rich(at(newSave(), 79));
    member(c, { jinjie: 33 });
    expect(crisisSeed(c)).not.toBe(crisisSeed(a));
  });
});

describe("百年大劫 · 散财避劫", () => {
  it("扣灵石与仙晶、记为避劫；不掷骰、无天恩、无折损", () => {
    const d = rich(at(newSave(), 72));
    const a = member(d, { jinjie: 30 });
    const res = crisisAvoid(d);
    expect(res.ok).toBe(true);
    expect(d.base.gold).toBe(1e6 - 2000 * CRISIS_AVOID_MONTHS);
    expect(d.base.diamond).toBe(1000 - CRISIS_AVOID_DIAMOND);
    expect(d.base[CRISIS_STAGE_FIELD]).toBe(3);
    expect(d.base[CRISIS_YEAR_FIELD]).toBe(72);
    expect(d.base[CRISIS_ROLL_FIELD]).toBeUndefined();
    expect(getRole1(d, a)!.jinjie).toBe(30);
    expect(d.shijiaInfo.impetus).toBe(1000);
    expect(crisisView(d).canFace).toBe(false);
  });

  it("资源不足：拒绝且不写盘", () => {
    const d = rich(at(newSave(), 72), 1000, 1000, 0);
    d.base.goldAdd = 0;
    const before = JSON.stringify(d);
    const res = crisisAvoid(d);
    expect(res.ok).toBe(false);
    expect(res.reason).toBe("资源不足");
    expect(JSON.stringify(d)).toBe(before);
    expect(crisisView(d).avoidAffordable).toBe(false);
    expect(crisisView(d).avoidReason).toBe("资源不足");
  });
});

describe("百年大劫 · 结局落款与存档兼容", () => {
  it("结局落款四种状态", () => {
    const d = at(newSave(), 100);
    member(d, { jinjie: 30 });
    expect(crisisEndingLine(d)).toEqual({ label: "百年大劫", value: "未应劫" });
    expect(crisisEndingNote(d)).toBe("百年大劫过境，家族未敢应劫。");

    const ok = rich(at(newSave(), 82));
    member(ok, { jinjie: 30 });
    member(ok, { jinjie: 20 });
    crisisFace(ok, cfg, seqRandom([0]));
    at(ok, 100);
    expect(crisisEndingLine(ok).value).toBe("第 82 年渡劫成功，2 人各进 2 境");
    expect(crisisEndingNote(ok)).toBe("第 82 年百年大劫，族人齐心渡劫成功，各进 2 境。");

    const bad = rich(at(newSave(), 82));
    member(bad, { jinjie: 30 });
    crisisFace(bad, cfg, seqRandom([0.999]));
    at(bad, 100);
    expect(crisisEndingLine(bad).value).toBe("第 82 年渡劫失败，1 人各跌一境");
    expect(crisisEndingNote(bad)).toBe("第 82 年百年大劫，渡劫未成，几位护法修为倒退。");

    const avoid = rich(at(newSave(), 75));
    member(avoid, { jinjie: 30 });
    crisisAvoid(avoid);
    at(avoid, 100);
    expect(crisisEndingLine(avoid).value).toBe("第 75 年散财避劫，全族无恙");
    expect(crisisEndingNote(avoid)).toBe("第 75 年百年大劫，家族散财避劫，平安无事。");
  });

  it("传承结局：kind 与触发条件不变，追加「百年大劫」一行与一句正文；旧存档落款「未应劫」", () => {
    const d = at(newSave(), 100);
    member(d, { jinjie: 30 });
    expect(settleEnding(d, cfg)?.kind).toBe("legacy");
    expect(d.base.endingLegacy).toBe(100);
    const info = endingInfoOf(d, cfg)!;
    expect(info.kind).toBe("legacy");
    // 第 4 批 R20：末尾再追加「家族志向」一行（未定志落款「未立志」）。
    expect(info.lines.map((l) => l.label)).toEqual(["家族年数", "在世族人", "最高境界", "当前年份", "百年大劫", "家族志向"]);
    expect(info.lines[4]!.value).toBe("未应劫");
    expect(info.lines[5]!.value).toBe("未立志");
    expect(info.body).toContain("百年大劫过境，家族未敢应劫。");
    // 已达成后再结算不再重复触发。
    expect(settleEnding(d, cfg)).toBeNull();
  });

  it("灭族结局：没应过劫不写大劫行，应过劫才写", () => {
    const plain = at(newSave(), 30);
    member(plain, { jinjie: 5, death: 1 });
    expect(settleEnding(plain, cfg)?.kind).toBe("extinct");
    expect(endingInfoOf(plain, cfg)!.lines.some((l) => l.label === "百年大劫")).toBe(false);

    const faced = rich(at(newSave(), 72));
    member(faced, { jinjie: 30, death: 1 });
    crisisAvoid(faced);
    at(faced, 80);
    expect(settleEnding(faced, cfg)?.kind).toBe("extinct");
    expect(endingInfoOf(faced, cfg)!.lines.some((l) => l.label === "百年大劫" && l.value.includes("散财避劫"))).toBe(true);
  });

  it("不新增顶层键：仍是 43 个分键，大劫状态只在 base 分键内；JSON 往返后视图一致", () => {
    const d = rich(at(newSave(), 70));
    member(d, { jinjie: 30 });
    const keys = Object.keys(d).sort();
    expect(keys.length).toBe(43);
    expect(d.base[CRISIS_STAGE_FIELD]).toBeUndefined();
    crisisChooseRite(d, "pill");
    crisisFace(d, cfg, seqRandom([0]));
    expect(Object.keys(d).sort()).toEqual(keys);
    const round = JSON.parse(JSON.stringify(d)) as SaveData;
    expect(crisisView(round)).toEqual(crisisView(d));
  });
});

describe("百年大劫 · 入口、红点与待办（纯读接线）", () => {
  it("页签门槛：第 70 年 1 月（829 月）前隐藏，之后与家族域其它页签并列", () => {
    const desc = windows[0] as WindowDescriptor;
    expect(desc.id).toBe(CRISIS_WINDOW_ID);
    expect(CRISIS_MIN_MONTHS).toBe(totalMonths(CRISIS_OPEN_YEAR, 1));
    expect(CRISIS_MIN_MONTHS).toBe(829);
    const entry = desc.entry!;
    expect(entryAvailability(entry, 828, cfg).visible).toBe(false);
    expect(entryAvailability(entry, 829, cfg)).toMatchObject({ visible: true, locked: false });

    const family = DOMAINS.find((d) => d.key === "family")!;
    expect(family.windowIds).toContain(CRISIS_WINDOW_ID);
    const map = new Map<string, WindowDescriptor>([[desc.id, desc]]);
    const before = resolveDomainEntries(family, map, 828, cfg).find((e) => e.windowId === CRISIS_WINDOW_ID)!;
    const after = resolveDomainEntries(family, map, 829, cfg).find((e) => e.windowId === CRISIS_WINDOW_ID)!;
    expect(before.visible).toBe(false);
    expect(after.visible).toBe(true);
    expect(after.label).toBe("大劫");
  });

  it("红点：每档劫势头 5 年与最后一年未了结时亮（家族域 + 大劫页签 + 待办入口），了结、过了提醒窗口或过境即灭", () => {
    const deps = depsWith(7);
    const pending = rich(at(newSave(), 72));
    member(pending, { jinjie: 30 });
    const counts = computeBadges(pending, deps);
    expect(counts.crisis).toBe(1);
    expect(counts.family).toBe(1);
    expect(counts.total).toBe(counts.welfare + counts.family + counts.cultivation + counts.industry + counts.vault + counts.world);
    expect(badgeForWindow(CRISIS_WINDOW_ID, counts)).toBe(1);
    expect(badgeForDomain("family", counts)).toBe(1);
    expect(todoItems(counts).some((t) => t.key === "crisis" && t.windowId === CRISIS_WINDOW_ID)).toBe(true);

    const at_ = (year: number): number => computeBadges(at(pending, year), deps).crisis;
    expect(computeBadges(at(newSave(), 69), deps).crisis).toBe(0);
    expect(at_(CRISIS_OPEN_YEAR + CRISIS_ATTENTION_YEARS)).toBe(0); // 75：初显档提醒窗口已过
    expect(at_(79)).toBe(0);
    expect(at_(80)).toBe(1); // 渐盛档头 5 年
    expect(at_(85)).toBe(0);
    expect(at_(90)).toBe(1); // 滔天档头 5 年
    expect(at_(95)).toBe(0);
    expect(at_(99)).toBe(1); // 最后一年
    expect(at_(CRISIS_CLOSE_YEAR)).toBe(0); // 劫云过境
    crisisAvoid(pending);
    expect(computeBadges(pending, deps).crisis).toBe(0);
    expect(computeBadges(pending, deps).family).toBe(0);
  });
});

describe("CrisisWindow（jsdom 真挂载）", () => {
  it("第 70 年前：只给「大劫未至」锁定态，没有任何可点的动作", () => {
    const d = rich(at(newSave(), 40));
    member(d, { jinjie: 20 });
    const { host, root } = render(createElement(CrisisWindow, { ctx: uiCtx(d) }));
    try {
      expect(textOf(host, "crisis-window")).toContain("大劫未至");
      expect(host.querySelector('[data-testid="crisis-face"]')).toBeNull();
      expect(host.querySelector('[data-testid="crisis-avoid"]')).toBeNull();
      expect(host.querySelector('[data-testid^="crisis-rite-btn-"]')).toBeNull();
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("第 70 年：劫势三档（当前档描金）、成功率构成、四项筹备、抉择与底部按钮齐备", () => {
    const d = rich(at(newSave(), 70));
    member(d, { jinjie: 40, ming: "高" });
    member(d, { jinjie: 20, ming: "低" });
    const { host, root } = render(createElement(CrisisWindow, { ctx: uiCtx(d) }));
    try {
      const tiers = [...host.querySelectorAll(".wx-crisis-tier")];
      expect(tiers.length).toBe(3);
      expect(tiers.map((t) => t.getAttribute("data-now"))).toEqual(["true", null, null]);
      expect(textOf(host, "crisis-tier")).toContain("初显");
      expect(textOf(host, "crisis-tier")).toContain("70–79 年");
      expect(textOf(host, "crisis-tier")).toContain("距百年之期还有 30 年");
      expect(textOf(host, "crisis-stats")).toContain("50%");
      expect(textOf(host, "crisis-stats")).toContain("道基七层"); // 境界 40 的名字，不裸露编号
      expect(textOf(host, "crisis-stats")).toContain("凝元八层"); // 劫势基准 30
      expect(textOf(host, "crisis-odds-breakdown")).toContain("+30%");
      expect(textOf(host, "crisis-odds-breakdown")).toContain("已办 0 / 4 项");
      expect(host.querySelectorAll(".wx-crisis-rite").length).toBe(4);
      expect(host.querySelectorAll('[data-testid^="crisis-rite-btn-"]').length).toBe(4);
      // 焚修一行直接写明代价：谁会跌、跌到哪。
      expect(textOf(host, "crisis-rite-burn")).toContain("代价：王高、王低 各跌一境");
      expect(textOf(host, "crisis-rite-burn")).toContain("道基七层 → 道基六层");
      expect(textOf(host, "crisis-choice")).toContain("全族 2 人各进 1 境，声势 +200");
      expect(textOf(host, "crisis-choice")).toContain("修为最高的 2 人各跌一境，声势 −200");
      expect(textOf(host, "crisis-choice")).toContain("第 100 年劫云过境");
      expect(host.querySelector('[data-testid="crisis-face"]')).not.toBeNull();
      expect(host.querySelector('[data-testid="crisis-avoid"]')).not.toBeNull();
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("资源不足：操办与避劫按钮禁用并写明原因；焚修不花资源，仍可点", () => {
    const d = rich(at(newSave(), 70), 100, 10, 100);
    member(d, { jinjie: 30 });
    const { host, root } = render(createElement(CrisisWindow, { ctx: uiCtx(d) }));
    try {
      for (const id of ["array", "pill", "heaven"]) {
        const btn = host.querySelector('[data-testid="crisis-rite-btn-' + id + '"]') as HTMLButtonElement;
        expect(btn.disabled).toBe(true);
        expect(textOf(host, "crisis-rite-btn-" + id + "-reason")).toBe("资源不足");
      }
      const burn = host.querySelector('[data-testid="crisis-rite-btn-burn"]') as HTMLButtonElement;
      expect(burn.disabled).toBe(false);
      const avoid = host.querySelector('[data-testid="crisis-avoid"]') as HTMLButtonElement;
      expect(avoid.disabled).toBe(true);
      expect(textOf(host, "crisis-avoid-reason")).toBe("资源不足");
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("操办：先弹确认（确认前不扣费），确认后扣费、标「已办」、成功率 +12；取消则什么都不变", async () => {
    const d = rich(at(newSave(), 70));
    member(d, { jinjie: 30 });
    const { host, root } = render(createElement(CrisisWindow, { ctx: uiCtx(d) }));
    try {
      // 取消：什么都不变。
      const snapshot = JSON.stringify(d);
      await clickAsync(host, "crisis-rite-btn-array");
      expect(getPendingConfirm()?.title).toContain("加固护山大阵");
      expect(getPendingConfirm()?.body).toContain("渡劫成功率 +12%");
      expect(JSON.stringify(d)).toBe(snapshot);
      await answer(false);
      expect(JSON.stringify(d)).toBe(snapshot);
      expect(getToasts().length).toBe(0);

      // 确认：扣费并落盘。
      await clickAsync(host, "crisis-rite-btn-array");
      await answer(true);
      expect(d.base.gold).toBe(1e6 - 2000 * CRISIS_ARRAY_MONTHS);
      expect(host.querySelector('[data-testid="crisis-rite-array"]')?.getAttribute("data-done")).toBe("true");
      expect(textOf(host, "crisis-rite-array")).toContain("已办");
      const btn = host.querySelector('[data-testid="crisis-rite-btn-array"]') as HTMLButtonElement;
      expect(btn.disabled).toBe(true);
      expect(textOf(host, "crisis-rite-btn-array-reason")).toBe("已办过");
      expect(textOf(host, "crisis-stats")).toContain("32%");
      expect(getToasts().some((t) => t.kind === "success" && t.message.includes("渡劫成功率升至 32%"))).toBe(true);
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("应劫：确认框写明成功率与两种后果；确认后出结果卡（成功），动作按钮收起、筹备全部禁用", async () => {
    const d = rich(at(newSave(), 70));
    const a = member(d, { jinjie: 40 });
    member(d, { jinjie: 20 });
    d.base.day = dayForOutcome(d, true);
    // 窗口走自带确定性种子：先用同状态副本算出应得结果。
    const probe = JSON.parse(JSON.stringify(d)) as SaveData;
    const expected = crisisFace(probe, cfg);
    expect(expected.success).toBe(true);

    const { host, root } = render(createElement(CrisisWindow, { ctx: uiCtx(d) }));
    try {
      const before = JSON.stringify(d);
      await clickAsync(host, "crisis-face");
      const opts = getPendingConfirm()!;
      expect(opts.title).toBe("现在应劫？");
      expect(opts.danger).toBe(true);
      expect(opts.body).toContain("成功率 " + expected.odds + "%");
      expect(opts.body).toContain("全族 2 人各进 1 境、声势 +200");
      expect(opts.body).toContain("修为最高的 2 人各跌一境、声势 −200");
      expect(JSON.stringify(d)).toBe(before);
      await answer(true);

      expect(textOf(host, "crisis-result-title")).toBe("渡劫成功");
      expect(textOf(host, "crisis-result-main")).toBe("全族 2 人各进 1 境");
      expect(textOf(host, "crisis-result")).toContain("掷骰 " + expected.roll + " ≤ 成功率 " + expected.odds + "%");
      expect(host.querySelector('[data-testid="crisis-face"]')).toBeNull();
      expect(host.querySelector('[data-testid="crisis-avoid"]')).toBeNull();
      expect(host.querySelector('[data-testid="crisis-tier"]')).toBeNull();
      expect(getRole1(d, a)!.jinjie).toBe(41);
      expect(getToasts().some((t) => t.kind === "success" && t.message.includes("渡劫成功"))).toBe(true);
      const riteBtn = host.querySelector('[data-testid="crisis-rite-btn-array"]') as HTMLButtonElement;
      expect(riteBtn.disabled).toBe(true);
      expect(textOf(host, "crisis-rite-btn-array-reason")).toBe("大劫已了结");
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("应劫失败：结果卡列出折损者姓名，给 error toast", async () => {
    const d = rich(at(newSave(), 85));
    const hi = member(d, { jinjie: 30, ming: "高" });
    const mid = member(d, { jinjie: 20, ming: "中" });
    member(d, { jinjie: 10, ming: "低" });
    d.base.day = dayForOutcome(d, false);
    const probe = JSON.parse(JSON.stringify(d)) as SaveData;
    const expected = crisisFace(probe, cfg);
    expect(expected.success).toBe(false);

    const { host, root } = render(createElement(CrisisWindow, { ctx: uiCtx(d) }));
    try {
      await clickAsync(host, "crisis-face");
      await answer(true);
      expect(textOf(host, "crisis-result-title")).toBe("渡劫失败");
      expect(textOf(host, "crisis-result-main")).toBe("3 位护法各跌一境");
      const names = [...host.querySelectorAll('[data-testid="crisis-fallen"] .wx-tag')].map((t) => t.textContent);
      expect(names).toEqual(["王高", "王中", "王低"]);
      expect(textOf(host, "crisis-result")).toContain("掷骰 " + expected.roll + " > 成功率 " + expected.odds + "%");
      expect(getRole1(d, hi)!.jinjie).toBe(29);
      expect(getRole1(d, mid)!.jinjie).toBe(19);      expect(getToasts().some((t) => t.kind === "error" && t.message.includes("渡劫失败"))).toBe(true);
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("散财避劫：确认后扣灵石与仙晶，出「散财避劫」结果卡", async () => {
    const d = rich(at(newSave(), 72));
    member(d, { jinjie: 30 });
    const { host, root } = render(createElement(CrisisWindow, { ctx: uiCtx(d) }));
    try {
      await clickAsync(host, "crisis-avoid");
      expect(getPendingConfirm()?.body).toContain("不掷骰、无天恩、无折损");
      expect(d.base.gold).toBe(1e6);
      await answer(true);
      expect(d.base.gold).toBe(1e6 - 2000 * CRISIS_AVOID_MONTHS);
      expect(d.base.diamond).toBe(1000 - CRISIS_AVOID_DIAMOND);
      expect(textOf(host, "crisis-result-title")).toBe("散财避劫");
      expect(textOf(host, "crisis-result")).toContain("第 72 年");
      expect(host.querySelector('[data-testid="crisis-face"]')).toBeNull();
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("焚修：确认框先列出三位老祖的姓名与境界变化，确认后各跌一境、标「已办」；取消则什么都不变", async () => {
    const d = rich(at(newSave(), 70));
    const ids = [30, 34, 34, 34, 20].map((j) => member(d, { jinjie: j, ming: "境" + j }));
    const { host, root } = render(createElement(CrisisWindow, { ctx: uiCtx(d) }));
    try {
      const snapshot = JSON.stringify(d);
      expect(textOf(host, "crisis-rite-burn")).toContain("王境34");
      await clickAsync(host, "crisis-rite-btn-burn");
      const opts = getPendingConfirm()!;
      expect(opts.title).toBe("焚修护道？");
      expect(opts.danger).toBe(true);
      expect(opts.body).toContain("王境34");
      expect(opts.body).toContain("各跌一境、当前修为清零，不可恢复");
      expect(opts.body).toContain("渡劫成功率 +12%");
      expect(opts.body).toContain("境界加成 +12% → +9%");
      expect(opts.confirmLabel).toBe("焚修");
      expect(JSON.stringify(d)).toBe(snapshot);
      await answer(false);
      expect(JSON.stringify(d)).toBe(snapshot);

      await clickAsync(host, "crisis-rite-btn-burn");
      await answer(true);
      for (const id of ids.slice(1, 4)) expect(getRole1(d, id)!.jinjie).toBe(33);
      expect(getRole1(d, ids[0]!)!.jinjie).toBe(30);
      expect(d.base.gold).toBe(1e6);
      expect(host.querySelector('[data-testid="crisis-rite-burn"]')?.getAttribute("data-done")).toBe("true");
      expect(textOf(host, "crisis-stats")).toContain("41%");
      expect(getToasts().some((t) => t.kind === "success" && t.message.includes("3 位老祖各跌一境"))).toBe(true);
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("第 100 年：只给「劫云已过境」，没有任何可点的动作", () => {
    const d = rich(at(newSave(), 100));
    member(d, { jinjie: 40 });
    const { host, root } = render(createElement(CrisisWindow, { ctx: uiCtx(d) }));
    try {
      expect(textOf(host, "crisis-passed")).toContain("劫云已过境");
      expect(textOf(host, "crisis-passed")).toContain("家族未敢应劫");
      expect(host.querySelector('[data-testid="crisis-face"]')).toBeNull();
      expect(host.querySelector('[data-testid="crisis-avoid"]')).toBeNull();
      expect(host.querySelector('[data-testid="crisis-tier"]')).toBeNull();
      expect(host.querySelector('[data-testid="crisis-choice"]')).toBeNull();
      for (const b of host.querySelectorAll('button[data-testid^="crisis-rite-btn-"]')) {
        expect((b as HTMLButtonElement).disabled).toBe(true);
      }
      expect(textOf(host, "crisis-rite-btn-array-reason")).toBe("劫云已过境");
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });
});
