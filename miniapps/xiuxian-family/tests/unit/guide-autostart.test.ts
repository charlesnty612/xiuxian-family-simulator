/**
 * 开局引导第 1 组收口后的时间自动开始（V2.3 体验打磨）回归：
 * - 默认新档 base.stopGame=true（停表）；若玩家在开局引导（第 1 组）里点「跳过本组 / 跳过全部引导」，
 *   时间会一直停在暂停态且没人提示 → 现在第 1 组跳过且仍停表时自动 resume("manual")。
 * - 走完第 13 步点「下一步」收口（未点时间条「继续」）与跳过同口径自动开局。
 * - 纯函数判据 shouldAutoStartTimeAfterGuideEnd 与 guide.skipGuideGroup / skipAllGuides / advanceCurrentGuide 的组合。
 */
import { describe, expect, it } from "vitest";
import { shouldAutoStartTimeAfterGuideEnd } from "../../src/ui/shell/hostRules.js";
import { GUIDE_GROUP1_DONE, advanceCurrentGuide, skipAllGuides, skipGuideGroup } from "../../src/ui/guide/index.js";
import { createDefaultSave } from "../../src/core/defaultSave.js";

function freshGuideData() {
  const data = createDefaultSave(1000) as unknown as {
    base: { stopGame?: unknown };
    config: { guideId: number };
    yindao: Record<string, unknown>;
  };
  data.config.guideId = 3; // 开局引导进行中（第 1 组）
  return data;
}

describe("shouldAutoStartTimeAfterGuideEnd 纯判据", () => {
  it("第 1 组跳过完成 + 仍停表 → true；已开始时 false", () => {
    expect(shouldAutoStartTimeAfterGuideEnd({ base: { stopGame: true } }, 1, true)).toBe(true);
    expect(shouldAutoStartTimeAfterGuideEnd({ base: { stopGame: 1 } }, 1, true)).toBe(true);
    expect(shouldAutoStartTimeAfterGuideEnd({ base: { stopGame: false } }, 1, true)).toBe(false);
    expect(shouldAutoStartTimeAfterGuideEnd({ base: {} }, 1, true)).toBe(false);
  });

  it("组 2..6 跳过不触发；第 1 组没收口不触发", () => {
    expect(shouldAutoStartTimeAfterGuideEnd({ base: { stopGame: true } }, 2, true)).toBe(false);
    expect(shouldAutoStartTimeAfterGuideEnd({ base: { stopGame: true } }, 1, false)).toBe(false);
    expect(shouldAutoStartTimeAfterGuideEnd(null, 1, true)).toBe(false);
  });
});

describe("与 guide 跳过函数串联", () => {
  it("skipGuideGroup(1)：guideId 置 1000，默认停表档据此触发自动开始", () => {
    const data = freshGuideData();
    expect(data.base.stopGame).toBe(true);
    skipGuideGroup(data as never, 1);
    expect(data.config.guideId).toBe(GUIDE_GROUP1_DONE);
    expect(shouldAutoStartTimeAfterGuideEnd(data, 1, Number(data.config.guideId) >= GUIDE_GROUP1_DONE)).toBe(true);
  });

  it("skipAllGuides：所有组收口，guideId=1000，默认停表档据此触发", () => {
    const data = freshGuideData();
    skipAllGuides(data as never);
    expect(data.config.guideId).toBe(GUIDE_GROUP1_DONE);
    expect(shouldAutoStartTimeAfterGuideEnd(data, 1, Number(data.config.guideId) >= GUIDE_GROUP1_DONE)).toBe(true);
  });
});

describe("与 guide 走完第 13 步串联", () => {
  it("第 13 步「下一步」收口：guideId=1000，默认停表档据此触发；第 12 步未收口不触发", () => {
    const at12 = freshGuideData();
    at12.config.guideId = 12;
    advanceCurrentGuide(at12 as never);
    expect(at12.config.guideId).toBe(13);
    expect(shouldAutoStartTimeAfterGuideEnd(at12, 1, Number(at12.config.guideId) >= GUIDE_GROUP1_DONE)).toBe(false);

    const at13 = freshGuideData();
    at13.config.guideId = 13;
    advanceCurrentGuide(at13 as never);
    expect(at13.config.guideId).toBe(GUIDE_GROUP1_DONE);
    expect(shouldAutoStartTimeAfterGuideEnd(at13, 1, Number(at13.config.guideId) >= GUIDE_GROUP1_DONE)).toBe(true);
  });
});
