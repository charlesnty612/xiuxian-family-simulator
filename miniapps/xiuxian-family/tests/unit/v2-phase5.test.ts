// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { act, createElement, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import type { ApplyEventResult, EventPacket } from "../../src/core/events/types.js";
import type { SaveData } from "../../src/core/types.js";
import {
  AUTO_PICK_MAX_STEPS,
  autoChoiceId,
  autoLeaveOptionId,
  autoPickFeedItem,
  blockedByGuide,
  guideGroupDone,
  highestTierChoiceId,
  isDeclineOption,
  openingGuideSettled,
  optionTierOf,
  packetOpensWindow,
  runAutoPick,
  shouldAutoPick,
} from "../../src/ui/shell/autoPick.js";
import { readUiPrefs, resetUiPrefsCacheForTest, UI_PREFS_KEY, updateUiPrefs } from "../../src/ui/shell/uiPrefs.js";
import { EventPopupView } from "../../src/ui/windows/EventWindow.js";
import { triggerEventBackdrop } from "../../src/ui/windows/events/eventBackdrop.js";
import { EventFeed } from "../../src/ui/shell/EventFeed.js";
import { WindowLayer, focusablesWithin } from "../../src/ui/shell/WindowLayer.js";
import { clearFeed, pushFeed } from "../../src/ui/shell/feedStore.js";
import type { WindowContext, WindowDescriptor, WindowInstance } from "../../src/ui/shell/types.js";
import { closeAnchorFor } from "../../src/ui/guide/closeAnchors.js";
import { addMember, newSave } from "./fixture-helpers.js";

/**
 * V2.2 事件自动选择 + 底栏可读性改动的口径测试。
 *
 * 自动选择只做两件事：按固定规则挑选项、把多步链跑完；结算一律交回会话注入的 onApply。
 * 所以这里用假的 apply 驱动纯函数，另用 jsdom 真渲染一次事件窗，验「开关开启即结算本次」。
 */

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function packetOf(payload: Record<string, unknown>, extra: Partial<EventPacket> = {}): EventPacket {
  return { type: 9, roleIds: [7], payload: payload as unknown as EventPacket["payload"], ...extra };
}

function choicePacket(options: Array<Record<string, unknown>>, extra: Record<string, unknown> = {}): EventPacket {
  return packetOf({ title: "切磋邀约", body: "族中晚辈请你指点。", requiresPlayerChoice: true, options, ...extra });
}

function result(packet: EventPacket, over: Partial<ApplyEventResult> = {}): ApplyEventResult {
  return { ok: true, text: "已结算。", packet, wrote: true, ...over };
}

function settledSave(): SaveData {
  const data = newSave();
  addMember(data, { id: 7, xing: "龙", ming: "知岐" });
  // 只收口「组1 开局 + 组2 缘分 + 组4 孕育」——组3/5/6 是窗口按钮引导，未触发时进度就是 0，
  // 不应拖住自动选择（这条正是本文件的回归重点）。
  data.config.guideId = 1000;
  data.yindao.yindao2 = 99;
  data.yindao.yindao4 = 99;
  return data;
}

beforeEach(() => {
  resetUiPrefsCacheForTest();
  try { globalThis.localStorage?.clear(); } catch { /* 无 localStorage 也照常跑纯函数用例 */ }
});

describe("autoChoiceId：选择规则", () => {
  it("自动型包（requiresPlayerChoice=false）与无选项包不参与自动选择", () => {
    expect(autoChoiceId(packetOf({ title: "日常", body: "", requiresPlayerChoice: false, options: [{ id: "a", label: "甲" }] }))).toBeNull();
    expect(autoChoiceId(packetOf({ title: "日常", body: "", requiresPlayerChoice: true, options: [] }))).toBeNull();
    expect(autoChoiceId(null)).toBeNull();
  });

  it("取第一个「可点且非婉拒」的选项，跳过禁用与婉拒档", () => {
    const packet = choicePacket([
      { id: "x:1", label: "苦修", disabled: true },
      { id: "x:2", label: "不予理会", applySpec: { decline: true } },
      { id: "x:3", label: "收下好意" },
    ]);
    expect(autoChoiceId(packet)).toBe("x:3");
  });

  it("全是婉拒档时仍取第一个可点项（开着自动选择就是不想被问）", () => {
    const packet = choicePacket([
      { id: "y:1", label: "此事暂缓", applySpec: { decline: true } },
      { id: "y:2", label: "不予理会", applySpec: { decline: true } },
    ]);
    expect(autoChoiceId(packet)).toBe("y:1");
  });

  it("全部禁用时交回弹窗（null）", () => {
    const packet = choicePacket([{ id: "z:1", label: "甲", disabled: true }, { id: "z:2", label: "乙", disabled: true }]);
    expect(autoChoiceId(packet)).toBeNull();
  });

  it("缘分相遇包按 details.correct 选正确答案，而不是盲选第一项", () => {
    const packet = choicePacket(
      [{ id: "meet:1", label: "甲" }, { id: "meet:2", label: "乙" }],
      { details: { correct: 2 } },
    );
    expect(autoChoiceId(packet)).toBe("meet:2");
  });

  it("isDeclineOption 只认 applySpec.decline === true", () => {
    expect(isDeclineOption({ id: "a", applySpec: { decline: true } })).toBe(true);
    expect(isDeclineOption({ id: "a", applySpec: { decline: 1 } })).toBe(false);
    expect(isDeclineOption({ id: "a" })).toBe(false);
  });

  it("带 autoLeave 的离店档优先于商品与正确答案；无标记/禁用时完全回退旧规则", () => {
    const bought = choicePacket([
      { id: "trade:1", label: "买下甲" },
      { id: "trade:2", label: "买下乙" },
      { id: "decline", label: "离开摊位", applySpec: { decline: true, autoLeave: true } },
    ]);
    expect(autoChoiceId(bought)).toBe("decline");
    expect(autoLeaveOptionId(bought)).toBe("decline");
    const withCorrect = choicePacket(
      [
        { id: "meet:1", label: "甲" },
        { id: "meet:2", label: "乙" },
        { id: "decline", label: "离开摊位", applySpec: { decline: true, autoLeave: true } },
      ],
      { details: { correct: 2 } },
    );
    expect(autoChoiceId(withCorrect)).toBe("decline");
    const legacy = choicePacket([
      { id: "trade:1", label: "买下甲" },
      { id: "decline", label: "离开摊位", applySpec: { decline: true } },
    ]);
    expect(autoChoiceId(legacy)).toBe("trade:1");
    expect(autoLeaveOptionId(legacy)).toBeNull();
    const disabledLeave = choicePacket([
      { id: "trade:1", label: "买下甲" },
      { id: "decline", label: "离开摊位", disabled: true, applySpec: { decline: true, autoLeave: true } },
    ]);
    expect(autoLeaveOptionId(disabledLeave)).toBeNull();
    expect(autoChoiceId(disabledLeave)).toBe("trade:1");
    expect(autoLeaveOptionId(null)).toBeNull();
  });
});

describe("autoChoiceId：记住档位与资源不足降级", () => {
  it("记住用户上次手动选择的档位：优先选同一档", () => {
    const packet = choicePacket([
      { id: "t:1", label: "第一档" },
      { id: "t:2", label: "第二档" },
      { id: "t:3", label: "第三档" },
      { id: "decline", label: "不予理会", applySpec: { decline: true } },
    ]);
    expect(autoChoiceId(packet)).toBe("t:1");
    expect(autoChoiceId(packet, { preferredTier: 2 })).toBe("t:2");
    expect(autoChoiceId(packet, { preferredTier: 3 })).toBe("t:3");
  });

  it("记住的档位被禁用（资源不足）时降级到下一个可用档位，末档不可用绕回前面", () => {
    const firstLocked = choicePacket([
      { id: "a:1", label: "第一档（资源不足）", disabled: true },
      { id: "a:2", label: "第二档" },
      { id: "a:3", label: "第三档" },
    ]);
    expect(autoChoiceId(firstLocked, { preferredTier: 1 })).toBe("a:2");
    const midLocked = choicePacket([
      { id: "b:1", label: "第一档" },
      { id: "b:2", label: "第二档（资源不足）", disabled: true },
      { id: "b:3", label: "第三档" },
    ]);
    expect(autoChoiceId(midLocked, { preferredTier: 2 })).toBe("b:3");
    const lastLocked = choicePacket([
      { id: "c:1", label: "免费档" },
      { id: "c:2", label: "付费档（资源不足）", disabled: true },
    ]);
    expect(autoChoiceId(lastLocked, { preferredTier: 2 })).toBe("c:1");
    // 档位编号含禁用位置：全是禁用非婉拒档时回落到可点的婉拒档
    const allTierLocked = choicePacket([
      { id: "d:1", label: "甲", disabled: true },
      { id: "d:2", label: "乙", disabled: true },
      { id: "decline", label: "暂缓", applySpec: { decline: true } },
    ]);
    expect(autoChoiceId(allTierLocked, { preferredTier: 2 })).toBe("decline");
  });

  it("optionTierOf：非婉拒档按出现顺序编 1 起；婉拒档/只有一档返回 null", () => {
    const packet = choicePacket([
      { id: "t:1", label: "甲" },
      { id: "t:2", label: "乙", disabled: true },
      { id: "decline", label: "离开", applySpec: { decline: true } },
    ]);
    expect(optionTierOf(packet, "t:1")).toBe(1);
    expect(optionTierOf(packet, "t:2")).toBe(2);
    expect(optionTierOf(packet, "decline")).toBeNull();
    expect(optionTierOf(packet, "missing")).toBeNull();
    const single = choicePacket([{ id: "only", label: "唯一" }, { id: "decline", label: "离开", applySpec: { decline: true } }]);
    expect(optionTierOf(single, "only")).toBeNull();
  });

  it("runAutoPick 把记住的档位带进每一步（多步链一致）", () => {
    const step2 = choicePacket([
      { id: "wed:1", label: "简办" },
      { id: "wed:2", label: "大宴宾朋" },
    ]);
    const first = choicePacket([
      { id: "meet:1", label: "甲" },
      { id: "meet:2", label: "乙" },
    ]);
    const calls: string[] = [];
    const outcome = runAutoPick(first, (pkt, optionId) => {
      calls.push(optionId);
      if (optionId === "meet:2") return { ok: true, text: "", packet: step2, next: true };
      return result(pkt, { text: "婚礼已成。" });
    }, { preferredTier: 2 });
    expect(calls).toEqual(["meet:2", "wed:2"]);
    expect(outcome.ok).toBe(true);
  });
});

describe("highestTierChoiceId：点空白处按最高档", () => {
  it("有消耗档时取可用档里消耗最高的一档，跳过禁用档与婉拒档", () => {
    const pkt = choicePacket([
      { id: "guard:normal", label: "接受守护之力" },
      { id: "guard:pay5", label: "耗神源参悟（五倍）", cost: [{ type: 4, amount: 5 }] },
      { id: "decline", label: "暂缓", applySpec: { decline: true } },
    ]);
    expect(highestTierChoiceId(pkt)).toBe("guard:pay5");
    const lowWealth = choicePacket([
      { id: "w:1", label: "小宴", cost: [{ type: 1, amount: 100 }] },
      { id: "w:2", label: "大宴", cost: [{ type: 1, amount: 1000 }] },
      { id: "w:3", label: "顶宴", cost: [{ type: 1, amount: 5000 }], disabled: true, disabledReason: "灵石不足" },
    ]);
    expect(highestTierChoiceId(lowWealth)).toBe("w:2");
  });

  it("全是免费档时取第一个非婉拒可点档（最优项排在前面）；无档位/只剩婉拒返回 null", () => {
    const free = choicePacket([
      { id: "body:2", label: "灵根大进" },
      { id: "body:1", label: "灵根小进" },
    ]);
    expect(highestTierChoiceId(free)).toBe("body:2");
    const disabledFirst = choicePacket([
      { id: "x:1", label: "甲", disabled: true },
      { id: "x:2", label: "乙" },
    ]);
    expect(highestTierChoiceId(disabledFirst)).toBe("x:2");
    expect(highestTierChoiceId(choicePacket([{ id: "decline", label: "暂缓", applySpec: { decline: true } }]))).toBeNull();
    expect(highestTierChoiceId(packetOf({ title: "播报", body: "", requiresPlayerChoice: false, options: [{ id: "a", label: "甲" }] }))).toBeNull();
    expect(highestTierChoiceId(null)).toBeNull();
  });
});

describe("shouldAutoPick / 引导门禁：生效范围", () => {
  const packet = choicePacket([{ id: "a:1", label: "收下" }]);

  it("偏好关闭或开局引导未走完时不自动选", () => {
    const data = settledSave();
    expect(shouldAutoPick(packet, { enabled: false, data })).toBe(false);

    const opening = settledSave();
    opening.config.guideId = 999;
    expect(shouldAutoPick(packet, { enabled: true, data: opening })).toBe(false);
    expect(shouldAutoPick(packet, { enabled: true, data })).toBe(true);
  });

  it("直开窗包与无可选项包不自动选", () => {
    const data = settledSave();
    const own = choicePacket([{ id: "a:1", label: "收下" }], { openWindow: "baowu.shenwu" });
    expect(packetOpensWindow(own)).toBe(true);
    expect(shouldAutoPick(own, { enabled: true, data })).toBe(false);
    expect(shouldAutoPick(packetOf({ title: "闲话", body: "", requiresPlayerChoice: true, options: [] }), { enabled: true, data })).toBe(false);
  });

  it("组3/5/6 的进度（未触发＝0）不拖住自动选择", () => {
    const data = settledSave();
    expect(data.yindao.yindao3).toBe(0);
    expect(data.yindao.yindao5).toBe(0);
    expect(data.yindao.yindao6).toBe(0);
    expect(guideGroupDone(data, "yindao5")).toBe(false);
    expect(blockedByGuide(packet, data)).toBe(false);
  });

  it("组2 未收口时缘分（type 1）交给玩家，收口后放行", () => {
    const data = settledSave();
    const meet = packetOf({ title: "缘分", body: "", requiresPlayerChoice: true, options: [{ id: "meet:1", label: "结识" }] }, { type: 1 });
    expect(blockedByGuide(meet, data)).toBe(false);

    const pending = settledSave();
    pending.yindao.yindao2 = 1;
    expect(blockedByGuide(meet, pending)).toBe(true);
    expect(shouldAutoPick(meet, { enabled: true, data: pending })).toBe(false);
  });

  it("组4 未收口时孕育（type 3）交给玩家，且只受组4 影响", () => {
    const child = packetOf({ title: "孕育", body: "", requiresPlayerChoice: true, options: [{ id: "child:1", label: "顺其自然" }] }, { type: 3 });
    expect(blockedByGuide(child, settledSave())).toBe(false);

    const pending = settledSave();
    pending.yindao.yindao4 = 0;
    expect(blockedByGuide(child, pending)).toBe(true);

    const otherGroup = settledSave();
    otherGroup.yindao.yindao3 = 1;
    otherGroup.yindao.yindao5 = 1;
    expect(blockedByGuide(child, otherGroup)).toBe(false);
  });

  it("openingGuideSettled / guideGroupDone 对脏输入 fail-closed", () => {
    expect(openingGuideSettled(null)).toBe(false);
    expect(openingGuideSettled({})).toBe(false);
    expect(guideGroupDone(null, "yindao2")).toBe(false);
    expect(guideGroupDone({ yindao: { yindao2: "99" } }, "yindao2")).toBe(true);
    expect(blockedByGuide(packet, null)).toBe(true);
  });
});

describe("runAutoPick：结算与回退", () => {
  it("单步事件选完即落定，返回选中档位与结果文案", () => {
    const packet = choicePacket([{ id: "a:1", label: "收下好意" }, { id: "a:2", label: "不予理会", applySpec: { decline: true } }]);
    const calls: string[] = [];
    const outcome = runAutoPick(packet, (pkt, optionId) => {
      calls.push(optionId);
      return result(pkt, { text: "双方各得 3 次月修。" });
    });
    expect(calls).toEqual(["a:1"]);
    expect(outcome.ok).toBe(true);
    expect(outcome.steps).toBe(1);
    expect(outcome.optionLabels).toEqual(["收下好意"]);
    expect(outcome.text).toBe("双方各得 3 次月修。");
  });

  it("多步链（相遇→婚礼）按规则一路推进，直到下一步没有选项", () => {
    const step2 = choicePacket([{ id: "wed:3", label: "大宴宾朋" }]);
    const packet = choicePacket([{ id: "meet:1", label: "结识" }]);
    const calls: string[] = [];
    const outcome = runAutoPick(packet, (pkt, optionId) => {
      calls.push(optionId);
      if (optionId === "meet:1") return { ok: true, text: "", packet: step2, next: true };
      return result(pkt, { text: "婚礼已成。" });
    });
    expect(calls).toEqual(["meet:1", "wed:3"]);
    expect(outcome.ok).toBe(true);
    expect(outcome.text).toBe("婚礼已成。");
  });

  it("中间步带 wrote:false + next:true 时仍继续推进（多步事件中间步本就不落盘）", () => {
    const stepEnd = choicePacket([{ id: "wed:3", label: "大宴宾朋" }]);
    const packet = choicePacket([{ id: "meet:1", label: "结识" }]);
    const calls: string[] = [];
    const outcome = runAutoPick(packet, (pkt, optionId) => {
      calls.push(optionId);
      if (optionId === "meet:1") return { ok: true, text: "", packet: stepEnd, next: true, wrote: false };
      return result(pkt, { text: "婚礼已成。" });
    });
    expect(calls).toEqual(["meet:1", "wed:3"]);
    expect(outcome.ok).toBe(true);
    expect(outcome.steps).toBe(2);
  });

  it("末步没落定：停下，并把「停下来的那一屏」交回弹窗（不是首包）", () => {
    const stepEnd = choicePacket([{ id: "wed:1", label: "简办" }]);
    const packet = choicePacket([{ id: "meet:1", label: "结识" }]);
    const outcome = runAutoPick(packet, (pkt, optionId) =>
      optionId === "meet:1"
        ? { ok: true, text: "", packet: stepEnd, next: true }
        : { ok: false, text: "仙晶不足。", packet: pkt, wrote: false });
    expect(outcome.ok).toBe(false);
    expect(outcome.steps).toBe(2);
    expect(outcome.packet).toBe(stepEnd);
    expect(outcome.text).toBe("仙晶不足。");
  });

  it("没写盘（资源不足 / 幂等闸未登记）就不算落定，交回弹窗", () => {
    const packet = choicePacket([{ id: "a:1", label: "买下" }]);
    const outcome = runAutoPick(packet, (pkt) => ({ ok: false, text: "灵石不足。", packet: pkt, wrote: false }));
    expect(outcome.ok).toBe(false);
    expect(outcome.failed).toBe(false);
    expect(outcome.text).toBe("灵石不足。");
  });

  it("结算器抛错时带回异常，由宿主回退到弹窗", () => {
    const packet = choicePacket([{ id: "a:1", label: "买下" }]);
    const boom = new Error("表外行");
    const outcome = runAutoPick(packet, () => { throw boom; });
    expect(outcome.ok).toBe(false);
    expect(outcome.failed).toBe(true);
    expect(outcome.error).toBe(boom);
  });

  it("步数上限只防自循环：到上限仍要推进时不算落定", () => {
    let i = 0;
    const loop = (): EventPacket => choicePacket([{ id: "loop:" + (i += 1), label: "继续" }]);
    const outcome = runAutoPick(loop(), () => ({ ok: true, text: "", packet: loop(), next: true }), { maxSteps: 3 });
    expect(outcome.ok).toBe(false);
    expect(outcome.steps).toBe(3);
    expect(AUTO_PICK_MAX_STEPS).toBeGreaterThanOrEqual(3);
  });

  it("没有任何可选选项时零步返回", () => {
    const outcome = runAutoPick(packetOf({ title: "播报", body: "", requiresPlayerChoice: false, options: [] }), () => {
      throw new Error("不该被调用");
    });
    expect(outcome.ok).toBe(false);
    expect(outcome.steps).toBe(0);
  });

  it("奇物商人逐件链：autoLeave 让自动选择买 1 件后离开，共 2 步", () => {
    const initial = packetOf({
      title: "奇物商人",
      body: "可逐件选购。",
      requiresPlayerChoice: true,
      options: [
        { id: "trade:1", label: "买下「甲」×1" },
        { id: "trade:2", label: "买下「乙」×1" },
        { id: "decline", label: "离开摊位", applySpec: { decline: true } },
      ],
    });
    const afterBuy = packetOf({
      title: "奇物商人",
      body: "可逐件选购。",
      requiresPlayerChoice: true,
      details: { boughtTradeIds: [1] },
      options: [
        { id: "trade:2", label: "买下「乙」×1" },
        { id: "decline", label: "离开摊位", applySpec: { decline: true, autoLeave: true } },
      ],
    });
    const calls: string[] = [];
    const outcome = runAutoPick(initial, (pkt, optionId) => {
      calls.push(optionId);
      if (optionId === "trade:1") return { ok: true, text: "购得「甲」×1，已入库存。", packet: afterBuy, next: true };
      if (optionId === "decline") return { ok: true, text: "已购 1 种奇物，离开摊位。", packet: pkt, wrote: true };
      throw new Error("不应选到 " + optionId);
    });
    expect(calls).toEqual(["trade:1", "decline"]);
    expect(outcome.ok).toBe(true);
    expect(outcome.steps).toBe(2);
    expect(outcome.optionIds).toEqual(["trade:1", "decline"]);
    expect(outcome.optionLabels).toEqual(["买下「甲」×1", "离开摊位"]);
    expect(outcome.text).toBe("已购 1 种奇物，离开摊位。");
    const feed = autoPickFeedItem(initial, outcome, { year: 3, month: 4, day: 1 });
    expect(feed?.text).toBe("自动选择·奇物商人（离开摊位）：已购 1 种奇物，离开摊位。");
  });
});

describe("autoPickFeedItem：动态流文案", () => {
  it("写出「自动选择·标题（档位）：结果」并关联涉事族人", () => {
    const packet = choicePacket([{ id: "a:1", label: "收下好意" }]);
    const item = autoPickFeedItem(packet, { text: "双方各得 3 次月修。\n另有一条", optionLabels: ["收下好意"] }, { year: 5, month: 12, day: 3 });
    expect(item).not.toBeNull();
    expect(item?.text).toBe("自动选择·切磋邀约（收下好意）：双方各得 3 次月修。");
    expect(item?.roleId).toBe(7);
    expect(item?.windowId).toBe("roster.memberDetail");
    expect(item?.year).toBe(5);
    expect(item?.month).toBe(12);
    expect(item?.day).toBe(3);
  });

  it("没有标题时不写空行", () => {
    const packet = packetOf({ title: "  ", body: "", requiresPlayerChoice: true, options: [{ id: "a:1", label: "甲" }] });
    expect(autoPickFeedItem(packet, { text: "已结算。", optionLabels: ["甲"] }, { year: 1, month: 1, day: 1 })).toBeNull();
  });
});


describe("V2.2 主屏排版与键盘可达性（jsdom 真渲染）", () => {
  function render(element: ReactElement): { host: HTMLElement; root: ReturnType<typeof createRoot> } {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    act(() => {
      root.render(element);
    });
    return { host, root };
  }

  it("「收菜」挂在动态流的 extra 槽里：有动态时排在动态行上方，不被盖住", () => {
    clearFeed();
    const data = settledSave();
    void data;
    pushFeed({ kind: "event", tone: "ink", text: "甲：测试动态", year: 1, month: 1, day: 1 });
    const float = createElement("button", { type: "button", "data-testid": "todo-float" }, "收菜");
    const { host, root } = render(createElement(EventFeed, { onOpen: () => {}, extra: float }));
    try {
      const feed = host.querySelector('[data-testid="event-feed"]') as HTMLElement;
      const extra = feed.querySelector(".wx-shell-feed-extra") as HTMLElement | null;
      const list = feed.querySelector(".wx-shell-feed-list") as HTMLElement | null;
      expect(extra).not.toBeNull();
      expect(extra?.querySelector('[data-testid="todo-float"]')).not.toBeNull();
      // 顺序：extra 在动态列表之前（同一纵向流里先浮标、后动态行）。
      expect(list).not.toBeNull();
      expect(extra!.compareDocumentPosition(list!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    } finally {
      act(() => root.unmount());
      host.remove();
      clearFeed();
    }
  });

  it("空态也保留 extra（没有动态时浮标仍贴在家谱右下角）", () => {
    clearFeed();
    const float = createElement("button", { type: "button", "data-testid": "todo-float" }, "收菜");
    const { host, root } = render(createElement(EventFeed, { onOpen: () => {}, extra: float }));
    try {
      expect(host.querySelector('[data-testid="event-feed"]')?.getAttribute("data-empty")).toBe("true");
      expect(host.querySelector('[data-testid="todo-float"]')).not.toBeNull();
      expect(host.querySelector(".wx-shell-feed-list")).toBeNull();
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("弹窗打开把焦点送进窗内，Tab 在窗内循环", () => {
    const descriptor: WindowDescriptor = {
      id: "t.demo",
      title: "测试窗",
      layer: "window",
      render: () => createElement("div", null,
        createElement("button", { type: "button", "data-testid": "t-a" }, "甲"),
        createElement("button", { type: "button", "data-testid": "t-b" }, "乙"),
      ),
    };
    const stack: WindowInstance[] = [{ instanceId: 7, descriptorId: "t.demo", payload: undefined }];
    const ctx = {
      data: settledSave(),
      mutate: () => {},
      close: () => {},
      open: () => {},
      payload: undefined,
      refresh: () => {},
    } as unknown as WindowContext;
    const { host, root } = render(
      createElement(WindowLayer, {
        stack,
        descriptorsById: new Map([["t.demo", descriptor]]),
        ctxFor: () => ctx,
      }),
    );
    try {
      const win = host.querySelector('[data-instance="7"]') as HTMLElement;
      const first = win.querySelector('[data-testid="t-a"]') as HTMLElement;
      const last = win.querySelector('[data-testid="t-b"]') as HTMLElement;
      const close = win.querySelector('[data-testid="window-close-t.demo"]') as HTMLElement;
      const items = focusablesWithin(win);
      // DOM 顺序：标题条关闭钮在正文之前，所以它是循环里的第一个。
      expect(items.map((el) => el.getAttribute("data-testid"))).toEqual(["window-close-t.demo", "t-a", "t-b"]);
      // 第 40 批：开窗后焦点落窗口容器本身，不压在标题条 `?` / 关闭钮上——
      // 空格是全局暂停键，落在按钮上会误激活（开帮助 / 直接关窗）。
      expect(document.activeElement).toBe(win);

      // 容器上按 Tab：进入第一个控件（关闭钮）。
      const fromWinTab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
      act(() => {
        window.dispatchEvent(fromWinTab);
      });
      expect(fromWinTab.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(close);

      // 容器上按 Shift+Tab：回最后一个控件。
      win.focus();
      const fromWinShiftTab = new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true });
      act(() => {
        window.dispatchEvent(fromWinShiftTab);
      });
      expect(fromWinShiftTab.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(last);

      // 最后一个元素按 Tab：回到第一个。
      last.focus();
      act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
      });
      expect(document.activeElement).toBe(close);

      // 第一个元素按 Shift+Tab：跳最后一个。
      act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true }));
      });
      expect(document.activeElement).toBe(last);

      // 中间元素不该被拦（保持浏览器默认行为，不 preventDefault）。
      first.focus();
      const mid = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
      act(() => {
        window.dispatchEvent(mid);
      });
      expect(mid.defaultPrevented).toBe(false);
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("标题条带 `?` 帮助钮时开窗焦点仍落容器，Tab 先进帮助钮再进关闭钮", () => {
    const descriptor: WindowDescriptor = {
      id: "t.demo",
      title: "测试窗",
      layer: "window",
      render: () => createElement("div", null,
        createElement("button", { type: "button", "data-testid": "t-a" }, "甲"),
        createElement("button", { type: "button", "data-testid": "t-b" }, "乙"),
      ),
    };
    const stack: WindowInstance[] = [{ instanceId: 8, descriptorId: "t.demo", payload: undefined }];
    const ctx = {
      data: settledSave(),
      mutate: () => {},
      close: () => {},
      open: () => {},
      payload: undefined,
      refresh: () => {},
    } as unknown as WindowContext;
    const { host, root } = render(
      createElement(WindowLayer, {
        stack,
        descriptorsById: new Map([["t.demo", descriptor]]),
        ctxFor: () => ctx,
        titleExtra: () => createElement("button", { type: "button", "data-testid": "t-help", "aria-label": "玩法说明" }, "?"),
      }),
    );
    try {
      const win = host.querySelector('[data-instance="8"]') as HTMLElement;
      const help = win.querySelector('[data-testid="t-help"]') as HTMLElement;
      const close = win.querySelector('[data-testid="window-close-t.demo"]') as HTMLElement;
      // 开窗焦点落容器，而不是 `?` 帮助钮：空格是全局暂停键，不能被按钮吃掉。
      expect(document.activeElement).toBe(win);
      expect(document.activeElement).not.toBe(help);

      // 容器上按 Tab：进第一个控件＝帮助钮（标题条顺序：帮助钮在关闭钮之前）。
      const firstTab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
      act(() => {
        window.dispatchEvent(firstTab);
      });
      expect(firstTab.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(help);
      expect(focusablesWithin(win).map((el) => el.getAttribute("data-testid"))).toEqual([
        "t-help",
        "window-close-t.demo",
        "t-a",
        "t-b",
      ]);

      // 帮助钮是中间元素：Tab 不拦，浏览器默认焦点挪到下一个控件＝关闭钮。
      const secondTab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
      act(() => {
        window.dispatchEvent(secondTab);
      });
      expect(secondTab.defaultPrevented).toBe(false);
      // jsdom 不实现原生 Tab 导航：按浏览器默认顺序手动补一步，确认下一个确是关闭钮。
      close.focus();
      expect(document.activeElement).toBe(close);
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });
});
describe("uiPrefs.autoPickEvents", () => {
  it("默认关闭，写入后可从 localStorage 读回", () => {
    expect(readUiPrefs().autoPickEvents).toBe(false);
    updateUiPrefs({ autoPickEvents: true });
    expect(readUiPrefs().autoPickEvents).toBe(true);
    const raw = globalThis.localStorage.getItem(UI_PREFS_KEY) ?? "";
    expect(JSON.parse(raw).autoPickEvents).toBe(true);
    // 缓存清掉后从 localStorage 重新解析，仍为 true（跨会话保持）。
    resetUiPrefsCacheForTest();
    expect(readUiPrefs().autoPickEvents).toBe(true);
  });

  it("非布尔值一律回落 false（脏存档不放大行为）", () => {
    globalThis.localStorage.setItem(UI_PREFS_KEY, JSON.stringify({ autoPickEvents: "yes" }));
    resetUiPrefsCacheForTest();
    expect(readUiPrefs().autoPickEvents).toBe(false);
  });
});

describe("uiPrefs.autoPickTier", () => {
  it("默认第 1 档；写入后跨缓存读回；非法值回落 1", () => {
    expect(readUiPrefs().autoPickTier).toBe(1);
    updateUiPrefs({ autoPickTier: 2 });
    expect(readUiPrefs().autoPickTier).toBe(2);
    resetUiPrefsCacheForTest();
    expect(readUiPrefs().autoPickTier).toBe(2);
    for (const bad of ["2", 0, -1, null, {}]) {
      globalThis.localStorage.setItem(UI_PREFS_KEY, JSON.stringify({ autoPickTier: bad }));
      resetUiPrefsCacheForTest();
      expect(readUiPrefs().autoPickTier).toBe(1);
    }
    globalThis.localStorage.setItem(UI_PREFS_KEY, JSON.stringify({ autoPickTier: 2.9 }));
    resetUiPrefsCacheForTest();
    expect(readUiPrefs().autoPickTier).toBe(2);
  });
});

describe("事件窗手动选档写入偏好（jsdom 真渲染）", () => {
  it("点第二个非婉拒档后 autoPickTier 记为 2", () => {
    const data = settledSave();
    const packet = choicePacket([
      { id: "p:1", label: "第一档" },
      { id: "p:2", label: "第二档" },
      { id: "decline", label: "暂缓", applySpec: { decline: true } },
    ], {
      onApply: (pkt: EventPacket) => result(pkt, { text: "已按第二档结算。" }),
    });
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const ctx = {
      data, mutate: (fn: () => void) => fn(), close: () => {}, open: () => {},
      payload: packet, refresh: () => {}, guideAction: () => {},
    } as unknown as WindowContext;
    try {
      act(() => { root.render(createElement(EventPopupView, { ctx })); });
      const btn = host.querySelector('[data-testid="event-option-p:2"]') as HTMLButtonElement | null;
      expect(btn).not.toBeNull();
      act(() => { btn!.click(); });
      expect(readUiPrefs().autoPickTier).toBe(2);
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });
});

describe("事件弹窗：点旁边空白处关闭（jsdom 真渲染）", () => {
  it("点 backdrop 空白处关闭弹窗；点卡片内部不误关", () => {
    const data = settledSave();
    const descriptors: WindowDescriptor[] = [{
      id: "events.popup", title: "事件", layer: "popup", modal: true,
      render: () => createElement("div", { "data-testid": "popup-body" }, "BODY"),
    }];
    const byId = new Map(descriptors.map((d) => [d.id, d]));
    const stack: WindowInstance[] = [{ instanceId: 1, descriptorId: "events.popup", payload: undefined }];
    let closed = 0;
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    try {
      act(() => {
        root.render(createElement(WindowLayer, {
          stack, descriptorsById: byId,
          ctxFor: () => ({
            data, mutate: (fn: () => void) => fn(), close: () => { closed += 1; }, open: () => {},
            payload: undefined, refresh: () => {},
          } as unknown as WindowContext),
        }));
      });
      const body = host.querySelector('[data-testid="popup-body"]') as HTMLElement | null;
      expect(body).not.toBeNull();
      act(() => { body!.click(); });
      expect(closed).toBe(0);
      const backdrop = host.querySelector('[data-testid="window-backdrop-events.popup"]') as HTMLElement | null;
      expect(backdrop).not.toBeNull();
      act(() => { backdrop!.click(); });
      expect(closed).toBe(1);
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });
});

describe("事件弹窗：点窗外空白处按最高档结算（jsdom 真渲染）", () => {
  it("点 backdrop 空白处选中消耗最高的可用档；点卡片内部不触发", () => {
    const data = settledSave();
    const calls: string[] = [];
    const packet = choicePacket([
      { id: "c:1", label: "小档", cost: [{ type: 1, amount: 10 }] },
      { id: "c:2", label: "大档", cost: [{ type: 1, amount: 100 }] },
      { id: "c:3", label: "顶档（资源不足）", cost: [{ type: 1, amount: 1000 }], disabled: true, disabledReason: "灵石不足" },
      { id: "decline", label: "暂缓", applySpec: { decline: true } },
    ], {
      onApply: (pkt: EventPacket, optionId: string) => {
        calls.push(optionId);
        return result(pkt, { text: "已结算。" });
      },
    });
    const descriptors: WindowDescriptor[] = [{
      id: "events.popup", title: "事件", layer: "popup", modal: true,
      render: (ctx) => createElement(EventPopupView, { ctx }),
    }];
    const byId = new Map(descriptors.map((d) => [d.id, d]));
    const stack: WindowInstance[] = [{ instanceId: 1, descriptorId: "events.popup", payload: packet }];
    let closed = 0;
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    try {
      act(() => {
        root.render(createElement(WindowLayer, {
          stack, descriptorsById: byId,
          ctxFor: (inst) => ({
            data, mutate: (fn: () => void) => fn(), close: () => { closed += 1; }, open: () => {},
            payload: inst.payload, refresh: () => {},
          } as unknown as WindowContext),
          onPopupBackdrop: (d) => (d.id === "events.popup" ? triggerEventBackdrop() : false),
        }));
      });
      const inside = host.querySelector('[data-testid="event-popup"]') as HTMLElement | null;
      expect(inside).not.toBeNull();
      act(() => { inside!.click(); });
      expect(calls).toEqual([]);
      const backdrop = host.querySelector('[data-testid="window-backdrop-events.popup"]') as HTMLElement | null;
      expect(backdrop).not.toBeNull();
      act(() => { backdrop!.click(); });
      expect(calls).toEqual(["c:2"]);
      expect(closed).toBe(0);
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });
});

describe("事件窗「自动选择」开关（jsdom 真渲染）", () => {
  function makeCtx(data: SaveData, packet: EventPacket): WindowContext {
    return {
      data,
      mutate: (fn: () => void) => fn(),
      close: () => {},
      open: () => {},
      payload: packet,
      refresh: () => {},
      guideAction: () => {},
    } as WindowContext;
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

  it("引导已收口：打开开关即按规则结算本次，并记住偏好", () => {
    const data = settledSave();
    const calls: string[] = [];
    const packet = choicePacket([
      { id: "a:1", label: "收下好意" },
      { id: "a:2", label: "不予理会", applySpec: { decline: true } },
    ], {
      onApply: (pkt: EventPacket, optionId: string) => {
        calls.push(optionId);
        return result(pkt, { text: "双方各得 3 次月修。" });
      },
    });
    const { host, root } = render(createElement(EventPopupView, { ctx: makeCtx(data, packet) }));
    try {
      const input = host.querySelector('[data-testid="event-auto-pick-switch"]') as HTMLInputElement | null;
      expect(input).not.toBeNull();
      expect(input?.checked).toBe(false);
      act(() => {
        input?.click();
      });
      expect(calls).toEqual(["a:1"]);
      expect(readUiPrefs().autoPickEvents).toBe(true);
      expect(host.textContent).toContain("双方各得 3 次月修。");
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("开局引导未走完时不渲染该开关", () => {
    const data = settledSave();
    data.config.guideId = 12;
    const packet = choicePacket([{ id: "a:1", label: "收下好意" }]);
    const { host, root } = render(createElement(EventPopupView, { ctx: makeCtx(data, packet) }));
    try {
      expect(host.querySelector('[data-testid="event-auto-pick-switch"]')).toBeNull();
      expect(host.querySelector('[data-testid="event-option-a:1"]')).not.toBeNull();
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("多步事件换屏时把新包回写宿主（updatePayload），缘分相遇→婚礼后关闭钮锚点按新阶段取到 marriage-close", () => {
    const data = settledSave();
    const replaced: unknown[] = [];
    const wedding: EventPacket = {
      type: 1,
      roleIds: [7],
      payload: {
        title: "议定婚事",
        body: "排场越大，声势越盛。",
        requiresPlayerChoice: true,
        options: [{ id: "wed:3", label: "大宴宾朋（引导期本次免费，0 仙晶）" }],
        details: { stage: "wedding" },
      },
    };
    const meet: EventPacket = {
      type: 1,
      roleIds: [7],
      payload: {
        title: "缘分",
        body: "偶遇。",
        requiresPlayerChoice: true,
        options: [
          { id: "meet:1", label: "上前结识" },
          { id: "meet:2", label: "含糊应对" },
          { id: "meet:reroll", label: "换一段缘分" },
        ],
        details: { stage: "meet", correct: 1 },
        onApply: () => ({ ok: true, text: "", packet: wedding, next: true, wrote: true }),
      },
    };
    const ctx = { ...makeCtx(data, meet), updatePayload: (p: unknown) => replaced.push(p) } as WindowContext;
    const { host, root } = render(createElement(EventPopupView, { ctx }));
    try {
      const opt = host.querySelector('[data-testid="event-option-meet:1"]') as HTMLButtonElement | null;
      expect(opt).not.toBeNull();
      act(() => {
        opt?.click();
      });
      expect(replaced).toHaveLength(1);
      // carryOnApply 会把注入的 onApply 带到下一屏包上（新对象），按内容核对回写的是婚礼包。
      const written = replaced[0] as EventPacket;
      expect(written.payload).toMatchObject({
        title: "议定婚事",
        body: "排场越大，声势越盛。",
        details: { stage: "wedding" },
        options: [{ id: "wed:3", label: "大宴宾朋（引导期本次免费，0 仙晶）" }],
      });
      expect(typeof written.payload?.onApply).toBe("function");
      expect(host.textContent).toContain("大宴宾朋");
      expect(closeAnchorFor("events.popup", replaced[0])).toBe("marriage-close");
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });
});
