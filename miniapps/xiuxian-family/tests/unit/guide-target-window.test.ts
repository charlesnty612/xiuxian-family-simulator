// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  EVENT_POPUP_TARGET_ANCHORS,
  SHELL_TARGET_ANCHOR,
  isShellTargetAnchor,
  windowIdForTargetAnchor,
} from "../../src/ui/guide/windowTargets.js";
import { GUIDE_TARGETS } from "../../src/ui/guide/index.js";
import { windowIdForAnchor } from "../../src/ui/shell/domains.js";

/**
 * 体验打磨第 55 批：窗口内锚点 → 所在窗口映射，保证只点「下一步」时宿主能自动切窗/收窗，
 * 圈选不落空。本表与 shell/guideAnchors（入口 feature-*）、主屏 time-toggle、事件弹窗锚点
 * 一起把 GUIDE_TARGETS 不重不漏地分成四类。
 */
describe("引导锚点 → 所在窗口（windowTargets）", () => {
  it("11 个窗口内锚点逐一映射到承载窗口", () => {
    expect(windowIdForTargetAnchor("gongfa-member-select")).toBe("cultivation.gongfa");
    expect(windowIdForTargetAnchor("gongfa-close")).toBe("cultivation.gongfa");
    expect(windowIdForTargetAnchor("xianfeng-window")).toBe("cultivation.peak");
    expect(windowIdForTargetAnchor("xianfeng-auto")).toBe("cultivation.peak");
    expect(windowIdForTargetAnchor("xianfeng-close")).toBe("cultivation.peak");
    expect(windowIdForTargetAnchor("baowu-auto-assign")).toBe("baowu.baowu");
    expect(windowIdForTargetAnchor("baowu-assign-close")).toBe("baowu.baowu");
    expect(windowIdForTargetAnchor("totem-qiwu-sacrifice")).toBe("economy.totem");
    expect(windowIdForTargetAnchor("totem-close")).toBe("economy.totem");
    expect(windowIdForTargetAnchor("prestige-promote")).toBe("economy.prestige");
    expect(windowIdForTargetAnchor("prestige-close")).toBe("economy.prestige");
  });

  it("入口锚点、主屏锚点、事件弹窗锚点、空值都不映射", () => {
    expect(windowIdForTargetAnchor(null)).toBeNull();
    expect(windowIdForTargetAnchor(undefined)).toBeNull();
    expect(windowIdForTargetAnchor("")).toBeNull();
    expect(windowIdForTargetAnchor("feature-gongfa")).toBeNull();
    expect(windowIdForTargetAnchor("time-toggle")).toBeNull();
    expect(windowIdForTargetAnchor("marriage-close")).toBeNull();
    expect(windowIdForTargetAnchor("linggen-strengthen")).toBeNull();
    expect(windowIdForTargetAnchor("event-marriage-choice")).toBeNull();
    expect(windowIdForTargetAnchor("constructor")).toBeNull();
    expect(windowIdForTargetAnchor("toString")).toBeNull();
  });

  it("isShellTargetAnchor 只认 time-toggle", () => {
    expect(isShellTargetAnchor("time-toggle")).toBe(true);
    expect(isShellTargetAnchor(SHELL_TARGET_ANCHOR)).toBe(true);
    for (const target of GUIDE_TARGETS) {
      if (target === "time-toggle") continue;
      expect(isShellTargetAnchor(target), "非主屏锚点不应命中：" + target).toBe(false);
    }
  });

  it("GUIDE_TARGETS 四类归属不重不漏", () => {
    const entry: string[] = [];
    const inner: string[] = [];
    const shell: string[] = [];
    const popup: string[] = [];
    for (const target of GUIDE_TARGETS) {
      const inEntry = windowIdForAnchor(target) !== null;
      const inInner = windowIdForTargetAnchor(target) !== null;
      const inShell = isShellTargetAnchor(target);
      const inPopup = EVENT_POPUP_TARGET_ANCHORS.includes(target);
      const hits = [inEntry, inInner, inShell, inPopup].filter(Boolean).length;
      expect(hits, "锚点必须恰属一类：" + target).toBe(1);
      if (inEntry) entry.push(target);
      if (inInner) inner.push(target);
      if (inShell) shell.push(target);
      if (inPopup) popup.push(target);
    }
    const union = Array.from(new Set([...entry, ...inner, ...shell, ...popup])).sort();
    expect(union).toEqual([...GUIDE_TARGETS].sort());
    // 两两不交（各类命中数量之和 = 去重后并集大小）
    const total = entry.length + inner.length + shell.length + popup.length;
    expect(total).toBe(union.length);
  });
});
