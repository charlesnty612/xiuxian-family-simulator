/**
 * 武比线（P2-B）回归：
 * - 配对门禁：未解锁 100015 / 已有 3 组 / 候选 <2 一律不配对；
 * - 正常配对：数量、去重、返回 id 与 wubiInfo.role/wubirole 一致、固定种子确定性；
 * - 幂等：连续调用不超过 3 组、成员不重复、打完后可重新配对；
 * - 积分：胜 +5 / 负 +1（WWubi1.endEven 口径），称号按 lz_wbch 真表落段并写 wbch；
 * - 月修：结算对双方各调 changeRoleExpGet（expDay 随称号 expadd 变化）；
 * - 窗口：renderToString 不抛错（默认档 / 有对阵 / 未解锁），按钮带禁用原因。
 *
 * 原文出处：XXSJUnclelFun.checkWubiInfoAdd、XXSJUncleFather.checkSJhpList、WWubi1（refreshRoleInfo /
 * refreshRankInfo / endEven）、XXSJTimefhF.dayRefresh（见 src/core/wubi.ts 文件头注释）。
 * 表值不手抄：称号段位一律按 id 从生成表 lz_wbch 读取后断言。
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import type { SaveData } from "../../src/core/types.js";
import {
  WUBI_MAX_PAIRS, WUBI_OPEN_ID,
  cancelWubiPair, checkWubiInfoAdd, ensureWubiState, finishWubiBattle, isWubiUnlocked,
  listWubiRank, wubiBattlePlan, wubiCandidates, wubiTitleRow,
} from "../../src/core/wubi.js";
import { windows } from "../../src/ui/windows/wubi.registry.js";
import lzWbch from "../../src/data/generated/tables/lz_wbch.json";
import { addMember, depsWith, newSave } from "./fixture-helpers.js";

type TitleRow = Record<string, unknown> & { id: number; points1: number; points2: number; expadd: number };
const titleRows = lzWbch.rows as TitleRow[];
const lastTitleId = titleRows[titleRows.length - 1].id;

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/** 解锁武比（openIcon 含 100015，兼容数字/字符串两种存法）。 */
function unlock(data: SaveData): void {
  (data.base.openIcon as unknown[]).push(WUBI_OPEN_ID);
}

/** 造一个合格候选：stamp>0、非胚胎、非已故、有境界与四维。 */
function member(data: SaveData, over: Record<string, unknown> = {}): number {
  return addMember(
    data,
    { xing: "族", ming: "人", death: 0, embryonic: 0, stamp: 1, jinjie: 5, age: 20, tianz: 60, ...over } as never,
    { gongfaAdd: { exp: 100 } } as never,
    { att: 100, hp: 500, def: 50, speed: 30 } as never,
  );
}

/** 月修期望：changeRoleExpGet 的 base=gongfaAdd.exp=100；印记 1 与称号 expadd 计入加成率。 */
function expectedExpDay(points: number): number {
  const stampRow = defaultGameConfig.row("lz_stamp", 1);
  const title = wubiTitleRow(defaultGameConfig, points);
  const rate = num(stampRow?.add) / 100 + num(title?.expadd) / 100;
  return Math.floor(100 * (1 + rate));
}

/** 一组两成员的对阵；返回 { pair, a, b }（a=守擂 pair[0]，b=出战 pair[1]）。 */
function setupPair(seed = 5): { data: SaveData; deps: ReturnType<typeof depsWith>; pair: [number, number] } {
  const data = newSave();
  unlock(data);
  member(data, { ming: "甲" });
  member(data, { ming: "乙" });
  const deps = depsWith(seed);
  checkWubiInfoAdd(data, deps);
  const st = ensureWubiState(data);
  expect(st.wubirole.length).toBe(1);
  return { data, deps, pair: st.wubirole[0] };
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

describe("wubi: 配对门禁", () => {
  it("未解锁 100015 不配对", () => {
    const data = newSave();
    member(data);
    member(data);
    expect(isWubiUnlocked(data)).toBe(false);
    expect(checkWubiInfoAdd(data, depsWith(7))).toEqual([]);
    expect(ensureWubiState(data).wubirole).toHaveLength(0);
    expect(ensureWubiState(data).role).toHaveLength(0);
  });

  it("已有 3 组不配对", () => {
    const data = newSave();
    unlock(data);
    const ids = [member(data, { ming: "一" }), member(data, { ming: "二" }), member(data, { ming: "三" }),
      member(data, { ming: "四" }), member(data, { ming: "五" }), member(data, { ming: "六" })];
    // 直接构造 3 组已排定对阵（等价于前几轮配对已满）
    const pairs: Array<[number, number]> = [[ids[0], ids[1]], [ids[2], ids[3]], [ids[4], ids[5]]];
    data.wubiInfo.wubirole = pairs;
    data.wubiInfo.role = pairs.flat();
    expect(checkWubiInfoAdd(data, depsWith(9))).toEqual([]);
    expect(ensureWubiState(data).wubirole).toHaveLength(WUBI_MAX_PAIRS);
  });

  it("候选不足 2 人不配对（印章/胚胎/已故都排除）", () => {
    const data = newSave();
    unlock(data);
    member(data, { ming: "合格" });
    member(data, { ming: "无印", stamp: 0 });
    member(data, { ming: "胚胎", embryonic: 1 });
    member(data, { ming: "已故", death: 1 });
    expect(wubiCandidates(data)).toHaveLength(1);
    expect(checkWubiInfoAdd(data, depsWith(11))).toEqual([]);
    expect(ensureWubiState(data).wubirole).toHaveLength(0);
  });
});

describe("wubi: 正常配对", () => {
  it("数量成对、成员不重复，返回 id 与 role/wubirole 一致（固定种子）", () => {
    const data = newSave();
    unlock(data);
    const ids = Array.from({ length: 6 }, (_, i) => member(data, { ming: "候" + (i + 1) }));
    const deps = depsWith(20261213);
    const added = checkWubiInfoAdd(data, deps);
    const st = ensureWubiState(data);

    expect(added.length).toBeGreaterThan(0);
    expect(added.length % 2).toBe(0);
    expect(st.wubirole.length).toBe(added.length / 2);
    expect(st.wubirole.length).toBeLessThanOrEqual(WUBI_MAX_PAIRS);
    expect([...st.role].sort((a, b) => a - b)).toEqual([...added].sort((a, b) => a - b));
    // role 与 wubirole 的扁平集合一致
    expect([...st.role].sort((a, b) => a - b)).toEqual(st.wubirole.flat().sort((a, b) => a - b));
    // 每组成员不同、都在候选内、且没有成员重复
    for (const [a, b] of st.wubirole) {
      expect(a).not.toBe(b);
      expect(ids).toContain(a);
      expect(ids).toContain(b);
    }
    expect(new Set(st.role).size).toBe(st.role.length);
  });

  it("同一存档 + 同一种子 → 配对结果确定", () => {
    const build = (): { data: SaveData; pairs: string } => {
      const data = newSave();
      unlock(data);
      for (let i = 1; i <= 6; i++) member(data, { ming: "同" + i });
      checkWubiInfoAdd(data, depsWith(4242));
      return { data, pairs: JSON.stringify(ensureWubiState(data).wubirole) };
    };
    expect(build().pairs).toBe(build().pairs);
  });

  it("幂等：连续调用不超过 3 组，满组后返回空", () => {
    const data = newSave();
    unlock(data);
    for (let i = 1; i <= 8; i++) member(data, { ming: "多" + i });
    for (let i = 0; i < 6; i++) checkWubiInfoAdd(data, depsWith(100 + i));
    const st = ensureWubiState(data);
    expect(st.wubirole.length).toBeLessThanOrEqual(WUBI_MAX_PAIRS);
    expect(st.role.length).toBe(st.wubirole.length * 2);
    expect(new Set(st.role).size).toBe(st.role.length);
    // 满 3 组后不再新增
    if (st.wubirole.length === WUBI_MAX_PAIRS) {
      expect(checkWubiInfoAdd(data, depsWith(777))).toEqual([]);
    }
  });
});

describe("wubi: 积分与称号", () => {
  it("胜 +5 / 负 +1，称号按 lz_wbch 落段，双方重算月修，对阵与排除集清空", () => {
    const { data, deps, pair } = setupPair(5);
    const [opponent, fighter] = pair;
    const r3f = data.roleInfo3.objs[String(fighter)];
    const r3o = data.roleInfo3.objs[String(opponent)];
    // 24 分胜一场 → 29 分（落在第二段），0 分负一场 → 1 分（第一段）
    r3f.wbjf = 24;
    r3f.wbch = 1;
    r3o.wbjf = 0;

    const res = finishWubiBattle(data, deps, pair, true);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    // 断言原文常量字面量（WWubi1.endEven：胜 +5、负 +1），不引用被测常量，保证突变能被发现
    expect(r3f.wbjf).toBe(24 + 5);
    expect(r3o.wbjf).toBe(0 + 1);
    expect(r3f.wbch).toBe(wubiTitleRow(defaultGameConfig, r3f.wbjf)!.id);
    expect(r3o.wbch).toBe(wubiTitleRow(defaultGameConfig, r3o.wbjf)!.id);
    // changeRoleExpGet：expDay 随称号 expadd 变化（印记 1 的 add 也计入）
    expect(r3f.expDay).toBe(expectedExpDay(r3f.wbjf));
    expect(r3o.expDay).toBe(expectedExpDay(r3o.wbjf));
    // 对阵与排除集都清空 → 可再次配对
    expect(ensureWubiState(data).wubirole).toHaveLength(0);
    expect(ensureWubiState(data).role).toHaveLength(0);
    // 族榜按积分降序：胜者在前
    expect(listWubiRank(data, deps).map((r) => r.roleId)).toEqual([fighter, opponent]);
    expect(res.winner.roleId).toBe(fighter);
    expect(res.loser.roleId).toBe(opponent);
    expect(res.text).toContain(String(r3f.wbjf));
  });

  it("我方负时守擂者（pair[0]）胜 +5、出战者（pair[1]）负 +1", () => {
    const { data, deps, pair } = setupPair(6);
    const [opponent, fighter] = pair;
    const r3f = data.roleInfo3.objs[String(fighter)];
    const r3o = data.roleInfo3.objs[String(opponent)];
    r3f.wbjf = 0;
    r3o.wbjf = 0;

    const res = finishWubiBattle(data, deps, pair, false);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(r3o.wbjf).toBe(5);
    expect(r3f.wbjf).toBe(1);
    expect(res.winner.roleId).toBe(opponent);
    expect(res.loser.roleId).toBe(fighter);
  });

  it("重复结算被拦截：同一对阵第二次返回 ok=false 且不再加分", () => {
    const { data, deps, pair } = setupPair(8);
    const first = finishWubiBattle(data, deps, pair, true);
    expect(first.ok).toBe(true);
    const wbjfAfter = num(data.roleInfo3.objs[String(pair[1])].wbjf);
    const second = finishWubiBattle(data, deps, pair, true);
    expect(second.ok).toBe(false);
    expect(num(data.roleInfo3.objs[String(pair[1])].wbjf)).toBe(wbjfAfter);
  });

  it("称号段位用 lz_wbch 真表：每行上下界都命中该行，越界取末行", () => {
    for (const row of titleRows) {
      expect(wubiTitleRow(defaultGameConfig, row.points1)!.id).toBe(row.id);
      expect(wubiTitleRow(defaultGameConfig, row.points2)!.id).toBe(row.id);
    }
    expect(wubiTitleRow(defaultGameConfig, 0)!.id).toBe(lastTitleId);
    expect(wubiTitleRow(defaultGameConfig, 9_999_999)!.id).toBe(lastTitleId);
  });
});

describe("wubi: 解除配对与发起对战口径", () => {
  it("解除配对清空排除集，之后可重新配入同一批人", () => {
    const { data, deps, pair } = setupPair(9);
    const res = cancelWubiPair(data, pair);
    expect(res.ok).toBe(true);
    expect(ensureWubiState(data).wubirole).toHaveLength(0);
    expect(ensureWubiState(data).role).toHaveLength(0);
    const added = checkWubiInfoAdd(data, deps);
    expect(added.length).toBe(2);
  });

  it("开战口径：守擂者为敌、出战者为我方，wubi=true，敌方四维取 getShowRoleAttInfo", () => {
    const { data, deps, pair } = setupPair(10);
    const built = wubiBattlePlan(data, deps, pair);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.plan.roleIds).toEqual([pair[1]]);
    expect(built.plan.enemies).toHaveLength(1);
    expect(built.plan.enemies[0].stats.att).toBe(100);
    expect(built.plan.enemies[0].stats.hp).toBe(500);
    expect(built.plan.enemies[0].stats.def).toBe(50);
    expect(built.plan.enemies[0].stats.speed).toBe(30);
    expect(built.plan.wubi).toBe(true);
    expect(built.plan.pair).toEqual(pair);
  });

  it("未解锁 / 对阵已结束后都不给开战", () => {
    const locked = newSave();
    member(locked);
    member(locked);
    expect(wubiBattlePlan(locked, depsWith(1), [1, 2]).ok).toBe(false);

    const { data, deps, pair } = setupPair(12);
    finishWubiBattle(data, deps, pair, true);
    const again = wubiBattlePlan(data, deps, pair);
    expect(again.ok).toBe(false);
  });
});

describe("wubi: 注册表契约", () => {
  it("窗口 id / 分组 / 顺序 / openId 与契约一致", () => {
    expect(windows).toHaveLength(1);
    const w = windows[0];
    expect(w.id).toBe("wubi.panel");
    expect(w.title).toBe("武比");
    expect(w.entry?.group).toBe("对外");
    expect(w.entry?.label).toBe("武比");
    expect(w.entry?.order).toBe(21);
    expect(w.entry?.openId).toBe(WUBI_OPEN_ID);
  });
});

describe("wubi: 窗口 renderToString", () => {
  it("默认档（未解锁、无对阵）渲染不抛错并给出配对节奏", () => {
    const data = newSave();
    const html = renderToString(createElement(windows[0].render, ctxOf(data)));
    expect(html).toContain("武比");
    expect(html).toContain("尚未解锁");
    expect(html).toContain("本届暂无对阵");
    expect(html).toContain("6 月 1 日");
    expect(html).toContain("称号段位");
  });

  it("有对阵档渲染出双方、积分、称号与可点的开战按钮", () => {
    const data = newSave();
    unlock(data);
    member(data, { ming: "青松" });
    member(data, { ming: "白雪" });
    const deps = depsWith(21);
    checkWubiInfoAdd(data, deps);
    const pair = ensureWubiState(data).wubirole[0];
    // 真打一场：胜者上榜并取得称号，窗口应显示称号名、名次与「族中持有」高亮。
    const fought = finishWubiBattle(data, deps, pair, true);
    expect(fought.ok).toBe(true);
    // 再排一组未战对阵，验证开战按钮仍在
    const a = member(data, { ming: "玄一" });
    const b = member(data, { ming: "玄二" });
    data.wubiInfo.wubirole = [[a, b]];

    const winner = data.roleInfo3.objs[String(pair[1])];
    const title = wubiTitleRow(defaultGameConfig, winner.wbjf)!;
    const html = renderToString(createElement(windows[0].render, ctxOf(data)));
    expect(html).toContain("开始武比");
    expect(html).toContain("解除配对");
    expect(html).toContain("玄一");
    expect(html).toContain("玄二");
    expect(html).toContain("族榜");
    expect(html).toContain(String(title.name));
    expect(html).toContain("（族中持有）");
    expect((html.match(/data-testid="wubi-pair"/g) ?? []).length).toBe(1);
    expect((html.match(/data-testid="wubi-rank-row"/g) ?? []).length).toBe(2);
  });
});
