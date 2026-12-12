/**
 * 历练与祖地（P2-B）回归：
 * - 派遣：门槛/人数/重复派遣/在途守卫；不写新分键（存档仍 43 键）；
 * - 天数递减：timeSettlement.dayRefresh 只递减并记录归零（不在此结算）；
 * - 归来结算：天资增量、每人宝数区间、总数 0 强制 1 件、
 *   `lz_lilian_award` 取「最后一个 rate1<=roll」定阶品、`lz_bao` 按 step/pin 筛行取宝入仓、生平 sp2；
 * - 幂等：重复结算失败且不改档；队伍行结算后删除；
 * - 祖地：合格人数口径（jinjie>=34）、超 30 随机 30、每日一次守卫、
 *   产玉区间 `lz_smzd_award`[3n,5n] 直加 dazhenInfo.num、宝玉够时 dazhenUpgrade 真实成功；
 * - 两个窗口 renderToString 冒烟 + 注册表 entry 归属「对外」组。
 *
 * 表值一律从生成表读取后断言，不手抄；随机用 seqRandom 精确命中分支。
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import type { SaveData } from "../../src/core/types.js";
import { getRole1, randInt } from "../../src/core/settlement.js";
import { createSeededRandom } from "../../src/core/random.js";
import { createSettlementEvents, dayRefresh } from "../../src/core/timeSettlement.js";
import { upgradeDazhen } from "../../src/core/facility.js";
import {
  LILIAN_MAX_MEMBERS, activeRuns, dispatchBlockReason, dispatchLilian, ensureLilianState,
  lilianCandidates, rollLootTier, lootCandidates, settleLilian,
} from "../../src/core/lilian.js";
import {
  ZUDI_MAX_MEMBERS, ZUDI_REALM_GATE, dazhenNextNeed, ensureZudiState, exploreBlockReason,
  exploreZudi, previewSuitIds, qualifiedCount,
} from "../../src/core/zudi.js";
import { windows as lilianWindows } from "../../src/ui/windows/lilian.registry.js";
import { windows as zudiWindows } from "../../src/ui/windows/zudi.registry.js";
import { LilianWindowView, lilianView } from "../../src/ui/windows/LilianWindow.js";
import { ZudiWindowView } from "../../src/ui/windows/ZudiWindow.js";
import lzLilian from "../../src/data/generated/tables/lz_lilian.json";
import lzLilianAward from "../../src/data/generated/tables/lz_lilian_award.json";
import lzSmzdAward from "../../src/data/generated/tables/lz_smzd_award.json";
import lzBao from "../../src/data/generated/tables/lz_bao.json";
import lzDz from "../../src/data/generated/tables/lz_dz.json";
import { addMember, depsWith, newSave, seqRandom } from "./fixture-helpers.js";

type Row = Record<string, unknown> & { id: number };
const lilianRows = lzLilian.rows as Row[];
const awardRows = lzLilianAward.rows as Row[];
const smzdRows = lzSmzdAward.rows as Row[];
const baoRows = lzBao.rows as Row[];
const dzRows = lzDz.rows as Row[];

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/** 取一个门槛最低的历练地（realm_id 最小）。 */
const LOW_LILIAN = [...lilianRows].sort((a, b) => num(a.realm_id) - num(b.realm_id))[0];
const LOW_LILIAN_ID = Number(LOW_LILIAN.id);

/** 造 n 个达标的存活族人（jinjie 拉满，便于同时用于历练与祖地）。 */
function members(data: SaveData, n: number, jinjie = 40): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(addMember(data, { xing: "测", ming: "人" + i, jinjie, age: 30 }));
  return out;
}

/** 已派出一支队伍（days 已归零，等待结算）。 */
function dispatched(values: number[] = [0], n = 2): { data: SaveData; ids: number[]; deps: { config: typeof defaultGameConfig; rng: ReturnType<typeof seqRandom> } } {
  const data = newSave();
  const ids = members(data, n);
  dispatchLilian(data, defaultGameConfig, LOW_LILIAN_ID, ids);
  const st = ensureLilianState(data);
  st.objs[String(LOW_LILIAN_ID)].days = 0;
  return { data, ids, deps: { config: defaultGameConfig, rng: seqRandom(values) } };
}

describe("历练派遣", () => {
  it("门槛不足 / 超人数 / 重复派遣各有明确原因，且派遣不写新分键", () => {
    const data = newSave();
    const keysBefore = Object.keys(data).sort();
    const weak = addMember(data, { xing: "弱", ming: "者", jinjie: Math.max(0, num(LOW_LILIAN.realm_id) - 1), age: 20 });
    expect(dispatchBlockReason(data, defaultGameConfig, LOW_LILIAN_ID, [weak])).toContain("境界不足");
    const strong = members(data, 4);
    expect(dispatchBlockReason(data, defaultGameConfig, LOW_LILIAN_ID, strong)).toContain("最多");
    expect(dispatchBlockReason(data, defaultGameConfig, LOW_LILIAN_ID, [])).toContain("至少");
    expect(dispatchBlockReason(data, defaultGameConfig, LOW_LILIAN_ID, [strong[0], strong[0]])).toContain("重复");
    expect(dispatchBlockReason(data, defaultGameConfig, LOW_LILIAN_ID, strong.slice(0, LILIAN_MAX_MEMBERS))).toBeNull();
    const res = dispatchLilian(data, defaultGameConfig, LOW_LILIAN_ID, strong.slice(0, 2));
    expect(res.ok).toBe(true);
    expect(Object.keys(data).sort()).toEqual(keysBefore);
  });

  it("同一历练地在途时不可重复派遣；在途成员不出现在别处的候选里", () => {
    const data = newSave();
    const ids = members(data, 4);
    dispatchLilian(data, defaultGameConfig, LOW_LILIAN_ID, [ids[0]]);
    const st = ensureLilianState(data);
    expect(st.objs[String(LOW_LILIAN_ID)].days).toBe(num(LOW_LILIAN.day));
    expect(dispatchBlockReason(data, defaultGameConfig, LOW_LILIAN_ID, [ids[1]])).toContain("在途");
    // 另一个历练地：在途的那位不可再被派
    const other = lilianRows.find((r) => Number(r.id) !== LOW_LILIAN_ID && num(r.realm_id) <= 40)!;
    expect(lilianCandidates(data, Number(other.id))).not.toContain(ids[0]);
    expect(lilianCandidates(data, Number(other.id))).toContain(ids[1]);
    expect(activeRuns(data).length).toBe(1);
  });

  it("24 个历练地按 id 排序且视图字段来自表值（不手抄）", () => {
    const views = lilianView(newSave());
    expect(views.length).toBe(lilianRows.length);
    expect(views.length).toBe(24);
    const first = views[0];
    expect(first.id).toBe(Number(lilianRows.sort((a, b) => Number(a.id) - Number(b.id))[0].id));
    expect(first.days).toBe(num(LOW_LILIAN.day));
    expect(first.flair).toBe(num(LOW_LILIAN.add_flair));
    expect(first.baoLow).toBe(num(LOW_LILIAN.award_bao_num1));
    expect(first.baoHigh).toBe(num(LOW_LILIAN.award_bao_num2));
  });
});

describe("历练天数递减", () => {
  it("dayRefresh 只递减并记录归零，不自动结算、不删行", () => {
    const data = newSave();
    const ids = members(data, 1);
    dispatchLilian(data, defaultGameConfig, LOW_LILIAN_ID, ids);
    const st = ensureLilianState(data);
    const startDays = st.objs[String(LOW_LILIAN_ID)].days;
    st.objs[String(LOW_LILIAN_ID)].days = 2;
    const ev = createSettlementEvents();
    dayRefresh(data, depsWith(3), { year: 26, month: 1, day: 5 }, ev);
    expect(st.objs[String(LOW_LILIAN_ID)].days).toBe(1);
    expect(ev.lilianDone).toEqual([]);
    const ev2 = createSettlementEvents();
    dayRefresh(data, depsWith(3), { year: 26, month: 1, day: 6 }, ev2);
    expect(st.objs[String(LOW_LILIAN_ID)].days).toBe(0);
    expect(ev2.lilianDone).toEqual([LOW_LILIAN_ID]);
    expect(st.objs[String(LOW_LILIAN_ID)]).toBeTruthy();
    expect(startDays).toBeGreaterThan(0);
  });
});

describe("历练归来结算", () => {
  it("未归来 / 不存在 / 重复结算都不改档", () => {
    const data = newSave();
    const ids = members(data, 2);
    dispatchLilian(data, defaultGameConfig, LOW_LILIAN_ID, ids);
    const deps = { config: defaultGameConfig, rng: seqRandom([0]) };
    const notYet = settleLilian(data, deps, LOW_LILIAN_ID);
    expect(notYet.ok).toBe(false);
    expect(notYet.text).toContain("尚未归来");
    const missing = settleLilian(data, deps, 999999);
    expect(missing.ok).toBe(false);
    const st = ensureLilianState(data);
    st.objs[String(LOW_LILIAN_ID)].days = 0;
    const first = settleLilian(data, deps, LOW_LILIAN_ID);
    expect(first.ok).toBe(true);
    expect(ensureLilianState(data).objs[String(LOW_LILIAN_ID)]).toBeUndefined();
    const again = settleLilian(data, deps, LOW_LILIAN_ID);
    expect(again.ok).toBe(false);
  });

  it("天资按 add_flair 累加，每人宝数落在表区间，总数 0 时强制 1 件", () => {
    const lo = num(LOW_LILIAN.award_bao_num1);
    const hi = num(LOW_LILIAN.award_bao_num2);
    expect(lo).toBe(0);
    expect(hi).toBeGreaterThan(0);
    // 全 0 掷点：每人 0 件 → 触发「总数 0 强制 1 件」
    const zero = dispatched([0, 0, 0, 0], 2);
    const before = zero.ids.map((id) => num(getRole1(zero.data, id)!.tianz));
    const res = settleLilian(zero.data, zero.deps, LOW_LILIAN_ID);
    expect(res.ok).toBe(true);
    expect(res.totalBao).toBe(1);
    expect(res.members.reduce((s, m) => s + m.bao, 0)).toBe(1);
    zero.ids.forEach((id, i) => {
      expect(num(getRole1(zero.data, id)!.tianz)).toBe(before[i] + num(LOW_LILIAN.add_flair));
      expect(res.members[i].tianz).toBe(num(LOW_LILIAN.add_flair));
    });
    // 满掷点：每人 hi 件
    const full = dispatched([1], 2);
    const res2 = settleLilian(full.data, full.deps, LOW_LILIAN_ID);
    expect(res2.ok).toBe(true);
    expect(res2.totalBao).toBe(2 * hi);
    res2.members.forEach((m) => expect(m.bao).toBe(hi));
  });

  it("掉落阶品取「最后一个 rate1<=roll」的行，宝物从同 step/pin 行里取一件入仓", () => {
    const tiers = awardRows.filter((r) => num(r.lilian_id) === LOW_LILIAN_ID);
    expect(tiers.length).toBeGreaterThan(1);
    const sorted = [...tiers].sort((a, b) => num(a.rate1) - num(b.rate1));
    const last = sorted[sorted.length - 1];
    const first = sorted[0];
    // roll=10000 → 命中最后一行；roll=1 → 命中首行
    expect(rollLootTier(defaultGameConfig, LOW_LILIAN_ID, seqRandom([1]))).toEqual(
      { step: num(last.bao_step), pin: num(last.bao_pin) });
    expect(rollLootTier(defaultGameConfig, LOW_LILIAN_ID, seqRandom([0]))).toEqual(
      { step: num(first.bao_step), pin: num(first.bao_pin) });
    const cands = lootCandidates(defaultGameConfig, num(first.bao_step), num(first.bao_pin));
    const expectCands = baoRows.filter((r) => num(r.step) === num(first.bao_step) && num(r.pin) === num(first.bao_pin)).map((r) => Number(r.id));
    expect(cands).toEqual(expectCands);
    expect(cands.length).toBeGreaterThan(0);
  });

  it("结算真的把宝物写进 baowuInfo，并给得宝者写生平 sp2", () => {
    const one = dispatched([1, 0, 0, 0, 0], 1);
    const id = one.ids[0];
    const res = settleLilian(one.data, one.deps, LOW_LILIAN_ID);
    expect(res.ok).toBe(true);
    expect(res.totalBao).toBeGreaterThan(0);
    const st = one.data.baowuInfo.objs as Record<string, { num?: number }>;
    const totalInStore = Object.values(st).reduce((s, r) => s + num(r.num), 0);
    expect(totalInStore).toBe(res.totalBao);
    // 生平走 roleInfo4.roleSp 的 `|sp2-age-id-id...` 串（addNewRoleInfoSp 数值面）。
    const sp = String((one.data.roleInfo4.roleSp as Record<string, string>)[String(id)] ?? "");
    const seg = sp.split("|").find((s) => s.startsWith("sp2-"));
    expect(seg).toBeTruthy();
    const parts = seg!.split("-");
    expect(parts.length).toBe(2 + res.members[0].bao); // sp2 / age / 每件一个 id
    const age = num(getRole1(one.data, id)!.age);
    expect(Number(parts[1])).toBe(age);
    res.members[0].baoIds.forEach((bid, i) => expect(Number(parts[2 + i])).toBe(bid));
  });
});

describe("祖地探索", () => {
  it("合格人数按 jinjie>=34 且排除已故/胚胎；无合格者时不可出发", () => {
    const data = newSave();
    expect(qualifiedCount(data)).toBe(0);
    const ok = addMember(data, { xing: "达", ming: "标", jinjie: ZUDI_REALM_GATE, age: 40 });
    const low = addMember(data, { xing: "未", ming: "达", jinjie: ZUDI_REALM_GATE - 1, age: 40 });
    const dead = addMember(data, { xing: "已", ming: "故", jinjie: 60, age: 40, death: 1 });
    const baby = addMember(data, { xing: "胚", ming: "胎", jinjie: 60, age: 0, embryonic: 1 });
    expect(qualifiedCount(data)).toBe(1);
    const deps = { config: defaultGameConfig, rng: createSeededRandom(5) };
    const ids = previewSuitIds(data, deps);
    expect(ids).toContain(ok);
    expect(ids).not.toContain(low);
    expect(ids).not.toContain(dead);
    expect(ids).not.toContain(baby);
  });

  it("合格者超过 30 时随机抽 30，且不重复", () => {
    const data = newSave();
    for (let i = 0; i < ZUDI_MAX_MEMBERS + 5; i++) addMember(data, { xing: "众", ming: "人" + i, jinjie: 40, age: 30 });
    expect(qualifiedCount(data)).toBe(ZUDI_MAX_MEMBERS + 5);
    const ids = previewSuitIds(data, { config: defaultGameConfig, rng: createSeededRandom(9) });
    expect(ids.length).toBe(ZUDI_MAX_MEMBERS);
    expect(new Set(ids).size).toBe(ZUDI_MAX_MEMBERS);
  });

  it("探索把 state 置 1、按 [3n,5n] 产玉直加 dazhenInfo.num，同一天不可重复", () => {
    const data = newSave();
    members(data, 3);
    expect(ensureZudiState(data).state).toBe(0);
    const deps = { config: defaultGameConfig, rng: seqRandom([1]) };
    const res = exploreZudi(data, deps);
    expect(res.ok).toBe(true);
    expect(res.ids.length).toBe(3);
    const row = smzdRows.find((r) => num(r.num) === 3)!;
    expect(res.lo).toBe(num(row.award1));
    expect(res.hi).toBe(num(row.award2));
    expect(res.gain).toBe(num(row.award2)); // roll=1 → 区间上界
    expect(num(data.dazhenInfo.num)).toBe(num(row.award2));
    expect(ensureZudiState(data).state).toBe(1);
    expect(ensureZudiState(data).arr.length).toBe(3);
    expect(exploreBlockReason(data, deps)).toContain("今日");
    const again = exploreZudi(data, deps);
    expect(again.ok).toBe(false);
    expect(num(data.dazhenInfo.num)).toBe(num(row.award2));
  });

  it("宝玉足够时大阵升级真实成功（扣宝玉、等级前进）", () => {
    const data = newSave();
    members(data, 6);
    // 先探足宝玉：反复探索不行（每日一次），直接把 state 归零模拟跨日
    const deps = { config: defaultGameConfig, rng: seqRandom([1, 1, 1, 1, 1]) };
    for (let i = 0; i < 5; i++) {
      exploreZudi(data, deps);
      ensureZudiState(data).state = 0;
    }
    const need = dazhenNextNeed(defaultGameConfig, data, 1);
    expect(need.need).toBeGreaterThan(0);
    expect(num(data.dazhenInfo.num)).toBeGreaterThanOrEqual(need.need);
    expect(need.ready).toBe(true);
    const before = num(data.dazhenInfo.lvArr[0]);
    const jadeBefore = num(data.dazhenInfo.num);
    const up = upgradeDazhen(data, { config: defaultGameConfig, rng: createSeededRandom(1) }, 1);
    expect(up.ok).toBe(true);
    expect(num(data.dazhenInfo.lvArr[0])).toBe(before + 1);
    expect(num(data.dazhenInfo.num)).toBe(jadeBefore - need.need);
  });

  it("dazhenNextNeed 读 lz_dz 的下一档 need，满级时 need=0/ready=true", () => {
    const data = newSave();
    const rows = dzRows.filter((r) => num(r.type) === 1).sort((a, b) => num(a.lv) - num(b.lv));
    // lv=0 的行占索引 0（need=0），下一档是索引 1
    expect(dazhenNextNeed(defaultGameConfig, data, 1).need).toBe(num(rows[1].need));
    expect(num(rows[1].lv)).toBe(1);
    data.dazhenInfo.lvArr[0] = num(rows[rows.length - 1].lv);
    const maxed = dazhenNextNeed(defaultGameConfig, data, 1);
    expect(maxed.need).toBe(0);
    expect(maxed.ready).toBe(true);
  });
});

describe("窗口与注册表", () => {
  it("lilian / zudi 的 entry 归属「对外」组，openId 与 lz_open 一致", () => {
    expect(lilianWindows.length).toBe(1);
    expect(lilianWindows[0].id).toBe("lilian.panel");
    expect(lilianWindows[0].entry).toEqual({ group: "对外", label: "历练", order: 22, openId: 100011 });
    expect(zudiWindows.length).toBe(1);
    expect(zudiWindows[0].id).toBe("zudi.panel");
    expect(zudiWindows[0].entry).toEqual({ group: "对外", label: "祖地", order: 23, openId: 100014 });
  });

  it("两个窗口能在纯 Node 下 renderToString，且渲染出表值文案", () => {
    const data = newSave();
    members(data, 2);
    const ctx = {
      data,
      mutate: (fn: () => void) => fn(),
      close: () => {},
      open: () => {},
      payload: undefined,
      refresh: () => {},
    };
    const deps = { config: defaultGameConfig, rng: createSeededRandom(20261213) };
    const lilianHtml = renderToString(createElement(LilianWindowView, { ctx, deps }));
    expect(lilianHtml).toContain("历练");
    expect(lilianHtml).toContain(String(LOW_LILIAN.name));
    const zudiHtml = renderToString(createElement(ZudiWindowView, { ctx, deps }));
    expect(zudiHtml).toContain("神秘祖地");
    expect(zudiHtml).toContain("黑曜宝玉");
    expect(zudiHtml).toContain("出发探索");
  });
});

void randInt;
