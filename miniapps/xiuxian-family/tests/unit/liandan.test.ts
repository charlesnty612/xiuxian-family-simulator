/**
 * 炼丹线（P2-A）回归：入门建池、晋升差额与满级、付费档扣神源、丹方 6 槽与丹力约束、
 * 结算映射（type1→气血 / type2→攻击）、xlAdd 变化触发月修重算、
 * 14/15/25 的未命中·命中不写盘·applier 写盘、25 成败两档（固定种子）、窗口冒烟。
 *
 * 期望值一律由生成表行在运行时推导（不手抄表值）；随机用 seqRandom 精确命中分支。
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import { changeRoleExpGet, getRole3 } from "../../src/core/settlement.js";
import type { SaveData } from "../../src/core/types.js";
import {
  MAX_PILL_SLOTS, alchemistTier, beginLiandan, ensureLiandanState, liandanCandidates,
  liandanPillList, liandanRolePool, liandanTierCounts, liandanUpCandidates, maxLiandanTier,
  pillCost, pillEffectKey, pillInfo, promoteLiandan, settleLiandan, togglePill,
} from "../../src/core/liandan.js";
import { a14, a15, a25, domain, h14, h15, h25 } from "../../src/core/events/domain/liandan.js";
import type { EventContext } from "../../src/core/events/types.js";
import { LiandanWindow } from "../../src/ui/windows/LiandanWindow.js";
import { windows } from "../../src/ui/windows/liandan.registry.js";
import { addMember, depsWith, newSave, seqRandom } from "./fixture-helpers.js";

const cfg = defaultGameConfig;

function evCtx(data: SaveData, values: number[]): EventContext {
  return { data, deps: { config: cfg, rng: seqRandom(values) }, date: { year: 2, month: 1, day: 11 } };
}

function member(data: SaveData, over: Record<string, unknown>, over3: Record<string, unknown> = {}): number {
  return addMember(data, over as never, { gongfa: [], gongfaAdd: {}, ...over3 } as never);
}

/** 14 的场景：已解锁 100004、图腾够级、有一名可入门族人。 */
function intoSetup() {
  const data = newSave();
  data.base.openIcon = [100004];
  data.jzttInfo.lv = 5;
  const id = member(data, { stamp: 1, liandan: 0, age: 20, jinjie: 1, embryonic: 0, death: 0, xing: "丹", ming: "生" });
  return { data, id };
}

/** 15 的场景：一名已入品丹师。 */
function upSetup(liandan = 1, jinjie = 20) {
  const data = newSave();
  data.base.openIcon = [100004];
  data.jzttInfo.lv = 5;
  const id = member(data, { stamp: 1, liandan, jinjie, age: 30, embryonic: 0, death: 0, xing: "丹", ming: "师" });
  return { data, id };
}

/** 25 的场景：两名在世丹师（1 品、2 品）。 */
function sellSetup() {
  const data = newSave();
  const a = member(data, { stamp: 1, liandan: 1, jinjie: 5, death: 0, xing: "丹", ming: "一" });
  const b = member(data, { stamp: 1, liandan: 2, jinjie: 5, death: 0, xing: "丹", ming: "二" });
  return { data, a, b };
}

describe("炼丹核心：入门与晋升", () => {
  it("入门建池：liandan=1、danNum+1、丹力 += 一品 danli、生平记 sp6", () => {
    const { data, id } = intoSetup();
    const deps = depsWith(1);
    const first = alchemistTier(cfg, 1)!;
    const beforeDanli = ensureLiandanState(data).danli;
    const beforeSp = String(data.roleInfo4.roleSp[String(id)] ?? "");
    expect(liandanCandidates(data).map((r) => r.id)).toEqual([id]);

    const res = beginLiandan(data, deps, id);
    expect(res.ok).toBe(true);
    expect(data.roleInfo1.objs[String(id)]!.liandan).toBe(1);
    expect(data.liandan.danNum).toBe(1);
    expect(data.liandan.danli).toBe(beforeDanli + first.danli);
    expect(String(data.roleInfo4.roleSp[String(id)] ?? "")).toContain("|sp6-");
    expect(String(data.roleInfo4.roleSp[String(id)] ?? "")).not.toBe(beforeSp);
    // 入学候选随即出队，重复入门被拒且不再计数
    expect(liandanCandidates(data)).toEqual([]);
    const again = beginLiandan(data, deps, id);
    expect(again.ok).toBe(false);
    expect(data.liandan.danNum).toBe(1);
  });

  it("入门拒绝死亡 / 胚胎 / 未觉醒印记的族人", () => {
    const data = newSave();
    const deps = depsWith(1);
    const dead = member(data, { stamp: 1, liandan: 0, death: 1 });
    const embryo = member(data, { stamp: 1, liandan: 0, embryonic: 1 });
    expect(beginLiandan(data, deps, dead).ok).toBe(false);
    expect(beginLiandan(data, deps, embryo).ok).toBe(false);
    expect(data.liandan.danNum).toBe(0);
    expect(beginLiandan(data, deps, 999999).ok).toBe(false);
  });

  it("晋升差额：+1 品且丹池 += 新品阶.danli - 旧品阶.danli", () => {
    const { data, id } = upSetup(1);
    const deps = depsWith(2);
    const t1 = alchemistTier(cfg, 1)!;
    const t2 = alchemistTier(cfg, 2)!;
    ensureLiandanState(data).danli = 100;
    const res = promoteLiandan(data, deps, id);
    expect(res.ok).toBe(true);
    expect(data.roleInfo1.objs[String(id)]!.liandan).toBe(2);
    expect(data.liandan.danli).toBe(100 + (t2.danli - t1.danli));
    expect(String(data.roleInfo4.roleSp[String(id)] ?? "")).toContain("|sp6-");
  });

  it("满级：最高品阶无法再晋升且不写丹池", () => {
    const top = maxLiandanTier(cfg);
    const { data, id } = upSetup(top, 80);
    const deps = depsWith(3);
    const danliBefore = ensureLiandanState(data).danli;
    const res = promoteLiandan(data, deps, id);
    expect(res.ok).toBe(false);
    expect(res.reason).toBe("max-tier");
    expect(data.roleInfo1.objs[String(id)]!.liandan).toBe(top);
    expect(data.liandan.danli).toBe(danliBefore);
  });

  it("付费档：按当前品阶 need 扣神源并连晋两品", () => {
    const { data, id } = upSetup(1);
    const deps = depsWith(4);
    const t1 = alchemistTier(cfg, 1)!;
    const t3 = alchemistTier(cfg, 3)!;
    expect(t1.need).not.toBeNull();
    data.base.shenyuan = t1.need![1] + 5;
    ensureLiandanState(data).danli = 0;

    const res = promoteLiandan(data, deps, id, { paid: true });
    expect(res.ok).toBe(true);
    expect(res.paid).toBe(true);
    expect(data.roleInfo1.objs[String(id)]!.liandan).toBe(3);
    expect(data.liandan.danli).toBe(t3.danli - t1.danli);
    expect(data.base.shenyuan).toBe(5);
  });

  it("付费档：神源不足时整笔拒绝（不免费晋一品也不扣费）", () => {
    const { data, id } = upSetup(2);
    const deps = depsWith(5);
    const t2 = alchemistTier(cfg, 2)!;
    data.base.shenyuan = t2.need![1] - 1;
    const before = ensureLiandanState(data).danli;
    const res = promoteLiandan(data, deps, id, { paid: true });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe("insufficient");
    expect(data.roleInfo1.objs[String(id)]!.liandan).toBe(2);
    expect(data.liandan.danli).toBe(before);
    expect(data.base.shenyuan).toBe(t2.need![1] - 1);
  });

  it("付费档：当前品阶 need=0（九品）时不可用，免费档仍可晋十品", () => {
    const top = maxLiandanTier(cfg);
    const { data, id } = upSetup(top - 1, 80);
    const deps = depsWith(6);
    expect(alchemistTier(cfg, top - 1)!.need).toBeNull();
    const paid = promoteLiandan(data, deps, id, { paid: true });
    expect(paid.ok).toBe(false);
    expect(paid.reason).toBe("paid-unavailable");
    expect(data.roleInfo1.objs[String(id)]!.liandan).toBe(top - 1);
    const free = promoteLiandan(data, deps, id);
    expect(free.ok).toBe(true);
    expect(data.roleInfo1.objs[String(id)]!.liandan).toBe(top);
  });

  it("候选面：入门需 stamp 且未入品；晋升级受下一品 realm_id 约束", () => {
    const data = newSave();
    const ready = member(data, { stamp: 1, liandan: 0, jinjie: 1 });
    member(data, { stamp: 0, liandan: 0, jinjie: 1 });
    member(data, { stamp: 1, liandan: 1, jinjie: 1 });
    expect(liandanCandidates(data).map((r) => r.id)).toEqual([ready]);

    const up = upSetup(8, 0);
    const next9 = alchemistTier(cfg, 9)!;
    expect(up.data.roleInfo1.objs[String(up.id)]!.jinjie).toBeLessThan(next9.realmId);
    expect(liandanUpCandidates(up.data, cfg)).toEqual([]);
    up.data.roleInfo1.objs[String(up.id)]!.jinjie = next9.realmId;
    expect(liandanUpCandidates(up.data, cfg).map((r) => r.id)).toEqual([up.id]);
    expect(liandanRolePool(up.data).map((r) => r.id)).toEqual([up.id]);
  });
});

describe("炼丹核心：丹方选配", () => {
  it("6 槽上限：第 7 种被拒绝并给出上限提示", () => {
    const data = newSave();
    ensureLiandanState(data).danli = 100000;
    const ids = liandanPillList(cfg, []).map((p) => p.id);
    for (let i = 0; i < MAX_PILL_SLOTS; i++) expect(togglePill(data, cfg, ids[i]!).ok).toBe(true);
    const seventh = togglePill(data, cfg, ids[6]!);
    expect(seventh.ok).toBe(false);
    expect(seventh.text).toContain(`${MAX_PILL_SLOTS} 种`);
    expect(ensureLiandanState(data).pos.length).toBe(MAX_PILL_SLOTS);
  });

  it("丹力约束：占用超过现有丹力被拒绝并提示丹力不足", () => {
    const data = newSave();
    ensureLiandanState(data).danli = 1;
    const expensive = liandanPillList(cfg, []).find((p) => p.cost > 1)!;
    const res = togglePill(data, cfg, expensive.id);
    expect(res.ok).toBe(false);
    expect(res.reason).toBe("insufficient");
    expect(res.text).toContain("丹力不足");
    expect(ensureLiandanState(data).pos).toEqual([]);
  });

  it("点选切换：已选再点移除并按 need_danli 回退占用", () => {
    const data = newSave();
    ensureLiandanState(data).danli = 100000;
    const pill = liandanPillList(cfg, [])[0]!;
    expect(togglePill(data, cfg, pill.id).ok).toBe(true);
    expect(pillCost(cfg, ensureLiandanState(data).pos)).toEqual({ count: 1, cost: pillInfo(cfg, pill.id)!.cost });
    const rm = togglePill(data, cfg, pill.id);
    expect(rm.ok).toBe(true);
    expect(rm.action).toBe("remove");
    expect(pillCost(cfg, ensureLiandanState(data).pos)).toEqual({ count: 0, cost: 0 });
  });

  it("列表序：已选按 pos 顺序在前，其余按 order 升序", () => {
    const all = liandanPillList(cfg, []);
    const pos = [all[3]!.id, all[0]!.id];
    const list = liandanPillList(cfg, pos);
    expect(list.slice(0, 2).map((p) => p.id)).toEqual(pos);
    const rest = list.slice(2).map((p) => p.order);
    expect([...rest].sort((a, b) => a - b)).toEqual(rest);
  });
});

describe("炼丹核心：结算映射与月修重算", () => {
  it("type1→气血、type2→攻击、type9→修炼、type3/4 各自归位（写反本条必红）", () => {
    const data = newSave();
    const deps = depsWith(7);
    const all = liandanPillList(cfg, []);
    const hp = all.find((p) => p.type === 1)!;
    const att = all.find((p) => p.type === 2)!;
    const def = all.find((p) => p.type === 3)!;
    const sp = all.find((p) => p.type === 4)!;
    const xl = all.find((p) => p.type === 9)!;
    // 映射本身（突变点：把 1/2 写反，下面四个 toBe 立刻红）
    expect(pillEffectKey(1)).toBe("hpAdd");
    expect(pillEffectKey(2)).toBe("attAdd");
    ensureLiandanState(data).pos = [hp.id, att.id, def.id, sp.id, xl.id];

    const res = settleLiandan(data, deps);
    expect(data.liandan.hpAdd).toBe(hp.add);
    expect(data.liandan.attAdd).toBe(att.add);
    expect(data.liandan.defAdd).toBe(def.add);
    expect(data.liandan.spAdd).toBe(sp.add);
    expect(data.liandan.xlAdd).toBe(xl.add);
    expect(res.adds).toEqual({ xlAdd: xl.add, attAdd: att.add, defAdd: def.add, hpAdd: hp.add, spAdd: sp.add });
  });

  it("xlAdd 变化触发全族在修月修重算；仅非修炼丹变化时不重算", () => {
    const data = newSave();
    const deps = depsWith(8);
    const id = member(data, { stamp: 1, liandan: 0, jinjie: 1, body: 0, flairId: 0 }, { gongfaAdd: { exp: 100 } });
    const base = changeRoleExpGet(data, deps, id);
    expect(base).toBeGreaterThan(0);

    const hpPill = liandanPillList(cfg, []).find((p) => p.type === 1)!;
    ensureLiandanState(data).pos = [hpPill.id];
    const plain = settleLiandan(data, deps);
    expect(plain.xlChanged).toBe(false);
    expect(plain.refreshed).toEqual([]);
    expect(getRole3(data, id)!.expDay).toBe(base);

    const xlPill = liandanPillList(cfg, []).find((p) => p.type === 9)!;
    ensureLiandanState(data).pos = [xlPill.id];
    const boosted = settleLiandan(data, deps);
    expect(boosted.xlChanged).toBe(true);
    expect(boosted.refreshed).toContain(id);
    expect(getRole3(data, id)!.expDay).toBeGreaterThan(base);
  });

  it("结算后五值可清零：撤空 pos 再结算，xlAdd 回落并触发重算", () => {
    const data = newSave();
    const deps = depsWith(9);
    const xlPill = liandanPillList(cfg, []).find((p) => p.type === 9)!;
    ensureLiandanState(data).pos = [xlPill.id];
    settleLiandan(data, deps);
    expect(data.liandan.xlAdd).toBe(xlPill.add);
    ensureLiandanState(data).pos = [];
    const res = settleLiandan(data, deps);
    expect(res.xlChanged).toBe(true);
    expect(data.liandan.xlAdd).toBe(0);
  });
});

describe("type 14 初入丹道", () => {
  it("未命中：概率掷点超过 lz_event_rate 523", () => {
    const { data } = intoSetup();
    expect(h14(evCtx(data, [0.9]))).toBeNull();
  });

  it("未命中：未解锁 100004", () => {
    const { data } = intoSetup();
    data.base.openIcon = [];
    expect(h14(evCtx(data, [0]))).toBeNull();
  });

  it("未命中：无合格候选", () => {
    const data = newSave();
    data.base.openIcon = [100004];
    expect(h14(evCtx(data, [0]))).toBeNull();
  });

  it("命中：产 14 包（免费必成档 + 试炼档 + 搁置），且不写盘", () => {
    const { data, id } = intoSetup();
    const snap = JSON.stringify(data);
    const packet = h14(evCtx(data, [0, 0]));
    expect(packet).not.toBeNull();
    expect(packet!.type).toBe(14);
    expect(packet!.roleIds).toEqual([id]);
    expect(packet!.payload!.options.map((o) => o.id)).toEqual(["ld:open", "ld:try", "ld:skip"]);
    expect(JSON.stringify(data)).toBe(snap);
  });

  it("applier 免费档：写盘入门；同一包重复结算不二次计数", () => {
    const { data, id } = intoSetup();
    const packet = h14(evCtx(data, [0, 0]))!;
    const res = a14(evCtx(data, [0]), packet, "ld:open");
    expect(res.ok).toBe(true);
    expect(res.wrote).toBe(true);
    expect(data.liandan.danNum).toBe(1);
    const again = a14(evCtx(data, [0]), packet, "ld:open");
    expect(again.ok).toBe(false);
    expect(data.liandan.danNum).toBe(1);
    expect(data.roleInfo1.objs[String(id)]!.liandan).toBe(1);
  });

  it("applier 试炼档：掷点失败不写盘；成功则入门", () => {
    const { data, id } = intoSetup();
    const packet = h14(evCtx(data, [0, 0]))!;
    const snap = JSON.stringify(data);
    const miss = a14(evCtx(data, [0.999]), packet, "ld:try");
    expect(miss.ok).toBe(false);
    expect(JSON.stringify(data)).toBe(snap);
    const hit = a14(evCtx(data, [0]), packet, "ld:try");
    expect(hit.ok).toBe(true);
    expect(data.roleInfo1.objs[String(id)]!.liandan).toBe(1);
  });

  it("applier 搁置：不写盘且 ok", () => {
    const { data } = intoSetup();
    const packet = h14(evCtx(data, [0, 0]))!;
    const snap = JSON.stringify(data);
    const res = a14(evCtx(data, [0]), packet, "ld:skip");
    expect(res.ok).toBe(true);
    expect(JSON.stringify(data)).toBe(snap);
  });
});

describe("type 15 丹道精进", () => {
  it("未命中：概率掷点超过 lz_event_rate 524", () => {
    const { data } = upSetup(1);
    expect(h15(evCtx(data, [0.9]))).toBeNull();
  });

  it("未命中：未解锁 100004", () => {
    const { data } = upSetup(1);
    data.base.openIcon = [];
    expect(h15(evCtx(data, [0]))).toBeNull();
  });

  it("未命中：无人满足下一品境界", () => {
    const { data } = upSetup(8, 0);
    expect(h15(evCtx(data, [0]))).toBeNull();
  });

  it("命中：免费档 + 付费档（价目取当前品阶 need），且不写盘", () => {
    const { data, id } = upSetup(1);
    data.base.shenyuan = 0; // 本用例验「神源不足→付费档禁用」，与新人礼默认值解耦
    const snap = JSON.stringify(data);
    const packet = h15(evCtx(data, [0, 0]));
    expect(packet).not.toBeNull();
    expect(packet!.type).toBe(15);
    expect(packet!.roleIds).toEqual([id]);
    const t1 = alchemistTier(cfg, 1)!;
    const ids = packet!.payload!.options.map((o) => o.id);
    expect(ids).toEqual(["ld:up", "ld:upPaid", "ld:skip"]);
    const paid = packet!.payload!.options.find((o) => o.id === "ld:upPaid")!;
    expect(paid.cost).toEqual([{ type: t1.need![0], amount: t1.need![1], label: "神源" }]);
    expect(paid.disabled).toBe(true); // 默认神源 0
    expect(JSON.stringify(data)).toBe(snap);
  });

  it("九品（need=0）时付费档隐藏", () => {
    const top = maxLiandanTier(cfg);
    const { data } = upSetup(top - 1, 80);
    const packet = h15(evCtx(data, [0, 0]))!;
    expect(packet.payload!.options.map((o) => o.id)).toEqual(["ld:up", "ld:skip"]);
  });

  it("applier 免费档与付费档各自写盘；付费档扣神源", () => {
    const free = upSetup(1);
    const freePacket = h15(evCtx(free.data, [0, 0]))!;
    const r1 = a15(evCtx(free.data, [0]), freePacket, "ld:up");
    expect(r1.ok).toBe(true);
    expect(free.data.roleInfo1.objs[String(free.id)]!.liandan).toBe(2);

    const paid = upSetup(1);
    const t1 = alchemistTier(cfg, 1)!;
    paid.data.base.shenyuan = t1.need![1];
    const paidPacket = h15(evCtx(paid.data, [0, 0]))!;
    const r2 = a15(evCtx(paid.data, [0]), paidPacket, "ld:upPaid");
    expect(r2.ok).toBe(true);
    expect(paid.data.roleInfo1.objs[String(paid.id)]!.liandan).toBe(3);
    expect(paid.data.base.shenyuan).toBe(0);
  });
});

describe("type 25 出售丹药", () => {
  it("未命中：丹师不足 2 人", () => {
    const data = newSave();
    member(data, { stamp: 1, liandan: 1, jinjie: 5 });
    expect(h25(evCtx(data, [0]))).toBeNull();
  });

  it("未命中：概率掷点超过 lz_event_rate 533", () => {
    const { data } = sellSetup();
    expect(h25(evCtx(data, [0.9]))).toBeNull();
  });

  it("命中：抽 2 人按 liandan 降序，候选不写盘", () => {
    const { data, a, b } = sellSetup();
    const snap = JSON.stringify(data);
    // seq：门槛掷点 → 两个不重复下标（0 与 1）
    const packet = h25(evCtx(data, [0, 0, 0.99]));
    expect(packet).not.toBeNull();
    expect(packet!.type).toBe(25);
    const ids = packet!.payload!.options.map((o) => o.id);
    expect(ids[0]).toBe(`ld:sell:${b}`);
    expect(ids[1]).toBe(`ld:sell:${a}`);
    expect(ids[ids.length - 1]).toBe("ld:skip");
    expect(JSON.stringify(data)).toBe(snap);
  });

  it("applier 成败两档：成功发 award，失败发 [award[0],3]，两档都 wrote", () => {
    const { data, b } = sellSetup();
    const t2 = alchemistTier(cfg, 2)!;
    expect(t2.award).not.toBeNull();
    expect(t2.award![0]).toBe(2); // 表中 award 均以仙晶计
    const packet = h25(evCtx(data, [0, 0, 0.99]))!;
    const optId = `ld:sell:${b}`;

    const before = data.base.diamond;
    const success = a25(evCtx(data, [0]), packet, optId);
    expect(success.ok).toBe(true);
    expect(success.wrote).toBe(true);
    expect(data.base.diamond).toBe(before + t2.award![1]);

    const beforeFail = data.base.diamond;
    // 二品 rate<100（表中 95）：掷 0.999 → 100 > rate
    const fail = a25(evCtx(data, [0.999]), packet, optId);
    expect(fail.ok).toBe(false);
    expect(fail.wrote).toBe(true);
    expect(data.base.diamond).toBe(beforeFail + 3);
  });

  it("applier 搁置：不写盘", () => {
    const { data } = sellSetup();
    const packet = h25(evCtx(data, [0, 0, 0.99]))!;
    const snap = JSON.stringify(data);
    const res = a25(evCtx(data, [0]), packet, "ld:skip");
    expect(res.ok).toBe(true);
    expect(JSON.stringify(data)).toBe(snap);
  });
});

describe("domain 形状与窗口", () => {
  it("domain：line=炼丹线，handlers/appliers 覆盖 14/15/25", () => {
    expect(domain.line).toBe("炼丹线");
    for (const t of [14, 15, 25]) {
      expect(typeof domain.handlers[t]).toBe("function");
      expect(typeof domain.appliers[t]).toBe("function");
    }
  });

  it("registry：id / title / 入口契约", () => {
    expect(windows.map((w) => w.id)).toEqual(["liandan.pool"]);
    const w = windows[0]!;
    expect(w.title).toBe("炼丹");
    expect(w.entry).toEqual({ group: "经营", label: "炼丹", order: 20, openId: 100004 });
    expect(typeof w.render).toBe("function");
  });

  it("十品名录：liandanTierCounts 覆盖全表且计数与在世丹师一致", () => {
    const { data } = sellSetup();
    const rows = liandanTierCounts(data, cfg);
    expect(rows.length).toBe((cfg.rows("lz_alchemist") as unknown[]).length);
    const sum = rows.reduce((s, r) => s + r.count, 0);
    expect(sum).toBe(liandanRolePool(data).length);
    expect(rows.find((r) => r.tier.id === 1)!.count).toBe(1);
    expect(rows.find((r) => r.tier.id === 2)!.count).toBe(1);
  });

  it("renderToString 不抛错（空档与有丹方/丹师两种状态）", () => {
    const fakeCtx = (data: SaveData) => ({
      data, mutate: (fn: () => void) => fn(), close: () => undefined,
      open: () => undefined, payload: undefined, refresh: () => undefined,
    });
    expect(() => renderToString(createElement(LiandanWindow, { ctx: fakeCtx(newSave()) }))).not.toThrow();
    const { data } = sellSetup();
    ensureLiandanState(data).danli = 100000;
    const pill = liandanPillList(cfg, [])[0]!;
    expect(togglePill(data, cfg, pill.id).ok).toBe(true);
    const html = renderToString(createElement(LiandanWindow, { ctx: fakeCtx(data) }));
    expect(html).toContain("炼丹");
    expect(html).toContain("结算丹方");
    expect(html).toContain("丹道入门");
  });
});
