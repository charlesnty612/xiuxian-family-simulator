/**
 * 家族目标（阶段目标 + 传承进度）回归：
 * - familyGoals 五阶段判定与顺序（立族安家→开枝散叶→小有名气→一方望族→百年世家）、当前要求进度、
 *   距百年传承年数、全达成/灭族/胚胎不误判；
 * - 目标面板真渲染进待办汇总窗与家族编年史窗（renderToString）。
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { consumeGoalMilestones, familyGoals } from "../../src/core/goals.js";
import { LEGACY_END_YEAR } from "../../src/core/endings.js";
import { MemoryStorage } from "../../src/core/index.js";
import { GameSession } from "../../src/app/GameSession.js";
import { clearFeed, listFeed } from "../../src/ui/shell/feedStore.js";
import { TodoWindow } from "../../src/ui/windows/TodoWindow.js";
import { ChronicleWindow } from "../../src/ui/windows/ChronicleWindow.js";
import { GoalPanel } from "../../src/ui/windows/GoalPanel.js";
import type { SaveData } from "../../src/core/types.js";
import { addMember, newSave } from "./fixture-helpers.js";

function addAlive(data: SaveData, over: Record<string, unknown> = {}): number {
  return addMember(data, { xing: "承", ming: "人", stamp: 1, embryonic: 0, death: 0, age: 20, jinjie: 1, tianz: 80, ...over } as never);
}

function fillMembers(data: SaveData, n: number, topJinjie: number): void {
  for (let i = 0; i < n; i++) {
    addAlive(data, { ming: "人" + i, jinjie: i === 0 ? topJinjie : 1 });
  }
}

function ctxOf(data: SaveData) {
  return {
    data,
    mutate: (fn: () => void) => fn(),
    close: () => {},
    open: () => {},
    payload: undefined,
    refresh: () => {},
  };
}

describe("familyGoals 阶段判定", () => {
  it("只有 1 人第 1 年：当前阶段为立族安家，进度 1 / 5，距百年传承 99 年", () => {
    const data = newSave();
    addAlive(data);
    const g = familyGoals(data);
    expect(g.current?.id).toBe("settle");
    expect(g.doneCount).toBe(0);
    expect(g.steps.map((s) => s.id)).toEqual(["settle", "grow", "renown", "clan", "legacy"]);
    expect(g.steps[0]!.requirements[0]).toMatchObject({ label: "在世族人", cur: 1, need: 5, done: false });
    expect(g.yearsToLegacy).toBe(LEGACY_END_YEAR - 1);
    expect(g.legacyReached).toBe(false);
    expect(g.extinct).toBe(false);
  });

  it("5 人：立族安家达成，进入开枝散叶", () => {
    const data = newSave();
    fillMembers(data, 5, 1);
    const g = familyGoals(data);
    expect(g.doneCount).toBe(1);
    expect(g.steps[0]!.done).toBe(true);
    expect(g.current?.id).toBe("grow");
  });

  it("10 人且最高 10 境：开枝散叶达成，进入小有名气", () => {
    const data = newSave();
    fillMembers(data, 10, 10);
    const g = familyGoals(data);
    expect(g.current?.id).toBe("renown");
    expect(g.doneCount).toBe(2);
  });

  it("20 人 + 20 境 + 第 30 年：小有名气达成，进入一方望族", () => {
    const data = newSave();
    fillMembers(data, 20, 20);
    data.base.year = 30;
    const g = familyGoals(data);
    expect(g.current?.id).toBe("clan");
    expect(g.doneCount).toBe(3);
  });

  it("39 人 + 40 境 + 第 50 年：一方望族达成，进入百年世家（50 / 100）", () => {
    const data = newSave();
    fillMembers(data, 39, 40);
    data.base.year = 50;
    const g = familyGoals(data);
    expect(g.current?.id).toBe("legacy");
    expect(g.doneCount).toBe(4);
    expect(g.current?.requirements[0]).toMatchObject({ label: "家族纪年", cur: 50, need: LEGACY_END_YEAR, done: false });
    expect(g.yearsToLegacy).toBe(50);
  });

  it("人丁满编、40 境且立族满 100 年：全部达成，当前阶段为 null，传承达成", () => {
    const data = newSave();
    fillMembers(data, 39, 40);
    data.base.year = LEGACY_END_YEAR;
    const g = familyGoals(data);
    expect(g.current).toBeNull();
    expect(g.doneCount).toBe(5);
    expect(g.legacyReached).toBe(true);
    expect(g.yearsToLegacy).toBe(0);
  });

  it("全族故去且无胚胎：灭族，当前阶段与传承进度暂停", () => {
    const data = newSave();
    const id = addAlive(data);
    data.roleInfo1.objs[String(id)]!.death = 1;
    const g = familyGoals(data);
    expect(g.extinct).toBe(true);
    expect(g.current).toBeNull();
  });

  it("仅剩胚胎（无在世成员但有胚胎）：不算灭族，目标继续", () => {
    const data = newSave();
    const kid = addAlive(data, { embryonic: 1 });
    (data.embryonicRole.objs as Record<string, { id: number; day: number }>)[String(kid)] = { id: kid, day: 300 };
    const g = familyGoals(data);
    expect(g.extinct).toBe(false);
    expect(g.current?.id).toBe("settle");
    expect(g.current?.requirements[0]).toMatchObject({ cur: 0, need: 5, done: false });
  });
});

describe("目标面板渲染与接入窗口", () => {
  it("TodoWindow 顶部含「家族目标」区与目标面板", () => {
    const data = newSave();
    addAlive(data);
    const html = renderToStaticMarkup(createElement(TodoWindow, { ctx: ctxOf(data) }));
    expect(html).toContain("家族目标");
    expect(html).toContain('data-testid="goal-panel"');
    expect(html).toContain('data-current="settle"');
    expect(html).toContain("当前阶段：立族安家");
    expect(html).toContain("1 / 5");
    expect(html).toContain("距百年传承还剩 " + (LEGACY_END_YEAR - 1) + " 年");
  });

  it("ChronicleWindow 含目标面板；全达成时显示「全部阶段目标达成」", () => {
    const data = newSave();
    fillMembers(data, 39, 40);
    data.base.year = LEGACY_END_YEAR;
    const html = renderToStaticMarkup(createElement(ChronicleWindow, { ctx: ctxOf(data) }));
    expect(html).toContain('data-testid="goal-panel"');
    expect(html).toContain("全部阶段目标达成");
    expect(html).toContain("传承结局");
  });

  it("GoalPanel：灭族显示暂停提示而不是阶段列表", () => {
    const data = newSave();
    const id = addAlive(data);
    data.roleInfo1.objs[String(id)]!.death = 1;
    const html = renderToStaticMarkup(createElement(GoalPanel, { data }));
    expect(html).toContain('data-testid="goal-extinct"');
    expect(html).toContain("家族已灭族");
    expect(html).not.toContain('data-testid="goal-steps"');
  });
});

describe("阶段达成播报（consumeGoalMilestones）", () => {
  it("首次见到无标记档：只记基线不播报（避免老档刷出一串已达成）", () => {
    const data = newSave();
    fillMembers(data, 5, 1);
    expect(consumeGoalMilestones(data)).toEqual([]);
    expect(data.base.goalStage).toBe(1);
    expect(consumeGoalMilestones(data)).toEqual([]);
  });

  it("标记 0 到 5 人：返回「立族安家」并推进标记，再调不重复", () => {
    const data = newSave();
    fillMembers(data, 5, 1);
    data.base.goalStage = 0;
    const got = consumeGoalMilestones(data);
    expect(got.map((s) => s.id)).toEqual(["settle"]);
    expect(data.base.goalStage).toBe(1);
    expect(consumeGoalMilestones(data)).toEqual([]);
  });

  it("跨多阶：标记 1 直接到 4 阶时返回中间三段", () => {
    const data = newSave();
    fillMembers(data, 39, 40);
    data.base.year = 30;
    data.base.goalStage = 1;
    const got = consumeGoalMilestones(data);
    expect(got.map((s) => s.id)).toEqual(["grow", "renown", "clan"]);
    expect(data.base.goalStage).toBe(4);
  });

  it("GameSession 跨日：新阶段写一条主屏动态（金调、可点开待办汇总）", () => {
    clearFeed();
    const session = new GameSession({ storage: new MemoryStorage() });
    session.newGame();
    session.start();
    for (let i = 0; i < 5; i++) addAlive(session.data, { ming: "人" + i });
    session.data.base.goalStage = 0;
    session.advanceDays(1);
    const hit = listFeed().find((f) => f.text.includes("家族进入新阶段「立族安家」"));
    expect(hit).toBeTruthy();
    expect(hit?.tone).toBe("gold");
    expect(hit?.windowId).toBe("shell.todo");
    expect(Number(session.data.base.goalStage)).toBe(1);
    // 次日不重复播报
    const before = listFeed().filter((f) => f.text.includes("家族进入新阶段")).length;
    session.advanceDays(1);
    expect(listFeed().filter((f) => f.text.includes("家族进入新阶段")).length).toBe(before);
    clearFeed();
    session.stopAutosave();
  });
});
