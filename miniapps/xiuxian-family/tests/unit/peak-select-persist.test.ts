// @vitest-environment jsdom
/**
 * 仙峰窗选择态在升级后保持（回归）：
 * 升级按行-id 口径把 xFInfo 的键从当前行改名到同 order 的下一行（如 30201 → 30202），
 * 窗口若只按旧键匹配就会落空并回退到列表第一座峰；这里锁住「升级后仍停在原来那座峰」。
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { SaveData } from "../../src/core/types.js";
import { resetFeedback } from "../../src/ui/feedback/index.js";
import type { WindowContext } from "../../src/ui/shell/types.js";
import { PeakWindow } from "../../src/ui/windows/PeakWindow.js";
import { newSave } from "./fixture-helpers.js";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** 三座峰：紫云峰(30101)、寒月峰(30201)、狼谷峰(30401)；评价阶与仙晶足够连续升级。 */
function peakFixture(): SaveData {
  const data = newSave();
  data.base.year = 200;
  data.shijiaInfo.titId = 12;
  data.base.diamond = 1e6;
  data.base.shenyuan = 0;
  data.xFInfo.objs = {
    "30101": { id: 30101, lv: 1, num: [] },
    "30201": { id: 30201, lv: 1, num: [] },
    "30401": { id: 30401, lv: 1, num: [] },
  };
  return data;
}

/** refresh 与真实外壳一致：重渲染同一个窗口实例（不重新挂载，组件 state 保留）。 */
function ctxOf(data: SaveData, onRefresh: () => void): WindowContext {
  return {
    data,
    mutate: (fn) => fn(),
    close: () => {},
    open: () => {},
    payload: undefined,
    refresh: onRefresh,
  };
}

function mount(data: SaveData) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root: Root = createRoot(host);
  const render = () => {
    act(() => {
      root.render(createElement(PeakWindow, { ctx: ctxOf(data, render) }));
    });
  };
  render();
  return {
    host,
    /** 列表里当前被选中的那行标题（aria-pressed=true 的列表行）。 */
    selectedTitle(): string {
      const list = host.querySelector('[data-testid="peak-list"]');
      const row = list?.querySelector('[aria-pressed="true"]');
      return (row?.textContent ?? "").replace(/\s+/g, "");
    },
    rowByTitle(fragment: string): HTMLButtonElement {
      const list = host.querySelector('[data-testid="peak-list"]');
      const rows = Array.from(list?.querySelectorAll("button") ?? []) as HTMLButtonElement[];
      const hit = rows.find((b) => (b.textContent ?? "").includes(fragment));
      if (!hit) throw new Error("未找到列表行：" + fragment);
      return hit;
    },
    upgradeBtn(): HTMLButtonElement {
      const btns = Array.from(host.querySelectorAll("button")) as HTMLButtonElement[];
      const hit = btns.find((b) => (b.textContent ?? "").trim() === "升级");
      if (!hit) throw new Error("未找到升级按钮");
      return hit;
    },
    cleanup(): void {
      act(() => root.unmount());
      host.remove();
    },
  };
}

beforeEach(() => { resetFeedback(); });
afterEach(() => { resetFeedback(); });

describe("仙峰窗：升级后选择不回到第一座峰", () => {
  it("选中第二座峰升级一级后，选中态仍是该峰（键已改名到下一行）", () => {
    const data = peakFixture();
    const view = mount(data);
    try {
      expect(view.selectedTitle()).toContain("紫云峰");
      act(() => { view.rowByTitle("寒月峰").click(); });
      expect(view.selectedTitle()).toContain("寒月峰");

      act(() => { view.upgradeBtn().click(); });
      // 核心按行-id 口径把键从 30201 改名到 30202。
      expect(data.xFInfo.objs["30201"]).toBeUndefined();
      expect(data.xFInfo.objs["30202"]).toBeTruthy();
      // 选中态仍应是寒月峰（旧缺陷：回退到列表第一座紫云峰）。
      expect(view.selectedTitle()).toContain("寒月峰");
      expect(view.selectedTitle()).toContain("2级");
    } finally {
      view.cleanup();
    }
  });

  it("连升两级都保持在同一座峰上", () => {
    const data = peakFixture();
    const view = mount(data);
    try {
      act(() => { view.rowByTitle("狼谷峰").click(); });
      act(() => { view.upgradeBtn().click(); });
      expect(data.xFInfo.objs["30402"]).toBeTruthy();
      expect(view.selectedTitle()).toContain("狼谷峰");

      act(() => { view.upgradeBtn().click(); });
      expect(data.xFInfo.objs["30403"]).toBeTruthy();
      expect(view.selectedTitle()).toContain("狼谷峰");
      expect(view.selectedTitle()).toContain("3级");
    } finally {
      view.cleanup();
    }
  });

  it("未升级时点击其它峰仍能正常切换（不误留旧选择）", () => {
    const data = peakFixture();
    const view = mount(data);
    try {
      act(() => { view.rowByTitle("寒月峰").click(); });
      expect(view.selectedTitle()).toContain("寒月峰");
      act(() => { view.rowByTitle("紫云峰").click(); });
      expect(view.selectedTitle()).toContain("紫云峰");
    } finally {
      view.cleanup();
    }
  });
});
