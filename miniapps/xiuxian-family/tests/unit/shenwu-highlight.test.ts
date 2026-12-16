// @vitest-environment jsdom
/**
 * 第 15 轮（R15 / M2-4）神物迎请高光回归：
 * - 六品天赐卡带金印与金线描边；一~五品不带金印；
 * - 五/六品迎请成功才触发 celebrate（award 音效），一~四品只留窗内结果；
 * - 成功结果不再重复 toast（窗内 Notice 就地承接），失败仍保留 error toast；
 * - type3 受益人名单随已迎请行落盘（仍在既有 tjshenwuInfo 键内），已迎请卡内就地显示；
 *   旧档无 members 字段照常显示「已迎请」不崩；
 * - 480px 神物重排约束（R9）不回退。
 */
import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { renderToString } from "react-dom/server";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import type { SaveData } from "../../src/core/types.js";
import {
  prepareShenwuYear, receiveShenwu, type ShenwuDeps,
} from "../../src/core/shenwu.js";
import {
  ShenwuBeneficiaries, ShenwuWindowView, isShenwuBlessed, isShenwuHighlight,
  shenwuCelebrateCopy, shenwuClaimMembers, type ShenwuWindowCtx,
} from "../../src/ui/windows/ShenwuWindow.js";
import { windows } from "../../src/ui/windows/shenwu.registry.js";
import { getCelebrates, getToasts, resetFeedback } from "../../src/ui/feedback/index.js";
import { byClass, byTestId, mediaBlock, parseHtml } from "./ssr-structure.js";
import { addMember, depsWith, newSave, seqRandom } from "./fixture-helpers.js";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const cfg = defaultGameConfig;
const WIN_BATTLE_CSS = readFileSync("src/ui/styles/win-battle.css", "utf8");

type Row = Record<string, unknown> & {
  id: number; name: string; type: number; grade: number; number: number; need: number;
};
const rowOf = (id: number): Row => cfg.row("lz_shenwu", id) as Row;

// 真实表行：10009 三品·修为直增（付费 30）；10012 六品·修为直增（天赐免费）；10017 五品·天资福泽（付费 50）；10018 六品·天资福泽（天赐免费）。
const LOW_G3 = 10009;
const HIGH_G5 = 10017;
const HIGH_G6 = 10012;
const HIGH_G6_TYPE3 = 10018;

function give(data: SaveData, id: number, you = 0): void {
  data.tjshenwuInfo.objs[String(id)] = { id, you };
}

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

function renderWindow(data: SaveData, deps: ShenwuDeps = depsWith(20261213)) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root: Root = createRoot(host);
  const ctx = fakeCtx(data);
  act(() => {
    root.render(createElement(ShenwuWindowView, { ctx, deps }));
  });
  return {
    host,
    root,
    button(id: number): HTMLButtonElement {
      return host.querySelector('[data-testid="shenwu-receive-' + id + '"]') as HTMLButtonElement;
    },
    click(id: number): void {
      act(() => {
        this.button(id).click();
      });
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

describe("高光档位判定", () => {
  it("仅五品与六品触发 celebrate；仅六品带天赐金印", () => {
    expect([1, 2, 3, 4].map(isShenwuHighlight)).toEqual([false, false, false, false]);
    expect(isShenwuHighlight(5)).toBe(true);
    expect(isShenwuHighlight(6)).toBe(true);
    expect(isShenwuHighlight(0)).toBe(false);
    expect(isShenwuHighlight(7)).toBe(false);
    expect(isShenwuBlessed(6)).toBe(true);
    expect([1, 2, 3, 4, 5, 7].map(isShenwuBlessed)).toEqual([false, false, false, false, false, false]);
    // 表驱动核对：真实表里 5/6 品确实存在，3 品为付费低档。
    expect(rowOf(HIGH_G5).grade).toBe(5);
    expect(rowOf(HIGH_G6).grade).toBe(6);
    expect(rowOf(LOW_G3).grade).toBe(3);
  });

  it("高光播报文案：六品点明天赐神物，type3 带人数点出福泽 N 人，其余回落已入族中", () => {
    const g6t3 = shenwuCelebrateCopy(rowOf(HIGH_G6_TYPE3), 3);
    expect(g6t3).toEqual({ title: "迎请 女娲石", detail: "六品天赐神物 · 福泽 3 人" });
    const g5t3 = shenwuCelebrateCopy(rowOf(HIGH_G5), 4);
    expect(g5t3).toEqual({ title: "迎请 雷音琴", detail: "五品神物 · 福泽 4 人" });
    const g6t2 = shenwuCelebrateCopy(rowOf(HIGH_G6), 5);
    expect(g6t2).toEqual({ title: "迎请 百灵幡", detail: "六品天赐神物 · 已入族中" });
    expect(shenwuCelebrateCopy({ name: "", grade: 5, type: 1 }, 0)).toEqual({ title: "迎请 神物", detail: "五品神物 · 已入族中" });
  });
});

describe("type3 受益人落盘与就地读取", () => {
  it("receiveShenwu 把 type3 抽中成员写入既有 objs 行；type1/type2 不写", () => {
    const data = newSave();
    const ids = [0, 1, 2, 3].map((i) => addMember(data, { xing: "甲", ming: String(i) } as never));
    const deps: ShenwuDeps = { config: cfg, rng: seqRandom([0, 0, 0.2, 0.7]) }; // 3 人，下标 0/1/2
    give(data, HIGH_G6_TYPE3);
    const r = receiveShenwu(data, deps, HIGH_G6_TYPE3);
    expect(r.ok).toBe(true);
    expect(r.members).toEqual([ids[0], ids[1], ids[2]]);
    expect(data.tjshenwuInfo.objs[String(HIGH_G6_TYPE3)].members).toEqual([ids[0], ids[1], ids[2]]);
    expect(shenwuClaimMembers(data, HIGH_G6_TYPE3)).toEqual([ids[0], ids[1], ids[2]]);
    // 已领行字段仍在既有 tjshenwuInfo 容器内，不新增存档顶层键。
    expect(Object.keys(data).filter((k) => k === "tjshenwuInfo")).toEqual(["tjshenwuInfo"]);

    // type1 不写 members 字段（undefined）。
    const data1 = newSave();
    addMember(data1, {});
    give(data1, 10001);
    data1.base.diamond = 100;
    expect(receiveShenwu(data1, depsWith(1), 10001).ok).toBe(true);
    expect(data1.tjshenwuInfo.objs["10001"].members).toBeUndefined();
    expect(shenwuClaimMembers(data1, 10001)).toEqual([]);
  });

  it("重复迎请被拒绝时不清空/不改写已记受益人", () => {
    const data = newSave();
    const a = addMember(data, { xing: "王", ming: "启明" });
    const deps: ShenwuDeps = { config: cfg, rng: seqRandom([0, 0, 0.5]) };
    give(data, HIGH_G6_TYPE3);
    expect(receiveShenwu(data, deps, HIGH_G6_TYPE3).ok).toBe(true);
    expect(shenwuClaimMembers(data, HIGH_G6_TYPE3)).toEqual([a]);
    const again = receiveShenwu(data, deps, HIGH_G6_TYPE3);
    expect(again.ok).toBe(false);
    expect(shenwuClaimMembers(data, HIGH_G6_TYPE3)).toEqual([a]);
  });

  it("旧档缺 members、非法 members 字段、缺行时都安全回落空数组", () => {
    const data = newSave();
    give(data, HIGH_G6_TYPE3, 1);
    expect(shenwuClaimMembers(data, HIGH_G6_TYPE3)).toEqual([]);
    (data.tjshenwuInfo.objs[String(HIGH_G6_TYPE3)] as Record<string, unknown>).members = "坏数据";
    expect(shenwuClaimMembers(data, HIGH_G6_TYPE3)).toEqual([]);
    (data.tjshenwuInfo.objs[String(HIGH_G6_TYPE3)] as Record<string, unknown>).members = [1, "x", NaN, 2];
    expect(shenwuClaimMembers(data, HIGH_G6_TYPE3)).toEqual([1, 2]);
    expect(shenwuClaimMembers(data, 999999)).toEqual([]);
  });
});

describe("卡面高光与受益人就地显示（SSR）", () => {
  it("六品卡带金印与 blessed 类/属性；五品/三品不带金印", () => {
    const data = newSave();
    prepareShenwuYear(data, depsWith(20261213));
    const html = renderToString(windows[0].render(fakeCtx(data)));
    const roots = parseHtml(html);
    const g6 = byTestId(roots, "shenwu-offer-" + HIGH_G6)!;
    expect(g6.cls).toContain("wx-bat-offer--blessed");
    expect(g6.attrs["data-blessed"]).toBe("1");
    expect(byTestId(roots, "shenwu-seal-" + HIGH_G6)).toBeDefined();
    expect(html).toContain("天赐");

    const data2 = newSave();
    give(data2, LOW_G3);
    give(data2, HIGH_G5);
    give(data2, HIGH_G6);
    const html2 = renderToString(windows[0].render(fakeCtx(data2)));
    const roots2 = parseHtml(html2);
    const low = byTestId(roots2, "shenwu-offer-" + LOW_G3)!;
    expect(low.cls).not.toContain("wx-bat-offer--blessed");
    expect(low.attrs["data-blessed"]).toBeUndefined();
    expect(byTestId(roots2, "shenwu-seal-" + LOW_G3)).toBeUndefined();
    const g5 = byTestId(roots2, "shenwu-offer-" + HIGH_G5)!;
    expect(g5.cls).not.toContain("wx-bat-offer--blessed");
    expect(byTestId(roots2, "shenwu-seal-" + HIGH_G5)).toBeUndefined();
    expect(byTestId(roots2, "shenwu-seal-" + HIGH_G6)).toBeDefined();
  });

  it("type3 已迎请卡内就地显示受益人姓名；旧档无名单只显示已迎请不崩", () => {
    const data = newSave();
    const a = addMember(data, { xing: "王", ming: "启明" });
    const b = addMember(data, { xing: "李", ming: "清照" });
    give(data, HIGH_G6_TYPE3, 1);
    (data.tjshenwuInfo.objs[String(HIGH_G6_TYPE3)] as Record<string, unknown>).members = [a, b];
    give(data, HIGH_G5, 1); // type3 但旧档没记名单
    const html = renderToString(windows[0].render(fakeCtx(data)));
    const text = html.replace(/<!-- -->/g, "");
    const roots = parseHtml(html);
    const card = byTestId(roots, "shenwu-offer-" + HIGH_G6_TYPE3)!;
    const inside = byTestId(roots, "shenwu-beneficiaries")!;
    expect(inside).toBeDefined();
    expect(inside.attrs["data-offer-id"]).toBe(String(HIGH_G6_TYPE3));
    // 受益人组件必须长在卡片 main 列里（不是窗口底部另起一块）。
    const main = card.children.find((c) => c.cls.includes("wx-bat-offer-main"))!;
    expect(main.children.some((c) => c.testid === "shenwu-beneficiaries" && c.attrs["data-offer-id"] === String(HIGH_G6_TYPE3))).toBe(true);
    expect(text).toContain("福泽所及（2 人）：");
    expect(text).toContain("王启明");
    expect(text).toContain("李清照");
    const oldCard = byTestId(roots, "shenwu-offer-" + HIGH_G5)!;
    expect(oldCard.children.some((c) => (c.attrs["data-testid"] || "").startsWith("shenwu-beneficiaries"))).toBe(false);
    expect(oldCard.children.some((c) => c.cls.includes("wx-bat-beneficiaries"))).toBe(false);
    // 已领但非 type3 不显示受益人块。
    give(data, HIGH_G6, 1);
    const html2 = renderToString(windows[0].render(fakeCtx(data)));
    expect(byTestId(parseHtml(html2), "shenwu-beneficiaries")).toBeDefined(); // 只来自 10018
    expect((html2.match(/data-testid="shenwu-beneficiaries"/g) ?? []).length).toBe(1);
  });

  it("两张已迎请 type3 卡各自显示自己的受益人名单，不互相覆盖", () => {
    const data = newSave();
    const a = addMember(data, { xing: "王", ming: "启明" });
    const b = addMember(data, { xing: "李", ming: "清照" });
    const c = addMember(data, { xing: "赵", ming: "子龙" });
    give(data, 10015, 1); // 三品 type3
    (data.tjshenwuInfo.objs["10015"] as Record<string, unknown>).members = [a, b];
    give(data, HIGH_G6_TYPE3, 1);
    (data.tjshenwuInfo.objs[String(HIGH_G6_TYPE3)] as Record<string, unknown>).members = [c];
    const html = renderToString(windows[0].render(fakeCtx(data)));
    const text = html.replace(/<!-- -->/g, "");
    const blocks = byClass(parseHtml(html), "wx-bat-offer-beneficiaries");
    expect(blocks.map((n) => n.attrs["data-offer-id"]).sort()).toEqual(["10015", String(HIGH_G6_TYPE3)].sort());
    expect(text).toContain("福泽所及（2 人）：");
    expect(text).toContain("福泽所及（1 人）：");
    const lowCard = byTestId(parseHtml(html), "shenwu-offer-10015")!;
    const lowMain = lowCard.children.find((x) => x.cls.includes("wx-bat-offer-main"))!;
    expect(lowMain.children.some((x) => x.cls.includes("wx-bat-offer-beneficiaries"))).toBe(true);
  });

  it("独立受益成员组件仍兼容旧调用；传 offerId/className 时保留原 testid 与附加信息", () => {
    const data = newSave();
    const a = addMember(data, { xing: "甲", ming: "一" });
    const html = renderToString(createElement(ShenwuBeneficiaries, { data, members: [a] }));
    expect(html).toContain("甲一");
    expect(html).toContain('data-testid="shenwu-beneficiaries"');
    expect(renderToString(createElement(ShenwuBeneficiaries, { data, members: [] }))).toBe("");
    const html2 = renderToString(createElement(ShenwuBeneficiaries, { data, members: [a], offerId: 10018, className: "wx-bat-offer-beneficiaries" }));
    expect(html2).toContain('data-offer-id="10018"');
    expect(html2).toContain("wx-bat-beneficiaries wx-bat-offer-beneficiaries");
  });
});

describe("迎请反馈：高光 celebrate / toast 去重 / 失败保留（jsdom 实渲染）", () => {
  it("六品 type3 迎请成功：卡内出受益人、toast 且无窗内 Notice、触发 1 次 celebrate", () => {
    const data = newSave();
    const a = addMember(data, { xing: "王", ming: "启明" });
    const b = addMember(data, { xing: "王", ming: "启正" });
    // n=3 但人数 2 → 全收；seq: randInt(3,5) 用 0 → 3；randDistinct 取 0（下标 0）、0（重）、0.9（下标 1）。
    const deps: ShenwuDeps = { config: cfg, rng: seqRandom([0, 0, 0.9]) };
    give(data, HIGH_G6_TYPE3);
    const view = renderWindow(data, deps);
    try {
      view.click(HIGH_G6_TYPE3);
      expect(data.tjshenwuInfo.objs[String(HIGH_G6_TYPE3)].you).toBe(1);
      expect(shenwuClaimMembers(data, HIGH_G6_TYPE3)).toEqual([a, b]);
      expect(data.tjshenwuInfo.objs[String(HIGH_G6_TYPE3)].members).toEqual([a, b]);
      // 成功去重：只发 1 条全局 toast，窗内不再插成功 Notice。
      expect(view.host.querySelector('[data-testid="shenwu-hint"]')).toBeNull();
      const toasts = getToasts();
      expect(toasts).toHaveLength(1);
      expect(toasts[0]!.kind).toBe("success");
      expect(toasts[0]!.message).toContain("女娲石");
      const ben = view.host.querySelector('[data-testid="shenwu-offer-' + HIGH_G6_TYPE3 + '"] [data-testid="shenwu-beneficiaries"]');
      expect(ben?.getAttribute("data-offer-id")).toBe(String(HIGH_G6_TYPE3));
      expect(ben?.textContent || "").toContain("王启明");
      expect(ben?.textContent || "").toContain("王启正");
      const celebrates = getCelebrates();
      expect(celebrates).toHaveLength(1);
      expect(celebrates[0]!.title).toBe("迎请 女娲石");
      expect(celebrates[0]!.detail).toContain("六品天赐神物");
      expect(celebrates[0]!.detail).toContain("福泽 2 人");
      expect(data.base.diamond).toBe(100);
    } finally {
      view.cleanup();
    }
  });

  it("五品付费迎请成功：触发 celebrate 且扣仙晶、toast 1 条无 Notice", () => {
    const data = newSave();
    addMember(data, { xing: "王", ming: "启明" });
    data.base.diamond = 100;
    give(data, HIGH_G5);
    const view = renderWindow(data, depsWith(5));
    try {
      view.click(HIGH_G5);
      expect(data.base.diamond).toBe(100 - rowOf(HIGH_G5).need);
      const toasts = getToasts();
      expect(toasts).toHaveLength(1);
      expect(toasts[0]!.kind).toBe("success");
      expect(view.host.querySelector('[data-testid="shenwu-hint"]')).toBeNull();
      expect(getCelebrates()).toHaveLength(1);
      expect(getCelebrates()[0]!.title).toBe("迎请 雷音琴");
      expect(getCelebrates()[0]!.detail).toContain("五品神物");
      expect(getCelebrates()[0]!.detail).toContain("福泽 1 人");
    } finally {
      view.cleanup();
    }
  });

  it("三品低档付费迎请成功：只有 success toast，不触发 celebrate、不插 Notice", () => {
    const data = newSave();
    addMember(data, { xing: "王", ming: "启明" });
    data.base.diamond = 100;
    give(data, LOW_G3);
    const view = renderWindow(data, depsWith(5));
    try {
      view.click(LOW_G3);
      expect(data.base.diamond).toBe(100 - rowOf(LOW_G3).need);
      expect(getCelebrates()).toHaveLength(0);
      const toasts = getToasts();
      expect(toasts).toHaveLength(1);
      expect(toasts[0]!.kind).toBe("success");
      expect(toasts[0]!.message).toContain("天雷鼓");
      expect(view.host.querySelector('[data-testid="shenwu-hint"]')).toBeNull();
    } finally {
      view.cleanup();
    }
  });

  it("余额被并发耗尽导致迎请失败：保留 error toast + 窗内错误 Notice，不触发 celebrate", () => {
    const data = newSave();
    addMember(data, { xing: "王", ming: "启明" });
    data.base.diamond = 100;
    give(data, LOW_G3);
    const view = renderWindow(data, depsWith(5));
    try {
      // 渲染后余额被别处花光（按钮尚未重渲染禁用），点击走结算器失败分支。
      data.base.diamond = 0;
      data.base.shenyuan = 0;
      view.click(LOW_G3);
      expect(data.tjshenwuInfo.objs[String(LOW_G3)].you).toBe(0);
      expect(getCelebrates()).toHaveLength(0);
      const toasts = getToasts();
      expect(toasts).toHaveLength(1);
      expect(toasts[0]!.kind).toBe("error");
      expect(toasts[0]!.message).toContain("仙晶不足");
      expect(view.host.querySelector('[data-testid="shenwu-hint"]')?.textContent || "").toContain("仙晶不足");
    } finally {
      view.cleanup();
    }
  });
});

describe("样式：金印 / 受益人 / 480px 重排不回退", () => {
  it("基础规则包含六品金边、金印竖排与卡内受益人；480px 断点仍无动画", () => {
    expect(WIN_BATTLE_CSS).toMatch(/\.wx-bat-offer--blessed\s*\{[^}]*border-color:\s*var\(--wx-gold\)/);
    expect(WIN_BATTLE_CSS).toMatch(/\.wx-bat-offer-seal\s*\{[^}]*writing-mode:\s*vertical-rl/);
    expect(WIN_BATTLE_CSS).toMatch(/\.wx-bat-offer-beneficiaries\s*\{[^}]*border-top:\s*1px dashed var\(--wx-gold-soft\)/);
    const block = mediaBlock(WIN_BATTLE_CSS, "max-width: 480px");
    expect(block).toMatch(/\.wx-bat-offer\s*\{[^}]*display:\s*grid/);
    expect(block).not.toMatch(/animation\s*:/);
    expect(block).not.toMatch(/@keyframes/);
  });
});
