/**
 * 待办设施纳入规则：地脉 / 灵纹 / 大阵只在「基础资源直付够」时计入待办（计数、明细、一键升级同口径）；
 * 神源补差不再顶替基础资源进入待办，但设施窗口内仍可正常使用。
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import { createSeededRandom } from "../../src/core/random.js";
import { dazhenView, dimaiView, lingwenView, upgradeDimai } from "../../src/core/facility.js";
import { computeBadges, todoItemDetails, todoItems } from "../../src/ui/shell/badges.js";
import { runTodoUpgrade, type TodoDeps } from "../../src/ui/shell/todoActions.js";
import { windowHelpFor } from "../../src/ui/shell/windowHelp.js";
import { TodoWindow } from "../../src/ui/windows/TodoWindow.js";
import { newSave } from "./fixture-helpers.js";

const cfg = defaultGameConfig;
const deps: TodoDeps = { config: cfg, rng: createSeededRandom(20261213) };

function ctxOf(data: ReturnType<typeof newSave>) {
  return {
    data,
    mutate: (fn: () => void) => fn(),
    close: () => {},
    open: () => {},
    payload: undefined,
    refresh: () => {},
  };
}

describe("待办设施纳入：基础资源直付够才算", () => {
  it("地脉灵石不足但神源充足：不进待办与明细；设施视图仍可走神源补差", () => {
    const data = newSave();
    data.base.year = 8; // 仅解锁地脉（70 月）
    data.base.gold = 0;
    data.base.shenyuan = 1000;
    const dv = dimaiView(data, deps);
    expect(dv.next).toBeDefined();
    expect(dv.next!.cost![0]).toBe(1);
    expect(dv.next!.baseAffordable).toBe(false);
    expect(dv.canUpgrade).toBe(true); // 设施窗靠神源补差仍可升
    const counts = computeBadges(data, deps);
    expect(counts.dimaiUp).toBe(0);
    expect(counts.lingwenUp).toBe(0);
    expect(counts.dazhenUp).toBe(0);
    const details = todoItemDetails(data, deps, counts);
    expect(details.facility ?? []).toEqual([]);
    expect(todoItems(counts, details).some((i) => i.key === "facility")).toBe(false);
    const html = renderToStaticMarkup(createElement(TodoWindow, { ctx: ctxOf(data) }));
    expect(html).not.toContain('data-testid="todo-manual-facility"');

    const wd = newSave();
    wd.base.year = 8;
    wd.base.gold = 0;
    wd.base.shenyuan = 1000;
    const up = upgradeDimai(wd, deps);
    expect(up.ok).toBe(true); // 窗口路径仍保留神源补差
    expect(wd.diMaiInfo.id).toBe(2);
  });

  it("地脉灵石足够时计入待办并列出明细，一键升级只扣灵石", () => {
    const data = newSave();
    data.base.year = 8;
    const cost = dimaiView(data, deps).next!.cost!;
    data.base.gold = cost[1];
    data.base.shenyuan = 0;
    const counts = computeBadges(data, deps);
    expect(counts.dimaiUp).toBe(1);
    const details = todoItemDetails(data, deps, counts);
    expect(details.facility?.some((l) => l.startsWith("地脉"))).toBe(true);
    const item = todoItems(counts, details).find((i) => i.key === "facility");
    expect(item?.count).toBe(1);
    const res = runTodoUpgrade(data, deps, "facility", { useShenyuan: false });
    expect(res.ok).toBe(true);
    expect(res.details.some((l) => l.includes("地脉"))).toBe(true);
    expect(data.diMaiInfo.id).toBe(2);
    expect(data.base.gold).toBe(0);
    expect(data.base.shenyuan).toBe(0);
    expect(dimaiView(data, deps).next?.baseAffordable).toBe(false);
  });

  it("混合场景：地脉灵石不足、灵纹神源够时只纳入灵纹；一键升级不暗中用神源补地脉", () => {
    const make = () => {
      const data = newSave();
      data.base.year = 200; // 地脉 / 灵纹 / 大阵均已解锁
      data.base.gold = 0;
      data.base.diamond = 0;
      data.base.shenyuan = 20;
      data.dazhenInfo.num = 0;
      return data;
    };
    const data = make();
    const lv = lingwenView(data, deps);
    expect(lv.next?.baseAffordable).toBe(true);
    expect(lv.next?.cost?.[0]).toBe(4);
    expect(dimaiView(data, deps).next?.baseAffordable).toBe(false);
    const counts = computeBadges(data, deps);
    expect(counts.dimaiUp).toBe(0);
    expect(counts.lingwenUp).toBe(1);
    expect(counts.dazhenUp).toBe(0);
    const details = todoItemDetails(data, deps, counts);
    expect(details.facility?.some((l) => l.startsWith("灵纹"))).toBe(true);
    expect(details.facility?.some((l) => l.startsWith("地脉"))).toBe(false);
    expect(details.facility?.some((l) => l.startsWith("大阵"))).toBe(false);

    const res = runTodoUpgrade(data, deps, "facility", { useShenyuan: true });
    expect(res.ok).toBe(true);
    expect(res.done).toBe(1);
    expect(res.details.some((l) => l.includes("灵纹"))).toBe(true);
    expect(res.details.some((l) => l.includes("地脉"))).toBe(false);
    expect(data.diMaiInfo.id).toBe(1); // 地脉没被暗中用神源补差
    expect(data.diMaiInfo.lwid).toBeGreaterThan(0);
    expect(data.base.gold).toBe(0);
    expect(data.base.shenyuan).toBeLessThan(20);

    const noShen = make();
    const denied = runTodoUpgrade(noShen, deps, "facility", { useShenyuan: false });
    expect(denied.ok).toBe(false);
    expect(noShen.diMaiInfo.id).toBe(1);
    expect(noShen.diMaiInfo.lwid).toBe(0);
    expect(noShen.base.shenyuan).toBe(20);
  });

  it("大阵黑曜宝玉不足不纳入待办，宝玉够时才列出", () => {
    const data = newSave();
    data.base.year = 200;
    data.base.gold = 0;
    data.base.shenyuan = 0;
    data.dazhenInfo.num = 0;
    expect(computeBadges(data, deps).dazhenUp).toBe(0);
    const dz = dazhenView(data, deps);
    expect(dz.types.every((t) => t.next?.baseAffordable === false)).toBe(true);
    const need0 = dz.types[0]!.next!.need;
    expect(need0).toBeGreaterThan(0);
    data.dazhenInfo.num = need0;
    const counts = computeBadges(data, deps);
    const expected = dazhenView(data, deps).types.filter((t) => t.next && t.next.need <= need0).length;
    expect(expected).toBeGreaterThan(0);
    expect(counts.dazhenUp).toBe(expected);
    const details = todoItemDetails(data, deps, counts);
    expect(details.facility?.some((l) => l.startsWith("大阵"))).toBe(true);
  });

  it("帮助文案同步：待办设施只看基础资源、地脉补差去设施窗", () => {
    const help = windowHelpFor("shell.todo").join("\n");
    expect(help).toContain("地脉 / 灵纹 / 大阵只在基础资源足够时计入待办");
    expect(help).toContain("地脉灵石不足可到地脉窗用神源补差");
  });
});
