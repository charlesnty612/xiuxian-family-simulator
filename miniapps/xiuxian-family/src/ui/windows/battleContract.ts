/**
 * 战斗窗对外契约（P2-接口与边界 §10「战斗窗契约」的落地）：
 * 发起方（对手家族 / 武比 / 历练 / 战斗类事件）只构造 payload 并 open("battle.zhandou", payload)，
 * 战斗窗自己跑数值、自己渲染，玩家关闭结算时回调 onFinish(result)；
 * 战斗窗**不写业务存档**，收服/剿灭/掉宝/称号积分一律由发起方的 onFinish 闭包落盘。
 *
 * 该文件由集成方（本批任务负责人）维护，五条子线只读共用，避免各线互相 import 窗口类型。
 */
import type { FighterStats } from "../../core/battle.js";
import type { BattleKind, BattleRunResult } from "../../core/battleFlow.js";

export const ZHANDOU_WINDOW_ID = "battle.zhandou";

export interface ZhandouEnemySpec {
  name: string;
  stats: FighterStats;
}

export interface ZhandouFinish {
  /** true = 我方胜（原作 fun(isWin)） */
  win: boolean;
  /** 出手次数（原作 curHuihe） */
  rounds: number;
  /** 死亡的敌方下标，对齐 payload.enemies */
  deadEnemyIndexes: number[];
  /** 死亡的我方成员 id */
  deadRoleIds: number[];
  /** 完整战报（逐次出手），供发起方写生平/掉宝时参考 */
  result: BattleRunResult;
}

export interface ZhandouPayload {
  kind: BattleKind;
  /** 窗口标题（如「讨伐狼谷郑家」） */
  title: string;
  /** 副标题/来源说明（展示用，可为空） */
  subtitle?: string;
  /** 我方参战成员 id（≤6） */
  roleIds: number[];
  /** 敌方单位（≤6），顺序即敌方站位 1..6 */
  enemies: ZhandouEnemySpec[];
  /** 我方指定站位：roleId -> 站位 seq(1..6) */
  rolePos?: Record<number, number>;
  /** 武比口径（敌方吃丹药、不吃符箓）；缺省按 kind 推导 */
  wubi?: boolean;
  /** 玩家关闭结算时回调；发起方在此落盘 */
  onFinish: (finish: ZhandouFinish) => void;
}

export function asZhandouPayload(raw: unknown): ZhandouPayload | null {
  if (!raw || typeof raw !== "object") return null;
  // 直开窗信封解包（P3 取证/事件直开形态）：壳层事件分发把整包作窗口 payload 传入，
  // 当 raw 本身不是战斗载荷、但 raw.payload 是时，解包一层再验。产品发起方走 openZhandou 直传，
  // 不受此影响（直传形态优先）。
  const direct = raw as Partial<ZhandouPayload>;
  const envPayload = (raw as { payload?: unknown }).payload;
  const env = envPayload && typeof envPayload === "object" && envPayload !== null
    ? envPayload as { zhandou?: unknown }
    : null;
  const p: Partial<ZhandouPayload> = typeof direct.kind === "string"
    ? direct
    : env && env.zhandou && typeof env.zhandou === "object"
      ? env.zhandou as Partial<ZhandouPayload>
      : envPayload && typeof envPayload === "object" && envPayload !== null
        ? envPayload as Partial<ZhandouPayload>
        : direct;
  if (typeof p.kind !== "string") return null;
  if (!Array.isArray(p.roleIds) || !Array.isArray(p.enemies)) return null;
  if (p.roleIds.length === 0 || p.enemies.length === 0) return null;
  return p as ZhandouPayload;
}

/** 发起战斗：只做 open 转发，不改存档。 */
export function openZhandou(
  ctx: { open: (id: string, payload?: unknown) => void },
  payload: ZhandouPayload,
): void {
  ctx.open(ZHANDOU_WINDOW_ID, payload);
}
