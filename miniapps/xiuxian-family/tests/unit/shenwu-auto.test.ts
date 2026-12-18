// @vitest-environment jsdom
/**
 * 天降神物「一键迎请」：
 * - 核心 autoReceiveShenwu 按显物列表顺序逐件走 receiveShenwu：资源充足全部迎请、
 *   仙晶不足只跳过该件（不阻断后面的免费六品天赐）、全已领 / 无显物返回未成；
 * - 真实渲染窗口点击一键迎请：扣费 / 迎请态 / toast 汇总 / 高光 celebrate 与按钮禁用态。
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import { autoReceiveShenwu, type ShenwuDeps } from "../../src/core/shenwu.js";
import type { SaveData } from "../../src/core/types.js";
import { getCelebrates, getToasts, resetFeedback } from "../../src/ui/feedback/index.js";
import { windowHelpFor } from "../../src/ui/shell/windowHelp.js";
import { ShenwuWindowView, shenwuClaimMembers, type ShenwuWindowCtx } from "../../src/ui/windows/ShenwuWindow.js";
import { addMember, depsWith, newSave, seqRandom } from "./fixture-helpers.js";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const cfg = defaultGameConfig;
type Row = Record<string, unknown> & {
  id: number; name: string; type: number; grade: number; number: number; need: number;
};
const rowOf = (id: number): Row => cfg.row("lz_shenwu", id) as Row;

// 真实表行：10009 三品·修为直增（付费 30）；10012 六品·修为直增（免费）；
// 10017 五品·天资福泽（付费 50）；10018 六品·天资福泽（免费）。
const LOW_G3 = 10009;
const HIGH_G6_T2 = 10012;
const HIGH_G5_T3 = 10017;
const HIGH_G6_T3 = 10018;

function give(data: SaveData, id: number, you = 0): void {
  data.tjshenwuInfo.objs[String(id)] = { id, you };
}

const bagOf = (data: SaveData): Record<string, number> => data.tjshenwuInfo as unknown as Record<string, number>;

function fakeCtx(data: SaveData): ShenwuWindowCtx {
  return {
    data,
    mutate: (fn: () => void) => fn(),
    close: () => undefined,
    open: () => undefined,
    payload: undefined,
    refresh: () => undefined,
  };
}

function renderWindow(data: SaveData, deps: ShenwuDeps = depsWith(11)) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root: Root = createRoot(host);
  act(() => {
    root.render(createElement(ShenwuWindowView, { ctx: fakeCtx(data), deps }));
  });
  return {
    host,
    auto(): HTMLButtonElement {
      return host.querySelector('[data-testid="shenwu-auto"]') as HTMLButtonElement;
    },
    cleanup(): void {
      act(() => root.unmount());
      host.remove();
    },
  };
}

beforeEach(() => {
  resetFeedback();
});

afterEach(() => {
  resetFeedback();
});

describe("autoReceiveShenwu 核心结算", () => {
  it("资源充足：按顺序迎请全部未领神物，扣费 / 聚合 / 修为与再次调用提示全已领", () => {
    const data = newSave();
    const m = addMember(data, { xing: "王", ming: "启明" });
    data.base.diamond = 1000;
    give(data, LOW_G3);
    give(data, HIGH_G5_T3);
    give(data, HIGH_G6_T2);
    const res = autoReceiveShenwu(data, depsWith(7));
    expect(res.ok).toBe(true);
    expect(res.wins.map((w) => w.id)).toEqual([LOW_G3, HIGH_G6_T2, HIGH_G5_T3]);
    expect(res.skipped).toEqual([]);
    const spent = rowOf(LOW_G3).need + rowOf(HIGH_G5_T3).need;
    expect(res.spent).toBe(spent);
    expect(data.base.diamond).toBe(1000 - spent);
    for (const id of [LOW_G3, HIGH_G5_T3, HIGH_G6_T2]) {
      expect(data.tjshenwuInfo.objs[String(id)].you).toBe(1);
    }
    expect(bagOf(data)[2]).toBe(rowOf(LOW_G3).number + rowOf(HIGH_G6_T2).number);
    expect(bagOf(data)[3]).toBe(rowOf(HIGH_G5_T3).number);
    expect(data.roleInfo1.objs[String(m)].exp).toBe(rowOf(LOW_G3).number + rowOf(HIGH_G6_T2).number);
    expect(res.text).toContain("已迎请 3 件");
    expect(res.text).toContain("共耗仙晶 " + spent);

    const again = autoReceiveShenwu(data, depsWith(7));
    expect(again.ok).toBe(false);
    expect(again.wins).toEqual([]);
    expect(again.text).toContain("已全部迎请");
    expect(data.base.diamond).toBe(1000 - spent);
  });

  it("仙晶不足只跳过付费件，排在后面的免费六品天赐仍迎请、不消耗仙晶", () => {
    const data = newSave();
    addMember(data, { xing: "王", ming: "启明" });
    data.base.diamond = 0;
    data.base.shenyuan = 0;
    give(data, LOW_G3);
    give(data, HIGH_G6_T2);
    const res = autoReceiveShenwu(data, depsWith(1));
    expect(res.ok).toBe(true);
    expect(res.wins.map((w) => w.id)).toEqual([HIGH_G6_T2]);
    expect(res.skipped).toHaveLength(1);
    expect(res.skipped[0].id).toBe(LOW_G3);
    expect(res.skipped[0].reason).toContain("仙晶不足");
    expect(data.tjshenwuInfo.objs[String(HIGH_G6_T2)].you).toBe(1);
    expect(data.tjshenwuInfo.objs[String(LOW_G3)].you).toBe(0);
    expect(res.spent).toBe(0);
    expect(res.text).toContain("跳过 1 件");
    expect(res.text).toContain("未耗仙晶");
  });

  it("仙晶只够第一件付费：迎请第一件，后面的付费件记跳过并保留原因", () => {
    const data = newSave();
    addMember(data, { xing: "王", ming: "启明" });
    data.base.diamond = rowOf(LOW_G3).need + 1;
    data.base.shenyuan = 0;
    expect(rowOf(HIGH_G5_T3).need).toBeGreaterThan(1);
    give(data, LOW_G3);
    give(data, HIGH_G5_T3);
    const res = autoReceiveShenwu(data, depsWith(3));
    expect(res.ok).toBe(true);
    expect(res.wins.map((w) => w.id)).toEqual([LOW_G3]);
    expect(res.skipped.map((s) => s.id)).toEqual([HIGH_G5_T3]);
    expect(res.spent).toBe(rowOf(LOW_G3).need);
    expect(data.base.diamond).toBe(1);
    expect(data.tjshenwuInfo.objs[String(HIGH_G5_T3)].you).toBe(0);
  });

  it("仙晶不足时由神源补差（沿用原规则），统计实际扣神源并按整数找零", () => {
    const data = newSave();
    addMember(data, { xing: "王", ming: "启明" });
    data.base.diamond = 0;
    data.base.shenyuan = 1;
    give(data, LOW_G3);
    const res = autoReceiveShenwu(data, depsWith(7));
    expect(res.ok).toBe(true);
    expect(res.wins.map((w) => w.id)).toEqual([LOW_G3]);
    expect(res.spent).toBe(0);
    expect(res.spentShenyuan).toBe(1);
    expect(data.base.shenyuan).toBe(0);
    expect(data.base.diamond).toBe(70);
    expect(data.tjshenwuInfo.objs[String(LOW_G3)].you).toBe(1);
    expect(res.text).toContain("共耗神源 1");
    expect(res.text).not.toContain("共耗仙晶");
  });

  it("type3 六品：抽人走注入 rng，受益名单随行落盘并写进返回项", () => {
    const data = newSave();
    const a = addMember(data, { xing: "王", ming: "启明" });
    const b = addMember(data, { xing: "李", ming: "清照" });
    give(data, HIGH_G6_T3);
    const beforeA = data.roleInfo1.objs[String(a)].tianz;
    const beforeB = data.roleInfo1.objs[String(b)].tianz;
    const deps: ShenwuDeps = { config: cfg, rng: seqRandom([0, 0, 0.9]) };
    const res = autoReceiveShenwu(data, deps);
    expect(res.ok).toBe(true);
    expect(res.wins).toHaveLength(1);
    expect(res.wins[0].members).toEqual([a, b]);
    expect(shenwuClaimMembers(data, HIGH_G6_T3)).toEqual([a, b]);
    expect(data.roleInfo1.objs[String(a)].tianz).toBe(beforeA + rowOf(HIGH_G6_T3).number);
    expect(data.roleInfo1.objs[String(b)].tianz).toBe(beforeB + rowOf(HIGH_G6_T3).number);
  });

  it("没有显物时返回未成且不改档", () => {
    const data = newSave();
    const res = autoReceiveShenwu(data, depsWith(1));
    expect(res.ok).toBe(false);
    expect(res.wins).toEqual([]);
    expect(res.skipped).toEqual([]);
    expect(res.text).toContain("尚未显现");
    expect(data.base.diamond).toBe(100);
  });
});

describe("ShenwuWindow 一键迎请按钮（jsdom 实渲染）", () => {
  it("按钮渲染且可点：迎请全部后 toast 汇总、六品高光庆祝一次、按钮转为全部已领禁用", () => {
    const data = newSave();
    addMember(data, { xing: "王", ming: "启明" });
    addMember(data, { xing: "李", ming: "清照" });
    data.base.diamond = 1000;
    give(data, LOW_G3);
    give(data, HIGH_G6_T2);
    const view = renderWindow(data, depsWith(11));
    try {
      const btn = view.auto();
      expect(btn).not.toBeNull();
      expect(btn.textContent).toContain("一键迎请");
      expect(btn.disabled).toBe(false);
      act(() => { btn.click(); });
      expect(data.tjshenwuInfo.objs[String(LOW_G3)].you).toBe(1);
      expect(data.tjshenwuInfo.objs[String(HIGH_G6_T2)].you).toBe(1);
      expect(data.base.diamond).toBe(1000 - rowOf(LOW_G3).need);
      const toasts = getToasts();
      expect(toasts).toHaveLength(1);
      expect(toasts[0]!.kind).toBe("success");
      expect(toasts[0]!.message).toContain("已迎请 2 件");
      expect(view.host.querySelector('[data-testid="shenwu-hint"]')).toBeNull();
      const celebrates = getCelebrates();
      expect(celebrates).toHaveLength(1);
      expect(celebrates[0]!.title).toContain(rowOf(HIGH_G6_T2).name);
      expect(celebrates[0]!.detail).toContain("六品天赐神物");
      expect(celebrates[0]!.detail).toContain("共迎请 2 件");
      const after = view.auto();
      expect(after.disabled).toBe(true);
      expect(after.textContent).toContain("已全部迎请");
    } finally {
      view.cleanup();
    }
  });

  it("部分仙晶不足：点击后迎请免费件，窗内 warn 提示未迎请名单，按钮禁用并给出不足原因", () => {
    const data = newSave();
    addMember(data, { xing: "王", ming: "启明" });
    data.base.diamond = 0;
    data.base.shenyuan = 0;
    give(data, LOW_G3);
    give(data, HIGH_G6_T2);
    const view = renderWindow(data, depsWith(11));
    try {
      const btn = view.auto();
      expect(btn.disabled).toBe(false);
      act(() => { btn.click(); });
      expect(data.tjshenwuInfo.objs[String(HIGH_G6_T2)].you).toBe(1);
      expect(data.tjshenwuInfo.objs[String(LOW_G3)].you).toBe(0);
      const toasts = getToasts();
      expect(toasts).toHaveLength(1);
      expect(toasts[0]!.kind).toBe("success");
      expect(toasts[0]!.message).toContain("跳过 1 件");
      const hint = view.host.querySelector('[data-testid="shenwu-hint"]')!;
      expect(hint).not.toBeNull();
      expect(hint.textContent).toContain("未迎请");
      expect(hint.textContent).toContain(rowOf(LOW_G3).name);
      const after = view.auto();
      expect(after.disabled).toBe(true);
      expect(after.textContent).toContain("仙晶不足：现有 0，需 " + rowOf(LOW_G3).need);
    } finally {
      view.cleanup();
    }
  });

  it("全部买不起 / 无显物时按钮禁用并给出原因", () => {
    const poor = newSave();
    poor.base.diamond = 0;
    poor.base.shenyuan = 0;
    give(poor, LOW_G3);
    const v1 = renderWindow(poor);
    try {
      expect(v1.auto().disabled).toBe(true);
      expect(v1.auto().textContent).toContain("仙晶不足：现有 0，需 " + rowOf(LOW_G3).need);
      const reason = v1.host.querySelector('[data-testid="shenwu-auto-reason"]');
      expect(reason).not.toBeNull();
    } finally {
      v1.cleanup();
    }
    const empty = newSave();
    const v2 = renderWindow(empty);
    try {
      expect(v2.auto().disabled).toBe(true);
      expect(v2.auto().textContent).toContain("尚未显现");
    } finally {
      v2.cleanup();
    }
  });

  it("帮助补充一键迎请说明", () => {
    const help = windowHelpFor("shenwu.panel").join("\n");
    expect(help).toContain("一键迎请");
    expect(help).toContain("免费天赐仍会迎请");
  });
});
