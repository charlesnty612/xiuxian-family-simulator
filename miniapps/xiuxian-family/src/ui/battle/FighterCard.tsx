/**
 * 立绘战斗卡（V2 §3.4）：用真实角色头像卡 + 品阶光环替代 CSS 火柴人。
 *
 * 与 `Skeleton` 的关系：
 * - 两者共用同一套对外契约：`data-testid="battle-fighter"` / `data-side` / `data-pose`，
 *   名牌（`.wx-battle-plate`）与血条（`.wx-battle-hpbar`）的 DOM 结构也保持一致，
 *   因此 BattleScene 可以按「有没有头像数据」在两者之间无缝切换；
 * - 没有头像数据的单位（敌方灵兽、只有数值没有成员行的对手）继续走 Skeleton，
 *   它的骨骼层级与单测不变量都不受影响。
 *
 * 表现：
 * - 出手（is-attack）：立绘前冲 + 一道水墨剑气；
 * - 受击（is-hurt）：红闪 + 后仰；
 * - 阵亡（is-dead）：倾倒淡出；胜/负沿用阵营方向的微倾。
 * - reduced-motion 下与 Skeleton 同口径：一律降级 idle、动画全关。
 */
import type { CSSProperties } from "react";
import type { AvatarRoleInput } from "../assets/index.js";
import { Avatar } from "../components/index.js";
import { decidePose, useReducedMotion, type SkeletonPose } from "./Skeleton.js";

export interface FighterCardProps {
  side: "role" | "enemy";
  pose: SkeletonPose;
  name: string;
  hp: number;
  hpMax: number;
  /** 真实角色头像入参（成员行回填）；缺它就别用这张卡。 */
  avatarRole: AvatarRoleInput;
  /** 品阶 1..6（lz_realm.grade），决定光环配色；缺省用阵营色。 */
  grade?: number;
}

/** 纯函数：血量百分比（0..100，整数）；上限为 0 时按 0 处理。 */
export function hpPercentOf(hp: number, hpMax: number): number {
  const max = Math.max(0, Math.round(hpMax));
  if (max <= 0) return 0;
  const cur = Math.max(0, Math.min(max, Math.round(hp)));
  return Math.round((cur / max) * 100);
}

export function FighterCard({ side, pose, name, hp, hpMax, avatarRole, grade }: FighterCardProps) {
  const reduced = useReducedMotion();
  const actualPose = decidePose(pose, reduced);
  const safeMax = Math.max(0, Math.round(hpMax));
  const safeHp = Math.max(0, Math.min(safeMax, Math.round(hp)));
  const pct = hpPercentOf(hp, hpMax);
  const cardStyle = { "--wx-fighter-tone": side === "role" ? "var(--wx-jade)" : "var(--wx-cinnabar)" } as CSSProperties;
  const gradeClass = typeof grade === "number" && grade >= 1 && grade <= 6 ? " wx-grade-" + grade : "";

  return (
    <div
      className={"wx-battle-fighter wx-battle-fighter-" + side + " wx-battle-card" + gradeClass + " is-" + actualPose}
      style={cardStyle}
      data-testid="battle-fighter"
      data-side={side}
      data-pose={actualPose}
      data-grade={typeof grade === "number" ? String(grade) : undefined}
      role="group"
      aria-label={name + " " + safeHp + "/" + safeMax}
    >
      <div className="wx-battle-card-art" data-bone="card">
        {/* 品阶光环：纯装饰，品阶缺失时退化为阵营色 */}
        <span className="wx-battle-card-halo" aria-hidden="true" />
        <Avatar role={avatarRole} size={56} alt="" className="wx-battle-card-avatar" />
        {/* 出手时才显形的水墨剑气（is-attack 下由 CSS 触发） */}
        <span className="wx-battle-card-slash" aria-hidden="true" />
      </div>

      <div className="wx-battle-plate">
        <span className="wx-battle-name">{name}</span>
        <span className="wx-battle-hp-text">{safeHp + "/" + safeMax}</span>
      </div>
      <div
        className="wx-battle-hpbar"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={safeMax}
        aria-valuenow={safeHp}
        aria-label={name + " 生命"}
      >
        <span className="wx-battle-hpfill" style={{ width: pct + "%" }} />
      </div>
    </div>
  );
}

export default FighterCard;
