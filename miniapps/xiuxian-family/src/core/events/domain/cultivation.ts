/**
 * 功法线领域事件（P1 第二批）：type 29 购买功法（原作 SJHomeTufa.buyGongfaEven →
 * WTufashijian75 选价 → WTufashijian76 掷点结果）。
 * - 判定门槛：lz_event_rate 536（rate 万分率 / num 总月数 / guard_lv 图腾等级），走 helpers.passGate。
 * - 候选功法：原作只取 lz_gong 中 guard_id=0 的那一批（实测恰好等于 lz_gong_buy 的 50 部 4001–4050），取「gfInfo 尚无该行 且 jzttInfo.lv>=行 lv」者，
 *   不会抽到无价目行的功法；本实现改为遍历 lz_gong 全表按 type 1..5 分组，因此必须再要求该功法在 lz_gong_buy 有价目行，才能与原作候选集合等价。
 * - 候选成员：findFamilyNoBaby 中 jinjie>=1 者，按境界降序取前 10（原作 slice(0,10)），再随机取一人。
 * - 价目：lz_gong_buy 每部功法 3 档（rate=成功率%，need=[资源类型|数量]），玩家选档后由 applier 扣费并掷 1..100<=rate。
 * - 选择型：处理器只产包不写盘；applier 扣费与进池（ensureGongfaOwned，等价原作 createNewObj2("gfInfo", id)）。
 * 数值一律走 settlement 的 checkConst/useConst/randInt，查表走 deps.config，本文件不手抄表值、不用 Math.random。
 */
import type { ConfigRow } from "../../configRuntime.js";
import { randInt, checkConstAll, useConstAll, findFamilyNoBaby } from "../../settlement.js";
import { ensureGongfaOwned, gongfaRowFor, gongfaUpRowFor, isGongfaOwned } from "../../gongfa.js";
import { costOf, needCosts, num, passGate, roleName } from "../helpers.js";
import { shopGongfaLvDivisor } from "../../balance.js";
import lzGongBuy from "../../../data/generated/tables/lz_gong_buy.json";
import type {
  DomainApplier, EventContext, EventHandler, EventOption, EventPacket, EventPayload,
} from "../types.js";

/** 领域结算器形状由 ../types.js 统一导出（DomainApplier）；本地不再重复定义。 */
export type { DomainApplier };

/** 购买功法事件门槛行（原作 n.lz_event_rate.xxTablegt(536)）。 */
export const BUY_GONGFA_RATE_ID = 536;
/** 购成功率的掷点上限（原作 xxSjNumLsitgt2(1,100,1)[0]）。 */
const BUY_ROLL_MAX = 100;

interface GongBuyRow extends ConfigRow { gong_id: number; rate: number; need: unknown }

/**
 * lz_gong_buy 价目行读取：优先走注入 config（集成把该表登记进 configRuntime 后即走正道），
 * 否则回退生成表直读（只读基线，不手抄数值；与 events/tables.ts 的回退口径一致）。
 */
export function gongBuyRows(config: EventContext["deps"]["config"], gongId: number): GongBuyRow[] {
  const fromConfig = config.group("lz_gong_buy", gongId, "gong_id") as unknown as GongBuyRow[];
  if (fromConfig.length > 0) return fromConfig;
  const raw = (lzGongBuy as unknown as { rows: GongBuyRow[] }).rows;
  return raw.filter((r) => num(r.gong_id) === gongId);
}

/** 功法显示名取首个功法行（原作窗口用 lz_gong_up[n.id][0].name/grade）。 */
export function gongfaNameOf(config: EventContext["deps"]["config"], gongId: number): string {
  const row = gongfaUpRowFor(config, gongId, 1);
  const name = row ? (row as unknown as { name?: unknown }).name : undefined;
  return typeof name === "string" ? name : String(gongId);
}

/** 可购买功法候选：gfInfo 未建行 + 图腾等级够 + 有 lz_gong_buy 价目行；顺序按原作 type 1..5 与表内行序。 */
export function buyGongfaCandidates(ctx: EventContext): ConfigRow[] {
  const out: ConfigRow[] = [];
  const totemLv = num(ctx.data.jzttInfo.lv);
  const lvDiv = shopGongfaLvDivisor();
  for (let type = 1; type <= 5; type++) {
    const rows = ctx.deps.config.group("lz_gong", type, "type") as unknown as ConfigRow[];
    for (const g of rows) {
      const gid = num(g.id);
      if (isGongfaOwned(ctx.data, gid)) continue;
      const rowLv = num((g as unknown as { lv?: unknown }).lv);
      // 平衡层压缩：通用功法池（kind=2）所需图腾等级 = ceil(lv / 5)（5/10/.../50 → 1/2/.../10）；
      // 默认 div=1 时退化为原作逐部按 lv 门控，其它 kind 不受影响。
      const needLv = lvDiv > 1 && num((g as unknown as { kind?: unknown }).kind) === 2
        ? Math.max(1, Math.ceil(rowLv / lvDiv))
        : rowLv;
      if (totemLv < needLv) continue;
      if (gongBuyRows(ctx.deps.config, gid).length === 0) continue;
      out.push(g);
    }
  }
  return out;
}

function clonePacket(packet: EventPacket): EventPacket {
  return { ...packet, payload: packet.payload ? { ...packet.payload, options: [...packet.payload.options] } : packet.payload };
}

function costLabel(row: GongBuyRow): string {
  const costs = needCosts(row.need);
  if (costs.length === 0) return "免费";
  return costs.map((c) => `${c.label ?? costOf(c.type, c.amount).label} ${c.amount}`).join(" + ");
}

// ---------- type 29 购买功法：判定（不写盘） ----------
export const buyGongfaHandler: EventHandler = (ctx) => {
  if (!passGate(ctx, BUY_GONGFA_RATE_ID)) return null;
  const gongs = buyGongfaCandidates(ctx);
  if (gongs.length === 0) return null;
  // 候选成员：存活非胚胎、已入品（jinjie>=1），按境界降序取前 10（并列 id 升序确定化）。
  const members = findFamilyNoBaby(ctx.data)
    .filter((r) => r.jinjie >= 1)
    .sort((a, b) => (b.jinjie - a.jinjie) || (a.id - b.id))
    .slice(0, 10);
  if (members.length === 0) return null;
  // 原文取值序：先取成员下标，再取功法下标（两处 rng 消耗顺序保持与原文一致）。
  const member = members[randInt(ctx.deps.rng, 0, members.length - 1)];
  const gong = gongs[randInt(ctx.deps.rng, 0, gongs.length - 1)];
  if (!member || !gong) return null;
  const gongId = num(gong.id);
  const name = gongfaNameOf(ctx.deps.config, gongId);
  const rows = gongBuyRows(ctx.deps.config, gongId);
  const options: EventOption[] = rows.map((row) => {
    const costs = needCosts(row.need);
    const afford = checkConstAll(ctx.data, costs.map((c) => [c.type, c.amount] as [number, number]));
    return {
      id: `buy:${num(row.id)}`,
      label: `出价 ${costLabel(row)}（成功率 ${num(row.rate)}%）`,
      detail: `购得《${name}》的概率 ${num(row.rate)}%`,
      cost: costs,
      rewardPreview: `《${name}》入功法池`,
      disabled: !afford,
      disabledReason: afford ? undefined : "资源不足",
      applySpec: { buyRowId: num(row.id), gongId, roleId: member.id },
    };
  });
  options.push({ id: "decline", label: "暂不购买", detail: "不耗资源", applySpec: { decline: true } });
  const payload: EventPayload = {
    title: "功法坊市",
    body: `${roleName(ctx.data, member.id)} 在坊市遇到有人出让《${name}》，可按不同价位议购。`,
    requiresPlayerChoice: true,
    options,
    successText: "交易达成，功法收入族中功法池。",
    failureText: "这次没有谈成，功法仍在坊市。",
    details: {
      roleId: member.id,
      gongId,
      gongName: name,
      gongType: num((gong as unknown as { type?: unknown }).type),
      buyRowIds: rows.map((r) => num(r.id)),
      rates: rows.map((r) => num(r.rate)),
    },
  };
  return { type: 29, roleIds: [member.id], payload };
};

// ---------- type 29 购买功法：结算（扣费 + 掷点 + 进池） ----------
export const buyGongfaApplier: DomainApplier = (ctx, packet, optionId) => {
  const opt = packet.payload?.options.find((o) => o.id === optionId);
  if (!opt) return { ok: false, text: "选项不存在。", packet: clonePacket(packet) };
  const spec = opt.applySpec ?? {};
  const failureText = packet.payload?.failureText ?? "这次没有谈成。";
  if (spec.decline) return { ok: true, text: failureText, packet: clonePacket(packet) };
  const gongId = num(spec.gongId);
  const buyRowId = num(spec.buyRowId);
  const roleId = num(spec.roleId);
  const gong = gongfaRowFor(ctx.deps.config, gongId);
  const buy = gongBuyRows(ctx.deps.config, gongId).find((r) => num(r.id) === buyRowId);
  if (!gong || !buy) return { ok: false, text: "该功法已不在坊市。", packet: clonePacket(packet) };
  if (isGongfaOwned(ctx.data, gongId)) {
    return { ok: false, text: "此功法已在族中功法池，无需再购。", packet: clonePacket(packet) };
  }
  if (!ctx.data.roleInfo1.objs[String(roleId)]) {
    return { ok: false, text: "议购的族人已不在族中。", packet: clonePacket(packet) };
  }
  const costs = needCosts(buy.need).map((c) => [c.type, c.amount] as [number, number]);
  if (!useConstAll(ctx.data, costs)) {
    return { ok: false, text: "资源不足，无法购入。", packet: clonePacket(packet) };
  }
  const rate = num(buy.rate);
  const roll = randInt(ctx.deps.rng, 1, BUY_ROLL_MAX);
  const name = gongfaNameOf(ctx.deps.config, gongId);
  if (roll <= rate) {
    ensureGongfaOwned(ctx.data, gongId);
    return { ok: true, text: `购得《${name}》，已收入功法池（成功率 ${rate}%，掷 ${roll}）。`, packet: clonePacket(packet) };
  }
  return { ok: false, text: `卖方临时反悔，未购得《${name}》（成功率 ${rate}%，掷 ${roll}）。`, packet: clonePacket(packet) };
};

export const domain: {
  line: string;
  handlers: Record<number, EventHandler>;
  appliers: Record<number, DomainApplier>;
} = {
  line: "功法线",
  handlers: { 29: buyGongfaHandler },
  appliers: { 29: buyGongfaApplier },
};
