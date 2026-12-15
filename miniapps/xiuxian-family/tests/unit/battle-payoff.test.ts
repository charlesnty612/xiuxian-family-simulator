// @vitest-environment jsdom
/**
 * 第 12 轮：战斗/事件结算战果卡（M2-3）回归。
 * - lootDelta 纯函数：结算前后快照差分只取正增量（资源 1..5 / 道具 / 宝物 / 声势），
 *   过滤 0 与负值、旧档缺容器不抛错、名称缺表行有兜底、快照只读零写盘；
 * - payoffOf / isBattleOption / lootDeltaText：胜负印与「得·收获」口径、战斗档判定；
 * - EventWindow jsdom 真挂载：猎兽自然播完（演出中吸底按钮禁用，播完才可点「结束战斗，结算战果」）
 *   出金印战果卡；除恶「跳过」直接结算出仙晶/声势 chips；败北出朱砂败印且不把暗伤/负值当战利品；
 *   多步事件中间步扣费不串进末步战果；4 品重宝 celebrate 只触发一次且与战果卡不重复；
 * - SSR 选择前不出现战果卡；win-battle.css 560px 与 reduced-motion 守卫。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { act, createElement, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import { a6, h6, h22 } from "../../src/core/events/domain/battleEvents.js";
import { registerAllDomainEvents } from "../../src/core/events/domain/index.js";
import type { EventContext, EventPacket } from "../../src/core/events/types.js";
import type { SaveData } from "../../src/core/types.js";
import { getCelebrates, resetFeedback } from "../../src/ui/feedback/index.js";
import { playSfx } from "../../src/ui/audio/index.js";
import { resetUiPrefsCacheForTest } from "../../src/ui/shell/uiPrefs.js";
import { EventPopupView, type WindowContext } from "../../src/ui/windows/EventWindow.js";
import {
  diffLootGains, isBattleOption, lootDeltaText, payoffOf, propStockOf, takeLootSnapshot,
  type LootSnapshot,
} from "../../src/ui/windows/lootDelta.js";
import { addMember, newSave, seqRandom } from "./fixture-helpers.js";

vi.mock("../../src/ui/audio/index.js", () => ({ playSfx: vi.fn() }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const cfg = defaultGameConfig;
const BODY_ID = cfg.rows("lz_body")[0]!.id;
const STRONG2 = { att: 100000, hp: 100000, def: 100000, speed: 9000 };
const WEAK2 = { att: 0, hp: 10, def: 0, speed: 1 };
const WIN_BATTLE_CSS = readFileSync("src/ui/styles/win-battle.css", "utf8");

function ctxOf(data: SaveData, values: number[], date = { year: 14, month: 1, day: 11 }): EventContext {
  return { data, deps: { config: cfg, rng: seqRandom(values) }, date };
}

function member(
  data: SaveData,
  over: Record<string, unknown> = {},
  over2: Record<string, unknown> = {},
): number {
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

function buttonOf(host: HTMLElement, testId: string): HTMLButtonElement {
  const btn = host.querySelector('[data-testid="' + testId + '"]') as HTMLButtonElement | null;
  expect(btn, testId).not.toBeNull();
  return btn!;
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
    Object.freeze(value);
  }
  return value;
}

function mediaBlockWith(css: string, query: string, needle: string): string {
  let from = 0;
  for (;;) {
    const at = css.indexOf("@media (" + query + ")", from);
    if (at < 0) throw new Error("找不到包含 " + needle + " 的 @media (" + query + ")");
    const open = css.indexOf("{", at);
    let depth = 0;
    let end = -1;
    for (let i = open; i < css.length; i += 1) {
      if (css[i] === "{") depth += 1;
      else if (css[i] === "}") {
        depth -= 1;
        if (depth === 0) { end = i; break; }
      }
    }
    const block = css.slice(open + 1, end);
    if (block.includes(needle)) return block;
    from = end + 1;
  }
}

function chipTexts(host: HTMLElement): string[] {
  return [...host.querySelectorAll('[data-testid^="event-payoff-chip-"]')].map((n) => n.textContent ?? "");
}

/** 在已有快照上叠加一组改动，得到「结算后」快照（不改 before）。 */
function afterSnapshot(before: LootSnapshot, patch: Partial<LootSnapshot> = {}): LootSnapshot {
  return {
    resources: { ...before.resources, ...(patch.resources ?? {}) },
    props: patch.props ?? new Map(before.props),
    baowu: patch.baowu ?? new Map(before.baowu),
    impetus: patch.impetus ?? before.impetus,
  };
}

beforeEach(() => {
  registerAllDomainEvents();
  resetFeedback();
  resetUiPrefsCacheForTest();
  try { localStorage.clear(); } catch { /* ignore */ }
});

afterEach(() => {
  vi.useRealTimers();
  resetFeedback();
  document.body.innerHTML = "";
});

describe("lootDelta 纯函数：只取正增量并映射中文名", () => {
  it("无变化返回空；资源 1..5 按序、过滤 0 与负值；声势另列", () => {
    const data = newSave();
    data.base.gold = 1000;
    data.base.diamond = 20;
    data.base.tuiyan = 50;
    data.base.shenyuan = 0;
    data.dazhenInfo.num = 2;
    data.shijiaInfo.impetus = 10;
    const before = takeLootSnapshot(data);
    const after = afterSnapshot(before, {
      resources: { 1: 1500, 2: 44, 3: 45, 4: 0, 5: 5 },
      impetus: 13,
    });
    const items = diffLootGains(before, after);
    expect(items).toEqual([
      { key: "res-1", kind: "resource", id: 1, name: "灵石", delta: 500 },
      { key: "res-2", kind: "resource", id: 2, name: "仙晶", delta: 24 },
      { key: "res-5", kind: "resource", id: 5, name: "黑曜宝玉", delta: 3 },
      { key: "impetus", kind: "impetus", id: 0, name: "声势", delta: 3 },
    ]);
    // 负增量（推演点 -5）与 0 增量不当作战利品
    expect(items.some((i) => i.key === "res-3" || i.key === "res-4")).toBe(false);
    // 全部没变 → 空
    expect(diffLootGains(before, afterSnapshot(before))).toEqual([]);
    // 只减不增 → 空
    const lost = afterSnapshot(before, { resources: { 1: 900 }, impetus: 7 });
    expect(diffLootGains(before, lost)).toEqual([]);
  });

  it("道具差分：新增与合并、名称查 lz_prop，表缺行回落占位名；消失的不算", () => {
    const data = newSave();
    data.kfInfo.objs["4202"] = { id: 4202, num: 1 } as never;
    data.kfInfo.objs["4101"] = { id: 4101, num: 3 } as never;
    const before = takeLootSnapshot(data);
    const props = new Map(before.props);
    props.set(4202, 3);
    props.set(4102, 2);
    props.delete(4101);
    props.set(99999, 4);
    const items = diffLootGains(before, afterSnapshot(before, { props }));
    const prop4202 = cfg.row("lz_prop", 4202)! as unknown as { name: string };
    const prop4102 = cfg.row("lz_prop", 4102)! as unknown as { name: string };
    expect(items.map((i) => i.key)).toEqual(["prop-4102", "prop-4202", "prop-99999"]);
    expect(items[0]).toMatchObject({ kind: "prop", id: 4102, name: prop4102.name, delta: 2 });
    expect(items[1]).toMatchObject({ kind: "prop", id: 4202, name: prop4202.name, delta: 2 });
    expect(items[2]).toMatchObject({ kind: "prop", id: 99999, name: "道具 #99999", delta: 4 });
    // 缺配置源/缺表行 → 占位名，不抛错
    const fallback = diffLootGains(before, afterSnapshot(before, { props }), { config: { row: () => undefined } });
    expect(fallback.map((i) => i.name)).toEqual(["道具 #4102", "道具 #4202", "道具 #99999"]);
  });

  it("宝物差分：带品阶按 pin 降序，缺表行有兜底且不产生非法 pin", () => {
    const before: LootSnapshot = { resources: {}, props: new Map(), baowu: new Map(), impetus: 0 };
    const low = cfg.rows("lz_bao").find((r) => Number(r.pin) === 1)!;
    const high = cfg.rows("lz_bao").find((r) => Number(r.pin) === 4)!;
    const baowu = new Map<number, number>([
      [Number(low.id), 2],
      [Number(high.id), 1],
      [900001, 1],
    ]);
    const items = diffLootGains(before, afterSnapshot(before, { baowu }));
    expect(items.map((i) => i.key)).toEqual(["baowu-" + high.id, "baowu-" + low.id, "baowu-900001"]);
    expect(items[0]).toMatchObject({ kind: "baowu", id: high.id, name: high.name, pin: 4, delta: 1 });
    expect(items[1]).toMatchObject({ kind: "baowu", id: low.id, name: low.name, pin: 1, delta: 2 });
    expect(items[2]).toMatchObject({ kind: "baowu", id: 900001, name: "宝物 #900001", delta: 1 });
    expect(items[2]!.pin).toBeUndefined();
    // 配置源查不到时回落占位名（无 pin 可排，按数量/ id 排）
    const fb = diffLootGains(before, afterSnapshot(before, { baowu }), { config: { row: () => undefined } });
    expect(fb.every((i) => i.name.startsWith("宝物 #"))).toBe(true);
    expect(fb.every((i) => i.pin === undefined)).toBe(true);
  });

  it("旧档缺 kfInfo / baowuInfo / dazhenInfo / shijiaInfo 容器不抛错，快照零写盘", () => {
    const partial = { base: { gold: 10 } } as unknown as SaveData;
    const snap = takeLootSnapshot(partial);
    expect(snap).toEqual({
      resources: { 1: 10, 2: 0, 3: 0, 4: 0, 5: 0 },
      props: new Map(),
      baowu: new Map(),
      impetus: 0,
    });
    expect(diffLootGains(snap, snap)).toEqual([]);
    expect(propStockOf(partial).size).toBe(0);

    const data = newSave();
    data.kfInfo.objs["4202"] = { id: 4202, num: 1 } as never;
    deepFreeze(data);
    const frozen = takeLootSnapshot(data);
    expect(frozen.props.get(4202)).toBe(1);
    expect(diffLootGains(frozen, frozen)).toEqual([]);
  });

  it("lootDeltaText：资源/声势用 +N，道具/宝物（件数）用 ×N", () => {
    expect(lootDeltaText({ kind: "resource", delta: 24 })).toBe("+24");
    expect(lootDeltaText({ kind: "impetus", delta: 12 })).toBe("+12");
    expect(lootDeltaText({ kind: "prop", delta: 2 })).toBe("×2");
    expect(lootDeltaText({ kind: "baowu", delta: 1 })).toBe("×1");
  });

  it("payoffOf：战斗胜负都出卡、「得·收获」仅有正向入账才出、婉拒不显示", () => {
    const item = { key: "res-2", kind: "resource" as const, id: 2, name: "仙晶", delta: 24 };
    expect(payoffOf({ battle: true, ok: true, declined: false, items: [item] })).toEqual({
      outcome: "win", seal: "胜", title: "战果", items: [item], emptyText: "此战未获战利品",
    });
    expect(payoffOf({ battle: true, ok: false, declined: false, items: [] })).toEqual({
      outcome: "loss", seal: "败", title: "战报", items: [], emptyText: "未有斩获",
    });
    expect(payoffOf({ battle: false, ok: true, declined: false, items: [item] })).toEqual({
      outcome: "gain", seal: "得", title: "收获", items: [item], emptyText: "",
    });
    expect(payoffOf({ battle: false, ok: true, declined: false, items: [] })).toBeNull();
    expect(payoffOf({ battle: true, ok: true, declined: true, items: [item] })).toBeNull();
  });

  it("isBattleOption：6/16/22 看 applySpec.fight，30 只认 fight 档；婉拒/非战斗不算", () => {
    expect(isBattleOption(6, { id: "bt:fight6", applySpec: { fight: true } })).toBe(true);
    expect(isBattleOption(16, { id: "bt:fight16", applySpec: { fight: true, awardAmount: 10 } })).toBe(true);
    expect(isBattleOption(22, { id: "bt:fight22", applySpec: { fight: true } })).toBe(true);
    expect(isBattleOption(30, { id: "fight", applySpec: { anjiNum: 2 } })).toBe(true);
    expect(isBattleOption(30, { id: "flee" })).toBe(false);
    expect(isBattleOption(6, { id: "bt:skip", applySpec: { decline: true } })).toBe(false);
    expect(isBattleOption(6, { id: "x", applySpec: { fight: true, decline: true } })).toBe(false);
    expect(isBattleOption(9, { id: "a:1" })).toBe(false);
    expect(isBattleOption(6, undefined)).toBe(false);
  });

  it("真实猎兽结算前后差分：与 a6 写入一致（道具名×数量 + 声势），不含四维/暗伤/生平字段", () => {
    const data = newSave();
    data.shijiaInfo.impetus = 10;
    member(data, { jinjie: 5 }, STRONG2);
    const pkt = h6(ctxOf(data, [0]))!;
    const before = takeLootSnapshot(data);
    // 直接跑真实 applier 落盘，再把前后快照交给 diffLootGains
    const res = a6(ctxOf(data, [0]), pkt, "bt:fight6");
    expect(res.ok).toBe(true);
    const items = diffLootGains(before, takeLootSnapshot(data));
    const segs = String((cfg.row("lz_chita", 5003)! as Record<string, unknown>).award).split("|").map((s) => parseInt(s, 10) || 0);
    const propName = (cfg.row("lz_prop", segs[1]!)! as unknown as { name: string }).name;
    expect(items).toEqual([
      { key: "prop-" + segs[1], kind: "prop", id: segs[1], name: propName, delta: segs[2] },
      { key: "impetus", kind: "impetus", id: 0, name: "声势", delta: segs[5] },
    ]);
  });
});

describe("EventWindow 战果卡（jsdom 真挂载）", () => {
  it("SSR 选择前不露出战果卡（与 event-success 同闸门）", () => {
    const data = newSave();
    member(data, {}, STRONG2);
    const pkt = h6(ctxOf(data, [0]))!;
    const html = renderToString(createElement(EventPopupView, { ctx: uiCtx(data, pkt) }));
    expect(html).not.toContain('data-testid="event-payoff"');
    expect(html).not.toContain('data-testid="event-success"');
    expect(html).toContain("bt:fight6");
  });

  it("猎兽自然播完：演出中吸底按钮禁用，播完才可点；结算出金印战果卡与道具/声势 chips", () => {
    vi.useFakeTimers();
    const data = newSave();
    data.shijiaInfo.impetus = 10;
    member(data, { jinjie: 5 }, STRONG2);
    const pkt = h6(ctxOf(data, [0]))!;
    const { host, root } = render(createElement(EventPopupView, { ctx: uiCtx(data, pkt) }));
    try {
      click(host, "event-option-bt:fight6");
      expect(host.querySelector('[data-testid="event-battle-stage"]')).not.toBeNull();
      // 未开战：吸底条只有「开战」
      expect(buttonOf(host, "battle-start").textContent).toBe("开战");
      expect(host.querySelector('[data-testid="event-battle-finish"]')).toBeNull();

      click(host, "battle-start");
      // 开战瞬间（演出第 0 手）：结束按钮已出现但禁用，防止误触一键跳过演出
      const during = buttonOf(host, "event-battle-finish");
      expect(during.disabled).toBe(true);
      expect(during.textContent).toBe("战斗演出中…");
      const roundText = host.querySelector('[data-testid="battle-round"]')?.textContent ?? "";
      const total = Number(/\/\s*(\d+)\s*手/.exec(roundText)?.[1] ?? 1);
      expect(total).toBeGreaterThan(0);

      act(() => {
        vi.advanceTimersByTime(700 * total);
      });
      const doneBtn = buttonOf(host, "event-battle-finish");
      expect(doneBtn.disabled).toBe(false);
      expect(doneBtn.textContent).toBe("结束战斗，结算战果");

      click(host, "event-battle-finish");
      expect(host.querySelector('[data-testid="event-battle-stage"]')).toBeNull();
      expect(host.querySelector('[data-testid="event-popup"]')).not.toBeNull();
      expect(host.querySelector('[data-testid="event-success"]')?.textContent).toBe("猎兽得手，尸体入了库房。");
      expect(host.querySelector('[data-testid="event-payoff"]')?.getAttribute("data-outcome")).toBe("win");
      expect(host.querySelector(".wx-bat-payoff-seal")?.textContent).toBe("胜");
      expect(host.querySelector(".wx-bat-payoff-title")?.textContent).toBe("战果");
      const segs = String((cfg.row("lz_chita", 5003)! as Record<string, unknown>).award).split("|").map((s) => parseInt(s, 10) || 0);
      const propName = (cfg.row("lz_prop", segs[1]!)! as unknown as { name: string }).name;
      expect(chipTexts(host)).toEqual([propName + "×" + segs[2], "声势+" + segs[5]]);
      expect(host.querySelector('[data-testid="event-payoff-chip-impetus"]')?.getAttribute("data-kind")).toBe("impetus");
      expect(data.kfInfo.objs[String(segs[1])]?.num).toBe(segs[2]);
      expect(data.shijiaInfo.impetus).toBe(10 + segs[5]!);
      expect(data.base.liesou).toBe(1);
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("除恶跳过：跳过直接结算，战果卡列仙晶 +award 与声势 +impetus1", () => {
    vi.useFakeTimers();
    const data = newSave();
    data.base.diamond = 50;
    data.shijiaInfo.impetus = 7;
    member(data, { jinjie: 10 }, STRONG2);
    const pkt = h22(ctxOf(data, [0]))!;
    const d = (pkt.payload?.details ?? {}) as Record<string, unknown>;
    const segs = String(d.awardText).split("|").map((s) => parseInt(s, 10) || 0);
    const { host, root } = render(createElement(EventPopupView, { ctx: uiCtx(data, pkt) }));
    try {
      click(host, "event-option-bt:fight22");
      click(host, "battle-start");
      expect(buttonOf(host, "event-battle-finish").disabled).toBe(true);
      click(host, "battle-skip");
      expect(host.querySelector('[data-testid="event-battle-stage"]')).toBeNull();
      expect(host.querySelector('[data-testid="event-payoff"]')?.getAttribute("data-outcome")).toBe("win");
      const resName = ({ 1: "灵石", 2: "仙晶", 3: "推演点", 4: "神源", 5: "黑曜宝玉" } as Record<number, string>)[segs[0]!]!;
      const chips = chipTexts(host);
      expect(chips).toContain(resName + "+" + segs[1]);
      expect(chips).toContain("声势+" + String(d.impetus1));
      expect(host.querySelector('[data-testid="event-payoff-chip-res-' + segs[0] + '"]')).not.toBeNull();
      expect(host.querySelector('[role="status"]')?.textContent).toContain("除恶得手");
      // 资源确实入账（仙晶 50 + 12 之类按表推得）
      if (segs[0] === 2) expect(data.base.diamond).toBe(50 + segs[1]!);
      expect(data.shijiaInfo.impetus).toBe(7 + Number(d.impetus1));
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("猎兽败北：朱砂「败·战报」卡、无 chips（不把暗伤/负值当战利品），不触发重宝 celebrate", () => {
    vi.useFakeTimers();
    const data = newSave();
    member(data, { jinjie: 5 }, WEAK2);
    const pkt = h6(ctxOf(data, [0]))!;
    const { host, root } = render(createElement(EventPopupView, { ctx: uiCtx(data, pkt) }));
    try {
      click(host, "event-option-bt:fight6");
      click(host, "battle-start");
      click(host, "battle-skip");
      expect(host.querySelector('[data-testid="event-payoff"]')?.getAttribute("data-outcome")).toBe("loss");
      expect(host.querySelector(".wx-bat-payoff-seal")?.textContent).toBe("败");
      expect(host.querySelector(".wx-bat-payoff-title")?.textContent).toBe("战报");
      expect(host.querySelectorAll('[data-testid^="event-payoff-chip-"]')).toHaveLength(0);
      expect(host.querySelector('[data-testid="event-payoff-empty"]')?.textContent).toBe("未有斩获");
      expect(host.querySelector('[data-testid="event-failure"]')).not.toBeNull();
      expect(getCelebrates()).toHaveLength(0);
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("多步事件：中间步扣费不串进末步战果（每次 settlePick 局部快照）", () => {
    const data = newSave();
    data.base.gold = 1000;
    const step2: EventPacket = {
      type: 9,
      payload: {
        title: "第二步",
        body: "落定。",
        requiresPlayerChoice: true,
        options: [{ id: "s2", label: "落定" }],
        successText: "礼成。",
      },
    };
    const first: EventPacket = {
      type: 9,
      payload: {
        title: "第一步",
        body: "先付定金。",
        requiresPlayerChoice: true,
        options: [{ id: "s1", label: "先付灵石 50" }],
        onApply: (pkt, optionId) => {
          if (optionId === "s1") {
            data.base.gold -= 50;
            return { ok: true, text: "", packet: step2, next: true, wrote: true };
          }
          data.base.gold += 100;
          data.kfInfo.objs["4202"] = { id: 4202, num: 2 } as never;
          return { ok: true, text: "礼成。", packet: pkt, wrote: true };
        },
      },
    };
    const { host, root } = render(createElement(EventPopupView, { ctx: uiCtx(data, first) }));
    try {
      click(host, "event-option-s1");
      expect(data.base.gold).toBe(950);
      expect(host.querySelector('[data-testid="event-option-s2"]')).not.toBeNull();
      expect(host.querySelector('[data-testid="event-payoff"]')).toBeNull();
      click(host, "event-option-s2");
      expect(data.base.gold).toBe(1050);
      expect(host.querySelector('[data-testid="event-payoff"]')?.getAttribute("data-outcome")).toBe("gain");
      expect(host.querySelector(".wx-bat-payoff-seal")?.textContent).toBe("得");
      expect(host.querySelector(".wx-bat-payoff-title")?.textContent).toBe("收获");
      // 只显示末步入账：灵石 +100（不是净 +50），并带道具
      expect(chipTexts(host)).toEqual(["灵石+100", "凶·盘角羊[尸]×2"]);
      expect(host.querySelector('[data-testid="event-payoff-chip-res-1"]')?.textContent).toBe("灵石+100");
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("4 品重宝 celebrate 只触发一次且与战果卡并存；低品不出 celebrate 但战果卡照出", () => {
    const four = cfg.rows("lz_bao").find((r) => Number(r.pin) === 4)!;
    const low = cfg.rows("lz_bao").find((r) => Number(r.pin) === 1)!;
    const ctxData = newSave();
    const makePacket = (baoId: number, baoNum = 1): EventPacket => ({
      type: 9,
      payload: {
        title: "重宝入库",
        body: "族库添了新物件。",
        requiresPlayerChoice: true,
        options: [{ id: "take", label: "收下" }],
        successText: "入库妥当。",
        onApply: (pkt) => {
          ctxData.base.gold += 300;
          const cur = ctxData.baowuInfo.objs[String(baoId)];
          if (cur) cur.num += baoNum;
          else ctxData.baowuInfo.objs[String(baoId)] = { id: baoId, num: baoNum, roleid: [] } as never;
          return { ok: true, text: "入库妥当。", packet: pkt, wrote: true };
        },
      },
    });
    resetFeedback();
    const one = render(createElement(EventPopupView, { ctx: uiCtx(ctxData, makePacket(four.id)) }));
    try {
      vi.mocked(playSfx).mockClear();
      click(one.host, "event-option-take");
      const celebrates = getCelebrates();
      expect(celebrates).toHaveLength(1);
      expect(celebrates[0]!.title).toBe("获得 " + four.name);
      expect(celebrates[0]!.detail).toBe("4 品重宝入库");
      // R16：重宝高光配 award 重宝音，且不再被普通 event 音覆盖。
      expect(playSfx).toHaveBeenCalledWith("award");
      expect(vi.mocked(playSfx).mock.calls.some((c) => c[0] === "event")).toBe(false);
      expect(one.host.querySelector('[data-testid="event-payoff"]')?.getAttribute("data-outcome")).toBe("gain");
      expect(chipTexts(one.host)).toEqual(["灵石+300", four.name + "×1"]);
      expect(one.host.querySelector('[data-testid="event-payoff-chip-baowu-' + four.id + '"]')).not.toBeNull();
    } finally {
      act(() => one.root.unmount());
      one.host.remove();
    }

    resetFeedback();
    ctxData.base.gold = 1000;
    const two = render(createElement(EventPopupView, { ctx: uiCtx(ctxData, makePacket(low.id, 2)) }));
    try {
      vi.mocked(playSfx).mockClear();
      click(two.host, "event-option-take");
      expect(getCelebrates()).toHaveLength(0);
      // 低品不配 award，仍走普通 event 成功音。
      expect(vi.mocked(playSfx).mock.calls.some((c) => c[0] === "award")).toBe(false);
      expect(playSfx).toHaveBeenCalledWith("event");
      expect(chipTexts(two.host)).toEqual(["灵石+300", low.name + "×2"]);
    } finally {
      act(() => two.root.unmount());
      two.host.remove();
    }
  });
});

describe("战果卡样式守卫（390px 换行不溢出 + reduced-motion）", () => {
  it("chips 容器可换行、chip 不限宽溢出、名称可断行；560px 断点只收紧内边距不新增动画", () => {
    const lootRule = /\.wx-bat-payoff-loot\s*\{([^}]*)\}/.exec(WIN_BATTLE_CSS);
    expect(lootRule).not.toBeNull();
    expect(lootRule![1]).toMatch(/display:\s*flex/);
    expect(lootRule![1]).toMatch(/flex-wrap:\s*wrap/);
    const chipRule = /\.wx-bat-payoff-chip\s*\{([^}]*)\}/.exec(WIN_BATTLE_CSS);
    expect(chipRule).not.toBeNull();
    expect(chipRule![1]).toMatch(/max-width:\s*100%/);
    expect(chipRule![1]).toMatch(/min-width:\s*0/);
    const nameRule = /\.wx-bat-payoff-chip-name\s*\{([^}]*)\}/.exec(WIN_BATTLE_CSS);
    expect(nameRule).not.toBeNull();
    expect(nameRule![1]).toMatch(/overflow-wrap:\s*anywhere/);
    // 所有颜色都走 --wx-* 令牌，不写死十六进制
    const payoffCss = WIN_BATTLE_CSS.slice(WIN_BATTLE_CSS.indexOf(".wx-bat-payoff"));
    const payoffBase = payoffCss.slice(0, payoffCss.indexOf("@media"));
    expect(payoffBase).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(payoffBase).toMatch(/var\(--wx-gold-ink\)/);

    const narrow = mediaBlockWith(WIN_BATTLE_CSS, "max-width: 560px", ".wx-bat-payoff");
    expect(narrow).toContain(".wx-bat-payoff");
    expect(narrow).toContain(".wx-bat-payoff-chip");
    expect(narrow).toContain("max-width: 100%");
    expect(narrow).not.toMatch(/animation\s*:/);
    expect(narrow).not.toMatch(/@keyframes/);

    // reduced-motion 把战果卡与 chips 的入场动画关掉
    expect(WIN_BATTLE_CSS).toMatch(/\.wx-bat-payoff,\s*\.wx-bat-payoff-chip\s*\{\s*animation:\s*none;/);
  });
});
