/**
 * 体验打磨第 7 批回归：
 * - 产业窗：未建成（count<=0）的产业只渲染一张摘要卡 + 一句说明，不再平铺 6 个未建成槽与禁用扩建按钮；
 *   建成（count>0）后恢复正常槽位列表（派人 / 扩建按钮在）。
 * - 仙峰窗：安排成员默认收起（summary 提示可派人数），评价阶门槛提示挪进「仙峰精进」卡并说明不影响当前等级使用。
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import { createSeededRandom } from "../../src/core/random.js";
import { ensureEstateRow } from "../../src/core/estate.js";
import { EstateWindowView, type EconomyWindowCtx } from "../../src/ui/windows/EstateWindow.js";
import { PeakWindow } from "../../src/ui/windows/PeakWindow.js";
import type { SaveData } from "../../src/core/types.js";
import { addMember, newSave } from "./fixture-helpers.js";

const deps = { config: defaultGameConfig, rng: createSeededRandom(7) };

function fakeCtx(data: SaveData): EconomyWindowCtx {
  return { data, mutate: (fn) => fn(), close: () => {}, open: () => {}, payload: undefined, refresh: () => {} };
}

describe("产业窗：未建成产业摘要卡", () => {
  it("count<=0 只出摘要卡与说明，不渲染槽位列表", () => {
    const data = newSave();
    ensureEstateRow(data, deps as never, 101);
    const html = renderToStaticMarkup(createElement(EstateWindowView, { ctx: fakeCtx(data), deps: deps as never }));
    expect(html).toContain('data-testid="estate-card-101"');
    expect(html).toContain('data-testid="estate-unbuilt-101"');
    expect(html).toContain("未建成");
    expect(html).toContain("该产业尚未建成");
    // 未建成卡内不出现槽位行与扩建/派人按钮
    expect(html).not.toContain("wx-eco-slot");
    expect(html).not.toContain("扩建（");
  });

  it("count>0 恢复正常槽位列表（可扩建，不显示未建成说明）", () => {
    const data = newSave();
    const row = ensureEstateRow(data, deps as never, 101);
    row.count = 2;
    const html = renderToStaticMarkup(createElement(EstateWindowView, { ctx: fakeCtx(data), deps: deps as never }));
    expect(html).toContain('data-testid="estate-card-101"');
    expect(html).not.toContain('data-testid="estate-unbuilt-101"');
    expect(html).toContain("wx-eco-slot");
    expect(html).toContain("扩建（");
  });
});

describe("仙峰窗：安排成员默认收起 + 升级门槛提示归位", () => {
  function peakHtml(): string {
    const data = newSave();
    data.xFInfo.objs["30101"] = { id: 30101, lv: 1, num: [] };
    addMember(data, { stamp: 1, tianz: 1, flairId: 1 } as never, { gongfa: [], gongfaAdd: {} } as never);
    return renderToStaticMarkup(createElement(PeakWindow, { ctx: fakeCtx(data) }));
  }

  it("安排成员区带折叠摘要（默认收起），不再把 39 行候选直接铺开", () => {
    const html = peakHtml();
    expect(html).toContain("安排成员");
    expect(html).toContain("点开选人：当前槽位可派");
    expect(html).toContain('aria-expanded="false"');
  });

  it("评价阶不足提示在仙峰精进卡里（说明是升级门槛、不影响当前等级安排成员）", () => {
    const html = peakHtml();
    expect(html).toContain('data-testid="peak-title-lock-hint"');
    expect(html).toContain("升级下一级需评价阶达到");
    expect(html).toContain("当前等级的容量与加成不受影响");
  });
});
