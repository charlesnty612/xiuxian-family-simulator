/**
 * P3-D 产业与养成窗口单测（node + renderToStaticMarkup + 纯函数）。
 * 覆盖：素材映射（estateArt/totemArt/beastArt/iconForResource/iconForOpen）、
 * Estate/Totem/KuFang 空与非空渲染、出售确认文案纯函数、禁用原因、guide 锚点。
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement, type ReactElement } from "react";
import { defaultGameConfig, type GameConfig } from "../../src/core/configRuntime.js";
import { createSeededRandom } from "../../src/core/random.js";
import type { SaveData } from "../../src/core/types.js";
import { beastArt, estateArt, iconForOpen, iconForResource, totemArt } from "../../src/ui/assets/index.js";
import { EstateWindowView, isEstateLocked, type EconomyWindowCtx } from "../../src/ui/windows/EstateWindow.js";
import { TotemWindowView, totemExpRatio } from "../../src/ui/windows/TotemWindow.js";
import { KuFangWindowView, kufangPropArt, kufangSellConfirmText } from "../../src/ui/windows/KuFangWindow.js";
import { ResourceWindowView, resourceAmounts } from "../../src/ui/windows/ResourceWindow.js";
import { PrestigeWindowView, prestigePromoteReason } from "../../src/ui/windows/PrestigeWindow.js";
import { baowuArtOf, baowuImgOf } from "../../src/ui/windows/BaowuWindow.js";
import { lianqiIconKey } from "../../src/ui/windows/LianqiWindow.js";
import { windowHelpFor } from "../../src/ui/shell/windowHelp.js";
import { ensureEstateRow } from "../../src/core/estate.js";
import { addProp } from "../../src/core/propStore.js";
import { RESOURCE_LABELS } from "../../src/core/resourceLabels.js";
import { addMember, newSave } from "./fixture-helpers.js";
import { readFileSync } from "node:fs";
import { byClass, mediaBlock, parseHtml } from "./ssr-structure.js";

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

const deps = { config: defaultGameConfig, rng: createSeededRandom(42) };

/** 空配置桩：无 lz_estate 行时产业窗走空态。 */
const emptyConfig = {
  row: () => undefined,
  rows: () => [],
  where: () => [],
  group: () => [],
  groupRow: () => undefined,
  tableNames: () => [],
  hasFullBaseline: () => false,
} as unknown as GameConfig;

describe("P3-D 素材映射纯函数", () => {
  it("estateArt(101) 指向 estate_101aa", () => {
    expect(estateArt(101).url).toContain("estate_101aa");
    expect(estateArt("101aa").key).toContain("estate_101aa");
  });
  it("totemArt/beastArt/iconForOpen 按表 img 映射", () => {
    expect(totemArt("201aa").url).toContain("guard_201aa");
    expect(beastArt("4201aa").url).toContain("beast_4201aa");
    expect(iconForOpen(100008).url).toContain("open_100008aa");
    expect(iconForOpen(100004).url).toContain("open_100004aa");
    expect(iconForOpen(100006).url).toContain("open_100006aa");
  });
  it("iconForResource(1..5) 五图标，越界回落 res_1", () => {
    for (let t = 1; t <= 5; t++) expect(iconForResource(t).url).toContain("res_" + t + ".webp");
    expect(iconForResource(99).url).toContain("res_1.webp");
    expect(iconForResource(0).url).toContain("res_1.webp");
  });
  it("baowuImgOf：表行无 img 时回落 baoId；有 img 时用表值", () => {
    expect(baowuImgOf(defaultGameConfig, 210101)).toBe("210101");
    const cfg = { row: () => ({ img: "4201aa" }) } as unknown as GameConfig;
    expect(baowuImgOf(cfg, 1)).toBe("4201aa");
    expect(baowuArtOf(cfg, { baoId: 1 }).url).toContain("beast_4201aa");
  });
  it("kufangPropArt：尸体走 beastArt，奇物 img=0 走功能图标兜底", () => {
    expect(kufangPropArt({ type: 2, img: "4201aa" }).url).toContain("beast_4201aa");
    expect(kufangPropArt({ type: 1, img: 0 }).url).toContain("open_100002aa");
  });
  it("lianqiIconKey 指向炼器功能图标 100008", () => {
    expect(lianqiIconKey()).toContain("100008");
  });
});

describe("P3-D 纯函数：锁定/经验/确认/禁用原因/资源额", () => {
  it("isEstateLocked：count<=0 且六岗全 -1 才整卡未解锁", () => {
    expect(isEstateLocked([-1, -1, -1], 0)).toBe(true);
    expect(isEstateLocked([0, -1], 0)).toBe(false);
    expect(isEstateLocked([-1, -1], 2)).toBe(false);
    expect(isEstateLocked([], 0)).toBe(false);
  });
  it("totemExpRatio 夹在 0..1，满级为 1", () => {
    expect(totemExpRatio(5, 10)).toBeCloseTo(0.5);
    expect(totemExpRatio(20, 10)).toBe(1);
    expect(totemExpRatio(5, null)).toBe(1);
    expect(totemExpRatio(5, 0)).toBe(1);
    expect(totemExpRatio(-1, 10)).toBe(0);
  });
  it("kufangSellConfirmText 含道具名、件数与到账文案", () => {
    const t = kufangSellConfirmText({ propId: 4201, name: "青狼尸", count: 3, gainText: "仙晶×15" });
    expect(t.title).toContain("青狼尸");
    expect(t.title).toContain("×3");
    expect(t.body).toContain("仙晶×15");
    expect(t.body).toContain("不可撤销");
  });
  it("prestigePromoteReason：可升阶无原因；未达门槛给出差额；已顶阶说明", () => {
    const data = newSave();
    data.shijiaInfo.impetus = 3;
    expect(prestigePromoteReason(data, true, 10)).toBeUndefined();
    expect(prestigePromoteReason(data, false, 10)).toContain("还差 7");
    expect(prestigePromoteReason(data, false, null)).toContain("最高阶");
  });
  it("resourceAmounts 与 RESOURCE_LABELS 同源、顺序 1..5", () => {
    const data = newSave();
    const rows = resourceAmounts(data);
    expect(rows.map((r) => r.type)).toEqual([1, 2, 3, 4, 5]);
    expect(rows[0]?.label).toBe(RESOURCE_LABELS[1]);
    expect(rows[0]?.amount).toBe(data.base.gold);
    expect(rows[4]?.amount).toBe(data.dazhenInfo.num ?? 0);
  });
});

function render(el: ReactElement): string {
  return renderToStaticMarkup(el);
}

describe("P3-D EstateWindow 渲染", () => {
  it("空配置时空态（wx-empty）", () => {
    const html = render(createElement(EstateWindowView, { ctx: fakeCtx(newSave()), deps: { config: emptyConfig, rng: createSeededRandom(1) } }));
    expect(html).toContain("尚未建置任何产业行");
    expect(html).toContain("wx-empty");
    expect(html).toContain("estate-window");
  });
  it("非空：产业图、卡片 testid、未解锁标签与扩建禁用原因", () => {
    const data = newSave();
    const r101 = ensureEstateRow(data, deps, 101);
    r101.count = 2;
    const html = render(createElement(EstateWindowView, { ctx: fakeCtx(data), deps }));
    expect(html).toContain("灵田");
    expect(html).toContain("estate_101aa");
    expect(html).toContain("estate-card-101");
    expect(html).toContain("未解锁");
    // count=0 的产业其扩建按钮禁用且带原因（WxButton 写 title）
    expect(html).toContain("该产业尚未建成");
  });
});

/**
 * P3-G：360 视口下产业窗的横向/纵向截断。
 * 结构用 SSR + 极简解析器断言，窄屏行为用 economy.css 的断点块断言。
 */
describe("P3-G 产业窗 360 布局（SSR + 断点）", () => {
  const ECONOMY_CSS = readFileSync(new URL("../../src/ui/styles/economy.css", import.meta.url), "utf8");

  function estateHtml(): string {
    const data = newSave();
    const r101 = ensureEstateRow(data, deps, 101);
    r101.count = 2;
    addMember(data, { xing: "王", ming: "甲", stamp: 200, jinjie: 1 });
    addMember(data, { xing: "王", ming: "乙", stamp: 200, jinjie: 1 });
    return render(createElement(EstateWindowView, { ctx: fakeCtx(data), deps }));
  }

  it("工具条：带窄屏分行类，两个操作按钮都在工具条里", () => {
    const tree = parseHtml(estateHtml());
    const bar = byClass(tree, "wx-eco-toolbar-split");
    expect(bar).toHaveLength(1);
    expect(bar[0].cls).toContain("wx-eco-toolbar");
    const btns = byClass([bar[0]], "wx-btn");
    // 关闭钮已由外壳承载，正文工具条只留「一键取消安排 / 一键安排」两枚。
    expect(btns).toHaveLength(2);
  });

  it("390 断点：一键安排占满一行，其余两枚并排（按钮不会越出右边界）", () => {
    const narrow = mediaBlock(ECONOMY_CSS, "max-width: 390px");
    expect(narrow).toMatch(/\.wx-eco-toolbar-split \.wx-btn\s*\{[^}]*flex:\s*1 1 calc\(50% - var\(--wx-space-xs\)\)/);
    expect(narrow).toMatch(/\.wx-eco-toolbar-split \.wx-btn:first-child\s*\{[^}]*flex:\s*1 1 100%/);
    expect(ECONOMY_CSS).toMatch(/\.wx-eco-toolbar \.wx-btn\s*\{[^}]*max-width:\s*100%/);
  });

  it("候选成员区：正文不再平铺候选人按钮墙，空岗只留一枚「派人 / 换人」触发钮", () => {
    const html = estateHtml();
    const tree = parseHtml(html);
    // 旧版每个空岗都把全量候选人铺成一排「入岗」按钮（V2 §2.2 已废弃）
    expect(byClass(tree, "wx-eco-candidates")).toHaveLength(0);
    expect(html).not.toContain("入岗");
    // 空岗 / 在岗各只留一枚触发钮，选人走抽屉浮层
    const triggers = byClass(tree, "wx-est-pick-btn");
    expect(triggers.length).toBeGreaterThan(0);
    for (const btn of triggers) {
      expect(btn.attrs.style ?? "").not.toMatch(/max-height/);
    }
    // 浮层列表：纵向单列，滚动由抽屉体承接，不在列表容器上做 max-height / overflow-y 截断
    const css = readFileSync(new URL("../../src/ui/styles/win-estate.css", import.meta.url), "utf8");
    const rule = css.match(/\.wx-est-picker-list\s*\{[^}]*\}/)?.[0] ?? "";
    expect(rule).toMatch(/flex-direction:\s*column/);
    expect(rule).not.toMatch(/max-height/);
    expect(rule).not.toMatch(/overflow-y/);
    expect(css).toMatch(/\.wx-est-picker-row\s*\{[^}]*width:\s*100%/);
  });

  it("岗位行：标签与「扩建」按钮是两个 flex 项，不在同一行内联流里重叠", () => {
    const tree = parseHtml(estateHtml());
    const items = byClass(tree, "wx-eco-slot");
    expect(items.length).toBeGreaterThan(0);
    const ruled = ECONOMY_CSS.match(/\.wx-eco-slot-list li\s*\{[^}]*\}/)?.[0] ?? "";
    expect(ruled).toMatch(/display:\s*flex/);
    expect(ruled).toMatch(/flex-wrap:\s*wrap/);
    expect(ruled).toMatch(/gap:/);

    for (const li of items) {
      const label = li.children.filter((n) => n.cls.includes("wx-eco-slot-label"));
      expect(label).toHaveLength(1);
      // 按钮是 li 的孙子（在 .wx-eco-slot-action 里），不是和文字同级的行内流节点
      const directButtons = li.children.filter((n) => n.tag === "button");
      expect(directButtons).toHaveLength(0);
    }
    const expand = byClass(tree, "wx-eco-slot-action").filter((n) => byClass([n], "wx-btn").length > 0);
    expect(expand.length).toBeGreaterThan(0);
    expect(ECONOMY_CSS).toMatch(/\.wx-eco-slot-action \.wx-btn\s*\{[^}]*max-width:\s*100%/);
  });

  it("420 断点：卡片装饰图从 72 降到 48，给文字让位", () => {
    const narrow = mediaBlock(ECONOMY_CSS, "max-width: 420px");
    expect(narrow).toMatch(/\.wx-eco-card-art\s*\{[^}]*width:\s*48px/);
    expect(narrow).toMatch(/\.wx-eco-card-art\s*\{[^}]*height:\s*48px/);
  });
});

describe("P3-D TotemWindow 渲染", () => {
  it("空库存空态 + 供奉按钮禁用原因可见", () => {
    const data = newSave();
    data.jzttInfo.id = 201;
    const html = render(createElement(TotemWindowView, { ctx: fakeCtx(data), deps }));
    expect(html).toContain("库房暂无奇物可供奉");
    expect(html).toContain("wx-empty");
    expect(html).toContain("请先勾选要供奉的奇物");
    expect(html).toContain("totem-qiwu-sacrifice");
  });
  it("非空：guard 图、等级经验条、guide 锚点", () => {
    const data = newSave();
    data.jzttInfo.id = 201;
    data.jzttInfo.qwTime = 0;
    addProp(data, 4101, 2);
    const html = render(createElement(TotemWindowView, { ctx: fakeCtx(data), deps }));
    expect(html).toContain("guard_201aa");
    expect(html).toContain("等级");
    expect(html).toContain("progressbar");
    expect(html).toContain("结算供奉");
    expect(html).toContain('data-guide-id="totem-qiwu-sacrifice"');
    // totem-close 锚点已由外壳关闭钮统一承载（guide/closeAnchors.ts），正文不再自绘关闭钮。
  });
  it("冷却中：供奉禁用原因含剩余天数", () => {
    const data = newSave();
    data.jzttInfo.id = 201;
    data.jzttInfo.qwTime = 5;
    addProp(data, 4101, 1);
    const html = render(createElement(TotemWindowView, { ctx: fakeCtx(data), deps }));
    expect(html).toContain("奇物祭冷却中，还剩 5 天");
  });
});

describe("P3-D KuFangWindow 渲染", () => {
  it("空库存双空态", () => {
    const html = render(createElement(KuFangWindowView, { ctx: fakeCtx(newSave()), deps }));
    expect(html).toContain("暂无奇物库存");
    expect(html).toContain("暂无尸体库存");
    expect(html).toContain("wx-empty");
    expect(html).toContain("库房暂无奇物可供奉");
  });
  it("非空：尸体 beast 图、奇物兜底图标、出售按钮", () => {
    const data = newSave();
    addProp(data, 4101, 3);
    addProp(data, 4201, 1);
    const html = render(createElement(KuFangWindowView, { ctx: fakeCtx(data), deps }));
    expect(html).toContain("beast_4201aa");
    expect(html).toContain("open_100002aa");
    expect(html).toContain("出售 1 件");
    expect(html).toContain("出售全部");
    expect(html).toContain("kufang-row-4201");
  });
});

describe("P3-D ResourceWindow / PrestigeWindow 渲染", () => {
  it("资源窗含五资源图标", () => {
    const html = render(createElement(ResourceWindowView, { ctx: fakeCtx(newSave()) }));
    for (let t = 1; t <= 5; t++) expect(html).toContain("res_" + t + ".webp");
    expect(html).toContain("灵石");
    expect(html).toContain("resource-window");
  });
  it("评价窗：guide 锚点、本地免费文案、未达门槛禁用原因可见", () => {
    const data = newSave();
    // titId=0 时下一阶门槛为 0（可升阶、无禁用原因）；取一星档（下一阶需 50）造未达门槛态。
    data.shijiaInfo.titId = 1;
    data.shijiaInfo.impetus = 0;
    const html = render(createElement(PrestigeWindowView, { ctx: fakeCtx(data), deps }));
    expect(html).toContain('data-guide-id="prestige-promote"');
    // V2 阶段三：升阶规则说明收进标题条 `?` 帮助气泡，正文不再平铺常驻规则说明（口径不变，只换位置）。
    const help = windowHelpFor("economy.prestige").join("");
    expect(help).toContain("无需观看广告");
    expect(help).toContain("三倍等价发放");
    expect(html).not.toContain("无需观看广告");
    expect(html).toContain("还差");
    expect(html).toContain("prestige-window");
  });
});
