// @vitest-environment jsdom
/**
 * 待办汇总「可选使用神源」记住选择：
 * - 勾选 / 取消勾选写入界面偏好（localStorage 独立键，不碰存档）；
 * - 清掉内存缓存后重新挂载（模拟刷新 / 重新打开）仍保持上次选择；
 * - 勾选状态下「一键升级」会实际消耗神源，不勾选只用免费与现有资源。
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { getRole1 } from "../../src/core/settlement.js";
import type { SaveData } from "../../src/core/types.js";
import { resetFeedback } from "../../src/ui/feedback/index.js";
import { readUiPrefs, resetUiPrefsCacheForTest, UI_PREFS_KEY, updateUiPrefs } from "../../src/ui/shell/uiPrefs.js";
import type { WindowContext } from "../../src/ui/shell/types.js";
import { TodoWindow } from "../../src/ui/windows/TodoWindow.js";
import { addMember, newSave } from "./fixture-helpers.js";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function upgradeFixture(): { data: SaveData; dan: number; qi: number; fu: number } {
  const data = newSave();
  data.base.year = 200;
  data.base.gold = 1e9;
  data.base.diamond = 1e9;
  data.base.tuiyan = 1e9;
  data.dazhenInfo.num = 1e9;
  const dan = addMember(data, { xing: "丹", ming: "一", jinjie: 0, liandan: 1, lianqi: 0, zhifu: 0 });
  const qi = addMember(data, { xing: "器", ming: "二", jinjie: 0, lianqi: 1, liandan: 0, zhifu: 0 });
  const fu = addMember(data, { xing: "符", ming: "三", jinjie: 0, zhifu: 1, liandan: 0, lianqi: 0 });
  data.base.shenyuan = 1000;
  return { data, dan, qi, fu };
}

function ctxOf(data: SaveData): WindowContext {
  return {
    data,
    mutate: (fn) => fn(),
    close: () => {},
    open: () => {},
    payload: undefined,
    refresh: () => {},
  };
}

function mount(data: SaveData) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root: Root = createRoot(host);
  act(() => {
    root.render(createElement(TodoWindow, { ctx: ctxOf(data) }));
  });
  return {
    host,
    checkbox(): HTMLInputElement {
      return host.querySelector('[data-testid="todo-use-shenyuan"]') as HTMLInputElement;
    },
    cleanup(): void {
      act(() => root.unmount());
      host.remove();
    },
  };
}

beforeEach(() => {
  resetUiPrefsCacheForTest();
  resetFeedback();
  try { globalThis.localStorage.clear(); } catch { /* 无 localStorage 也照常 */ }
});

afterEach(() => {
  resetUiPrefsCacheForTest();
  resetFeedback();
});

describe("待办汇总「可选使用神源」偏好持久化", () => {
  it("默认不勾选；todoUseShenyuan 默认 false", () => {
    expect(readUiPrefs().todoUseShenyuan).toBe(false);
    const view = mount(upgradeFixture().data);
    try {
      expect(view.checkbox()).not.toBeNull();
      expect(view.checkbox().checked).toBe(false);
    } finally {
      view.cleanup();
    }
  });

  it("勾选后写入 localStorage；清缓存重开仍保持勾选", () => {
    const view = mount(upgradeFixture().data);
    try {
      act(() => { view.checkbox().click(); });
      expect(view.checkbox().checked).toBe(true);
      expect(readUiPrefs().todoUseShenyuan).toBe(true);
      const saved = JSON.parse(globalThis.localStorage.getItem(UI_PREFS_KEY) ?? "{}") as { todoUseShenyuan?: unknown };
      expect(saved.todoUseShenyuan).toBe(true);
    } finally {
      view.cleanup();
    }
    // 模拟刷新页面：清掉内存缓存后只靠 localStorage 恢复。
    resetUiPrefsCacheForTest();
    const reopened = mount(upgradeFixture().data);
    try {
      expect(reopened.checkbox().checked).toBe(true);
    } finally {
      reopened.cleanup();
    }
  });

  it("取消勾选同样被记住：重开后回到未勾选", () => {
    updateUiPrefs({ todoUseShenyuan: true });
    resetUiPrefsCacheForTest();
    const view = mount(upgradeFixture().data);
    try {
      expect(view.checkbox().checked).toBe(true);
      act(() => { view.checkbox().click(); });
      expect(view.checkbox().checked).toBe(false);
      expect(readUiPrefs().todoUseShenyuan).toBe(false);
    } finally {
      view.cleanup();
    }
    resetUiPrefsCacheForTest();
    const reopened = mount(upgradeFixture().data);
    try {
      expect(reopened.checkbox().checked).toBe(false);
    } finally {
      reopened.cleanup();
    }
  });

  it("存储里的非法值回落默认 false", () => {
    globalThis.localStorage.setItem(UI_PREFS_KEY, JSON.stringify({ todoUseShenyuan: "yes" }));
    resetUiPrefsCacheForTest();
    expect(readUiPrefs().todoUseShenyuan).toBe(false);
  });

  it("不勾选点一键升级不扣神源；勾选后同一按钮会实际消耗神源", () => {
    const plain = upgradeFixture();
    const v1 = mount(plain.data);
    try {
      const btn = v1.host.querySelector('[data-testid="todo-upgrade-promote"]') as HTMLButtonElement;
      expect(btn).not.toBeNull();
      act(() => { btn.click(); });
      expect(getRole1(plain.data, plain.dan)!.liandan).toBe(2);
      expect(plain.data.base.shenyuan).toBe(1000);
    } finally {
      v1.cleanup();
    }

    resetUiPrefsCacheForTest();
    try { globalThis.localStorage.clear(); } catch { /* ignore */ }
    updateUiPrefs({ todoUseShenyuan: true });
    const rich = upgradeFixture();
    const v2 = mount(rich.data);
    try {
      expect(v2.checkbox().checked).toBe(true);
      const btn = v2.host.querySelector('[data-testid="todo-upgrade-promote"]') as HTMLButtonElement;
      act(() => { btn.click(); });
      expect(getRole1(rich.data, rich.dan)!.liandan).toBe(3);
      expect(rich.data.base.shenyuan).toBeLessThan(1000);
      expect(readUiPrefs().todoUseShenyuan).toBe(true);
    } finally {
      v2.cleanup();
    }
  });
});
