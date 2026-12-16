/**
 * 战斗类事件（P2-B）回归：6 猎兽、16 切磋、22 除恶。
 * 覆盖：三型未命中（概率外/月数不足/无候选）与命中不写盘、猎兽首次强制 5003 与 liesou 置位、
 * 参战人数 1..3 与敌人数量口径、三种奖励落点（kfInfo 尸体/sp15 生平与仙晶声势/impetus 与 award)、
 * 末步写盘 wrote 与 applyEventOption 幂等闸、战败档 wrote 语义、buwei 与陪练/恶型推导区间。
 * 期望值由生成表在运行时推导（不手抄表值）；随机用 seqRandom 精确给值（单个值会重复到序列末尾）。
 */
import { afterEach, describe, expect, it } from "vitest";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import { configureBalance, PLAYABLE_BALANCE, resetBalance } from "../../src/core/balance.js";
import { getRole1 } from "../../src/core/settlement.js";
import type { SaveData } from "../../src/core/types.js";
import { a6, a16, a22, domain, h6, h16, h22 } from "../../src/core/events/domain/battleEvents.js";
import { applyEventOption, clearEventApplier, setEventApplier } from "../../src/core/events/apply.js";
import type { EventContext, EventPacket } from "../../src/core/events/types.js";
import { addMember, newSave, seqRandom } from "./fixture-helpers.js";

const cfg = defaultGameConfig;
const BODY_ID = cfg.rows("lz_body")[0]!.id;
const STRONG2 = { att: 100000, hp: 100000, def: 100000, speed: 9000 };
const WEAK2 = { att: 0, hp: 10, def: 0, speed: 1 };

function ctxOf(data: SaveData, values: number[], date = { year: 14, month: 1, day: 11 }): EventContext {
  return { data, deps: { config: cfg, rng: seqRandom(values) }, date };
}

function member(
  data: SaveData,
  over: Record<string, unknown> = {},
  over2: Record<string, unknown> = {},
): number {
  return addMember(data, {
    xing: "测", ming: "者", stamp: 1, embryonic: 0, death: 0,
    age: 30, jinjie: 5, tianz: 100, body: BODY_ID, ...over,
  } as never, {} as never, over2 as never);
}

function details(pkt: EventPacket): Record<string, any> {
  return (pkt.payload?.details ?? {}) as Record<string, any>;
}

function awardSegsOf(row: Record<string, unknown>): number[] {
  return String(row.award ?? "").split("|").map((s) => parseInt(s, 10) || 0);
}

describe("战斗线 domain 形状", () => {
  it("导出 handlers/appliers 各含 6/16/22，与既有领域线同形", () => {
    expect(typeof domain.line).toBe("string");
    expect(Object.keys(domain.handlers).map(Number).sort((x, y) => x - y)).toEqual([6, 16, 22]);
    expect(Object.keys(domain.appliers).map(Number).sort((x, y) => x - y)).toEqual([6, 16, 22]);
    expect(domain.handlers[6]).toBe(h6);
    expect(domain.appliers[22]).toBe(a22);
  });
});

describe("6 猎兽 handler", () => {
  it("未命中：概率掷骰超 rate（非首次口径）", () => {
    const data = newSave();
    data.base.liesou = 1;
    member(data);
    expect(h6(ctxOf(data, [0.9999]))).toBeNull();
  });

  it("未命中：首次口径不绕过总月数门槛", () => {
    const data = newSave();
    member(data);
    // 1 年 1 月总月数 1 < 60；骰子在阈值外，首次强制也不应命中。
    expect(h6(ctxOf(data, [0.9999], { year: 1, month: 1, day: 11 }))).toBeNull();
  });

  it("未命中：无 stamp 候选", () => {
    const data = newSave();
    member(data, { stamp: 0 });
    expect(h6(ctxOf(data, [0]))).toBeNull();
  });

  it("命中首次：强制 1 只 5003、liesou 在处理器阶段不写盘、敌方四维取区间下限", () => {
    const data = newSave();
    const id = member(data, {}, STRONG2);
    const kfBefore = JSON.stringify(data.kfInfo.objs);
    const pkt = h6(ctxOf(data, [0]));
    expect(pkt?.type).toBe(6);
    expect(pkt?.roleIds).toEqual([id]);
    const d = details(pkt!);
    expect(d.first).toBe(true);
    expect(d.enemySourceId).toBe(5003);
    expect(d.enemyCount).toBe(1);
    expect(d.enemies).toHaveLength(1);
    const row = cfg.row("lz_chita", 5003)!;
    expect(d.enemies[0].stats.att).toBe(row.att1);
    expect(d.enemies[0].stats.hp).toBe(row.hp1);
    // 处理器不写盘：liesou 与库房保持原样。
    expect(data.base.liesou).toBe(0);
    expect(JSON.stringify(data.kfInfo.objs)).toBe(kfBefore);
  });

  it("命中首次：骰子指向别的行时仍强制 5003", () => {
    const data = newSave();
    member(data, { jinjie: 2 }, STRONG2);
    const filtered = cfg.rows("lz_chita").filter((r) => Number(r.realm_id1) <= 2 && 2 <= Number(r.realm_id2));
    expect(filtered.length).toBeGreaterThan(1);
    expect(filtered[filtered.length - 1]!.id).not.toBe(5003);
    const pkt = h6(ctxOf(data, [0, 0, 0, 0.9999]));
    expect(details(pkt!).enemySourceId).toBe(5003);
  });
  it("命中非首次：走境界过滤表随机行；参战人数掷 3、敌人数量掷 2", () => {
    const data = newSave();
    data.base.liesou = 1;
    const a = member(data, { jinjie: 5, ming: "甲" }, STRONG2);
    const b = member(data, { jinjie: 6, ming: "乙" }, STRONG2);
    const c = member(data, { jinjie: 7, ming: "丙" }, STRONG2);
    // 骰位：0 门槛、1..3 洗牌(3 人)、4 参战人数=3(0.9)、5 敌人数量=2(0.5)、6 凶兽行=过滤后首行、7.. 四维下限。
    const pkt = h6(ctxOf(data, [0, 0, 0, 0, 0.9, 0.5, 0]));
    expect(pkt?.type).toBe(6);
    expect(pkt?.roleIds).toHaveLength(3);
    expect(pkt?.roleIds).toEqual(expect.arrayContaining([a, b, c]));
    const d = details(pkt!);
    expect(d.first).toBe(false);
    expect(d.enemyCount).toBe(2);
    expect(d.enemies).toHaveLength(2);
    // 平均境界取过滤首行（全零骰时下标 0）。
    const avg = Math.floor((5 + 6 + 7) / 3);
    const filtered = cfg.rows("lz_chita").filter((r) => Number(r.realm_id1) <= avg && avg <= Number(r.realm_id2));
    expect(filtered.length).toBeGreaterThan(0);
    expect(d.enemySourceId).toBe(filtered[0]!.id);
  });

  it("候选过滤：stamp=0 者不参战", () => {
    const data = newSave();
    member(data, { stamp: 0, jinjie: 80 });
    const id = member(data, { jinjie: 5 });
    const pkt = h6(ctxOf(data, [0]));
    expect(pkt?.roleIds).toEqual([id]);
  });
});

describe("6 猎兽 敌情与输赢账目（第 9 轮 M3-1）", () => {
  it("普通猎兽：body 与 bt:fight6 展示敌境、尸体道具名×总数、声势总数与暗伤 0~max", () => {
    const data = newSave();
    data.base.liesou = 1;
    member(data, { jinjie: 5, ming: "甲" }, STRONG2);
    member(data, { jinjie: 6, ming: "乙" }, STRONG2);
    member(data, { jinjie: 7, ming: "丙" }, STRONG2);
    const pkt = h6(ctxOf(data, [0, 0, 0, 0, 0.9, 0.5, 0]));
    expect(pkt).not.toBeNull();
    const d = details(pkt!);
    const row = cfg.row("lz_chita", d.enemySourceId)!;
    const segs = awardSegsOf(row);
    const prop = cfg.rows("lz_prop").find((r) => Number(r.id) === segs[1])!;
    const propName = String(prop.name);
    const total = segs[2]! * 2;
    const impetus = segs[5]! * 2;
    const opt = pkt!.payload!.options.find((o) => o.id === "bt:fight6")!;
    const body = pkt!.payload!.body ?? "";
    expect(body).toContain("约" + String(row.realm_id) + "境");
    expect(body).toContain(String(row.name));
    expect(body).not.toContain("首次猎兽");
    expect(opt.detail).toContain("胜得" + propName + " ×" + String(total));
    expect(opt.detail).toContain("声势 +" + String(impetus));
    expect(opt.detail).toContain("败北参战者暗伤 0~" + String(row.max));
    expect(opt.rewardPreview).toContain("×2");
    expect(opt.rewardPreview).toContain("约" + String(row.realm_id) + "境");
    expect(d.lootPropId).toBe(segs[1]);
    expect(d.lootPropName).toBe(propName);
    expect(d.lootAmount).toBe(total);
    expect(d.impetus).toBe(impetus);
    expect(d.anjiMax).toBe(row.max);
    // 随机消耗与结算口径不变：四维仍取第 7 位起的区间下限。
    expect(d.enemies[0].stats.att).toBe(row.att1);
    expect(d.enemies[0].stats.hp).toBe(row.hp1);
  });

  it("首猎 5003：标注「首次猎兽 · 强敌」，账目给出盘角羊尸×1、声势 +1、暗伤 0~2", () => {
    const data = newSave();
    member(data, {}, STRONG2);
    const pkt = h6(ctxOf(data, [0]));
    expect(pkt).not.toBeNull();
    const row = cfg.row("lz_chita", 5003)!;
    const segs = awardSegsOf(row);
    const prop = cfg.rows("lz_prop").find((r) => Number(r.id) === segs[1])!;
    const propName = String(prop.name);
    const opt = pkt!.payload!.options.find((o) => o.id === "bt:fight6")!;
    const body = pkt!.payload!.body ?? "";
    expect(body).toContain("首次猎兽 · 强敌");
    expect(body).toContain(String(row.name));
    expect(body).toContain("约" + String(row.realm_id) + "境");
    expect(opt.detail).toContain("胜得" + propName + " ×1");
    expect(opt.detail).toContain("声势 +1");
    expect(opt.detail).toContain("败北参战者暗伤 0~" + String(row.max));
    expect(opt.rewardPreview).toContain("首次强敌 · ");
    expect(opt.rewardPreview).toContain("约" + String(row.realm_id) + "境");
    expect(details(pkt!).firstMark).toBe("首次猎兽 · 强敌");
  });

  it("同 seed 两次生成：随机序列、敌情与账目逐字一致（只补展示不改骰序）", () => {
    const build = () => {
      const data = newSave();
      data.base.liesou = 1;
      member(data, { jinjie: 5 }, STRONG2);
      member(data, { jinjie: 6 }, STRONG2);
      member(data, { jinjie: 7 }, STRONG2);
      return h6(ctxOf(data, [0.01, 0.2, 0.3, 0.4, 0.9, 0.5, 0.6]));
    };
    const p1 = build();
    const p2 = build();
    expect(p1).not.toBeNull();
    expect(JSON.stringify(p1)).toBe(JSON.stringify(p2));
    expect(p1!.payload!.body).toContain("约");
    expect(p1!.payload!.options[0]!.detail).toContain("败北参战者暗伤 0~");
  });
});

describe("6 猎兽 applier", () => {
  it("胜利：尸体道具入 kfInfo、声势按 award 第 6 段、liesou 置 1、四维走胜档 2 项", () => {
    const data = newSave();
    data.shijiaInfo.impetus = 10;
    const id = member(data, { jinjie: 5 }, STRONG2);
    const pkt = h6(ctxOf(data, [0]))!;
    const res = a6(ctxOf(data, [0]), pkt, "bt:fight6");
    expect(res.ok).toBe(true);
    expect(res.wrote).toBe(true);
    const segs = awardSegsOf(cfg.row("lz_chita", 5003)! as Record<string, unknown>);
    expect(data.kfInfo.objs[String(segs[1])]?.num).toBe(segs[2]);
    expect(data.shijiaInfo.impetus).toBe(10 + (segs[3] === 6 ? segs[5]! : 0));
    expect(data.base.liesou).toBe(1);
    // 全零骰洗牌后胜档前两项为 s_speed、s_att（本线洗牌口径的确定性结果）。
    const realm = cfg.row("lz_realm", 5)!;
    const row2 = data.roleInfo2.objs[String(id)]!;
    expect(row2.att).toBe(100000 + Number(realm.s_att));
    expect(row2.speed).toBe(9000 + Number(realm.s_speed));
    expect(row2.hp).toBe(100000);
  });

  it("败北：无尸体掉落不入账、仍算写盘、暗伤按 0.9 骰落账、liesou 置 1", () => {
    const data = newSave();
    const id = member(data, { jinjie: 5 }, WEAK2);
    const pkt = h6(ctxOf(data, [0]))!;
    const res = a6(ctxOf(data, [0.9]), pkt, "bt:fight6");
    expect(res.ok).toBe(false);
    expect(res.wrote).toBe(true);
    const segs = awardSegsOf(cfg.row("lz_chita", 5003)! as Record<string, unknown>);
    expect(data.kfInfo.objs[String(segs[1])]).toBeUndefined();
    expect(data.base.liesou).toBe(1);
    const maxv = Number(cfg.row("lz_chita", 5003)!.max);
    expect(getRole1(data, id)!.anji).toBe(Math.round(0.9 * maxv));
    // 全 0.9 骰洗牌恒等，败档首项 f_att。
    const realm = cfg.row("lz_realm", 5)!;
    expect(data.roleInfo2.objs[String(id)]!.att).toBe(Number(realm.f_att));
  });

  it("搁置：不写盘且 liesou 不置位", () => {
    const data = newSave();
    member(data, {}, STRONG2);
    const pkt = h6(ctxOf(data, [0]))!;
    const res = a6(ctxOf(data, [0]), pkt, "bt:skip");
    expect(res.ok).toBe(true);
    expect(res.wrote).toBeUndefined();
    expect(data.base.liesou).toBe(0);
  });
});

describe("16 切磋 handler", () => {
  it("未命中：月数不足（总月数 < 80）", () => {
    const data = newSave();
    member(data, { age: 30 });
    expect(h16(ctxOf(data, [0], { year: 2, month: 1, day: 11 }))).toBeNull();
  });

  it("未命中：无年龄达标候选（12 岁以下全员被排除）", () => {
    const data = newSave();
    member(data, { age: 11 });
    member(data, { age: 10 });
    expect(h16(ctxOf(data, [0]))).toBeNull();
  });

  it("命中：陪练境界/天资取 0.8 倍下限、部位 [3]=[6]、四维查 lz_duel 对应境界行", () => {
    const data = newSave();
    const id = member(data, { age: 40, jinjie: 10, tianz: 100, xing: "王" });
    const pkt = h16(ctxOf(data, [0]));
    expect(pkt?.type).toBe(16);
    expect(pkt?.roleIds).toEqual([id]);
    const d = details(pkt!);
    expect(d.enemyJinjie).toBe(Math.floor(0.8 * 10));
    expect(d.enemyTianz).toBe(Math.floor(0.8 * 100));
    expect(d.enemyAge).toBe(20); // 40-20，全零骰取下限（>12 不钳）
    expect(d.buwei[3]).toBe(d.buwei[6]);
    expect(Object.keys(d.buwei)).toHaveLength(10);
    const duel = cfg.row("lz_duel", d.enemyJinjie)!;
    expect(d.enemies[0].stats.att).toBe(duel.att1);
    expect(d.enemies[0].stats.hp).toBe(duel.hp1);
    expect(d.enemies[0].sourceId).toBe(duel.id);
  });
});

describe("16 切磋 applier", () => {
  it("胜利：记生平 sp15、仙晶 +彩头、声势 +5", () => {
    const data = newSave();
    data.base.diamond = 100;
    data.shijiaInfo.impetus = 20;
    const id = member(data, { age: 40, jinjie: 5 }, STRONG2);
    const pkt = h16(ctxOf(data, [0]))!;
    const amount = details(pkt).awardAmount as number;
    const res = a16(ctxOf(data, [0]), pkt, "bt:fight16");
    expect(res.ok).toBe(true);
    expect(res.wrote).toBe(true);
    expect(data.base.diamond).toBe(100 + amount);
    expect(data.shijiaInfo.impetus).toBe(25);
    expect(String(data.roleInfo4.roleSp[String(id)] ?? "")).toContain("|sp15-40");
  });

  it("败北：仙晶不足扣到零、声势 -5 钳零、仍写盘", () => {
    const data = newSave();
    data.base.diamond = 3;
    data.base.shenyuan = 0;
    data.shijiaInfo.impetus = 3;
    const id = member(data, { age: 40, jinjie: 5 }, WEAK2);
    const pkt = h16(ctxOf(data, [0]))!;
    const amount = details(pkt).awardAmount as number;
    expect(amount).toBeGreaterThan(3);
    const res = a16(ctxOf(data, [0.9]), pkt, "bt:fight16");
    expect(res.ok).toBe(false);
    expect(res.wrote).toBe(true);
    expect(data.base.diamond).toBe(0);
    expect(data.shijiaInfo.impetus).toBe(0);
    const duel = cfg.row("lz_duel", details(pkt).enemyJinjie)!;
    expect(getRole1(data, id)!.anji).toBe(Math.round(0.9 * Number(duel.max)));
  });
});

describe("22 除恶 handler", () => {
  it("未命中：概率掷骰超 rate", () => {
    const data = newSave();
    member(data);
    expect(h22(ctxOf(data, [0.9999]))).toBeNull();
  });

  it("未命中：月数不足（总月数 < 150）", () => {
    const data = newSave();
    member(data);
    expect(h22(ctxOf(data, [0], { year: 6, month: 1, day: 11 }))).toBeNull();
  });

  it("命中：全零骰抽恶型 1（rate1=1 段）、敌人境界为最高境界-1 并钳、四维查 lz_evil 恶型行", () => {
    const data = newSave();
    const id = member(data, { jinjie: 10, age: 30, tianz: 100 });
    const pkt = h22(ctxOf(data, [0]));
    expect(pkt?.type).toBe(22);
    expect(pkt?.roleIds).toEqual([id]);
    const d = details(pkt!);
    expect(d.evilType).toBe(1);
    expect(d.enemyJinjie).toBe(9);
    expect(d.buwei[3]).toBe(d.buwei[6]);
    const evil = cfg.rows("lz_evil").find((r) => Number(r.type) === 1 && Number(r.realm_id) === 9)!;
    expect(evil).toBeTruthy();
    expect(d.enemies[0].sourceId).toBe(evil.id);
    expect(d.enemies[0].stats.att).toBe(evil.att1);
    expect(d.awardText).toBe(evil.award);
  });

  it("命中：选项说明写明「胜得资源/声势、败北声势/暗伤」的具体账目（取自 lz_evil 行）", () => {
    const data = newSave();
    member(data, { jinjie: 10, age: 30, tianz: 100 });
    const pkt = h22(ctxOf(data, [0]))!;
    const d = details(pkt);
    const evil = cfg.rows("lz_evil").find((r) => Number(r.id) === Number(d.enemies[0].sourceId))!;
    const opt = pkt.payload!.options.find((o) => o.id === "bt:fight22")!;
    const segs = String(evil.award).split("|").map((s) => parseInt(s, 10) || 0);
    const label = ({ 1: "灵石", 2: "仙晶", 3: "推演点", 4: "神源", 5: "黑曜宝玉" } as Record<number, string>)[segs[0]!]!;
    expect(opt.detail).toContain(label + " " + String(segs[1]));
    expect(opt.detail).toContain("声势 +" + String(evil.impetus1));
    expect(opt.detail).toContain("败北声势 +" + String(evil.impetus2));
    expect(opt.detail).toContain("暗伤 1~" + String(evil.max));
  });
});

describe("22 除恶 handler：平衡层敌境下移", () => {
  afterEach(() => resetBalance());

  it("开启下移后：敌方境界整体回落 drop 境，查表行随之改变", () => {
    configureBalance({ evilRealmShift: 3, evilRealmShiftDiv: 0 });
    const data = newSave();
    member(data, { jinjie: 10, age: 30, tianz: 100 });
    const pkt = h22(ctxOf(data, [0]))!;
    const d = details(pkt);
    expect(d.evilType).toBe(1);
    expect(d.enemyJinjie).toBe(6);
    const evil = cfg.rows("lz_evil").find((r) => Number(r.type) === 1 && Number(r.realm_id) === 6)!;
    expect(d.enemies[0].sourceId).toBe(evil.id);
  });

  it("线上 PLAYABLE_BALANCE：每 20 境再多下移 1 境；低境界下钳到 1 境不越界", () => {
    configureBalance(PLAYABLE_BALANCE);
    const d20 = newSave();
    member(d20, { jinjie: 20, age: 30, tianz: 100 });
    expect(details(h22(ctxOf(d20, [0]))!).enemyJinjie).toBe(15); // 20-1-(3+floor(20/20))
    const d2 = newSave();
    member(d2, { jinjie: 2, age: 30, tianz: 100 });
    expect(details(h22(ctxOf(d2, [0]))!).enemyJinjie).toBe(1); // 2-1-3=-2 → 钳 1
  });

  it("未配置平衡（resetBalance）仍回到原作口径：敌方境界 = 最高-1", () => {
    configureBalance(PLAYABLE_BALANCE);
    resetBalance();
    const data = newSave();
    member(data, { jinjie: 10, age: 30, tianz: 100 });
    expect(details(h22(ctxOf(data, [0]))!).enemyJinjie).toBe(9);
  });
});

describe("22 除恶 applier", () => {
  it("胜利：award 资源串入账、声势 +impetus1", () => {
    const data = newSave();
    data.base.diamond = 50;
    data.shijiaInfo.impetus = 7;
    member(data, { jinjie: 10 }, STRONG2);
    const pkt = h22(ctxOf(data, [0]))!;
    const d = details(pkt);
    const segs = String(d.awardText).split("|").map((s) => parseInt(s, 10) || 0);
    const res = a22(ctxOf(data, [0]), pkt, "bt:fight22");
    expect(res.ok).toBe(true);
    expect(res.wrote).toBe(true);
    if (segs[0] === 2) expect(data.base.diamond).toBe(50 + segs[1]);
    expect(data.shijiaInfo.impetus).toBe(7 + Number(d.impetus1));
  });

  it("败北：无资源奖、声势 +impetus2（非负）、暗伤至少 1、仍写盘", () => {
    const data = newSave();
    data.base.diamond = 50;
    data.shijiaInfo.impetus = 7;
    const id = member(data, { jinjie: 10 }, WEAK2);
    const pkt = h22(ctxOf(data, [0]))!;
    const d = details(pkt);
    const res = a22(ctxOf(data, [0.9]), pkt, "bt:fight22");
    expect(res.ok).toBe(false);
    expect(res.wrote).toBe(true);
    expect(data.base.diamond).toBe(50);
    expect(data.shijiaInfo.impetus).toBe(7 + Number(d.impetus2));
    expect(getRole1(data, id)!.anji).toBeGreaterThanOrEqual(1);
  });
});

describe("战斗线经 applyEventOption 的幂等闸", () => {
  it("登记结算器后：首结 wrote、次结同一包被拦且不重复入账", () => {
    const data = newSave();
    member(data, { jinjie: 5 }, STRONG2);
    const pkt = h6(ctxOf(data, [0]))!;
    setEventApplier(6, a6);
    try {
      const first = applyEventOption(ctxOf(data, [0]), pkt, "bt:fight6");
      expect(first.ok).toBe(true);
      expect(first.wrote).toBe(true);
      const segs = awardSegsOf(cfg.row("lz_chita", 5003)! as Record<string, unknown>);
      expect(data.kfInfo.objs[String(segs[1])]?.num).toBe(segs[2]);
      const second = applyEventOption(ctxOf(data, [0]), pkt, "bt:fight6");
      expect(second.ok).toBe(false);
      expect(second.text).toContain("已结算");
      expect(data.kfInfo.objs[String(segs[1])]?.num).toBe(segs[2]);
    } finally {
      clearEventApplier(6);
    }
  });

  it("败北包同样受幂等闸保护（ok=false 但 wrote=true）", () => {
    const data = newSave();
    member(data, { jinjie: 5 }, WEAK2);
    const pkt = h6(ctxOf(data, [0]))!;
    setEventApplier(6, a6);
    try {
      const first = applyEventOption(ctxOf(data, [0.9]), pkt, "bt:fight6");
      expect(first.ok).toBe(false);
      expect(first.wrote).toBe(true);
      const second = applyEventOption(ctxOf(data, [0.9]), pkt, "bt:fight6");
      expect(second.text).toContain("已结算");
    } finally {
      clearEventApplier(6);
    }
  });
});
