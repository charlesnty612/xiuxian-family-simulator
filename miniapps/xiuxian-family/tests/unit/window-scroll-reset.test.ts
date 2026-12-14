// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { WindowLayer } from "../../src/ui/shell/WindowLayer.js";
import type { WindowContext, WindowDescriptor, WindowInstance } from "../../src/ui/shell/types.js";

/**
 * 第 41 批：域内页签切换时窗口正文滚动重置（jsdom 真渲染）。
 *
 * 真机口径：域内页签走 replaceWindow 复用同一窗口实例（instanceId 不变），
 * .wx-win-body 原先不重建，滚动位置被带进下一个窗口。外壳给正文按 descriptor.id 加 key 后：
 * - 换描述符：正文节点重建，滚动归零；
 * - 同描述符（同窗上弹层开关、仅 payload 变化）：正文节点复用，滚动保留。
 * jsdom 的 scrollTop 按元素保存，新建元素从 0 开始，可直接观察「节点是否重建」。
 */

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function fakeCtx(): WindowContext {
  return {
    data: {} as WindowContext["data"],
    mutate: () => {},
    close: () => {},
    open: () => {},
    payload: undefined,
    refresh: () => {},
  };
}

function windowDescriptor(id: string, testId: string): WindowDescriptor {
  return {
    id,
    title: "窗口 " + id,
    layer: "window",
    render: () =>
      createElement(
        "div",
        null,
        createElement("button", { type: "button", "data-testid": testId }, testId),
        // 撑高正文的占位块：真机上正文自己滚动，jsdom 不排版，这里只保留可读结构。
        createElement("div", { "data-testid": "filler-" + testId, style: { height: "1200px" } }),
      ),
  };
}

function popupDescriptor(id: string, testId: string): WindowDescriptor {
  return {
    id,
    title: "弹层 " + id,
    layer: "popup",
    render: () =>
      createElement(
        "div",
        null,
        createElement("button", { type: "button", "data-testid": testId }, testId),
      ),
  };
}

function mountLayer() {
  const descriptorsById = new Map<string, WindowDescriptor>([
    ["t.a", windowDescriptor("t.a", "t-a")],
    ["t.b", windowDescriptor("t.b", "t-b")],
    ["t.p", popupDescriptor("t.p", "t-p")],
  ]);
  const ctx = fakeCtx();
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const rerender = (stack: WindowInstance[]): void => {
    act(() => {
      root.render(createElement(WindowLayer, { stack, descriptorsById, ctxFor: () => ctx }));
    });
  };
  const bodyOf = (descriptorId: string): HTMLElement => {
    const el = host.querySelector<HTMLElement>(`[data-testid="window-${descriptorId}"] .wx-win-body`);
    expect(el).not.toBeNull();
    return el as HTMLElement;
  };
  const cleanup = (): void => {
    act(() => root.unmount());
    host.remove();
  };
  return { host, rerender, bodyOf, cleanup };
}

const winA = (payload?: unknown): WindowInstance => ({ instanceId: 7, descriptorId: "t.a", payload });
const winB = (payload?: unknown): WindowInstance => ({ instanceId: 7, descriptorId: "t.b", payload });
const popupP: WindowInstance = { instanceId: 8, descriptorId: "t.p", payload: undefined };

describe("第 41 批：域内页签切换重置窗口正文滚动", () => {
  it("①② 换描述符（同实例 replaceWindow）时正文节点重建、旧节点脱离、scrollTop 归零", () => {
    const { host, rerender, bodyOf, cleanup } = mountLayer();
    try {
      rerender([winA()]);
      const bodyA = bodyOf("t.a");
      expect(bodyA.querySelector('[data-testid="t-a"]')).not.toBeNull();
      bodyA.scrollTop = 120;
      expect(bodyA.scrollTop).toBe(120);

      rerender([winB()]);
      const bodyB = bodyOf("t.b");
      expect(bodyB.querySelector('[data-testid="t-b"]')).not.toBeNull();
      expect(bodyB).not.toBe(bodyA);
      expect(bodyA.isConnected).toBe(false);
      expect(host.contains(bodyA)).toBe(false);
      expect(bodyB.scrollTop).toBe(0);
    } finally {
      cleanup();
    }
  });

  it("③ 同描述符下弹层开关不重建窗正文，滚动保留", () => {
    const { host, rerender, bodyOf, cleanup } = mountLayer();
    try {
      rerender([winA()]);
      const bodyA = bodyOf("t.a");
      bodyA.scrollTop = 120;

      // 域内页签切到 b 再切回 a：a 的正文是重建后的新节点。
      rerender([winB()]);
      rerender([winA()]);
      const bodyA2 = bodyOf("t.a");
      expect(bodyA2).not.toBe(bodyA);
      expect(bodyA2.scrollTop).toBe(0);
      bodyA2.scrollTop = 120;

      // 同窗打开弹层：弹层有自己的 .wx-win-body；窗 a 的正文节点与滚动位置都不动。
      rerender([winA(), popupP]);
      const popupBody = bodyOf("t.p");
      expect(popupBody).not.toBe(bodyA2);
      expect(popupBody.querySelector('[data-testid="t-p"]')).not.toBeNull();
      expect(bodyOf("t.a")).toBe(bodyA2);
      expect(bodyA2.isConnected).toBe(true);
      expect(bodyA2.scrollTop).toBe(120);

      // 关闭弹层：窗 a 仍复用原正文节点，滚动保持。
      rerender([winA()]);
      expect(host.querySelector('[data-testid="window-t.p"]')).toBeNull();
      expect(bodyOf("t.a")).toBe(bodyA2);
      expect(bodyA2.isConnected).toBe(true);
      expect(bodyA2.scrollTop).toBe(120);
    } finally {
      cleanup();
    }
  });

  it("④ 同实例同描述符仅 payload 变化时正文节点复用，滚动保留", () => {
    const { rerender, bodyOf, cleanup } = mountLayer();
    try {
      rerender([winA({ page: 1 })]);
      const bodyA = bodyOf("t.a");
      bodyA.scrollTop = 120;

      rerender([winA({ page: 2 })]);
      const bodyAfter = bodyOf("t.a");
      expect(bodyAfter).toBe(bodyA);
      expect(bodyA.isConnected).toBe(true);
      expect(bodyA.scrollTop).toBe(120);
    } finally {
      cleanup();
    }
  });
});
