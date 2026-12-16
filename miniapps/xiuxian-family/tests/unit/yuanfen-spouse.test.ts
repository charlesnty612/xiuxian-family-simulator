/**
 * 第 14 轮：缘分「相亲看人 + 换人有代价」单测（核心扣费/幂等 + 资质卡模型 + 事件窗 SSR）。
 *
 * 覆盖口径：
 * - 换人费用单源：每次相遇首次免费，之后每次 10 仙晶；选项价签与 applier 扣费同口径；
 * - 扣费以结算器为权威：余额不足先拦截且不耗 RNG、不写盘、不登记幂等；抽失败不扣费；
 * - 中间步成功只扣一次：applyEventOption 旧包二次拦截，新包可继续；新包仍带 correct/answers；
 * - 引导期不无限免费：首次免费保留，之后按 10 仙晶计且不推进 yindao2；
 * - 资质卡：姓名/性别/年龄/境界/天资/灵根/印记/驻颜与婚后真人同源，缺行兜底，不泄露内部骰点；
 * - 相遇包旧形态（无 spouse）不渲染卡片不崩；引导锚点与 autoChoiceId 行为不变。
 */
import { beforeEach, describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createDefaultSave } from "../../src/core/defaultSave.js";
import { defaultGameConfig, type GameConfig } from "../../src/core/configRuntime.js";
import { createSeededRandom, type RandomSource } from "../../src/core/random.js";
import { getRole1 } from "../../src/core/settlement.js";
import type { RoleInfo1Row, SaveData } from "../../src/core/types.js";
import {
  YUANFEN_REROLL_COST,
  yuanfenRerollCost,
  type SpouseSpec,
} from "../../src/core/marriage.js";
import { domain } from "../../src/core/events/domain/marriage.js";
import {
  applyEventOption,
  isEventPacketSettled,
  registerAllDomainEvents,
  resetSettledEventPackets,
} from "../../src/core/events/index.js";
import type { EventContext, EventOption, EventPacket } from "../../src/core/events/types.js";
import {
  EventPopupView,
  guideActionAnchorsOf,
  guideOptionAnchorOf,
} from "../../src/ui/windows/EventWindow.js";
import { parseChoiceMeta } from "../../src/ui/windows/events/choiceMeta.js";
import { spouseCardOf } from "../../src/ui/windows/events/spouseCard.js";
import { autoChoiceId } from "../../src/ui/shell/autoPick.js";
import { avatarForRole } from "../../src/ui/assets/index.js";

// ===================== 脚手架 =====================

const yuanfenHandler = domain.handlers[1];
const yuanfenApplier = domain.appliers[1];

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

/** randInt1(lo,hi) 命中 t 所需的 next() 值（与 marriage.test 同式）。 */
function at(t: number, lo = 1, hi = 10000): number {
  return hi === lo ? 0 : (t - lo) / (hi - lo);
}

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

function ctxOf(data: SaveData, rng: RandomSource, config: GameConfig = defaultGameConfig): EventContext {
  return {
    data,
    deps: { config, rng },
    date: { year: data.base.year, month: data.base.month, day: data.base.day },
  };
}

function snap(data: SaveData): string {
  return JSON.stringify(data);
}

function detailsOf(packet: EventPacket): Record<string, unknown> {
  return (packet.payload?.details ?? {}) as Record<string, unknown>;
}

function optionOf(packet: EventPacket, id: string): EventOption | undefined {
  return (packet.payload?.options ?? []).find((o) => o.id === id);
}

function buildYuanfen(opts: { seed?: number; diamond?: number } = {}) {
  const data = newSave();
  const proposerId = makeProposer(data);
  data.base.gold = 100000;
  data.base.diamond = opts.diamond ?? 1000;
  const ctx = ctxOf(data, scripted({ 1: at(1) }, opts.seed ?? 20));
  const packet = yuanfenHandler(ctx) as EventPacket;
  return { data, ctx, proposerId, packet };
}

function withRerolls(packet: EventPacket, rerolls: number): EventPacket {
  const p = clone(packet);
  detailsOf(p).rerolls = rerolls;
  return p;
}

function stubConfig(over: Partial<GameConfig>): GameConfig {
  return { ...defaultGameConfig, ...over } as GameConfig;
}

function countingRng(seed = 7): { rng: RandomSource; count: () => number } {
  const base = createSeededRandom(seed);
  let calls = 0;
  return {
    rng: { next: () => { calls += 1; return base.next(); } },
    count: () => calls,
  };
}

function renderCtx(data: SaveData, payload?: unknown) {
  return {
    data,
    mutate: (fn: () => void) => fn(),
    close: () => undefined,
    open: () => undefined,
    payload,
    refresh: () => undefined,
  } as never;
}

function renderPopup(data: SaveData, packet: EventPacket): string {
  return renderToStaticMarkup(createElement(EventPopupView, { ctx: renderCtx(data, packet) }));
}

function optionButtonHtml(html: string, optionId: string): string {
  const escaped = optionId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = html.match(new RegExp('<button[^>]*data-testid="event-option-' + escaped + '"[\\s\\S]*?</button>'));
  return m ? m[0] : "";
}

function cardHtmlOf(html: string): string {
  const m = html.match(/<section[^>]*data-testid="event-spouse-card"[\s\S]*?<\/section>/);
  return m ? m[0] : "";
}

// ===================== 换人费用：单源 helper 与相遇包 =====================

describe("缘分换人费用：首次免费、之后每次 10 仙晶", () => {
  it("单源 helper：rerolls<=0 为 0，之后恒为 10 仙晶", () => {
    expect(YUANFEN_REROLL_COST).toBe(10);
    expect(yuanfenRerollCost(-2)).toBe(0);
    expect(yuanfenRerollCost(0)).toBe(0);
    expect(yuanfenRerollCost(1)).toBe(10);
    expect(yuanfenRerollCost(2)).toBe(10);
    expect(yuanfenRerollCost(99)).toBe(10);
  });

  it("初始相遇包：选项顺序不变、换人标「首次换人免费」且零仙晶也点得动、存档零改动", () => {
    const { data, packet } = buildYuanfen({ diamond: 0 });
    const before = snap(data);
    expect(packet.payload?.options.map((o) => o.id)).toEqual(["meet:1", "meet:2", "meet:reroll"]);
    expect(detailsOf(packet).stage).toBe("meet");
    expect(detailsOf(packet).rerolls).toBe(0);
    const reroll = optionOf(packet, "meet:reroll")!;
    expect(reroll.applySpec).toEqual({ reroll: true });
    expect(reroll.cost ?? []).toEqual([]);
    expect(reroll.disabled).toBeFalsy();
    expect(reroll.disabledReason).toBeUndefined();
    expect(reroll.detail).toContain("首次换人免费");
    expect(optionOf(packet, "meet:1")?.applySpec).toEqual({ choice: 1 });
    expect(optionOf(packet, "meet:2")?.applySpec).toEqual({ choice: 2 });
    expect(parseChoiceMeta(reroll).costs).toEqual([]);
    expect(parseChoiceMeta(reroll).tone).toBe("jade");
    expect(snap(data)).toBe(before);
  });

  it("首次换人免费：rerolls 0→1、仙晶不动；新包换人标价 10 仙晶且余额足时可点", () => {
    const { data, ctx, packet } = buildYuanfen({ diamond: 1000 });
    const before = snap(data);
    const r = yuanfenApplier(ctx, packet, "meet:reroll");
    expect(r.ok).toBe(true);
    expect(r.next).toBe(true);
    expect(data.base.diamond).toBe(1000);
    expect(snap(data)).toBe(before);
    const next = r.packet;
    expect(next).not.toBe(packet);
    expect(detailsOf(next).stage).toBe("meet");
    expect(detailsOf(next).rerolls).toBe(1);
    expect(typeof detailsOf(next).correct).toBe("number");
    expect(Array.isArray(detailsOf(next).answers)).toBe(true);
    expect(next.payload?.options.map((o) => o.id)).toEqual(["meet:1", "meet:2", "meet:reroll"]);
    const reroll = optionOf(next, "meet:reroll")!;
    expect(reroll.cost).toEqual([{ type: 2, amount: 10, label: "仙晶" }]);
    expect(reroll.detail).toBe("需 10 仙晶");
    expect(reroll.disabled).toBe(false);
    expect(reroll.disabledReason).toBeUndefined();
    const meta = parseChoiceMeta(reroll);
    expect(meta.costs).toEqual([{ type: 2, amount: 10, label: "仙晶" }]);
    expect(meta.notes).not.toContain("需 10 仙晶");
    expect(meta.tone).toBe("cinnabar");
  });

  it("第二次起每次恰好扣 10 仙晶且只动 diamond，rerolls 递增", () => {
    const { data, ctx, packet } = buildYuanfen({ diamond: 1000 });
    const first = yuanfenApplier(ctx, packet, "meet:reroll");
    const before = JSON.parse(snap(data)) as SaveData;
    const second = yuanfenApplier(ctx, first.packet, "meet:reroll");
    expect(second.ok).toBe(true);
    expect(second.next).toBe(true);
    expect(data.base.diamond).toBe(990);
    expect(detailsOf(second.packet).rerolls).toBe(2);
    // 除 diamond 外其它存档字段零变化
    const after = JSON.parse(snap(data)) as SaveData;
    after.base.diamond = before.base.diamond;
    expect(after).toEqual(before);
    const third = yuanfenApplier(ctx, second.packet, "meet:reroll");
    expect(third.ok).toBe(true);
    expect(data.base.diamond).toBe(980);
    expect(detailsOf(third.packet).rerolls).toBe(3);
  });

  it("余额不足：选项禁用并写明「仙晶不足」；直接调 applier 被拦、零 RNG、零写盘；补足后同一旧包可重试", () => {
    const { data, packet } = buildYuanfen({ diamond: 5 });
    data.base.shenyuan = 0;
    // 先免费换一次，得到 rerolls=1 的付费包（余额 5 < 10 → 禁用）
    const freeCtx = ctxOf(data, createSeededRandom(21));
    const next = yuanfenApplier(freeCtx, packet, "meet:reroll").packet;
    const paid = optionOf(next, "meet:reroll")!;
    expect(detailsOf(next).rerolls).toBe(1);
    expect(paid.cost).toEqual([{ type: 2, amount: 10, label: "仙晶" }]);
    expect(paid.disabled).toBe(true);
    expect(paid.disabledReason).toBe("仙晶不足");
    expect(parseChoiceMeta(paid).tone).toBe("cinnabar");

    const { rng, count } = countingRng(22);
    const ctx = ctxOf(data, rng);
    const before = snap(data);
    const r = yuanfenApplier(ctx, next, "meet:reroll");
    expect(r.ok).toBe(false);
    expect(r.text).toContain("仙晶不足");
    expect(r.next).toBeUndefined();
    expect(count()).toBe(0);
    expect(snap(data)).toBe(before);

    data.base.diamond = 10;
    const retry = yuanfenApplier(ctx, next, "meet:reroll");
    expect(retry.ok).toBe(true);
    expect(retry.next).toBe(true);
    expect(count()).toBeGreaterThan(0);
    expect(data.base.diamond).toBe(0);
    expect(detailsOf(retry.packet).rerolls).toBe(2);
    // 扣到 0 后新包的下一次换人立刻禁用
    expect(optionOf(retry.packet, "meet:reroll")?.disabledReason).toBe("仙晶不足");
  });

  it("applyEventOption 幂等闸：付费换人只扣一次，旧包二次回「该事件已结算」，新包可继续换", () => {
    registerAllDomainEvents();
    resetSettledEventPackets();
    const { data, packet } = buildYuanfen({ diamond: 100 });
    const p1 = withRerolls(packet, 1);
    const ctx = ctxOf(data, createSeededRandom(33));
    const first = applyEventOption(ctx, p1, "meet:reroll");
    expect(first.ok).toBe(true);
    expect(first.next).toBe(true);
    expect(data.base.diamond).toBe(90);
    expect(isEventPacketSettled(p1)).toBe(true);
    const second = applyEventOption(ctx, p1, "meet:reroll");
    expect(second.ok).toBe(false);
    expect(second.text).toBe("该事件已结算。");
    expect(data.base.diamond).toBe(90);
    const p2 = first.packet;
    expect(p2).not.toBe(p1);
    const third = applyEventOption(ctx, p2, "meet:reroll");
    expect(third.ok).toBe(true);
    expect(third.next).toBe(true);
    expect(data.base.diamond).toBe(80);
    expect(detailsOf(third.packet).rerolls).toBe(3);
  });

  it("余额不足走 applyEventOption 不登记幂等：补足仙晶后同一旧包可重试成功", () => {
    registerAllDomainEvents();
    resetSettledEventPackets();
    const { data, packet } = buildYuanfen({ diamond: 5 });
    data.base.shenyuan = 0;
    const p1 = withRerolls(packet, 1);
    const ctx = ctxOf(data, createSeededRandom(44));
    const before = snap(data);
    const failRes = applyEventOption(ctx, p1, "meet:reroll");
    expect(failRes.ok).toBe(false);
    expect(failRes.text).toContain("仙晶不足");
    expect(snap(data)).toBe(before);
    expect(isEventPacketSettled(p1)).toBe(false);
    data.base.diamond = 10;
    const okRes = applyEventOption(ctx, p1, "meet:reroll");
    expect(okRes.ok).toBe(true);
    expect(okRes.next).toBe(true);
    expect(data.base.diamond).toBe(0);
    expect(detailsOf(okRes.packet).rerolls).toBe(2);
  });

  it("抽失败不扣费、不置 wrote/不登记幂等（rollSpouse 或 pickEncounter 返回空）", () => {
    registerAllDomainEvents();
    resetSettledEventPackets();
    const noDx = stubConfig({ group: (table, key, field) => (table === "lz_dx" ? [] : defaultGameConfig.group(table, key, field)) });
    const noEnc = stubConfig({
      group: (table, key, field) => (table === "lz_dx_event" ? [] : defaultGameConfig.group(table, key, field)),
    });
    for (const config of [noDx, noEnc]) {
      const { data, packet } = buildYuanfen({ diamond: 100 });
      const p1 = withRerolls(packet, 1);
      const ctx = ctxOf(data, createSeededRandom(55), config);
      const before = snap(data);
      const r = yuanfenApplier(ctx, p1, "meet:reroll");
      expect(r.ok).toBe(false);
      expect(r.text).toContain("再无线索");
      expect(r.next).toBeUndefined();
      expect(snap(data)).toBe(before);
      const viaApply = applyEventOption(ctx, p1, "meet:reroll");
      expect(viaApply.ok).toBe(false);
      expect(isEventPacketSettled(p1)).toBe(false);
      expect(data.base.diamond).toBe(100);
    }
  });

  it("引导期不无限免费：yindao2=2、仙晶 0 时首次换人免费成功，之后按 10 仙晶禁用且 yindao2 不动", () => {
    const { data, ctx, packet } = buildYuanfen({ diamond: 0 });
    data.base.shenyuan = 0;
    data.yindao.yindao2 = 2;
    const initial = optionOf(packet, "meet:reroll")!;
    expect(initial.disabled).toBeFalsy();
    expect(initial.cost ?? []).toEqual([]);
    const r = yuanfenApplier(ctx, packet, "meet:reroll");
    expect(r.ok).toBe(true);
    expect(r.next).toBe(true);
    expect(data.base.diamond).toBe(0);
    expect(data.yindao.yindao2).toBe(2);
    expect(detailsOf(r.packet).rerolls).toBe(1);
    const nextReroll = optionOf(r.packet, "meet:reroll")!;
    expect(nextReroll.cost).toEqual([{ type: 2, amount: 10, label: "仙晶" }]);
    expect(nextReroll.disabled).toBe(true);
    expect(nextReroll.disabledReason).toBe("仙晶不足");
  });

  it("换人后仍保留 correct/answers：autoChoiceId 与引导锚点跟随新包正确选项，reroll 永不挂锚点", () => {
    const { data, packet } = buildYuanfen({ diamond: 5 });
    const freeCtx = ctxOf(data, createSeededRandom(66));
    const next = yuanfenApplier(freeCtx, packet, "meet:reroll").packet;
    const correct = Number(detailsOf(next).correct);
    expect([1, 2]).toContain(correct);
    expect(autoChoiceId(next)).toBe("meet:" + correct);
    expect(guideOptionAnchorOf(next, "meet:" + correct)).toBe("event-marriage-choice");
    expect(guideOptionAnchorOf(next, "meet:reroll")).toBeUndefined();
    expect(guideActionAnchorsOf(next)).toEqual(["event-marriage-choice"]);
  });
});

// ===================== 对方资质卡：纯模型 =====================

function spouseOf(over: Partial<SpouseSpec> = {}): SpouseSpec {
  return {
    xing: "苏",
    ming: "婉",
    sex: 2,
    age: 27,
    tianz: 1234,
    body: 6,
    jinjie: 46,
    flairId: 5,
    stage: 4,
    buwei: { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10 },
    stamp: 1,
    zhuyan: 1,
    dxId: 3,
    dxRoll: 7777,
    ...over,
  };
}

function meetPacket(
  spouse: SpouseSpec | undefined,
  over: { details?: Record<string, unknown>; options?: EventOption[]; stage?: string } = {},
): EventPacket {
  const details: Record<string, unknown> = {
    stage: over.stage ?? "meet",
    roleId: 1,
    encounterId: 88,
    correct: 2,
    answers: ["秘密答案甲", "秘密答案乙"],
    spouse,
    dxId: spouse?.dxId,
    dxRoll: spouse?.dxRoll,
    rerolls: 0,
    ...(over.details ?? {}),
  };
  const options: EventOption[] = over.options ?? [
    { id: "meet:1", label: "上前结识", applySpec: { choice: 1 } },
    { id: "meet:2", label: "含糊应对", applySpec: { choice: 2 } },
    {
      id: "meet:reroll",
      label: "换一段缘分",
      detail: "首次换人免费",
      cost: [],
      applySpec: { reroll: true },
    },
  ];
  return {
    type: 1,
    roleIds: [1],
    payload: {
      title: "缘分",
      body: "山门外偶遇。",
      requiresPlayerChoice: true,
      options,
      details,
    },
  } as EventPacket;
}

describe("配偶资质卡模型（spouseCardOf）", () => {
  it("真实表值：姓名/性别/年龄/境界/天资/灵根/印记/驻颜/头像齐全", () => {
    const card = spouseCardOf(meetPacket(spouseOf()))!;
    expect(card).not.toBeNull();
    expect(card.name).toBe("苏婉");
    expect(card.sexText).toBe("女");
    expect(card.ageText).toBe("27 岁");
    expect(card.realmName).toBe("结丹二层");
    expect(card.tianzText).toBe("1,234");
    expect(card.tianzTierText).toBe("区间 21–25");
    expect(card.bodyText).toBe("单灵根（3 品 · 6 级灵根）");
    expect(card.stampText).toBe("金石印记（1 品）");
    expect(card.zhuyan).toBe(true);
    expect(card.avatar).toMatchObject({ id: 0, sex: 2, age: 27, zhuyan: 1, embryonic: 0 });
    expect(card.avatar.buwei).toEqual(spouseOf().buwei);
  });

  it("未驻颜、男、未觉醒印记与无灵根口径", () => {
    const card = spouseCardOf(
      meetPacket(spouseOf({ xing: "顾", ming: "临", sex: 1, age: 22, zhuyan: 0, stamp: 0, body: 0, flairId: 0 })),
    )!;
    expect(card.name).toBe("顾临");
    expect(card.sexText).toBe("男");
    expect(card.ageText).toBe("22 岁");
    expect(card.zhuyan).toBe(false);
    expect(card.stampText).toBe("尚未觉醒");
    expect(card.bodyText).toBe("暂无灵根");
    expect(card.tianzTierText).toBe("");
  });

  it("天资档区间为单值（flair1===flair2）时不显示无信息量的「区间 X–X」提示", () => {
    const single = stubConfig({
      row: ((table: string, id: number) => {
        if (table === "lz_flair") return { id, flair1: 219, flair2: 219, exp: 5, realm_id1: 1, realm_id2: 3 };
        return defaultGameConfig.row(table, id);
      }) as GameConfig["row"],
    });
    const card = spouseCardOf(meetPacket(spouseOf({ tianz: 219 })), single)!;
    expect(card.tianzText).toBe("219");
    expect(card.tianzTierText).toBe("");
  });

  it("缺行/查表抛错兜底：未知境界、灵根（暂无资料）、印记（暂无资料），空姓名回落有缘人", () => {
    const emptyCfg = stubConfig({ row: () => undefined });
    const card = spouseCardOf(meetPacket(spouseOf({ xing: "", ming: "", sex: 0, age: Number.NaN })), emptyCfg)!;
    expect(card.name).toBe("有缘人");
    expect(card.sexText).toBe("未知");
    expect(card.ageText).toBe("未知");
    expect(card.realmName).toBe("未知境界");
    expect(card.bodyText).toBe("灵根（暂无资料）");
    expect(card.stampText).toBe("印记（暂无资料）");
    expect(card.tianzTierText).toBe("");
    const throwingCfg = stubConfig({ row: () => { throw new Error("bad table"); } });
    const fallback = spouseCardOf(meetPacket(spouseOf()), throwingCfg)!;
    expect(fallback.realmName).toBe("未知境界");
    expect(fallback.bodyText).toBe("灵根（暂无资料）");
    expect(fallback.stampText).toBe("印记（暂无资料）");
  });

  it("非相遇步 / 缺 spouse / 非 type1 一律返回 null（旧包不渲染卡片）", () => {
    expect(spouseCardOf(null)).toBeNull();
    expect(spouseCardOf(meetPacket(undefined))).toBeNull();
    expect(spouseCardOf(meetPacket(spouseOf(), { stage: "wedding" }))).toBeNull();
    expect(spouseCardOf({ ...meetPacket(spouseOf()), type: 9 } as EventPacket)).toBeNull();
    const bad = meetPacket(spouseOf());
    detailsOf(bad).spouse = null;
    expect(spouseCardOf(bad)).toBeNull();
    const arr = meetPacket(spouseOf());
    detailsOf(arr).spouse = [1, 2];
    expect(spouseCardOf(arr)).toBeNull();
  });
});

// ===================== 事件窗 SSR：卡片、价签、锚点 =====================

describe("EventWindow SSR：对方资质卡与换人价签", () => {
  beforeEach(() => {
    resetSettledEventPackets();
  });

  it("相遇步渲染资质卡（姓名/性别/年龄/境界/天资/灵根/印记/已驻颜），不泄露内部骰点", () => {
    const data = newSave();
    makeProposer(data);
    const html = renderPopup(data, meetPacket(spouseOf()));
    const card = cardHtmlOf(html);
    expect(card).not.toBe("");
    expect(html).toContain('data-testid="event-spouse-card"');
    expect(card).toContain('data-testid="event-spouse-name"');
    expect(card).toContain("苏婉");
    expect(card).toContain("女");
    expect(card).toContain("27 岁");
    expect(card).toContain("已驻颜");
    expect(card).toContain("结丹二层");
    expect(card).toContain("1,234");
    expect(card).toContain("区间 21–25");
    expect(card).toContain("单灵根（3 品 · 6 级灵根）");
    expect(card).toContain("金石印记（1 品）");
    expect(card).toContain("wx-bat-spouse-avatar");
    // 内部骰点 / 正确答案 / 答案文本不得上屏
    expect(html).not.toContain("7777");
    expect(html).not.toContain("秘密答案甲");
    expect(html).not.toContain("秘密答案乙");
    for (const leak of ["dxRoll", "dxId", "encounterId", "correct", "answers", "rerolls"]) {
      expect(card).not.toContain(leak);
    }
  });

  it("未驻颜不渲染「已驻颜」标签；旧形态无 spouse 包不渲染卡片且不崩", () => {
    const data = newSave();
    makeProposer(data);
    const noZhuyan = renderPopup(data, meetPacket(spouseOf({ zhuyan: 0 })));
    expect(cardHtmlOf(noZhuyan)).not.toBe("");
    expect(cardHtmlOf(noZhuyan)).not.toContain("已驻颜");
    const legacy = meetPacket(undefined, { details: { stage: "meet", correct: 2 } });
    const html = renderPopup(data, legacy);
    expect(html).toContain('data-testid="event-popup"');
    expect(html).not.toContain('data-testid="event-spouse-card"');
  });

  it("初始相遇包：换人按钮显示「首次换人免费」且无仙晶消耗签、可点", () => {
    const { data, packet } = buildYuanfen({ diamond: 0 });
    const html = renderPopup(data, packet);
    const btn = optionButtonHtml(html, "meet:reroll");
    expect(btn).toContain("首次换人免费");
    expect(btn).not.toContain("wx-cost");
    expect(btn).not.toContain("仙晶不足");
    expect(btn).not.toContain("disabled");
  });

  it("付费换人：按钮显示 10 仙晶消耗签且可点（cinnabar）；余额不足时按钮禁用、title 与可见文案写明「仙晶不足」", () => {
    const rich = buildYuanfen({ diamond: 1000 });
    const richNext = yuanfenApplier(rich.ctx, rich.packet, "meet:reroll").packet;
    const paidHtml = renderPopup(rich.data, richNext);
    const paidBtn = optionButtonHtml(paidHtml, "meet:reroll");
    expect(paidBtn).toContain("wx-cost");
    expect(paidBtn).toContain(">10<");
    expect(paidBtn).toContain("仙晶");
    expect(paidBtn).toContain('data-tone="cinnabar"');
    expect(paidBtn).not.toContain("disabled");
    // 消耗签已画价，备注里不再重复「需 10 仙晶」
    expect(paidBtn).not.toContain("wx-bat-event-choice-note");

    const poor = buildYuanfen({ diamond: 5 });
    poor.data.base.shenyuan = 0;
    const poorNext = yuanfenApplier(poor.ctx, poor.packet, "meet:reroll").packet;
    const poorHtml = renderPopup(poor.data, poorNext);
    const poorBtn = optionButtonHtml(poorHtml, "meet:reroll");
    expect(poorBtn).toContain("disabled");
    expect(poorBtn).toContain('title="仙晶不足"');
    expect(poorBtn).toContain("wx-bat-event-choice-reason");
    expect(poorBtn).toContain("仙晶不足");
    // 新包仍展示新对象资质卡（换人后卡片刷新）
    expect(poorHtml).toContain('data-testid="event-spouse-card"');
  });

  it("相遇卡与婚后真人一致：内容同源，头像按同一份 buwei 出同一张脸", () => {
    const { data, ctx, proposerId, packet } = buildYuanfen({ seed: 20 });
    const card = spouseCardOf(packet)!;
    const html = renderPopup(data, packet);
    const cardHtml = cardHtmlOf(html);
    expect(cardHtml).not.toBe("");
    const correct = Number(detailsOf(packet).correct);
    const wedding = yuanfenApplier(ctx, packet, correct === 1 ? "meet:1" : "meet:2").packet;
    expect(wedding.payload?.options.map((o) => o.id)).toEqual(["wed:1", "wed:2", "wed:3"]);
    // 婚礼步不重复渲染相遇卡；婚后落盘
    expect(spouseCardOf(wedding)).toBeNull();
    const weddingHtml = renderPopup(data, wedding);
    expect(weddingHtml).not.toContain('data-testid="event-spouse-card"');
    expect(optionButtonHtml(weddingHtml, "wed:3")).not.toBe("");
    const res = yuanfenApplier(ctx, wedding, "wed:1");
    expect(res.ok).toBe(true);
    const role = getRole1(data, getRole1(data, proposerId)!.peiou)!;
    expect(card.name).toBe(role.xing + role.ming);
    expect(card.sexText).toBe(role.sex === 2 ? "女" : "男");
    expect(card.ageText).toBe(role.age + " 岁");
    expect(card.realmName).toBe(String(defaultGameConfig.row("lz_realm", role.jinjie)?.name));
    expect(card.bodyText).toContain(String(defaultGameConfig.row("lz_body", role.body)?.name));
    expect(card.stampText).toContain(String(defaultGameConfig.row("lz_stamp", role.stamp)?.name));
    expect(card.zhuyan).toBe(Number(role.zhuyan) > 0);
    const expectedKey = avatarForRole({
      id: role.id,
      sex: role.sex,
      age: role.age,
      zhuyan: Number(role.zhuyan),
      embryonic: 0,
      buwei: role.buwei as Record<string, number>,
    }).key;
    expect(cardHtml).toContain('data-art-key="' + expectedKey + '"');
    // 权益一致：卡片展示的姓名也在婚礼包/婚后配偶行中
    expect(card.name).toBe(String(role.xing) + String(role.ming));
  });

  it("付费/禁用的换人按钮不改变引导锚点与自动选择：锚点仍只挂在 correct 选项上且唯一", () => {
    const { data, packet } = buildYuanfen({ diamond: 5 });
    data.base.shenyuan = 0;
    const freeCtx = ctxOf(data, createSeededRandom(77));
    const next = yuanfenApplier(freeCtx, packet, "meet:reroll").packet;
    const correct = Number(detailsOf(next).correct);
    const html = renderPopup(data, next);
    const anchors = Array.from(html.matchAll(/data-guide-id="([^"]*)"/g)).map((m) => m[1]);
    expect(anchors).toEqual(["event-marriage-choice"]);
    const correctBtn = optionButtonHtml(html, "meet:" + correct);
    expect(correctBtn).toContain('data-guide-id="event-marriage-choice"');
    expect(optionButtonHtml(html, "meet:reroll")).not.toContain("data-guide-id");
    expect(autoChoiceId(next)).toBe("meet:" + correct);
    const disabledReroll = optionOf(next, "meet:reroll")!;
    expect(disabledReroll.disabled).toBe(true);
  });
});
