/**
 * 键盘焦点兜底守卫（第 42 批：宝库自绘按钮/下拉原为 UA 默认黑框）
 *
 * 口径：
 * - 直接读取 base.css 文本、去注释后提取规则块，不依赖 jsdom。
 * - 兜底规则以 `:where(button:not([disabled])` 开头、以 `:focus-visible` 收尾，
 *   让按钮/链接/下拉/文本输入/[role=button]/可聚焦容器统一走金色焦点环。
 * - 复选框与单选框被排除（开关组件用隐藏 input + 轨道描边表达焦点）。
 * - 既有 `.wx-btn` 等具名焦点规则必须保留，且兜底规则追加在其后。
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const BASE_CSS = fileURLToPath(new URL("../../src/ui/styles/base.css", import.meta.url));
const STRIPPED_CSS = readFileSync(BASE_CSS, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

type CssRule = {
  readonly selector: string;
  readonly body: string;
  readonly index: number;
};

/** 去注释后的顶层规则扫描：base.css 无嵌套块，`选择器 { 声明 }` 即可完整切分。 */
function parseRules(css: string): CssRule[] {
  const rules: CssRule[] = [];
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    rules.push({ selector: match[1].trim().replace(/\s+/g, " "), body: match[2], index: match.index ?? 0 });
  }
  return rules;
}

const rules = parseRules(STRIPPED_CSS);
const fallbackSelector = ':where(button:not([disabled])';
const fallbackRules = rules.filter(
  (rule) => rule.selector.includes(fallbackSelector) && rule.selector.endsWith(":focus-visible"),
);
const fallback = fallbackRules[0];
const namedRule = rules.find((rule) => rule.selector === ":where(.wx-btn, .wx-scroll, .wx-avatar):focus-visible");

describe("base.css 键盘焦点兜底规则（第 42 批）", () => {
  it("① 兜底规则存在（≥1），选择器含 :where(button:not([disabled]) 且以 :focus-visible 收尾", () => {
    expect(fallbackRules.length).toBeGreaterThanOrEqual(1);
    expect(fallback).toBeDefined();
    expect(fallback.selector.startsWith(fallbackSelector)).toBe(true);
    expect(fallback.selector.endsWith(":focus-visible")).toBe(true);
  });

  it("② 选择器覆盖按钮、链接、下拉、文本域、文本输入、role=button 与可聚焦容器", () => {
    expect(fallback).toBeDefined();
    for (const token of [
      "button",
      "a[href]",
      "select",
      "textarea",
      "input",
      '[role="button"]',
      '[tabindex]:not([tabindex="-1"])',
    ]) {
      expect(fallback.selector, token).toContain(token);
    }
  });

  it("③ 文本输入排除 hidden / checkbox / radio，按钮类排除 disabled", () => {
    expect(fallback).toBeDefined();
    for (const token of [
      ':not([type="hidden"])',
      ':not([type="checkbox"])',
      ':not([type="radio"])',
      "button:not([disabled])",
      "select:not([disabled])",
      "textarea:not([disabled])",
      'input:not([disabled])',
    ]) {
      expect(fallback.selector, token).toContain(token);
    }
  });

  it("④ 规则体使用既有金色焦点环：2px solid var(--wx-gold) 与 2px 外偏移", () => {
    expect(fallback).toBeDefined();
    expect(fallback.body).toContain("outline: 2px solid var(--wx-gold);");
    expect(fallback.body).toContain("outline-offset: 2px;");
    expect(fallback.body).not.toContain("--wx-ink-faint");
  });

  it("⑤ 既有 .wx-btn 等具名焦点规则仍在，且兜底规则追加在其后", () => {
    expect(fallback).toBeDefined();
    expect(namedRule).toBeDefined();
    expect(namedRule?.body).toContain("outline: 2px solid var(--wx-gold);");
    expect(namedRule?.body).toContain("outline-offset: 2px;");
    expect(fallback.index).toBeGreaterThan(namedRule?.index ?? Number.POSITIVE_INFINITY);
  });
});
