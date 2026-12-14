// @vitest-environment jsdom
/**
 * 成员详情「上一位 / 下一位」切换（第 20 批，二轮诊断 P1-6）：
 * 顺序口径、两端回绕、真渲染点击与已故 / 单成员时不显示。
 */
import { describe, expect, it } from "vitest";
import { act, createElement, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { MemberDetailView, memberNavIds, memberNavTarget } from "../../src/ui/windows/MemberDetail.js";
import type { SaveData } from "../../src/core/types.js";
import { addMember, newSave } from "./fixture-helpers.js";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function ctxOf(data: SaveData, payload?: unknown) {
  return {
    data,
    mutate: (fn: () => void) => fn(),
    close: () => undefined,
    open: () => undefined,
    payload,
    refresh: () => undefined,
  };
}

function seedMixed(): { data: SaveData; jz: number; a: number; dead: number; embryo: number } {
  const data = newSave();
  const a = addMember(data, { xing: "李", ming: "甲", stamp: 1, embryonic: 0, death: 0, age: 20, jinjie: 1, tianz: 80 } as never);
  const dead = addMember(data, { xing: "李", ming: "故", stamp: 1, embryonic: 0, death: 1, age: 60, jinjie: 1, tianz: 80 } as never);
  const jz = addMember(data, { xing: "李", ming: "族", stamp: 1, embryonic: 0, death: 0, age: 30, jinjie: 2, tianz: 80 } as never);
  const embryo = addMember(data, { xing: "李", ming: "胎", stamp: 1, embryonic: 1, death: 0, age: 0, jinjie: 0, tianz: 80 } as never);
  data.shijiaInfo.jzId = jz;
  return { data, jz, a, dead, embryo };
}

function render(element: ReactElement): { host: HTMLElement; root: ReturnType<typeof createRoot> } {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => {
    root.render(element);
  });
  return { host, root };
}

const txt = (host: HTMLElement, testId: string): string =>
  (host.querySelector('[data-testid="' + testId + '"]')?.textContent ?? "").trim();

describe("成员详情切换顺序（memberNavIds / memberNavTarget）", () => {
  it("族长首位、其余在世按 id 升序；已故与胚胎不进列表", () => {
    const { data, jz, a } = seedMixed();
    expect(memberNavIds(data)).toEqual([jz, a]);
  });

  it("两端回绕；不在列表或空列表返回 null", () => {
    expect(memberNavTarget([7, 3], 7, -1)).toBe(3);
    expect(memberNavTarget([7, 3], 7, 1)).toBe(3);
    expect(memberNavTarget([7, 3], 3, 1)).toBe(7);
    expect(memberNavTarget([7, 3], 99, 1)).toBeNull();
    expect(memberNavTarget([], 7, 1)).toBeNull();
    expect(memberNavTarget([7], 7, 1)).toBe(7);
  });
});

describe("成员详情切换条（jsdom 真渲染）", () => {
  it("点击下一位 / 上一位切换成员与位置，越界回绕", () => {
    const { data, a } = seedMixed();
    const { host, root } = render(createElement(MemberDetailView, { ctx: ctxOf(data, { roleId: a }) as never }));
    try {
      expect(txt(host, "member-name")).toBe("李甲");
      expect(txt(host, "member-nav-pos")).toBe("在世第 2 / 2 位");
      // 末位点「下一位」回绕到首位（族长）。
      act(() => {
        (host.querySelector('[data-testid="member-next"]') as HTMLButtonElement).click();
      });
      expect(txt(host, "member-name")).toBe("李族");
      expect(txt(host, "member-nav-pos")).toBe("在世第 1 / 2 位");
      // 首位点「上一位」回绕到末位。
      act(() => {
        (host.querySelector('[data-testid="member-prev"]') as HTMLButtonElement).click();
      });
      expect(txt(host, "member-name")).toBe("李甲");
      // 中间正常前进：末位点「上一位」到首位。
      act(() => {
        (host.querySelector('[data-testid="member-prev"]') as HTMLButtonElement).click();
      });
      expect(txt(host, "member-name")).toBe("李族");
      expect(txt(host, "member-nav-pos")).toBe("在世第 1 / 2 位");
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("已故成员与仅有 1 位在世成员时不显示切换条", () => {
    const { data, dead } = seedMixed();
    const deadView = render(createElement(MemberDetailView, { ctx: ctxOf(data, { roleId: dead }) as never }));
    try {
      expect(deadView.host.querySelector('[data-testid="member-nav"]')).toBeNull();
    } finally {
      act(() => deadView.root.unmount());
      deadView.host.remove();
    }

    const solo = newSave();
    const only = addMember(solo, { xing: "李", ming: "孤", stamp: 1, embryonic: 0, death: 0, age: 20, jinjie: 1, tianz: 80 } as never);
    solo.shijiaInfo.jzId = only;
    const soloView = render(createElement(MemberDetailView, { ctx: ctxOf(solo, { roleId: only }) as never }));
    try {
      expect(soloView.host.querySelector('[data-testid="member-nav"]')).toBeNull();
      expect(txt(soloView.host, "member-name")).toBe("李孤");
    } finally {
      act(() => soloView.root.unmount());
      soloView.host.remove();
    }
  });

  it("从功能栏无 payload 进入：落到族长并显示切换条", () => {
    const { data } = seedMixed();
    const { host, root } = render(createElement(MemberDetailView, { ctx: ctxOf(data, undefined) as never }));
    try {
      expect(txt(host, "member-name")).toBe("李族");
      expect(host.querySelector('[data-testid="member-nav"]')).not.toBeNull();
      expect(txt(host, "member-nav-pos")).toBe("在世第 1 / 2 位");
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });
});
