/**
 * 事件战斗中继（手操战斗）：把「事件包 + 选项」翻译成战斗窗要的开战计划。
 *
 * 契约：
 * - 本文件纯函数（不碰 DOM、不写存档、不掷 rng）：
 *   事件窗点战斗档 → 这里给计划 → 战斗窗（battle.zhandou）逐手打完 → 结果经
 *   applyEventOption(ctx, packet, optionId, { battle }) 回传给原 applier 落盘；
 * - 非战斗档（婉拒 / 避战 / 普通选项）与缺名单的包返回 null，窗口照旧直接结算
 *   （缺名单时由 applier 给出失败文案，不在这里静默吞掉）；
 * - 自动选择（autoPickEvents）不走本中继，直接用 applier 内的 runBattle 自动模拟。
 */
import type { EventBattlePlan, EventContext, EventPacket } from "./types.js";
import { eventEnemiesOf } from "./domain/battleEvents.js";
import { visitBattlePlanOf } from "./domain/duishou.js";

/** 该档是否要走手操战斗（是则返回开战计划；null = 普通结算）。 */
export function eventBattlePlanOf(
  ctx: EventContext, packet: EventPacket, optionId: string,
): EventBattlePlan | null {
  const opt = packet.payload?.options.find((o) => o.id === optionId);
  if (!opt) return null;
  if (opt.applySpec?.decline === true) return null;
  if (packet.type === 30) return visitBattlePlanOf(ctx, packet, optionId);
  if (packet.type !== 6 && packet.type !== 16 && packet.type !== 22) return null;
  if (opt.applySpec?.fight !== true) return null;
  const roleIds = (packet.roleIds ?? []).filter((id): id is number => typeof id === "number" && id > 0);
  const enemies = eventEnemiesOf(packet);
  if (roleIds.length === 0 || enemies.length === 0) return null;
  const kind = packet.type === 6 ? "hunt" : packet.type === 16 ? "duel" : "evil";
  const fallbackTitle = packet.type === 6 ? "猎兽" : packet.type === 16 ? "切磋" : "除恶";
  return {
    kind,
    title: packet.payload?.title || fallbackTitle,
    subtitle: "对手：" + enemies.map((e) => e.name).join("、"),
    roleIds,
    enemies,
  };
}
