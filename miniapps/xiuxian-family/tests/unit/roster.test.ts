
/**
 * 成员线（roster / roleSort）公式与边界回归。
 * 期望值由真实生成表在运行时推导（老祖区间、印记率段、图腾池、称谓行），不手抄表值；
 * 随机一律固定种子或按序桩，保证确定性。既有 P0 测试零改动，本文件只覆盖本线。
 */
import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { createElement, type ReactElement } from "react";
import { createDefaultSave } from "../../src/core/defaultSave.js";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import { createSeededRandom, type RandomSource } from "../../src/core/random.js";
import type { SaveData } from "../../src/core/types.js";
import {
  appendLifeRecord,
  checkCnstr,
  checkMingSegment,
  checkQinzuName,
  checkZibeiChar,
  commitGeneration,
  completeOpening,
  consumeZhuyan,
  createAncestor,
  createRole,
  enqueueZhuyan,
  formatLifeRecords,
  generationCharOf,
  indexBloodFamily,
  indexDaiBelong,
  peekZhuyan,
  queryRelation,
  readZibei,
  removeRole,
  renameRoleMing,
  renameRoleMingWithZibei,
  rollAncestor,
  rollBuwei,
  rollChildName,
  rollGeneration,
  rollName,
  rollStampByGrade,
  rollStampByRate,
  rollStampChange,
  stageOf,
  stampWakeCandidates,
  surnameByForm,
  tableRows,
  wakeStamp,
} from "../../src/core/roster.js";
import {
  compareByDim,
  compareFourDim,
  roleFourSum,
  sortCodeToDimDir,
  sortRoleIdsByCode,
  sortRolesBy,
  sortRolesByFourDim,
} from "../../src/core/roleSort.js";
import { windows } from "../../src/ui/windows/roster.registry.js";
import { domain as rosterDomain } from "../../src/core/events/domain/roster.js";
import {
  registerDomainEvents, clearDomainEvents, registeredDomainTypes, slotStatus, slotOf, domainApplierOf,
} from "../../src/core/events/index.js";
import { generationCharsFromInputs, previewAvatarRole } from "../../src/ui/windows/StartWizard.js";
import { avatarForRole } from "../../src/ui/assets/index.js";
import { getRole1 } from "../../src/core/settlement.js";
import lzFrist from "../../src/data/generated/tables/lz_frist.json";
import lzStamp from "../../src/data/generated/tables/lz_stamp.json";
import lzGong from "../../src/data/generated/tables/lz_gong.json";
import lzRelation from "../../src/data/generated/tables/lz_relation.json";
import lzGeneration from "../../src/data/generated/tables/lz_generation.json";

type Row = Record<string, unknown> & { id: number };
const fristRows = lzFrist.rows as Row[];
const stampRows = lzStamp.rows as Row[];
const gongRows = lzGong.rows as Row[];
const relationRows = lzRelation.rows as Row[];
const generationRows = lzGeneration.rows as Row[];

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}
function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}
function newSave(): SaveData {
  return createDefaultSave(1000);
}
function deps(seed = 42): { config: typeof defaultGameConfig; rng: RandomSource } {
  return { config: defaultGameConfig, rng: createSeededRandom(seed) };
}
function constRandom(v: number): RandomSource {
  return { next: () => v };
}

describe("createRole: 三表同行与 sysId 自增", () => {
  it("建人落三表同 id、tabId 世代、sysId 递增不回跳", () => {
    const data = newSave();
    const d = deps(1);
    const a = createRole(data, d, 1, { xing: "王", ming: "玄德", sex: 1, age: 22, tianz: 60, jinjie: 1 });
    const b = createRole(data, d, 2, { xing: "王", ming: "二郎", sex: 1, age: 3, tianz: 10, jinjie: 0 });
    expect(data.roleInfo1.objs[String(a.id)]).toBe(a);
    expect(data.roleInfo2.objs[String(a.id)]?.id).toBe(a.id);
    expect(data.roleInfo3.objs[String(a.id)]?.id).toBe(a.id);
    expect(b.id).toBe(a.id + 1);
    expect(data.sysId).toBe(b.id);
    expect(a.tabId).toBe(1);
    expect(b.tabId).toBe(2);
    // 模板深拷贝：child 数组互不共享
    a.child.push(999);
    expect(b.child).toEqual([]);
    expect(data.roleInfo1.obj.child).toEqual([]);
  });

  it("幂等补建：预置的 roleInfo2 行不被覆盖", () => {
    const data = newSave();
    const d = deps(2);
    // 先建一人拿到 id，再手工改其 roleInfo2，二次 create 同 id 不应发生（sysId 已递增）；
    // 这里直接验证 ensure 语义：已有行保留。
    const a = createRole(data, d, 1, { xing: "李", ming: "三", jinjie: 0 });
    const before = data.roleInfo2.objs[String(a.id)];
    if (before) before.att = 777;
    const b = createRole(data, d, 1, { xing: "李", ming: "四", jinjie: 0 });
    expect(data.roleInfo2.objs[String(a.id)]?.att).toBe(777);
    expect(data.roleInfo2.objs[String(b.id)]?.att).toBe(0);
  });

  it("removeRole 清三表与血脉/世代索引", () => {
    const data = newSave();
    const d = deps(3);
    const a = createRole(data, d, 1, { xing: "张", ming: "五", jinjie: 0 });
    indexBloodFamily(data, a.id);
    indexDaiBelong(data, 1, a.id);
    expect(removeRole(data, a.id)).toBe(true);
    expect(data.roleInfo1.objs[String(a.id)]).toBeUndefined();
    expect(data.roleInfo2.objs[String(a.id)]).toBeUndefined();
    expect(data.roleInfo3.objs[String(a.id)]).toBeUndefined();
    expect(data.bloodFamily.objs[String(a.id)]).toBeUndefined();
    expect(data.daiBelong.objs["1"]).toEqual([]);
    expect(removeRole(data, a.id)).toBe(false);
  });
});

describe("buwei 部位抽取", () => {
  it("1..10 键齐备、值在 1..5、buwei[3]=buwei[6]", () => {
    const bw = rollBuwei(createSeededRandom(9));
    expect(Object.keys(bw).sort((x, y) => Number(x) - Number(y))).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"]);
    for (const v of Object.values(bw)) {
      expect(v).toBeGreaterThanOrEqual(1);
      expect(v).toBeLessThanOrEqual(5);
    }
    expect(bw["3"]).toBe(bw["6"]);
  });
});

describe("取名 / 字辈 / 姓氏规则", () => {
  it("rollName 两次独立抽：姓取首行 name1、名取次行 name2（桩序列命中已知行）", () => {
    const pool = tableRows(defaultGameConfig, "lz_name").filter((r) => num(r.sex) === 1);
    expect(pool.length).toBeGreaterThan(10);
    // next()=0 → 第一行（索引 0）；next()=0.999 → 末行附近索引。
    const first = rollName(defaultGameConfig, constRandom(0), 1);
    expect(first.xing).toBe(str(pool[0]?.name1));
    expect(first.ming).toBe(str(pool[0]?.name2));
    const lastExpect = pool[pool.length - 1];
    const last = rollName(defaultGameConfig, constRandom(0.999), 1);
    expect(last.xing).toBe(str(lastExpect?.name1));
    expect(last.ming).toBe(str(lastExpect?.name2));
  });

  it("surnameByForm 1随父/2随母/3随己", () => {
    expect(surnameByForm(1, "父姓", "母姓", "己姓")).toBe("父姓");
    expect(surnameByForm(2, "父姓", "母姓", "己姓")).toBe("母姓");
    expect(surnameByForm(3, "父姓", "母姓", "己姓")).toBe("己姓");
    expect(surnameByForm(99, "父姓", "母姓", "己姓")).toBe("己姓");
  });

  it("rollGeneration 返回 20 字且与表中某行一致", () => {
    const got = rollGeneration(defaultGameConfig, createSeededRandom(5));
    expect(got.length).toBe(20);
    const expectAny = generationRows.some((r) => str(r.generation) === got.join("|"));
    expect(expectAny).toBe(true);
    for (const ch of got) expect(ch.length).toBe(1);
  });

  it("commitGeneration / readZibei / generationCharOf 读写兼容 number[] 旧口径", () => {
    const data = newSave();
    commitGeneration(data, ["甲", "乙", "丙"]);
    expect(readZibei(data)).toEqual(["甲", "乙", "丙"]);
    expect(generationCharOf(data, 1)).toBe("甲");
    expect(generationCharOf(data, 3)).toBe("丙");
    expect(generationCharOf(data, 4)).toBe("");
    expect(generationCharOf(data, 0)).toBe("");
  });

  it("清空中间某代字辈后按下标保留空位、其余各代字不变（防过滤前移错代）", () => {
    const data = newSave();
    const inputs = rollGeneration(defaultGameConfig, createSeededRandom(3));
    expect(inputs.length).toBe(20);
    const cleared = [...inputs];
    cleared[4] = ""; // 第五代清空
    const chars = generationCharsFromInputs(cleared);
    expect(chars.length).toBe(20);
    commitGeneration(data, chars);
    expect(readZibei(data).length).toBe(20);
    expect(generationCharOf(data, 5)).toBe("");
    for (let tabId = 1; tabId <= 20; tabId++) {
      if (tabId === 5) continue;
      expect(generationCharOf(data, tabId)).toBe(inputs[tabId - 1]);
    }
    // 关键回归点：第六代不得前移到第五代空位取第五代原字
    expect(generationCharOf(data, 6)).toBe(inputs[5]);
  });

  it("rollChildName 有字辈拼字辈+name3，无字辈 name1+name2，姓按 form 覆盖", () => {
    const data = newSave();
    const d = deps(11);
    const anc = createRole(data, d, 1, { xing: "祖", ming: "一", sex: 1, jinjie: 1 });
    data.shijiaInfo.firstId = anc.id;
    data.shijiaInfo.jzId = anc.id;
    commitGeneration(data, Array.from({ length: 20 }, (_, i) => "字" + i));
    // next()=0 命中性别池首行
    const withZi = rollChildName(data, defaultGameConfig, constRandom(0), {
      sex: 1, tabId: 2, form: 1, fatherXing: "父", motherXing: "母",
    });
    const pool1 = tableRows(defaultGameConfig, "lz_name").filter((r) => num(r.sex) === 1);
    expect(withZi.xing).toBe("父");
    expect(withZi.ming).toBe("字1" + str(pool1[0]?.name3));
    const noZiData = newSave();
    const anc2 = createRole(noZiData, d, 1, { xing: "祖", ming: "一", sex: 1, jinjie: 1 });
    noZiData.shijiaInfo.firstId = anc2.id;
    const noZi = rollChildName(noZiData, defaultGameConfig, constRandom(0), {
      sex: 1, tabId: 2, form: 2, fatherXing: "父", motherXing: "母",
    });
    expect(noZi.xing).toBe("母");
    expect(noZi.ming).toBe(str(pool1[0]?.name1) + str(pool1[0]?.name2));
  });
});
describe("姓名校验", () => {
  it("checkCnstr 纯中文", () => {
    expect(checkCnstr("王玄德")).toBe(true);
    expect(checkCnstr("王A")).toBe(false);
    expect(checkCnstr("")).toBe(false);
    expect(checkCnstr("王 玄")).toBe(false);
  });

  it("checkQinzuName：空/空格/长度/敏感词/非中文顺序与码", () => {
    expect(checkQinzuName("", "")).toMatchObject({ ok: false, code: "empty" });
    expect(checkQinzuName(" ", "")).toMatchObject({ ok: false, code: "blank" });
    expect(checkQinzuName("王", "")).toMatchObject({ ok: false, code: "length" });
    expect(checkQinzuName("王玄德之才华横溢", "")).toMatchObject({ ok: false, code: "length" });
    expect(checkQinzuName("赌", "博")).toMatchObject({ ok: false, code: "sensitive" });
    expect(checkQinzuName("王A", "")).toMatchObject({ ok: false, code: "non-cn" });
    expect(checkQinzuName("王", "玄")).toMatchObject({ ok: true, code: "ok" });
    expect(checkQinzuName("王", "玄德")).toMatchObject({ ok: true, code: "ok" });
    expect(checkQinzuName("王", "玄德之")).toMatchObject({ ok: true, code: "ok" });
  });

  it("checkMingSegment 1–2 字且拼全名查敏感词", () => {
    expect(checkMingSegment("王", "")).toMatchObject({ ok: false, code: "empty" });
    expect(checkMingSegment("王", "玄德之")).toMatchObject({ ok: false, code: "length" });
    expect(checkMingSegment("赌", "博")).toMatchObject({ ok: false, code: "sensitive" });
    expect(checkMingSegment("王", "A")).toMatchObject({ ok: false, code: "non-cn" });
    expect(checkMingSegment("王", "玄")).toMatchObject({ ok: true, code: "ok" });
  });

  it("checkZibeiChar 单字纯中文", () => {
    expect(checkZibeiChar("")).toMatchObject({ ok: false, code: "empty" });
    expect(checkZibeiChar("甲乙")).toMatchObject({ ok: false, code: "length" });
    expect(checkZibeiChar("A")).toMatchObject({ ok: false, code: "non-cn" });
    expect(checkZibeiChar("甲")).toMatchObject({ ok: true, code: "ok" });
  });

  it("renameRoleMing 成功写 ming、失败不改动", () => {
    const data = newSave();
    const d = deps(21);
    const a = createRole(data, d, 1, { xing: "王", ming: "旧名", jinjie: 0 });
    expect(renameRoleMing(data, a.id, "新")).toMatchObject({ ok: true });
    expect(a.ming).toBe("新");
    expect(renameRoleMing(data, a.id, "A")).toMatchObject({ ok: false, code: "non-cn" });
    expect(a.ming).toBe("新");
    expect(renameRoleMing(data, 999999, "新")).toMatchObject({ ok: false });
  });

  it("renameRoleMingWithZibei 只改字辈后 1 字", () => {
    const data = newSave();
    const d = deps(22);
    commitGeneration(data, ["承", "启"]);
    const a = createRole(data, d, 2, { xing: "王", ming: "启明", jinjie: 0 });
    expect(renameRoleMingWithZibei(data, a.id, "光")).toMatchObject({ ok: true });
    expect(a.ming).toBe("启光");
    expect(renameRoleMingWithZibei(data, a.id, "明月")).toMatchObject({ ok: false, code: "length" });
    expect(a.ming).toBe("启光");
  });
});

describe("老祖抽取（lz_frist 54 行区间）", () => {
  it("rollAncestor 各区间命中模板行：年龄19–25 天资50–80 境界1–3 印记品阶1–3", () => {
    // next()=0.5 中点掷：模板行、age/tianz/jinjie/品阶均在区间内。
    const p = rollAncestor(defaultGameConfig, constRandom(0.5));
    const tpl = fristRows.find((r) => num(r.id) === p.firstId);
    expect(tpl).toBeDefined();
    expect(p.age).toBeGreaterThanOrEqual(num(tpl?.age1));
    expect(p.age).toBeLessThanOrEqual(num(tpl?.age2));
    expect(p.tianz).toBeGreaterThanOrEqual(50);
    expect(p.tianz).toBeLessThanOrEqual(80);
    expect(p.jinjie).toBeGreaterThanOrEqual(1);
    expect(p.jinjie).toBeLessThanOrEqual(3);
    expect(p.stampGrade).toBeGreaterThanOrEqual(1);
    expect(p.stampGrade).toBeLessThanOrEqual(3);
    expect(p.body).toBe(num(tpl?.body_id));
    expect(p.peakId).toBe(num(tpl?.peak_id));
    expect(p.sex).toBe(num(tpl?.sex));
    const stampRow = stampRows.find((r) => num(r.id) === p.stampId);
    expect(stampRow).toBeDefined();
    expect(num(stampRow?.grade)).toBe(p.stampGrade);
    expect(checkQinzuName(p.xing, p.ming).ok).toBe(true);
  });

  it("多批抽取恒落在模板区间内（防区间外溢）", () => {
    for (let seed = 1; seed <= 12; seed++) {
      const p = rollAncestor(defaultGameConfig, createSeededRandom(seed * 101));
      const tpl = fristRows.find((r) => num(r.id) === p.firstId) as Row;
      expect(p.age).toBeGreaterThanOrEqual(num(tpl.age1));
      expect(p.age).toBeLessThanOrEqual(num(tpl.age2));
      expect(p.tianz).toBeGreaterThanOrEqual(num(tpl.flair1));
      expect(p.tianz).toBeLessThanOrEqual(num(tpl.flair2));
      expect(p.jinjie).toBeGreaterThanOrEqual(num(tpl.realm1));
      expect(p.jinjie).toBeLessThanOrEqual(num(tpl.realm2));
      expect(p.stampGrade).toBeGreaterThanOrEqual(num(tpl.stamp_grade1));
      expect(p.stampGrade).toBeLessThanOrEqual(num(tpl.stamp_grade2));
    }
  });
});

describe("印记抽取与觉醒", () => {
  it("rollStampByRate 方式1按 rate 段命中（桩掷点落入目标行区间）", () => {
    const target = stampRows[5] as Row; // grade1 末行
    const mid = (num(target.rate1) + num(target.rate2)) / 2;
    // randInt1(1,10000)=round(next*9999+1)；取 next 使结果≈mid
    const hit = rollStampByRate(defaultGameConfig, constRandom((mid - 1) / 9999), 1);
    expect(hit?.stampId).toBe(num(target.id));
    const target3 = stampRows.find((r) => num(r.grade) === 3) as Row;
    const mid3 = (num(target3.rate1) + num(target3.rate2)) / 2;
    const hit3 = rollStampByRate(defaultGameConfig, constRandom((mid3 - 1) / 9999), 1);
    expect(hit3?.stampId).toBe(num(target3.id));
  });

  it("rollStampByRate 方式2按 f_rate 段命中（父亲侧）", () => {
    const target = stampRows.find((r) => num(r.f_rate1) > 0) as Row;
    expect(target).toBeDefined();
    const mid = (num(target.f_rate1) + num(target.f_rate2)) / 2;
    const hit = rollStampByRate(defaultGameConfig, constRandom((mid - 1) / 9999), 2);
    expect(hit?.stampId).toBe(num(target.id));
  });

  it("rollStampByGrade 组内抽行品阶一致", () => {
    const row = rollStampByGrade(defaultGameConfig, constRandom(0), 2);
    expect(row).toBeDefined();
    expect(num(row?.grade)).toBe(2);
  });

  it("wakeStamp 写 stamp+sp11+重定 jinjie；stampWakeCandidates 过滤 age>=2 且无印记", () => {
    const data = newSave();
    const d = deps(31);
    const noStamp = createRole(data, d, 1, { xing: "王", ming: "一", age: 5, tianz: 60, jinjie: 0, stamp: 0 });
    const young = createRole(data, d, 1, { xing: "王", ming: "二", age: 1, tianz: 60, jinjie: 0, stamp: 0 });
    const hasStamp = createRole(data, d, 1, { xing: "王", ming: "三", age: 9, tianz: 60, jinjie: 1, stamp: 1 });
    expect(stampWakeCandidates(data).map((r) => r.id)).toEqual([noStamp.id]);
    expect(young.id).not.toBe(noStamp.id);
    void hasStamp;
    const res = wakeStamp(data, { config: defaultGameConfig, rng: constRandom(0.1) }, noStamp.id, { mode: 1 });
    expect(res.ok).toBe(true);
    expect(getRole1(data, noStamp.id)?.stamp).toBe(res.stampId);
    expect((data.roleInfo4.roleSp[String(noStamp.id)] ?? "")).toContain("|sp11-5-");
    expect(wakeStamp(data, deps(32), 999999).ok).toBe(false);
  });

  it("rollStampChange type1 只升品阶、type2 全表", () => {
    const cur = stampRows[0] as Row; // grade1
    const up = rollStampChange(defaultGameConfig, constRandom(0), num(cur.id), { type: 1 });
    expect(up).toBeDefined();
    expect(num(up?.grade)).toBeGreaterThan(num(cur.grade));
    const any = rollStampChange(defaultGameConfig, constRandom(0.5), num(cur.id), { type: 2 });
    expect(any).toBeDefined();
    expect(stampRows.some((r) => num(r.id) === num(any?.id))).toBe(true);
  });
});

describe("stage 与驻颜队列", () => {
  it("stageOf 各段边界与驻颜恒段4", () => {
    expect(stageOf(1, false)).toBe(1);
    expect(stageOf(3, false)).toBe(1);
    expect(stageOf(4, false)).toBe(2);
    expect(stageOf(10, false)).toBe(2);
    expect(stageOf(11, false)).toBe(3);
    expect(stageOf(18, false)).toBe(3);
    expect(stageOf(19, false)).toBe(4);
    expect(stageOf(30, false)).toBe(4);
    expect(stageOf(31, false)).toBe(5);
    expect(stageOf(50, false)).toBe(5);
    expect(stageOf(51, false)).toBe(6);
    expect(stageOf(80, false)).toBe(6);
    expect(stageOf(81, false)).toBe(7);
    expect(stageOf(81, true)).toBe(4);
    expect(stageOf(5, true)).toBe(4);
  });

  it("enqueueZhuyan 恰 30 岁且未驻颜才入队、幂等不重复", () => {
    const data = newSave();
    const d = deps(41);
    const a30 = createRole(data, d, 1, { xing: "王", ming: "三十", age: 30, zhuyan: 0, jinjie: 1 });
    const a29 = createRole(data, d, 1, { xing: "王", ming: "廿九", age: 29, zhuyan: 0, jinjie: 1 });
    const aZY = createRole(data, d, 1, { xing: "王", ming: "已驻", age: 30, zhuyan: 1, jinjie: 1 });
    expect(enqueueZhuyan(data, a30.id)).toBe(true);
    expect(enqueueZhuyan(data, a30.id)).toBe(false);
    expect(enqueueZhuyan(data, a29.id)).toBe(false);
    expect(enqueueZhuyan(data, aZY.id)).toBe(false);
    expect(data.infoOt.zyArr).toEqual([a30.id]);
    expect(peekZhuyan(data)?.id).toBe(a30.id);
  });

  it("consumeZhuyan 选是置驻颜且 stage=4，选否仅出队", () => {
    const data = newSave();
    const d = deps(42);
    const a = createRole(data, d, 1, { xing: "王", ming: "驻颜", age: 30, zhuyan: 0, jinjie: 1 });
    const b = createRole(data, d, 1, { xing: "李", ming: "不驻", age: 30, zhuyan: 0, jinjie: 1 });
    enqueueZhuyan(data, a.id);
    enqueueZhuyan(data, b.id);
    const r1 = consumeZhuyan(data, true);
    expect(r1).toMatchObject({ id: a.id, zhuyan: 1, stage: 4 });
    expect(getRole1(data, a.id)?.zhuyan).toBe(1);
    expect(getRole1(data, a.id)?.stage).toBe(4);
    const r2 = consumeZhuyan(data, false);
    expect(r2).toMatchObject({ id: b.id });
    expect(getRole1(data, b.id)?.zhuyan).toBe(0);
    expect(data.infoOt.zyArr).toEqual([]);
    expect(peekZhuyan(data)).toBeUndefined();
    expect(consumeZhuyan(data, true)).toEqual({});
  });
});

describe("生平追加与格式化（21 类）", () => {
  it("appendLifeRecord 拼 |sp{类}-{年龄}-{参数}，sp10/sp15 去重", () => {
    const data = newSave();
    const d = deps(51);
    const a = createRole(data, d, 1, { xing: "王", ming: "生平", age: 10, jinjie: 1 });
    appendLifeRecord(data, a.id, [1, 10, 1, 2]);
    appendLifeRecord(data, a.id, [10, 12]);
    appendLifeRecord(data, a.id, [10, 13]);
    appendLifeRecord(data, a.id, [15, 14]);
    appendLifeRecord(data, a.id, [15, 15]);
    expect(data.roleInfo4.roleSp[String(a.id)]).toBe("|sp1-10-1-2|sp10-12|sp15-14");
  });

  it("formatLifeRecords 逐类格式化：升境/印记/成婚/捕获宝名与兜底", () => {
    const data = newSave();
    const d = deps(52);
    const a = createRole(data, d, 1, { xing: "王", ming: "传", age: 20, sex: 2, jinjie: 1 });
    const mate = createRole(data, d, 1, { xing: "赵", ming: "伴", age: 21, sex: 1, jinjie: 1 });
    // 宝物名运行时从表取首行
    const baoId = num((tableRows(defaultGameConfig, "lz_bao")[0] as Row).id);
    appendLifeRecord(data, a.id, [1, 20, 1, 2]);
    appendLifeRecord(data, a.id, [2, 21, baoId]);
    appendLifeRecord(data, a.id, [11, 22, 1]);
    appendLifeRecord(data, a.id, [9, 23, mate.id]);
    appendLifeRecord(data, a.id, [10, 24]);
    appendLifeRecord(data, a.id, [99, 25]); // 未知类应跳过不抛
    appendLifeRecord(data, a.id, [6, 26, 999999]); // 查不到行兜底
    const texts = formatLifeRecords(data, defaultGameConfig, a.id);
    expect(texts.length).toBe(6);
    expect(texts[0]).toContain("20岁");
    expect(texts[0]).toContain("境界");
    expect(texts[2]).toContain("印记");
    expect(texts[3]).toContain("赵伴");
    expect(texts[4]).toContain("人母");
    expect(texts[5]).toContain("佚名之物");
    expect(formatLifeRecords(data, defaultGameConfig, 999999)).toEqual([]);
  });

  it("sp16–sp21 模板与表名对齐（第 10 轮）：药浴/结丹/采气/元气/构筑/洞天", () => {
    const data = newSave();
    const d = deps(54);
    const a = createRole(data, d, 1, { xing: "王", ming: "仙路", age: 50, sex: 1, jinjie: 60 });
    const name = (table: string, id: number): string =>
      String((defaultGameConfig.row(table, id) as { name?: unknown } | undefined)?.name ?? "");
    appendLifeRecord(data, a.id, [16, 50, 1, 37]);
    appendLifeRecord(data, a.id, [17, 51]);
    appendLifeRecord(data, a.id, [18, 52, 1]);
    appendLifeRecord(data, a.id, [19, 53, 4, 1]);
    appendLifeRecord(data, a.id, [20, 54, 1]);
    appendLifeRecord(data, a.id, [21, 55, 1]);
    expect(formatLifeRecords(data, defaultGameConfig, a.id)).toEqual([
      "50岁，以「" + name("lz_bath", 1) + "」药浴调养，天资有所增进（+37）。",
      "51岁，结丹功成。",
      "52岁，采气修行，得「" + name("lz_gas", 1) + "」。",
      "53岁，经4次尝试，体内元气凝成「" + name("lz_gather", 1) + "」。",
      "54岁，构筑「" + name("lz_dougie", 1) + "」以固道基。",
      "55岁，开辟「" + name("lz_dongtian", 1) + "」作修行洞天。",
    ]);
  });

  it("21 类模板均有文案且互不相同（结构完整性）", () => {
    const data = newSave();
    const d = deps(53);
    const a = createRole(data, d, 1, { xing: "王", ming: "全", age: 30, sex: 1, jinjie: 1 });
    for (let kind = 1; kind <= 21; kind++) {
      // 每类给足参数位（年龄 + 若干 id），缺参时兜底仍应出文案。
      appendLifeRecord(data, a.id, [kind, 30, 1, 1, 1]);
    }
    // sp10/sp15 去重后仍在列；手动清掉重复语义不可见，格式化数应为 21（99 类除外已验证）。
    const texts = formatLifeRecords(data, defaultGameConfig, a.id);
    expect(texts.length).toBe(21);
    expect(new Set(texts).size).toBe(21);
  });
});

describe("亲属称谓查询（lz_relation / lz_po_relation）", () => {
  function family3(data: SaveData, d: ReturnType<typeof deps>): { jiang: number; son: number; grandson(): number } {
    const jiang = createRole(data, d, 1, { xing: "王", ming: "祖", sex: 1, age: 60, jinjie: 5 });
    indexBloodFamily(data, jiang.id);
    const son = createRole(data, d, 2, { xing: "王", ming: "父", sex: 1, age: 35, parent1: jiang.id, parent2: 0, jinjie: 3 });
    indexBloodFamily(data, son.id);
    const grandson = (): number => {
      const g = createRole(data, d, 3, { xing: "王", ming: "孙", sex: 1, age: 12, parent1: son.id, parent2: 0, jinjie: 1 });
      indexBloodFamily(data, g.id);
      return g.id;
    };
    return { jiang: jiang.id, son: son.id, grandson };
  }

  it("父子：祖辈问后辈得「儿」、后辈问祖辈得「父」", () => {
    const data = newSave();
    const d = deps(61);
    const f = family3(data, d);
    const down = queryRelation(data, defaultGameConfig, f.jiang, f.son);
    const sonRow = relationRows.find((r) => num(r.id) === 1001) as Row;
    expect(down.titleOfB).toBe(str(sonRow.later_title)); // 儿
    const up = queryRelation(data, defaultGameConfig, f.son, f.jiang);
    // 祖辈为父方（子问父）：own_title_man=父
    expect(up.titleOfB).toBe("父");
    expect(up.titleOfAFromB).toBe("儿");
  });

  it("祖孙：链长3命中祖父/孙行（two_sex=1）", () => {
    const data = newSave();
    const d = deps(62);
    const f = family3(data, d);
    const gId = f.grandson();
    const q = queryRelation(data, defaultGameConfig, f.jiang, gId);
    const row = relationRows.find((r) => num(r.later_sex) === 1 && num(r.two_sex) === 1 && num(r.three_sex) === 0) as Row;
    expect(row).toBeDefined();
    expect(q.titleOfB).toBe(str(row.later_title)); // 孙
    const back = queryRelation(data, defaultGameConfig, gId, f.jiang);
    expect(back.titleOfB).toBe("祖父");
  });

  it("女儿线：外孙行 two_sex=2", () => {
    const data = newSave();
    const d = deps(63);
    const jiang = createRole(data, d, 1, { xing: "王", ming: "外祖", sex: 1, age: 60, jinjie: 5 });
    const dau = createRole(data, d, 2, { xing: "王", ming: "女", sex: 2, age: 35, parent1: jiang.id, jinjie: 3 });
    const outer = createRole(data, d, 3, { xing: "王", ming: "外孙", sex: 1, age: 10, parent1: dau.id, jinjie: 1 });
    const q = queryRelation(data, defaultGameConfig, jiang.id, outer.id);
    const row = relationRows.find((r) => num(r.later_sex) === 1 && num(r.two_sex) === 2 && num(r.three_sex) === 0) as Row;
    expect(row).toBeDefined();
    expect(q.titleOfB).toBe(str(row.later_title));
  });

  it("配偶走婆媳称谓、无血缘兜底族人、自己", () => {
    const data = newSave();
    const d = deps(64);
    const hus = createRole(data, d, 1, { xing: "赵", ming: "夫", sex: 1, peiou: 0, jinjie: 3 });
    const wife = createRole(data, d, 1, { xing: "钱", ming: "妻", sex: 2, peiou: hus.id, jinjie: 3 });
    (getRole1(data, hus.id) as { peiou: number }).peiou = wife.id;
    const q = queryRelation(data, defaultGameConfig, hus.id, wife.id);
    expect(q.spouseTitle).toBe("娘子");
    const stranger = createRole(data, d, 1, { xing: "孙", ming: "邻", sex: 1, jinjie: 1 });
    expect(queryRelation(data, defaultGameConfig, hus.id, stranger.id).titleOfB).toBe("族人");
    expect(queryRelation(data, defaultGameConfig, hus.id, hus.id).titleOfB).toBe("自己");
  });
});

describe("开局初始化三步", () => {
  it("页一：老祖三表同行、peak=0、jzId/firstId、初始仙峰1座、索引齐备、灌装四维", () => {
    const data = newSave();
    const p = rollAncestor(defaultGameConfig, constRandom(0.5));
    const res = createAncestor(data, deps(71), { ...p, xing: "王", ming: "开山" });
    expect(res.reuse).toBe(false);
    const anc = getRole1(data, res.roleId);
    expect(anc).toBeDefined();
    expect(anc?.peak).toBe(0);
    expect(anc?.tabId).toBe(1);
    expect(data.shijiaInfo.jzId).toBe(res.roleId);
    expect(data.shijiaInfo.firstId).toBe(p.firstId);
    expect(data.bloodFamily.objs[String(res.roleId)]).toBeDefined();
    expect(data.daiBelong.objs["1"]).toContain(res.roleId);
    const xf = data.xFInfo.objs[String(p.peakId)];
    expect(xf).toBeDefined();
    expect(xf?.lv).toBe(1);
    // 境界 1–3 行四维基线应灌入 roleInfo2（att>=100）
    const r2 = data.roleInfo2.objs[String(res.roleId)];
    expect(r2?.att).toBeGreaterThanOrEqual(100);
  });

  it("页一幂等：重复创建复用老祖不新增成员", () => {
    const data = newSave();
    const p = rollAncestor(defaultGameConfig, constRandom(0.5));
    const r1 = createAncestor(data, deps(72), p);
    const count1 = Object.keys(data.roleInfo1.objs).length;
    const r2 = createAncestor(data, deps(73), p);
    expect(r2.reuse).toBe(true);
    expect(r2.roleId).toBe(r1.roleId);
    expect(Object.keys(data.roleInfo1.objs).length).toBe(count1);
  });

  it("页二：字辈提交落 shijiaInfo.zibei（字符串数组）", () => {
    const data = newSave();
    const chars = rollGeneration(defaultGameConfig, createSeededRandom(3));
    commitGeneration(data, chars);
    expect(readZibei(data)).toEqual(chars);
    commitGeneration(data, []);
    expect(readZibei(data)).toEqual([]);
  });

  it("页三：图腾三选一落 id 并按池预解锁功法（lv=1），guideId=1（P3 原作开局引导初始进度）", () => {
    for (const totemId of [201, 202, 203]) {
      const data = newSave();
      const expected = gongRows.filter((r) => num(r.guard_id) === totemId).map((r) => num(r.id));
      const res = completeOpening(data, deps(74), totemId);
      expect(data.jzttInfo.id).toBe(totemId);
      // P3 口径：三页完成不等于引导完成，guideId=1 开始 13 步；走完归 G 线 guide 测试断言。
      expect(data.config.guideId).toBe(1);
      expect(Object.keys(data.gfInfo.objs).length).toBe(expected.length);
      for (const gid of expected) {
        expect(data.gfInfo.objs[String(gid)]?.lv).toBe(1);
      }
      expect(res.unlockedIds.length).toBe(expected.length);
    }
  });

  it("整开局链：老祖→字辈→图腾后 guideId=1（三页完成进引导，13 步后置 1000）且三表/峰/功法齐备", () => {
    const data = newSave();
    const p = rollAncestor(defaultGameConfig, createSeededRandom(99));
    createAncestor(data, deps(75), p);
    commitGeneration(data, rollGeneration(defaultGameConfig, createSeededRandom(100)));
    const res = completeOpening(data, deps(76), 201);
    // P3 口径：三页完成进开局引导（guideId=1），不是引导完成（1000）。
    expect(data.config.guideId).toBe(1);
    expect(res.unlockedIds.length).toBeGreaterThan(0);
    expect(Object.keys(data.roleInfo1.objs).length).toBe(1);
  });
});

describe("成员排序（roleSort 五维口径）", () => {
  function sortFixture(): { data: SaveData; a: number; b: number; c: number } {
    const data = newSave();
    const d = deps(81);
    const a = createRole(data, d, 1, { xing: "甲", ming: "一", tianz: 90, jinjie: 10, age: 80, body: 20, jinjie0: 0 } as never);
    const b = createRole(data, d, 2, { xing: "乙", ming: "二", tianz: 50, jinjie: 5, age: 30, body: 10 } as never);
    const c = createRole(data, d, 3, { xing: "丙", ming: "三", tianz: 70, jinjie: 20, age: 50, body: 15 } as never);
    // createRole 入参经 values 覆写 jinjie 等字段；保险起见直接覆写行字段。
    const ra = getRole1(data, a.id) as unknown as Record<string, unknown>;
    const rb = getRole1(data, b.id) as unknown as Record<string, unknown>;
    const rc = getRole1(data, c.id) as unknown as Record<string, unknown>;
    ra.tianz = 90; ra.jinjie = 10; ra.age = 80; ra.body = 20;
    rb.tianz = 50; rb.jinjie = 5; rb.age = 30; rb.body = 10;
    rc.tianz = 70; rc.jinjie = 20; rc.age = 50; rc.body = 15;
    const r2a = data.roleInfo2.objs[String(a.id)]; if (r2a) { r2a.att = 100; r2a.hp = 100; r2a.def = 100; r2a.speed = 100; r2a.xx_rate = 10; }
    const r2b = data.roleInfo2.objs[String(b.id)]; if (r2b) { r2b.att = 300; r2b.hp = 100; r2b.def = 100; r2b.speed = 100; }
    const r2c = data.roleInfo2.objs[String(c.id)]; if (r2c) { r2c.att = 150; r2c.hp = 150; r2c.def = 150; r2c.speed = 150; }
    return { data, a: a.id, b: b.id, c: c.id };
  }

  it("sortCodeToDimDir 旧编码映射与升序档[2,4,6,7,10]（原作 chanye 口径：7 升 8 降）", () => {
    expect(sortCodeToDimDir(1)).toEqual({ dim: "tianz", dir: "desc" });
    expect(sortCodeToDimDir(2)).toEqual({ dim: "tianz", dir: "asc" });
    expect(sortCodeToDimDir(3)).toEqual({ dim: "jinjie", dir: "desc" });
    expect(sortCodeToDimDir(5)).toEqual({ dim: "age", dir: "desc" });
    expect(sortCodeToDimDir(7)).toEqual({ dim: "tabId", dir: "asc" });
    expect(sortCodeToDimDir(8)).toEqual({ dim: "tabId", dir: "desc" });
    expect(sortCodeToDimDir(9)).toEqual({ dim: "body", dir: "desc" });
    expect(sortCodeToDimDir(99)).toBeNull();
  });

  it("五维正逆序", () => {
    const { data, a, b, c } = sortFixture();
    expect(sortRolesBy(data, [a, b, c], "tianz", "desc")).toEqual([a, c, b]);
    expect(sortRolesBy(data, [a, b, c], "tianz", "asc")).toEqual([b, c, a]);
    expect(sortRolesBy(data, [a, b, c], "jinjie", "desc")).toEqual([c, a, b]);
    expect(sortRolesBy(data, [a, b, c], "age", "desc")).toEqual([a, c, b]);
    expect(sortRolesBy(data, [a, b, c], "tabId", "desc")).toEqual([c, b, a]);
    expect(sortRolesBy(data, [a, b, c], "body", "desc")).toEqual([a, c, b]);
    expect(sortRoleIdsByCode(data, [a, b, c], 2)).toEqual([b, c, a]);
    // 编码 7 = tabId 升序（原作 chanye 升序档含 7），编码 8 = tabId 降序
    expect(sortRoleIdsByCode(data, [c, b, a], 7)).toEqual([a, b, c]);
    expect(sortRoleIdsByCode(data, [a, b, c], 8)).toEqual([c, b, a]);
    expect(sortRoleIdsByCode(data, [a, b, c], 99)).toEqual([a, b, c].sort((x, y) => x - y));
    // compareByDim 同值 id 决胜确定性
    expect(compareByDim(data, a, b, "tianz", "desc")).toBeLessThan(0);
  });

  it("四维综合：主分相同依次比 xx/bj/pf/ft/mm 率", () => {
    const { data, a, b, c } = sortFixture();
    expect(roleFourSum(data, c)).toBe(600);
    expect(roleFourSum(data, b)).toBe(600);
    // b 与 c 主分同为 600，c 的 xx_rate=0 vs b 的 0？——fixture 中仅 a 有 xx_rate=10；
    // desc 时 c/b 同分同率则 id 大者居前（c>b）。
    expect(sortRolesByFourDim(data, [a, b, c], "desc")).toEqual([c, b, a]);
    expect(sortRolesByFourDim(data, [a, b, c], "asc")).toEqual([a, b, c]);
    expect(compareFourDim(data, c, b, "desc")).toBeLessThan(0);
  });

  it("四维率决胜：主分相同、xx_rate 大者居前", () => {
    const data = newSave();
    const d = deps(82);
    const x = createRole(data, d, 1, { xing: "辛", ming: "一", jinjie: 0 });
    const y = createRole(data, d, 1, { xing: "壬", ming: "二", jinjie: 0 });
    const rx = data.roleInfo2.objs[String(x.id)]; if (rx) { rx.att = 100; rx.hp = 100; rx.def = 100; rx.speed = 100; rx.xx_rate = 9; }
    const ry = data.roleInfo2.objs[String(y.id)]; if (ry) { ry.att = 100; ry.hp = 100; ry.def = 100; ry.speed = 100; ry.xx_rate = 1; }
    expect(sortRolesByFourDim(data, [y.id, x.id], "desc")).toEqual([x.id, y.id]);
    expect(compareFourDim(data, x.id, y.id, "desc")).toBeLessThan(0);
  });
});

describe("窗口注册表与 renderToString 冒烟", () => {
  function mkCtx(data: SaveData, payload?: unknown) {
    return {
      data,
      mutate: (fn: () => void) => fn(),
      close: () => undefined,
      open: () => undefined,
      payload,
      refresh: () => undefined,
    };
  }

  it("四窗 id 与契约一致，memberDetail/rename 有成员组入口，zhuyan 为 popup", () => {
    expect(windows.map((w) => w.id).sort()).toEqual(
      ["roster.memberDetail", "roster.rename", "roster.startWizard", "roster.zhuyan"].sort(),
    );
    const detail = windows.find((w) => w.id === "roster.memberDetail");
    const rename = windows.find((w) => w.id === "roster.rename");
    expect(detail?.entry?.group).toBe("成员");
    expect(rename?.entry?.group).toBe("成员");
    expect(windows.find((w) => w.id === "roster.zhuyan")?.layer).toBe("popup");
    expect(windows.find((w) => w.id === "roster.startWizard")?.entry).toBeUndefined();
    // 开局未完成时向导就是主界面（原作 WKaishi1 无关闭钮）：注册表必须标不可关闭。
    expect(windows.find((w) => w.id === "roster.startWizard")?.dismissible).toBe(false);
    expect(windows.find((w) => w.id === "roster.memberDetail")?.dismissible).toBeUndefined();
  });

  it("半途存档（页一已建老祖）重进向导从页二字辈续做，不要求重选老祖", () => {
    const data = newSave();
    const p = rollAncestor(defaultGameConfig, createSeededRandom(2024));
    const anc = createAncestor(data, deps(91), p);
    expect(data.config.guideId).toBe(0);
    const wStart = windows.find((w) => w.id === "roster.startWizard")!;
    // SSR 在插值处插入 <!-- --> 分隔注释，先剥掉再做文本断言（否则「第 2 / 3 页」被切开）。
    const html = renderToString(createElement(() => wStart.render(mkCtx(data) as never))).replace(/<!-- -->/g, "");
    // 页二标记 + 字辈输入在场；页一的「确认老祖」与「换一批」不在场。
    expect(html).toContain("第 2 / 3 页");
    expect(html).toContain("一代");
    expect(html).not.toContain("确认老祖，立字辈");
    expect(html).not.toContain("换一批");
    expect(anc.roleId).toBeGreaterThan(0);
  });

  it("全新默认档（未动 jzId）向导从页一开始，给出可点的确认老祖", () => {
    const data = newSave();
    const wStart = windows.find((w) => w.id === "roster.startWizard")!;
    const html = renderToString(createElement(() => wStart.render(mkCtx(data) as never))).replace(/<!-- -->/g, "");
    expect(html).toContain("第 1 / 3 页");
    expect(html).toContain("确认老祖，立字辈");
    expect(html).toContain('data-testid="wizard-next"');
    // 第 45 批：姓名行只放姓名，姓式拆到 hint（.wx-desc-hint 次行小字），不再拼成「姓名（姓式：X）」。
    expect(html).toMatch(/wx-desc-hint">姓式：(随父姓|随母姓|随自己姓|—)/);
    expect(html).toContain("wx-desc-hint");
    expect(html).not.toContain("（姓式：");
  });

  /**
   * 页一老祖头像（原作 WKaishi1.showPage1：先 showPren("Pren",{buwei,sex,stage}) 画立绘，再填属性标签）。
   * 变体口径 = 角色自己的 buwei 十格之和折档（与成员 id 无关），所以确认前后必然同脸。
   */
  function page1AvatarKeys(html: string): string[] {
    return Array.from(html.matchAll(/class="[^"]*wx-wizard-portrait-img[^"]*"[^>]*data-art-key="([^"]+)"/g))
      .map((m) => m[1] as string)
      .concat(Array.from(html.matchAll(/data-art-key="([^"]+)"[^>]*class="[^"]*wx-wizard-portrait-img/g)).map((m) => m[1] as string));
  }

  it("页一渲染真实老祖头像：1 张、非 fallback、图案随抽到的性别与年龄档", () => {
    const data = newSave();
    const wStart = windows.find((w) => w.id === "roster.startWizard")!;
    const html = renderToString(createElement(() => wStart.render(mkCtx(data) as never)));
    const keys = page1AvatarKeys(html);
    expect(keys.length).toBe(1);
    const key = keys[0] as string;
    // 必须是角色头像键（sex{1,2}_stage{1..7}_v{1,2,3}），不能是 frame_popup 之类的占位/通用图。
    expect(key).toMatch(/^sex[12]_stage[1-7]_v[123]$/);
    expect(html).not.toContain("frame_popup");
    // 与抽到的老祖一致：性别取模板行 sex、年龄档取 xxGtStage(age,false)、变体取该批 buwei。
    const p = rollAncestor(defaultGameConfig, createSeededRandom(20261212));
    expect(key).toBe(avatarForRole(previewAvatarRole(p)).key);
    expect(key.startsWith("sex" + (p.sex === 2 ? 2 : 1) + "_stage" + p.stage + "_v")).toBe(true);
    // 立绘容器在场（页一是「立绘 + 属性」两块，不是只有文字）。
    expect(html).toContain("wx-wizard-portrait");
  });

  it("换一批重抽：buwei 变则头像变；改姓改名不动头像", () => {
    // 换一批 = setSeed(s => s+1)，rollAncestor 每批重抽 buwei。
    // 固定 sex/age 只比变体，否则「多批恰好抽到不同 stage/sex」会盖住「变体没跟着 buwei 走」（首版突变曾因此假绿）。
    const fixed = { sex: 1, age: 22 };
    const variants = new Set<string>();
    for (let seed = 20261212; seed < 20261212 + 12; seed++) {
      const p = rollAncestor(defaultGameConfig, createSeededRandom(seed));
      const only = { ...p, ...fixed };
      const k = avatarForRole(previewAvatarRole(only)).key;
      expect(k.startsWith("sex1_stage4_v")).toBe(true);
      variants.add(k);
    }
    expect(variants.size).toBeGreaterThan(1);

    // 同一份 buwei 反复取图必然同键（刷新/读档不漂移）。
    const p = rollAncestor(defaultGameConfig, createSeededRandom(20261215));
    const a = avatarForRole(previewAvatarRole(p));
    const renamed = { ...p, xing: "欧", ming: "阳锋" };
    expect(avatarForRole(previewAvatarRole(renamed)).key).toBe(a.key);
    // buwei 一个格子变了就可能换档（证明变体真的由 buwei 决定）。
    const shifted = { ...p, buwei: { ...p.buwei, "1": num(p.buwei["1"]) + 1 } };
    expect(avatarForRole(previewAvatarRole(shifted)).key).not.toBe(a.key);
  });

  /**
   * 端到端同脸（Bunny 验收项）：页一记下的 data-art-key / src，必须与三页走完后
   * 家谱节点、成员详情里的头像 key 完全一致；换一批后再确认一遍同样一致。
   * 突变防线：把 previewAvatarRole 改回「按抽签种子/id 取变体」→ 本例必红（首轮正是此缺陷）。
   */
  it("确认前后同一张脸：页一 key == 家谱 == 成员详情（且换一批后再确认也一致）", () => {
    const wStart = windows.find((w) => w.id === "roster.startWizard")!;
    const wDetail = windows.find((w) => w.id === "roster.memberDetail")!;
    const htmlOf = (w: { render: (ctx: never) => ReactElement }, ctx: unknown): string =>
      renderToString(createElement(() => w.render(ctx as never))).replace(/<!-- -->/g, "");
    const canvasAvatarKey = (html: string): string => {
      const m = /data-art-key="(sex[12]_stage[1-7]_v[123]|embryo)"/.exec(html);
      return m ? (m[1] as string) : "";
    };

    // ① 真实组件渲染：向导的初始种子恒为 20261212（见 StartWizard 的 useState 初值），
    //    所以这里是「这一次页面上的那张脸」，落盘必须用同一批抽取。
    {
      const data = newSave();
      const previewHtml = htmlOf(wStart, mkCtx(data));
      const page1Key = page1AvatarKeys(previewHtml)[0] as string;
      const page1Src = (/class="[^"]*wx-wizard-portrait-img[^"]*"[^>]*src="([^"]+)"/.exec(previewHtml)?.[1]) ?? "";
      expect(page1Key).toMatch(/^sex[12]_stage[1-7]_v[123]$/);
      expect(page1Src).toBe("/assets/art/avatar/" + page1Key + ".webp");

      const picked = rollAncestor(defaultGameConfig, createSeededRandom(20261212));
      const res = createAncestor(data, deps(20261212), { ...picked, xing: picked.xing, ming: picked.ming });
      commitGeneration(data, rollGeneration(defaultGameConfig, createSeededRandom(20261212 + 1)));
      completeOpening(data, deps(20261212 + 2), 201);

      const anc = getRole1(data, res.roleId) as unknown as { id: number; sex: number; age: number; zhuyan: number; embryonic: number; buwei: Record<string, number> };
      const rowKey = avatarForRole(anc).key;
      expect(rowKey, "家谱节点换脸").toBe(page1Key);
      expect("/assets/art/avatar/" + rowKey + ".webp").toBe(page1Src);

      const detailHtml = htmlOf(wDetail, mkCtx(data, { roleId: res.roleId }));
      expect(canvasAvatarKey(detailHtml), "成员详情换脸").toBe(page1Key);
    }

    // ② 「换一批后再确认」：换一批 = seed+1，换的是一批新的抽取。逐批模拟三批，
    //    每一批都必须满足「预览 key == 家谱 key == 成员详情 key」，且三批之间确实换过脸。
    const batchKeys: string[] = [];
    for (const seed of [20261212, 20261213, 20261214]) {
      const data = newSave();
      const picked = rollAncestor(defaultGameConfig, createSeededRandom(seed));
      const previewKey = avatarForRole(previewAvatarRole(picked)).key;
      const res = createAncestor(data, deps(seed), { ...picked, xing: picked.xing, ming: picked.ming });
      const anc = getRole1(data, res.roleId) as unknown as { id: number; sex: number; age: number; zhuyan: number; embryonic: number; buwei: Record<string, number> };
      expect(avatarForRole(anc).key, "seed=" + seed + " 家谱节点换脸").toBe(previewKey);
      const detailHtml = htmlOf(wDetail, mkCtx(data, { roleId: res.roleId }));
      expect(canvasAvatarKey(detailHtml), "seed=" + seed + " 成员详情换脸").toBe(previewKey);
      batchKeys.push(previewKey);
    }
    expect(new Set(batchKeys).size, "三批应换过脸").toBeGreaterThan(1);
  });

  it("四窗 renderToString 不抛错（新档与已开局存档）", () => {
    const fresh = newSave();
    const wStart = windows.find((w) => w.id === "roster.startWizard")!;
    const htmlStart = renderToString(createElement(() => wStart.render(mkCtx(fresh) as never)));
    expect(htmlStart).toContain("开局建族");
    expect(htmlStart).toContain("老祖");

    const data = newSave();
    const p = rollAncestor(defaultGameConfig, createSeededRandom(2024));
    const res = createAncestor(data, deps(91), p);
    const wDetail = windows.find((w) => w.id === "roster.memberDetail")!;
    const htmlDetail = renderToString(createElement(() => wDetail.render(mkCtx(data, { roleId: res.roleId }) as never)));
    expect(htmlDetail).toContain("成员详情");
    expect(htmlDetail).toContain("生平");

    const wRename = windows.find((w) => w.id === "roster.rename")!;
    const htmlRename = renderToString(createElement(() => wRename.render(mkCtx(data, { roleId: res.roleId }) as never)));
    expect(htmlRename).toContain("改名");

    const wZhuyan = windows.find((w) => w.id === "roster.zhuyan")!;
    // 队空展示
    const htmlEmpty = renderToString(createElement(() => wZhuyan.render(mkCtx(data) as never)));
    expect(htmlEmpty).toContain("驻颜询问");
    // 入队后展示成员
    const anc = getRole1(data, res.roleId) as unknown as { age: number };
    anc.age = 30;
    enqueueZhuyan(data, res.roleId);
    const htmlQueued = renderToString(createElement(() => wZhuyan.render(mkCtx(data) as never)));
    expect(htmlQueued).toContain("驻颜");
  });

  it("memberDetail 无 id 时不抛错（防御渲染）", () => {
    const data = newSave();
    const wDetail = windows.find((w) => w.id === "roster.memberDetail")!;
    const html = renderToString(createElement(() => wDetail.render(mkCtx(data, undefined) as never)));
    expect(html).toContain("未找到该成员");
    // 玩家可见文本里不得出现内部 id 口径
    expect(html).not.toContain("（id=");
    expect(html).not.toContain("未传");
  });

  it("memberDetail 无 payload 时回落到族长（功能栏「成员」入口不显示空窗）", () => {
    const data = newSave();
    const anc = createRole(data, deps(103), 1, { xing: "王", ming: "玄", age: 20, tianz: 80, jinjie: 0, stamp: 1 });
    data.shijiaInfo.jzId = anc.id;
    data.shijiaInfo.firstId = anc.id;
    const wDetail = windows.find((w) => w.id === "roster.memberDetail")!;
    const html = renderToString(createElement(() => wDetail.render(mkCtx(data, undefined) as never)));
    expect(html).toContain("王玄");
    expect(html).toContain("成员详情");
    expect(html).not.toContain("未找到该成员");
  });
});

describe("领域事件 roster（type7 印记觉醒 / type19 印记变化）", () => {
  function ectx(data: SaveData, rng: RandomSource, date: { year: number; month: number; day: number }) {
    return { data, deps: { config: defaultGameConfig, rng }, date };
  }
  const JUN6 = { year: 2, month: 6, day: 6 };
  const Y5 = { year: 5, month: 1, day: 1 }; // 总月数 49，达 528 行 num=40 门槛

  it("domain 形状：line 为成员线，handlers 覆盖 7/19，appliers 覆盖 7/19（7 为只回文案的自动型结算器）", () => {
    expect(rosterDomain.line).toBe("成员线");
    expect(Object.keys(rosterDomain.handlers).sort()).toEqual(["19", "7"].sort());
    // 集成后 type 7 也登记结算器：处理器已在判定期落盘，结算面只把 successText 回给窗口，
    // 否则包被任何入口交给 applyEventOption 就会落到 default 的「该事件尚未实现结算」。
    expect(Object.keys(rosterDomain.appliers).sort()).toEqual(["19", "7"].sort());
    const data = newSave();
    const pkt = {
      type: 7,
      payload: { title: "印记觉醒", body: "b", requiresPlayerChoice: false, options: [], successText: "已觉醒" },
    };
    const res = rosterDomain.appliers[7](ectx(data, constRandom(0), JUN6), pkt, "");
    expect(res.ok).toBe(true);
    expect(res.text).toBe("已觉醒");
    expect(JSON.stringify(data)).toBe(JSON.stringify(newSave())); // 自动型结算面不写盘
  });

  it("type7 非 6 月 6 日未命中且不落盘", () => {
    const data = newSave();
    const c = createRole(data, deps(101), 1, { xing: "王", ming: "觉", age: 5, tianz: 60, jinjie: 0, stamp: 0 });
    const pkt = rosterDomain.handlers[7](ectx(data, constRandom(0), { year: 2, month: 6, day: 7 }));
    expect(pkt).toBeNull();
    expect(getRole1(data, c.id)?.stamp).toBe(0);
  });

  it("type7 6 月 6 日无候选未命中（已觉醒与年岁不足均被过滤）", () => {
    const data = newSave();
    const d = deps(102);
    createRole(data, d, 1, { xing: "王", ming: "已觉", age: 10, tianz: 60, jinjie: 1, stamp: 1 });
    createRole(data, d, 1, { xing: "王", ming: "年幼", age: 1, tianz: 60, jinjie: 0, stamp: 0 });
    expect(rosterDomain.handlers[7](ectx(data, constRandom(0), JUN6))).toBeNull();
  });

  it("type7 命中首位候选：自动型落盘 stamp 与 sp11，candidateIds 只含合格者", () => {
    const data = newSave();
    const d = deps(103);
    const c1 = createRole(data, d, 1, { xing: "王", ming: "首位", age: 5, tianz: 60, jinjie: 0, stamp: 0 });
    const c2 = createRole(data, d, 1, { xing: "王", ming: "次位", age: 9, tianz: 60, jinjie: 0, stamp: 0 });
    createRole(data, d, 1, { xing: "王", ming: "已觉", age: 12, tianz: 60, jinjie: 1, stamp: 1 });
    createRole(data, d, 1, { xing: "王", ming: "年幼", age: 1, tianz: 60, jinjie: 0, stamp: 0 });
    const pkt = rosterDomain.handlers[7](ectx(data, constRandom(0.1), JUN6));
    expect(pkt?.type).toBe(7);
    expect(pkt?.roleIds).toEqual([c1.id]);
    expect(pkt?.payload?.requiresPlayerChoice).toBe(false);
    expect(pkt?.payload?.options).toEqual([]);
    expect(pkt?.payload?.details?.candidateIds).toEqual([c1.id, c2.id]);
    const stampId = num(pkt?.payload?.details?.stampId);
    expect(stampId).toBeGreaterThan(0);
    expect(getRole1(data, c1.id)?.stamp).toBe(stampId);
    expect(getRole1(data, c2.id)?.stamp).toBe(0);
    expect(data.roleInfo4.roleSp[String(c1.id)] ?? "").toContain("|sp11-5-" + stampId);
    const srow = stampRows.find((r) => num(r.id) === stampId) as Row;
    expect(pkt?.payload?.successText).toContain(str(srow.name));
  });

  it("type19 总月数门槛未达未命中（528 行 num=40）", () => {
    const data = newSave();
    const c = createRole(data, deps(104), 1, { xing: "王", ming: "变", age: 20, tianz: 60, jinjie: 2, stamp: 1 });
    const pkt = rosterDomain.handlers[19](ectx(data, constRandom(0), { year: 1, month: 6, day: 1 }));
    expect(pkt).toBeNull();
    expect(getRole1(data, c.id)?.stamp).toBe(1);
  });

  it("type19 万分率未命中（掷点大于 111）", () => {
    const data = newSave();
    const c = createRole(data, deps(105), 1, { xing: "王", ming: "变", age: 20, tianz: 60, jinjie: 2, stamp: 1 });
    expect(rosterDomain.handlers[19](ectx(data, constRandom(0.999), Y5))).toBeNull();
    expect(getRole1(data, c.id)?.stamp).toBe(1);
  });

  it("type19 无合格候选未命中（只有六阶印记与无印记者）", () => {
    const data = newSave();
    const d = deps(106);
    const g6 = stampRows.find((r) => num(r.grade) === 6) as Row;
    createRole(data, d, 1, { xing: "王", ming: "满阶", age: 30, tianz: 60, jinjie: 5, stamp: num(g6.id) });
    createRole(data, d, 1, { xing: "王", ming: "无印", age: 20, tianz: 60, jinjie: 2, stamp: 0 });
    expect(rosterDomain.handlers[19](ectx(data, constRandom(0), Y5))).toBeNull();
  });

  it("type19 门槛命中只产选择型包、不落盘", () => {
    const data = newSave();
    const c = createRole(data, deps(107), 1, { xing: "王", ming: "变", age: 20, tianz: 60, jinjie: 2, stamp: 1 });
    const pkt = rosterDomain.handlers[19](ectx(data, constRandom(0), Y5));
    expect(pkt?.type).toBe(19);
    expect(pkt?.roleIds).toEqual([c.id]);
    expect(pkt?.payload?.requiresPlayerChoice).toBe(true);
    expect((pkt?.payload?.options ?? []).map((o) => o.id)).toEqual(["stamp:upgrade", "stamp:random", "decline"]);
    expect(pkt?.payload?.details?.stampGrade).toBe(1);
    expect(getRole1(data, c.id)?.stamp).toBe(1);
  });

  it("type19 applier 升品档：品阶必升、落盘新印记并重算修为预期", () => {
    const data = newSave();
    data.roleInfo3.obj.expDay = 0;
    const c = createRole(data, deps(108), 1, { xing: "王", ming: "升", age: 20, tianz: 60, jinjie: 2, stamp: 1 });
    const pkt = rosterDomain.handlers[19](ectx(data, constRandom(0), Y5));
    if (!pkt) throw new Error("须先命中 type19");
    const res = rosterDomain.appliers[19](ectx(data, constRandom(0.999), Y5), pkt, "stamp:upgrade");
    expect(res.ok).toBe(true);
    expect(res.text).toContain("品阶晋升");
    const expectedLast = stampRows.filter((r) => num(r.grade) > 1).at(-1) as Row;
    expect(getRole1(data, c.id)?.stamp).toBe(num(expectedLast.id));
  });

  it("type19 applier 全表档：落盘为表首行印记", () => {
    const data = newSave();
    const g3 = stampRows.find((r) => num(r.grade) === 3) as Row;
    const c = createRole(data, deps(109), 1, { xing: "王", ming: "换", age: 20, tianz: 60, jinjie: 2, stamp: num(g3.id) });
    const pkt = rosterDomain.handlers[19](ectx(data, constRandom(0), Y5));
    if (!pkt) throw new Error("须先命中 type19");
    const res = rosterDomain.appliers[19](ectx(data, constRandom(0), Y5), pkt, "stamp:random");
    expect(res.ok).toBe(true);
    expect(getRole1(data, c.id)?.stamp).toBe(num((stampRows[0] as Row).id));
    expect(res.text).toContain("品阶变迁");
  });

  it("type19 applier 维持现状与未知选项均不落盘", () => {
    const data = newSave();
    const c = createRole(data, deps(110), 1, { xing: "王", ming: "守", age: 20, tianz: 60, jinjie: 2, stamp: 2 });
    const pkt = rosterDomain.handlers[19](ectx(data, constRandom(0), Y5));
    if (!pkt) throw new Error("须先命中 type19");
    const res = rosterDomain.appliers[19](ectx(data, constRandom(0), Y5), pkt, "decline");
    expect(res.ok).toBe(true);
    expect(getRole1(data, c.id)?.stamp).toBe(2);
    const bad = rosterDomain.appliers[19](ectx(data, constRandom(0), Y5), pkt, "不存在的选项");
    expect(bad.ok).toBe(false);
    expect(getRole1(data, c.id)?.stamp).toBe(2);
  });

  it("可被 registerDomainEvents 直接登记：types [7,19]、槽位转已实现，clearDomainEvents 复原", () => {
    try {
      const reg = registerDomainEvents(rosterDomain);
      expect(reg).toEqual({ line: "成员线", types: [7, 19] });
      expect(registeredDomainTypes()).toEqual([7, 19]);
      expect(slotStatus().find((s) => s.type === 7)).toMatchObject({ title: "印记觉醒", implemented: true, hasHandler: true });
      expect(slotStatus().find((s) => s.type === 19)).toMatchObject({ title: "印记变化", implemented: true, hasHandler: true });
      expect(slotOf(7)?.ownerLine).toBe("成员线");
      expect(slotOf(7)?.reason).toBe("");
      expect(domainApplierOf(19)).toBe(rosterDomain.appliers[19]);
    } finally {
      clearDomainEvents();
    }
    expect(registeredDomainTypes()).toEqual([]);
    // 集成后 type 7/19 的静态槽位基线＝已实现 + 归属「成员线接续」（处理器由登记挂载，清理后为空）
    expect(slotOf(7)?.ownerLine).toBe("成员线接续");
    expect(slotOf(7)?.implemented).toBe(true);
    expect(slotStatus().find((s) => s.type === 7)?.hasHandler).toBe(false);
  });
});
