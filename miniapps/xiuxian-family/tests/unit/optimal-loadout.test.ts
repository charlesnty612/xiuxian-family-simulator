/**
 * 丹方 / 符箓「一键最优配置」回归：
 * - 最优性与独立穷举基准逐预算对齐（6 槽、丹力 / 符力约束、并列规则）；
 * - 一键应用替换手选并立即结算（丹方 xlAdd 变化触发月修重算）；
 * - 资源不足与空表不改存档；未知类型 / add<=0 的假表行被忽略；
 * - 窗口渲染按钮与帮助文案。
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { defaultGameConfig, type GameConfig } from "../../src/core/configRuntime.js";
import type { SaveData } from "../../src/core/types.js";
import { changeRoleExpGet, getRole3 } from "../../src/core/settlement.js";
import {
  MAX_PILL_SLOTS, autoPickPills, bestPillSelection, ensureLiandanState, liandanPillList, pillEffectKey, pillInfo,
  settleLiandan,
} from "../../src/core/liandan.js";
import {
  TALLY_EFFECT_KEY, ZHIFU_SLOT_MAX, autoPickTally, bestTallySelection, ensureZhifu, settleTally, tallyEffects,
  tallyOrdered, tallyRow, toggleTally,
} from "../../src/core/zhifu.js";
import { LiandanWindow } from "../../src/ui/windows/LiandanWindow.js";
import { ZhifuWindow } from "../../src/ui/windows/ZhifuWindow.js";
import { windowHelpFor } from "../../src/ui/shell/windowHelp.js";
import { addMember, depsWith, newSave } from "./fixture-helpers.js";

interface OracleItem { id: number; cost: number; value: number; order: number }

/** 测试侧独立穷举：逐子集枚举（非剪枝 DFS 复用实现），只按同一公开口径比较结果。 */
function bruteLoadout(
  cands: readonly OracleItem[], budget: number, maxSlots: number,
): { ids: number[]; cost: number; value: number } {
  const items = cands
    .filter((c) => c.value > 0 && c.cost >= 0 && c.cost <= budget)
    .sort((a, b) => (a.order - b.order) || (a.id - b.id));
  let bestIdx: number[] = [];
  let bestValue = 0;
  let bestCost = 0;
  let bestLen = 0;
  let hasBest = false;
  const chosen: number[] = [];
  const lexLess = (a: readonly number[], b: readonly number[]): boolean => {
    const n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i++) if (a[i]! !== b[i]!) return a[i]! < b[i]!;
    return a.length < b.length;
  };
  const consider = (cost: number, value: number): void => {
    const len = chosen.length;
    let better = false;
    if (!hasBest) better = true;
    else if (value !== bestValue) better = value > bestValue;
    else if (len !== bestLen) better = len < bestLen;
    else if (cost !== bestCost) better = cost < bestCost;
    else better = lexLess(chosen, bestIdx);
    if (!better) return;
    hasBest = true;
    bestIdx = chosen.slice();
    bestValue = value;
    bestCost = cost;
    bestLen = len;
  };
  const dfs = (start: number, cost: number, value: number): void => {
    consider(cost, value);
    if (chosen.length >= maxSlots) return;
    for (let i = start; i < items.length; i++) {
      const it = items[i]!;
      const nextCost = cost + it.cost;
      if (nextCost > budget) continue;
      chosen.push(i);
      dfs(i + 1, nextCost, value + it.value);
      chosen.pop();
    }
  };
  dfs(0, 0, 0);
  return { ids: bestIdx.map((i) => items[i]!.id), cost: bestCost, value: bestValue };
}

function pillOracle(): OracleItem[] {
  return (defaultGameConfig.rows("lz_pill") as unknown as Array<Record<string, unknown>>)
    .filter((r) => pillEffectKey(Number(r.type)) !== null && Number(r.add) > 0)
    .map((r) => ({ id: Number(r.id), cost: Number(r.need_danli), value: Number(r.add), order: Number(r.order) }));
}

function tallyOracle(): OracleItem[] {
  return (defaultGameConfig.rows("lz_tally") as unknown as Array<Record<string, unknown>>)
    .filter((r) => TALLY_EFFECT_KEY[Number(r.type)] !== undefined && Number(r.add) > 0)
    .map((r) => ({ id: Number(r.id), cost: Number(r.need_fuli), value: Number(r.add), order: Number(r.order) }));
}

function ctxOf(data: SaveData) {
  return {
    data,
    mutate: (fn: () => void) => { fn(); },
    close: () => undefined,
    open: () => undefined,
    payload: undefined,
    refresh: () => undefined,
  };
}

describe("丹方一键最优配置", () => {
  it("各丹力档位与独立穷举基准一致，且满足 6 槽 / 丹力约束", () => {
    const cands = pillOracle();
    const budgets = [0, 4, 5, 10, 20, 30, 40, 60, 80, 100, 150, 200, 300, 400, 600, 800, 5000];
    for (const b of budgets) {
      const got = bestPillSelection(defaultGameConfig, b);
      const want = bruteLoadout(cands, b, MAX_PILL_SLOTS);
      expect(got.ids, "丹力 " + b).toEqual(want.ids);
      expect(got.cost, "丹力 " + b).toBe(want.cost);
      expect(got.total, "丹力 " + b).toBe(want.value);
      expect(got.cost, "丹力 " + b).toBeLessThanOrEqual(b);
      expect(got.ids.length, "丹力 " + b).toBeLessThanOrEqual(MAX_PILL_SLOTS);
      expect(new Set(got.ids).size, "丹力 " + b).toBe(got.ids.length);
      const summed = { xlAdd: 0, attAdd: 0, defAdd: 0, hpAdd: 0, spAdd: 0 };
      for (const id of got.ids) {
        const p = pillInfo(defaultGameConfig, id);
        expect(p, "丹方 " + id).toBeDefined();
        const key = pillEffectKey(p!.type)!;
        summed[key] += p!.add;
      }
      expect(got.adds, "丹力 " + b).toEqual(summed);
      expect(Object.values(got.adds).reduce((s, v) => s + v, 0), "丹力 " + b).toBe(got.total);
    }
    expect(bestPillSelection(defaultGameConfig, 0).ids).toEqual([]);
    expect(bestPillSelection(defaultGameConfig, 5000).ids.length).toBe(MAX_PILL_SLOTS);
  });

  it("一键最优：替换手选并立即结算，xlAdd 变化触发月修重算", () => {
    const data = newSave();
    const deps = depsWith(41);
    const memberId = addMember(
      data,
      { stamp: 1, liandan: 0, jinjie: 1, body: 0, flairId: 0, age: 20, xing: "丹", ming: "修" },
      { gongfaAdd: { exp: 100 } },
    );
    const baseExp = changeRoleExpGet(data, deps, memberId);
    expect(baseExp).toBeGreaterThan(0);
    const st = ensureLiandanState(data);
    st.danli = 150;
    const opt = bestPillSelection(defaultGameConfig, 150);
    expect(opt.adds.xlAdd).toBeGreaterThan(0);
    const manual = liandanPillList(defaultGameConfig, []).find(
      (p) => p.type === 2 && p.cost <= 150 && !opt.ids.includes(p.id),
    );
    expect(manual).toBeDefined();
    st.pos = [manual!.id];
    settleLiandan(data, deps);
    expect(st.attAdd).toBe(manual!.add);
    expect(st.xlAdd).toBe(0);

    const res = autoPickPills(data, deps);
    expect(res.ok).toBe(true);
    expect(st.pos).toEqual(opt.ids);
    expect(st.pos).not.toContain(manual!.id);
    expect(st.xlAdd).toBe(opt.adds.xlAdd);
    expect(st.hpAdd).toBe(opt.adds.hpAdd);
    expect(st.attAdd).toBe(opt.adds.attAdd);
    expect(st.defAdd).toBe(opt.adds.defAdd);
    expect(st.spAdd).toBe(opt.adds.spAdd);
    expect(res.ids).toEqual(opt.ids);
    expect(res.cost).toBe(opt.cost);
    expect(res.total).toBe(opt.total);
    expect(res.settle?.xlChanged).toBe(true);
    expect(res.settle?.refreshed).toContain(memberId);
    expect(getRole3(data, memberId)!.expDay).toBeGreaterThan(baseExp);
    expect(res.text).toContain("一键最优");
  });

  it("一键最优：丹力不足或丹方表为空时拒绝且不改存档", () => {
    const data = newSave();
    const deps = depsWith(42);
    const all = liandanPillList(defaultGameConfig, []);
    const cheapest = Math.min(...all.map((p) => p.cost));
    const st = ensureLiandanState(data);
    st.danli = cheapest - 1;
    st.pos = [all.find((p) => p.cost === cheapest)!.id];
    settleLiandan(data, deps);
    const snap = JSON.stringify(data.liandan);
    const res = autoPickPills(data, deps);
    expect(res.ok).toBe(false);
    expect(res.reason).toBe("insufficient");
    expect(res.text).toContain("丹力不足");
    expect(JSON.stringify(data.liandan)).toBe(snap);

    const emptyCfg = {
      ...defaultGameConfig,
      rows: (t: string) => (t === "lz_pill" ? [] : defaultGameConfig.rows(t)),
      row: (t: string, id: number) => (t === "lz_pill" ? undefined : defaultGameConfig.row(t, id)),
    } as unknown as GameConfig;
    const res2 = autoPickPills(data, { ...deps, config: emptyCfg });
    expect(res2.ok).toBe(false);
    expect(res2.reason).toBe("no-pill");
    expect(JSON.stringify(data.liandan)).toBe(snap);
  });

  it("最优解忽略无结算映射的未知类型与 add<=0 的假表行", () => {
    const fakeRows = [
      { id: 1, type: 9, name: "真丹", grade: 1, need_danli: 5, add: 20, des: "", order: 1 },
      { id: 2, type: 7, name: "假丹", grade: 1, need_danli: 1, add: 9999, des: "", order: 0 },
      { id: 3, type: 9, name: "空丹", grade: 1, need_danli: 1, add: 0, des: "", order: 0 },
    ];
    const fakeCfg = {
      ...defaultGameConfig,
      rows: (t: string) => (t === "lz_pill" ? fakeRows : defaultGameConfig.rows(t)),
      row: (t: string, id: number) => (t === "lz_pill" ? fakeRows.find((r) => r.id === id) : defaultGameConfig.row(t, id)),
    } as unknown as GameConfig;
    const sel = bestPillSelection(fakeCfg, 100);
    expect(sel.ids).toEqual([1]);
    expect(sel.total).toBe(20);
    expect(sel.adds.xlAdd).toBe(20);
  });
});

describe("符箓一键最优配置", () => {
  it("各符力档位与独立穷举基准一致，且满足 6 槽 / 符力约束", () => {
    const deps = { config: defaultGameConfig };
    const cands = tallyOracle();
    const budgets = [0, 4, 5, 10, 20, 30, 40, 50, 60, 70, 80, 100, 150, 200, 300, 500, 800, 1000, 2000, 5000];
    for (const b of budgets) {
      const got = bestTallySelection(deps, b);
      const want = bruteLoadout(cands, b, ZHIFU_SLOT_MAX);
      expect(got.ids, "符力 " + b).toEqual(want.ids);
      expect(got.cost, "符力 " + b).toBe(want.cost);
      expect(got.total, "符力 " + b).toBe(want.value);
      expect(got.cost, "符力 " + b).toBeLessThanOrEqual(b);
      expect(got.ids.length, "符力 " + b).toBeLessThanOrEqual(ZHIFU_SLOT_MAX);
      expect(new Set(got.ids).size, "符力 " + b).toBe(got.ids.length);
      const summed = { hpDes: 0, attDes: 0, defDes: 0, spDes: 0 };
      for (const id of got.ids) {
        const row = tallyRow(deps, id);
        expect(row, "符箓 " + id).toBeDefined();
        const key = TALLY_EFFECT_KEY[Number(row!.type)]!;
        summed[key] += Number(row!.add);
      }
      expect(got.effects, "符力 " + b).toEqual(summed);
      expect(Object.values(got.effects).reduce((s, v) => s + v, 0), "符力 " + b).toBe(got.total);
    }
    expect(bestTallySelection(deps, 0).ids).toEqual([]);
    expect(bestTallySelection(deps, 5000).ids.length).toBe(ZHIFU_SLOT_MAX);
  });

  it("一键最优：替换手选并立即结算四类对敌削弱", () => {
    const data = newSave();
    const deps = { config: defaultGameConfig };
    const z = ensureZhifu(data);
    const rows = tallyOrdered(data, deps);
    const maxNeed = Math.max(...rows.map((r) => Number(r.need_fuli)));
    const expensive = rows.find((r) => Number(r.need_fuli) === maxNeed)!;
    z.fuli = maxNeed;
    expect(toggleTally(data, deps, Number(expensive.id)).ok).toBe(true);
    settleTally(data, deps);
    z.fuli = maxNeed - 1;
    const opt = bestTallySelection(deps, z.fuli);
    expect(opt.ids.length).toBeGreaterThan(0);
    expect(opt.ids).not.toContain(Number(expensive.id));

    const res = autoPickTally(data, deps);
    expect(res.ok).toBe(true);
    expect(z.pos).toEqual(opt.ids);
    expect(z.pos).not.toContain(Number(expensive.id));
    expect(z.hpDes).toBe(opt.effects.hpDes);
    expect(z.attDes).toBe(opt.effects.attDes);
    expect(z.defDes).toBe(opt.effects.defDes);
    expect(z.spDes).toBe(opt.effects.spDes);
    expect(res.effects).toEqual(opt.effects);
    expect(res.cost).toBe(opt.cost);
    expect(res.total).toBe(opt.total);
    expect(tallyEffects(data, deps)).toEqual(opt.effects);
    expect(res.text).toContain("一键最优");
  });

  it("一键最优：符力不足或符箓表为空时拒绝且不改存档", () => {
    const data = newSave();
    const deps = { config: defaultGameConfig };
    const z = ensureZhifu(data);
    const rows = tallyOrdered(data, deps);
    const minCost = Math.min(...rows.map((r) => Number(r.need_fuli)));
    z.fuli = minCost - 1;
    z.pos = [Number(rows.find((r) => Number(r.need_fuli) === minCost)!.id)];
    settleTally(data, deps);
    const snap = JSON.stringify(data.zhifu);
    const res = autoPickTally(data, deps);
    expect(res.ok).toBe(false);
    expect(res.reason).toBe("符力不足");
    expect(res.text).toContain("符力不足");
    expect(JSON.stringify(data.zhifu)).toBe(snap);

    const emptyCfg = {
      ...defaultGameConfig,
      rows: (t: string) => (t === "lz_tally" ? [] : defaultGameConfig.rows(t)),
      row: (t: string, id: number) => (t === "lz_tally" ? undefined : defaultGameConfig.row(t, id)),
    } as unknown as GameConfig;
    const res2 = autoPickTally(data, { config: emptyCfg });
    expect(res2.ok).toBe(false);
    expect(res2.reason).toBe("符箓表为空");
    expect(JSON.stringify(data.zhifu)).toBe(snap);
  });

  it("最优解忽略 type9 与 add<=0 的假表行", () => {
    const fakeRows = [
      { id: 1, type: 1, name: "真符", grade: 1, need_fuli: 5, add: 1, des: "", order: 1 },
      { id: 2, type: 9, name: "假符", grade: 1, need_fuli: 1, add: 9999, des: "", order: 0 },
      { id: 3, type: 2, name: "空符", grade: 1, need_fuli: 1, add: 0, des: "", order: 0 },
    ];
    const fakeCfg = {
      ...defaultGameConfig,
      rows: (t: string) => (t === "lz_tally" ? fakeRows : defaultGameConfig.rows(t)),
      row: (t: string, id: number) => (t === "lz_tally" ? fakeRows.find((r) => r.id === id) : defaultGameConfig.row(t, id)),
    } as unknown as GameConfig;
    const sel = bestTallySelection({ config: fakeCfg }, 100);
    expect(sel.ids).toEqual([1]);
    expect(sel.total).toBe(1);
    expect(sel.effects).toEqual({ hpDes: 1, attDes: 0, defDes: 0, spDes: 0 });
  });
});

describe("一键最优配置窗口与帮助", () => {
  it("两个窗口都渲染一键最优配置按钮，帮助说明重排与结算口径", () => {
    const data = newSave();
    const lh = renderToString(createElement(LiandanWindow, { ctx: ctxOf(data) }));
    expect(lh).toContain("一键最优配置");
    expect(lh).toContain("结算丹方");
    expect(lh).toContain('data-testid="liandan-optimal"');
    const zh = renderToString(createElement(ZhifuWindow, { ctx: ctxOf(data) }));
    expect(zh).toContain("一键最优配置");
    expect(zh).toContain("结算符箓");
    expect(zh).toContain('data-testid="zhifu-optimal"');
    expect(windowHelpFor("liandan.pool").join("")).toContain("一键最优配置");
    expect(windowHelpFor("zhifu.pool").join("")).toContain("一键最优配置");
  });
});
