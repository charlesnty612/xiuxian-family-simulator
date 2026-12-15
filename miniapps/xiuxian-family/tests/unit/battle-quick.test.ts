// @vitest-environment jsdom
/**
 * 第 4 批 R18：战斗速战（M4 中后期减负）回归。
 * - 纯函数：四类战斗识别、关键战标签（首猎 / 高危除恶 / 兽潮）、无状态分流（偏好关 → 全部手操；
 *   偏好开 → 非关键战速战、关键战手操、非战斗事件不受影响）、速战时战斗档文案改写；
 * - EventWindow jsdom 真挂载：速战开启时非关键战直接结算（不出现 event-battle-stage，直接出
 *   event-success 与战果卡，且真的落盘：声势与尸体入库；只发一条结果 toast）；关键战仍切战斗舞台
 *   且选项挂「需手操」标签；偏好关闭时文案、标签、属性都逐字不变（默认偏好下界面零变化）；
 *   速战结算结果与直接调 applier 自动模拟（Bot 路径）逐字段一致。
 * - 全链路不新增页面/存档字段、不掷 rng：速战只改变点击路径，不改 applier 结算。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import { applyEventOption } from "../../src/core/events/apply.js";
import { h6, h22 } from "../../src/core/events/domain/battleEvents.js";
import { visitHandler } from "../../src/core/events/domain/duishou.js";
import { registerAllDomainEvents } from "../../src/core/events/domain/index.js";
import type { EventContext, EventPacket } from "../../src/core/events/types.js";
import type { SaveData } from "../../src/core/types.js";
import { getToasts, resetFeedback } from "../../src/ui/feedback/index.js";
import { resetUiPrefsCacheForTest, updateUiPrefs } from "../../src/ui/shell/uiPrefs.js";
import {
  battleChoiceLabel, battleKeyTagOf, battleQuickDecision, isBattleEventType,
} from "../../src/ui/windows/events/battleQuick.js";
import { EventPopupView, type WindowContext } from "../../src/ui/windows/EventWindow.js";
import { addMember, newSave, seqRandom } from "./fixture-helpers.js";

vi.mock("../../src/ui/audio/index.js", () => ({ playSfx: vi.fn() }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const cfg = defaultGameConfig;
const BODY_ID = cfg.rows("lz_body")[0]!.id;
const STRONG2 = { att: 100000, hp: 100000, def: 100000, speed: 9000 };
const MANUAL_HINT = "（开战斗窗，逐手打完再结算）";
const QUICK_HINT = "（速战：自动模拟，直接出战果）";

function ctxOf(data: SaveData, values: number[], date = { year: 14, month: 1, day: 11 }): EventContext {
  return { data, deps: { config: cfg, rng: seqRandom(values) }, date };
}

function member(data: SaveData, over: Record<string, unknown> = {}, over2: Record<string, unknown> = {}): number {
  return addMember(data, {
    xing: "测", ming: "者", stamp: 1, embryonic: 0, death: 0,
    age: 30, jinjie: 5, tianz: 100, body: BODY_ID, ...over,
  } as never, {} as never, over2 as never);
}

function uiCtx(data: SaveData, packet: EventPacket): WindowContext {
  return {
    data,
    mutate: (fn) => fn(),
    close: () => {},
    open: () => {},
    payload: packet,
    refresh: () => {},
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

function click(host: HTMLElement, testId: string): void {
  const btn = host.querySelector('[data-testid="' + testId + '"]') as HTMLButtonElement | null;
  expect(btn, testId).not.toBeNull();
  act(() => {
    btn!.click();
  });
}

const labelOf = (host: HTMLElement, testId: string): string =>
  (host.querySelector('[data-testid="' + testId + '"] .wx-bat-event-choice-label')?.textContent ?? "").trim();
const tagOf = (host: HTMLElement, testId: string): string | null =>
  host.querySelector('[data-testid="' + testId + '"]')?.textContent ?? null;
const modeOf = (host: HTMLElement, testId: string): string | null =>
  host.querySelector('[data-testid="' + testId + '"]')?.getAttribute("data-battle-mode") ?? null;

/** 落盘快照：声势 + 库房道具总量（速战是否真的结算，看这两个数变没变）。 */
function stock(data: SaveData): { impetus: number; loot: number } {
  const sh = data.shijiaInfo as unknown as { impetus?: unknown };
  const kf = data.kfInfo as unknown as { objs?: Record<string, { num?: unknown }> };
  const loot = Object.values(kf.objs ?? {}).reduce((s, row) => s + (Number(row?.num) || 0), 0);
  return { impetus: Number(sh.impetus) || 0, loot };
}

/** 结算可比字段（速战点击 vs 直接调 applier 逐字段比对）。 */
function settledFields(data: SaveData): unknown {
  return JSON.parse(JSON.stringify({
    base: data.base,
    kfInfo: data.kfInfo,
    shijiaInfo: data.shijiaInfo,
    roleInfo1: data.roleInfo1,
    roleInfo2: data.roleInfo2,
    roleInfo3: data.roleInfo3,
  }));
}

/** 事件窗结算用的日期口径（与 EventWindow.settlePick 一致）。 */
function baseDate(data: SaveData): { year: number; month: number; day: number } {
  const b = data.base;
  return b.year && b.month && b.day
    ? { year: b.year, month: b.month, day: b.day }
    : { year: 1, month: 1, day: 1 };
}

/** 普通猎兽包（非首猎，liesou=1）。 */
function ordinaryHunt(data: SaveData): EventPacket {
  member(data, {}, STRONG2);
  data.base.liesou = 1;
  const pkt = h6(ctxOf(data, [0, 0, 0, 0, 0.9, 0.5, 0]));
  expect(pkt?.type).toBe(6);
  return pkt!;
}

/** 首次猎兽包（liesou=0 → details.first=true，5003 强敌）。 */
function firstHunt(data: SaveData): EventPacket {
  member(data, {}, STRONG2);
  const pkt = h6(ctxOf(data, [0]));
  expect((pkt?.payload?.details as { first?: boolean } | undefined)?.first).toBe(true);
  return pkt!;
}

/** 除恶包（evilType 由骰位 1 决定：0.96 → 致命档，0 → 最低档）。 */
function evil(data: SaveData, dangerRoll: number): EventPacket {
  member(data, { jinjie: 10 }, STRONG2);
  // 骰位：0 门槛（rate 222 通过）、1 危险等级掷。
  const pkt = h22(ctxOf(data, [0, dangerRoll]));
  expect(pkt?.type).toBe(22);
  return pkt!;
}

function highEvil(data: SaveData): EventPacket {
  const pkt = evil(data, 0.96);
  const t = (pkt.payload!.details as Record<string, unknown>).evilType;
  expect(typeof t).toBe("number");
  expect(Number(t)).toBeGreaterThanOrEqual(4);
  return pkt;
}

function lowEvil(data: SaveData): EventPacket {
  const pkt = evil(data, 0);
  const t = (pkt.payload!.details as Record<string, unknown>).evilType;
  expect(Number(t)).toBeGreaterThanOrEqual(1);
  expect(Number(t)).toBeLessThan(4);
  return pkt;
}

/** 兽潮包（type 30；门槛 num=300 月，需第 26 年以后）。 */
function visitWave(data: SaveData): EventPacket {
  member(data, { jinjie: 12, stamp: 1 }, STRONG2);
  data.base.liesou = 1;
  const pkt = visitHandler(ctxOf(data, [0], { year: 30, month: 1, day: 11 }));
  expect(pkt?.type).toBe(30);
  return pkt!;
}

beforeEach(() => {
  registerAllDomainEvents();
  resetFeedback();
  resetUiPrefsCacheForTest();
  try { localStorage.clear(); } catch { /* ignore */ }
});

afterEach(() => {
  resetFeedback();
  try { localStorage.clear(); } catch { /* ignore */ }
  document.body.innerHTML = "";
});

describe("battleQuick 纯函数：四类战斗识别与关键战标签", () => {
  it("isBattleEventType 只认 6/16/22/30", () => {
    for (const t of [6, 16, 22, 30]) expect(isBattleEventType(t)).toBe(true);
    for (const t of [1, 3, 11, 21, 33]) expect(isBattleEventType(t)).toBe(false);
  });

  it("关键战标签：首猎「首次强敌」、高危除恶「高危」、兽潮「兽潮」，普通猎兽/低危除恶为空", () => {
    expect(battleKeyTagOf(firstHunt(newSave()))).toBe("首次强敌");
    expect(battleKeyTagOf(ordinaryHunt(newSave()))).toBe("");
    expect(battleKeyTagOf(visitWave(newSave()))).toBe("兽潮");
    expect(battleKeyTagOf(highEvil(newSave()))).toBe("高危");
    expect(battleKeyTagOf(lowEvil(newSave()))).toBe("");
  });
});

describe("battleQuick 分流（无状态）：关键战手操、非关键战速战", () => {
  const ON = { battleQuickResolve: true };
  const OFF = { battleQuickResolve: false };

  it("偏好关闭：全部手操（普通战与关键战 alike）", () => {
    expect(battleQuickDecision(ordinaryHunt(newSave()), OFF)).toBe("manual");
    expect(battleQuickDecision(lowEvil(newSave()), OFF)).toBe("manual");
    expect(battleQuickDecision(firstHunt(newSave()), OFF)).toBe("manual");
    expect(battleQuickDecision(highEvil(newSave()), OFF)).toBe("manual");
    expect(battleQuickDecision(visitWave(newSave()), OFF)).toBe("manual");
  });

  it("偏好开启：非关键战速战（普通猎兽 / 低危除恶）", () => {
    expect(battleQuickDecision(ordinaryHunt(newSave()), ON)).toBe("quick");
    expect(battleQuickDecision(lowEvil(newSave()), ON)).toBe("quick");
  });

  it("偏好开启：关键战永远手操（首猎 / 高危除恶 / 兽潮）", () => {
    expect(battleQuickDecision(firstHunt(newSave()), ON)).toBe("manual");
    expect(battleQuickDecision(highEvil(newSave()), ON)).toBe("manual");
    expect(battleQuickDecision(visitWave(newSave()), ON)).toBe("manual");
  });

  it("偏好开启：非战斗事件不受影响（仍走原结算路径）", () => {
    const fake = { type: 11, payload: { details: { first: true, evilType: 6 } } } as unknown as EventPacket;
    expect(battleQuickDecision(fake, ON)).toBe("manual");
  });

  it("分流与标签同一数据源：有标签必手操，无标签必速战", () => {
    for (const make of [ordinaryHunt, lowEvil, firstHunt, highEvil, visitWave]) {
      const pkt = make(newSave());
      expect(battleQuickDecision(pkt, ON)).toBe(battleKeyTagOf(pkt) === "" ? "quick" : "manual");
    }
  });
});

describe("battleChoiceLabel：速战时不能还写着「开战斗窗」", () => {
  it("速战：把括注改写成速战说明；手操：原样", () => {
    const label = "出手猎兽" + MANUAL_HINT;
    expect(battleChoiceLabel(label, "quick")).toBe("出手猎兽" + QUICK_HINT);
    expect(battleChoiceLabel(label, "manual")).toBe(label);
  });

  it("速战：文案里没有旧括注时直接追加（不吞字）", () => {
    expect(battleChoiceLabel("迎战", "quick")).toBe("迎战" + QUICK_HINT);
  });
});

describe("EventWindow 速战（jsdom 真挂载）", () => {
  it("偏好关闭：普通猎兽点出手仍切战斗舞台，选项文案原样、无标签、无模式属性", () => {
    const data = newSave();
    const pkt = ordinaryHunt(data);
    const { host, root } = render(createElement(EventPopupView, { ctx: uiCtx(data, pkt) }));
    try {
      expect(labelOf(host, "event-option-bt:fight6")).toBe("出手猎兽" + MANUAL_HINT);
      expect(tagOf(host, "event-key-battle-bt:fight6")).toBeNull();
      expect(modeOf(host, "event-option-bt:fight6")).toBeNull();
      expect(modeOf(host, "event-option-bt:skip")).toBeNull();
      click(host, "event-option-bt:fight6");
      expect(host.querySelector('[data-testid="event-battle-stage"]')).not.toBeNull();
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("偏好关闭：关键战也不挂标签（没有行为差异时不制造提示）", () => {
    const data = newSave();
    const pkt = firstHunt(data);
    const { host, root } = render(createElement(EventPopupView, { ctx: uiCtx(data, pkt) }));
    try {
      expect(tagOf(host, "event-key-battle-bt:fight6")).toBeNull();
      expect(labelOf(host, "event-option-bt:fight6")).toBe("出手猎兽" + MANUAL_HINT);
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("偏好开启：普通猎兽选项改写成速战文案、标 quick、无「需手操」标签", () => {
    const data = newSave();
    const pkt = ordinaryHunt(data);
    updateUiPrefs({ battleQuickResolve: true });
    const { host, root } = render(createElement(EventPopupView, { ctx: uiCtx(data, pkt) }));
    try {
      expect(labelOf(host, "event-option-bt:fight6")).toBe("出手猎兽" + QUICK_HINT);
      expect(modeOf(host, "event-option-bt:fight6")).toBe("quick");
      expect(tagOf(host, "event-key-battle-bt:fight6")).toBeNull();
      // 婉拒档不是战斗档：文案与属性都不动。
      expect(modeOf(host, "event-option-bt:skip")).toBeNull();
      expect(labelOf(host, "event-option-bt:skip")).not.toContain("速战");
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("偏好开启：普通猎兽点出手直接结算——无战斗舞台，出结果与战果卡，声势与尸体真的入库，只发一条结果 toast", () => {
    const data = newSave();
    const pkt = ordinaryHunt(data);
    updateUiPrefs({ battleQuickResolve: true });
    const before = stock(data);
    const { host, root } = render(createElement(EventPopupView, { ctx: uiCtx(data, pkt) }));
    try {
      click(host, "event-option-bt:fight6");
      expect(host.querySelector('[data-testid="event-battle-stage"]')).toBeNull();
      expect(host.querySelector('[data-testid="event-success"]')?.textContent).toBe("猎兽得手，尸体入了库房。");
      expect(host.querySelector('[data-testid="event-payoff"]')).not.toBeNull();
      expect(host.querySelectorAll('[data-testid^="event-payoff-chip-"]').length).toBeGreaterThan(0);
      const after = stock(data);
      expect(after.loot).toBeGreaterThan(before.loot);
      expect(after.impetus).toBeGreaterThan(before.impetus);
      // 选项已收起；只留一条结算 toast，没有提前宣告「已自动结算」的第二条。
      expect(host.querySelectorAll('[data-testid^="event-option-"]').length).toBe(0);
      const toasts = getToasts();
      expect(toasts.length).toBe(1);
      expect(toasts.some((t) => t.message.includes("已自动结算"))).toBe(false);
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("偏好开启：首猎强敌仍切战斗舞台，选项挂「首次强敌 · 需手操」、文案不改成速战", () => {
    const data = newSave();
    const pkt = firstHunt(data);
    updateUiPrefs({ battleQuickResolve: true });
    const { host, root } = render(createElement(EventPopupView, { ctx: uiCtx(data, pkt) }));
    try {
      expect(tagOf(host, "event-key-battle-bt:fight6")).toBe("首次强敌 · 需手操");
      expect(labelOf(host, "event-option-bt:fight6")).toBe("出手猎兽" + MANUAL_HINT);
      expect(modeOf(host, "event-option-bt:fight6")).toBe("manual");
      click(host, "event-option-bt:fight6");
      expect(host.querySelector('[data-testid="event-battle-stage"]')).not.toBeNull();
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("偏好开启：兽潮仍切战斗舞台，迎战档挂「兽潮 · 需手操」，避战档不挂标签也不改文案", () => {
    const data = newSave();
    const pkt = visitWave(data);
    updateUiPrefs({ battleQuickResolve: true });
    const { host, root } = render(createElement(EventPopupView, { ctx: uiCtx(data, pkt) }));
    try {
      expect(tagOf(host, "event-key-battle-fight")).toBe("兽潮 · 需手操");
      expect(tagOf(host, "event-key-battle-flee")).toBeNull();
      expect(modeOf(host, "event-option-fight")).toBe("manual");
      expect(modeOf(host, "event-option-flee")).toBeNull();
      expect(labelOf(host, "event-option-fight")).toBe("迎战" + MANUAL_HINT);
      click(host, "event-option-fight");
      expect(host.querySelector('[data-testid="event-battle-stage"]')).not.toBeNull();
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("偏好开启：高危除恶挂「高危 · 需手操」并切舞台；低危除恶改写为速战文案", () => {
    const high = newSave();
    const highPkt = highEvil(high);
    updateUiPrefs({ battleQuickResolve: true });
    const a = render(createElement(EventPopupView, { ctx: uiCtx(high, highPkt) }));
    try {
      expect(tagOf(a.host, "event-key-battle-bt:fight22")).toBe("高危 · 需手操");
      click(a.host, "event-option-bt:fight22");
      expect(a.host.querySelector('[data-testid="event-battle-stage"]')).not.toBeNull();
    } finally {
      act(() => a.root.unmount());
      a.host.remove();
    }
    const low = newSave();
    const lowPkt = lowEvil(low);
    const b = render(createElement(EventPopupView, { ctx: uiCtx(low, lowPkt) }));
    try {
      expect(tagOf(b.host, "event-key-battle-bt:fight22")).toBeNull();
      expect(labelOf(b.host, "event-option-bt:fight22")).toBe("前往除恶" + QUICK_HINT);
    } finally {
      act(() => b.root.unmount());
      b.host.remove();
    }
  });

  it("速战结算与直接调 applier 自动模拟（Bot 路径）逐字段一致", () => {
    const VALUES = [0.01, 0.5, 0.3, 0.7, 0.2];
    // A：经事件窗点战斗选项（速战）。
    const a = newSave();
    const pktA = ordinaryHunt(a);
    const dateA = baseDate(a);
    pktA.payload!.onApply = (cur, optionId, extra) =>
      applyEventOption({ data: a, deps: { config: cfg, rng: seqRandom(VALUES) }, date: dateA }, cur, optionId, extra);
    updateUiPrefs({ battleQuickResolve: true });
    const { host, root } = render(createElement(EventPopupView, { ctx: uiCtx(a, pktA) }));
    try {
      click(host, "event-option-bt:fight6");
      expect(host.querySelector('[data-testid="event-battle-stage"]')).toBeNull();
    } finally {
      act(() => root.unmount());
      host.remove();
    }
    // B：同一夹具、同一 rng 序列，直接调 applyEventOption（Bot 走的路）。
    const b = newSave();
    const pktB = ordinaryHunt(b);
    applyEventOption({ data: b, deps: { config: cfg, rng: seqRandom(VALUES) }, date: baseDate(b) }, pktB, "bt:fight6");
    expect(settledFields(a)).toEqual(settledFields(b));
  });
});
