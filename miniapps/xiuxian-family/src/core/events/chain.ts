/**
 * 每日事件链编排（原作 timeCount + XXSJTimefhF.dealTufa* + SJHomeTufa.dealReceive）：
 * 1) 定时型先行：6月6日→印记觉醒(7，未实现则跳过)、8月8日→药浴(10)、
 *    day∈{28,24,20,16,12}→仙路(21 五 kind)、3月3日→美梦(28)；定时型命中即返回（原作各走 1101 直达）。
 * 2) 每月 1/11/21 日（day%10==1）走 dealReceive(1..33)：先 1月1日天降守卫
 *    （已解锁 100012 则清三聚合短路，未解锁则跳过续链）→ 缘分起链（type1）→
 *    2..33 依次尝试，未命中下一型；33 过后收尾（return 空数组，原作收尾发 1109 新生儿窗上层承接）。
 *    平衡层可在原链日中配置「减密跳过日」（eventChainSkipDays）：跳过日只按升序跑
 *    eventChainSkipExempt 白名单类型，其余概率链类型当日不掷骰（DEFAULTS 空数组 = 原作逐字不变）。
 * 3) 既非定时日又非 day%10==1 时返回空数组（原作无链日不判定）。
 * 4) 出生公告（bornIds 非空→type 3）**优先但不独占**：原作出生窗走 SJHomehMap.openBirthBaby 的
 *    cache.sons 队列（家庭场景），并不在 1102/dealReceive 链内，所以同一天既会弹出生窗、
 *    也照常跑当天的定时型与概率链。本层据此先取出生包，再用「bornIds 已清空」的 ctx 跑当日链，
 *    两包按 出生→其它 的顺序返回（壳层逐包开窗）。旧实现出生日直接 return，会把 6/6、8/8、
 *    12/16/20/24/28 日的事件整天吞掉。
 * 挂载方式见 index.ts 文件头与回传集成清单：不要在本层改 GameSession/timeSettlement。
 */
import { eventChainRule } from "../balance.js";
import { implementedHandlers } from "./handlers.js";
import { EVENT_SLOTS } from "./slots.js";
import type { EventContext, EventHandler, EventPacket } from "./types.js";

const registry = new Map<number, EventHandler>();
for (const [t, h] of Object.entries(implementedHandlers)) registry.set(Number(t), h);

/** 注册/覆盖某槽位处理器（后续批次线经此接入；传 null 不允许，注销请用 clearEventHandler）。 */
export function setEventHandler(type: number, handler: EventHandler): void {
  if (type < 1 || type > 33) throw new Error("event type out of range: " + type);
  registry.set(type, handler);
}

/** 恢复槽位到默认实现（测试隔离用）；未实现槽位恢复为无处理器。 */
export function clearEventHandler(type: number): void {
  const def = implementedHandlers[type];
  if (def) registry.set(type, def);
  else registry.delete(type);
}

export function getEventHandler(type: number): EventHandler | null {
  return registry.get(type) ?? null;
}

/**
 * 当前 33 槽位命中状态快照（集成与测试断言用）。
 * implemented / title 取自 EVENT_SLOTS（领域线经 registerDomainEvents 改为已实现后即时反映），
 * hasHandler 以运行时 registry 为准（setEventHandler / registerDomainEvents 均登记到这里）。
 */
export function slotStatus(): Array<{ type: number; title: string; implemented: boolean; hasHandler: boolean }> {
  return EVENT_SLOTS.map((s) => ({ type: s.type, title: s.title, implemented: s.implemented, hasHandler: s.implemented ? (typeof s.handler === "function" || registry.has(s.type)) : registry.has(s.type) }));
}

const TIMED_TYPES = [7, 10, 21, 28] as const;

function tryTimed(ctx: EventContext, type: number): EventPacket | null {
  const h = registry.get(type);
  if (!h) return null;
  return h(ctx);
}

/**
 * 天降神物年度守卫（原作 `XXSJTimefhF.dealTufa6`）：1 月 1 日把 ctx 交给 type 33 处理器。
 * 处理器内部完成「已解锁 100012 → 清三项聚合与 objs + 掷出本年 6 件」（原文 dealTufa6 的落点），
 * 并返回直开窗的包；本层拿到包即短路当日概率链（原作 dealTufa6 成功返回 false，不再跑 dealTufa1）。
 * P2-C 之前这里只有「清聚合 + 短路」的占位；现在清聚合归属处理器，保证窗口打开时内容已就绪。
 * 未登记处理器（只加载事件线、未跑 registerDomainEvents 的子集场景）时不干预当日链。
 */
function tryTianjiang(ctx: EventContext): EventPacket | null {
  const d = ctx.date;
  if (!d || d.month !== 1 || d.day !== 1) return null;
  const h = registry.get(33);
  if (!h) return null;
  return h(ctx);
}

/**
 * 出生公告前置：ctx.bornIds 非空（当日有新生儿出世）时先把 ctx 交给 type 3（生育）处理器。
 * 命中则本包排在当日其它事件包之前返回（原作 1109 新生儿窗上层承接）；处理器未实现或返回 null 时
 * 不吞掉当日，照常走下面的定时型/概率链判定顺序。
 */
function tryBirthAnnouncement(ctx: EventContext): EventPacket | null {
  const born = ctx.bornIds;
  if (!born || born.length === 0) return null;
  const h = registry.get(3);
  if (!h) return null;
  return h(ctx);
}

/**
 * 当日链（不含出生公告）：定时型 → 概率链，至多 1 个包。
 * 与出生公告正交：出生日也要照跑本函数，见 runDailyEventChain 注释。
 */
function runDayChain(ctx: EventContext): EventPacket[] {
  const d = ctx.date;
  if (!d) return [];
  // 定时型（原作在进位后、结算钩子前按原日期直触发，不消耗概率链序号）。
  if (d.month === 6 && d.day === 6) { const p = tryTimed(ctx, 7); if (p) return [p]; }
  if (d.month === 8 && d.day === 8) { const p = tryTimed(ctx, 10); if (p) return [p]; }
  if ([28, 24, 20, 16, 12].includes(d.day)) { const p = tryTimed(ctx, 21); if (p) return [p]; }
  if (d.month === 3 && d.day === 3) { const p = tryTimed(ctx, 28); if (p) return [p]; }
  // 概率链：每月 1/11/21 日。
  if (d.day % 10 !== 1) return [];
  // 天降神物（33）不参与 dealReceive 分发：命中即短路，未命中（未解锁/非 1 月 1 日）继续概率链。
  const tianjiang = tryTianjiang(ctx);
  if (tianjiang) return [tianjiang];
  // 平衡层减密：跳过日（仅原链日、1 日恒不跳过）只跑白名单类型，其余类型不调用、不消耗 RNG。
  // DEFAULTS 下 skipDays 为空 → 与下方原循环逐字一致。
  const rule = eventChainRule();
  if (rule.skipDays.length > 0 && d.day !== 1 && rule.skipDays.includes(d.day)) {
    for (const type of rule.exempt) {
      const h = registry.get(type);
      if (!h) continue;
      const packet = h(ctx);
      if (packet) return [packet];
    }
    return [];
  }
  for (let type = 1; type <= 32; type++) {
    const h = registry.get(type);
    if (!h) continue;
    const packet = h(ctx);
    if (packet) return [packet];
  }
  return [];
}

/**
 * 每日事件链入口：返回本日命中的事件包数组（出生包在前，至多 2 个）。
 * 出生公告不吞当日：见文件头 4)。传给出生日链的 ctx 清空 bornIds，
 * 避免概率链中的 type 3 再次命中、把同一个公告重复发一遍。
 */
export function runDailyEventChain(ctx: EventContext): EventPacket[] {
  const birth = tryBirthAnnouncement(ctx);
  const hasBorn = (ctx.bornIds?.length ?? 0) > 0;
  const rest = runDayChain(hasBorn ? { ...ctx, bornIds: [] } : ctx);
  return birth ? [birth, ...rest] : rest;
}

export { TIMED_TYPES };
