// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, createElement, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import type { SaveData } from "../../src/core/types.js";
import type { WindowContext } from "../../src/ui/shell/types.js";
import { ChronicleWindow } from "../../src/ui/windows/ChronicleWindow.js";
import { addMember, newSave } from "./fixture-helpers.js";

/**
 * V2 review P1-6 回归：ChronicleWindow 不得按 `ctx.data` 引用做 memo。
 *
 * GameSession 原地修改存档，引用永不变；外壳（App）每帧重渲染时新建子元素、
 * 但传给窗口的 ctx 引用不变。所以只有「同一个 React 实例被父级再次渲染」才能
 * 复现旧 bug —— 用两次独立 renderToStaticMarkup 断言是测不出来的（每个新实例
 * 都会让 useMemo 重算）。这里用 jsdom + createRoot 真正让同一实例重渲染。
 */

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeCtx(data: SaveData): WindowContext {
  return {
    data,
    mutate: (fn) => fn(),
    close: () => {},
    open: () => {},
    payload: undefined,
    refresh: () => {},
    requestReset: () => {},
    activateAcceleration: () => false,
  };
}

describe("ChronicleWindow 实时刷新", () => {
  it("同一实例内原地修改 ctx.data 后，父级重渲染即反映最新纪年", () => {
    const data = newSave();
    addMember(data, { id: 1, xing: "韩", ming: "立" });
    data.shijiaInfo.jzId = 1;
    data.shijiaInfo.firstId = 1;
    const ctx = makeCtx(data);

    // 外壳口径：每次重渲染新建子元素，ctx 引用保持不变。
    function Harness({ tick }: { tick: number }): ReactElement {
      void tick;
      return createElement(ChronicleWindow, { ctx });
    }

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    try {
      data.base.year = 3;
      act(() => {
        root.render(createElement(Harness, { tick: 0 }));
      });
      expect(host.textContent).toContain("迄今第 3 年");

      data.base.year = 12;
      act(() => {
        root.render(createElement(Harness, { tick: 1 }));
      });
      expect(host.textContent).toContain("迄今第 12 年");
      expect(host.textContent).not.toContain("迄今第 3 年");
    } finally {
      act(() => {
        root.unmount();
      });
      host.remove();
    }
  });
});
