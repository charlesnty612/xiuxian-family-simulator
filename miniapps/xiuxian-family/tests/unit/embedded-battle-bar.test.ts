/**
 * 事件内嵌战斗窗吸底主操作条（第 3 批体验优化）回归：
 * - zhandouEmbedBarAction：内嵌 pre→开战、fight→结束战斗结算战果；独立窗口/错误态为 null；
 * - 内嵌 pre 渲染：吸底条在、只有一个「开战」（页面内不重复渲染）、尚无结算按钮；
 * - 独立窗口渲染：不出现吸底条，保留页面内「开战」与关窗自动结算说明。
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import { createSeededRandom } from "../../src/core/random.js";
import type { SettlementDeps } from "../../src/core/settlement.js";
import type { SaveData } from "../../src/core/types.js";
import { ZhandouWindow, zhandouEmbedBarAction } from "../../src/ui/windows/ZhandouWindow.js";
import { addMember, newSave } from "./fixture-helpers.js";

const deps: SettlementDeps = { config: defaultGameConfig, rng: createSeededRandom(7) };

function memberOf(data: SaveData): number {
  return addMember(
    data,
    { xing: "测", ming: "战", stamp: 1, embryonic: 0, death: 0, age: 20, jinjie: 5, tianz: 90 } as never,
    {} as never,
    { att: 70, hp: 900, def: 5, speed: 18 } as never,
  );
}

function payloadOf(roleId: number) {
  return {
    kind: "hunt" as const,
    title: "手操猎兽",
    subtitle: "对手：青狼",
    roleIds: [roleId],
    enemies: [{
      name: "青狼",
      stats: { att: 50, hp: 700, def: 2, speed: 9, bj_rate: 0, bj_value: 0, xx_rate: 0, xx_value: 0, ft_rate: 0, ft_value: 0, mm_rate: 0, mm_value: 0, pf_rate: 0 },
    }],
    onFinish: () => undefined,
  };
}

function ctxOf(data: SaveData, payload: unknown) {
  return { data, mutate: (fn: () => void) => fn(), close: () => {}, open: () => {}, payload, refresh: () => {} };
}

describe("zhandouEmbedBarAction 纯函数", () => {
  it("内嵌模式：pre 给开战；fight 演出中禁用，播完才给可点的结算按钮", () => {
    expect(zhandouEmbedBarAction(true, "pre", false)).toEqual({ testId: "battle-start", label: "开战", disabled: false });
    expect(zhandouEmbedBarAction(true, "fight", true, false)).toEqual({
      testId: "event-battle-finish", label: "战斗演出中…", disabled: true,
    });
    expect(zhandouEmbedBarAction(true, "fight", true, true)).toEqual({
      testId: "event-battle-finish", label: "结束战斗，结算战果", disabled: false,
    });
    // 未传 playbackDone 时按「尚未播完」保守处理，不开出可误触的结算按钮
    expect(zhandouEmbedBarAction(true, "fight", true)).toEqual({
      testId: "event-battle-finish", label: "战斗演出中…", disabled: true,
    });
  });

  it("独立窗口 / 无战果 / 错误态都不出吸底条", () => {
    expect(zhandouEmbedBarAction(false, "pre", false)).toBeNull();
    expect(zhandouEmbedBarAction(undefined, "fight", true, true)).toBeNull();
    expect(zhandouEmbedBarAction(true, "fight", false, false)).toBeNull();
    expect(zhandouEmbedBarAction(true, "error", false, true)).toBeNull();
  });
});

describe("内嵌战斗窗吸底条渲染", () => {
  it("内嵌 pre：有 battle-sticky-bar，开战按钮唯一且尚无结算按钮", () => {
    const data = newSave();
    const id = memberOf(data);
    const html = renderToStaticMarkup(createElement(ZhandouWindow, { ctx: ctxOf(data, payloadOf(id)), deps, embedded: true }));
    expect(html).toContain('data-testid="battle-sticky-bar"');
    expect(html.match(/data-testid="battle-start"/g)?.length).toBe(1);
    expect(html).not.toContain('data-testid="event-battle-finish"');
    expect(html).toContain("未开战收起则返回选项、不结算");
    expect(html).toContain("演出结束后再点下方按钮结算");
  });

  it("独立窗口：不出现吸底条，保留页面内开战与关窗结算说明", () => {
    const data = newSave();
    const id = memberOf(data);
    const html = renderToStaticMarkup(createElement(ZhandouWindow, { ctx: ctxOf(data, payloadOf(id)), deps }));
    expect(html).not.toContain('data-testid="battle-sticky-bar"');
    expect(html).toContain('data-testid="battle-start"');
    expect(html).toContain("关闭后自动结算战果");
  });
});
