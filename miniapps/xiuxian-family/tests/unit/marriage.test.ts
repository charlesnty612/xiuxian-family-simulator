/**
 * 婚育血脉线单测（tests/fixtures/marriage-fertility.json 的 MARR-* 回归 + 本线公式与边界）。
 *
 * 覆盖：
 * - MARR-001..008 逐条落成断言（与原 fixtures 同口径；MARR-007/008 走 P0 现成算子）。
 * - 缘分：门槛 600/601 与全族仅 1 人升 5000 的 5000/5001、候选排除、配偶参数钳界、
 *   相遇骰点 1..len-1、末步才写盘、婉拒/不办/换一位不留半结算、三档费用与资源不足、
 *   贺礼只落 baowuInfo 数据面。
 * - 生育：门槛 222/223 与唯一首胎 2220/2221、孕育区间与刷新（扣 10 神源、×1.05 与 +2 钳界）、
 *   确认建胚胎（tabId+1、embryonicRole 300 天、三处索引、child[] 双向、parent1/2）、
 *   字辈取字、下代恰 2 人时性别取反、300 天出世与出生公告（sp10 去重）。
 * - 增进感情：333/334、条目抽取下限、候选不足提前收口、接受落修为（expDay 非零才有实质断言）、
 *   换一批扣 25 仙晶且可反复、婉拒不写盘。
 * - 孕育刷新只给一次（原文刷新后 lay/btn_4.active=!1）、姓名独立两抽（允许同行）。
 *
 * 全部纯逻辑、固定种子/脚本化骰点，不依赖 DOM、不联网、不读墙钟。
 */
import { describe, expect, it } from "vitest";
import { createDefaultSave } from "../../src/core/defaultSave.js";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import { createSeededRandom, type RandomSource } from "../../src/core/random.js";
import {
  childInterval,
  childIntervalRefreshed,
  embryonicName,
  fertilityCandidates,
  fertilityCoupleCount,
  fertilityRate,
  findYuanfenRen,
  getAfrerNum,
  getRole1,
  getRole3,
  weddingQuote,
  zhuyanChoose,
} from "../../src/core/settlement.js";
import { createSettlementEvents, dayRefresh, yearRefresh } from "../../src/core/timeSettlement.js";
import type { RoleInfo1Row, SaveData } from "../../src/core/types.js";
import {
  CONCEIVE_REFRESH_COST,
  EMOTION_ITEM_COUNT,
  EMOTION_REFRESH_COST,
  applyEmotion,
  birthAnnounce,
  childIntervalsFor,
  conceiveChild,
  drawEmotionItems,
  emotionGate,
  fertilityGate,
  marriageGroup,
  marriageRow,
  marriageRows,
  nameChild,
  pickEncounter,
  refreshChildIntervals,
  rollBodyCandidates,
  rollSpouse,
  settleWedding,
  yuanfenGate,
  type SpouseSpec,
} from "../../src/core/marriage.js";
import { domain } from "../../src/core/events/domain/marriage.js";
import lzDxJson from "../../src/data/generated/tables/lz_dx.json";
import lzDxEventJson from "../../src/data/generated/tables/lz_dx_event.json";
import lzAwardBaoJson from "../../src/data/generated/tables/lz_award_bao.json";
import type { EventContext, EventPacket } from "../../src/core/events/types.js";

// ===================== 脚手架（本文件自备，不改共享 helper） =====================

/**
 * 默认测试档：引导进度按「已完成」置 99。
 * 旧断言（普通/盛大婚礼收费、刷新扣 10 神源）都以「非引导期」为前提；
 * 原作引导期免单（yindao2<=2 只开盛大 0 仙晶、yindao4<=1 刷新 0 神源）另有专门用例覆盖。
 */
function newSave(): SaveData {
  const data = createDefaultSave(1000);
  data.yindao.yindao2 = 99;
  data.yindao.yindao3 = 99;
  data.yindao.yindao4 = 99;
  data.yindao.yindao5 = 99;
  data.yindao.yindao6 = 99;
  return data;
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/** 建人（克隆默认模板后覆写，不引入第二份表值）。 */
function addMember(data: SaveData, over: Partial<RoleInfo1Row> = {}): number {
  const nextId = Math.max(Number(data.sysId ?? 0), ...Object.keys(data.roleInfo1.objs).map(Number), 0) + 1;
  const r1 = { ...clone(data.roleInfo1.obj), id: nextId, ...over } as RoleInfo1Row;
  if (!Array.isArray(r1.child)) r1.child = [];
  data.roleInfo1.objs[String(nextId)] = r1;
  data.roleInfo2.objs[String(nextId)] = { ...clone(data.roleInfo2.obj), id: nextId };
  data.roleInfo3.objs[String(nextId)] = { ...clone(data.roleInfo3.obj), id: nextId };
  data.sysId = nextId;
  return nextId;
}

function deps(seed = 20) {
  return { config: defaultGameConfig, rng: createSeededRandom(seed) };
}

/** 按序返回脚本给定的 next()（尾部重复末值），供门槛骰精确命中。 */
function seqRandom(values: number[]): RandomSource {
  let i = 0;
  return { next: () => values[Math.min(i++, values.length - 1)] ?? 0 };
}

/** 第 i 次 next() 用脚本值，其余走种子源：用于「只锁门槛骰、其余随机照常」。 */
function scripted(script: Record<number, number>, seed = 20): RandomSource {
  const base = createSeededRandom(seed);
  let i = 0;
  return {
    next: () => {
      const v = script[i];
      i += 1;
      return typeof v === "number" ? v : base.next();
    },
  };
}

/** randInt1(lo,hi) 命中 t 所需的 next() 值（Math.round(next*(hi-lo)+lo)）。 */
function at(t: number, lo = 1, hi = 10000): number {
  return hi === lo ? 0 : (t - lo) / (hi - lo);
}

/** 夫妇：女方挂 femaleRole、双方 peiou 互绑、女方 hou 预算。 */
function makeCouple(
  data: SaveData,
  opts: { femaleTab?: number; maleTab?: number; femaleAge?: number; maleAge?: number; children?: number[]; hou?: number } = {},
): { f: number; m: number } {
  const f = addMember(data, {
    sex: 2,
    age: opts.femaleAge ?? 20,
    tabId: opts.femaleTab ?? 1,
    child: [...(opts.children ?? [])],
    hou: opts.hou ?? 3,
    death: 0,
    embryonic: 0,
    jinjie: 3,
    tianz: 60,
    body: 1,
    stamp: 1,
    xing: "李",
    ming: "婉",
  });
  const m = addMember(data, {
    sex: 1,
    age: opts.maleAge ?? 22,
    tabId: opts.maleTab ?? 1,
    death: 0,
    embryonic: 0,
    jinjie: 3,
    tianz: 60,
    body: 1,
    stamp: 1,
    xing: "王",
    ming: "磐",
  });
  data.roleInfo1.objs[String(f)].peiou = m;
  data.roleInfo1.objs[String(m)].peiou = f;
  data.femaleRole.objs[String(f)] = { id: f };
  return { f, m };
}

/** 血脉内的缘分候选（男主角）。 */
function makeProposer(data: SaveData, over: Partial<RoleInfo1Row> = {}): number {
  const id = addMember(data, {
    sex: 1,
    age: 20,
    tabId: 1,
    jinjie: 5,
    stamp: 1,
    tianz: 100,
    body: 1,
    death: 0,
    embryonic: 0,
    peiou: 0,
    xing: "王",
    ming: "磐",
    ...over,
  });
  data.bloodFamily.objs[String(id)] = { id };
  return id;
}

/** 固定单行名字池的配置替身：让命名断言可精确（name1/2/3 由用例自定义，不抄表值）。 */
function nameStub() {
  return {
    ...defaultGameConfig,
    group: (table: string, key: string | number, field: string) =>
      table === "lz_name"
        ? [{ id: 1, sex: 1, name1: "王", name2: "玄德", name3: "升" }]
        : defaultGameConfig.group(table, key, field),
  } as unknown as typeof defaultGameConfig;
}

function ctxOf(data: SaveData, rng: RandomSource, bornIds?: number[]): EventContext {
  return {
    data,
    deps: { config: defaultGameConfig, rng },
    date: { year: data.base.year, month: data.base.month, day: data.base.day },
    bornIds,
  };
}

/** 存档要点快照：断言「中间步不写盘」用。 */
function snapshot(data: SaveData) {
  return {
    roles: Object.keys(data.roleInfo1.objs).length,
    peiou: Object.values(data.roleInfo1.objs).map((r) => r.peiou).join(","),
    child: Object.values(data.roleInfo1.objs).map((r) => (r.child ?? []).join("|")).join(","),
    gold: data.base.gold,
    diamond: data.base.diamond,
    shenyuan: data.base.shenyuan,
    impetus: data.shijiaInfo.impetus,
    female: Object.keys(data.femaleRole.objs).join(","),
    blood: Object.keys(data.bloodFamily.objs).join(","),
    embryos: Object.keys(data.embryonicRole.objs).join(","),
    baowu: Object.keys(data.baowuInfo.objs).join(","),
    sp: JSON.stringify(data.roleInfo4.roleSp),
  };
}

const yuanfenHandler = domain.handlers[1];
const fertilityHandler = domain.handlers[3];
const emotionHandler = domain.handlers[12];
const yuanfenApplier = domain.appliers[1];
const fertilityApplier = domain.appliers[3];
const emotionApplier = domain.appliers[12];

// ===================== MARR-* 回归 =====================

describe("MARR fixtures（marriage-fertility.json 逐条）", () => {
  it("MARR-001 缘分候选五条件合取", () => {
    const data = newSave();
    const mk = (over: Partial<RoleInfo1Row>) => {
      const id = addMember(data, { death: 0, embryonic: 0, peiou: 0, ...over });
      data.bloodFamily.objs[String(id)] = { id };
      return id;
    };
    mk({ age: 17, jinjie: 1, stamp: 1 });
    mk({ age: 20, jinjie: 0, stamp: 1 });
    mk({ age: 20, jinjie: 1, stamp: 0 });
    mk({ age: 20, jinjie: 1, stamp: 1, peiou: 999 });
    mk({ age: 20, jinjie: 1, stamp: 1, death: 1 });
    const ok = mk({ age: 20, jinjie: 1, stamp: 1 });
    expect(findYuanfenRen(data).map((r) => r.id)).toEqual([ok]);
  });

  it("MARR-002 婚礼三档费用公式与声势", () => {
    const d = deps(1);
    expect(weddingQuote(d, 10, 1)).toEqual({ costType: 1, cost: 1000, impetus: 10 });
    expect(weddingQuote(d, 10, 2)).toEqual({ costType: 0, cost: 0, impetus: 0 });
    expect(weddingQuote(d, 4, 3)).toEqual({ costType: 2, cost: 10, impetus: 30 });
  });

  it("MARR-003 子嗣预算分段严格大于", () => {
    expect(getAfrerNum(deps(1), 1)).toBe(3);
    expect(getAfrerNum({ config: defaultGameConfig, rng: seqRandom([at(5001)]) }, 2)).toBe(3);
    expect(getAfrerNum({ config: defaultGameConfig, rng: seqRandom([at(5000)]) }, 2)).toBe(2);
    expect(getAfrerNum({ config: defaultGameConfig, rng: seqRandom([at(1501)]) }, 2)).toBe(2);
    expect(getAfrerNum({ config: defaultGameConfig, rng: seqRandom([at(1500)]) }, 2)).toBe(1);
  });

  it("MARR-004 生育排除链七项各命中一例 + 唯一首胎十倍窗", () => {
    // 七项排除：逐项独立建档，确认该女方被排除（互不干扰）
    const cases: Array<{ name: string; build: (d: SaveData) => number }> = [
      // hou 取 4：若沿用默认 3，则 hou<=child.length(3) 同时命中，无法隔离本项
      { name: "子女已满 3", build: (d) => makeCouple(d, { femaleTab: 1, children: [1, 2, 3], hou: 4 }).f },
      { name: "本代 tabId>=20", build: (d) => makeCouple(d, { femaleTab: 20 }).f },
      { name: "夫妇年龄和>300", build: (d) => makeCouple(d, { femaleTab: 1, femaleAge: 200, maleAge: 150 }).f },
      { name: "hou<=child.length", build: (d) => makeCouple(d, { femaleTab: 1, hou: 0 }).f },
      {
        name: "末胎仍是胚胎",
        build: (d) => {
          const { f } = makeCouple(d);
          const fetus = addMember(d, { tabId: 2, age: 1, embryonic: 1, death: 0 });
          d.roleInfo1.objs[String(f)].child = [fetus];
          return f;
        },
      },
      {
        name: "下一代已满 10 人",
        build: (d) => {
          const { f } = makeCouple(d);
          // 世代计数按 bloodFamily 统计（原文 o=a.bloodFamily.objs），故须同时登记血脉
          for (let i = 0; i < 10; i++) {
            const c = addMember(d, { tabId: 2, death: 0, embryonic: 0 });
            d.bloodFamily.objs[String(c)] = { id: c };
          }
          return f;
        },
      },
      {
        name: "配偶已死",
        build: (d) => {
          const { f, m } = makeCouple(d);
          d.roleInfo1.objs[String(m)].death = 1;
          return f;
        },
      },
    ];
    for (const c of cases) {
      const d = newSave();
      const id = c.build(d);
      expect(fertilityCandidates(d).map((r) => r.id), c.name).not.toContain(id);
    }
    // 全合组：唯一候选、唯一夫妇首胎 → 有效率 222*10
    const data = newSave();
    const d = deps(1);
    const good = makeCouple(data, { femaleTab: 1 });
    expect(fertilityCandidates(data).map((r) => r.id)).toEqual([good.f]);
    expect(fertilityRate(data, d)).toBe(2220);
    // 非唯一夫妇不放大
    const data2 = newSave();
    makeCouple(data2, { femaleTab: 1 });
    makeCouple(data2, { femaleTab: 1 });
    expect(fertilityRate(data2, d)).toBe(222);
    expect(defaultGameConfig.row("lz_event_rate", 509)?.rate).toBe(222);
  });

  it("MARR-004c 两对存活夫妇、其中一对被排除时按原文不放大（222，而非 2220）", () => {
    // 原文 SJHomeTufa.inoculationMan：1==x && f.length>0 && 0==f[0].child.length 才 h*=10，
    // x 是「女方存活且配偶存活」的夫妇总数（!death 即 x+=1），与后续排除链无关。
    // 本例：A 对全合（唯一候选）、B 对因 child>=3 被排除 ⇒ x==2，原文不放大。
    const data = newSave();
    const d = deps(1);
    const good = makeCouple(data, { femaleTab: 1, hou: 1 });
    // B 对：已生三胎（child>=3 是第一道排除），仍计存活夫妇
    const excluded = makeCouple(data, { femaleTab: 1, hou: 3, children: [9001, 9002, 9003] });
    expect(fertilityCandidates(data).map((r) => r.id)).toEqual([good.f]);
    expect(fertilityCoupleCount(data)).toBe(2);
    expect(fertilityRate(data, d)).toBe(222);
    // 对照：把 B 对的女方标记死亡后只剩 1 对存活夫妇，十倍窗才成立
    data.roleInfo1.objs[String(excluded.f)].death = 1;
    expect(fertilityCoupleCount(data)).toBe(1);
    expect(fertilityRate(data, d)).toBe(2220);
  });

  it("MARR-005 孕育区间查表（父母天资和 100 / 灵根等级和 2）", () => {
    const d = deps(1);
    const iv = childInterval(d, 100, 2);
    expect(iv.tianz).toEqual([40, 55]);
    expect(iv.body).toEqual([1, 2]);
    const rf = childIntervalRefreshed(iv);
    expect(rf.tianz[0]).toBeGreaterThanOrEqual(iv.tianz[0]);
    expect(rf.tianz[1]).toBeGreaterThanOrEqual(iv.tianz[1]);
    expect(rf.tianz[0]).toBeLessThanOrEqual(9999999);
    expect(rf.body[0]).toBeLessThanOrEqual(12);
  });

  it("MARR-006 胚胎 300 天周期与命名", () => {
    expect(newSave().embryonicRole.obj.day).toBe(300);
    expect(embryonicName([0, 0, "明"] as unknown as number[], 2, { name3: "升" })).toBe("明升");
    expect(embryonicName([], 1, { name1: "王", name2: "玄德", name3: "升" })).toBe("王玄德");
    const data = newSave();
    const id = addMember(data, { embryonic: 1 });
    data.embryonicRole.objs[String(id)] = { id, day: 300 };
    const d = deps(1);
    const born: number[] = [];
    for (let i = 0; i < 300; i++) {
      const ev = createSettlementEvents();
      dayRefresh(data, d, { year: 1, month: 1, day: 2 }, ev);
      born.push(...ev.bornIds);
    }
    expect(data.roleInfo1.objs[String(id)].embryonic).toBe(0);
    expect(born).toEqual([id]);
  });

  it("MARR-006b 产品路径命名：无字辈取 name2、有字辈取 zibei[父代tabId]+name3（原文口径）", () => {
    // 注意：fixtures 的 MARR-006 字面写「否则 name1+name2」，与原文 dealBaby（j=u.name2）冲突，
    // 本线按原文实现，故此处断言 name2；name1+name2 仅作为 P0 embryonicName 的契约在上一条断言。
    const data = newSave();
    const { f } = makeCouple(data);
    const noZi = conceiveChild(data, { config: nameStub(), rng: createSeededRandom(5) }, {
      motherId: f,
      tianzMin: 40,
      tianzMax: 55,
      bodyIds: [1],
    });
    expect(noZi.ming).toBe("玄德");
    // 有字辈：zibei[母方 tabId=1]="乙" → 乙+name3
    data.shijiaInfo.zibei = ["甲", "乙"];
    const withZi = conceiveChild(data, { config: nameStub(), rng: createSeededRandom(5) }, {
      motherId: f,
      tianzMin: 40,
      tianzMax: 55,
      bodyIds: [1],
    });
    expect(withZi.ming).toBe("乙升");
    expect(withZi.xing).toBe("王");
  });

  it("MARR-007 驻颜无费用、选否不回队", () => {
    const data = newSave();
    const id = addMember(data, { age: 35, zhuyan: 0, stage: 5 });
    data.infoOt.zyArr = [id];
    const gold = data.base.gold;
    const r = zhuyanChoose(data, true);
    expect(r.zhuyan).toBe(1);
    expect(r.stage).toBe(4);
    expect(data.base.gold).toBe(gold);
    expect(data.infoOt.zyArr).toEqual([]);
    expect(zhuyanChoose(data, true).id).toBeUndefined();
  });

  it("MARR-008 族内无自然死亡", () => {
    const data = newSave();
    const ids = [71, 150, 250].map((age) => addMember(data, { age, death: 0 }));
    const d = deps(1);
    for (let y = 0; y < 3; y++) yearRefresh(data, d, { year: 2 + y, month: 1, day: 1 }, createSettlementEvents());
    for (const id of ids) expect(data.roleInfo1.objs[String(id)].death).toBe(0);
  });
});

// ===================== 缘分：门槛与配偶生成 =====================

describe("缘分：门槛与配偶生成", () => {
  it("门槛 600：600 命中、601 落空（全族非独苗）", () => {
    const data = newSave();
    makeProposer(data);
    addMember(data, { sex: 1, age: 8, jinjie: 1, stamp: 0, death: 0, embryonic: 0 });
    expect(yuanfenGate(data, { config: defaultGameConfig, rng: seqRandom([0, at(600)]) })).toMatchObject({ rate: 600, roll: 600, hit: true });
    expect(yuanfenGate(data, { config: defaultGameConfig, rng: seqRandom([0, at(601)]) })).toMatchObject({ rate: 600, roll: 601, hit: false });
  });

  it("全族仅 1 人时升为 5000：5000 命中、5001 落空", () => {
    const data = newSave();
    makeProposer(data);
    expect(yuanfenGate(data, { config: defaultGameConfig, rng: seqRandom([0, at(5000)]) })).toMatchObject({ rate: 5000, roll: 5000, hit: true });
    expect(yuanfenGate(data, { config: defaultGameConfig, rng: seqRandom([0, at(5001)]) })).toMatchObject({ rate: 5000, roll: 5001, hit: false });
  });

  it("无候选时直接落空且不掷门槛骰", () => {
    const data = newSave();
    addMember(data, { sex: 1, age: 20, jinjie: 5, stamp: 1, peiou: 7, death: 0, embryonic: 0 });
    data.bloodFamily.objs["1"] = { id: 1 };
    expect(yuanfenGate(data, deps(1))).toMatchObject({ hit: false, rate: 0, roll: 0 });
  });

  it("配偶参数钳界：性别取反、年龄>=18、天资<=5000、境界<=88、灵根<=12 档、印记<=6 阶、部位 10 格", () => {
    const data = newSave();
    const proposer = getRole1(data, makeProposer(data, { age: 60, tianz: 4990, jinjie: 87, body: 12, stamp: 6 }))!;
    const sp = rollSpouse(deps(3), proposer)!;
    expect(sp.sex).toBe(2);
    expect(sp.age).toBeGreaterThanOrEqual(18);
    expect(sp.tianz).toBeGreaterThanOrEqual(1);
    expect(sp.tianz).toBeLessThanOrEqual(5000);
    expect(sp.jinjie).toBeGreaterThanOrEqual(1);
    expect(sp.jinjie).toBeLessThanOrEqual(88);
    expect(sp.stamp).toBeGreaterThan(0);
    expect(Object.keys(sp.buwei).length).toBe(10);
    expect(sp.buwei["3"]).toBe(sp.buwei["6"]);
    expect(sp.dxRoll).toBeGreaterThanOrEqual(1);
    expect(sp.dxRoll).toBeLessThanOrEqual(10000);
    const lv = Number(defaultGameConfig.row("lz_body", sp.body)?.lv ?? 0);
    expect(lv).toBeGreaterThanOrEqual(1);
    expect(lv).toBeLessThanOrEqual(12);
    const grade = Number(defaultGameConfig.row("lz_stamp", sp.stamp)?.grade ?? 0);
    expect(grade).toBeGreaterThanOrEqual(1);
    expect(grade).toBeLessThanOrEqual(6);
  });

  it("相遇骰点取 1..len-1（跳过组内首行）", () => {
    // lz_dx_event 尚未登记进 configRuntime，走本线回落读取（同一份生成表）
    const rows = marriageGroup(defaultGameConfig, "lz_dx_event", 1, "sex");
    const enc = pickEncounter({ config: defaultGameConfig, rng: seqRandom([at(1, 1, rows.length - 1)]) }, 1);
    expect(Number(enc?.id)).toBe(Number(rows[1].id));
    expect(Number(enc?.id)).not.toBe(Number(rows[0].id));
    // 文案占位符已随 sex 分组取到（xxx/yyy 由调用方替换）
    expect(enc?.event ?? "").toContain("xxx");
  });
});

// ===================== 缘分事件：多步与末步写盘 =====================

describe("缘分事件：相遇→婚礼→末步结算", () => {
  /** 造一份带可命中缘分的存档与已生成的相遇包。 */
  function buildYuanfen(seed = 20) {
    const data = newSave();
    const proposerId = makeProposer(data);
    data.base.gold = 100000;
    data.base.diamond = 1000;
    const ctx = ctxOf(data, scripted({ 1: at(1) }, seed)); // 第 2 次 next 为门槛骰=1 → 必中
    const packet = yuanfenHandler(ctx) as EventPacket;
    return { data, ctx, proposerId, packet };
  }

  it("命中产出相遇包：三选项、配偶随包携带、存档零改动", () => {
    const data = newSave();
    makeProposer(data);
    const before = snapshot(data);
    const packet = yuanfenHandler(ctxOf(data, scripted({ 1: at(1) }))) as EventPacket;
    expect(packet.type).toBe(1);
    expect(packet.payload?.options.map((o) => o.id)).toEqual(["meet:1", "meet:2", "meet:reroll"]);
    const sp = packet.payload?.details?.spouse as SpouseSpec;
    expect(sp.sex).toBe(2);
    expect(typeof sp.xing).toBe("string");
    expect(packet.payload?.details?.stage).toBe("meet");
    expect(snapshot(data)).toEqual(before);
  });

  it("未命中返回 null（601/10000 落空）", () => {
    const data = newSave();
    makeProposer(data);
    addMember(data, { sex: 1, age: 8, death: 0, embryonic: 0 });
    expect(yuanfenHandler(ctxOf(data, scripted({ 1: at(601) })))).toBeNull();
  });

  it("婉拒（选项≠correct）不写盘、不带 next", () => {
    const { data, ctx, packet } = buildYuanfen();
    const correct = Number(packet.payload?.details?.correct);
    const wrong = correct === 1 ? "meet:2" : "meet:1";
    const before = snapshot(data);
    const r = yuanfenApplier(ctx, packet, wrong);
    expect(r.ok).toBe(true);
    expect(r.next).toBeUndefined();
    expect(r.text.length).toBeGreaterThan(0);
    expect(snapshot(data)).toEqual(before);
  });

  it("换一位只换包不写盘，且换后仍是相遇步", () => {
    const { data, ctx, packet } = buildYuanfen(5);
    const before = snapshot(data);
    const r = yuanfenApplier(ctx, packet, "meet:reroll");
    expect(r.next).toBe(true);
    expect(r.packet.payload?.details?.stage).toBe("meet");
    expect(r.packet.payload?.details?.rerolls).toBe(1);
    expect(snapshot(data)).toEqual(before);
  });

  it("成婚 → 婚礼包（三档），中间步零改动（中途关窗不留半结算）", () => {
    const { data, ctx, packet } = buildYuanfen();
    const correct = Number(packet.payload?.details?.correct);
    const before = snapshot(data);
    const r = yuanfenApplier(ctx, packet, correct === 1 ? "meet:1" : "meet:2");
    expect(r.next).toBe(true);
    expect(r.packet.payload?.options.map((o) => o.id)).toEqual(["wed:1", "wed:2", "wed:3"]);
    expect(r.packet.payload?.details?.stage).toBe("wedding");
    // 关窗（不再调用 applier）：不得留下任何半结算
    expect(snapshot(data)).toEqual(before);
  });

  it("普通婚礼：扣灵石 (境界和)^2*10、声势 +10、配偶落籍同 tabId、hou/femaleRole 给女方、双方 sp9", () => {
    const { data, ctx, proposerId, packet } = buildYuanfen();
    const correct = Number(packet.payload?.details?.correct);
    const wedding = yuanfenApplier(ctx, packet, correct === 1 ? "meet:1" : "meet:2").packet;
    const tiers = wedding.payload?.details?.tiers as Array<{ id: number; costType: number; cost: number; impetus: number }>;
    const t1 = tiers.find((t) => t.id === 1)!;
    const goldBefore = data.base.gold;
    const r = yuanfenApplier(ctx, wedding, "wed:1");
    expect(r.next).toBeUndefined();
    expect(data.base.gold).toBe(goldBefore - t1.cost);
    expect(data.shijiaInfo.impetus).toBe(t1.impetus);
    const proposer = getRole1(data, proposerId)!;
    expect(proposer.peiou).toBeGreaterThan(0);
    const spouse = getRole1(data, proposer.peiou)!;
    expect(spouse.peiou).toBe(proposer.id);
    expect(spouse.tabId).toBe(proposer.tabId);
    expect(spouse.hou).toBeGreaterThanOrEqual(1);
    expect(spouse.hou).toBeLessThanOrEqual(3);
    expect(data.femaleRole.objs[String(spouse.id)]).toBeTruthy();
    expect(data.roleInfo4.roleSp[String(proposer.id)]).toContain("|sp9");
    expect(data.roleInfo4.roleSp[String(spouse.id)]).toContain("|sp9");
    // 配偶不进血脉（姻亲），否则会再次进入缘分候选
    expect(data.bloodFamily.objs[String(spouse.id)]).toBeUndefined();
    expect(findYuanfenRen(data).some((x) => x.id === spouse.id)).toBe(false);
  });

  it("不办婚礼：不结连理、不扣费、无声势（原文 WTufashijian16 只关闭窗口）", () => {
    const { data, ctx, packet } = buildYuanfen();
    const correct = Number(packet.payload?.details?.correct);
    const wedding = yuanfenApplier(ctx, packet, correct === 1 ? "meet:1" : "meet:2").packet;
    const before = snapshot(data);
    const r = yuanfenApplier(ctx, wedding, "wed:2");
    expect(r.ok).toBe(true);
    expect(r.next).toBeUndefined();
    expect(snapshot(data)).toEqual(before);
  });

  it("盛大婚礼：扣仙晶、声势 +30、贺礼 2~4 件只进 baowuInfo 数据面", () => {
    const { data, ctx, packet } = buildYuanfen();
    const correct = Number(packet.payload?.details?.correct);
    const wedding = yuanfenApplier(ctx, packet, correct === 1 ? "meet:1" : "meet:2").packet;
    const tiers = wedding.payload?.details?.tiers as Array<{ id: number; costType: number; cost: number; impetus: number }>;
    const t3 = tiers.find((t) => t.id === 3)!;
    const diamondBefore = data.base.diamond;
    const r = yuanfenApplier(ctx, wedding, "wed:3");
    expect(r.ok).toBe(true);
    expect(data.base.diamond).toBe(diamondBefore - t3.cost);
    expect(data.shijiaInfo.impetus).toBe(t3.impetus);
    const rows = Object.values(data.baowuInfo.objs);
    const total = rows.reduce((s, b) => s + Number(b.num ?? 0), 0);
    expect(total).toBeGreaterThanOrEqual(2);
    expect(total).toBeLessThanOrEqual(4);
    // 贺礼只写数据面：不归属任何成员
    for (const b of rows) expect((b.roleid ?? []).length).toBe(0);
  });

  it("婚礼子嗣预算走 getAfrerNum，且骰序为「贺礼在前」（第 4 次骰 = 预算）", () => {
    const data = newSave();
    // 提案人 tabId 必须 >1：getAfrerNum(tabId===1) 直接返回 3、不掷骰，那样这条骰序断言就失效了
    const proposerId = makeProposer(data, { tabId: 2 });
    data.base.gold = 100000;
    const proposer = getRole1(data, proposerId)!;
    const spouse = rollSpouse(deps(3), proposer)!;
    // 原文 WTufashijian17 骰序：贺礼数 → 逐件 rate → 逐件取件 → getAfrerNum。
    // 前三次脚本给 5001（若顺序被改成「预算在前」，预算会取 5001 → hou=3）；第 4 次给 1500 → hou=1。
    const rng = scripted({ 0: at(5001), 1: at(5001), 2: at(5001), 3: at(1500) });
    const out = settleWedding(data, { config: defaultGameConfig, rng }, proposerId, spouse, 1);
    expect(out.ok).toBe(true);
    expect(out.married).toBe(true);
    const spouseRow = getRole1(data, out.spouseId!)!;
    expect(spouseRow.hou).toBe(1);
  });

  it("资源不足时普通婚礼不落盘（checkConst 失败即作罢）", () => {
    const { data, ctx, packet } = buildYuanfen();
    const correct = Number(packet.payload?.details?.correct);
    const wedding = yuanfenApplier(ctx, packet, correct === 1 ? "meet:1" : "meet:2").packet;
    data.base.gold = 0;
    data.base.shenyuan = 0;
    const before = snapshot(data);
    const r = yuanfenApplier(ctx, wedding, "wed:1");
    expect(r.ok).toBe(false);
    expect(snapshot(data)).toEqual(before);
  });

  // ---- 原作引导期免单（WTufashijian2 的 yindao2<=2 分支）----
  it("引导期只开放盛大婚礼：0 仙晶、零仙晶可用、实际不扣、普通/不办不可选", () => {
    const { data, ctx, proposerId, packet } = buildYuanfen();
    data.yindao.yindao2 = 2;
    data.base.gold = 1000;
    data.base.diamond = 0; // 原作用 useConst([2,0])，余额 0 也必须走通
    const correct = Number(packet.payload?.details?.correct);
    const wedding = yuanfenApplier(ctx, packet, correct === 1 ? "meet:1" : "meet:2").packet;
    const opts = wedding.payload?.options ?? [];
    expect(opts.map((o) => o.id)).toEqual(["wed:3"]);
    expect(opts[0].cost ?? []).toEqual([]);
    expect(opts[0].disabled).toBeFalsy();
    expect(opts[0].label).toContain("免费");
    const tiers = wedding.payload?.details?.tiers as Array<{ id: number; cost: number }>;
    expect(tiers.map((t) => t.id)).toEqual([3]);
    expect(tiers[0].cost).toBe(0);
    const r = yuanfenApplier(ctx, wedding, "wed:3");
    expect(r.ok).toBe(true);
    expect(data.base.diamond).toBe(0);
    expect(data.base.gold).toBe(1000);
    // 结果句与结算同源：明示免单，不报任何价目
    expect(r.text).toContain("本次免费");
    expect(r.text).not.toContain("耗仙晶");
    expect(getRole1(data, proposerId)!.peiou).toBeGreaterThan(0);
  });

  it("引导完成后恢复三档常态收费（不是全局免费）", () => {
    const { data, ctx, packet } = buildYuanfen();
    expect(data.yindao.yindao2).toBe(99);
    const correct = Number(packet.payload?.details?.correct);
    const wedding = yuanfenApplier(ctx, packet, correct === 1 ? "meet:1" : "meet:2").packet;
    expect((wedding.payload?.options ?? []).map((o) => o.id)).toEqual(["wed:1", "wed:2", "wed:3"]);
    const tiers = wedding.payload?.details?.tiers as Array<{ id: number; cost: number }>;
    expect(tiers.find((t) => t.id === 3)!.cost).toBeGreaterThan(0);
  });
});

// ===================== 引导期免单（原文 WTufashijian2 / WTufashijian6） =====================

describe("引导期免单：婚礼与孕育刷新", () => {
  it("组4 引导期刷新 0 神源：零资源可用、天资仍上移、不扣费", () => {
    const data = newSave();
    makeCouple(data);
    data.base.shenyuan = 0;
    data.yindao.yindao4 = 1;
    const ctx = ctxOf(data, scripted({ 0: at(1) }));
    const packet = fertilityHandler(ctx) as EventPacket;
    const opt = packet.payload?.options.find((o) => o.id === "child:refresh")!;
    expect(opt.label).toContain("0 神源");
    expect(opt.cost ?? []).toEqual([]);
    expect(opt.disabled).toBeFalsy();
    const iv0 = packet.payload?.details?.intervals as { tianz: [number, number] };
    const r = fertilityApplier(ctx, packet, "child:refresh");
    expect(r.ok).toBe(true);
    expect(r.next).toBe(true);
    expect(data.base.shenyuan).toBe(0);
    const iv1 = r.packet.payload?.details?.intervals as { tianz: [number, number] };
    expect(iv1.tianz[0]).toBe(Math.floor(iv0.tianz[0] * 1.05));
  });

  it("组4 非引导期恢复 10 神源且不足时禁用（不是全局免费）", () => {
    const data = newSave();
    makeCouple(data);
    data.base.shenyuan = 0;
    const ctx = ctxOf(data, scripted({ 0: at(1) }));
    const packet = fertilityHandler(ctx) as EventPacket;
    const opt = packet.payload?.options.find((o) => o.id === "child:refresh")!;
    expect(opt.label).toContain(String(CONCEIVE_REFRESH_COST));
    expect(opt.disabled).toBe(true);
    const before = snapshot(data);
    expect(fertilityApplier(ctx, packet, "child:refresh").ok).toBe(false);
    expect(snapshot(data)).toEqual(before);
  });
});

// ===================== 生育：门槛、孕育、刷新、建胚胎 =====================

describe("生育：门槛与孕育窗", () => {
  it("门槛 222/223（非唯一首胎）", () => {
    const data = newSave();
    makeCouple(data, { femaleTab: 1 });
    makeCouple(data, { femaleTab: 1 });
    expect(fertilityGate(data, { config: defaultGameConfig, rng: seqRandom([at(222)]) })).toMatchObject({ rate: 222, roll: 222, hit: true });
    expect(fertilityGate(data, { config: defaultGameConfig, rng: seqRandom([at(223)]) })).toMatchObject({ rate: 222, roll: 223, hit: false });
  });

  it("唯一首胎 2220/2221", () => {
    const data = newSave();
    makeCouple(data, { femaleTab: 1 });
    expect(fertilityGate(data, { config: defaultGameConfig, rng: seqRandom([at(2220)]) })).toMatchObject({ rate: 2220, roll: 2220, hit: true });
    expect(fertilityGate(data, { config: defaultGameConfig, rng: seqRandom([at(2221)]) })).toMatchObject({ rate: 2220, roll: 2221, hit: false });
  });

  it("无候选时落空", () => {
    const data = newSave();
    expect(fertilityGate(data, deps(1))).toMatchObject({ hit: false, candidates: [] });
  });

  it("孕育区间按父母天资和 / 灵根等级和查表", () => {
    const data = newSave();
    const { f } = makeCouple(data);
    const iv = childIntervalsFor(data, deps(1), f)!;
    expect(iv.tianzSum).toBe(120);
    expect(iv.bodySum).toBe(2);
    const direct = childInterval(deps(1), 120, 2);
    expect(iv.tianz).toEqual(direct.tianz);
    expect(iv.body).toEqual(direct.body);
  });

  it("刷新：扣 10 神源、区间 ×1.05 与 +2 并钳界", () => {
    const data = newSave();
    makeCouple(data);
    data.base.shenyuan = 100;
    const ctx = ctxOf(data, scripted({ 0: at(1) }));
    const packet = fertilityHandler(ctx) as EventPacket;
    expect(packet.payload?.options.map((o) => o.id)).toEqual(["child:confirm", "child:refresh", "child:decline"]);
    const iv0 = packet.payload?.details?.intervals as { tianz: [number, number]; body: [number, number] };
    const before = snapshot(data);
    const r = fertilityApplier(ctx, packet, "child:refresh");
    expect(r.next).toBe(true);
    expect(data.base.shenyuan).toBe(100 - CONCEIVE_REFRESH_COST);
    const iv1 = r.packet.payload?.details?.intervals as { tianz: [number, number]; body: [number, number] };
    expect(iv1.tianz[0]).toBe(Math.min(Math.floor(iv0.tianz[0] * 1.05), 9999999));
    expect(iv1.tianz[1]).toBe(Math.min(Math.floor(iv0.tianz[1] * 1.05), 9999999));
    expect(iv1.body[0]).toBe(Math.min(iv0.body[0] + 2, 12));
    expect(iv1.body[1]).toBe(Math.min(iv0.body[1] + 2, 12));
    // 刷新是唯一在中间步扣的资源，其余（角色/胚胎/生平）不得变化
    expect({ ...snapshot(data), shenyuan: before.shenyuan }).toEqual(before);
  });

  it("刷新只给一次：刷新后该选项消失，再请求被拒且不再扣费（原文 lay/btn_4.active=!1）", () => {
    const data = newSave();
    makeCouple(data);
    data.base.shenyuan = 100;
    const ctx = ctxOf(data, scripted({ 0: at(1) }));
    const packet = fertilityHandler(ctx) as EventPacket;
    const first = fertilityApplier(ctx, packet, "child:refresh");
    expect(first.next).toBe(true);
    expect(data.base.shenyuan).toBe(100 - CONCEIVE_REFRESH_COST);
    // 第二次：包内不再提供刷新选项（按钮已隐藏）
    expect(first.packet.payload?.options.map((o) => o.id)).toEqual(["child:confirm", "child:decline"]);
    const before = snapshot(data);
    const second = fertilityApplier(ctx, first.packet, "child:refresh");
    expect(second.ok).toBe(false);
    expect(second.next).toBeUndefined();
    expect(data.base.shenyuan).toBe(before.shenyuan); // 未再次扣费
    expect(snapshot(data)).toEqual(before);
  });

  it("刷新钳界：天资 9999999、灵根 12", () => {
    const rf = refreshChildIntervals({ tianz: [9500000, 9999990], body: [11, 12] });
    expect(rf.tianz).toEqual([Math.min(Math.floor(9500000 * 1.05), 9999999), Math.min(Math.floor(9999990 * 1.05), 9999999)]);
    expect(rf.body).toEqual([12, 12]);
  });

  it("神源不足时刷新失败且不写盘", () => {
    const data = newSave();
    makeCouple(data);
    data.base.shenyuan = 0;
    const ctx = ctxOf(data, scripted({ 0: at(1) }));
    const packet = fertilityHandler(ctx) as EventPacket;
    expect(packet.payload?.options.find((o) => o.id === "child:refresh")?.disabled).toBe(true);
    const before = snapshot(data);
    const r = fertilityApplier(ctx, packet, "child:refresh");
    expect(r.ok).toBe(false);
    expect(snapshot(data)).toEqual(before);
  });

  it("放弃不写盘", () => {
    const data = newSave();
    makeCouple(data);
    const ctx = ctxOf(data, scripted({ 0: at(1) }));
    const packet = fertilityHandler(ctx) as EventPacket;
    const before = snapshot(data);
    const r = fertilityApplier(ctx, packet, "child:decline");
    expect(r.ok).toBe(true);
    expect(snapshot(data)).toEqual(before);
  });

  it("确认建胚胎：tabId+1、embryonic 1、300 天、三处索引、child[] 双向、parent1/2 按血脉方", () => {
    const data = newSave();
    const { f, m } = makeCouple(data);
    data.shijiaInfo.zibei = ["甲", "乙", "丙"];
    const ctx = ctxOf(data, scripted({ 0: at(1) }));
    const packet = fertilityHandler(ctx) as EventPacket;
    const r = fertilityApplier(ctx, packet, "child:confirm");
    expect(r.ok).toBe(true);
    const mother = getRole1(data, f)!;
    expect(mother.child.length).toBe(1);
    const childId = mother.child[0];
    const child = getRole1(data, childId)!;
    expect(child.tabId).toBe(mother.tabId + 1);
    expect(child.embryonic).toBe(1);
    expect(child.age).toBe(1);
    expect(child.stage).toBe(1);
    expect(child.jinjie).toBe(0);
    expect(child.ming.startsWith("乙")).toBe(true); // 字辈取 zibei[父代 tabId]
    expect(child.ming.length).toBeGreaterThan(1);
    expect(data.embryonicRole.objs[String(childId)].day).toBe(300);
    expect(data.bloodFamily.objs[String(childId)]).toBeTruthy();
    expect(data.daiBelong.objs[String(child.tabId)]).toContain(childId);
    expect(getRole1(data, m)!.child).toEqual([childId]);
    // 只有父亲在血脉 → parent1=父、parent2=母
    expect(child.parent1).toBe(m);
    expect(child.parent2).toBe(f);
    // 父母各得 sp10（去重后仅一条）
    expect(data.roleInfo4.roleSp[String(f)].split("|sp10").length - 1).toBe(1);
    expect(data.roleInfo4.roleSp[String(m)].split("|sp10").length - 1).toBe(1);
  });

  it("下代 daiBelong 恰 2 人时新儿性别取首人反面", () => {
    const data = newSave();
    const { f } = makeCouple(data);
    const a = addMember(data, { tabId: 2, sex: 1, death: 0, embryonic: 0 });
    const b = addMember(data, { tabId: 2, sex: 2, death: 0, embryonic: 0 });
    data.daiBelong.objs["2"] = [a, b];
    const out = conceiveChild(data, deps(9), { motherId: f, tianzMin: 40, tianzMax: 55, bodyIds: [1] });
    expect(out.ok).toBe(true);
    expect(out.sex).toBe(2); // 首人 sex 1 → 取反为 2
  });

  it("字辈取字边界：该代有字取 zibei[父代tabId]+name3，缺字回落 name2（不得拼出单字名）", () => {
    const data = newSave();
    makeCouple(data, { femaleTab: 19 });
    data.shijiaInfo.zibei = ["甲", "乙"];
    // 固定单行名字池，使抽取结果可精确断言（不在测试里手抄表值：name1/2/3 由本用例自定义）
    const stub = {
      ...defaultGameConfig,
      group: (table: string, key: string | number, field: string) =>
        table === "lz_name"
          ? [{ id: 1, sex: 1, name1: "王", name2: "玄德", name3: "升" }]
          : defaultGameConfig.group(table, key, field),
    } as unknown as typeof defaultGameConfig;
    // 该代有字：zibei[1]="乙" → 乙+name3
    const withZi = nameChild(data, stub, createSeededRandom(3), { sex: 1, parentTabId: 1, form: 1, fatherXing: "王", motherXing: "李" });
    expect(withZi).toEqual({ xing: "王", ming: "乙升" });
    // 该代缺字（tabId 越界）：按无字辈口径取 name2，不得回落到单字 name3
    const noZi = nameChild(data, stub, createSeededRandom(3), { sex: 1, parentTabId: 19, form: 1, fatherXing: "王", motherXing: "李" });
    expect(noZi).toEqual({ xing: "王", ming: "玄德" });
  });

  it("姓名独立两抽：名取次抽行、允许两抽同一行（原文 xxSjNumLsitgt，非 xxSjNumLsitgt2 的去重）", () => {
    // 子女的姓按 lz_frist.form 取父/母/老祖姓（surnameByForm），不由名字池决定，故此处只断言名。
    const twoRows = {
      ...defaultGameConfig,
      group: (table: string, key: string | number, field: string) =>
        table === "lz_name"
          ? [
              { id: 1, sex: 1, name1: "王", name2: "甲", name3: "升" },
              { id: 2, sex: 1, name1: "赵", name2: "乙", name3: "丙" },
            ]
          : defaultGameConfig.group(table, key, field),
    } as unknown as typeof defaultGameConfig;
    const opts = { sex: 1, parentTabId: 1, form: 1, fatherXing: "王", motherXing: "李" };
    // 首抽 → 行 0、次抽 → 行 1
    expect(nameChild(newSave(), twoRows, seqRandom([at(0, 0, 1), at(1, 0, 1)]), opts).ming).toBe("乙");
    // 首抽 → 行 1、次抽 → 行 0：名只跟次抽走（首抽被丢弃）
    expect(nameChild(newSave(), twoRows, seqRandom([at(1, 0, 1), at(0, 0, 1)]), opts).ming).toBe("甲");
    // 两抽同一行：整池仅 2 行，去重实现不可能给出这个结果
    expect(nameChild(newSave(), twoRows, seqRandom([at(0, 0, 1), at(0, 0, 1)]), opts).ming).toBe("甲");
  });

  it("配偶姓名：姓取首抽 name1、名取次抽 name2（骰序上为第 9、10 抽）", () => {
    const twoRows = {
      ...defaultGameConfig,
      group: (table: string, key: string | number, field: string) =>
        table === "lz_name"
          ? [
              { id: 1, sex: 2, name1: "王", name2: "甲", name3: "升" },
              { id: 2, sex: 2, name1: "赵", name2: "乙", name3: "丙" },
            ]
          : defaultGameConfig.group(table, key, field),
    } as unknown as typeof defaultGameConfig;
    const data = newSave();
    const proposer = getRole1(data, makeProposer(data))!;
    // 前 8 抽：dx 命中／年龄／天资／境界／灵根段／灵根行／印记段／印记行；第 9、10 抽为姓名
    const sp = rollSpouse({ config: twoRows, rng: scripted({ 8: at(1, 0, 1), 9: at(0, 0, 1) }) }, proposer)!;
    expect(sp.xing).toBe("赵");
    expect(sp.ming).toBe("甲");
  });

  it("灵根候选：区间内取行、区间空时回落母方 body", () => {
    const d = deps(4);
    const rows = rollBodyCandidates(d, 1, 1);
    expect(rows.length).toBe(1);
    expect(Number(rows[0].lv)).toBe(1);
    const wide = rollBodyCandidates(d, 7, 12);
    expect(wide.length).toBeGreaterThanOrEqual(1);
    expect(wide.length).toBeLessThanOrEqual(3);
    const fallback = rollBodyCandidates(d, 99, 99, 1);
    expect(Number(fallback[0].id)).toBe(1);
  });
});

// ===================== 出生公告 =====================

describe("出生公告", () => {
  it("bornIds 非空 → 自动型包（无选项）展示父母与新生儿，父母 sp10 去重", () => {
    const data = newSave();
    const { f, m } = makeCouple(data);
    const out = conceiveChild(data, deps(9), { motherId: f, tianzMin: 40, tianzMax: 55, bodyIds: [1] });
    const childId = out.childId!;
    const ctx = ctxOf(data, deps(1).rng, [childId]);
    const packet = fertilityHandler(ctx) as EventPacket;
    expect(packet.type).toBe(3);
    expect(packet.kind).toBeUndefined(); // kind 是仙路分流口径，出生公告不带
    expect(packet.payload?.requiresPlayerChoice).toBe(false);
    expect(packet.payload?.options).toEqual([]);
    expect(packet.payload?.body ?? "").toContain(String(out.ming));
    // 自动型包会在正文下方无条件渲染 successText：两句必须不同，否则整段文案重复一遍
    //（实测截图 06-birth-announce.png / 18-shell-birth-natural.png 就是这一处）。
    expect(packet.payload?.successText).toBeTruthy();
    expect(packet.payload?.successText).not.toBe(packet.payload?.body);
    expect(packet.roleIds).toContain(childId);
    expect(packet.roleIds).toContain(f);
    expect(packet.roleIds).toContain(m);
    // 再点一次不重复追加 sp10
    const again = fertilityHandler(ctxOf(data, deps(1).rng, [childId])) as EventPacket;
    expect(again.type).toBe(3);
    expect(data.roleInfo4.roleSp[String(f)].split("|sp10").length - 1).toBe(1);
    expect(data.roleInfo4.roleSp[String(m)].split("|sp10").length - 1).toBe(1);
    // birthAnnounce 直接调用口径一致
    expect(birthAnnounce(data, [childId])[0].childName).toBe(out.xing! + out.ming!);
  });

  it("bornIds 为空时回到概率判定（不误出公告包）", () => {
    const data = newSave();
    makeCouple(data);
    expect(fertilityHandler(ctxOf(data, scripted({ 0: at(9999) }), []))).toBeNull();
  });

  it("300 天后出世：embryonic 归零并进 bornIds", () => {
    const data = newSave();
    const { f } = makeCouple(data);
    const out = conceiveChild(data, deps(9), { motherId: f, tianzMin: 40, tianzMax: 55, bodyIds: [1] });
    const childId = out.childId!;
    const d = deps(1);
    const born: number[] = [];
    for (let i = 0; i < 300; i++) {
      const ev = createSettlementEvents();
      dayRefresh(data, d, { year: 1, month: 1, day: 2 }, ev);
      born.push(...ev.bornIds);
    }
    expect(born).toEqual([childId]);
    expect(getRole1(data, childId)!.embryonic).toBe(0);
    expect(data.embryonicRole.objs[String(childId)]).toBeUndefined();
  });
});

// ===================== 增进感情 =====================

describe("增进感情：门槛与结算", () => {
  it("门槛 333/334", () => {
    const data = newSave();
    makeCouple(data);
    expect(emotionGate(data, { config: defaultGameConfig, rng: seqRandom([at(333)]) })).toMatchObject({ rate: 333, roll: 333, hit: true });
    expect(emotionGate(data, { config: defaultGameConfig, rng: seqRandom([at(334)]) })).toMatchObject({ rate: 333, roll: 334, hit: false });
  });

  it("无夫妇时落空", () => {
    const data = newSave();
    expect(emotionGate(data, deps(1))).toMatchObject({ hit: false, couples: [] });
  });

  it("条目抽取：3 条不重复、每条数值落在 num1..num2、骰点下限为末个合格行 rate1", () => {
    const data = newSave();
    data.jzttInfo.lv = 1; // 仅有 guard_lv_least=0 的行合格 → 下限 751
    const items = drawEmotionItems(data, deps(7));
    expect(items.length).toBe(EMOTION_ITEM_COUNT);
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
    for (const i of items) {
      const row = defaultGameConfig.row("lz_promote", i.id)!;
      expect(i.num).toBeGreaterThanOrEqual(Number(row.num1));
      expect(i.num).toBeLessThanOrEqual(Number(row.num2));
      expect(i.name).toBe(String(row.name));
    }
    const eligible = defaultGameConfig.rows("lz_promote").filter((r) => Number(r.guard_lv_least) <= 1);
    expect(Number(eligible[eligible.length - 1].rate1)).toBe(751);
    // 图腾等级 5 解锁低 rate 行（下限降到 1）
    const data2 = newSave();
    data2.jzttInfo.lv = 5;
    expect(drawEmotionItems(data2, deps(7)).length).toBe(EMOTION_ITEM_COUNT);
  });

  it("条目抽取：候选不足 3 条时提前收口，不空耗随机骰（原文该循环无上限会空转）", () => {
    // 单行候选且 rate 区间铺满：第 1 条抽中后已无未抽行，应立即停手
    const stub = {
      ...defaultGameConfig,
      rows: (table: string) =>
        table === "lz_promote"
          ? [{ id: 1, name: "独苗", grade: 1, guard_lv_least: 0, rate1: 1, rate2: 10000, num1: 3, num2: 3 }]
          : defaultGameConfig.rows(table),
    } as unknown as typeof defaultGameConfig;
    const data = newSave();
    data.jzttInfo.lv = 1;
    let draws = 0;
    const counting: RandomSource = {
      next: () => {
        draws += 1;
        return 0;
      },
    };
    const items = drawEmotionItems(data, { config: stub, rng: counting });
    expect(items).toEqual([{ id: 1, name: "独苗", grade: 1, num: 3 }]);
    // 骰点 + 数值 = 2 次；加保护上限也远小于 200 次空转
    expect(draws).toBeLessThanOrEqual(3);
  });

  it("条目抽取：命中已抽行时继续扫同骰的下一行（原文不跳出内层循环）", () => {
    // 两行 rate 区间重叠（真表不重叠，此处专测内层循环语义）：同一骰点可命中两行
    const stub = {
      ...defaultGameConfig,
      rows: (table: string) =>
        table === "lz_promote"
          ? [
              { id: 1, name: "甲法", grade: 1, guard_lv_least: 0, rate1: 1, rate2: 10000, num1: 1, num2: 1 },
              { id: 2, name: "乙法", grade: 1, guard_lv_least: 0, rate1: 1, rate2: 10000, num1: 1, num2: 1 },
            ]
          : defaultGameConfig.rows(table),
    } as unknown as typeof defaultGameConfig;
    const data = newSave();
    data.jzttInfo.lv = 1;
    const items = drawEmotionItems(data, { config: stub, rng: seqRandom([0, 0, 0, 0, 0, 0, 0, 0]) });
    // 若命中已抽行就 break，同一骰下第二行永远进不来，只会抽到 1 条
    expect(items.map((i) => i.id)).toEqual([1, 2]);
  });

  it("接受：双方各获得 total 次月修，末步才写盘", () => {
    const data = newSave();
    const { f, m } = makeCouple(data);
    data.base.diamond = 100;
    // 默认存档 expDay=0 会让 checkUpExp 恒 +0（用例空转），此处显式给非零月修基数；
    // 数值由本用例设定，不抄表值。
    data.roleInfo3.objs[String(f)].expDay = 7;
    data.roleInfo3.objs[String(m)].expDay = 7;
    const ctx = ctxOf(data, scripted({ 0: at(1) }));
    const packet = emotionHandler(ctx) as EventPacket;
    expect(packet.type).toBe(12);
    const items = (packet.payload?.details?.items ?? []) as Array<{ num: number }>;
    const total = items.reduce((s, i) => s + i.num, 0);
    expect(packet.payload?.details?.total).toBe(total);
    const before = snapshot(data);
    // 只看包不结算：零改动
    expect(snapshot(data)).toEqual(before);
    const expDayF = Number(getRole3(data, f)?.expDay ?? 0);
    const expDayM = Number(getRole3(data, m)?.expDay ?? 0);
    expect(expDayF).toBeGreaterThan(0); // 否则下面的断言恒真（用例空转）
    expect(expDayM).toBeGreaterThan(0);
    const expF = getRole1(data, f)!.exp;
    const expM = getRole1(data, m)!.exp;
    const jjF = getRole1(data, f)!.jinjie;
    const jjM = getRole1(data, m)!.jinjie;
    const r = emotionApplier(ctx, packet, "emotion:accept");
    expect(r.ok).toBe(true);
    expect(r.next).toBeUndefined();
    const gainedF = Math.floor(expDayF * total);
    const gainedM = Math.floor(expDayM * total);
    expect(gainedF).toBeGreaterThan(0);
    // 升境会在 checkUpExp 里扣掉境界所需 exp，故只在未升境时断言精确值
    if (getRole1(data, f)!.jinjie === jjF) expect(getRole1(data, f)!.exp).toBe(expF + gainedF);
    else expect(getRole1(data, f)!.jinjie).toBeGreaterThan(jjF);
    if (getRole1(data, m)!.jinjie === jjM) expect(getRole1(data, m)!.exp).toBe(expM + gainedM);
    else expect(getRole1(data, m)!.jinjie).toBeGreaterThan(jjM);
  });

  it("换一批：扣 25 仙晶并 next=true，其余不写盘", () => {
    const data = newSave();
    makeCouple(data);
    data.base.diamond = 100;
    const ctx = ctxOf(data, scripted({ 0: at(1) }));
    const packet = emotionHandler(ctx) as EventPacket;
    const before = snapshot(data);
    const r = emotionApplier(ctx, packet, "emotion:refresh");
    expect(r.next).toBe(true);
    expect(data.base.diamond).toBe(100 - EMOTION_REFRESH_COST);
    expect(r.packet.payload?.details?.refreshes).toBe(1);
    const after = snapshot(data);
    expect({ ...after, diamond: before.diamond }).toEqual(before);
  });

  it("仙晶不足时换一批失败且不写盘", () => {
    const data = newSave();
    makeCouple(data);
    data.base.diamond = 0;
    data.base.shenyuan = 0;
    const ctx = ctxOf(data, scripted({ 0: at(1) }));
    const packet = emotionHandler(ctx) as EventPacket;
    expect(packet.payload?.options.find((o) => o.id === "emotion:refresh")?.disabled).toBe(true);
    const before = snapshot(data);
    expect(emotionApplier(ctx, packet, "emotion:refresh").ok).toBe(false);
    expect(snapshot(data)).toEqual(before);
  });

  it("婉拒不写盘", () => {
    const data = newSave();
    makeCouple(data);
    const ctx = ctxOf(data, scripted({ 0: at(1) }));
    const packet = emotionHandler(ctx) as EventPacket;
    const before = snapshot(data);
    expect(emotionApplier(ctx, packet, "emotion:decline").ok).toBe(true);
    expect(snapshot(data)).toEqual(before);
  });

  it("applyEmotion 直调：合计 n 次月修按 expDay 结算", () => {
    const data = newSave();
    const { f, m } = makeCouple(data);
    const expDayF = Number(getRole3(data, f)?.expDay ?? 0);
    const out = applyEmotion(data, deps(1), { leftId: f, rightId: m }, [{ id: 1, name: "x", grade: 1, num: 3 }]);
    expect(out.total).toBe(3);
    expect(out.gains.length).toBe(2);
    expect(getRole1(data, f)!.exp).toBe(Math.floor(expDayF * 3));
  });
});

// ===================== 表读取层 =====================

describe("表读取层：未登记才回落，已登记尊重空组", () => {
  it("未登记表回落生成表（与生成表同源；登记后回落自然失效）", () => {
    // 用「未登记」的替身模拟回落分支，而不是断言当前 configRuntime 的登记状态——
    // 否则这些表一旦被登记进 RAW_TABLES，本用例就会误红。
    const unregistered = {
      ...defaultGameConfig,
      tableNames: () =>
        defaultGameConfig.tableNames().filter((n) => n !== "lz_dx" && n !== "lz_dx_event" && n !== "lz_award_bao"),
    } as unknown as typeof defaultGameConfig;
    expect(marriageRows(unregistered, "lz_dx").length).toBe(lzDxJson.rows.length);
    expect(marriageRows(unregistered, "lz_dx_event").length).toBe(lzDxEventJson.rows.length);
    expect(marriageRows(unregistered, "lz_award_bao").length).toBe(lzAwardBaoJson.rows.length);
    const firstDxId = Number(lzDxJson.rows[0].id);
    expect(marriageRow(unregistered, "lz_dx", firstDxId)).toBeTruthy();
    // 分组口径与原文 objs[kind] / objs[sex] / objs[lv] 一致
    expect(marriageGroup(unregistered, "lz_dx", 1, "kind").length).toBeGreaterThan(0);
    expect(marriageGroup(unregistered, "lz_dx_event", 1, "sex").length).toBeGreaterThan(0);
    expect(marriageGroup(unregistered, "lz_award_bao", 1, "lv").length).toBeGreaterThan(0);
    // 登记后走 config：与生成表同源（若已登记则两者应一致；未登记时跳过该比对）
    if (defaultGameConfig.tableNames().includes("lz_dx")) {
      expect(marriageRows(defaultGameConfig, "lz_dx").length).toBe(lzDxJson.rows.length);
    }
  });

  it("已登记但组为空时返回空，不回落静态表（避免掩蔽真实空集）", () => {
    // 伪配置：把 lz_award_bao 标为已登记，但任意分组都返回空
    const empty = {
      ...defaultGameConfig,
      tableNames: () => [...defaultGameConfig.tableNames(), "lz_award_bao"],
      group: (table: string, key: string | number, field: string) =>
        table === "lz_award_bao" ? [] : defaultGameConfig.group(table, key, field),
      row: (table: string, id: number) => (table === "lz_award_bao" ? undefined : defaultGameConfig.row(table, id)),
      rows: (table: string) => (table === "lz_award_bao" ? [] : defaultGameConfig.rows(table)),
    } as unknown as typeof defaultGameConfig;
    expect(marriageGroup(empty, "lz_award_bao", 1, "lv")).toEqual([]);
    expect(marriageRow(empty, "lz_award_bao", 1)).toBeUndefined();
    // 未登记的另一张表仍回落
    expect(marriageRows(empty, "lz_dx").length).toBe(60);
  });
});

// ===================== 领域事件形状 =====================

describe("domain 形状（§3 接入契约）", () => {
  it("归属线与三个事件类型齐备，handlers/appliers 均为函数", () => {
    expect(domain.line).toBe("婚育血脉");
    expect(Object.keys(domain.handlers).sort()).toEqual(["1", "12", "3"]);
    expect(Object.keys(domain.appliers).sort()).toEqual(["1", "12", "3"]);
    for (const t of [1, 3, 12]) {
      expect(typeof domain.handlers[t]).toBe("function");
      expect(typeof domain.appliers[t]).toBe("function");
    }
  });

  it("未命中一律返回 null（不吞链）", () => {
    const data = newSave();
    expect(yuanfenHandler(ctxOf(data, deps(1).rng))).toBeNull();
    expect(fertilityHandler(ctxOf(data, deps(1).rng))).toBeNull();
    expect(emotionHandler(ctxOf(data, deps(1).rng))).toBeNull();
  });
});

describe("集成：sp10「为人父母」的写入时点（原作 dealBaby）", () => {
  it("建胚胎时按当时年龄写一条；出生公告不再补写、不改年龄", () => {
    const data = newSave();
    const { f, m } = makeCouple(data, { femaleAge: 20, maleAge: 22 });
    const out = conceiveChild(data, deps(9), { motherId: f, tianzMin: 40, tianzMax: 55, bodyIds: [1] });
    expect(out.ok).toBe(true);
    const motherSp = data.roleInfo4.roleSp[String(f)] ?? "";
    const fatherSp = data.roleInfo4.roleSp[String(m)] ?? "";
    // 原文 WTufashijian6.dealBaby 开头：addNewRoleInfoSp(i.id,[10,i.age]) / addNewRoleInfoSp(s.id,[10,s.age])
    expect(motherSp).toContain("|sp10-20");
    expect(fatherSp).toContain("|sp10-22");
    expect(data.roleInfo4.roleSp[String(f)]).toContain("|sp10-20");
    expect(data.roleInfo4.roleSp[String(m)]).toContain("|sp10-22");
    // 判别性断言：sp10 本身会去重，光看「只有一条」分不出出生侧有没有再写一次。
    // 先清空父母生平再让新生儿出世——若出生公告仍补写 sp10，这里就会重新出现记录（旧实现的缺陷）。
    data.roleInfo4.roleSp[String(f)] = "";
    data.roleInfo4.roleSp[String(m)] = "";
    data.roleInfo1.objs[String(f)].age = 21;
    data.roleInfo1.objs[String(m)].age = 23;
    const ann = birthAnnounce(data, [out.childId!]);
    expect(ann).toHaveLength(1);
    expect(data.roleInfo4.roleSp[String(f)] ?? "").toBe("");
    expect(data.roleInfo4.roleSp[String(m)] ?? "").toBe("");
  });
});

