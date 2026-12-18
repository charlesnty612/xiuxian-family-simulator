/**
 * 历练与祖地（P2-B）回归：
 * - 派遣：门槛/人数/重复派遣/在途守卫；不写新分键（存档仍 43 键）；
 * - 天数递减：timeSettlement.dayRefresh 只递减并记录归零（不在此结算）；
 * - 归来结算：天资增量、每人宝数区间、总数 0 强制 1 件、
 *   `lz_lilian_award` 取「最后一个 rate1<=roll」定阶品、`lz_bao` 按 step/pin 筛行取宝入仓、生平 sp2；
 * - 幂等：重复结算失败且不改档；队伍行结算后删除；
 * - 祖地：合格人数口径（jinjie>=34）、超 30 随机 30、每日一次守卫、
 *   产玉区间 `lz_smzd_award`[3n,5n] 直加 dazhenInfo.num、宝玉够时 dazhenUpgrade 真实成功；
 * - 两个窗口 renderToString 冒烟 + 注册表 entry 归属「对外」组。
 *
 * 表值一律从生成表读取后断言，不手抄；随机用 seqRandom 精确命中分支。
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import type { SaveData } from "../../src/core/types.js";
import { getRole1, randInt } from "../../src/core/settlement.js";
import { createSeededRandom } from "../../src/core/random.js";
import { createSettlementEvents, dayRefresh } from "../../src/core/timeSettlement.js";
import { upgradeDazhen } from "../../src/core/facility.js";
import {
  LILIAN_MAX_MEMBERS, activeRuns, dispatchBlockReason, dispatchLilian, dispatchRecommendedBatchLilian,
  ensureLilianState, lilianCandidates, lilianPower, lilianResourceReward, lootCandidates, planBatchLilian,
  recommendedLilianLineup, returnedRuns, rollLootTier, settleAndRedispatchLilian, settleLilian,
} from "../../src/core/lilian.js";
import {
  ZUDI_MAX_MEMBERS, ZUDI_REALM_GATE, dazhenNextNeed, ensureZudiState, exploreBlockReason,
  exploreZudi, previewSuitIds, qualifiedCount,
} from "../../src/core/zudi.js";
import { windows as lilianWindows } from "../../src/ui/windows/lilian.registry.js";
import { windows as zudiWindows } from "../../src/ui/windows/zudi.registry.js";
import { LilianWindowView, lilianView } from "../../src/ui/windows/LilianWindow.js";
import { ZudiWindowView } from "../../src/ui/windows/ZudiWindow.js";
import lzLilian from "../../src/data/generated/tables/lz_lilian.json";
import lzLilianAward from "../../src/data/generated/tables/lz_lilian_award.json";
import lzSmzdAward from "../../src/data/generated/tables/lz_smzd_award.json";
import lzBao from "../../src/data/generated/tables/lz_bao.json";
import lzDz from "../../src/data/generated/tables/lz_dz.json";
import { addMember, depsWith, newSave, seqRandom } from "./fixture-helpers.js";

type Row = Record<string, unknown> & { id: number };
const lilianRows = lzLilian.rows as Row[];
const awardRows = lzLilianAward.rows as Row[];
const smzdRows = lzSmzdAward.rows as Row[];
const baoRows = lzBao.rows as Row[];
const dzRows = lzDz.rows as Row[];

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/** 取一个门槛最低的历练地（realm_id 最小）。 */
const LOW_LILIAN = [...lilianRows].sort((a, b) => num(a.realm_id) - num(b.realm_id))[0];
const LOW_LILIAN_ID = Number(LOW_LILIAN.id);

/** 造 n 个达标的存活族人（jinjie 拉满，便于同时用于历练与祖地）。 */
function members(data: SaveData, n: number, jinjie = 40): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(addMember(data, { xing: "测", ming: "人" + i, jinjie, age: 30 }));
  return out;
}

/** 已派出一支队伍（days 已归零，等待结算）。 */
function dispatched(values: number[] = [0], n = 2): { data: SaveData; ids: number[]; deps: { config: typeof defaultGameConfig; rng: ReturnType<typeof seqRandom> } } {
  const data = newSave();
  const ids = members(data, n);
  dispatchLilian(data, defaultGameConfig, LOW_LILIAN_ID, ids);
  const st = ensureLilianState(data);
  st.objs[String(LOW_LILIAN_ID)].days = 0;
  return { data, ids, deps: { config: defaultGameConfig, rng: seqRandom(values) } };
}

describe("历练派遣", () => {
  it("门槛不足 / 超人数 / 重复派遣各有明确原因，且派遣不写新分键", () => {
    const data = newSave();
    const keysBefore = Object.keys(data).sort();
    const weak = addMember(data, { xing: "弱", ming: "者", jinjie: Math.max(0, num(LOW_LILIAN.realm_id) - 1), age: 20 });
    expect(dispatchBlockReason(data, defaultGameConfig, LOW_LILIAN_ID, [weak])).toContain("境界不足");
    const strong = members(data, 4);
    expect(dispatchBlockReason(data, defaultGameConfig, LOW_LILIAN_ID, strong)).toContain("最多");
    expect(dispatchBlockReason(data, defaultGameConfig, LOW_LILIAN_ID, [])).toContain("至少");
    expect(dispatchBlockReason(data, defaultGameConfig, LOW_LILIAN_ID, [strong[0], strong[0]])).toContain("重复");
    expect(dispatchBlockReason(data, defaultGameConfig, LOW_LILIAN_ID, strong.slice(0, LILIAN_MAX_MEMBERS))).toBeNull();
    const res = dispatchLilian(data, defaultGameConfig, LOW_LILIAN_ID, strong.slice(0, 2));
    expect(res.ok).toBe(true);
    expect(Object.keys(data).sort()).toEqual(keysBefore);
  });

  it("同一历练地在途时不可重复派遣；在途成员不出现在别处的候选里", () => {
    const data = newSave();
    const ids = members(data, 4);
    dispatchLilian(data, defaultGameConfig, LOW_LILIAN_ID, [ids[0]]);
    const st = ensureLilianState(data);
    expect(st.objs[String(LOW_LILIAN_ID)].days).toBe(num(LOW_LILIAN.day));
    expect(dispatchBlockReason(data, defaultGameConfig, LOW_LILIAN_ID, [ids[1]])).toContain("在途");
    // 另一个历练地：在途的那位不可再被派
    const other = lilianRows.find((r) => Number(r.id) !== LOW_LILIAN_ID && num(r.realm_id) <= 40)!;
    expect(lilianCandidates(data, Number(other.id))).not.toContain(ids[0]);
    expect(lilianCandidates(data, Number(other.id))).toContain(ids[1]);
    expect(activeRuns(data).length).toBe(1);
  });

  it("24 个历练地按 id 排序且视图字段来自表值（不手抄）", () => {
    const views = lilianView(newSave());
    expect(views.length).toBe(lilianRows.length);
    expect(views.length).toBe(24);
    const first = views[0];
    expect(first.id).toBe(Number(lilianRows.sort((a, b) => Number(a.id) - Number(b.id))[0].id));
    expect(first.days).toBe(num(LOW_LILIAN.day));
    expect(first.flair).toBe(num(LOW_LILIAN.add_flair));
    expect(first.baoLow).toBe(num(LOW_LILIAN.award_bao_num1));
    expect(first.baoHigh).toBe(num(LOW_LILIAN.award_bao_num2));
  });
});

describe("历练天数递减", () => {
  it("dayRefresh 只递减并记录归零，不自动结算、不删行", () => {
    const data = newSave();
    const ids = members(data, 1);
    dispatchLilian(data, defaultGameConfig, LOW_LILIAN_ID, ids);
    const st = ensureLilianState(data);
    const startDays = st.objs[String(LOW_LILIAN_ID)].days;
    st.objs[String(LOW_LILIAN_ID)].days = 2;
    const ev = createSettlementEvents();
    dayRefresh(data, depsWith(3), { year: 26, month: 1, day: 5 }, ev);
    expect(st.objs[String(LOW_LILIAN_ID)].days).toBe(1);
    expect(ev.lilianDone).toEqual([]);
    const ev2 = createSettlementEvents();
    dayRefresh(data, depsWith(3), { year: 26, month: 1, day: 6 }, ev2);
    expect(st.objs[String(LOW_LILIAN_ID)].days).toBe(0);
    expect(ev2.lilianDone).toEqual([LOW_LILIAN_ID]);
    expect(st.objs[String(LOW_LILIAN_ID)]).toBeTruthy();
    expect(startDays).toBeGreaterThan(0);
  });
});

describe("历练归来结算", () => {
  it("未归来 / 不存在 / 重复结算都不改档", () => {
    const data = newSave();
    const ids = members(data, 2);
    dispatchLilian(data, defaultGameConfig, LOW_LILIAN_ID, ids);
    const deps = { config: defaultGameConfig, rng: seqRandom([0]) };
    const notYet = settleLilian(data, deps, LOW_LILIAN_ID);
    expect(notYet.ok).toBe(false);
    expect(notYet.text).toContain("尚未归来");
    const missing = settleLilian(data, deps, 999999);
    expect(missing.ok).toBe(false);
    const st = ensureLilianState(data);
    st.objs[String(LOW_LILIAN_ID)].days = 0;
    const first = settleLilian(data, deps, LOW_LILIAN_ID);
    expect(first.ok).toBe(true);
    expect(ensureLilianState(data).objs[String(LOW_LILIAN_ID)]).toBeUndefined();
    const again = settleLilian(data, deps, LOW_LILIAN_ID);
    expect(again.ok).toBe(false);
  });

  it("天资按 add_flair 累加，每人宝数落在表区间，总数 0 时强制 1 件", () => {
    const lo = num(LOW_LILIAN.award_bao_num1);
    const hi = num(LOW_LILIAN.award_bao_num2);
    expect(lo).toBe(0);
    expect(hi).toBeGreaterThan(0);
    // 全 0 掷点：每人 0 件 → 触发「总数 0 强制 1 件」
    const zero = dispatched([0, 0, 0, 0], 2);
    const before = zero.ids.map((id) => num(getRole1(zero.data, id)!.tianz));
    const res = settleLilian(zero.data, zero.deps, LOW_LILIAN_ID);
    expect(res.ok).toBe(true);
    expect(res.totalBao).toBe(1);
    expect(res.members.reduce((s, m) => s + m.bao, 0)).toBe(1);
    zero.ids.forEach((id, i) => {
      expect(num(getRole1(zero.data, id)!.tianz)).toBe(before[i] + num(LOW_LILIAN.add_flair));
      expect(res.members[i].tianz).toBe(num(LOW_LILIAN.add_flair));
    });
    // 满掷点：每人 hi 件
    const full = dispatched([1], 2);
    const res2 = settleLilian(full.data, full.deps, LOW_LILIAN_ID);
    expect(res2.ok).toBe(true);
    expect(res2.totalBao).toBe(2 * hi);
    res2.members.forEach((m) => expect(m.bao).toBe(hi));
  });

  it("掉落阶品取「最后一个 rate1<=roll」的行，宝物从同 step/pin 行里取一件入仓", () => {
    const tiers = awardRows.filter((r) => num(r.lilian_id) === LOW_LILIAN_ID);
    expect(tiers.length).toBeGreaterThan(1);
    const sorted = [...tiers].sort((a, b) => num(a.rate1) - num(b.rate1));
    const last = sorted[sorted.length - 1];
    const first = sorted[0];
    // roll=10000 → 命中最后一行；roll=1 → 命中首行
    expect(rollLootTier(defaultGameConfig, LOW_LILIAN_ID, seqRandom([1]))).toEqual(
      { step: num(last.bao_step), pin: num(last.bao_pin) });
    expect(rollLootTier(defaultGameConfig, LOW_LILIAN_ID, seqRandom([0]))).toEqual(
      { step: num(first.bao_step), pin: num(first.bao_pin) });
    const cands = lootCandidates(defaultGameConfig, num(first.bao_step), num(first.bao_pin));
    const expectCands = baoRows.filter((r) => num(r.step) === num(first.bao_step) && num(r.pin) === num(first.bao_pin)).map((r) => Number(r.id));
    expect(cands).toEqual(expectCands);
    expect(cands.length).toBeGreaterThan(0);
  });

  it("每次归来都发放神源/灵石/仙晶/推演点：按门槛×人数进账，并写进结算文案", () => {
    const one = dispatched([1, 0, 0, 0, 0], 2);
    const row = lilianRows.find((r) => Number(r.id) === LOW_LILIAN_ID)!;
    const expected = lilianResourceReward(row, 2);
    expect(expected.gold).toBeGreaterThan(0);
    expect(expected.diamond).toBeGreaterThan(0);
    expect(expected.shenyuan).toBeGreaterThan(0);
    expect(expected.tuiyan).toBeGreaterThan(0);
    const before = {
      gold: num(one.data.base.gold), diamond: num(one.data.base.diamond),
      shenyuan: num(one.data.base.shenyuan), tuiyan: num(one.data.base.tuiyan),
    };
    const res = settleLilian(one.data, one.deps, LOW_LILIAN_ID);
    expect(res.ok).toBe(true);
    expect(res.resources).toEqual(expected);
    expect(num(one.data.base.gold)).toBe(before.gold + expected.gold);
    expect(num(one.data.base.diamond)).toBe(before.diamond + expected.diamond);
    expect(num(one.data.base.shenyuan)).toBe(before.shenyuan + expected.shenyuan);
    expect(num(one.data.base.tuiyan)).toBe(before.tuiyan + expected.tuiyan);
    expect(res.text).toContain("灵石 +" + expected.gold);
    expect(res.text).toContain("仙晶 +" + expected.diamond);
    expect(res.text).toContain("推演点 +" + expected.tuiyan);
    expect(res.text).toContain("神源 +" + expected.shenyuan);
  });

  it("推演点奖励按门槛×人数递增：低阶每人保底 1，高阶按 floor(realm/10)", () => {
    const low = lilianResourceReward(LOW_LILIAN, 1);
    expect(low.tuiyan).toBe(1); // 低门槛 5：max(1, floor(5/10)) = 1
    expect(lilianResourceReward(LOW_LILIAN, 3).tuiyan).toBe(3);
    const highRow = [...lilianRows].sort((a, b) => num(b.realm_id) - num(a.realm_id))[0];
    const per = Math.max(1, Math.floor(num(highRow.realm_id) / 10));
    expect(per).toBeGreaterThan(1);
    expect(lilianResourceReward(highRow, 1).tuiyan).toBe(per);
    expect(lilianResourceReward(highRow, 3).tuiyan).toBe(per * 3);
  });

  it("结算真的把宝物写进 baowuInfo，并给得宝者写生平 sp2", () => {
    const one = dispatched([1, 0, 0, 0, 0], 1);
    const id = one.ids[0];
    const res = settleLilian(one.data, one.deps, LOW_LILIAN_ID);
    expect(res.ok).toBe(true);
    expect(res.totalBao).toBeGreaterThan(0);
    const st = one.data.baowuInfo.objs as Record<string, { num?: number }>;
    const totalInStore = Object.values(st).reduce((s, r) => s + num(r.num), 0);
    expect(totalInStore).toBe(res.totalBao);
    // 生平走 roleInfo4.roleSp 的 `|sp2-age-id-id...` 串（addNewRoleInfoSp 数值面）。
    const sp = String((one.data.roleInfo4.roleSp as Record<string, string>)[String(id)] ?? "");
    const seg = sp.split("|").find((s) => s.startsWith("sp2-"));
    expect(seg).toBeTruthy();
    const parts = seg!.split("-");
    expect(parts.length).toBe(2 + res.members[0].bao); // sp2 / age / 每件一个 id
    const age = num(getRole1(one.data, id)!.age);
    expect(Number(parts[1])).toBe(age);
    res.members[0].baoIds.forEach((bid, i) => expect(Number(parts[2 + i])).toBe(bid));
  });
});

describe("祖地探索", () => {
  it("合格人数按 jinjie>=34 且排除已故/胚胎；无合格者时不可出发", () => {
    const data = newSave();
    expect(qualifiedCount(data)).toBe(0);
    const ok = addMember(data, { xing: "达", ming: "标", jinjie: ZUDI_REALM_GATE, age: 40 });
    const low = addMember(data, { xing: "未", ming: "达", jinjie: ZUDI_REALM_GATE - 1, age: 40 });
    const dead = addMember(data, { xing: "已", ming: "故", jinjie: 60, age: 40, death: 1 });
    const baby = addMember(data, { xing: "胚", ming: "胎", jinjie: 60, age: 0, embryonic: 1 });
    expect(qualifiedCount(data)).toBe(1);
    const deps = { config: defaultGameConfig, rng: createSeededRandom(5) };
    const ids = previewSuitIds(data, deps);
    expect(ids).toContain(ok);
    expect(ids).not.toContain(low);
    expect(ids).not.toContain(dead);
    expect(ids).not.toContain(baby);
  });

  it("合格者超过 30 时随机抽 30，且不重复", () => {
    const data = newSave();
    for (let i = 0; i < ZUDI_MAX_MEMBERS + 5; i++) addMember(data, { xing: "众", ming: "人" + i, jinjie: 40, age: 30 });
    expect(qualifiedCount(data)).toBe(ZUDI_MAX_MEMBERS + 5);
    const ids = previewSuitIds(data, { config: defaultGameConfig, rng: createSeededRandom(9) });
    expect(ids.length).toBe(ZUDI_MAX_MEMBERS);
    expect(new Set(ids).size).toBe(ZUDI_MAX_MEMBERS);
  });

  it("探索把 state 置 1、按 [3n,5n] 产玉直加 dazhenInfo.num，同一天不可重复", () => {
    const data = newSave();
    members(data, 3);
    expect(ensureZudiState(data).state).toBe(0);
    const deps = { config: defaultGameConfig, rng: seqRandom([1]) };
    const res = exploreZudi(data, deps);
    expect(res.ok).toBe(true);
    expect(res.ids.length).toBe(3);
    const row = smzdRows.find((r) => num(r.num) === 3)!;
    expect(res.lo).toBe(num(row.award1));
    expect(res.hi).toBe(num(row.award2));
    expect(res.gain).toBe(num(row.award2)); // roll=1 → 区间上界
    expect(num(data.dazhenInfo.num)).toBe(num(row.award2));
    expect(ensureZudiState(data).state).toBe(1);
    expect(ensureZudiState(data).arr.length).toBe(3);
    expect(exploreBlockReason(data, deps)).toContain("今日");
    const again = exploreZudi(data, deps);
    expect(again.ok).toBe(false);
    expect(num(data.dazhenInfo.num)).toBe(num(row.award2));
  });

  it("宝玉足够时大阵升级真实成功（扣宝玉、等级前进）", () => {
    const data = newSave();
    members(data, 6);
    // 先探足宝玉：反复探索不行（每日一次），直接把 state 归零模拟跨日
    const deps = { config: defaultGameConfig, rng: seqRandom([1, 1, 1, 1, 1]) };
    for (let i = 0; i < 5; i++) {
      exploreZudi(data, deps);
      ensureZudiState(data).state = 0;
    }
    const need = dazhenNextNeed(defaultGameConfig, data, 1);
    expect(need.need).toBeGreaterThan(0);
    expect(num(data.dazhenInfo.num)).toBeGreaterThanOrEqual(need.need);
    expect(need.ready).toBe(true);
    const before = num(data.dazhenInfo.lvArr[0]);
    const jadeBefore = num(data.dazhenInfo.num);
    const up = upgradeDazhen(data, { config: defaultGameConfig, rng: createSeededRandom(1) }, 1);
    expect(up.ok).toBe(true);
    expect(num(data.dazhenInfo.lvArr[0])).toBe(before + 1);
    expect(num(data.dazhenInfo.num)).toBe(jadeBefore - need.need);
  });

  it("dazhenNextNeed 读 lz_dz 的下一档 need，满级时 need=0/ready=true", () => {
    const data = newSave();
    const rows = dzRows.filter((r) => num(r.type) === 1).sort((a, b) => num(a.lv) - num(b.lv));
    // lv=0 的行占索引 0（need=0），下一档是索引 1
    expect(dazhenNextNeed(defaultGameConfig, data, 1).need).toBe(num(rows[1].need));
    expect(num(rows[1].lv)).toBe(1);
    data.dazhenInfo.lvArr[0] = num(rows[rows.length - 1].lv);
    const maxed = dazhenNextNeed(defaultGameConfig, data, 1);
    expect(maxed.need).toBe(0);
    expect(maxed.ready).toBe(true);
  });
});

describe("窗口与注册表", () => {
  it("lilian / zudi 的 entry 归属「对外」组，openId 与 lz_open 一致", () => {
    expect(lilianWindows.length).toBe(1);
    expect(lilianWindows[0].id).toBe("lilian.panel");
    expect(lilianWindows[0].entry).toEqual({ group: "对外", label: "历练", order: 22, openId: 100011 });
    expect(zudiWindows.length).toBe(1);
    expect(zudiWindows[0].id).toBe("zudi.panel");
    expect(zudiWindows[0].entry).toEqual({ group: "对外", label: "祖地", order: 23, openId: 100014 });
  });

  it("两个窗口能在纯 Node 下 renderToString，且渲染出表值文案", () => {
    const data = newSave();
    members(data, 2);
    const ctx = {
      data,
      mutate: (fn: () => void) => fn(),
      close: () => {},
      open: () => {},
      payload: undefined,
      refresh: () => {},
    };
    const deps = { config: defaultGameConfig, rng: createSeededRandom(20261213) };
    const lilianHtml = renderToString(createElement(LilianWindowView, { ctx, deps }));
    expect(lilianHtml).toContain("历练");
    expect(lilianHtml).toContain(String(LOW_LILIAN.name));
    const zudiHtml = renderToString(createElement(ZudiWindowView, { ctx, deps }));
    expect(zudiHtml).toContain("神秘祖地");
    expect(zudiHtml).toContain("黑曜宝玉");
    expect(zudiHtml).toContain("出发探索");
  });
});

describe("历练批量调度（第 11 轮 M4-1）", () => {
  /** 造一个指定战力（四维只放 att）的达标族人。 */
  function strongMember(data: SaveData, name: string, jinjie: number, power: number): number {
    return addMember(data, { xing: "测", ming: name, jinjie, age: 30 }, {}, { att: power, hp: 0, def: 0, speed: 0 });
  }

  it("推荐阵容按战力降序取满上限；一键派满与逐地手动推荐+派遣逐字段等价且不耗 RNG", () => {
    const data = newSave();
    // 门槛从高到低分配，验证高门槛先挑走最强的人
    const m0 = strongMember(data, "零", 10, 100);
    const m1 = strongMember(data, "一", 10, 300);
    const m2 = strongMember(data, "二", 30, 200);
    const m3 = strongMember(data, "三", 30, 400);
    const m4 = strongMember(data, "四", 30, 50);
    const m5 = strongMember(data, "五", 6, 500);
    const deps = { config: defaultGameConfig, rng: seqRandom([0.5]) };
    expect(lilianPower(data, deps, m3)).toBe(400);

    const before = JSON.parse(JSON.stringify(data)) as SaveData;
    const plan = planBatchLilian(data, deps);
    // 20008(门槛 29, 上限 3) 拿走 m3,m2,m4；20003(门槛 10) 拿走 m0,m1；20001(门槛 5) 拿走 m5。
    const byId = Object.fromEntries(plan.dispatch.map((e) => [e.lilianId, e]));
    expect(byId[20008]).toBeTruthy();
    expect(byId[20008]!.memberIds).toEqual([m3, m2, m4]);
    expect(byId[20003]).toBeTruthy();
    expect(byId[20003]!.memberIds).toEqual([m1, m0]);
    expect(byId[20001]).toBeTruthy();
    expect(byId[20001]!.memberIds).toEqual([m5]);
    expect(plan.dispatch.length).toBe(3);
    expect(plan.memberTotal).toBe(6);
    // 24 地：3 地可派，其余跳过并给出分类计数（含无人达标与无空闲族人）
    expect(plan.skipped.length).toBe(21);
    expect(plan.skipped.some((s) => s.kind === "gate")).toBe(true);
    expect(plan.skipped.some((s) => s.kind === "busy")).toBe(true);
    expect(plan.skipByKind.gate! + plan.skipByKind.busy!).toBe(21);
    // 全员只入一队，不重复
    const allIds = plan.dispatch.flatMap((e) => e.memberIds);
    expect(new Set(allIds).size).toBe(allIds.length);
    // 首个（门槛最高）地点与当前空档下「推荐阵容」一致；后续地点在手动逐地派遣后逐队一致（见下）
    expect(recommendedLilianLineup(data, deps, plan.dispatch[0]!.lilianId)).toEqual(plan.dispatch[0]!.memberIds);

    // 批处理不耗 RNG（用会抛错的 rng 做守卫）
    expect(() => dispatchRecommendedBatchLilian(data, { config: defaultGameConfig, rng: { next: () => { throw new Error("不应耗 RNG"); } } })).not.toThrow();
    // 派完后所有队伍行 day/pos 正确：days = 表 day，pos 与 memberIds 对齐
    const st = ensureLilianState(data);
    for (const e of plan.dispatch) {
      const row = lilianRows.find((r) => Number(r.id) === e.lilianId)!;
      const run = st.objs[String(e.lilianId)]!;
      expect(run.days).toBe(num(row.day));
      expect(run.finish).toBe(0);
      expect(run.pos.filter((x) => x > 0)).toEqual(e.memberIds);
      expect(run.pos.slice(0, e.memberIds.length)).toEqual(e.memberIds);
    }

    // 逐地手动「推荐阵容→派遣」克隆对照：结果与一键派满整档逐字段一致
    const manual = JSON.parse(JSON.stringify(before)) as SaveData;
    for (const e of plan.dispatch) {
      const lineup = recommendedLilianLineup(manual, deps, e.lilianId);
      expect(lineup).toEqual(e.memberIds);
      expect(dispatchLilian(manual, defaultGameConfig, e.lilianId, lineup).ok).toBe(true);
    }
    expect(manual).toEqual(JSON.parse(JSON.stringify(data)) as SaveData);
    // 再点一次一键派满：全部跳过、不改档
    const againData = JSON.parse(JSON.stringify(data)) as SaveData;
    const again = dispatchRecommendedBatchLilian(againData, deps);
    expect(again.ok).toBe(false);
    expect(again.dispatched).toEqual([]);
    expect(again.text).toContain("暂无可一键派满");
    expect(JSON.parse(JSON.stringify(againData))).toEqual(JSON.parse(JSON.stringify(data)));
  });

  it("在途/待结算地点跳过不覆盖，在途成员不被侵占；达标者全在队时按无空闲跳过", () => {
    const data = newSave();
    const a = strongMember(data, "甲", 10, 500);
    const b = strongMember(data, "乙", 10, 400);
    const c = strongMember(data, "丙", 10, 300);
    // 20001 在途（甲）；20002 已归来待结算（乙）
    expect(dispatchLilian(data, defaultGameConfig, 20001, [a]).ok).toBe(true);
    expect(dispatchLilian(data, defaultGameConfig, 20002, [b]).ok).toBe(true);
    const st = ensureLilianState(data);
    st.objs["20002"]!.days = 0;
    const deps = { config: defaultGameConfig, rng: seqRandom([0.5]) };
    // 待结算地点不可再派（否则会覆盖丢奖励）
    expect(dispatchBlockReason(data, defaultGameConfig, 20002, [c])).toContain("待结算");
    expect(recommendedLilianLineup(data, deps, 20002)).toEqual([]);

    const plan = planBatchLilian(data, deps);
    expect(plan.dispatch.map((e) => e.lilianId)).toEqual([20003]);
    expect(plan.dispatch[0]!.memberIds).toEqual([c]);
    expect(plan.skipped.find((s) => s.lilianId === 20001)?.kind).toBe("active");
    expect(plan.skipped.find((s) => s.lilianId === 20002)?.kind).toBe("returned");
    const res = dispatchRecommendedBatchLilian(data, deps);
    expect(res.ok).toBe(true);
    expect(res.text).toContain("跳过");
    // 原在途/待结算队伍原样保留，未被覆盖
    expect(ensureLilianState(data).objs["20001"]!.days).toBe(120);
    expect(ensureLilianState(data).objs["20002"]!.days).toBe(0);
    expect(ensureLilianState(data).objs["20002"]!.finish).toBe(0);
    expect(ensureLilianState(data).objs["20003"]!.pos.filter((x) => x > 0)).toEqual([c]);
    // 所有队伍成员无重复且不侵占在途者
    const all = Object.values(ensureLilianState(data).objs).flatMap((r) => r.pos.filter((x) => x > 0));
    expect(all.sort((x, y) => x - y)).toEqual([a, b, c]);

    // 若达标者全部已在队中（丙未加入前），可派地按 busy 跳过且不派任何人
    const data2 = newSave();
    const d1 = strongMember(data2, "丁", 10, 500);
    const d2 = strongMember(data2, "戊", 10, 400);
    expect(dispatchLilian(data2, defaultGameConfig, 20001, [d1]).ok).toBe(true);
    expect(dispatchLilian(data2, defaultGameConfig, 20002, [d2]).ok).toBe(true);
    ensureLilianState(data2).objs["20002"]!.days = 0;
    const plan2 = planBatchLilian(data2, deps);
    expect(plan2.dispatch).toEqual([]);
    expect(plan2.skipped.find((s) => s.lilianId === 20003)?.kind).toBe("busy");
    const res2 = dispatchRecommendedBatchLilian(data2, deps);
    expect(res2.ok).toBe(false);
    expect(res2.text).toContain("无空闲族人");
  });

  it("结算并再派：结算全部归来队伍后再派，returned 归零、新队伍 day/成员正确且与手动同 RNG 等价", () => {
    const data = newSave();
    const a = strongMember(data, "甲", 10, 600);
    const b = strongMember(data, "乙", 10, 500);
    const c = strongMember(data, "丙", 10, 400);
    const d = strongMember(data, "丁", 10, 300);
    const e = strongMember(data, "戊", 10, 200);
    // 20002 在途（甲）；20001 待结算（乙、丙）；20003 待结算（丁）
    expect(dispatchLilian(data, defaultGameConfig, 20002, [a]).ok).toBe(true);
    expect(dispatchLilian(data, defaultGameConfig, 20001, [b, c]).ok).toBe(true);
    expect(dispatchLilian(data, defaultGameConfig, 20003, [d]).ok).toBe(true);
    const st = ensureLilianState(data);
    st.objs["20001"]!.days = 0;
    st.objs["20003"]!.days = 0;
    // 戊空闲
    const deps = { config: defaultGameConfig, rng: createSeededRandom(4242) };
    const manual = JSON.parse(JSON.stringify(data)) as SaveData;
    const manualDeps = { config: defaultGameConfig, rng: createSeededRandom(4242) };
    expect(e).toBeGreaterThan(0);

    const preview = planBatchLilian(data, deps, { assumeSettledReturned: true });
    // 预览：在途 20002 仍跳过；待结算 20001/20003 空出；高门槛 20003(门槛10) 先挑最强，再 20001(门槛5)
    expect(preview.skipped.find((s) => s.lilianId === 20002)?.kind).toBe("active");
    expect(preview.skipped.some((s) => s.lilianId === 20001)).toBe(false);
    expect(preview.dispatch.map((x) => x.lilianId)).toEqual([20003, 20001]);
    expect(preview.dispatch[0]!.memberIds).toEqual([b, c, d]); // 乙500/丙400/丁300
    expect(preview.dispatch[1]!.memberIds).toEqual([e]);       // 戊200 剩给 20001

    const res = settleAndRedispatchLilian(data, deps);
    expect(res.ok).toBe(true);
    expect(res.settledCount).toBe(2);
    expect(res.returnedLeft).toBe(0);
    expect(returnedRuns(data).length).toBe(0);
    expect(res.dispatched).toEqual(preview.dispatch);
    expect(res.memberTotal).toBe(4);
    expect(res.text).toContain("历练队已归来并再出发");
    expect(res.details.length).toBe(4); // 2 条归来结算 + 2 条再派地点明细
    expect(res.details.filter((x) => x.includes("归来")).length).toBe(2);
    expect(res.details.filter((x) => x.startsWith("再派「")).length).toBe(2);
    // 新 run：days 取表 day，成员正确；在途 20002 原样不动
    const stAfter = ensureLilianState(data);
    for (const entry of res.dispatched) {
      const row = lilianRows.find((r) => Number(r.id) === entry.lilianId)!;
      const run = stAfter.objs[String(entry.lilianId)]!;
      expect(run.days).toBe(num(row.day));
      expect(run.finish).toBe(0);
      expect(run.pos.filter((x) => x > 0)).toEqual(entry.memberIds);
    }
    expect(stAfter.objs["20002"]!.pos.filter((x) => x > 0)).toEqual([a]);
    expect(stAfter.objs["20002"]!.days).toBe(120);
    // 天资已入账（每人 +add_flair）
    for (const id of [b, c, d]) {
      expect(num(getRole1(data, id)!.tianz)).toBeGreaterThan(0);
    }

    // 逐地手动对照：同 seed rng 按 id 升序逐队结算，再按预览顺序逐地推荐+派遣 → 整档一致
    const manualSettled: string[] = [];
    for (const id of [20001, 20003]) {
      const r = settleLilian(manual, manualDeps, id);
      expect(r.ok).toBe(true);
      manualSettled.push(r.text);
    }
    expect(manualSettled).toEqual(res.settled.map((x) => x.text));
    for (const entry of preview.dispatch) {
      expect(recommendedLilianLineup(manual, manualDeps, entry.lilianId)).toEqual(entry.memberIds);
      expect(dispatchLilian(manual, defaultGameConfig, entry.lilianId, entry.memberIds).ok).toBe(true);
    }
    expect(JSON.parse(JSON.stringify(data))).toEqual(JSON.parse(JSON.stringify(manual)));

    // 无待结算队伍时明确失败且不改档
    const emptyData = newSave();
    strongMember(emptyData, "孤", 10, 100);
    const snapshot = JSON.stringify(emptyData);
    const none = settleAndRedispatchLilian(emptyData, deps);
    expect(none.ok).toBe(false);
    expect(none.text).toContain("没有归来待结算");
    expect(JSON.stringify(emptyData)).toBe(snapshot);
  });

  it("窗口渲染批量区：预览写明将派人数，待结算时出「结算并再派（N 支）」，无待办时给禁用原因", () => {
    const data = newSave();
    const a = strongMember(data, "甲", 10, 600);
    const b = strongMember(data, "乙", 10, 500);
    expect(dispatchLilian(data, defaultGameConfig, 20001, [a]).ok).toBe(true);
    ensureLilianState(data).objs["20001"]!.days = 0;
    const ctx = {
      data, mutate: (fn: () => void) => fn(), close: () => {}, open: () => {},
      payload: undefined, refresh: () => {},
    };
    const deps = { config: defaultGameConfig, rng: createSeededRandom(20261213) };
    const html = renderToString(createElement(LilianWindowView, { ctx, deps }));
    expect(html).toContain('data-testid="lilian-batch"');
    expect(html).toContain('data-testid="lilian-batch-preview"');
    expect(html).toContain('data-testid="lilian-batch-preview-dispatch"');
    expect(html).toContain("将派 1 人");
    expect(html).toContain("结算并再派（1 支）");
    expect(html).toContain("推演点 +");
    expect(html).toContain('data-testid="lilian-batch-dispatch"');
    expect(b).toBeGreaterThan(0);

    // 空档：两个按钮禁用并显示原因
    const empty = newSave();
    const emptyCtx = { ...ctx, data: empty };
    const emptyHtml = renderToString(createElement(LilianWindowView, { ctx: emptyCtx, deps }));
    expect(emptyHtml).toContain("暂无归来待结算的队伍。");
    expect(emptyHtml).toContain("暂无可一键派满的历练地");
    expect(emptyHtml).toContain('data-testid="lilian-batch-settle-redispatch-reason"');
    expect(emptyHtml).toContain('data-testid="lilian-batch-dispatch-reason"');
  });
});

void randInt;
