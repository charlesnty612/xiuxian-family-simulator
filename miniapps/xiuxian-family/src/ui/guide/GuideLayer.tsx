import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type { SaveData } from "../../core/types.js";
import { currentGuide, type GuideWindowContext } from "./index.js";

/**
 * 引导层：全屏遮罩 + 目标圈选 + 文案气泡（契约 §2 / P3 §5.1）。
 *
 * - 状态全部来自 currentGuide(data)（纯函数）；本组件不写存档、不推进进度，
 *   「下一步 / 跳过本组」只回调宿主传入的 onAdvance / onSkip（宿主 mutate + flush）。
 * - 显示期间调 onPauseChange(true)，卸载或引导结束时调 onPauseChange(false)；
 *   只释放自己持有的那次暂停（宿主映射 clock.pause/resume("guide")）。
 * - target 为 null、页面里查不到 [data-guide-id=target]（窗口没开／其它线还没加锚点）、
 *   或目标已被别的元素（目标窗/事件弹窗）盖住时，渲染居中气泡 + 整屏遮罩，不阻塞、不卡死
 *   （P3 §5.1「不能卡死」；遮挡判定见 isGuideTargetVisible）。
 * - 无 document 的 SSR 环境直接走居中气泡，保证 renderToStaticMarkup 可断言。
 */

export interface GuideLayerProps {
  data: SaveData;
  /** 引导窗口上下文（组2..6 叠在各自目标窗上，见 guide/index guideWindowReady） */
  guideContext?: GuideWindowContext;
  /** 引导显示/结束的暂停通知；宿主只应在本次调用配对释放。 */
  onPauseChange: (paused: boolean) => void;
  /** 「下一步」：宿主负责 advanceCurrentGuide + 落盘。 */
  onAdvance: () => void;
  /** 「跳过本组」：宿主负责 skipGuideGroup + 落盘。 */
  onSkip: () => void;
  /** 「跳过全部引导」（V2 §3.3）：宿主负责 skipAllGuides + 落盘；不传则不渲染该入口。 */
  onSkipAll?: () => void;
}

export interface TargetRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

const EDGE = 12;
const BUBBLE_MAX_W = 320;
const BUBBLE_GAP = 16;
const BUBBLE_FALLBACK_H = 168;
const RING_PAD = 6;
const POLL_MS = 500;

const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  if (max < min) return min;
  return Math.max(min, Math.min(max, v));
}

/**
 * 计算引导气泡位置：按实测气泡高度优先放目标下方，其次上方，都放不下时贴空间更大一侧。
 * 纯函数，供组件与单测共用；bubbleH 未量到（<= 0）时按 BUBBLE_FALLBACK_H 兜底。
 */
export function placeGuideBubble(
  rect: TargetRect | null,
  vw: number,
  vh: number,
  bubbleH: number,
): { left: number; top: number; width: number } {
  const width = Math.min(BUBBLE_MAX_W, Math.max(200, vw - EDGE * 2));
  if (!rect) {
    const left = clamp((vw - width) / 2, EDGE, vw - width - EDGE);
    const top = clamp(vh / 2 - 80, EDGE, vh - 220);
    return { left, top, width };
  }
  const left = clamp(rect.left + rect.width / 2 - width / 2, EDGE, vw - width - EDGE);
  const h = bubbleH > 0 ? bubbleH : BUBBLE_FALLBACK_H;
  const below = rect.top + rect.height + BUBBLE_GAP;
  let top: number;
  if (below + h <= vh - EDGE) {
    top = below;
  } else {
    const above = rect.top - h - BUBBLE_GAP;
    if (above >= EDGE) {
      top = above;
    } else {
      const spaceAbove = rect.top - EDGE;
      const spaceBelow = vh - (rect.top + rect.height) - EDGE;
      top = spaceBelow > spaceAbove ? vh - h - EDGE : EDGE;
    }
  }
  top = clamp(top, EDGE, Math.max(EDGE, vh - h - EDGE));
  return { left, top, width };
}

/**
 * 目标是否真的「看得见」：命中元素必须是目标自身、目标的后代，或包含目标的祖先。
 *
 * 为什么需要：目标锚点常常挂在底部功能栏（如 group5 第1步的 feature-totem），
 * 而引导激活时目标窗已经打开、正好把功能栏那块盖住。此时 getBoundingClientRect 仍有值，
 * 照矩形画圈就会把高亮环画到窗口内部（圈里是减勾/供奉一带），与气泡文案所指不符。
 *
 * 判定口径（与 guide 取证里既有 hit-test 写法一致）：
 * - `hit === el` / `el.contains(hit)`：命中目标本身或它的子节点（关闭钮在窗内、文字在按钮上）→ 可见；
 * - `hit.contains(el)`：命中的是目标的祖先（如目标所在的窗口容器）→ 可见；
 * - `hit` 为 null：没有 elementFromPoint（SSR、极老内核）或取不到命中 → 保守判为可见，不改变无 DOM 行为。
 */
export function isGuideTargetVisible(el: Element | null, hit: Element | null): boolean {
  if (!el) return false;
  if (!hit) return true;
  if (hit === el) return true;
  if (el.contains(hit)) return true;
  if (hit.contains(el)) return true;
  return false;
}

/**
 * 目标矩形是否完整落在视口内（含贴边）。纯函数，供组件与单测共用。
 * 视口外时 elementsFromPoint 取不到命中会被保守判为「可见」，所以要先靠本函数识别并滚入视口。
 */
export function isGuideRectInViewport(rect: TargetRect, vw: number, vh: number): boolean {
  return rect.left >= 0 && rect.top >= 0 && rect.left + rect.width <= vw && rect.top + rect.height <= vh;
}

/** 取目标矩形中心点上的命中元素；无 document / 无命中测试能力 / 整摞都是引导层自己时返回 null（视为可见）。 */
function hitTestCenter(el: Element): Element | null {
  if (typeof document === "undefined") return null;
  const r = el.getBoundingClientRect();
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  // 优先用 elementsFromPoint 取整摞命中元素，跳过引导层自己的气泡/遮罩（z-index 90）：
  // 只跳过、不当作「命中」，否则「退化态整屏遮罩压住目标 → 判可见 → 画环 → 环又让窗口露出来 → 判不可见」
  // 会每 500ms 来回翻一次。跳过之后看到的就是遮罩底下真正压着目标的那一层。
  const plural = (document as Document & { elementsFromPoint?: (x: number, y: number) => Element[] }).elementsFromPoint;
  if (typeof plural === "function") {
    let stack: Element[] = [];
    try {
      stack = plural.call(document, cx, cy) || [];
    } catch {
      return null;
    }
    for (const node of stack) {
      if (node && typeof node.closest === "function" && node.closest(".wx-guide")) continue;
      return node;
    }
    return null;
  }
  if (typeof document.elementFromPoint !== "function") return null;
  let hit: Element | null = null;
  try {
    hit = document.elementFromPoint(cx, cy);
  } catch {
    return null;
  }
  // 老内核没有 elementsFromPoint：命中的若是引导层自己，按「取不到命中」保守处理（旧行为不变）。
  if (hit && typeof hit.closest === "function" && hit.closest(".wx-guide")) return null;
  return hit;
}

/** 取目标元素视口矩形；无 document / 无元素 / 尺寸为 0 / 被别的元素盖住时返回 null。 */
export function measureGuideTarget(target: string | null): TargetRect | null {
  if (!target) return null;
  if (typeof document === "undefined") return null;
  let el: Element | null = null;
  try {
    el = document.querySelector('[data-guide-id="' + target + '"]');
  } catch {
    return null;
  }
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (!(r.width > 0) || !(r.height > 0)) return null;
  // 遮挡检测：命中的不是目标自己/祖先/后代 → 目标被窗口或弹窗盖住，
  // 与「找不到锚点」同一路径返回 null，让下面的渲染退化为整屏遮罩 + 居中气泡，
  // 而不是画一个指错位置的高亮环。
  if (!isGuideTargetVisible(el, hitTestCenter(el))) return null;
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

/** 仅布局骨架：定位与事件穿透；颜色/字号/圆角/阴影/边框全部走 guide.css 的令牌。 */
const layerStyle: CSSProperties = {
  position: "fixed",
  inset: 0,
  pointerEvents: "none",
};

export function GuideLayer({ data, guideContext, onPauseChange, onAdvance, onSkip, onSkipAll }: GuideLayerProps) {
  const state = currentGuide(data, guideContext);
  const active = state !== null;
  const target = state ? state.target : null;

  const [rect, setRect] = useState<TargetRect | null>(null);
  /** 记录已为哪个 target 自动滚动过，同一个 target 只滚一次，不跟玩家抢滚动条。 */
  const scrolledForRef = useRef<string | null>(null);
  const bubbleRef = useRef<HTMLDivElement | null>(null);
  const [bubbleH, setBubbleH] = useState(0);

  // 暂停只持有自己那一次：回调放 ref，避免宿主每次渲染换函数导致重复 pause/resume。
  const pauseRef = useRef(onPauseChange);
  pauseRef.current = onPauseChange;
  useEffect(() => {
    if (!active) return;
    pauseRef.current(true);
    return () => pauseRef.current(false);
  }, [active]);

  // 目标定位：目标出现/窗口滚动/尺寸变化后重测，查不到就回到居中气泡。
  useEffect(() => {
    if (!active) {
      scrolledForRef.current = null;
      setRect(null);
      return;
    }
    let alive = true;
    const update = (): void => {
      const next = measureGuideTarget(target);
      if (next && target && typeof window !== "undefined" && typeof document !== "undefined") {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        if (vw > 0 && vh > 0 && !isGuideRectInViewport(next, vw, vh) && scrolledForRef.current !== target) {
          scrolledForRef.current = target; // 同一个 target 只滚一次，不跟玩家抢滚动条
          let el: Element | null = null;
          try {
            el = document.querySelector('[data-guide-id="' + target + '"]');
          } catch {
            el = null;
          }
          if (el && typeof el.scrollIntoView === "function") {
            const block = next.height <= vh ? "center" : "nearest";
            try {
              el.scrollIntoView({ block, inline: "nearest" });
            } catch {
              /* 宿主不支持/抛错时忽略，本轮不滚 */
            }
          }
        }
      }
      if (alive) setRect(next);
    };
    update();
    if (typeof window === "undefined") return;
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    const timer = setInterval(update, POLL_MS);
    return () => {
      alive = false;
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
      clearInterval(timer);
    };
  }, [active, target, state ? state.step : 0, state ? state.group : 0]);

  // 每次渲染后量气泡真实高度；同值不重渲染，避免 setState → 渲染循环。
  useIsoLayoutEffect(() => {
    const el = bubbleRef.current;
    if (!el) return;
    const h = el.offsetHeight;
    setBubbleH((prev) => (prev === h ? prev : h));
  });

  const bubbleStyle = useMemo<CSSProperties>(() => {
    if (typeof window === "undefined") {
      // SSR：固定居中，保证无 DOM 环境下也能渲染出可断言的文案气泡。
      return { left: "50%", top: "50%", transform: "translate(-50%, -50%)", width: BUBBLE_MAX_W };
    }
    const vw = window.innerWidth > 0 ? window.innerWidth : 360;
    const vh = window.innerHeight > 0 ? window.innerHeight : 640;
    return placeGuideBubble(rect, vw, vh, bubbleH);
  }, [rect, state ? state.step : 0, state ? state.group : 0, bubbleH]);

  if (!state) return null;

  const ringRect: TargetRect | null = rect
    ? {
        left: Math.max(0, rect.left - RING_PAD),
        top: Math.max(0, rect.top - RING_PAD),
        width: rect.width + RING_PAD * 2,
        height: rect.height + RING_PAD * 2,
      }
    : null;
  const ringStyle: CSSProperties | null = ringRect
    ? { left: ringRect.left, top: ringRect.top, width: ringRect.width, height: ringRect.height }
    : null;

  const steps = Array.from({ length: state.total }, (_, i) => i + 1);

  return (
    <div
      className="wx-guide"
      data-testid="guide-layer"
      data-guide-group={state.group}
      data-guide-step={state.step}
      data-guide-target={state.target ?? ""}
      style={layerStyle}
    >
      {/* 遮罩在圈选区挖洞：目标仍可被真实点击（否则引导期间玩家点不到被圈选的按钮），
          无目标时用整屏遮罩挡住误触。 */}
      {ringRect ? (
        <>
          <div className="wx-guide__mask wx-guide__mask-part" data-testid="guide-mask" aria-hidden="true" style={{ left: 0, top: 0, width: "100%", height: Math.max(0, ringRect.top) }} />
          <div className="wx-guide__mask wx-guide__mask-part" data-testid="guide-mask-bottom" aria-hidden="true" style={{ left: 0, top: ringRect.top + ringRect.height, width: "100%", bottom: 0 }} />
          <div className="wx-guide__mask wx-guide__mask-part" data-testid="guide-mask-left" aria-hidden="true" style={{ left: 0, top: ringRect.top, width: Math.max(0, ringRect.left), height: ringRect.height }} />
          <div className="wx-guide__mask wx-guide__mask-part" data-testid="guide-mask-right" aria-hidden="true" style={{ left: ringRect.left + ringRect.width, top: ringRect.top, right: 0, height: ringRect.height }} />
        </>
      ) : (
        <div className="wx-guide__mask" data-testid="guide-mask" aria-hidden="true" />
      )}
      {ringStyle ? <div className="wx-guide__ring" data-testid="guide-ring" style={ringStyle} aria-hidden="true" /> : null}
      <div
        className="wx-guide__bubble"
        role="dialog"
        aria-modal="true"
        aria-label={"引导 第 " + state.group + " 组 第 " + state.step + " 步"}
        data-testid="guide-bubble"
        ref={bubbleRef}
        style={bubbleStyle}
      >
        <div className="wx-guide__head">
          <p className="wx-guide__meta" data-testid="guide-progress">
            {"第 " + state.step + " / " + state.total + " 步"}
          </p>
          <span className="wx-guide__group" aria-hidden="true">
            {"第 " + state.group + " 组"}
          </span>
        </div>
        <div className="wx-guide__dots" aria-hidden="true">
          {steps.map((n) => (
            <span
              key={n}
              className={
                "wx-guide__dot" +
                (n < state.step ? " is-done" : n === state.step ? " is-current" : "")
              }
            />
          ))}
        </div>
        <p className="wx-guide__text" data-testid="guide-text">
          {state.text}
        </p>
        <div className="wx-guide__actions">
          <button
            type="button"
            className="wx-guide__btn"
            data-testid="guide-skip"
            onClick={() => onSkip()}
          >
            跳过本组
          </button>
          <button
            type="button"
            className="wx-guide__btn wx-guide__btn--primary"
            data-testid="guide-next"
            onClick={() => onAdvance()}
          >
            下一步
          </button>
        </div>
        {/* V2 §3.3：醒目的「跳过全部引导」，与「跳过本组」分层——老玩家可以一次清空六组。 */}
        {onSkipAll ? (
          <button
            type="button"
            className="wx-guide__skipall"
            data-testid="guide-skip-all"
            onClick={() => onSkipAll()}
          >
            跳过全部引导
          </button>
        ) : null}
      </div>
    </div>
  );
}

export default GuideLayer;
