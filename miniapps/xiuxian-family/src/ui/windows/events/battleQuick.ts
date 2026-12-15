/**
 * 战斗「速战」分流（第 4 批 R18 · M4 中后期减负）。
 *
 * 背景：6 猎兽 / 16 切磋 / 22 除恶 / 30 访敌在中后期合计约 2.7 场/年，每场玩家都要
 * 「点选项 → 开战 → 看完/跳过演出 → 关窗」四下，且战斗内没有决策（选敌固定、阵位只影响挨打顺序）。
 * 减少的是点击税，不是乐趣——所以把「没有决策价值」的仗交给 applier 里的自动模拟（结果屏、
 * 战果卡、音效照旧），只把关键战留在手操战斗窗里。
 *
 * 红线（保 Bot 4 组逐字节基线）：
 * - 本模块只有纯函数：无会话状态、不掷 rng、不写存档、不改选项 id/文案/顺序；
 * - 关键战标记全部从**处理器已掷定**的 details 派生（首猎 `first`、除恶 `evilType`、访敌 type 30），
 *   绝不新增 handler 随机抽取；
 * - 判定只在 EventWindow 的点击与渲染路径上生效；Bot 直接调 applyEventOption，不经过这里。
 *
 * 关键战口径（标签与分流同一数据源：**有标签 = 速战也替你打不了**，没有标签 = 点下去直接结算）：
 * - 首次猎兽（`details.first === true`，剧情强敌，一局只有一次）；
 * - 高危除恶（`details.evilType >= 4`，高度 / 极度 / 致命危险）；
 * - 全员访敌（type 30，兽潮压境，族运相关）。
 *
 * 刻意不做「每种战斗的首次遭遇仍手操」：那需要会话记忆，刷新会丢、重开新档不会清，
 * 玩家按标签根本猜不到这一场会不会切战斗窗。偏好默认关闭，新玩家在关掉之前本来就场场手操。
 */
import type { EventPacket } from "../../../core/events/types.js";

/** 启动「速战」时这一档战斗走哪条路（manual = 切手操战斗窗；quick = applier 自动模拟）。 */
export type BattleQuickDecision = "manual" | "quick";

const BATTLE_TYPES: ReadonlySet<number> = new Set([6, 16, 22, 30]);

/** 核心层战斗档文案里承诺「会开战斗窗」的括注（速战时在展示层改写，core 文案不动）。 */
const MANUAL_WINDOW_HINT = "（开战斗窗，逐手打完再结算）";
const QUICK_HINT = "（速战：自动模拟，直接出战果）";

/** 该事件包的类型是否属于四类战斗（不论这一档是不是出手档）。 */
export function isBattleEventType(eventType: number): boolean {
  return BATTLE_TYPES.has(eventType);
}

/** 关键战展示名（选项按钮旁的「需手操」小标签）；非关键战返回空串。 */
export function battleKeyTagOf(packet: EventPacket): string {
  if (packet.type === 30) return "兽潮";
  const details = (packet.payload?.details ?? {}) as Record<string, unknown>;
  if (packet.type === 6 && details.first === true) return "首次强敌";
  if (packet.type === 22 && typeof details.evilType === "number" && details.evilType >= 4) return "高危";
  return "";
}

/**
 * 速战分流：返回 "quick" 表示这一档战斗直接走 applier 自动模拟，"manual" 表示仍切战斗窗。
 *
 * 只在玩家点「出手 / 迎战」档时调用（婉拒档没有战斗，走原结算路径）。
 * 关键战（首猎 / 高危除恶 / 兽潮）永远手操；其余战斗在速战偏好开启时自动结算。
 */
export function battleQuickDecision(
  packet: EventPacket,
  prefs: { battleQuickResolve: boolean },
): BattleQuickDecision {
  if (!prefs.battleQuickResolve) return "manual";
  if (!isBattleEventType(packet.type)) return "manual";
  if (battleKeyTagOf(packet) !== "") return "manual";
  return "quick";
}

/**
 * 战斗档的展示文案：速战时不能还写着「开战斗窗」——点击根本不切窗，文案要如实说。
 * 只改展示层，core 选项 label 原样保留（Bot 与存档读的是 core 文案）。
 */
export function battleChoiceLabel(label: string, decision: BattleQuickDecision): string {
  if (decision !== "quick") return label;
  return label.includes(MANUAL_WINDOW_HINT)
    ? label.replace(MANUAL_WINDOW_HINT, QUICK_HINT)
    : label + QUICK_HINT;
}
