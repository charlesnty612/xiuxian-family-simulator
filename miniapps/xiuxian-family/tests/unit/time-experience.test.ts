import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createDefaultSave, offlineAward as coreOfflineAward, type SaveData } from "../../src/core/index.js";
import { computeOfflineAward } from "../../src/ui/shell/offline.js";
import { totalMonthsOf } from "../../src/ui/shell/unlock.js";
import { OfflineWindow, creditOfflineAward } from "../../src/ui/windows/OfflineWindow.js";
import {
  ACCELERATION_COST_DIAMOND,
  ACCELERATION_DURATION_MS,
  ACCELERATION_UNLOCK_MONTHS,
  JiasuWindow,
  accelerationStateLabel,
  applyLocalAcceleration,
  canActivateAcceleration,
  formatRemaining,
  type JiasuWindowContext,
} from "../../src/ui/windows/JiasuWindow.js";

/**
 * G 线时间体验测试：加速四态／剩余时间／本地兜底扣费，离线 1×／2× 数值、封顶与下限。
 * UI 断言用 renderToStaticMarkup（vitest 冻结 node 环境，无 jsdom）。
 */

function unlockedData(over: Partial<{ year: number; month: number; diamond: number; qTime: number }> = {}): SaveData {
  const data = createDefaultSave(0);
  data.base.year = over.year ?? 3; // 总月数 12*(3-1)+1 = 25 ≥ 20
  data.base.month = over.month ?? 1;
  data.base.diamond = over.diamond ?? 40;
  data.infoOt.qTime = over.qTime ?? 0;
  return data;
}

function fakeCtx(data: SaveData, over: Partial<JiasuWindowContext> = {}): JiasuWindowContext {
  return {
    data,
    mutate: (fn) => fn(),
    close: () => undefined,
    open: () => undefined,
    payload: undefined,
    refresh: () => undefined,
    ...over,
  };
}

describe("加速 canActivateAcceleration 四态（WJiasu：openId 100010 / 总月数 20 / 10 仙晶 / qTime 30 分钟）", () => {
  it("总月数不足 20：未解锁", () => {
    const data = unlockedData({ year: 1, month: 1 }); // 总月数 1
    expect(totalMonthsOf(data)).toBe(1);
    const r = canActivateAcceleration(data, totalMonthsOf(data));
    expect(r.ok).toBe(false);
    expect(r.reason).toContain("未解锁");
    expect(accelerationStateLabel(r)).toBe("未解锁");
  });

  it("qTime>0：进行中，且拦截不重复扣费", () => {
    const data = unlockedData({ qTime: 600000 });
    const diamondBefore = data.base.diamond;
    const r = canActivateAcceleration(data, totalMonthsOf(data));
    expect(r.ok).toBe(false);
    expect(r.reason).toContain("进行中");
    expect(r.reason).toContain("10:00");
    expect(accelerationStateLabel(r)).toBe("进行中");
    expect(applyLocalAcceleration(data)).toBe(false);
    expect(data.base.diamond).toBe(diamondBefore);
    expect(data.infoOt.qTime).toBe(600000);
  });

  it("仙晶不足 10：拒绝且说明余额", () => {
    const data = unlockedData({ diamond: 9 });
    data.base.shenyuan = 0;
    const r = canActivateAcceleration(data, totalMonthsOf(data));
    expect(r.ok).toBe(false);
    expect(r.reason).toContain("仙晶不足");
    expect(accelerationStateLabel(r)).toBe("仙晶不足");
    expect(applyLocalAcceleration(data)).toBe(false);
    expect(data.base.diamond).toBe(9);
    expect(data.infoOt.qTime).toBe(0);
  });

  it("已解锁、无加速、余额足够：可购买", () => {
    const data = unlockedData({ diamond: 10 });
    const r = canActivateAcceleration(data, totalMonthsOf(data));
    expect(r.ok).toBe(true);
    expect(accelerationStateLabel(r)).toBe("可购买");
    expect(applyLocalAcceleration(data)).toBe(true);
    expect(data.base.diamond).toBe(10 - ACCELERATION_COST_DIAMOND);
    expect(data.infoOt.qTime).toBe(ACCELERATION_DURATION_MS);
    expect(ACCELERATION_DURATION_MS).toBe(1_800_000);
    expect(ACCELERATION_COST_DIAMOND).toBe(10);
    expect(ACCELERATION_UNLOCK_MONTHS).toBe(20);
  });

  it("剩余时间格式 mm:ss", () => {
    expect(formatRemaining(1_800_000)).toBe("30:00");
    expect(formatRemaining(65_000)).toBe("01:05");
    expect(formatRemaining(0)).toBe("00:00");
    expect(formatRemaining(-5)).toBe("00:00");
  });
});

describe("加速窗渲染四态文案", () => {
  it("未解锁态显示进度与禁用购买", () => {
    const data = unlockedData({ year: 1, month: 1 });
    const html = renderToStaticMarkup(createElement(JiasuWindow, { ctx: fakeCtx(data) }));
    expect(html).toContain('data-testid="jiasu-window"');
    expect(html).toContain("未解锁");
    expect(html).toContain("解锁进度：1 / 20 个月");
    expect(html).toContain('disabled=""');
    expect(html).toContain('data-testid="jiasu-icon"');
    expect(html).toContain("/assets/art/icon/res_2.webp");
  });

  it("进行中态显示剩余 mm:ss 且购买禁用", () => {
    const data = unlockedData({ qTime: 1_800_000 });
    const html = renderToStaticMarkup(createElement(JiasuWindow, { ctx: fakeCtx(data) }));
    expect(html).toContain("进行中");
    expect(html).toContain("30:00");
    expect(html).toContain('disabled=""');
  });

  it("可购买态不禁用购买按钮", () => {
    const data = unlockedData({ diamond: 40 });
    const html = renderToStaticMarkup(createElement(JiasuWindow, { ctx: fakeCtx(data) }));
    expect(html).toContain("可购买");
    expect(html).not.toContain('disabled=""');
    expect(html).toContain("未开启");
    expect(html).toContain('data-testid="jiasu-buy"');
  });

  it("仙晶不足态显示余额与禁用", () => {
    const data = unlockedData({ diamond: 3 });
    data.base.shenyuan = 0;
    const html = renderToStaticMarkup(createElement(JiasuWindow, { ctx: fakeCtx(data) }));
    expect(html).toContain("仙晶不足");
    expect(html).toContain('data-testid="jiasu-diamond">3<');
    expect(html).toContain('disabled=""');
  });
});

describe("离线收益 1×／2× 数值（WLiXian.dealResult 公式，复用 settlement.offlineAward）", () => {
  it("90 分钟：神源 22、仙晶 45；本地免费双倍为 44/90", () => {
    const award = computeOfflineAward(90 * 60000);
    expect(award.minutes).toBe(90);
    expect(award.shenyuan).toBe(22);
    expect(award.diamond).toBe(45);
    expect(award.shenyuan * 2).toBe(44);
    expect(award.diamond * 2).toBe(90);
    // 与 core 公式一致（本线不另写公式）。
    expect(award.shenyuan).toBe(coreOfflineAward(90).shenyuan);
    expect(award.diamond).toBe(coreOfflineAward(90).diamond);
  });

  it("封顶：神源 60、仙晶 120（分钟数继续增大也不再涨）", () => {
    const award = computeOfflineAward(300 * 60000);
    expect(award.minutes).toBe(300);
    expect(award.shenyuan).toBe(60);
    expect(award.diamond).toBe(120);
    const longer = computeOfflineAward(6000 * 60000);
    expect(longer.shenyuan).toBe(60);
    expect(longer.diamond).toBe(120);
    // 双倍施加在「已封顶」的发放值上（本地免费双倍语义）。
    expect(award.shenyuan * 2).toBe(120);
    expect(award.diamond * 2).toBe(240);
  });

  it("下限：不足 1 分钟按 1 分钟算，两笔都至少 1", () => {
    const award = computeOfflineAward(61_000);
    expect(award.minutes).toBe(1);
    expect(award.shenyuan).toBe(1);
    expect(award.diamond).toBe(1);
    const zero = computeOfflineAward(0);
    expect(zero.shenyuan).toBe(1);
    expect(zero.diamond).toBe(1);
  });

  it("发放走 addConst：1× 与 2× 都是同一路径（类型 4 神源、类型 2 仙晶）", () => {
    const one = createDefaultSave(0);
    one.base.shenyuan = 0; // 只验发放路径，起点与新人礼默认值解耦
    creditOfflineAward(one, { shenyuan: 22, diamond: 45 });
    expect(one.base.shenyuan).toBe(22);
    expect(one.base.diamond).toBe(100 + 45);

    const two = createDefaultSave(0);
    two.base.shenyuan = 0;
    const award = computeOfflineAward(90 * 60000);
    creditOfflineAward(two, { shenyuan: award.shenyuan * 2, diamond: award.diamond * 2 });
    expect(two.base.shenyuan).toBe(44);
    expect(two.base.diamond).toBe(100 + 90);
    expect(two.base.gold).toBe(one.base.gold); // 不入灵石
  });
});

describe("离线窗按钮（1× 保留，新增双倍 2×）", () => {
  const ctx = (data: SaveData) => ({
    data,
    mutate: (fn: () => void) => fn(),
    close: () => undefined,
    open: () => undefined,
    payload: { minutes: 120, shenyuan: 30, diamond: 60 },
    refresh: () => undefined,
  });

  it("同时渲染原有 1× 按钮与新的 2× 按钮", () => {
    const html = renderToStaticMarkup(createElement(OfflineWindow, { ctx: ctx(createDefaultSave(0)) }));
    expect(html).toContain('data-testid="btn-offline-claim"');
    expect(html).toContain('data-testid="offline-claim2"');
    expect(html).toContain("领取双倍");
    expect(html).toContain("双倍可领：神源 60、仙晶 120");
    expect(html).toContain('data-testid="offline-shenyuan">30<');
    expect(html).toContain('data-testid="offline-diamond">60<');
    expect(html).not.toContain("没有广告翻倍");
  });

  it("payload 非法时仍给关闭入口，不出现领取按钮", () => {
    const data = createDefaultSave(0);
    const html = renderToStaticMarkup(
      createElement(OfflineWindow, {
        ctx: { ...ctx(data), payload: null },
      }),
    );
    expect(html).toContain("暂无可领取的离线奖励");
    expect(html).not.toContain('data-testid="offline-claim2"');
  });
});
