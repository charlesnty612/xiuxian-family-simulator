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

  it("TodoWindow 安全动作不足两项时不渲染重复的「全部领取 / 结算」按钮", () => {
    const { data } = makeOpenedSave();
    ensureQiandao(data);
    // 让存档里的成员成为可派候选（stamp>0），否则产业空岗不计入待办
    const onlyMember = data.roleInfo1.objs["1"];
    if (onlyMember) onlyMember.stamp = 1;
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

    // 只有签到这一个安全动作：保留行内「领取」，不再重复渲染底部总按钮
    data.qiandaoInfo.dayy = 1;
    data.qiandaoInfo.award = Array(8).fill(0);
    data.qiandaoInfo.award2 = Array(8).fill(0);
    const htmlOneSafe = renderToStaticMarkup(createElement(TodoWindow, { ctx: makeCtx(data) }));
    expect(htmlOneSafe).toContain('data-testid="todo-run-qiandao"');
    expect(htmlOneSafe).not.toContain('data-testid="todo-run-all"');
    expect(htmlOneSafe).not.toContain("全部领取 / 结算");

    // 再加一封带附件邮件（第二个安全动作），总按钮才有意义并出现
    data.youjian.arr1.push({
      id: 9001, title: "测试邮件", content: "内容", create_time: 0, state: 1, enclosure: "1,100,2,5",
    });
    const htmlTwoSafe = renderToStaticMarkup(createElement(TodoWindow, { ctx: makeCtx(data) }));
    expect(htmlTwoSafe).toContain('data-testid="todo-run-all"');
    expect(htmlTwoSafe).toContain("全部领取 / 结算");
  });

  it("DEFAULT_UI_PREFS 不再包含未接线的 muted 死字段", () => {
    expect("muted" in DEFAULT_UI_PREFS).toBe(false);
  });
});
