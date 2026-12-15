// @vitest-environment jsdom
/**
 * 第 13 轮（M3-3）家族编年史「人物之最」与「家族纪事」：
 * - 纯只读派生：从现有 roleSp + 角色字段生成，不改存档、不新增键；
 * - 排除胚胎、保留已故；同一族人同一类生平只留最早一条；sp1/sp7/sp8 不进纪事（各有专区）；
 * - 人物之最按世代→id→记录序取首位，子嗣数用 child 有效已出生子女计数；
 * - ChronicleWindow 真渲染：人物之最默认展开、家族纪事默认收起+分区筛选+点条目跳成员详情；
 * - 同实例原地追加 roleSp 后重渲染实时刷新。
 */
import { describe, expect, it, vi } from "vitest";
import { act, createElement, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import { appendLifeRecord, formatLifeRecordCells } from "../../src/core/roster.js";
import type { RoleInfo1Row, SaveData } from "../../src/core/types.js";
import type { WindowContext } from "../../src/ui/shell/types.js";
import {
  CHRONICLE_DEED_CATEGORIES,
  CHRONICLE_DEED_LIMIT,
  buildChronicle,
  chronicleDeeds,
  chronicleFirsts,
} from "../../src/ui/shell/chronicle.js";
import { ChronicleWindow } from "../../src/ui/windows/ChronicleWindow.js";
import { depsWith, newSave } from "./fixture-helpers.js";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function putMember(data: SaveData, id: number, over: Partial<RoleInfo1Row> = {}, sp?: string): void {
  data.roleInfo1.objs[String(id)] = { ...data.roleInfo1.obj, id, ...over };
  data.roleInfo2.objs[String(id)] = { ...data.roleInfo2.obj, id };
  data.roleInfo3.objs[String(id)] = { ...data.roleInfo3.obj, id };
  if (sp !== undefined) data.roleInfo4.roleSp[String(id)] = sp;
  data.sysId = Math.max(Number(data.sysId), id);
}

/**
 * 纪事/之最夹具：
 * 1 王启元（gen1，62 岁，在世，子嗣 [3,6,6,5,999,4] → 有效 3 名）：sp1(忽略)、sp9×2(保留首条)、sp10、sp2
 * 2 柳青（gen1，58 岁，在世，子嗣 [3,4] → 2 名）：sp11、sp9、sp17、sp16×2(保留首条)
 * 3 王启正（gen2，50 岁，在世，境界 52 最高）：sp17、sp21、sp10、sp16
 * 4 王启明（gen2，享年 88，已故，境界 46）：sp11、sp17、sp7、sp8
 * 5 王胎（gen2，胚胎）：roleSp 不应进任何纪事/之最
 * 6 王小明（gen3，10 岁）：无 roleSp，作为 id1 的有效子女存在
 */
function richnessSave(): SaveData {
  const data = newSave();
  putMember(
    data,
    1,
    { tabId: 1, xing: "王", ming: "启元", sex: 1, age: 62, jinjie: 9, death: 0, embryonic: 0, child: [3, 6, 6, 5, 999, 4] },
    "|sp1-20-4-5|sp9-38-2|sp9-40-2|sp10-40|sp2-30-210101",
  );
  putMember(
    data,
    2,
    { tabId: 1, xing: "柳", ming: "青", sex: 2, age: 58, jinjie: 5, death: 0, embryonic: 0, child: [3, 4] },
    "|sp11-12-1|sp9-30-1|sp17-50|sp16-20-1-3|sp16-25-1-4",
  );
  putMember(
    data,
    3,
    { tabId: 2, xing: "王", ming: "启正", sex: 1, age: 50, jinjie: 52, death: 0, embryonic: 0, child: [] },
    "|sp17-45|sp21-46-1|sp10-41|sp16-22-1-2",
  );
  putMember(
    data,
    4,
    { tabId: 2, xing: "王", ming: "启明", sex: 1, age: 88, jinjie: 46, death: 1, embryonic: 0, child: [] },
    "|sp11-13-2|sp17-40|sp7-26-1001|sp8-28-1002",
  );
  putMember(
    data,
    5,
    { tabId: 2, xing: "王", ming: "胎", sex: 1, age: 0, jinjie: 0, death: 0, embryonic: 1, child: [] },
    "|sp9-18-1|sp17-1",
  );
  putMember(data, 6, { tabId: 3, xing: "王", ming: "小明", sex: 1, age: 10, jinjie: 3, death: 0, embryonic: 0, child: [] });
  data.shijiaInfo.jzId = 1;
  data.shijiaInfo.firstId = 1;
  return data;
}

const EXPECTED_DEED_KEYS = [
  "1-9-1",
  "1-10-3",
  "1-2-4",
  "2-11-0",
  "2-9-1",
  "2-17-2",
  "2-16-3",
  "3-17-0",
  "3-21-1",
  "3-10-2",
  "3-16-3",
  "4-11-0",
  "4-17-1",
];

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

describe("chronicleDeeds 家族纪事纯函数口径", () => {
  it("按世代→id→记录序输出，同人同类只留首条；排除胚胎与 sp1/sp7/sp8；不含已故排除", () => {
    const data = richnessSave();
    const before = JSON.stringify(data);
    const view = chronicleDeeds(data, defaultGameConfig);

    expect(view.items.map((d) => d.key)).toEqual(EXPECTED_DEED_KEYS);
    expect(view.total).toBe(13);
    expect(view.items).toHaveLength(13);
    expect(view.limit).toBe(CHRONICLE_DEED_LIMIT);
    expect(view.category).toBe("all");
    expect(view.counts).toEqual({ bond: 4, dao: 5, fortune: 4 });
    expect(view.items.map((d) => d.kind)).not.toContain(1);
    expect(view.items.map((d) => d.kind)).not.toContain(7);
    expect(view.items.map((d) => d.kind)).not.toContain(8);

    // 胚胎 5（王胎）的 sp9/sp17 与重复段都不应出现
    expect(view.items.some((d) => d.memberId === 5 || d.name.includes("胎"))).toBe(false);
    expect(view.items.filter((d) => d.memberId === 1 && d.kind === 9)).toHaveLength(1);
    expect(view.items.find((d) => d.key === "1-9-1")?.text).toBe("38岁，与「柳青」缔结连理。");
    expect(view.items.find((d) => d.key === "1-9-1")?.age).toBe(38);
    expect(view.items.find((d) => d.key === "1-9-1")?.label).toBe("成婚");
    expect(view.items.find((d) => d.key === "1-9-1")?.category).toBe("bond");
    expect(view.items.find((d) => d.key === "1-9-1")?.categoryLabel).toBe("姻缘传承");

    expect(view.items.find((d) => d.key === "1-2-4")?.text).toBe("30岁，外出历练寻得重铁戟。");
    expect(view.items.find((d) => d.key === "2-11-0")).toMatchObject({
      memberId: 2,
      name: "柳青",
      alive: true,
      kind: 11,
      label: "觉醒印记",
      category: "dao",
      text: "12岁，觉醒印记「金石印记」。",
    });
    expect(view.items.find((d) => d.key === "3-21-1")?.text).toBe("46岁，开辟「一洞天」作修行洞天。");
    expect(view.items.find((d) => d.key === "1-10-3")?.text).toBe(
      formatLifeRecordCells(data, defaultGameConfig, 1, ["sp10", "40"]),
    );
    expect(view.items.find((d) => d.key === "2-16-3")?.text).toBe(
      formatLifeRecordCells(data, defaultGameConfig, 2, ["sp16", "20", "1", "3"]),
    );
    expect(view.items.find((d) => d.key === "2-16-3")?.age).toBe(20);

    // 已故族人 4 王启明保留，带 alive=false
    expect(view.items.find((d) => d.key === "4-17-1")).toMatchObject({ name: "王启明", alive: false, text: "40岁，结丹功成。" });

    // 每条文案都与族人详情生平同口径（存在于 formatLifeRecordCells 的输出中）
    expect(JSON.stringify(data)).toBe(before);
  });

  it("分区筛选与截断：total/counts 口径正确，limit 0 与非法 limit 兜底", () => {
    const data = richnessSave();
    const bond = chronicleDeeds(data, defaultGameConfig, { category: "bond" });
    expect(bond.items.map((d) => d.key)).toEqual(["1-9-1", "1-10-3", "2-9-1", "3-10-2"]);
    expect(bond.total).toBe(4);
    expect(bond.counts).toEqual({ bond: 4, dao: 5, fortune: 4 });
    expect(bond.category).toBe("bond");

    const dao = chronicleDeeds(data, defaultGameConfig, { category: "dao", limit: 2 });
    expect(dao.items.map((d) => d.key)).toEqual(["2-11-0", "2-17-2"]);
    expect(dao.total).toBe(5);
    expect(dao.limit).toBe(2);

    const fortune = chronicleDeeds(data, defaultGameConfig, { category: "fortune" });
    expect(fortune.items.map((d) => d.key)).toEqual(["1-2-4", "2-16-3", "3-21-1", "3-16-3"]);
    expect(fortune.total).toBe(4);

    const zero = chronicleDeeds(data, defaultGameConfig, { limit: 0 });
    expect(zero.items).toEqual([]);
    expect(zero.total).toBe(13);
    expect(zero.limit).toBe(0);

    const bad = chronicleDeeds(data, defaultGameConfig, { limit: Number.NaN });
    expect(bad.limit).toBe(CHRONICLE_DEED_LIMIT);
    expect(chronicleDeeds(data, defaultGameConfig).items.slice(0, 3).map((d) => d.key)).toEqual(
      ["1-9-1", "1-10-3", "1-2-4"],
    );
  });

  it("旧档/坏数据容错：空 roleSp、缺 roleInfo4、畸形段、未知 kind 都不抛错", () => {
    expect(chronicleDeeds(newSave(), defaultGameConfig)).toEqual({
      items: [],
      total: 0,
      limit: CHRONICLE_DEED_LIMIT,
      category: "all",
      counts: { bond: 0, dao: 0, fortune: 0 },
    });
    expect(chronicleFirsts(newSave(), defaultGameConfig)).toEqual([]);

    const data = newSave();
    putMember(data, 1, { tabId: 1, xing: "王", ming: "一", age: 30, jinjie: 5, death: 0, embryonic: 0 }, "|sp|sp9|spX-1|sp99-1-2|sp10-||sp10-30|");
    const view = chronicleDeeds(data, defaultGameConfig);
    expect(view.items.map((d) => d.kind)).toEqual([10]);
    expect(view.total).toBe(1);

    const broken = newSave();
    putMember(broken, 1, { tabId: 1, xing: "王", ming: "二", age: 31, jinjie: 5, death: 0, embryonic: 0 }, "|sp9-20-2");
    (broken as unknown as { roleInfo4: unknown }).roleInfo4 = undefined;
    expect(() => chronicleDeeds(broken, defaultGameConfig)).not.toThrow();
    expect(chronicleDeeds(broken, defaultGameConfig).total).toBe(0);
    // 仍在世成员字段派生的人物之最仍可读出境界最高，不依赖 roleSp
    expect(chronicleFirsts(broken, defaultGameConfig).map((f) => f.key)).toEqual(["highestRealm"]);
  });

  it("categories 常量顺序固定", () => {
    expect(CHRONICLE_DEED_CATEGORIES.map((c) => c.id)).toEqual(["bond", "dao", "fortune"]);
  });
});

describe("chronicleFirsts 人物之最纯函数口径", () => {
  it("派生首位结丹/首位觉醒/境界最高/子嗣最多/收服首功/剿灭首功/最长寿", () => {
    const data = richnessSave();
    const before = JSON.stringify(data);
    const firsts = chronicleFirsts(data, defaultGameConfig);
    expect(firsts.map((f) => f.key)).toEqual([
      "firstJiedan",
      "firstStamp",
      "highestRealm",
      "mostChildren",
      "firstConquer",
      "firstDestroy",
      "longestLife",
    ]);

    const realm52 = (defaultGameConfig.row("lz_realm", 52) as unknown as { name: string }).name;
    expect(firsts).toEqual([
      { key: "firstJiedan", label: "首位结丹", memberId: 2, name: "柳青", alive: true, detail: "50 岁结丹" },
      { key: "firstStamp", label: "首位觉醒印记", memberId: 2, name: "柳青", alive: true, detail: "12 岁觉醒「金石印记」" },
      { key: "highestRealm", label: "境界最高", memberId: 3, name: "王启正", alive: true, detail: realm52 },
      { key: "mostChildren", label: "子嗣最多", memberId: 1, name: "王启元", alive: true, detail: "3 名子女" },
      { key: "firstConquer", label: "收服首功", memberId: 4, name: "王启明", alive: false, detail: "26 岁收服「狼谷郑家」" },
      { key: "firstDestroy", label: "剿灭首功", memberId: 4, name: "王启明", alive: false, detail: "28 岁剿灭「犀山贾家」" },
      { key: "longestLife", label: "最长寿", memberId: 4, name: "王启明", alive: false, detail: "享年 88 岁" },
    ]);
    // 胚胎 5 的 sp17 不会抢首位结丹；已故 4 仍进榜
    expect(JSON.stringify(data)).toBe(before);
  });

  it("并列按世代→id 取先者；无已故不出最长寿；child 非数组/缺失行/缺表不抛错", () => {
    const data = newSave();
    putMember(data, 1, { tabId: 1, xing: "甲", ming: "一", age: 30, jinjie: 20, death: 0, embryonic: 0, child: [3, 4] as unknown as number[] });
    putMember(data, 2, { tabId: 2, xing: "乙", ming: "二", age: 30, jinjie: 20, death: 0, embryonic: 0, child: [7, 8, 9] });
    putMember(data, 3, { tabId: 3, xing: "丙", ming: "三", age: 30, jinjie: 20, death: 0, embryonic: 0, child: "bad" as unknown as number[] });
    putMember(data, 4, { tabId: 3, xing: "丁", ming: "四", age: 30, jinjie: 20, death: 0, embryonic: 0 });
    putMember(data, 7, { tabId: 4, xing: "戊", ming: "七", age: 1, jinjie: 0, death: 0, embryonic: 0 });
    putMember(data, 8, { tabId: 4, xing: "戊", ming: "八", age: 0, jinjie: 0, death: 0, embryonic: 1 });
    putMember(data, 9, { tabId: 4, xing: "戊", ming: "九", age: 1, jinjie: 0, death: 0, embryonic: 0 });
    data.roleInfo4.roleSp["1"] = "|sp11-10-9999|sp11-12-1|sp9-20-2";
    data.roleInfo4.roleSp["2"] = "|sp11-9-1";
    data.roleInfo4.roleSp["3"] = "|sp17-33";

    const firsts = chronicleFirsts(data, defaultGameConfig);
    const map = new Map(firsts.map((f) => [f.key, f]));
    // 首位觉醒：成员 1（gen1）先于成员 2，且只取同人第一条 sp11（缺表行回落 印记#9999）
    expect(map.get("firstStamp")).toMatchObject({ memberId: 1, name: "甲一", detail: "10 岁觉醒「印记#9999」" });
    // 首位结丹：成员 3 的 sp17（其他成员无记录）
    expect(map.get("firstJiedan")).toMatchObject({ memberId: 3, name: "丙三", detail: "33 岁结丹" });
    // 最高境界并列 20：按世代→id 取成员 1
    expect(map.get("highestRealm")).toMatchObject({ memberId: 1, name: "甲一" });
    // 子嗣最多：成员 2 的 [7,8,9] 中 8 是胚胎 → 有效 2；成员 1 的 [3,4] 中 3 的 child 非法 → 仍 2；并列取世代/ id 更小的成员 1
    expect(map.get("mostChildren")).toMatchObject({ memberId: 1, detail: "2 名子女" });
    // 无已故成员则不出最长寿；无收服/剿灭记录则不出对应条目
    expect(map.has("longestLife")).toBe(false);
    expect(map.has("firstConquer")).toBe(false);
    expect(map.has("firstDestroy")).toBe(false);
  });

  it("sp7/sp8 缺对手家族行与缺印记行均有兜底名", () => {
    const data = newSave();
    putMember(data, 1, { tabId: 1, xing: "王", ming: "一", age: 30, jinjie: 5, death: 0, embryonic: 0 }, "|sp7-20-99999|sp8-21-99998|sp11-15-99997");
    const firsts = chronicleFirsts(data, defaultGameConfig);
    const byKey = new Map(firsts.map((f) => [f.key, f]));
    expect(byKey.get("firstConquer")?.detail).toBe("20 岁收服「对手家族」");
    expect(byKey.get("firstDestroy")?.detail).toBe("21 岁剿灭「对手家族」");
    expect(byKey.get("firstStamp")?.detail).toBe("15 岁觉醒「印记#99997」");
  });
});

describe("buildChronicle 追加 deeds/firsts 后旧字段不回归", () => {
  it("view.deeds / view.firsts 与独立调用一致；旧字段快照不回归；纯读零写盘", () => {
    const data = richnessSave();
    const before = JSON.stringify(data);
    const view = buildChronicle(data, depsWith(11));
    expect(view.deeds).toEqual(chronicleDeeds(data, defaultGameConfig));
    expect(view.firsts).toEqual(chronicleFirsts(data, defaultGameConfig));
    expect(view.founderName).toBe("王启元");
    expect(view.year).toBe(data.base.year);
    expect(view.realms.map((r) => r.realmId)).toContain(9);
    expect(view.conquests.map((c) => c.kind)).toEqual(["收服", "剿灭"]);
    expect(view.people.map((p) => p.id)).toEqual([1, 2, 3, 4, 6]);
    expect(Object.keys(view).sort()).toEqual(
      ["alive", "conquests", "dead", "deeds", "firsts", "founderName", "generations", "milestones", "people", "realms", "year"],
    );
    expect(JSON.stringify(data)).toBe(before);
  });
});

describe("ChronicleWindow 人物之最 + 家族纪事（jsdom 真渲染）", () => {
  it("人物之最默认展开并可点开成员详情；家族纪事默认收起、摘要条数正确", () => {
    const data = richnessSave();
    const open = vi.fn();
    const { host, root } = mount(createElement(ChronicleWindow, { ctx: makeCtx(data, open) }));
    try {
      const firstsSec = host.querySelector('[data-testid="chronicle-firsts-section"]') as HTMLElement;
      expect(firstsSec).not.toBeNull();
      expect((firstsSec.querySelector("button.wx-section-head") as HTMLButtonElement).getAttribute("aria-expanded")).toBe("true");
      const firstBtns = Array.from(firstsSec.querySelectorAll('[data-testid="chronicle-firsts"] button')) as HTMLButtonElement[];
      expect(firstBtns.map((b) => b.getAttribute("data-testid"))).toEqual([
        "chronicle-first-firstJiedan",
        "chronicle-first-firstStamp",
        "chronicle-first-highestRealm",
        "chronicle-first-mostChildren",
        "chronicle-first-firstConquer",
        "chronicle-first-firstDestroy",
        "chronicle-first-longestLife",
      ]);
      expect(firstBtns[0]!.textContent).toContain("首位结丹");
      expect(firstBtns[0]!.textContent).toContain("柳青");
      expect(firstBtns[0]!.textContent).toContain("50 岁结丹");
      expect(firstBtns[0]!.getAttribute("aria-label")).toBe("首位结丹：柳青，50 岁结丹；点开看详情");
      expect(firstBtns[4]!.textContent).toContain("收服首功");
      expect(firstBtns[4]!.textContent).toContain("王启明");
      expect(firstBtns[4]!.textContent).toContain("已故");
      expect(firstBtns[4]!.textContent).toContain("26 岁收服「狼谷郑家」");
      expect(firstBtns[4]!.getAttribute("aria-label")).toBe("收服首功：王启明（已故），26 岁收服「狼谷郑家」；点开看详情");

      act(() => {
        firstBtns[1]!.click();
      });
      expect(open).toHaveBeenCalledTimes(1);
      expect(open).toHaveBeenCalledWith("roster.memberDetail", { roleId: 2 });

      const deedsSec = host.querySelector('[data-testid="chronicle-deeds-section"]') as HTMLElement;
      const deedsHead = deedsSec.querySelector("button.wx-section-head") as HTMLButtonElement;
      expect(deedsHead.getAttribute("aria-expanded")).toBe("false");
      expect(deedsSec.querySelector(".wx-section-summary")?.textContent).toBe("共 13 条");
      const deedsListBefore = deedsSec.querySelector('[data-testid="chronicle-deeds"]') as HTMLElement;
      expect(deedsListBefore.closest(".wx-section-body")?.hasAttribute("hidden")).toBe(true);
    } finally {
      unmount(host, root);
    }
  });

  it("展开家族纪事：13 条按序渲染，已故标记与文案正确，点条目跳成员详情，无多出截断说明", () => {
    const data = richnessSave();
    const open = vi.fn();
    const { host, root } = mount(createElement(ChronicleWindow, { ctx: makeCtx(data, open) }));
    try {
      const deedsSec = host.querySelector('[data-testid="chronicle-deeds-section"]') as HTMLElement;
      act(() => {
        (deedsSec.querySelector("button.wx-section-head") as HTMLButtonElement).click();
      });
      expect(deedsSec.querySelector(".wx-section-summary")).toBeNull();
      expect(deedsSec.querySelector('[data-testid="chronicle-deeds-more"]')).toBeNull();

      const buttons = Array.from(
        deedsSec.querySelectorAll('[data-testid="chronicle-deeds"] button.wx-chronicle-deed'),
      ) as HTMLButtonElement[];
      expect(buttons.map((b) => b.getAttribute("data-testid"))).toEqual(
        EXPECTED_DEED_KEYS.map((k) => "chronicle-deed-" + k),
      );

      const first = buttons[0]!;
      expect(first.textContent).toContain("王启元");
      expect(first.textContent).toContain("成婚");
      expect(first.textContent).toContain("38岁，与「柳青」缔结连理。");
      expect(first.getAttribute("aria-label")).toBe("王启元，成婚：38岁，与「柳青」缔结连理。；点开看详情");

      // 胚胎 王胎 不在列表中
      expect(deedsSec.textContent).not.toContain("王胎");
      expect(deedsSec.textContent).not.toContain("sp9");

      // 已故成员 4 的条目带「已故」标签
      const dead = deedsSec.querySelector('[data-testid="chronicle-deed-4-17-1"]') as HTMLButtonElement;
      expect(dead.textContent).toContain("王启明");
      expect(dead.textContent).toContain("已故");
      expect(dead.textContent).toContain("40岁，结丹功成。");
      expect(dead.getAttribute("aria-label")).toBe("王启明（已故），完成结丹：40岁，结丹功成。；点开看详情");

      act(() => {
        first.click();
      });
      expect(open).toHaveBeenCalledTimes(1);
      expect(open).toHaveBeenCalledWith("roster.memberDetail", { roleId: 1 });
    } finally {
      unmount(host, root);
    }
  });

  it("分区筛选 Chip：计数、aria-pressed 与列表同步；空分区显示空态文案", () => {
    const data = richnessSave();
    const { host, root } = mount(createElement(ChronicleWindow, { ctx: makeCtx(data, vi.fn()) }));
    try {
      const deedsSec = host.querySelector('[data-testid="chronicle-deeds-section"]') as HTMLElement;
      act(() => {
        (deedsSec.querySelector("button.wx-section-head") as HTMLButtonElement).click();
      });
      const filter = deedsSec.querySelector('[data-testid="chronicle-deed-filter"]') as HTMLElement;
      expect(filter.getAttribute("role")).toBe("group");
      expect(filter.getAttribute("aria-label")).toBe("筛选家族纪事");
      const chip = (cat: string): HTMLButtonElement =>
        filter.querySelector('[data-testid="chronicle-deed-filter-' + cat + '"]') as HTMLButtonElement;
      const counts = (): (string | null | undefined)[] =>
        ["all", "bond", "dao", "fortune"].map((c) => chip(c).querySelector(".wx-chip-count")?.textContent);
      const keys = (): (string | null)[] =>
        Array.from(deedsSec.querySelectorAll('[data-testid="chronicle-deeds"] button')).map((b) =>
          b.getAttribute("data-testid")?.replace("chronicle-deed-", "") ?? null,
        );

      expect(counts()).toEqual(["13", "4", "5", "4"]);
      expect(["all", "bond", "dao", "fortune"].map((c) => chip(c).getAttribute("aria-pressed"))).toEqual([
        "true", "false", "false", "false",
      ]);

      act(() => {
        chip("bond").click();
      });
      expect(["all", "bond", "dao", "fortune"].map((c) => chip(c).getAttribute("aria-pressed"))).toEqual([
        "false", "true", "false", "false",
      ]);
      expect(keys()).toEqual(["1-9-1", "1-10-3", "2-9-1", "3-10-2"]);
      expect(deedsSec.querySelector('[data-testid="chronicle-deeds-more"]')).toBeNull();

      act(() => {
        chip("fortune").click();
      });
      expect(keys()).toEqual(["1-2-4", "2-16-3", "3-21-1", "3-16-3"]);

      act(() => {
        chip("all").click();
      });
      expect(keys()).toEqual(EXPECTED_DEED_KEYS);
    } finally {
      unmount(host, root);
    }
  });

  it("某分区暂无纪事：保留筛选行并显示空态文案", () => {
    const data = newSave();
    putMember(data, 1, { tabId: 1, xing: "王", ming: "一", age: 30, jinjie: 5, death: 0, embryonic: 0 }, "|sp9-20-2");
    const { host, root } = mount(createElement(ChronicleWindow, { ctx: makeCtx(data, vi.fn()) }));
    try {
      const deedsSec = host.querySelector('[data-testid="chronicle-deeds-section"]') as HTMLElement;
      expect(deedsSec.querySelector(".wx-section-summary")?.textContent).toBe("共 1 条");
      act(() => {
        (deedsSec.querySelector("button.wx-section-head") as HTMLButtonElement).click();
      });
      const dao = deedsSec.querySelector('[data-testid="chronicle-deed-filter-dao"]') as HTMLButtonElement;
      expect(dao.querySelector(".wx-chip-count")?.textContent).toBe("0");
      act(() => {
        dao.click();
      });
      expect(deedsSec.querySelector('[data-testid="chronicle-deeds"]')).toBeNull();
      expect(deedsSec.querySelector('[data-testid="chronicle-deeds-empty"]')?.textContent).toBe("这一类暂时还没有纪事。");
    } finally {
      unmount(host, root);
    }
  });

  it("超过上限时只渲染前 24 条并给出截断说明（total 仍为全量）", () => {
    const data = newSave();
    const raw =
      "|sp2-30-210101|sp3-30-1|sp4-30-2-1|sp5-30-210101|sp6-30-1|sp9-30-2|sp10-30|sp11-30-1|sp12-30-1|" +
      "sp13-30-1|sp14-30-1|sp15-30|sp16-30-1-2|sp17-30|sp18-30-1|sp19-30-2-1|sp20-30-1|sp21-30-1";
    putMember(data, 1, { tabId: 1, xing: "王", ming: "一", age: 40, jinjie: 5, death: 0, embryonic: 0 }, raw);
    putMember(data, 2, { tabId: 2, xing: "王", ming: "二", age: 30, jinjie: 5, death: 0, embryonic: 0 }, raw);
    const view = chronicleDeeds(data, defaultGameConfig);
    expect(view.total).toBe(36);
    expect(view.items).toHaveLength(CHRONICLE_DEED_LIMIT);

    const { host, root } = mount(createElement(ChronicleWindow, { ctx: makeCtx(data, vi.fn()) }));
    try {
      const deedsSec = host.querySelector('[data-testid="chronicle-deeds-section"]') as HTMLElement;
      expect(deedsSec.querySelector(".wx-section-summary")?.textContent).toBe("共 36 条");
      act(() => {
        (deedsSec.querySelector("button.wx-section-head") as HTMLButtonElement).click();
      });
      expect(deedsSec.querySelectorAll('[data-testid="chronicle-deeds"] button')).toHaveLength(24);
      expect(deedsSec.querySelector('[data-testid="chronicle-deeds-more"]')?.textContent).toBe(
        "仅列出前 24 条（共 36 条）；其余见各族人的生平。",
      );
      const all = deedsSec.querySelector('[data-testid="chronicle-deed-filter-all"]') as HTMLButtonElement;
      expect(all.querySelector(".wx-chip-count")?.textContent).toBe("36");
    } finally {
      unmount(host, root);
    }
  });

  it("空存档：人物之最与家族纪事都显示空态，不渲染列表与筛选行", () => {
    const data = newSave();
    const { host, root } = mount(createElement(ChronicleWindow, { ctx: makeCtx(data, vi.fn()) }));
    try {
      const firstsSec = host.querySelector('[data-testid="chronicle-firsts-section"]') as HTMLElement;
      expect(firstsSec.querySelector('[data-testid="chronicle-firsts"]')).toBeNull();
      expect(firstsSec.querySelector(".wx-empty")?.textContent).toContain("尚无人物之最");

      const deedsSec = host.querySelector('[data-testid="chronicle-deeds-section"]') as HTMLElement;
      expect(deedsSec.querySelector(".wx-section-summary")?.textContent).toBe("共 0 条");
      act(() => {
        (deedsSec.querySelector("button.wx-section-head") as HTMLButtonElement).click();
      });
      expect(deedsSec.querySelector('[data-testid="chronicle-deed-filter"]')).toBeNull();
      expect(deedsSec.querySelector('[data-testid="chronicle-deeds"]')).toBeNull();
      expect(deedsSec.querySelector(".wx-empty")?.textContent).toContain("尚无家族纪事");
    } finally {
      unmount(host, root);
    }
  });
});

describe("ChronicleWindow 原地追加 roleSp 后实时刷新", () => {
  it("同一实例重渲染：新写的生平立刻进入人物之最与家族纪事，且渲染零写盘", () => {
    const data = newSave();
    putMember(data, 1, { tabId: 1, xing: "韩", ming: "立", age: 60, jinjie: 5, death: 0, embryonic: 0, child: [] });
    data.shijiaInfo.jzId = 1;
    data.shijiaInfo.firstId = 1;
    const ctx = makeCtx(data, () => {});
    function Harness({ tick }: { tick: number }): ReactElement {
      void tick;
      return createElement(ChronicleWindow, { ctx });
    }
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    try {
      act(() => {
        root.render(createElement(Harness, { tick: 0 }));
      });
      expect(host.querySelector('[data-testid="chronicle-first-firstJiedan"]')).toBeNull();
      expect(host.textContent).not.toContain("首位结丹");
      expect(host.textContent).toContain("境界最高");
      expect(host.querySelector('[data-testid="chronicle-deeds-section"] .wx-section-summary')?.textContent).toBe("共 0 条");

      // 原地追加结丹生平（不换 ctx.data 引用），父级重渲染
      appendLifeRecord(data, 1, [17, 51]);
      const snapshot = JSON.stringify(data);
      act(() => {
        root.render(createElement(Harness, { tick: 1 }));
      });
      const firsts = host.querySelector('[data-testid="chronicle-firsts"]') as HTMLElement;
      expect(firsts).not.toBeNull();
      const jiedanBtn = host.querySelector('[data-testid="chronicle-first-firstJiedan"]') as HTMLButtonElement;
      expect(jiedanBtn).not.toBeNull();
      expect(jiedanBtn.textContent).toContain("首位结丹");
      expect(jiedanBtn.textContent).toContain("韩立");
      expect(jiedanBtn.textContent).toContain("51 岁结丹");
      expect(firsts.querySelectorAll('[data-testid^="chronicle-first-"]').length).toBeGreaterThanOrEqual(2);
      expect(host.querySelector('[data-testid="chronicle-deeds-section"] .wx-section-summary')?.textContent).toBe("共 1 条");

      const deedsSec = host.querySelector('[data-testid="chronicle-deeds-section"]') as HTMLElement;
      act(() => {
        (deedsSec.querySelector("button.wx-section-head") as HTMLButtonElement).click();
      });
      expect(deedsSec.querySelector('[data-testid="chronicle-deeds"]')?.textContent).toContain("51岁，结丹功成。");
      expect(JSON.stringify(data)).toBe(snapshot);
    } finally {
      act(() => {
        root.unmount();
      });
      host.remove();
    }
  });
});
