/**
 * 战斗表现帧适配器（P3-F）。只读 BattleRunResult，不重算任何战斗数值。
 *
 * 数值来源（src/core/battleFlow.ts 的 BattleActionLog）：
 * - totalToDefender：负值表示对守方造成的实际伤害；>0 的绝对值才显示「-N」。
 * - healToAttacker / reflectToAttacker：吸血/反弹的已发生值，直接显示，不再按公式推算。
 * - segments：键位 101 普通 / 102 免疫 / 103 反弹 / 104 破防 / 105 暴击 / 106 吸血，
 *   标签统一复用 battleFlow.segmentTags，避免两处漂移。
 * - attackerHp / defenderHp：本手结算后的真实血量，按帧快照累计成 hpAfter。
 *
 * 每手只消费一次：log 里重复或倒序的 action 会被丢弃，输出严格按 action 递增，
 * 因此飘字/动画不会把同一手播两遍，也不会因跳过改变最终血量。
 */
import { segmentTags, type BattleRunResult } from "../../core/battleFlow.js";

/** 免疫段键（battle.resolveSingleAttack 的 seg[102]）。 */
export const IMMUNE_SEGMENT_KEY = 102;

export interface BattleFrame {
  /** 第几手（battleFlow 的 action，从 1 起） */
  action: number;
  attackerId: number;
  /** 出手方阵营（来自 log.attackerSide；缺失时按 units 侧别兜底） */
  attackerSide: "role" | "enemy";
  defenderId: number;
  /** 守方飘字：普通/暴击/破防为「-N」；免疫为「免疫」；无伤害为空串 */
  damageText: string;
  /** 攻方吸血飘字：「吸血 +N」 */
  healText?: string;
  /** 攻方反弹飘字：「反弹 -N」 */
  reflectText?: string;
  /** 段位标签（复用 segmentTags，按段键升序） */
  tags: string[];
  /** 本手结束后全体单位的 hp（按 id 快照，未涉及的单位沿用上一帧） */
  hpAfter: Record<number, number>;
  /** 本手造成的阵亡者 id */
  died: number[];
  /** 段位展示名：无标签时「普通」，否则标签以「/」连接 */
  segmentLabel: string;
}

/** 段位展示名：空标签回落到「普通」。 */
export function segmentLabelOf(tags: readonly string[]): string {
  return tags.length > 0 ? tags.join("/") : "普通";
}

function finiteInt(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.trunc(value) : fallback;
}

/** 出手方阵营：优先取 log 的 attackerSide，缺省时按 units 中该单位侧别兜底（最后回落 role）。 */
function attackerSideOf(
  entry: { attackerSide?: unknown },
  attackerId: number,
  units: BattleRunResult["units"],
): "role" | "enemy" {
  if (entry.attackerSide === "enemy") return "enemy";
  if (entry.attackerSide === "role") return "role";
  for (const unit of units) {
    if (unit && unit.id === attackerId) return unit.side === "enemy" ? "enemy" : "role";
  }
  return "role";
}

/**
 * 把一次战斗的结果摊成逐手表现帧。
 * 初始血量取 units.hpMax（战斗从满血开始）；后续只吃 log 里的 attackerHp/defenderHp，
 * 不调用 battle.resolveSingleAttack，也不改 result。
 */
export function battleFrames(result: BattleRunResult | null | undefined): BattleFrame[] {
  if (!result) return [];
  const units = Array.isArray(result.units) ? result.units : [];
  const hp: Record<number, number> = {};
  for (const unit of units) {
    if (!unit || !Number.isFinite(unit.id)) continue;
    hp[unit.id] = Math.max(0, finiteInt(unit.hpMax ?? unit.hp));
  }

  const frames: BattleFrame[] = [];
  let lastAction = 0;
  const log = Array.isArray(result.log) ? result.log : [];
  for (const entry of log) {
    if (!entry) continue;
    const action = finiteInt(entry.action);
    // 同一手只消费一次，且保持 action 单调递增（重复/倒序日志直接丢弃）。
    if (action <= lastAction) continue;
    lastAction = action;

    const attackerId = finiteInt(entry.attackerId, -1);
    const defenderId = finiteInt(entry.defenderId, -1);
    if (attackerId < 0 || defenderId < 0) continue;

    if (hp[attackerId] === undefined) {
      hp[attackerId] = Math.max(0, finiteInt(entry.attackerHpMax ?? entry.attackerHp));
    }
    if (hp[defenderId] === undefined) {
      hp[defenderId] = Math.max(0, finiteInt(entry.defenderHpMax ?? entry.defenderHp));
    }
    hp[attackerId] = Math.max(0, finiteInt(entry.attackerHp, hp[attackerId]));
    hp[defenderId] = Math.max(0, finiteInt(entry.defenderHp, hp[defenderId]));

    const total = finiteInt(entry.totalToDefender);
    const dealt = total < 0 ? -total : 0;
    const segments = entry.segments ?? {};
    const blocked = finiteInt(segments[IMMUNE_SEGMENT_KEY]) > 0;
    const immune = blocked && dealt === 0;
    const heal = finiteInt(entry.healToAttacker);
    const reflect = finiteInt(entry.reflectToAttacker);
    const tags = segmentTags(segments);

    const frame: BattleFrame = {
      action,
      attackerId,
      attackerSide: attackerSideOf(entry, attackerId, units),
      defenderId,
      damageText: immune ? "免疫" : dealt > 0 ? "-" + dealt : "",
      tags,
      hpAfter: { ...hp },
      died: Array.isArray(entry.died) ? [...entry.died] : [],
      segmentLabel: segmentLabelOf(tags),
    };
    if (heal > 0) frame.healText = "吸血 +" + heal;
    if (reflect > 0) frame.reflectText = "反弹 -" + reflect;
    frames.push(frame);
  }
  return frames;
}
