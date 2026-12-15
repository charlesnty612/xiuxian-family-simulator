/**
 * 事件手操战斗中继（第 2 阶段）回归：
 * - eventBattlePlanOf：6/16/22/30 的出手档产出开战计划（名单/敌势与包明细一致），婉拒/避战/未知选项返回 null；
 * - applyEventOption(..., { battle })：战斗事件按注入战果结算，不再自动打第二场（用「自动必败、预设胜」的弱档区分）；
 * - 预设战果的阵亡清单决定访敌掉落；同一包重复结算仍被幂等闸拦。
 * 表值与伤害面一律从生成表/存档运行时推导，不手抄。
 */
import { beforeEach, describe, expect, it } from "vitest";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import { chitaAwardOf, visitDefenders } from "../../src/core/duishou.js";
import { applyEventOption, resetSettledEventPackets } from "../../src/core/events/apply.js";
import { eventBattlePlanOf } from "../../src/core/events/battleRelay.js";
import { domain as battleDomain, h6, h16, h22 } from "../../src/core/events/domain/battleEvents.js";
import { domain as duishouDomain } from "../../src/core/events/domain/duishou.js";
import { registerDomainEvents } from "../../src/core/events/domainRegistry.js";
import type { EventContext } from "../../src/core/events/types.js";
import type { BattleRunResult } from "../../src/core/battleFlow.js";
import type { SaveData } from "../../src/core/types.js";
import { addMember, newSave, seqRandom } from "./fixture-helpers.js";

const cfg = defaultGameConfig;
const BODY_ID = cfg.rows("lz_body")[0]!.id;
const WEAK2 = { att: 0, hp: 10, def: 0, speed: 1 };
const STRONG2 = { att: 100000, hp: 100000, def: 100000, speed: 9000 };

function ctxOf(data: SaveData, values: number[], date = { year: 26, month: 1, day: 11 }): EventContext {
  return { data, deps: { config: cfg, rng: seqRandom(values) }, date };
}

function member(data: SaveData, over: Record<string, unknown> = {}, over2: Record<string, unknown> = {}): number {
  return addMember(data, {
    xing: "测", ming: "者", stamp: 1, embryonic: 0, death: 0,
    age: 30, jinjie: 5, tianz: 100, body: BODY_ID, ...over,
  } as never, {} as never, over2 as never);
}

/** 预设战果（战斗窗回传的形状；log/units 结算侧不读）。 */
function preset(win: boolean, deadEnemy: number[] = []): BattleRunResult {
  return {
    winner: win ? "role" : "enemy",
    rounds: 3,
    dieList: deadEnemy.map((i) => 1000 + i),
    deadEnemyIndexes: deadEnemy,
    deadRoleIds: [],
    log: [],
    units: [],
  };
}

function awardSegsOf(row: Record<string, unknown>): number[] {
  return String(row.award ?? "").split("|").map((s) => parseInt(s, 10) || 0);
}

function detailsOf(pkt: { payload?: { details?: Record<string, unknown> } }): Record<string, any> {
  return (pkt.payload?.details ?? {}) as Record<string, any>;
}

function visitPacket(values: number[] = [0], date = { year: 26, month: 1, day: 1 }) {
  const data = newSave();
  member(data, { xing: "战", ming: "甲", jinjie: 10 }, WEAK2);
  member(data, { xing: "战", ming: "乙", jinjie: 9 }, WEAK2);
  const ctx = ctxOf(data, values, date);
  const pkt = duishouDomain.handlers[30]!(ctx)!;
  return { data, ctx, pkt };
}

beforeEach(() => {
  registerDomainEvents(battleDomain);
  registerDomainEvents(duishouDomain);
  resetSettledEventPackets();
});

describe("eventBattlePlanOf 开战计划", () => {
  it("6 猎兽：出手档给 hunt 计划（名单/敌势与包明细一致），搁置档与未知选项 null", () => {
    const data = newSave();
    const id = member(data, { jinjie: 5 }, STRONG2);
    const pkt = h6(ctxOf(data, [0]))!;
    const plan = eventBattlePlanOf(ctxOf(data, [0]), pkt, "bt:fight6");
    expect(plan).not.toBeNull();
    expect(plan!.kind).toBe("hunt");
    expect(plan!.roleIds).toEqual([id]);
    const d = detailsOf(pkt);
    expect(plan!.enemies).toHaveLength(d.enemies.length);
    expect(plan!.enemies[0]!.name).toBe(d.enemies[0].name);
    expect(plan!.enemies[0]!.stats).toEqual(d.enemies[0].stats);
    expect(eventBattlePlanOf(ctxOf(data, [0]), pkt, "bt:skip")).toBeNull();
    expect(eventBattlePlanOf(ctxOf(data, [0]), pkt, "无此选项")).toBeNull();
  });

  it("16 切磋：应战档给 duel 计划，敌势取包明细", () => {
    const data = newSave();
    const id = member(data, { age: 40, jinjie: 10, tianz: 100, xing: "王" }, STRONG2);
    const pkt = h16(ctxOf(data, [0]))!;
    const plan = eventBattlePlanOf(ctxOf(data, [0]), pkt, "bt:fight16");
    expect(plan).not.toBeNull();
    expect(plan!.kind).toBe("duel");
    expect(plan!.roleIds).toEqual([id]);
    expect(plan!.enemies).toHaveLength(1);
    expect(plan!.enemies[0]!.stats).toEqual(detailsOf(pkt).enemies[0].stats);
    expect(eventBattlePlanOf(ctxOf(data, [0]), pkt, "bt:skip")).toBeNull();
  });

  it("22 除恶：出手档给 evil 计划，敌势取包明细", () => {
    const data = newSave();
    const id = member(data, { jinjie: 10 }, STRONG2);
    const pkt = h22(ctxOf(data, [0]))!;
    const plan = eventBattlePlanOf(ctxOf(data, [0]), pkt, "bt:fight22");
    expect(plan).not.toBeNull();
    expect(plan!.kind).toBe("evil");
    expect(plan!.roleIds).toEqual([id]);
    expect(plan!.enemies[0]!.name).toBe(detailsOf(pkt).enemies[0].name);
    expect(eventBattlePlanOf(ctxOf(data, [0]), pkt, "bt:skip")).toBeNull();
  });

  it("30 全员访敌：迎战给 visit 计划（出战名单同 visitDefenders 最强 6 人口径），避战 null", () => {
    const { data, ctx, pkt } = visitPacket();
    const plan = eventBattlePlanOf(ctx, pkt, "fight");
    expect(plan).not.toBeNull();
    expect(plan!.kind).toBe("visit");
    expect(plan!.roleIds).toEqual(visitDefenders(data, ctx.deps, 6));
    expect(plan!.enemies).toHaveLength(6);
    expect(eventBattlePlanOf(ctx, pkt, "flee")).toBeNull();
  });

  it("非战斗事件（无战斗计划）一律 null", () => {
    const data = newSave();
    member(data);
    const pkt = { type: 13, payload: { title: "指点", body: "", requiresPlayerChoice: true, options: [{ id: "a", label: "a" }] } };
    expect(eventBattlePlanOf(ctxOf(data, [0]), pkt, "a")).toBeNull();
  });
});

describe("手操战斗结算（applyEventOption extra.battle）", () => {
  it("对照：6 猎兽同一弱档不给战果时自动模拟（0.9 骰）败北、无尸身入库", () => {
    const data = newSave();
    member(data, { jinjie: 5 }, WEAK2);
    const pkt = h6(ctxOf(data, [0]))!;
    const res = applyEventOption(ctxOf(data, [0.9]), pkt, "bt:fight6");
    expect(res.ok).toBe(false);
    expect(res.wrote).toBe(true);
    const segs = awardSegsOf(cfg.row("lz_chita", 5003)! as Record<string, unknown>);
    expect(data.kfInfo.objs[String(segs[1])]).toBeUndefined();
    expect(data.base.liesou).toBe(1);
  });

  it("6 猎兽：注入预设胜果 → 按胜档落盘（尸身入库、liesou 置 1），重复结算被幂等闸拦", () => {
    const data = newSave();
    member(data, { jinjie: 5 }, WEAK2);
    const pkt = h6(ctxOf(data, [0]))!;
    const res = applyEventOption(ctxOf(data, [0.9]), pkt, "bt:fight6", { battle: preset(true) });
    expect(res.ok).toBe(true);
    expect(res.wrote).toBe(true);
    const segs = awardSegsOf(cfg.row("lz_chita", 5003)! as Record<string, unknown>);
    expect(data.kfInfo.objs[String(segs[1])]?.num).toBe(segs[2]);
    expect(data.base.liesou).toBe(1);
    const again = applyEventOption(ctxOf(data, [0.9]), pkt, "bt:fight6", { battle: preset(true) });
    expect(again.ok).toBe(false);
    expect(again.text).toContain("已结算");
    expect(data.kfInfo.objs[String(segs[1])]?.num).toBe(segs[2]);
  });

  it("16 切磋：注入预设胜果 → 记生平 sp15、仙晶 +彩头、声势 +5", () => {
    const data = newSave();
    data.base.diamond = 100;
    data.shijiaInfo.impetus = 20;
    const id = member(data, { age: 40, jinjie: 5 }, WEAK2);
    const pkt = h16(ctxOf(data, [0]))!;
    const amount = detailsOf(pkt).awardAmount as number;
    const res = applyEventOption(ctxOf(data, [0.9]), pkt, "bt:fight16", { battle: preset(true) });
    expect(res.ok).toBe(true);
    expect(res.wrote).toBe(true);
    expect(data.base.diamond).toBe(100 + amount);
    expect(data.shijiaInfo.impetus).toBe(25);
    expect(String(data.roleInfo4.roleSp[String(id)] ?? "")).toContain("|sp15-40");
  });

  it("22 除恶：注入预设胜果 → award 资源入账、声势 +impetus1", () => {
    const data = newSave();
    data.base.diamond = 50;
    data.shijiaInfo.impetus = 7;
    member(data, { jinjie: 10 }, WEAK2);
    const pkt = h22(ctxOf(data, [0]))!;
    const d = detailsOf(pkt);
    const segs = String(d.awardText).split("|").map((s) => parseInt(s, 10) || 0);
    const res = applyEventOption(ctxOf(data, [0.9]), pkt, "bt:fight22", { battle: preset(true) });
    expect(res.ok).toBe(true);
    if (segs[0] === 2) expect(data.base.diamond).toBe(50 + segs[1]);
    expect(data.shijiaInfo.impetus).toBe(7 + Number(d.impetus1));
  });

  it("30 全员访敌：预设胜果的阵亡下标决定兽尸入库（只看注入战果，不重打）", () => {
    const { data, ctx, pkt } = visitPacket([0]);
    const d = detailsOf(pkt);
    const ids: number[] = d.enemies.map((e: { id: number }) => e.id);
    const deadIdx = [0, 1];
    const expectProps = deadIdx.map((ix) => chitaAwardOf(ctx.deps, ids[ix]!)).filter((a) => (a[1] ?? 0) > 0 && (a[2] ?? 0) > 0);
    expect(expectProps.length).toBeGreaterThan(0);
    const res = applyEventOption(ctxOf(data, [0.9], { year: 26, month: 1, day: 1 }), pkt, "fight", {
      battle: preset(true, deadIdx),
    });
    expect(res.ok).toBe(true);
    expect(res.wrote).toBe(true);
    for (const a of expectProps) {
      expect(data.kfInfo.objs[String(a[1])]?.num ?? 0).toBeGreaterThanOrEqual(a[2]!);
    }
    expect(res.text).toContain("声势");
  });
});
