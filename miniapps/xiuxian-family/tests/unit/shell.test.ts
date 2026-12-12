import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { createDefaultSave, offlineAward as coreOfflineAward, type GameConfig, type RoleInfo1Row, type SaveData } from "../../src/core/index.js";
import { clearEventListeners, emitEvent, subscribeEvents } from "../../src/ui/shell/eventBus.js";
import { TREE_SLOT_W, layoutFamilyTree } from "../../src/ui/shell/familyTree.js";
import { computeOfflineAward, parseOfflinePayload, shouldTriggerOffline } from "../../src/ui/shell/offline.js";
import { collectWindows, findWindowByEntryLabel, validateWindowDescriptor } from "../../src/ui/shell/registry.js";
import { formatCount, getResourceView, getTotemView } from "../../src/ui/shell/resources.js";
import { detectUnlocks, entryAvailability, totalMonths, unlockStateFor } from "../../src/ui/shell/unlock.js";
import { countModalWindows, pushWindow, removeWindow } from "../../src/ui/shell/windowStack.js";
import type { OpenRow } from "../../src/ui/shell/tableFallback.js";
import { defaultGameConfig as defaultGameConfigForShell } from "../../src/core/configRuntime.js";
import type { WindowContext, WindowDescriptor } from "../../src/ui/shell/types.js";
import { FeatureBar } from "../../src/ui/shell/FeatureBar.js";
import { FamilyMap } from "../../src/ui/shell/FamilyMap.js";
import { ResourceBar } from "../../src/ui/shell/ResourceBar.js";
import { WindowLayer } from "../../src/ui/shell/WindowLayer.js";
import { HelpWindow } from "../../src/ui/windows/HelpWindow.js";
import { NewFeatureWindow } from "../../src/ui/windows/NewFeatureWindow.js";
import { OfflineWindow, creditOfflineAward } from "../../src/ui/windows/OfflineWindow.js";
import { SettingsWindow } from "../../src/ui/windows/SettingsWindow.js";

function makeConfig(openRows: OpenRow[]): GameConfig {
  const clanRows = [
    { id: 1, lv: 1, title: "不入流家族", star: 1, grade: 1, impetus: 0, award: "2|50|3|50" },
    { id: 6, lv: 6, title: "小家族", star: 1, grade: 2, impetus: 300, award: "2|60|3|60" },
  ];
  const cfg = {
    row(table: string, id: number): unknown {
      if (table === "lz_open") return openRows.find((r) => r.id === id);
      if (table === "lz_clan_title") return clanRows.find((r) => r.id === id);
      return undefined;
    },
    rows(table: string): unknown {
      if (table === "lz_open") return openRows;
      if (table === "lz_clan_title") return clanRows;
      return [];
    },
    where(table: string, pred: (row: never) => boolean): unknown {
      return (cfg.rows(table) as never[]).filter(pred);
    },
    group(): unknown {
      return [];
    },
    groupRow(): unknown {
      return undefined;
    },
    tableNames(): string[] {
      return ["lz_open", "lz_clan_title"];
    },
    hasFullBaseline(): boolean {
      return false;
    },
  };
  return cfg as unknown as GameConfig;
}

const OPEN_ROWS: OpenRow[] = [
  { id: 100001, type: 1, name: "成就", num: 5 },
  { id: 100004, type: 1, name: "炼丹", num: 90 },
  { id: 100010, type: 2, name: "时间加速", num: 20 },
  { id: 100012, type: 0, name: "天降神物", num: 1500 },
];

function roleTemplate(): RoleInfo1Row {
  return JSON.parse(JSON.stringify(createDefaultSave(0).roleInfo1.obj)) as RoleInfo1Row;
}

function makeRole(id: number, over: Partial<RoleInfo1Row> = {}): RoleInfo1Row {
  return { ...roleTemplate(), id, ...over };
}

function familyData(): SaveData {
  const data = createDefaultSave(0);
  data.roleInfo1.objs = {
    "1": makeRole(1, { xing: "李", ming: "玄真", sex: 1, age: 120, peiou: 2, child: [3, 4] }),
    "2": makeRole(2, { xing: "王", ming: "清雅", sex: 2, age: 118, peiou: 1, child: [3, 4] }),
    "3": makeRole(3, { xing: "李", ming: "承业", sex: 1, age: 60, peiou: 5, child: [6] }),
    "4": makeRole(4, { xing: "李", ming: "承文", sex: 1, age: 55, peiou: 0, child: [] }),
    "5": makeRole(5, { xing: "陈", ming: "月娥", sex: 2, age: 58, peiou: 3, child: [6] }),
    "6": makeRole(6, { xing: "李", ming: "青云", sex: 1, age: 20, peiou: 0, child: [] }),
  };
  data.shijiaInfo.jzId = 1;
  return data;
}

function fakeCtx(data: SaveData, payload?: unknown): WindowContext {
  return {
    data,
    mutate: (fn) => fn(),
    close: () => undefined,
    open: () => undefined,
    payload,
    refresh: () => undefined,
    requestReset: () => undefined,
  };
}

describe("registry validation", () => {
  const render = () => createElement("div");

  it("accepts a minimal valid descriptor and one with entry", () => {
    expect(validateWindowDescriptor({ id: "a.b", title: "B", render })?.id).toBe("a.b");
    const withEntry = validateWindowDescriptor({
      id: "a.c",
      title: "C",
      render,
      layer: "popup",
      modal: false,
      entry: { group: "系统", label: "设置", order: 90, openId: 100004 },
    });
    expect(withEntry?.entry?.openId).toBe(100004);
  });

  it("rejects malformed descriptors instead of throwing", () => {
    expect(validateWindowDescriptor(null)).toBeNull();
    expect(validateWindowDescriptor({ title: "无 id", render })).toBeNull();
    expect(validateWindowDescriptor({ id: "a.b", title: "无 render" })).toBeNull();
    expect(validateWindowDescriptor({ id: "a.b", title: "坏 layer", render, layer: "top" })).toBeNull();
    expect(validateWindowDescriptor({ id: "a.b", title: "坏 modal", render, modal: "yes" })).toBeNull();
    expect(validateWindowDescriptor({ id: "a.b", title: "坏组", render, entry: { group: "其他", label: "x", order: 1 } })).toBeNull();
    expect(validateWindowDescriptor({ id: "a.b", title: "坏 order", render, entry: { group: "系统", label: "x", order: "1" } })).toBeNull();
    expect(validateWindowDescriptor({ id: "a.b", title: "坏 openId", render, entry: { group: "系统", label: "x", order: 1, openId: "100004" } })).toBeNull();
  });

  it("finds windows by entry label without any id literal (top totem/prestige entry path)", () => {
    const render = () => createElement("div");
    const descriptors: WindowDescriptor[] = [
      { id: "some.line", title: "评价", render, entry: { group: "经营", label: "评价", order: 12 } },
      { id: "other.line", title: "图腾", render, entry: { group: "经营", label: "图腾", order: 11 } },
      { id: "plain.line", title: "无入口", render },
    ];
    expect(findWindowByEntryLabel(descriptors, "评价")?.id).toBe("some.line");
    expect(findWindowByEntryLabel(descriptors, "图腾")?.id).toBe("other.line");
    expect(findWindowByEntryLabel(descriptors, "不存在")).toBeUndefined();
  });

  it("collectWindows reads windows exports, skips junk modules and dedupes by id", () => {
    const good = { id: "a.one", title: "一", render };
    const dupe = { id: "a.one", title: "重复", render };
    const modules = {
      "./windows/shell.registry.tsx": { windows: [good, { id: "bad" }] },
      "./windows/roster.registry.tsx": { windows: [dupe, { id: "a.two", title: "二", render }] },
      "./windows/empty.registry.tsx": { default: 1 },
      "./windows/junk.registry.tsx": "nope",
    };
    const collected = collectWindows(modules);
    expect(collected.map((d) => d.id)).toEqual(["a.one", "a.two"]);
  });
});

describe("unlock by total months", () => {
  it("computes total months as 12*(year-1)+month", () => {
    expect(totalMonths(1, 1)).toBe(1);
    expect(totalMonths(2, 1)).toBe(13);
    expect(totalMonths(2, 12)).toBe(24);
    expect(totalMonths(3, 5)).toBe(29);
  });

  it("type=1 locked below threshold with remaining months, open at threshold", () => {
    const cfg = makeConfig(OPEN_ROWS);
    const locked = unlockStateFor(100004, 85, cfg);
    expect(locked.kind).toBe("locked");
    if (locked.kind === "locked") expect(locked.remain).toBe(5);
    expect(unlockStateFor(100004, 90, cfg).kind).toBe("open");
    expect(unlockStateFor(undefined, 1, cfg).kind).toBe("open");
    expect(unlockStateFor(999999, 1, cfg).kind).toBe("open");
  });

  it("type=2 hidden below threshold, type=0 registered-only", () => {
    const cfg = makeConfig(OPEN_ROWS);
    expect(unlockStateFor(100010, 19, cfg).kind).toBe("hidden");
    expect(unlockStateFor(100010, 20, cfg).kind).toBe("open");
    expect(unlockStateFor(100012, 1499, cfg).kind).toBe("registeredOnly");
    expect(unlockStateFor(100012, 1500, cfg).kind).toBe("registeredOnly");
  });

  it("entryAvailability mirrors the three visibility outcomes", () => {
    const cfg = makeConfig(OPEN_ROWS);
    expect(entryAvailability({ group: "修炼", label: "炼丹", order: 1, openId: 100004 }, 85, cfg)).toMatchObject({ visible: true, locked: true, remain: 5 });
    expect(entryAvailability({ group: "系统", label: "加速", order: 1, openId: 100010 }, 10, cfg).visible).toBe(false);
    expect(entryAvailability({ group: "系统", label: "设置", order: 90 }, 1, cfg)).toMatchObject({ visible: true, locked: false });
  });

  it("minMonths：无 lz_open 行的本地门槛，未到期隐藏、到期可见", () => {
    // P2-C 集成：乾坤宝箱在 lz_open 里没有行（原作靠 teXing.yuefen=91 自管解锁并隐藏图标），
    // 用 WindowEntry.minMonths 表达；规则与「type=2 未解锁隐藏」一致，但不读 lz_open。
    const cfg = makeConfig(OPEN_ROWS);
    expect(entryAvailability({ group: "系统", label: "乾坤宝箱", order: 14, minMonths: 91 }, 90, cfg))
      .toMatchObject({ visible: false, locked: false, remain: 1 });
    expect(entryAvailability({ group: "系统", label: "乾坤宝箱", order: 14, minMonths: 91 }, 91, cfg))
      .toMatchObject({ visible: true, locked: false });
    // 未填 minMonths 时行为不变（始终可见）。
    expect(entryAvailability({ group: "系统", label: "邮件", order: 13 }, 1, cfg))
      .toMatchObject({ visible: true, locked: false });
  });

  it("detectUnlocks registers reached rows and only pops type>0", () => {
    const cfg = makeConfig(OPEN_ROWS);
    const data = createDefaultSave(0);
    data.base.openIcon = [100001];
    const det = detectUnlocks(data, 1600, cfg);
    expect(det.toRegister.map((r) => r.id)).toEqual([100004, 100010, 100012]);
    expect(det.toPopup.map((r) => r.id)).toEqual([100004, 100010]);
    const early = detectUnlocks(data, 4, cfg);
    expect(early.toRegister).toEqual([]);
  });
});

describe("family tree layout", () => {
  it("lays out couples side by side with children below, no overlap in a row", () => {
    const data = familyData();
    const layout = layoutFamilyTree(data.roleInfo1.objs, 1);
    expect(layout.rootId).toBe(1);
    expect(layout.persons.map((p) => p.id).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6]);
    const byId = new Map(layout.persons.map((p) => [p.id, p]));
    const founder = byId.get(1);
    const spouse = byId.get(2);
    expect(founder).toBeDefined();
    expect(spouse?.y).toBe(founder?.y);
    expect(Math.abs((spouse?.x ?? 0) - (founder?.x ?? 0))).toBe(TREE_SLOT_W);
    expect((byId.get(3)?.y ?? 0) > (founder?.y ?? 0)).toBe(true);
    expect(byId.get(6)?.depth).toBe(2);
    expect(layout.edges).toHaveLength(3);
    expect(layout.width).toBe(450);
    const depth1 = layout.persons.filter((p) => p.depth === 1).sort((a, b) => a.x - b.x);
    expect(depth1[1].x - depth1[0].x).toBeGreaterThanOrEqual(TREE_SLOT_W);
  });

  it("returns an empty layout for a missing root and survives a child cycle", () => {
    expect(layoutFamilyTree({}, 1).persons).toEqual([]);
    const objs: Record<string, RoleInfo1Row> = {
      "1": makeRole(1, { child: [2] }),
      "2": makeRole(2, { child: [1] }),
    };
    const layout = layoutFamilyTree(objs, 1);
    expect(layout.persons.map((p) => p.id)).toEqual([1, 2]);
  });
});

describe("offline award", () => {
  it("matches the core settlement formula at key points", () => {
    for (const minutes of [0, 1, 5, 60, 120, 240, 10000]) {
      const view = computeOfflineAward(minutes * 60000);
      expect({ shenyuan: view.shenyuan, diamond: view.diamond }).toEqual(coreOfflineAward(minutes));
      expect(view.minutes).toBe(minutes);
    }
    expect(computeOfflineAward(120 * 60000)).toEqual({ minutes: 120, elapsedMs: 120 * 60000, shenyuan: 30, diamond: 60 });
    expect(computeOfflineAward(61000).minutes).toBe(1);
  });

  it("triggers only past 60s with guideId>=1000, year>=2 and no guide pause", () => {
    const base = { elapsedMs: 120000, guideId: 1000, year: 2, guidePaused: false };
    expect(shouldTriggerOffline(base)).toBe(true);
    expect(shouldTriggerOffline({ ...base, elapsedMs: 60000 })).toBe(false);
    expect(shouldTriggerOffline({ ...base, elapsedMs: 60001 })).toBe(true);
    expect(shouldTriggerOffline({ ...base, guideId: 999 })).toBe(false);
    expect(shouldTriggerOffline({ ...base, year: 1 })).toBe(false);
    expect(shouldTriggerOffline({ ...base, guidePaused: true })).toBe(false);
  });

  it("parses offline payloads defensively", () => {
    expect(parseOfflinePayload({ minutes: 120.9, shenyuan: 30, diamond: 60 })).toEqual({ minutes: 120, shenyuan: 30, diamond: 60 });
    expect(parseOfflinePayload(null)).toBeNull();
    expect(parseOfflinePayload({ minutes: "120", shenyuan: 30, diamond: 60 })).toBeNull();
  });
});

describe("resource bar values", () => {
  it("reads gold/diamond/tuiyan/shenyuan from base and dazhen num", () => {
    const data = createDefaultSave(0);
    expect(getResourceView(data)).toEqual([
      { key: "gold", label: "灵石", value: 1000 },
      { key: "diamond", label: "仙晶", value: 100 },
      { key: "tuiyan", label: "推演点", value: 0 },
      { key: "shenyuan", label: "神源", value: 0 },
      { key: "dazhen", label: "黑曜宝玉", value: 0 },
    ]);
    data.base.gold = 12345;
    data.dazhenInfo.num = 77;
    const view = getResourceView(data);
    expect(view[0].value).toBe(12345);
    expect(view[4].value).toBe(77);
    expect(formatCount(12345)).toBe("12,345");
  });

  it("reads totem and clan title with generated-table fallback for the guard name", () => {
    const cfg = makeConfig(OPEN_ROWS);
    const data = createDefaultSave(0);
    data.jzttInfo.id = 201;
    data.jzttInfo.lv = 12;
    data.shijiaInfo.titId = 6;
    const totem = getTotemView(data, cfg);
    expect(totem.guardName).toBe("神柳");
    expect(totem.lv).toBe(12);
    expect(totem.titleName).toBe("小家族");
    expect(totem.star).toBe(1);
    expect(totem.grade).toBe(2);
  });
});

describe("event bus", () => {
  it("delivers packets in subscription order and supports unsubscribe", () => {
    clearEventListeners();
    const seen: string[] = [];
    const off1 = subscribeEvents((p) => seen.push("a:" + p.type));
    subscribeEvents((p) => seen.push("b:" + p.type));
    expect(emitEvent({ type: 5, kind: 16, roleIds: [1, 2], payload: { x: 1 } })).toBe(true);
    off1();
    expect(emitEvent({ type: 21, kind: 28 })).toBe(true);
    expect(seen).toEqual(["a:5", "b:5", "b:21"]);
    clearEventListeners();
  });

  it("drops packets outside the contract shape and isolates listener faults", () => {
    clearEventListeners();
    const seen: number[] = [];
    subscribeEvents(() => {
      throw new Error("boom");
    });
    subscribeEvents((p) => seen.push(p.type));
    expect(emitEvent({ type: 0 })).toBe(false);
    expect(emitEvent({ type: 34 })).toBe(false);
    expect(emitEvent(null as unknown as { type: number })).toBe(false);
    expect(emitEvent({ type: 3, kind: "x" } as unknown as { type: number })).toBe(false);
    expect(emitEvent({ type: 3, roleIds: ["x"] } as unknown as { type: number })).toBe(false);
    expect(emitEvent({ type: 9 })).toBe(true);
    expect(seen).toEqual([9]);
    clearEventListeners();
  });
});

describe("window stack", () => {
  it("pushes with fresh instance ids, removes by instance, counts modal by descriptor", () => {
    const byId = new Map<string, WindowDescriptor>([
      ["a.modal", { id: "a.modal", title: "模态", render: () => createElement("div") }],
      ["a.free", { id: "a.free", title: "自由", render: () => createElement("div"), modal: false }],
    ]);
    let stack = pushWindow([], "a.modal", { roleId: 1 });
    stack = pushWindow(stack, "a.free", undefined);
    stack = pushWindow(stack, "a.modal", undefined);
    expect(stack.map((s) => s.instanceId)).toEqual([1, 2, 3]);
    expect(countModalWindows(stack, byId)).toBe(2);
    stack = removeWindow(stack, 1);
    expect(stack.map((s) => s.instanceId)).toEqual([2, 3]);
    expect(countModalWindows(stack, byId)).toBe(1);
  });
});

describe("shell components render in Node (smoke)", () => {
  it("renders the settings window with switches and version", () => {
    const html = renderToString(createElement(SettingsWindow, { ctx: fakeCtx(createDefaultSave(0)) }));
    expect(html).toContain("settings-music");
    expect(html).toContain("settings-effect-emot");
    expect(html).toContain("settings-version");
    expect(html).toContain("0,0,0");
    expect(html).toContain("settings-reset");
  });

  it("renders the help window with gameplay sections", () => {
    const html = renderToString(createElement(HelpWindow, { ctx: fakeCtx(createDefaultSave(0)) }));
    expect(html).toContain("help-window");
    expect(html).toContain("离线结算");
    expect(html).toContain("家谱地图");
  });

  it("renders the offline window from a valid payload and degrades on a bad one", () => {
    const good = renderToString(createElement(OfflineWindow, { ctx: fakeCtx(createDefaultSave(0), { minutes: 120, shenyuan: 30, diamond: 60 }) }));
    expect(good).toContain("offline-diamond");
    expect(good).toContain(">60<");
    const bad = renderToString(createElement(OfflineWindow, { ctx: fakeCtx(createDefaultSave(0), null) }));
    expect(bad).toContain("暂无可领取的离线奖励");
  });

  it("credits the offline claim to shenyuan and diamond, not gold (WLixian dealResult [4] + [2])", () => {
    const data = createDefaultSave(0);
    data.base.gold = 1000;
    data.base.diamond = 100;
    data.base.shenyuan = 10;
    let closed = false;
    const ctx: WindowContext = {
      data,
      mutate: (fn) => fn(),
      close: () => {
        closed = true;
      },
      open: () => undefined,
      payload: { minutes: 120, shenyuan: 30, diamond: 60 },
      refresh: () => undefined,
    };
    const award = parseOfflinePayload(ctx.payload);
    expect(award).not.toBeNull();
    if (!award) throw new Error("payload fixture must parse");
    ctx.mutate(() => creditOfflineAward(data, award));
    ctx.close();
    expect(data.base.shenyuan).toBe(40);
    expect(data.base.diamond).toBe(160);
    expect(data.base.gold).toBe(1000);
    expect(closed).toBe(true);
  });

  it("renders the new-feature window from enriched and bare payloads", () => {
    const enriched = renderToString(createElement(NewFeatureWindow, { ctx: fakeCtx(createDefaultSave(0), { openId: 100004, name: "炼丹", num: 90 }) }));
    expect(enriched).toContain("炼丹");
    expect(enriched).toContain("90");
    const bare = renderToString(createElement(NewFeatureWindow, { ctx: fakeCtx(createDefaultSave(0), 100004) }));
    expect(bare).toContain("newfeature-window");
    expect(bare).toContain("100004");
  });

  it("renders the feature bar with locked tip text and hidden type=2 entries absent", () => {
    const cfg = makeConfig(OPEN_ROWS);
    const descriptors: WindowDescriptor[] = [
      { id: "x.locked", title: "炼丹", render: () => createElement("div"), entry: { group: "修炼", label: "炼丹", order: 1, openId: 100004 } },
      { id: "x.hidden", title: "加速", render: () => createElement("div"), entry: { group: "系统", label: "时间加速", order: 1, openId: 100010 } },
      { id: "x.settings", title: "设置", render: () => createElement("div"), entry: { group: "系统", label: "设置", order: 90 } },
    ];
    const html = renderToString(
      createElement(FeatureBar, { descriptors, totalMonths: 15, config: cfg, onOpen: () => undefined, onLocked: () => undefined }),
    );
    expect(html).toContain("还需 75 月开启");
    expect(html).not.toContain("时间加速");
    expect(html).toContain("feature-x.settings");
    expect(html).toContain("feature-group-系统");
  });

  it("renders the family map with member names and the resource bar with formatted values", () => {
    const data = familyData();
    const mapHtml = renderToString(createElement(FamilyMap, { data, onSelectMember: () => undefined, onScaleChange: () => undefined }));
    expect(mapHtml).toContain("family-node-1");
    expect(mapHtml).toContain("left:150px");
    expect(mapHtml).toContain("top:32px");
    expect(mapHtml).toContain("李玄真");
    expect(mapHtml).toContain("scale-slider");

    data.base.gold = 12345;
    data.dazhenInfo.num = 77;
    data.jzttInfo.id = 201;
    data.jzttInfo.lv = 12;
    data.shijiaInfo.titId = 6;
    const barHtml = renderToString(
      createElement(ResourceBar, { resources: getResourceView(data), totem: getTotemView(data, makeConfig(OPEN_ROWS)), onTotemEntry: () => undefined }),
    );
    expect(barHtml).toContain("12,345");
    expect(barHtml).toContain("神柳");
    expect(barHtml).toContain("小家族");
  });

  it("renders the window layer for both window and popup descriptors", () => {
    const data = createDefaultSave(0);
    const descriptors: WindowDescriptor[] = [
      { id: "t.win", title: "普通窗", render: () => createElement("div", null, "WINBODY") },
      { id: "t.pop", title: "弹窗", layer: "popup", render: () => createElement("div", null, "POPBODY") },
    ];
    const byId = new Map(descriptors.map((d) => [d.id, d]));
    let stack = pushWindow([], "t.win", undefined);
    stack = pushWindow(stack, "t.pop", { type: 1 });
    const html = renderToString(createElement(WindowLayer, { stack, descriptorsById: byId, ctxFor: (inst) => fakeCtx(data, inst.payload) }));
    expect(html).toContain("window-t.win");
    expect(html).toContain("WINBODY");
    expect(html).toContain("window-t.pop");
    expect(html).toContain("POPBODY");
  });
});

describe("P2-A 集成：解锁弹窗不空承诺（P2 接口与边界 §6.2）", () => {
  it("给出已注册入口集合时，只对其中有入口的 openId 弹新功能窗；登记口径不变", () => {
    const data = createDefaultSave(1);
    const months = 2400;
    const legacy = detectUnlocks(data, months, defaultGameConfigForShell);
    expect(legacy.toRegister.length).toBeGreaterThan(0);
    expect(legacy.toPopup.length).toBeGreaterThan(0);

    const registered = new Set(legacy.toPopup.slice(0, 2).map((r) => r.id));
    const filtered = detectUnlocks(data, months, defaultGameConfigForShell, registered);
    expect(filtered.toRegister.map((r) => r.id)).toEqual(legacy.toRegister.map((r) => r.id));
    expect(filtered.toPopup.map((r) => r.id)).toEqual([...registered].filter((id) => legacy.toPopup.some((r) => r.id === id)));
    expect(filtered.toPopup.length).toBeLessThan(legacy.toPopup.length);
  });

  it("空集合时不弹任何新功能窗（但照常登记 openIcon 行）", () => {
    const data = createDefaultSave(1);
    const out = detectUnlocks(data, 2400, defaultGameConfigForShell, new Set<number>());
    expect(out.toRegister.length).toBeGreaterThan(0);
    expect(out.toPopup).toEqual([]);
  });
});
