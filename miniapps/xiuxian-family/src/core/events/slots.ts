/**
 * 33 槽位表：type 1..33 与原作 dealReceive 编号一一对应。
 * implemented=true 的 19 类＝handlers.ts 的内置 9 类（impl）＋ P1 第二批四条领域线的 10 类（domainSlot）：
 *   婚育血脉 1/3/12、成员 7/19、经营 2/5/8/11、功法 29；
 *   P2-A 追加 9 类：宝物 4、炼丹 14/15/25、制符 17/18/26、炼器 31/32（归属线写在 ownerLine）；
 *   P2-B 追加 4 类：猎兽 6、切磋 16、除恶 22（战斗类事件）、全员访敌 30（对手家族）；
 *   P2-C 追加 1 类：天降神物 33（直开窗，链中按 1 月 1 日触发）。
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

// 说明：P2-C 接入天降神物后 33 个槽位全部已实现，原先用于登记「未实现槽位」的 slot() 辅助函数
// 已无调用方（noUnusedLocals 会报错），故移除。EventSlotInfo.implemented=false 的表达能力仍保留，
// 后续若新增槽位（原作扩充）可直接用对象字面量登记：{ type, title, implemented: false, ownerLine, reason }。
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
  domainSlot(4, "宝物", "宝物线"),
  domainSlot(5, "图腾守护", "经营线"),
  domainSlot(6, "猎兽", "P2-B 战斗事件"),
  domainSlot(7, "印记觉醒", "成员线接续"),
  domainSlot(8, "奇物", "经营线"),
  impl(9, "体能训练", tinengTrainHandler),
  impl(10, "药浴", medicinalBathHandler),
  domainSlot(11, "奇物商人", "经营线"),
  domainSlot(12, "增进感情", "婚育血脉"),
  impl(13, "指点后辈", teachSonHandler),
  domainSlot(14, "初入丹道", "炼丹线"),
  domainSlot(15, "丹道精进", "炼丹线"),
  domainSlot(16, "切磋", "P2-B 战斗事件"),
  domainSlot(17, "初入符道", "制符线"),
  domainSlot(18, "符道精进", "制符线"),
  domainSlot(19, "印记变化", "成员线接续"),
  impl(20, "气运推演", qiyunTuiyanHandler),
  impl(21, "仙路", xianluHandler),
  domainSlot(22, "除恶", "P2-B 战斗事件"),
  impl(23, "受邀吃席", joinChixiHandler),
  impl(24, "炼化灵石", lianhuaStoneHandler),
  domainSlot(25, "出售丹药", "炼丹线"),
  domainSlot(26, "出售符箓", "制符线"),
  impl(27, "古籍语录", gujiyuluHandler),
  impl(28, "美梦", damengHandler),
  domainSlot(29, "购买功法", "功法线接续"),
  domainSlot(30, "全员访敌", "P2-B 对手家族"),
  domainSlot(31, "初入炼器", "炼器线"),
  domainSlot(32, "炼器精进", "炼器线"),
  domainSlot(33, "天降神物", "天降神物线"),
];

export function slotOf(type: number): EventSlotInfo | undefined {
  return EVENT_SLOTS.find((s) => s.type === type);
}
