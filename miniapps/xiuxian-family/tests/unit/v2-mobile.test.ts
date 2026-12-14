// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import type { RoleInfo1Row } from "../../src/core/types.js";
import { layoutFamilyTree, TREE_SLOT_W } from "../../src/ui/shell/familyTree.js";
import { ResourceBar } from "../../src/ui/shell/ResourceBar.js";

/**
 * 手机浏览器适配口径（公网/真机 360–430 宽，宿主窗口硬下限 480 之外的真实视口）：
 * 1. 布局骨架全在 shell.css / responsive.css，组件不写内联布局样式（否则窄屏断点改不动）；
 * 2. 窄屏槽宽收窄是「布局参数」而不是「整棵树缩放」，不压小节点触控目标与文字；
 * 3. index.html 开 viewport-fit=cover + theme-color + favicon，壳层顶栏/底栏吃到安全区留白。
 */

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function rows(): Record<string, RoleInfo1Row> {
  const mk = (id: number, extra: Record<string, unknown> = {}) => ({ id, peiou: 0, child: [], ...extra });
  return {
    "1": mk(1, { peiou: 9, child: [2, 3, 4] }),
    "9": mk(9),
    "2": mk(2),
    "3": mk(3),
    "4": mk(4),
  } as unknown as Record<string, RoleInfo1Row>;
}

describe("移动端布局参数（槽宽 / 响应式 / 安全区）", () => {
  it("默认槽宽 150 不变：夫妇 + 仨孩子并排 450 宽", () => {
    expect(TREE_SLOT_W).toBe(150);
    expect(layoutFamilyTree(rows(), 1).width).toBe(450);
  });

  it("窄屏槽宽 112：同结构收成 336 宽，夫妇中心距随槽宽", () => {
    const narrow = layoutFamilyTree(rows(), 1, 112);
    expect(narrow.width).toBe(336);
    const primary = narrow.persons.find((p) => p.id === 1)!;
    const spouse = narrow.persons.find((p) => p.id === 9)!;
    expect(spouse.x - primary.x).toBe(112);
    // 宽槽下的同一结构不能跟着变：显式传参才收窄
    const wide = layoutFamilyTree(rows(), 1);
    expect(wide.persons.find((p) => p.id === 9)!.x - wide.persons.find((p) => p.id === 1)!.x).toBe(150);
  });

  it("ResourceBar 不再写内联布局样式（窄屏断点才能接管栅格与内边距）", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    act(() => {
      root.render(createElement(ResourceBar, {
        resources: [
          { key: "gold", label: "灵石", value: 9001000 },
          { key: "diamond", label: "仙晶", value: 90000 },
        ],
      }));
    });
    try {
      expect(host.querySelector(".wx-shell-resource-chips")?.getAttribute("style")).toBeNull();
      expect(host.querySelector(".wx-shell-resource-chip")?.getAttribute("style")).toBeNull();
      expect(host.querySelector(".wx-shell-chip-text")?.getAttribute("style")).toBeNull();
      expect(host.querySelector(".wx-shell-top-btn")?.getAttribute("style")).toBeNull();
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });
});
