/**
 * V2.1 单测：挂机节奏（静默化 / 保持时间流动 / 待办汇总）、天骄星标与家谱管理、
 * 资源飘字与音效按概率、桌面快捷键、家族编年史。
 *
 * 口径与红线：
 * - 全部只测 UI/交互层；不改 `src/core/**` 结算公式与 43 分键存档；
 * - 现有绑定用例（facility / p3-economy / paiming / v2-phase3）保持原断言强度，
 *   本文件只新增 V2.1 覆盖面。
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, beforeEach } from "vitest";

import { defaultGameConfig } from "../../src/core/configRuntime.js";
import { createSeededRandom } from "../../src/core/random.js";
import { appendLifeRecord } from "../../src/core/roster.js";
import type { SaveData } from "../../src/core/types.js";

import { maybePlayEmoteVoice } from "../../src/ui/audio/emote.js";
import { EMOTE_VOICE_MAX, EMOTE_VOICE_MIN } from "../../src/ui/audio/index.js";
import { FamilyMap, strongestMemberId } from "../../src/ui/shell/FamilyMap.js";
import { buildChronicle, chronicleConquests, chronicleRealms } from "../../src/ui/shell/chronicle.js";
import {
  isKeyEvent,
  shouldSilenceEvent,
  silentFeedItem,
  type SilenceCandidate,
} from "../../src/ui/shell/eventSilence.js";
import {
  LIFESPAN_WARN_YEARS,
  lifespanInfoOf,
  lifespanWarnText,
} from "../../src/ui/shell/lifespan.js";
import {
  isActivatableTarget,
  isTypingTarget,
  shortcutActionFor,
  SHORTCUT_HELP,
  type ShortcutKeyLike,
} from "../../src/ui/shell/shortcuts.js";
import {
  planTodoActions,
  runAllTodoActions,
  runTodoAction,
  type TodoDeps,
} from "../../src/ui/shell/todoActions.js";
import {
  DEFAULT_UI_PREFS,
  isStarred,
  pruneStars,
  readUiPrefs,
  resetUiPrefsCacheForTest,
  subscribeUiPrefs,
  toggleStar,
  UI_PREFS_KEY,
  updateUiPrefs,
  writeUiPrefs,
} from "../../src/ui/shell/uiPrefs.js";
import { countBlockingWindows, isInstanceBlocking } from "../../src/ui/shell/windowStack.js";
import type { WindowDescriptor, WindowInstance } from "../../src/ui/shell/types.js";

import { addMember, depsWith, newSave } from "./fixture-helpers.js";

const deps: TodoDeps = { config: defaultGameConfig, rng: createSeededRandom(20261213) };

function fakeTarget(tagName: string, extra: { role?: string; contentEditable?: boolean } = {}): EventTarget {
  return {
    tagName,
    isContentEditable: extra.contentEditable === true,
    getAttribute: (name: string) => (name === "role" ? (extra.role ?? null) : null),
  } as unknown as EventTarget;
}

function key(e: Partial<ShortcutKeyLike> & { key: string }): ShortcutKeyLike {
  return { target: null, ...e };
}

/* ------------------------------------------------------------------ */
/* 界面偏好存储                                                        */
/* ------------------------------------------------------------------ */

describe("V2.1 界面偏好存储（localStorage 独立键，不碰存档）", () => {
  beforeEach(() => {
    resetUiPrefsCacheForTest();
  });

  it("默认偏好全关：静默化 / 保持时间流动 / 隐藏已故 / 静音默认 false，星标为空", () => {
    expect(readUiPrefs()).toEqual(DEFAULT_UI_PREFS);
    expect(DEFAULT_UI_PREFS.silentEvents).toBe(false);
    expect(DEFAULT_UI_PREFS.keepTimeFlow).toBe(false);
    expect(DEFAULT_UI_PREFS.hideDead).toBe(false);
    expect(DEFAULT_UI_PREFS.starredRoleIds).toEqual([]);
  });

  it("局部更新只改目标字段，其余字段保持原值", () => {
    updateUiPrefs({ silentEvents: true });
    updateUiPrefs({ hideDead: true });
    const prefs = readUiPrefs();
    expect(prefs.silentEvents).toBe(true);
    expect(prefs.hideDead).toBe(true);
    expect(prefs.keepTimeFlow).toBe(false);
  });

  it("星标：切换 / 查询 / 清理不存在的成员", () => {
    toggleStar(11);
    toggleStar(12);
    expect(isStarred(11)).toBe(true);
    expect(isStarred(99)).toBe(false);
    const pruned = pruneStars(new Set([12]));
    expect(pruned.starredRoleIds).toEqual([12]);
    toggleStar(12);
    expect(isStarred(12)).toBe(false);
  });

  it("写入会通知订阅者（组件 useUiPrefs 靠它刷新）", () => {
    let hits = 0;
    const off = subscribeUiPrefs(() => {
      hits += 1;
    });
    updateUiPrefs({ keepTimeFlow: true });
    updateUiPrefs({ keepTimeFlow: false });
    off();
    updateUiPrefs({ keepTimeFlow: true });
    expect(hits).toBe(2);
  });

  it("脏数据不炸：非数字星标被丢弃，非法布尔回落默认", () => {
    const dirty = { starredRoleIds: [3, "x", -1, 0, 5, 5], silentEvents: "yes", keepTimeFlow: true };
    const prefs = writeUiPrefs(dirty as never);
    expect(prefs.starredRoleIds).toEqual([3, 5]);
    expect(prefs.silentEvents).toBe(false);
    expect(prefs.keepTimeFlow).toBe(true);
  });

  it("存储键与存档分键互不相干", () => {
    expect(UI_PREFS_KEY).toBe("xiuxian_ui_prefs_v1");
    expect(UI_PREFS_KEY.startsWith("xxsj_")).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* 普通事件静默化                                                      */
/* ------------------------------------------------------------------ */

function packet(over: Partial<SilenceCandidate> & { payload?: unknown }): SilenceCandidate {
  return { type: 9, roleIds: [], ...over } as SilenceCandidate;
}

describe("V2.1 普通事件静默化（只影响展示，不碰结算）", () => {
  const on = { silentEvents: true };
  const off = { silentEvents: false };

  it("偏好关闭时一律不静默", () => {
    expect(shouldSilenceEvent(packet({ payload: { requiresPlayerChoice: false } }), off)).toBe(false);
  });

  it("自动型包（处理器阶段已落盘）静默", () => {
    expect(shouldSilenceEvent(packet({ type: 9, payload: { requiresPlayerChoice: false } }), on)).toBe(true);
    expect(shouldSilenceEvent(packet({ type: 3, payload: { requiresPlayerChoice: false } }), on)).toBe(true);
    expect(shouldSilenceEvent(packet({ type: 27, payload: { requiresPlayerChoice: false } }), on)).toBe(true);
  });

  it("需要抉择的包不静默（重要抉择照常弹窗暂停）", () => {
    expect(shouldSilenceEvent(packet({ type: 1, payload: { requiresPlayerChoice: true } }), on)).toBe(false);
    expect(shouldSilenceEvent(packet({ type: 3, payload: { options: [{ id: 1 }] } }), on)).toBe(false);
    expect(shouldSilenceEvent(packet({ type: 3 }), on)).toBe(false);
  });

  it("直开窗的包不静默（它本来就要开自己的窗口）", () => {
    const p = packet({ type: 33, payload: { requiresPlayerChoice: false, openWindow: "facility.dazhen" } });
    expect(shouldSilenceEvent(p, on)).toBe(false);
  });

  it("关键高光包不静默：印记觉醒（type 7）仍弹窗", () => {
    const p = packet({ type: 7, payload: { requiresPlayerChoice: false } });
    expect(isKeyEvent(p)).toBe(true);
    expect(shouldSilenceEvent(p, on)).toBe(false);
  });

  it("静默条目：标题 + 一句结果，关联首名涉事族人", () => {
    const item = silentFeedItem(
      packet({
        type: 9,
        roleIds: [0, 42],
        payload: { requiresPlayerChoice: false, title: "体能训练", successText: "体魄精进。\n第二行" },
      }),
      { year: 3, month: 6, day: 12 },
    );
    expect(item).not.toBeNull();
    expect(item?.kind).toBe("event");
    expect(item?.text).toBe("体能训练：体魄精进。");
    expect(item?.roleId).toBe(42);
    expect(item?.windowId).toBe("roster.memberDetail");
    expect(item?.year).toBe(3);
  });

  it("没有标题就不写动态（宁可不写，也不写空行）", () => {
    expect(silentFeedItem(packet({ payload: { requiresPlayerChoice: false } }), { year: 1, month: 1, day: 1 })).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* 保持时间流动                                                        */
/* ------------------------------------------------------------------ */

describe("V2.1 看面板时保持时间流动（只有强制阻塞窗口才暂停）", () => {
  const panel: WindowDescriptor = { id: "panel.a", title: "面板", render: () => createElement("div") };
  const popup: WindowDescriptor = { id: "popup.b", title: "弹窗", render: () => createElement("div"), layer: "popup" };
  const wizard: WindowDescriptor = { id: "wizard.c", title: "向导", render: () => createElement("div"), dismissible: false };
  const byId = new Map<string, WindowDescriptor>([
    ["panel.a", panel],
    ["popup.b", popup],
    ["wizard.c", wizard],
  ]);
  const inst = (descriptorId: string, n: number): WindowInstance =>
    ({ instanceId: n, descriptorId, payload: null }) as unknown as WindowInstance;

  it("普通面板不算阻塞，弹窗层与不可关闭窗口算阻塞", () => {
    expect(isInstanceBlocking(inst("panel.a", 1), byId)).toBe(false);
    expect(isInstanceBlocking(inst("popup.b", 2), byId)).toBe(true);
    expect(isInstanceBlocking(inst("wizard.c", 3), byId)).toBe(true);
    // 未登记的窗口按阻塞处理（保守：宁可暂停）。
    expect(isInstanceBlocking(inst("nope", 4), byId)).toBe(true);
  });

  it("计数：面板 1 + 弹窗 1 → 只有 1 个阻塞", () => {
    const stack = [inst("panel.a", 1), inst("popup.b", 2)];
    expect(countBlockingWindows(stack, byId)).toBe(1);
  });
});

/* ------------------------------------------------------------------ */
/* 待办汇总 / 一键收菜                                                 */
/* ------------------------------------------------------------------ */

describe("V2.1 待办汇总：一键收菜（写操作全走 core 已有入口）", () => {
  it("计划清单只列可处理的项，且只有产业重排标为需二次确认", () => {
    const data = newSave();
    const plans = planTodoActions(data, deps);
    for (const plan of plans) {
      expect(plan.count).toBeGreaterThan(0);
      expect(plan.destructive).toBe(plan.key === "estate");
    }
  });

  it("连续执行后再计划：已领完的类别不再出现（不会重复领取）", () => {
    const data = newSave();
    const before = planTodoActions(data, deps).map((p) => p.key);
    const results = runAllTodoActions(data, deps, false);
    for (const r of results) {
      expect(typeof r.text).toBe("string");
      expect(r.text.length).toBeGreaterThan(0);
    }
    const after = planTodoActions(data, deps).map((p) => p.key);
    for (const key of ["qiandao", "chengjiu", "mail", "lilian"] as const) {
      if (before.includes(key)) expect(after).not.toContain(key);
    }
  });

  it("跳过需二次确认的产业重排（默认不破坏现有派工）", () => {
    const data = newSave();
    const keys = runAllTodoActions(data, deps, false).map((r) => r.key);
    expect(keys).not.toContain("estate");
  });

  it("没有空闲岗位时产业动作如实失败，不编成功", () => {
    const data = newSave();
    const plans = planTodoActions(data, deps);
    if (!plans.some((p) => p.key === "estate")) {
      const res = runTodoAction(data, deps, "estate");
      expect(res.ok).toBe(false);
      expect(res.text).toContain("空闲岗位");
    }
  });

  it("逐项真实落地：签到 / 成就 / 邮件附件 / 历练结算都走 core 写操作并改变存档", () => {
    const data = newSave();
    // 成就：造一条「已达标未领取」（lockCj 命中表行、stateCj 未领）。
    const marvel = defaultGameConfig.group<{ id: number }>("lz_marvel", 2, "type");
    const cjId = marvel[0]?.id;
    (data as unknown as { cjInfo: unknown }).cjInfo = {
      lockCj: { "2": [cjId] },
      stateCj: [],
      zhibo: [cjId],
      timeCj: {},
    };
    // 邮件：一条未读带附件（enclosure = 「类型,数量」对）。
    data.youjian.arr1.push({
      id: 9001,
      title: "测试邮件",
      content: "内容",
      create_time: 0,
      state: 1,
      enclosure: "1,100,2,5",
    });
    // 历练：一支已归来未结算的队伍（用表里真实存在的历练地 id）。
    const lilianRow = defaultGameConfig.rows("lz_lilian")[0] as { id?: number } | undefined;
    const lilianId = Number(lilianRow?.id) || 1;
    const memberId = addMember(data, { xing: "王", ming: "探", sex: 1, age: 20, jinjie: 3 });
    (data.lilianInfo as unknown as { objs: Record<string, unknown> }).objs[String(lilianId)] = {
      id: lilianId,
      pos: [memberId, 0, 0, 0, 0, 0],
      days: 0,
      finish: 0,
    };

    const keys = planTodoActions(data, deps).map((p) => p.key);
    expect(keys).toContain("qiandao");
    expect(keys).toContain("chengjiu");
    expect(keys).toContain("mail");
    expect(keys).toContain("lilian");

    const goldBefore = data.base.gold;
    const results = runAllTodoActions(data, deps, false);
    const byKey = new Map(results.map((r) => [r.key, r]));
    expect(byKey.get("qiandao")?.ok).toBe(true);
    expect(byKey.get("chengjiu")?.ok).toBe(true);
    expect(byKey.get("mail")?.ok).toBe(true);
    expect(byKey.get("lilian")?.ok).toBe(true);

    // 邮件置为已领（state=2），成就进已领列表，资源真的到账。
    expect((data.youjian.arr1[0] as { state: number }).state).toBe(2);
    expect((data as unknown as { cjInfo: { stateCj: number[] } }).cjInfo.stateCj).toContain(cjId);
    expect(data.base.gold).toBeGreaterThan(goldBefore);
    // 结算后这些类别不再出现在计划里（不会重复领取）。
    const after = planTodoActions(data, deps).map((p) => p.key);
    expect(after).not.toContain("qiandao");
    expect(after).not.toContain("chengjiu");
    expect(after).not.toContain("mail");
    expect(after).not.toContain("lilian");
  });
});

/* ------------------------------------------------------------------ */
/* 寿元预警                                                            */
/* ------------------------------------------------------------------ */

describe("V2.1 寿元预警（只读；数据侧没有寿元口径就不出角标）", () => {
  it("读不到寿元上限 → 返回 null（不在 UI 层凭空造规则）", () => {
    expect(lifespanInfoOf({ age: 40, death: 0, embryonic: 0 }, { name: "筑基" })).toBeNull();
    expect(lifespanInfoOf(undefined, undefined)).toBeNull();
  });

  it("成员行有寿元字段时按成员行算；剩余不足 10 年才预警", () => {
    const info = lifespanInfoOf({ age: 92, death: 0, embryonic: 0, life: 100 }, { life: 60 });
    expect(info).not.toBeNull();
    expect(info?.limit).toBe(100);
    expect(info?.remain).toBe(8);
    expect(info?.warn).toBe(true);
    expect(lifespanWarnText(info!)).toContain("余 8 年");
    const safe = lifespanInfoOf({ age: 20, death: 0, embryonic: 0, life: 100 }, {});
    expect(safe?.warn).toBe(false);
    expect(LIFESPAN_WARN_YEARS).toBe(10);
  });

  it("境界行兜底：成员行没有字段时读境界行", () => {
    const info = lifespanInfoOf({ age: 95, death: 0, embryonic: 0 }, { shouyuan: 100 });
    expect(info?.limit).toBe(100);
    expect(info?.warn).toBe(true);
  });

  it("已故 / 胚胎不预警", () => {
    expect(lifespanInfoOf({ age: 99, death: 1, life: 100 }, {})).toBeNull();
    expect(lifespanInfoOf({ age: 1, embryonic: 1, life: 100 }, {})).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* 家谱：星标 / 只看在世 / 定位最强                                    */
/* ------------------------------------------------------------------ */

describe("V2.1 家谱：星标金边、只看在世、定位最强", () => {
  function treeSave(): SaveData {
    const data = newSave();
    const founder = addMember(data, { xing: "王", ming: "启", sex: 1, age: 60, jinjie: 5, tabId: 1, death: 0 });
    const heir = addMember(data, { xing: "王", ming: "承", sex: 1, age: 30, jinjie: 8, tabId: 2, parent1: founder, death: 0 });
    const gone = addMember(data, { xing: "王", ming: "殁", sex: 0, age: 80, jinjie: 3, tabId: 2, parent1: founder, death: 1 });
    // 家谱布局从根节点的 child 列表往下走，测试里把子女挂上。
    data.roleInfo1.objs[String(founder)].child = [heir, gone];
    data.shijiaInfo.jzId = founder;
    data.shijiaInfo.firstId = founder;
    return data;
  }

  it("最强族人：在世里境界最高者，已故与胚胎不计", () => {
    const data = treeSave();
    const id = strongestMemberId(data);
    const row = id === null ? undefined : data.roleInfo1.objs[String(id)];
    expect(row?.ming).toBe("承");
  });

  it("星标金边：data-starred 只给被星标的节点", () => {
    const data = treeSave();
    const founder = data.shijiaInfo.jzId;
    const html = renderToStaticMarkup(
      createElement(FamilyMap, {
        data,
        config: defaultGameConfig,
        onSelectMember: () => undefined,
        onScaleChange: () => undefined,
        starredRoleIds: new Set([founder]),
      }),
    );
    expect(html).toContain('data-testid="family-node-' + founder + '"');
    expect(html).toContain('data-starred="true"');
  });

  it("只看在世：已故节点不出现在渲染结果里", () => {
    const data = treeSave();
    const deadId = Object.values(data.roleInfo1.objs).find((r) => r.death === 1)?.id ?? -1;
    const all = renderToStaticMarkup(
      createElement(FamilyMap, {
        data,
        config: defaultGameConfig,
        onSelectMember: () => undefined,
        onScaleChange: () => undefined,
      }),
    );
    expect(all).toContain('data-testid="family-node-' + deadId + '"');
    const hidden = renderToStaticMarkup(
      createElement(FamilyMap, {
        data,
        config: defaultGameConfig,
        onSelectMember: () => undefined,
        onScaleChange: () => undefined,
        hideDead: true,
        onToggleHideDead: () => undefined,
      }),
    );
    expect(hidden).not.toContain('data-testid="family-node-' + deadId + '"');
    expect(hidden).toContain('data-testid="toggle-hide-dead"');
    expect(hidden).toContain('data-testid="locate-patriarch"');
    expect(hidden).toContain('data-testid="locate-strongest"');
  });
});

/* ------------------------------------------------------------------ */
/* 音效按概率                                                          */
/* ------------------------------------------------------------------ */

describe("V2.1 表情语音按概率播放（是否出声仍由 isOpenEffectEmot 决定）", () => {
  it("未命中概率不出声", () => {
    expect(maybePlayEmoteVoice(0.35, () => 0.9)).toBeNull();
    expect(maybePlayEmoteVoice(0, () => 0)).toBeNull();
  });

  it("命中时播 301..310 之间的一条", () => {
    const img = maybePlayEmoteVoice(1, () => 0.5);
    expect(img).not.toBeNull();
    expect(img!).toBeGreaterThanOrEqual(EMOTE_VOICE_MIN);
    expect(img!).toBeLessThanOrEqual(EMOTE_VOICE_MAX);
  });
});

/* ------------------------------------------------------------------ */
/* 桌面快捷键                                                          */
/* ------------------------------------------------------------------ */

describe("V2.1 桌面快捷键", () => {
  it("空格暂停/继续；1–5 直达五域；R 家谱回中；Esc 交回逐层关闭", () => {
    expect(shortcutActionFor(key({ key: " " }))).toEqual({ type: "togglePause" });
    expect(shortcutActionFor(key({ key: "1" }))).toEqual({ type: "openDomain", index: 0 });
    expect(shortcutActionFor(key({ key: "5" }))).toEqual({ type: "openDomain", index: 4 });
    expect(shortcutActionFor(key({ key: "r" }))).toEqual({ type: "recenterMap" });
    expect(shortcutActionFor(key({ key: "R" }))).toEqual({ type: "recenterMap" });
    expect(shortcutActionFor(key({ key: "Escape" }))).toEqual({ type: "escape" });
    expect(shortcutActionFor(key({ key: "6" }))).toBeNull();
    expect(shortcutActionFor(key({ key: "q" }))).toBeNull();
  });

  it("聚焦 input / textarea / select / 可编辑元素时忽略", () => {
    for (const tag of ["INPUT", "TEXTAREA", "SELECT"]) {
      expect(isTypingTarget(fakeTarget(tag))).toBe(true);
      expect(shortcutActionFor({ key: " ", target: fakeTarget(tag) })).toBeNull();
      expect(shortcutActionFor({ key: "1", target: fakeTarget(tag) })).toBeNull();
    }
    expect(isTypingTarget(fakeTarget("DIV", { contentEditable: true }))).toBe(true);
    expect(isTypingTarget(fakeTarget("DIV"))).toBe(false);
  });

  it("空格不抢焦点按钮（避免暂停与再点一次同时发生）", () => {
    expect(isActivatableTarget(fakeTarget("BUTTON"))).toBe(true);
    expect(isActivatableTarget(fakeTarget("DIV", { role: "button" }))).toBe(true);
    expect(shortcutActionFor({ key: " ", target: fakeTarget("BUTTON") })).toBeNull();
    // 数字键与 R 不受影响。
    expect(shortcutActionFor({ key: "2", target: fakeTarget("BUTTON") })).toEqual({ type: "openDomain", index: 1 });
  });

  it("带 Ctrl / Meta / Alt 或已被处理的按键不拦", () => {
    expect(shortcutActionFor(key({ key: "r", ctrlKey: true }))).toBeNull();
    expect(shortcutActionFor(key({ key: "1", metaKey: true }))).toBeNull();
    expect(shortcutActionFor(key({ key: " ", altKey: true }))).toBeNull();
    expect(shortcutActionFor(key({ key: "Escape", defaultPrevented: true }))).toBeNull();
  });

  it("说明文案与实现同源（设置窗 / 帮助用同一份）", () => {
    expect(SHORTCUT_HELP.length).toBeGreaterThanOrEqual(4);
    expect(SHORTCUT_HELP.map((r) => r.keys).join("|")).toContain("空格");
  });
});

/* ------------------------------------------------------------------ */
/* 家族编年史                                                          */
/* ------------------------------------------------------------------ */

describe("V2.1 家族编年史（只读，不新增存档字段）", () => {
  function chronicleSave(): SaveData {
    const data = newSave();
    const founder = addMember(data, { xing: "王", ming: "启", sex: 1, age: 60, jinjie: 5, tabId: 1, death: 0 });
    const heir = addMember(data, { xing: "王", ming: "承", sex: 1, age: 30, jinjie: 9, tabId: 2, parent1: founder, death: 0 });
    data.roleInfo1.objs[String(founder)].child = [heir];
    data.shijiaInfo.jzId = founder;
    data.shijiaInfo.firstId = founder;
    // 生平记录：sp1-年龄-原境界-新境界、sp7/sp8-年龄-对手家族 id
    appendLifeRecord(data, founder, [1, 40, 4, 5]);
    appendLifeRecord(data, heir, [7, 26, 1]);
    appendLifeRecord(data, heir, [8, 28, 2]);
    return data;
  }

  it("立族与规模取自现有存档", () => {
    const view = buildChronicle(chronicleSave(), depsWith(7));
    expect(view.founderName).toContain("王启");
    expect(view.alive).toBeGreaterThanOrEqual(2);
    expect(view.generations).toBeGreaterThanOrEqual(2);
    expect(view.milestones.some((m) => m.key === "totem")).toBe(true);
    expect(view.milestones.some((m) => m.key === "title")).toBe(true);
  });

  it("历代达到过的境界：突破记录优先，当前境界兜底", () => {
    const data = chronicleSave();
    const realms = chronicleRealms(data, defaultGameConfig);
    const ids = realms.map((r) => r.realmId);
    expect(ids).toContain(5);
    expect(ids).toContain(9);
    // 升序稳定输出
    expect([...ids].sort((a, b) => a - b)).toEqual(ids);
    const five = realms.find((r) => r.realmId === 5);
    expect(five?.by.join("")).toContain("王启");
  });

  it("对外征伐：sp7 收服、sp8 剿灭", () => {
    const data = chronicleSave();
    const conquests = chronicleConquests(data, defaultGameConfig);
    expect(conquests.map((c) => c.kind)).toEqual(["收服", "剿灭"]);
    for (const c of conquests) {
      expect(c.by).toContain("王承");
      expect(c.clan.length).toBeGreaterThan(0);
    }
  });

  it("编年史不改存档：读前读后 JSON 一致", () => {
    const data = chronicleSave();
    const before = JSON.stringify(data);
    buildChronicle(data, depsWith(7));
    chronicleRealms(data, defaultGameConfig);
    chronicleConquests(data, defaultGameConfig);
    expect(JSON.stringify(data)).toBe(before);
  });
});
