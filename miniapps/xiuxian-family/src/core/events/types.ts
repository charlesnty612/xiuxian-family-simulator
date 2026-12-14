/**
 * 随机事件系统公共契约（P1 接口与边界 §5 的事件线落地）。
 * EventContext / EventPacket / EventHandler 形状与契约一致；
 * payload 的展示层结构（标题/正文/选项/结果文案）在本文件集中定义，
 * 主界面集成时可照抄同一形状（契约要求两边各自照抄、不互相导入）。
 */
import type { GameConfig } from "../configRuntime.js";
import type { RandomSource } from "../random.js";
import type { GameDate } from "../clock.js";
import type { SaveData } from "../types.js";
import type { BattleKind, BattleRunResult } from "../battleFlow.js";
import type { FighterStats } from "../battle.js";

export interface EventContext {
  data: SaveData;
  deps: { config: GameConfig; rng: RandomSource };
  date: GameDate;
  /**
   * 事件战斗中继（手操战斗）：玩家在战斗窗逐手打完的结果，由 applyEventOption 的 extra 注入。
   * 缺省时战斗事件由 applier 内部 runBattle 自动模拟（自动选择 / 脚本路径）。
   */
  battle?: BattleRunResult;
  /**
   * 当日出世的新生儿 id（timeSettlement.dayRefresh 在胚胎归零时写入 SettlementEvents.bornIds，
   * 由 GameSession 传入链）。非空时链先给 type 3（生育/出生公告）处理器；处理器缺席或未命中照常续链。
   */
  bornIds?: number[];
}

export interface EventResourceCost {
  /** 1 灵石 · 2 仙晶 · 3 推演点 · 4 神源 · 5 黑曜宝玉（settlement addConst 口径；名字取 core/resourceLabels.ts） */
  type: number;
  amount: number;
  label?: string;
}

export interface EventOption {
  id: string;
  label: string;
  detail?: string;
  cost?: EventResourceCost[];
  /** 奖励预览文案（数值区间等由处理器按表算好） */
  rewardPreview?: string;
  disabled?: boolean;
  disabledReason?: string;
  /** 结算器（applyEventOption）读取的机器字段：档位 id、目标成员、已掷数值等 */
  applySpec?: Record<string, unknown>;
}

export interface EventPayload {
  title: string;
  body: string;
  /** 是否需要玩家在选项间做选择（自动结算型为 false） */
  requiresPlayerChoice: boolean;
  options: EventOption[];
  /** 成功/顺利结算文案（自撰平替，不整段照搬原作窗口长句） */
  successText?: string;
  /** 拒绝选项、或结算为凶时的失败文案 */
  failureText?: string;
  /** 处理器自定义明细：表行 id、已掷数值区间、候选名单等 */
  details?: Record<string, unknown>;
  /**
   * 集成注入的结算回调（绑定会话 rng 时由主界面传入；缺省时窗口用默认配置结算）。
   * 传入当前事件包：多步事件第二步要用上一步返回的包结算，不能再用首包。
   */
  onApply?: (packet: EventPacket, optionId: string, extra?: EventApplyExtra) => ApplyEventResult;
}

/** 结算附加项（当前只有手操战斗结果；缺省走自动模拟）。 */
export interface EventApplyExtra {
  battle?: BattleRunResult;
}

/**
 * 事件战斗计划（手操战斗中继的「开战前」一半）：由事件包 + 选项推导出战斗窗要的名单与敌势。
 * 战斗窗（battle.zhandou）只消费这份计划，不写存档；打完把结果经 EventApplyExtra 回传给结算。
 */
export interface EventBattlePlan {
  kind: BattleKind;
  title: string;
  subtitle?: string;
  roleIds: number[];
  enemies: Array<{ name: string; stats: FighterStats }>;
}

export interface EventPacket {
  /** 1..33，对应原作 dealReceive 编号 */
  type: number;
  /** 分流用（仙路 28/24/20/16/12 等） */
  kind?: number;
  roleIds?: number[];
  payload?: EventPayload;
}

export type EventHandler = (ctx: EventContext) => EventPacket | null;

/** 结算结果（applyEventOption 返回；packet 为更新后的包，窗口据此刷新选项） */
export interface ApplyEventResult {
  ok: boolean;
  text: string;
  packet: EventPacket;
  /**
   * true＝还有下一步：窗口用返回包替换当前包继续显示选项（已结算态清掉）。
   * 多步事件（相遇→婚礼→结算、孕育刷新）中间步不写盘，末步不带 next、只写盘。
   */
  next?: boolean;
  /**
   * true＝本次调用**已经写过存档**（哪怕语义判定为负、ok=false）。
   * 供 applyEventOption 的幂等闸判断「是否已执行」：只看 ok 会漏掉「先落盘、后判定为凶」
   * 的结算器（如 type 20 气运推演的「凶」档：扣推演点 + 写负值，但 ok=!bad 为 false），
   * 那种包会被允许再结算一次，等于二次扣费。不填视为「按 ok 判断」。
   */
  wrote?: boolean;
}

/**
 * 领域结算器（P1-第二批接口与边界 §3 的 DomainApplier 同形）：
 * 由 registerDomainEvents 按事件类型登记，applyEventOption 优先于内置 switch 使用。
 */
export type EventApplier = (ctx: EventContext, packet: EventPacket, optionId: string) => ApplyEventResult;

/**
 * 领域结算器（P1-第二批接口与边界 §3 的 DomainApplier）：与内置 applyEventOption 的单步结算同形，
 * next=true 表示还有下一步（多步包：相遇→婚礼→结算、孕育刷新）。
 * 四条领域线统一从这里取类型，不再各自本地同形定义（避免四处漂移）。
 */
export type DomainApplier = (ctx: EventContext, packet: EventPacket, optionId: string)
  => ApplyEventResult & { next?: boolean };
