/**
 * 家族设施单测（P2-A）：地脉扣费/前进/封顶/费用不足、灵纹六点边界与累加/超表钳末行、
 * 大阵四型 lvArr/addArr 与 [5,need] 扣费/宝玉不足/满级、升级后 changeRoleExpGet 生效、三窗冒烟。
 * 期望值一律经 deps.config 读真实生成表或由原文等价口径给出，不手抄整表数值。
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { addMember, depsWith, newSave } from "./fixture-helpers.js";
import { defaultGameConfig, parseNeed } from "../../src/core/configRuntime.js";
import { cloneSaveData } from "../../src/core/defaultSave.js";
import { changeRoleExpGet, getRole3, getShowRoleAttInfo } from "../../src/core/settlement.js";
import {
  DAZHEN_ATTR_KEYS, dazhenView, dimaiView, formatNeed, lingwenAddOf, lingwenView,
  rollLingwenGain, upgradeDazhen, upgradeDimai, upgradeLingwen,
} from "../../src/core/facility.js";
import { DazhenWindow } from "../../src/ui/windows/DazhenWindow.js";
import { DimaiWindow } from "../../src/ui/windows/DimaiWindow.js";
import { LingwenWindow } from "../../src/ui/windows/LingwenWindow.js";
import { windows } from "../../src/ui/windows/facility.registry.js";
import { windowHelpFor } from "../../src/ui/shell/windowHelp.js";
import type { SaveData } from "../../src/core/types.js";

const cfg = defaultGameConfig;
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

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

/** 一个有月修基数的成员：天资印记 lz_flair[1] + 功法修为 100，便于观察 changeRoleExpGet 落点。 */
function memberWithBase(data: SaveData, deps: ReturnType<typeof depsWith>, exp = 100): number {
  // stamp=1：refreshRoleXlian 口径（XXSJUnclelFun.refreshRoleXlian）只重算有印记、非胚胎、非已故者。
  const id = addMember(data, { flairId: 1, jinjie: 1, stamp: 1 }, { gongfaAdd: { exp } });
  changeRoleExpGet(data, deps, id);
  return id;
}

describe("地脉 dimai", () => {
  it("扣下一行 need 灵石、id 前进一格，并逐人重算月修（结果等于新 add 下的 changeRoleExpGet）", () => {
    const data = newSave();
    const deps = depsWith(5);
    const a = memberWithBase(data, deps, 100);
    const b = memberWithBase(data, deps, 50);
    const beforeA = num(getRole3(data, a)!.expDay);
    const beforeB = num(getRole3(data, b)!.expDay);
    const nextRow = cfg.row("lz_vein", data.diMaiInfo.id + 1)!;
    const cost = parseNeed(nextRow.need);
    const gold0 = data.base.gold;

    const out = upgradeDimai(data, deps);

    expect(out.ok).toBe(true);
    expect(out.id).toBe(2);
    expect(data.diMaiInfo.id).toBe(2);
    expect(data.base.gold).toBe(gold0 - cost[1]);
    expect(out.refreshed).toBe(2);
    // 月修确实变了，且与「把 id 直接置为 2 后重算」同一落点（不重写公式，只核对生效）
    expect(num(getRole3(data, a)!.expDay)).toBeGreaterThan(beforeA);
    expect(num(getRole3(data, b)!.expDay)).toBeGreaterThan(beforeB);
    const probe = cloneSaveData(data);
    probe.diMaiInfo.id = 2;
    changeRoleExpGet(probe, deps, a);
    changeRoleExpGet(probe, deps, b);
    expect(getRole3(data, a)!.expDay).toBe(getRole3(probe, a)!.expDay);
    expect(getRole3(data, b)!.expDay).toBe(getRole3(probe, b)!.expDay);
  });

  it("费用不足：不给升级、不扣费、id 不变，视图给出禁用原因", () => {
    const data = newSave();
    const deps = depsWith(6);
    data.base.gold = 0;
    data.base.shenyuan = 0;
    const out = upgradeDimai(data, deps);
    expect(out.ok).toBe(false);
    expect(out.reason).toBe("cannot-afford");
    expect(out.refreshed).toBe(0);
    expect(data.diMaiInfo.id).toBe(1);
    expect(data.base.gold).toBe(0);
    const v = dimaiView(data, deps);
    expect(v.canUpgrade).toBe(false);
    expect(v.blockReason).toContain("灵石不足");
  });

  it("满级封顶：末行无下一级时拒绝且不扣费；倒数第二级可升到末级", () => {
    const rows = cfg.rows("lz_vein");
    const deps = depsWith(7);
    const data = newSave();
    data.diMaiInfo.id = rows.length - 1;
    data.base.gold = 10 ** 9;
    const out = upgradeDimai(data, deps);
    expect(out.ok).toBe(true);
    expect(data.diMaiInfo.id).toBe(rows.length);

    const goldAtMax = data.base.gold;
    const again = upgradeDimai(data, deps);
    expect(again.ok).toBe(false);
    expect(again.reason).toBe("maxed");
    expect(data.diMaiInfo.id).toBe(rows.length);
    expect(data.base.gold).toBe(goldAtMax);
    expect(dimaiView(data, deps).maxed).toBe(true);
  });
});

describe("灵纹 lingwen", () => {
  const boundaries: Array<[number, number]> = [[0, 1], [70, 1], [71, 3], [90, 3], [91, 10], [100, 10]];

  it("roll=0/70/71/90/91/100 六点边界落档：≤70→+1、71..90→+3、91..100→+10", () => {
    const tiers = cfg.rows("lz_lingwensj").map((r) => ({ rate: num(r.rate), count: num(r.count) }));
    expect(tiers.length).toBeGreaterThan(0);
    for (const [roll, gain] of boundaries) {
      const data = newSave();
      const deps = depsWith(13);
      data.base.shenyuan = 1000;
      const cost = parseNeed(cfg.row("lz_lingwen", 1)!.need)[1];
      const out = upgradeLingwen(data, deps, roll);
      expect(out.ok, "roll " + roll).toBe(true);
      expect(out.roll).toBe(roll);
      expect(out.count, "roll " + roll).toBe(gain);
      expect(data.diMaiInfo.lwid, "roll " + roll).toBe(gain);
      expect(data.base.shenyuan).toBe(1000 - cost);
      expect(out.add).toBe(lingwenAddOf(cfg, gain));
      expect(rollLingwenGain(tiers, roll)).toBe(gain);
    }
  });

  it("lwid 按本档 count 累加（第 5 阶起，roll=71 应 +3 到第 8 阶）", () => {
    const data = newSave();
    const deps = depsWith(17);
    data.base.shenyuan = 1000;
    data.diMaiInfo.lwid = 5;
    const out = upgradeLingwen(data, deps, 71);
    expect(out.ok).toBe(true);
    expect(out.count).toBe(3);
    expect(data.diMaiInfo.lwid).toBe(8);
    expect(out.add).toBe(num(cfg.row("lz_lingwen", 8)!.add));
  });

  it("超表钳末行：lwid 越过表长后加成取末行、视图判满级；末行再升返回 maxed 不扣神源", () => {
    const rows = cfg.rows("lz_lingwen");
    const last = rows[rows.length - 1];
    const data = newSave();
    const deps = depsWith(19);
    data.base.shenyuan = 1000;
    data.diMaiInfo.lwid = num(last.id) - 1;
    const out = upgradeLingwen(data, deps, 100);
    expect(out.ok).toBe(true);
    expect(data.diMaiInfo.lwid).toBeGreaterThan(num(last.id));
    expect(out.add).toBe(num(last.add));

    const v = lingwenView(data, deps);
    expect(v.maxed).toBe(true);
    expect(v.canUpgrade).toBe(false);
    expect(v.add).toBe(num(last.add));

    const shenyuan0 = data.base.shenyuan;
    const again = upgradeLingwen(data, deps, 100);
    expect(again.ok).toBe(false);
    expect(again.reason).toBe("maxed");
    expect(data.base.shenyuan).toBe(shenyuan0);
    expect(lingwenAddOf(cfg, data.diMaiInfo.lwid)).toBe(num(last.add));
  });

  it("费用不足：神源不够时不给升级、lwid 与神源不变", () => {
    const data = newSave();
    const deps = depsWith(23);
    data.base.shenyuan = 0;
    const out = upgradeLingwen(data, deps, 0);
    expect(out.ok).toBe(false);
    expect(out.reason).toBe("cannot-afford");
    expect(data.diMaiInfo.lwid).toBe(0);
    expect(data.base.shenyuan).toBe(0);
    expect(lingwenView(data, deps).blockReason).toContain("神源不足");
  });

  it("升级后重算月修（灵纹 add 即刻进 rate）", () => {
    const data = newSave();
    const deps = depsWith(29);
    data.base.shenyuan = 1000;
    const a = memberWithBase(data, deps, 100);
    const before = num(getRole3(data, a)!.expDay);
    const out = upgradeLingwen(data, deps, 0);
    expect(out.ok).toBe(true);
    expect(out.refreshed).toBe(1);
    expect(num(getRole3(data, a)!.expDay)).toBeGreaterThan(before);
    const probe = cloneSaveData(data);
    probe.diMaiInfo.lwid = data.diMaiInfo.lwid;
    changeRoleExpGet(probe, deps, a);
    expect(getRole3(data, a)!.expDay).toBe(getRole3(probe, a)!.expDay);
  });
});

describe("月修重算过滤（XXSJUnclelFun.refreshRoleXlian）", () => {
  it("无印记/胚胎/已故成员不重算，有印记者重算（地脉升级路径）", () => {
    const data = newSave();
    const deps = depsWith(41);
    data.base.gold = 999999;
    const okId = memberWithBase(data, deps, 100);
    const noStamp = addMember(data, { flairId: 1, jinjie: 1, stamp: 0 }, { gongfaAdd: { exp: 100 } });
    const embryo = addMember(data, { flairId: 1, jinjie: 1, stamp: 1, embryonic: 1 }, { gongfaAdd: { exp: 100 } });
    const dead = addMember(data, { flairId: 1, jinjie: 1, stamp: 1, death: 1 }, { gongfaAdd: { exp: 100 } });
    for (const id of [noStamp, embryo, dead]) changeRoleExpGet(data, deps, id);
    const before = new Map([okId, noStamp, embryo, dead].map((id) => [id, num(getRole3(data, id)!.expDay)]));
    const out = upgradeDimai(data, deps);
    expect(out.ok).toBe(true);
    expect(out.refreshed).toBe(1);
    expect(num(getRole3(data, okId)!.expDay)).toBeGreaterThan(before.get(okId)!);
    for (const id of [noStamp, embryo, dead]) {
      expect(num(getRole3(data, id)!.expDay)).toBe(before.get(id));
    }
  });
});

describe("大阵 dazhen", () => {
  it("四型各自：扣 [5, need] 黑曜宝玉、lvArr[type-1]++、addArr[type-1]=next.add，且只加本型四维", () => {
    for (const type of [1, 2, 3, 4]) {
      const data = newSave();
      const deps = depsWith(31 + type);
      data.dazhenInfo.num = 100;
      const mid = addMember(data, { jinjie: 1 }, {}, { hp: 100, att: 100, def: 100, speed: 100 });
      const before = getShowRoleAttInfo(data, deps, mid);
      const nextRow = cfg.groupRow("lz_dz", type, "type", 1)!;
      const need = num(nextRow.need);
      const add = num(nextRow.add);

      const out = upgradeDazhen(data, deps, type);

      expect(out.ok, "type " + type).toBe(true);
      expect(data.dazhenInfo.lvArr[type - 1], "type " + type).toBe(1);
      expect(data.dazhenInfo.addArr[type - 1], "type " + type).toBe(add);
      expect(data.dazhenInfo.num, "type " + type).toBe(100 - need);
      const key = DAZHEN_ATTR_KEYS[type - 1];
      const after = getShowRoleAttInfo(data, deps, mid);
      expect(before[key]).toBe(100);
      expect(after[key], "type " + type).toBe(Math.floor(100 * (1 + add / 100)));
      for (const other of DAZHEN_ATTR_KEYS) {
        if (other !== key) expect(after[other], "type " + type + " " + other).toBe(before[other]);
      }
    }
  });

  it("黑曜宝玉不足：失败不扣宝玉、等级不动，视图禁用并给出原因", () => {
    const data = newSave();
    const deps = depsWith(41);
    data.dazhenInfo.num = 0;
    const out = upgradeDazhen(data, deps, 1);
    expect(out.ok).toBe(false);
    expect(out.reason).toBe("cannot-afford");
    expect(data.dazhenInfo.lvArr).toEqual([0, 0, 0, 0]);
    expect(data.dazhenInfo.addArr).toEqual([0, 0, 0, 0]);
    expect(data.dazhenInfo.num).toBe(0);
    const v = dazhenView(data, deps);
    expect(v.types[0].canUpgrade).toBe(false);
    expect(v.types[0].blockReason).toContain("黑曜宝玉不足");
    expect(v.types[0].maxed).toBe(false);
  });

  it("满级：该型到表内末级后返回 maxed 且不扣宝玉；非法 type 返回 bad-type", () => {
    const lvMax = cfg.group("lz_dz", 1, "type").length - 1;
    const data = newSave();
    const deps = depsWith(43);
    data.dazhenInfo.lvArr[0] = lvMax;
    data.dazhenInfo.num = 50;
    const out = upgradeDazhen(data, deps, 1);
    expect(out.ok).toBe(false);
    expect(out.reason).toBe("maxed");
    expect(data.dazhenInfo.num).toBe(50);
    expect(dazhenView(data, deps).types[0].maxed).toBe(true);

    const bad = upgradeDazhen(data, deps, 0);
    expect(bad.ok).toBe(false);
    expect(bad.reason).toBe("bad-type");
    expect(upgradeDazhen(data, deps, 5).reason).toBe("bad-type");
  });
});

describe("费用与视图文案", () => {
  it("formatNeed：读表 need 串与二元组都能出资源名，无费用显示免费", () => {
    const veinNext = cfg.row("lz_vein", 2)!.need;
    expect(formatNeed(veinNext)).toBe("灵石 " + num(parseNeed(veinNext)[1]));
    expect(formatNeed([5, 3])).toBe("黑曜宝玉 3");
    expect(formatNeed(0)).toBe("免费");
    expect(lingwenView(newSave(), depsWith(47)).tiers.length).toBe(cfg.rows("lz_lingwensj").length);
  });

  it("地脉视图：当前 / 下一级 / 加成差来自相邻两行", () => {
    const data = newSave();
    const deps = depsWith(53);
    const v = dimaiView(data, deps);
    expect(v.id).toBe(1);
    expect(v.next).toBeDefined();
    expect(v.next!.id).toBe(2);
    expect(v.next!.gain).toBe(v.next!.add - v.add);
    expect(v.next!.costLabel).toBe(formatNeed(cfg.row("lz_vein", 2)!.need));
  });
});

describe("窗口冒烟与注册表", () => {
  it("三窗 id / 标题 / 功能栏门槛与契约一致", () => {
    expect(windows.map((w) => w.id)).toEqual(["facility.dimai", "facility.lingwen", "facility.dazhen"]);
    expect(windows.map((w) => w.title)).toEqual(["地脉", "灵纹", "大阵"]);
    const entries = windows.map((w) => w.entry!);
    expect(entries.map((e) => e.group)).toEqual(["修炼", "修炼", "修炼"]);
    expect(entries.map((e) => e.order)).toEqual([20, 21, 22]);
    // 原文 SJHomeh.clickAllEvent 的入口 openId：地脉 100007 / 灵纹 100009 / 大阵 100013
    expect(entries.map((e) => e.openId)).toEqual([100007, 100009, 100013]);
    for (const w of windows) expect(typeof w.render).toBe("function");
  });

  it("地脉窗 renderToString 不抛错，且升级后界面数值立刻变化", () => {
    const data = newSave();
    const deps = depsWith(59);
    const before = renderToString(createElement(DimaiWindow, { ctx: fakeCtx(data), deps }));
    expect(before).toContain("地脉");
    // React 19 会在文本与表达式间插 `<!-- -->`，故断言单个字符串节点（标签由 facility.dimaiLabel 拼好）
    expect(before).toContain("当前：");
    upgradeDimai(data, deps);
    const after = renderToString(createElement(DimaiWindow, { ctx: fakeCtx(data), deps }));
    // 升级前「黄阶 1 级」只是下一级；升级后当前与下一级各前进一格
    expect(before).toContain("下一级：");
    expect(before).not.toContain("黄阶 2 级");
    expect(after).toContain("当前：");
    expect(after).toContain("黄阶 1 级");
    expect(after).toContain("黄阶 2 级");
    expect(after).not.toBe(before);
  });

  it("灵纹窗 renderToString 不抛错：神源为 0 时按钮禁用并给出原因", () => {
    const data = newSave();
    const deps = depsWith(61);
    data.base.shenyuan = 0;
    const html = renderToString(createElement(LingwenWindow, { ctx: fakeCtx(data), deps }));
    expect(html).toContain("灵纹");
    expect(html).toContain("神源不足");
    expect(html).toContain("disabled");
    const firstTier = cfg.rows("lz_lingwensj")[0];
    expect(html).toContain(num(firstTier.rate) + "% → +" + num(firstTier.count));
  });

  it("大阵窗 renderToString 不抛错：宝玉为 0 时四型按钮都禁用且有原因，按钮不隐藏", () => {
    const data = newSave();
    const deps = depsWith(67);
    const html = renderToString(createElement(DazhenWindow, { ctx: fakeCtx(data), deps }));
    expect(html).toContain("大阵");
    const buttons = html.split("升级").length - 1;
    expect(buttons).toBe(4);
    expect(html).toContain("disabled");
    expect(html).toContain("黑曜宝玉不足");
    // V2 阶段三：宝玉来源说明收进标题条 `?` 帮助气泡，正文不再平铺常驻规则说明（口径不变，只换位置）。
    expect(windowHelpFor("facility.dazhen").join("")).toContain("由「外界 · 祖地」每日探索产出");
    expect(html).not.toContain("由「外界 · 祖地」每日探索产出");
  });
});
