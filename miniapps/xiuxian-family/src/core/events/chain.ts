/**
 * 每日事件链编排（原作 timeCount + XXSJTimefhF.dealTufa* + SJHomeTufa.dealReceive）：
 * 1) 定时型先行：6月6日→印记觉醒(7，未实现则跳过)、8月8日→药浴(10)、
 *    day∈{28,24,20,16,12}→仙路(21 五 kind)、3月3日→美梦(28)；定时型命中即返回（原作各走 1101 直达）。
 * 2) 每月 1/11/21 日（day%10==1）走 dealReceive(1..33)：先 1月1日天降守卫
 *    （已解锁 100012 则清三聚合短路，未解锁则跳过续链）→ 缘分起链（type1）→
 *    2..33 依次尝试，未命中下一型；33 过后收尾（return 空数组，原作收尾发 1109 新生儿窗上层承接）。
 * 3) 既非定时日又非 day%10==1 时返回空数组（原作无链日不判定）。
 * 挂载方式见 index.ts 文件头与回传集成清单：不要在本层改 GameSession/timeSettlement。
 */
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

/** 当前 33 槽位命中状态快照（集成与测试断言用）。 */
export function slotStatus(): Array<{ type: number; title: string; implemented: boolean; hasHandler: boolean }> {
  return EVENT_SLOTS.map((s) => ({ type: s.type, title: s.title, implemented: s.implemented, hasHandler: s.implemented ? (typeof s.handler === "function" || registry.has(s.type)) : registry.has(s.type) }));
}

const TIMED_TYPES = [7, 10, 21, 28] as const;

function tryTimed(ctx: EventContext, type: number): EventPacket | null {
  const h = registry.get(type);
  if (!h) return null;
  return h(ctx);
}

/** 天降神物年度守卫：1月1日且已解锁 100012 时清三聚合并短路整链（原作 dealTufa6 返回 false）。 */
function tryTianjiangGuard(ctx: EventContext): boolean {
  const d = ctx.date;
  if (!d || d.month !== 1 || d.day !== 1) return false;
  const open = (ctx.data.base.openIcon ?? []) as number[];
  if (!open.includes(100012)) return false;
  const bag = ctx.data.tjshenwuInfo as unknown as Record<string, unknown>;
  bag.objs = {};
  bag[1] = 0; bag[2] = 0; bag[3] = 0;
  return true;
}

/** 每日事件链入口：返回本日命中的事件包数组（至多 1 个）。 */
export function runDailyEventChain(ctx: EventContext): EventPacket[] {
  const d = ctx.date;
  if (!d) return [];
  // 定时型（原作在进位后、结算钩子前按原日期直触发，不消耗概率链序号）。
  if (d.month === 6 && d.day === 6) { const p = tryTimed(ctx, 7); if (p) return [p]; }
  if (d.month === 8 && d.day === 8) { const p = tryTimed(ctx, 10); if (p) return [p]; }
  if ([28, 24, 20, 16, 12].includes(d.day)) { const p = tryTimed(ctx, 21); if (p) return [p]; }
  if (d.month === 3 && d.day === 3) { const p = tryTimed(ctx, 28); if (p) return [p]; }
  // 概率链：每月 1/11/21 日。
  if (d.day % 10 !== 1) return [];
  if (tryTianjiangGuard(ctx)) return [];
  for (let type = 1; type <= 33; type++) {
    if (type === 33) continue; // 天降走直开窗，不参与 dealReceive 分发命中
    const h = registry.get(type);
    if (!h) continue;
    const packet = h(ctx);
    if (packet) return [packet];
  }
  return [];
}

export { TIMED_TYPES };
