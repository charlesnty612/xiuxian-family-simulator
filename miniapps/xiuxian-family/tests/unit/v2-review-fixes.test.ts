import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import { createSeededRandom } from "../../src/core/random.js";
import { ensureGongfaOwned, gongfaCapacity } from "../../src/core/gongfa.js";
import { claimQiandao, ensureQiandao } from "../../src/core/qiandao.js";
import { chengjiuGroups, ensureChengjiu } from "../../src/core/chengjiu.js";
import type { SaveData } from "../../src/core/types.js";
import { computeBadges } from "../../src/ui/shell/badges.js";
import { claimableQiandaoDays, pendingChengjiuIds, runTodoAction } from "../../src/ui/shell/todoActions.js";
import { DEFAULT_UI_PREFS } from "../../src/ui/shell/uiPrefs.js";
import { MemberDetailView, findFreeGongfaSeat } from "../../src/ui/windows/MemberDetail.js";
import { TodoWindow } from "../../src/ui/windows/TodoWindow.js";
import { ChronicleWindow } from "../../src/ui/windows/ChronicleWindow.js";
import type { WindowContext } from "../../src/ui/shell/types.js";
import { addMember, newSave } from "./fixture-helpers.js";

function makeDeps() {
  return { config: defaultGameConfig, rng: createSeededRandom(20261214) };
}

function makeOpenedSave() {
  const data = newSave();
  const deps = makeDeps();
  addMember(data, { id: 1, xing: "韩", ming: "立" });
  data.shijiaInfo.jzId = 1;
  data.shijiaInfo.firstId = 1;
  return { data, deps };
}

function makeCtx(data: SaveData): WindowContext {
  return {
    data,
    mutate: (fn) => fn(),
    close: () => {},
    open: () => {},
    payload: undefined,
    refresh: () => {},
    requestReset: () => {},
    activateAcceleration: () => false,
  };
}

describe("V2 review fixes", () => {
  it("findFreeGongfaSeat 找功法空闲席位且不顶掉已占席位，满席返回 -1", () => {
    const { data, deps } = makeOpenedSave();
    const firstGong = deps.config.rows("lz_gong")[0] as { id: number };
    expect(firstGong).toBeDefined();
    const gongId = firstGong.id;
    ensureGongfaOwned(data, gongId);
    const gf = data.gfInfo.objs[String(gongId)];
    const cap = gongfaCapacity(deps.config, gongId, gf.lv);
    expect(cap).toBeGreaterThanOrEqual(1);

    // 初始全空：返回席位 0
    gf.num = Array(cap).fill(0);
    expect(findFreeGongfaSeat(data, deps.config, gongId)).toBe(0);

    // 席位 0 被占用：若容量 >= 2 应返回 1，否则满席返回 -1
    gf.num[0] = 999;
    expect(findFreeGongfaSeat(data, deps.config, gongId)).toBe(cap >= 2 ? 1 : -1);

    // 全满返回 -1
    gf.num = Array(cap).fill(999);
    expect(findFreeGongfaSeat(data, deps.config, gongId)).toBe(-1);

    // 未拥有的功法返回 -1
    expect(findFreeGongfaSeat(data, deps.config, 999999)).toBe(-1);
  });

  it("MemberDetail 渲染 5 个真实功法类型槽位（1..5）而非 6 个通用槽", () => {
    const { data } = makeOpenedSave();
    const html = renderToStaticMarkup(createElement(MemberDetailView, { ctx: makeCtx(data) }));
    for (const kind of [1, 2, 3, 4, 5]) {
      expect(html).toContain(`data-testid="member-gongfa-slot-${kind}"`);
    }
    expect(html).not.toContain(`data-testid="member-gongfa-slot-0"`);
    expect(html).not.toContain(`data-testid="member-gongfa-slot-6"`);
  });

  it("runTodoAction('qiandao') 可领取处于 double 状态（已领基础礼、仅剩双倍礼）的签到", () => {
    const { data, deps } = makeOpenedSave();
    ensureQiandao(data);
    data.qiandaoInfo.dayy = 1;
    data.qiandaoInfo.award = Array(8).fill(0);
    data.qiandaoInfo.award2 = Array(8).fill(0);

    // 先单领第 1 天基础礼，使其进入 double 状态
    const first = claimQiandao(data, deps, 1, false);
    expect(first.ok).toBe(true);
    expect(claimableQiandaoDays(data, deps)).toEqual([1]);

    // 再用一键收菜领取剩余双倍礼
    const res = runTodoAction(data, deps, "qiandao");
    expect(res.ok).toBe(true);
    expect(res.done).toBe(1);
    expect(data.qiandaoInfo.award2[1]).toBe(1);
    expect(claimableQiandaoDays(data, deps)).toEqual([]);
  });

  it("computeBadges 与 pendingChengjiuIds 成就口径一致（已达标未领取，不局限于 zhibo）", () => {
    const { data, deps } = makeOpenedSave();
    ensureChengjiu(data);
    const firstRow = deps.config.rows("lz_marvel")[0] as { id: number; type: number };
    expect(firstRow).toBeDefined();
    data.cjInfo.lockCj[String(firstRow.type)] = [firstRow.id];
    data.cjInfo.stateCj = [];
    data.cjInfo.zhibo = [];

    const ids = pendingChengjiuIds(data, deps);
    expect(ids).toContain(firstRow.id);
    expect(chengjiuGroups(data, deps).some((g) => g.items.some((i) => i.id === firstRow.id && !i.claimed))).toBe(true);

    const badges = computeBadges(data, deps);
    expect(badges.chengjiu).toBe(ids.length);
  });

  it("TodoWindow 仅剩产业空岗（destructive）时不渲染「全部领取 / 结算」按钮", () => {
    const { data } = makeOpenedSave();
    ensureQiandao(data);
    // 清空签到、成就、邮件、历练，仅制造一个产业空岗
    data.qiandaoInfo.dayy = 1;
    data.qiandaoInfo.award = Array(8).fill(1);
    data.qiandaoInfo.award2 = Array(8).fill(1);
    data.lilianInfo.objs = {};
    data.cjInfo.lockCj = {};
    data.cjInfo.stateCj = [];
    data.cjInfo.zhibo = [];
    const firstEstateKey = Object.keys(data.chanyInfo.objs)[0] ?? "1";
    data.chanyInfo.objs[firstEstateKey] = {
      id: Number(firstEstateKey),
      count: 1,
      add: 0,
      lock: [0],
    };

    const htmlOnlyEstate = renderToStaticMarkup(createElement(TodoWindow, { ctx: makeCtx(data) }));
    expect(htmlOnlyEstate).toContain('data-testid="todo-action-estate"');
    expect(htmlOnlyEstate).not.toContain('data-testid="todo-run-all"');

    // 打开第 1 天签到后，应渲染「全部领取 / 结算」
    data.qiandaoInfo.dayy = 1;
    data.qiandaoInfo.award = Array(8).fill(0);
    data.qiandaoInfo.award2 = Array(8).fill(0);
    const htmlWithSafe = renderToStaticMarkup(createElement(TodoWindow, { ctx: makeCtx(data) }));
    expect(htmlWithSafe).toContain('data-testid="todo-run-all"');
  });

  it("ChronicleWindow 原地修改 ctx.data 后重渲染立即反映最新纪年", () => {
    const { data } = makeOpenedSave();
    data.base.year = 3;
    const html1 = renderToStaticMarkup(createElement(ChronicleWindow, { ctx: makeCtx(data) }));
    expect(html1).toContain("迄今第 3 年");

    data.base.year = 12;
    const html2 = renderToStaticMarkup(createElement(ChronicleWindow, { ctx: makeCtx(data) }));
    expect(html2).toContain("迄今第 12 年");
  });

  it("DEFAULT_UI_PREFS 不再包含未接线的 muted 死字段", () => {
    expect("muted" in DEFAULT_UI_PREFS).toBe(false);
  });
});
