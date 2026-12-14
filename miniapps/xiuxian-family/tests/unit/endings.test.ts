/**
 * 家族结局（第 3 阶段）回归：
 * - 判定：传承（立族满 100 年 + 在世成员）、灭族（无在世成员且无胚胎且族谱有人）、一次性标记、胚胎与新空档不误判、先传承后灭族优先；
 * - 结局窗：注册表含 shell.ending（不进功能栏），三档 renderToString（传承/灭族/无结局）；
 * - 接线：GameSession 跨日结算后 emit 直开窗包（payload.openWindow=shell.ending），同一结局只 emit 一次。
 */
import { afterEach, describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import { MemoryStorage } from "../../src/core/index.js";
import { LEGACY_END_YEAR, endingInfoOf, settleEnding } from "../../src/core/endings.js";
import type { SaveData } from "../../src/core/types.js";
import { GameSession } from "../../src/app/GameSession.js";
import { clearEventListeners, subscribeEvents } from "../../src/ui/shell/eventBus.js";
import { EndingWindow } from "../../src/ui/windows/EndingWindow.js";
import { ENDING_WINDOW_ID, windows as endingWindows } from "../../src/ui/windows/ending.registry.js";
import { addMember, newSave } from "./fixture-helpers.js";

const cfg = defaultGameConfig;
const BODY_ID = cfg.rows("lz_body")[0]!.id;
const MEMBER_FIELDS = {
  xing: "承", ming: "宗", stamp: 1, embryonic: 0, death: 0, age: 30, jinjie: 10, tianz: 80, body: BODY_ID,
};

function addLiving(data: SaveData, over: Record<string, unknown> = {}): number {
  return addMember(data, { ...MEMBER_FIELDS, ...over } as never);
}

function withMember(year: number): { data: SaveData; id: number } {
  const data = newSave();
  const id = addLiving(data);
  data.base.year = year;
  return { data, id };
}

function windowCtx(data: SaveData, over: Record<string, unknown> = {}) {
  return {
    data,
    mutate: (fn: () => void) => fn(),
    close: () => {},
    open: () => {},
    payload: undefined,
    refresh: () => {},
    ...over,
  };
}

afterEach(() => {
  clearEventListeners();
});

describe("endings 判定", () => {
  it("新档：无结局，settleEnding 不写任何标记", () => {
    const data = newSave();
    expect(endingInfoOf(data, cfg)).toBeNull();
    expect(settleEnding(data, cfg)).toBeNull();
    expect(data.base.endingLegacy).toBeUndefined();
    expect(data.base.endingExtinct).toBeUndefined();
  });

  it("传承结局：立族满 " + LEGACY_END_YEAR + " 年且有在世成员 → 首次返回并写标记，再次为 null", () => {
    const { data } = withMember(LEGACY_END_YEAR);
    const e = settleEnding(data, cfg);
    expect(e?.kind).toBe("legacy");
    expect(e?.year).toBe(LEGACY_END_YEAR);
    expect(data.base.endingLegacy).toBe(LEGACY_END_YEAR);
    expect(e?.title).toContain("传承结局");
    expect(e?.body).toContain(String(LEGACY_END_YEAR));
    expect(e?.lines.some((l) => l.label === "在世族人" && l.value === "1 人")).toBe(true);
    expect(settleEnding(data, cfg)).toBeNull();
    expect(data.base.endingLegacy).toBe(LEGACY_END_YEAR);
    expect(endingInfoOf(data, cfg)?.kind).toBe("legacy");
  });

  it("传承结局：差一年不触发", () => {
    const { data } = withMember(LEGACY_END_YEAR - 1);
    expect(settleEnding(data, cfg)).toBeNull();
    expect(data.base.endingLegacy).toBeUndefined();
  });

  it("传承/灭族都不把仅剩的胚胎当在世成员", () => {
    const data = newSave();
    data.base.year = LEGACY_END_YEAR;
    const kid = addLiving(data, { xing: "胚", ming: "胎", embryonic: 1, age: 1, jinjie: 1 });
    (data.embryonicRole.objs as Record<string, { id: number; day: number }>)[String(kid)] = { id: kid, day: 300 };
    expect(settleEnding(data, cfg)).toBeNull();
    expect(data.base.endingLegacy).toBeUndefined();
    expect(data.base.endingExtinct).toBeUndefined();
  });

  it("灭族结局：成员全亡且无胚胎 → 首次返回并写标记，再次为 null", () => {
    const { data, id } = withMember(12);
    data.roleInfo1.objs[String(id)]!.death = 1;
    const e = settleEnding(data, cfg);
    expect(e?.kind).toBe("extinct");
    expect(e?.year).toBe(12);
    expect(data.base.endingExtinct).toBe(12);
    expect(e?.title).toContain("灭族结局");
    expect(e?.body).toContain("12");
    expect(settleEnding(data, cfg)).toBeNull();
    expect(endingInfoOf(data, cfg)?.kind).toBe("extinct");
  });

  it("灭族结局：成员全亡但还有胚胎 → 家族未绝，不触发", () => {
    const { data, id } = withMember(12);
    data.roleInfo1.objs[String(id)]!.death = 1;
    const kid = addLiving(data, { xing: "遗", ming: "腹", embryonic: 1, age: 1, jinjie: 1 });
    (data.embryonicRole.objs as Record<string, { id: number; day: number }>)[String(kid)] = { id: kid, day: 300 };
    expect(settleEnding(data, cfg)).toBeNull();
    expect(data.base.endingExtinct).toBeUndefined();
  });

  it("从未有过族人的空档不判灭族", () => {
    const data = newSave();
    data.base.year = 50;
    expect(settleEnding(data, cfg)).toBeNull();
    expect(endingInfoOf(data, cfg)).toBeNull();
  });

  it("先传承后灭族：灭族优先记录，endingInfoOf 给灭族", () => {
    const { data, id } = withMember(LEGACY_END_YEAR);
    expect(settleEnding(data, cfg)?.kind).toBe("legacy");
    data.base.year = 150;
    data.roleInfo1.objs[String(id)]!.death = 1;
    const e = settleEnding(data, cfg);
    expect(e?.kind).toBe("extinct");
    expect(data.base.endingExtinct).toBe(150);
    expect(endingInfoOf(data, cfg)?.kind).toBe("extinct");
  });
});

describe("结局窗", () => {
  it("注册表含 shell.ending，且没有功能栏入口（二线窗口）", () => {
    expect(endingWindows.map((w) => w.id)).toEqual([ENDING_WINDOW_ID]);
    expect("entry" in endingWindows[0]!).toBe(false);
    expect(ENDING_WINDOW_ID).toBe("shell.ending");
  });

  it("传承档：标题/要点/继续传承按钮", () => {
    const { data } = withMember(LEGACY_END_YEAR);
    settleEnding(data, cfg);
    const html = renderToString(createElement(EndingWindow, { ctx: windowCtx(data) }));
    expect(html).toContain("data-ending-kind=\"legacy\"");
    expect(html).toContain("传承结局 · 百年世家");
    expect(html).toContain("ending-continue");
    expect(html).toContain("在世族人");
    expect(html).not.toContain("ending-restart");
  });

  it("灭族档：标题/重开新档/留在族谱按钮", () => {
    const { data, id } = withMember(12);
    data.roleInfo1.objs[String(id)]!.death = 1;
    settleEnding(data, cfg);
    const html = renderToString(createElement(EndingWindow, { ctx: windowCtx(data) }));
    expect(html).toContain("data-ending-kind=\"extinct\"");
    expect(html).toContain("灭族结局 · 香火断绝");
    expect(html).toContain("ending-restart");
    expect(html).toContain("ending-close");
  });

  it("无结局档：提示暂无结局", () => {
    const data = newSave();
    const html = renderToString(createElement(EndingWindow, { ctx: windowCtx(data) }));
    expect(html).toContain("data-ending-kind=\"none\"");
    expect(html).toContain("暂无结局");
  });
});

describe("GameSession 日结算直开结局窗", () => {
  it("立族满 100 年跨日时 emit 直开窗包，同一结局次日不再重复 emit", () => {
    const session = new GameSession({ storage: new MemoryStorage() });
    session.newGame();
    session.start();
    addLiving(session.data);
    session.data.base.year = LEGACY_END_YEAR;
    session.data.base.month = 12;
    session.data.base.day = 30;
    session.clock.restore({ year: LEGACY_END_YEAR, month: 12, day: 30 });
    const got: Array<{ type?: unknown; payload?: Record<string, unknown> }> = [];
    const unsub = subscribeEvents((p) => got.push(p as unknown as { payload?: Record<string, unknown> }));
    session.advanceDays(1);
    const endingPkts = got.filter((p) => p.payload && p.payload.openWindow === "shell.ending");
    expect(endingPkts).toHaveLength(1);
    expect((endingPkts[0]!.payload as { details?: { ending?: string } }).details?.ending).toBe("legacy");
    expect(Number(session.data.base.endingLegacy)).toBeGreaterThanOrEqual(LEGACY_END_YEAR);
    session.advanceDays(1);
    expect(got.filter((p) => p.payload && p.payload.openWindow === "shell.ending")).toHaveLength(1);
    unsub();
    session.stopAutosave();
  });
});
