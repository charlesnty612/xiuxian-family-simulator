/**
 * 签到（福利）线（P2-C）回归：
 * - 默认补齐：缺字段/短数组由 ensureQiandao 补默认（dayy=1、两组 8 格），已领值不丢；
 * - 三态：WqianWeek.jiangLi 口径 locked / claimable / double / done；
 * - 发奖：按表 lz_qian 两份 addConst（当前 7 天全同：仙晶 100 + 神源 50），基础礼与双倍礼各一份；
 * - 幂等：重复领取/双领、未到达、非法天数一律拦截且不重复发奖；
 * - 跨日：推进归 timeSettlement.eveDayCz（本仓 P0 已实现），此处只验其回卷契约与窗口只读衔接；
 * - 窗口：renderToString 不抛错（默认档 / 本轮完成档），注册形状合契约。
 *
 * 突变验证（改回缺陷版应变红）：
 * - ①重复领取不重复发奖：基础礼+双倍礼各领一次后，再点两种领取都应 ok=false 且余额不变；
 *   若守卫被去掉（不查已领标记），余额会多出 100/50，断言变红。
 * - ②标记不得串位：领完基础礼后 award2 必须仍为 0 且状态为 double（不是 done）；
 *   若 base 分支错置 award2（或两分支都置），状态与双倍可用性断言变红。另以精确余额断言
 *   每档恰好两份 addConst（不多不少，顺序/份数改错即红）。
 *
 * 原文出处：WqianWeek（shouWqiandao/jiangLi/aaa）、WqianWeek2.shouWqiandao、lz_qian（见 src/core/qiandao.ts 文件头）。
 * 数值期望取生成表 lz_qian 复核，并以原文字面量（ 仙晶 100、神源 50）锚定首日，防表/解析双错同偏。
 */
import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import {
  QIANDAO_DAYS, QIANDAO_OPEN_ID, claimQiandao, ensureQiandao, qiandaoDays, qiandaoSummary,
} from "../../src/core/qiandao.js";
import { eveDayCz } from "../../src/core/timeSettlement.js";
import type { SaveData } from "../../src/core/types.js";
import { windows } from "../../src/ui/windows/qiandao.registry.js";
import { qiandaoClaimReason, qiandaoDoubleReason } from "../../src/ui/windows/QiandaoWindow.js";
import lzQian from "../../src/data/generated/tables/lz_qian.json";
import { depsWith, newSave } from "./fixture-helpers.js";

type QianRow = { id: number; day: number; award: string };
const qianRows = lzQian.rows as QianRow[];

/** 按生成表复核：某天应发两份 [类型,数量]。 */
function tableAwards(day: number): Array<[number, number]> {
  const row = qianRows.find((r) => r.day === day);
  expect(row, "lz_qian 第 " + day + " 天行存在").toBeTruthy();
  const p = row!.award.split("|").map((s) => parseInt(s, 10));
  return [[p[0], p[1]], [p[2], p[3]]] as Array<[number, number]>;
}

/** 当前仙晶/神源余额（delta 口径，不假设默认档初值）。 */
function wallet(data: SaveData): { diamond: number; shenyuan: number } {
  return { diamond: data.base.diamond, shenyuan: data.base.shenyuan };
}

function ctxOf(data: SaveData): {
  data: SaveData; mutate: (fn: () => void) => void; close: () => void;
  open: (id: string, payload?: unknown) => void; payload: unknown; refresh: () => void;
} {
  return {
    data,
    mutate: (fn: () => void) => fn(),
    close: () => undefined,
    open: () => undefined,
    payload: null,
    refresh: () => undefined,
  };
}

describe("qiandao: 默认补齐与三态展示", () => {
  it("缺字段时 ensureQiandao 补 dayy=1 与两组 8 格 0", () => {
    const data = newSave();
    const info = data.qiandaoInfo as unknown as { dayy?: unknown; award?: unknown; award2?: unknown };
    info.dayy = undefined;
    info.award = undefined;
    info.award2 = undefined;
    ensureQiandao(data);
    expect(data.qiandaoInfo.dayy).toBe(1);
    expect(data.qiandaoInfo.award).toHaveLength(8);
    expect(data.qiandaoInfo.award2).toHaveLength(8);
    expect(data.qiandaoInfo.award.every((v) => v === 0)).toBe(true);
    expect(data.qiandaoInfo.award2.every((v) => v === 0)).toBe(true);
    // 幂等：再补一次不改已写入的值
    data.qiandaoInfo.award[1] = 1;
    ensureQiandao(data);
    expect(data.qiandaoInfo.award[1]).toBe(1);
  });

  it("短数组补长到 8，既有已领值保留", () => {
    const data = newSave();
    data.qiandaoInfo.dayy = 3;
    data.qiandaoInfo.award = [0, 1, 1];
    data.qiandaoInfo.award2 = [0, 1];
    ensureQiandao(data);
    expect(data.qiandaoInfo.award).toEqual([0, 1, 1, 0, 0, 0, 0, 0]);
    expect(data.qiandaoInfo.award2).toEqual([0, 1, 0, 0, 0, 0, 0, 0]);
    expect(data.qiandaoInfo.dayy).toBe(3);
  });

  it("首日：day1 可领、day2..7 未到达；奖励与 lz_qian 表一致", () => {
    const data = newSave();
    const deps = depsWith(20261213);
    const days = qiandaoDays(data, deps);
    expect(days).toHaveLength(7);
    expect(QIANDAO_DAYS).toBe(7);
    for (const d of days) {
      const [a1, a2] = tableAwards(d.day);
      expect([d.award1.type, d.award1.amount]).toEqual(a1);
      expect([d.award2.type, d.award2.amount]).toEqual(a2);
      expect(d.state).toBe(d.day === 1 ? "claimable" : "locked");
    }
    // 原文字面量锚点（lz_qian 各行 "2|100|4|50" = 仙晶 100 + 神源 50）
    expect(days[0].award1).toEqual({ type: 2, amount: 100 });
    expect(days[0].award2).toEqual({ type: 4, amount: 50 });
    expect(qiandaoSummary(data, deps)).toEqual({ dayy: 1, claimed: 0, doubled: 0, total: 7 });
  });

  it("跨日已推进到第 3 天（eveDayCz 口径）时，前三天可补领、其余锁定", () => {
    const data = newSave();
    data.qiandaoInfo.dayy = 3;
    const days = qiandaoDays(data, depsWith(7));
    expect(days.filter((d) => d.state === "claimable").map((d) => d.day)).toEqual([1, 2, 3]);
    expect(days.slice(3).every((d) => d.state === "locked")).toBe(true);
  });
});

describe("qiandao: 领取与双倍发奖", () => {
  it("领第 1 天基础礼：标记置位、两份奖励入账，状态转 double", () => {
    const data = newSave();
    const deps = depsWith(11);
    const before = wallet(data);
    const res = claimQiandao(data, deps, 1);
    expect(res.ok).toBe(true);
    expect(res.text).toContain("仙晶 100");
    expect(res.text).toContain("神源 50");
    expect(data.qiandaoInfo.award[1]).toBe(1);
    expect(data.base.diamond - before.diamond).toBe(100);
    expect(data.base.shenyuan - before.shenyuan).toBe(50);
    expect(qiandaoDays(data, deps)[0].state).toBe("double");
    expect(qiandaoSummary(data, deps)).toMatchObject({ claimed: 1, doubled: 0 });
  });

  it("突变验证②：基础礼分支不得置双倍标记；双倍只再补一份，状态转 done", () => {
    const data = newSave();
    const deps = depsWith(12);
    const before = wallet(data);
    expect(claimQiandao(data, deps, 1).ok).toBe(true);
    // 若 base 分支错置 award2[1]=1，这里会变 1 且状态变 done（本用例即为此而设，改回缺陷版应变红）
    expect(data.qiandaoInfo.award2[1]).toBe(0);
    expect(qiandaoDays(data, deps)[0].state).toBe("double");

    const res = claimQiandao(data, deps, 1, true);
    expect(res.ok).toBe(true);
    expect(data.qiandaoInfo.award2[1]).toBe(1);
    expect(qiandaoDays(data, deps)[0].state).toBe("done");
    // 每档恰一份两料：共 2×(仙晶 100 + 神源 50)，不多不少（份数/配对改错即红）
    expect(data.base.diamond - before.diamond).toBe(200);
    expect(data.base.shenyuan - before.shenyuan).toBe(100);
    expect(qiandaoSummary(data, deps)).toMatchObject({ claimed: 1, doubled: 1 });
  });

  it("突变验证①：重复领取/重复双领被拦截且不重复发奖", () => {
    const data = newSave();
    const deps = depsWith(13);
    const before = wallet(data);
    expect(claimQiandao(data, deps, 1).ok).toBe(true);
    expect(claimQiandao(data, deps, 1).ok).toBe(false); // 基础礼重复点
    expect(claimQiandao(data, deps, 1, true).ok).toBe(true);
    expect(claimQiandao(data, deps, 1, true).ok).toBe(false); // 双倍重复点
    expect(claimQiandao(data, deps, 1).ok).toBe(false); // done 后再点基础礼
    // 守卫若被去掉（不查标记直接发奖），余额会高于 200/100，本断言变红
    expect(data.base.diamond - before.diamond).toBe(200);
    expect(data.base.shenyuan - before.shenyuan).toBe(100);
    expect(data.qiandaoInfo.award[1]).toBe(1);
    expect(data.qiandaoInfo.award2[1]).toBe(1);
  });

  it("双倍须在基础礼之后：未领基础礼时领双倍被拒且不发奖", () => {
    const data = newSave();
    const deps = depsWith(14);
    const before = wallet(data);
    const res = claimQiandao(data, deps, 1, true);
    expect(res.ok).toBe(false);
    expect(res.text).toContain("先领取");
    expect(data.qiandaoInfo.award2[1]).toBe(0);
    expect(wallet(data)).toEqual(before);
  });

  it("未到达的天数与非法天数拒绝领取且不发奖", () => {
    const data = newSave();
    const deps = depsWith(15);
    const before = wallet(data);
    expect(claimQiandao(data, deps, 2).ok).toBe(false);
    expect(claimQiandao(data, deps, 2, true).ok).toBe(false);
    expect(claimQiandao(data, deps, 0).ok).toBe(false);
    expect(claimQiandao(data, deps, 8).ok).toBe(false);
    expect(wallet(data)).toEqual(before);
    expect(data.qiandaoInfo.award.every((v) => v === 0)).toBe(true);
  });

  it("补领多日：一轮内逐日基础+双倍可全部领满，汇总计数正确", () => {
    const data = newSave();
    data.qiandaoInfo.dayy = 7;
    const deps = depsWith(16);
    const before = wallet(data);
    for (let day = 1; day <= 7; day += 1) {
      expect(claimQiandao(data, deps, day).ok).toBe(true);
      expect(claimQiandao(data, deps, day, true).ok).toBe(true);
    }
    expect(qiandaoDays(data, deps).every((d) => d.state === "done")).toBe(true);
    expect(qiandaoSummary(data, deps)).toEqual({ dayy: 7, claimed: 7, doubled: 7, total: 7 });
    const [a1, a2] = tableAwards(1);
    // 7 天全行同值时按表复核总量：每份 = 两料各发 (基础+双倍) 2 次 × 7 天
    expect(qianRows.every((r) => r.award === qianRows[0].award)).toBe(true);
    expect(data.base.diamond - before.diamond).toBe(a1[1] * 2 * 7);
    expect(data.base.shenyuan - before.shenyuan).toBe(a2[1] * 2 * 7);
  });
});

describe("qiandao: 跨日推进衔接（P0 eveDayCz，不在本模块重做）", () => {
  it("自然日推进 dayy+1，满 8 回卷到 1 并清空两组标记", () => {
    const data = newSave();
    (data.base.openIcon as unknown[]).push(QIANDAO_OPEN_ID);
    data.qiandaoInfo.dayy = 7;
    data.qiandaoInfo.award = [0, 1, 1, 1, 1, 1, 1, 1];
    data.qiandaoInfo.award2 = [0, 1, 1, 1, 1, 1, 1, 1];
    eveDayCz(data, Date.now(), true);
    expect(data.qiandaoInfo.dayy).toBe(1);
    expect(data.qiandaoInfo.award).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(data.qiandaoInfo.award2).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    const days = qiandaoDays(data, depsWith(17));
    expect(days[0].state).toBe("claimable");
  });
});

describe("qiandao: 窗口与注册形状", () => {
  it("注册表形状：id/title/entry/layer/modal 合契约", () => {
    expect(windows).toHaveLength(1);
    const w = windows[0];
    expect(w.id).toBe("qiandao.panel");
    expect(w.title).toBe("福利");
    expect(w.entry).toEqual({ group: "系统", label: "福利", order: 11, openId: 100002 });
    expect(w.layer).toBe("window");
    expect(w.modal).toBe(true);
  });

  it("默认档 renderToString 不抛错，含进度与七天格、按钮禁用原因", () => {
    const data = newSave();
    const html = renderToString(windows[0].render(ctxOf(data)));
    expect(html).toContain("福利");
    expect(html).toContain("本轮进度 1/7");
    expect(html).toContain("第1天");
    expect(html).toContain("第7天");
    expect(html).toContain("仙晶 100");
    expect(html).toContain("可领取");
    expect(html).toContain("未开始");
    expect(html).toContain("disabled");
    expect(html).toContain("尚未到达");
  });

  it("本轮双领全满档：提示跨日重开且继续渲染不抛错", () => {
    const data = newSave();
    data.qiandaoInfo.dayy = 7;
    data.qiandaoInfo.award = [0, 1, 1, 1, 1, 1, 1, 1];
    data.qiandaoInfo.award2 = [0, 1, 1, 1, 1, 1, 1, 1];
    const html = renderToString(windows[0].render(ctxOf(data)));
    expect(html).toContain("本轮进度 7/7");
    expect(html).toContain("本轮已完成，跨日重开");
    expect(html).toContain("已领取（双倍）");
  });

  it("按钮禁用原因（显示层纯函数）：可领返回 null，其余给出玩家可读原因", () => {
    expect(qiandaoClaimReason(1, "claimable")).toBeNull();
    expect(qiandaoClaimReason(2, "locked")).toBe("第 2 天尚未到达");
    expect(qiandaoClaimReason(1, "double")).toBe("第 1 天基础奖励已领取");
    expect(qiandaoClaimReason(1, "done")).toBe("第 1 天奖励已领满");
    expect(qiandaoDoubleReason(1, "double")).toBeNull();
    expect(qiandaoDoubleReason(1, "claimable")).toBe("先领取第 1 天基础奖励");
  });
});
