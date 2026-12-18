import { describe, expect, it } from "vitest";
import {
  badgeForDomain,
  badgeForWindow,
  computeBadges,
  estateFreeSlots,
  estateTodoSlots,
  todoItems,
} from "../../src/ui/shell/badges.js";
import { planTodoActions, runTodoAction } from "../../src/ui/shell/todoActions.js";
import { addMember, depsWith, newSave } from "./fixture-helpers.js";

/**
 * 产业空岗待办口径：只按尚未派出的可派候选计数（空岗按候选人数截断），
 * 现有人口全部派出 / 无可派候选时不再提示红点与待办。
 */
describe("待办：产业空岗按可派候选计数", () => {
  it("空岗多于候选时按候选截断；一键派工后候选耗尽归零且不再进待办", () => {
    const data = newSave();
    addMember(data, { stamp: 1, xing: "甲", ming: "一" });
    addMember(data, { stamp: 1, xing: "乙", ming: "二" });
    addMember(data, { stamp: 1, xing: "丙", ming: "三" });
    data.chanyInfo.objs["101"] = { id: 101, count: 1, lock: [0, 0, 0, 0], add: 0 };
    const deps = depsWith();

    expect(estateFreeSlots(data)).toBe(4);
    expect(estateTodoSlots(data)).toBe(3);
    const counts = computeBadges(data, deps);
    expect(counts.estateFree).toBe(3);
    expect(badgeForWindow("economy.estate", counts)).toBe(3);
    expect(badgeForDomain("industry", counts)).toBeGreaterThanOrEqual(3);
    expect(todoItems(counts).find((t) => t.key === "estate")?.count).toBe(3);
    expect(planTodoActions(data, deps).find((p) => p.key === "estate")?.count).toBe(3);

    const res = runTodoAction(data, deps, "estate");
    expect(res.ok).toBe(true);
    expect(res.details.join("\n")).toContain("补上 3 个空岗");
    expect(estateFreeSlots(data)).toBe(1);
    expect(estateTodoSlots(data)).toBe(0);

    const after = computeBadges(data, deps);
    expect(after.estateFree).toBe(0);
    expect(badgeForWindow("economy.estate", after)).toBe(0);
    expect(todoItems(after).some((t) => t.key === "estate")).toBe(false);
    expect(planTodoActions(data, deps).some((p) => p.key === "estate")).toBe(false);
    const again = runTodoAction(data, deps, "estate");
    expect(again.ok).toBe(false);
    expect(again.text).toContain("空闲岗位");
  });

  it("现有人口已全部派出（候选为 0）时，即使还有空岗也不计红点与待办", () => {
    const data = newSave();
    const assigned = addMember(data, { stamp: 1, xing: "丁", ming: "四" });
    data.chanyInfo.objs["101"] = { id: 101, count: 1, lock: [assigned, 0, 0], add: 0 };
    data.chanyInfo.rolelock = [assigned];
    const deps = depsWith();

    expect(estateFreeSlots(data)).toBe(2);
    expect(estateTodoSlots(data)).toBe(0);
    const counts = computeBadges(data, deps);
    expect(counts.estateFree).toBe(0);
    expect(badgeForWindow("economy.estate", counts)).toBe(0);
    expect(todoItems(counts).some((t) => t.key === "estate")).toBe(false);
    expect(planTodoActions(data, deps).some((p) => p.key === "estate")).toBe(false);
    const res = runTodoAction(data, deps, "estate");
    expect(res.ok).toBe(false);
    expect(res.text).toContain("空闲岗位");
  });

  it("未觉醒印记 / 胚胎 / 已故不算可派候选，空岗不提示待办", () => {
    const data = newSave();
    addMember(data, { stamp: 0, xing: "未", ming: "觉" });
    addMember(data, { stamp: 1, xing: "胚", ming: "胎", embryonic: 1 });
    addMember(data, { stamp: 1, xing: "已", ming: "故", death: 1 });
    data.chanyInfo.objs["101"] = { id: 101, count: 1, lock: [0, 0], add: 0 };
    const deps = depsWith();

    expect(estateFreeSlots(data)).toBe(2);
    expect(estateTodoSlots(data)).toBe(0);
    expect(computeBadges(data, deps).estateFree).toBe(0);
    expect(planTodoActions(data, deps).some((p) => p.key === "estate")).toBe(false);
  });

  it("候选多于空岗时按空岗数计（未解锁槽位不算）", () => {
    const data = newSave();
    addMember(data, { stamp: 1, xing: "戊", ming: "五" });
    addMember(data, { stamp: 1, xing: "己", ming: "六" });
    addMember(data, { stamp: 1, xing: "庚", ming: "七" });
    data.chanyInfo.objs["101"] = { id: 101, count: 1, lock: [0, -1], add: 0 };
    const deps = depsWith();

    expect(estateFreeSlots(data)).toBe(1);
    expect(estateTodoSlots(data)).toBe(1);
    expect(computeBadges(data, deps).estateFree).toBe(1);
    expect(planTodoActions(data, deps).find((p) => p.key === "estate")?.count).toBe(1);
  });
});
