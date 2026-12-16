/**
 * 境界子线（结丹三子项手动升阶）单测。
 * 原文口径：WTufashijian58.upEven —— grade<6 的结丹子项合并 up_need 扣费后，
 * 在 lz_jiedan 同 type 组内抽 grade+1 行写入，impetus 累加差额，最后重算月修。
 * 入口位置差异（成员详情 vs 原文结果窗）见回传与 tests/fixtures/P2-本地兜底与已知差异.md。
 */
import { describe, it, expect } from "vitest";
import { renderToString } from "react-dom/server";
import React from "react";
import { newSave, addMember, depsWith } from "./fixture-helpers.js";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import { addConst } from "../../src/core/settlement.js";
import { danUpgradeCost, sublineView, upgradeDanThree } from "../../src/core/subline.js";
import { MemberDetailView } from "../../src/ui/windows/MemberDetail.js";

interface JdRow { id: number; type: number; name: string; grade: number; up_need: string | number; impetus: number }
const JD = defaultGameConfig.rows("lz_jiedan") as unknown as JdRow[];
const idOf = (type: number, grade: number): number => {
  const row = JD.find((r) => r.type === type && r.grade === grade);
  if (!row) throw new Error("lz_jiedan 缺行 type=" + type + " grade=" + grade);
  return row.id;
};
const rowOf = (id: number): JdRow => JD.find((r) => r.id === id) as JdRow;

function makeDanMember(): { data: ReturnType<typeof newSave>; id: number } {
  const data = newSave();
  const id = addMember(
    data,
    { jinjie: 50, xing: "王", ming: "甲" },
    { danX: idOf(1, 3), danW: idOf(2, 3), danG: idOf(3, 3) },
  );
  addConst(data, [4, 500]);
  return { data, id };
}

describe("sublineView：7 子线展示面", () => {
  it("按原作 dengxian 顺序映射 7 项，并带出名称/品阶/加成/声望", () => {
    const { data, id } = makeDanMember();
    const view = sublineView(data, depsWith(42), id);
    expect(view.map((v) => v.label)).toEqual(["引气", "凝元", "道基", "结丹·丹元", "结丹·丹纹", "结丹·丹光", "洞天"]);
    const dan = view[3];
    expect(dan.id).toBe(idOf(1, 3));
    expect(dan.name).toBe(String(rowOf(idOf(1, 3)).name ?? "未知"));
    expect(dan.grade).toBe(3);
    expect(dan.upgrade).toBe(true);
    // 非结丹子线没有 upgrade 字段（原文无升级入口）
    expect(view[0].upgrade).toBeUndefined();
    expect(view[6].upgrade).toBeUndefined();
  });

  it("缺 roleInfo3 / 字段为 0 时回「未知」且不抛错", () => {
    const data = newSave();
    const view = sublineView(data, depsWith(42), 999999);
    expect(view).toHaveLength(7);
    for (const item of view) {
      expect(item.name).toBe("未知");
      expect(item.id).toBe(0);
      expect(item.grade).toBe(0);
    }
  });
});

describe("danUpgradeCost：合并 up_need", () => {
  it("三项 grade<6 时按 [首项 type, Σamount] 合并", () => {
    const { data, id } = makeDanMember();
    const expected = [rowOf(idOf(1, 3)), rowOf(idOf(2, 3)), rowOf(idOf(3, 3))]
      .reduce((sum, r) => sum + Number(String(r.up_need).split("|")[1]), 0);
    const cost = danUpgradeCost(data, depsWith(42), id);
    expect(cost).not.toBeNull();
    expect(cost![0]).toBe(Number(String(rowOf(idOf(1, 3)).up_need).split("|")[0]));
    expect(cost![1]).toBe(expected);
  });

  it("已 grade 6 的子项跳过、不计费；三项全满返回 null", () => {
    const data = newSave();
    const full = idOf(1, 6);
    const id = addMember(data, { jinjie: 60 }, { danX: full, danW: idOf(2, 3), danG: idOf(3, 3) });
    addConst(data, [4, 500]);
    const cost = danUpgradeCost(data, depsWith(42), id);
    const twoItems = Number(String(rowOf(idOf(2, 3)).up_need).split("|")[1]) + Number(String(rowOf(idOf(3, 3)).up_need).split("|")[1]);
    expect(cost![1]).toBe(twoItems);

    const data2 = newSave();
    const id2 = addMember(data2, { jinjie: 60 }, { danX: idOf(1, 6), danW: idOf(2, 6), danG: idOf(3, 6) });
    expect(danUpgradeCost(data2, depsWith(42), id2)).toBeNull();
  });
});

describe("upgradeDanThree：末步落盘", () => {
  it("三子项各升一级（同 type 的 grade+1），声望按差额累加，月修重算", () => {
    const { data, id } = makeDanMember();
    const before = {
      x: rowOf(Number((data.roleInfo3.objs[String(id)] as unknown as Record<string, number>).danX)),
      w: rowOf(Number((data.roleInfo3.objs[String(id)] as unknown as Record<string, number>).danW)),
      g: rowOf(Number((data.roleInfo3.objs[String(id)] as unknown as Record<string, number>).danG)),
      impetus: Number(data.shijiaInfo.impetus),
      gold: data.base.gold,
    };
    const cost = danUpgradeCost(data, depsWith(42), id)!;
    const poolOf = (t: number): number => (t === 1 ? data.base.gold : t === 2 ? data.base.diamond : t === 3 ? data.base.tuiyan : t === 4 ? data.base.shenyuan : data.dazhenInfo.num);
    const pool0 = poolOf(cost[0]);
    const res = upgradeDanThree(data, depsWith(42), id);
    expect(res.ok).toBe(true);
    const r3 = data.roleInfo3.objs[String(id)] as unknown as Record<string, number>;
    const after = { x: rowOf(r3.danX), w: rowOf(r3.danW), g: rowOf(r3.danG) };
    expect(after.x.grade).toBe(before.x.grade + 1);
    expect(after.w.grade).toBe(before.w.grade + 1);
    expect(after.g.grade).toBe(before.g.grade + 1);
    expect(after.x.type).toBe(1);
    expect(after.w.type).toBe(2);
    expect(after.g.type).toBe(3);
    const delta = (after.x.impetus - before.x.impetus) + (after.w.impetus - before.w.impetus) + (after.g.impetus - before.g.impetus);
    expect(Number(data.shijiaInfo.impetus)).toBe(before.impetus + delta);
    expect(poolOf(cost[0])).toBe(pool0 - cost[1]);
    // 月修被重算：expDay 是有限非负数
    expect(Number((data.roleInfo3.objs[String(id)] as unknown as { expDay: number }).expDay)).toBeGreaterThanOrEqual(0);
  });

  it("同种子同初始档 → 抽到同一组新行（确定性）", () => {
    const a = makeDanMember();
    const b = makeDanMember();
    upgradeDanThree(a.data, depsWith(42), a.id);
    upgradeDanThree(b.data, depsWith(42), b.id);
    const ra = a.data.roleInfo3.objs[String(a.id)] as unknown as Record<string, number>;
    const rb = b.data.roleInfo3.objs[String(b.id)] as unknown as Record<string, number>;
    expect([ra.danX, ra.danW, ra.danG]).toEqual([rb.danX, rb.danW, rb.danG]);
  });

  it("资源不足：ok=false，且 roleInfo3 / shijiaInfo / base 一个字段都不改", () => {
    const { data, id } = makeDanMember();
    // 结丹 up_need 真表是「2|5」（仙晶），按 cost[0] 把对应资源清空，避免写死资源类型。
    const cost = danUpgradeCost(data, depsWith(42), id)!;
    if (cost[0] === 2) data.base.diamond = 0;
    else if (cost[0] === 1) data.base.gold = 0;
    else if (cost[0] === 3) data.base.tuiyan = 0;
    else if (cost[0] === 4) data.base.shenyuan = 0;
    else data.dazhenInfo.num = 0;
    data.base.shenyuan = 0;
    const snap = JSON.stringify({
      r3: data.roleInfo3.objs[String(id)],
      shijia: data.shijiaInfo,
      base: data.base,
    });
    const res = upgradeDanThree(data, depsWith(42), id);
    expect(res.ok).toBe(false);
    expect(res.changes).toEqual([]);
    expect(JSON.stringify({ r3: data.roleInfo3.objs[String(id)], shijia: data.shijiaInfo, base: data.base })).toBe(snap);
  });

  it("已满 grade 6 的子项跳过并只升其余项", () => {
    const data = newSave();
    const id = addMember(data, { jinjie: 60 }, { danX: idOf(1, 6), danW: idOf(2, 3), danG: idOf(3, 3) });
    addConst(data, [4, 500]);
    const res = upgradeDanThree(data, depsWith(7), id);
    expect(res.ok).toBe(true);
    const r3 = data.roleInfo3.objs[String(id)] as unknown as Record<string, number>;
    expect(r3.danX).toBe(idOf(1, 6));
    expect(rowOf(r3.danW).grade).toBe(4);
    expect(rowOf(r3.danG).grade).toBe(4);
    expect(res.changes.map((c) => c.key)).toEqual(["danW", "danG"]);
  });
});

describe("MemberDetail 仙路区块：渲染冒烟", () => {
  const ctxOf = (data: ReturnType<typeof newSave>, roleId: number) => ({
    data,
    mutate: (fn: () => void) => fn(),
    close: () => undefined,
    open: () => undefined,
    payload: { roleId },
    refresh: () => undefined,
  });

  it("有待升项时渲染出「升阶」按钮与成本", () => {
    const { data, id } = makeDanMember();
    const html = renderToString(React.createElement(MemberDetailView, { ctx: ctxOf(data, id) as never }));
    expect(html).toContain("仙路");
    expect(html).toContain("升阶");
    expect(html).toContain("结丹三子项可升阶");
  });

  it("无可升项时提示已至最高品阶、不出现死按钮", () => {
    const data = newSave();
    const id = addMember(data, { jinjie: 60 }, { danX: idOf(1, 6), danW: idOf(2, 6), danG: idOf(3, 6) });
    const html = renderToString(React.createElement(MemberDetailView, { ctx: ctxOf(data, id) as never }));
    expect(html).toContain("结丹三子项已至最高品阶");
    expect(html).not.toContain("结丹三子项可升阶");
  });
});
