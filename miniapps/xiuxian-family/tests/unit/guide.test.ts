import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createDefaultSave, type RoleInfo1Row, type SaveData } from "../../src/core/index.js";
import {
  GUIDE_COMPLETE,
  GUIDE_GROUP1_DONE,
  GUIDE_GROUP1_STEPS,
  GUIDE_STEPS,
  GUIDE_TARGETS,
  activateTriggeredGuides,
  advanceCurrentGuide,
  advanceGuideOnAction,
  advanceGuideOnTimeResume,
  advanceGuideOnWindowClose,
  canRaisePrestige,
  currentGuide,
  formatGuideText,
  guideAwaitingTimeResume,
  guideGroupProgress,
  guideGroupTriggered,
  guideWindowReady,
  hasAliveMember,
  hasMarriageCandidate,
  hasSacrificeQiwu,
  hasUnownedBaowu,
  initialGongfaName,
  skipGuideGroup,
  timeTogglePlan,
} from "../../src/ui/guide/index.js";
import { GuideLayer, isGuideTargetVisible } from "../../src/ui/guide/GuideLayer.js";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import { createSeededRandom } from "../../src/core/random.js";
import { addProp } from "../../src/core/propStore.js";
import type { EventPacket } from "../../src/core/events/types.js";
import { DomainTabs } from "../../src/ui/shell/DomainTabs.js";
import { DOMAINS, WELFARE_DOMAIN, resolveDomainEntries, splitDomainTabs } from "../../src/ui/shell/domains.js";
import { GUIDE_ANCHOR_PAIRS, guideAnchorForWindow } from "../../src/ui/shell/guideAnchors.js";
import { TimeControls } from "../../src/ui/shell/TimeControls.js";
import { WindowLayer } from "../../src/ui/shell/WindowLayer.js";
import type { WindowDescriptor } from "../../src/ui/shell/types.js";
import { windows as cultivationWindows } from "../../src/ui/windows/cultivation.registry.js";
import { windows as baowuWindows } from "../../src/ui/windows/baowu.registry.js";
import { windows as economyWindows } from "../../src/ui/windows/economy.registry.js";
import { BaowuWindowView } from "../../src/ui/windows/BaowuWindow.js";
import { GongfaWindow } from "../../src/ui/windows/GongfaWindow.js";
import { PeakWindow } from "../../src/ui/windows/PeakWindow.js";
import { TotemWindowView } from "../../src/ui/windows/TotemWindow.js";
import { PrestigeWindowView } from "../../src/ui/windows/PrestigeWindow.js";
import { EventPopupView, guideActionAnchorsOf, guideOptionAnchorOf } from "../../src/ui/windows/EventWindow.js";

/**
 * G 线引导测试：步骤表、组1 的 13 步推进、组2..6 的触发真假、顺序优先级、跳过、
 * 幂等与 SSR 渲染（vitest 冻结为 node 环境，无 jsdom；UI 断言走 renderToStaticMarkup）。
 */

function roleTemplate(): RoleInfo1Row {
  return JSON.parse(JSON.stringify(createDefaultSave(0).roleInfo1.obj)) as RoleInfo1Row;
}

function makeRole(id: number, over: Partial<RoleInfo1Row> = {}): RoleInfo1Row {
  return { ...roleTemplate(), id, ...over };
}

/** 只有老祖、无婚配对象的空档：组2 不触发，用于测组1 的纯推进。 */
function bareData(): SaveData {
  const data = createDefaultSave(0);
  data.roleInfo1.objs = { "1": makeRole(1, { xing: "李", ming: "玄真", age: 40, peiou: 2, death: 0 }) };
  data.config.guideId = 1;
  return data;
}

/** 有成年未婚成员：组2 触发。 */
function marriageCandidateData(): SaveData {
  const data = createDefaultSave(0);
  data.roleInfo1.objs = {
    "1": makeRole(1, { age: 120, peiou: 2 }),
    "2": makeRole(2, { age: 18, peiou: 0, sex: 2 }),
  };
  data.config.guideId = GUIDE_GROUP1_DONE;
  return data;
}

describe("GUIDE_STEPS 步骤表", () => {
  it("组1 共 13 步，且每组步号从 1 连续", () => {
    expect(GUIDE_STEPS[1].length).toBe(GUIDE_GROUP1_STEPS);
    expect(GUIDE_GROUP1_STEPS).toBe(13);
    for (const group of [1, 2, 3, 4, 5, 6] as const) {
      const steps = GUIDE_STEPS[group];
      expect(steps.length).toBeGreaterThan(0);
      steps.forEach((def, i) => expect(def.step).toBe(i + 1));
    }
  });

  it("所有非空 target 都登记在 GUIDE_TARGETS 里，target 为空时是居中气泡步骤", () => {
    const declared = new Set(GUIDE_TARGETS);
    for (const group of [1, 2, 3, 4, 5, 6] as const) {
      for (const def of GUIDE_STEPS[group]) {
        if (def.target === null) continue;
        expect(declared.has(def.target)).toBe(true);
      }
      expect(declared.has("")).toBe(false);
    }
    // 组1 第 1 步原作只有居中总结气泡（无圈选目标）。
    expect(GUIDE_STEPS[1][0]?.target).toBeNull();
  });

  it("原文步骤保留原作文案，缺失文案的步骤标为本地重写", () => {
    expect(GUIDE_STEPS[1][1]?.text).toContain("首先，来查看家族图腾初始已解锁的功法");
    expect(GUIDE_STEPS[1][12]?.text).toContain("使时间从暂停中变为进行中");
    expect(GUIDE_STEPS[1][4]?.source).toBe("本地重写");
    expect(GUIDE_STEPS[6][2]?.text).toContain("三倍奖励");
    expect(GUIDE_STEPS[6][2]?.text).toContain("本次免费");
    const originals = [1, 2, 3, 4, 5, 6].flatMap((g) => GUIDE_STEPS[g as 1].filter((s) => s.source === "原文"));
    expect(originals.length).toBeGreaterThan(0);
  });

  it("组1 第 3 步的 %s 注入家族初始功法名（原作 lz_gong_up）", () => {
    const data = bareData();
    data.jzttInfo.id = 201;
    expect(initialGongfaName(data)).toBe("长生诀");
    const text = formatGuideText(data, GUIDE_STEPS[1][2] as (typeof GUIDE_STEPS)[1][number]);
    expect(text).toContain("长生诀");
    expect(text).not.toContain("%s");
    data.jzttInfo.id = 999; // 未知图腾：不抛错，给通用文案
    expect(initialGongfaName(data)).toBe("家族初始功法");
  });
});

describe("组1 开局引导推进", () => {
  it("13 次 advance 后 guideId 从 1 走到 1000，再多 advance 不改", () => {
    // 用全员阵亡的空档：组1 完成后不会顺势触发组4（有存活成员），currentGuide 保持 null。
    const empty = createDefaultSave(0);
    empty.roleInfo1.objs = { "1": makeRole(1, { death: 1 }) };
    empty.config.guideId = 1;
    const data = empty;
    expect(data.config.guideId).toBe(1);
    for (let i = 1; i <= GUIDE_GROUP1_STEPS; i++) {
      expect(currentGuide(data)?.group).toBe(1);
      expect(currentGuide(data)?.step).toBe(i);
      advanceCurrentGuide(data);
    }
    expect(data.config.guideId).toBe(GUIDE_GROUP1_DONE);
    expect(currentGuide(data)).toBeNull();
    advanceCurrentGuide(data);
    expect(data.config.guideId).toBe(GUIDE_GROUP1_DONE);
    expect(currentGuide(data)).toBeNull();
  });

  it("guideId=0（三页未完成）不弹引导；guideId=5 显示第 5 步", () => {
    const data = bareData();
    data.config.guideId = 0;
    expect(currentGuide(data)).toBeNull();
    data.config.guideId = 5;
    const state = currentGuide(data);
    expect(state?.group).toBe(1);
    expect(state?.step).toBe(5);
    expect(state?.total).toBe(13);
    expect(state?.target).toBe(GUIDE_STEPS[1][4]?.target ?? null);
  });

  it("跳过组1 直接置 1000", () => {
    const data = bareData();
    data.config.guideId = 4;
    skipGuideGroup(data, 1);
    expect(data.config.guideId).toBe(GUIDE_GROUP1_DONE);
  });
});

describe("组2..6 触发条件（真/假各一）", () => {
  it("组2 缘分婚礼：有成年未婚存活成员为真，未成年或已婚为假", () => {
    const yes = marriageCandidateData();
    expect(hasMarriageCandidate(yes)).toBe(true);
    expect(guideGroupTriggered(yes, 2)).toBe(true);

    const tooYoung = marriageCandidateData();
    tooYoung.roleInfo1.objs["2"] = makeRole(2, { age: 15, peiou: 0 });
    expect(guideGroupTriggered(tooYoung, 2)).toBe(false);

    const married = marriageCandidateData();
    married.roleInfo1.objs["2"] = makeRole(2, { age: 18, peiou: 7 });
    expect(guideGroupTriggered(married, 2)).toBe(false);

    // 组1 未完成时组2 不触发（原作六组先后关系）。
    const early = marriageCandidateData();
    early.config.guideId = 6;
    expect(guideGroupTriggered(early, 2)).toBe(false);
  });

  it("组3 宝物分配：有未分配库存为真，已分配/零库存为假", () => {
    const yes = marriageCandidateData();
    yes.baowuInfo.objs = { "1": { id: 1, num: 2, roleid: [] } };
    expect(hasUnownedBaowu(yes)).toBe(true);
    expect(guideGroupTriggered(yes, 3)).toBe(true);

    const assigned = marriageCandidateData();
    assigned.baowuInfo.objs = { "1": { id: 1, num: 2, roleid: [1] } };
    expect(guideGroupTriggered(assigned, 3)).toBe(false);

    const empty = marriageCandidateData();
    empty.baowuInfo.objs = { "1": { id: 1, num: 0, roleid: [] } };
    expect(guideGroupTriggered(empty, 3)).toBe(false);
  });

  it("组4 强化灵根：须有可孕育夫妇为真，无配偶/无存活女方为假（真实孕育窗入口，见 WTufashijian6）", () => {
    const yes = marriageCandidateData();
    // 补齐存活女方配偶后才构成可孕育夫妇（WTufashijian6 真实入口口径）
    yes.roleInfo1.objs["2"] = makeRole(2, { sex: 2, peiou: 1, death: 0 });
    yes.roleInfo1.objs["1"] = makeRole(1, { sex: 1, peiou: 2, death: 0 });
    expect(hasAliveMember(yes)).toBe(true);
    expect(guideGroupTriggered(yes, 4)).toBe(true);

    const noCouple = marriageCandidateData();
    expect(guideGroupTriggered(noCouple, 4)).toBe(false);

    const dead = marriageCandidateData();
    dead.roleInfo1.objs = { "1": makeRole(1, { death: 1 }) };
    expect(hasAliveMember(dead)).toBe(false);
    expect(guideGroupTriggered(dead, 4)).toBe(false);
  });

  it("组5 奇物祭：库房有 type=1 奇物为真，无奇物为假", () => {
    const yes = marriageCandidateData();
    yes.kfInfo.objs = { "4101": { id: 4101, num: 1 } };
    expect(hasSacrificeQiwu(yes)).toBe(true);
    expect(guideGroupTriggered(yes, 5)).toBe(true);

    const none = marriageCandidateData();
    expect(guideGroupTriggered(none, 5)).toBe(false);
  });

  it("组6 评价提升：声势达到下一阶门槛为真，未达门槛为假", () => {
    const yes = marriageCandidateData();
    yes.shijiaInfo.titId = 1;
    yes.shijiaInfo.impetus = 60; // lz_clan_title 第 2 阶门槛 50
    expect(canRaisePrestige(yes)).toBe(true);
    expect(guideGroupTriggered(yes, 6)).toBe(true);

    const no = marriageCandidateData();
    no.shijiaInfo.titId = 1;
    no.shijiaInfo.impetus = 0;
    expect(canRaisePrestige(no)).toBe(false);
    expect(guideGroupTriggered(no, 6)).toBe(false);
  });
});

describe("顺序优先级、推进、跳过与幂等", () => {
  it("组1 进行中时不返回组2", () => {
    const data = marriageCandidateData();
    data.config.guideId = 3;
    const state = currentGuide(data);
    expect(state?.group).toBe(1);
    expect(state?.step).toBe(3);
  });

  it("组2 进行中时优先于已满足条件的组3", () => {
    const data = marriageCandidateData();
    data.yindao.yindao2 = 1;
    data.baowuInfo.objs = { "1": { id: 1, num: 5, roleid: [] } };
    const state = currentGuide(data);
    expect(state?.group).toBe(2);
    expect(state?.step).toBe(1);
  });

  it("组2 第二步推进后为 2，最后一步推进后置 99", () => {
    const data = marriageCandidateData();
    data.yindao.yindao2 = 1;
    advanceCurrentGuide(data);
    expect(data.yindao.yindao2).toBe(2);
    expect(currentGuide(data)?.step).toBe(2);
    advanceCurrentGuide(data); // 第 3 步（最后一步）
    expect(data.yindao.yindao2).toBe(3);
    advanceCurrentGuide(data);
    expect(data.yindao.yindao2).toBe(GUIDE_COMPLETE);
  });

  it("触发但未落进度的组：一次 advance 即进入第 2 步", () => {
    const data = marriageCandidateData();
    expect(data.yindao.yindao2).toBe(0);
    expect(currentGuide(data)?.step).toBe(1);
    advanceCurrentGuide(data);
    expect(data.yindao.yindao2).toBe(2);
  });

  it("activateTriggeredGuides 把满足条件的组由 0 落到 1，且不抢先激活后续组", () => {
    const data = marriageCandidateData();
    data.baowuInfo.objs = { "1": { id: 1, num: 5, roleid: [] } };
    expect(activateTriggeredGuides(data)).toBe(2);
    expect(data.yindao.yindao2).toBe(1);
    expect(data.yindao.yindao3).toBe(0);
    expect(activateTriggeredGuides(data)).toBeNull();

    const notDone = marriageCandidateData();
    notDone.config.guideId = 7;
    expect(activateTriggeredGuides(notDone)).toBeNull();
    expect(notDone.yindao.yindao2).toBe(0);
  });

  it("skip 组2..6 置 99，全部完成且 guideId=1000 时 currentGuide 为 null", () => {
    const data = marriageCandidateData();
    data.baowuInfo.objs = { "1": { id: 1, num: 5, roleid: [] } };
    data.kfInfo.objs = { "4101": { id: 4101, num: 1 } };
    data.shijiaInfo.impetus = 60;
    for (const group of [2, 3, 4, 5, 6] as const) {
      skipGuideGroup(data, group);
      expect(guideGroupProgress(data, group)).toBe(GUIDE_COMPLETE);
    }
    expect(currentGuide(data)).toBeNull();
  });

  it("已完成的组 advance 是 no-op（幂等）", () => {
    const data = marriageCandidateData();
    data.yindao.yindao2 = GUIDE_COMPLETE;
    data.yindao.yindao3 = GUIDE_COMPLETE;
    data.yindao.yindao4 = GUIDE_COMPLETE;
    data.yindao.yindao5 = GUIDE_COMPLETE;
    data.yindao.yindao6 = GUIDE_COMPLETE;
    const before = JSON.stringify(data.yindao);
    advanceCurrentGuide(data);
    expect(JSON.stringify(data.yindao)).toBe(before);
    expect(data.config.guideId).toBe(GUIDE_GROUP1_DONE);
  });
});

/**
 * 返工①②③：组2..6 必须叠在真实目标窗上，宿主传入窗口上下文后：
 * 目标窗未打开 → 不激活、不展示；目标窗打开 → 0→1、展示第 1 步并指向该窗锚点；
 * 窗口关闭 → 引导隐藏但进度保留（刷新后可恢复）。
 */
describe("窗口上下文门控（真实入口）", () => {
  const noWindow = { openWindowIds: [] as string[], eventTypes: [] as number[] };

  it("组2 只在缘分事件窗(type=1)打开时激活并展示第1步（遮罩圈选指向婚姻选项）", () => {
    const data = marriageCandidateData();
    expect(data.yindao.yindao2).toBe(0);
    expect(currentGuide(data, noWindow)).toBeNull();
    expect(activateTriggeredGuides(data, noWindow)).toBeNull();
    expect(data.yindao.yindao2).toBe(0);

    // 孕育窗(type=3)不误触发组2
    expect(activateTriggeredGuides(data, { openWindowIds: ["events.popup"], eventTypes: [3] })).toBeNull();

    const fate = { openWindowIds: ["events.popup"], eventTypes: [1] };
    expect(activateTriggeredGuides(data, fate)).toBe(2);
    expect(data.yindao.yindao2).toBe(1);
    const step = currentGuide(data, fate);
    expect(step?.group).toBe(2);
    expect(step?.step).toBe(1);
    expect(step?.target).toBe("event-marriage-choice");
    // 第一步推进只到第 2 步，不跳步
    advanceCurrentGuide(data, fate);
    expect(data.yindao.yindao2).toBe(2);
    // 窗口关闭：引导隐藏，进度保留（刷新恢复口径）
    expect(currentGuide(data, noWindow)).toBeNull();
    expect(data.yindao.yindao2).toBe(2);
    expect(currentGuide(data, fate)?.step).toBe(2);
  });

  it("组3 只在宝物窗打开时激活；组5 图腾窗；组6 评价窗", () => {
    const b = marriageCandidateData();
    b.baowuInfo.objs = { "1": { id: 1, num: 5, roleid: [] } };
    expect(activateTriggeredGuides(b, noWindow)).toBeNull();
    expect(activateTriggeredGuides(b, { openWindowIds: ["baowu.baowu"], eventTypes: [] })).toBe(3);
    expect(b.yindao.yindao3).toBe(1);
    expect(currentGuide(b, { openWindowIds: ["baowu.baowu"] })?.target).toBe("feature-baowu");

    const t = marriageCandidateData();
    t.kfInfo.objs = { "4101": { id: 4101, num: 1 } };
    expect(activateTriggeredGuides(t, noWindow)).toBeNull();
    expect(activateTriggeredGuides(t, { openWindowIds: ["economy.totem"] })).toBe(5);
    expect(currentGuide(t, { openWindowIds: ["economy.totem"] })?.target).toBe("feature-totem");

    const p = marriageCandidateData();
    p.shijiaInfo.titId = 1;
    p.shijiaInfo.impetus = 60;
    expect(activateTriggeredGuides(p, noWindow)).toBeNull();
    expect(activateTriggeredGuides(p, { openWindowIds: ["economy.prestige"] })).toBe(6);
    expect(currentGuide(p, { openWindowIds: ["economy.prestige"] })?.target).toBe("feature-prestige");
  });

  it("组4 只在孕育事件窗(type=3)打开时激活；主界面与缘分窗都不误触发", () => {
    const data = marriageCandidateData();
    data.roleInfo1.objs["1"] = makeRole(1, { sex: 1, peiou: 2, death: 0 });
    data.roleInfo1.objs["2"] = makeRole(2, { sex: 2, peiou: 1, death: 0 });
    expect(guideGroupTriggered(data, 4)).toBe(true);
    expect(activateTriggeredGuides(data, noWindow)).toBeNull();
    expect(activateTriggeredGuides(data, { openWindowIds: ["events.popup"], eventTypes: [1] })).toBeNull();
    const birth = { openWindowIds: ["events.popup"], eventTypes: [3] };
    expect(activateTriggeredGuides(data, birth)).toBe(4);
    expect(data.yindao.yindao4).toBe(1);
    expect(currentGuide(data, birth)?.target).toBe("linggen-strengthen");
    advanceCurrentGuide(data, birth);
    expect(data.yindao.yindao4).toBe(2);
    advanceCurrentGuide(data, birth);
    expect(data.yindao.yindao4).toBe(GUIDE_COMPLETE);
  });
});

describe("组4 门控细化：出生公告（type 3 无选项）不承载第 4 组第 1 步（eventChoice）", () => {
  it("guideWindowReady(4)：eventChoice=false → false；true → true；缺省（旧调用方）→ true", () => {
    const base = { openWindowIds: ["events.popup"], eventTypes: [3] };
    expect(guideWindowReady(4, { ...base, eventChoice: false })).toBe(false);
    expect(guideWindowReady(4, { ...base, eventChoice: true })).toBe(true);
    expect(guideWindowReady(4, base)).toBe(true);
  });
  it("出生公告窗（type 3、eventChoice=false）打开 → 组4 不激活（yindao4 仍 0）", () => {
    const data = marriageCandidateData();
    data.roleInfo1.objs["1"] = makeRole(1, { sex: 1, peiou: 2, death: 0 });
    data.roleInfo1.objs["2"] = makeRole(2, { sex: 2, peiou: 1, death: 0 });
    expect(guideGroupTriggered(data, 4)).toBe(true);
    expect(activateTriggeredGuides(data, { openWindowIds: ["events.popup"], eventTypes: [3], eventChoice: false })).toBeNull();
    expect(data.yindao.yindao4).toBe(0);
  });
  it("孕育窗（type 3、eventChoice=true）打开 → 照常激活并展示第 1 步 linggen-strengthen", () => {
    const data = marriageCandidateData();
    data.roleInfo1.objs["1"] = makeRole(1, { sex: 1, peiou: 2, death: 0 });
    data.roleInfo1.objs["2"] = makeRole(2, { sex: 2, peiou: 1, death: 0 });
    const conceive = { openWindowIds: ["events.popup"], eventTypes: [3], eventChoice: true };
    expect(activateTriggeredGuides(data, conceive)).toBe(4);
    expect(currentGuide(data, conceive)?.target).toBe("linggen-strengthen");
  });
  it("已有进行中（yindao4=1）时出生公告窗不展示引导；孕育窗恢复展示第 1 步", () => {
    const data = marriageCandidateData();
    data.roleInfo1.objs["1"] = makeRole(1, { sex: 1, peiou: 2, death: 0 });
    data.roleInfo1.objs["2"] = makeRole(2, { sex: 2, peiou: 1, death: 0 });
    data.yindao.yindao4 = 1;
    expect(currentGuide(data, { openWindowIds: ["events.popup"], eventTypes: [3], eventChoice: false })).toBeNull();
    expect(currentGuide(data, { openWindowIds: ["events.popup"], eventTypes: [3], eventChoice: true })?.step).toBe(1);
  });
});

/**
 * 「关窗即继续」（原作口径）：组2..6 的关闭类步骤由关窗收口，
 * 不再依赖玩家在气泡消失前点「下一步」（窗口一关气泡就被门控掉）。
 */
describe("关窗即继续：advanceGuideOnWindowClose", () => {
  it("组4 第2步（linggen-close）关孕育窗 → 直接置 99，返回 true", () => {
    const data = marriageCandidateData();
    data.yindao.yindao4 = 2;
    const birth = { openWindowIds: ["events.popup"], eventTypes: [3] };
    expect(currentGuide(data, birth)?.target).toBe("linggen-close");
    expect(advanceGuideOnWindowClose(data, "events.popup", birth)).toBe(true);
    expect(data.yindao.yindao4).toBe(GUIDE_COMPLETE);
  });

  it("组4 第1步（linggen-strengthen，未点强化）关窗 → 不推进，返回 false", () => {
    const data = marriageCandidateData();
    data.yindao.yindao4 = 1;
    const birth = { openWindowIds: ["events.popup"], eventTypes: [3] };
    expect(currentGuide(data, birth)?.target).toBe("linggen-strengthen");
    expect(advanceGuideOnWindowClose(data, "events.popup", birth)).toBe(false);
    expect(data.yindao.yindao4).toBe(1);
  });

  it("组3 第3步（baowu-assign-close）关宝物窗 → 连推到第4步收尾并置 99，返回 true", () => {
    const data = marriageCandidateData();
    data.baowuInfo.objs = { "1": { id: 1, num: 5, roleid: [] } };
    data.yindao.yindao3 = 3;
    const baowu = { openWindowIds: ["baowu.baowu"], eventTypes: [] as number[] };
    expect(currentGuide(data, baowu)?.target).toBe("baowu-assign-close");
    expect(advanceGuideOnWindowClose(data, "baowu.baowu", baowu)).toBe(true);
    expect(data.yindao.yindao3).toBe(GUIDE_COMPLETE);
  });

  it("组2 第3步（marriage-close）关缘分窗 → 置 99，返回 true", () => {
    const data = marriageCandidateData();
    data.yindao.yindao2 = 3;
    const fate = { openWindowIds: ["events.popup"], eventTypes: [1] };
    expect(currentGuide(data, fate)?.target).toBe("marriage-close");
    expect(advanceGuideOnWindowClose(data, "events.popup", fate)).toBe(true);
    expect(data.yindao.yindao2).toBe(GUIDE_COMPLETE);
  });

  it("组5 第2步（totem-qiwu-sacrifice，非关闭步）关图腾窗 → 不推进，返回 false", () => {
    const data = marriageCandidateData();
    data.kfInfo.objs = { "4101": { id: 4101, num: 1 } };
    data.yindao.yindao5 = 2;
    const totem = { openWindowIds: ["economy.totem"], eventTypes: [] as number[] };
    expect(currentGuide(data, totem)?.target).toBe("totem-qiwu-sacrifice");
    expect(advanceGuideOnWindowClose(data, "economy.totem", totem)).toBe(false);
    expect(data.yindao.yindao5).toBe(2);
  });

  it("关的窗口不是当前组的必需窗口（组4 显示中关图腾窗）→ 不推进，返回 false", () => {
    const data = marriageCandidateData();
    data.yindao.yindao4 = 2;
    const ctx = { openWindowIds: ["events.popup", "economy.totem"], eventTypes: [3] };
    expect(currentGuide(data, ctx)?.group).toBe(4);
    expect(advanceGuideOnWindowClose(data, "economy.totem", ctx)).toBe(false);
    expect(data.yindao.yindao4).toBe(2);
  });

  it("组1 非关闭步（步 5）关任意窗 → 不推进", () => {
    const data = marriageCandidateData();
    data.config.guideId = 5;
    const ctx = { openWindowIds: ["events.popup"], eventTypes: [1] };
    expect(currentGuide(data, ctx)?.group).toBe(1);
    expect(advanceGuideOnWindowClose(data, "events.popup", ctx)).toBe(false);
    expect(data.config.guideId).toBe(5);
  });

  it("组1 第6步（gongfa-close）关功法窗 → 推进到第7步，返回 true", () => {
    const data = marriageCandidateData();
    data.config.guideId = 6;
    expect(advanceGuideOnWindowClose(data, "cultivation.gongfa")).toBe(true);
    expect(data.config.guideId).toBe(7);
    expect(currentGuide(data)?.target).toBe("feature-xianfeng");
  });

  it("组1 第10步（xianfeng-close）关仙峰窗 → 推进到第11步，返回 true", () => {
    const data = marriageCandidateData();
    data.config.guideId = 10;
    expect(advanceGuideOnWindowClose(data, "cultivation.peak")).toBe(true);
    expect(data.config.guideId).toBe(11);
    expect(currentGuide(data)?.target).toBe("time-toggle");
  });

  it("组1 第6步关不相关窗口（图腾窗）→ 不推进，返回 false", () => {
    const data = marriageCandidateData();
    data.config.guideId = 6;
    expect(advanceGuideOnWindowClose(data, "economy.totem")).toBe(false);
    expect(data.config.guideId).toBe(6);
  });
});

describe("开局引导第 13 步点时间条继续即收口：advanceGuideOnTimeResume", () => {
  it("组1 第13步 → guideId 置 1000，返回 true", () => {
    const data = marriageCandidateData();
    data.config.guideId = 13;
    expect(currentGuide(data)?.target).toBe("time-toggle");
    expect(advanceGuideOnTimeResume(data)).toBe(true);
    expect(data.config.guideId).toBe(GUIDE_GROUP1_DONE);
  });
  it("组1 第11步（说明步，同为 time-toggle）→ 不推进，返回 false", () => {
    const data = marriageCandidateData();
    data.config.guideId = 11;
    expect(currentGuide(data)?.target).toBe("time-toggle");
    expect(advanceGuideOnTimeResume(data)).toBe(false);
    expect(data.config.guideId).toBe(11);
  });
  it("组1 第12步（说明步）→ 不推进，返回 false", () => {
    const data = marriageCandidateData();
    data.config.guideId = 12;
    expect(currentGuide(data)?.target).toBe("time-toggle");
    expect(advanceGuideOnTimeResume(data)).toBe(false);
    expect(data.config.guideId).toBe(12);
  });
  it("组2 进行中（第1步）→ 不触碰，返回 false", () => {
    const data = marriageCandidateData();
    data.config.guideId = GUIDE_GROUP1_DONE;
    data.yindao.yindao2 = 1;
    expect(currentGuide(data)?.group).toBe(2);
    expect(advanceGuideOnTimeResume(data)).toBe(false);
    expect(data.yindao.yindao2).toBe(1);
  });
});

describe("时间条点击判定：timeTogglePlan（第 59 批边界）", () => {
  it("组1 第13步：manual 暂停中与已解除都走 finish，且判定本身不改存档", () => {
    const data = marriageCandidateData();
    data.config.guideId = 13;
    expect(timeTogglePlan(data, true)).toBe("finish");
    expect(timeTogglePlan(data, false)).toBe("finish");
    expect(data.config.guideId).toBe(13);
  });
  it("组1 步 11/12（说明步，同为 time-toggle）：仍按 manual 走 resume/pause（不抢动作）", () => {
    const a = marriageCandidateData();
    a.config.guideId = 11;
    expect(timeTogglePlan(a, true)).toBe("resume");
    expect(timeTogglePlan(a, false)).toBe("pause");
    const b = marriageCandidateData();
    b.config.guideId = 12;
    expect(timeTogglePlan(b, true)).toBe("resume");
    expect(timeTogglePlan(b, false)).toBe("pause");
  });
  it("无引导（guideId 1000、六组均完成）：resume/pause 普通切换", () => {
    const data = marriageCandidateData();
    data.config.guideId = GUIDE_GROUP1_DONE;
    data.yindao.yindao2 = GUIDE_COMPLETE;
    data.yindao.yindao3 = GUIDE_COMPLETE;
    data.yindao.yindao4 = GUIDE_COMPLETE;
    data.yindao.yindao5 = GUIDE_COMPLETE;
    data.yindao.yindao6 = GUIDE_COMPLETE;
    expect(timeTogglePlan(data, true)).toBe("resume");
    expect(timeTogglePlan(data, false)).toBe("pause");
  });
  it("组1 第13步收口后（advanceGuideOnTimeResume 已置 1000）：判定回到 resume/pause，不重复 finish", () => {
    const data = marriageCandidateData();
    data.config.guideId = 13;
    expect(timeTogglePlan(data, false)).toBe("finish");
    expect(advanceGuideOnTimeResume(data)).toBe(true);
    expect(data.config.guideId).toBe(GUIDE_GROUP1_DONE);
    expect(timeTogglePlan(data, true)).toBe("resume");
    expect(timeTogglePlan(data, false)).toBe("pause");
  });
});

describe("引导是否停在时间条动作步：guideAwaitingTimeResume（第 60 批）", () => {
  it("组1 第13步才为 true；步 11/12、无引导、收口后均为 false", () => {
    const a = marriageCandidateData();
    a.config.guideId = 13;
    expect(guideAwaitingTimeResume(a)).toBe(true);
    const b = marriageCandidateData();
    b.config.guideId = 11;
    expect(guideAwaitingTimeResume(b)).toBe(false);
    const c = marriageCandidateData();
    c.config.guideId = 12;
    expect(guideAwaitingTimeResume(c)).toBe(false);
    const d = marriageCandidateData();
    d.config.guideId = GUIDE_GROUP1_DONE;
    d.yindao.yindao2 = GUIDE_COMPLETE;
    d.yindao.yindao3 = GUIDE_COMPLETE;
    d.yindao.yindao4 = GUIDE_COMPLETE;
    d.yindao.yindao5 = GUIDE_COMPLETE;
    d.yindao.yindao6 = GUIDE_COMPLETE;
    expect(guideAwaitingTimeResume(d)).toBe(false);
    const e = marriageCandidateData();
    e.config.guideId = 13;
    expect(advanceGuideOnTimeResume(e)).toBe(true);
    expect(guideAwaitingTimeResume(e)).toBe(false);
  });
});

describe("GuideLayer 渲染（SSR，无 document）", () => {
  const noop = (): void => undefined;

  it("无当前引导时不渲染任何节点", () => {
    const data = createDefaultSave(0);
    data.config.guideId = GUIDE_GROUP1_DONE;
    const html = renderToStaticMarkup(
      createElement(GuideLayer, { data, onPauseChange: noop, onAdvance: noop, onSkip: noop }),
    );
    expect(html).toBe("");
  });

  it("组1 第 1 步：遮罩＋居中气泡（无圈选）＋两个按钮", () => {
    const data = bareData();
    const html = renderToStaticMarkup(
      createElement(GuideLayer, { data, onPauseChange: noop, onAdvance: noop, onSkip: noop }),
    );
    expect(html).toContain('data-testid="guide-layer"');
    expect(html).toContain('data-guide-group="1"');
    expect(html).toContain('data-guide-step="1"');
    expect(html).toContain('data-testid="guide-mask"');
    expect(html).toContain("欢迎来到修仙世界");
    expect(html).toContain('data-testid="guide-next"');
    expect(html).toContain("下一步");
    expect(html).toContain('data-testid="guide-skip"');
    expect(html).toContain("跳过本组");
    // 没有 document：目标查不到 → 居中气泡，不渲染圈选。
    expect(html).not.toContain('data-testid="guide-ring"');
    expect(html).toContain("translate(-50%, -50%)");
  });

  it("有 target 但页面里没有该锚点时同样退化为居中气泡，不抛错", () => {
    const data = bareData();
    data.config.guideId = 2; // target=feature-gongfa
    const html = renderToStaticMarkup(
      createElement(GuideLayer, { data, onPauseChange: noop, onAdvance: noop, onSkip: noop }),
    );
    expect(html).toContain('data-guide-target="feature-gongfa"');
    expect(html).not.toContain('data-testid="guide-ring"');
    expect(html).toContain("第 2 / 13 步");
  });
});

/**
 * GUIDE_TARGETS 全表可命中：遍历六组步骤的所有非空 target，逐个在「锚点清单」里找。
 *
 * 锚点清单不靠 DOM（vitest 冻结 node 环境），而是把真实承载锚点的入口就地渲染成 HTML 再抽取
 * data-guide-id：
 * - 功能栏 5 个 feature-*：用三份真实注册表（cultivation/baowu/economy）驱动域内页签 DomainTabs；
 *   这同时验证 guideAnchors 的映射 key 与注册表 id 一致——key 一错，对应按钮就不会带锚点；
 * - 窗口内锚点：宝物/功法/仙峰/图腾/评价五窗 + 事件窗三种形态 + 时间条。
 * 有任何 target 找不到锚点，说明 GuideLayer 会退化成整屏遮罩（目标按钮点不到），用例即失败。
 */
describe("GUIDE_TARGETS 全表可命中（锚点清单）", () => {
  const deps = { config: defaultGameConfig, rng: createSeededRandom(20261214) };
  const REAL_WINDOWS = [...cultivationWindows, ...baowuWindows, ...economyWindows] as unknown as WindowDescriptor[];

  function ctxOf(data: SaveData, payload?: unknown) {
    return {
      data,
      mutate: (fn: () => void) => fn(),
      close: () => undefined,
      open: () => undefined,
      payload,
      refresh: () => undefined,
    } as never;
  }

  /** 从渲染结果里抽全部 data-guide-id 取值。 */
  function anchorsIn(html: string): string[] {
    return Array.from(html.matchAll(/data-guide-id="([^"]*)"/g)).map((m) => m[1] as string);
  }

  /** 域内页签：真实注册表 → DomainTabs → 锚点（feature-* 现在挂在域内页签上）。 */
  function featureTabAnchors(): string[] {
    const byId = new Map(REAL_WINDOWS.map((d) => [d.id, d]));
    const out: string[] = [];
    for (const def of [...DOMAINS, WELFARE_DOMAIN]) {
      const view = splitDomainTabs(resolveDomainEntries(def, byId, 100, defaultGameConfig));
      const html = renderToStaticMarkup(
        createElement(DomainTabs, {
          domainLabel: def.label,
          tabs: view.tabs.map((e) => ({ windowId: e.windowId, label: e.label, locked: e.locked, remain: e.remain, anchor: e.anchor })),
          currentId: view.tabs[0]?.windowId ?? "",
          next: view.next ? { label: view.next.label, remain: view.next.remain } : null,
          onSelect: () => undefined,
        }),
      );
      out.push(...anchorsIn(html));
    }
    return out;
  }

  /** 宝物窗：宝库有库存 + 存活成员，走非空分支（一键分配/关闭都在工具条上）。 */
  function baowuAnchors(): string[] {
    const data = createDefaultSave(0);
    data.baowuInfo.objs = { "1": { id: 1, num: 5, roleid: [] } };
    return anchorsIn(renderToStaticMarkup(createElement(BaowuWindowView, { ctx: ctxOf(data), deps })));
  }

  /** 功法窗：需要有功法池才会渲染成员选择位（gongfa-member-select）。 */
  function gongfaAnchors(): string[] {
    const data = createDefaultSave(0);
    data.jzttInfo.id = 201;
    data.jzttInfo.lv = 99;
    const row = (defaultGameConfig.rows("lz_gong") as Array<{ id: number; guard_id: number; type: number }>)
      .find((r) => Number(r.guard_id) === 201 && Number(r.type) === 3);
    const gongId = Number(row?.id);
    if (gongId > 0) data.gfInfo.objs[String(gongId)] = { id: gongId, lv: 1, num: [] };
    return anchorsIn(renderToStaticMarkup(createElement(GongfaWindow, { ctx: ctxOf(data) })));
  }

  function peakAnchors(): string[] {
    const data = createDefaultSave(0);
    return anchorsIn(renderToStaticMarkup(createElement(PeakWindow, { ctx: ctxOf(data) })));
  }

  function totemAnchors(): string[] {
    const data = createDefaultSave(0);
    data.jzttInfo.id = 201;
    data.jzttInfo.qwTime = 0;
    addProp(data, 4101, 2);
    return anchorsIn(renderToStaticMarkup(createElement(TotemWindowView, { ctx: ctxOf(data), deps })));
  }

  function prestigeAnchors(): string[] {
    const data = createDefaultSave(0);
    return anchorsIn(renderToStaticMarkup(createElement(PrestigeWindowView, { ctx: ctxOf(data), deps })));
  }

  /** 事件窗：缘分第一步 / 婚礼步 / 孕育(type=3)，三种形态各给一批锚点。 */
  function eventAnchors(): string[] {
    const data = createDefaultSave(0);
    // 选项 id 用领域真实取值（meet:* / wed:3 / child:refresh）：锚点已下移到具体选项按钮，
    // 容器不再带 data-guide-id，虚构 id 的包自然拿不到锚点（这正是修法要的效果）。
    const packet = (type: number, stage: string, options: Array<{ id: string; label: string }>): EventPacket => ({
      type,
      roleIds: [],
      payload: {
        title: "事件",
        body: "事件正文。",
        requiresPlayerChoice: true,
        options,
        details: { stage },
      },
    } as unknown as EventPacket);
    const packets = [
      packet(1, "meet", [{ id: "meet:1", label: "上前结识" }, { id: "meet:2", label: "含糊应对" }, { id: "meet:reroll", label: "换一段缘分" }]),
      packet(1, "wedding", [{ id: "wed:3", label: "大宴宾朋（引导期本次免费，0 仙晶）" }]),
      packet(3, "birth", [{ id: "child:confirm", label: "顺其自然，孕育此子" }, { id: "child:refresh", label: "祈求更好的根基（本次免费，0 神源）" }]),
    ];
    return packets.flatMap((p) =>
      anchorsIn(renderToStaticMarkup(createElement(EventPopupView, { ctx: ctxOf(data, p) }))),
    );
  }

  /**
   * 外壳关闭钮锚点（UI/UX 改造）：标题条与关闭钮改由 WindowLayer 统一渲染，窗口内容不再画关闭钮，
   * 关闭类 target（gongfa-close / xianfeng-close / baowu-assign-close / totem-close / prestige-close /
   * marriage-close / linggen-close）由外壳关闭钮承载，这里把外壳渲染出来的锚点并入清单。
   */
  function shellCloseAnchors(): string[] {
    const data = createDefaultSave(0);
    const eventWindow: WindowDescriptor = {
      id: "events.popup",
      title: "事件",
      layer: "popup",
      render: () => createElement("div"),
    };
    const descriptors: WindowDescriptor[] = [...REAL_WINDOWS, eventWindow];
    const byId = new Map(descriptors.map((d) => [d.id, d]));
    const packets = [
      { type: 1, payload: { details: { stage: "wedding" } } },
      { type: 3, payload: { details: { stage: "birth" } } },
    ];
    const stack = [
      ...REAL_WINDOWS.map((d, i) => ({ instanceId: i + 1, descriptorId: d.id, payload: undefined })),
      ...packets.map((p, i) => ({ instanceId: 100 + i, descriptorId: "events.popup", payload: p })),
    ];
    return anchorsIn(
      renderToStaticMarkup(
        createElement(WindowLayer, {
          stack,
          descriptorsById: byId,
          ctxFor: (inst: { payload?: unknown }) => ctxOf(data, inst.payload),
        }),
      ),
    );
  }

  function timeAnchors(): string[] {
    const html = renderToStaticMarkup(
      createElement(TimeControls, {
        date: { year: 2, month: 3, day: 4 },
        manualPaused: false,
        accelerated: false,
        accelRemainingMs: 0,
        sec: 1000,
        onTogglePause: () => undefined,
        onAccelerateOpen: () => undefined,
      }),
    );
    return anchorsIn(html);
  }

  const INVENTORY = new Set<string>([
    ...featureTabAnchors(),
    ...baowuAnchors(),
    ...gongfaAnchors(),
    ...peakAnchors(),
    ...totemAnchors(),
    ...prestigeAnchors(),
    ...eventAnchors(),
    ...shellCloseAnchors(),
    ...timeAnchors(),
  ]);

  it("guideAnchors 映射表的 key 都是真实注册表 id（key 写错＝按钮永远不会带锚点）", () => {
    const realIds = new Set(REAL_WINDOWS.map((d) => d.id));
    expect(GUIDE_ANCHOR_PAIRS.length).toBe(5);
    for (const [windowId, anchor] of GUIDE_ANCHOR_PAIRS) {
      expect(realIds.has(windowId)).toBe(true);
      expect(INVENTORY.has(anchor)).toBe(true);
    }
  });

  it("此前 0 命中的三处 target 现在都能命中锚点", () => {
    // baowu-assign-close：宝物窗「关闭」（此前没有 data-guide-id → 组3 第3步整屏遮罩挡住关闭钮）
    expect(INVENTORY.has("baowu-assign-close")).toBe(true);
    // feature-baowu / feature-totem：功能栏宝物、图腾入口
    expect(INVENTORY.has("feature-baowu")).toBe(true);
    expect(INVENTORY.has("feature-totem")).toBe(true);
    // 对照组：一直正常的两个 feature-* 也必须在清单里（防止修法只对个别入口生效）
    expect(INVENTORY.has("feature-gongfa")).toBe(true);
    expect(INVENTORY.has("feature-xianfeng")).toBe(true);
  });

  it("GUIDE_TARGETS 全表（非 null）逐个都能在锚点清单里找到", () => {
    const allTargets = new Set<string>(GUIDE_TARGETS);
    for (const group of [1, 2, 3, 4, 5, 6] as const) {
      for (const step of GUIDE_STEPS[group]) {
        if (step.target === null) continue;
        allTargets.add(step.target);
        const hit = INVENTORY.has(step.target);
        // 失败信息带上组/步，便于定位是哪一步的锚点丢了
        expect(hit, "组" + group + " 第" + step.step + "步 target=" + step.target + " 没有锚点").toBe(true);
      }
    }
    // 顺带锁住「步骤表里的 target 集合」与 GUIDE_TARGETS 导出一致，避免导出漏项
    expect(GUIDE_TARGETS.length).toBe(allTargets.size);
  });
});

/**
 * 动作步收口（本批缺陷修复）：玩家点目标按钮完成动作后由宿主调 advanceGuideOnAction 推进，
 * 与「关窗即继续」互补。以下每组数据只让被测那一组成为 currentGuide（其余组的目标窗不在 ctx 里）。
 */
describe("动作步收口：advanceGuideOnAction", () => {
  const fate = { openWindowIds: ["events.popup"], eventTypes: [1] as number[] };
  const birth = { openWindowIds: ["events.popup"], eventTypes: [3] as number[] };
  const baowuCtx = { openWindowIds: ["baowu.baowu"], eventTypes: [] as number[] };
  const totemCtx = { openWindowIds: ["economy.totem"], eventTypes: [] as number[] };
  const prestigeCtx = { openWindowIds: ["economy.prestige"], eventTypes: [] as number[] };

  /** 组5：库房有 type=1 奇物，图腾窗打开。 */
  function totemData(): SaveData {
    const data = marriageCandidateData();
    data.kfInfo.objs = { "4101": { id: 4101, num: 1 } };
    return data;
  }

  /** 组6：声势达下一阶门槛，评价窗打开。 */
  function prestigeData(): SaveData {
    const data = marriageCandidateData();
    data.shijiaInfo.titId = 1;
    data.shijiaInfo.impetus = 60;
    return data;
  }

  it("组2 第2步（marriage-hold）婚礼档完成 → yindao2 从 2 变 3，返回 true", () => {
    const data = marriageCandidateData();
    data.yindao.yindao2 = 2;
    expect(currentGuide(data, fate)?.target).toBe("marriage-hold");
    const hit = advanceGuideOnAction(data, { windowId: "events.popup", eventType: 1, anchors: ["marriage-hold"] }, fate);
    expect(hit).toBe(true);
    expect(data.yindao.yindao2).toBe(3);
    // 第 3 步是收尾步（marriage-close），锚点落在关闭钮上
    expect(currentGuide(data, fate)?.target).toBe("marriage-close");
  });

  it("组4 第1步（linggen-strengthen）祈求根基完成 → yindao4 从 1 变 2", () => {
    const data = marriageCandidateData();
    data.yindao.yindao4 = 1;
    expect(currentGuide(data, birth)?.target).toBe("linggen-strengthen");
    expect(advanceGuideOnAction(data, { windowId: "events.popup", eventType: 3, anchors: ["linggen-strengthen"] }, birth)).toBe(true);
    expect(data.yindao.yindao4).toBe(2);
    expect(currentGuide(data, birth)?.target).toBe("linggen-close");
  });

  it("组2 第1步收到 marriage-hold（第1步 target 是 event-marriage-choice）→ 不推进，返回 false", () => {
    const data = marriageCandidateData();
    data.yindao.yindao2 = 1;
    expect(currentGuide(data, fate)?.target).toBe("event-marriage-choice");
    expect(advanceGuideOnAction(data, { windowId: "events.popup", eventType: 1, anchors: ["marriage-hold"] }, fate)).toBe(false);
    expect(data.yindao.yindao2).toBe(1);
  });

  it("组2 第1步（event-marriage-choice）收到缘分选项信号 → yindao2 从 1 变 2，当前步变 marriage-hold", () => {
    const data = marriageCandidateData();
    data.yindao.yindao2 = 1;
    // 信号与事件窗同源：从真实 meet 包算出的动作锚点（而不是手填字面量），反例删 meet 分支时这里会红
    const meet = {
      type: 1,
      roleIds: [],
      payload: {
        title: "缘分",
        body: "偶遇。",
        requiresPlayerChoice: true,
        options: [
          { id: "meet:1", label: "上前结识" },
          { id: "meet:2", label: "含糊应对" },
          { id: "meet:reroll", label: "换一段缘分" },
        ],
        details: { stage: "meet", correct: 2 },
      },
    } as unknown as EventPacket;
    const anchors = guideActionAnchorsOf(meet);
    expect(anchors).toEqual(["event-marriage-choice"]);
    expect(currentGuide(data, fate)?.target).toBe("event-marriage-choice");
    expect(advanceGuideOnAction(data, { windowId: "events.popup", eventType: 1, anchors }, fate)).toBe(true);
    expect(data.yindao.yindao2).toBe(2);
    expect(currentGuide(data, fate)?.target).toBe("marriage-hold");
  });

  it("窗口不符（组4 显示中收到 economy.totem）→ 不推进，返回 false", () => {
    const data = marriageCandidateData();
    data.yindao.yindao4 = 1;
    expect(currentGuide(data, birth)?.group).toBe(4);
    expect(advanceGuideOnAction(data, { windowId: "economy.totem", anchors: ["linggen-strengthen"] }, birth)).toBe(false);
    expect(data.yindao.yindao4).toBe(1);
  });

  it("eventType 不符（组4 要求 3，收到 1）→ 不推进，防组2/组4 共用 events.popup 串组", () => {
    const data = marriageCandidateData();
    data.yindao.yindao4 = 1;
    expect(currentGuide(data, birth)?.group).toBe(4);
    expect(advanceGuideOnAction(data, { windowId: "events.popup", eventType: 1, anchors: ["linggen-strengthen"] }, birth)).toBe(false);
    expect(data.yindao.yindao4).toBe(1);
  });

  it("幂等：同一 signal 连发两次，第二次返回 false 且不再跳步", () => {
    const data = marriageCandidateData();
    data.yindao.yindao2 = 2;
    const signal = { windowId: "events.popup", eventType: 1, anchors: ["marriage-hold"] };
    expect(advanceGuideOnAction(data, signal, fate)).toBe(true);
    expect(data.yindao.yindao2).toBe(3);
    // 第 2 次时当前步已是 marriage-close（不在 anchors 里），天然 no-op
    expect(advanceGuideOnAction(data, signal, fate)).toBe(false);
    expect(data.yindao.yindao2).toBe(3);
  });

  it("组5 第2步同锚点连推：一次奇物祭从 2 直接把第3步一并走完，停在 4", () => {
    const data = totemData();
    data.yindao.yindao5 = 2;
    expect(currentGuide(data, totemCtx)?.target).toBe("totem-qiwu-sacrifice");
    expect(advanceGuideOnAction(data, { windowId: "economy.totem", anchors: ["totem-qiwu-sacrifice"] }, totemCtx)).toBe(true);
    expect(data.yindao.yindao5).toBe(4);
    expect(currentGuide(data, totemCtx)?.target).toBe("totem-close");
  });

  it("组3 第2步（baowu-auto-assign）一键分配完成 → yindao3 从 2 变 3", () => {
    const data = marriageCandidateData();
    data.baowuInfo.objs = { "1": { id: 1, num: 5, roleid: [] } };
    data.yindao.yindao3 = 2;
    expect(currentGuide(data, baowuCtx)?.target).toBe("baowu-auto-assign");
    expect(advanceGuideOnAction(data, { windowId: "baowu.baowu", anchors: ["baowu-auto-assign"] }, baowuCtx)).toBe(true);
    expect(data.yindao.yindao3).toBe(3);
  });

  it("组3/5/6 第1步点被圈选的域内页签 → 经动作信号收口到第 2 步", () => {
    // 页签锚点口径：域内页签 data-guide-id = guideAnchorForWindow(windowId)，不是 "feature-" + windowId（会拼出 feature-baowu.baowu）
    expect(guideAnchorForWindow("baowu.baowu")).toBe("feature-baowu");
    expect(guideAnchorForWindow("economy.totem")).toBe("feature-totem");
    expect(guideAnchorForWindow("economy.prestige")).toBe("feature-prestige");
    // 组3：已选中宝物页签 feature-baowu → 点页签即完成第1步，推进到 baowu-auto-assign
    const baowu = marriageCandidateData();
    baowu.baowuInfo.objs = { "1": { id: 1, num: 5, roleid: [] } };
    baowu.yindao.yindao3 = 1;
    expect(currentGuide(baowu, baowuCtx)?.target).toBe("feature-baowu");
    expect(advanceGuideOnAction(baowu, { windowId: "baowu.baowu", anchors: ["feature-baowu"] }, baowuCtx)).toBe(true);
    expect(baowu.yindao.yindao3).toBe(2);
    expect(currentGuide(baowu, baowuCtx)?.target).toBe("baowu-auto-assign");

    // 组5：已选中图腾页签 feature-totem → 推进到 totem-qiwu-sacrifice
    const totem = totemData();
    totem.yindao.yindao5 = 1;
    expect(currentGuide(totem, totemCtx)?.target).toBe("feature-totem");
    expect(advanceGuideOnAction(totem, { windowId: "economy.totem", anchors: ["feature-totem"] }, totemCtx)).toBe(true);
    expect(totem.yindao.yindao5).toBe(2);
    expect(currentGuide(totem, totemCtx)?.target).toBe("totem-qiwu-sacrifice");

    // 组6：已选中评价页签 feature-prestige → 推进到 prestige-promote
    const prestige = prestigeData();
    prestige.yindao.yindao6 = 1;
    expect(currentGuide(prestige, prestigeCtx)?.target).toBe("feature-prestige");
    expect(advanceGuideOnAction(prestige, { windowId: "economy.prestige", anchors: ["feature-prestige"] }, prestigeCtx)).toBe(true);
    expect(prestige.yindao.yindao6).toBe(2);
    expect(currentGuide(prestige, prestigeCtx)?.target).toBe("prestige-promote");

    // 组1 门控：点页签仍走「下一步」，动作信号不推进
    const g1 = marriageCandidateData();
    g1.config.guideId = 2;
    expect(advanceGuideOnAction(g1, { windowId: "cultivation.gongfa", anchors: ["feature-gongfa"] })).toBe(false);
    expect(g1.config.guideId).toBe(2);
  });

  it("组6 第2步升阶推进到第3步（prestige-close），再关评价窗置 99", () => {
    const data = prestigeData();
    data.yindao.yindao6 = 2;
    expect(currentGuide(data, prestigeCtx)?.target).toBe("prestige-promote");
    expect(advanceGuideOnAction(data, { windowId: "economy.prestige", anchors: ["prestige-promote"] }, prestigeCtx)).toBe(true);
    expect(data.yindao.yindao6).toBe(3);
    expect(currentGuide(data, prestigeCtx)?.target).toBe("prestige-close");
    expect(advanceGuideOnWindowClose(data, "economy.prestige", prestigeCtx)).toBe(true);
    expect(data.yindao.yindao6).toBe(GUIDE_COMPLETE);
  });

  it("组1 显示中收到任何动作信号 → no-op（组1 走「下一步」）", () => {
    const data = marriageCandidateData();
    data.config.guideId = 5;
    expect(currentGuide(data, fate)?.group).toBe(1);
    expect(advanceGuideOnAction(data, { windowId: "events.popup", eventType: 1, anchors: ["marriage-hold", "linggen-strengthen"] }, fate)).toBe(false);
    expect(data.config.guideId).toBe(5);
  });

  it("完整链·组5：1 →（下一步）2 →（奇物祭动作）4 →（关窗）99", () => {
    const data = totemData();
    data.yindao.yindao5 = 1;
    expect(currentGuide(data, totemCtx)?.target).toBe("feature-totem");
    advanceCurrentGuide(data, totemCtx); // 第1步是功能栏入口，玩家点「下一步」
    expect(data.yindao.yindao5).toBe(2);
    expect(advanceGuideOnAction(data, { windowId: "economy.totem", anchors: ["totem-qiwu-sacrifice"] }, totemCtx)).toBe(true);
    expect(data.yindao.yindao5).toBe(4);
    expect(advanceGuideOnWindowClose(data, "economy.totem", totemCtx)).toBe(true);
    expect(data.yindao.yindao5).toBe(GUIDE_COMPLETE);
    // 收尾后同一动作信号不再推进（幂等）
    expect(advanceGuideOnAction(data, { windowId: "economy.totem", anchors: ["totem-qiwu-sacrifice"] }, totemCtx)).toBe(false);
  });

  it("完整链·组6：1 →（下一步）2 →（升阶动作）3 →（关窗）99", () => {
    const data = prestigeData();
    data.yindao.yindao6 = 1;
    expect(currentGuide(data, prestigeCtx)?.target).toBe("feature-prestige");
    advanceCurrentGuide(data, prestigeCtx);
    expect(data.yindao.yindao6).toBe(2);
    expect(advanceGuideOnAction(data, { windowId: "economy.prestige", anchors: ["prestige-promote"] }, prestigeCtx)).toBe(true);
    expect(data.yindao.yindao6).toBe(3);
    expect(advanceGuideOnWindowClose(data, "economy.prestige", prestigeCtx)).toBe(true);
    expect(data.yindao.yindao6).toBe(GUIDE_COMPLETE);
  });
});

/**
 * 锚点归属：动作锚点必须挂在「具体选项按钮」上（而不是选项容器），且同锚点只出现一次。
 * 结算后该选项消失 → 锚点随之消失 → GuideLayer 退化为居中气泡（不遮结果、不框残留选项）。
 */
describe("EventWindow 动作锚点归属（SSR）", () => {
  const noop = (): void => undefined;
  function ctxOf(data: SaveData, payload?: unknown) {
    return { data, mutate: (fn: () => void) => fn(), close: noop, open: noop, payload, refresh: noop } as never;
  }
  function anchorsIn(html: string): string[] {
    return Array.from(html.matchAll(/data-guide-id="([^"]*)"/g)).map((m) => m[1] as string);
  }
  /**
   * 取挂指定锚点的整枚 `<button>…</button>`。
   * V2 抉择卡内部有印章序号 / 文案 / 箭头 / 语义标签等子节点，不能再按「锚点紧贴文案」断言，
   * 但「锚点必须落在具体选项按钮上」这条业务口径不变。
   */
  function buttonWithAnchor(html: string, anchor: string): string {
    const m = html.match(new RegExp("<button[^>]*data-guide-id=\"" + anchor + "\"[^>]*>[\\s\\S]*?</button>"));
    return m ? m[0] : "";
  }
  function packetOf(type: number, stage: string, options: Array<{ id: string; label: string }>): EventPacket {
    return {
      type,
      roleIds: [],
      payload: { title: "事件", body: "事件正文。", requiresPlayerChoice: true, options, details: { stage } },
    } as unknown as EventPacket;
  }

  const wedding = packetOf(1, "wedding", [
    { id: "wed:1", label: "依礼成婚（普通排场，耗灵石）" },
    { id: "wed:2", label: "不设排场，婚事作罢" },
    { id: "wed:3", label: "大宴宾朋（引导期本次免费，0 仙晶）" },
  ]);

  it("婚礼包：marriage-hold 挂在「大宴宾朋」选项按钮上，且全页只出现 1 次", () => {
    const html = renderToStaticMarkup(createElement(EventPopupView, { ctx: ctxOf(createDefaultSave(0), wedding) }));
    const anchors = anchorsIn(html);
    expect(anchors.filter((a) => a === "marriage-hold")).toHaveLength(1);
    // 锚点挂在大宴档那一枚选项按钮上（同一 <button> 内），不是挂在选项容器 div 上
    const held = buttonWithAnchor(html, "marriage-hold");
    expect(held).toContain('data-testid="event-option-wed:3"');
    expect(held).toContain("大宴宾朋（引导期本次免费，0 仙晶）");
    // 关闭锚点 marriage-close 已由外壳关闭钮承载（guide/closeAnchors.ts），正文不再渲染关闭钮。
    expect(html).not.toContain('data-guide-id="marriage-close"');
    // 选项容器不再带锚点
    expect(html).not.toContain('class="wx-bat-event-options" data-guide-id');
    expect(guideActionAnchorsOf(wedding)).toEqual(["marriage-hold"]);
    // 只有大宴档算动作选项
    expect(guideOptionAnchorOf(wedding, "wed:3")).toBe("marriage-hold");
    expect(guideOptionAnchorOf(wedding, "wed:1")).toBeUndefined();
    expect(guideOptionAnchorOf(wedding, "wed:2")).toBeUndefined();
  });

  it("缘分相遇包：event-marriage-choice 落在「正确答案」选项上，且只出现 1 次", () => {
    const meet = {
      type: 1,
      roleIds: [],
      payload: {
        title: "缘分",
        body: "偶遇。",
        requiresPlayerChoice: true,
        options: [
          { id: "meet:1", label: "上前结识" },
          { id: "meet:2", label: "含糊应对" },
          { id: "meet:reroll", label: "换一段缘分" },
        ],
        details: { stage: "meet", correct: 2 },
      },
    } as unknown as EventPacket;
    const html = renderToStaticMarkup(createElement(EventPopupView, { ctx: ctxOf(createDefaultSave(0), meet) }));
    expect(anchorsIn(html).filter((a) => a === "event-marriage-choice")).toHaveLength(1);
    // correct=2 → 圈「含糊应对」这一档，而不是列表第一个
    const picked = buttonWithAnchor(html, "event-marriage-choice");
    expect(picked).toContain('data-testid="event-option-meet:2"');
    expect(picked).toContain("含糊应对");
    expect(guideOptionAnchorOf(meet, "meet:2")).toBe("event-marriage-choice");
    expect(guideOptionAnchorOf(meet, "meet:1")).toBeUndefined();
    // 动作信号与圈选同源：带可圈「正确」选项的相遇包 → 发 event-marriage-choice
    expect(guideActionAnchorsOf(meet)).toEqual(["event-marriage-choice"]);
    // 只有 meet:reroll 一个选项（没有可圈选项）→ 不发信号
    const rerollOnly = {
      ...meet,
      payload: { ...meet.payload, options: [{ id: "meet:reroll", label: "换一段缘分" }] },
    } as unknown as EventPacket;
    expect(guideActionAnchorsOf(rerollOnly)).toEqual([]);
  });

  it("孕育包：linggen-strengthen 挂在刷新选项上，且全页只出现 1 次", () => {
    const conceive = packetOf(3, "birth", [
      { id: "child:confirm", label: "顺其自然，孕育此子" },
      { id: "child:refresh", label: "祈求更好的根基（本次免费，0 神源）" },
      { id: "child:decline", label: "此事暂缓" },
    ]);
    const html = renderToStaticMarkup(createElement(EventPopupView, { ctx: ctxOf(createDefaultSave(0), conceive) }));
    const anchors = anchorsIn(html);
    expect(anchors.filter((a) => a === "linggen-strengthen")).toHaveLength(1);
    const refresh = buttonWithAnchor(html, "linggen-strengthen");
    expect(refresh).toContain('data-testid="event-option-child:refresh"');
    expect(refresh).toContain("祈求更好的根基（本次免费，0 神源）");
    // 关闭锚点 linggen-close 已由外壳关闭钮承载（guide/closeAnchors.ts），正文不再渲染关闭钮。
    expect(html).not.toContain('data-guide-id="linggen-close"');
    expect(guideActionAnchorsOf(conceive)).toEqual(["linggen-strengthen"]);
  });

  it("结算后的孕育包（刷新选项已消失）该锚点不再出现，判定信号也变空", () => {
    const settled = packetOf(3, "birth", [
      { id: "child:confirm", label: "顺其自然，孕育此子" },
      { id: "child:decline", label: "此事暂缓" },
    ]);
    const html = renderToStaticMarkup(createElement(EventPopupView, { ctx: ctxOf(createDefaultSave(0), settled) }));
    expect(html).not.toContain("linggen-strengthen");
    expect(guideActionAnchorsOf(settled)).toEqual([]);
    expect(guideOptionAnchorOf(settled, "child:confirm")).toBeUndefined();
  });
});

/**
 * 引导圈选遮挡判定（P3 返工：组5 第1步的高亮环画进了已打开的目标窗里）
 *
 * node 环境没有 document / Element，所以把「目标是否可见」抽成纯函数 isGuideTargetVisible(el, hit)：
 * 传进两个「只实现 contains 的假节点」即可断言四种命中关系，measureGuideTarget 走的正是这一判据。
 */
describe("引导圈选遮挡判定：命中自身/祖先/后代才算可见", () => {
  /** 假节点：只有 contains 语义（真实 Element.contains 的等价物）。 */
  function fakeNode(containsOf: (n: unknown) => boolean = () => false): Element {
    return { contains: containsOf } as unknown as Element;
  }

  it("命中目标自己 → 可见（关闭钮就长在目标窗里，elementFromPoint 命中的是它本身）", () => {
    const el = fakeNode();
    expect(isGuideTargetVisible(el, el)).toBe(true);
  });

  it("命中目标的后代 → 可见（中心点落在按钮文字/子节点上）", () => {
    const child = fakeNode();
    const el = fakeNode((n) => n === child);
    expect(isGuideTargetVisible(el, child)).toBe(true);
  });

  it("命中的是目标的祖先 → 可见（命中了包住目标的容器）", () => {
    const el = fakeNode();
    const ancestor = fakeNode((n) => n === el);
    expect(isGuideTargetVisible(el, ancestor)).toBe(true);
  });

  it("命中无关元素 → 不可见（目标被目标窗/事件弹窗盖住）", () => {
    const el = fakeNode();
    const cover = fakeNode();
    expect(isGuideTargetVisible(el, cover)).toBe(false);
  });

  it("取不到命中（无 elementFromPoint / SSR）→ 保守判可见，不改变无 DOM 行为", () => {
    expect(isGuideTargetVisible(fakeNode(), null)).toBe(true);
  });

  it("连目标元素都没有 → 不可见", () => {
    expect(isGuideTargetVisible(null, fakeNode())).toBe(false);
    expect(isGuideTargetVisible(null, null)).toBe(false);
  });
});

/**
 * 事件选项按钮（长文案溢出按钮底色）的 CSS 不变量
 *
 * 修法落在样式层：.wx-bat-event-choice（V2 水墨抉择卡）必须「高度自适应（height:auto + min-height）+
 * 顶部对齐 + 允许任意断词 + 上下内边距足以让出描边带」，不能出现固定 height。
 * 断言读的是真实 CSS 文本（与 battlePresentation.test.ts 的既有写法同口径）。
 */
describe("事件选项按钮：长文案换行时高度自适应、不压边框（CSS 不变量）", () => {
  const BAT_CSS = readFileSync(new URL("../../src/ui/styles/win-battle.css", import.meta.url), "utf8");
  const noop = (): void => undefined;

  /** 与上一个 describe 同口径的窗口上下文／事件包构造（本块独立，不跨 describe 借 helper）。 */
  function ctxOf(data: SaveData, payload?: unknown) {
    return { data, mutate: (fn: () => void) => fn(), close: noop, open: noop, payload, refresh: noop } as never;
  }
  function packetOf(type: number, stage: string, options: Array<{ id: string; label: string }>): EventPacket {
    return {
      type,
      roleIds: [],
      payload: { title: "事件", body: "事件正文。", requiresPlayerChoice: true, options, details: { stage } },
    } as unknown as EventPacket;
  }

  function ruleBody(css: string, selector: string): string {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const m = css.match(new RegExp(escaped + "\\s*\\{([^}]*)\\}"));
    return m ? m[1] : "";
  }

  const option = ruleBody(BAT_CSS, ".wx-bat-event-choice");

  it("规则存在，且没有固定 height（只有 height:auto）", () => {
    expect(option).not.toBe("");
    expect(option).toMatch(/(^|[;\s])height:\s*auto/);
    expect(option).not.toMatch(/(^|[;\s])height:\s*\d/);
  });

  it("用 min-height 保底触控高度，而不是写死高度", () => {
    expect(option).toMatch(/min-height:\s*(var\(--wx-touch\)|4[4-9]px|[5-9]\d px)/);
  });

  it("多行文案从顶部往下长，不居中溢出（align-items:flex-start）", () => {
    expect(option).toMatch(/align-items:\s*flex-start/);
  });

  it("允许换行与任意断词，不靠缩字号/截断规避", () => {
    expect(option).toMatch(/white-space:\s*normal/);
    expect(option).toMatch(/word-break:\s*break-word/);
    expect(option).not.toMatch(/text-overflow:\s*ellipsis/);
    expect(option).not.toMatch(/font-size:\s*/);
  });

  it("上下内边距 ≥12px：长文案换行后底边不贴描边带", () => {
    const m = option.match(/padding:\s*(\d+)px\s+(\d+)px/);
    expect(m).not.toBeNull();
    expect(Number(m && m[1])).toBeGreaterThanOrEqual(12);
    expect(Number(m && m[2])).toBeGreaterThanOrEqual(12);
  });

  it("SSR：事件选项按钮确实带这个类名（CSS 落在真实元素上，不是空规则）", () => {
    const wedding = packetOf(1, "wed", [
      { id: "wed:1", label: "依礼成婚" },
      { id: "wed:2", label: "大宴宾朋（引导期本次免费，0 仙晶）：无需花费 — 声势 +30" },
    ]);
    const html = renderToStaticMarkup(createElement(EventPopupView, { ctx: ctxOf(createDefaultSave(0), wedding) }));
    expect(html).toMatch(/class="wx-bat-event-choice[^"]*"/);
    // 选项按钮不写内联 height（高度由 CSS 的 auto + min-height 决定）
    const optionTag = html.match(/<button[^>]*wx-bat-event-choice[^>]*>/);
    expect(optionTag).not.toBeNull();
    expect(String(optionTag && optionTag[0])).not.toMatch(/style="[^"]*height/);
  });
});
