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

  it("壳层安全区：顶栏避让刘海、底栏避让横屏刘海与 Home 条", () => {
    expect(SHELL).toMatch(/\.wx-shell-topbar \{[^}]*env\(safe-area-inset-top/);
    expect(SHELL).toMatch(/env\(safe-area-inset-left/);
    expect(SHELL).toMatch(/env\(safe-area-inset-right/);
    expect(SHELL).toMatch(/env\(safe-area-inset-bottom/);
    expect(BASE).toMatch(/overscroll-behavior: none/);
  });
});
