/**
 * 第 29 批表现层文案与排版单测：评价窗去重与声势进度条、排行榜说明文字收敛。
 * SSR renderToStaticMarkup，纯 Node 环境（无 useEffect / 墙钟 / DOM 依赖）。
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import type { SaveData } from "../../src/core/types.js";
import type { EconomyWindowCtx } from "../../src/ui/windows/EstateWindow.js";
import { PrestigeWindowView } from "../../src/ui/windows/PrestigeWindow.js";
import { PaimingWindowView, PAIMING_INFO_HINT } from "../../src/ui/windows/PaimingWindow.js";
import { PAIMING_TAB_LIMIT, PAIMING_TABS } from "../../src/core/paiming.js";
import { addMember, depsWith, newSave } from "./fixture-helpers.js";

const deps = depsWith(42);

function fakeCtx(data: SaveData): EconomyWindowCtx {
  return {
    data,
    mutate: (fn: () => void) => fn(),
    close: () => undefined,
    open: () => undefined,
    payload: undefined,
    refresh: () => undefined,
  };
}

function ctxOf(data: SaveData, over: Record<string, unknown> = {}) {
  return {
    data,
    mutate: (fn: () => void) => fn(),
    close: () => undefined,
    open: () => undefined,
    payload: undefined as unknown,
    refresh: () => undefined,
    ...over,
  };
}

function countOf(hay: string, needle: string): number {
  return hay.split(needle).length - 1;
}

/**
 * 第 36 批：Proxy 包一层 config，只改写 lz_clan_title 行的 title；
 * 其它属性/方法用 Reflect.get 原样委托给真实 config。
 */
function depsWithTitleRewrite(rewrite: (id: number, title: string) => string) {
  const base = deps.config;
  const config = new Proxy(base, {
    get(target, prop, receiver) {
      if (prop === "row") {
        return (table: string, id: number) => {
          const row = target.row(table, id);
          if (table !== "lz_clan_title" || !row || typeof row.title !== "string") return row;
          return { ...row, title: rewrite(id, row.title) };
        };
      }
      return Reflect.get(target, prop, receiver);
    },
  });
  return { ...deps, config };
}

describe("评价窗：称号单行、原因去重、进度条与下一阶行合并", () => {
  it("未达门槛（titId=1, impetus=0）：还差文案出现 2 次（title 与原因小字，无 Notice），进度条 0 / 50，称号行合并且无星级行", () => {
    const data = newSave();
    data.shijiaInfo.titId = 1;
    data.shijiaInfo.impetus = 0;
    const html = renderToStaticMarkup(createElement(PrestigeWindowView, { ctx: fakeCtx(data), deps }));

    expect(html).toContain('class="wx-prestige-title"');
    expect(html).toContain('<span class="wx-prestige-title">不入流家族</span>');
    // 正文 Notice 已删：全文只剩 WxButton 的 title 属性与原因小字各一处。
    expect(countOf(html, "还差 50 点声势")).toBe(2);
    expect(html).not.toContain("wx-notice");
    expect(html).toContain('<span class="wx-btn-reason">声势未达下一阶门槛（还差 50 点声势）</span>');
    expect(html).toContain('data-testid="prestige-progress"');
    expect(html).toContain('aria-valuenow="0"');
    expect(html).toContain('aria-valuemax="50"');
    expect(html).toContain("0 / 50");
    expect(html).toContain("不入流家族 · 星 2（同称号升星）");
    expect(html).not.toContain("星级");
  });

  it("当前评价 hint 紧凑写法：阶1 · 星1 · 品阶1（无数字两侧空格）", () => {
    const data = newSave();
    data.shijiaInfo.titId = 1;
    const html = renderToStaticMarkup(createElement(PrestigeWindowView, { ctx: fakeCtx(data), deps }));
    const hint = html.match(/<div class="wx-stat-hint">([^<]*)<\/div>/);
    expect(hint).not.toBeNull();
    expect(hint![1]).toBe("阶1 · 星1 · 品阶1");
  });

  it("达门槛（impetus=50）：无还差文案，进度条满格，按钮不带禁用原因", () => {
    const data = newSave();
    data.shijiaInfo.titId = 1;
    data.shijiaInfo.impetus = 50;
    const html = renderToStaticMarkup(createElement(PrestigeWindowView, { ctx: fakeCtx(data), deps }));

    expect(html).not.toContain("还差");
    expect(html).toContain('data-testid="prestige-progress"');
    expect(html).toContain('aria-valuenow="50"');
    expect(html).not.toContain("wx-btn-has-reason");
    expect(html).not.toContain("wx-btn-reason");
    expect(html).toContain('data-guide-id="prestige-promote"');
    expect(html).not.toContain("disabled");
  });

  it("超门槛（impetus=60）：进度条与 valueText 同口径夹取，显示 50 / 50", () => {
    const data = newSave();
    data.shijiaInfo.titId = 1;
    data.shijiaInfo.impetus = 60;
    const html = renderToStaticMarkup(createElement(PrestigeWindowView, { ctx: fakeCtx(data), deps }));

    expect(html).toContain('aria-valuenow="50"');
    expect(html).toContain("50 / 50");
    expect(html).not.toContain("60 / 50");
  });

  it("门槛为 0（显式 titId=0，下一阶 lz_clan_title#1 门槛 0）：不渲染声势进度条", () => {
    // 代码事实：newSave 默认 titId=1（defaultSave.ts:62），下一阶门槛 50；门槛 0 分支需显式置 0。
    const data = newSave();
    data.shijiaInfo.titId = 0;
    const html = renderToStaticMarkup(createElement(PrestigeWindowView, { ctx: fakeCtx(data), deps }));
    expect(html).toContain('data-testid="prestige-window"');
    expect(html).not.toContain('data-testid="prestige-progress"');
  });

  it("下一阶称号带尾随空白仍判同称号升星（trim 后比较，旧代码必红）", () => {
    const data = newSave();
    data.shijiaInfo.titId = 1;
    const spacedDeps = depsWithTitleRewrite((id, title) => (id > 1 ? title + " " : title));
    const html = renderToStaticMarkup(createElement(PrestigeWindowView, { ctx: fakeCtx(data), deps: spacedDeps }));
    expect(html).toContain("不入流家族 · 星 2（同称号升星）");
  });

  it("下一阶称号确实不同时不出现「同称号升星」提示（防误报）", () => {
    const data = newSave();
    data.shijiaInfo.titId = 1;
    const renamedDeps = depsWithTitleRewrite((id, title) => (id > 1 ? "小家族" : title));
    const html = renderToStaticMarkup(createElement(PrestigeWindowView, { ctx: fakeCtx(data), deps: renamedDeps }));
    expect(html).toContain("小家族 · 星 2");
    expect(html).not.toContain("（同称号升星）");
  });
});

describe("排行窗：说明文字收敛", () => {
  it("默认境界榜：顶部一行提示、口径段无人数尾巴、无旧底部说明", () => {
    const html = renderToStaticMarkup(createElement(PaimingWindowView, { ctx: ctxOf(newSave()), deps }));

    expect(html).toContain("每榜最多 " + PAIMING_TAB_LIMIT + " 名，点姓名看成员详情。");
    expect(html).toContain("境界高者在前");
    expect(html).not.toContain("本榜");
    expect(html).not.toContain("族内成员");
    expect(html).not.toContain("六档品阶配色");
    expect(html).not.toContain("家族成员五榜");

    const hint = html.match(/<p[^>]*data-testid="paiming-info-hint"[^>]*>([^<]*)<\/p>/);
    expect(hint).not.toBeNull();
    expect(hint![1]).toBe(PAIMING_INFO_HINT);
    expect(hint![1]).toContain("天资");
    expect(hint![1]).toContain("灵根");
    expect(hint![1]).toContain("印记");
  });

  it("灵根榜（body）：不渲染无词条提示，保留说明按钮与全部页签", () => {
    const data = newSave();
    addMember(data, { xing: "欧", ming: "阳", jinjie: 3, age: 20, tianz: 88, body: 6 } as never);
    const html = renderToStaticMarkup(
      createElement(PaimingWindowView, { ctx: ctxOf(data, { payload: { tab: "body" } }), deps }),
    );

    expect(html).not.toContain('data-testid="paiming-info-hint"');
    expect(html).toContain('data-testid="paiming-info-open"');
    expect(html).toContain("说明");
    expect(html).toContain('data-testid="paiming-tab"');
    expect((html.match(/role="tab"/g) ?? []).length).toBe(PAIMING_TABS.length);
    for (const tab of PAIMING_TABS) expect(html).toContain(tab.label);
  });
});

describe("PAIMING_INFO_HINT 常量", () => {
  it("仍含三个可看说明的榜单词", () => {
    expect(PAIMING_INFO_HINT).toContain("天资");
    expect(PAIMING_INFO_HINT).toContain("灵根");
    expect(PAIMING_INFO_HINT).toContain("印记");
  });
});
