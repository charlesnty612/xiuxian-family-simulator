/**
 * 战斗逐手播报 / 连击 / 会心 / 击败 纯函数（R7 M2-1）。
 *
 * 只读 battleFrames 的逐手结果帧，不参与任何结算，也不消耗随机数：
 * - ticker：「攻方 → 守方 -12345」/「… 免疫」/「… 未破防」；
 * - combo：同一方连续打出有效伤害的连手数（换边归零；免疫/未破防归零），≥2 显示「连击 ×N」，≥4 进入 hot 档（更亮金底）；
 * - crit：本手标签含「暴击」→ 会心印章；
 * - defeat：本手 died 非空 → 「击败 名称」印章。
 *
 * 从第 0 帧扫到 cursor-1 求连击，纯函数、无副作用，SSR 与浏览器同口径。
 */
import type { BattleFrame } from "./frames.js";

/** 连击进入「越叠越亮」高亮档的阈值。 */
export const COMBO_HOT = 4;

export type NameResolver = (id: number) => string;

export interface BattleCallout {
  action: number;
  attackerId: number;
  defenderId: number;
  attackerName: string;
  defenderName: string;
  /** 出手方阵营（播报条左侧色条） */
  side: "role" | "enemy";
  /** 本手结果短文案：「-N」/「免疫」/「未破防」 */
  resultText: string;
  /** 播报条整行：「攻方 → 守方 结果」 */
  ticker: string;
  crit: boolean;
  immune: boolean;
  /** 连续有效出手数；无效手（免疫/未破防）为 0 */
  combo: number;
  /** ≥2 时「连击 ×N」，否则空串 */
  comboText: string;
  /** ≥COMBO_HOT 时更亮（金底反白） */
  comboHot: boolean;
  defeatIds: number[];
  defeatNames: string[];
  /** died 非空时「击败 A、B」，否则空串 */
  defeatText: string;
}

/** 是否有效命中（有真实伤害）：免疫与未破防都不计入连击。 */
export function isEffectiveHit(frame: BattleFrame): boolean {
  return frame.damageText !== "" && frame.damageText !== "免疫";
}

/** 结果短文案：伤害原样（-N）、免疫、未破防。 */
export function resultTextOf(frame: BattleFrame): string {
  if (frame.damageText === "免疫") return "免疫";
  if (frame.damageText !== "") return frame.damageText;
  return "未破防";
}

const defaultNameOf: NameResolver = (id) => "#" + id;

/**
 * 计算「播完前 cursor 手（0..cursor-1）」时当前帧的播报状态。
 * cursor ≤ 0 或没有帧时返回 null；cursor 超过帧数时按最后一帧处理。
 */
export function calloutAt(
  frames: readonly BattleFrame[] | null | undefined,
  cursor: number,
  nameOf: NameResolver = defaultNameOf,
): BattleCallout | null {
  if (!Array.isArray(frames) || frames.length === 0) return null;
  const list: readonly BattleFrame[] = frames;
  const raw = typeof cursor === "number" && Number.isFinite(cursor) ? Math.trunc(cursor) : 0;
  const safe = Math.max(0, Math.min(raw, list.length));
  if (safe <= 0) return null;

  let combo = 0;
  let prevSide: "role" | "enemy" | null = null;
  for (let i = 0; i < safe; i += 1) {
    const frame = list[i];
    if (!isEffectiveHit(frame)) {
      combo = 0;
      prevSide = null;
      continue;
    }
    if (prevSide === frame.attackerSide) {
      combo += 1;
    } else {
      combo = 1;
      prevSide = frame.attackerSide;
    }
  }

  const current = list[safe - 1];
  const attackerName = nameOf(current.attackerId);
  const defenderName = nameOf(current.defenderId);
  const resultText = resultTextOf(current);
  const defeatIds = Array.isArray(current.died)
    ? current.died.filter((id) => typeof id === "number" && Number.isFinite(id))
    : [];
  const defeatNames = defeatIds.map((id) => nameOf(id));
  const activeCombo = isEffectiveHit(current) ? combo : 0;

  return {
    action: current.action,
    attackerId: current.attackerId,
    defenderId: current.defenderId,
    attackerName,
    defenderName,
    side: current.attackerSide,
    resultText,
    ticker: attackerName + " → " + defenderName + " " + resultText,
    crit: Array.isArray(current.tags) && current.tags.includes("暴击"),
    immune: current.damageText === "免疫",
    combo: activeCombo,
    comboText: activeCombo >= 2 ? "连击 ×" + activeCombo : "",
    comboHot: activeCombo >= COMBO_HOT,
    defeatIds,
    defeatNames,
    defeatText: defeatNames.length > 0 ? "击败 " + defeatNames.join("、") : "",
  };
}
