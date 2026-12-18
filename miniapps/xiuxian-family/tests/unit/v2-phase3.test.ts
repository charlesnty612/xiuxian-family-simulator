/**
 * V2 阶段三单测：去说明书化、开局/引导提速、高光播报与战斗卡片化。
 *
 * 覆盖：
 * 1. windowHelp：常驻规则说明的唯一出处（窗口正文不再平铺）；
 * 2. feedback.celebrate：单槽覆盖、1.2 秒自动消失、resetFeedback 一并清空、空标题忽略；
 * 3. guide.skipAllGuides：六组一次跳完且幂等；
 * 4. feedDerive.deriveMajorBreakthroughs：只有跨大境界（grade 变档）才播；
 * 5. events/baowuGain：结算前后库存差分，4 品及以上才算高光；
 * 6. FighterCard / BattleScene：有头像数据的单位渲染立绘卡，暴击飘字与受击震屏按手触发。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import type { BattleActionLog, BattleRunResult, BattleUnitView } from "../../src/core/battleFlow.js";
import { WINDOW_HELP, windowHelpFor } from "../../src/ui/shell/windowHelp.js";
import { QIANKUN_UNLOCK_MONTHS } from "../../src/core/qiankun.js";
import { WindowHelpButton } from "../../src/ui/shell/WindowHelpButton.js";
import {
  CELEBRATE_DURATION_MS,
  celebrate,
  dismissCelebrate,
  getCelebrates,
  resetFeedback,
  subscribeFeedback,
} from "../../src/ui/feedback/index.js";
import { FeedbackHost } from "../../src/ui/feedback/host.js";
import { GUIDE_COMPLETE, GUIDE_GROUP1_DONE, GUIDE_GROUPS, skipAllGuides } from "../../src/ui/guide/index.js";
import { deriveMajorBreakthroughs, type FeedSnapshot } from "../../src/ui/shell/feedDerive.js";
import { baowuStockOf, diffBaowuGains, highGradeGains } from "../../src/ui/windows/events/baowuGain.js";
import { FighterCard, hpPercentOf } from "../../src/ui/battle/FighterCard.js";
import { BattleScene, type SceneRow } from "../../src/ui/battle/BattleScene.js";
import { newSave } from "./fixture-helpers.js";

const ROLE_ID = 1;
const ENEMY_ID = 1000;

function snap(members: FeedSnapshot["members"]): FeedSnapshot {
  return { members, lilianReturned: [], year: 1, month: 1, zhibo: 0 };
}

function memberSnap(id: number, jinjie: number, name = "族人") {
  return { id, name, jinjie, death: 0, peiou: 0 };
}

function act(action: number, over: Partial<BattleActionLog> = {}): BattleActionLog {
  return {
    action,
    attackerId: ROLE_ID,
    attackerSide: "role",
    attackerName: "家族甲",
    defenderId: ENEMY_ID,
    defenderName: "青狼",
    attackerPos: 4,
    defenderPos: 1,
    segments: { 101: -40 },
    totalToDefender: -40,
    healToAttacker: 0,
    reflectToAttacker: 0,
    attackerHp: 1000,
    attackerHpMax: 1000,
    defenderHp: 960,
    defenderHpMax: 1000,
    died: [],
    ...over,
  };
}

function unit(id: number, side: "role" | "enemy", over: Partial<BattleUnitView> = {}): BattleUnitView {
  return {
    id,
    side,
    name: side === "role" ? "家族甲" : "青狼",
    pos: side === "role" ? 4 : 1,
    hp: 1000,
    hpMax: 1000,
    att: 100,
    def: 10,
    speed: 10,
    dead: false,
    ...over,
  };
}

/** 一手暴击（段键 105）：暴击飘字与受击震屏都靠它触发。 */
const CRIT_RESULT: BattleRunResult = {
  winner: "role",
  rounds: 1,
  dieList: [],
  deadEnemyIndexes: [],
  deadRoleIds: [],
  log: [act(1, { segments: { 105: -80 }, totalToDefender: -80, defenderHp: 920 })],
  units: [unit(ROLE_ID, "role"), unit(ENEMY_ID, "enemy", { hp: 920 })],
};

describe("去说明书化：windowHelp 是常驻规则说明的唯一出处", () => {
  it("阶段三的 11 个窗口有帮助条目；V2.1 新增的 2 个窗口也有；未登记的窗口返回空数组（不渲染 `?` 入口）", () => {
    const phase3Ids = [
      "chengjiu.panel",
      "facility.dazhen",
      "baowu.baowu",
      "shell.jiasu",
      "paiming.panel",
      "economy.prestige",
      "roster.rename",
      "economy.resource",
      "roster.zhuyan",
      "battle.zhandou",
      "wubi.panel",
    ];
    for (const id of phase3Ids) {
      expect(windowHelpFor(id).length).toBeGreaterThan(0);
    }
    // V2.1 新增窗口（待办汇总 / 家族编年史）同样走同一份文案表。
    for (const id of ["shell.todo", "family.chronicle"]) {
      expect(windowHelpFor(id).length).toBeGreaterThan(0);
    }
    // V2.3 体验打磨补齐：结局 / 设置 / 历练 / 功法 / 图腾也走同一份文案表。
    for (const id of ["shell.ending", "shell.settings", "lilian.panel", "cultivation.gongfa", "economy.totem"]) {
      expect(windowHelpFor(id).length, id).toBeGreaterThan(0);
    }
    // V2.3 第 16 批：补齐对手家族/炼丹/制符/仙峰/产业/地脉/灵纹/祖地/邮件/签到/库房/成员详情/炼器/离线结算 14 条。
    for (const id of ["duishou.panel", "liandan.pool", "zhifu.pool", "cultivation.peak", "economy.estate", "facility.dimai", "facility.lingwen", "zudi.panel", "youjian.panel", "qiandao.panel", "economy.kufang", "roster.memberDetail", "baowu.lianqi", "shell.offline"]) {
      expect(windowHelpFor(id).length, id).toBeGreaterThan(0);
    }
    // 第 43 批：乾坤宝箱补齐 `?` 帮助。
    for (const id of ["qiankun.panel"]) {
      expect(windowHelpFor(id).length, id).toBeGreaterThan(0);
    }
    // 第 4 批 R20：家族志向补齐 `?` 帮助（由路线表动态生成）。
    for (const id of ["family.faction"]) {
      expect(windowHelpFor(id).length, id).toBeGreaterThan(0);
    }
    // 第 27 轮：天降神物补齐 `?` 帮助。
    for (const id of ["shenwu.panel"]) {
      expect(windowHelpFor(id).length, id).toBeGreaterThan(0);
    }
    expect(Object.keys(WINDOW_HELP)).toHaveLength(35);
    expect(windowHelpFor("nope.window")).toEqual([]);
  });

  it("关键口径逐字保留（搬迁不改写口径）", () => {
    // 底部域更名后同步：原「对外」→ 现「外界」。
    expect(windowHelpFor("facility.dazhen").join("")).toContain("由「外界 · 祖地」每日探索产出");
    expect(windowHelpFor("baowu.baowu").join("")).toContain("神兵与宝甲按成员炼器系数放大四维");
    expect(windowHelpFor("battle.zhandou").join("")).toContain("阵位 1..6 对应站位 4/5/6/1/2/3");
    expect(windowHelpFor("economy.prestige").join("")).toContain("无需观看广告");
    expect(windowHelpFor("paiming.panel").join("")).toContain("不是全服排名");
    expect(windowHelpFor("economy.resource").join("")).toContain("无充值入口");
    expect(windowHelpFor("qiankun.panel").join("")).toContain("家族历满 " + QIANKUN_UNLOCK_MONTHS + " 月解锁");
    expect(windowHelpFor("qiankun.panel").join("")).toContain("答错可重新选择，不消耗次数");
  });

  it("标题条入口 SSR：有条目的窗口画 `?` 钮，没有条目的窗口什么都不画", () => {
    const withHelp = renderToStaticMarkup(createElement(WindowHelpButton, { windowId: "baowu.baowu" }));
    expect(withHelp).toContain('data-testid="window-help-baowu.baowu"');
    expect(withHelp).toContain('aria-expanded="false"');
    expect(withHelp).not.toContain("window-help-pop");

    const qiankunHelp = renderToStaticMarkup(createElement(WindowHelpButton, { windowId: "qiankun.panel" }));
    expect(qiankunHelp).toContain('data-testid="window-help-qiankun.panel"');

    expect(renderToStaticMarkup(createElement(WindowHelpButton, { windowId: "nope.window" }))).toBe("");
  });
});

describe("高光播报 celebrate", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetFeedback();
  });
  afterEach(() => {
    resetFeedback();
    vi.useRealTimers();
  });

  it("同一时刻只保留最新一条，并通知订阅者", () => {
    let notified = 0;
    const off = subscribeFeedback(() => {
      notified += 1;
    });
    celebrate("甲 突破至 炼气", "大境界提升");
    celebrate("乙 突破至 筑基", "大境界提升");
    const list = getCelebrates();
    expect(list).toHaveLength(1);
    expect(list[0].title).toBe("乙 突破至 筑基");
    expect(notified).toBeGreaterThanOrEqual(2);
    off();
  });

  it("1.2 秒后自动消失；手动 dismiss 立即收起", () => {
    celebrate("获得 紫电剑", "4 品重宝入库");
    expect(getCelebrates()).toHaveLength(1);
    vi.advanceTimersByTime(CELEBRATE_DURATION_MS - 1);
    expect(getCelebrates()).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(getCelebrates()).toHaveLength(0);

    celebrate("家族升阶", "");
    dismissCelebrate(getCelebrates()[0].id);
    expect(getCelebrates()).toHaveLength(0);
  });

  it("空标题忽略；resetFeedback 一并清空", () => {
    celebrate("   ");
    expect(getCelebrates()).toHaveLength(0);
    celebrate("剿灭 某某家族", "声势大涨");
    expect(getCelebrates()).toHaveLength(1);
    resetFeedback();
    expect(getCelebrates()).toHaveLength(0);
  });

  it("FeedbackHost 渲染居中金光印章层，播报内容可断言", () => {
    celebrate("获得 紫电剑", "4 品重宝入库");
    const html = renderToStaticMarkup(createElement(FeedbackHost));
    expect(html).toContain('data-testid="feedback-celebrate"');
    expect(html).toContain("获得 紫电剑");
    expect(html).toContain("4 品重宝入库");
  });
});

describe("引导提速：跳过全部引导", () => {
  it("六组一次跳完：组1 置 1000，组2..6 置 99", () => {
    const data = newSave();
    data.config.guideId = 3;
    data.yindao.yindao2 = 2;
    data.yindao.yindao3 = 1;
    skipAllGuides(data);
    expect(data.config.guideId).toBe(GUIDE_GROUP1_DONE);
    for (const group of GUIDE_GROUPS.slice(1)) {
      expect(data.yindao["yindao" + group as "yindao2"]).toBe(GUIDE_COMPLETE);
    }
  });

  it("幂等：已完成或未触发的组再跳一次不会回退", () => {
    const data = newSave();
    skipAllGuides(data);
    const before = JSON.stringify(data.yindao);
    skipAllGuides(data);
    expect(JSON.stringify(data.yindao)).toBe(before);
    expect(data.config.guideId).toBe(GUIDE_GROUP1_DONE);
  });
});

describe("大境界突破：只有 grade 变档才播高光", () => {
  const realms = defaultGameConfig.rows("lz_realm") as Array<{ id: number; grade: number; name: string }>;
  const byGrade = new Map<number, { id: number; grade: number; name: string }>();
  for (const row of realms) if (!byGrade.has(row.grade)) byGrade.set(row.grade, row);
  const low = byGrade.get(1)!;
  const mid = byGrade.get(2)!;

  it("跨大境界（grade 变档）进列表，同 grade 的小境界不进", () => {
    const prev = snap({ "1": memberSnap(1, low.id, "王一") });
    const sameGrade = snap({ "1": memberSnap(1, low.id + 1, "王一") });
    // 同 grade 内的小境界（若表里相邻行 grade 相同）不该播；grade 变档才播。
    const sameGradeDiff = deriveMajorBreakthroughs(prev, sameGrade, defaultGameConfig);
    const crossGrade = deriveMajorBreakthroughs(prev, snap({ "1": memberSnap(1, mid.id, "王一") }), defaultGameConfig);

    if (defaultGameConfig.row("lz_realm", low.id + 1)?.grade === low.grade) {
      expect(sameGradeDiff).toHaveLength(0);
    }
    expect(crossGrade).toHaveLength(1);
    expect(crossGrade[0].name).toBe("王一");
    expect(crossGrade[0].toGrade).toBe(mid.grade);
    expect(crossGrade[0].realm).toBe(mid.name);
  });

  it("首帧（prev=null）、无突破、未升级一律返回空", () => {
    const prev = snap({ "1": memberSnap(1, low.id, "王一") });
    expect(deriveMajorBreakthroughs(null, prev, defaultGameConfig)).toEqual([]);
    expect(deriveMajorBreakthroughs(prev, prev, defaultGameConfig)).toEqual([]);
    const down = snap({ "1": memberSnap(1, Math.max(1, low.id - 1), "王一") });
    expect(deriveMajorBreakthroughs(prev, down, defaultGameConfig)).toEqual([]);
  });
});

describe("事件结算：4 品以上宝物才算高光", () => {
  const rows = defaultGameConfig.rows("lz_bao") as Array<{ id: number; pin: number; name: string }>;
  const high = rows.find((r) => Number(r.pin) >= 4)!;
  const low = rows.find((r) => Number(r.pin) > 0 && Number(r.pin) < 4)!;

  it("结算前后库存差分：多出来的才算获得", () => {
    const data = newSave();
    data.baowuInfo.objs[String(low.id)] = { ...data.baowuInfo.obj, id: low.id, num: 1, roleid: [] };
    const before = baowuStockOf(data);
    expect(before.get(low.id)).toBe(1);

    data.baowuInfo.objs[String(low.id)].num = 3;
    data.baowuInfo.objs[String(high.id)] = { ...data.baowuInfo.obj, id: high.id, num: 2, roleid: [] };
    const gains = diffBaowuGains(before, data);
    expect(gains.map((g) => g.id).sort()).toEqual([low.id, high.id].sort());
    expect(gains.find((g) => g.id === low.id)?.delta).toBe(2);
    expect(gains[0].pin).toBeGreaterThanOrEqual(4); // 高品在前
  });

  it("只留 4 品及以上；消耗（库存变少）不算获得", () => {
    const data = newSave();
    data.baowuInfo.objs[String(high.id)] = { ...data.baowuInfo.obj, id: high.id, num: 2, roleid: [] };
    const before = baowuStockOf(data);
    data.baowuInfo.objs[String(high.id)].num = 1;
    expect(diffBaowuGains(before, data)).toEqual([]);

    data.baowuInfo.objs[String(high.id)].num = 4;
    data.baowuInfo.objs[String(low.id)] = { ...data.baowuInfo.obj, id: low.id, num: 1, roleid: [] };
    const gains = diffBaowuGains(before, data);
    expect(highGradeGains(gains).map((g) => g.id)).toEqual([high.id]);
    expect(highGradeGains(gains, 1)).toHaveLength(2);
  });
});

describe("战斗立绘卡", () => {
  const avatarRole = { id: ROLE_ID, sex: 1, age: 24, zhuyan: 0, embryonic: 0 };

  it("hpPercentOf：上限为 0 / 越界都收敛", () => {
    expect(hpPercentOf(50, 200)).toBe(25);
    expect(hpPercentOf(0, 0)).toBe(0);
    expect(hpPercentOf(-5, 100)).toBe(0);
    expect(hpPercentOf(500, 100)).toBe(100);
  });

  it("立绘卡 SSR：保留 battle-fighter 契约，带头像与品阶光环", () => {
    const html = renderToStaticMarkup(
      createElement(FighterCard, {
        side: "role",
        pose: "attack",
        name: "家族甲",
        hp: 800,
        hpMax: 1000,
        avatarRole,
        grade: 4,
      }),
    );
    expect(html).toContain('data-testid="battle-fighter"');
    expect(html).toContain('data-side="role"');
    expect(html).toContain('data-pose="attack"');
    expect(html).toContain("wx-battle-card");
    expect(html).toContain("wx-grade-4");
    expect(html).toContain("wx-battle-card-avatar");
    expect(html).toContain("wx-battle-card-slash");
    expect(html).toContain("width:80%");
    expect(html).toContain("家族甲");
    expect(html).toContain("800/1000");
    // 立绘卡不再画骨骼部件
    expect(html).not.toContain("wx-battle-figure");
  });

  it("BattleScene：有头像数据的单位走立绘卡，没有的仍走骨骼", () => {
    const rows: SceneRow[] = [
      { id: ROLE_ID, side: "role", name: "家族甲", pos: 4, hp: 1000, hpMax: 1000, dead: false, avatarRole, grade: 3 },
      { id: ENEMY_ID, side: "enemy", name: "青狼", pos: 1, hp: 920, hpMax: 1000, dead: false },
    ];
    const html = renderToStaticMarkup(
      createElement(BattleScene, {
        result: CRIT_RESULT,
        rows,
        cursor: 1,
        playing: false,
        bannerText: "我方胜 · 共 1 次出手",
        onCursorChange: () => undefined,
      }),
    );
    expect(html).toContain("wx-battle-card");
    expect(html).toContain("wx-battle-figure"); // 敌方仍是骨骼
    expect(html).toContain('data-testid="battle-float-damage"');
    expect(html).toContain("is-crit"); // 暴击飘字放大加粗
    expect(html).toContain("is-shake-b"); // 第 1 手（奇数）受击震屏
  });

  it("免疫/未破防的一手不震屏、不红闪", () => {
    const immune: BattleRunResult = {
      ...CRIT_RESULT,
      log: [act(2, { segments: { 102: 40 }, totalToDefender: 0, defenderHp: 1000 })],
    };
    const html = renderToStaticMarkup(
      createElement(BattleScene, {
        result: immune,
        rows: [
          { id: ROLE_ID, side: "role", name: "家族甲", pos: 4, hp: 1000, hpMax: 1000, dead: false, avatarRole },
          { id: ENEMY_ID, side: "enemy", name: "青狼", pos: 1, hp: 1000, hpMax: 1000, dead: false },
        ],
        cursor: 1,
        playing: false,
        bannerText: "我方胜 · 共 1 次出手",
        onCursorChange: () => undefined,
      }),
    );
    expect(html).not.toContain("is-shake-a");
    expect(html).not.toContain("is-shake-b");
  });
});
