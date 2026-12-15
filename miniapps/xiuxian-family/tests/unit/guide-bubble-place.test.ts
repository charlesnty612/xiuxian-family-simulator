// @vitest-environment node
import { describe, expect, it } from "vitest";
import { placeGuideBubble } from "../../src/ui/guide/GuideLayer.js";

const EDGE = 12;
const BUBBLE_GAP = 16;

describe("placeGuideBubble 气泡按实测高度避让圈选目标", () => {
  it("真机第2组步1：目标靠下时气泡放到目标上方且不压目标", () => {
    const bubble = placeGuideBubble({ left: 12, top: 657, width: 366, height: 61 }, 390, 844, 236);
    expect(bubble.top).toBe(405);
    expect(bubble.top + 236).toBeLessThanOrEqual(657 - BUBBLE_GAP);
  });

  it("目标靠上时优先放在目标下方并留出下边距", () => {
    const bubble = placeGuideBubble({ left: 12, top: 120, width: 366, height: 61 }, 390, 844, 236);
    expect(bubble.top).toBe(197);
    expect(bubble.top + 236).toBeLessThanOrEqual(844 - EDGE);
  });

  it("无目标（rect=null）时沿用居中兜底", () => {
    expect(placeGuideBubble(null, 390, 844, 236)).toEqual({ left: 35, top: 342, width: 320 });
  });

  it("小屏上下都放不下时贴空间更大一侧且不越界", () => {
    const equal = placeGuideBubble({ left: 12, top: 150, width: 336, height: 60 }, 360, 360, 236);
    expect(equal.top).toBe(12);
    const below = placeGuideBubble({ left: 12, top: 100, width: 336, height: 40 }, 360, 360, 236);
    expect(below.top).toBe(112);
    expect(below.top + 236).toBeLessThanOrEqual(360 - EDGE);
  });

  it("bubbleH=0 未量到气泡高度时退回 168 兜底", () => {
    const bubble = placeGuideBubble({ left: 12, top: 657, width: 366, height: 61 }, 390, 844, 0);
    expect(bubble.top).toBe(473);
  });
});
