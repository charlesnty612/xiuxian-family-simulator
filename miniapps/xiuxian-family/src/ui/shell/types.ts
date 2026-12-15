import type { ReactElement } from "react";
import type { SaveData } from "../../core/index.js";

/**
 * 窗口层共享类型（契约 P1-接口与边界.md §3 的形状在主界面侧的抄写）。
 * 各业务线按契约在自己文件里照抄同一形状，不从本文件导入；结构一致即可互通。
 */

/**
 * 功能栏分组。P2-B 新增「对外」：对手 / 武比 / 历练 / 祖地四个对外系统共用一个分组，
 * 排在「经营」之后（原作 SJHomeh 的对外入口是独立一排，本仓以分组表达）。
 */
export type WindowGroup = "修炼" | "经营" | "对外" | "装备" | "成员" | "系统";

export interface WindowEntry {
  group: WindowGroup;
  label: string;
  order: number;
  /** lz_open.id，按总月数解锁；不填＝始终可见。 */
  openId?: number;
  /**
   * 不走 lz_open 的本地门槛（总月数）。用于原作里由自带字段控制解锁、表里没有
   * 对应 lz_open 行的系统：乾坤宝箱 teXing.yuefen=91（原作未解锁前图标隐藏）。
   * 到期前入口隐藏（与原作「隐藏图标」一致），不出现点不开的空入口。
   */
  minMonths?: number;
}

export interface WindowContext {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
  /**
   * 本线扩展（可选）：由主界面实现的重置入口回调。
   * 契约 §3 的形状里没有“清档”能力，设置窗的重置需要它；
   * 业务线照抄契约形状时可忽略该字段，原样接收不会受影响。
   */
  requestReset?: () => void;
  /**
   * P3 新增（可选）：原作口径加速购买（耗 10 仙晶、qTime=30 分钟、2 倍速），
   * 由主界面接线到 GameSession.tryActivateAcceleration；返回是否成功扣费生效。
   * 业务窗照抄契约时可忽略该字段，原样接收不会受影响。
   */
  activateAcceleration?: () => boolean;
  /** 引导动作收口：动作类步骤完成后通知宿主推进（不命中则 no-op）。 */
  guideAction?: (signal: { windowId: string; eventType?: number; anchors: readonly string[] }) => void;
  /**
   * 多步窗口（事件窗换屏）用（可选）：把「当前屏的包」回写宿主窗口栈，供依赖 payload 的外壳逻辑
   * （如关闭钮引导锚点 closeAnchorFor：缘分相遇→婚礼换屏后应看到最新阶段）使用。
   * 不关心此字段的窗口忽略即可。
   */
  updatePayload?: (payload: unknown) => void;
}

export interface WindowDescriptor {
  id: string;
  title: string;
  render: (ctx: WindowContext) => ReactElement;
  layer?: "window" | "popup";
  modal?: boolean;
  /**
   * 外壳尺寸档（改造规范 §5）：sm＝窄对话框，md＝默认，lg＝宽表/长列表。
   * 只影响横屏/桌面的宽度（竖屏一律贴底全宽），由外壳统一处理，窗口内容不参与。
   */
  size?: "sm" | "md" | "lg";
  /**
   * 是否允许玩家关闭（不填＝允许）。开局三页向导设为 false：
   * 原作 WKaishi1 没有关闭钮，开局未完成时它就是主界面；本地若留 × 又没有别的入口补完，
   * 玩家会落到空族谱的主界面且无从恢复（P3 首轮实测的后果）。
   */
  dismissible?: boolean;
  entry?: WindowEntry;
}

/** 事件契约 §5（主界面侧抄写一份，不与事件线互相导入）。 */
export interface EventPacket {
  type: number;
  kind?: number;
  roleIds?: number[];
  payload?: unknown;
}

export interface WindowInstance {
  instanceId: number;
  descriptorId: string;
  payload: unknown;
}
