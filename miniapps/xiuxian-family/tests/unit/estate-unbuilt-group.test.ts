/**
 * 产业窗未建成区紧凑清单（SSR + CSS 文本断言）：
 * 全未建成时只出一张「未建成产业」卡，一行一座（小图 + 名称/座数/品阶 + 未建成标签 + 单产），共用一条说明；
 * 已建成产业仍走原岗位卡（可扩建/派人）；全部建成时未建成区整块消失。
 */
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import { ensureEstateRow, listEstates } from "../../src/core/estate.js";
import { createSeededRandom } from "../../src/core/random.js";
import type { SaveData } from "../../src/core/types.js";
import { EstateWindowView, type EconomyWindowCtx } from "../../src/ui/windows/EstateWindow.js";
import { newSave } from "./fixture-helpers.js";

const deps = { config: defaultGameConfig, rng: createSeededRandom(7) };

function fakeCtx(data: SaveData): EconomyWindowCtx {
  return { data, mutate: (fn) => fn(), close: () => {}, open: () => {}, payload: undefined, refresh: () => {} };
}

function renderEstate(data: SaveData): string {
  return renderToStaticMarkup(createElement(EstateWindowView, { ctx: fakeCtx(data), deps: deps as never }));
}

function countOf(html: string, needle: string): number {
  return html.split(needle).length - 1;
}

/** 统计类名 token 出现次数：前后不能是字母/数字/下划线/连字符，避免把前缀误计成同一类名。 */
function countToken(html: string, token: string): number {
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return (html.match(new RegExp(`(?<![A-Za-z0-9_-])${escaped}(?![A-Za-z0-9_-])`, "g")) ?? []).length;
}

describe("产业窗：未建成产业紧凑清单", () => {
  it("全未建成：一张未建成产业卡，一行一座，说明只出现一次", () => {
    const data = newSave();
    const total = listEstates(data, deps as never).length;
    const html = renderEstate(data);
    expect(html).toContain('data-testid="estate-unbuilt-group"');
    expect(html).toContain("未建成产业");
    expect(html).toContain('data-testid="estate-card-101"');
    expect(html).toContain('data-testid="estate-unbuilt-101"');
    expect(countOf(html, "该产业尚未建成")).toBe(1);
    expect(html).not.toContain("wx-eco-grid");
    expect(html).not.toContain("wx-eco-slot");
    expect(html).not.toContain("扩建（");
    expect(countToken(html, "wx-eco-unbuilt-row")).toBe(total);
    expect(countToken(html, "wx-eco-unbuilt-art")).toBe(total);
  });

  it("一座建成：该座走原岗位卡，其余仍在未建成清单，说明仍只一条", () => {
    const data = newSave();
    ensureEstateRow(data, deps as never, 101).count = 2;
    const total = listEstates(data, deps as never).length;
    const html = renderEstate(data);
    expect(html).toContain("wx-eco-grid");
    expect(html).toContain("wx-eco-slot");
    expect(html).toContain("扩建（");
    expect(html).toContain('data-testid="estate-card-101"');
    expect(html).not.toContain('data-testid="estate-unbuilt-101"');
    expect(html).toContain('data-testid="estate-unbuilt-group"');
    expect(countOf(html, "该产业尚未建成")).toBe(1);
    expect(countToken(html, "wx-eco-unbuilt-row")).toBe(total - 1);
  });

  it("全部建成：未建成区整块消失，全部走岗位卡", () => {
    const data = newSave();
    for (const e of listEstates(data, deps as never)) {
      data.chanyInfo.objs[String(e.id)].count = 2;
    }
    const html = renderEstate(data);
    expect(html).not.toContain("estate-unbuilt-group");
    expect(html).not.toContain("该产业尚未建成");
    expect(html).toContain("wx-eco-grid");
    expect(html).toContain('data-testid="estate-card-101"');
  });

  it("未建成行名称去掉 ×0 冗余计数：神宝阁长名行不再带座×0（已建成卡口径不变）", () => {
    const data = newSave();
    const html = renderEstate(data);
    expect(html).toContain('data-testid="estate-unbuilt-107"');
    expect(html).toContain("神宝阁（品阶 6）");
    expect(html).not.toContain("×0");

    ensureEstateRow(data, deps as never, 101).count = 2;
    const builtHtml = renderEstate(data);
    expect(builtHtml).toContain("灵田（块×2 · 品阶 1）");
    expect(builtHtml).toContain("神宝阁（品阶 6）");
    expect(builtHtml).not.toContain("×0");
  });
});

describe("产业窗：未建成清单样式", () => {
  const css = readFileSync(new URL("../../src/ui/styles/economy.css", import.meta.url), "utf8");

  it(".wx-eco-unbuilt-row 规则块为可换行 flex 行", () => {
    const rule = css.match(/\.wx-eco-unbuilt-row\s*\{[^}]*\}/)?.[0] ?? "";
    expect(rule).toContain("display: flex");
    expect(rule).toContain("flex-wrap: wrap");
  });

  it(".wx-eco-unbuilt-art 规则块为 32px 小图", () => {
    const rule = css.match(/\.wx-eco-unbuilt-art\s*\{[^}]*\}/)?.[0] ?? "";
    expect(rule).toContain("width: 32px");
    expect(rule).toContain("height: 32px");
  });
});
