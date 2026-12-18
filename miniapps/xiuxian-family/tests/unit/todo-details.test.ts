/**
 * 待办汇总「显示具体内容」回归（用户反馈：全是「已收下 N 类待办」「已领取 2 项成就奖励」没有细节）：
 * - runTodoAction 每条结果带回逐项明细 details（签到日/成就名与奖励/邮件标题与附件/历练地与队员/产业补岗数）；
 * - todoToastText 拼出具体内容（单条直接是明细，多条拼接，超 3 条截断标总数，失败点名类别与原因）；
 * - 其余待办条目带逐条明细（设施可升哪项、三师各几人、宝物/功法名），窗口 renderToString 真渲染出来。
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import { createSeededRandom } from "../../src/core/random.js";
import { ensureQiandao } from "../../src/core/qiandao.js";
import { computeBadges, todoItemDetails, todoItems } from "../../src/ui/shell/badges.js";
import { planTodoActions, runTodoAction, todoToastText, type TodoActionResult, type TodoDeps } from "../../src/ui/shell/todoActions.js";
import { ensureLilianState, returnedRuns } from "../../src/core/lilian.js";
import { TodoWindow } from "../../src/ui/windows/TodoWindow.js";
import { addMember, newSave } from "./fixture-helpers.js";

const cfg = defaultGameConfig;
const deps: TodoDeps = { config: cfg, rng: createSeededRandom(20261213) };

function ctxOf(data: ReturnType<typeof newSave>) {
  return {
    data,
    mutate: (fn: () => void) => fn(),
    close: () => {},
    open: () => {},
    payload: undefined,
    refresh: () => {},
  };
}

function seedChengjiu(data: ReturnType<typeof newSave>): { id: number; name: string } {
  const marvel = cfg.group<{ id: number; name?: string }>("lz_marvel", 2, "type");
  const row = marvel[0]!;
  (data as unknown as { cjInfo: unknown }).cjInfo = {
    lockCj: { "2": [row.id] },
    stateCj: [],
    zhibo: [row.id],
    timeCj: {},
  };
  return { id: row.id, name: String(row.name ?? "") };
}

describe("一键收菜：结果逐项带回具体内容", () => {
  it("签到：明细写出第几日与礼包内容（基础礼 + 双倍礼）", () => {
    const data = newSave();
    ensureQiandao(data);
    data.qiandaoInfo.dayy = 1;
    data.qiandaoInfo.award = Array(8).fill(0);
    data.qiandaoInfo.award2 = Array(8).fill(0);
    const res = runTodoAction(data, deps, "qiandao");
    expect(res.ok).toBe(true);
    expect(res.details.length).toBeGreaterThan(0);
    expect(res.details[0]).toContain("第 1 日");
    expect(res.details[0]).toContain("签到礼");
    expect(res.details.join("\n")).toContain("双倍礼");
  });

  it("成就：明细写出成就名与奖励（不是只报数量）", () => {
    const data = newSave();
    const { name } = seedChengjiu(data);
    const res = runTodoAction(data, deps, "chengjiu");
    expect(res.ok).toBe(true);
    expect(res.details).toHaveLength(1);
    expect(res.details[0]).toContain("已领取「");
    expect(res.details[0]).toContain(name);
    expect(res.details[0]).not.toBe(res.text);
  });

  it("邮件：明细写出邮件标题与附件内容（资源显示名）", () => {
    const data = newSave();
    data.youjian.arr1.push({
      id: 9001, title: "测试邮件", content: "内容", create_time: 0, state: 1, enclosure: "1,100,2,5",
    });
    const res = runTodoAction(data, deps, "mail");
    expect(res.ok).toBe(true);
    expect(res.details).toHaveLength(1);
    expect(res.details[0]).toContain("「测试邮件」附件");
    expect(res.details[0]).toContain("灵石 +100");
    expect(res.details[0]).toContain("仙晶 +5");
  });

  it("历练：明细写出历练地与归来结算文案", () => {
    const data = newSave();
    const lilianRow = cfg.rows("lz_lilian")[0] as { id?: number; name?: string } | undefined;
    const lilianId = Number(lilianRow?.id) || 1;
    const memberId = addMember(data, { xing: "王", ming: "探", sex: 1, age: 20, jinjie: 3 });
    (data.lilianInfo as unknown as { objs: Record<string, unknown> }).objs[String(lilianId)] = {
      id: lilianId, pos: [memberId, 0, 0, 0, 0, 0], days: 0, finish: 0,
    };
    const res = runTodoAction(data, deps, "lilian");
    expect(res.ok).toBe(true);
    expect(res.details).toHaveLength(1);
    expect(res.details[0]).toContain("归来");
    expect(res.details[0]).toContain("王探");
  });

  it("历练：结算后按推荐阵容自动再派，明细含归来结算与再派地点/成员；待办动作写明「结算并再派」", () => {
    const data = newSave();
    const rows = cfg.rows("lz_lilian") as Array<{ id?: number; name?: string; realm_id?: number; day?: number }>;
    const sorted = [...rows].sort((a, b) => Number(a.realm_id) - Number(b.realm_id));
    const low = sorted[0]!;
    const lowId = Number(low.id);
    const high = [...sorted].reverse().find((r) => Number(r.realm_id) <= 10)!;
    const highId = Number(high.id);
    const m1 = addMember(data, { xing: "王", ming: "探", sex: 1, age: 20, jinjie: 10 }, {}, { att: 300, hp: 0, def: 0, speed: 0 });
    const m2 = addMember(data, { xing: "王", ming: "强", sex: 1, age: 20, jinjie: 10 }, {}, { att: 200, hp: 0, def: 0, speed: 0 });
    (data.lilianInfo as unknown as { objs: Record<string, unknown> }).objs[String(lowId)] = {
      id: lowId, pos: [m1, 0, 0, 0, 0, 0], days: 0, finish: 0,
    };
    const plan = planTodoActions(data, deps);
    const lilianPlan = plan.find((p) => p.key === "lilian");
    expect(lilianPlan?.actionLabel).toBe("结算并再派");

    const res = runTodoAction(data, deps, "lilian");
    expect(res.ok).toBe(true);
    expect(res.text).toContain("历练队已归来并再出发");
    expect(res.text).toContain("结算 1 支");
    expect(res.text).toContain("再派 1 支（2 人）");
    expect(res.details).toHaveLength(2);
    expect(res.details[0]).toContain("归来");
    expect(res.details[0]).toContain("王探");
    expect(res.details[1]).toContain("再派「" + String(high.name ?? "") + "」");
    expect(res.details[1]).toContain("王探");
    expect(res.details[1]).toContain("王强");
    expect(returnedRuns(data)).toHaveLength(0);
    const run = ensureLilianState(data).objs[String(highId)]!;
    expect(run.days).toBe(Number(high.day));
    expect(run.pos.filter((x) => x > 0)).toEqual([m1, m2]);
  });

  it("产业：明细写出补上的空岗数", () => {
    const data = newSave();
    addMember(data, { stamp: 1, xing: "工", ming: "匠" });
    const firstKey = Object.keys(data.chanyInfo.objs)[0] ?? "1";
    data.chanyInfo.objs[firstKey] = { id: Number(firstKey), count: 1, add: 0, lock: [0] };
    const res = runTodoAction(data, deps, "estate");
    expect(res.ok).toBe(true);
    expect(res.details).toHaveLength(1);
    expect(res.details[0]).toContain("重排全部产业岗位");
    expect(res.details[0]).toContain("个空岗");
  });

  it("失败结果不带明细（details 为空数组）", () => {
    const data = newSave();
    const res = runTodoAction(data, deps, "estate");
    expect(res.ok).toBe(false);
    expect(res.details).toEqual([]);
  });
});

describe("一键收菜：按钮文案不重复", () => {
  it("行按钮叫「领取」，整屏只保留一个「全部领取 / 结算」", () => {
    const data = newSave();
    const { id } = seedChengjiu(data);
    data.youjian.arr1.push({
      id: 9001, title: "测试邮件", content: "内容", create_time: 0, state: 1, enclosure: "1,100,2,5",
    });
    const plans = planTodoActions(data, deps);
    for (const key of ["qiandao", "chengjiu", "mail"] as const) {
      const p = plans.find((x) => x.key === key);
      if (p) expect(p.actionLabel).toBe("领取");
    }
    expect(plans.some((p) => p.key === "chengjiu")).toBe(true);
    const html = renderToStaticMarkup(createElement(TodoWindow, { ctx: ctxOf(data) }));
    expect(html).toContain("data-testid=\"todo-run-chengjiu\"");
    expect(html).toContain("全部领取 / 结算");
    const allLabels = html.match(/全部领取/g) ?? [];
    expect(allLabels.length).toBe(1);
    expect(html).toContain(">领取<");
    expect(id).toBeGreaterThan(0);
  });
});

describe("收菜 toast：具体内容优先", () => {
  const mk = (over: Partial<TodoActionResult>): TodoActionResult => ({
    key: "chengjiu", label: "成就奖励", ok: true, done: 1, text: "已领取 1 项成就奖励。", details: ["已领取「初出茅庐」：仙晶 +20"], ...over,
  });

  it("单条明细直接作为 toast 文案，不再出现「已收下 N 类待办」", () => {
    const out = todoToastText([mk({})]);
    expect(out.ok).toBe(true);
    expect(out.text).toBe("已领取「初出茅庐」：仙晶 +20。");
    expect(out.text).not.toContain("类待办");
  });

  it("多条明细用分号拼接；超过 3 条截取前 3 条并标总数", () => {
    const two = todoToastText([mk({ details: ["甲奖励", "乙奖励"] })]);
    expect(two.text).toBe("甲奖励；乙奖励。");
    const five = todoToastText([mk({ details: ["一", "二", "三", "四", "五"] })]);
    expect(five.text).toBe("一；二；三 等共 5 项。");
  });

  it("没有明细才回落「已收下 N 类待办」", () => {
    const out = todoToastText([mk({ details: [] }), mk({ key: "mail", label: "邮件附件", details: [] })]);
    expect(out.text).toBe("已收下 2 类待办。");
  });

  it("有失败时点名类别与原因", () => {
    const out = todoToastText([mk({ ok: false, done: 0, text: "当前没有空闲岗位。", details: [] })]);
    expect(out.ok).toBe(false);
    expect(out.text).toBe("有 1 类待办未能处理：成就奖励：当前没有空闲岗位。");
  });

  it("空结果提示没有可处理待办", () => {
    expect(todoToastText([]).text).toBe("当前没有可一键处理的待办。");
  });
});

describe("其余待办：逐条明细（窗口真渲染）", () => {
  it("资源充足且设施已解锁时带出具体项，TodoWindow 渲染明细列表", () => {
    const data = newSave();
    data.base.year = 200; // 地脉 70 / 灵纹 400 / 大阵 1800 月均已解锁
    data.base.gold = 1e9;
    data.base.diamond = 1e9;
    data.base.tuiyan = 1e9;
    data.base.shenyuan = 1e9;
    (data as unknown as { dazhenInfo: { num: number } }).dazhenInfo.num = 1e9;
    const counts = computeBadges(data, deps);
    expect(counts.dimaiUp).toBeGreaterThan(0);
    const details = todoItemDetails(data, deps, counts);
    expect(details.facility && details.facility.length).toBeGreaterThan(0);
    expect(details.facility!.some((l) => l.startsWith("地脉"))).toBe(true);
    expect(details.facility!.join("\n")).not.toContain("地脉：无");
    const items = todoItems(counts, details);
    const fac = items.find((i) => i.key === "facility");
    expect(fac?.details).toEqual(details.facility);
    const html = renderToStaticMarkup(createElement(TodoWindow, { ctx: ctxOf(data) }));
    expect(html).toContain('data-testid="todo-detail-facility"');
    expect(html).toContain("地脉");
  });

  it("功法可升级明细写功法名（取升级表首行名，不是 #id）且超 6 门截断标总数", () => {
    const data = newSave();
    data.base.gold = 1e9;
    data.base.diamond = 1e9;
    data.base.tuiyan = 1e9;
    data.base.shenyuan = 1e9;
    // 通用池（guard_id=0）功法才能越过图腾门槛进池
    const gongRows = cfg.rows("lz_gong").filter((r) => Number((r as { guard_id?: unknown }).guard_id) === 0);
    const ids: number[] = [];
    for (const row of gongRows) {
      const id = Number((row as { id?: unknown }).id);
      const ups = cfg.group("lz_gong_up", id, "gong_id");
      if (ups.length >= 2) ids.push(id);
      if (ids.length >= 8) break;
    }
    expect(ids.length).toBe(8);
    const gfObjs = (data as unknown as { gfInfo: { objs: Record<string, unknown> } }).gfInfo.objs;
    for (const id of ids) gfObjs[String(id)] = { id, lv: 1, num: [] };
    const counts = computeBadges(data, deps);
    expect(counts.gongfaUp).toBe(8);
    const details = todoItemDetails(data, deps, counts);
    expect(details.gongfa).toBeTruthy();
    expect(details.gongfa!.length).toBe(7);
    const firstUp = cfg.group("lz_gong_up", ids[0], "gong_id")[0] as { name?: string };
    expect(details.gongfa![0]).toContain("功法「" + String(firstUp.name) + "」");
    expect(details.gongfa![0]).not.toContain("#");
    expect(details.gongfa![6]).toBe("等共 8 门功法可升级");
  });

  it("三师升阶明细按丹师/炼器师/符师分别计数", () => {
    const data = newSave();
    const counts = computeBadges(data, deps);
    counts.danUp = 2;
    counts.qiUp = 0;
    counts.fuUp = 1;
    const details = todoItemDetails(data, deps, counts);
    expect(details.promote).toEqual(["丹师 2 人可晋升", "符师 1 人可晋升"]);
  });

  it("未解锁功能不进入待办：新档不提示地脉/灵纹/大阵，解锁后才会出现对应明细", () => {
    const data = newSave();
    data.base.gold = 1e9;
    data.base.diamond = 1e9;
    data.base.tuiyan = 1e9;
    data.base.shenyuan = 1e9;
    (data as unknown as { dazhenInfo: { num: number } }).dazhenInfo.num = 1e9;
    const locked = computeBadges(data, deps);
    expect(locked.dimaiUp).toBe(0);
    expect(locked.lingwenUp).toBe(0);
    expect(locked.dazhenUp).toBe(0);
    expect(todoItems(locked, todoItemDetails(data, deps, locked)).some((i) => i.key === "facility")).toBe(false);
    // 只解锁地脉（第 8 年：地脉 70 月已过，灵纹 400 月未到）：明细只列地脉，不列灵纹/大阵
    data.base.year = 8;
    const mid = computeBadges(data, deps);
    expect(mid.dimaiUp).toBeGreaterThan(0);
    expect(mid.lingwenUp).toBe(0);
    expect(mid.dazhenUp).toBe(0);
    const midDetails = todoItemDetails(data, deps, mid);
    expect(midDetails.facility?.some((l) => l.startsWith("地脉"))).toBe(true);
    expect(midDetails.facility?.some((l) => l.startsWith("灵纹"))).toBe(false);
  });

  it("未解锁的历练/炼丹等也不计待办：有归来队伍但功能未开时 lilianBack 仍为 0", () => {
    const data = newSave();
    data.lilianInfo.objs["1"] = { id: 1, pos: [1], days: 0, finish: 0 };
    expect(computeBadges(data, deps).lilianBack).toBe(0);
    data.base.year = 100;
    expect(computeBadges(data, deps).lilianBack).toBe(1);
  });
});
