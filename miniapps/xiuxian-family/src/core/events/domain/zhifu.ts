/**
 * 制符线领域事件（P2-A）：17 初入符道、18 符道精进、26 出售符箓。
 *
 * 依据原文模块与函数（逐条核对）：
 * - 判定：SJHomeTufa.intoFudao（lz_event_rate 526 + getNewOpen(100006)，候选 sjFamilyzhifu → WTufashijian43）、
 *   SJHomeTufa.updateFudao（527 + 100006，候选 sjzhifuRoleUpInfo → WTufashijian46）、
 *   SJHomeTufa.chushouFu（534；原作不查 openIcon，候选 sjzhifuRoleInfo(true)，WTufashijian70）。
 * - 门槛：helpers.passGate（lz_event_rate 三门槛：先掷 1..10000，再判 rate→总月数→图腾等级）。
 * - 入门 WTufashijian43：视频档 grantZhifu 必成；另一档 randInt(1,1000)<=300。
 * - 精进 WTufashijian46：打开即免费 +1；再付当前品阶 need（need 首段为 0 时无此档）再 +1。
 * - 出售 WTufashijian70.endEven：掷 1..100 <= rate，成功发 award，失败发 [award[0],3]；
 *   award 是「资源类型|数量」串，失败档按其首段类型发 3 点。
 * - 处理器只产包不写盘；applier 末步写盘，写盘但语义为负（26 失败档）时带 wrote:true。
 * - 随机序与原文一致：先掷门槛 roll，再抽候选下标。
 */
import { addConst, checkConst, getRole1, randInt } from "../../settlement.js";
import {
  grantZhifu, tallyRow, upZhifu, zhifuCandidates, zhifuNeedCost, zhifuRoleList,
  zhifuTier, zhifuTiers, zhifuUpCandidates,
} from "../../zhifu.js";
import type { SaveData } from "../../types.js";
import { num, passGate, roleName } from "../helpers.js";
import type {
  ApplyEventResult, DomainApplier, EventContext, EventHandler, EventOption, EventPacket, EventPayload,
} from "../types.js";

/** 初入符道 / 符道精进 / 出售符箓门槛行（原作 lz_event_rate 526/527/534）。 */
export const INTO_ZHIFU_RATE_ID = 526;
export const UPDATE_ZHIFU_RATE_ID = 527;
export const SELL_ZHIFU_RATE_ID = 534;
/** 试手气档：randInt(1,1000)<=300（原作 WTufashijian43）。 */
export const INTO_ZHIFU_ROLL_MAX = 1000;
export const INTO_ZHIFU_SUCCESS_RATE = 300;
/** 出售失败档固定发 3 点（原作 [award[0],3]）。 */
export const SELL_ZHIFU_FAIL_AMOUNT = 3;
/** 制符功能解锁图标（原作 getNewOpen(100006)）。 */
export const ZHIFU_OPEN_ID = 100006;

/** 制符是否已解锁：base.openIcon 含 100006（兼容数字/字符串两种存法）。 */
export function zhifuUnlocked(data: SaveData): boolean {
  const open = (data.base.openIcon ?? []) as unknown[];
  return open.some((v) => Number(v) === ZHIFU_OPEN_ID);
}

function clonePacket(packet: EventPacket): EventPacket {
  return { ...packet, payload: packet.payload ? { ...packet.payload, options: [...packet.payload.options] } : packet.payload };
}

function fail(packet: EventPacket, text: string, wrote = false): ApplyEventResult {
  const out: ApplyEventResult = { ok: false, text, packet: clonePacket(packet) };
  if (wrote) out.wrote = true;
  return out;
}

function roleIdOf(packet: EventPacket): number {
  return num(packet.payload?.details?.roleId ?? packet.roleIds?.[0]);
}

/** award 串「资源类型|数量」→ [type, amount]（与 zhifuNeedCost 同口径，走 parseNeed 语义）。 */
function awardPair(v: unknown): [number, number] {
  if (typeof v === "string" && v.includes("|")) {
    const p = v.split("|").map((s) => parseInt(s, 10));
    return [num(p[0]), num(p[1])];
  }
  if (typeof v === "number") return [v, 0];
  return [0, 0];
}

// ---------- type 17 初入符道：判定（不写盘） ----------
export const h17: EventHandler = (ctx: EventContext) => {
  if (!passGate(ctx, INTO_ZHIFU_RATE_ID)) return null;
  if (!zhifuUnlocked(ctx.data)) return null;
  const cands = zhifuCandidates(ctx.data);
  if (cands.length === 0) return null;
  const role = cands[randInt(ctx.deps.rng, 0, cands.length - 1)];
  if (!role) return null;
  const firstTier = zhifuTiers(ctx.deps)[0];
  const options: EventOption[] = [
    {
      id: "accept",
      label: "许其学符（直接成为一品符箓师）",
      detail: "单机版不设广告：选择即入门。",
      rewardPreview: "符道 0→1 品；全局符力 +" + (firstTier ? num(firstTier.fuli) : 0),
      applySpec: { roleId: role.id },
    },
    {
      id: "try",
      label: "试手气（" + INTO_ZHIFU_SUCCESS_RATE + "/" + INTO_ZHIFU_ROLL_MAX + " 概率入门）",
      detail: "掷 1~1000，≤" + INTO_ZHIFU_SUCCESS_RATE + " 入门；失败不消耗，可再选许其学符。",
      rewardPreview: "成功后与许其学符相同",
      applySpec: { roleId: role.id },
    },
  ];
  const payload: EventPayload = {
    title: "初入符道",
    body: roleName(ctx.data, role.id) + " 对符纸朱砂頗有兴致，或可引其踏入符道。",
    requiresPlayerChoice: true,
    options,
    successText: "符纸落朱，第一道符箓自此入门。",
    failureText: "符不成形，这次未能入符道。",
    details: {
      roleId: role.id,
      prevTier: num(role.zhifu),
      successRate: INTO_ZHIFU_SUCCESS_RATE,
      rollMax: INTO_ZHIFU_ROLL_MAX,
    },
  };
  return { type: 17, roleIds: [role.id], payload };
};

/** 入门落盘体（两档共用，与 core grantZhifu 一致）。 */
function applyZhifuEntry(ctx: EventContext, packet: EventPacket, roleId: number): ApplyEventResult {
  const r1 = getRole1(ctx.data, roleId);
  if (!r1) return fail(packet, "该成员不存在。");
  if (num(r1.zhifu) > 0) return fail(packet, "该成员已经是符箓师。");
  const res = grantZhifu(ctx.data, ctx.deps, roleId);
  if (!res.ok) return fail(packet, res.reason ?? "入门失败。");
  const tier = zhifuTier(ctx.deps, num(r1.zhifu));
  const text = roleName(ctx.data, roleId) + " 拜入符道，成为" + (tier ? tier.name : "符箓师") + "（全局符力已增）。";
  return { ok: true, text, packet: clonePacket(packet) };
}

// ---------- type 17 初入符道：结算（直接入门 / 30% 骰） ----------
export const a17: DomainApplier = (ctx: EventContext, packet: EventPacket, optionId: string): ApplyEventResult => {
  const opt = packet.payload?.options.find((o) => o.id === optionId);
  if (!opt) return fail(packet, "选项不存在。");
  const roleId = roleIdOf(packet);
  const r1 = getRole1(ctx.data, roleId);
  if (!r1) return fail(packet, "该成员不存在。");
  if (num(r1.zhifu) > 0) return fail(packet, "该成员已经是符箓师。");
  if (optionId === "accept") return applyZhifuEntry(ctx, packet, roleId);
  if (optionId === "try") {
    const roll = randInt(ctx.deps.rng, 1, INTO_ZHIFU_ROLL_MAX);
    if (roll > INTO_ZHIFU_SUCCESS_RATE) {
      // 原文失败只置 win=false，不写盘：不填 wrote，允许玩家改选免费档重试。
      return fail(packet, "手气不佳（掷 " + roll + "，需 ≤" + INTO_ZHIFU_SUCCESS_RATE + "），本次未入门。");
    }
    const res = applyZhifuEntry(ctx, packet, roleId);
    return res.ok ? { ...res, text: "试手气成功。" + res.text } : res;
  }
  return fail(packet, "选项不存在。");
};

// ---------- type 18 符道精进：判定（不写盘） ----------
export const h18: EventHandler = (ctx: EventContext) => {
  if (!passGate(ctx, UPDATE_ZHIFU_RATE_ID)) return null;
  if (!zhifuUnlocked(ctx.data)) return null;
  const cands = zhifuUpCandidates(ctx.data, ctx.deps);
  if (cands.length === 0) return null;
  const role = cands[randInt(ctx.deps.rng, 0, cands.length - 1)];
  if (!role) return null;
  const tier = num(role.zhifu);
  const freeTo = tier + 1;
  const need = zhifuNeedCost(ctx.deps, tier);
  const paidAvailable = need !== null && !!zhifuTier(ctx.deps, tier + 2);
  const curName = zhifuTier(ctx.deps, tier)?.name ?? (tier + " 品符箓师");
  const nextName = zhifuTier(ctx.deps, freeTo)?.name ?? (freeTo + " 品符箓师");
  const options: EventOption[] = [
    {
      id: "free",
      label: "免费精进一品",
      detail: curName + " → " + nextName,
      rewardPreview: "全局符力按新旧品阶差额增补",
      applySpec: { roleId: role.id, tier },
    },
  ];
  if (paidAvailable && need) {
    const afford = checkConst(ctx.data, [need[0], need[1]]);
    options.push({
      id: "paid",
      label: "付费再精进一品（再付 " + need[1] + " 点资源 " + need[0] + "）",
      detail: "免费一品后再凭资源升到" + (zhifuTier(ctx.deps, tier + 2)?.name ?? "") + "（等价原文免费+1 后付当前品阶 need 再+1）",
      cost: [{ type: need[0], amount: need[1], label: "资源" + need[0] }],
      rewardPreview: "共两品（→" + (zhifuTier(ctx.deps, tier + 2)?.name ?? "") + "）",
      disabled: !afford,
      disabledReason: afford ? undefined : "资源不足：需资源 " + need[0] + " × " + need[1],
      applySpec: { roleId: role.id, tier, paidTo: tier + 2 },
    });
  }
  const payload: EventPayload = {
    title: "符道精进",
    body: roleName(ctx.data, role.id) + " 制符多年，符道有望再进一步。",
    requiresPlayerChoice: true,
    options,
    successText: "符意更凝，符道再进一品。",
    failureText: "这次未能精进。",
    details: {
      roleId: role.id,
      tier,
      freeTo,
      paidTo: paidAvailable ? tier + 2 : null,
      paidNeed: paidAvailable && need ? { type: need[0], amount: need[1] } : null,
    },
  };
  return { type: 18, roleIds: [role.id], payload };
};

// ---------- type 18 符道精进：结算（免费 +1 / 付费再 +1） ----------
/** 精进成功结果句（与事件 15/32 同风格：含成员、新旧品阶与全局池变化）。 */
function zhifuPromoteText(data: SaveData, deps: EventContext["deps"], roleId: number, before: number): string {
  const after = num(getRole1(data, roleId)?.zhifu);
  const beforeName = zhifuTier(deps, before)?.name ?? (before + " 品符箓师");
  const afterName = zhifuTier(deps, after)?.name ?? (after + " 品符箓师");
  return roleName(data, roleId) + " 符道精进：" + beforeName + " → " + afterName + "（全局符力已按差额增补）。";
}

export const a18: DomainApplier = (ctx: EventContext, packet: EventPacket, optionId: string): ApplyEventResult => {
  const opt = packet.payload?.options.find((o) => o.id === optionId);
  if (!opt) return fail(packet, "选项不存在。");
  const roleId = roleIdOf(packet);
  if (!getRole1(ctx.data, roleId)) return fail(packet, "该成员不存在。");
  const before = num(getRole1(ctx.data, roleId)?.zhifu);
  if (optionId === "free") {
    const res = upZhifu(ctx.data, ctx.deps, roleId);
    return res.ok ? { ok: true, text: zhifuPromoteText(ctx.data, ctx.deps, roleId, before), packet: clonePacket(packet) } : fail(packet, res.reason ?? "精进失败。");
  }
  if (optionId === "paid") {
    const res = upZhifu(ctx.data, ctx.deps, roleId, { paid: true });
    return res.ok ? { ok: true, text: zhifuPromoteText(ctx.data, ctx.deps, roleId, before), packet: clonePacket(packet) } : fail(packet, res.reason ?? "精进失败。");
  }
  return fail(packet, "选项不存在。");
};

// ---------- type 26 出售符箓：判定（不写盘） ----------
export const h26: EventHandler = (ctx: EventContext) => {
  if (!passGate(ctx, SELL_ZHIFU_RATE_ID)) return null;
  // 原文 chushouFu 不查 openIcon（只查 534 门槛），出售对所有在世符师开放。
  const pool = zhifuRoleList(ctx.data);
  if (pool.length === 0) return null;
  const role = pool[randInt(ctx.deps.rng, 0, pool.length - 1)];
  if (!role) return null;
  const tier = num(role.zhifu);
  const row = zhifuTier(ctx.deps, tier);
  const pair = awardPair(row ? row.award : "");
  const rate = row ? num(row.rate) : 100;
  const roleNameText = roleName(ctx.data, role.id);
  const tally = tallyRow(ctx.deps, 1);
  const body = roleNameText + " 制成一批符箓，去市场出售。" + (tally ? "「" + tally.name + "」：" + tally.des : "");
  const options: EventOption[] = [
    {
      id: "sell",
      label: "出手出售（" + rate + "% 成功）",
      detail: "成功得资源 " + pair[0] + " × " + pair[1] + "；失败得资源 " + pair[0] + " × " + SELL_ZHIFU_FAIL_AMOUNT + "。",
      rewardPreview: "成功 " + pair[0] + "|" + pair[1] + "；失败 " + pair[0] + "|" + SELL_ZHIFU_FAIL_AMOUNT,
      applySpec: { roleId: role.id, tier, awardType: pair[0], awardAmount: pair[1], rate },
    },
  ];
  const payload: EventPayload = {
    title: "出售符箓",
    body,
    requiresPlayerChoice: true,
    options,
    successText: "符箓倾售一空，进账颇丰。",
    failureText: "买家不买账，只回笼了些许零钱。",
    details: {
      roleId: role.id,
      tier,
      awardType: pair[0],
      awardAmount: pair[1],
      rate,
      tierName: row ? row.name : "",
    },
  };
  return { type: 26, roleIds: [role.id], payload };
};

// ---------- type 26 出售符箓：结算（掷 1..100 <= rate） ----------
export const a26: DomainApplier = (ctx: EventContext, packet: EventPacket, optionId: string): ApplyEventResult => {
  const opt = packet.payload?.options.find((o) => o.id === optionId);
  if (!opt) return fail(packet, "选项不存在。");
  const roleId = roleIdOf(packet);
  const r1 = getRole1(ctx.data, roleId);
  if (!r1) return fail(packet, "该成员不存在。");
  if (num(r1.zhifu) <= 0) return fail(packet, "该成员不再是符箓师。");
  const tier = num(r1.zhifu);
  const row = zhifuTier(ctx.deps, tier);
  const pair = awardPair(row ? row.award : "");
  const rate = row ? num(row.rate) : 100;
  const roll = randInt(ctx.deps.rng, 1, 100);
  const nameText = roleName(ctx.data, roleId);
  if (pair[0] <= 0 || pair[1] <= 0) {
    // award 为空/0 是表外脏数据：原文仍会 addConst，按规记失败文案但不发资源。
    return { ok: false, wrote: true, text: nameText + " 出售符箓未得进账（品阶奖励表缺失）。", packet: clonePacket(packet) };
  }
  if (roll <= rate) {
    addConst(ctx.data, [pair[0], pair[1]]);
    return {
      ok: true,
      wrote: true,
      text: nameText + " 以" + (row ? row.name : "符师") + "身份售符，掷 " + roll + "（≤" + rate + "）得资源 " + pair[0] + " × " + pair[1] + "。",
      packet: clonePacket(packet),
    };
  }
  addConst(ctx.data, [pair[0], SELL_ZHIFU_FAIL_AMOUNT]);
  return {
    ok: false,
    wrote: true,
    text: nameText + " 售符失利（掷 " + roll + " > " + rate + "），只回笼资源 " + pair[0] + " × " + SELL_ZHIFU_FAIL_AMOUNT + "。",
    packet: clonePacket(packet),
  };
};

export const domain: {
  line: string;
  handlers: Record<number, EventHandler>;
  appliers: Record<number, DomainApplier>;
} = {
  line: "制符线",
  handlers: { 17: h17, 18: h18, 26: h26 },
  appliers: { 17: a17, 18: a18, 26: a26 },
};

export default domain;
