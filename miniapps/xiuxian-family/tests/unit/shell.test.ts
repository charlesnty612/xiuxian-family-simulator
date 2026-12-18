import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { createDefaultSave, offlineAward as coreOfflineAward, type GameConfig, type RoleInfo1Row, type SaveData } from "../../src/core/index.js";
import { clearEventListeners, emitEvent, subscribeEvents } from "../../src/ui/shell/eventBus.js";
import { TREE_SLOT_W, layoutFamilyTree } from "../../src/ui/shell/familyTree.js";
import { computeOfflineAward, parseOfflinePayload, shouldTriggerOffline } from "../../src/ui/shell/offline.js";
import { collectWindows, findWindowByEntryLabel, totemEntryWindow, validateWindowDescriptor } from "../../src/ui/shell/registry.js";
import { formatCount, getResourceView, getTotemView } from "../../src/ui/shell/resources.js";
import { detectUnlocks, entryAvailability, totalMonths, unlockStateFor } from "../../src/ui/shell/unlock.js";
import { countModalWindows, pushWindow, removeWindow } from "../../src/ui/shell/windowStack.js";
import type { OpenRow } from "../../src/ui/shell/tableFallback.js";
import { defaultGameConfig as defaultGameConfigForShell } from "../../src/core/configRuntime.js";
import type { WindowContext, WindowDescriptor } from "../../src/ui/shell/types.js";
import { DomainBar } from "../../src/ui/shell/DomainBar.js";
import { DomainTabs } from "../../src/ui/shell/DomainTabs.js";
import { DomainMenu } from "../../src/ui/shell/DomainMenu.js";
import {
  DOMAINS,
  WELFARE_DOMAIN,
  domainKeyForAnchor,
  domainOfWindow,
  firstOpenEntry,
  resolveDomainEntries,
  splitDomainTabs,
  windowIdForAnchor,
} from "../../src/ui/shell/domains.js";
import { FamilyMap, baseScaleFromSfbl, clampSfbl } from "../../src/ui/shell/FamilyMap.js";
import { ResourceBar } from "../../src/ui/shell/ResourceBar.js";
import { EventFeed } from "../../src/ui/shell/EventFeed.js";
import { badgeForDomain, badgeForWindow, computeBadges, estateFreeSlots, todoItems } from "../../src/ui/shell/badges.js";
import { deriveFeedItems, snapshotOf } from "../../src/ui/shell/feedDerive.js";
import { clearFeed, listFeed, pushFeed, pushFeedAll, subscribeFeed } from "../../src/ui/shell/feedStore.js";
import { estimateMonthlyExpense, estimateMonthlyIncome, estimateMonthlyNetGold } from "../../src/ui/shell/income.js";
import { TimeControls } from "../../src/ui/shell/TimeControls.js";
import { WindowLayer } from "../../src/ui/shell/WindowLayer.js";
import { closeAnchorFor } from "../../src/ui/guide/closeAnchors.js";
import { HelpWindow } from "../../src/ui/windows/HelpWindow.js";
import { NewFeatureWindow } from "../../src/ui/windows/NewFeatureWindow.js";
import { OfflineWindow, creditOfflineAward } from "../../src/ui/windows/OfflineWindow.js";
import { SettingsWindow } from "../../src/ui/windows/SettingsWindow.js";
import {
  GUIDE_GROUP1_DONE,
  GUIDE_GROUP1_STEPS,
  advanceCurrentGuide,
  currentGuide,
  guideGroupProgress,
  skipGuideGroup,
} from "../../src/ui/guide/index.js";
import {
  activateAccelerationVia,
  accelActive,
  formatAccelRemaining,
  hasAncestorRole,
  isOpeningCompleted,
  shouldOpenStartWizard,
} from "../../src/ui/shell/hostRules.js";
import { MemoryStorage, SaveStore } from "../../src/core/index.js";
import { commitGeneration, completeOpening, createAncestor, rollAncestor } from "../../src/core/roster.js";
import { createSeededRandom } from "../../src/core/random.js";
import { GUIDE_ANCHOR_PAIRS, guideAnchorForWindow } from "../../src/ui/shell/guideAnchors.js";
import {
  pinchScale,
  pinchSfbl,
  pointerDistance,
  scaleFromSfbl,
  sfblFromScale,
  wheelScale,
  wheelSfbl,
} from "../../src/ui/shell/gestures.js";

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

  it("totemEntryWindow 优先图腾窗、缺位退回评价窗（主屏时间条『图腾』入口落点）", () => {
    const render = () => createElement("div");
    const prestige: WindowDescriptor = { id: "economy.prestige", title: "家族评价", render, entry: { group: "经营", label: "评价", order: 12 } };
    const totem: WindowDescriptor = { id: "economy.totem", title: "图腾（奇物祭）", render, entry: { group: "经营", label: "图腾", order: 11 } };
    // 旧顺序（先评价后图腾）会让「图腾」芯片落到评价窗——这里锁死必须先图腾
    expect(totemEntryWindow([prestige, totem])?.id).toBe("economy.totem");
    expect(totemEntryWindow([totem, prestige])?.id).toBe("economy.totem");
    expect(totemEntryWindow([prestige])?.id).toBe("economy.prestige");
    expect(totemEntryWindow([])).toBeUndefined();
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
    data.base.shenyuan = 0; // 只验取值映射，不被新人礼默认值干扰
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
    expect(html).toContain("0.0.0");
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
    // P3 收尾：openId 是配置表行号（内部字段），只留在 data-open-id 里，不再渲染成「功能编号：100004」给玩家看
    expect(bare).toContain('data-open-id="100004"');
    expect(bare).not.toContain("功能编号");
    expect(enriched).not.toContain("功能编号");
  });

  it("域内页签只显示已解锁项：未解锁（近期与 type=2 远期）一律不出现", () => {
    const cfg = makeConfig([...OPEN_ROWS, { id: 100098, type: 1, name: "近期", num: 30 }]);
    const descriptors: WindowDescriptor[] = [
      { id: "x.open", title: "功法", render: () => createElement("div"), entry: { group: "修炼", label: "功法", order: 1 } },
      { id: "x.locked", title: "炼丹", render: () => createElement("div"), entry: { group: "修炼", label: "炼丹", order: 2, openId: 100098 } },
      { id: "x.hidden", title: "加速", render: () => createElement("div"), entry: { group: "系统", label: "时间加速", order: 1, openId: 100010 } },
    ];
    const byId = new Map(descriptors.map((d) => [d.id, d]));
    const entries = resolveDomainEntries(
      { key: "cultivation", label: "修炼", glyph: "star", windowIds: ["x.open", "x.locked", "x.hidden"] },
      byId,
      15,
      cfg,
    );
    // type=2 未解锁＝隐藏；type=1 未到期同样不进页签
    expect(entries.find((e) => e.windowId === "x.hidden")?.visible).toBe(false);
    const view = splitDomainTabs(entries);
    expect(view.tabs.map((e) => e.windowId)).toEqual(["x.open"]);
    expect(view.next).toBeNull();
    const html = renderToString(
      createElement(DomainTabs, {
        domainLabel: "修炼",
        tabs: view.tabs.map((e) => ({ windowId: e.windowId, label: e.label, locked: e.locked, remain: e.remain, anchor: e.anchor })),
        currentId: "x.open",
        next: null,
        onSelect: () => undefined,
      }),
    );
    expect(html).toContain("feature-x.open");
    expect(html).not.toContain("feature-x.locked");
    expect(html).not.toContain("时间加速");
    expect(html).not.toContain("domain-next-unlock");
    expect(html).not.toContain("下一个即将解锁");
  });

  it("远期未解锁不再渲染预告条，页签与 next 都只保留已解锁项", () => {
    const cfg = makeConfig([
      ...OPEN_ROWS,
      { id: 100098, type: 1, name: "近期", num: 30 },
      { id: 100099, type: 1, name: "远期", num: 200 },
    ]);
    const descriptors: WindowDescriptor[] = [
      { id: "x.open", title: "功法", render: () => createElement("div"), entry: { group: "修炼", label: "功法", order: 1 } },
      { id: "x.near", title: "炼丹", render: () => createElement("div"), entry: { group: "修炼", label: "炼丹", order: 2, openId: 100098 } },
      { id: "x.far", title: "仙峰", render: () => createElement("div"), entry: { group: "修炼", label: "仙峰", order: 3, openId: 100099 } },
    ];
    const byId = new Map(descriptors.map((d) => [d.id, d]));
    const def = { key: "cultivation" as const, label: "修炼", glyph: "star" as const, windowIds: ["x.open", "x.near", "x.far"] };
    // 100098 剩余 15 个月、100099 剩余 185 个月：未解锁都不再展示
    const entries = resolveDomainEntries(def, byId, 15, cfg);
    const view = splitDomainTabs(entries);
    expect(view.tabs.map((e) => e.windowId)).toEqual(["x.open"]);
    expect(view.next).toBeNull();
    const html = renderToString(
      createElement(DomainTabs, {
        domainLabel: "修炼",
        tabs: view.tabs.map((e) => ({ windowId: e.windowId, label: e.label, locked: e.locked, remain: e.remain })),
        currentId: "x.open",
        next: null,
        onSelect: () => undefined,
      }),
    );
    expect(html).not.toContain("domain-next-unlock");
    expect(html).not.toContain("下一个即将解锁");
    expect(html).not.toContain("feature-x.near");
    expect(html).not.toContain("feature-x.far");
  });

  it("底栏域弹功能列表：DomainMenu 列出功能项（可带角标）且可关闭", () => {
    const html = renderToString(
      createElement(DomainMenu, {
        title: "修炼",
        items: [
          { windowId: "cultivation.gongfa", label: "功法", badge: 1 },
          { windowId: "cultivation.peak", label: "仙峰", badge: 0 },
        ],
        onSelect: () => undefined,
        onClose: () => undefined,
      }),
    );
    expect(html).toContain('data-testid="domain-menu"');
    expect(html).toContain(">修炼</h2>");
    expect(html).toContain('data-testid="domain-menu-item-cultivation.gongfa"');
    expect(html).toContain("功法");
    expect(html).toContain("仙峰");
    expect(html).toContain('data-testid="domain-menu-badge-cultivation.gongfa"');
    expect(html).not.toContain('data-testid="domain-menu-badge-cultivation.peak"');
    expect(html).toContain('data-testid="domain-menu-close"');
  });

  it("底部固定 5 个一级域：没有「更多」、没有全局抽屉，域入口按已解锁子系统落点", () => {
    const cfg = makeConfig(OPEN_ROWS);
    const descriptors: WindowDescriptor[] = [
      { id: "cultivation.gongfa", title: "功法", render: () => createElement("div"), entry: { group: "修炼", label: "功法", order: 1 } },
      { id: "baowu.baowu", title: "宝物", render: () => createElement("div"), entry: { group: "装备", label: "宝物", order: 1 } },
    ];
    const byId = new Map(descriptors.map((d) => [d.id, d]));
    const entriesByKey = new Map(DOMAINS.map((def) => [def.key, resolveDomainEntries(def, byId, 1, cfg)]));
    // 修炼域第一个已解锁子系统＝功法；宝库域＝宝物；外界域没有注册表条目 → 整域未开启
    expect(firstOpenEntry(entriesByKey.get("cultivation") ?? [])?.windowId).toBe("cultivation.gongfa");
    expect(firstOpenEntry(entriesByKey.get("vault") ?? [])?.windowId).toBe("baowu.baowu");
    expect(firstOpenEntry(entriesByKey.get("world") ?? [])).toBeNull();

    const html = renderToString(
      createElement(DomainBar, {
        items: DOMAINS.map((def) => ({
          key: def.key as "family" | "cultivation" | "industry" | "vault" | "world",
          label: def.label,
          glyph: def.glyph,
          badge: def.key === "industry" ? 3 : 0,
          locked: firstOpenEntry(entriesByKey.get(def.key) ?? []) === null,
        })),
        activeKey: "cultivation",
        onSelect: () => undefined,
      }),
    );
    expect(html).toContain("domain-family");
    expect(html).toContain("domain-cultivation");
    expect(html).toContain("domain-industry");
    expect(html).toContain("domain-vault");
    expect(html).toContain("domain-world");
    expect(html).toContain("domain-badge-industry");
    expect(html).toContain('data-active="true"');
    // 彻底干掉「更多」：底栏不再有抽屉与更多槽
    expect(html).not.toContain("更多");
    expect(html).not.toContain("feature-drawer");
  });

  it("引导锚点 → 所属域 / 子系统窗口（锚点现在挂在域内页签上）", () => {
    const cfg = makeConfig(OPEN_ROWS);
    const descriptors: WindowDescriptor[] = [
      { id: "cultivation.gongfa", title: "功法", render: () => createElement("div"), entry: { group: "修炼", label: "功法", order: 1 } },
      { id: "baowu.baowu", title: "宝物", render: () => createElement("div"), entry: { group: "装备", label: "宝物", order: 1 } },
    ];
    const byId = new Map(descriptors.map((d) => [d.id, d]));
    // 开局引导第 2 步圈的是 feature-gongfa：属于修炼域，对应子系统窗口 cultivation.gongfa
    expect(domainKeyForAnchor("feature-gongfa")).toBe("cultivation");
    expect(windowIdForAnchor("feature-gongfa")).toBe("cultivation.gongfa");
    expect(domainKeyForAnchor("feature-baowu")).toBe("vault");
    expect(windowIdForAnchor("feature-baowu")).toBe("baowu.baowu");
    // 锚点为空或不属于任何入口（例如窗内按钮）时不映射
    expect(domainKeyForAnchor(null)).toBe(null);
    expect(windowIdForAnchor("gongfa-member-select")).toBe(null);
    expect(domainOfWindow("cultivation.gongfa")?.key).toBe("cultivation");
    expect(domainOfWindow("t.unknown")).toBe(null);
    // 顶栏「消息/福利」三页签也走同一套解析
    expect(domainOfWindow("youjian.panel")?.key).toBe(WELFARE_DOMAIN.key);
    const welfare = resolveDomainEntries(WELFARE_DOMAIN, byId, 1, cfg);
    expect(welfare).toEqual([]);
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
      createElement(ResourceBar, { resources: getResourceView(data) }),
    );
    expect(barHtml).toContain("1.2万");
    // 第 45 批：名称标签 sr-only 后名称已经进无障碍 name，chip 按钮不再挂 title（否则读屏会把「灵石」念两遍）。
    expect(barHtml).not.toContain('title="灵石"');

    // 图腾·评价入口压缩到时间条行内（P0-2）
    const timeHtml = renderToString(
      createElement(TimeControls, {
        date: { year: 2, month: 3, day: 4 },
        manualPaused: false,
        accelerated: false,
        totem: getTotemView(data, makeConfig(OPEN_ROWS)),
        onTotemEntry: () => undefined,
        onTogglePause: () => undefined,
        onAccelerateOpen: () => undefined,
      }),
    );
    expect(timeHtml).toContain("totem-entry");
    expect(timeHtml).toContain("神柳");
    expect(timeHtml).toContain("Lv.12");
    expect(timeHtml).toContain('title="打开家族图腾（奇物祭）"');
    // V2 §1.4：时间条单行紧凑日期
    expect(timeHtml).toContain("2年3月");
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

describe("P3-B 壳层接线：引导推进与暂停宿主口径（内部接口约定 §4）", () => {
  it("开局引导从 guideId=1 起，下一步推进到 13 步后置 1000", () => {
    const data = createDefaultSave(0);
    data.config.guideId = 1;
    const first = currentGuide(data);
    expect(first?.group).toBe(1);
    expect(first?.step).toBe(1);

    advanceCurrentGuide(data);
    expect(data.config.guideId).toBe(2);
    expect(currentGuide(data)?.step).toBe(2);

    // 直接落到最后一步：advance 后进入完成标记，不再返回组 1 的当前引导
    data.config.guideId = GUIDE_GROUP1_STEPS;
    advanceCurrentGuide(data);
    expect(data.config.guideId).toBe(GUIDE_GROUP1_DONE);
    expect(currentGuide(data)?.group).not.toBe(1);
  });

  it("跳过组 2 只把 yindao2 置 99，不影响 guideId", () => {
    const data = createDefaultSave(0);
    data.config.guideId = GUIDE_GROUP1_DONE;
    data.yindao.yindao2 = 1;
    expect(currentGuide(data)?.group).toBe(2);

    skipGuideGroup(data, 2);
    expect(data.yindao.yindao2).toBe(99);
    expect(guideGroupProgress(data, 2)).toBe(99);
    expect(data.config.guideId).toBe(GUIDE_GROUP1_DONE);
  });
});

describe("P3-B 壳层接线：ctx.activateAcceleration 与开局向导条件", () => {
  it("ctx 形状包含可选 activateAcceleration，成功才 bump、并且 flush", () => {
    let bumped = 0;
    let flushed = 0;
    const okHost = { tryActivateAcceleration: () => true, flush: () => { flushed += 1; } };
    expect(activateAccelerationVia(() => okHost, () => { bumped += 1; })).toBe(true);
    expect(bumped).toBe(1);
    expect(flushed).toBe(1);

    const failHost = { tryActivateAcceleration: () => false };
    expect(activateAccelerationVia(() => failHost, () => { bumped += 1; })).toBe(false);
    expect(bumped).toBe(1);
    expect(activateAccelerationVia(() => null, () => { bumped += 1; })).toBe(false);
    expect(bumped).toBe(1);

    // 业务窗按契约接收该字段；这里用类型断言锁住 WindowContext 的形状。
    const ctx: WindowContext = {
      ...fakeCtx(createDefaultSave(0)),
      activateAcceleration: () => activateAccelerationVia(() => okHost, () => { bumped += 1; }),
    };
    expect(ctx.activateAcceleration?.()).toBe(true);
    expect(bumped).toBe(2);
  });

  it("开局向导只在「开局未完成」且无窗口时打开", () => {
    const data = createDefaultSave(0);
    expect(shouldOpenStartWizard(data, true)).toBe(true);
    expect(shouldOpenStartWizard(data, false)).toBe(false);
    expect(shouldOpenStartWizard(null, true)).toBe(true);
  });

  /**
   * 默认档直开回归（不手工改 jzId）：这一组用例只用 createDefaultSave 与真实开局函数，
   * 目的是锁住「未手工清零的原始默认档必须打开角色创建」——上一版用例先 data.shijiaInfo.jzId = 0
   * 再断言，把真实默认档（jzId=1 占位、roleInfo1 空）的缺陷完全绕过，本轮把这个绕过删掉。
   */
  it("原始默认档（未手工改 jzId）判定为未开局，向导必须打开", () => {
    const fresh = createDefaultSave(0);
    // 前置事实：默认档的 jzId 是占位 1，但没有任何成员行——这正是旧谓词被骗的原因。
    expect(fresh.shijiaInfo.jzId).toBe(1);
    expect(Object.keys(fresh.roleInfo1.objs)).toHaveLength(0);
    expect(hasAncestorRole(fresh)).toBe(false);
    expect(isOpeningCompleted(fresh)).toBe(false);
    expect(shouldOpenStartWizard(fresh, true)).toBe(true);
  });

  it("jzId 指向不存在的成员行不算有老祖（占位数字不是老祖）", () => {
    const data = createDefaultSave(0);
    data.shijiaInfo.jzId = 7;
    expect(hasAncestorRole(data)).toBe(false);
    expect(shouldOpenStartWizard(data, true)).toBe(true);
  });

  it("三页中途（页一已建老祖、字辈/图腾未落盘）仍算未开局，刷新要回到向导续做", () => {
    const data = createDefaultSave(0);
    const deps = { config: defaultGameConfigForShell, rng: createSeededRandom(20261214) };
    const preview = rollAncestor(defaultGameConfigForShell, createSeededRandom(20261214));
    const anc = createAncestor(data, deps, preview);
    // 页一落盘后：jzId 已是真实成员，但 guideId 仍为 0、图腾未定。
    expect(data.shijiaInfo.jzId).toBe(anc.roleId);
    expect(hasAncestorRole(data)).toBe(true);
    expect(data.config.guideId).toBe(0);
    expect(isOpeningCompleted(data)).toBe(false);
    expect(shouldOpenStartWizard(data, true)).toBe(true);
  });

  it("三页完成（guideId=1，13 步引导尚未走完）不再打开向导", () => {
    const data = createDefaultSave(0);
    const deps = { config: defaultGameConfigForShell, rng: createSeededRandom(20261214) };
    const preview = rollAncestor(defaultGameConfigForShell, createSeededRandom(20261214));
    createAncestor(data, deps, preview);
    commitGeneration(data, ["文", "武"]);
    completeOpening(data, deps, 201);
    expect(data.config.guideId).toBe(1);
    expect(isOpeningCompleted(data)).toBe(true);
    expect(shouldOpenStartWizard(data, true)).toBe(false);
  });

  it("存档往返后判定不变：开局完成档落盘再读回，仍不重开向导", () => {
    const storage = new MemoryStorage();
    const store = new SaveStore(storage);
    const data = store.load();
    const deps = { config: defaultGameConfigForShell, rng: createSeededRandom(20261214) };
    const preview = rollAncestor(defaultGameConfigForShell, createSeededRandom(20261214));
    createAncestor(data, deps, preview);
    commitGeneration(data, ["文"]);
    completeOpening(data, deps, 202);
    store.saveDirty();

    const reopened = new SaveStore(storage).load();
    expect(reopened.shijiaInfo.jzId).toBe(data.shijiaInfo.jzId);
    expect(isOpeningCompleted(reopened)).toBe(true);
    expect(shouldOpenStartWizard(reopened, true)).toBe(false);
  });

  it("设置重置后（SaveStore.clear 恢复默认快照、随后落盘）重新进入角色创建", () => {
    const storage = new MemoryStorage();
    const store = new SaveStore(storage);
    const data = store.load();
    const deps = { config: defaultGameConfigForShell, rng: createSeededRandom(20261214) };
    const preview = rollAncestor(defaultGameConfigForShell, createSeededRandom(20261214));
    createAncestor(data, deps, preview);
    completeOpening(data, deps, 203);
    store.saveDirty();
    expect(isOpeningCompleted(data)).toBe(true);

    // 与 GameSession.newGame 同序：clear 恢复默认快照 → saveDirty 把默认档落盘。
    store.clear();
    store.saveDirty();
    const fresh = new SaveStore(storage).load();
    expect(Object.keys(fresh.roleInfo1.objs)).toHaveLength(0);
    expect(isOpeningCompleted(fresh)).toBe(false);
    expect(shouldOpenStartWizard(fresh, true)).toBe(true);
  });

  it("加速剩余时间格式化为 mm:ss，>0 才算进行中", () => {
    expect(formatAccelRemaining(1_800_000)).toBe("30:00");
    expect(formatAccelRemaining(65_000)).toBe("01:05");
    expect(formatAccelRemaining(999)).toBe("00:00");
    expect(formatAccelRemaining(0)).toBe("00:00");
    expect(formatAccelRemaining(Number.NaN)).toBe("00:00");
    expect(formatAccelRemaining(-5000)).toBe("00:00");
    expect(accelActive(1_800_000)).toBe(true);
    expect(accelActive(0)).toBe(false);
  });
});

describe("P3-B 移动适配：捏合缩放纯函数（0.5..1.0，对齐 sfbl 0–100）", () => {
  it("按两指距离比缩放并 clamp 到 0.5..1.0（原作 minNum=50/maxNum=100）", () => {
    expect(pinchScale(100, 100, 1)).toBe(1);
    expect(pinchScale(100, 50, 1)).toBeCloseTo(0.5, 6);
    // 缩小方向：0.8 × 0.6 = 0.48 触到下限 0.5
    expect(pinchScale(100, 60, 0.8)).toBe(0.5);
    // 放大方向：0.6 × 1.25 = 0.75 在域内按距离比走
    expect(pinchScale(100, 125, 0.6)).toBeCloseTo(0.75, 6);
    // 超出上下限一律 clamp 到新域，不产生 NaN / Infinity
    expect(pinchScale(100, 20, 1)).toBe(0.5);
    expect(pinchScale(100, 10_000, 1)).toBe(1);
    // 起捏距离缺失/为 0 时保持基准缩放的 clamp 值
    expect(pinchScale(0, 200, 0.8)).toBe(0.8);
    expect(pinchScale(Number.NaN, 200, 1)).toBe(1);
  });

  it("两点距离与滚轮缩放：向上放大、向下缩小，并 clamp 到 0.5..1.0", () => {
    expect(pointerDistance(0, 0, 3, 4)).toBe(5);
    expect(pointerDistance(0, 0, Number.NaN, 4)).toBe(0);
    expect(wheelScale(1, 0)).toBe(1);
    expect(wheelScale(0.8, -100)).toBeGreaterThan(0.8);
    expect(wheelScale(0.8, 100)).toBeLessThan(0.8);
    expect(wheelScale(1, -10_000)).toBe(1);
    expect(wheelScale(0.5, 10_000)).toBe(0.5);
    // 基准越界先被 clamp 到新域，再参与换算
    expect(wheelScale(0.2, 0)).toBe(0.5);
  });

  it("sfbl↔scale 往返无损，0→0.5、42→0.71、100→1.0", () => {
    for (let i = 0; i <= 100; i += 1) {
      expect(sfblFromScale(scaleFromSfbl(i))).toBe(i);
    }
    expect(scaleFromSfbl(0)).toBe(0.5);
    expect(scaleFromSfbl(42)).toBeCloseTo(0.71, 5);
    expect(scaleFromSfbl(100)).toBe(1);
    expect(sfblFromScale(0.5)).toBe(0);
    expect(sfblFromScale(0.71)).toBe(42);
    expect(sfblFromScale(1)).toBe(100);
  });

  it("旧存档兼容：缺失/NaN/越界档位走 clampSfbl，缺省按 100（scale 1.0）", () => {
    expect(clampSfbl(undefined)).toBe(100);
    expect(clampSfbl(Number.NaN)).toBe(100);
    expect(clampSfbl(200)).toBe(100);
    expect(baseScaleFromSfbl(100)).toBe(1);
    // -5 走既有 Math.max(0, …) 下钳，落最小档 0（不是缺省 100）
    expect(clampSfbl(-5)).toBe(0);
    expect(clampSfbl(0)).toBe(0);
    expect(baseScaleFromSfbl(0)).toBe(0.5);
    // 手势层对非法档位同口径：NaN 按 100 处理
    expect(pinchSfbl(Number.NaN, 100, 100)).toBe(100);
    expect(wheelSfbl(Number.NaN, 0)).toBe(100);
  });

  it("捏合与滚轮只产档位且在 0..100 域内", () => {
    expect(pinchSfbl(100, 50, 110)).toBe(100);
    expect(pinchSfbl(100, 110, 60)).toBe(9);
    expect(pinchSfbl(100, 0, 50)).toBe(100);
    expect(wheelSfbl(100, -10_000)).toBe(100);
    expect(wheelSfbl(0, 10_000)).toBe(0);
    // 域内：0.75 × 1.2 = 0.9 → 80 档
    expect(pinchSfbl(50, 100, 120)).toBe(80);
    const rolled = wheelSfbl(0, -100);
    expect(Number.isInteger(rolled)).toBe(true);
    expect(rolled).toBeGreaterThan(0);
    expect(rolled).toBeLessThanOrEqual(100);
  });

  it("功能栏入口映射到 G 的引导锚点，未知入口不加锚点", () => {
    expect(guideAnchorForWindow("cultivation.gongfa")).toBe("feature-gongfa");
    expect(guideAnchorForWindow("cultivation.peak")).toBe("feature-xianfeng");
    expect(guideAnchorForWindow("baowu.baowu")).toBe("feature-baowu");
    expect(guideAnchorForWindow("economy.totem")).toBe("feature-totem");
    expect(guideAnchorForWindow("economy.prestige")).toBe("feature-prestige");
    expect(guideAnchorForWindow("youjian.panel")).toBeUndefined();
    expect(GUIDE_ANCHOR_PAIRS).toHaveLength(5);
  });
});

describe("P3-B 壳层表现：时间条/资源条/功能栏/窗口层/家谱", () => {
  it("时间条加速按钮改为开 shell.jiasu，并显示剩余时间与进行中状态", () => {
    const html = renderToString(
      createElement(TimeControls, {
        date: { year: 2, month: 3, day: 4 },
        manualPaused: false,
        accelerated: true,
        accelRemainingMs: 1_800_000,
        onTogglePause: () => undefined,
        onAccelerateOpen: () => undefined,
      }),
    );
    expect(html).toContain("btn-accelerate");
    expect(html).toContain(`data-guide-id="btn-accelerate"`);
    expect(html).toContain(`data-guide-id="time-toggle"`);
    expect(html).toContain("30:00");
    expect(html).toContain("wx-shell-btn-active");
    // 不再出现旧的免费无限切换文案
    expect(html).not.toContain("加速：开");
    expect(html).not.toContain("加速：关");
    // 时间流速、存档成员数等调试读数已移出顶栏（移入设置页，由 E 域承接）
    expect(html).not.toContain("时间流速");
    expect(html).not.toContain("步长 sec");
    expect(html).not.toContain('data-sec="1000"');
  });

  it("时间条引导动作步显示「继续」：guideResumePending 为 true 时按钮按继续渲染，省略时按 manualPaused（第 60 批）", () => {
    const baseProps = {
      date: { year: 2, month: 3, day: 4 },
      manualPaused: false,
      accelerated: false,
      onTogglePause: () => undefined,
      onAccelerateOpen: () => undefined,
    };
    const pendingHtml = renderToString(
      createElement(TimeControls, { ...baseProps, guideResumePending: true }),
    );
    expect(pendingHtml).toContain('aria-label="继续时间"');
    expect(pendingHtml).toContain('aria-pressed="true"');
    expect(pendingHtml).toContain(">继续</button>");
    const plainHtml = renderToString(createElement(TimeControls, baseProps));
    expect(plainHtml).toContain('aria-label="暂停时间"');
    expect(plainHtml).toContain('aria-pressed="false"');
    expect(plainHtml).toContain(">暂停</button>");
  });

  it("顶栏右上角收敛为「消息/福利 + 设置」：不再有「更多」下拉菜单", () => {
    const data = createDefaultSave(0);
    const html = renderToString(
      createElement(ResourceBar, {
        resources: getResourceView(data),
        onOpenWindow: () => undefined,
        onOpenWelfare: () => undefined,
        welfareBadge: 3,
        goldNetPerMonth: 120,
      }),
    );
    expect(html).toContain("top-welfare");
    expect(html).toContain("top-settings");
    expect(html).toContain("top-welfare-badge");
    // 彻底干掉「更多」：不再有下拉菜单与其中的旧入口
    expect(html).not.toContain("更多");
    expect(html).not.toContain("more-menu");
    expect(html).not.toContain("top-qiandao");
    expect(html).not.toContain("top-paiming");
    expect(html).not.toContain("top-help");
    // 顶栏不再放重复的暂停/加速入口
    expect(html).not.toContain("top-jiasu-remaining");
    expect(html).not.toContain("top-pause");
    expect(html).toContain("resource-gold");
    expect(html).toContain("resource-dazhen");
    // 灵石旁带紧凑月净增率小字
    expect(html).toContain("resource-gold-net");
    expect(html).toContain("+120/月");
  });

  it("域内页签带原功能栏入口的引导锚点与 testid；不产生 open_undefined 素材键", () => {
    const descriptors: WindowDescriptor[] = [
      { id: "cultivation.peak", title: "仙峰", render: () => createElement("div"), entry: { group: "修炼", label: "仙峰", order: 1 } },
      { id: "x.plain", title: "设置", render: () => createElement("div"), entry: { group: "系统", label: "设置", order: 90 } },
    ];
    const byId = new Map(descriptors.map((d) => [d.id, d]));
    const entries = resolveDomainEntries(
      { key: "cultivation", label: "修炼", glyph: "star", windowIds: ["cultivation.peak", "x.plain"] },
      byId,
      100,
      makeConfig(OPEN_ROWS),
    );
    const html = renderToString(
      createElement(DomainTabs, {
        domainLabel: "修炼",
        tabs: entries.map((e) => ({ windowId: e.windowId, label: e.label, locked: e.locked, remain: e.remain, anchor: e.anchor })),
        currentId: "cultivation.peak",
        next: null,
        onSelect: () => undefined,
      }),
    );
    expect(html).toContain(`data-guide-id="feature-xianfeng"`);
    expect(html).toContain("feature-cultivation.peak");
    expect(html).toContain("feature-x.plain");
    // 页签不带入口图标，不产生 open_undefined 素材键
    expect(html).not.toContain("open_undefined");
  });

  it("窗口外壳统一渲染标题条与关闭钮：窗口/弹窗分层、size 档位、关闭钮带引导锚点", () => {
    const data = createDefaultSave(0);
    const descriptors: WindowDescriptor[] = [
      { id: "t.frame", title: "普通窗", render: () => createElement("div", null, "BODY") },
      { id: "t.pop2", title: "弹窗2", layer: "popup", render: () => createElement("div", null, "POP") },
      { id: "cultivation.gongfa", title: "功法", size: "lg", render: () => createElement("div", null, "GF") },
    ];
    const byId = new Map(descriptors.map((d) => [d.id, d]));
    let stack = pushWindow([], "t.frame", undefined);
    stack = pushWindow(stack, "t.pop2", undefined);
    stack = pushWindow(stack, "cultivation.gongfa", undefined);
    const html = renderToString(
      createElement(WindowLayer, { stack, descriptorsById: byId, ctxFor: (inst) => fakeCtx(data, inst.payload) }),
    );
    // 外壳类名：横屏居中对话框 / 弹窗 / 标题条 / 正文容器
    expect(html).toContain("wx-win--window");
    expect(html).toContain("wx-win--popup");
    expect(html).toContain("wx-win-bar");
    expect(html).toContain("wx-win-title");
    expect(html).toContain("wx-win-body");
    expect(html).toContain('data-layer="popup"');
    // size 档位：未声明＝md，声明即透传
    expect(html).toContain('data-size="md"');
    expect(html).toContain('data-size="lg"');
    // 标题条与关闭钮只由外壳渲染；关闭类引导锚点由外壳关闭钮承载
    expect(html).toContain("window-close-t.frame");
    expect(html).toContain('data-guide-id="gongfa-close"');
    expect(html).toContain("window-layer");
    expect(html).toContain("popup-layer");
  });

  it("closeAnchorFor：关闭窗口的引导锚点按窗口 id / 事件包阶段解析", () => {
    expect(closeAnchorFor("cultivation.gongfa", undefined)).toBe("gongfa-close");
    expect(closeAnchorFor("cultivation.peak", undefined)).toBe("xianfeng-close");
    expect(closeAnchorFor("baowu.baowu", undefined)).toBe("baowu-assign-close");
    expect(closeAnchorFor("economy.totem", undefined)).toBe("totem-close");
    expect(closeAnchorFor("economy.prestige", undefined)).toBe("prestige-close");
    expect(closeAnchorFor("events.popup", { type: 3 })).toBe("linggen-close");
    expect(closeAnchorFor("events.popup", { type: 1, payload: { details: { stage: "wedding" } } })).toBe("marriage-close");
    expect(closeAnchorFor("events.popup", { type: 1, payload: { details: { stage: "meet" } } })).toBeUndefined();
    expect(closeAnchorFor("t.unknown", undefined)).toBeUndefined();
  });

  it("dismissible:false 的窗口不画关闭钮（开局三页向导），其余窗口照旧有关闭钮", () => {
    const data = createDefaultSave(0);
    const descriptors: WindowDescriptor[] = [
      { id: "t.locked", title: "开局建族", dismissible: false, render: () => createElement("div", null, "LOCKED") },
      { id: "t.normal", title: "普通窗", render: () => createElement("div", null, "NORMAL") },
    ];
    const byId = new Map(descriptors.map((d) => [d.id, d]));
    let stack = pushWindow([], "t.locked", undefined);
    stack = pushWindow(stack, "t.normal", undefined);
    const html = renderToString(
      createElement(WindowLayer, { stack, descriptorsById: byId, ctxFor: (inst) => fakeCtx(data, inst.payload) }),
    );
    expect(html).toContain("window-t.locked");
    expect(html).toContain("LOCKED");
    expect(html).not.toContain("window-close-t.locked");
    expect(html).toContain("window-close-t.normal");
    // 注册表校验：dismissible 非布尔整窗被丢弃，不静默放行非法形状。
    expect(validateWindowDescriptor({ id: "x", title: "x", render: () => null, dismissible: "no" })).toBeNull();
    expect(validateWindowDescriptor({ id: "x", title: "x", render: () => null, dismissible: false })?.id).toBe("x");
  });

  it("家谱容器挂 bg_map 底图、family-map 锚点与头像", () => {
    const data = familyData();
    const html = renderToString(
      createElement(FamilyMap, { data, onSelectMember: () => undefined, onScaleChange: () => undefined }),
    );
    expect(html).toContain(`data-guide-id="family-map"`);
    expect(html).toContain("bg_map.webp");
    expect(html).toContain("wx-avatar");
    expect(html).toContain("family-node-1");
  });

  it("家谱读数与图面同源：sfbl=42 时读数 42、画布 scale(0.71)", () => {
    const data = familyData();
    data.shijiaInfo.sfbl = 42;
    const html = renderToString(
      createElement(FamilyMap, { data, onSelectMember: () => undefined, onScaleChange: () => undefined }),
    );
    // 读数 span 必须等于存档档位
    expect(html).toMatch(/data-testid="scale-value"[^>]*>42</);
    // 滑杆与读数同源
    expect(html).toContain('value="42"');
    // 图面缩放由同一档位映射：42 → 0.5 + 0.42*0.5 = 0.71
    expect(html).toContain("scale(0.71)");
    expect(html).not.toContain("scale(1)");
  });
});

describe("V2 阶段一：全站红点 / 动态流 / 月净增率", () => {
  const deps = { config: defaultGameConfigForShell, rng: createSeededRandom(20261213) };

  it("默认档没有任何待办，红点全 0；写入待办后只点亮对应项", () => {
    const data = createDefaultSave(0);
    const zero = computeBadges(data, deps);
    expect(zero.mail).toBe(0);
    expect(zero.estateFree).toBe(0);
    expect(zero.lilianBack).toBe(0);
    // 默认档开局自带可签到的第一天，所以福利红点不强制为 0；口径恒等式要成立
    expect(zero.welfare).toBe(zero.mail + zero.qiandao + zero.chengjiu);
    // 合计恒等于五个域红点之和
    expect(zero.total).toBe(zero.welfare + zero.family + zero.cultivation + zero.industry + zero.vault + zero.world);

    // 未读未领邮件
    (data.youjian.arr1 as unknown[]).push({ id: 1, title: "测试", content: "正文", create_time: 0, state: 1, enclosure: "1|100" });
    // 已获得产业里两个空闲岗位，并有两名可派候选（否则不计入待办）
    data.chanyInfo.objs["1"] = { id: 1, count: 1, lock: [0, 0, -1], add: 0 };
    data.roleInfo1.objs["1"] = makeRole(1, { stamp: 1 });
    data.roleInfo1.objs["2"] = makeRole(2, { stamp: 1 });
    // 历练（100011）需 900 个月才解锁：先推进时间到已解锁，再写入归来队伍
    data.base.year = 100;
    data.base.month = 1;
    // 一支已归来待结算的历练队伍
    data.lilianInfo.objs["1"] = { id: 1, pos: [1], days: 0, finish: 0 };

    const counts = computeBadges(data, deps);
    expect(counts.mail).toBe(1);
    expect(counts.estateFree).toBe(2);
    expect(counts.lilianBack).toBe(1);
    expect(counts.welfare).toBe(counts.mail + counts.qiandao + counts.chengjiu);
    expect(counts.industry).toBeGreaterThanOrEqual(counts.estateFree);
    expect(counts.world).toBeGreaterThanOrEqual(counts.lilianBack);
    expect(counts.total).toBeGreaterThan(0);

    // 页签 / 域 / 待办清单三处口径一致
    expect(badgeForWindow("youjian.panel", counts)).toBe(1);
    expect(badgeForWindow("economy.estate", counts)).toBe(2);
    expect(badgeForWindow("lilian.panel", counts)).toBe(1);
    expect(badgeForWindow("t.unknown", counts)).toBe(0);
    expect(badgeForDomain("industry", counts)).toBe(counts.industry);
    expect(badgeForDomain("vault", counts)).toBe(counts.baowuSpare);
    const todos = todoItems(counts);
    expect(todos.map((t) => t.key)).toContain("mail");
    expect(todos.map((t) => t.key)).toContain("estate");
    expect(todos.map((t) => t.key)).toContain("lilian");
    expect(todos.every((t) => t.count > 0 && t.windowId !== "")).toBe(true);
  });

  it("空岗只数已获得产业里 lock===0 的槽位（-1 未解锁、>0 在岗都不算）", () => {
    const data = createDefaultSave(0);
    data.chanyInfo.objs["1"] = { id: 1, count: 1, lock: [0, 5, -1], add: 0 };
    data.chanyInfo.objs["2"] = { id: 2, count: 0, lock: [0, 0], add: 0 };
    expect(estateFreeSlots(data)).toBe(1);
  });

  it("动态流缓冲：最新在前、上限截断、可订阅、可清空", () => {
    clearFeed();
    expect(listFeed()).toEqual([]);
    const seen: number[] = [];
    const off = subscribeFeed(() => seen.push(listFeed().length));
    pushFeed({ kind: "birth", text: "甲 降生", tone: "jade", year: 1, month: 1, day: 1 });
    pushFeedAll([
      { kind: "month", text: "月结", tone: "ink", year: 1, month: 2, day: 1 },
      { kind: "breakthrough", text: "乙 突破", tone: "gold", year: 1, month: 1, day: 2 },
    ]);
    expect(listFeed().map((i) => i.text)).toEqual(["月结", "乙 突破", "甲 降生"]);
    expect(seen.length).toBe(2);
    off();
    clearFeed();
    expect(listFeed()).toEqual([]);
  });

  it("动态流派生：首帧不推；新生 / 突破 / 陨落 / 归来 / 月结按存档差分推导", () => {
    const data = createDefaultSave(0);
    data.roleInfo1.objs = {
      "1": makeRole(1, { xing: "李", ming: "玄真", jinjie: 3, death: 0, peiou: 0 }),
    };
    data.base.year = 1;
    data.base.month = 1;
    const prev = snapshotOf(data);
    expect(deriveFeedItems(null, prev, data, defaultGameConfigForShell)).toEqual([]);

    const next = createDefaultSave(0);
    next.roleInfo1.objs = {
      "1": makeRole(1, { xing: "李", ming: "玄真", jinjie: 4, death: 1, peiou: 2 }),
      "2": makeRole(2, { xing: "李", ming: "承业", jinjie: 1, death: 0, peiou: 0 }),
    };
    next.lilianInfo.objs["1"] = { id: 1, pos: [2], days: 0, finish: 0 };
    next.base.year = 1;
    next.base.month = 2;
    const snap = snapshotOf(next);
    const items = deriveFeedItems(prev, snap, next, defaultGameConfigForShell, { netGold: 120, limit: 10 });
    const kinds = items.map((i) => i.kind);
    expect(kinds).toContain("birth");
    expect(kinds).toContain("breakthrough");
    expect(kinds).toContain("death");
    expect(kinds).toContain("marry");
    expect(kinds).toContain("lilian");
    expect(kinds).toContain("month");
    // 最新在前：月结排在最前
    expect(items[0].kind).toBe("month");
    expect(items[0].text).toContain("+120");
    // 突破条目带境界名与可跳转窗口
    const bt = items.find((i) => i.kind === "breakthrough");
    expect(bt?.windowId).toBe("roster.memberDetail");
    expect(bt?.roleId).toBe(1);
    // 单次条数有上限
    expect(deriveFeedItems(prev, snap, next, defaultGameConfigForShell, { limit: 2 }).length).toBe(2);
  });

  it("主屏动态流渲染 2–3 行半透明条，可点条目带跳转窗口 id", () => {
    clearFeed();
    const html0 = renderToString(createElement(EventFeed, { onOpen: () => undefined }));
    expect(html0).toContain('data-empty="true"');
    pushFeedAll([
      { kind: "birth", text: "李承业 降生", tone: "jade", roleId: 3, windowId: "roster.memberDetail", year: 1, month: 1, day: 1 },
      { kind: "month", text: "1年2月 月结", tone: "ink", windowId: "economy.estate", year: 1, month: 2, day: 1 },
      { kind: "lilian", text: "历练归来", tone: "cinnabar", windowId: "lilian.panel", year: 1, month: 2, day: 2 },
      { kind: "chengjiu", text: "达成新成就", tone: "gold", windowId: "chengjiu.panel", year: 1, month: 2, day: 3 },
    ]);
    const html = renderToString(createElement(EventFeed, { onOpen: () => undefined, rows: 3, starredRoleIds: new Set([3]) }));
    expect(html).toContain("event-feed");
    expect(html).toContain('data-count="4"');
    expect(html).toContain("李承业 降生");
    expect(html).toContain('data-starred="true"');
    expect(html).toContain('data-window="roster.memberDetail"');
    // 只浮置前 3 行
    expect(html).not.toContain("达成新成就");
    clearFeed();
  });

  it("灵石月净增率：只读估算收入 − 月耗，不写存档", () => {
    const data = createDefaultSave(0);
    const before = JSON.stringify(data.base);
    const income0 = estimateMonthlyIncome(data, defaultGameConfigForShell);
    const expense0 = estimateMonthlyExpense(data, defaultGameConfigForShell);
    const net0 = estimateMonthlyNetGold(data, defaultGameConfigForShell);
    expect(net0.net).toBe(income0 - expense0);
    expect(net0.paidExpense).toBeLessThanOrEqual(expense0);

    // 一处已获得产业 + 加成
    const estateRow = defaultGameConfigForShell.row("lz_estate", 1) as Record<string, unknown> | undefined;
    const output = Number(estateRow?.output ?? 0);
    data.chanyInfo.objs["1"] = { id: 1, count: 2, lock: [], add: 50 };
    const income1 = estimateMonthlyIncome(data, defaultGameConfigForShell);
    expect(income1).toBe(Math.floor(output * 2 * 1.5) + income0);
    // 只读：不改 base
    expect(JSON.stringify(data.base)).toBe(before);
  });
});
