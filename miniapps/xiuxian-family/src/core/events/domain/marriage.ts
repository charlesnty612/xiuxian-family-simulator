/**
 * 婚育血脉领域事件（P1-第二批接口与边界 §3 的接入文件）：type 1 缘分、type 3 生育（含出生公告）、
 * type 12 增进感情。导出统一形状的 domain 常量，由集成层调用 registerDomainEvents 登记。
 *
 * 事件流程（与 WTufashijian1/2/16/17、6、7、32/33 的五段一一对应）：
 * - 1 缘分：相遇（成婚／换一位／婉拒）→ 婚礼三档（普通／不办／盛大）→ 末步结算。
 *   中间两步不写盘：配偶参数与相遇内容都放在 payload.details 里随包传递。
 * - 3 生育：孕育窗（确认／付 10 神源刷新一次／放弃）→ 确认即建胚胎（末步落盘）。
 *   刷新只给一次：原文刷新成功后 lay/btn_4.active=!1（按钮消失）；感情「换一批」则重绘整窗、可反复。
 *   ctx.bornIds 非空时改出「出生公告」自动型包（无选项，展示父母与新生儿，并补父母 sp10 生平）。
 * - 12 增进感情：抽三项相处之道（接受／付 25 仙晶换一批／婉拒）→ 接受即双方 checkUpExp（末步落盘）。
 *
 * 文案自撰平替：结构与数值取表，句子不整段照搬原作窗口长句。
 * 本文件只编排事件包与选项，数值一律调 ../../marriage.js 的纯函数（其内部复用 P0 settlement/roster）。
 */
import { checkConst, getRole1, useConst } from "../../settlement.js";
import {
  EMOTION_REFRESH_COST,
  applyEmotion,
  birthAnnounce,
  childIntervalsFor,
  conceiveChild,
  conceiveRefreshCost,
  guideWeddingFree,
  drawEmotionItems,
  emotionGate,
  fertilityGate,
  formatEncounter,
  pickEncounter,
  refreshChildIntervals,
  rollBodyCandidates,
  rollSpouse,
  settleWedding,
  weddingTiers,
  yuanfenGate,
  yuanfenRerollCost,
  type CoupleRef,
  type EmotionItem,
  type EncounterRow,
  type SpouseSpec,
} from "../../marriage.js";
import type { RoleInfo1Row, SaveData } from "../../types.js";
import type {
  DomainApplier, EventContext, EventHandler, EventOption, EventPacket, EventPayload, EventResourceCost,
} from "../types.js";

/** 领域结算器形状由 ../types.js 统一导出（DomainApplier）；本地不再重复定义。 */
export type { DomainApplier };

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}
function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}
function roleNameOf(data: SaveData, id: number): string {
  const r = getRole1(data, id);
  return r ? str(r.xing) + str(r.ming) || "#" + id : "#" + id;
}
function specName(s: { xing: string; ming: string } | undefined): string {
  return s ? s.xing + s.ming : "有缘人";
}
function cost(type: number, amount: number, label: string): EventResourceCost {
  return { type, amount, label };
}
function detailsOf(packet: EventPacket): Record<string, unknown> {
  return (packet.payload?.details ?? {}) as Record<string, unknown>;
}
// ===================== 1 缘分 =====================

const TIER_LABEL: Record<number, string> = {
  1: "依礼成婚（普通排场，耗灵石）",
  2: "不设排场，婚事作罢",
  3: "大宴宾朋（盛大排场，耗仙晶）",
};

/** 相遇包（第一步）：只产出包与选项，不写盘。 */
function encounterPacket(ctx: EventContext, target: RoleInfo1Row, spouse: SpouseSpec, enc: EncounterRow, rerolls: number): EventPacket {
  const self = roleNameOf(ctx.data, target.id);
  const other = specName(spouse);
  // 第 14 轮：换人明码标价——本次相遇首次免费，之后每次 10 仙晶（单源 helper，结算同口径）。
  const rerollFee = yuanfenRerollCost(rerolls);
  const canReroll = rerollFee <= 0 || checkConst(ctx.data, [2, rerollFee]);
  const options: EventOption[] = [
    { id: "meet:1", label: formatEncounter(enc.choice1, self, other), applySpec: { choice: 1 } },
    { id: "meet:2", label: formatEncounter(enc.choice2, self, other), applySpec: { choice: 2 } },
    // 原文第三个按钮为「换一段缘分」；单机无广告，按同池重掷实现（见 marriage.ts 头注兜底 1）。
    {
      id: "meet:reroll",
      label: formatEncounter(enc.choiceAd, self, other),
      detail: rerollFee > 0 ? "需 " + rerollFee + " 仙晶" : "首次换人免费",
      cost: rerollFee > 0 ? [cost(2, rerollFee, "仙晶")] : [],
      disabled: !canReroll,
      disabledReason: canReroll ? undefined : "仙晶不足",
      applySpec: { reroll: true },
    },
  ];
  const payload: EventPayload = {
    title: "缘分",
    body: formatEncounter(enc.event, self, other),
    requiresPlayerChoice: true,
    options,
    successText: "缘起缘落，只在一念之间。",
    failureText: "这一段相遇，终究只是过客。",
    details: {
      stage: "meet",
      roleId: target.id,
      encounterId: enc.id,
      correct: enc.correct,
      answers: [enc.answer1, enc.answer2],
      spouse,
      dxId: spouse.dxId,
      dxRoll: spouse.dxRoll,
      rerolls,
    },
  };
  return { type: 1, roleIds: [target.id], payload };
}

/** 婚礼包（第二步）：三档价目走 P0 weddingQuote + lz_nuptial，仍不写盘。 */
function weddingPacket(ctx: EventContext, target: RoleInfo1Row, spouse: SpouseSpec): EventPacket {
  const tiers = weddingTiers(ctx.deps, target, spouse);
  const self = roleNameOf(ctx.data, target.id);
  const other = specName(spouse);
  // 原文 WTufashijian2 的 yindao2<=2 分支：接管 btn_3 走 useConst([2,0]) 强制免费盛大婚礼，btn_1/btn_2 隐藏。
  // 因此引导期只产出盛大档一个选项（0 仙晶、无需资源校验），不是「三档里挑一档免费」。
  const guideFree = guideWeddingFree(ctx.data);
  const shown = guideFree ? tiers.filter((t) => t.id === 3) : tiers;
  const options: EventOption[] = shown.map((t) => {
    const price = guideFree && t.id === 3 ? 0 : t.quote.cost;
    const label = TIER_LABEL[t.id] ?? "婚礼档位 " + t.id;
    return {
      id: "wed:" + t.id,
      label: guideFree && t.id === 3 ? "大宴宾朋（引导期本次免费，0 仙晶）" : label,
      detail: price > 0 ? "需 " + price + (t.quote.costType === 1 ? " 灵石" : " 仙晶") : "无需花费",
      cost: price > 0 ? [cost(t.quote.costType, price, t.quote.costType === 1 ? "灵石" : "仙晶")] : [],
      rewardPreview: "声势 +" + t.quote.impetus + (t.id === 2 ? "（不结连理）" : ""),
      disabled: !guideFree && price > 0 && !checkConst(ctx.data, [t.quote.costType, price]),
      disabledReason: !guideFree && price > 0 && !checkConst(ctx.data, [t.quote.costType, price]) ? "资源不足" : undefined,
      applySpec: { tier: t.id },
    };
  });
  const payload: EventPayload = {
    title: "议定婚事",
    body: self + " 与 " + other + " 情意已定，家族开始商议婚事的排场。排场越大，声势越盛，也越费资源。",
    requiresPlayerChoice: true,
    options,
    successText: "婚事既定，两姓结好。",
    failureText: "婚事未成，各归其位。",
    details: {
      stage: "wedding",
      roleId: target.id,
      spouse,
      guideFree: guideFree ? 1 : 0,
      tiers: (guideFree ? tiers.filter((t) => t.id === 3) : tiers).map((t) => ({
        id: t.id, type: t.type, costType: t.quote.costType,
        // 价目与 UI/结算同源：引导期盛大档按 0 记账。
        cost: guideFree && t.id === 3 ? 0 : t.quote.cost,
        impetus: t.quote.impetus,
      })),
    },
  };
  return { type: 1, roleIds: [target.id], payload };
}

/** 缘分判定（SJHomeTufa.dealYuanfen）：门槛命中才产出相遇包。 */
export const yuanfenHandler: EventHandler = (ctx) => {
  const gate = yuanfenGate(ctx.data, ctx.deps);
  if (!gate.hit || !gate.target) return null;
  const spouse = rollSpouse(ctx.deps, gate.target);
  if (!spouse) return null;
  const enc = pickEncounter(ctx.deps, num(gate.target.sex));
  if (!enc) return null;
  return encounterPacket(ctx, gate.target, spouse, enc, 0);
};

/**
 * 缘分结算：第一步 成婚/婉拒/换一位，第二步 婚礼三档，第三步（末步）落盘。
 * 中间步一律 next=true 且不改存档；婉拒与「不办」档也无写盘。
 */
export const yuanfenApplier: DomainApplier = (ctx, packet, optionId) => {
  const d = detailsOf(packet);
  const target = getRole1(ctx.data, num(d.roleId));
  const spouse = d.spouse as SpouseSpec | undefined;
  if (!target || !spouse) return { ok: false, text: "缘分对象缺失，事件作废。", packet };

  if (optionId === "meet:reroll") {
    const rerolls = num(d.rerolls);
    const fee = yuanfenRerollCost(rerolls);
    // 扣费以结算器为权威：先校验余额（不消耗 RNG、不写盘、不登记幂等，留出补足后重试的通道）。
    if (fee > 0 && !checkConst(ctx.data, [2, fee])) {
      return { ok: false, text: "仙晶不足，换不了缘分。", packet };
    }
    const nextSpouse = rollSpouse(ctx.deps, target);
    const nextEnc = nextSpouse ? pickEncounter(ctx.deps, num(target.sex)) : null;
    // 抽失败不扣费：返回 ok:false 不登记幂等，避免旧包被锁死/吞钱。
    if (!nextSpouse || !nextEnc) return { ok: false, text: "四下张望，再无线索。", packet };
    if (fee > 0) useConst(ctx.data, [2, fee]);
    return { ok: true, text: "", packet: encounterPacket(ctx, target, nextSpouse, nextEnc, rerolls + 1), next: true };
  }

  if (optionId === "meet:1" || optionId === "meet:2") {
    const choice = optionId === "meet:1" ? 1 : 2;
    if (choice !== num(d.correct)) {
      const answers = (d.answers as unknown[]) ?? [];
      const raw = str(answers[choice - 1]);
      const self = roleNameOf(ctx.data, target.id);
      const other = specName(spouse);
      return { ok: true, text: formatEncounter(raw, self, other) || "这一段缘分就此作罢。", packet };
    }
    return { ok: true, text: "", packet: weddingPacket(ctx, target, spouse), next: true };
  }

  if (optionId.startsWith("wed:")) {
    const tier = num(Number(optionId.slice(4)));
    const r = settleWedding(ctx.data, ctx.deps, target.id, spouse, tier);
    return { ok: r.ok, text: r.text, packet };
  }

  return { ok: false, text: "未知选项。", packet };
};

// ===================== 3 生育 / 出生公告 =====================

/** 孕育包：区间与灵根候选都随包携带，刷新的下一步据此继续。 */
function conceivePacket(ctx: EventContext, motherId: number, intervals: { tianz: [number, number]; body: [number, number] }, refreshes: number): EventPacket {
  const mother = getRole1(ctx.data, motherId);
  const father = mother ? getRole1(ctx.data, Number(mother.peiou) || 0) : undefined;
  const bodyRows = rollBodyCandidates(ctx.deps, intervals.body[0], intervals.body[1], num(mother?.body));
  const bodyIds = bodyRows.map((r) => num(r.id)).filter((id) => id > 0);
  // 原文 WTufashijian6 的 yindao4<=1 分支把费用 c 改成 [4,0]：显示 0 神源、不校验余额、结算也不扣。
  const refreshCost = conceiveRefreshCost(ctx.data);
  const afford = refreshCost <= 0 || checkConst(ctx.data, [4, refreshCost]);
  const bodyNames = bodyRows.map((r) => str(r.name)).filter((s) => s.length > 0).join("、");
  // 原文 WTufashijian6 刷新成功后 lay/btn_4.active=!1（整节点隐藏）⇒ 每扇窗只允许刷新一次。
  const canRefresh = refreshes === 0;
  const options: EventOption[] = [
    {
      id: "child:confirm",
      label: "顺其自然，孕育此子",
      detail: "天资 " + intervals.tianz[0] + "~" + intervals.tianz[1] + "，灵根 " + (bodyNames || intervals.body[0] + "~" + intervals.body[1] + " 档"),
      rewardPreview: "建成胚胎，300 天后出世",
      applySpec: { confirm: true },
    },
    { id: "child:decline", label: "此事暂缓", detail: "不留任何结果", applySpec: { decline: true } },
  ];
  if (canRefresh) {
    options.splice(1, 0, {
      id: "child:refresh",
      label: refreshCost > 0 ? "祈求更好的根基（" + refreshCost + " 神源）" : "祈求更好的根基（本次免费，0 神源）",
      detail: "天资区间 ×1.05、灵根档 +2，均有上限；每扇窗仅可祈求一次",
      cost: refreshCost > 0 ? [cost(4, refreshCost, "神源")] : [],
      rewardPreview: "区间上移并重抽灵根候选",
      disabled: !afford,
      disabledReason: afford ? undefined : "神源不足",
      applySpec: { refresh: true },
    });
  }
  const payload: EventPayload = {
    title: "孕育",
    body:
      (mother ? roleNameOf(ctx.data, mother.id) : "女方") +
      " 与 " +
      (father ? roleNameOf(ctx.data, father.id) : "男方") +
      " 有了孕育之机。可静候新生命，也可耗神源为胎儿祈求更好的根基。",
    requiresPlayerChoice: true,
    options,
    successText: "血脉有了延续。",
    failureText: "此事暂且搁下。",
    details: {
      motherId,
      fatherId: num(mother?.peiou),
      intervals,
      bodyIds,
      refreshes,
    },
  };
  return { type: 3, roleIds: [motherId, num(mother?.peiou)].filter((id) => id > 0), payload };
}

/** 出生公告包（自动型）：展示父母与新生儿，无选项。 */
function birthPacket(ctx: EventContext, bornIds: number[]): EventPacket {
  const entries = birthAnnounce(ctx.data, bornIds);
  const lines = entries.map((e) => {
    const parents = [e.fatherName, e.motherName].filter((s) => s.length > 0).join("、");
    return parents.length > 0 ? e.childName + " 出世，父母 " + parents + "。" : e.childName + " 出世。";
  });
  const body = lines.length > 0 ? lines.join("\n") : "今日有新生儿出世。";
  const payload: EventPayload = {
    title: "新生儿",
    body,
    requiresPlayerChoice: false,
    options: [],
    // 结果句不能再等于正文：自动型包会在正文下方无条件渲染 successText，两句相同会整段重复。
    // 正文逐条列「谁出世、父母是谁」，结果句只作一句收束（原作出生窗也只有一次同屏展示）。
    successText: "家族添丁，人丁更旺。",
    details: { bornIds, entries },
  };
  const roleIds: number[] = [];
  for (const e of entries) {
    roleIds.push(e.childId);
    for (const id of e.parentIds) roleIds.push(id);
  }
  // 不带 kind：kind 是仙路分流口径（28/24/20/16/12），出生公告走类型 3，本身无分流浪潮。
  return { type: 3, roleIds, payload };
}

/** 生育判定（SJHomeTufa.inoculationMan）；ctx.bornIds 非空时优先出出生公告（契约 §3）。 */
export const fertilityHandler: EventHandler = (ctx) => {
  const born = ctx.bornIds ?? [];
  if (born.length > 0) return birthPacket(ctx, born);
  const gate = fertilityGate(ctx.data, ctx.deps);
  if (!gate.hit || !gate.target) return null;
  const iv = childIntervalsFor(ctx.data, ctx.deps, gate.target.id);
  if (!iv) return null;
  return conceivePacket(ctx, gate.target.id, { tianz: iv.tianz, body: iv.body }, 0);
};

/**
 * 生育结算：确认＝建胚胎（末步落盘）；刷新＝扣 10 神源换新区间（即时小额交易）并 next=true；
 * 放弃＝不写盘。出生公告包无选项，直接回成功文案。
 */
export const fertilityApplier: DomainApplier = (ctx, packet, optionId) => {
  const d = detailsOf(packet);
  if (packet.payload?.requiresPlayerChoice === false) {
    return { ok: true, text: packet.payload?.successText ?? "已结算。", packet };
  }
  const motherId = num(d.motherId);
  const iv = d.intervals as { tianz: [number, number]; body: [number, number] } | undefined;
  if (!motherId || !iv) return { ok: false, text: "孕育信息缺失，事件作废。", packet };

  if (optionId === "child:confirm") {
    const bodyIds = ((d.bodyIds as unknown[]) ?? []).map((v) => num(v)).filter((id) => id > 0);
    const r = conceiveChild(ctx.data, ctx.deps, {
      motherId,
      tianzMin: iv.tianz[0],
      tianzMax: iv.tianz[1],
      bodyIds,
      bodyLo: iv.body[0],
      bodyHi: iv.body[1],
    });
    return { ok: r.ok, text: r.text, packet };
  }

  if (optionId === "child:refresh") {
    if (num(d.refreshes) > 0) {
      // 原文刷新后按钮已隐藏，这里再收到同一请求属异常输入：直接拒绝且不扣费。
      return { ok: false, text: "此窗已祈求过一次，无法再改根基。", packet };
    }
    // 与选项价目同源：引导期 refreshCost=0，既不校验也不扣（资源为 0 也能用）。
    const refreshCost = conceiveRefreshCost(ctx.data);
    if (refreshCost > 0) {
      if (!checkConst(ctx.data, [4, refreshCost])) {
        return { ok: false, text: "神源不足，无法祈求。", packet };
      }
      useConst(ctx.data, [4, refreshCost]);
    }
    const next = refreshChildIntervals(iv);
    const text = "以神源祈求，天资区间上移至 " + next.tianz[0] + "~" + next.tianz[1] + "，灵根档上移至 " + next.body[0] + "~" + next.body[1] + "。";
    return { ok: true, text, packet: conceivePacket(ctx, motherId, { tianz: next.tianz, body: next.body }, num(d.refreshes) + 1), next: true };
  }

  if (optionId === "child:decline") {
    return { ok: true, text: "此事暂且搁下，来日再说。", packet };
  }

  return { ok: false, text: "未知选项。", packet };
};

// ===================== 12 增进感情 =====================

function emotionPacket(ctx: EventContext, couple: CoupleRef, items: EmotionItem[], refreshes: number): EventPacket {
  const total = items.reduce((s, i) => s + num(i.num), 0);
  const afford = checkConst(ctx.data, [2, EMOTION_REFRESH_COST]);
  const left = roleNameOf(ctx.data, couple.leftId);
  const right = roleNameOf(ctx.data, couple.rightId);
  const lines = items.map((i) => "「" + i.name + "」" + i.num + " 次月修");
  const options: EventOption[] = [
    {
      id: "emotion:accept",
      label: "收下这段相处",
      detail: lines.join("，"),
      rewardPreview: "双方各 +" + total + " 次月修",
      applySpec: { accept: true },
    },
    {
      id: "emotion:refresh",
      label: "换一批相处之道（" + EMOTION_REFRESH_COST + " 仙晶）",
      detail: "重新抽三项，金额另计",
      cost: [cost(2, EMOTION_REFRESH_COST, "仙晶")],
      rewardPreview: "重抽三项相处之道",
      disabled: !afford,
      disabledReason: afford ? undefined : "仙晶不足",
      applySpec: { refresh: true },
    },
    { id: "emotion:decline", label: "不予理会", detail: "不留任何结果", applySpec: { decline: true } },
  ];
  const payload: EventPayload = {
    title: "增进感情",
    body: left + " 与 " + right + " 近来相处甚欢，可借此机会增进道侣情谊（合计 " + total + " 次月修的修为）。",
    requiresPlayerChoice: true,
    options,
    successText: "情谊渐深，修行也更顺遂。",
    failureText: "各自忙碌，此事作罢。",
    details: {
      leftId: couple.leftId,
      rightId: couple.rightId,
      items: items.map((i) => ({ id: i.id, name: i.name, grade: i.grade, num: i.num })),
      total,
      refreshes,
    },
  };
  return { type: 12, roleIds: [couple.leftId, couple.rightId], payload };
}

/** 增进感情判定（SJHomeTufa.enhanceEmotions）。 */
export const emotionHandler: EventHandler = (ctx) => {
  const gate = emotionGate(ctx.data, ctx.deps);
  if (!gate.hit || !gate.couple) return null;
  const items = drawEmotionItems(ctx.data, ctx.deps);
  if (items.length === 0) return null;
  return emotionPacket(ctx, gate.couple, items, 0);
};

/**
 * 增进感情结算：接受＝双方 checkUpExp（末步落盘）；换一批＝扣 25 仙晶重抽并 next=true；
 * 婉拒＝不写盘。
 */
export const emotionApplier: DomainApplier = (ctx, packet, optionId) => {
  const d = detailsOf(packet);
  const couple: CoupleRef = { leftId: num(d.leftId), rightId: num(d.rightId) };
  const items = ((d.items as unknown[]) ?? []) as EmotionItem[];
  if (!couple.leftId || !couple.rightId || items.length === 0) {
    return { ok: false, text: "相处信息缺失，事件作废。", packet };
  }

  if (optionId === "emotion:accept") {
    const r = applyEmotion(ctx.data, ctx.deps, couple, items);
    return { ok: r.ok, text: r.text, packet };
  }

  if (optionId === "emotion:refresh") {
    if (!checkConst(ctx.data, [2, EMOTION_REFRESH_COST])) {
      return { ok: false, text: "仙晶不足，换不了花样。", packet };
    }
    useConst(ctx.data, [2, EMOTION_REFRESH_COST]);
    // 原文重载时局部去重表重置：换一批可与上一批重复，故不传排除集。
    const fresh = drawEmotionItems(ctx.data, ctx.deps);
    if (fresh.length === 0) return { ok: true, text: "一时也想不出别的花样。", packet };
    const total = fresh.reduce((s, i) => s + num(i.num), 0);
    return {
      ok: true,
      text: "换了花样，如今合计 " + total + " 次月修。",
      packet: emotionPacket(ctx, couple, fresh, num(d.refreshes) + 1),
      next: true,
    };
  }

  if (optionId === "emotion:decline") {
    return { ok: true, text: "各自忙碌，此事作罢。", packet };
  }

  return { ok: false, text: "未知选项。", packet };
};

export const domain: {
  line: string;
  handlers: Record<number, EventHandler>;
  appliers: Record<number, DomainApplier>;
} = {
  line: "婚育血脉",
  handlers: { 1: yuanfenHandler, 3: fertilityHandler, 12: emotionHandler },
  appliers: { 1: yuanfenApplier, 3: fertilityApplier, 12: emotionApplier },
};
