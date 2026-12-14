// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, createElement, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import type { SaveData } from "../../src/core/types.js";
import { baseScaleFromSfbl, clampPanToView, FamilyMap } from "../../src/ui/shell/FamilyMap.js";
import { layoutFamilyTree, TREE_NODE_H, TREE_SLOT_W } from "../../src/ui/shell/familyTree.js";
import { addMember, newSave } from "./fixture-helpers.js";

/**
 * 家谱「旋转 / 改窗口尺寸」口径：视口尺寸变化后必须重算平移。
 * 没手动定位过回居中；手动定位过只把平移收敛回可视区，不让整棵树被推出画面。
 */

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class ResizeObserverStub {
  static last: ResizeObserverCallback | null = null;
  constructor(cb: ResizeObserverCallback) { ResizeObserverStub.last = cb; }
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

function familySave(): SaveData {
  const data = newSave();
  const rootId = addMember(data, { xing: "王", ming: "玄德" });
  const childId = addMember(data, { xing: "王", ming: "启明" });
  data.roleInfo1.objs[String(rootId)].child = [childId];
  data.shijiaInfo.jzId = rootId;
  data.shijiaInfo.sfbl = 100;
  return data;
}

function render(element: ReactElement): { host: HTMLElement; root: ReturnType<typeof createRoot> } {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => { root.render(element); });
  return { host, root };
}

function panOf(host: HTMLElement): { x: number; y: number } {
  const canvas = host.querySelector('[data-testid="family-canvas"]') as HTMLElement;
  const m = /translate\((-?\d+)px, (-?\d+)px\)/.exec(canvas.style.transform);
  if (!m) throw new Error("no pan in " + canvas.style.transform);
  return { x: Number(m[1]), y: Number(m[2]) };
}

function expectedCenter(data: SaveData, vw: number, vh: number): { x: number; y: number } {
  const layout = layoutFamilyTree(data.roleInfo1.objs, data.shijiaInfo.jzId);
  const scale = baseScaleFromSfbl(data.shijiaInfo.sfbl);
  const treeW = Math.max(layout.width, TREE_SLOT_W) * scale;
  const treeH = Math.max(layout.height, TREE_NODE_H) * scale;
  return {
    x: treeW <= vw ? Math.round((vw - treeW) / 2) : 16,
    y: treeH <= vh ? Math.round((vh - treeH) / 2) : 24,
  };
}

describe("家谱视口变化重算平移", () => {
  it("clampPanToView 只收敛越界平移，树至少留 96px 在可视区", () => {
    expect(clampPanToView({ x: 0, y: 0 }, 480, 800, 450, 236)).toEqual({ x: 0, y: 0 });
    // 拉太远：右边最多到 vw-96，上边最少停在 96-treeH。
    expect(clampPanToView({ x: 900, y: -900 }, 480, 800, 450, 236)).toEqual({ x: 384, y: -140 });
  });

  it("横竖切换且未手动定位：重新居中（不是沿用上一次的平移）", () => {
    const prev = globalThis.ResizeObserver;
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserverStub;
    ResizeObserverStub.last = null;
    const data = familySave();
    const { host, root } = render(createElement(FamilyMap, { data, onSelectMember: () => {}, onScaleChange: () => {} }));
    try {
      const mapEl = host.querySelector('[data-testid="family-map"]') as HTMLElement;
      let size = { w: 480, h: 800 };
      Object.defineProperty(mapEl, "clientWidth", { configurable: true, get: () => size.w });
      Object.defineProperty(mapEl, "clientHeight", { configurable: true, get: () => size.h });
      const fire = (): void => {
        act(() => { ResizeObserverStub.last!([], {} as ResizeObserver); });
      };
      expect(ResizeObserverStub.last).not.toBeNull();
      fire();
      const portrait = expectedCenter(data, 480, 800);
      expect(panOf(host)).toEqual(portrait);

      // 转横屏：容器变宽变矮，平移必须按新尺寸重算。
      size = { w: 960, h: 360 };
      fire();
      const landscape = expectedCenter(data, 960, 360);
      expect(panOf(host)).toEqual(landscape);
      expect(panOf(host).x).not.toBe(portrait.x);

      // 转回竖屏：同样重算。
      size = { w: 480, h: 800 };
      fire();
      expect(panOf(host)).toEqual(portrait);
    } finally {
      act(() => root.unmount());
      host.remove();
      (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = prev;
    }
  });

  it("手动定位过再缩窗口：只收敛回可视区，不抢回居中", () => {
    const prev = globalThis.ResizeObserver;
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserverStub;
    ResizeObserverStub.last = null;
    const data = familySave();
    const { host, root } = render(createElement(FamilyMap, { data, onSelectMember: () => {}, onScaleChange: () => {} }));
    try {
      const mapEl = host.querySelector('[data-testid="family-map"]') as HTMLElement;
      let size = { w: 480, h: 800 };
      Object.defineProperty(mapEl, "clientWidth", { configurable: true, get: () => size.w });
      Object.defineProperty(mapEl, "clientHeight", { configurable: true, get: () => size.h });
      const fire = (): void => {
        act(() => { ResizeObserverStub.last!([], {} as ResizeObserver); });
      };
      fire();
      // 玩家点「族长」：手动定位。
      const locate = host.querySelector('[data-testid="locate-patriarch"]') as HTMLElement;
      act(() => { locate.click(); });
      const moved = panOf(host);
      const layout = layoutFamilyTree(data.roleInfo1.objs, data.shijiaInfo.jzId);
      const scale = baseScaleFromSfbl(data.shijiaInfo.sfbl);
      const treeW = Math.max(layout.width, TREE_SLOT_W) * scale;
      const treeH = Math.max(layout.height, TREE_NODE_H) * scale;

      size = { w: 50, h: 50 };
      fire();
      const clamped = clampPanToView(moved, 50, 50, treeW, treeH);
      expect(panOf(host)).toEqual(clamped);
      // 收敛后的值必须与「回居中」不同，证明确实走的是收敛分支而不是重居中。
      expect(panOf(host)).not.toEqual(expectedCenter(data, 50, 50));
    } finally {
      act(() => root.unmount());
      host.remove();
      (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = prev;
    }
  });

  it("窄屏（390）换窄槽宽 + 窄卡宽：节点卡 104 宽仍≥44 高，宽屏回 140", () => {
    const prev = globalThis.ResizeObserver;
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserverStub;
    ResizeObserverStub.last = null;
    const data = familySave();
    const { host, root } = render(createElement(FamilyMap, { data, onSelectMember: () => {}, onScaleChange: () => {} }));
    try {
      const mapEl = host.querySelector('[data-testid="family-map"]') as HTMLElement;
      let size = { w: 390, h: 800 };
      Object.defineProperty(mapEl, "clientWidth", { configurable: true, get: () => size.w });
      Object.defineProperty(mapEl, "clientHeight", { configurable: true, get: () => size.h });
      const fire = (): void => {
        act(() => { ResizeObserverStub.last!([], {} as ResizeObserver); });
      };
      // 首次测量写入 vpWidth 后 effect 重新订阅，再触发一次收敛到窄屏布局
      fire();
      fire();
      const node = host.querySelector('[data-testid^="family-node-"]') as HTMLElement;
      expect(node.style.width).toBe("104px");
      const layout = layoutFamilyTree(data.roleInfo1.objs, data.shijiaInfo.jzId, 112);
      const treeW = Math.max(layout.width, 112);
      expect(panOf(host)).toEqual({
        x: Math.round((390 - treeW) / 2),
        y: Math.round((800 - Math.max(layout.height, TREE_NODE_H)) / 2),
      });

      // 视口够宽（480 基准）时回到原卡宽 140，不跟着窄屏走
      size = { w: 480, h: 800 };
      fire();
      fire();
      expect((host.querySelector('[data-testid^="family-node-"]') as HTMLElement).style.width).toBe("140px");
    } finally {
      act(() => root.unmount());
      host.remove();
      (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = prev;
    }
  });
});

describe("家谱缩放开关：展开 / 收起状态（第 21 批）", () => {
  it("点开后 aria / title 改为「收起缩放控件」、工具条 data-open=true，图标仍是 zoom；再点收起", () => {
    const prev = globalThis.ResizeObserver;
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserverStub;
    const data = familySave();
    const { host, root } = render(createElement(FamilyMap, { data, onSelectMember: () => {}, onScaleChange: () => {} }));
    try {
      const toggle = host.querySelector('[data-testid="scale-toggle"]') as HTMLButtonElement;
      const body = host.querySelector(".wx-shell-map-toolbar-body") as HTMLElement;
      expect(toggle.getAttribute("aria-expanded")).toBe("false");
      expect(toggle.getAttribute("aria-label")).toBe("展开缩放控件");
      expect(toggle.getAttribute("title")).toBe("展开缩放控件");
      expect(toggle.querySelector('svg[data-glyph="zoom"]')).not.toBeNull();
      expect(body.getAttribute("data-open")).toBe("false");

      act(() => { toggle.click(); });
      expect(toggle.getAttribute("aria-expanded")).toBe("true");
      expect(toggle.getAttribute("aria-label")).toBe("收起缩放控件");
      expect(toggle.getAttribute("title")).toBe("收起缩放控件");
      expect(body.getAttribute("data-open")).toBe("true");

      act(() => { toggle.click(); });
      expect(toggle.getAttribute("aria-expanded")).toBe("false");
      expect(toggle.getAttribute("aria-label")).toBe("展开缩放控件");
      expect(body.getAttribute("data-open")).toBe("false");
    } finally {
      act(() => root.unmount());
      host.remove();
      (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = prev;
    }
  });
});
