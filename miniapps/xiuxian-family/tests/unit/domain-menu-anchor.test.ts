// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { DomainMenu } from "../../src/ui/shell/DomainMenu.js";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

afterEach(() => {
  if (root) {
    act(() => root!.unmount());
    root = null;
  }
  document.body.innerHTML = "";
});

function rectOf(left: number, width: number, top = 700): DOMRect {
  return {
    x: left, y: top, left, top, width, height: 60, right: left + width, bottom: top + 60,
    toJSON: () => ({}),
  } as DOMRect;
}

describe("DomainMenu 锚定底栏按钮", () => {
  it("面板中心对准被点按钮，窄项用紧凑宽度，窗口 resize 后重算", () => {
    const btn = document.createElement("button");
    btn.dataset.testid = "domain-cultivation";
    document.body.appendChild(btn);
    let rect = rectOf(120, 96);
    btn.getBoundingClientRect = () => rect;
    const host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => {
      root!.render(createElement(DomainMenu, {
        title: "修炼",
        glyph: "bag",
        items: [{ windowId: "cultivation.gongfa", label: "功法" }],
        onSelect: () => undefined,
        onClose: () => undefined,
        anchorKey: "cultivation",
      }));
    });
    const menu = host.querySelector('[data-testid="domain-menu"]') as HTMLElement;
    expect(menu.dataset.anchored).toBe("true");
    // 1 项走紧凑宽 240；按钮中心 168 → left 48
    expect(menu.style.left).toBe("48px");
    expect(menu.style.width).toBe("240px");
    expect(menu.style.bottom).toBe((window.innerHeight - 700 + 4) + "px");
    expect(menu.style.getPropertyValue("--wx-domain-arrow-x")).toBe("120px");
    expect(host.querySelector(".wx-domain-menu-emblem")).not.toBeNull();
    expect(host.querySelector(".wx-domain-menu-sub")?.textContent).toBe("功能入口");

    rect = rectOf(300, 84, 720);
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    // 中心 342 → left 222
    expect(menu.style.left).toBe("222px");
    expect(menu.style.width).toBe("240px");
    expect(menu.style.bottom).toBe((window.innerHeight - 720 + 4) + "px");
    expect(menu.style.getPropertyValue("--wx-domain-arrow-x")).toBe("120px");
  });

  it("多项走 320 宽两列布局；靠近视口边缘时夹在 8px 边距内并同步小三角", () => {
    const prevW = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    try {
      const btn = document.createElement("button");
      btn.dataset.testid = "domain-family";
      document.body.appendChild(btn);
      btn.getBoundingClientRect = () => rectOf(300, 80);
      const host = document.createElement("div");
      document.body.appendChild(host);
      root = createRoot(host);
      const items = ["a", "b", "c", "d", "e", "f", "g", "h"].map((id) => ({ windowId: "family." + id, label: id }));
      act(() => {
        root!.render(createElement(DomainMenu, {
          title: "家族",
          items,
          onSelect: () => undefined,
          onClose: () => undefined,
          anchorKey: "family",
        }));
      });
      const menu = host.querySelector('[data-testid="domain-menu"]') as HTMLElement;
      // 390 - 24 = 366，仍取 320；中心 340 → 理想 left 180，夹到 390-320-8=62
      expect(menu.style.width).toBe("320px");
      expect(menu.style.left).toBe("62px");
      // 箭头相对面板 340-62=278，在 [24, 296] 内
      expect(menu.style.getPropertyValue("--wx-domain-arrow-x")).toBe("278px");
      expect(host.querySelectorAll(".wx-domain-menu-item").length).toBe(8);
    } finally {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: prevW });
    }
  });
});
