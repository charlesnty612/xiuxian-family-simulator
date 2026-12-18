import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import { createSeededRandom } from "../../src/core/random.js";
import {
  autoNegotiateDuishou,
  battleOptionOf,
  clanWithMembers,
  duishouOverview,
  getDsRow,
} from "../../src/core/duishou.js";
import type { SaveData } from "../../src/core/types.js";
import { DuishouWindowView } from "../../src/ui/windows/DuishouWindow.js";
import { windowHelpFor } from "../../src/ui/shell/windowHelp.js";
import { addMember, depsWith, newSave } from "./fixture-helpers.js";

/** 造一批四维碾压的出战成员（6 人满编），保证战斗引擎判定必胜。 */
function addStrongTeam(data: SaveData, stats = 1e10): void {
  for (let i = 0; i < 6; i++) {
    addMember(
      data,
      { xing: "强", ming: String(i), jinjie: 80, age: 30 } as never,
      {},
      { att: stats, hp: stats, def: stats, speed: stats },
    );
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

describe("一键交涉（只要打得过就平推）", () => {
  it("打得过就按 mode 收服/剿灭并继续，遇到打不过即停且不结算败局", () => {
    const data = newSave();
    addStrongTeam(data);
    data.shijiaInfo.titId = 7;
    data.shijiaInfo.impetus = 5;
    const deps = depsWith(21);
    // 第三家改造成打不过的强敌（第 1、2 家按表内正常数值）
    const row3 = clanWithMembers(data, deps, 1003)!;
    for (const m of row3.role) {
      m.att = 1e12;
      m.hp = 1e12;
      m.def = 1e12;
      m.speed = 1e12;
    }

    const res = autoNegotiateDuishou(data, deps);
    expect(res.ok).toBe(true);
    expect(res.wins).toBe(2);
    expect(res.conquered.map((c) => c.clanId)).toEqual([1001, 1002]);
    expect(res.conquered.map((c) => c.mode)).toEqual([1, 2]);
    expect(res.conquered[0].name).toBe("狼谷郑家");
    expect(res.conquered[1].name).toBe("犀山贾家");
    expect(res.blocked).toHaveLength(1);
    expect(res.blocked[0].clanId).toBe(1003);
    expect(res.blocked[0].reason).toBe("打不过");
    expect(getDsRow(data, 1001)!.state).toBe(1);
    expect(getDsRow(data, 1002)!.state).toBe(2);
    expect(getDsRow(data, 1003)!.state).toBe(0);
    expect(data.base.duisNum).toBe(2);
    expect(data.xFInfo.objs["30401"]).toBeDefined(); // 1001 收服占峰
    expect(data.base.duishouAdd).toBe(20); // 1002 剿灭岁入
    // 败局不结算：声势与 1003 状态都不动，仍可之后重试
    expect(data.shijiaInfo.impetus).toBe(5);
    expect(battleOptionOf(data, deps, 1003)!.enabled).toBe(true);
    expect(res.text).toContain("一键交涉成功 2 家");
    expect(res.text).toContain("收服「狼谷郑家」");
    expect(res.text).toContain("剿灭「犀山贾家」");
    expect(res.text).toContain("雀林荣家");
    expect(res.text).toContain("打不过");
  });

  it("全胜时一路平推并跨地域解锁，全部了结后返回无对手", () => {
    const data = newSave();
    addStrongTeam(data);
    const deps = depsWith(22);
    const res = autoNegotiateDuishou(data, deps);
    expect(res.ok).toBe(true);
    expect(res.wins).toBe(96);
    expect(res.blocked).toEqual([]);
    expect(data.base.duisNum).toBe(96);
    const overview = duishouOverview(data, deps);
    expect(overview.settled).toBe(96);
    expect(overview.ranges.every((r) => r.unlocked)).toBe(true);

    const again = autoNegotiateDuishou(data, deps);
    expect(again.ok).toBe(false);
    expect(again.wins).toBe(0);
    expect(again.blocked).toEqual([]);
    expect(again.text).toContain("当前没有可交涉的家族");
  });

  it("没有可出战族人时不结算，提示未出手", () => {
    const data = newSave();
    const deps = depsWith(23);
    const res = autoNegotiateDuishou(data, deps);
    expect(res.ok).toBe(false);
    expect(res.wins).toBe(0);
    expect(res.conquered).toEqual([]);
    expect(res.blocked.length).toBeGreaterThanOrEqual(1);
    expect(res.blocked[0].clanId).toBe(1001);
    expect(res.blocked[0].reason).toBe("族中无可出战之人");
    expect(getDsRow(data, 1001)!.state).toBe(0);
    expect(data.base.duisNum).toBe(0);
    expect(res.text).toContain("一键交涉未出手");
    expect(res.text).toContain("族中无可出战之人");
  });

  it("出战成员太弱打不过第一家时不写败局、不扣声势", () => {
    const data = newSave();
    addMember(data, { xing: "弱", ming: "一", jinjie: 1, age: 20 }, {}, { att: 1, hp: 1, def: 0, speed: 0 });
    data.shijiaInfo.titId = 7;
    data.shijiaInfo.impetus = 5;
    const deps = depsWith(24);
    const res = autoNegotiateDuishou(data, deps);
    expect(res.ok).toBe(false);
    expect(res.wins).toBe(0);
    expect(res.blocked[0].clanId).toBe(1001);
    expect(res.blocked[0].reason).toBe("打不过");
    expect(getDsRow(data, 1001)!.state).toBe(0);
    expect(data.base.duisNum).toBe(0);
    expect(data.shijiaInfo.impetus).toBe(5);
    expect(res.text).toContain("狼谷郑家");
  });
});

describe("一键交涉窗口入口与帮助", () => {
  it("对手家族窗口渲染一键交涉按钮，帮助写明平推与停手规则", () => {
    const data = newSave();
    addStrongTeam(data);
    const deps = { config: defaultGameConfig, rng: createSeededRandom(20261213) };
    const html = renderToString(createElement(DuishouWindowView, { ctx: ctxOf(data), deps }));
    expect(html).toContain('data-testid="duishou-auto"');
    expect(html).toContain("一键交涉");
    expect(html).toContain("打不过即停");
    const help = windowHelpFor("duishou.panel").join("\n");
    expect(help).toContain("一键交涉");
    expect(help).toContain("打不过即停手且不结算败局");
  });
});
