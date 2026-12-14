/**
 * 出售按钮语义回归（SSR renderToStaticMarkup）：
 * 库房每行「出售 1 件」= secondary、「出售全部」= 唯一 danger；
 * 宝物每卡「出售 1 件」= ghost、「出售全部」= 唯一 danger，
 * 「装备给X」保持 secondary，全窗 primary 仅「一键分配」。
 * 另锁禁用原因：库存 2 件两按钮可用；库存 1 件「出售全部」禁用并提示；
 * 不可售道具（award 缺失）两按钮禁用。lz_prop 全表 60 行均有合法 award，
 * 故不可售场景用仅剥离该道具 award 的配置包装稳定构造（不改 core/data）。
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { defaultGameConfig, type ConfigRow, type GameConfig } from "../../src/core/configRuntime.js";
import { createSeededRandom } from "../../src/core/random.js";
import type { SaveData } from "../../src/core/types.js";
import { addProp, listProps } from "../../src/core/propStore.js";
import { addBaowu } from "../../src/core/marriage.js";
import { KuFangWindowView } from "../../src/ui/windows/KuFangWindow.js";
import { BaowuWindowView } from "../../src/ui/windows/BaowuWindow.js";
import { addMember, newSave } from "./fixture-helpers.js";

function ctxOf(data: SaveData) {
  return {
    data,
    mutate: (fn: () => void) => fn(),
    close: () => undefined,
    open: () => undefined,
    payload: undefined,
    refresh: () => undefined,
  };
}

const deps = { config: defaultGameConfig, rng: createSeededRandom(7) };

function renderKufang(data: SaveData, config: GameConfig = defaultGameConfig): string {
  return renderToStaticMarkup(
    createElement(KuFangWindowView, { ctx: ctxOf(data) as never, deps: { config, rng: createSeededRandom(7) } as never }),
  );
}

function renderBaowu(data: SaveData): string {
  return renderToStaticMarkup(
    createElement(BaowuWindowView, { ctx: ctxOf(data) as never, deps: deps as never }),
  );
}

interface Btn {
  attrs: string;
  cls: string;
  text: string;
}

/** 引号感知：从 start 起找开标签结束的 ">"（引号内的 ">" 不算），未找到返回 -1。 */
function openTagEnd(html: string, start: number): number {
  let quote = "";
  for (let i = start; i < html.length; i += 1) {
    const ch = html[i]!;
    if (quote) {
      if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ">") {
      return i;
    }
  }
  return -1;
}

/** 从片段抽全部 button（WxButton 不嵌套 button；开标签按引号感知截取，title 含 ">" 不截断）。 */
function buttonsIn(fragment: string): Btn[] {
  const out: Btn[] = [];
  let from = 0;
  for (;;) {
    const start = fragment.indexOf("<button", from);
    if (start < 0) break;
    const next = fragment[start + 7];
    if (next !== " " && next !== ">" && next !== "\t" && next !== "\n") {
      from = start + 7;
      continue;
    }
    const gt = openTagEnd(fragment, start);
    if (gt < 0) break;
    const close = fragment.indexOf("</button>", gt + 1);
    if (close < 0) break;
    const attrs = fragment.slice(start, gt + 1);
    const html = fragment.slice(start, close + "</button>".length);
    const cls = attrs.match(/class="([^"]*)"/)?.[1] ?? "";
    const text = html.replace(/<[^>]+>/g, "").trim();
    out.push({ attrs, cls, text });
    from = close + "</button>".length;
  }
  return out;
}

/** 按「行首 div / 卡片 article」起点切片段，并用闭合标签界截断，片段从起点本身开始。 */
function fragmentsFrom(html: string, startRe: RegExp, endTag: string): string[] {
  const starts = Array.from(html.matchAll(new RegExp(startRe.source, "g"))).map((m) => m.index ?? 0);
  return starts.map((s, i) => {
    const next = i + 1 < starts.length ? starts[i + 1]! : html.length;
    const close = html.indexOf(endTag, s);
    const end = close >= 0 && close + endTag.length <= next ? close + endTag.length : next;
    return html.slice(s, end);
  });
}

const ROW_START = /<div[^>]*data-testid="kufang-row-\d+"/g;
const CARD_START = /<article[^>]*wx-bao-card/g;

describe("出售按钮语义：库房", () => {
  it("每行「出售 1 件」为 secondary，「出售全部」为行内唯一 danger", () => {
    const data = newSave();
    addProp(data, 4101, 3);
    addProp(data, 4201, 1);
    const html = renderKufang(data);
    const rows = fragmentsFrom(html, ROW_START, "</div>");
    const rowMarkers = Array.from(html.matchAll(/data-testid="kufang-row-\d+"/g));
    expect(rows.length).toBe(rowMarkers.length);
    expect(rows.length).toBe(2);

    for (const row of rows) {
      expect(row.match(/wx-btn-danger/g) ?? []).toHaveLength(1);
      expect(row.match(/wx-btn-secondary/g) ?? []).toHaveLength(1);
      const btns = buttonsIn(row);
      expect(btns).toHaveLength(2);
      const sellOne = btns.find((b) => b.text.startsWith("出售 1 件"));
      const sellAll = btns.find((b) => b.text.startsWith("出售全部"));
      expect(sellOne).toBeDefined();
      expect(sellAll).toBeDefined();
      expect(sellOne!.cls).toContain("wx-btn-secondary");
      expect(sellOne!.cls).not.toContain("wx-btn-danger");
      expect(sellAll!.cls).toContain("wx-btn-danger");
      expect(sellAll!.cls).not.toContain("wx-btn-secondary");
    }
  });
});

describe("出售按钮语义：宝物", () => {
  it("每卡「出售 1 件」为 ghost、「出售全部」为唯一 danger，装备给X 仍为 secondary，全窗 primary 仅一键分配", () => {
    const data = newSave();
    addMember(data, { xing: "测", ming: "试", death: 0, embryonic: 0, age: 20, jinjie: 1 } as never);
    addBaowu(data, 210101, 2);
    const html = renderBaowu(data);

    const cards = fragmentsFrom(html, CARD_START, "</article>");
    expect(cards).toHaveLength(1);
    const card = cards[0]!;
    expect(card).toContain("</article>");
    expect(card.match(/wx-btn-danger/g) ?? []).toHaveLength(1);

    const btns = buttonsIn(card);
    const sellOne = btns.filter((b) => b.text.startsWith("出售 1 件"));
    const sellAll = btns.filter((b) => b.text.startsWith("出售全部"));
    const equip = btns.filter((b) => b.text.startsWith("装备给"));
    expect(sellOne).toHaveLength(1);
    expect(sellAll).toHaveLength(1);
    expect(equip).toHaveLength(1);
    expect(sellOne[0]!.cls).toContain("wx-btn-ghost");
    expect(sellOne[0]!.cls).not.toContain("wx-btn-danger");
    expect(sellAll[0]!.cls).toContain("wx-btn-danger");
    expect(equip[0]!.cls).toContain("wx-btn-secondary");
    expect(card.match(/wx-btn-secondary/g)?.length ?? 0).toBeGreaterThanOrEqual(1);

    expect(html.match(/wx-btn-primary/g) ?? []).toHaveLength(1);
    const primary = buttonsIn(html).filter((b) => b.cls.includes("wx-btn-primary"));
    expect(primary).toHaveLength(1);
    expect(primary[0]!.text).toBe("一键分配");
  });
});

describe("出售按钮语义：库房禁用原因回归锁", () => {
  it("库存 2 件时两出售按钮均可用且无禁用原因", () => {
    const data = newSave();
    addProp(data, 4101, 2);
    const html = renderKufang(data);
    const rows = fragmentsFrom(html, ROW_START, "</div>");
    expect(rows).toHaveLength(1);
    const btns = buttonsIn(rows[0]!);
    expect(btns).toHaveLength(2);
    for (const b of btns) {
      expect(b.attrs).not.toContain(" disabled");
      expect(b.cls).not.toContain("wx-btn-has-reason");
    }
    expect(rows[0]!).not.toContain("用「出售 1 件」即可");
    expect(rows[0]!).not.toContain("该道具不可出售");
  });

  it("库存 1 件时「出售全部」禁用并提示用「出售 1 件」即可", () => {
    const data = newSave();
    addProp(data, 4101, 1);
    const html = renderKufang(data);
    const rows = fragmentsFrom(html, ROW_START, "</div>");
    expect(rows).toHaveLength(1);
    const btns = buttonsIn(rows[0]!);
    const sellOne = btns.find((b) => b.text.startsWith("出售 1 件"));
    const sellAll = btns.find((b) => b.text.startsWith("出售全部"));
    expect(sellOne).toBeDefined();
    expect(sellAll).toBeDefined();
    expect(sellOne!.attrs).not.toContain(" disabled");
    expect(sellAll!.attrs).toContain(" disabled");
    expect(sellAll!.cls).toContain("wx-btn-has-reason");
    expect(sellAll!.text).toContain("库存仅 1 件");
    expect(sellAll!.text).toContain("用「出售 1 件」即可");
    expect(sellAll!.attrs).toContain('title="库存仅 1 件，用「出售 1 件」即可"');
  });

  it("不可售道具（award 缺失）两按钮禁用并含该道具不可出售", () => {
    const data = newSave();
    addProp(data, 4101, 2);
    const base = defaultGameConfig;
    const config: GameConfig = {
      ...base,
      row<T extends ConfigRow = ConfigRow>(table: string, id: number): T | undefined {
        const row = base.row<T>(table, id);
        if (table === "lz_prop" && id === 4101 && row) return { ...row, award: "" } as T;
        return row;
      },
    };
    const view = listProps(data, config);
    expect(view).toHaveLength(1);
    expect(view[0]!.sell).toBeNull();

    const html = renderKufang(data, config);
    const rows = fragmentsFrom(html, ROW_START, "</div>");
    expect(rows).toHaveLength(1);
    const btns = buttonsIn(rows[0]!);
    expect(btns).toHaveLength(2);
    for (const b of btns) {
      expect(b.attrs).toContain(" disabled");
      expect(b.text).toContain("该道具不可出售");
      expect(b.attrs).toContain('title="该道具不可出售（没有出售价）"');
    }
  });
});
