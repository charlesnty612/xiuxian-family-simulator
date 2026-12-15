/**
 * 第 16 轮：升境反馈（M2-5）回归。
 * 1. 小境界破境签 store：1.8s 自动消失、最多 3 条、同文案去重、手动 dismiss、reset 清理；
 *    与 celebrate 完全隔离（celebrate 仍是 1.2s 单槽最新覆盖）。
 * 2. FeedbackHost SSR：破境签层 testid/role/aria、无按钮不抢焦点；样式 pointer-events:none 与 reduced-motion。
 * 3. feedDerive：deriveMinorBreakthroughs 只收同 grade 突破，与大境界互斥；连升多层只计 1 人；
 *    breakthroughSignText 单人「X 突破至 境界」/ 多人「X 等 N 人突破」。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { defaultGameConfig, type GameConfig } from "../../src/core/configRuntime.js";
import {
  BREAKTHROUGH_DURATION_MS,
  BREAKTHROUGH_MAX,
  CELEBRATE_DURATION_MS,
  FeedbackHost,
  celebrate,
  dismissBreakthrough,
  getBreakthroughs,
  getCelebrates,
  getToasts,
  pushBreakthrough,
  resetFeedback,
  subscribeFeedback,
  toast,
} from "../../src/ui/feedback/index.js";
import {
  breakthroughSignText,
  deriveMajorBreakthroughs,
  deriveMinorBreakthroughs,
  snapshotOf,
  type FeedMemberSnap,
  type FeedSnapshot,
} from "../../src/ui/shell/feedDerive.js";
import { addMember, newSave } from "./fixture-helpers.js";

const FEEDBACK_CSS = readFileSync("src/ui/styles/feedback.css", "utf8");

const realmRows = (defaultGameConfig.rows("lz_realm") as Array<{ id: number; grade: number; name: string }>)
  .filter((r) => Number(r.id) > 0)
  .sort((a, b) => Number(a.id) - Number(b.id));
const grade1 = realmRows.filter((r) => Number(r.grade) === 1);
const grade2 = realmRows.filter((r) => Number(r.grade) === 2);
const LOW1 = grade1[0]!;
const LOW2 = grade1[1]!;
const LOW3 = grade1[2]!;
const HIGH1 = grade2[0]!;

function snap(members: Record<string, { id: number; name: string; jinjie: number; death?: number; peiou?: number }>): FeedSnapshot {
  const out: Record<string, FeedMemberSnap> = {};
  for (const key of Object.keys(members)) {
    const m = members[key]!;
    out[key] = { id: m.id, name: m.name, jinjie: m.jinjie, death: m.death ?? 0, peiou: m.peiou ?? 0 };
  }
  return { members: out, lilianReturned: [], year: 10, month: 1, zhibo: 0 };
}

describe("破境签 store（与 celebrate 隔离）", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetFeedback();
  });
  afterEach(() => {
    resetFeedback();
    vi.useRealTimers();
  });

  it("常量：停留 1.8 秒、最多 3 条；celebrate 仍是 1.2 秒", () => {
    expect(BREAKTHROUGH_DURATION_MS).toBe(1800);
    expect(BREAKTHROUGH_MAX).toBe(3);
    expect(CELEBRATE_DURATION_MS).toBe(1200);
  });

  it("入队/空文案忽略/同文案去重/浅拷贝/通知订阅者，1799ms 在、1800ms 消失", () => {
    let notified = 0;
    const off = subscribeFeedback(() => {
      notified += 1;
    });
    pushBreakthrough("王玄德 等 3 人突破");
    pushBreakthrough("   ");
    pushBreakthrough("王玄德 等 3 人突破");
    const list = getBreakthroughs();
    expect(list).toHaveLength(1);
    expect(list[0]!.text).toBe("王玄德 等 3 人突破");
    expect(notified).toBeGreaterThanOrEqual(1);
    list.pop();
    list.push({ id: 999, text: "外部篡改" });
    expect(getBreakthroughs()).toHaveLength(1);
    expect(getBreakthroughs()[0]!.text).toBe("王玄德 等 3 人突破");
    vi.advanceTimersByTime(BREAKTHROUGH_DURATION_MS - 1);
    expect(getBreakthroughs()).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(getBreakthroughs()).toEqual([]);
    off();
  });

  it("最多 3 条：第 4 条挤掉最旧一条；各自独立计时", () => {
    pushBreakthrough("甲 突破至 淬体二层");
    vi.advanceTimersByTime(900);
    pushBreakthrough("乙 突破至 淬体二层");
    pushBreakthrough("丙 突破至 淬体二层");
    pushBreakthrough("丁 突破至 淬体二层");
    expect(getBreakthroughs().map((b) => b.text)).toEqual([
      "乙 突破至 淬体二层",
      "丙 突破至 淬体二层",
      "丁 突破至 淬体二层",
    ]);
    // t=1800：甲原本该到期，但它已被淘汰，剩下三条（t=900 入队）仍在。
    vi.advanceTimersByTime(900);
    expect(getBreakthroughs()).toHaveLength(3);
    vi.advanceTimersByTime(900);
    expect(getBreakthroughs()).toEqual([]);
  });

  it("dismissBreakthrough 立即收起且清定时器", () => {
    pushBreakthrough("王启明 突破至 淬体三层");
    const id = getBreakthroughs()[0]!.id;
    dismissBreakthrough(id);
    expect(getBreakthroughs()).toEqual([]);
    dismissBreakthrough(999999); // 不存在为 no-op
  });

  it("resetFeedback 清空破境签/toast/celebrate；celebrate 单槽覆盖不回退", () => {
    celebrate("甲 突破至 化气一层", "大境界提升");
    pushBreakthrough("王玄德 等 3 人突破");
    toast("事件完成", "success");
    expect(getCelebrates()).toHaveLength(1);
    expect(getBreakthroughs()).toHaveLength(1);
    expect(getToasts()).toHaveLength(1);
    // 第二条 celebrate 覆盖第一条，但小境界破境签不受影响。
    celebrate("乙 突破至 化气一层", "大境界提升");
    expect(getCelebrates()).toHaveLength(1);
    expect(getCelebrates()[0]!.title).toBe("乙 突破至 化气一层");
    expect(getBreakthroughs()).toHaveLength(1);
    resetFeedback();
    expect(getCelebrates()).toEqual([]);
    expect(getBreakthroughs()).toEqual([]);
    expect(getToasts()).toEqual([]);
  });
});

describe("FeedbackHost 破境签层 SSR 与样式守卫", () => {
  beforeEach(() => resetFeedback());
  afterEach(() => resetFeedback());

  it("空态不渲染破境签层；有破境签时渲染层/条目/文本/aria，且不触发 celebrate", () => {
    expect(renderToStaticMarkup(createElement(FeedbackHost))).not.toContain("feedback-breakthrough");
    pushBreakthrough("王玄德 等 3 人突破");
    const html = renderToStaticMarkup(createElement(FeedbackHost));
    expect(html).toContain('data-testid="feedback-breakthrough-layer"');
    expect(html).toContain('data-testid="feedback-breakthrough"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('role="status"');
    expect(html).toContain("王玄德 等 3 人突破");
    expect(html).toContain("wx-breakthrough-seal");
    expect(html).not.toContain("feedback-celebrate");
    // 整层无按钮、无可聚焦元素，不抢键盘焦点也不拦点击。
    expect(html).not.toContain("<button");
    expect(html).not.toMatch(/tabindex/i);
  });

  it("CSS：破境签层与条目 pointer-events: none；reduced-motion 关闭动画；celebrate 金色文字守卫保持", () => {
    const layer = /\.wx-breakthrough-layer\s*\{([^}]*)\}/.exec(FEEDBACK_CSS);
    expect(layer).not.toBeNull();
    expect(layer![1]).toMatch(/pointer-events:\s*none/);
    expect(layer![1]).toMatch(/position:\s*fixed/);
    const item = /\.wx-breakthrough\s*\{([^}]*)\}/.exec(FEEDBACK_CSS);
    expect(item).not.toBeNull();
    expect(item![1]).toMatch(/pointer-events:\s*none/);
    expect(item![1]).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    const reduce = /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([\s\S]*?)\n\}/.exec(FEEDBACK_CSS);
    expect(reduce).not.toBeNull();
    expect(reduce![1]).toContain(".wx-breakthrough");
    // 既有 celebrate 规则不被破坏。
    const celebrateTitle = /\.wx-celebrate-title\s*\{([^}]*)\}/.exec(FEEDBACK_CSS);
    expect(celebrateTitle).not.toBeNull();
    expect(celebrateTitle![1]).toContain("color: var(--wx-gold-ink)");
  });
});

describe("deriveMinorBreakthroughs / breakthroughSignText", () => {
  it("同 grade 小境界进 minor、不进 major；跨 grade 只进 major", () => {
    const prev = snap({ a: { id: 1, name: "王玄德", jinjie: LOW1.id } });
    const minorNext = snap({ a: { id: 1, name: "王玄德", jinjie: LOW2.id } });
    const minors = deriveMinorBreakthroughs(prev, minorNext, defaultGameConfig);
    expect(minors).toHaveLength(1);
    expect(minors[0]!.name).toBe("王玄德");
    expect(minors[0]!.toGrade).toBe(LOW2.grade);
    expect(minors[0]!.realm).toBe(LOW2.name);
    expect(deriveMajorBreakthroughs(prev, minorNext, defaultGameConfig)).toHaveLength(0);
    expect(breakthroughSignText(minors)).toBe("王玄德 突破至 " + LOW2.name);

    const majorPrev = snap({ a: { id: 1, name: "王玄德", jinjie: grade1[grade1.length - 1]!.id } });
    const majorNext = snap({ a: { id: 1, name: "王玄德", jinjie: HIGH1.id } });
    expect(deriveMinorBreakthroughs(majorPrev, majorNext, defaultGameConfig)).toHaveLength(0);
    expect(deriveMajorBreakthroughs(majorPrev, majorNext, defaultGameConfig)).toHaveLength(1);
  });

  it("同一快照混合大小突破：minor 只统计同 grade 者，多人聚合 N 不含大境界成员", () => {
    const prev = snap({
      a: { id: 1, name: "王玄德", jinjie: LOW1.id },
      b: { id: 2, name: "李氏", jinjie: LOW1.id },
      c: { id: 3, name: "王启明", jinjie: grade1[grade1.length - 1]!.id },
    });
    const next = snap({
      a: { id: 1, name: "王玄德", jinjie: LOW2.id },
      b: { id: 2, name: "李氏", jinjie: LOW3.id },
      c: { id: 3, name: "王启明", jinjie: HIGH1.id },
    });
    const minors = deriveMinorBreakthroughs(prev, next, defaultGameConfig);
    const majors = deriveMajorBreakthroughs(prev, next, defaultGameConfig);
    expect(minors.map((m) => m.name)).toEqual(["王玄德", "李氏"]);
    expect(majors.map((m) => m.name)).toEqual(["王启明"]);
    expect(breakthroughSignText(minors)).toBe("王玄德 等 2 人突破");
  });

  it("同一成员同次连升多层只产 1 条；首帧/无变化/降级/空列表返回空", () => {
    const prev = snap({ a: { id: 1, name: "王玄德", jinjie: LOW1.id } });
    const jumped = snap({ a: { id: 1, name: "王玄德", jinjie: LOW3.id } });
    const minors = deriveMinorBreakthroughs(prev, jumped, defaultGameConfig);
    expect(minors).toHaveLength(1);
    expect(minors[0]!.toJinjie).toBe(LOW3.id);
    expect(minors[0]!.realm).toBe(LOW3.name);
    expect(deriveMinorBreakthroughs(null, jumped, defaultGameConfig)).toEqual([]);
    expect(deriveMinorBreakthroughs(prev, prev, defaultGameConfig)).toEqual([]);
    const down = snap({ a: { id: 1, name: "王玄德", jinjie: LOW1.id } });
    const fromHigher = snap({ a: { id: 1, name: "王玄德", jinjie: LOW3.id } });
    expect(deriveMinorBreakthroughs(fromHigher, down, defaultGameConfig)).toEqual([]);
    expect(breakthroughSignText([])).toBe("");
  });

  it("从存档快照差分：3 人同刻小境界突破聚合为「王玄德 等 3 人突破」", () => {
    const data = newSave();
    const names = [
      ["王", "玄德"],
      ["李", "氏"],
      ["王", "启明"],
    ];
    const ids = names.map(([xing, ming]) =>
      addMember(data, { xing, ming, jinjie: LOW1.id, death: 0, peiou: 0 } as never),
    );
    const before = snapshotOf(data);
    for (const id of ids) data.roleInfo1.objs[String(id)]!.jinjie = LOW2.id;
    const after = snapshotOf(data);
    const minors = deriveMinorBreakthroughs(before, after, defaultGameConfig);
    expect(minors).toHaveLength(3);
    expect(breakthroughSignText(minors)).toBe("王玄德 等 3 人突破");
    expect(deriveMajorBreakthroughs(before, after, defaultGameConfig)).toHaveLength(0);
  });

  it("配置缺行/抛错时不崩：grade 回落 0、境界名回落「新境界」", () => {
    const throwing = { row: () => { throw new Error("missing"); } } as unknown as GameConfig;
    const prev = snap({ a: { id: 1, name: "王玄德", jinjie: 1 } });
    const next = snap({ a: { id: 1, name: "王玄德", jinjie: 2 } });
    const minors = deriveMinorBreakthroughs(prev, next, throwing);
    expect(minors).toHaveLength(1);
    expect(minors[0]!.toGrade).toBe(0);
    expect(minors[0]!.realm).toBe("新境界");
    expect(breakthroughSignText(minors)).toBe("王玄德 突破至 新境界");
  });
});
