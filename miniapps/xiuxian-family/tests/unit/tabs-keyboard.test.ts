// @vitest-environment jsdom
/**
 * Tabs 页签条键盘导航（第 39 批）：
 * 方向键 / Home / End 移动焦点并切换，跳过禁用，锁定页签可达，首尾回绕。
 */
import { describe, expect, it } from "vitest";
import { act, createElement, useState, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Tabs, type TabItem } from "../../src/ui/components/index.js";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ITEMS: TabItem[] = [
  { key: "a", label: "甲" },
  { key: "b", label: "乙" },
  { key: "c", label: "丙", disabled: true },
  { key: "d", label: "丁" },
];

function Host({ items, initial, onLog }: { items: readonly TabItem[]; initial: string; onLog: (key: string) => void }) {
  const [value, setValue] = useState(initial);
  return createElement(Tabs, {
    items,
    value,
    testId: "tabs",
    onChange: (key: string) => {
      onLog(key);
      setValue(key);
    },
  });
}

interface Mounted {
  host: HTMLElement;
  root: Root;
  calls: string[];
  tab: (key: string) => HTMLButtonElement;
  bar: () => HTMLElement;
  close: () => void;
}

function mount(items: readonly TabItem[], initial: string): Mounted {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const calls: string[] = [];
  act(() => {
    root.render(createElement(Host, { items, initial, onLog: (key: string) => calls.push(key) }) as ReactElement);
  });
  return {
    host,
    root,
    calls,
    tab: (key: string) => host.querySelector<HTMLButtonElement>('[role="tab"][data-tab-key="' + key + '"]') as HTMLButtonElement,
    bar: () => host.querySelector<HTMLElement>('[role="tablist"]') as HTMLElement,
    close: () => {
      act(() => root.unmount());
      host.remove();
    },
  };
}

function focus(el: HTMLElement): void {
  act(() => el.focus());
}

function press(target: EventTarget, key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

function selectedKey(m: Mounted): string {
  const el = m.host.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]');
  return el?.getAttribute("data-tab-key") ?? "";
}

describe("Tabs 页签条键盘导航", () => {
  it("① a 上 ArrowRight：聚焦并切到 b，preventDefault", () => {
    const m = mount(ITEMS, "a");
    try {
      focus(m.tab("a"));
      const event = press(m.tab("a"), "ArrowRight");
      expect(m.calls).toEqual(["b"]);
      expect(m.tab("b").getAttribute("aria-selected")).toBe("true");
      expect(document.activeElement).toBe(m.tab("b"));
      expect(event.defaultPrevented).toBe(true);
    } finally {
      m.close();
    }
  });

  it("② b 上 ArrowRight：跳过禁用 c，切到 d", () => {
    const m = mount(ITEMS, "b");
    try {
      focus(m.tab("b"));
      press(m.tab("b"), "ArrowRight");
      expect(m.calls).toEqual(["d"]);
      expect(selectedKey(m)).toBe("d");
      expect(document.activeElement).toBe(m.tab("d"));
    } finally {
      m.close();
    }
  });

  it("③ d 上 ArrowRight：回绕到 a", () => {
    const m = mount(ITEMS, "d");
    try {
      focus(m.tab("d"));
      press(m.tab("d"), "ArrowRight");
      expect(m.calls).toEqual(["a"]);
      expect(selectedKey(m)).toBe("a");
      expect(document.activeElement).toBe(m.tab("a"));
    } finally {
      m.close();
    }
  });

  it("④ a 上 ArrowLeft：回绕到 d", () => {
    const m = mount(ITEMS, "a");
    try {
      focus(m.tab("a"));
      press(m.tab("a"), "ArrowLeft");
      expect(m.calls).toEqual(["d"]);
      expect(selectedKey(m)).toBe("d");
      expect(document.activeElement).toBe(m.tab("d"));
    } finally {
      m.close();
    }
  });

  it("⑤ Home 回到 a，End 到 d", () => {
    const m = mount(ITEMS, "b");
    try {
      focus(m.tab("b"));
      press(m.tab("b"), "Home");
      expect(m.calls).toEqual(["a"]);
      expect(selectedKey(m)).toBe("a");
      expect(document.activeElement).toBe(m.tab("a"));
      press(m.tab("a"), "End");
      expect(m.calls).toEqual(["a", "d"]);
      expect(selectedKey(m)).toBe("d");
      expect(document.activeElement).toBe(m.tab("d"));
    } finally {
      m.close();
    }
  });

  it("⑥ Ctrl+ArrowRight 与 Alt+ArrowRight 不切换也不 preventDefault", () => {
    const m = mount(ITEMS, "a");
    try {
      const ctrl = press(m.tab("a"), "ArrowRight", { ctrlKey: true });
      expect(ctrl.defaultPrevented).toBe(false);
      const alt = press(m.tab("a"), "ArrowRight", { altKey: true });
      expect(alt.defaultPrevented).toBe(false);
      expect(m.calls).toEqual([]);
      expect(selectedKey(m)).toBe("a");
    } finally {
      m.close();
    }
  });

  it("⑦ locked=true（未 disabled）的页签可达并可选中", () => {
    const items: TabItem[] = [
      { key: "a", label: "甲" },
      { key: "b", label: "乙", locked: true },
      { key: "c", label: "丙", disabled: true },
    ];
    const m = mount(items, "a");
    try {
      focus(m.tab("a"));
      press(m.tab("a"), "ArrowRight");
      expect(m.calls).toEqual(["b"]);
      expect(selectedKey(m)).toBe("b");
      expect(document.activeElement).toBe(m.tab("b"));
    } finally {
      m.close();
    }
  });

  it("⑧ 仅 1 个可用页签时 ArrowRight：不重复 onChange、不抛错", () => {
    const items: TabItem[] = [
      { key: "a", label: "甲" },
      { key: "b", label: "乙", disabled: true },
    ];
    const m = mount(items, "a");
    try {
      focus(m.tab("a"));
      const event = press(m.tab("a"), "ArrowRight");
      expect(m.calls).toEqual([]);
      expect(selectedKey(m)).toBe("a");
      expect(document.activeElement).toBe(m.tab("a"));
      expect(event.defaultPrevented).toBe(true);
    } finally {
      m.close();
    }
  });

  it("⑨ 在容器自身派发 ArrowRight：不切换", () => {
    const m = mount(ITEMS, "a");
    try {
      const event = press(m.bar(), "ArrowRight");
      expect(m.calls).toEqual([]);
      expect(selectedKey(m)).toBe("a");
      expect(event.defaultPrevented).toBe(false);
    } finally {
      m.close();
    }
  });
});
