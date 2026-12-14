/**
 * 设计令牌对比度单测（第 32 批：弱提示与禁用态文字 AA 收口）
 *
 * 口径：
 * - `tokens.css` 只读解析为 `--wx-name → #rrggbb`（仅认声明行的 6 位 hex，注释里的 hex 不参与）。
 * - WCAG 2.x 相对亮度（sRGB 线性化阈值 0.03928）与对比度 (L1 + 0.05) / (L2 + 0.05)。
 * - 11–12px 小字按 WCAG AA 正文口径取 MIN_RATIO = 4.5:1。
 * - 不依赖 jsdom，不 import 组件；Node 环境直接用 fs 读取令牌源文件。
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const TOKENS_CSS = fileURLToPath(new URL("../../src/ui/styles/tokens.css", import.meta.url));
const COMPONENTS_CSS = fileURLToPath(new URL("../../src/ui/styles/components.css", import.meta.url));
const MIN_RATIO = 4.5;

type Rgb = readonly [red: number, green: number, blue: number];

/** 去掉块注释后逐行解析；只有 `--wx-name: #rrggbb;` 形式的声明行进入映射。 */
function parseTokens(css: string): Map<string, string> {
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const tokens = new Map<string, string>();
  for (const line of stripped.split(/\r?\n/)) {
    const match = /^\s*(--wx-[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;\s*$/.exec(line);
    if (match) tokens.set(match[1], match[2].toLowerCase());
  }
  return tokens;
}

const tokens = parseTokens(readFileSync(TOKENS_CSS, "utf8"));

/** 按短名取 hex；找不到令牌直接抛错让用例失败。 */
function token(name: string): string {
  const fullName = name.startsWith("--wx-") ? name : `--wx-${name}`;
  const hex = tokens.get(fullName);
  if (!hex) throw new Error(`tokens.css 缺少令牌 ${fullName}（仅接受 6 位 hex 声明）`);
  return hex;
}

function toRgb(hex: string): Rgb {
  if (!/^#[0-9a-f]{6}$/.test(hex)) throw new Error(`仅支持 6 位 hex：${hex}`);
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

function linearize(channel: number): number {
  const srgb = channel / 255;
  return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(hex: string): number {
  const [red, green, blue] = toRgb(hex);
  return 0.2126 * linearize(red) + 0.7152 * linearize(green) + 0.0722 * linearize(blue);
}

function contrast(foregroundHex: string, backgroundHex: string): number {
  const foreground = relativeLuminance(foregroundHex);
  const background = relativeLuminance(backgroundHex);
  return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
}

const round2 = (value: number): number => Math.round(value * 100) / 100;

/** 取 components.css 中某个顶层规则块的声明内容（从首个 `{` 到首个 `}`）。 */
function ruleBody(css: string, selector: string): string {
  const selectorAt = css.indexOf(`${selector} {`);
  if (selectorAt < 0) throw new Error(`components.css 缺少规则 ${selector} {`);
  const openAt = css.indexOf("{", selectorAt);
  const closeAt = css.indexOf("}", openAt + 1);
  if (openAt < 0 || closeAt < 0) throw new Error(`components.css 规则 ${selector} 未闭合`);
  return css.slice(openAt + 1, closeAt);
}

/** 同时断言两位小数与实际浮点，避免 4.495–4.499 被取整掩盖。 */
function expectPairAtLeastAA(foreground: string, background: string): void {
  const actual = contrast(token(foreground), token(background));
  const label = `${foreground} on ${background}`;
  expect(round2(actual), `${label}（取整 2 位）`).toBeGreaterThanOrEqual(MIN_RATIO);
  expect(actual, `${label}（实际浮点）`).toBeGreaterThanOrEqual(MIN_RATIO);
}

describe("tokens.css 颜色令牌解析", () => {
  it("只认声明行的 6 位 hex，注释与其它写法不进入映射", () => {
    const sample = parseTokens(`
      :root {
        /* --wx-commented: #112233; 注释里还有 #abcdef 与 #445566 */
        --wx-alpha: #aabbcc;
        --wx-beta: #A0B1C2;
        --wx-rgba: rgba(1, 2, 3, 0.5);
        --wx-short: #abc;
        --wx-eight: #aabbccdd;
      }
    `);
    expect(sample.get("--wx-alpha")).toBe("#aabbcc");
    expect(sample.get("--wx-beta")).toBe("#a0b1c2");
    expect(sample.has("--wx-commented")).toBe(false);
    expect(sample.has("--wx-rgba")).toBe(false);
    expect(sample.has("--wx-short")).toBe(false);
    expect(sample.has("--wx-eight")).toBe(false);
  });

  it("真实 tokens.css 的映射值全为 6 位 hex，缺失令牌直接抛错", () => {
    expect(tokens.size).toBeGreaterThan(0);
    for (const [name, hex] of tokens) {
      expect(hex, name).toMatch(/^#[0-9a-f]{6}$/);
    }
    // 这两条放在普通用例里：若被移除，下面 it.fails 块会按预期失败而吞掉缺失，必须在此显式转红
    expect(tokens.has("--wx-warn")).toBe(true);
    expect(tokens.has("--wx-warn-ink")).toBe(true);
    expect(() => token("does-not-exist")).toThrow(/缺少令牌/);
  });
});

describe("弱提示与禁用态文字对比度（WCAG AA，MIN_RATIO = 4.5）", () => {
  it("① ink-faint 对 surface / paper-light / paper / surface-sunken / paper-deep / disabled-bg 均达标", () => {
    for (const background of ["surface", "paper-light", "paper", "surface-sunken", "paper-deep", "disabled-bg"]) {
      expectPairAtLeastAA("ink-faint", background);
    }
  });

  it("② disabled-ink 对 disabled-bg / surface-sunken / paper / paper-light / surface 均达标", () => {
    for (const background of ["disabled-bg", "surface-sunken", "paper", "paper-light", "surface"]) {
      expectPairAtLeastAA("disabled-ink", background);
    }
  });

  it("③ danger 对 disabled-bg 达标（禁用原因文字可读）", () => {
    expectPairAtLeastAA("danger", "disabled-bg");
  });

  it("③ primary 对 primary-ink 达标（主按钮文字保持）", () => {
    expectPairAtLeastAA("primary", "primary-ink");
  });

  it("③ success 对 success-ink 达标", () => {
    expectPairAtLeastAA("success", "success-ink");
  });

  it("③ info 对 info-ink 达标", () => {
    expectPairAtLeastAA("info", "info-ink");
  });

  /*
   * 已知缺口：warn / warn-ink 实测 3.98:1（#a8701a / #fff8ea），低于 MIN_RATIO。
   * 本批冻结语义色（不改 --wx-warn / --wx-warn-ink），也不放宽 AA 阈值；
   * 用 it.fails 如实标记：当前该断言按预期失败，若日后修正令牌使该对达标，
   * 此用例会转红，提示移除 fails 标记并恢复正式 AA 断言。
   */
  it.fails("③ warn 对 warn-ink 应达 AA（当前 3.98:1，已知缺口待后续批次处理）", () => {
    expect(tokens.has("--wx-warn")).toBe(true);
    expect(tokens.has("--wx-warn-ink")).toBe(true);
    expectPairAtLeastAA("warn", "warn-ink");
  });

  it("④ 层级锁：surface 上 contrast(ink) > contrast(ink-soft) > contrast(ink-faint) 且 ink-faint ≥ 4.5", () => {
    const surface = token("surface");
    const ink = contrast(token("ink"), surface);
    const inkSoft = contrast(token("ink-soft"), surface);
    const inkFaint = contrast(token("ink-faint"), surface);
    expect(ink).toBeGreaterThan(inkSoft);
    expect(inkSoft).toBeGreaterThan(inkFaint);
    expect(inkFaint).toBeGreaterThanOrEqual(MIN_RATIO);
  });

  it("⑤ 旧值回归锁：ink-faint/paper-light 与 disabled-ink/disabled-bg 均达标（回退旧值必红）", () => {
    expectPairAtLeastAA("ink-faint", "paper-light");
    expectPairAtLeastAA("disabled-ink", "disabled-bg");
  });

  it("⑥ 页签层级锁：.wx-tab 用 ink-soft，.wx-tab-locked 用 disabled-ink，paper-light 上层级与 AA 成立", () => {
    const css = readFileSync(COMPONENTS_CSS, "utf8");
    const tabRule = ruleBody(css, ".wx-tab");
    const lockedRule = ruleBody(css, ".wx-tab-locked");
    expect(tabRule).toContain("color: var(--wx-ink-soft)");
    expect(tabRule).not.toContain("var(--wx-ink-faint)");
    expect(lockedRule).toContain("color: var(--wx-disabled-ink)");
    const paperLight = token("paper-light");
    const normal = contrast(token("ink-soft"), paperLight);
    const locked = contrast(token("disabled-ink"), paperLight);
    expect(normal).toBeGreaterThan(locked);
    expect(locked).toBeGreaterThanOrEqual(MIN_RATIO);
    expect(round2(locked)).toBeGreaterThanOrEqual(MIN_RATIO);
    expect(round2(normal)).toBeGreaterThanOrEqual(MIN_RATIO);
  });
});
