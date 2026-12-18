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
const WASH_ALPHA_GOLD = 0.18;
const WASH_ALPHA_WARN = 0.16;
const WASH_ALPHA_JADE = 0.16;
const WASH_ALPHA_SUCCESS = 0.14;
const WASH_ALPHA_PRIMARY = 0.14;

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

const TOKENS_RAW = readFileSync(TOKENS_CSS, "utf8");
const tokens = parseTokens(TOKENS_RAW);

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

/**
 * 取 CSS 中某个规则块的声明内容：先剔除块注释，再扫描整行选择器
 * （单行 `选择器 {`、多行选择器行 `选择器,` 或单行规则 `选择器 { … }`），
 * 截到首个整行为 `}` 的行。`allowSuffix` 为真时兼容行尾带前缀的写法，
 * 避免 `.wx-bao-pin` 误命中 `.wx-bao-grade-2 .wx-bao-pin`。
 */
function findRuleBody(lines: string[], selector: string, allowSuffix: boolean): string | null {
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const trimmed = line.trim();
    const withoutComma = trimmed.replace(/,$/, "");
    const braceAt = line.indexOf(" {");
    const beforeBrace = braceAt >= 0 ? line.slice(0, braceAt).trim().replace(/,$/, "") : null;
    const isSelectorLine =
      withoutComma === selector || (allowSuffix && withoutComma.endsWith(` ${selector}`));
    const isInlineRule =
      beforeBrace === selector ||
      (allowSuffix && beforeBrace !== null && beforeBrace.endsWith(` ${selector}`));
    if (!isSelectorLine && !isInlineRule) continue;
    const openAt = braceAt >= 0 ? braceAt + 1 : -1;
    if (openAt >= 0) {
      const afterOpen = line.slice(openAt + 1);
      const closeAt = afterOpen.indexOf("}");
      if (closeAt >= 0) return afterOpen.slice(0, closeAt);
      const body: string[] = [afterOpen];
      for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
        if (lines[cursor].trim() === "}") return body.join("\n");
        body.push(lines[cursor]);
      }
      throw new Error(`规则 ${selector} 未闭合`);
    }
    const body: string[] = [];
    let opened = false;
    for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
      const current = lines[cursor];
      if (!opened) {
        const at = current.indexOf("{");
        if (at < 0) continue;
        opened = true;
        const afterOpen = current.slice(at + 1);
        if (afterOpen.trim() === "}") return afterOpen;
        body.push(afterOpen);
        continue;
      }
      if (current.trim() === "}") return body.join("\n");
      body.push(current);
    }
    throw new Error(`规则 ${selector} 未闭合`);
  }
  return null;
}

function ruleBody(css: string, selector: string): string {
  const lines = css.replace(/\/\*[\s\S]*?\*\//g, "").split(/\r?\n/);
  const exact = findRuleBody(lines, selector, false);
  if (exact !== null) return exact;
  const suffixed = findRuleBody(lines, selector, true);
  if (suffixed !== null) return suffixed;
  throw new Error(`缺少规则选择器 ${selector}`);
}

/** 同时断言两位小数与实际浮点，避免 4.495–4.499 被取整掩盖。 */
function expectPairAtLeastAA(foreground: string, background: string): void {
  const actual = contrast(token(foreground), token(background));
  const label = `${foreground} on ${background}`;
  expect(round2(actual), `${label}（取整 2 位）`).toBeGreaterThanOrEqual(MIN_RATIO);
  expect(actual, `${label}（实际浮点）`).toBeGreaterThanOrEqual(MIN_RATIO);
}

/** 把 RGB 前景按 alpha 叠到不透明 hex 底色上（每通道四舍五入），返回 6 位 hex。 */
function blendRgbOver(foreground: Rgb, backgroundHex: string, alpha: number): string {
  const [br, bg, bb] = toRgb(backgroundHex);
  const mix = (channel: number, base: number): number => Math.round(channel * alpha + base * (1 - alpha));
  const hex = (channel: number): string => channel.toString(16).padStart(2, "0");
  return `#${hex(mix(foreground[0], br))}${hex(mix(foreground[1], bg))}${hex(mix(foreground[2], bb))}`;
}

/** 断言前景色对 wash（wash RGB + alpha 叠在给定底色上）达 AA。 */
function expectWashPairAtLeastAA(
  foreground: string,
  washRgb: Rgb,
  washBackground: string,
  alpha: number,
): void {
  const wash = blendRgbOver(washRgb, token(washBackground), alpha);
  const actual = contrast(token(foreground), wash);
  const label = `${foreground} on wash(${alpha}) over ${washBackground}`;
  expect(round2(actual), `${label}（取整 2 位）`).toBeGreaterThanOrEqual(MIN_RATIO);
  expect(actual, `${label}（实际浮点）`).toBeGreaterThanOrEqual(MIN_RATIO);
}

type RgbaToken = { readonly rgb: Rgb; readonly alpha: number };

/** 从 tokens.css 解析 rgba(r, g, b, a) 形式的 wash 令牌（去掉注释后按声明行匹配）。 */
function rgbaToken(name: string): RgbaToken {
  const fullName = name.startsWith("--wx-") ? name : `--wx-${name}`;
  const stripped = readFileSync(TOKENS_CSS, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  for (const line of stripped.split(/\r?\n/)) {
    const match =
      /^\s*(--wx-[a-z0-9-]+)\s*:\s*rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([0-9.]+)\s*\)\s*;\s*$/.exec(line);
    if (match && match[1] === fullName) {
      return {
        rgb: [Number(match[2]), Number(match[3]), Number(match[4])],
        alpha: Number(match[5]),
      };
    }
  }
  throw new Error(`tokens.css 缺少 rgba 令牌 ${fullName}`);
}

/** 读指定样式文件并去掉块注释。 */
function readStyle(fileName: string): string {
  return readFileSync(fileURLToPath(new URL(`../../src/ui/styles/${fileName}`, import.meta.url)), "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );
}

/** 抽指定样式文件中某个选择器的规则块声明内容，统一委托给 ruleBody。 */
function guardRuleBody(fileName: string, selector: string): string {
  return ruleBody(readStyle(fileName), selector);
}

/** 去注释后收集某选择器的全部规则块（含媒体查询内的块），按出现顺序返回声明内容。 */
function ruleBodies(css: string, selector: string): string[] {
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`(?:^|[}\\s])${escaped}\\s*(?:,[^{}]*)?\\{([^{}]*)\\}`, "g");
  return Array.from(stripped.matchAll(pattern), (match) => match[1]);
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
    // 下方 warn 正式断言会经 token() 取这两枚令牌，若缺失即转红；此处显式断言作前置锁定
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
   * 第 33 批已把 --wx-warn 加深至 #82520e（旧值 #a8701a 时 warn / warn-ink 仅 3.98:1）；
   * 下方改为正式 AA 断言，回归旧值必红。
   */
  it("③ warn 对 warn-ink 达标（第 33 批已加深 warn 令牌）", () => {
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

describe("金色文字专用令牌与 warn 加深（第 33 批：文字 AA 收口）", () => {
  it("① gold-ink 对 surface / paper-light / paper / surface-sunken 与两档金 wash 底均达标", () => {
    for (const background of ["surface", "paper-light", "paper", "surface-sunken"]) {
      expectPairAtLeastAA("gold-ink", background);
    }
    for (const background of ["surface", "paper-light"]) {
      expectWashPairAtLeastAA("gold-ink", toRgb(token("gold")), background, WASH_ALPHA_GOLD);
    }
  });

  it("② warn 对 warn-ink / surface / paper-light / paper 与真实 warn-wash 淡底均达标", () => {
    expectPairAtLeastAA("warn", "warn-ink");
    for (const background of ["surface", "paper-light", "paper"]) {
      expectPairAtLeastAA("warn", background);
    }
    const warnWash = rgbaToken("--wx-warn-wash");
    expect(warnWash.alpha).toBe(WASH_ALPHA_WARN);
    for (const background of ["surface", "paper-light"]) {
      expectWashPairAtLeastAA("warn", warnWash.rgb, background, warnWash.alpha);
    }
  });

  it("③ --wx-gold 描边金保持 #b8892f，不被文字收口误改", () => {
    expect(token("gold")).toBe("#b8892f");
  });

  it("④ CSS 规则守卫：components.css 金色文字换 gold-ink，金底徽章改用 gold-ink 底色", () => {
    const tagRule = guardRuleBody("components.css", ".wx-tag-gold");
    expect(tagRule).toContain("color: var(--wx-gold-ink)");
    expect(tagRule).toContain("background: var(--wx-gold-wash)");
    expect(guardRuleBody("components.css", ".wx-badge-gold")).toContain("background-color: var(--wx-gold-ink)");
    expect(guardRuleBody("components.css", ".wx-desc-gold .wx-desc-value")).toContain("color: var(--wx-gold-ink)");
    expect(guardRuleBody("components.css", ".wx-stat-gold .wx-stat-value")).toContain("color: var(--wx-gold-ink)");
  });

  it("⑤ CSS 规则守卫：win-battle.css 事件印与 battle.css 跳过钮保留金边、文字用 gold-ink", () => {
    const sealRule = guardRuleBody("win-battle.css", '.wx-bat-event-seal[data-tone="gold"]');
    expect(sealRule).toContain("border-color: var(--wx-gold)");
    expect(sealRule).toContain("color: var(--wx-gold-ink)");
    const skipRule = guardRuleBody("battle.css", ".wx-battle-btn-skip");
    expect(skipRule).toContain("border-color: var(--wx-gold)");
    expect(skipRule).toContain("color: var(--wx-gold-ink)");
  });

  it("⑥ CSS 规则守卫：win-system.css 签日记号与 win-help.css 帮助钮用 gold-ink 并保留金色描边/淡底", () => {
    const claimableRule = guardRuleBody("win-system.css", ".wx-qiandao-day-claimable .wx-qiandao-day-mark");
    expect(claimableRule).toContain("color: var(--wx-gold-ink)");
    const doubleRule = guardRuleBody("win-system.css", ".wx-qiandao-day-double .wx-qiandao-day-mark");
    expect(doubleRule).toContain("color: var(--wx-gold-ink)");
    const helpRule = guardRuleBody("win-help.css", ".wx-win-help-btn:hover");
    expect(helpRule).toContain("color: var(--wx-gold-ink)");
    expect(helpRule).toContain("border-color: var(--wx-gold)");
    expect(helpRule).toContain("background-color: var(--wx-gold-wash)");
  });

  it("⑦ CSS 规则守卫：guide.css 分组签与 shell.css 当前域图标、两枚 kicker 均用 gold-ink", () => {
    const guideRule = guardRuleBody("guide.css", ".wx-guide__group");
    expect(guideRule).toContain("color: var(--wx-gold-ink)");
    expect(guideRule).toContain("background: var(--wx-gold-wash)");
    expect(guideRule).toContain("border: 1px solid var(--wx-gold-soft)");
    expect(guardRuleBody("shell.css", ".wx-shell-domain-slot-active .wx-shell-domain-icon")).toContain(
      "color: var(--wx-gold-ink)",
    );
    for (const selector of [".wx-shell-goal-chip-kicker", ".wx-shell-family-chip-kicker"]) {
      const kickerRule = guardRuleBody("shell.css", selector);
      expect(kickerRule, selector).toContain("color: var(--wx-gold-ink)");
      expect(kickerRule, selector).not.toContain("--wx-gold,");
    }
  });

  it("⑧ CSS 规则守卫：win-baowu.css / win-estate.css / win-lilian.css / feedback.css 金色文字全部换 gold-ink", () => {
    expect(guardRuleBody("win-baowu.css", ".wx-bao-star")).toContain("color: var(--wx-gold-ink)");
    expect(guardRuleBody("win-baowu.css", ".wx-bao-member-power")).toContain("color: var(--wx-gold-ink)");
    expect(guardRuleBody("win-baowu.css", ".wx-bao-grade-5 .wx-bao-name")).toContain("color: var(--wx-gold-ink)");
    const pinRule = guardRuleBody("win-baowu.css", ".wx-bao-grade-5 .wx-bao-pin");
    expect(pinRule).toContain("color: var(--wx-gold-ink)");
    expect(pinRule).toContain("border-color: var(--wx-grade-5)");
    expect(pinRule).toContain("background: var(--wx-grade-5-wash)");
    expect(guardRuleBody("win-estate.css", ".wx-est-star")).toContain("color: var(--wx-gold-ink)");
    expect(guardRuleBody("win-lilian.css", ".wx-lil-power")).toContain("color: var(--wx-gold-ink)");
    expect(guardRuleBody("feedback.css", ".wx-celebrate-title")).toContain("color: var(--wx-gold-ink)");
  });
});

describe("第 34 批：青玉/成功文字加深、深金再加深与选中态页签徽章实底", () => {
  it("① gold-ink 对 paper-deep 与金 wash 压三档底、primary-wash 压 paper 均达标", () => {
    expectPairAtLeastAA("gold-ink", "paper-deep");
    const goldWash = rgbaToken("--wx-gold-wash");
    expect(goldWash.alpha).toBe(WASH_ALPHA_GOLD);
    for (const background of ["surface", "paper-light", "paper-deep"]) {
      expectWashPairAtLeastAA("gold-ink", goldWash.rgb, background, goldWash.alpha);
    }
    const primaryWash = rgbaToken("--wx-primary-wash");
    expect(primaryWash.alpha).toBe(WASH_ALPHA_PRIMARY);
    expectWashPairAtLeastAA("gold-ink", primaryWash.rgb, "paper", primaryWash.alpha);
  });

  it("② jade 对 surface / paper-light / paper / surface-sunken / paper-deep 五档底达标", () => {
    for (const background of ["surface", "paper-light", "paper", "surface-sunken", "paper-deep"]) {
      expectPairAtLeastAA("jade", background);
    }
  });

  it("③ success 对 surface / paper / paper-deep 三档底与 success-ink 均达标", () => {
    for (const background of ["surface", "paper", "paper-deep"]) {
      expectPairAtLeastAA("success", background);
    }
    expectPairAtLeastAA("success-ink", "success");
  });

  it("④ 复合淡底：jade/success 对真实 rgba wash 叠底达标，alpha 与声明一致", () => {
    const jadeWash = rgbaToken("--wx-jade-wash");
    const successWash = rgbaToken("--wx-success-wash");
    const primaryWash = rgbaToken("--wx-primary-wash");
    const goldWash = rgbaToken("--wx-gold-wash");
    expect(jadeWash.alpha).toBe(WASH_ALPHA_JADE);
    expect(successWash.alpha).toBe(WASH_ALPHA_SUCCESS);
    expect(primaryWash.alpha).toBe(WASH_ALPHA_PRIMARY);
    expect(goldWash.alpha).toBe(WASH_ALPHA_GOLD);
    expectWashPairAtLeastAA("jade", jadeWash.rgb, "surface", jadeWash.alpha);
    expectWashPairAtLeastAA("success", successWash.rgb, "surface", successWash.alpha);
    expectWashPairAtLeastAA("success", successWash.rgb, "paper", successWash.alpha);
    expectWashPairAtLeastAA("jade", primaryWash.rgb, "paper", primaryWash.alpha);
    expectWashPairAtLeastAA("jade", goldWash.rgb, "paper-deep", goldWash.alpha);
  });

  it("⑤ 同步锁：--wx-jade 与 --wx-success 值相等（防只改一个）", () => {
    expect(token("jade")).toBe(token("success"));
  });

  it("⑥ 旧值回归锁：jade 对 paper-deep 与 primary-wash 压 paper 直接 ≥4.5（回退 #4c7561 必红）", () => {
    expect(contrast(token("jade"), token("paper-deep"))).toBeGreaterThanOrEqual(4.5);
    const primaryWash = rgbaToken("--wx-primary-wash");
    const wash = blendRgbOver(primaryWash.rgb, token("paper"), primaryWash.alpha);
    expect(contrast(token("jade"), wash)).toBeGreaterThanOrEqual(4.5);
  });

  it("⑦ CSS 规则守卫：选中态页签徽章改实底药丸（同 .wx-badge-primary），不再用 primary-wash", () => {
    const selectedBadgeRule = guardRuleBody("components.css", ".wx-tab-selected .wx-tab-badge");
    expect(selectedBadgeRule).toContain("background-color: var(--wx-primary)");
    expect(selectedBadgeRule).toContain("color: var(--wx-primary-ink)");
    expect(selectedBadgeRule).not.toContain("--wx-primary-wash");
    const badgePrimaryRule = guardRuleBody("components.css", ".wx-badge-primary");
    expect(badgePrimaryRule).toContain("background-color: var(--wx-primary)");
    expect(badgePrimaryRule).toContain("color: var(--wx-primary-ink)");
    const badgeBaseRule = guardRuleBody("components.css", ".wx-tab-badge");
    expect(badgeBaseRule).toContain("background-color: var(--wx-ink-wash)");
    expect(badgeBaseRule).toContain("color: var(--wx-ink-faint)");
    expectPairAtLeastAA("primary-ink", "primary");
  });
});

describe("第 35 批：品阶色文字可读性（1/2/6 品基色加深，品签与品名纸面 AA）", () => {
  const GRADE_PAPERS = ["paper-light", "paper", "surface"] as const;
  const DEEPENED_GRADES = ["grade-1", "grade-2", "grade-6"] as const;
  const GRADE_WASHES = {
    "grade-1": { rgb: [111, 103, 90], alpha: 0.14 },
    "grade-2": { rgb: [63, 125, 92], alpha: 0.14 },
    "grade-3": { rgb: [61, 95, 138], alpha: 0.14 },
    "grade-4": { rgb: [111, 63, 134], alpha: 0.15 },
    "grade-5": { rgb: [184, 137, 47], alpha: 0.18 },
    "grade-6": { rgb: [168, 64, 47], alpha: 0.16 },
  } as const;

  it("① grade-1/2/6 对 paper-light / paper / surface 三档底均达标", () => {
    for (const grade of DEEPENED_GRADES) {
      for (const background of GRADE_PAPERS) {
        expectPairAtLeastAA(grade, background);
      }
    }
  });

  it("② grade-1/2/6 对真实品阶 wash 叠三档底均达标（旧基色必红）", () => {
    for (const grade of DEEPENED_GRADES) {
      const wash = rgbaToken(`--wx-${grade}-wash`);
      expect(wash.rgb, `${grade}-wash RGB`).toEqual(GRADE_WASHES[grade].rgb);
      expect(wash.alpha, `${grade}-wash alpha`).toBe(GRADE_WASHES[grade].alpha);
      for (const background of GRADE_PAPERS) {
        expectWashPairAtLeastAA(grade, wash.rgb, background, wash.alpha);
      }
    }
  });

  it("③ grade-3/4/5 对各自 wash 叠三档底仍达标（5 品文字走 gold-ink，与 win-baowu.css 一致）", () => {
    for (const grade of ["grade-3", "grade-4"] as const) {
      const wash = rgbaToken(`--wx-${grade}-wash`);
      for (const background of GRADE_PAPERS) {
        expectWashPairAtLeastAA(grade, wash.rgb, background, wash.alpha);
      }
    }
    const goldWash = rgbaToken("--wx-grade-5-wash");
    for (const background of GRADE_PAPERS) {
      expectWashPairAtLeastAA("gold-ink", goldWash.rgb, background, goldWash.alpha);
    }
  });

  it("④ 调色板冻结：grade-3/4/5 基色值不变", () => {
    expect(token("grade-3")).toBe("#3d5f8a");
    expect(token("grade-4")).toBe("#6f3f86");
    expect(token("grade-5")).toBe("#b8892f");
  });

  it("⑤ 调色板冻结：六条品阶 wash 的 rgba RGB 与 alpha 不变", () => {
    for (const [grade, expected] of Object.entries(GRADE_WASHES)) {
      const wash = rgbaToken(`--wx-${grade}-wash`);
      expect(wash.rgb, `${grade}-wash RGB`).toEqual(expected.rgb);
      expect(wash.alpha, `${grade}-wash alpha`).toBe(expected.alpha);
    }
  });

  it("⑥ CSS 守卫：win-baowu.css 默认品签走 grade-1 文字与 wash 底", () => {
    const pinRule = guardRuleBody("win-baowu.css", ".wx-bao-pin");
    expect(pinRule).toContain("color: var(--wx-grade-1)");
    expect(pinRule).toContain("background: var(--wx-grade-1-wash)");
  });

  it("⑦ CSS 守卫：win-baowu.css 2/6 品品签与 6 品品名走品阶色，5 品品签走 gold-ink", () => {
    expect(guardRuleBody("win-baowu.css", ".wx-bao-grade-2 .wx-bao-pin")).toContain("color: var(--wx-grade-2)");
    expect(guardRuleBody("win-baowu.css", ".wx-bao-grade-6 .wx-bao-pin")).toContain("color: var(--wx-grade-6)");
    expect(guardRuleBody("win-baowu.css", ".wx-bao-grade-6 .wx-bao-name")).toContain("color: var(--wx-grade-6)");
    expect(guardRuleBody("win-baowu.css", ".wx-bao-grade-5 .wx-bao-pin")).toContain("color: var(--wx-gold-ink)");
  });

  it("⑧ CSS 守卫：win-baowu.css 5 品品名走 gold-ink（防退回亮金 grade-5）", () => {
    expect(guardRuleBody("win-baowu.css", ".wx-bao-grade-5 .wx-bao-name")).toContain("color: var(--wx-gold-ink)");
  });
});

describe("第 36 批：金色图腾入口标签对比度（gold-ink 压金 wash 五档底）", () => {
  it("① gold-ink 对真实 gold-wash 叠 surface / paper-light / paper / surface-sunken / paper-deep 均达标", () => {
    const goldWash = rgbaToken("--wx-gold-wash");
    expect(goldWash.rgb).toEqual([184, 137, 47]);
    expect(goldWash.alpha).toBe(WASH_ALPHA_GOLD);
    for (const background of ["surface", "paper-light", "paper", "surface-sunken", "paper-deep"]) {
      expectWashPairAtLeastAA("gold-ink", goldWash.rgb, background, goldWash.alpha);
    }
  });

  it("② CSS 守卫：shell.css 图腾入口标签走 gold-ink，基础 chip-label 仍走 ink-faint", () => {
    const totemLabel = guardRuleBody("shell.css", ".wx-shell-totem .wx-shell-chip-label");
    expect(totemLabel).toContain("color: var(--wx-gold-ink)");
    expect(totemLabel).not.toContain("--wx-ink-faint");
    const chipLabel = guardRuleBody("shell.css", ".wx-shell-chip-label");
    expect(chipLabel).toContain("color: var(--wx-ink-faint)");
  });
});

describe("第 37 批：战斗场景「战」分隔字达 AA（深金实色、去透明度）", () => {
  it("① battle.css 的 .wx-battle-vs 基础与窄屏块均无 opacity，基础块走 gold-ink，gold-ink 对 paper-deep 达 AA", () => {
    const bodies = ruleBodies(readStyle("battle.css"), ".wx-battle-vs");
    expect(bodies.length).toBeGreaterThanOrEqual(2);
    for (const body of bodies) {
      expect(body).not.toMatch(/opacity\s*:/);
    }
    expect(bodies[0]).toContain("color: var(--wx-gold-ink)");
    expect(bodies[0]).not.toContain("color: var(--wx-gold)");
    expectPairAtLeastAA("gold-ink", "paper-deep");
  });
});

describe("防浏览器自动深色：水墨主题固定 only light", () => {
  it("tokens.css 的 :root 声明 color-scheme: only light（防止浅色卡片被算法压黑、正文翻浅）", () => {
    const root = /:root\s*\{([\s\S]*?)\n\}/.exec(TOKENS_RAW);
    expect(root).not.toBeNull();
    expect(root![1]).toMatch(/color-scheme:\s*only light;/);
  });
});
