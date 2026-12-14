/**
 * 程序化骨骼小人（P3-F）：DOM 分层部件，每个部件以关节 transform-origin 旋转。
 *
 * 层级：figure
 *   ├ 大腿 thigh ─ 小腿 shin（膝关节在 shin 顶部）
 *   ├ 躯干 torso（骨盆为轴）
 *   │   ├ 上臂 upper arm ─ 前臂 forearm（肘关节在 forearm 顶部）
 *   │   └ 头 head（颈部为轴）
 *   └ 灵兽：beastImg 作为躯干内的图片部件，仍随 torso 一起旋转，不是整图平移。
 *
 * 动效口径：P3-接口与边界 §5.5（真正的骨骼层级、待机/出手/受击/死亡/胜负可辨认）
 * 与 §5.6（prefers-reduced-motion 退化）。reduced-motion 下 decidePose 一律降级 idle，
 * CSS 媒体查询再关掉呼吸与位移，保证静态可读。
 */
import { useEffect, useState, type CSSProperties, type SyntheticEvent } from "react";
import { FALLBACK_ART_URL, beastArt, type ArtRef } from "../assets/index.js";

export type SkeletonPose = "idle" | "attack" | "hurt" | "dead" | "win" | "lose";

export interface SkeletonProps {
  side: "role" | "enemy";
  pose: SkeletonPose;
  /** 色板键（role/enemy/gold/jade/cinnabar/ink）或任意 CSS 颜色；缺省按阵营取色 */
  tone?: string;
  name: string;
  hp: number;
  hpMax: number;
  /** 灵兽图：beastArt 的 img 键或已解析的 ArtRef；给了就替换躯干的衣袍部件 */
  beastImg?: number | string | ArtRef;
}

const TONE_VARS: Record<string, string> = {
  role: "var(--wx-jade)",
  enemy: "var(--wx-cinnabar)",
  gold: "var(--wx-gold)",
  jade: "var(--wx-jade)",
  cinnabar: "var(--wx-cinnabar)",
  ink: "var(--wx-ink)",
};

/** 纯函数：reduced-motion 时任何姿态都降级为静态待机。 */
export function decidePose(pose: SkeletonPose, reducedMotion: boolean): SkeletonPose {
  return reducedMotion ? "idle" : pose;
}

/** SSR/无 matchMedia 环境安全地读取 reduced-motion 偏好。 */
export function prefersReducedMotionNow(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/** 订阅系统 reduced-motion 偏好；SSR 初始为 false。 */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(prefersReducedMotionNow);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    let mq: MediaQueryList;
    try {
      mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    } catch {
      return;
    }
    const onChange = (event: MediaQueryListEvent): void => setReduced(event.matches);
    setReduced(mq.matches);
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    }
    if (typeof mq.addListener === "function") {
      mq.addListener(onChange);
      return () => mq.removeListener(onChange);
    }
    return;
  }, []);
  return reduced;
}

function toneColor(tone: string | undefined, side: SkeletonProps["side"]): string {
  if (tone) return TONE_VARS[tone] ?? tone;
  return side === "role" ? "var(--wx-jade)" : "var(--wx-cinnabar)";
}

function beastRefOf(value: number | string | ArtRef | undefined): ArtRef | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === "object") return value;
  if (typeof value === "string" && value.trim() === "") return undefined;
  return beastArt(value);
}

function handleBeastError(event: SyntheticEvent<HTMLImageElement>): void {
  const img = event.currentTarget;
  img.onerror = null;
  if (img.dataset.artFallback === "1") return;
  img.dataset.artFallback = "1";
  img.src = FALLBACK_ART_URL;
}

export function Skeleton({ side, pose, tone, name, hp, hpMax, beastImg }: SkeletonProps) {
  const reduced = useReducedMotion();
  const actualPose = decidePose(pose, reduced);
  const beast = beastRefOf(beastImg);
  const safeMax = Math.max(0, Math.round(hpMax));
  const safeHp = Math.max(0, Math.min(safeMax, Math.round(hp)));
  const pct = safeMax > 0 ? Math.round((safeHp / safeMax) * 100) : 0;
  const color = toneColor(tone, side);
  const fighterStyle = { "--wx-fighter-tone": color } as CSSProperties;

  return (
    <div
      className={"wx-battle-fighter wx-battle-fighter-" + side + " is-" + actualPose}
      style={fighterStyle}
      data-testid="battle-fighter"
      data-side={side}
      data-pose={actualPose}
      role="group"
      aria-label={name + " " + safeHp + "/" + safeMax}
    >
      <div className="wx-battle-figure" data-bone="root">
        <div className="wx-battle-part wx-battle-thigh wx-battle-thigh-l" data-bone="thigh-l">
          <div className="wx-battle-part wx-battle-shin wx-battle-shin-l" data-bone="shin-l" />
        </div>
        <div className="wx-battle-part wx-battle-thigh wx-battle-thigh-r" data-bone="thigh-r">
          <div className="wx-battle-part wx-battle-shin wx-battle-shin-r" data-bone="shin-r" />
        </div>

        <div className={"wx-battle-part wx-battle-torso" + (beast ? " has-beast" : "")} data-bone="torso">
          {beast ? (
            <img
              className="wx-battle-beast"
              src={beast.url}
              alt=""
              draggable={false}
              decoding="async"
              data-art-key={beast.key}
              onError={handleBeastError}
            />
          ) : (
            <div className="wx-battle-robe" data-bone="robe" />
          )}

          <div className="wx-battle-part wx-battle-arm wx-battle-arm-l" data-bone="upper-arm-l">
            <div className="wx-battle-part wx-battle-forearm wx-battle-forearm-l" data-bone="forearm-l" />
          </div>
          <div className="wx-battle-part wx-battle-arm wx-battle-arm-r" data-bone="upper-arm-r">
            <div className="wx-battle-part wx-battle-forearm wx-battle-forearm-r" data-bone="forearm-r" />
          </div>

          <div className="wx-battle-part wx-battle-head" data-bone="head">
            <span className="wx-battle-face" data-bone="face" />
          </div>
        </div>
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
