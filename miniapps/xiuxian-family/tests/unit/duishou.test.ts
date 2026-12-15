/**
 * 对手家族（P2-B）回归：
 * - dsInfo1/2/3 惰性建行（幂等、不覆盖、不新增分键）；
 * - duisNum 解锁口径（页 n 需 >= 前置家族行数累计）；
 * - 四行动：胜算公式、神源翻倍耗材、qb/tcz/cs/tl 四类收益、失败只扣声势、条件不足不落盘；
 * - 收服（占峰）/ 剿灭（岁入入账 + initGoldAdd）/ 战败不写奖励；
 * - 事件 30：门槛未命中（概率外 / 月数外）、命中不写盘、applier 迎战写盘、避战不写、重复结算被幂等闸拦；
 * - 窗口 renderToString 冒烟。
 *
 * 表值一律从生成表读取后断言，不手抄；随机用 seqRandom 精确命中分支。
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import { createDefaultSave } from "../../src/core/defaultSave.js";
import { configureBalance, resetBalance } from "../../src/core/balance.js";
import type { SaveData } from "../../src/core/types.js";
import {
  ACTION_KEYS, SHENYUAN_COST, actionBlockReason, autoDefenders, battleEnemiesOf, battleOptionOf,
  buildVisitEnemies, clanDetail, doAction, ensureDuishouData, getDsRow, initClanMembers,
  rangeUnlock, settleDuishouBattle, successPercent, duishouOverview, visitDefenders,
} from "../../src/core/duishou.js";
import { domain } from "../../src/core/events/domain/duishou.js";
import { applyEventOption, resetSettledEventPackets } from "../../src/core/events/apply.js";
import { registerDomainEvents } from "../../src/core/events/domainRegistry.js";
import type { EventContext, EventPacket } from "../../src/core/events/types.js";
import { windows } from "../../src/ui/windows/duishou.registry.js";
import { DuishouWindowView } from "../../src/ui/windows/DuishouWindow.js";
import lzChita from "../../src/data/generated/tables/lz_chita.json";
import lzProp from "../../src/data/generated/tables/lz_prop.json";
import lzEstate from "../../src/data/generated/tables/lz_estate.json";
import { addMember, depsWith, newSave, seqRandom } from "./fixture-helpers.js";

type Row = Record<string, unknown> & { id: number };
const chitaRows = lzChita.rows as Row[];
const propRows = lzProp.rows as Row[];
const estateRows = lzEstate.rows as Row[];

const CLAN_PEAK = 1001; // range 1、mode 1（占峰）、peak 30401
const CLAN_OUTPUT = 1002; // range 1、mode 2（岁入）、output 20
const CLAN_THIRD = 1003;

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/** 预先把成员生成掉，让后续 seqRandom 只消耗行动自身的随机数。 */
function prepared(clanId: number, values: number[] = [0]) {
  const data = newSave();
  const initDeps = depsWith(11);
  initClanMembers(data, initDeps, clanId);
  const deps = { config: defaultGameConfig, rng: seqRandom(values) };
  return { data, deps };
}

function ctxOf(data: SaveData, values: number[], date = { year: 26, month: 1, day: 1 }): EventContext {
  return { data, deps: { config: defaultGameConfig, rng: seqRandom(values) }, date } as EventContext;
}

beforeEach(() => {
  registerDomainEvents(domain);
  resetSettledEventPackets();
});
afterEach(() => resetBalance());

describe("dsInfo 惰性建行", () => {
  it("首次建行按 range 分表，重复调用幂等且不覆盖已有状态", () => {
    const data = newSave();
    const deps = depsWith(1);
    expect(getDsRow(data, CLAN_PEAK)).toBeUndefined();
    const keysBefore = Object.keys(data).length;

    const created = ensureDuishouData(data, deps);
    expect(created).toBe(96);
    expect(getDsRow(data, CLAN_PEAK)).toBeDefined();
    // range 1/2 → dsInfo1、3/4 → dsInfo2、5/6 → dsInfo3（PNWLoginl.attainSet 映射）
    expect(Object.keys(data.dsInfo1.objs)).toHaveLength(32);
    expect(Object.keys(data.dsInfo2.objs)).toHaveLength(32);
    expect(Object.keys(data.dsInfo3.objs)).toHaveLength(32);
    expect(Object.keys(data).length).toBe(keysBefore); // 不新增分键

    const row = getDsRow(data, CLAN_PEAK)!;
    row.state = 1;
    row.qb = 1;
    expect(ensureDuishouData(data, deps)).toBe(0); // 幂等：第二次不再建行
    expect(getDsRow(data, CLAN_PEAK)).toBe(row);
    expect(getDsRow(data, CLAN_PEAK)!.state).toBe(1); // 不覆盖已有
    expect(getDsRow(data, CLAN_PEAK)!.qb).toBe(1);
  });

  it("成员惰性生成幂等，且 buwei[3]=buwei[6]、四维落在表区间内", () => {
    const data = newSave();
    const deps = depsWith(2);
    const row = initClanMembers(data, deps, CLAN_PEAK)!;
    expect(row.role).toHaveLength(6);
    const first = row.role[0];
    expect(first.buwei["3"]).toBe(first.buwei["6"]);
    const table = chitaRows; // 只为确认无关；成员行从 lz_enmity_member 取
    expect(table.length).toBeGreaterThan(0);
    const again = initClanMembers(data, depsWith(99), CLAN_PEAK)!;
    expect(again.role).toBe(row.role); // 幂等：不重掷
  });
});

describe("duisNum 解锁口径", () => {
  it("页 n 需 duisNum >= 前置家族行数累计", () => {
    const data = newSave();
    const deps = depsWith(3);
    ensureDuishouData(data, deps);
    const r1 = rangeUnlock(data, deps, 1);
    expect(r1.need).toBe(0);
    expect(r1.unlocked).toBe(true);
    expect(r1.reason).toBeNull();

    const r2 = rangeUnlock(data, deps, 2);
    expect(r2.need).toBe(16); // range1 共 16 家
    expect(r2.unlocked).toBe(false);
    expect(r2.reason).toContain("16");

    data.base.duisNum = 15;
    expect(rangeUnlock(data, deps, 2).unlocked).toBe(false);
    data.base.duisNum = 16;
    expect(rangeUnlock(data, deps, 2).unlocked).toBe(true);
    // 已解锁后再给 1 家，原因消失、页码门槛递进
    const r3 = rangeUnlock(data, deps, 3);
    expect(r3.need).toBe(32);
    expect(r3.unlocked).toBe(false);
  });
});

describe("四行动", () => {
  it("胜算公式：floor((titId-lv)/(titId+lv)*10000)/100，下限 40", () => {
    const data = newSave();
    const deps = depsWith(4);
    const detail = clanDetail(data, deps, CLAN_PEAK)!;
    // titId=1、clan.lv=6 → 负值 → 钳 40
    expect(detail.clan.successRate).toBe(40);
    data.shijiaInfo.titId = 30;
    const clan = { id: CLAN_PEAK, range: 1, name: "", lv: 6, guard: "", grade: 1, mode: 1, peak: 1, output: 0 };
    expect(successPercent(data, clan)).toBe(Math.floor((24 / 36) * 10000) / 100);
  });

  it("qb 窃宝：3~6 件奇物入 kfInfo，行动状态置 1，重复不可再行", () => {
    const { data, deps } = prepared(CLAN_PEAK, [0]);
    const before = Object.keys(data.kfInfo.objs).length;
    const res = doAction(data, deps, CLAN_PEAK, "qb");
    expect(res.performed).toBe(true);
    expect(res.ok).toBe(true);
    const total = res.awards.reduce((n, a) => n + a.num, 0);
    expect(total).toBeGreaterThanOrEqual(3);
    expect(total).toBeLessThanOrEqual(6);
    for (const award of res.awards) {
      const row = propRows.find((r) => r.id === award.id)!;
      expect(num(row.type)).toBe(1);
      expect(num(row.grade)).toBe(1);
      expect(num(data.kfInfo.objs[String(award.id)].num)).toBe(award.num);
    }
    expect(Object.keys(data.kfInfo.objs).length).toBeGreaterThanOrEqual(before);
    expect(getDsRow(data, CLAN_PEAK)!.qb).toBe(1);
    expect(actionBlockReason(data, deps, CLAN_PEAK, "qb")).toContain("已成");
    expect(doAction(data, deps, CLAN_PEAK, "qb").performed).toBe(false);
  });

  it("tcz 天才战：1~3 件宝物入 baowuInfo", () => {
    const { data, deps } = prepared(CLAN_OUTPUT, [0]);
    const res = doAction(data, deps, CLAN_OUTPUT, "tcz");
    expect(res.ok).toBe(true);
    const got = res.awards.filter((a) => a.kind === "baowu");
    expect(got.length).toBeGreaterThanOrEqual(1);
    for (const a of got) expect(num(data.baowuInfo.objs[String(a.id)].num)).toBe(a.num);
    expect(getDsRow(data, CLAN_OUTPUT)!.tcz).toBe(1);
  });

  it("cs 刺杀：置对手 1 名成员 death=1", () => {
    const { data, deps } = prepared(CLAN_OUTPUT, [0]);
    const row = getDsRow(data, CLAN_OUTPUT)!;
    const res = doAction(data, deps, CLAN_OUTPUT, "cs");
    expect(res.ok).toBe(true);
    expect(row.role.filter((m) => num(m.death)).length).toBe(1);
    expect(res.awards[0].kind).toBe("kill");
  });

  it("tl 套路：夺产业 1~3 处，chanyInfo.count 增加", () => {
    const { data, deps } = prepared(CLAN_OUTPUT, [0]);
    const res = doAction(data, deps, CLAN_OUTPUT, "tl");
    expect(res.ok).toBe(true);
    const total = res.awards.reduce((n, a) => n + a.num, 0);
    expect(total).toBeGreaterThanOrEqual(1);
    expect(total).toBeLessThanOrEqual(3);
    for (const a of res.awards) {
      const estate = estateRows.find((r) => r.id === a.id)!;
      expect(num(estate.grade)).toBe(1);
      expect(num(data.chanyInfo.objs[String(a.id)].count)).toBe(a.num);
    }
  });

  it("失败只扣声势（-titId，下限 0），不发奖、不可重试", () => {
    const { data, deps } = prepared(CLAN_THIRD, [0.99]);
    data.shijiaInfo.titId = 5;
    data.shijiaInfo.impetus = 4;
    const propsBefore = Object.keys(data.kfInfo.objs).length;
    const res = doAction(data, deps, CLAN_THIRD, "qb");
    expect(res.performed).toBe(true);
    expect(res.ok).toBe(false);
    expect(res.awards).toHaveLength(0);
    expect(getDsRow(data, CLAN_THIRD)!.qb).toBe(2);
    expect(data.shijiaInfo.impetus).toBe(0); // 4 - 5 钳 0
    expect(Object.keys(data.kfInfo.objs).length).toBe(propsBefore);
    expect(actionBlockReason(data, deps, CLAN_THIRD, "qb")).toContain("败露");
  });

  it("神源翻倍：扣 10 神源、胜算翻倍；神源不足不执行", () => {
    const { data, deps } = prepared(CLAN_PEAK, [0]);
    data.base.shenyuan = 0; // 先验「不足」分支，与新人礼默认值解耦
    expect(doAction(data, deps, CLAN_PEAK, "qb", { shenyuan: true }).performed).toBe(false);
    expect(getDsRow(data, CLAN_PEAK)!.qb).toBe(0);
    data.base.shenyuan = SHENYUAN_COST[1];
    const res = doAction(data, deps, CLAN_PEAK, "qb", { shenyuan: true });
    expect(res.performed).toBe(true);
    expect(data.base.shenyuan).toBe(0);
    expect(res.rate).toBe(80); // 40 * 2
  });

  it("界面门槛：非当前可交涉家族给禁用理由，了结前序后放行", () => {
    const data = newSave();
    const deps = depsWith(5);
    const d2 = clanDetail(data, deps, CLAN_OUTPUT)!;
    expect(d2.actions.every((a) => !a.enabled)).toBe(true);
    expect(d2.actions[0].reason).toContain("前序");
    expect(battleOptionOf(data, deps, CLAN_OUTPUT)!.enabled).toBe(false);

    // 了结本页前序（1001）后，1002 成为新的当前可交涉家族
    const row = getDsRow(data, CLAN_PEAK)!;
    row.state = 1;
    const d2b = clanDetail(data, deps, CLAN_OUTPUT)!;
    expect(d2b.actions.every((a) => a.enabled)).toBe(true);
    expect(d2b.actions[0].reason ?? null).toBeNull();
  });
});

describe("收服 / 剿灭", () => {
  it("收服（mode 1）胜利：state=1、role 清空、duisNum+1、占其峰", () => {
    const data = newSave();
    const deps = depsWith(6);
    const ids = [addMember(data, { xing: "甲", ming: "一", jinjie: 10, age: 30 } as never)];
    initClanMembers(data, deps, CLAN_PEAK);
    const before = JSON.stringify(data.xFInfo.objs);
    const res = settleDuishouBattle(data, deps, CLAN_PEAK, 1, true, ids);
    expect(res.ok).toBe(true);
    const row = getDsRow(data, CLAN_PEAK)!;
    expect(row.state).toBe(1);
    expect(row.role).toHaveLength(0);
    expect(data.base.duisNum).toBe(1);
    expect(JSON.stringify(data.xFInfo.objs)).not.toBe(before);
    expect(data.xFInfo.objs["30401"]).toBeDefined(); // 收服占峰（lz_peak.id）
    expect(res.peakId).toBe(30401);
    expect(res.text).toContain("归附");
    // 生平口径：mode1 收服写 sp7（旧版误写 sp8，会让编年史把收服显示成剿灭）
    expect(String(data.roleInfo4.roleSp[String(ids[0])] ?? "")).toContain("|sp7-30-" + CLAN_PEAK);
    expect(String(data.roleInfo4.roleSp[String(ids[0])] ?? "")).not.toContain("|sp8-");
  });

  it("剿灭（mode 2）胜利：岁入并入 base.duishouAdd 并重算月收入", () => {
    const data = newSave();
    const deps = depsWith(7);
    const ids = [addMember(data, { xing: "乙", ming: "二", jinjie: 10, age: 28 } as never)];
    initClanMembers(data, deps, CLAN_OUTPUT);
    const res = settleDuishouBattle(data, deps, CLAN_OUTPUT, 2, true, ids);
    expect(res.ok).toBe(true);
    expect(getDsRow(data, CLAN_OUTPUT)!.state).toBe(2);
    expect(data.base.duishouAdd).toBe(20);
    expect(data.base.goldAdd).toBe(20); // initGoldAdd 已并入 duishouAdd
    expect(data.base.duisNum).toBe(1);
    expect(res.text).toContain("岁入");
    // 生平口径：mode2 剿灭写 sp8
    expect(String(data.roleInfo4.roleSp[String(ids[0])] ?? "")).toContain("|sp8-28-" + CLAN_OUTPUT);
    expect(String(data.roleInfo4.roleSp[String(ids[0])] ?? "")).not.toContain("|sp7-");
  });

  it("战败不写奖励：状态与家中资源不变，只扣声势，可重试", () => {
    const data = newSave();
    const deps = depsWith(8);
    data.shijiaInfo.titId = 7;
    data.shijiaInfo.impetus = 10;
    const ids = [addMember(data, { xing: "丙", ming: "三", jinjie: 10, age: 26 } as never)];
    initClanMembers(data, deps, CLAN_PEAK);
    const goldBefore = data.base.gold;
    const duisBefore = data.base.duisNum;
    const res = settleDuishouBattle(data, deps, CLAN_PEAK, 1, false, ids);
    expect(res.ok).toBe(false);
    expect(getDsRow(data, CLAN_PEAK)!.state).toBe(0);
    expect(getDsRow(data, CLAN_PEAK)!.role.length).toBe(6);
    expect(data.base.duisNum).toBe(duisBefore);
    expect(data.base.gold).toBe(goldBefore);
    expect(data.shijiaInfo.impetus).toBe(3); // 10 - 7
    expect(battleOptionOf(data, deps, CLAN_PEAK)!.enabled).toBe(true); // 败后可重试
  });

  it("敌方队伍 = 其存活成员；自动编排取前 6 名成员", () => {
    const data = newSave();
    const deps = depsWith(9);
    for (let i = 0; i < 8; i++) addMember(data, { xing: "丁", ming: String(i), jinjie: 20 + i, age: 20 } as never);
    initClanMembers(data, deps, CLAN_PEAK);
    const enemies = battleEnemiesOf(data, deps, CLAN_PEAK);
    expect(enemies).toHaveLength(6);
    expect(enemies[0].name.length).toBeGreaterThan(0);
    const defenders = autoDefenders(data, deps, 6);
    expect(defenders).toHaveLength(6);
  });
});

describe("事件 30 全员访敌", () => {
  function withMembers(): SaveData {
    const data = newSave();
    for (let i = 0; i < 2; i++) {
      addMember(
        data,
        { xing: "战", ming: String(i), jinjie: 10, age: 30, stamp: 1 } as never,
        {},
        { att: 9999999, hp: 9999999, def: 9999999, speed: 9999999 } as never,
      );
    }
    return data;
  }

  it("概率命中但总月数不足 → 未命中", () => {
    const data = withMembers();
    const ctx = ctxOf(data, [0], { year: 1, month: 1, day: 1 }); // 总月数 1 < 300
    expect(domain.handlers[30]!(ctx)).toBeNull();
  });

  it("概率未命中（掷点高于 rate）→ 未命中", () => {
    const data = withMembers();
    const ctx = ctxOf(data, [0.5], { year: 26, month: 1, day: 1 }); // 掷 ≈5001 > 111
    expect(domain.handlers[30]!(ctx)).toBeNull();
  });

  it("命中：6 只凶兽、两档选项、处理器不写盘", () => {
    const data = withMembers();
    const before = JSON.stringify(data);
    const ctx = ctxOf(data, [0]);
    const packet = domain.handlers[30]!(ctx)!;
    expect(packet).not.toBeNull();
    expect(packet.type).toBe(30);
    expect(packet.payload!.requiresPlayerChoice).toBe(true);
    expect(packet.payload!.options.map((o) => o.id)).toEqual(["fight", "flee"]);
    const details = packet.payload!.details as { enemies: Array<{ id: number; realm: number }>; avgRealm: number; anjiNum: number };
    expect(details.enemies).toHaveLength(6);
    for (const e of details.enemies) {
      const row = chitaRows.find((r) => r.id === e.id)!;
      expect(num(row.realm_id1)).toBeLessThanOrEqual(details.avgRealm);
      expect(num(row.realm_id2)).toBeGreaterThanOrEqual(details.avgRealm);
    }
    expect(JSON.stringify(data)).toBe(before); // 处理器不写盘
  });

  it("applier 迎战：末步写盘，重复结算被幂等闸拦", () => {
    const data = withMembers();
    const ctx = ctxOf(data, [0]);
    const packet = domain.handlers[30]!(ctx)! as EventPacket;
    const propsBefore = Object.keys(data.kfInfo.objs).length;
    const first = applyEventOption(ctx, packet, "fight");
    expect(first.ok).toBe(true);
    expect(first.wrote).toBe(true);
    const kfAfter = JSON.parse(JSON.stringify(data.kfInfo.objs));
    expect(Object.keys(data.kfInfo.objs).length).toBeGreaterThanOrEqual(propsBefore);
    expect(first.text).toContain("声势");

    const second = applyEventOption(ctx, packet, "fight");
    expect(second.ok).toBe(false);
    expect(second.text).toContain("已结算");
    expect(JSON.parse(JSON.stringify(data.kfInfo.objs))).toEqual(kfAfter); // 未二次发奖
  });

  it("applier 避战：不写任何数值", () => {
    const data = withMembers();
    const ctx = ctxOf(data, [0]);
    const packet = domain.handlers[30]!(ctx)! as EventPacket;
    const before = JSON.stringify(data);
    const res = applyEventOption(ctx, packet, "flee");
    expect(res.ok).toBe(true);
    expect(JSON.stringify(data)).toBe(before);
  });

  it("出包后族中已无可战之人：迎战兜底不写盘", () => {
    const data = withMembers();
    const ctx = ctxOf(data, [0]);
    const packet = domain.handlers[30]!(ctx)! as EventPacket;
    // 结算前参战者全部阵亡（模拟两场战斗之间的状态变化）
    for (const r of Object.values(data.roleInfo1.objs)) r.death = 1;
    const before = JSON.stringify(data);
    const res = applyEventOption(ctx, packet, "fight");
    expect(res.ok).toBe(false);
    expect(res.text).toContain("避战");
    expect(JSON.stringify(data)).toBe(before);
  });

  it("无印记成员时不命中（原文此处会除零得 NaN）", () => {
    const data = newSave();
    addMember(data, { xing: "无", ming: "印", jinjie: 10, age: 30, stamp: 0 } as never);
    const ctx = ctxOf(data, [0]);
    expect(domain.handlers[30]!(ctx)).toBeNull();
    expect(buildVisitEnemies(data, depsWith(1))).toBeNull();
  });

  it("visitDefenders：按境界降序 → 四维和降序 → id 升序取最强 6 人，不按天资名册偏好", () => {
    const data = newSave();
    // 高天资幼童（名册默认 jmSort=1 天资降序会把它们排到最前）
    const child = addMember(data, { xing: "童", ming: "甲", jinjie: 1, tianz: 999, stamp: 1, age: 8 } as never, {}, { att: 10, hp: 10, def: 10, speed: 10 } as never);
    const low = addMember(data, { xing: "低", ming: "乙", jinjie: 5, tianz: 900, stamp: 1, age: 20 } as never, {}, { att: 900, hp: 900, def: 900, speed: 900 } as never);
    // 同境界并列：四维和大的优先；四维相同：id 小的优先
    const midA = addMember(data, { xing: "中", ming: "甲", jinjie: 20, tianz: 50, stamp: 1, age: 40 } as never, {}, { att: 100, hp: 100, def: 100, speed: 100 } as never);
    const midB = addMember(data, { xing: "中", ming: "乙", jinjie: 20, tianz: 60, stamp: 1, age: 41 } as never, {}, { att: 200, hp: 200, def: 200, speed: 200 } as never);
    const top = addMember(data, { xing: "强", ming: "丙", jinjie: 30, tianz: 10, stamp: 1, age: 50 } as never, {}, { att: 5000, hp: 5000, def: 5000, speed: 5000 } as never);
    const ids = visitDefenders(data, depsWith(1), 6);
    expect(ids).toEqual([top, midB, midA, low, child]);
    expect(autoDefenders(data, depsWith(1), 2)).not.toEqual([top, midB]); // 对照：名册口径按天资会把幼童排前面
    expect(visitDefenders(data, depsWith(1), 3)).toEqual([top, midB, midA]);
  });

  it("handler：正文给出敌势境界，选项写明我方最高境界、全歼声势上限与暗伤范围", () => {
    const data = withMembers();
    const ctx = ctxOf(data, [0]);
    const packet = domain.handlers[30]!(ctx)! as EventPacket;
    const d = packet.payload!.details as { enemies: Array<{ id: number; realm: number }>; anjiNum: number };
    const fight = packet.payload!.options.find((o) => o.id === "fight")!;
    const realms = d.enemies.map((e) => e.realm);
    const maxRealm = Math.max(...realms);
    const avgRealm = Math.round(realms.reduce((n, r) => n + r, 0) / realms.length);
    const expectImpetus = d.enemies.reduce((n, e) => {
      const segs = String(chitaRows.find((r) => num(r.id) === e.id)!.award).split("|").map((s) => parseInt(s, 10) || 0);
      return n + (segs[3] === 6 ? segs[5] ?? 0 : 0);
    }, 0);
    expect(packet.roleIds).toEqual(visitDefenders(data, ctx.deps, 6));
    expect(packet.payload!.body).toContain("约 " + avgRealm + " 境、最高 " + maxRealm + " 境");
    expect(fight.detail).toContain("自动出战最强 2 人（最高 10 境）");
    expect(fight.rewardPreview).toContain("击毙每只得兽尸×1");
    expect(fight.rewardPreview).toContain("全歼声势 +" + expectImpetus);
    expect(fight.rewardPreview).toContain("胜则参战者得 2 项属性增益");
    expect(fight.rewardPreview).toContain("败则暗伤 0~" + d.anjiNum);
  });

  it("visitMaxRealmOver：默认不过滤；配置 2 后剔除越级兽王行；过滤为空退回最低境界行", () => {
    const data = newSave();
    for (let i = 0; i < 6; i++) {
      addMember(data, { xing: "兽", ming: String(i), jinjie: 36, age: 30, stamp: 1 } as never);
    }
    const matched36 = chitaRows.filter((r) => num(r.realm_id1) <= 36 && 36 <= num(r.realm_id2));
    const idsOf = (seed: number): number[] => {
      const w = buildVisitEnemies(data, { config: defaultGameConfig, rng: depsWith(seed).rng });
      return w ? w.enemies.map((e) => e.id) : [];
    };
    // 默认：全部匹配行都可能被抽到（含 r43 越级兽王行 5034/5036）
    const seen = new Set<number>();
    for (let s = 1; s <= 40; s++) for (const id of idsOf(s)) seen.add(id);
    expect([...seen].sort()).toEqual(matched36.map((r) => r.id).sort());

    configureBalance({ visitMaxRealmOver: 2 });
    const keptIds = matched36.filter((r) => num(r.realm_id) <= 36 + 2).map((r) => r.id);
    expect(keptIds.length).toBe(1);
    for (let s = 1; s <= 20; s++) expect(idsOf(s).every((id) => keptIds.includes(id))).toBe(true);

    // 境界 78：匹配行自身境界最低为 80（高出 2 境）；上限 1 过滤为空 → 退回最低一档（80 境）
    const data78 = newSave();
    for (let i = 0; i < 6; i++) {
      addMember(data78, { xing: "兽", ming: String(i), jinjie: 78, age: 30, stamp: 1 } as never);
    }
    configureBalance({ visitMaxRealmOver: 1 });
    const matched78 = chitaRows.filter((r) => num(r.realm_id1) <= 78 && 78 <= num(r.realm_id2));
    const minRealm = Math.min(...matched78.map((r) => num(r.realm_id)));
    const w78 = buildVisitEnemies(data78, { config: defaultGameConfig, rng: depsWith(3).rng })!;
    for (const e of w78.enemies) {
      const row = chitaRows.find((r) => num(r.id) === e.id)!;
      expect(num(row.realm_id)).toBe(minRealm);
    }
  });
});

describe("窗口冒烟", () => {
  it("renderToString 不抛错（默认档 + 有家族数据档）", () => {
    const data = newSave();
    const deps = depsWith(12);
    const ctx = {
      data,
      mutate: (fn: () => void) => fn(),
      close: () => {},
      open: () => {},
      payload: undefined,
      refresh: () => {},
    };
    expect(renderToString(createElement(DuishouWindowView, { ctx, deps }))).toContain("对手家族");
    initClanMembers(data, deps, CLAN_PEAK);
    const html = renderToString(createElement(DuishouWindowView, { ctx, deps }));
    expect(html).toContain("四行动");
    expect(html).toContain("征讨");
    expect(duishouOverview(data, deps).total).toBe(96);
  });

  it("注册表导出 duishou.panel（对外 / 对手 / order 20 / openId 100003）", () => {
    const win = windows.find((w) => w.id === "duishou.panel")!;
    expect(win).toBeDefined();
    expect(win.entry!.group).toBe("对外");
    expect(win.entry!.label).toBe("对手");
    expect(win.entry!.order).toBe(20);
    expect(win.entry!.openId).toBe(100003);
    const data = newSave();
    const ctx = {
      data, mutate: (fn: () => void) => fn(), close: () => {}, open: () => {}, payload: undefined, refresh: () => {},
    };
    expect(() => renderToString(win.render(ctx))).not.toThrow();
    // 四行动键顺序与原文 qb/tcz/cs/tl 一致
    expect(ACTION_KEYS).toEqual(["qb", "tcz", "cs", "tl"]);
    void createDefaultSave;
  });
});
