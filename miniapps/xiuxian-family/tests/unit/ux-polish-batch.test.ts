/**
 * 体验打磨第 4 批回归（全窗口巡检修复）：
 * - 功法窗成员行不再嵌套按钮：成员名改成带 wx-cul-member-name-btn 的 44px 按钮（gongfa-member-<id>）；
 * - 历练窗选人区默认收起（手风琴）：24 行都在、有选人按钮，但不渲染候选/推荐/派遣，直到点开；
 * - 排名窗提示文案常量导出。
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import { createSeededRandom } from "../../src/core/random.js";
import { GongfaWindow } from "../../src/ui/windows/GongfaWindow.js";
import { LilianWindowView } from "../../src/ui/windows/LilianWindow.js";
import { PAIMING_INFO_HINT } from "../../src/ui/windows/PaimingWindow.js";
import type { SaveData } from "../../src/core/types.js";
import { addMember, newSave } from "./fixture-helpers.js";

const deps = { config: defaultGameConfig, rng: createSeededRandom(7) };

function ctxOf(data: SaveData, over: Record<string, unknown> = {}) {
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

describe("功法窗：成员行不再嵌套按钮", () => {
  it("成员名是独立的 44px 样式按钮（gongfa-member-<id>），不再把整行做成按钮", () => {
    const data = newSave();
    data.jzttInfo.id = 201;
    data.jzttInfo.lv = 99;
    const rows = defaultGameConfig.rows("lz_gong") as Array<{ id: number; guard_id: number; type: number }>;
    const gongId = Number(rows.find((r) => Number(r.guard_id) === 201 && Number(r.type) === 3)?.id);
    expect(gongId).toBeGreaterThan(0);
    data.gfInfo.objs[String(gongId)] = { id: gongId, lv: 1, num: [] };
    const id = addMember(data, { xing: "王", ming: "一", sex: 1, jinjie: 5, age: 20, tianz: 80, stamp: 1, embryonic: 0, death: 0 } as never);
    const html = renderToStaticMarkup(createElement(GongfaWindow, { ctx: ctxOf(data) as never }));
    expect(html).toContain('class="wx-cul-member-name-btn"');
    expect(html).toContain('data-testid="gongfa-member-' + id + '"');
    expect(html).not.toContain('data-testid="gongfa-member-" aria-pressed');
  });
});

describe("历练窗：选人区默认收起", () => {
  it("24 个历练地都在、有「选人」按钮，但初始不渲染候选/推荐/派遣", () => {
    const data = newSave();
    addMember(data, { xing: "探", ming: "者", stamp: 1, embryonic: 0, death: 0, age: 30, jinjie: 50, tianz: 90 } as never);
    const html = renderToStaticMarkup(createElement(LilianWindowView, { ctx: ctxOf(data), deps }));
    expect((html.match(/data-testid="lilian-row-/g) ?? []).length).toBe(24);
    expect((html.match(/data-testid="lilian-expand-/g) ?? []).length).toBeGreaterThan(0);
    expect(html).toContain("选人");
    expect(html).not.toContain('data-testid="lilian-pick-');
    expect(html).not.toContain('data-testid="lilian-dispatch-');
    expect(html).not.toContain('data-testid="lilian-recommend-');
  });

  it("无候选成员时仍给出空态（不显示选人按钮）", () => {
    const data = newSave();
    const html = renderToStaticMarkup(createElement(LilianWindowView, { ctx: ctxOf(data), deps }));
    expect(html).toContain("暂无可派成员");
    expect(html).not.toContain('data-testid="lilian-expand-');
  });
});

describe("排名窗提示文案", () => {
  it("提示指向天资 / 灵根 / 印记榜的说明入口", () => {
    expect(PAIMING_INFO_HINT).toContain("天资");
    expect(PAIMING_INFO_HINT).toContain("灵根");
    expect(PAIMING_INFO_HINT).toContain("印记");
  });
});
