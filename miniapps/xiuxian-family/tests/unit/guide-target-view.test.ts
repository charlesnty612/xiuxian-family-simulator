// @vitest-environment node
import { describe, expect, it } from "vitest";
import { isGuideRectInViewport } from "../../src/ui/guide/GuideLayer.js";

describe("isGuideRectInViewport 引导目标在视口内的几何判定", () => {
  it("真机第1组第4步：成员网格在 844 视口下方完全不可见", () => {
    const rect = { left: 12, top: 1278, width: 366, height: 114 };
    expect(isGuideRectInViewport(rect, 390, 844)).toBe(false);
  });

  it("视口内目标与整屏贴边目标判为可见", () => {
    expect(isGuideRectInViewport({ left: 2, top: 156, width: 63, height: 56 }, 390, 844)).toBe(true);
    expect(isGuideRectInViewport({ left: 0, top: 0, width: 390, height: 844 }, 390, 844)).toBe(true);
  });

  it("底边、右边越界或左边为负时判为不可见", () => {
    expect(isGuideRectInViewport({ left: 12, top: 800, width: 366, height: 100 }, 390, 844)).toBe(false);
    expect(isGuideRectInViewport({ left: 100, top: 100, width: 300, height: 50 }, 390, 844)).toBe(false);
    expect(isGuideRectInViewport({ left: -5, top: 100, width: 100, height: 50 }, 390, 844)).toBe(false);
  });
});
