/**
 * 天降神物领域事件（P2-C）：type 33「天降神物」。
 *
 * 原文出处（只读反编译 APK分析中间产物/modules）：
 * - `XXSJTimefhF.dealTufa6`（由 `timeSettlement.settleOneDay` 按原文口径承接）：
 *   1 月 1 日且已解锁 lz_open 100012 时清 `tjshenwuInfo` 三项聚合与 objs，
 *   并直发 1101(33) 开窗——**不走** dealReceive(1..33) 的概率链分发。原文明面上
 *   `dealTufa6` 成功后短路当日 dealTufa1（本文件不改链，仅提供处理器；链侧由集成阶段接入）。
 * - `WTianjiangshenwu.init/shoushenwu`：年度显物的 6 件掷取见 core/shenwu.ts。
 *
 * 本地差异（逐条登记进回传台账）：
 * 1) 处理器内落「清聚合 + 掷 6 件」是原文 dealTufa6 的落点，属于对本层
 *    「处理器只产包不写盘」惯例的唯一例外（年度重置必须在直开窗前完成，否则窗口没内容）；
 *    领取写盘仍只在窗口里做。
 * 2) 原作文案取自静态串表（模块内 `xxTwoCStrgt(203)` 等），静态未知；body/title 自撰。
 * 3) 包上带 `openWindow` 供集成层直开窗口（原作为 1101 直发场景切窗）。
 */
import {
  ensureShenwu, isShenwuUnlocked, prepareShenwuYear, shenwuOffers, SHENWU_WINDOW_ID,
} from "../../shenwu.js";
import type { DomainApplier, EventContext, EventHandler, EventPacket, EventPayload } from "../types.js";

/** 包载荷：EventPayload + 直开窗提示（集成层据此路由，不走 events.popup 选项流）。 */
export interface ShenwuEventPayload extends EventPayload {
  openWindow: string;
}

/**
 * type 33 处理器：非 1 月 1 日或未解锁 100012 → null（不清数据）；
 * 否则年度重置（清三项聚合 + 掷 6 件）并产自动包（requiresPlayerChoice=false、无选项）。
 */
export const shenwuEventHandler: EventHandler = (ctx: EventContext): EventPacket | null => {
  const d = ctx.date;
  if (!d || d.month !== 1 || d.day !== 1) return null;
  if (!isShenwuUnlocked(ctx.data)) return null;
  ensureShenwu(ctx.data);
  // 原文 dealTufa6 落点：年度清聚合与显物在此完成（注释见文件头差异 1）。
  prepareShenwuYear(ctx.data, ctx.deps);
  const offers = shenwuOffers(ctx.data, ctx.deps);
  const paid = offers.filter((o) => o.row.grade !== 6).length;
  const free = offers.length - paid;
  const body = offers.length === 0
    ? "岁首天鼓响了，可神物却未显形——族中香火似有不足。（本年无神物可迎请）"
    : "岁首天鼓一响，神物悬于族庙之上，共显现 " + offers.length + " 件："
      + paid + " 件需以仙晶迎请，" + free + " 件为天赐。窗口已开，可择件迎请，本年镇族。";
  const payload: ShenwuEventPayload = {
    title: "天降神物",
    body,
    requiresPlayerChoice: false,
    options: [],
    details: {
      windowId: SHENWU_WINDOW_ID,
      offers: offers.map((o) => o.row.id),
      paid,
      free,
      aggregates: { speed: 0, exp: 0, tianz: 0 },
    },
    openWindow: SHENWU_WINDOW_ID,
  };
  return { type: 33, payload: payload as unknown as EventPayload };
};

export const domain: {
  line: string;
  handlers: Record<number, EventHandler>;
  appliers: Record<number, DomainApplier>;
} = {
  line: "天降神物",
  handlers: { 33: shenwuEventHandler },
  appliers: {},
};

export default domain;
