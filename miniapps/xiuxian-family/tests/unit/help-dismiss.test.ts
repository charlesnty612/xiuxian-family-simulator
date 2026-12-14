// @vitest-environment jsdom
/**
 * 帮助气泡点外部收起（第 38 批）：
 * - 点 `?` 展开；点气泡外任意处（document 级 pointerdown）收起；
 * - 气泡内部与 `?` 按钮自身上的 pointerdown 不误关；
 * - 气泡内「知道了」、再点 `?` 切换、切换 windowId 自动收起保持原有行为。
 */
import { describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { WindowHelpButton } from "../../src/ui/shell/WindowHelpButton.js";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function renderHelp(windowId = "baowu.baowu") {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => {
    root.render(createElement(WindowHelpButton, { windowId }));
  });
  return { host, root };
}

function btnOf(host: HTMLElement, windowId = "baowu.baowu"): HTMLButtonElement {
  return host.querySelector('[data-testid="window-help-' + windowId + '"]') as HTMLButtonElement;
}

function popOf(host: HTMLElement): Element | null {
  return host.querySelector('[data-testid="window-help-pop"]');
}

function click(el: Element): void {
  act(() => {
    (el as HTMLElement).click();
  });
}

function pointerdown(el: EventTarget): void {
  act(() => {
    el.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  });
}

describe("帮助气泡点外部收起（jsdom 真渲染）", () => {
  it("① 初始无气泡，点 `?` 后出现且 aria-expanded=true", () => {
    const { host, root } = renderHelp();
    try {
      expect(popOf(host)).toBeNull();
      expect(btnOf(host).getAttribute("aria-expanded")).toBe("false");
      click(btnOf(host));
      expect(popOf(host)).not.toBeNull();
      expect(btnOf(host).getAttribute("aria-expanded")).toBe("true");
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("② 在气泡外无关元素上派发 pointerdown 收起气泡", () => {
    const { host, root } = renderHelp();
    const other = document.createElement("div");
    other.textContent = "窗外";
    document.body.appendChild(other);
    try {
      click(btnOf(host));
      expect(popOf(host)).not.toBeNull();
      pointerdown(other);
      expect(popOf(host)).toBeNull();
      expect(btnOf(host).getAttribute("aria-expanded")).toBe("false");
    } finally {
      other.remove();
      act(() => root.unmount());
      host.remove();
    }
  });

  it("③ 气泡内部 pointerdown 不收起；点「知道了」收起", () => {
    const { host, root } = renderHelp();
    try {
      click(btnOf(host));
      const inner = popOf(host)?.querySelector(".wx-win-help-list li") as Element;
      expect(inner).not.toBeNull();
      pointerdown(inner);
      expect(popOf(host)).not.toBeNull();
      expect(btnOf(host).getAttribute("aria-expanded")).toBe("true");
      click(host.querySelector('[data-testid="window-help-close"]') as Element);
      expect(popOf(host)).toBeNull();
      expect(btnOf(host).getAttribute("aria-expanded")).toBe("false");
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("④ `?` 按钮自身 pointerdown 不误关；再点 `?` 仍能切换收起", () => {
    const { host, root } = renderHelp();
    try {
      click(btnOf(host));
      expect(popOf(host)).not.toBeNull();
      pointerdown(btnOf(host));
      expect(popOf(host)).not.toBeNull();
      expect(btnOf(host).getAttribute("aria-expanded")).toBe("true");
      click(btnOf(host));
      expect(popOf(host)).toBeNull();
      expect(btnOf(host).getAttribute("aria-expanded")).toBe("false");
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("⑤ 气泡打开时切换 windowId 自动收起", () => {
    const { host, root } = renderHelp("baowu.baowu");
    try {
      click(btnOf(host));
      expect(popOf(host)).not.toBeNull();
      act(() => {
        root.render(createElement(WindowHelpButton, { windowId: "economy.kufang" }));
      });
      expect(popOf(host)).toBeNull();
      const nextBtn = btnOf(host, "economy.kufang");
      expect(nextBtn).not.toBeNull();
      expect(nextBtn.getAttribute("aria-expanded")).toBe("false");
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });
});
