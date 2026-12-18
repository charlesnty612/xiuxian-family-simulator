// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/**
 * 手机浏览器静态口径：index.html 的移动端元信息、响应式断点、壳层安全区留白。
 * 放 node 环境（jsdom 下 import.meta.url 不是 file 协议，读不到仓库文件）。
 */

const INDEX = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
const RESPONSIVE = readFileSync(new URL("../../src/ui/styles/responsive.css", import.meta.url), "utf8");
const SHELL = readFileSync(new URL("../../src/ui/styles/shell.css", import.meta.url), "utf8");
const BASE = readFileSync(new URL("../../src/ui/styles/base.css", import.meta.url), "utf8");

describe("移动端静态口径（index.html / 样式表）", () => {
  it("index.html：viewport-fit=cover + theme-color + favicon + 禁用电话识别", () => {
    expect(INDEX).toMatch(/name="viewport"[^>]*viewport-fit=cover/);
    expect(INDEX).toMatch(/name="theme-color"/);
    expect(INDEX).toMatch(/rel="icon"[^>]*href="\/favicon\.svg"/);
    expect(INDEX).toMatch(/name="format-detection"/);
    // 固定浅色主题：阻止手机浏览器 / WebView 自动深色改色破坏对比度
    expect(INDEX).toMatch(/name="color-scheme"\s+content="only light"/);
  });

  it("窄屏（≤520）资源 chip 改列式五等分；手机横屏（≤440 高）顶栏压成一行", () => {
    const narrowBlock = /@media \(max-width: 520px\) \{([\s\S]*?)\n\}/.exec(RESPONSIVE);
    expect(narrowBlock).not.toBeNull();
    expect(narrowBlock![1]).toMatch(/grid-template-columns: repeat\(5, minmax\(0, 1fr\)\)/);
    expect(narrowBlock![1]).toMatch(/\.wx-shell-resource-chip \{[^}]*flex-direction: column/);
    expect(RESPONSIVE).toMatch(/@media \(orientation: landscape\) and \(max-height: 440px\)/);
    const compact = RESPONSIVE.slice(RESPONSIVE.indexOf("(orientation: landscape) and (max-height: 440px)"));
    expect(compact).toMatch(/\.wx-shell-topbar \{[^}]*flex-wrap: nowrap/);
  });

  it("窄屏资源 chip 的名称标签可见（第 50 批取代第 45 批 sr-only 方案）", () => {
    const narrowBlock = /@media \(max-width: 520px\) \{([\s\S]*?)\n\}/.exec(RESPONSIVE);
    expect(narrowBlock).not.toBeNull();
    const labelSelector = ".wx-shell-resource-chip .wx-shell-chip-label";
    // 该选择器的规则只允许一条，且必须落在 520 块内（不是全局/其它断点）。
    const rules = [...RESPONSIVE.matchAll(/\.wx-shell-resource-chip \.wx-shell-chip-label \{([^}]*)\}/g)];
    expect(rules.length).toBe(1);
    expect(RESPONSIVE.replace(narrowBlock![0], "")).not.toContain(labelSelector);
    const inBlock = /\.wx-shell-resource-chip \.wx-shell-chip-label \{([^}]*)\}/.exec(narrowBlock![1]);
    expect(inBlock).not.toBeNull();
    const body = inBlock![1] as string;
    // 名称可见：不做视觉隐藏（sr-only 三件套一票否决），改为 11px 小字标签。
    expect(body).not.toMatch(/display:\s*none/);
    expect(body).not.toMatch(/position:\s*absolute/);
    expect(body).not.toMatch(/clip-path/);
    expect(body).toMatch(/font-size:\s*var\(--wx-font-2xs\)/);
    expect(body).toMatch(/line-height:\s*1\.1/);
    expect(body).toMatch(/text-align:\s*center/);
    expect(body).toMatch(/max-width:\s*100%/);
  });

  it("壳层安全区：顶栏避让刘海、底栏避让横屏刘海与 Home 条", () => {
    expect(SHELL).toMatch(/\.wx-shell-topbar \{[^}]*env\(safe-area-inset-top/);
    expect(SHELL).toMatch(/env\(safe-area-inset-left/);
    expect(SHELL).toMatch(/env\(safe-area-inset-right/);
    expect(SHELL).toMatch(/env\(safe-area-inset-bottom/);
    expect(BASE).toMatch(/overscroll-behavior: none/);
  });
});
