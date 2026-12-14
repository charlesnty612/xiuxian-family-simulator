/**
 * 排名线（P2-C）回归：
 * - 成员池 = findFamilynoBaby（!death && !embryonic），零值成员不上对应榜；
 * - 五榜筛选与比较器：境界（同境界比修为）、天资、四维（战力）、灵根、印记；
 * - 战力公式的 addArr 下标映射（att←[1]、hp←[0]、def←[2]、speed←[3]）与向下取整；
 * - 每榜上限 100 + 「从高到低取前 100 名」的本地展示口径（原文为升序截最低 100）；
 * - 主数值列走真实生成表（lz_realm / lz_body / lz_stamp）与 xxNumShowgt 等价数字文案；
 * - 窗口：renderToString 不抛错（空档/有人档）、单机说明、五个 tab、姓名按钮落点 payload。
 *
 * 原文出处：Wranking.showWrank / refreshInfo / bindTips、XXSJUnclelFun.findFamilynoBaby、
 * XXSJUncleFather.xxNumShowgt、XXSJSonStr.xxStrHelpgt(203)、XXSJSonStr.xxNolStrgt(27)（见 core/paiming.ts 文件头）。
 * 表值不手抄：期望值按 id 从生成表读取后断言。
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import type { SaveData } from "../../src/core/types.js";
import {
  PAIMING_OPEN_ID, PAIMING_TABS, PAIMING_TAB_LIMIT, PAIMING_WINDOW_ID,
  battlePower, numText, rankMembers, rankSummary,
} from "../../src/core/paiming.js";
import { openMemberDetail, PAIMING_NOTE_TEXT, PaimingWindowView } from "../../src/ui/windows/PaimingWindow.js";
import { windows } from "../../src/ui/windows/paiming.registry.js";
import { windowHelpFor } from "../../src/ui/shell/windowHelp.js";
import { addMember, depsWith, newSave } from "./fixture-helpers.js";

const deps = depsWith(20261213);

/** 造一个成员：默认在世、非胚胎、四维 0；各用例按需覆写。 */
function member(data: SaveData, over: Record<string, unknown> = {}, over2: Record<string, unknown> = {}): number {
  return addMember(
    data,
    { xing: "族", ming: "人", death: 0, embryonic: 0, ...over } as never,
    {} as never,
    { att: 0, hp: 0, def: 0, speed: 0, ...over2 } as never,
  );
}

/** 按 id 读生成表的名称/品阶（不手抄表值）。 */
function rowOf(table: string, id: number): { name: string; grade: number } {
  const row = defaultGameConfig.row(table, id);
  return { name: String(row?.name ?? ""), grade: Number(row?.grade ?? 0) };
}

function ctxOf(data: SaveData, opened: Array<{ id: string; payload: unknown }> = []) {
  return {
    data,
    mutate: (fn: () => void) => fn(),
    close: () => undefined,
    open: (id: string, payload?: unknown) => { opened.push({ id, payload }); },
    payload: null,
    refresh: () => undefined,
  };
}

describe("paiming: 成员池与筛选", () => {
  it("只排本族在世成员：已故与胚胎不进池；零值不上对应榜", () => {
    const data = newSave();
    const alive = member(data, { ming: "甲", jinjie: 5, tianz: 50, body: 3, stamp: 2 });
    const zero = member(data, { ming: "零" });
    const dead = member(data, { ming: "亡", death: 1, jinjie: 80, tianz: 900, body: 20, stamp: 30 });
    const baby = member(data, { ming: "胎", embryonic: 1, jinjie: 70, tianz: 800, body: 19, stamp: 29 });

    const ranks = rankMembers(data, deps);
    expect(ranks.realm.map((r) => r.id)).toEqual([alive]);
    expect(ranks.tianz.map((r) => r.id)).toEqual([alive]);
    expect(ranks.body.map((r) => r.id)).toEqual([alive]);
    expect(ranks.stamp.map((r) => r.id)).toEqual([alive]);
    // 四维榜不过滤：在世成员都在，且不出现已故/胚胎
    expect(ranks.power.map((r) => r.id).sort((a, b) => a - b)).toEqual([alive, zero].sort((a, b) => a - b));
    expect(ranks.power.some((r) => r.id === dead || r.id === baby)).toBe(false);
    expect(rankSummary(data, deps).total).toBe(2);
  });

  it("境界榜：境界降序 → 修为降序 → 编号升序；境界 0 不上榜", () => {
    const data = newSave();
    const a = member(data, { ming: "甲", jinjie: 10, exp: 500 });
    const b = member(data, { ming: "乙", jinjie: 10, exp: 900 });
    const c = member(data, { ming: "丙", jinjie: 12, exp: 0 });
    const d = member(data, { ming: "丁", jinjie: 10, exp: 500 }); // 同境界同修为，编号更大
    member(data, { ming: "戊", jinjie: 0, exp: 99999 });

    const rows = rankMembers(data, deps).realm;
    expect(rows.map((r) => r.id)).toEqual([c, b, a, d]);
    expect(rows.map((r) => r.rank)).toEqual([1, 2, 3, 4]);
    expect(rows[0].value).toBe(12);
  });

  it("天资榜：数值降序、同值编号升序；天资 0 不上榜", () => {
    const data = newSave();
    const low = member(data, { ming: "低", tianz: 30 });
    const high = member(data, { ming: "高", tianz: 90 });
    const mid = member(data, { ming: "中", tianz: 60 });
    const high2 = member(data, { ming: "高2", tianz: 90 });
    member(data, { ming: "零", tianz: 0 });

    expect(rankMembers(data, deps).tianz.map((r) => r.id)).toEqual([high, high2, mid, low]);
  });

  it("灵根榜与印记榜：档位降序、同档编号升序；0 不上榜", () => {
    const data = newSave();
    const bodyA = member(data, { ming: "灵甲", body: 5 });
    const bodyB = member(data, { ming: "灵乙", body: 9 });
    const bodyZero = member(data, { ming: "无根", body: 0 });
    const stampA = member(data, { ming: "印甲", stamp: 3 });
    const stampB = member(data, { ming: "印乙", stamp: 8 });
    member(data, { ming: "无印", stamp: 0 });

    const ranks = rankMembers(data, deps);
    expect(ranks.body.map((r) => r.id)).toEqual([bodyB, bodyA]);
    expect(ranks.body.some((r) => r.id === bodyZero)).toBe(false);
    expect(ranks.stamp.map((r) => r.id)).toEqual([stampB, stampA]);
    expect(ranks.stamp.map((r) => r.value)).toEqual([8, 3]);
  });
});

describe("paiming: 战力口径", () => {
  it("battlePower 按 att←[1]、hp←[0]、def←[2]、speed←[3] 取大阵加成并逐项向下取整", () => {
    const data = newSave();
    data.dazhenInfo.addArr = [10, 20, 30, 40];
    const id = member(data, { ming: "战" }, { att: 100, hp: 1000, def: 50, speed: 10 });

    // floor(100*1.2)=120 + floor(1000*1.1)=1100 + floor(50*1.3)=65 + floor(10*1.4)=14
    expect(battlePower(data, deps, id)).toBe(1299);
  });

  it("只有生命加成时，hp 必须吃 addArr[0]（换成别的下标的缺陷版会算错）", () => {
    const data = newSave();
    data.dazhenInfo.addArr = [100, 0, 0, 0];
    const id = member(data, { ming: "血" }, { att: 100, hp: 1000, def: 50, speed: 10 });

    // 100*1 + 1000*2 + 50*1 + 10*1 = 2160；若 hp 误用 [1] 则得 1160
    expect(battlePower(data, deps, id)).toBe(2160);
  });

  it("四维榜按战力降序、同值编号升序，value 与 battlePower 一致", () => {
    const data = newSave();
    data.dazhenInfo.addArr = [10, 20, 30, 40];
    const strong = member(data, { ming: "强" }, { att: 100, hp: 1000, def: 50, speed: 10 }); // 1299
    const weak = member(data, { ming: "弱" });
    const mid = member(data, { ming: "中" }, { att: 1000, hp: 0, def: 0, speed: 0 }); // 1200
    const mid2 = member(data, { ming: "中2" }, { att: 1000, hp: 0, def: 0, speed: 0 }); // 1200

    const rows = rankMembers(data, deps).power;
    expect(rows.map((r) => r.id)).toEqual([strong, mid, mid2, weak]);
    expect(rows[0].value).toBe(battlePower(data, deps, strong));
    expect(rows[1].value).toBe(1200);
    expect(rows[3].value).toBe(0);
  });

  it("roleInfo2 缺行时战力按 0 兜底，不抛错", () => {
    const data = newSave();
    const id = member(data, { ming: "缺" });
    delete data.roleInfo2.objs[String(id)];
    expect(battlePower(data, deps, id)).toBe(0);
    expect(rankMembers(data, deps).power.map((r) => r.value)).toEqual([0]);
  });
});

describe("paiming: 截断与展示口径", () => {
  it("每榜最多 100 名；本地取最高的 100 名并让名次 1 = 最高（原文取最低 100）", () => {
    const data = newSave();
    const ids: number[] = [];
    for (let i = 1; i <= 105; i += 1) ids[i] = member(data, { ming: "第" + i, jinjie: i, exp: i });

    const ranks = rankMembers(data, deps);
    expect(ranks.realm).toHaveLength(PAIMING_TAB_LIMIT);
    expect(ranks.realm[0]).toMatchObject({ rank: 1, value: 105, id: ids[105] });
    expect(ranks.realm[99].value).toBe(6);
    expect(ranks.realm.map((r) => r.value)).toEqual(Array.from({ length: 100 }, (_, i) => 105 - i));
    // 最弱的 5 人（境界 1..5）被截掉
    for (let i = 1; i <= 5; i += 1) {
      expect(ranks.realm.some((r) => r.id === ids[i])).toBe(false);
    }

    const summary = rankSummary(data, deps);
    expect(summary.total).toBe(105);
    expect(summary.byTab.realm).toBe(100);
    expect(summary.byTab.power).toBe(100);
  });

  it("rankSummary 的 total 是族内成员数，byTab 是各榜实际上榜人数", () => {
    const data = newSave();
    member(data, { ming: "甲", jinjie: 3, tianz: 10, body: 1, stamp: 1 });
    member(data, { ming: "乙", jinjie: 0, tianz: 0, body: 0, stamp: 0 });
    member(data, { ming: "亡", death: 1, jinjie: 9, tianz: 99, body: 9, stamp: 9 });

    const summary = rankSummary(data, deps);
    expect(summary.total).toBe(2);
    expect(summary.byTab).toEqual({ realm: 1, tianz: 1, power: 2, body: 1, stamp: 1 });
  });
});

describe("paiming: 主数值列", () => {
  it("境界/灵根/印记的文案与品阶来自真实生成表；天资/四维是纯数字且无品阶", () => {
    const data = newSave();
    const id = member(data, { ming: "表", age: 33, tabId: 4, jinjie: 5, body: 5, stamp: 2, tianz: 1234 });

    const ranks = rankMembers(data, deps);
    const realmRow = rowOf("lz_realm", 5);
    expect(ranks.realm[0]).toMatchObject({
      id, name: "族表", age: 33, tabId: 4, value: 5, valueText: realmRow.name, grade: realmRow.grade,
    });

    const bodyRow = rowOf("lz_body", 5);
    expect(ranks.body[0]).toMatchObject({ valueText: bodyRow.name, grade: bodyRow.grade });

    const stampRow = rowOf("lz_stamp", 2);
    expect(ranks.stamp[0]).toMatchObject({ valueText: stampRow.name, grade: stampRow.grade });

    expect(ranks.tianz[0].valueText).toBe("1234");
    expect(ranks.tianz[0].grade).toBeUndefined();
    expect(ranks.power[0].grade).toBeUndefined();
  });

  it("缺表行有兜底：境界未知 / 灵根未知 / 印记「无」", () => {
    const data = newSave();
    member(data, { ming: "野", jinjie: 9999, body: 9999, stamp: 9999 });

    const rows = rankMembers(data, deps);
    expect(rows.realm[0]).toMatchObject({ valueText: "境界未知", grade: 1 });
    expect(rows.body[0]).toMatchObject({ valueText: "灵根未知", grade: 1 });
    expect(rows.stamp[0]).toMatchObject({ valueText: "无", grade: 1 });
  });

  it("numText 复刻 xxNumShowgt：整数原样，≥1e5 走万/亿并最多两位小数", () => {
    expect(numText(999)).toBe("999");
    expect(numText(100000)).toBe("10万");
    expect(numText(150000)).toBe("15万");
    expect(numText(123456)).toBe("12.34万");
    expect(numText(123456789)).toBe("1.23亿");
  });
});

describe("paiming: 窗口", () => {
  it("注册表：id/title/entry/layer/modal 与 lz_open 100005 对齐", () => {
    const reg = windows.find((w) => w.id === PAIMING_WINDOW_ID);
    expect(reg).toBeTruthy();
    expect(reg!.title).toBe("排名");
    expect(reg!.layer).toBe("window");
    expect(reg!.modal).toBe(true);
    expect(reg!.entry).toEqual({ group: "系统", label: "排名", order: 12, openId: PAIMING_OPEN_ID });

    const open = defaultGameConfig.row("lz_open", PAIMING_OPEN_ID);
    expect(open?.name).toBe("排名");
  });

  it("空档渲染：五个 tab、空态文案都在，且不抛错（排名口径说明收进 `?` 帮助气泡）", () => {
    const data = newSave();
    const html = renderToString(createElement(PaimingWindowView, { ctx: ctxOf(data), deps }));

    // V2 阶段三：口径文案仍在，只是不再平铺在正文——统一收进标题条 `?` 帮助气泡。
    expect(windowHelpFor(PAIMING_WINDOW_ID)).toContain(PAIMING_NOTE_TEXT);
    expect(html).not.toContain(PAIMING_NOTE_TEXT);
    expect(PAIMING_NOTE_TEXT).toContain("只统计本族在世成员");
    expect(PAIMING_NOTE_TEXT).toContain("不是全服排名");
    for (const tab of PAIMING_TABS) expect(html).toContain(tab.label);
    expect(html).toContain("本族暂无人踏入境界");
  });

  it("有人档渲染：姓名/年龄/辈分/姓名按钮都在", () => {
    const data = newSave();
    member(data, { xing: "欧", ming: "阳", jinjie: 3, age: 20, tabId: 2, tianz: 88 });
    const html = renderToString(createElement(PaimingWindowView, { ctx: ctxOf(data), deps }));

    expect(html).toContain("欧阳");
    expect(html).toContain("第 2 辈");
    expect(html).toContain("20");
    expect(html).toContain("paiming-open-member");
    expect(html).not.toContain("本族暂无人踏入境界");
  });

  it("姓名按钮落点：roster.memberDetail + { roleId }", () => {
    const opened: Array<{ id: string; payload: unknown }> = [];
    openMemberDetail(ctxOf(newSave(), opened), 42);
    expect(opened).toEqual([{ id: "roster.memberDetail", payload: { roleId: 42 } }]);
  });

  it("注册表 render 在纯 Node 下可渲染（renderToString）", () => {
    const reg = windows.find((w) => w.id === PAIMING_WINDOW_ID)!;
    expect(() => renderToString(reg.render(ctxOf(newSave())))).not.toThrow();
  });
});
