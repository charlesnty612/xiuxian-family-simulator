/**
 * 炼丹线领域事件（P2-A）：14 初入丹道、15 丹道精进、25 出售丹药。
 *
 * 原文依据（只读反编译 modules/）：
 * - `SJHomeTufa.intoDandao`：lz_event_rate 523 + getNewOpen(100004) + 总月数 + 图腾等级，
 *   候选 sjFamilyliandan，随机取 1 人 → `WTufashijian36`；
 * - `SJHomeTufa.updateDandao`：lz_event_rate 524 + getNewOpen(100004)，候选 sjLianRoleUpInfo →
 *   `WTufashijian39`（打开即免费 +1；旧品阶 need[0]!=0 才有付费 +1 档，价目取旧品阶 need）；
 * - `SJHomeTufa.chushouDan`：只查 lz_event_rate 533（**不查 openIcon**），池 sjLianRoleInfo(true)，
 *   length<2 不触发；l = (length<3 ? 2 : randInt(2,3))，不重复抽 l 人后按 liandan 降序 →
 *   `WTufashijian68`（选 1 人，掷 1..100<=rate，成功 award、失败 [award[0],3]）。
 *
 * 契约：处理器命中才产包且**不写盘**（只消耗注入 rng）；applier 末步写盘，
 * 写盘但语义为负时带 wrote:true（25 失败档仍进账，必须带）。
 * 随机顺序复刻原文：先掷门槛 roll（passGate 内 1..10000），再抽候选下标/数量。
 */
import { checkConst, randDistinct, randInt } from "../../settlement.js";
import {
  LIANDAN_OPEN_ICON, RATE_INTO_DANDAO, RATE_SELL_DAN, RATE_UPDATE_DANDAO,
  alchemistTier, beginLiandan, liandanCandidates, liandanRolePool, liandanUpCandidates,
  promoteLiandan, sellDan, sellDanOptionOf, tierNeedText,
} from "../../liandan.js";
import { costOf, num, passGate, roleName } from "../helpers.js";
import type {
  DomainApplier, EventContext, EventHandler, EventOption, EventPacket, EventPayload,
} from "../types.js";

/** 视频档在本移植中改免费：原作 WTufashijian36 的 lay1/btn_4 走 ggPlayVido，单机无广告 → 直接成功。 */
export const VIDEO_TIER_FREE = true;
/** 试炼档成功阈值：原作 xxSjNumgt(1,1e3)<=300。 */
export const TRY_ROLL_MAX = 1000;
export const TRY_ROLL_PASS = 300;

function openIconHas(ctx: EventContext, id: number): boolean {
  const list = ctx.data.base.openIcon as unknown;
  return Array.isArray(list) && (list as unknown[]).includes(id);
}

function clonePacket(packet: EventPacket): EventPacket {
  return {
    ...packet,
    payload: packet.payload ? { ...packet.payload, options: [...packet.payload.options] } : packet.payload,
  };
}

function declineOption(): EventOption {
  return { id: "ld:skip", label: "暂且搁置", detail: "本次不做处置", applySpec: { decline: true } };
}

function optOf(packet: EventPacket, optionId: string): EventOption | undefined {
  return packet.payload?.options.find((o) => o.id === optionId);
}

// ---------------- 14 初入丹道 ----------------

export const h14: EventHandler = (ctx) => {
  // 原文求值序：先掷 1..10000，再判 rate/月数/图腾/功能解锁，故 passGate 先于 openIcon。
  const gate = passGate(ctx, RATE_INTO_DANDAO);
  if (!gate) return null;
  if (!openIconHas(ctx, LIANDAN_OPEN_ICON)) return null;
  const cands = liandanCandidates(ctx.data);
  if (cands.length === 0) return null;
  const target = cands[randInt(ctx.deps.rng, 0, cands.length - 1)];
  if (!target) return null;
  const first = alchemistTier(ctx.deps.config, 1);
  const firstDanli = first ? first.danli : 0;
  const name = roleName(ctx.data, target.id);
  const options: EventOption[] = [
    {
      id: "ld:open",
      label: "诚心求道（免费，必入丹道）",
      detail: "对应原作的仙缘视频档；本移植无广告，直接免费开放",
      rewardPreview: `丹道入门：丹池丹力 +${firstDanli}`,
      applySpec: { tier: "free" },
    },
    {
      id: "ld:try",
      label: `凭缘一试（掷 1..${TRY_ROLL_MAX} ≤ ${TRY_ROLL_PASS}）`,
      detail: `${TRY_ROLL_PASS} / ${TRY_ROLL_MAX} 的机缘，失败则毫无所得`,
      rewardPreview: `成功同样入门，丹池丹力 +${firstDanli}`,
      applySpec: { tier: "try" },
    },
    declineOption(),
  ];
  const payload: EventPayload = {
    title: "初入丹道",
    body: `${name} 偶得丹经残页，隐隐与丹火相合，或可一试丹道。`,
    requiresPlayerChoice: true,
    options,
    successText: "丹火初燃，族中再添一位炼丹师。",
    failureText: "丹火未成，此事暂且搁下。",
    details: { roleId: target.id, danli: firstDanli, tryMax: TRY_ROLL_MAX, tryPass: TRY_ROLL_PASS },
  };
  return { type: 14, roleIds: [target.id], payload };
};

export const a14: DomainApplier = (ctx, packet, optionId) => {
  const opt = optOf(packet, optionId);
  if (!opt) return { ok: false, text: "选项不存在。", packet: clonePacket(packet) };
  if (opt.applySpec?.decline || optionId === "ld:skip") {
    return { ok: true, text: packet.payload?.failureText ?? "丹道之事暂且搁下。", packet: clonePacket(packet) };
  }
  const roleId = num(packet.roleIds?.[0]);
  if (optionId === "ld:try") {
    const roll = randInt(ctx.deps.rng, 1, TRY_ROLL_MAX);
    if (roll > TRY_ROLL_PASS) {
      return {
        ok: false,
        text: `${roleName(ctx.data, roleId)} 未能悟入丹道（掷 ${roll}/${TRY_ROLL_MAX}，需 ≤${TRY_ROLL_PASS}）。`,
        packet: clonePacket(packet),
      };
    }
    const res = beginLiandan(ctx.data, ctx.deps, roleId);
    return {
      ok: res.ok,
      wrote: res.ok ? true : undefined,
      text: res.ok ? `${res.text}（机缘掷 ${roll}/${TRY_ROLL_MAX}）` : res.text,
      packet: clonePacket(packet),
    };
  }
  const res = beginLiandan(ctx.data, ctx.deps, roleId);
  return { ok: res.ok, wrote: res.ok ? true : undefined, text: res.text, packet: clonePacket(packet) };
};

// ---------------- 15 丹道精进 ----------------

export const h15: EventHandler = (ctx) => {
  const gate = passGate(ctx, RATE_UPDATE_DANDAO);
  if (!gate) return null;
  if (!openIconHas(ctx, LIANDAN_OPEN_ICON)) return null;
  const cands = liandanUpCandidates(ctx.data, ctx.deps.config);
  if (cands.length === 0) return null;
  const target = cands[randInt(ctx.deps.rng, 0, cands.length - 1)];
  if (!target) return null;
  const curTier = alchemistTier(ctx.deps.config, num(target.liandan));
  const nextTier = alchemistTier(ctx.deps.config, num(target.liandan) + 1);
  if (!curTier || !nextTier) return null;
  const name = roleName(ctx.data, target.id);
  const options: EventOption[] = [
    {
      id: "ld:up",
      label: `晋入「${nextTier.name}」（免费）`,
      detail: "对应原作打开窗口即免费 +1 的那一品",
      rewardPreview: `丹池丹力 +${nextTier.danli - curTier.danli}`,
      applySpec: { paid: false },
    },
  ];
  // 付费档：旧品阶 need[0]!=0 才出现（9/10 品 need=0 → 按钮隐藏）；还要求有 +2 品存在。
  const paidTier = alchemistTier(ctx.deps.config, num(target.liandan) + 2);
  if (curTier.need && paidTier) {
    const cost = costOf(curTier.need[0], curTier.need[1]);
    const afford = checkConst(ctx.data, [cost.type, cost.amount]);
    options.push({
      id: "ld:upPaid",
      label: `再奉 ${cost.label} ${cost.amount}，直入「${paidTier.name}」`,
      detail: `含免费那一品，共连晋两品`,
      cost: [cost],
      rewardPreview: `丹池丹力 +${paidTier.danli - curTier.danli}`,
      disabled: !afford,
      disabledReason: afford ? undefined : `${cost.label}不足`,
      applySpec: { paid: true, need: curTier.need },
    });
  }
  options.push(declineOption());
  const payload: EventPayload = {
    title: "丹道精进",
    body: `${name} 在丹炉前坐了整夜，火候与药性似有新的领会（现为${curTier.name}）。`,
    requiresPlayerChoice: true,
    options,
    successText: "丹道更进一层。",
    failureText: "此番精进暂且作罢。",
    details: {
      roleId: target.id,
      curTier: curTier.id,
      nextTier: nextTier.id,
      need: curTier.need,
      needText: tierNeedText(curTier),
    },
  };
  return { type: 15, roleIds: [target.id], payload };
};

export const a15: DomainApplier = (ctx, packet, optionId) => {
  const opt = optOf(packet, optionId);
  if (!opt) return { ok: false, text: "选项不存在。", packet: clonePacket(packet) };
  if (opt.applySpec?.decline || optionId === "ld:skip") {
    return { ok: true, text: packet.payload?.failureText ?? "此番精进暂且作罢。", packet: clonePacket(packet) };
  }
  const roleId = num(packet.roleIds?.[0]);
  const paid = optionId === "ld:upPaid" || opt.applySpec?.paid === true;
  const res = promoteLiandan(ctx.data, ctx.deps, roleId, { paid });
  return { ok: res.ok, wrote: res.ok ? true : undefined, text: res.text, packet: clonePacket(packet) };
};

// ---------------- 25 出售丹药 ----------------

/** 池内抽 l 人并按 liandan 降序（原作 chushouDan 的下标抽取 + sort）。 */
export function sellDanPicks(ctx: EventContext): Array<{ id: number; liandan: number }> {
  const pool = liandanRolePool(ctx.data);
  if (pool.length < 2) return [];
  const l = pool.length < 3 ? 2 : randInt(ctx.deps.rng, 2, 3);
  const idx = randDistinct(ctx.deps.rng, 0, pool.length - 1, l);
  const picks = idx
    .map((i) => pool[i])
    .filter((r): r is NonNullable<typeof r> => r !== undefined)
    .map((r) => ({ id: r.id, liandan: num(r.liandan) }));
  // 原作 sort((a,b)=>b.liandan-a.liandan)，同品保持抽取先后（稳定排序）。
  picks.sort((a, b) => b.liandan - a.liandan);
  return picks;
}

export const h25: EventHandler = (ctx) => {
  // 原文只查 533（不查 openIcon）。
  const gate = passGate(ctx, RATE_SELL_DAN);
  if (!gate) return null;
  const pool = liandanRolePool(ctx.data);
  if (pool.length < 2) return null;
  const picks = sellDanPicks(ctx);
  if (picks.length === 0) return null;
  const options: EventOption[] = [];
  for (const pick of picks) {
    const role = ctx.data.roleInfo1.objs[String(pick.id)];
    if (!role) continue;
    const option = sellDanOptionOf(ctx.data, ctx.deps.config, role);
    if (!option) continue;
    options.push({
      id: `ld:sell:${option.roleId}`,
      label: `${option.name} 出手「${option.tier.name}」丹药（成功 ${option.rate}%）`,
      detail: `成功得 ${option.award[0]}|${option.award[1]}，失败只得 ${option.failAward[0]}|${option.failAward[1]}`,
      rewardPreview: `掷 1..100 ≤ ${option.rate} 成功`,
      applySpec: { roleId: option.roleId },
    });
  }
  if (options.length === 0) return null;
  options.push(declineOption());
  const payload: EventPayload = {
    title: "出售丹药",
    body: "坊市有人求购丹药，族中丹师可择一人出面应下这桩生意。",
    requiresPlayerChoice: true,
    options,
    successText: "丹药出手，换取资源入库。",
    failureText: "此桩生意暂且推了。",
    details: { picks: picks.map((p) => p.id) },
  };
  return { type: 25, roleIds: picks.map((p) => p.id), payload };
};

export const a25: DomainApplier = (ctx, packet, optionId) => {
  const opt = optOf(packet, optionId);
  if (!opt) return { ok: false, text: "选项不存在。", packet: clonePacket(packet) };
  if (opt.applySpec?.decline || optionId === "ld:skip") {
    return { ok: true, text: packet.payload?.failureText ?? "此桩生意暂且推了。", packet: clonePacket(packet) };
  }
  const roleId = num(opt.applySpec?.roleId ?? packet.roleIds?.[0]);
  const res = sellDan(ctx.data, ctx.deps, roleId);
  if (res.rate === 0) return { ok: false, text: res.text, packet: clonePacket(packet) };
  // 成功与失败都进了资源账（失败档 [award[0],3]），必须报 wrote=true。
  return { ok: res.ok, wrote: true, text: res.text, packet: clonePacket(packet) };
};

export const domain: {
  line: string;
  handlers: Record<number, EventHandler>;
  appliers: Record<number, DomainApplier>;
} = {
  line: "炼丹线",
  handlers: { 14: h14, 15: h15, 25: h25 },
  appliers: { 14: a14, 15: a15, 25: a25 },
};

export default domain;
