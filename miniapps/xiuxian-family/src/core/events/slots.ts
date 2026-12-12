/**
 * 33 槽位表：type 1..33 与原作 dealReceive 编号一一对应。
 * implemented=true 的 19 类＝handlers.ts 的内置 9 类（impl）＋ P1 第二批四条领域线的 10 类（domainSlot）：
 *   婚育血脉 1/3/12、成员 7/19、经营 2/5/8/11、功法 29。
 * 领域线不在这里握手：domainSlot 只登记「已实现 + 归属线」，处理器与结算器由集成层调用
 * domainRegistry.registerDomainEvents 挂到 chain/apply 的运行时表（GameSession 构造时执行）。
 * 其余 slot 为未实现，handler=null 并写明原因与归属线。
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
/**
 * 领域线槽位：本批已实现，但处理器不在本文件挂——由 registerDomainEvents 写进运行时 registry，
 * 故 handler 留 undefined（slotStatus 的 hasHandler 以 registry 为准）。
 */
function domainSlot(type: number, title: string, line: string): EventSlotInfo {
  return { type, title, implemented: true, ownerLine: line, reason: "", handler: undefined };
}

export const EVENT_SLOTS: EventSlotInfo[] = [
  domainSlot(1, "缘分", "婚育血脉"),
  domainSlot(2, "产业", "经营线"),
  domainSlot(3, "生育", "婚育血脉"),
  slot(4, "宝物", "P2", "宝物事件涉及掉落池与装备面，归 P2。"),
  domainSlot(5, "图腾守护", "经营线"),
  slot(6, "猎兽", "P2", "猎兽战斗归 P2。"),
  domainSlot(7, "印记觉醒", "成员线接续"),
  domainSlot(8, "奇物", "经营线"),
  impl(9, "体能训练", tinengTrainHandler),
  impl(10, "药浴", medicinalBathHandler),
  domainSlot(11, "奇物商人", "经营线"),
  domainSlot(12, "增进感情", "婚育血脉"),
  impl(13, "指点后辈", teachSonHandler),
  slot(14, "初入丹道", "P2", "三职业（丹道）归 P2，本线不实现丹道两件套。"),
  slot(15, "丹道精进", "P2", "三职业（丹道）归 P2。"),
  slot(16, "切磋", "P2", "切磋战斗归 P2。"),
  slot(17, "初入符道", "P2", "三职业（符道）归 P2。"),
  slot(18, "符道精进", "P2", "三职业（符道）归 P2。"),
  domainSlot(19, "印记变化", "成员线接续"),
  impl(20, "气运推演", qiyunTuiyanHandler),
  impl(21, "仙路", xianluHandler),
  slot(22, "除恶", "P2", "除恶战斗归 P2。"),
  impl(23, "受邀吃席", joinChixiHandler),
  impl(24, "炼化灵石", lianhuaStoneHandler),
  slot(25, "出售丹药", "P2", "出售丹药与丹道职业面耦合，归 P2。"),
  slot(26, "出售符箓", "P2", "出售符箓与符道职业面耦合，归 P2。"),
  impl(27, "古籍语录", gujiyuluHandler),
  impl(28, "美梦", damengHandler),
  domainSlot(29, "购买功法", "功法线接续"),
  slot(30, "全员访敌", "P2", "全员访敌战斗归 P2。"),
  slot(31, "初入炼器", "P2", "三职业（炼器）归 P2。"),
  slot(32, "炼器精进", "P2", "三职业（炼器）归 P2。"),
  slot(33, "天降神物", "P2", "天降神物走直开窗（不走 1102 分发），归 P2；链中仅做年度清聚合守卫。"),
];

export function slotOf(type: number): EventSlotInfo | undefined {
  return EVENT_SLOTS.find((s) => s.type === type);
}
