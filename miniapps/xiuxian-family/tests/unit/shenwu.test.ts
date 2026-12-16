/**
 * 天降神物（P2-C）回归：
 * - ensureShenwu 补默认值（objs/obj/[1][2][3]）与非法行剔除；
 * - prepareShenwuYear：t=randInt(1,2)、e=6-t，tt1(grade1..5) 抽 e、tt6 抽 t，共 6 件且不重复；
 * - shenwuCost：非 6 级 [2, need]，6 级免费；
 * - receiveShenwu：未显/重复/资源不足不写盘；type1 expDay 门控、type2 全员、type3 抽人回传；
 * - isShenwuUnlocked：openIcon 含 100012；
 * - 事件 33：日期/解锁双门控、年度重置、自动包与直开窗字段；
 * - 窗口 renderToString 冒烟（空档位 / 已显物 / 已领 / 资源不足）+ 受益成员组件。
 *
 * 表值不手抄：一律经 defaultGameConfig 读 lz_shenwu 后断言；随机用 seqRandom 精确命中分支。
 *
 * 原文出处＝WTianjiangshenwu.load/shoushenwu/shouViewbind/dealResult（年度掷取、付费档、
 * 三项聚合与按 type 生效）＋ XXSJTimefhF.dealTufa6（1/1 且解锁 100012 的年度落点）。
 * 本地差异见 src/core/shenwu.ts、src/core/events/domain/shenwu.ts、
 * src/ui/windows/ShenwuWindow.tsx 三个文件头（单机免费档、成员展示合并、type3 候选池不复用
 * settlement.tianjiangReceive 的 stamp 过滤、文案自撰）。
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { byTestId, mediaBlock, parseHtml } from "./ssr-structure.js";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import type { SaveData } from "../../src/core/types.js";
import {
  SHENWU_WINDOW_ID, ensureShenwu, isShenwuUnlocked, prepareShenwuYear, receiveShenwu,
  shenwuCost, shenwuEffectText, shenwuOffers, type ShenwuDeps,
} from "../../src/core/shenwu.js";
import { domain } from "../../src/core/events/domain/shenwu.js";
import type { EventContext, EventPayload } from "../../src/core/events/types.js";
import { windows } from "../../src/ui/windows/shenwu.registry.js";
import { ShenwuBeneficiaries } from "../../src/ui/windows/ShenwuWindow.js";
import { addMember, depsWith, newSave, seqRandom } from "./fixture-helpers.js";

const cfg = defaultGameConfig;
type Row = Record<string, unknown> & {
  id: number; name: string; type: number; grade: number; number: number; need: number;
};

const rowOf = (id: number): Row => cfg.row("lz_shenwu", id) as Row;
/** 原文 WTianjiangshenwu.load 的 tt1 = concat(objs[1..5])（分组顺序）。 */
// 每个 grade 组 3 行（type1/2/3），故 TT1 = 15 行、TT6 = 3 行。
const TT1 = [1, 2, 3, 4, 5].flatMap((g) => cfg.group("lz_shenwu", g, "grade") as Row[]);
const TT6 = cfg.group("lz_shenwu", 6, "grade") as Row[];

/** 直接摆一件显物（测试用，绕过年度掷取，便于按 type/grade 精确断言）。 */
function give(data: SaveData, id: number, you = 0): void {
  data.tjshenwuInfo.objs[String(id)] = { id, you };
}

const bagOf = (data: SaveData): Record<string, number> => data.tjshenwuInfo as unknown as Record<string, number>;

const idsOf = (data: SaveData): number[] => shenwuOffers(data, depsWith(1)).map((o) => o.row.id).sort((a, b) => a - b);

function fakeCtx(data: SaveData) {
  return {
    data,
    mutate: (fn: () => void) => fn(),
    close: () => undefined,
    open: () => undefined,
    payload: undefined,
    refresh: () => undefined,
  };
}

function eventCtx(data: SaveData, date: { year: number; month: number; day: number }, values: number[]): EventContext {
  return { data, deps: { config: cfg, rng: seqRandom(values) }, date } as EventContext;
}

const depsSeq = (values: number[]): ShenwuDeps => ({ config: cfg, rng: seqRandom(values) });

describe("ensureShenwu 默认值", () => {
  it("缺 objs/obj/[1][2][3] 时补齐为零，已有值不覆盖", () => {
    const data = newSave();
    const raw = data.tjshenwuInfo as unknown as Record<string, unknown>;
    raw.objs = undefined; raw.obj = undefined;
    raw[1] = undefined; raw[2] = undefined; raw[3] = undefined;
    ensureShenwu(data);
    expect(data.tjshenwuInfo.objs).toEqual({});
    expect(data.tjshenwuInfo.obj).toEqual({ id: 0, you: 0 });
    expect([bagOf(data)[1], bagOf(data)[2], bagOf(data)[3]]).toEqual([0, 0, 0]);

    bagOf(data)[1] = 7;
    data.tjshenwuInfo.objs["10001"] = { id: 10001, you: 1 };
    ensureShenwu(data);
    expect(bagOf(data)[1]).toBe(7);
    expect(data.tjshenwuInfo.objs["10001"].you).toBe(1);
  });

  it("非法行剔除、you 缺失补 0、objs 键与 id 不符以行内 id 为准", () => {
    const data = newSave();
    const objs = data.tjshenwuInfo.objs as unknown as Record<string, unknown>;
    objs["bad"] = null;
    objs["10002"] = { id: 10002 };
    ensureShenwu(data);
    expect(objs["bad"]).toBeUndefined();
    expect((objs["10002"] as { you?: number }).you).toBe(0);
  });
});

describe("prepareShenwuYear 年度掷取", () => {
  it("t=1 → tt1 抽 5 件 + tt6 抽 1 件，共 6 件且互不重复；聚合清零", () => {
    const data = newSave();
    bagOf(data)[1] = 55;
    bagOf(data)[2] = 66;
    give(data, 10001);
    // t=randInt(1,2)：0 → 1；e=5；randInt(0,14) 对 0.1/0.2/0.3/0.4 → 下标 1/3/4/6；tt6 下标 0。
    prepareShenwuYear(data, depsSeq([0, 0, 0.1, 0.2, 0.3, 0.4, 0]));
    const expected = [TT1[0], TT1[1], TT1[3], TT1[4], TT1[6], TT6[0]].map((r) => r.id).sort((a, b) => a - b);
    expect(idsOf(data)).toEqual(expected);
    expect(idsOf(data)).toHaveLength(6);
    expect(new Set(idsOf(data)).size).toBe(6);
    expect(idsOf(data).filter((id) => rowOf(id).grade === 6)).toHaveLength(1);
    expect([bagOf(data)[1], bagOf(data)[2], bagOf(data)[3]]).toEqual([0, 0, 0]);
    // 旧行被清、新行 you=0。
    expect(Object.keys(data.tjshenwuInfo.objs)).toHaveLength(6);
    for (const o of shenwuOffers(data, depsWith(1))) expect(o.you).toBe(0);
  });

  it("t=2 → tt1 抽 4 件 + tt6 抽 2 件（grade6 数量随 t 变）", () => {
    const data = newSave();
    // 0.9 → t=2；randInt(0,14) 对 0.2/0.4/0.6 → 下标 3/6/8；tt6（0..2）对 0/0.9 → 下标 0/2。
    prepareShenwuYear(data, depsSeq([0.9, 0, 0.2, 0.4, 0.6, 0, 0.9]));
    const ids = idsOf(data);
    expect(ids).toHaveLength(6);
    expect(ids.filter((id) => rowOf(id).grade === 6)).toHaveLength(2);
    expect(ids.filter((id) => rowOf(id).grade !== 6)).toHaveLength(4);
    expect(ids).toEqual([TT1[0], TT1[3], TT1[6], TT1[8], TT6[0], TT6[2]].map((r) => r.id).sort((a, b) => a - b));
  });

  it("同种子可复现；重复调用是重建而非累加", () => {
    const a = newSave();
    const b = newSave();
    prepareShenwuYear(a, depsWith(20261213));
    prepareShenwuYear(b, depsWith(20261213));
    expect(idsOf(a)).toEqual(idsOf(b));
    prepareShenwuYear(a, depsWith(20261213));
    expect(idsOf(a)).toHaveLength(6);
  });
});

describe("shenwuCost 消耗口径", () => {
  it("非 6 级 = [2, need]（need 取表），6 级为免费档 null", () => {
    const data = newSave();
    const deps = depsWith(1);
    const g1 = rowOf(10001);
    expect(shenwuCost(data, deps, g1.id)).toEqual({ type: 2, amount: g1.need });
    const g6 = TT6[0];
    expect(g6.need).toBe(0);
    expect(shenwuCost(data, deps, g6.id)).toBeNull();
    expect(shenwuCost(data, deps, 999999)).toBeNull();
  });
});

describe("receiveShenwu 领取与效果", () => {
  it("未显现 / 表外行 / 已领 三种都拒绝且不写盘", () => {
    const data = newSave();
    const deps = depsWith(3);
    expect(receiveShenwu(data, deps, 10001).ok).toBe(false);
    give(data, 12345);
    const missing = receiveShenwu(data, deps, 12345);
    expect(missing.ok).toBe(false);
    expect(missing.granted).toBe(0);
    give(data, 10001);
    expect(receiveShenwu(data, deps, 10001).ok).toBe(true);
    const diamond = data.base.diamond;
    const again = receiveShenwu(data, deps, 10001);
    expect(again.ok).toBe(false);
    expect(again.granted).toBe(0);
    expect(data.base.diamond).toBe(diamond);
    expect(bagOf(data)[1]).toBe(rowOf(10001).number);
  });

  it("仙晶不足：拒绝、不扣费、不落 you、不累加聚合", () => {
    const data = newSave();
    const deps = depsWith(3);
    give(data, 10001);
    data.base.diamond = rowOf(10001).need - 1;
    data.base.shenyuan = 0;
    const r = receiveShenwu(data, deps, 10001);
    expect(r.ok).toBe(false);
    expect(r.text).toContain("仙晶不足");
    expect(data.base.diamond).toBe(rowOf(10001).need - 1);
    expect(data.tjshenwuInfo.objs["10001"].you).toBe(0);
    expect(bagOf(data)[1]).toBe(0);
  });

  it("type1：仅 expDay>0 的存活非胚胎成员按 floor(expDay*number/100) 得修为", () => {
    const data = newSave();
    const deps = depsWith(4);
    const a = addMember(data, { xing: "甲", ming: "一" }, { expDay: 200 });
    const b = addMember(data, { xing: "乙", ming: "二" }, { expDay: 0 });
    const c = addMember(data, { xing: "丙", ming: "三", death: 1 }, { expDay: 300 });
    give(data, 10001);
    data.base.diamond = 100;
    const n = rowOf(10001).number;
    const r = receiveShenwu(data, deps, 10001);
    expect(r.ok).toBe(true);
    expect(r.granted).toBe(n);
    expect(data.roleInfo1.objs[String(a)].exp).toBe(Math.floor(200 * (n / 100)));
    expect(data.roleInfo1.objs[String(b)].exp).toBe(0);
    expect(data.roleInfo1.objs[String(c)].exp).toBe(0);
    expect(bagOf(data)[1]).toBe(n);
    expect(data.base.diamond).toBe(100 - rowOf(10001).need);
  });

  it("type2：全员（含 expDay=0）各得 number 修为；已故者除外", () => {
    const data = newSave();
    const deps = depsWith(4);
    const a = addMember(data, {}, { expDay: 200 });
    const b = addMember(data, {}, { expDay: 0 });
    const c = addMember(data, { death: 1 }, { expDay: 300 });
    give(data, 10007);
    data.base.diamond = 100;
    const n = rowOf(10007).number;
    const r = receiveShenwu(data, deps, 10007);
    expect(r.ok).toBe(true);
    expect(data.roleInfo1.objs[String(a)].exp).toBe(n);
    expect(data.roleInfo1.objs[String(b)].exp).toBe(n);
    expect(data.roleInfo1.objs[String(c)].exp).toBe(0);
    expect(bagOf(data)[2]).toBe(n);
  });

  it("type3：n=min(randInt(3,5),人数) 不重复抽人、各加天资，回传受益成员", () => {
    const data = newSave();
    const deps = depsSeq([0, 0, 0.2, 0.4]); // 3..5 → 3；下标 0/1/2
    const ids = [0, 1, 2, 3, 4, 5].map(() => addMember(data, {}, { expDay: 100 }));
    const base = ids.map((id) => data.roleInfo1.objs[String(id)].tianz);
    give(data, 10013);
    data.base.diamond = 100;
    const n = rowOf(10013).number;
    const r = receiveShenwu(data, deps, 10013);
    expect(r.ok).toBe(true);
    expect(r.members).toEqual([ids[0], ids[1], ids[2]]);
    expect(new Set(r.members).size).toBe(3);
    for (let i = 0; i < ids.length; i++) {
      const expectTianz = i < 3 ? base[i] + n : base[i];
      expect(data.roleInfo1.objs[String(ids[i])].tianz).toBe(expectTianz);
    }
    expect(bagOf(data)[3]).toBe(n);
  });

  it("type3：人数不足时全收（n 钳到人数）", () => {
    const data = newSave();
    const deps = depsSeq([1, 0, 0.99]); // 3..5 → 5，人数 2 → 2；下标 0/1
    const a = addMember(data);
    const b = addMember(data);
    give(data, 10013);
    data.base.diamond = 100;
    const r = receiveShenwu(data, deps, 10013);
    expect(r.members).toEqual([a, b]);
  });

  it("6 级免费：不扣仙晶、聚合照加", () => {
    const data = newSave();
    const deps = depsWith(9);
    const g6 = TT6.find((r) => r.type === 1)!;
    give(data, g6.id);
    const diamond = data.base.diamond;
    const r = receiveShenwu(data, deps, g6.id);
    expect(r.ok).toBe(true);
    expect(r.granted).toBe(g6.number);
    expect(data.base.diamond).toBe(diamond);
    expect(bagOf(data)[g6.type]).toBe(g6.number);
  });
});

describe("isShenwuUnlocked", () => {
  it("openIcon 含 100012 才解锁", () => {
    const data = newSave();
    expect(isShenwuUnlocked(data)).toBe(false);
    (data.base.openIcon as number[]).push(100012);
    expect(isShenwuUnlocked(data)).toBe(true);
  });
});

describe("事件 33 天降神物", () => {
  it("非 1 月 1 日返回 null，不清聚合", () => {
    const data = newSave();
    (data.base.openIcon as number[]).push(100012);
    bagOf(data)[1] = 40;
    give(data, 10001);
    const h = domain.handlers[33];
    expect(h(eventCtx(data, { year: 2, month: 1, day: 11 }, [0, 0, 0.1, 0.2, 0.3, 0.4, 0]))).toBeNull();
    expect(h(eventCtx(data, { year: 2, month: 2, day: 1 }, [0, 0, 0.1, 0.2, 0.3, 0.4, 0]))).toBeNull();
    expect(bagOf(data)[1]).toBe(40);
    expect(Object.keys(data.tjshenwuInfo.objs)).toHaveLength(1);
  });

  it("1 月 1 日但未解锁 100012 返回 null，不清聚合", () => {
    const data = newSave();
    bagOf(data)[2] = 30;
    give(data, 10002);
    const h = domain.handlers[33];
    expect(h(eventCtx(data, { year: 2, month: 1, day: 1 }, [0, 0, 0.1, 0.2, 0.3, 0.4, 0]))).toBeNull();
    expect(bagOf(data)[2]).toBe(30);
    expect(Object.keys(data.tjshenwuInfo.objs)).toHaveLength(1);
  });

  it("1 月 1 日且已解锁：清聚合 + 掷 6 件 + 自动包（无选项、直开窗 shenwu.panel）", () => {
    const data = newSave();
    (data.base.openIcon as number[]).push(100012);
    bagOf(data)[1] = 40; bagOf(data)[2] = 50; bagOf(data)[3] = 60;
    give(data, 10001);
    const h = domain.handlers[33];
    const pkt = h(eventCtx(data, { year: 3, month: 1, day: 1 }, [0, 0, 0.1, 0.2, 0.3, 0.4, 0]));
    expect(pkt).not.toBeNull();
    expect(pkt!.type).toBe(33);
    const payload = pkt!.payload as EventPayload & { openWindow?: string };
    expect(payload.title).toBe("天降神物");
    expect(payload.requiresPlayerChoice).toBe(false);
    expect(payload.options).toEqual([]);
    expect(payload.openWindow).toBe(SHENWU_WINDOW_ID);
    expect(payload.body).toContain("6");
    expect([bagOf(data)[1], bagOf(data)[2], bagOf(data)[3]]).toEqual([0, 0, 0]);
    expect(Object.keys(data.tjshenwuInfo.objs)).toHaveLength(6);
  });

  it("同日重入是重建：仍 6 件，不翻倍", () => {
    const data = newSave();
    (data.base.openIcon as number[]).push(100012);
    const h = domain.handlers[33];
    h(eventCtx(data, { year: 3, month: 1, day: 1 }, [0, 0, 0.1, 0.2, 0.3, 0.4, 0]));
    h(eventCtx(data, { year: 3, month: 1, day: 1 }, [0, 0, 0.1, 0.2, 0.3, 0.4, 0]));
    expect(Object.keys(data.tjshenwuInfo.objs)).toHaveLength(6);
  });

  it("领域登记形状：line 天降神物、handlers 含 33、appliers 为空", () => {
    expect(domain.line).toBe("天降神物");
    expect(Object.keys(domain.handlers)).toEqual(["33"]);
    expect(Object.keys(domain.appliers)).toHaveLength(0);
  });
});

describe("窗口 shenwu.panel 冒烟", () => {
  it("注册表无 entry、title 天降神物、layer window、modal true", () => {
    expect(windows).toHaveLength(1);
    const w = windows[0];
    expect(w.id).toBe(SHENWU_WINDOW_ID);
    expect(w.title).toBe("天降神物");
    expect(w.entry).toBeUndefined();
    expect(w.layer).toBe("window");
    expect(w.modal).toBe(true);
  });

  it("空档位：renderToString 不抛错并给出下一年提示", () => {
    const data = newSave();
    const html = renderToString(windows[0].render(fakeCtx(data)));
    expect(html).toContain("天降神物");
    expect(html).toContain("本年神物尚未显现");
  });

  it("已显物：6 件名称都在；已领与资源不足都有可见文案，按钮保留", () => {
    const data = newSave();
    prepareShenwuYear(data, depsWith(20261213));
    const offers = shenwuOffers(data, depsWith(1));
    data.tjshenwuInfo.objs[String(offers[0].row.id)].you = 1;
    data.base.diamond = 0;
    data.base.shenyuan = 0;
    const html = renderToString(windows[0].render(fakeCtx(data)));
    for (const o of offers) expect(html).toContain(o.row.name);
    expect(html).toContain("已迎请");
    expect(html).toContain("不足：现有");
    expect(html).toContain("免费");
    expect((html.match(/data-testid="shenwu-offer-/g) ?? []).length).toBe(offers.length);
    expect(shenwuEffectText(offers[0].row)).toContain(String(offers[0].row.number));
  });

  it("受益成员组件：列出成员姓名", () => {
    const data = newSave();
    const a = addMember(data, { xing: "甲", ming: "一" });
    const b = addMember(data, { xing: "乙", ming: "二" });
    const html = renderToString(createElement(ShenwuBeneficiaries, { data, members: [a, b] }));
    expect(html).toContain("甲一");
    expect(html).toContain("乙二");
    expect(renderToString(createElement(ShenwuBeneficiaries, { data, members: [] }))).toBe("");
  });
});

describe("神物窗口 390px 重排（第 7 轮 M2-2）", () => {
  const WIN_BATTLE_CSS = readFileSync(
    new URL("../../src/ui/styles/win-battle.css", import.meta.url),
    "utf8",
  );

  it("SSR 保留全部既有 testid 与三态文案（未领 / 已领 / 资源不足）", () => {
    const data = newSave();
    prepareShenwuYear(data, depsWith(20261213));
    const offers = shenwuOffers(data, depsWith(1));
    const claimedRow = offers[0].row;
    const poor = offers.find((o) => o.row.grade !== 6)!;
    const poorRow = poor.row;
    data.tjshenwuInfo.objs[String(claimedRow.id)].you = 1;
    data.base.diamond = 0;
    data.base.shenyuan = 0;
    const html = renderToString(windows[0].render(fakeCtx(data)));
    const roots = parseHtml(html);
    expect(byTestId(roots, "shenwu-window")).toBeDefined();
    expect(byTestId(roots, "shenwu-banner")).toBeDefined();
    expect(byTestId(roots, "shenwu-scroll")).toBeDefined();
    for (const o of offers) {
      const card = byTestId(roots, "shenwu-offer-" + o.row.id);
      expect(card, "卡片 " + o.row.id).toBeDefined();
      const btn = byTestId(roots, "shenwu-receive-" + o.row.id);
      expect(btn, "按钮 " + o.row.id).toBeDefined();
      expect(btn!.parent!.cls).toContain("wx-bat-offer-actions");
    }
    const claimedBtn = byTestId(roots, "shenwu-receive-" + claimedRow.id)!;
    expect(claimedBtn.attrs.disabled).toBeDefined();
    expect(byTestId(roots, "shenwu-receive-" + claimedRow.id + "-reason")).toBeDefined();
    const poorBtn = byTestId(roots, "shenwu-receive-" + poorRow.id)!;
    expect(poorBtn.attrs.disabled).toBeDefined();
    expect(byTestId(roots, "shenwu-receive-" + poorRow.id + "-reason")).toBeDefined();
    expect(html).toContain("本年已迎请，不可重复");
    expect(html).toContain("不足：现有");
    const free = offers.find((o) => o.row.grade === 6)!;
    const freeRow = free.row;
    const freeBtn = byTestId(roots, "shenwu-receive-" + freeRow.id)!;
    expect(freeBtn.attrs.disabled).toBeUndefined();
    // 每张卡仍是无障碍 article，图/主列/操作列三段都在。
    for (const o of offers) {
      const card = byTestId(roots, "shenwu-offer-" + o.row.id)!;
      expect(card.tag).toBe("article");
      expect(card.children.some((c) => c.cls.includes("wx-bat-offer-main"))).toBe(true);
      expect(card.children.some((c) => c.cls.includes("wx-bat-offer-actions"))).toBe(true);
    }
  });

  it("480px 断点：卡片改两行网格、操作列通栏、按钮 100% 宽且不新增动画", () => {
    const block = mediaBlock(WIN_BATTLE_CSS, "max-width: 480px");
    const offerRule = /\.wx-bat-offer\s*\{([^}]*)\}/.exec(block);
    expect(offerRule).not.toBeNull();
    expect(offerRule![1]).toMatch(/display:\s*grid/);
    expect(offerRule![1]).toMatch(/grid-template-columns:\s*64px\s+minmax\(0,\s*1fr\)/);
    const actionsRule = /\.wx-bat-offer-actions\s*\{([^}]*)\}/.exec(block);
    expect(actionsRule).not.toBeNull();
    expect(actionsRule![1]).toMatch(/grid-column:\s*1\s*\/\s*-1/);
    expect(actionsRule![1]).toMatch(/align-items:\s*stretch/);
    const btnRule = /\.wx-bat-offer-actions\s+\.wx-btn\s*\{([^}]*)\}/.exec(block);
    expect(btnRule).not.toBeNull();
    expect(btnRule![1]).toMatch(/width:\s*100%/);
    expect(btnRule![1]).toMatch(/min-height:\s*var\(--wx-touch\)/);
    expect(block).not.toMatch(/animation\s*:/);
    expect(block).not.toMatch(/@keyframes/);
  });

  it("桌面横排基线不变：基础规则仍是 flex 横排、操作列右对齐，通栏只在 480px 断点内", () => {
    const mediaAt = WIN_BATTLE_CSS.indexOf("@media (max-width: 480px)");
    expect(mediaAt).toBeGreaterThan(0);
    const baseCss = WIN_BATTLE_CSS.slice(0, mediaAt);
    const baseOffer = /\.wx-bat-offer\s*\{([^}]*)\}/.exec(baseCss);
    expect(baseOffer).not.toBeNull();
    expect(baseOffer![1]).toMatch(/display:\s*flex/);
    const baseActions = /\.wx-bat-offer-actions\s*\{([^}]*)\}/.exec(baseCss);
    expect(baseActions).not.toBeNull();
    expect(baseActions![1]).toMatch(/align-items:\s*flex-end/);
    expect(baseCss).not.toMatch(/\.wx-bat-offer-actions\s+\.wx-btn\s*\{/);
  });
});
