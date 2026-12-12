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

export interface EventContext {
  data: SaveData;
  deps: { config: GameConfig; rng: RandomSource };
  date: GameDate;
}

export interface EventResourceCost {
  /** 1 金币 · 2 仙晶 · 3 推演点 · 4 神源 · 5 大阵宝玉（settlement addConst 口径） */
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
  /** 集成注入的结算回调（绑定会话 rng 时由主界面传入；缺省时窗口用默认配置结算） */
  onApply?: (optionId: string) => { ok: boolean; text: string; packet?: unknown };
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
}
