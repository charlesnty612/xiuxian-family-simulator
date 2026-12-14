// @vitest-environment jsdom
/**
 * 家族编年史「族人名录」只读分区：纯函数口径（排序 / 境界名 / 在世已故 / 排除胚胎 / 名字回退）
 * 与 ChronicleWindow 真渲染（默认收起摘要、展开点击开成员详情、空态）。
 */
import { describe, expect, it, vi } from "vitest";
import { act, createElement, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import type { RoleInfo1Row, SaveData } from "../../src/core/types.js";
import type { WindowContext } from "../../src/ui/shell/types.js";
import { buildChronicle, chroniclePeople } from "../../src/ui/shell/chronicle.js";
import { ChronicleWindow } from "../../src/ui/windows/ChronicleWindow.js";
import { depsWith, newSave } from "./fixture-helpers.js";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function putMember(data: SaveData, id: number, over: Partial<RoleInfo1Row> = {}): void {
  data.roleInfo1.objs[String(id)] = { ...data.roleInfo1.obj, id, ...over };
  data.roleInfo2.objs[String(id)] = { ...data.roleInfo2.obj, id };
  data.roleInfo3.objs[String(id)] = { ...data.roleInfo3.obj, id };
  data.sysId = Math.max(Number(data.sysId), id);
}

/** 排序 / 排除胚胎用：gen1:5（含胚胎 7），gen2:9、3，gen3 胚胎 8（embryonic=2）。 */
function sortedSave(): SaveData {
  const data = newSave();
  putMember(data, 9, { tabId: 2, xing: "王", ming: "九", age: 31, jinjie: 9, death: 0, embryonic: 0 });
  putMember(data, 3, { tabId: 2, xing: "王", ming: "三", age: 28, jinjie: 5, death: 0, embryonic: 0 });
  putMember(data, 5, { tabId: 1, xing: "王", ming: "五", age: 60, jinjie: 5, death: 0, embryonic: 0 });
  putMember(data, 7, { tabId: 1, xing: "王", ming: "胎一", age: 0, jinjie: 0, death: 0, embryonic: 1 });
  putMember(data, 8, { tabId: 3, xing: "王", ming: "胎二", age: 0, jinjie: 0, death: 0, embryonic: 2 });
  return data;
}

/** 窗口渲染用：5 在世、9 已故、12 胚胎（排除）、21 缺世代且空名。 */
function windowSave(): SaveData {
  const data = newSave();
  putMember(data, 9, { tabId: 2, xing: "王", ming: "承", age: 31, jinjie: 9, death: 1, embryonic: 0 });
  putMember(data, 5, { tabId: 1, xing: "王", ming: "启", age: 60, jinjie: 5, death: 0, embryonic: 0 });
  putMember(data, 12, { tabId: 1, xing: "王", ming: "胎", age: 0, jinjie: 0, death: 0, embryonic: 1 });
  putMember(data, 21, { tabId: undefined as unknown as number, xing: "", ming: "", age: 18, jinjie: 5, death: 0, embryonic: 0 });
  data.shijiaInfo.jzId = 5;
  data.shijiaInfo.firstId = 5;
  return data;
}

function makeCtx(data: SaveData, open: WindowContext["open"]): WindowContext {
  return {
    data,
    mutate: (fn) => fn(),
    close: () => {},
    open,
    payload: undefined,
    refresh: () => {},
    requestReset: () => {},
    activateAcceleration: () => false,
  };
}

function mount(element: ReactElement): { host: HTMLElement; root: ReturnType<typeof createRoot> } {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => {
    root.render(element);
  });
  return { host, root };
}

function unmount(host: HTMLElement, root: ReturnType<typeof createRoot>): void {
  act(() => {
    root.unmount();
  });
  host.remove();
}

describe("chroniclePeople 纯函数口径", () => {
  it("按世代升序、同辈按 id 升序；embryonic >= 1 的胚胎行全部排除", () => {
    const people = chroniclePeople(sortedSave(), defaultGameConfig);
    expect(people.map((p) => p.id)).toEqual([5, 3, 9]);
    expect(people.map((p) => p.generation)).toEqual([1, 2, 2]);
    expect(people.some((p) => p.id === 7 || p.id === 8)).toBe(false);
  });

  it("境界名取真实 lz_realm 表，取不到回退 境界#jinjie", () => {
    const data = newSave();
    putMember(data, 1, { tabId: 1, xing: "王", ming: "五", jinjie: 5, age: 20, death: 0, embryonic: 0 });
    putMember(data, 2, { tabId: 1, xing: "王", ming: "虚", jinjie: 9999, age: 20, death: 0, embryonic: 0 });
    const people = chroniclePeople(data, defaultGameConfig);
    const known = people.find((p) => p.id === 1);
    const unknown = people.find((p) => p.id === 2);
    expect(known?.realm).toBe("淬体五层");
    expect(known?.jinjie).toBe(5);
    expect(unknown?.realm).toBe("境界#9999");
  });

  it("在世/已故、年龄；空名回退 #id，世代缺失默认 0", () => {
    const people = chroniclePeople(windowSave(), defaultGameConfig);
    expect(people.map((p) => p.id)).toEqual([21, 5, 9]);

    const alive = people.find((p) => p.id === 5);
    expect(alive).toEqual({
      id: 5,
      name: "王启",
      generation: 1,
      realm: "淬体五层",
      jinjie: 5,
      alive: true,
      age: 60,
    });

    const dead = people.find((p) => p.id === 9);
    expect(dead).toMatchObject({ name: "王承", generation: 2, realm: "淬体九层", alive: false, age: 31 });

    const nameless = people.find((p) => p.id === 21);
    expect(nameless).toMatchObject({ name: "#21", generation: 0, alive: true, age: 18 });
  });

  it("行内 id 缺失时用 objs 键；buildChronicle 透出 people 且不改存档", () => {
    const data = windowSave();
    const row = { ...data.roleInfo1.obj, xing: "苏", ming: "四一", tabId: 2, age: 20, jinjie: 5, death: 0, embryonic: 0 } as Record<string, unknown>;
    delete row.id;
    data.roleInfo1.objs["41"] = row as unknown as RoleInfo1Row;

    const before = JSON.stringify(data);
    const people = chroniclePeople(data, defaultGameConfig);
    expect(people.map((p) => p.id)).toEqual([21, 5, 9, 41]);
    expect(people.find((p) => p.id === 41)?.name).toBe("苏四一");

    const view = buildChronicle(data, depsWith(11));
    expect(view.people).toEqual(people);
    expect(view.alive).toBe(3);
    expect(view.dead).toBe(1);
    expect(JSON.stringify(data)).toBe(before);
  });
});

describe("ChronicleWindow 族人名录（jsdom 真渲染）", () => {
  it("默认收起时摘要给对人数；展开后按序渲染，点击族人打开成员详情", () => {
    const data = windowSave();
    const open = vi.fn();
    const { host, root } = mount(createElement(ChronicleWindow, { ctx: makeCtx(data, open) }));
    try {
      const section = host.querySelector('[data-testid="chronicle-roster-section"]') as HTMLElement;
      expect(section).not.toBeNull();
      const head = section.querySelector("button.wx-section-head") as HTMLButtonElement;
      expect(head.textContent).toContain("族人名录");
      expect(head.getAttribute("aria-expanded")).toBe("false");
      expect(section.querySelector(".wx-section-summary")?.textContent).toBe("共 3 人（在世 2 · 已故 1）");

      const rosterBefore = section.querySelector('[data-testid="chronicle-roster"]') as HTMLElement;
      expect(rosterBefore.closest(".wx-section-body")?.hasAttribute("hidden")).toBe(true);

      act(() => {
        head.click();
      });
      expect(head.getAttribute("aria-expanded")).toBe("true");
      expect(section.querySelector(".wx-section-summary")).toBeNull();
      expect(rosterBefore.closest(".wx-section-body")?.hasAttribute("hidden")).toBe(false);

      const buttons = Array.from(section.querySelectorAll('[data-testid="chronicle-roster"] button')) as HTMLButtonElement[];
      expect(buttons.map((b) => b.getAttribute("data-testid"))).toEqual([
        "chronicle-person-21",
        "chronicle-person-5",
        "chronicle-person-9",
      ]);
      expect(section.querySelector('[data-testid="chronicle-person-12"]')).toBeNull();

      const p5 = buttons[1]!;
      expect(p5.textContent).toContain("王启");
      expect(p5.textContent).toContain("在世");
      expect(p5.textContent).toContain("第 1 代 · 淬体五层 · 60 岁");
      expect(p5.textContent).not.toContain("享年");
      expect(p5.getAttribute("aria-label")).toContain("王启");
      expect(p5.getAttribute("aria-label")).toContain("第 1 代");
      expect(p5.getAttribute("aria-label")).toContain("淬体五层");
      expect(p5.getAttribute("aria-label")).toContain("60 岁");
      expect(p5.getAttribute("aria-label")).toContain("；点开看详情");

      const p9 = buttons[2]!;
      expect(p9.textContent).toContain("王承");
      expect(p9.textContent).toContain("已故");
      expect(p9.textContent).toContain("第 2 代 · 淬体九层 · 享年 31 岁");
      expect(p9.getAttribute("aria-label")).toContain("王承");
      expect(p9.getAttribute("aria-label")).toContain("享年 31 岁");
      expect(p9.getAttribute("aria-label")).toContain("；点开看详情");

      const p21 = buttons[0]!;
      expect(p21.textContent).toContain("#21");
      expect(p21.textContent).toContain("第 — 代 · 淬体五层 · 18 岁");
      expect(p21.getAttribute("aria-label")).toContain("#21");
      expect(p21.getAttribute("aria-label")).toContain("第 — 代");

      act(() => {
        p9.click();
      });
      expect(open).toHaveBeenCalledTimes(1);
      expect(open).toHaveBeenCalledWith("roster.memberDetail", { roleId: 9 });
    } finally {
      unmount(host, root);
    }
  });

  it("空名录用 EmptyState 空态，摘要人数为 0", () => {
    const data = newSave();
    const open = vi.fn();
    const { host, root } = mount(createElement(ChronicleWindow, { ctx: makeCtx(data, open) }));
    try {
      const section = host.querySelector('[data-testid="chronicle-roster-section"]') as HTMLElement;
      const head = section.querySelector("button.wx-section-head") as HTMLButtonElement;
      expect(section.querySelector(".wx-section-summary")?.textContent).toBe("共 0 人（在世 0 · 已故 0）");

      act(() => {
        head.click();
      });
      expect(section.querySelector('[data-testid="chronicle-roster"]')).toBeNull();
      expect(section.querySelector('[data-testid="chronicle-roster-filter"]')).toBeNull();
      expect(section.querySelector(".wx-empty")?.textContent).toContain("尚无族人名录");
      expect(open).not.toHaveBeenCalled();
    } finally {
      unmount(host, root);
    }
  });

  it("摘要按名录取数：共 N 人 = 在世 + 已故，胚胎异常行不进 N", () => {
    const data = windowSave();
    // 异常行：embryonic=2、death=0。名录排除它，但 buildChronicle 的 milestones 口径仍会计入 view.alive。
    putMember(data, 30, { tabId: 1, xing: "王", ming: "畸", age: 0, jinjie: 0, death: 0, embryonic: 2 });
    const view = buildChronicle(data, depsWith(7));
    expect(view.people.length).toBe(3);
    expect(view.alive).toBe(3);

    const { host, root } = mount(createElement(ChronicleWindow, { ctx: makeCtx(data, vi.fn()) }));
    try {
      const section = host.querySelector('[data-testid="chronicle-roster-section"]') as HTMLElement;
      expect(section.querySelector(".wx-section-summary")?.textContent).toBe("共 3 人（在世 2 · 已故 1）");

      act(() => {
        (section.querySelector("button.wx-section-head") as HTMLButtonElement).click();
      });
      const chipCount = (testId: string): string | null | undefined =>
        section.querySelector('[data-testid="' + testId + '"] .wx-chip-count')?.textContent;
      expect(chipCount("chronicle-roster-filter-all")).toBe("3");
      expect(chipCount("chronicle-roster-filter-alive")).toBe("2");
      expect(chipCount("chronicle-roster-filter-dead")).toBe("1");
      expect(section.querySelectorAll('[data-testid="chronicle-roster"] [data-testid^="chronicle-person-"]').length).toBe(3);
    } finally {
      unmount(host, root);
    }
  });

  it("展开态按世代升序分组：组头与族人 li 交替，组计数正确", () => {
    const data = windowSave();
    const { host, root } = mount(createElement(ChronicleWindow, { ctx: makeCtx(data, vi.fn()) }));
    try {
      const section = host.querySelector('[data-testid="chronicle-roster-section"]') as HTMLElement;
      act(() => {
        (section.querySelector("button.wx-section-head") as HTMLButtonElement).click();
      });
      const ul = section.querySelector('[data-testid="chronicle-roster"]') as HTMLElement;
      expect(ul).not.toBeNull();

      const items = Array.from(ul.children) as HTMLElement[];
      expect(items.map((el) => el.tagName)).toEqual(["LI", "LI", "LI", "LI", "LI", "LI"]);
      expect(items.map((el) => el.classList.contains("wx-chronicle-roster-group"))).toEqual([
        true, false, true, false, true, false,
      ]);
      expect(items.filter((el) => !el.classList.contains("wx-chronicle-roster-group")).map((el) =>
        (el.querySelector("button.wx-chronicle-person") as HTMLButtonElement).getAttribute("data-testid"),
      )).toEqual(["chronicle-person-21", "chronicle-person-5", "chronicle-person-9"]);

      const groupsEls = Array.from(ul.querySelectorAll("li.wx-chronicle-roster-group")) as HTMLElement[];
      expect(groupsEls.map((el) => el.getAttribute("data-testid"))).toEqual([
        "chronicle-roster-group-0",
        "chronicle-roster-group-1",
        "chronicle-roster-group-2",
      ]);
      expect(groupsEls.map((el) => el.textContent)).toEqual([
        "第 — 代1 人",
        "第 1 代1 人",
        "第 2 代1 人",
      ]);
      expect(groupsEls.map((el) => el.querySelector(".wx-chronicle-roster-group-count")?.textContent)).toEqual([
        "1 人",
        "1 人",
        "1 人",
      ]);
    } finally {
      unmount(host, root);
    }
  });

  it("筛选行切「已故 / 在世 / 全部」：族人、组头与 aria-pressed 同步变化", () => {
    const data = windowSave();
    const { host, root } = mount(createElement(ChronicleWindow, { ctx: makeCtx(data, vi.fn()) }));
    try {
      const section = host.querySelector('[data-testid="chronicle-roster-section"]') as HTMLElement;
      act(() => {
        (section.querySelector("button.wx-section-head") as HTMLButtonElement).click();
      });
      const filter = section.querySelector('[data-testid="chronicle-roster-filter"]') as HTMLElement;
      expect(filter.getAttribute("role")).toBe("group");
      expect(filter.getAttribute("aria-label")).toBe("筛选族人");

      const all = filter.querySelector('[data-testid="chronicle-roster-filter-all"]') as HTMLButtonElement;
      const alive = filter.querySelector('[data-testid="chronicle-roster-filter-alive"]') as HTMLButtonElement;
      const dead = filter.querySelector('[data-testid="chronicle-roster-filter-dead"]') as HTMLButtonElement;
      const persons = (): (string | null)[] =>
        Array.from(section.querySelectorAll("[data-testid^='chronicle-person-']")).map((el) => el.getAttribute("data-testid"));
      const groups = (): (string | null)[] =>
        Array.from(section.querySelectorAll("[data-testid^='chronicle-roster-group-']")).map((el) => el.getAttribute("data-testid"));
      const groupCounts = (): (string | null | undefined)[] =>
        Array.from(section.querySelectorAll(".wx-chronicle-roster-group-count")).map((el) => el.textContent);

      expect([all.getAttribute("aria-pressed"), alive.getAttribute("aria-pressed"), dead.getAttribute("aria-pressed")]).toEqual([
        "true", "false", "false",
      ]);
      expect(persons()).toEqual(["chronicle-person-21", "chronicle-person-5", "chronicle-person-9"]);
      expect(groups()).toEqual(["chronicle-roster-group-0", "chronicle-roster-group-1", "chronicle-roster-group-2"]);

      act(() => {
        dead.click();
      });
      expect([all.getAttribute("aria-pressed"), alive.getAttribute("aria-pressed"), dead.getAttribute("aria-pressed")]).toEqual([
        "false", "false", "true",
      ]);
      expect(persons()).toEqual(["chronicle-person-9"]);
      expect(groups()).toEqual(["chronicle-roster-group-2"]);
      expect(groupCounts()).toEqual(["1 人"]);

      act(() => {
        alive.click();
      });
      expect([all.getAttribute("aria-pressed"), alive.getAttribute("aria-pressed"), dead.getAttribute("aria-pressed")]).toEqual([
        "false", "true", "false",
      ]);
      expect(persons()).toEqual(["chronicle-person-21", "chronicle-person-5"]);
      expect(groups()).toEqual(["chronicle-roster-group-0", "chronicle-roster-group-1"]);
      expect(groupCounts()).toEqual(["1 人", "1 人"]);

      act(() => {
        all.click();
      });
      expect([all.getAttribute("aria-pressed"), alive.getAttribute("aria-pressed"), dead.getAttribute("aria-pressed")]).toEqual([
        "true", "false", "false",
      ]);
      expect(persons()).toEqual(["chronicle-person-21", "chronicle-person-5", "chronicle-person-9"]);
      expect(groups()).toEqual(["chronicle-roster-group-0", "chronicle-roster-group-1", "chronicle-roster-group-2"]);
    } finally {
      unmount(host, root);
    }
  });

  it("筛选结果为空：不渲染 ul，显示空态文案；切回在世恢复", () => {
    const data = newSave();
    putMember(data, 5, { tabId: 1, xing: "王", ming: "启", age: 60, jinjie: 5, death: 0, embryonic: 0 });
    const { host, root } = mount(createElement(ChronicleWindow, { ctx: makeCtx(data, vi.fn()) }));
    try {
      const section = host.querySelector('[data-testid="chronicle-roster-section"]') as HTMLElement;
      act(() => {
        (section.querySelector("button.wx-section-head") as HTMLButtonElement).click();
      });
      const dead = section.querySelector('[data-testid="chronicle-roster-filter-dead"]') as HTMLButtonElement;
      const alive = section.querySelector('[data-testid="chronicle-roster-filter-alive"]') as HTMLButtonElement;
      expect(dead.querySelector(".wx-chip-count")?.textContent).toBe("0");

      act(() => {
        dead.click();
      });
      expect(section.querySelector('[data-testid="chronicle-roster"]')).toBeNull();
      expect(section.querySelector('[data-testid="chronicle-roster-empty"]')?.textContent).toBe("还没有已故族人。");
      expect(dead.getAttribute("aria-pressed")).toBe("true");

      act(() => {
        alive.click();
      });
      expect(section.querySelector('[data-testid="chronicle-roster-empty"]')).toBeNull();
      const buttons = Array.from(
        section.querySelectorAll('[data-testid="chronicle-roster"] [data-testid^="chronicle-person-"]'),
      ).map((el) => el.getAttribute("data-testid"));
      expect(buttons).toEqual(["chronicle-person-5"]);
    } finally {
      unmount(host, root);
    }
  });
});

describe("buildChronicle 创始人口径", () => {
  it("jzId 指向真实成员行优先；失效退最小成员 id；firstId 不参与；空档尚未立族", () => {
    const data = windowSave();
    data.shijiaInfo.jzId = 999;
    data.shijiaInfo.firstId = 9;
    // firstId=9 指向已故的王承，但它是 lz_frist 模板行 id，不能当成员 id；回退到最小成员 id=5（王启）。
    expect(buildChronicle(data, depsWith(7)).founderName).toBe("王启");

    data.shijiaInfo.jzId = 9;
    expect(buildChronicle(data, depsWith(7)).founderName).toBe("王承");

    // jzId 行真实存在但空名：nameOf 退化为 "#21"，不能因 "#id" 再回退到最小成员。
    data.shijiaInfo.jzId = 21;
    expect(buildChronicle(data, depsWith(7)).founderName).toBe("#21");

    expect(buildChronicle(newSave(), depsWith(7)).founderName).toBe("（尚未立族）");
  });
});
