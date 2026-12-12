/**
 * 成就单测（P2-C）：补齐默认 / 前缀解锁与断档 / 一次性写入 / 计数器高水位 / 四类映射 /
 * 视图分组的逆序与状态 / 领取发奖与幂等 / 窗口与注册表渲染。
 * 期望阈值与奖励一律经 deps.config 读真实生成表 lz_marvel，不手抄表值。
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { addMember, depsWith, newSave } from "./fixture-helpers.js";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import { resourceLabel } from "../../src/core/resourceLabels.js";
import {
  CHENGJIU_TABLE,
  CHENGJIU_WINDOW_ID,
  chengjiuAwardLabel,
  chengjiuCounters,
  chengjiuGroups,
  chengjiuPendingCount,
  aliveMembersOf,
  checkChengjiu,
  gameDaysOf,
  claimChengjiu,
  ensureChengjiu,
} from "../../src/core/chengjiu.js";
import { ChengjiuWindow } from "../../src/ui/windows/ChengjiuWindow.js";
import { windows } from "../../src/ui/windows/chengjiu.registry.js";
import type { SaveData } from "../../src/core/types.js";

const cfg = defaultGameConfig;
const T0 = 1_700_000_000_000;

type Row = { id: number; num: number; award: string; type_name?: string };
function rowsOf(type: number): Row[] {
  return cfg.group(CHENGJIU_TABLE, type, "type") as unknown as Row[];
}
function awardOf(row: Row): [number, number] {
  const parts = String(row.award).split("|").map((s) => parseInt(s, 10));
  return [parts[0], parts[1]];
}
function zero() {
  return { day: 0, members: 0, years: 0, welfare: 0, now: T0 };
}
function fakeCtx(data: SaveData) {
  return {
    data,
    mutate: (fn: () => void) => fn(),
    close: () => undefined,
    open: () => undefined,
    payload: undefined,
    refresh: () => undefined,
  };
}
function held(data: SaveData, type: number): number {
  if (type === 1) return data.base.gold;
  if (type === 2) return data.base.diamond;
  if (type === 3) return data.base.tuiyan;
  if (type === 4) return data.base.shenyuan;
  return data.dazhenInfo.num;
}

describe("成就 ensureChengjiu", () => {
  it("缺 cjInfo 时补齐四类 lockCj / timeCj / stateCj / zhibo / counters，且不新增存档分键", () => {
    const data = newSave();
    const keys = Object.keys(data).length;
    data.cjInfo = {} as SaveData["cjInfo"];

    ensureChengjiu(data);

    expect(data.cjInfo.lockCj).toEqual({ 1: [], 2: [], 3: [], 4: [] });
    expect(data.cjInfo.timeCj).toEqual({});
    expect(data.cjInfo.stateCj).toEqual([]);
    expect(data.cjInfo.zhibo).toEqual([]);
    expect(chengjiuCounters(data)).toEqual({ day: 0, members: 0, years: 0, welfare: 0 });
    expect(Object.keys(data).length).toBe(keys);
  });

  it("归一脏数据：lockCj 去重并丢非数字、timeCj 非法值归零", () => {
    const data = newSave();
    data.cjInfo = { lockCj: { 1: [3, 3, "x" as never] }, timeCj: { 9: "abc" }, stateCj: [7, 7], zhibo: [8] } as never;

    ensureChengjiu(data);

    expect(data.cjInfo.lockCj[1]).toEqual([3]);
    expect(data.cjInfo.lockCj[2]).toEqual([]);
    expect(data.cjInfo.timeCj).toEqual({ 9: 0 });
    expect(data.cjInfo.stateCj).toEqual([7]);
    expect(data.cjInfo.zhibo).toEqual([8]);
  });
});

describe("成就 checkChengjiu", () => {
  it("按 lz_marvel.num 只解锁连续前缀，写入 lockCj / zhibo / timeCj", () => {
    const data = newSave();
    const deps = depsWith(7);
    const t1 = rowsOf(1);
    const third = t1[2];
    const fourth = t1[3];

    const newly = checkChengjiu(data, deps, { ...zero(), welfare: third.num });

    expect(newly).toEqual(t1.slice(0, 3).map((r) => r.id));
    expect(data.cjInfo.lockCj[1]).toEqual(t1.slice(0, 3).map((r) => r.id));
    expect(data.cjInfo.lockCj[1]).not.toContain(fourth.id);
    expect(data.cjInfo.zhibo).toEqual(t1.slice(0, 3).map((r) => r.id));
    for (const id of newly) expect(data.cjInfo.timeCj[String(id)]).toBe(T0);
  });

  it("同一成就只入一次：重复检测返回空数组且不覆盖达标时间", () => {
    const data = newSave();
    const deps = depsWith(8);
    const first = checkChengjiu(data, deps, { ...zero(), welfare: 30 });
    expect(first.length).toBeGreaterThan(1);
    const timeOfFirst = data.cjInfo.timeCj[String(first[0])];

    const again = checkChengjiu(data, deps, { ...zero(), welfare: 30, now: T0 + 5_000 });

    expect(again).toEqual([]);
    expect(data.cjInfo.lockCj[1]).toHaveLength(first.length);
    expect(data.cjInfo.timeCj[String(first[0])]).toBe(timeOfFirst);
  });

  it("计数器单调：调用方传入回退值时沿用存档高水位，进度不回退、不重复解锁", () => {
    const data = newSave();
    const deps = depsWith(9);
    checkChengjiu(data, deps, { ...zero(), members: 15 });
    const unlocked = data.cjInfo.lockCj[3].length;
    expect(unlocked).toBeGreaterThan(1);

    const retry = checkChengjiu(data, deps, { ...zero(), members: 0 });

    expect(retry).toEqual([]);
    expect(data.cjInfo.lockCj[3]).toHaveLength(unlocked);
    expect(chengjiuCounters(data).members).toBe(15);
  });

  it("四类计数器分别对应陪伴 / 人口 / 传承 / 致谢，互不串档", () => {
    const data = newSave();
    const deps = depsWith(10);
    const t2 = rowsOf(2);
    const t3 = rowsOf(3);
    const t4 = rowsOf(4);

    const newly = checkChengjiu(data, deps, {
      day: t2[0].num,
      members: t3[1].num,
      years: t4[0].num,
      welfare: 0,
      now: T0,
    });

    expect(data.cjInfo.lockCj[1]).toEqual([]);
    expect(data.cjInfo.lockCj[2]).toEqual([t2[0].id]);
    expect(data.cjInfo.lockCj[3]).toEqual([t3[0].id, t3[1].id]);
    expect(data.cjInfo.lockCj[4]).toEqual([t4[0].id]);
    expect(new Set(newly)).toEqual(new Set([t2[0].id, t3[0].id, t3[1].id, t4[0].id]));
  });
});

describe("成就计数器派生", () => {
  it("gameDaysOf 按 12 月 × 30 天累计；aliveMembersOf 排除已故与胚胎", () => {
    const data = newSave();
    data.base.year = 2;
    data.base.month = 3;
    data.base.day = 5;

    expect(gameDaysOf(data)).toBe(360 + 60 + 4);

    addMember(data, { death: 0, embryonic: 0 });
    addMember(data, { death: 1, embryonic: 0 });
    addMember(data, { death: 0, embryonic: 1 });
    expect(aliveMembersOf(data)).toBe(1);
    expect(aliveMembersOf(data)).toBeGreaterThan(0);
  });
});

describe("成就视图 chengjiuGroups", () => {
  it("四组按表汇总：typeName / total / unlocked，条目按 id 逆序并带奖励与时间", () => {
    const data = newSave();
    const deps = depsWith(11);
    const t3 = rowsOf(3);
    checkChengjiu(data, deps, { ...zero(), members: t3[2].num });

    const groups = chengjiuGroups(data, deps);

    expect(groups).toHaveLength(4);
    const g3 = groups.find((g) => g.type === 3)!;
    expect(g3.typeName).toBe(t3[0].type_name);
    expect(g3.total).toBe(t3.length);
    expect(g3.unlocked).toBe(3);
    expect(g3.items.map((i) => i.id)).toEqual([t3[2].id, t3[1].id, t3[0].id]);
    const top = g3.items[0];
    expect(top.name).toBe(String((t3[2] as unknown as { name: string }).name));
    expect(top.des).toContain(String(t3[2].num));
    expect([top.awardType, top.awardAmount]).toEqual(awardOf(t3[2]));
    expect(top.time).toBe(T0);
    expect(top.pending).toBe(true);
    expect(top.claimed).toBe(false);
    expect(chengjiuAwardLabel(top)).toContain(String(top.awardAmount));
    // 其余三组未达标
    expect(groups.filter((g) => g.type !== 3).every((g) => g.unlocked === 0 && g.items.length === 0)).toBe(true);
    expect(chengjiuPendingCount(data)).toBe(3);
  });
});

describe("成就领取 claimChengjiu", () => {
  it("领取按表发奖、写 stateCj、从 zhibo 出队", () => {
    const data = newSave();
    const deps = depsWith(12);
    const row = rowsOf(1)[0];
    const [awardType, awardAmount] = awardOf(row);
    checkChengjiu(data, deps, { ...zero(), welfare: row.num });
    const before = held(data, awardType);

    const out = claimChengjiu(data, deps, row.id);

    expect(out.ok).toBe(true);
    expect(out.text).toContain("已领取");
    expect(held(data, awardType)).toBe(before + awardAmount);
    expect(data.cjInfo.stateCj).toContain(row.id);
    expect(data.cjInfo.zhibo).not.toContain(row.id);
    const item = chengjiuGroups(data, deps).flatMap((g) => g.items).find((i) => i.id === row.id)!;
    expect(item.claimed).toBe(true);
    expect(item.pending).toBe(false);
  });

  it("未达标 / 表外 id 都拒绝领取，且不动存档", () => {
    const data = newSave();
    const deps = depsWith(13);
    const gold = data.base.gold;
    const shenyuan = data.base.shenyuan;

    const notYet = claimChengjiu(data, deps, rowsOf(1)[0].id);
    const missing = claimChengjiu(data, deps, 999999);

    expect(notYet.ok).toBe(false);
    expect(notYet.text).toContain("尚未达成");
    expect(missing.ok).toBe(false);
    expect(missing.text).toContain("没有该条目");
    expect(data.cjInfo.stateCj).toEqual([]);
    expect(data.base.gold).toBe(gold);
    expect(data.base.shenyuan).toBe(shenyuan);
  });
});

// ——— 突变验证用例：把对应缺陷改回去必然会红 ———
describe("成就突变验证", () => {
  it("突变 A（断档判定）：welfare 只到第二档时，第三档不得被越过解锁", () => {
    const data = newSave();
    const deps = depsWith(14);
    const t1 = rowsOf(1);
    const first = t1[0];
    const second = t1[1];
    const third = t1[2];
    // 取恰好在第二档、低于第三档的值
    expect(third.num).toBeGreaterThan(second.num);
    const value = second.num;

    const newly = checkChengjiu(data, deps, { ...zero(), welfare: value });

    expect(newly).toEqual([first.id, second.id]);
    expect(data.cjInfo.lockCj[1]).not.toContain(third.id);
  });

  it("突变 B（领取幂等）：重复领取第二次必须失败且只发一份奖", () => {
    const data = newSave();
    const deps = depsWith(15);
    const row = rowsOf(2)[0];
    const [awardType, awardAmount] = awardOf(row);
    checkChengjiu(data, deps, { ...zero(), day: row.num });
    const before = held(data, awardType);

    const first = claimChengjiu(data, deps, row.id);
    const second = claimChengjiu(data, deps, row.id);

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(false);
    expect(second.text).toContain("已领取");
    expect(held(data, awardType)).toBe(before + awardAmount);
    expect(data.cjInfo.stateCj.filter((x) => x === row.id)).toHaveLength(1);
  });

  it("突变 C（奖励口径）：领取数量等于表内 award 数量，类型等于 award 类型（不得对调）", () => {
    const data = newSave();
    const deps = depsWith(16);
    const row = rowsOf(4)[0];
    const [awardType, awardAmount] = awardOf(row);
    checkChengjiu(data, deps, { ...zero(), years: row.num });
    const before = held(data, awardType);
    const others = [1, 2, 3, 4, 5].filter((t) => t !== awardType).map((t) => held(data, t));

    claimChengjiu(data, deps, row.id);

    expect(held(data, awardType) - before).toBe(awardAmount);
    expect([1, 2, 3, 4, 5].filter((t) => t !== awardType).map((t) => held(data, t))).toEqual(others);
  });
});

describe("成就窗口与注册表", () => {
  it("空态渲染不抛错并给出空态文案与当前进度", () => {
    const html = renderToString(createElement(ChengjiuWindow, { ctx: fakeCtx(newSave()), deps: depsWith(17) }));

    expect(html).toContain("成就");
    expect(html).toContain("尚无成就达成");
    expect(html).toContain("已解锁");
    expect(html).toContain("领取");
    expect(html).toContain("关闭");
  });

  it("有成就时渲染名称/描述/奖励/达标时间，「新」标在未领取条目，已领按钮禁用", () => {
    const data = newSave();
    const deps = depsWith(18);
    const t3 = rowsOf(3);
    checkChengjiu(data, deps, { ...zero(), members: t3[1].num });
    claimChengjiu(data, deps, t3[0].id);

    const html = renderToString(createElement(ChengjiuWindow, { ctx: fakeCtx(data), deps }));

    expect(html).toContain(t3[0].type_name!);
    expect(html).toContain(String((t3[0] as unknown as { name: string }).name));
    expect(html).toContain("达标时间");
    expect(html).toContain("已领取");
    expect(html).toContain("disabled");
    expect(html).toContain("[新]");
    const [awardType, awardAmount] = awardOf(t3[1]);
    expect(html).toContain(resourceLabel(awardType));
    expect(html).toContain(String(awardAmount));
  });

  it("注册表：id / title / entry(系统, order 10, openId 100001) / layer / modal", () => {
    expect(windows).toHaveLength(1);
    const w = windows[0];
    expect(w.id).toBe(CHENGJIU_WINDOW_ID);
    expect(w.id).toBe("chengjiu.panel");
    expect(w.title).toBe("成就");
    expect(w.entry).toEqual({ group: "系统", label: "成就", order: 10, openId: 100001 });
    expect(w.layer).toBe("window");
    expect(w.modal).toBe(true);
    expect(renderToString(w.render(fakeCtx(newSave())))).toContain("成就");
  });
});
