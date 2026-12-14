/**
 * 宝物线（P2-A）回归：
 * - 装备门控（库存余量/槽位/成员状态）、type1/2 乘系数与 type3/4 直加；
 * - 卸装对称钳 0、一键分配排序与不覆盖、出售与归零删行清槽；
 * - reapplyLianqiValue 全族补差/扣差；
 * - 事件 4：未命中 null / 命中不写盘 / applier 末步写盘（kind 8 入仓 + kind 2/9 / 视频档免费）；
 * - 窗口 renderToString 冒烟（默认档 + 带宝物与成员的档）。
 *
 * 炼器系数在并行期由 lianqi.ts 的桩返回 100；本测试用 vi.mock 覆写 `roleLianqiValue`
 * 以验证「type1/2 乘系数、type3/4 直加」——被测 baowu.ts 仍只调用批准接口，不改炼器线文件。
 * 表值不手抄：宝物/事件行一律按 id 从生成表读取后断言。
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import { createDefaultSave } from "../../src/core/defaultSave.js";
import type { SaveData } from "../../src/core/types.js";
import {
  addBaoRole, autoAssignBaowu, baowuGainFor, ensureBaowuDefaults, equippedBaowuOf,
  removeBaoRole, reapplyLianqiValue, roleLianqiPercent, sellBaowu,
} from "../../src/core/baowu.js";
import { addBaowu } from "../../src/core/marriage.js";
import { domain } from "../../src/core/events/domain/baowu.js";
import type { EventContext } from "../../src/core/events/types.js";
import { windows } from "../../src/ui/windows/baowu.registry.js";
import { baowuGradeOf, baowuReplaceDeltas } from "../../src/ui/windows/BaowuWindow.js";
import lzBao from "../../src/data/generated/tables/lz_bao.json";
import lzBaoEvent from "../../src/data/generated/tables/lz_bao_event.json";
import { addMember, depsWith, newSave, seqRandom } from "./fixture-helpers.js";

/** 可控炼器系数（vi.mock 工厂必须可提升，故独立 hoisted 状态）。 */
const lianqiStub = vi.hoisted(() => ({ value: 100 }));
vi.mock("../../src/core/lianqi.js", () => ({
  LIANQI_BASE: 100,
  familyLianqiValue: () => lianqiStub.value,
  roleLianqiValue: () => lianqiStub.value,
}));

type Row = Record<string, unknown> & { id: number };
const baoRows = lzBao.rows as Row[];
const eventRows = lzBaoEvent.rows as Row[];
const baoById = new Map(baoRows.map((r) => [r.id, r]));

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/** 按 id 建库存（行从 addBaowu 建；num 覆写为指定值）。 */
function stock(data: SaveData, baoId: number, n: number): void {
  addBaowu(data, baoId, n);
  data.baowuInfo.objs[String(baoId)].num = n;
}

function member(data: SaveData, over: Record<string, unknown>): number {
  return addMember(data, { xing: "测", ming: "试", death: 0, embryonic: 0, age: 20, jinjie: 1, ...over } as never);
}

function ctxOf(data: SaveData, values: number[]): EventContext {
  return {
    data,
    deps: { config: defaultGameConfig, rng: seqRandom(values) },
    // lz_event_rate[510].num=5：三门槛要求总月数 ≥5，故测试日期取第 1 年 6 月（总月数 6）。
    date: { year: 1, month: 6, day: 1 },
  } as EventContext;
}

beforeEach(() => {
  lianqiStub.value = 100;
});

describe("baowu: 装备门控与系数", () => {
  it("库存余量、槽位占用、成员状态四类门控都返回明确失败且不写盘", () => {
    const data = newSave();
    const deps = depsWith(1);
    const r1 = member(data, { tianz: 100 });
    const r2 = member(data, { tianz: 50 });

    // 无库存行
    expect(addBaoRole(data, deps, 210101, r1).ok).toBe(false);

    // 有库存但槽已占
    stock(data, 210101, 2);
    stock(data, 210104, 1);
    expect(addBaoRole(data, deps, 210104, r1).ok).toBe(true);
    expect(equippedBaowuOf(data, deps, r1)[0]?.baoId).toBe(210104);
    const occupied = addBaoRole(data, deps, 210101, r1);
    expect(occupied.ok).toBe(false);
    expect(occupied.text).toContain("槽已占用");

    // 库存余量耗尽：num=1 只能装 1 人（num > roleid.length）
    stock(data, 230101, 1);
    expect(addBaoRole(data, deps, 230101, r1).ok).toBe(true);
    const noSpare = addBaoRole(data, deps, 230101, r2);
    expect(noSpare.ok).toBe(false);
    expect(noSpare.text).toContain("无余量");

    // 已故 / 胚胎成员
    const dead = member(data, { death: 1 });
    const baby = member(data, { embryonic: 1 });
    stock(data, 210101, 3);
    expect(addBaoRole(data, deps, 210101, dead).text).toContain("已故");
    expect(addBaoRole(data, deps, 210101, baby).text).toContain("胚胎");
  });

  it("type1/2 四维乘成员炼器系数并 floor，type3/4 直加，非四维字段始终直加", () => {
    lianqiStub.value = 150;
    const data = newSave();
    const deps = depsWith(2);
    const r1 = member(data, { tianz: 100 });
    const r2 = member(data, { tianz: 50 });
    expect(roleLianqiPercent(data, deps, r1)).toBe(150);

    const swordRow = baoById.get(210101)!;
    const beastRow = baoById.get(230101)!;
    stock(data, 210101, 1);
    stock(data, 230101, 1);

    expect(addBaoRole(data, deps, 210101, r1).ok).toBe(true);
    const swordGains = baowuGainFor(data, deps, 210101, r1);
    // 四维 floor(值 × 1.5)；lz_bao.award 等非四维字段不参与装备注入。
    expect(swordGains.att).toBe(Math.floor(num(swordRow.att) * 1.5));
    expect(swordGains.speed).toBe(Math.floor(num(swordRow.speed) * 1.5));
    const p2 = data.roleInfo2.objs[String(r1)];
    expect(num(p2.att)).toBe(Math.floor(num(swordRow.att) * 1.5));

    expect(addBaoRole(data, deps, 230101, r2).ok).toBe(true);
    const beastGains = baowuGainFor(data, deps, 230101, r2);
    expect(beastGains.att).toBe(num(beastRow.att));
    const p2b = data.roleInfo2.objs[String(r2)];
    expect(num(p2b.att)).toBe(num(beastRow.att));
  });

  it("卸装对称扣减且钳 0，槽位与 roleid 同步清理", () => {
    const data = newSave();
    const deps = depsWith(3);
    const r1 = member(data, { tianz: 100 });
    stock(data, 210101, 1);
    expect(addBaoRole(data, deps, 210101, r1).ok).toBe(true);

    // 人为压低四维，验证减法钳 0（不出现负值）
    const p2 = data.roleInfo2.objs[String(r1)];
    p2.att = 100;
    const res = removeBaoRole(data, deps, 210101, r1);
    expect(res.ok).toBe(true);
    expect(num(p2.att)).toBe(0);
    expect(num(p2.speed)).toBe(0);
    expect(equippedBaowuOf(data, deps, r1).length).toBe(0);
    expect(data.baowuInfo.objs["210101"].roleid).not.toContain(r1);
    // 再卸一次：归属已清，失败但不写盘
    expect(removeBaoRole(data, deps, 210101, r1).ok).toBe(false);
  });

  it("读档缺字段补默认（baowu 槽对象与库存行 roleid）且不新增第 44 分键", () => {
    const data = newSave();
    const before = Object.keys(data).length;
    const r1 = member(data, {});
    delete (data.roleInfo3.objs[String(r1)] as unknown as Record<string, unknown>).baowu;
    stock(data, 210101, 1);
    delete (data.baowuInfo.objs["210101"] as unknown as Record<string, unknown>).roleid;
    ensureBaowuDefaults(data);
    expect(data.roleInfo3.objs[String(r1)].baowu).toEqual({});
    expect(Array.isArray(data.baowuInfo.objs["210101"].roleid)).toBe(true);
    expect(Object.keys(data).length).toBe(before);
  });
});

describe("baowu: 一键分配", () => {
  it("按天资降序轮填，已占用槽不覆盖，库存余量耗尽即停", () => {
    const data = newSave();
    const deps = depsWith(4);
    const strong = member(data, { tianz: 300, ming: "强" });
    const mid = member(data, { tianz: 200, ming: "中" });
    const weak = member(data, { tianz: 100, ming: "弱" });
    stock(data, 210101, 2); // 神兵 ×2
    stock(data, 220101, 3); // 宝甲 ×3

    const out = autoAssignBaowu(data, deps, 1);
    expect(out.ok).toBe(true);
    expect(out.assigned.length).toBe(5);
    const slots = (id: number) => data.roleInfo3.objs[String(id)].baowu as unknown as Record<string, number | null>;
    expect(num(slots(strong)["1"])).toBe(210101);
    expect(num(slots(mid)["1"])).toBe(210101);
    expect(num(slots(weak)["1"])).toBe(0);
    expect([strong, mid, weak].every((id) => num(slots(id)["2"]) === 220101)).toBe(true);

    // 再分配一次：无空槽/无余量，明确返回未改动
    const again = autoAssignBaowu(data, deps, 1);
    expect(again.ok).toBe(false);
    expect(again.assigned.length).toBe(0);
  });

  it("已占用槽保留原宝物，不会被新分配覆盖", () => {
    const data = newSave();
    const deps = depsWith(5);
    const a = member(data, { tianz: 300 });
    const b = member(data, { tianz: 200 });
    const c = member(data, { tianz: 100 });
    stock(data, 210104, 1);
    stock(data, 210101, 2);
    // 先给天赋第二的 b 装另一件神兵
    expect(addBaoRole(data, deps, 210104, b).ok).toBe(true);
    const out = autoAssignBaowu(data, deps, 1);
    expect(out.ok).toBe(true);
    const slots = (id: number) => data.roleInfo3.objs[String(id)].baowu as unknown as Record<string, number | null>;
    expect(num(slots(a)["1"])).toBe(210101);
    expect(num(slots(c)["1"])).toBe(210101);
    expect(num(slots(b)["1"])).toBe(210104); // 不覆盖
  });

  it("年龄升序/境界降序/四维降序排序生效", () => {
    const data = newSave();
    const deps = depsWith(6);
    const young = member(data, { age: 18, jinjie: 1, tianz: 10 });
    const old = member(data, { age: 60, jinjie: 9, tianz: 10 });
    stock(data, 210101, 1);
    autoAssignBaowu(data, deps, 3); // 年龄升序 → young 先得
    expect(num((data.roleInfo3.objs[String(young)].baowu as unknown as Record<string, number>)["1"])).toBe(210101);
    expect(num((data.roleInfo3.objs[String(old)].baowu as unknown as Record<string, number>)["1"])).toBe(0);
  });
});

describe("baowu: 出售", () => {
  it("卖 1 件按 lz_bao.award 入账，归零删行", () => {
    const data = newSave();
    const deps = depsWith(7);
    stock(data, 210101, 1);
    const beforeDiamond = num(data.base.diamond);
    const award = String(baoById.get(210101)!.award).split("|").map((s) => parseInt(s, 10));
    const res = sellBaowu(data, deps, 210101, 1);
    expect(res.ok).toBe(true);
    expect(res.gained).toBe(award[1]);
    expect(num(data.base.diamond)).toBe(beforeDiamond + award[1]);
    expect(data.baowuInfo.objs["210101"]).toBeUndefined();
  });

  it("卖到 0 时清空仍归属成员的槽位并对称扣四维", () => {
    const data = newSave();
    const deps = depsWith(8);
    const r1 = member(data, { tianz: 100 });
    stock(data, 210101, 1);
    expect(addBaoRole(data, deps, 210101, r1).ok).toBe(true);
    expect(num(data.roleInfo2.objs[String(r1)].att)).toBe(num(baoById.get(210101)!.att));
    const res = sellBaowu(data, deps, 210101, 1);
    expect(res.ok).toBe(true);
    expect(res.removed).toBe(true);
    expect(data.baowuInfo.objs["210101"]).toBeUndefined();
    expect(num((data.roleInfo3.objs[String(r1)].baowu as unknown as Record<string, number>)["1"])).toBe(0);
    expect(num(data.roleInfo2.objs[String(r1)].att)).toBe(0);
  });

  it("有装备时出售先卸一位：装备数减一、四维扣回、库存减一（WBaowu.bindInfo.sellfun）", () => {
    const data = newSave();
    const deps = depsWith(11);
    const r1 = member(data, { tianz: 100 });
    const r2 = member(data, { tianz: 200 });
    stock(data, 210101, 3);
    expect(addBaoRole(data, deps, 210101, r1).ok).toBe(true);
    expect(addBaoRole(data, deps, 210101, r2).ok).toBe(true);
    const att = num(baoById.get(210101)!.att);
    expect(num(data.roleInfo2.objs[String(r1)].att)).toBe(att);
    expect(num(data.roleInfo2.objs[String(r2)].att)).toBe(att);
    const row0 = data.baowuInfo.objs["210101"] as unknown as { num: number; roleid: number[] };
    expect(row0.roleid.length).toBe(2);
    const res = sellBaowu(data, deps, 210101, 1);
    expect(res.ok).toBe(true);
    expect(res.text).toContain("已先卸下");
    const row = data.baowuInfo.objs["210101"] as unknown as { num: number; roleid: number[] };
    expect(row.num).toBe(2);
    expect(row.roleid.length).toBe(1);
    // roleid 队列首位被卸（FIFO 外推），其四维回落、槽清空；另一人保持装备
    expect(row.roleid[0]).toBe(r2);
    expect(num(data.roleInfo2.objs[String(r1)].att)).toBe(0);
    expect(num(data.roleInfo2.objs[String(r2)].att)).toBe(att);
    expect(num((data.roleInfo3.objs[String(r1)].baowu as unknown as Record<string, number>)["1"])).toBe(0);
    expect(num((data.roleInfo3.objs[String(r2)].baowu as unknown as Record<string, number>)["1"])).toBe(210101);
  });

  it("出售全部时全卸并删行，已装备数永不超过库存数", () => {
    const data = newSave();
    const deps = depsWith(12);
    const r1 = member(data, { tianz: 100 });
    const r2 = member(data, { tianz: 200 });
    stock(data, 210101, 3);
    expect(addBaoRole(data, deps, 210101, r1).ok).toBe(true);
    expect(addBaoRole(data, deps, 210101, r2).ok).toBe(true);
    const res = sellBaowu(data, deps, 210101, 3);
    expect(res.ok).toBe(true);
    expect(res.removed).toBe(true);
    expect(data.baowuInfo.objs["210101"]).toBeUndefined();
    expect(num((data.roleInfo3.objs[String(r1)].baowu as unknown as Record<string, number>)["1"])).toBe(0);
    expect(num((data.roleInfo3.objs[String(r2)].baowu as unknown as Record<string, number>)["1"])).toBe(0);
    expect(num(data.roleInfo2.objs[String(r1)].att)).toBe(0);
    expect(num(data.roleInfo2.objs[String(r2)].att)).toBe(0);
  });
  it("无库存/无表行时返回失败且不改存档", () => {
    const data = newSave();
    const deps = depsWith(9);
    const before = JSON.stringify(data);
    expect(sellBaowu(data, deps, 999999, 1).ok).toBe(false);
    stock(data, 210101, 1);
    sellBaowu(data, deps, 210101, 1);
    const after = JSON.stringify(data);
    expect(after).not.toBe(before);
    expect(sellBaowu(data, deps, 210101, 1).ok).toBe(false);
  });
});

describe("baowu: 炼器系数补差", () => {
  it("old→new 对全族 type1/2 四维补差，回退时对称扣减", () => {
    const data = newSave();
    const deps = depsWith(10);
    const r1 = member(data, { tianz: 100 });
    const r2 = member(data, { tianz: 200 });
    stock(data, 210101, 2);
    expect(addBaoRole(data, deps, 210101, r1).ok).toBe(true);
    expect(addBaoRole(data, deps, 210101, r2).ok).toBe(true);
    const att0 = num(data.roleInfo2.objs[String(r1)].att);
    const delta = Math.floor((105 - 100) / 100 * num(baoById.get(210101)!.att));

    reapplyLianqiValue(data, deps, 100, 105);
    expect(num(data.roleInfo2.objs[String(r1)].att)).toBe(att0 + delta);
    expect(num(data.roleInfo2.objs[String(r2)].att)).toBe(att0 + delta);

    reapplyLianqiValue(data, deps, 105, 100);
    expect(num(data.roleInfo2.objs[String(r1)].att)).toBe(att0);
    expect(num(data.roleInfo2.objs[String(r2)].att)).toBe(att0);
  });

  it("扣差钳 0，且 type3/4 与未装备成员不受影响", () => {
    const data = newSave();
    const deps = depsWith(11);
    const r1 = member(data, { tianz: 100 });
    const r2 = member(data, { tianz: 50 });
    stock(data, 210101, 1);
    stock(data, 230101, 1);
    addBaoRole(data, deps, 210101, r1);
    addBaoRole(data, deps, 230101, r2);
    const beastAtt = num(data.roleInfo2.objs[String(r2)].att);
    data.roleInfo2.objs[String(r1)].att = 1;
    reapplyLianqiValue(data, deps, 100, 50);
    expect(num(data.roleInfo2.objs[String(r1)].att)).toBe(0); // 减法钳 0
    expect(num(data.roleInfo2.objs[String(r2)].att)).toBe(beastAtt); // 灵兽不吃系数
  });
});

describe("baowu: 事件 4", () => {
  it("门槛未命中返回 null（掷点高于 lz_event_rate[510].rate）", () => {
    const data = newSave();
    member(data, { tianz: 100 });
    const ctx = ctxOf(data, [0.9999]);
    expect(domain.handlers[4](ctx)).toBeNull();
  });

  it("命中时产出事件包但不写盘，标题/正文/选项来自 lz_bao_event", () => {
    const data = newSave();
    member(data, { tianz: 100, ming: "宝" });
    // 全表只有 id=8 的 event 正文含 xxx 占位符；lv2 且 last_realm=1，第 2 阶家族可取。
    data.shijiaInfo.titId = 2;
    const rows = eventRows.filter((r) => num(r.last_lv) <= 2 && num(r.last_realm) <= 1);
    const idx = rows.findIndex((r) => r.id === 8);
    expect(idx).toBeGreaterThanOrEqual(0);
    const ctx = ctxOf(data, [0, 0, idx / (rows.length - 1)]);
    const before = JSON.stringify(data);
    const packet = domain.handlers[4](ctx);
    expect(JSON.stringify(data)).toBe(before); // 处理器不写盘
    expect(packet?.type).toBe(4);
    expect(packet?.payload?.title).toBe(String(rows[idx].title));
    expect(packet?.payload?.body).toContain("测宝");
    expect(packet?.payload?.body).not.toContain("xxx");
    expect(packet?.payload?.options.length).toBe(2); // id=8 有 choice2
    expect(packet?.payload?.options[0].id).toBe("bao:1");
    expect(packet?.payload?.options[0].cost?.length).toBe(0); // need1 全为 0
  });

  it("applier 末步写盘：kind 8 抽 1 件入仓 + kind 2 加 5 仙晶", () => {
    const data = newSave();
    const ctx = ctxOf(data, [0, 0, 0, 0, 0, 0]);
    member(data, { tianz: 100, ming: "宝" });
    const packet = domain.handlers[4](ctx)!;
    const diamond0 = num(data.base.diamond);
    const res = domain.appliers[4](ctx, packet, "bao:1");
    expect(res.ok).toBe(true);
    expect(res.wrote).toBe(true);
    expect(num(data.base.diamond)).toBe(diamond0 + 5);
    const stockRows = Object.values(data.baowuInfo.objs);
    expect(stockRows.length).toBe(1);
    expect(stockRows[0].num).toBe(1);
    // lv=1 奖池最后一条 rate1<=1 的行是 step1/pin1 → lz_bao 首个同档候选（生成表顺序）
    const step1pin1 = baoRows.filter((r) => num(r.step) === 1 && num(r.pin) === 1);
    expect(stockRows[0].id).toBe(step1pin1[0].id);
  });

  it("失败档 kind 9 给目标加暗疾，ok=false 但 wrote=true", () => {
    const data = newSave();
    const ctx = ctxOf(data, [0, 0, 0, 1]); // 第 4 次掷点=100 > rate1=50
    const rid = member(data, { tianz: 100 });
    const packet = domain.handlers[4](ctx)!;
    const before = num(data.roleInfo1.objs[String(rid)].anji);
    const res = domain.appliers[4](ctx, packet, "bao:1");
    expect(res.ok).toBe(false);
    expect(res.wrote).toBe(true);
    expect(num(data.roleInfo1.objs[String(rid)].anji)).toBe(before + 1);
  });

  it("need2 首值 9（视频档）在单机按免费处理；2|20 正常计费", () => {
    // 视频档：lv<=3 里 need2 以 9| 开头的行只有 id=14（last_realm=11）；按真实行序取下标。
    const data = newSave();
    member(data, { tianz: 100, age: 20, jinjie: 11, ming: "宝" });
    data.shijiaInfo.titId = 3;
    const rows3 = eventRows.filter((r) => num(r.last_lv) <= 3 && num(r.last_realm) <= 11);
    const videoIdx = rows3.findIndex((r) => String(r.need2).startsWith("9|"));
    expect(videoIdx).toBeGreaterThanOrEqual(0);
    const ctx = ctxOf(data, [0, 0, videoIdx / (rows3.length - 1)]);
    const packet = domain.handlers[4](ctx)!;
    expect(packet.payload?.options[1].cost?.length).toBe(0);
    expect(packet.payload?.options[1].rewardPreview).toBe("成功率约 " + num(rows3[videoIdx].rate2) + "%");
    expect(String(packet.payload?.options[1].label)).not.toBe("");

    // 2|20 档：lv<=1 里只有 id=4，应产生 20 仙晶消耗。
    const data2 = newSave();
    member(data2, { tianz: 100, ming: "宝" });
    const rows1 = eventRows.filter((r) => num(r.last_lv) <= 1 && num(r.last_realm) <= 1);
    const payIdx = rows1.findIndex((r) => String(r.need2).startsWith("2|20"));
    expect(payIdx).toBeGreaterThanOrEqual(0);
    const ctx2 = ctxOf(data2, [0, 0, payIdx / (rows1.length - 1)]);
    const p2 = domain.handlers[4](ctx2)!;
    expect(p2.payload?.options[1].cost?.[0]).toMatchObject({ type: 2, amount: 20 });
  });
});

describe("baowu: 窗口注册表与 renderToString 冒烟", () => {
  function renderWindow(data: SaveData): string {
    const w = windows.find((x) => x.id === "baowu.baowu")!;
    const ctx = {
      data,
      mutate: (fn: () => void) => fn(),
      close: () => undefined,
      open: () => undefined,
      payload: null,
      refresh: () => undefined,
    };
    return renderToString(createElement(() => w.render(ctx as never)));
  }

  it("注册表元信息符合契约：装备组、order 20、无 openId", () => {
    const w = windows.find((x) => x.id === "baowu.baowu")!;
    expect(w.title).toBe("宝物");
    expect(w.entry?.group).toBe("装备");
    expect(w.entry?.label).toBe("宝物");
    expect(w.entry?.order).toBe(20);
    expect(w.entry?.openId).toBeUndefined();
  });

  it("默认档（空仓库/无成员）渲染不抛错并有明确空态提示", () => {
    const html = renderWindow(createDefaultSave(1000));
    expect(html).toContain("宝库空空如也");
    expect(html).toContain("族中暂无存活成员");
    // 关闭钮由外壳统一承载，窗口正文不再渲染「关闭」文案。
  });

  it("带宝物与成员的档渲染出库存、炼器系数与已装备清单", () => {
    const data = newSave();
    const deps = depsWith(12);
    const r1 = member(data, { tianz: 100, ming: "宝" });
    stock(data, 210101, 2);
    addBaoRole(data, deps, 210101, r1);
    const html = renderWindow(data);
    expect(html).toContain("重铁戟");
    expect(html).toContain("炼器系数");
    expect(html).toContain("卸装");
    expect(html).toContain("一键分配");
    expect(html).toContain("出售 1 件");
  });
});

describe("baowu: V2 阶段二一键换装与选人条", () => {
  const deps = depsWith(21);

  function renderWindow(data: SaveData): string {
    const w = windows.find((x) => x.id === "baowu.baowu")!;
    const ctx = {
      data,
      mutate: (fn: () => void) => fn(),
      close: () => undefined,
      open: () => undefined,
      payload: null,
      refresh: () => undefined,
    };
    return renderToString(createElement(() => w.render(ctx as never)));
  }

  it("品阶色档：1–6 品原样落到 --wx-grade-N，缺省与越界按 1 品", () => {
    for (let pin = 1; pin <= 6; pin += 1) expect(baowuGradeOf(pin)).toBe(pin);
    expect(baowuGradeOf(0)).toBe(1);
    expect(baowuGradeOf(9)).toBe(1);
    expect(baowuGradeOf(undefined)).toBe(1);
  });

  it("换装四维差值 = 新宝 − 旧宝（同一成员、同一炼器系数口径）", () => {
    const data = newSave();
    const r1 = member(data, { tianz: 100 });
    const oldRow = baoById.get(210104)!;
    const newRow = baoById.get(210101)!;
    stock(data, 210104, 1);
    stock(data, 210101, 1);
    expect(addBaoRole(data, deps, 210104, r1).ok).toBe(true);

    const deltas = baowuReplaceDeltas(data, deps, 210101, 210104, r1);
    expect(deltas.map((d) => d.key)).toEqual(["att", "hp", "def", "speed"]);
    for (const d of deltas) {
      expect(d.value).toBe(num(newRow[d.key]) - num(oldRow[d.key]));
    }
    // 未选成员时不给差值（没有可比较的旧宝归属）
    expect(baowuReplaceDeltas(data, deps, 210101, 210104, 0)).toEqual([]);
  });

  it("槽位被占时卡片给「替换装备」并展示差值，不再要求先滑到底部卸装", () => {
    const data = newSave();
    const r1 = member(data, { tianz: 100, ming: "换" });
    stock(data, 210104, 1);
    stock(data, 210101, 1);
    expect(addBaoRole(data, deps, 210104, r1).ok).toBe(true);

    const html = renderWindow(data);
    expect(html).toContain("替换装备");
    expect(html).toContain("替换「");
    expect(html).not.toContain("槽已被占用");
    // 已装备的那一件显示为「已装备」而不是再给一次装备入口
    expect(html).toContain("已装备");
  });

  it("选人条：横向头像按钮带成员 testid、境界与战力，正文不再用原生 select 选人", () => {
    const data = newSave();
    const r1 = member(data, { tianz: 100, ming: "甲" });
    const r2 = member(data, { tianz: 80, ming: "乙" });
    stock(data, 210101, 1);

    const html = renderWindow(data);
    expect(html).toContain(`data-testid="baowu-member-${r1}"`);
    expect(html).toContain(`data-testid="baowu-member-${r2}"`);
    expect(html).toContain("战力");
    expect(html).toContain("wx-bao-member-strip");
    expect(html).not.toContain('<select aria-label="装备目标成员"');
    // 品阶染色落在卡片上（1 品 → 墨灰档）
    expect(html).toContain("wx-bao-grade-" + baowuGradeOf(num(baoById.get(210101)?.pin)));
  });
});
