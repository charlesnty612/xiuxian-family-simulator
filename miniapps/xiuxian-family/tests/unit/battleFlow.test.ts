/**
 * 战斗流程与战斗窗单测（P2-B）。
 *
 * 覆盖：同种子确定性、出手序按速度、死亡摘队、241 次出手判负、deadEnemyIndexes 对齐、
 * log 段位键与伤害符号、units 视图、与 battle.simulateBattle 的终局/随机消耗一致、
 * 窗口 renderToString 三种输入（正常/无 payload/空敌）以及可测的纯函数（站位归一/快照/标签/门）。
 * 数值期望一律由 battle.ts / battleFlow.ts 的口径推出，不手抄表值。
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { addMember, depsWith, newSave } from "./fixture-helpers.js";
import { simulateBattle, type FighterStats } from "../../src/core/battle.js";
import { createSeededRandom, type RandomSource } from "../../src/core/random.js";
import {
  MAX_BATTLE_ACTIONS, ROLE_FORMATION, assignRolePosition, battleSpecError, buildBattleSetupFor,
  normalizeRolePositions, runBattle, segmentTags,
  type BattleEnemySpec, type BattleSpec, type BattleRunResult,
} from "../../src/core/battleFlow.js";
import type { SaveData } from "../../src/core/types.js";
import {
  ZhandouWindow, actionLine, battleSnapshot, createFinishGate, zhandouBanner, zhandouFinishOf,
  zhandouModel, type ZhandouCtx, type ZhandouRow,
} from "../../src/ui/windows/ZhandouWindow.js";
import { windows } from "../../src/ui/windows/battle.registry.js";

const deps = depsWith(20261213);

function stats(over: Partial<FighterStats> = {}): FighterStats {
  return {
    att: 100, hp: 1000, def: 0, speed: 10,
    bj_rate: 0, bj_value: 0, xx_rate: 0, xx_value: 0,
    ft_rate: 0, ft_value: 0, mm_rate: 0, mm_value: 0, pf_rate: 0,
    ...over,
  };
}

/** 建一名成员并给出四维（roleInfo2 面；dazhen/wbch 默认为 0，四维原样进战斗）。 */
function addRole(data: SaveData, over: Partial<FighterStats>, xing = "测", ming = "甲"): number {
  return addMember(data, { xing, ming, jinjie: 1 }, {}, {
    bj_rate: 0, bj_value: 0, xx_rate: 0, xx_value: 0,
    ft_rate: 0, ft_value: 0, mm_rate: 0, mm_value: 0, pf_rate: 0,
    ...over,
  });
}

function enemy(name: string, over: Partial<FighterStats> = {}): BattleEnemySpec {
  return { name, stats: stats(over) };
}

function countingRng(seed: number): { rng: RandomSource; count: () => number } {
  const base = createSeededRandom(seed);
  let n = 0;
  return { rng: { next: () => { n += 1; return base.next(); } }, count: () => n };
}

function fakeCtx(data: SaveData, payload: unknown): ZhandouCtx & { closed: number } {
  const ctx = {
    data,
    payload,
    closed: 0,
    mutate: (_fn: () => void) => undefined,
    close: () => { ctx.closed += 1; },
    open: () => undefined,
    refresh: () => undefined,
  };
  return ctx;
}

describe("battleFlow 出手序列", () => {
  it("同种子同结果：两次 runBattle 的战报逐字段一致", () => {
    const data = newSave();
    const a = addRole(data, { hp: 1200, att: 130, def: 10, speed: 20, bj_rate: 30, bj_value: 50 });
    const b = addRole(data, { hp: 900, att: 110, def: 0, speed: 10, xx_rate: 25, xx_value: 40 });
    const spec: BattleSpec = {
      kind: "hunt", roleIds: [a, b],
      enemies: [enemy("青狼", { hp: 1500, att: 80, def: 5, speed: 15, mm_rate: 10, mm_value: 20 })],
    };
    const r1 = runBattle(data, deps, spec, createSeededRandom(7));
    const r2 = runBattle(data, deps, spec, createSeededRandom(7));
    expect(JSON.stringify(r2)).toBe(JSON.stringify(r1));
    expect(r1.log.length).toBe(r1.rounds);
    expect(r1.log.length).toBeGreaterThan(0);
  });

  it("出手序按速度降序（我方取 roleInfo2 原速、敌方取修正速），同速保持入列顺序", () => {
    const data = newSave();
    const fast = addRole(data, { hp: 5000, att: 10, def: 0, speed: 30 }, "快", "刀");
    const mid = addRole(data, { hp: 5000, att: 10, def: 0, speed: 20 }, "中", "剑");
    const slow = addRole(data, { hp: 5000, att: 10, def: 0, speed: 10 }, "慢", "弓");
    const spec: BattleSpec = {
      kind: "duel", roleIds: [mid, fast, slow],
      enemies: [enemy("陪练", { hp: 5000, att: 5, def: 0, speed: 1 })],
    };
    const setup = buildBattleSetupFor(data, deps, spec);
    expect(setup.order).toEqual([fast, mid, slow, 1000]);
    const out = runBattle(data, deps, spec, createSeededRandom(11));
    expect(out.log.slice(0, 4).map((l) => l.attackerId)).toEqual([fast, mid, slow, 1000]);
    // 同名次无随机：目标由站位表决定（我方阵位 4/5/6 首选敌方站位 4/1/5 -> 都落到唯一敌人）
    expect(out.log.slice(0, 3).map((l) => l.defenderId)).toEqual([1000, 1000, 1000]);
  });

  it("死亡立即摘队：被秒的敌人此后不再出手", () => {
    const data = newSave();
    const hero = addRole(data, { hp: 100000, att: 1000, def: 0, speed: 1000 }, "强", "者");
    const spec: BattleSpec = {
      kind: "hunt", roleIds: [hero],
      enemies: [
        enemy("弱狼", { hp: 1, att: 1, def: 0, speed: 1 }),
        enemy("壮狼", { hp: 100, att: 1, def: 0, speed: 1 }),
      ],
    };
    const out = runBattle(data, deps, spec, createSeededRandom(5));
    expect(out.winner).toBe("role");
    expect(out.log.some((l) => l.died.includes(1000))).toBe(true);
    expect(out.log.filter((l) => l.attackerId === 1000)).toHaveLength(0);
    expect(out.deadEnemyIndexes).toEqual([0, 1]);
  });

  it("互相打不死时第 241 次出手判我方负（无平局，rounds=241）", () => {
    const data = newSave();
    const tank = addRole(data, { hp: 1000000, att: 1, def: 1000, speed: 5 }, "铁", "壁");
    const spec: BattleSpec = {
      kind: "visit", roleIds: [tank],
      enemies: [enemy("石像", { hp: 1000000, att: 1, def: 1000, speed: 5 })],
    };
    const out = runBattle(data, deps, spec, createSeededRandom(3));
    expect(out.log).toHaveLength(MAX_BATTLE_ACTIONS + 1);
    expect(out.rounds).toBe(MAX_BATTLE_ACTIONS + 1);
    expect(out.winner).toBe("enemy");
    expect(out.log.every((l) => l.totalToDefender === -1)).toBe(true);
  });

  it("deadEnemyIndexes 对齐 spec.enemies 下标（战斗内部敌方 id 是 1000+i）", () => {
    const data = newSave();
    const hero = addRole(data, { hp: 100000, att: 1000, def: 0, speed: 999 }, "强", "者");
    // 站位优先级（ATK_TABLE）是选敌的硬规则，用例必须顺着它构造：
    // 阵位 seq3 -> roleAtk[3]=6 -> ATK_TABLE[6]=[6,3,4,1,5,2] -> 先打 pos3（散修）再打 pos1（逃兵），
    // pos2 的肉盾（一千万血）留在原地当肉垫，于是恰好死 1000 与 1002 两个下标。
    // 若用默认阵位（seq1->站位4->[4,1,5,2,6,3]）则只会反复打 pos2 的肉盾，pos3 的散修永不被选中。
    const spec: BattleSpec = {
      kind: "evil", roleIds: [hero], rolePos: { [hero]: 3 },
      enemies: [
        enemy("逃兵", { hp: 1, att: 0, def: 0, speed: 1 }),
        enemy("肉盾", { hp: 10000000, att: 0, def: 0, speed: 1 }),
        enemy("散修", { hp: 1, att: 0, def: 0, speed: 1 }),
      ],
    };
    const out = runBattle(data, deps, spec, createSeededRandom(9));
    expect(out.deadEnemyIndexes).toEqual([0, 2]);
    // dieList 是「死亡先后顺序」（先被选中的散修 1002，再是逃兵 1000），不是按下标排序；
    // 发起方要按下标落盘，用 deadEnemyIndexes（已排序）；要按先后写生平，用 dieList。
    expect([...out.dieList].sort((x, y) => x - y)).toEqual([1000, 1002]);
    expect(out.deadRoleIds).toEqual([]);
  });
});

describe("battleFlow 战报与视图", () => {
  it("log 每次真实出手一条，段位键只取 101..106，伤害为负、吸血/反噬非负", () => {
    const data = newSave();
    const crit = addRole(data, { hp: 5000, att: 100, def: 0, speed: 50, bj_rate: 100, bj_value: 100 }, "暴", "击");
    const normal = addRole(data, { hp: 5000, att: 100, def: 0, speed: 40 }, "平", "砍");
    const spec: BattleSpec = {
      kind: "duel", roleIds: [crit, normal],
      enemies: [enemy("木人", { hp: 1000000, att: 1, def: 0, speed: 1 })],
    };
    const out = runBattle(data, deps, spec, createSeededRandom(21));
    for (const l of out.log) {
      expect(Object.keys(l.segments).map(Number).every((k) => k >= 101 && k <= 106)).toBe(true);
      expect(l.totalToDefender).toBeLessThanOrEqual(0);
      expect(l.healToAttacker).toBeGreaterThanOrEqual(0);
      expect(l.reflectToAttacker).toBeGreaterThanOrEqual(0);
      expect(l.attackerHp).toBeGreaterThanOrEqual(0);
      expect(l.defenderHp).toBeGreaterThanOrEqual(0);
    }
    const firstCrit = out.log.find((l) => l.attackerId === crit)!;
    expect(firstCrit.segments[105]).toBeLessThan(0);
    expect(Object.keys(firstCrit.segments)).toContain("105");
    const firstNormal = out.log.find((l) => l.attackerId === normal)!;
    expect(firstNormal.segments[101]).toBeLessThan(0);
    expect(segmentTags(firstNormal.segments)).toEqual(["普通"]);
    expect(segmentTags({ 101: -5, 106: 3, 102: 50 })).toEqual(["普通", "免疫", "吸血"]);
  });

  it("units 视图给出双方 id/侧/站位/四维与阵亡标记，站位经 roleAtk 映射", () => {
    const data = newSave();
    const a = addRole(data, { hp: 5000, att: 100, def: 1, speed: 30 }, "甲", "一");
    const b = addRole(data, { hp: 5000, att: 90, def: 2, speed: 20 }, "乙", "二");
    const spec: BattleSpec = {
      kind: "duishou", roleIds: [a, b], rolePos: { [a]: 2 },
      enemies: [enemy("家丁", { hp: 10, att: 1, def: 0, speed: 1 })],
    };
    const out = runBattle(data, deps, spec, createSeededRandom(4));
    expect(out.units).toHaveLength(3);
    const roleA = out.units.find((u) => u.id === a)!;
    const roleB = out.units.find((u) => u.id === b)!;
    expect(roleA.side).toBe("role");
    expect(roleA.name).toBe("甲一");
    expect(roleA.pos).toBe(ROLE_FORMATION[2]);
    expect(roleB.pos).toBe(ROLE_FORMATION[1]);
    const foe = out.units.find((u) => u.id === 1000)!;
    expect(foe.side).toBe("enemy");
    expect(foe.name).toBe("家丁");
    expect(foe.pos).toBe(1);
    expect(foe.dead).toBe(true);
    expect(foe.hp).toBe(0);
    expect(out.winner).toBe("role");
  });

  it("默认阵位 1..6 与 battle.buildBattleOrder 的 rolePos 完全一致（防两处漂移）", () => {
    const data = newSave();
    const ids = [1, 2, 3, 4, 5, 6].map((i) => addRole(data, { hp: 100, att: 10, def: 0, speed: 10 }, "族", String(i)));
    const spec: BattleSpec = { kind: "hunt", roleIds: ids, enemies: [enemy("兽", { hp: 100 })] };
    const setup = buildBattleSetupFor(data, deps, spec);
    ids.forEach((id, i) => { expect(setup.rolePos[id]).toBe(ROLE_FORMATION[i + 1]); });
    expect(normalizeRolePositions(ids)).toEqual({ [ids[0]]: 1, [ids[1]]: 2, [ids[2]]: 3, [ids[3]]: 4, [ids[4]]: 5, [ids[5]]: 6 });
  });

  it("站位归一：非法值回退顺序位、撞位顺延；改阵位是交换语义（保持 1..6 一一对应）", () => {
    const ids = [11, 22, 33];
    expect(normalizeRolePositions(ids, { 11: 9, 22: 0, 33: 3 })).toEqual({ 11: 1, 22: 2, 33: 3 });
    expect(normalizeRolePositions(ids, { 11: 5, 22: 5, 33: 5 })).toEqual({ 11: 5, 22: 1, 33: 2 });
    const moved = assignRolePosition(ids, { 11: 1, 22: 2, 33: 3 }, 11, 3);
    expect(moved).toEqual({ 11: 3, 22: 2, 33: 1 });
    expect(Object.values(moved).sort()).toEqual([1, 2, 3]);
  });

  it("与 battle.simulateBattle 终局一致，且不额外消耗随机数", () => {
    const data = newSave();
    const a = addRole(data, { hp: 1400, att: 120, def: 10, speed: 22, bj_rate: 20, bj_value: 60 }, "甲", "一");
    const b = addRole(data, { hp: 1100, att: 100, def: 4, speed: 12, xx_rate: 30, xx_value: 50 }, "乙", "二");
    const spec: BattleSpec = {
      kind: "evil", roleIds: [a, b],
      enemies: [
        enemy("恶徒", { hp: 1600, att: 95, def: 6, speed: 18, mm_rate: 10, mm_value: 30 }),
        enemy("凶兽", { hp: 900, att: 70, def: 0, speed: 9, ft_rate: 10, ft_value: 20 }),
      ],
    };
    for (const seed of [3, 4, 5, 6]) {
      const c1 = countingRng(seed);
      const mine = runBattle(data, deps, spec, c1.rng);
      const c2 = countingRng(seed);
      const theirs = simulateBattle(data, deps, buildBattleSetupFor(data, deps, spec), c2.rng);
      expect(mine.winner).toBe(theirs.winner);
      expect(mine.rounds).toBe(theirs.rounds);
      expect(mine.dieList).toEqual(theirs.dieList);
      expect(c1.count()).toBe(c2.count());
    }
  });

  it("battleSpecError：0 我 / 0 敌 / 超 6 人 / 重复成员都给出可读原因", () => {
    const ok = stats();
    expect(battleSpecError({ kind: "hunt", roleIds: [], enemies: [{ name: "x", stats: ok }] })).toContain("我方无人出战");
    expect(battleSpecError({ kind: "hunt", roleIds: [1], enemies: [] })).toContain("敌方无人出战");
    expect(battleSpecError({ kind: "hunt", roleIds: [1, 2, 3, 4, 5, 6, 7], enemies: [{ name: "x", stats: ok }] })).toContain("超过 6");
    expect(battleSpecError({ kind: "hunt", roleIds: [1, 1], enemies: [{ name: "x", stats: ok }] })).toContain("重复成员");
    expect(battleSpecError({ kind: "hunt", roleIds: [1], enemies: [{ name: "x", stats: ok }] })).toBeNull();
    expect(battleSpecError(null)).toBe("缺少参战参数");
  });
});

describe("战斗窗纯函数", () => {
  it("战前模型：默认阵位 4/5/6、双方姓名/四维、空名单收敛为「战斗数据不可用」", () => {
    const data = newSave();
    const a = addRole(data, { hp: 900, att: 70, def: 5, speed: 18 }, "林", "一");
    const b = addRole(data, { hp: 800, att: 60, def: 3, speed: 12 }, "林", "二");
    const payload = {
      kind: "hunt" as const, title: "讨伐狼谷", subtitle: "猎兽",
      roleIds: [a, b], enemies: [enemy("青狼", { hp: 700, att: 50, def: 2, speed: 9 })],
      onFinish: () => undefined,
    };
    const model = zhandouModel(data, deps, payload);
    expect(model.ok).toBe(true);
    expect(model.title).toBe("讨伐狼谷");
    expect(model.posSeq).toEqual({ [a]: 1, [b]: 2 });
    expect(model.posLabel).toEqual({ [a]: 4, [b]: 5 });
    expect(model.roles.map((r) => r.name)).toEqual(["林一", "林二"]);
    expect(model.enemies[0].name).toBe("青狼");
    expect(model.enemies[0].hp).toBe(700);
    expect(zhandouModel(data, deps, undefined).ok).toBe(false);
    expect(zhandouModel(data, deps, { ...payload, enemies: [] }).reason).toContain("战斗数据不可用");
    expect(zhandouModel(data, deps, { ...payload, roleIds: [] }).reason).toContain("战斗数据不可用");
  });

  it("回放快照吃满全部出手后与 runBattle 的 units 终态一致", () => {
    const data = newSave();
    const a = addRole(data, { hp: 600, att: 90, def: 0, speed: 30 }, "甲", "一");
    const payload = {
      kind: "duel" as const, title: "切磋", roleIds: [a],
      enemies: [enemy("陪练", { hp: 400, att: 40, def: 0, speed: 10 })],
      onFinish: () => undefined,
    };
    const model = zhandouModel(data, deps, payload);
    const spec = { kind: "duel" as const, roleIds: [a], enemies: payload.enemies, type: 0 };
    const out = runBattle(data, deps, spec, createSeededRandom(13));
    const initial: ZhandouRow[] = [...model.roles, ...model.enemies];
    const snap = battleSnapshot(initial, out.log, out.log.length);
    const byId = new Map(out.units.map((u) => [u.id, u]));
    for (const row of snap) {
      const unit = byId.get(row.id)!;
      expect(row.hp).toBe(unit.hp);
      expect(row.dead).toBe(unit.dead);
    }
    expect(battleSnapshot(initial, out.log, 0)).toEqual(initial);
  });

  it("出手文案含攻守双方/站位/伤害/阵亡；段位标签按 segments 键给出", () => {
    const line = actionLine({
      action: 7, attackerId: 11, attackerSide: "role", attackerName: "林一",
      defenderId: 1001, defenderName: "青狼", attackerPos: 4, defenderPos: 2,
      segments: { 104: 0, 101: -120 }, totalToDefender: -120, healToAttacker: 0, reflectToAttacker: 0,
      attackerHp: 900, attackerHpMax: 900, defenderHp: 0, defenderHpMax: 500, died: [1001],
    }, (id) => (id === 1001 ? "青狼" : "#" + id));
    expect(line.text).toContain("第 7 手");
    expect(line.text).toContain("我方「林一」（站位 4）");
    expect(line.text).toContain("敌方「青狼」（站位 2）");
    expect(line.text).toContain("伤害 120");
    expect(line.text).toContain("阵亡：青狼");
    expect(line.tags).toEqual(["普通", "破防"]);
  });

  it("终局横幅与结算包：胜/负/超限判负各有说法，deadEnemyIndexes 原样透传", () => {
    const base: BattleRunResult = {
      winner: "role", rounds: 12, dieList: [1000], deadEnemyIndexes: [0], deadRoleIds: [],
      log: [], units: [],
    };
    expect(zhandouBanner(base)).toBe("我方胜 · 共 12 次出手");
    expect(zhandouBanner({ ...base, winner: "enemy", rounds: 8 })).toBe("我方负 · 共 8 次出手");
    expect(zhandouBanner({ ...base, winner: "enemy", rounds: 241 })).toContain("出手超过 240 次");
    const finish = zhandouFinishOf({ ...base, winner: "enemy", rounds: 241 });
    expect(finish.win).toBe(false);
    expect(finish.rounds).toBe(241);
    expect(finish.deadEnemyIndexes).toEqual([0]);
    expect(finish.result.winner).toBe("enemy");
  });

  it("onFinish 门：只调一次；没打（无 result）不调；无回调不抛错", () => {
    const result: BattleRunResult = {
      winner: "role", rounds: 3, dieList: [], deadEnemyIndexes: [], deadRoleIds: [], log: [], units: [],
    };
    const seen: boolean[] = [];
    const gate = createFinishGate((f) => seen.push(f.win), result);
    expect(gate()).toBe(true);
    expect(gate()).toBe(false);
    expect(seen).toEqual([true]);
    expect(createFinishGate(() => { throw new Error("x"); }, result)()).toBe(true);
    expect(createFinishGate(undefined, null)()).toBe(false);
  });
});

describe("战斗窗 renderToString 冒烟", () => {
  it("正常 payload 渲染出双方名单与开战按钮，不抛错", () => {
    const data = newSave();
    const a = addRole(data, { hp: 900, att: 70, def: 5, speed: 18 }, "林", "一");
    const payload = {
      kind: "hunt" as const, title: "讨伐狼谷", subtitle: "猎兽 · 青狼",
      roleIds: [a], enemies: [enemy("青狼", { hp: 700, att: 50, def: 2, speed: 9 })],
      onFinish: () => undefined,
    };
    const html = renderToString(createElement(ZhandouWindow, { ctx: fakeCtx(data, payload), deps }));
    expect(html).toContain("讨伐狼谷");
    expect(html).toContain("林一");
    expect(html).toContain("青狼");
    expect(html).toContain("开战");
    expect(html).toContain("关闭");
  });

  it("无 payload：显示「战斗数据不可用」与关闭按钮，不抛错", () => {
    const data = newSave();
    const html = renderToString(createElement(ZhandouWindow, { ctx: fakeCtx(data, undefined), deps }));
    expect(html).toContain("战斗数据不可用");
    expect(html).toContain("关闭");
  });

  it("空敌 / 空我：同样收敛为「战斗数据不可用」，不抛错", () => {
    const data = newSave();
    const a = addRole(data, { hp: 900, att: 70, def: 5, speed: 18 }, "林", "一");
    const noEnemy = { kind: "evil" as const, title: "除恶", roleIds: [a], enemies: [], onFinish: () => undefined };
    const noRole = { kind: "evil" as const, title: "除恶", roleIds: [], enemies: [enemy("恶徒")], onFinish: () => undefined };
    for (const payload of [noEnemy, noRole]) {
      const html = renderToString(createElement(ZhandouWindow, { ctx: fakeCtx(data, payload), deps }));
      expect(html).toContain("战斗数据不可用");
      expect(html).toContain("关闭");
    }
  });

  it("注册表：id 固定 battle.zhandou、标题战斗、window+modal、无功能栏入口，render 可 server 渲染", () => {
    expect(windows).toHaveLength(1);
    const w = windows[0];
    expect(w.id).toBe("battle.zhandou");
    expect(w.title).toBe("战斗");
    expect(w.layer).toBe("window");
    expect(w.modal).toBe(true);
    expect(w.entry).toBeUndefined();
    const data = newSave();
    const a = addRole(data, { hp: 900, att: 70, def: 5, speed: 18 }, "林", "一");
    const payload = {
      kind: "visit" as const, title: "访敌", roleIds: [a],
      enemies: [enemy("门客", { hp: 500 })], onFinish: () => undefined,
    };
    const html = renderToString(w.render(fakeCtx(data, payload)));
    expect(html).toContain("访敌");
    expect(html).toContain("门客");
  });
});

describe("防呆：6 人上限与结算终止", () => {
  it("buildBattleSetupFor 超 6 人前置报错，runBattle 也拒绝进入结算循环", () => {
    const data = newSave();
    const ids = [1, 2, 3, 4, 5, 6, 7].map((i) => addRole(data, { hp: 100, att: 10 }, "族", String(i)));
    const sevenRoles: BattleSpec = { kind: "hunt", roleIds: ids, enemies: [enemy("兽")] };
    expect(() => buildBattleSetupFor(data, deps, sevenRoles)).toThrow(/at most 6/);
    expect(() => runBattle(data, deps, sevenRoles, createSeededRandom(1))).toThrow();
    const sevenEnemies: BattleSpec = {
      kind: "hunt", roleIds: [ids[0]], enemies: ids.map((_, i) => enemy("兽" + i)),
    };
    expect(() => buildBattleSetupFor(data, deps, sevenEnemies)).toThrow(/at most 6/);
    expect(() => runBattle(data, deps, sevenEnemies, createSeededRandom(1))).toThrow();
  });

  it("满编 6v6 互相打不死时仍在第 241 手收束（队列不会无限重填）", () => {
    const data = newSave();
    const ids = [1, 2, 3, 4, 5, 6].map((i) => addRole(data, { hp: 1000000, att: 1, def: 1000, speed: 5 }, "族", String(i)));
    const spec: BattleSpec = {
      kind: "duishou", roleIds: ids,
      enemies: [1, 2, 3, 4, 5, 6].map((i) => enemy("敌" + i, { hp: 1000000, att: 1, def: 1000, speed: 5 })),
    };
    const out = runBattle(data, deps, spec, createSeededRandom(17));
    expect(out.rounds).toBe(MAX_BATTLE_ACTIONS + 1);
    expect(out.winner).toBe("enemy");
    expect(out.log.every((l) => l.totalToDefender === -1)).toBe(true);
  });
});

describe("主控探针三条（回归锚点）", () => {
  it("同种子逐条出手的段位表与伤害总量一致", () => {
    const data = newSave();
    const a = addRole(data, { hp: 3000, att: 150, def: 5, speed: 25, bj_rate: 40, bj_value: 80, xx_rate: 20, xx_value: 30 }, "甲", "一");
    const spec: BattleSpec = {
      kind: "hunt", roleIds: [a],
      enemies: [enemy("凶兽", { hp: 4000, att: 90, def: 10, speed: 15, mm_rate: 20, mm_value: 25, ft_rate: 15, ft_value: 20 })],
    };
    const r1 = runBattle(data, deps, spec, createSeededRandom(77));
    const r2 = runBattle(data, deps, spec, createSeededRandom(77));
    expect(r2.log.map((l) => l.segments)).toEqual(r1.log.map((l) => l.segments));
    expect(r2.log.map((l) => l.totalToDefender)).toEqual(r1.log.map((l) => l.totalToDefender));
    expect(r2.winner).toBe(r1.winner);
    expect(r2.log.length).toBeGreaterThan(1);
  });

  it("单杀时 deadEnemyIndexes=[0] 且 dieList=[1000]（战斗内部敌方 id 1000+i）", () => {
    const data = newSave();
    const hero = addRole(data, { hp: 5000, att: 500, def: 0, speed: 100 }, "强", "者");
    const spec: BattleSpec = {
      kind: "hunt", roleIds: [hero],
      enemies: [enemy("弱兽", { hp: 10, att: 1, def: 0, speed: 1 })],
    };
    const out = runBattle(data, deps, spec, createSeededRandom(2));
    expect(out.deadEnemyIndexes).toEqual([0]);
    expect(out.dieList).toEqual([1000]);
    expect(out.deadRoleIds).toEqual([]);
    expect(out.winner).toBe("role");
  });

  it("双方高防低速：第 241 手判负，winner=enemy（无平局）", () => {
    const data = newSave();
    const tank = addRole(data, { hp: 2000000, att: 1, def: 5000, speed: 3 }, "铁", "壁");
    const spec: BattleSpec = {
      kind: "visit", roleIds: [tank],
      enemies: [enemy("石像", { hp: 2000000, att: 1, def: 5000, speed: 3 })],
    };
    const out = runBattle(data, deps, spec, createSeededRandom(31));
    expect(out.rounds).toBe(MAX_BATTLE_ACTIONS + 1);
    expect(out.winner).toBe("enemy");
    expect(out.log).toHaveLength(MAX_BATTLE_ACTIONS + 1);
  });
});

describe("战斗窗对 6 人上限的兜底", () => {
  it("名单超 6 人时显示「战斗数据不可用」+ 关闭，不把异常抛给窗口", () => {
    const data = newSave();
    const ids = [1, 2, 3, 4, 5, 6, 7].map((i) => addRole(data, { hp: 100, att: 10 }, "族", String(i)));
    const payload = {
      kind: "duishou" as const, title: "围攻", roleIds: ids,
      enemies: [enemy("敌")], onFinish: () => undefined,
    };
    const html = renderToString(createElement(ZhandouWindow, { ctx: fakeCtx(data, payload), deps }));
    expect(html).toContain("战斗数据不可用");
    expect(html).toContain("超过 6");
    expect(html).toContain("关闭");
  });
});
