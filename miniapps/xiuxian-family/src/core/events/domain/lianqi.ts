/**
 * 炼器线领域事件（P2-A）：type 31 初入炼器、type 32 炼器精进。
 * 判定口径复刻原作 SJHomeTufa.intoLianqi / updateLianqi：
 * - 门槛 `lz_event_rate[538]/[539]`（helpers.passGate：先掷 1..10000，再判 rate→总月数→图腾等级）
 *   + `getNewOpen(100008)`（data.base.openIcon 含 100008）；
 * - 候选 `sjFamilylianqi`（stamp>0、非胚胎、非死亡、lianqi<=0）与
 *   `sjLianqiRoleUpInfo`（存活、lianqi>0、有下一阶、jinjie >= next.realm_id）；
 * - 处理器只产包不写盘；applier 末步写盘，写盘但语义失败时带 wrote:true。
 *
 * 原文对照：
 * - WTufashijian81 两档：视频档直接 `lianqi=1 + addFamilyLianqi(id,1) + 生平[13, age, 1]`；
 *   另一档 `randInt(1,1000)<=300`。单机无广告，视频档改为「免费直接入门」（差异已回传）。
 * - WTufashijian84：进入即免费 +1，再可付 `lz_refiner[当前品阶].need` 再 +1（need 首项 0 时隐藏）；
 *   本实现的 `paid` 档等价于「免费 +1 后再付 +1」（共 +2），扣费与补差都由 promoteLianqi 完成。
 * 数值一律走 settlement 与 core/lianqi，表值只经 deps.config 读取，不手抄、不用 Math.random。
 */
import { addLifeRecord, checkConst, getRole1, randInt } from "../../settlement.js";
import {
  lianqiCandidates, lianqiNeedOf, lianqiTierName, lianqiTierRow, lianqiUpCandidates, promoteLianqi,
} from "../../lianqi.js";
import type { SaveData } from "../../types.js";
import { num, passGate, roleName } from "../helpers.js";
import type {
  ApplyEventResult, DomainApplier, EventContext, EventHandler, EventOption, EventPacket, EventPayload,
} from "../types.js";

/** 初入炼器 / 炼器精进的事件门槛行（原作 lz_event_rate 538/539）。 */
export const INTO_LIANQI_RATE_ID = 538;
export const UPDATE_LIANQI_RATE_ID = 539;
/** 初入炼器「试手气」档：randInt(1,1000)<=300（原作 WTufashijian81）。 */
export const INTO_LIANQI_ROLL_MAX = 1000;
export const INTO_LIANQI_SUCCESS_RATE = 300;
/** 炼器功能解锁图标（原作 getNewOpen(100008)）。 */
export const LIANQI_OPEN_ID = 100008;

/** 炼器是否已解锁：base.openIcon 含 100008（兼容数字/字符串两种存法）。 */
export function lianqiUnlocked(data: SaveData): boolean {
  const open = (data.base.openIcon ?? []) as unknown[];
  return open.some((v) => Number(v) === LIANQI_OPEN_ID);
}

function clonePacket(packet: EventPacket): EventPacket {
  return { ...packet, payload: packet.payload ? { ...packet.payload, options: [...packet.payload.options] } : packet.payload };
}

function fail(packet: EventPacket, text: string): ApplyEventResult {
  return { ok: false, text, packet: clonePacket(packet) };
}

function roleIdOf(packet: EventPacket): number {
  return num(packet.payload?.details?.roleId ?? packet.roleIds?.[0]);
}

// ---------- type 31 初入炼器：判定（不写盘） ----------
export const intoLianqiHandler: EventHandler = (ctx: EventContext) => {
  // 先掷门槛（与 helpers.passGate 口径一致，恒消耗一次注入 rng），再判解锁与候选。
  if (!passGate(ctx, INTO_LIANQI_RATE_ID)) return null;
  if (!lianqiUnlocked(ctx.data)) return null;
  const cands = lianqiCandidates(ctx.data);
  if (cands.length === 0) return null;
  const role = cands[randInt(ctx.deps.rng, 0, cands.length - 1)];
  if (!role) return null;
  const options: EventOption[] = [
    {
      id: "accept",
      label: "免费入门（直接成为一品炼器师）",
      detail: "单机版不设广告：选择即入门，不需要先试手气。",
      rewardPreview: "炼器 0→1 品；本人已装备的神兵/宝甲四维按 5% 补差",
      applySpec: { roleId: role.id },
    },
    {
      id: "try",
      label: `试手气（${INTO_LIANQI_SUCCESS_RATE}/${INTO_LIANQI_ROLL_MAX} 概率入门）`,
      detail: "掷 1~1000，≤300 入门；失败不消耗，可再选免费档。",
      rewardPreview: "成功后与免费档相同",
      applySpec: { roleId: role.id },
    },
  ];
  const payload: EventPayload = {
    title: "初入炼器",
    body: `${roleName(ctx.data, role.id)} 对炉火与锤凿颇有兴致，或可试着踏入炼器之道。`,
    requiresPlayerChoice: true,
    options,
    successText: "炉火初燃，炼器之道自此入门。",
    failureText: "这一锤没落到点子上，炼器之事还得再寻机缘。",
    details: {
      roleId: role.id,
      prevTier: num(role.lianqi),
      successRate: INTO_LIANQI_SUCCESS_RATE,
      rollMax: INTO_LIANQI_ROLL_MAX,
    },
  };
  return { type: 31, roleIds: [role.id], payload };
};

function applyEntry(ctx: EventContext, packet: EventPacket, roleId: number): ApplyEventResult {
  const r1 = getRole1(ctx.data, roleId);
  if (!r1) return fail(packet, "该成员不存在。");
  if (num(r1.lianqi) > 0) return fail(packet, "该成员已经是炼器师。");
  const res = promoteLianqi(ctx.data, ctx.deps, roleId);
  if (!res.ok) return fail(packet, res.text);
  // 原文 WTufashijian81：入门后写生平 [13, age, 1]。
  addLifeRecord(ctx.data, roleId, [13, r1.age, num(r1.lianqi)]);
  const text = `${roleName(ctx.data, roleId)} 拜入炼器之道，成为${lianqiTierName(ctx.deps, num(r1.lianqi))}（本人装备四维已按系数补差）。`;
  return { ok: true, text, packet: clonePacket(packet) };
}

// ---------- type 31 初入炼器：结算（免费直接入门 / 30% 骰） ----------
export const intoLianqiApplier: DomainApplier = (ctx: EventContext, packet: EventPacket, optionId: string): ApplyEventResult => {
  const opt = packet.payload?.options.find((o) => o.id === optionId);
  if (!opt) return fail(packet, "选项不存在。");
  const roleId = roleIdOf(packet);
  const r1 = getRole1(ctx.data, roleId);
  if (!r1) return fail(packet, "该成员不存在。");
  if (num(r1.lianqi) > 0) return fail(packet, "该成员已经是炼器师。");
  if (optionId === "accept") return applyEntry(ctx, packet, roleId);
  if (optionId === "try") {
    const roll = randInt(ctx.deps.rng, 1, INTO_LIANQI_ROLL_MAX);
    if (roll > INTO_LIANQI_SUCCESS_RATE) {
      // 原文失败只置 win=false，不写盘：不填 wrote，允许玩家改选免费档重试。
      return fail(packet, `手气不佳（掷 ${roll}，需 ≤${INTO_LIANQI_SUCCESS_RATE}），本次未入门。`);
    }
    const res = applyEntry(ctx, packet, roleId);
    return { ...res, text: "试手气成功。" + res.text };
  }
  return fail(packet, "选项不存在。");
};

// ---------- type 32 炼器精进：判定（不写盘） ----------
export const updateLianqiHandler: EventHandler = (ctx: EventContext) => {
  if (!passGate(ctx, UPDATE_LIANQI_RATE_ID)) return null;
  if (!lianqiUnlocked(ctx.data)) return null;
  const cands = lianqiUpCandidates(ctx.data, ctx.deps);
  if (cands.length === 0) return null;
  const role = cands[randInt(ctx.deps.rng, 0, cands.length - 1)];
  if (!role) return null;
  const tier = num(role.lianqi);
  const freeTo = tier + 1;
  const need = lianqiNeedOf(ctx.deps, tier);
  const paidTo = tier + 2;
  const paidAvailable = need.length > 0 && !!lianqiTierRow(ctx.deps, paidTo);
  const options: EventOption[] = [
    {
      id: "free",
      label: "免费精进一阶",
      detail: `${lianqiTierName(ctx.deps, tier)} → ${lianqiTierName(ctx.deps, freeTo)}`,
      rewardPreview: "本人已装备神兵/宝甲四维按新旧系数补差",
      applySpec: { roleId: role.id, tier },
    },
  ];
  if (paidAvailable) {
    const cost = need[0];
    const afford = checkConst(ctx.data, [cost.type, cost.amount]);
    options.push({
      id: "paid",
      label: `付 ${cost.label} ${cost.amount} 再升一阶`,
      detail: `免费一阶后再凭资源升到${lianqiTierName(ctx.deps, paidTo)}（等价原文免费+1 后付当前阶 need 再+1）`,
      cost: [{ type: cost.type, amount: cost.amount, label: cost.label }],
      rewardPreview: `共两阶补差（→${lianqiTierName(ctx.deps, paidTo)}）`,
      disabled: !afford,
      disabledReason: afford ? undefined : `资源不足：${cost.label} ${cost.amount}`,
      applySpec: { roleId: role.id, tier, paidTo },
    });
  }
  const payload: EventPayload = {
    title: "炼器精进",
    body: `${roleName(ctx.data, role.id)} 在炉前有所领悟，炼器品阶有望再进一步。`,
    requiresPlayerChoice: true,
    options,
    successText: "炉火更纯，炼器之艺又进一阶。",
    failureText: "火候差了一线，这次未能精进。",
    details: {
      roleId: role.id,
      tier,
      freeTo,
      paidTo: paidAvailable ? paidTo : null,
      paidNeed: paidAvailable ? need[0] : null,
    },
  };
  return { type: 32, roleIds: [role.id], payload };
};

// ---------- type 32 炼器精进：结算（免费 +1 / 付费再 +1） ----------
export const updateLianqiApplier: DomainApplier = (ctx: EventContext, packet: EventPacket, optionId: string): ApplyEventResult => {
  const opt = packet.payload?.options.find((o) => o.id === optionId);
  if (!opt) return fail(packet, "选项不存在。");
  const roleId = roleIdOf(packet);
  if (!getRole1(ctx.data, roleId)) return fail(packet, "该成员不存在。");
  if (optionId === "free") {
    const res = promoteLianqi(ctx.data, ctx.deps, roleId);
    return res.ok ? { ok: true, text: res.text, packet: clonePacket(packet) } : fail(packet, res.text);
  }
  if (optionId === "paid") {
    const res = promoteLianqi(ctx.data, ctx.deps, roleId, { paid: true });
    return res.ok ? { ok: true, text: res.text, packet: clonePacket(packet) } : fail(packet, res.text);
  }
  return fail(packet, "选项不存在。");
};

export const domain: {
  line: string;
  handlers: Record<number, EventHandler>;
  appliers: Record<number, DomainApplier>;
} = {
  line: "炼器线",
  handlers: { 31: intoLianqiHandler, 32: updateLianqiHandler },
  appliers: { 31: intoLianqiApplier, 32: updateLianqiApplier },
};

export default domain;
