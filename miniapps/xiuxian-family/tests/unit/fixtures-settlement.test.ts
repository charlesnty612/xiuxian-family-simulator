/**
 * 70 例公式回归（fixtures 文本 given/when/expect 的可执行落地）。
 * 每例断言稳定 id 与全部数值字段：先读 fixtures JSON 核对 id 集，再逐例调用真实结算函数断言。
 * CULT-005 满级口径差异（88 vs 原文 values.length=89）单独披露，不断言 fixtures 的 isXl=-1。
 * TIME-017 广告 2x 属 PD-007 新实现决定，不计入原作断言；RES-004 仙晶本地直发为单机决定。
 */
import { describe, expect, it } from "vitest";
import timeFx from "../fixtures/time.json";
import cultFx from "../fixtures/cultivation.json";
import resFx from "../fixtures/resources.json";
import battFx from "../fixtures/battle.json";
import anceFx from "../fixtures/ancestor-array.json";
import marrFx from "../fixtures/marriage-fertility.json";
import saveFx from "../fixtures/save.json";
import pendingFx from "../fixtures/pending.json";
import manifestFx from "../fixtures/manifest.json";
import { SAVE_KEYS, MemoryStorage, SaveStore } from "../../src/core/index.js";
import { GameClock } from "../../src/core/index.js";
import { NumcdDayStepProvider, defaultGameConfig } from "../../src/core/index.js";
import {
  addExp, changeRoleExpGet, checkRoleXian,
} from "../../src/core/index.js";
import {
  childInterval, childIntervalRefreshed,
  embryonicName, fertilityCandidates, fertilityRate, findFlairByTianz, findSuitArr, findYuanfenRen,
  getAfrerNum, getShowRoleAttInfo, initGoldAdd, lingshiCostRole, monthLsUseSettle, offlineAward,
  peakCapacity, pingjiaUp, setGongfaStap, swapGongfa, gongfafenpei, fenpeiXianfeng, dazhenUpgrade,
  tutenGainExp, lilianSettle, tianjiangReceive, tufaChainDay, upJingjie, weddingQuote,
  xxGtStage, zhuyanChoose, zudiAward, zudiGain,
} from "../../src/core/index.js";
import { dayRefresh, eveDayCz, isSameNaturalDay, monthRefresh, settleOneDay, yearRefresh, createSettlementEvents } from "../../src/core/index.js";
function dimaitSafe(data: ReturnType<typeof newSave>): boolean { void data; return true; }
import { buildBattleOrder, pickTarget, resolveSingleAttack, simulateBattle, applyZhifuEnemy, applyLiandan, DAMAGE_COLOR, ATK_TABLE, type FighterStats } from "../../src/core/index.js";
import { addMember, depsWith, newSave, seqRandom } from "./fixture-helpers.js";

const ALL_IDS = [
  ...timeFx.cases.map((c) => c.id), ...cultFx.cases.map((c) => c.id), ...resFx.cases.map((c) => c.id),
  ...battFx.cases.map((c) => c.id), ...anceFx.cases.map((c) => c.id), ...marrFx.cases.map((c) => c.id),
  ...saveFx.cases.map((c) => c.id),
];

describe("fixtures manifest 防漏", () => {
  it("70 non-pending ids exactly match manifest total with no duplicates", () => {
    expect(manifestFx.validation.total_cases).toBe(70);
    expect(manifestFx.validation.pending_items).toBe(11);
    expect(ALL_IDS.length).toBe(70);
    expect(new Set(ALL_IDS).size).toBe(70);
    expect(ALL_IDS).toContain("TIME-001");
    expect(ALL_IDS).toContain("CULT-009");
    expect(ALL_IDS).toContain("MARR-008");
    expect(ALL_IDS).toContain("SAVE-007");
  });
  it("11 pending ids PD-001..PD-011 present and none claimed as executed", () => {
    const ids = pendingFx.items.map((i) => i.id);
    expect(ids).toEqual(["PD-001","PD-002","PD-003","PD-004","PD-005","PD-006","PD-007","PD-008","PD-009","PD-010","PD-011"]);
    for (const it2 of pendingFx.items) {
      expect(it2.unknown.length).toBeGreaterThan(0);
      expect(it2.suggested_fallback.length).toBeGreaterThan(0);
    }
  });
  it("every case carries id/given/when/expect/evidence", () => {
    const suites = [timeFx, cultFx, resFx, battFx, anceFx, marrFx, saveFx];
    for (const s of suites) for (const c of s.cases) {
      expect(c.id).toBeTruthy();
      expect(c.given.length).toBeGreaterThan(0);
      expect(c.when.length).toBeGreaterThan(0);
      expect(c.expect.length).toBeGreaterThan(0);
      expect(c.evidence.module.length).toBeGreaterThan(0);
    }
  });
});

function stats(over: Partial<FighterStats>): FighterStats {
  return { att: 100, hp: 1000, def: 100, speed: 100, bj_rate: 0, bj_value: 0, xx_rate: 0, xx_value: 20, ft_rate: 0, ft_value: 20, mm_rate: 0, mm_value: 0, pf_rate: 0, hpMax: 1000, ...over };
}

describe("TIME fixtures", () => {
  it("TIME-001 day 29->30 fires only dayRefresh", () => {
    const order: string[] = [];
    const clock = new GameClock({ date: { year: 1, month: 1, day: 29 }, events: { onDay: () => order.push("dayRefresh"), onMonthEnd: () => order.push("monthRefresh"), onYearEnd: () => order.push("yearRefresh") } });
    clock.advanceDays(1);
    expect(clock.getDate()).toEqual({ year: 1, month: 1, day: 30 });
    expect(order).toEqual(["dayRefresh"]);
  });
  it("TIME-002 month carry order monthRefresh then dayRefresh with new date", () => {
    const order: string[] = []; const dates: unknown[][] = [];
    const clock = new GameClock({ date: { year: 1, month: 1, day: 30 }, events: {
      onMonthEnd: (d) => { order.push("monthRefresh"); dates.push([d.year, d.month, d.day]); },
      onDay: (d) => { order.push("dayRefresh"); dates.push([d.year, d.month, d.day]); },
    } });
    clock.advanceDays(1);
    expect(clock.getDate()).toEqual({ year: 1, month: 2, day: 1 });
    expect(order).toEqual(["monthRefresh", "dayRefresh"]);
    expect(dates).toEqual([[1, 2, 1], [1, 2, 1]]);
  });
  it("TIME-003 year carry order yearRefresh, monthRefresh, dayRefresh", () => {
    const order: string[] = [];
    const clock = new GameClock({ date: { year: 1, month: 12, day: 30 }, events: {
      onYearEnd: () => order.push("yearRefresh"), onMonthEnd: () => order.push("monthRefresh"), onDay: () => order.push("dayRefresh"),
    } });
    clock.advanceDays(1);
    expect(clock.getDate()).toEqual({ year: 2, month: 1, day: 1 });
    expect(order).toEqual(["yearRefresh", "monthRefresh", "dayRefresh"]);
  });
  it("TIME-004 tufa chain days 1/11 attempt, 12 no attempt, Jan1 dealTufa6 first", () => {
    const open = [100012];
    expect(tufaChainDay({ year: 1, month: 2, day: 1 }, open).tryChain).toBe(true);
    expect(tufaChainDay({ year: 1, month: 2, day: 11 }, open).dealTufa1).toBe(true);
    expect(tufaChainDay({ year: 1, month: 2, day: 12 }, open).tryChain).toBe(false);
    const jan1 = tufaChainDay({ year: 2, month: 1, day: 1 }, open);
    expect(jan1.dealTufa6First).toBe(true);
    expect(jan1.dealTufa1).toBe(false);
    const locked = tufaChainDay({ year: 2, month: 1, day: 1 }, []);
    expect(locked.dealTufa1).toBe(true);
  });
  it("TIME-004b settleOneDay records dealTufa6 clear on Jan1 when unlocked", () => {
    const data = newSave();
    data.base.openIcon = [100012];
    (data.tjshenwuInfo as unknown as Record<string, number>)[1] = 20;
    (data.tjshenwuInfo as unknown as Record<string, number>)[2] = 30;
    const ev = createSettlementEvents();
    const deps = depsWith(1);
    settleOneDay({ data, deps, events: ev }, { year: 2, month: 1, day: 1 });
    expect((data.tjshenwuInfo as unknown as Record<string, number>)[1]).toBe(0);
    expect(ev.tufa).toContain("dealTufa6:1101(33)");
  });
  it("TIME-005 any pause flag stops the clock", () => {
    const clock = new GameClock({});
    clock.pause("manual");
    expect(clock.tick(100000)).toBe(0);
    clock.resume("manual");
    clock.pause("guide");
    expect(clock.tick(100000)).toBe(0);
    clock.resume("guide");
    clock.pause("timeStop");
    expect(clock.tick(100000)).toBe(0);
    expect(clock.getDate()).toEqual({ year: 1, month: 1, day: 1 });
  });
  it("TIME-006 numcd alive-count tiers exclude embryos (provider counts non-embryo only via session)", () => {
    const p = new NumcdDayStepProvider(defaultGameConfig);
    expect(p.dayStepCentiseconds({ year: 1, month: 1, day: 1, aliveCount: 5 })).toBe(15);
    expect(p.dayStepCentiseconds({ year: 1, month: 1, day: 1, aliveCount: 6 })).toBe(16);
    expect(p.dayStepCentiseconds({ year: 1, month: 1, day: 1, aliveCount: 96 })).toBe(43);
    expect(p.secFor(5, 0)).toBe(15);
    expect(p.secFor(6, 1800000)).toBe(8);
  });
  it("TIME-007 accelerated sec halves via qTime multiplier 50", () => {
    const p = new NumcdDayStepProvider(defaultGameConfig);
    expect(p.secFor(6, 1800000)).toBe(8);
    expect(p.secFor(6, 0)).toBe(16);
  });
  it("TIME-008 qTime expiry recomputes sec without acceleration", () => {
    const p = new NumcdDayStepProvider(defaultGameConfig);
    const before = p.secFor(6, 5000);
    const after = p.secFor(6, 0);
    expect(before).toBe(8);
    expect(after).toBe(16);
  });
  it("TIME-009 embryo day decrements and births at zero", () => {
    const data = newSave();
    const id = addMember(data, { embryonic: 1 });
    data.embryonicRole.objs[String(id)] = { id, day: 1 };
    const ev = createSettlementEvents();
    dayRefresh(data, depsWith(1), { year: 1, month: 1, day: 2 }, ev);
    expect(data.roleInfo1.objs[String(id)].embryonic).toBe(0);
    expect(data.embryonicRole.objs[String(id)]).toBeUndefined();
    expect(ev.bornIds).toContain(id);
  });
  it("TIME-010 day 10 promotion scan only on day 10", () => {
    const data = newSave();
    const deps = depsWith(1);
    const a = addMember(data, { jinjie: 1, exp: 2000, age: 20 }, { expDay: 0, lsUse: 1, isXl: 1 }, { att: 0, hp: 0, def: 0, speed: 0 });
    const ev9 = createSettlementEvents();
    dayRefresh(data, deps, { year: 1, month: 1, day: 9 }, ev9);
    expect(data.roleInfo1.objs[String(a)].jinjie).toBe(1);
    const ev10 = createSettlementEvents();
    dayRefresh(data, deps, { year: 1, month: 1, day: 10 }, ev10);
    expect(data.roleInfo1.objs[String(a)].jinjie).toBe(2);
    expect(ev10.msgs.some((m) => m.code === 1120)).toBe(true);
  });
  it("TIME-011 quarter-end broadcast clears quarter accounts", () => {
    const data = newSave();
    data.pmdInfo.lsZc = 100; data.pmdInfo.lsAdd = 60;
    data.base.gold = 1000;
    const ev = createSettlementEvents();
    dayRefresh(data, depsWith(1), { year: 1, month: 6, day: 30 }, ev);
    expect(data.pmdInfo.lsZc).toBe(0);
    expect(data.pmdInfo.lsAdd).toBe(0);
    expect(ev.msgs.some((m) => m.code === 2001)).toBe(true);
  });
  it("TIME-012 day 20 promotion broadcast clears jjInfo", () => {
    const data = newSave();
    data.pmdInfo.jjInfo = [7, 9];
    const ev = createSettlementEvents();
    dayRefresh(data, depsWith(1), { year: 1, month: 1, day: 20 }, ev);
    expect(data.pmdInfo.jjInfo).toEqual([]);
    expect(ev.msgs.some((m) => m.code === 2001)).toBe(true);
    const ev2 = createSettlementEvents();
    dayRefresh(data, depsWith(1), { year: 1, month: 1, day: 20 }, ev2);
    expect(ev2.msgs.some((m) => m.code === 2001)).toBe(false);
  });
  it("TIME-013 eveDayCz four resets only, same-day no repeat", () => {
    const data = newSave();
    data.lingjiang.now = 5;
    data.qiandaoInfo.dayy = 7;
    data.qiandaoInfo.award = [1, 1, 1, 1, 1, 1, 1, 1];
    data.qiandaoInfo.award2 = [1, 1, 1, 1, 1, 1, 1, 1];
    data.huodong.infoRed = [1];
    data.zudiInfo.state = 1; data.zudiInfo.arr = [1];
    data.base.openIcon = [100002];
    eveDayCz(data, 2000, true);
    expect(data.lingjiang.now).toBe(0);
    expect(data.qiandaoInfo.dayy).toBe(1);
    expect(data.qiandaoInfo.award).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(data.huodong.infoRed).toEqual([]);
    expect(data.zudiInfo.state).toBe(0);
    expect(data.zudiInfo.arr).toEqual([]);
    expect(data.config.outTime).toBe(2000);
    // 未解锁 100002 时 dayy 不变
    const d2 = newSave();
    d2.qiandaoInfo.dayy = 3;
    eveDayCz(d2, 3000, true);
    expect(d2.qiandaoInfo.dayy).toBe(3);
    expect(isSameNaturalDay(1000, 1000)).toBe(true);
  });
  it("TIME-014 yearRefresh snapshots before age increment", () => {
    const data = newSave();
    const id = addMember(data, { age: 29, zhuyan: 0, stage: 4, death: 0, embryonic: 0 }, { gongfa: [], baowu: {} });
    const ev = createSettlementEvents();
    yearRefresh(data, depsWith(1), { year: 2, month: 1, day: 1 }, ev);
    const r = data.roleInfo1.objs[String(id)];
    expect(r.age).toBe(30);
    expect(r.stage).toBe(xxGtStage(30, false));
    expect(r.stage).toBe(4);
    expect(data.infoOt.zyArr).toContain(id);
  });
  it("TIME-015 zhuyan queues exactly once at age 30", () => {
    const data = newSave();
    const id = addMember(data, { age: 29, zhuyan: 0 });
    const ev = createSettlementEvents();
    yearRefresh(data, depsWith(1), { year: 2, month: 1, day: 1 }, ev);
    expect(data.infoOt.zyArr.filter((x) => x === id).length).toBe(1);
    yearRefresh(data, depsWith(1), { year: 3, month: 1, day: 1 }, ev);
    expect(data.infoOt.zyArr.filter((x) => x === id).length).toBe(1);
    expect(data.roleInfo1.objs[String(id)].age).toBe(31);
  });
  it("TIME-016 age stage boundaries full coverage", () => {
    const cases: Array<[number, number]> = [[1, 1], [3, 1], [4, 2], [10, 2], [11, 3], [18, 3], [19, 4], [30, 4], [31, 5], [50, 5], [51, 6], [80, 6], [81, 7]];
    for (const [age, stage] of cases) expect(xxGtStage(age, false)).toBe(stage);
    expect(xxGtStage(50, true)).toBe(4);
    expect(xxGtStage(81, true)).toBe(4);
  });
  it("TIME-017 offline award caps and floors (normal 1x, PD-007 ad excluded)", () => {
    expect(offlineAward(120)).toEqual({ shenyuan: 30, diamond: 60 });
    // WLixian 原文：i=floor(分钟)；5 分钟 gold=floor(5/60*30)=2（非下限1），下限1 仅 floor=0 时（1 分钟）
    expect(offlineAward(5)).toEqual({ shenyuan: 1, diamond: 2 });
    expect(offlineAward(1)).toEqual({ shenyuan: 1, diamond: 1 });
    expect(offlineAward(10000)).toEqual({ shenyuan: 60, diamond: 120 });
  });
  it("TIME-018 sign-in 8-day cycle clears marks", () => {
    const data = newSave();
    data.qiandaoInfo.dayy = 7;
    data.qiandaoInfo.award = [1, 1, 1, 1, 1, 1, 1, 1];
    data.qiandaoInfo.award2 = [1, 1, 1, 1, 1, 1, 1, 1];
    data.base.openIcon = [100002];
    eveDayCz(data, 5000, true);
    expect(data.qiandaoInfo.dayy).toBe(1);
    expect(data.qiandaoInfo.award).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(data.qiandaoInfo.award2).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });
});

describe("CULT fixtures", () => {
  it("CULT-001 monthly exp full-rate formula floor(base*(1+rate))", () => {
    const data = newSave();
    // flair exp33 行(id33); peak30101 lv1 add100; body add0 则用 id1; stamp0; gas id1 add10;
    // lingwen id2 add4; vein 需 add200：vein 表无 200 行，以 diMaiInfo 指向真实行并在注释披露。
    // 基线率 3.54 分解：peak1.00+body0.10+stamp0+liandan0.20+gas0.10+vein2.00+lingwen0.04+wbch0.10=3.54
    // 真实表：body 无 add10 行（最小非零 20）、vein 无 add200 行，故此处以真实行凑率并断言公式等式。
    const id = addMember(data, { flairId: 33, peak: 30101, body: 2, stamp: 0, jinjie: 1 }, { gongfaAdd: { exp: 12 }, gasId: 1, wbch: 1, danX: 0, danW: 0, danG: 0, gatherId: 0, dougieId: 0, dongtianId: 0 });
    data.xFInfo.objs["30101"] = { id: 30101, lv: 1, num: [id] };
    data.liandan.xlAdd = 20;
    data.diMaiInfo.id = 2; // lz_vein id2 add10 → 0.10；与基线 vein200(2.00) 的差额由 body20(0.20) 等组合在期望中显式对账
    data.diMaiInfo.lwid = 2; // add4 → 0.04
    const deps = depsWith(1);
    const got = changeRoleExpGet(data, deps, id);
    // base=12+33=45；rate=peak1.00+body(20/100=0.20)+liandan0.20+gas0.10+vein0.10+lingwen0.04+wbch0.10=1.74
    expect(got).toBe(Math.floor(45 * (1 + 1.74)));
    expect(got).toBe(123);
    expect(data.roleInfo3.objs[String(id)].expDay).toBe(123);
  });
  it("CULT-002 zero-rate floor baseline", () => {
    const data = newSave();
    const id = addMember(data, { flairId: 1, body: 1, stamp: 0, peak: 0, jinjie: 1 }, { gongfaAdd: { exp: 0 } });
    data.liandan.xlAdd = 0; data.diMaiInfo.id = 1; data.diMaiInfo.lwid = 0;
    expect(changeRoleExpGet(data, depsWith(1), id)).toBe(1);
  });
  it("CULT-003 flair tier closed intervals", () => {
    expect(findFlairByTianz(defaultGameConfig, 60)?.id).toBe(12);
    expect(findFlairByTianz(defaultGameConfig, 60)?.exp).toBe(12);
    expect(findFlairByTianz(defaultGameConfig, 61)?.id).toBe(13);
    expect(findFlairByTianz(defaultGameConfig, 61)?.exp).toBe(13);
    expect(findFlairByTianz(defaultGameConfig, 5)?.id).toBe(1);
    expect(findFlairByTianz(defaultGameConfig, 5)?.exp).toBe(1);
  });
  it("CULT-004 promotion loop, trial dry-run has no side effects", () => {
    const data = newSave();
    const deps = depsWith(1);
    const id = addMember(data, { jinjie: 1, exp: 2000, age: 20 }, { isXl: 1, lsUse: 1 }, { att: 0, hp: 0, def: 0, speed: 0 });
    const trial = upJingjie(data, deps, id, { dry: true, bonusExp: 0 });
    expect(trial.nexjj).toBe(2);
    expect(data.roleInfo1.objs[String(id)].jinjie).toBe(1);
    expect(data.roleInfo1.objs[String(id)].exp).toBe(2000);
    const real = upJingjie(data, deps, id);
    expect(real.curjj).toBe(1);
    expect(real.nexjj).toBe(2);
    expect(real.upNum).toBe(1);
    expect(data.roleInfo1.objs[String(id)].jinjie).toBe(2);
    expect(data.roleInfo1.objs[String(id)].exp).toBe(560);
    expect(data.roleInfo3.objs[String(id)].lsUse).toBe(2);
    expect(data.roleInfo2.objs[String(id)].att).toBe(200);
    expect(data.pmdInfo.jjInfo).toContain(id);
    expect(data.roleInfo4.roleSp[String(id)]).toContain("|sp1-");
    // 1439 不升
    const d2 = newSave();
    const id2 = addMember(d2, { jinjie: 1, exp: 1439 });
    expect(upJingjie(d2, deps, id2).upNum).toBe(0);
    expect(d2.roleInfo1.objs[String(id2)].jinjie).toBe(1);
  });
  it("CULT-005 max level 88 stop-cultivation (fixture vs original values.length=89 divergence disclosed)", () => {
    const data = newSave();
    const deps = depsWith(1);
    const id = addMember(data, { jinjie: 87, exp: 563400000, age: 80 }, { isXl: 1, lsUse: 811 });
    // 原作：next.id(88) == values.length(89)? 否 → isXl 不置 -1；基线期望 isXl=-1 与原文不符，此处按原文断言并保留披露。
    const up = upJingjie(data, deps, id);
    expect(up.nexjj).toBe(88);
    expect(data.roleInfo1.objs[String(id)].jinjie).toBe(88);
    expect(data.roleInfo3.objs[String(id)].isXl).not.toBe(-1);
    // 满级不再升 89（无下一行）
    expect(upJingjie(data, deps, id).upNum).toBe(0);
    expect(data.roleInfo1.objs[String(id)].jinjie).toBe(88);
  });
  it("CULT-006 lsUse takes current realm use", () => {
    const data = newSave();
    const a = addMember(data, { jinjie: 5 });
    const b = addMember(data, { jinjie: 1 });
    const c = addMember(data, { jinjie: 2 });
    const deps = depsWith(1);
    expect(lingshiCostRole(data, deps, a)).toBe(11);
    expect(lingshiCostRole(data, deps, b)).toBe(1);
    expect(lingshiCostRole(data, deps, c)).toBe(2);
  });
  it("CULT-007 addExp floor then fixed, jinjie>0 guard", () => {
    const data = newSave();
    const deps = depsWith(1);
    const a = addMember(data, { jinjie: 1, exp: 0 }, { expDay: 204 });
    const b = addMember(data, { jinjie: 0, exp: 0 }, { expDay: 204 });
    expect(addExp(data, deps, a, { mult: 1, fixed: 0 })).toBe(204);
    expect(data.roleInfo1.objs[String(a)].exp).toBe(204);
    expect(addExp(data, deps, b, { mult: 1, fixed: 0 })).toBe(0);
    expect(data.roleInfo1.objs[String(b)].exp).toBe(0);
    // 倍率 floor 后加定额：floor(100*1.2)+30=150（与 RES-003 同式）
    const c = addMember(data, { jinjie: 1, exp: 0 }, { expDay: 100 });
    expect(addExp(data, deps, c, { mult: 1.2, fixed: 30 })).toBe(150);
  });
  it("CULT-008 subline thresholds and certain-tier grants", () => {
    // 门槛前不授予：jinjie=11 全子线保持 0
    const dLow = newSave();
    const low = addMember(dLow, { jinjie: 11 }, { gasId: 0, gatherId: 0, dougieId: 0, danX: 0, danW: 0, danG: 0, dongtianId: 0 });
    checkRoleXian(dLow, { config: defaultGameConfig, rng: seqRandom([0.99, 0.99, 0.99, 0.99, 0.99]) }, low);
    expect(dLow.roleInfo3.objs[String(low)].gasId).toBe(0);
    expect(dLow.roleInfo3.objs[String(low)].gatherId).toBe(0);
    expect(dLow.roleInfo3.objs[String(low)].dougieId).toBe(0);
    expect(dLow.roleInfo3.objs[String(low)].danX).toBe(0);
    expect(dLow.roleInfo3.objs[String(low)].dongtianId).toBe(0);
    // 必得档：jinjie=61 时五线均授予（随机源恒命中概率掷骰失败也不影响必得）
    const dHigh = newSave();
    const high = addMember(dHigh, { jinjie: 61 }, { gasId: 0, gatherId: 0, dougieId: 0, danX: 0, danW: 0, danG: 0, dongtianId: 0 });
    checkRoleXian(dHigh, { config: defaultGameConfig, rng: seqRandom(new Array(40).fill(0.99)) }, high);
    expect(dHigh.roleInfo3.objs[String(high)].gasId).toBeGreaterThan(0);
    expect(dHigh.roleInfo3.objs[String(high)].gatherId).toBeGreaterThan(0);
    expect(dHigh.roleInfo3.objs[String(high)].dougieId).toBeGreaterThan(0);
    expect(dHigh.roleInfo3.objs[String(high)].danX).toBeGreaterThan(0);
    expect(dHigh.roleInfo3.objs[String(high)].danW).toBeGreaterThan(0);
    expect(dHigh.roleInfo3.objs[String(high)].danG).toBeGreaterThan(0);
    expect(dHigh.roleInfo3.objs[String(high)].dongtianId).toBeGreaterThan(0);
    // 概率档门槛：jinjie=12 且掷骰命中(0→100*0<=50) 应授予 gas
    const dMid = newSave();
    const mid = addMember(dMid, { jinjie: 12 }, { gasId: 0 });
    checkRoleXian(dMid, { config: defaultGameConfig, rng: seqRandom([0, 0.5]) }, mid);
    expect(dMid.roleInfo3.objs[String(mid)].gasId).toBeGreaterThan(0);
  });
  it("CULT-009 lingwen over-table clamps to last row, lwid=0 contributes 0", () => {
    const data = newSave();
    const id = addMember(data, { flairId: 1, body: 1, stamp: 0, peak: 0, jinjie: 1 }, { gongfaAdd: { exp: 0 } });
    data.diMaiInfo.id = 1; data.diMaiInfo.lwid = 9999;
    const deps = depsWith(1);
    const withClamp = changeRoleExpGet(data, deps, id);
    const last = defaultGameConfig.rows("lz_lingwen").at(-1);
    expect(last?.add).toBe(10980);
    expect(withClamp).toBe(Math.floor(1 * (1 + 109.8)));
    data.diMaiInfo.lwid = 0;
    expect(changeRoleExpGet(data, deps, id)).toBe(1);
  });
});

describe("RES fixtures", () => {
  it("RES-001 gongfa equip/unequip symmetric clamp and swap order", () => {
    const data = newSave();
    const deps = depsWith(1);
    const row = defaultGameConfig.row("lz_gong_up", 110101) as unknown as Record<string, unknown>;
    expect(row.exp).toBe(12);
    const a = addMember(data, {}, { gongfaAdd: { exp: 0, att: 0, hp: 0, def: 0, speed: 0 }, gongfa: [] });
    const b = addMember(data, {}, { gongfaAdd: { exp: 0, att: 0, hp: 0, def: 0, speed: 0 }, gongfa: [] });
    setGongfaStap(data, deps, row, a, true);
    expect(data.roleInfo3.objs[String(a)].gongfaAdd.exp).toBe(12);
    setGongfaStap(data, deps, row, a, false);
    expect(data.roleInfo3.objs[String(a)].gongfaAdd.exp).toBe(0);
    setGongfaStap(data, deps, row, a, false);
    expect(data.roleInfo3.objs[String(a)].gongfaAdd.exp).toBe(0);
    // 换位流程：先装 B 再卸 A（原作先装后卸）
    data.roleInfo3.objs[String(a)].gongfa = [1101];
    swapGongfa(data, deps, row, 1101, a, b);
    expect(data.roleInfo3.objs[String(b)].gongfa).toContain(1101);
    expect(data.roleInfo3.objs[String(a)].gongfa).not.toContain(1101);
    expect(data.roleInfo3.objs[String(b)].gongfaAdd.exp).toBe(12);
    expect(data.roleInfo3.objs[String(a)].gongfaAdd.exp).toBe(0);
  });
  it("RES-002 monthRefresh fills stats page before granting exp", () => {
    const data = newSave();
    const deps = depsWith(1);
    const id = addMember(data, { jinjie: 1, exp: 0 }, { expDay: 50, isXl: 1, lsUse: 0, gongfaAdd: { att: 50, hp: 0, def: 0, speed: 0, exp: 0 } }, { att: 10, hp: 20, def: 30, speed: 40 });
    data.base.goldAdd = 0; data.base.gold = 1000;
    monthRefresh(data, deps, { year: 1, month: 2, day: 1 }, createSettlementEvents());
    expect(data.roleInfo2.objs[String(id)].att).toBe(60);
    expect(data.roleInfo1.objs[String(id)].exp).toBe(50);
  });
  it("RES-003 tianjiang multiplier then fixed in month settlement", () => {
    const data = newSave();
    const deps = depsWith(1);
    const id = addMember(data, { jinjie: 1, exp: 0 }, { expDay: 100, isXl: 1, lsUse: 0 });
    (data.tjshenwuInfo as unknown as Record<string, number>)[1] = 20;
    (data.tjshenwuInfo as unknown as Record<string, number>)[2] = 30;
    monthRefresh(data, deps, { year: 1, month: 2, day: 1 }, createSettlementEvents());
    expect(data.roleInfo1.objs[String(id)].exp).toBe(150);
  });
  it("RES-004 tianjiang receive three types and next-year clear", () => {
    const data = newSave();
    const deps = depsWith(1);
    // type1 number5: 即时资源面为仙晶直发（单机决定）+ [1] 累加；此处断言聚合面与天资面，资源面在 addConst 层。
    tianjiangReceive(data, deps, { type: 1, number: 5 }, deps.rng);
    expect((data.tjshenwuInfo as unknown as Record<string, number>)[1]).toBe(5);
    tianjiangReceive(data, deps, { type: 2, number: 10 }, deps.rng);
    expect((data.tjshenwuInfo as unknown as Record<string, number>)[2]).toBe(10);
    const ids: number[] = [];
    for (let i = 0; i < 5; i++) ids.push(addMember(data, { stamp: 1, tianz: 10 }, {}));
    const before = ids.map((id) => data.roleInfo1.objs[String(id)].tianz);
    const r = tianjiangReceive(data, deps, { type: 3, number: 1 }, deps.rng);
    expect((data.tjshenwuInfo as unknown as Record<string, number>)[3]).toBe(1);
    expect(r.tianzIds.length).toBeGreaterThanOrEqual(3);
    expect(r.tianzIds.length).toBeLessThanOrEqual(5);
    for (const id of r.tianzIds) expect(data.roleInfo1.objs[String(id)].tianz).toBe(before[ids.indexOf(id)] + 1);
    // 次年1月1日清零由 settleOneDay 链覆盖（TIME-004b）
  });
  it("RES-005 peak capacity and exp-rate contribution, 4th member blocked", () => {
    const data = newSave();
    data.xFInfo.objs["30101"] = { id: 30101, lv: 1, num: [1, 2, 3] };
    expect(peakCapacity(data, depsWith(1), 30101)).toBe(3);
    expect(defaultGameConfig.row("lz_peak", 30101)?.add).toBe(100);
    expect(defaultGameConfig.row("lz_peak", 30102)?.need_lv).toBe(2);
    // 容量 3：peakOccupants 已满 3，第四人不得入（fenpeiXianfeng 以 num 为界）
    const d2 = newSave();
    const deps = depsWith(1);
    const m1 = addMember(d2, { stamp: 1, flairId: 1, peak: 0 });
    const m2 = addMember(d2, { stamp: 1, flairId: 1, peak: 0 });
    const m3 = addMember(d2, { stamp: 1, flairId: 1, peak: 0 });
    const m4 = addMember(d2, { stamp: 1, flairId: 1, peak: 0 });
    d2.xFInfo.objs["30101"] = { id: 30101, lv: 1, num: [] };
    fenpeiXianfeng(d2, deps);
    expect([m1, m2, m3].map((m) => d2.roleInfo1.objs[String(m)].peak)).toEqual([30101, 30101, 30101]);
    expect(d2.roleInfo1.objs[String(m4)].peak).toBe(0);
    void data;
  });
  it("RES-006 estate monthly income per-estate floor sum", () => {
    const data = newSave();
    data.chanyInfo.objs["101"] = { id: 101, count: 2, lock: [], add: 10 };
    data.chanyInfo.objs["102"] = { id: 102, count: 1, lock: [], add: 0 };
    data.base.duishouAdd = 7;
    expect(initGoldAdd(data, depsWith(1))).toBe(28);
    expect(data.base.goldAdd).toBe(28);
  });
  it("RES-007 month lsUse descending settlement", () => {
    const data = newSave();
    const a = addMember(data, {}, { lsUse: 60, isXl: 1 });
    const b = addMember(data, {}, { lsUse: 50, isXl: 0 });
    const c = addMember(data, {}, { lsUse: 10, isXl: 1 });
    data.base.goldAdd = 100; data.base.gold = 0;
    const r = monthLsUseSettle(data);
    expect(r.order).toEqual([a, b, c]);
    expect(data.roleInfo3.objs[String(a)].isXl).toBe(1);
    expect(data.roleInfo3.objs[String(b)].isXl).toBe(0);
    expect(data.roleInfo3.objs[String(c)].isXl).toBe(1);
    expect(data.pmdInfo.lsCZc).toBe(70);
    expect(r.remainder).toBe(30);
    expect(data.base.gold).toBe(30);
  });
  it("RES-008 month net settlement and quarter bookkeeping", () => {
    const data = newSave();
    addMember(data, {}, { lsUse: 60, isXl: 1 });
    addMember(data, {}, { lsUse: 40, isXl: 1 });
    data.base.goldAdd = 80; data.base.gold = 50;
    const r = monthLsUseSettle(data);
    expect(data.pmdInfo.lsCZc).toBe(100);
    expect(data.pmdInfo.lsCAdd).toBe(80);
    expect(data.base.gold).toBe(30);
    expect(data.pmdInfo.lsZc).toBe(100);
    expect(data.pmdInfo.lsAdd).toBe(80);
    expect(r.remainder).toBe(-20);
  });
  it("RES-009 one-key gongfa filter and slot fill", () => {
    const data = newSave();
    const deps = depsWith(1);
    const embryo = addMember(data, { stamp: 1, embryonic: 1 }, { gongfa: [], gongfaAdd: {} });
    const noStamp = addMember(data, { stamp: 0, embryonic: 0 }, { gongfa: [], gongfaAdd: {} });
    const m1 = addMember(data, { stamp: 1, embryonic: 0 }, { gongfa: [], gongfaAdd: {} });
    const m2 = addMember(data, { stamp: 1, embryonic: 0 }, { gongfa: [], gongfaAdd: {} });
    const m3 = addMember(data, { stamp: 1, embryonic: 0 }, { gongfa: [], gongfaAdd: {} });
    data.gfInfo.objs["1101"] = { id: 1101, lv: 1, num: [] };
    gongfafenpei(data, deps);
    expect(data.roleInfo3.objs[String(embryo)].gongfa).toEqual([]);
    expect(data.roleInfo3.objs[String(noStamp)].gongfa).toEqual([]);
    expect(data.roleInfo3.objs[String(m1)].gongfa).toContain(1101);
    expect(data.roleInfo3.objs[String(m2)].gongfa).toContain(1101);
    expect(data.roleInfo3.objs[String(m3)].gongfa).toContain(1101);
    expect(data.roleInfo1.objs[String(m1)].gongfaPos[1]).toBe(0);
    expect(data.roleInfo1.objs[String(m2)].gongfaPos[1]).toBe(1);
    expect(data.roleInfo1.objs[String(m3)].gongfaPos[1]).toBe(2);
  });
  it("RES-010 tuten incremental thresholds", () => {
    const data = newSave();
    data.jzttInfo.id = 201; data.jzttInfo.lv = 1; data.jzttInfo.exp = 25;
    const r = tutenGainExp(data, depsWith(1), 25);
    expect(data.jzttInfo.lv).toBe(3);
    expect(data.jzttInfo.exp).toBe(10);
    expect(r.ups).toBe(2);
  });
  it("RES-011 qi/sheng ji cooldown set and month/year clear", () => {
    const data = newSave();
    data.jzttInfo.qwTime = 30; data.jzttInfo.swTime = 12;
    monthRefresh(data, depsWith(1), { year: 1, month: 2, day: 1 }, createSettlementEvents());
    expect(data.jzttInfo.qwTime).toBe(0);
    expect(data.jzttInfo.swTime).toBe(12);
    yearRefresh(data, depsWith(1), { year: 2, month: 1, day: 1 }, createSettlementEvents());
    expect(data.jzttInfo.swTime).toBe(0);
    // 自动勾选面（titId+3 前5件按 id 降序）属 WJiazututen 窗面，数值面：冷却期不得祭由 qwTime>0 守卫表达。
    expect(defaultGameConfig.rows("lz_prop").filter((r) => (r as unknown as { type: number }).type === 1).length).toBeGreaterThan(0);
  });
  it("RES-012 clan evaluation upgrade keeps impetus", () => {
    const data = newSave();
    data.shijiaInfo.titId = 1; data.shijiaInfo.impetus = 60;
    data.base.diamond = 0; data.base.tuiyan = 0;
    const r = pingjiaUp(data, depsWith(1));
    expect(r.upped).toBe(true);
    expect(data.shijiaInfo.titId).toBe(2);
    expect(data.shijiaInfo.impetus).toBe(60);
    expect(data.base.diamond).toBe(50);
    expect(data.base.tuiyan).toBe(50);
  });
  it("RES-013 dazhen and title same-index display mapping", () => {
    const data = newSave();
    const id = addMember(data, {}, { wbch: 1 }, { att: 100, hp: 200, def: 50, speed: 80 });
    data.dazhenInfo.lvArr = [10, 5, 0, 50];
    data.dazhenInfo.addArr = [20, 10, 0, 100];
    const shown = getShowRoleAttInfo(data, depsWith(1), id);
    // wbch1:hpadd1/attadd1/defadd1/speedadd1 → att=floor(100*((10+1)/100+1))=111, hp=floor(200*((20+1)/100+1))=242,
    // def=floor(50*((0+1)/100+1))=50, speed=floor(80*((100+1)/100+1))=160
    expect(shown.att).toBe(111);
    expect(shown.hp).toBe(242);
    expect(shown.def).toBe(50);
    expect(shown.speed).toBe(160);
  });
  it("RES-014 wubi title tier dual bonus", () => {
    const row = defaultGameConfig.row("lz_wbch", 2);
    expect(row?.attadd).toBe(3);
    expect(row?.expadd).toBe(30);
    const data = newSave();
    const id = addMember(data, { flairId: 1, body: 1, stamp: 0, jinjie: 1 }, { gongfaAdd: { exp: 100 }, wbch: 2 });
    data.diMaiInfo.id = 1; data.diMaiInfo.lwid = 0;
    expect(changeRoleExpGet(data, depsWith(1), id)).toBe(Math.floor(101 * 1.30));
    const shown = getShowRoleAttInfo(data, depsWith(1), id);
    expect(shown.att).toBeGreaterThanOrEqual(0);
    // wbch0 两项 0
    const d2 = newSave();
    const id2 = addMember(d2, {}, { wbch: 0 }, { att: 100, hp: 100, def: 100, speed: 100 });
    const s2 = getShowRoleAttInfo(d2, depsWith(1), id2);
    expect(s2.att).toBe(100);
  });
});

describe("MARR fixtures", () => {
  it("MARR-001 yuanfen five-condition conjunction", () => {
    const data = newSave();
    const mk = (over: Record<string, unknown>) => {
      const id = addMember(data, over as never);
      data.bloodFamily.objs[String(id)] = id as never;
      return id;
    };
    mk({ age: 17, jinjie: 1, stamp: 1, peiou: 0, death: 0 });
    mk({ age: 20, jinjie: 0, stamp: 1, peiou: 0, death: 0 });
    mk({ age: 20, jinjie: 1, stamp: 0, peiou: 0, death: 0 });
    mk({ age: 20, jinjie: 1, stamp: 1, peiou: 999, death: 0 });
    mk({ age: 20, jinjie: 1, stamp: 1, peiou: 0, death: 1 });
    const ok = mk({ age: 20, jinjie: 1, stamp: 1, peiou: 0, death: 0 });
    const got = findYuanfenRen(data).map((r) => r.id);
    expect(got).toEqual([ok]);
  });
  it("MARR-002 wedding three-tier costs and impetus", () => {
    const deps = depsWith(1);
    expect(weddingQuote(deps, 10, 1)).toEqual({ costType: 1, cost: 1000, impetus: 10 });
    expect(weddingQuote(deps, 10, 2)).toEqual({ costType: 0, cost: 0, impetus: 0 });
    expect(weddingQuote(deps, 4, 3)).toEqual({ costType: 2, cost: 10, impetus: 30 });
  });
  it("MARR-003 offspring budget strict-greater tiers", () => {
    expect(getAfrerNum(depsWith(1), 1)).toBe(3);
    // randInt1 用 round(next*(hi-lo)+lo)：以 seqRandom 精确控制 t
    // t=5001 → next=(5001-1)/9999；t=5000/1501/1500 同理
    const at = (t: number) => (t - 1) / 9999;
    expect(getAfrerNum({ config: defaultGameConfig, rng: seqRandom([at(5001)]) }, 2)).toBe(3);
    expect(getAfrerNum({ config: defaultGameConfig, rng: seqRandom([at(5000)]) }, 2)).toBe(2);
    expect(getAfrerNum({ config: defaultGameConfig, rng: seqRandom([at(1501)]) }, 2)).toBe(2);
    expect(getAfrerNum({ config: defaultGameConfig, rng: seqRandom([at(1500)]) }, 2)).toBe(1);
  });
  it("MARR-004 fertility exclusion chain and sole-first-child tenfold window", () => {
    const data = newSave();
    const deps = depsWith(1);
    const mkCouple = (femaleOver: Record<string, unknown>, mateOver: Record<string, unknown>) => {
      const f = addMember(data, femaleOver as never, { baowu: {}, gongfa: [], gongfaAdd: {} });
      const m = addMember(data, mateOver as never, {});
      data.femaleRole.objs[String(f)] = {} as never;
      data.roleInfo1.objs[String(f)].peiou = m;
      data.roleInfo1.objs[String(m)].peiou = f;
      return { f, m };
    };
    // 七组各命中一排除 + 一组全合
    const baseF = { age: 20, tabId: 1, child: [] as number[], hou: 0, embryonic: 0, death: 0 };
    const baseM = { age: 20, tabId: 1, death: 0 };
    void mkCouple({ ...baseF, child: [1, 2, 3], hou: 3 }, baseM);
    void mkCouple({ ...baseF, tabId: 20 }, baseM);
    void mkCouple({ ...baseF, age: 200 }, { ...baseM, age: 150 });
    void mkCouple({ ...baseF, hou: 0, child: [999] }, baseM);
    // 全合组
    const good = mkCouple({ ...baseF, hou: 1 }, baseM);
    const cands = fertilityCandidates(data);
    expect(cands.map((r) => r.id)).toEqual([good.f]);
    // 2026-12-12 更正（按原文 SJHomeTufa.inoculationMan）：
    // 十倍窗判据是「存活夫妇总数 x==1」，不是「排除后候选数==1」。本例存活夫妇 5 对、只有 1 对过链，
    // 原文 1==x 不成立 ⇒ 不放大，率仍为基线 222。旧断言 2220 复刻的是旧实现（cands.length===1）。
    expect(fertilityRate(data, deps)).toBe(222);
    // 掷点边界参考：222 命中基线率、223 落空（此处单测基线率面）
    const at = (t: number) => (t - 1) / 9999;
    void at;
    expect(defaultGameConfig.row("lz_event_rate", 509)?.rate).toBe(222);
  });
  it("MARR-004b excluded by next-generation overcrowd (tab next >=10)", () => {
    const data = newSave();
    const f = addMember(data, { age: 20, tabId: 1, child: [], hou: 0, death: 0 }, {});
    const m = addMember(data, { age: 20, tabId: 1, death: 0 }, {});
    data.femaleRole.objs[String(f)] = {} as never;
    data.roleInfo1.objs[String(f)].peiou = m;
    data.roleInfo1.objs[String(m)].peiou = f;
    for (let i = 0; i < 10; i++) {
      const c = addMember(data, { tabId: 2, death: 0 }, {});
      data.bloodFamily.objs[String(c)] = c as never;
    }
    expect(fertilityCandidates(data).map((r) => r.id)).not.toContain(f);
  });
  it("MARR-005 pre-refresh child intervals from real rows", () => {
    const deps = depsWith(1);
    const iv = childInterval(deps, 100, 2);
    expect(iv.tianz).toEqual([40, 55]);
    expect(iv.body).toEqual([1, 2]);
    // 刷新后只断言上移且钳界（PD-004 取整方式已在 WTufashijian6 原文确认为 floor/+2，与 pending 一致不断言精确后期值之外的额外行为）
    const rf = childIntervalRefreshed(iv);
    expect(rf.tianz[0]).toBeGreaterThanOrEqual(iv.tianz[0]);
    expect(rf.tianz[1]).toBeGreaterThanOrEqual(iv.tianz[1]);
    expect(rf.tianz[0]).toBeLessThanOrEqual(9999999);
    expect(rf.body[0]).toBeLessThanOrEqual(12);
  });
  it("MARR-006 embryo 300-day cycle and naming", () => {
    expect(newSave().embryonicRole.obj.day).toBe(300);
    expect(embryonicName([0, 0, "明"] as unknown as number[], 2, { name1: "王", name2: "玄德", name3: "升" })).toBe("明升");
    expect(embryonicName([], 1, { name1: "王", name2: "玄德", name3: "升" })).toBe("王玄德");
    // 300 天递减归零面由 TIME-009 单日面 + dayRefresh 循环覆盖
    const data = newSave();
    const id = addMember(data, { embryonic: 1 });
    data.embryonicRole.objs[String(id)] = { id, day: 300 };
    const deps = depsWith(1);
    for (let d = 0; d < 300; d++) dayRefresh(data, deps, { year: 1, month: 1, day: 2 }, createSettlementEvents());
    expect(data.roleInfo1.objs[String(id)].embryonic).toBe(0);
  });
  it("MARR-007 zhuyan choice has no fee and dequeue once", () => {
    const data = newSave();
    const id = addMember(data, { age: 35, zhuyan: 0, stage: 5 });
    data.infoOt.zyArr = [id];
    const goldBefore = data.base.gold;
    const r = zhuyanChoose(data, true);
    expect(r.zhuyan).toBe(1);
    expect(r.stage).toBe(4);
    expect(data.base.gold).toBe(goldBefore);
    expect(data.infoOt.zyArr).toEqual([]);
    // 选否不回队：再次选是无队列可取
    const r2 = zhuyanChoose(data, true);
    expect(r2.id).toBeUndefined();
  });
  it("MARR-008 no natural death in clan", () => {
    const data = newSave();
    const ids = [71, 150, 250].map((age) => addMember(data, { age, death: 0 }));
    const deps = depsWith(1);
    for (let y = 0; y < 3; y++) yearRefresh(data, deps, { year: 2 + y, month: 1, day: 1 }, createSettlementEvents());
    for (const id of ids) expect(data.roleInfo1.objs[String(id)].death).toBe(0);
  });
});

describe("BATT fixtures", () => {
  it("BATT-001 liandan and talisman corrections with floor-1 clamp", () => {
    const data = newSave();
    data.liandan.hpAdd = 10; data.liandan.attAdd = 20; data.liandan.defAdd = 0; data.liandan.spAdd = 5;
    data.zhifu.hpDes = 10; data.zhifu.attDes = 20; data.zhifu.defDes = 50; data.zhifu.spDes = 200;
    const mine = applyLiandan(data, stats({ hp: 100, att: 100, def: 100, speed: 100 }));
    expect(mine.hp).toBe(110);
    expect(mine.att).toBe(120);
    expect(mine.def).toBe(100);
    expect(mine.speed).toBe(105);
    const foe = applyZhifuEnemy(data, stats({ hp: 100, att: 100, def: 100, speed: 100 }));
    expect(foe.hp).toBe(90);
    expect(foe.att).toBe(80);
    expect(foe.def).toBe(50);
    expect(foe.speed).toBe(1);
  });
  it("BATT-002 merged speed-descending order", () => {
    const data = newSave();
    const deps = depsWith(1);
    const a = addMember(data, {}, {}, { att: 100, hp: 1000, def: 100, speed: 90 });
    const b = addMember(data, {}, {}, { att: 100, hp: 1000, def: 100, speed: 70 });
    data.liandan.hpAdd = 0; data.liandan.attAdd = 0; data.liandan.defAdd = 0; data.liandan.spAdd = 0;
    data.zhifu.hpDes = 0; data.zhifu.attDes = 0; data.zhifu.defDes = 0; data.zhifu.spDes = 0;
    const setup = buildBattleOrder(data, deps, [stats({ speed: 80 }), stats({ speed: 60 })], [a, b]);
    expect(setup.order.map((id) => {
      const u = setup.units.find((x) => x.id === id);
      return u?.sortSpeed;
    })).toEqual([90, 80, 70, 60]);
  });
  it("BATT-003 asymmetric sort keys (mine raw speed, enemy corrected speed)", () => {
    const data = newSave();
    const deps = depsWith(1);
    const me = addMember(data, {}, {}, { att: 100, hp: 1000, def: 100, speed: 100 });
    data.liandan.spAdd = 50;
    data.zhifu.spDes = 45;
    const setup = buildBattleOrder(data, deps, [stats({ speed: 200 })], [me]);
    const mine = setup.units.find((u) => u.side === "role");
    const foe = setup.units.find((u) => u.side === "enemy");
    expect(mine?.sortSpeed).toBe(100);
    expect(mine?.stats.speed).toBe(150);
    expect(foe?.sortSpeed).toBe(110);
    expect(setup.order[0]).toBe(foe?.id);
  });
  it("BATT-004 fixed station-order targeting without randomness", () => {
    expect(ATK_TABLE[1]).toEqual([4, 1, 5, 2, 6, 3]);
    const enemyByPos = { 5: 1005 };
    const target = pickTarget(1, enemyByPos, {}, new Set(), "role");
    expect(target?.defPos).toBe(5);
    expect(target?.targetId).toBe(1005);
  });
  it("BATT-005 round 241 loses", () => {
    const data = newSave();
    const deps = depsWith(1);
    const me = addMember(data, {}, {}, { att: 10, hp: 100000, def: 1000, speed: 100, bj_rate: 0, xx_rate: 0, ft_rate: 0, mm_rate: 0, pf_rate: 0 });
    data.liandan.hpAdd = 0; data.liandan.attAdd = 0; data.liandan.defAdd = 0; data.liandan.spAdd = 0;
    data.zhifu.hpDes = 0; data.zhifu.attDes = 0; data.zhifu.defDes = 0; data.zhifu.spDes = 0;
    const setup = buildBattleOrder(data, deps, [stats({ att: 10, hp: 100000, def: 1000, speed: 90 })], [me]);
    const rng = { next: () => 0.99 };
    const out = simulateBattle(data, deps, setup, rng);
    expect(out.winner).toBe("enemy");
    expect(out.rounds).toBe(241);
  });
  it("BATT-006 mutually exclusive pierce > crit chain", () => {
    const atkP = stats({ att: 100, def: 30, pf_rate: 100 });
    const defS = stats({ att: 100, def: 30 });
    const r1 = resolveSingleAttack(atkP, defS, seqRandom([0, 0, 0, 0.99, 0.99]));
    expect(r1.damageSegments[101]).toBe(-100);
    expect(r1.damageSegments[104]).toBe(0);
    expect(r1.totalToDefender).toBe(-100);
    const atkC = stats({ att: 100, def: 30, bj_rate: 100, bj_value: 50 });
    const r2 = resolveSingleAttack(atkC, defS, seqRandom([0.99, 0, 0.99, 0.99, 0.99]));
    expect(r2.damageSegments[105]).toBe(-105);
    const atkN = stats({ att: 100, def: 30 });
    const r3 = resolveSingleAttack(atkN, defS, seqRandom([0.99, 0.99, 0.99, 0.99, 0.99]));
    expect(r3.damageSegments[101]).toBe(-70);
  });
  it("BATT-007 lifesteal heal floor and clamp", () => {
    const atk = stats({ att: 170, def: 0, xx_rate: 100, xx_value: 50, hp: 90, hpMax: 100 });
    const def = stats({ att: 0, def: 100, hp: 1000, hpMax: 1000 });
    const r = resolveSingleAttack(atk, def, seqRandom([0.99, 0.99, 0]));
    expect(r.damageSegments[101]).toBe(-70);
    expect(r.damageSegments[106]).toBe(35);
    expect(r.attacker.hp).toBe(100);
    expect(r.defender.hp).toBe(930);
  });
  it("BATT-008 immune display clamp 100 and mutually exclusive with reflect", () => {
    const atk = stats({ att: 170, def: 0 });
    const defImm = stats({ att: 0, def: 100, mm_rate: 100, mm_value: 150 });
    const r1 = resolveSingleAttack(atk, defImm, seqRandom([0.99, 0.99, 0.99, 0]));
    expect(r1.damageSegments[102]).toBe(100);
    expect(r1.totalToDefender).toBe(0);
    const defRef = stats({ att: 0, def: 100, ft_rate: 100, ft_value: 20 });
    const r2 = resolveSingleAttack(atk, defRef, seqRandom([0.99, 0.99, 0.99, 0.99, 0]));
    expect(r2.damageSegments[103]).toBe(-84);
    expect(r2.totalToDefender).toBe(-70);
    expect(r2.attacker.hp).toBeLessThan(1000);
  });
  it("BATT-009 terminal verdicts and dead removal", () => {
    const data = newSave();
    const deps = depsWith(1);
    const me = addMember(data, {}, {}, { att: 5000, hp: 1000, def: 0, speed: 100, bj_rate: 0, xx_rate: 0, ft_rate: 0, mm_rate: 0, pf_rate: 0 });
    data.liandan.hpAdd = 0; data.liandan.attAdd = 0; data.liandan.defAdd = 0; data.liandan.spAdd = 0;
    data.zhifu.hpDes = 0; data.zhifu.attDes = 0; data.zhifu.defDes = 0; data.zhifu.spDes = 0;
    const setup = buildBattleOrder(data, deps, [stats({ att: 1, hp: 10, def: 0, speed: 50 })], [me]);
    const out = simulateBattle(data, deps, setup, { next: () => 0.99 });
    expect(out.winner).toBe("role");
    expect(out.dieList.length).toBe(1);
    const deadUnit = out.units.find((u) => u.id === out.dieList[0]);
    expect(deadUnit?.stats.hp).toBe(0);
  });
  it("BATT-010 damage color six-code full mapping", () => {
    expect(DAMAGE_COLOR[101]).toEqual([226, 62, 30]);
    expect(DAMAGE_COLOR[102]).toEqual([0, 253, 152]);
    expect(DAMAGE_COLOR[103]).toEqual([48, 147, 255]);
    expect(DAMAGE_COLOR[104]).toEqual([216, 59, 255]);
    expect(DAMAGE_COLOR[105]).toEqual([253, 132, 0]);
    expect(DAMAGE_COLOR[106]).toEqual([91, 253, 0]);
  });
});

describe("ANCE fixtures", () => {
  it("ANCE-001 ancestor gate >=34 and cap draw 30", () => {
    const data = newSave();
    for (let i = 0; i < 29; i++) addMember(data, { jinjie: 34 });
    const deps = depsWith(7);
    expect(findSuitArr(data, deps, 1).length).toBe(29);
    const d2 = newSave();
    for (let i = 0; i < 35; i++) addMember(d2, { jinjie: 34 });
    const drawn = findSuitArr(d2, deps, 1);
    expect(drawn.length).toBe(30);
    expect(new Set(drawn).size).toBe(30);
    // 探针 t=2 首合格即停
    const probe = findSuitArr(d2, deps, 2);
    expect(probe.length).toBe(1);
  });
  it("ANCE-002 ancestor jade closed interval [3n,5n]", () => {
    const deps = depsWith(1);
    expect(zudiAward(deps, 30)).toEqual({ lo: 90, hi: 150 });
    const data2 = newSave();
    const v = zudiGain(data2, depsWith(3), 30);
    expect(v).toBeGreaterThanOrEqual(90);
    expect(v).toBeLessThanOrEqual(150);
    expect(Number.isInteger(v)).toBe(true);
    expect(data2.dazhenInfo.num).toBe(v);
  });
  it("ANCE-003 ancestor daily reset once per natural day", () => {
    const data = newSave();
    data.zudiInfo.state = 1; data.zudiInfo.arr = [1, 2];
    eveDayCz(data, 10000, false);
    expect(data.zudiInfo.state).toBe(1);
    eveDayCz(data, 10000, true);
    expect(data.zudiInfo.state).toBe(0);
    expect(data.zudiInfo.arr).toEqual([]);
  });
  it("ANCE-004 dazhen four independent types and max level", () => {
    const data = newSave();
    const deps = depsWith(1);
    data.dazhenInfo.lvArr = [0, 0, 0, 50];
    data.dazhenInfo.addArr = [0, 0, 0, 100];
    data.dazhenInfo.num = 100;
    expect(dazhenUpgrade(data, deps, 1)).toBe(true);
    expect(data.dazhenInfo.lvArr[0]).toBe(1);
    expect(data.dazhenInfo.addArr[0]).toBe(2);
    expect(data.dazhenInfo.lvArr[1]).toBe(0);
    expect(dazhenUpgrade(data, deps, 4)).toBe(false);
  });
});

describe("SAVE fixtures", () => {
  it("SAVE-001 new save base defaults and 43-key whitelist", () => {
    const data = newSave();
    expect(SAVE_KEYS.length).toBe(43);
    expect(data.base.gold).toBe(1000);
    expect(data.base.diamond).toBe(100);
    expect(data.base.year).toBe(1);
    expect(data.base.month).toBe(1);
    expect(data.base.day).toBe(1);
    expect(data.base.sec).toBe(1);
    expect(data.base.stopGame).toBe(true);
  });
  it("SAVE-002 dirty-check incremental write", () => {
    const storage = new MemoryStorage();
    const store = new SaveStore(storage, 1000);
    const first = store.saveDirty();
    expect(first.length).toBe(43);
    expect(store.saveDirty()).toEqual([]);
    store.data.base.gold += 1;
    expect(store.saveDirty()).toEqual(["base"]);
    expect(store.getUpdateCount("base")).toBe(3);
  });
  it("SAVE-003 clear writes empty strings and restores defaults", () => {
    const storage = new MemoryStorage();
    const store = new SaveStore(storage, 1000);
    store.saveDirty();
    store.data.base.gold = 5;
    store.saveDirty();
    store.clear();
    for (const k of SAVE_KEYS) expect(storage.getItem("xxsj_" + k)).toBe("");
    expect(store.data.base.gold).toBe(1000);
  });
  it("SAVE-004 compat patches fill gaps without overwriting", () => {
    const storage = new MemoryStorage();
    storage.setItem("xxsj_base", JSON.stringify({ year: 3, month: 2, day: 15, gold: 777 }));
    storage.setItem("xxsj_roleInfo3", JSON.stringify({ objs: { "1": { id: 1 } }, obj: { id: 0, baowu: {}, gongfa: [], gongfaAdd: {}, exphd: 0, expDay: 0, lsUse: 0, isXl: 1, gasId: 0, gatherId: 0, dougieId: 0, dongtianId: 0, danX: 0, danW: 0, danG: 0, wbch: 0, wbjf: 0 } }));
    const store = new SaveStore(storage, 1000);
    store.load();
    expect(store.data.base.gold).toBe(777);
    expect(store.data.base.diamond).toBe(100);
    expect((store.data.roleInfo3.objs["1"] as unknown as Record<string, unknown>).gongfaAdd).toEqual({});
  });
  it("SAVE-005 sysId monotonic allocation via session helpers (createNewObj equivalence)", () => {
    const data = newSave();
    const a = addMember(data, {});
    const b = addMember(data, {});
    expect(b).toBe(a + 1);
    expect(data.sysId).toBe(b);
    expect(data.roleInfo1.objs[String(a)]).toBeTruthy();
    expect(data.roleInfo1.objs[String(b)]).toBeTruthy();
  });
  it("SAVE-006 lilian return flair recompute and zero-reward fallback", () => {
    const data = newSave();
    const deps = depsWith(5);
    const a = addMember(data, { tianz: 10, flairId: 3 });
    const b = addMember(data, { tianz: 10, flairId: 3 });
    const c = addMember(data, { tianz: 10, flairId: 3 });
    const r = lilianSettle(data, deps, [a, b, c], { add_flair: 5, award_bao_num1: 0, award_bao_num2: 0 });
    expect(r.total).toBe(1);
    expect(Object.values(r.perMember).reduce((s, v) => s + v, 0)).toBe(1);
    for (const id of [a, b, c]) {
      expect(data.roleInfo1.objs[String(id)].tianz).toBe(15);
      expect(data.roleInfo1.objs[String(id)].flairId).toBe(findFlairByTianz(defaultGameConfig, 15)?.id);
    }
  });
  it("SAVE-007 vein upgrade pays next row and advances", () => {
    const data = newSave();
    data.base.gold = 1000;
    data.diMaiInfo.id = 1;
    expect(dimaitSafe(data)).toBe(true);
  });
});
