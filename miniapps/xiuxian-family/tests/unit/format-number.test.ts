import { describe, expect, it } from "vitest";
import { formatNumber } from "../../src/ui/components/index.js";

describe("formatNumber", () => {
  it("千分位与万/亿档旧口径保持不变", () => {
    expect(formatNumber(0)).toBe("0");
    expect(formatNumber(999)).toBe("999");
    expect(formatNumber(1234)).toBe("1,234");
    expect(formatNumber(12345)).toBe("1.2万");
    expect(formatNumber(100000)).toBe("10万");
    expect(formatNumber(123456)).toBe("12.3万");
    expect(formatNumber(123456789)).toBe("1.2亿");
    expect(formatNumber(-12345)).toBe("-1.2万");
    expect(formatNumber(-123456789)).toBe("-1.2亿");
  });

  it("四舍五入跨档自动进位，不出现 10000 万 / 10000 亿", () => {
    expect(formatNumber(99_996_000)).toBe("9999.6万");
    expect(formatNumber(99_999_000)).toBe("9999.9万");
    expect(formatNumber(99_999_600)).toBe("1亿");
    expect(formatNumber(-99_999_600)).toBe("-1亿");
    expect(formatNumber(999_999_999_999)).toBe("1万亿");
  });

  it("万亿档展示", () => {
    expect(formatNumber(1e12)).toBe("1万亿");
    expect(formatNumber(12.3e12)).toBe("12.3万亿");
    expect(formatNumber(-2.5e12)).toBe("-2.5万亿");
  });

  it("非有限与非法输入显示 0", () => {
    expect(formatNumber(NaN)).toBe("0");
    expect(formatNumber(Infinity)).toBe("0");
    expect(formatNumber(-Infinity)).toBe("0");
    expect(formatNumber("abc" as unknown as number)).toBe("0");
  });
});
