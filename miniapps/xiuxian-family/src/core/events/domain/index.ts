/**
 * 四条领域线的统一登记入口（P1 第二批集成层）。
 * 各线只导出 domain 常量（{ line, handlers, appliers }），互不 import；本文件是唯一把它们
 * 装进运行时的地方：处理器进 chain 的 registry，结算器进 apply 的自定义结算器表，
 * 同时把 EVENT_SLOTS 的槽位元信息改成已实现（registerDomainEvents 语义）。
 *
 * 登记面（19 类）：婚育血脉 1/3/12、成员 7/19、经营 2/5/8/11、功法 29；
 * P2-A 追加 9 类：宝物 4、炼器 31/32、炼丹 14/15/25、制符 17/18/26；
 * P2-B 追加 4 类：猎兽 6、切磋 16、除恶 22（战斗事件线）、全员访敌 30（对手家族线）。
 * registerDomainEvents 幂等：重复调用结果不变、不重复追加，故 GameSession 每次构造都调用是安全的
 *（测试里多次新建会话、浏览器里刷新页面都不会叠加登记）。
 *
 * 登记顺序固定为婚育→成员→经营→功法，便于回传与排查时复现槽位 ownerLine。
 */
import { registerDomainEvents, type DomainEvents, type DomainRegistrationResult } from "../domainRegistry.js";
import { domain as battleEventsDomain } from "./battleEvents.js";
import { domain as duishouDomain } from "./duishou.js";
import { domain as shenwuDomain } from "./shenwu.js";
import { domain as baowuDomain } from "./baowu.js";
import { domain as cultivationDomain } from "./cultivation.js";
import { domain as lianqiDomain } from "./lianqi.js";
import { domain as liandanDomain } from "./liandan.js";
import { domain as zhifuDomain } from "./zhifu.js";
import { domain as economyDomain } from "./economy.js";
import { domain as marriageDomain } from "./marriage.js";
import { domain as rosterDomain } from "./roster.js";

/** 四条领域线（顺序即登记顺序）。 */
export const DOMAIN_LINES: readonly DomainEvents[] = [
  marriageDomain as unknown as DomainEvents,
  rosterDomain as unknown as DomainEvents,
  economyDomain as unknown as DomainEvents,
  cultivationDomain as unknown as DomainEvents,
  // P2-A 追加（顺序即登记顺序；ownerLine 见各 domain 的 line 字段）
  baowuDomain as unknown as DomainEvents,
  lianqiDomain as unknown as DomainEvents,
  liandanDomain as unknown as DomainEvents,
  zhifuDomain as unknown as DomainEvents,
  // P2-B 追加：战斗类事件 6 猎兽 / 16 切磋 / 22 除恶
  battleEventsDomain as unknown as DomainEvents,
  // P2-B 追加：全员访敌 30（对手家族线）
  duishouDomain as unknown as DomainEvents,
  // P2-C 追加：天降神物 33（直开窗；年度清聚合与显物在处理器内完成）
  shenwuDomain as unknown as DomainEvents,
];

/** 本批登记进游戏的事件类型（回传与测试断言用）。 */
export const DOMAIN_EVENT_TYPES: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8, 11, 12, 14, 15, 16, 17, 18, 19, 22, 25, 26, 29, 30, 31, 32, 33];

/** 一次性登记四条领域线；幂等，返回每次登记的结果（同线多条时逐条）。 */
export function registerAllDomainEvents(): DomainRegistrationResult[] {
  return DOMAIN_LINES.map((domain) => registerDomainEvents(domain));
}
