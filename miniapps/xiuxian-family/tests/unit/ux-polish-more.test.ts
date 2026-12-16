/**
 * 体验打磨第 7 批回归：
 * - 产业窗：未建成（count<=0）的产业只渲染一张摘要卡 + 一句说明，不再平铺 6 个未建成槽与禁用扩建按钮；
 *   建成（count>0）后恢复正常槽位列表（派人 / 扩建按钮在）。
 * - 仙峰窗：安排成员默认收起（summary 提示可派人数），评价阶门槛提示挪进「仙峰精进」卡并说明不影响当前等级使用。
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import { createSeededRandom } from "../../src/core/random.js";
import { ensureEstateRow } from "../../src/core/estate.js";
import { EstateWindowView, type EconomyWindowCtx } from "../../src/ui/windows/EstateWindow.js";
import { PeakWindow } from "../../src/ui/windows/PeakWindow.js";
import { GongfaWindow, gongfaEffectSummary } from "../../src/ui/windows/GongfaWindow.js";
import { LilianWindowView, filterLilianRows } from "../../src/ui/windows/LilianWindow.js";
import { LiandanWindow } from "../../src/ui/windows/LiandanWindow.js";
import { ZhifuWindow } from "../../src/ui/windows/ZhifuWindow.js";
import { LianqiWindow } from "../../src/ui/windows/LianqiWindow.js";
import { PAIMING_TOP_N, PaimingWindowView, rankVisibleRows } from "../../src/ui/windows/PaimingWindow.js";
import { shouldShowStartHint, mainGoalChip, familySummary } from "../../src/ui/shell/hostRules.js";
import { FamilyMap } from "../../src/ui/shell/FamilyMap.js";
import { featureWhereText } from "../../src/ui/shell/domains.js";
import { NewFeatureWindow, parseNewFeaturePayload } from "../../src/ui/windows/NewFeatureWindow.js";
import { getOpenRow } from "../../src/ui/shell/tableFallback.js";
import type { WindowDescriptor } from "../../src/ui/shell/types.js";
import { GameSession } from "../../src/app/GameSession.js";
import { MemoryStorage } from "../../src/core/index.js";
import { getCelebrates, resetFeedback } from "../../src/ui/feedback/store.js";
import { RenameWindowView, filterRenameCandidates } from "../../src/ui/windows/RenameWindow.js";
import type { SaveData } from "../../src/core/types.js";
import { addMember, newSave } from "./fixture-helpers.js";

const deps = { config: defaultGameConfig, rng: createSeededRandom(7) };

function fakeCtx(data: SaveData, payload?: unknown): EconomyWindowCtx {
  return { data, mutate: (fn) => fn(), close: () => {}, open: () => {}, payload, refresh: () => {} };
}

describe("产业窗：未建成产业摘要卡", () => {
  it("count<=0 只出摘要卡与说明，不渲染槽位列表", () => {
    const data = newSave();
    ensureEstateRow(data, deps as never, 101);
    const html = renderToStaticMarkup(createElement(EstateWindowView, { ctx: fakeCtx(data), deps: deps as never }));
    expect(html).toContain('data-testid="estate-card-101"');
    expect(html).toContain('data-testid="estate-unbuilt-101"');
    expect(html).toContain("未建成");
    expect(html).toContain("该产业尚未建成");
    // 未建成卡内不出现槽位行与扩建/派人按钮
    expect(html).not.toContain("wx-eco-slot");
    expect(html).not.toContain("扩建（");
  });

  it("count>0 恢复正常槽位列表（可扩建，不显示未建成说明）", () => {
    const data = newSave();
    const row = ensureEstateRow(data, deps as never, 101);
    row.count = 2;
    const html = renderToStaticMarkup(createElement(EstateWindowView, { ctx: fakeCtx(data), deps: deps as never }));
    expect(html).toContain('data-testid="estate-card-101"');
    expect(html).not.toContain('data-testid="estate-unbuilt-101"');
    expect(html).toContain("wx-eco-slot");
    expect(html).toContain("扩建（");
  });
});

describe("仙峰窗：安排成员默认收起 + 升级门槛提示归位", () => {
  function peakHtml(): string {
    const data = newSave();
    data.xFInfo.objs["30101"] = { id: 30101, lv: 1, num: [] };
    addMember(data, { stamp: 1, tianz: 1, flairId: 1 } as never, { gongfa: [], gongfaAdd: {} } as never);
    return renderToStaticMarkup(createElement(PeakWindow, { ctx: fakeCtx(data) }));
  }

  it("安排成员区带折叠摘要（默认收起），不再把 39 行候选直接铺开", () => {
    const html = peakHtml();
    expect(html).toContain("安排成员");
    expect(html).toContain("点开选人：当前槽位可派");
    expect(html).toContain('aria-expanded="false"');
  });

  it("评价阶不足提示在仙峰精进卡里（说明是升级门槛、不影响当前等级安排成员）", () => {
    const html = peakHtml();
    expect(html).toContain('data-testid="peak-title-lock-hint"');
    expect(html).toContain("升级下一级需评价阶达到");
    expect(html).toContain("当前等级的容量与加成不受影响");
  });
});

describe("改名窗：长名单姓名筛选", () => {
  it("filterRenameCandidates 按姓名包含关键字筛选，空关键字原样返回", () => {
    const list = [{ name: "王启明" }, { name: "王族12" }, { name: "李氏" }];
    expect(filterRenameCandidates(list, "").map((x) => x.name)).toEqual(["王启明", "王族12", "李氏"]);
    expect(filterRenameCandidates(list, " 王族 ").map((x) => x.name)).toEqual(["王族12"]);
    expect(filterRenameCandidates(list, "无此人")).toEqual([]);
  });

  it("选人页渲染筛选框、人数计数与成员列表", () => {
    const data = newSave();
    addMember(data, { xing: "王", ming: "启明", sex: 1, age: 30, jinjie: 5 } as never);
    addMember(data, { xing: "李", ming: "氏", sex: 2, age: 22, jinjie: 3 } as never);
    const html = renderToStaticMarkup(createElement(RenameWindowView, { ctx: fakeCtx(data) as never }));
    expect(html).toContain('data-testid="rename-filter"');
    expect(html).toContain('data-testid="rename-filter-count"');
    expect(html).toContain("共 2 人");
    expect(html).toContain("王启明");
    expect(html).toContain("李氏");
  });
});

describe("功法窗：安排成员默认收起，引导期间展开", () => {
  function gongfaHtml(guideId: number): string {
    const data = newSave();
    data.jzttInfo.id = 201;
    data.jzttInfo.lv = 99;
    data.config.guideId = guideId;
    const rows = defaultGameConfig.rows("lz_gong") as Array<{ id: number; guard_id: number; type: number }>;
    const gongId = Number(rows.find((r) => Number(r.guard_id) === 201 && Number(r.type) === 3)?.id);
    data.gfInfo.objs[String(gongId)] = { id: gongId, lv: 1, num: [] };
    addMember(data, { xing: "王", ming: "一", sex: 1, jinjie: 5, age: 20, tianz: 80, stamp: 1, embryonic: 0, death: 0 } as never);
    return renderToStaticMarkup(createElement(GongfaWindow, { ctx: fakeCtx(data) as never }));
  }
  it("非引导期（guideId=1000）安排成员默认收起并给摘要", () => {
    const html = gongfaHtml(1000);
    expect(html).toContain("安排成员");
    expect(html).toContain("点开选人：当前槽位可派");
    expect(html).toContain('aria-expanded="false"');
  });
  it("开局引导期间（guideId=5）默认展开，保证引导可圈中成员选择区", () => {
    const html = gongfaHtml(5);
    expect(html).toContain('data-guide-id="gongfa-member-select"');
    expect(html).not.toContain('aria-expanded="false"');
  });
});

describe("历练窗：待结算/在途速览", () => {
  function withRun(days: number): ReturnType<typeof newSave> {
    const data = newSave();
    const id = addMember(data, { xing: "探", ming: "甲", stamp: 1, embryonic: 0, death: 0, age: 25, jinjie: 10, tianz: 80 } as never);
    const row = defaultGameConfig.rows("lz_lilian")[0] as { id: number };
    (data.lilianInfo.objs as Record<string, unknown>)[String(row.id)] = { id: row.id, pos: [id, 0, 0, 0, 0, 0], days, finish: 0 };
    return data;
  }
  it("已归来队伍：顶部出速览卡与快捷结算钮，不显示在途行", () => {
    const data = withRun(0);
    const row = defaultGameConfig.rows("lz_lilian")[0] as { id: number };
    const html = renderToStaticMarkup(createElement(LilianWindowView, { ctx: fakeCtx(data) as never, deps: deps as never }));
    expect(html).toContain('data-testid="lilian-returned"');
    expect(html).toContain('data-testid="lilian-quick-settle-' + row.id + '"');
    expect(html).toContain("归来结算");
    expect(html).not.toContain('data-testid="lilian-active-line"');
  });
  it("在途队伍：顶部写在途地名与剩余天数；无队伍时不出速览", () => {
    const data = withRun(5);
    const html = renderToStaticMarkup(createElement(LilianWindowView, { ctx: fakeCtx(data) as never, deps: deps as never }));
    expect(html).toContain('data-testid="lilian-active-line"');
    expect(html).toContain("剩 5 天");
    expect(html).not.toContain('data-testid="lilian-returned"');
    const empty = renderToStaticMarkup(createElement(LilianWindowView, { ctx: fakeCtx(newSave()) as never, deps: deps as never }));
    expect(empty).not.toContain('data-testid="lilian-summary"');
  });
});

describe("炼丹/制符窗：入门与晋升区默认折叠", () => {
  it("丹道入门/丹道晋升默认收起并给摘要（不再平铺候选按钮墙）", () => {
    const html = renderToStaticMarkup(createElement(LiandanWindow, { ctx: fakeCtx(newSave()) as never }));
    expect((html.match(/aria-expanded="false"/g) ?? []).length).toBeGreaterThanOrEqual(2);
    expect(html).toContain("暂无可入丹道之人");
    expect(html).toContain("暂无满足境界条件的丹师可晋升");
  });
  it("符道入门/符道晋升默认收起并给摘要", () => {
    const data = newSave();
    const html = renderToStaticMarkup(createElement(ZhifuWindow, { ctx: fakeCtx(data) as never }));
    expect((html.match(/aria-expanded="false"/g) ?? []).length).toBeGreaterThanOrEqual(2);
    expect(html).toContain("暂无可入符道之人");
    expect(html).toContain("暂无满足境界条件的符师可晋升");
  });

  it("炼丹/制符/炼器的入门与晋升级区排在窗口上方（不再需要拉到底部）", () => {
    const lbHtml = renderToStaticMarkup(createElement(LiandanWindow, { ctx: fakeCtx(newSave()) as never }));
    expect(lbHtml.indexOf("丹道入门")).toBeGreaterThanOrEqual(0);
    expect(lbHtml.indexOf("丹道入门")).toBeLessThan(lbHtml.indexOf("丹师名录"));
    expect(lbHtml.indexOf("丹道晋升")).toBeLessThan(lbHtml.indexOf("丹师名录"));

    const zfHtml = renderToStaticMarkup(createElement(ZhifuWindow, { ctx: fakeCtx(newSave()) as never }));
    expect(zfHtml.indexOf("符道入门")).toBeGreaterThanOrEqual(0);
    expect(zfHtml.indexOf("符道入门")).toBeLessThan(zfHtml.indexOf("符师分布"));
    expect(zfHtml.indexOf("符道晋升")).toBeLessThan(zfHtml.indexOf("符师分布"));

    const lqData = newSave();
    addMember(lqData, { xing: "炼", ming: "初", stamp: 1, age: 20 });
    const lqHtml = renderToStaticMarkup(createElement(LianqiWindow, { ctx: fakeCtx(lqData) as never }));
    expect(lqHtml.indexOf("现任炼器师")).toBeGreaterThanOrEqual(0);
    expect(lqHtml.indexOf("现任炼器师")).toBeLessThan(lqHtml.indexOf("品级分布"));
    expect(lqHtml.indexOf("待入门")).toBeGreaterThanOrEqual(0);
    expect(lqHtml.indexOf("待入门")).toBeLessThan(lqHtml.indexOf("品级分布"));
  });
});

describe("排名窗：长榜默认前 10 名可展开", () => {
  it("rankVisibleRows 默认截前 10，展开返回全部，短榜原样", () => {
    const list = Array.from({ length: 39 }, (_, i) => i + 1);
    expect(PAIMING_TOP_N).toBe(10);
    expect(rankVisibleRows(list, false)).toEqual(list.slice(0, 10));
    expect(rankVisibleRows(list, true)).toEqual(list);
    expect(rankVisibleRows(list.slice(0, 5), false)).toEqual(list.slice(0, 5));
  });
  it("12 人档只渲染前 10 行并出展开按钮；≤10 人不出按钮", () => {
    const data = newSave();
    for (let i = 0; i < 12; i++) addMember(data, { xing: "排", ming: "名" + i, sex: 1, age: 20 + i, jinjie: 1 + i, tianz: 80 } as never);
    const html = renderToStaticMarkup(createElement(PaimingWindowView, { ctx: fakeCtx(data) as never, deps: deps as never }));
    expect((html.match(/data-testid="paiming-open-member"/g) ?? []).length).toBe(10);
    expect(html).toContain('data-testid="paiming-show-toggle"');
    expect(html).toContain("展开全部 12 人（当前显示前 10 名）");
    const small = newSave();
    for (let i = 0; i < 3; i++) addMember(small, { xing: "小", ming: "榜" + i, sex: 1, age: 20, jinjie: 1 + i, tianz: 80 } as never);
    const html2 = renderToStaticMarkup(createElement(PaimingWindowView, { ctx: fakeCtx(small) as never, deps: deps as never }));
    expect(html2).not.toContain('data-testid="paiming-show-toggle"');
    expect((html2.match(/data-testid="paiming-open-member"/g) ?? []).length).toBe(3);
  });
});

describe("历练窗：列表状态筛选", () => {
  it("filterLilianRows：全部/可派遣/在途/待结算分组正确", () => {
    const rows = [
      { id: 1, run: null, returned: false },
      { id: 2, run: { days: 5 }, returned: false },
      { id: 3, run: { days: 0 }, returned: true },
    ];
    expect(filterLilianRows(rows, "all").map((r) => r.id)).toEqual([1, 2, 3]);
    expect(filterLilianRows(rows, "idle").map((r) => r.id)).toEqual([1, 3]);
    expect(filterLilianRows(rows, "active").map((r) => r.id)).toEqual([2]);
    expect(filterLilianRows(rows, "returned").map((r) => r.id)).toEqual([3]);
  });
  it("窗口渲染筛选条四个芯片，默认全部显示 24 个历练地", () => {
    const html = renderToStaticMarkup(createElement(LilianWindowView, { ctx: fakeCtx(newSave()) as never, deps: deps as never }));
    for (const k of ["all", "idle", "active", "returned"]) {
      expect(html).toContain('data-testid="lilian-filter-' + k + '"');
    }
    expect((html.match(/data-testid="lilian-row-/g) ?? []).length).toBe(24);
  });
});

describe("主屏「家族初立」提示判据", () => {
  function dataWith(rows: Array<Record<string, unknown>>) {
    return { roleInfo1: { objs: Object.fromEntries(rows.map((r, i) => [String(i + 1), r])) } };
  }
  it("恰好 1 位在世非胚胎成员且无引导 → 显示；添丁/身故/胚胎/引导中都不显示", () => {
    expect(shouldShowStartHint(dataWith([{ death: 0, embryonic: 0 }]), false)).toBe(true);
    expect(shouldShowStartHint(dataWith([{ death: 0, embryonic: 0 }]), true)).toBe(false);
    expect(shouldShowStartHint(dataWith([{ death: 0, embryonic: 0 }, { death: 0, embryonic: 0 }]), false)).toBe(false);
    expect(shouldShowStartHint(dataWith([{ death: 1, embryonic: 0 }]), false)).toBe(false);
    expect(shouldShowStartHint(dataWith([{ death: 0, embryonic: 1 }]), false)).toBe(false);
    expect(shouldShowStartHint(dataWith([]), false)).toBe(false);
    expect(shouldShowStartHint(null, false)).toBe(false);
  });
});

describe("主屏「下一目标」条（第 19 批）", () => {
  const alive = (over: Record<string, unknown> = {}) => ({ xing: "承", ming: "甲", stamp: 1, embryonic: 0, death: 0, age: 20, jinjie: 1, tianz: 80, ...over }) as never;

  it("新档：当前阶段「立族安家」，只列未达成要求 cur / need", () => {
    const data = newSave();
    addMember(data, alive());
    expect(mainGoalChip(data, false, false)).toEqual({ stageId: "settle", title: "立族安家", detail: "在世族人 1 / 5" });
  });

  it("引导中 / 家族初立提示占位时不显示", () => {
    const data = newSave();
    addMember(data, alive());
    expect(mainGoalChip(data, true, false)).toBeNull();
    expect(mainGoalChip(data, false, true)).toBeNull();
  });

  it("进入下一阶段后只显示未达成的要求（已达成的不占字）", () => {
    const data = newSave();
    for (let i = 0; i < 10; i++) addMember(data, alive({ ming: "人" + i }));
    const chip = mainGoalChip(data, false, false);
    expect(chip?.stageId).toBe("grow");
    expect(chip?.detail).toBe("最高境界 1 / 10");
  });

  it("灭族与五阶段全达成后不显示", () => {
    const extinct = newSave();
    addMember(extinct, alive({ death: 1 }));
    expect(mainGoalChip(extinct, false, false)).toBeNull();

    const allDone = newSave();
    allDone.base.year = 100;
    for (let i = 0; i < 39; i++) addMember(allDone, alive({ ming: "成" + i, jinjie: i === 0 ? 40 : 1 }));
    expect(mainGoalChip(allDone, false, false)).toBeNull();
  });

  it("空存档不抛出", () => {
    expect(mainGoalChip(null, false, false)).toBeNull();
    expect(mainGoalChip(undefined, false, false)).toBeNull();
  });
});

describe("阶段达成高光播报", () => {
  it("GameSession 跨日达成新阶段时弹出 celebrate 高光（标题含阶段名）", () => {
    resetFeedback();
    const session = new GameSession({ storage: new MemoryStorage() });
    session.newGame();
    session.start();
    for (let i = 0; i < 5; i++) addMember(session.data, { xing: "承", ming: "人" + i, stamp: 1, embryonic: 0, death: 0, age: 20, jinjie: 1, tianz: 80 } as never);
    session.data.base.goalStage = 0;
    session.advanceDays(1);
    const list = getCelebrates();
    expect(list.length).toBe(1);
    expect(list[0]!.title).toContain("家族新阶段 · 立族安家");
    resetFeedback();
    session.stopAutosave();
  });
});

describe("功法窗列表：效果与容量摘要", () => {
  it("gongfaEffectSummary 汇总当前等级非零增量与容量", () => {
    expect(gongfaEffectSummary({ exp: 12, att: 0, hp: 0, def: 0, speed: 0, num: 3 })).toBe("修为 +12 · 容量 3");
    expect(gongfaEffectSummary({ exp: 0, att: 4, hp: 20, def: 0, speed: 1, num: 2 })).toBe("攻击 +4 · 气血 +20 · 步法 +1 · 容量 2");
    expect(gongfaEffectSummary({ exp: 0, att: 0, hp: 0, def: 0, speed: 0, num: 0 })).toBe("");
    expect(gongfaEffectSummary(undefined)).toBe("");
  });
  it("窗口列表行渲染效果摘要（每一项都带容量或增量）", () => {
    const data = newSave();
    data.jzttInfo.id = 201;
    data.jzttInfo.lv = 99;
    const rows = defaultGameConfig.rows("lz_gong") as Array<{ id: number; guard_id: number; type: number }>;
    const gongId = Number(rows.find((r) => Number(r.guard_id) === 201 && Number(r.type) === 3)?.id);
    data.gfInfo.objs[String(gongId)] = { id: gongId, lv: 1, num: [] };
    const up = defaultGameConfig.group("lz_gong_up", gongId, "gong_id")[0] as unknown as Record<string, unknown>;
    const expected = gongfaEffectSummary(up);
    expect(expected.length).toBeGreaterThan(0);
    const html = renderToStaticMarkup(createElement(GongfaWindow, { ctx: fakeCtx(data) as never }));
    expect(html).toContain(expected);
  });
});

describe("新功能开放窗：简介、入口指引与多合一（第 18 批）", () => {
  const win = (id: string, label: string, openId: number): WindowDescriptor => ({
    id, title: label, render: () => createElement("div"), entry: { group: "系统", label, order: 1, openId },
  });
  const wins: WindowDescriptor[] = [
    win("chengjiu.panel", "成就", 100001),
    win("liandan.pool", "炼丹", 100004),
    win("wubi.panel", "武比", 100015),
    win("facility.dimai", "地脉", 100007),
    win("paiming.panel", "排名", 100005),
    win("shell.jiasu", "加速", 100010),
  ];

  it("featureWhereText 按功能给出准确入口位置", () => {
    expect(featureWhereText(100001, wins)).toBe("顶栏「消息」→ 成就");
    expect(featureWhereText(100004, wins)).toBe("底栏「产业」→ 炼丹");
    expect(featureWhereText(100015, wins)).toBe("底栏「外界」→ 武比");
    expect(featureWhereText(100007, wins)).toBe("底栏「修炼」→ 地脉");
    expect(featureWhereText(100005, wins)).toBe("底栏「家族」→ 排名");
    expect(featureWhereText(100010, wins)).toBe("顶栏时间条「加速」按钮");
    expect(featureWhereText(999999, wins)).toBe("");
  });

  it("真实 lz_open 表的新功能都有简介（des 非空）", () => {
    for (const id of [100001, 100002, 100003, 100004, 100005, 100007, 100010, 100015]) {
      const row = getOpenRow(defaultGameConfig, id);
      expect(row).toBeTruthy();
      expect(typeof row?.des).toBe("string");
      expect((row?.des ?? "").length).toBeGreaterThan(0);
    }
  });

  it("单条载荷展示功能简介与入口位置，不再说「底部功能栏」", () => {
    const html = renderToStaticMarkup(createElement(NewFeatureWindow, {
      ctx: fakeCtx(newSave(), {
        openId: 100004, name: "炼丹", num: 90,
        des: "家族成员成为炼丹师后，可炼丹供应全族使用",
        where: "底栏「产业」→ 炼丹",
      }) as never,
    }));
    expect(html).toContain('data-testid="newfeature-desc"');
    expect(html).toContain("家族成员成为炼丹师后，可炼丹供应全族使用");
    expect(html).toContain("入口：底栏「产业」→ 炼丹。");
    expect(html).toContain("90 个月");
    expect(html).not.toContain("底部功能栏");
  });

  it("一次解锁多项合并成一窗：列出全部功能名、简介与入口", () => {
    const payload = {
      openId: 100001, name: "成就", num: 5, des: "成就一", where: "顶栏「消息」→ 成就",
      items: [
        { openId: 100001, name: "成就", des: "在游戏中解锁成就后，可以获得丰厚奖励", where: "顶栏「消息」→ 成就" },
        { openId: 100004, name: "炼丹", des: "家族成员成为炼丹师后，可炼丹供应全族使用", where: "底栏「产业」→ 炼丹" },
      ],
    };
    const parsed = parseNewFeaturePayload(payload);
    expect(parsed.items.length).toBe(2);
    const html = renderToStaticMarkup(createElement(NewFeatureWindow, { ctx: fakeCtx(newSave(), payload) as never }));
    expect(html).toContain("家族迎来 2 项新功能");
    expect(html).toContain('data-count="2"');
    expect(html).toContain("newfeature-item-100001");
    expect(html).toContain("newfeature-item-100004");
    expect(html).toContain("newfeature-where-100001");
    expect(html).toContain("入口：底栏「产业」→ 炼丹");
    expect(html).toContain("在游戏中解锁成就后，可以获得丰厚奖励");
    // 长列表时关闭按钮吸底（样式 wx-sys-newfeature-actions）
    expect(html).toContain("wx-sys-newfeature-actions");
    expect((html.match(/newfeature-close/g) ?? []).length).toBe(1);
  });
});

describe("家谱缩放工具条：放大镜图标与「复位」文案（第 21 批，二轮 P2-3）", () => {
  const html = renderToStaticMarkup(
    createElement(FamilyMap, { data: newSave(), onSelectMember: () => undefined, onScaleChange: () => undefined }),
  );
  /** 按 data-testid 取出所在 <button>…</button> 片段（不靠固定长度切片）。 */
  function buttonOf(source: string, testId: string): string {
    const idx = source.indexOf('data-testid="' + testId + '"');
    if (idx < 0) return "";
    const start = source.lastIndexOf("<button", idx);
    const end = source.indexOf("</button>", idx);
    return start < 0 || end < 0 ? "" : source.slice(start, end + "</button>".length);
  }
  it("缩放开关用 zoom 图标（不再是漏斗），未展开时说明可展开", () => {
    const toggle = buttonOf(html, "scale-toggle");
    expect(toggle).not.toBe("");
    expect(toggle).toContain('aria-label="展开缩放控件"');
    expect(toggle).toContain('title="展开缩放控件"');
    expect(toggle).toContain('aria-expanded="false"');
    expect(toggle).toContain('data-glyph="zoom"');
    expect(toggle).not.toContain('data-glyph="filter"');
  });
  it("「定位」改叫「复位」：aria-label 与 title 各自说明真实行为", () => {
    const locate = buttonOf(html, "scale-locate");
    expect(locate).toContain(">复位</button>");
    expect(locate).toContain('aria-label="重置家谱视角"');
    expect(locate).toContain('title="装得下整棵树时居中显示，装不下时回到左上角"');
  });
});

describe("主屏「族谱题签」摘要（第 22 批，二轮 P2-1）", () => {
  it("未立族 / 引导中 / 初立提示占位 / 无存档 → null", () => {
    const empty = newSave();
    expect(familySummary(empty, false, false)).toBeNull();
    const data = newSave();
    const root = addMember(data, { xing: "王", ming: "玄德", tabId: 1 });
    data.shijiaInfo.jzId = root;
    expect(familySummary(data, true, false)).toBeNull();
    expect(familySummary(data, false, true)).toBeNull();
    expect(familySummary(null, false, false)).toBeNull();
    expect(familySummary(undefined, false, false)).toBeNull();
  });
  it("氏族 / 代数 / 在世人数 / 声势：胚胎与已故不算在世，代数取最大 tabId", () => {
    const data = newSave();
    const root = addMember(data, { xing: "王", ming: "玄德", tabId: 1 });
    addMember(data, { xing: "王", ming: "启明", tabId: 2 });
    addMember(data, { xing: "王", ming: "已故", tabId: 2, death: 1 });
    addMember(data, { xing: "王", ming: "胎儿", tabId: 3, embryonic: 1 });
    data.shijiaInfo.jzId = root;
    data.shijiaInfo.impetus = 12800;
    expect(familySummary(data, false, false)).toEqual({ clan: "王氏", generation: 3, alive: 2, impetus: 12800 });
  });
  it("jzId 指不到真实成员时退回最早入谱者（id 最小），不把 shijiaInfo.firstId 当成员 id", () => {
    const data = newSave();
    const earliest = addMember(data, { xing: "李", ming: "始祖", tabId: 1 });
    const later = addMember(data, { xing: "王", ming: "后辈", tabId: 2 });
    data.shijiaInfo.jzId = 999;
    // firstId 是 lz_frist 模板行 id；哪怕它碰巧等于某个成员 id，也不能拿来认族长 / 始祖。
    data.shijiaInfo.firstId = later;
    expect(earliest).toBeLessThan(later);
    expect(familySummary(data, false, false)).toEqual({ clan: "李氏", generation: 2, alive: 2, impetus: 0 });
  });
  it("无姓 / 无 tabId：回退「家族」与第 1 代", () => {
    const data = newSave();
    const root = addMember(data, { xing: "", ming: "无名", tabId: 0 });
    data.shijiaInfo.jzId = root;
    expect(familySummary(data, false, false)).toEqual({ clan: "家族", generation: 1, alive: 1, impetus: 0 });
  });
});
