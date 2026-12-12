/**
 * 33 槽位表：type 1..33 与原作 dealReceive 编号一一对应。
 * implemented=true 的 9 类由 handlers.ts 实现；其余 handler=null 并写明原因与归属线。
 * 槽位表只登记元信息，运行时命中查找走 chain.ts 的 registry（setEventHandler 可覆盖）。
 */
import type { EventHandler } from "./types.js";
import {
  tinengTrainHandler, medicinalBathHandler, teachSonHandler, qiyunTuiyanHandler,
  xianluHandler, joinChixiHandler, lianhuaStoneHandler, gujiyuluHandler, damengHandler,
} from "./handlers.js";

export interface EventSlotInfo {
  type: number;
  /** 事件名（本线自撰短题，与原作窗口一一对应类型） */
  title: string;
  implemented: boolean;
  /** 未实现归属线；已实现填「事件线」 */
  ownerLine: string;
  /** 未实现原因（已实现类留空字符串） */
  reason: string;
  handler?: EventHandler | null;
}

function slot(type: number, title: string, ownerLine: string, reason: string): EventSlotInfo {
  return { type, title, implemented: false, ownerLine, reason, handler: null };
}
function impl(type: number, title: string, handler: EventHandler): EventSlotInfo {
  return { type, title, implemented: true, ownerLine: "事件线", reason: "", handler };
}

export const EVENT_SLOTS: EventSlotInfo[] = [
  slot(1, "缘分", "成员线后续批次", "婚配事件链（相遇/婚礼/生育前置）归成员线后续批次，本线不实现。"),
  slot(2, "产业", "经营线后续批次", "七类产业事件（灵田/药园/矿脉/宝楼/灵市/仙坊/神宝阁）归经营线后续批次。"),
  slot(3, "生育", "成员线后续批次", "灵胎孕育归成员线后续批次。"),
  slot(4, "宝物", "P2", "宝物事件涉及掉落池与装备面，归 P2。"),
  slot(5, "图腾守护", "经营线后续批次", "图腾守护四分支（机缘/顿悟/际遇/拔高修为）归经营线后续批次。"),
  slot(6, "猎兽", "P2", "猎兽战斗归 P2。"),
  slot(7, "印记觉醒", "成员线后续批次", "印记觉醒（6 月 6 日固定）归成员线后续批次。"),
  slot(8, "奇物", "经营线后续批次", "奇物获取归经营线后续批次。"),
  impl(9, "体能训练", tinengTrainHandler),
  impl(10, "药浴", medicinalBathHandler),
  slot(11, "奇物商人", "经营线后续批次", "奇物商人归经营线后续批次。"),
  slot(12, "增进感情", "成员线后续批次", "夫妻感情事件归成员线后续批次。"),
  impl(13, "指点后辈", teachSonHandler),
  slot(14, "初入丹道", "P2", "三职业（丹道）归 P2，本线不实现丹道两件套。"),
  slot(15, "丹道精进", "P2", "三职业（丹道）归 P2。"),
  slot(16, "切磋", "P2", "切磋战斗归 P2。"),
  slot(17, "初入符道", "P2", "三职业（符道）归 P2。"),
  slot(18, "符道精进", "P2", "三职业（符道）归 P2。"),
  slot(19, "印记变化", "成员线后续批次", "印记变化归成员线后续批次。"),
  impl(20, "气运推演", qiyunTuiyanHandler),
  impl(21, "仙路", xianluHandler),
  slot(22, "除恶", "P2", "除恶战斗归 P2。"),
  impl(23, "受邀吃席", joinChixiHandler),
  impl(24, "炼化灵石", lianhuaStoneHandler),
  slot(25, "出售丹药", "P2", "出售丹药与丹道职业面耦合，归 P2。"),
  slot(26, "出售符箓", "P2", "出售符箓与符道职业面耦合，归 P2。"),
  impl(27, "古籍语录", gujiyuluHandler),
  impl(28, "美梦", damengHandler),
  slot(29, "购买功法", "功法线后续批次", "购买功法归功法线后续批次。"),
  slot(30, "全员访敌", "P2", "全员访敌战斗归 P2。"),
  slot(31, "初入炼器", "P2", "三职业（炼器）归 P2。"),
  slot(32, "炼器精进", "P2", "三职业（炼器）归 P2。"),
  slot(33, "天降神物", "P2", "天降神物走直开窗（不走 1102 分发），归 P2；链中仅做年度清聚合守卫。"),
];

export function slotOf(type: number): EventSlotInfo | undefined {
  return EVENT_SLOTS.find((s) => s.type === type);
}
