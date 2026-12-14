// @vitest-environment jsdom
/**
 * 成员详情「亲属」分区（第 25 批）：
 * memberKin 口径（过滤/去重/顺序/字段）、jsdom 真渲染的三组芯片、窗内跳转、折叠摘要与孤立成员。
 */
import { describe, expect, it } from "vitest";
import { act, createElement, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { MemberDetailView, memberKin } from "../../src/ui/windows/MemberDetail.js";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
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

interface KinSeed {
  data: SaveData;
  ids: { father: number; mother: number; self: number; spouse: number; c1: number; c2: number; c3: number };
}

/** 1 父、2 母、3 本人、4 配偶、5 子女、6 已故子女、7 胚胎子女（均自增 id，从 1 开始）。 */
function seedKin(): KinSeed {
  const data = newSave();
  const father = addMember(data, { xing: "李", ming: "父", tabId: 1, jinjie: 5, age: 55, death: 0, embryonic: 0 });
  const mother = addMember(data, { xing: "王", ming: "母", tabId: 1, jinjie: 2, age: 50, death: 0, embryonic: 0 });
  const self = addMember(data, {
    xing: "李",
    ming: "本",
    tabId: 2,
    jinjie: 5,
    age: 30,
    death: 0,
    embryonic: 0,
    parent1: father,
    parent2: mother,
    peiou: 0,
    child: [],
  });
  const spouse = addMember(data, { xing: "王", ming: "配", tabId: 2, jinjie: 5, age: 28, death: 0, embryonic: 0 });
  const c1 = addMember(data, { xing: "李", ming: "大", tabId: 3, jinjie: 1, age: 2, death: 0, embryonic: 0 });
  const c2 = addMember(data, { xing: "李", ming: "故", tabId: 3, jinjie: 3, age: 24, death: 1, embryonic: 0 });
  const c3 = addMember(data, { xing: "李", ming: "胎", tabId: 3, jinjie: 0, age: 0, death: 0, embryonic: 1 });
  const me = data.roleInfo1.objs[String(self)];
  me.peiou = spouse;
  me.child = [c1, c2, c3, 999, 0, c1, self];
  data.shijiaInfo.jzId = self;
  return { data, ids: { father, mother, self, spouse, c1, c2, c3 } };
}

describe("memberKin 纯函数", () => {
  it("按父母/配偶/子女分组并映射字段，过滤不存在/为 0/重复/自己的候选", () => {
    const { data, ids } = seedKin();
    expect(ids).toEqual({ father: 1, mother: 2, self: 3, spouse: 4, c1: 5, c2: 6, c3: 7 });

    const kin = memberKin(data, defaultGameConfig, ids.self);
    expect(kin.parents.map((k) => k.id)).toEqual([1, 2]);
    expect(kin.spouse.map((k) => k.id)).toEqual([4]);
    // 999 无行、0 非正、5 重复、3 是自己，均被过滤；子女保持 child 数组原顺序。
    expect(kin.children.map((k) => k.id)).toEqual([5, 6, 7]);

    expect(kin.parents[0]).toEqual({
      id: 1,
      name: "李父",
      generation: 1,
      realm: "淬体五层",
      alive: true,
      embryonic: false,
      age: 55,
    });
    expect(kin.parents[1]).toEqual({
      id: 2,
      name: "王母",
      generation: 1,
      realm: "淬体二层",
      alive: true,
      embryonic: false,
      age: 50,
    });
    expect(kin.spouse[0]).toEqual({
      id: 4,
      name: "王配",
      generation: 2,
      realm: "淬体五层",
      alive: true,
      embryonic: false,
      age: 28,
    });
    expect(kin.children[0]).toEqual({
      id: 5,
      name: "李大",
      generation: 3,
      realm: "淬体一层",
      alive: true,
      embryonic: false,
      age: 2,
    });
    expect(kin.children[1]).toEqual({
      id: 6,
      name: "李故",
      generation: 3,
      realm: "淬体三层",
      alive: false,
      embryonic: false,
      age: 24,
    });
    expect(kin.children[2]).toEqual({
      id: 7,
      name: "李胎",
      generation: 3,
      realm: "境界未知",
      alive: true,
      embryonic: true,
      age: 0,
    });
  });

  it("重复父母去重、配偶指向自己时为空、子女保持原数组顺序", () => {
    const { data, ids } = seedKin();
    const me = data.roleInfo1.objs[String(ids.self)];
    me.parent2 = me.parent1;
    me.peiou = me.id;
    me.child = [ids.c3, ids.c1, ids.c2, ids.c1];

    const kin = memberKin(data, defaultGameConfig, ids.self);
    expect(kin.parents.map((k) => k.id)).toEqual([1]);
    expect(kin.spouse).toEqual([]);
    expect(kin.children.map((k) => k.id)).toEqual([7, 5, 6]);
  });

  it("孤立成员与不存在的 roleId 都返回三空组", () => {
    const solo = newSave();
    const only = addMember(solo, { xing: "李", ming: "孤", tabId: 1, jinjie: 1, age: 20, death: 0, embryonic: 0 });
    const empty = { parents: [], spouse: [], children: [] };
    expect(memberKin(solo, defaultGameConfig, only)).toEqual(empty);
    expect(memberKin(solo, defaultGameConfig, 424242)).toEqual(empty);

    const { data } = seedKin();
    expect(memberKin(data, defaultGameConfig, 999)).toEqual(empty);
  });

  it("姓名/世代/年龄字段缺失或类型异常时回退为 #id / 0 / 0 且不抛错", () => {
    const data = newSave();
    const bad = addMember(data, { death: 0, embryonic: 0 });
    const row = data.roleInfo1.objs[String(bad)] as unknown as Record<string, unknown>;
    delete row.xing;
    delete row.ming;
    delete row.age;
    // 让别人（holder）把 bad 列为子女，才能从 memberKin 里读到 bad 的摘要。
    const holder = addMember(data, { xing: "李", ming: "托", tabId: 1, jinjie: 1, age: 40, child: [bad] });

    row.tabId = Number.NaN;
    expect(memberKin(data, defaultGameConfig, holder).children).toEqual([
      { id: bad, name: "#" + bad, generation: 0, realm: "境界未知", alive: true, embryonic: false, age: 0 },
    ]);

    row.tabId = "三代";
    const k = memberKin(data, defaultGameConfig, holder).children[0];
    expect(k.id).toBe(bad);
    expect(k.name).toBe("#" + bad);
    expect(k.generation).toBe(0);
    expect(k.age).toBe(0);
    expect(k.realm).toBe("境界未知");
    expect(k.alive).toBe(true);
    expect(k.embryonic).toBe(false);
  });
});

describe("成员详情亲属分区（jsdom 真渲染）", () => {
  it("三组顺序与芯片归属正确，状态/年龄/aria-label 文案符合口径", () => {
    const { data, ids } = seedKin();
    const { host, root } = render(createElement(MemberDetailView, { ctx: ctxOf(data, { roleId: ids.self }) as never }));
    try {
      expect(host.querySelector('[data-testid="member-kin"]')).not.toBeNull();
      const groups = Array.from(host.querySelectorAll(".wx-mbr-kin-group")).map((g) => g.getAttribute("data-testid"));
      expect(groups).toEqual(["member-kin-parents", "member-kin-spouse", "member-kin-children"]);

      const group = (key: string): HTMLElement =>
        host.querySelector('[data-testid="member-kin-' + key + '"]') as HTMLElement;
      expect(group("parents").querySelector('[data-testid="member-kin-person-1"]')).not.toBeNull();
      expect(group("parents").querySelector('[data-testid="member-kin-person-2"]')).not.toBeNull();
      expect(group("spouse").querySelector('[data-testid="member-kin-person-4"]')).not.toBeNull();
      expect(group("children").querySelectorAll('[data-testid^="member-kin-person-"]').length).toBe(3);
      expect(group("children").querySelector('[data-testid="member-kin-person-5"]')).not.toBeNull();
      expect(group("children").querySelector('[data-testid="member-kin-person-6"]')).not.toBeNull();
      expect(group("children").querySelector('[data-testid="member-kin-person-7"]')).not.toBeNull();
      // 组归属互不串组。
      expect(group("parents").querySelector('[data-testid="member-kin-person-4"]')).toBeNull();
      expect(group("children").querySelector('[data-testid="member-kin-person-1"]')).toBeNull();
      expect(group("spouse").querySelector('[data-testid="member-kin-person-5"]')).toBeNull();

      const dead = group("children").querySelector('[data-testid="member-kin-person-6"]') as HTMLElement;
      expect(dead.textContent).toContain("已故");
      expect(dead.textContent).toContain("享年 24 岁");

      const embryo = group("children").querySelector('[data-testid="member-kin-person-7"]') as HTMLElement;
      expect(embryo.textContent).toContain("孕育中");

      const father = group("parents").querySelector('[data-testid="member-kin-person-1"]') as HTMLElement;
      const aria = father.getAttribute("aria-label") ?? "";
      for (const part of ["李父", "在世", "第 1 代", "淬体五层", "55 岁", "点开看详情"]) {
        expect(aria).toContain(part);
      }
      expect(aria).toBe("李父（在世），第 1 代 · 淬体五层 · 55 岁；点开看详情");
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("点击父亲芯片切到父亲详情；点击已故子女芯片切到其详情且不显示切换条", () => {
    const { data, ids } = seedKin();
    const fatherView = render(createElement(MemberDetailView, { ctx: ctxOf(data, { roleId: ids.self }) as never }));
    try {
      expect(txt(fatherView.host, "member-name")).toBe("李本");
      act(() => {
        (fatherView.host.querySelector('[data-testid="member-kin-person-1"]') as HTMLButtonElement).click();
      });
      expect(txt(fatherView.host, "member-name")).toBe("李父");
      expect(fatherView.host.querySelector('[data-testid="member-kin-person-6"]')).toBeNull();
    } finally {
      act(() => fatherView.root.unmount());
      fatherView.host.remove();
    }

    const deadView = render(createElement(MemberDetailView, { ctx: ctxOf(data, { roleId: ids.self }) as never }));
    try {
      expect(txt(deadView.host, "member-name")).toBe("李本");
      act(() => {
        (deadView.host.querySelector('[data-testid="member-kin-person-6"]') as HTMLButtonElement).click();
      });
      expect(txt(deadView.host, "member-name")).toBe("李故");
      expect(deadView.host.querySelector('[data-testid="member-nav"]')).toBeNull();
    } finally {
      act(() => deadView.root.unmount());
      deadView.host.remove();
    }
  });

  it("折叠亲属分区后显示摘要，再次点击展开", () => {
    const { data, ids } = seedKin();
    const { host, root } = render(createElement(MemberDetailView, { ctx: ctxOf(data, { roleId: ids.self }) as never }));
    try {
      const section = host.querySelector('[data-testid="member-kin"]')?.closest("section") as HTMLElement;
      expect(section).not.toBeNull();
      const head = (): HTMLButtonElement => section.querySelector("button.wx-section-head") as HTMLButtonElement;
      expect(head().textContent).toContain("亲属");
      expect(head().getAttribute("aria-expanded")).toBe("true");

      act(() => head().click());
      expect(head().getAttribute("aria-expanded")).toBe("false");
      expect((section.querySelector(".wx-section-summary")?.textContent ?? "").trim()).toBe("父母 2 · 配偶 1 · 子女 3");

      act(() => head().click());
      expect(head().getAttribute("aria-expanded")).toBe("true");
      expect(section.querySelector(".wx-section-summary")).toBeNull();
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("孤立成员三组各显示「无记录」且没有亲属芯片按钮", () => {
    const solo = newSave();
    const only = addMember(solo, { xing: "李", ming: "孤", tabId: 1, jinjie: 1, age: 20, death: 0, embryonic: 0 });
    solo.shijiaInfo.jzId = only;
    const { host, root } = render(createElement(MemberDetailView, { ctx: ctxOf(solo, { roleId: only }) as never }));
    try {
      const kin = host.querySelector('[data-testid="member-kin"]') as HTMLElement;
      for (const key of ["parents", "spouse", "children"]) {
        const g = kin.querySelector('[data-testid="member-kin-' + key + '"]') as HTMLElement;
        expect((g.querySelector(".wx-mbr-kin-none")?.textContent ?? "").trim()).toBe("无记录");
      }
      expect(host.querySelectorAll('[data-testid^="member-kin-person-"]').length).toBe(0);
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });
});
