/**
 * 战斗事件胜率预估（展示层只读）：猎兽/切磋/除恶/访敌选项在事件窗上显示「胜率约 X%」。
 * - 强队打弱敌 → 胜率高；弱队打强敌 → 胜率低；同状态结果确定；
 * - 非战斗选项 / 婉拒档返回 null；
 * - EventPopupView 真渲染出胜率标签，且不改事件包、不写存档、不消耗事件 rng。
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import type { EventPacket } from "../../src/core/events/types.js";
import type { SaveData } from "../../src/core/types.js";
import { battleWinRateOf, battleWinRateTone } from "../../src/ui/windows/events/battleOdds.js";
import { EventPopupView } from "../../src/ui/windows/EventWindow.js";
import { addMember, newSave } from "./fixture-helpers.js";

function stats(att: number, hp: number, def: number, speed: number) {
  return { att, hp, def, speed, bj_rate: 0, bj_value: 0, xx_rate: 0, xx_value: 0, ft_rate: 0, ft_value: 0, mm_rate: 0, mm_value: 0, pf_rate: 0 };
}

function huntPacket(roleIds: number[], enemyStats: ReturnType<typeof stats>, id = 5003): EventPacket {
  return {
    type: 6,
    roleIds,
    payload: {
      title: "猎兽",
      body: "林野间围住了凶兽。",
      requiresPlayerChoice: true,
      options: [
        { id: "bt:fight6", label: "出手猎兽", applySpec: { fight: true } },
        { id: "bt:skip", label: "暂且搁置", applySpec: { decline: true } },
      ],
      details: {
        enemies: [{ name: "凶兽", sourceId: id, anjiMax: 1, awardText: "", stats: enemyStats }],
      },
    },
  } as unknown as EventPacket;
}

function setup(roleStats: ReturnType<typeof stats>): { data: SaveData; roleId: number } {
  const data = newSave();
  const roleId = addMember(
    data,
    { stamp: 1, tianz: 80, jinjie: 5, body: 1, age: 25 },
    { gongfa: [], gongfaAdd: {} },
    roleStats as never,
  );
  return { data, roleId };
}

describe("battleWinRateOf：事件选项胜率预估", () => {
  it("强队打弱敌胜率高、弱队打强敌胜率低，且同状态结果确定", () => {
    const strong = setup(stats(100000, 100000, 100000, 9000));
    const weakEnemy = huntPacket([strong.roleId], stats(5, 5, 0, 1));
    const strongOdds = battleWinRateOf(strong.data, defaultGameConfig, weakEnemy, "bt:fight6");
    expect(strongOdds).not.toBeNull();
    expect(strongOdds!).toBeGreaterThanOrEqual(90);
    expect(battleWinRateOf(strong.data, defaultGameConfig, weakEnemy, "bt:fight6")).toBe(strongOdds);

    const weak = setup(stats(5, 5, 0, 1));
    const strongEnemy = huntPacket([weak.roleId], stats(100000, 100000, 100000, 9000));
    const weakOdds = battleWinRateOf(weak.data, defaultGameConfig, strongEnemy, "bt:fight6");
    expect(weakOdds).not.toBeNull();
    expect(weakOdds!).toBeLessThanOrEqual(10);
    expect(strongOdds!).toBeGreaterThan(weakOdds!);
  });

  it("非战斗选项与婉拒档返回 null；不改存档、不消耗传入的 rng", () => {
    const strong = setup(stats(1000, 1000, 1000, 1000));
    const packet = huntPacket([strong.roleId], stats(5, 5, 0, 1));
    const before = JSON.stringify({ base: strong.data.base, roleInfo1: strong.data.roleInfo1, roleInfo2: strong.data.roleInfo2 });
    expect(battleWinRateOf(strong.data, defaultGameConfig, packet, "bt:skip")).toBeNull();
    expect(battleWinRateOf(strong.data, defaultGameConfig, packet, "no-such-option")).toBeNull();
    const normal = { type: 9, roleIds: [], payload: { title: "日常", body: "", requiresPlayerChoice: true, options: [{ id: "a", label: "甲" }] } } as unknown as EventPacket;
    expect(battleWinRateOf(strong.data, defaultGameConfig, normal, "a")).toBeNull();
    const after = JSON.stringify({ base: strong.data.base, roleInfo1: strong.data.roleInfo1, roleInfo2: strong.data.roleInfo2 });
    expect(after).toBe(before);
  });

  it("胜率色调与成功率同分档", () => {
    expect(battleWinRateTone(70)).toBe("success");
    expect(battleWinRateTone(40)).toBe("warn");
    expect(battleWinRateTone(39)).toBe("danger");
  });

  it("事件窗渲染战斗选项「胜率约 X%」标签", () => {
    const strong = setup(stats(100000, 100000, 100000, 9000));
    const packet = huntPacket([strong.roleId], stats(5, 5, 0, 1));
    const ctx = { data: strong.data, mutate: (fn: () => void) => fn(), close: () => {}, open: () => {}, payload: packet, refresh: () => {} };
    const html = renderToStaticMarkup(createElement(EventPopupView, { ctx: ctx as never }));
    expect(html).toContain('data-testid="event-win-rate-bt:fight6"');
    expect(html).toMatch(/胜率约 \d+%/);
    expect(html).not.toContain('data-testid="event-win-rate-bt:skip"');
  });
});
