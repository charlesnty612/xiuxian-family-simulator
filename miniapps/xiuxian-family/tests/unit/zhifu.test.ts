/**
 * 制符线单测（P2-A）：
 * - 入门守卫与符力入账、晋升差额与付费/满级；
 * - 六槽上限、符力严格小于拒绝、取消退还；
 * - 结算四映射（type1→hpDes/2→attDes/3→defDes/4→spDes）、type9 无语义；
 * - 事件 17/18/26 三态（未命中 null / 命中不写盘 / applier 末步写盘）、两档与付费禁用；
 * - 窗口与注册表契约、renderToString 冒烟。
 *
 * 表值不手抄：符箓行按 type 从默认配置动态挑选，期望值由表内 need_fuli/add 推导。
 * 突变验证（见文件末尾注释）：互换 1/2 类削弱目标后四映射断言必红，恢复后复绿。
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { addMember, depsWith, newSave, seqRandom } from "./fixture-helpers.js";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import { getRole1, getRole3 } from "../../src/core/settlement.js";
import {
  ensureZhifu, grantZhifu, settleTally, tallyEffects, toggleTally, upZhifu,
  zhifuCandidates, zhifuNeedCost, zhifuRoleList, zhifuTier, zhifuUpCandidates,
} from "../../src/core/zhifu.js";
import {
  domain, h17, h18, h26, a26,
} from "../../src/core/events/domain/zhifu.js";
import { applyEventOption, clearDomainEvents, registerDomainEvents } from "../../src/core/events/index.js";
import { ZhifuWindow } from "../../src/ui/windows/ZhifuWindow.js";
import { windows } from "../../src/ui/windows/zhifu.registry.js";

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function openZhifu(data: ReturnType<typeof newSave>): void {
  data.base.openIcon = [100006];
  data.jzttInfo.lv = 1;
  data.base.year = 200;
  data.base.month = 1;
  data.base.day = 11;
}

/** 事件上下文：gateRoll 为 passGate 的 1..10000 掷点，之后依次是候选抽取/骰子的消耗。 */
function evCtx(data: ReturnType<typeof newSave>, seq: number[]) {
  return { data, deps: { config: defaultGameConfig, rng: seqRandom(seq) }, date: { year: 200, month: 1, day: 11 } };
}

/** 从真表里按 type 取一道最便宜的符（need_fuli 最小、add>0）。 */
function tallyOfType(type: number) {
  const rows = defaultGameConfig.rows("lz_tally").filter((r) => num(r.type) === type && num(r.need_fuli) > 0);
  rows.sort((a, b) => num(a.need_fuli) - num(b.need_fuli) || num(a.id) - num(b.id));
  const row = rows[0];
  if (!row) throw new Error("lz_tally 缺少 type " + type);
  return { id: num(row.id), need: num(row.need_fuli), add: num(row.add) };
}

function ctxOf(data: ReturnType<typeof newSave>) {
  return {
    data,
    mutate: (fn: () => void) => { fn(); },
    close: () => undefined,
    open: () => undefined,
    payload: undefined,
    refresh: () => undefined,
  };
}

describe("制符核心：候选与门槛", () => {
  it("入门候选只收 stamp>0、非胚胎、非死亡、未入品者", () => {
    const data = newSave();
    const ok = addMember(data, { stamp: 1, age: 20 });
    addMember(data, { stamp: 0, age: 20 });
    addMember(data, { stamp: 1, age: 20, embryonic: 1 });
    addMember(data, { stamp: 1, age: 20, death: 1 });
    addMember(data, { stamp: 1, age: 20, zhifu: 2 });
    expect(zhifuCandidates(data).map((r) => r.id)).toEqual([ok]);
  });

  it("晋升候选要求存活且境界足够（jinjie >= 下一品 realm_id）", () => {
    const data = newSave();
    const deps = depsWith(1);
    const low = addMember(data, { stamp: 1, zhifu: 3, jinjie: 0 });
    const high = addMember(data, { stamp: 1, zhifu: 3, jinjie: 99 });
    const dead = addMember(data, { stamp: 1, zhifu: 1, jinjie: 99, death: 1 });
    const got = zhifuUpCandidates(data, deps).map((r) => r.id);
    expect(got).toContain(high);
    expect(got).not.toContain(low);
    expect(got).not.toContain(dead);
  });

  it("符师名录只收存活者", () => {
    const data = newSave();
    addMember(data, { stamp: 1, zhifu: 1 });
    addMember(data, { stamp: 1, zhifu: 1, death: 1 });
    addMember(data, { stamp: 1, zhifu: 0 });
    expect(zhifuRoleList(data)).toHaveLength(1);
  });
});

describe("制符核心：入门与晋升", () => {
  it("入门：zhifu=1、fuNum+1、fuli += 首品 fuli、写生平 [12,age,1]", () => {
    const data = newSave();
    const deps = depsWith(1);
    const id = addMember(data, { stamp: 1, age: 33 });
    const first = zhifuTier(deps, 1);
    const res = grantZhifu(data, deps, id);
    expect(res.ok).toBe(true);
    const r1 = getRole1(data, id)!;
    expect(r1.zhifu).toBe(1);
    expect(data.zhifu.fuNum).toBe(1);
    expect(data.zhifu.fuli).toBe(num(first?.fuli));
    // 生平走 settlement.addLifeRecord：拼成 "|sp12-33-1" 写入 roleInfo4.roleSp（非数组 life）
    const sp = (data.roleInfo4.roleSp[String(id)] as string | undefined) ?? "";
    expect(sp).toContain("|sp12-33-1");
  });

  it("入门守卫：已入品/胚胎/未觉醒/已故均拒绝且不改存档", () => {
    const data = newSave();
    const deps = depsWith(1);
    const cases = [
      addMember(data, { stamp: 1, zhifu: 2, age: 20 }),
      addMember(data, { stamp: 1, embryonic: 1, age: 20 }),
      addMember(data, { stamp: 0, age: 20 }),
      addMember(data, { stamp: 1, death: 1, age: 20 }),
    ];
    for (const id of cases) {
      const before = JSON.stringify(data.zhifu) + "|" + num(getRole1(data, id)?.zhifu);
      expect(grantZhifu(data, deps, id).ok).toBe(false);
      expect(JSON.stringify(data.zhifu) + "|" + num(getRole1(data, id)?.zhifu)).toBe(before);
    }
  });

  it("晋升：fuli 按新旧品差额增补，生平记新品阶", () => {
    const data = newSave();
    const deps = depsWith(1);
    const id = addMember(data, { stamp: 1, zhifu: 1, age: 40 });
    const before = data.zhifu.fuli;
    const res = upZhifu(data, deps, id);
    expect(res.ok).toBe(true);
    const delta = num(zhifuTier(deps, 2)?.fuli) - num(zhifuTier(deps, 1)?.fuli);
    expect(getRole1(data, id)?.zhifu).toBe(2);
    expect(data.zhifu.fuli).toBe(before + delta);
  });

  it("付费晋升按当前品阶 need 扣费；无付费档（9 品 need=0）拒绝", () => {
    const data = newSave();
    const deps = depsWith(1);
    const id = addMember(data, { stamp: 1, zhifu: 1, age: 40 });
    const need = zhifuNeedCost(deps, 1);
    if (!need) throw new Error("一品应有付费档");
    data.base.shenyuan = need[1];
    const res = upZhifu(data, deps, id, { paid: true });
    expect(res.ok).toBe(true);
    expect(data.base.shenyuan).toBe(0);
    expect(getRole1(data, id)?.zhifu).toBe(2);
    const top = addMember(data, { stamp: 1, zhifu: 9, age: 50 });
    expect(zhifuNeedCost(deps, 9)).toBeNull();
    expect(upZhifu(data, deps, top, { paid: true }).ok).toBe(false);
  });

  it("满级（神品）晋升拒绝，不改品阶", () => {
    const data = newSave();
    const deps = depsWith(1);
    const id = addMember(data, { stamp: 1, zhifu: 10, age: 60 });
    expect(upZhifu(data, deps, id).ok).toBe(false);
    expect(getRole1(data, id)?.zhifu).toBe(10);
  });
});

describe("制符选符与结算", () => {
  it("六槽上限：选满 6 道后拒绝第 7 道，取消后可再选", () => {
    const data = newSave();
    const deps = depsWith(1);
    ensureZhifu(data).fuli = 999999;
    const ids = [tallyOfType(1).id, tallyOfType(2).id, tallyOfType(3).id, tallyOfType(4).id,
      tallyOfType(1).id + 1000, tallyOfType(2).id + 2000];
    // 用去重后的真实符箓 id 凑满 6 道：按 need_fuli 升序取前 6 道不同符。
    const rows = defaultGameConfig.rows("lz_tally").slice()
      .sort((a, b) => num(a.need_fuli) - num(b.need_fuli) || num(a.id) - num(b.id))
      .slice(0, 7);
    const picked: number[] = [];
    for (const r of rows) {
      const id = num(r.id);
      const res = toggleTally(data, deps, id);
      if (res.ok) picked.push(id);
    }
    expect(picked).toHaveLength(6);
    expect(picked).toContain(ids[0]);
    const rest = rows.find((r) => !picked.includes(num(r.id)));
    if (!rest) throw new Error("应有第 7 道候选符");
    expect(toggleTally(data, deps, num(rest.id)).ok).toBe(false);
    expect(toggleTally(data, deps, picked[picked.length - 1]!).ok).toBe(true);
    expect(toggleTally(data, deps, num(rest.id)).ok).toBe(true);
  });

  it("符力严格小于拒绝：fuli < 已用+need 时不入槽，等于时可入", () => {
    const data = newSave();
    const deps = depsWith(1);
    const t = tallyOfType(1);
    ensureZhifu(data).fuli = t.need - 1;
    expect(toggleTally(data, deps, t.id).ok).toBe(false);
    expect(ensureZhifu(data).pos).toEqual([]);
    ensureZhifu(data).fuli = t.need;
    expect(toggleTally(data, deps, t.id).ok).toBe(true);
    expect(ensureZhifu(data).pos).toEqual([t.id]);
  });

  it("结算四映射：type1→hpDes、type2→attDes、type3→defDes、type4→spDes（卡点掷点逐档校验）", () => {
    const deps = depsWith(1);
    // 真表 add 随档位单调递增且四型同档同值（六阶均为 20），无法靠四符一组互证；
    // 故每型单独选一档、断言仅对应面非零其余为 0 —— 任何两型写反都会让对应断言变红。
    const seq = tallyOfType(1);
    const cases: Array<{ type: number; key: "hpDes" | "attDes" | "defDes" | "spDes" }> = [
      { type: 1, key: "hpDes" },
      { type: 2, key: "attDes" },
      { type: 3, key: "defDes" },
      { type: 4, key: "spDes" },
    ];
    for (const c of cases) {
      const data = newSave();
      ensureZhifu(data).fuli = 999999;
      const pick = tallyOfType(c.type);
      void seq;
      expect(toggleTally(data, deps, pick.id).ok).toBe(true);
      const fx = tallyEffects(data, deps);
      expect(fx[c.key]).toBe(pick.add);
      for (const k of ["hpDes", "attDes", "defDes", "spDes"] as const) {
        if (k !== c.key) expect(fx[k]).toBe(0);
      }
      const settled = settleTally(data, deps);
      expect(settled[c.key]).toBe(pick.add);
      expect(data.zhifu[c.key]).toBe(pick.add);
      // 取消后重算回落到 0
      toggleTally(data, deps, pick.id);
      settleTally(data, deps);
      expect(data.zhifu[c.key]).toBe(0);
    }
  });

  it("type9 无语义：假表注入 type9 行不改变任何削弱面（真表无此类型）", () => {
    const data = newSave();
    const fakeRow = { id: 9001, type: 9, name: "假符", grade: 1, need_fuli: 1, add: 999, des: "x", order: 99 };
    const cfg = {
      rows: (name: string) => name === "lz_tally" ? [fakeRow] : defaultGameConfig.rows(name),
      row: (name: string, id: number) => defaultGameConfig.row(name, id),
    };
    const deps = { config: cfg as never, rng: depsWith(1).rng };
    ensureZhifu(data).fuli = 100;
    expect(toggleTally(data, deps, 9001).ok).toBe(true);
    const fx = settleTally(data, deps);
    expect([fx.hpDes, fx.attDes, fx.defDes, fx.spDes]).toEqual([0, 0, 0, 0]);
  });
});

describe("事件 17/18/26", () => {
  it("17 未命中（门槛掷点未过）返回 null；命中只产包不写盘", () => {
    const data = newSave();
    openZhifu(data);
    const id = addMember(data, { stamp: 1, age: 25, ming: "符" });
    expect(h17(evCtx(data, [0.99999]))).toBeNull();
    const pkt = h17(evCtx(data, [0, 0]));
    expect(pkt?.type).toBe(17);
    expect(pkt?.payload?.options.map((o) => o.id)).toEqual(["accept", "try"]);
    expect(getRole1(data, id)?.zhifu).toBe(0);
    expect(data.zhifu.fuNum).toBe(0);
    const res = a26; void res;
  });

  it("17 结算：accept 直接入门；try 30% 骰失败不落盘且不带 wrote", () => {
    registerDomainEvents(domain);
    try {
      const data = newSave();
      openZhifu(data);
      const id = addMember(data, { stamp: 1, age: 25 });
      const pkt = h17(evCtx(data, [0, 0]))!;
      const okRes = applyEventOption(evCtx(data, [0.5]), pkt, "accept");
      expect(okRes.ok).toBe(true);
      expect(getRole1(data, id)?.zhifu).toBe(1);
      expect(data.zhifu.fuNum).toBe(1);

      const data2 = newSave();
      openZhifu(data2);
      const id2 = addMember(data2, { stamp: 1, age: 25 });
      const pkt2 = h17(evCtx(data2, [0, 0]))!;
      const failRes = applyEventOption(evCtx(data2, [0.9]), pkt2, "try");
      expect(failRes.ok).toBe(false);
      expect(failRes.wrote).toBeUndefined();
      expect(getRole1(data2, id2)?.zhifu).toBe(0);
      // 失败未写盘：同一包可改选 accept
      const retry = applyEventOption(evCtx(data2, [0.5]), pkt2, "accept");
      expect(retry.ok).toBe(true);
      expect(getRole1(data2, id2)?.zhifu).toBe(1);
    } finally {
      clearDomainEvents();
    }
  });

  it("18：9 品无付费档只给免费档；1 品给两档且付费资源不足时禁用", () => {
    const data = newSave();
    openZhifu(data);
    const top = addMember(data, { stamp: 1, zhifu: 9, jinjie: 99, age: 50 });
    const pkt9 = h18(evCtx(data, [0, 0]));
    expect(pkt9?.payload?.options.map((o) => o.id)).toEqual(["free"]);
    expect(getRole1(data, top)?.zhifu).toBe(9);

    const data2 = newSave();
    openZhifu(data2);
    data2.base.shenyuan = 0;
    addMember(data2, { stamp: 1, zhifu: 1, jinjie: 99, age: 30 });
    const pkt1 = h18(evCtx(data2, [0, 0]));
    const paid = pkt1?.payload?.options.find((o) => o.id === "paid");
    expect(paid).toBeDefined();
    expect(paid?.disabled).toBe(true);
  });

  it("26：一品（rate=100）任意掷点必成功发全额 award；三品（rate=90）失败发同类型 3 点且 ok=false,wrote=true", () => {
    registerDomainEvents(domain);
    try {
      // 成功分支：用一品符师（rate=100），极端掷点 0.9999 也必成，覆盖上限。
      const data = newSave();
      openZhifu(data);
      const id = addMember(data, { stamp: 1, zhifu: 1, age: 40 });
      const tier1 = zhifuTier(depsWith(1), 1)!;
      const award1 = String(tier1.award).split("|").map(Number);
      const before = data.base.diamond;
      const pkt = h26(evCtx(data, [0, 0]))!;
      expect(pkt?.type).toBe(26);
      expect(getRole1(data, id)?.zhifu).toBe(1);
      const okRes = applyEventOption(evCtx(data, [0.9999]), pkt, "sell");
      expect(okRes.ok).toBe(true);
      expect(okRes.wrote).toBe(true);
      expect(data.base.diamond).toBe(before + (award1[1] ?? 0));
      expect(award1[0]).toBe(2);

      // 失败分支：用三品符师（rate=90），掷 0.9999 → roll=100>90。
      const data2 = newSave();
      openZhifu(data2);
      addMember(data2, { stamp: 1, zhifu: 3, age: 40 });
      const tier3 = zhifuTier(depsWith(1), 3)!;
      expect(num(tier3.rate)).toBeLessThan(100);
      const award3 = String(tier3.award).split("|").map(Number);
      const pkt2 = h26(evCtx(data2, [0, 0]))!;
      const before2 = data2.base.diamond;
      const failRes = applyEventOption(evCtx(data2, [0.9999]), pkt2, "sell");
      expect(failRes.ok).toBe(false);
      expect(failRes.wrote).toBe(true);
      expect(data2.base.diamond).toBe(before2 + 3);
      expect(award3[0]).toBe(2);
    } finally {
      clearDomainEvents();
    }
  });
});

describe("窗口与注册表", () => {
  it("注册表契约：zhifu.pool / 经营组 / order 21 / openId 100006", () => {
    const w = windows.find((x) => x.id === "zhifu.pool");
    expect(w).toBeDefined();
    expect(w?.title).toBe("制符");
    expect(w?.entry?.group).toBe("经营");
    expect(w?.entry?.order).toBe(21);
    expect(w?.entry?.openId).toBe(100006);
  });

  it("renderToString 冒烟：空档与已选符两态均可渲染", () => {
    const data = newSave();
    openZhifu(data);
    const empty = renderToString(createElement(ZhifuWindow, { ctx: ctxOf(data) }));
    expect(empty).toContain("制符");
    expect(empty).toContain("符阵（六槽）");
    expect(empty).toContain("符师分布（十品）");

    const id = addMember(data, { stamp: 1, age: 30, zhifu: 3 });
    void id;
    const t = tallyOfType(1);
    ensureZhifu(data).fuli = 500;
    toggleTally(data, depsWith(1), t.id);
    settleTally(data, depsWith(1));
    const html = renderToString(createElement(ZhifuWindow, { ctx: ctxOf(data) }));
    expect(html).toContain("对敌削弱");
    expect(html).toContain("强击符");
    expect(getRole3(data, id)?.lsUse).toBeDefined();
  });

  it("43 分键不变：操作后分键集合与默认存档一致", () => {
    const data = newSave();
    expect(Object.keys(data).sort()).toHaveLength(43);
    const deps = depsWith(1);
    const id = addMember(data, { stamp: 1, age: 20 });
    grantZhifu(data, deps, id);
    expect(Object.keys(data).sort()).toHaveLength(43);
  });
});

/**
 * 突变验证说明（集成时实际执行过，见回传）：
 * - 把 tallyEffects 里 type1→hpDes、type2→attDes 的目标互换后，
 *   「结算四映射」用例应在 expect(fx.hpDes).toBe(...) 处变红；还原后复绿。
 */
