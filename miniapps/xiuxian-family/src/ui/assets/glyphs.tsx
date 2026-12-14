/**
 * 统一线性图标（A 素材与视觉基座 · UI/UX 改造）
 *
 * 口径出处：
 * - `UI-UX改造规范.md` §4：图标统一走 `src/ui/assets`，**禁止 emoji**；缺图时用统一占位图，不得留空。
 * - 美术素材库（art-assets）里没有「锁 / 勾 / 箭头 / 提示」这类界面语义小图标，
 *   本文件用一套 24×24、stroke=currentColor 的内联 SVG 补齐，颜色随文字色走，
 *   因此**不需要**任何色值令牌，也不会出现各线各画一套的情况。
 *
 * 约束：只画几何线条，不写死颜色（stroke/fill 一律 currentColor 或 none）；
 * 纯函数组件，不读存档、不碰 DOM，可直接 SSR。
 */
import type { CSSProperties, ReactElement } from "react";

export type GlyphName =
  | "lock"
  | "unlock"
  | "check"
  | "close"
  | "chevron-down"
  | "chevron-up"
  | "chevron-right"
  | "chevron-left"
  | "arrow-right"
  | "arrow-left"
  | "info"
  | "warn"
  | "error"
  | "plus"
  | "minus"
  | "search"
  | "zoom"
  | "filter"
  | "star"
  | "clock"
  | "user"
  | "settings"
  | "refresh"
  | "bag"
  | "empty";

/** 每个图标的绘制内容（24×24 视框）。统一 1.6 线宽、圆头圆角，视觉重量一致。 */
const PATHS: Record<GlyphName, ReactElement> = {
  lock: (
    <>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </>
  ),
  unlock: (
    <>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 7.4-2" />
    </>
  ),
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  "chevron-down": <path d="M6 9l6 6 6-6" />,
  "chevron-up": <path d="M6 15l6-6 6 6" />,
  "chevron-right": <path d="M9 6l6 6-6 6" />,
  "chevron-left": <path d="M15 6l-6 6 6 6" />,
  "arrow-right": <path d="M5 12h13M13 6l6 6-6 6" />,
  "arrow-left": <path d="M19 12H6M11 6l-6 6 6 6" />,
  info: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v6M12 7.5v.5" />
    </>
  ),
  warn: (
    <>
      <path d="M12 4.5l8.5 15h-17z" />
      <path d="M12 10v4.5M12 17v.5" />
    </>
  ),
  error: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M9 9l6 6M15 9l-6 6" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  search: (
    <>
      <circle cx="11" cy="11" r="6" />
      <path d="M15.5 15.5L20 20" />
    </>
  ),
  filter: <path d="M4 6h16l-6 7v5l-4 2v-7z" />,
  zoom: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="M15.4 15.4L20 20" />
      <path d="M10.5 7.8v5.4M7.8 10.5h5.4" />
    </>
  ),
  star: <path d="M12 4l2.4 5 5.6.6-4.2 3.7 1.2 5.5L12 16l-5 2.8 1.2-5.5L4 9.6 9.6 9z" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8.5" r="3.5" />
      <path d="M5 20c1.2-3.6 4-5.5 7-5.5s5.8 1.9 7 5.5" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" />
    </>
  ),
  refresh: (
    <>
      <path d="M19 12a7 7 0 1 1-2.2-5.1" />
      <path d="M19 5v4.5h-4.5" />
    </>
  ),
  bag: (
    <>
      <path d="M5 8h14l-1 11H6z" />
      <path d="M9 8V7a3 3 0 0 1 6 0v1" />
    </>
  ),
  empty: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M8.5 13.5c1 .9 2.2 1.3 3.5 1.3s2.5-.4 3.5-1.3" />
    </>
  ),
};

export interface GlyphProps {
  name: GlyphName;
  /** 边长（px），默认 18。 */
  size?: number;
  /** 装饰性图标留空；需要读屏语义时给一句话。 */
  alt?: string;
  className?: string;
  style?: CSSProperties;
}

/**
 * 统一线性图标。颜色跟随父级文字色（currentColor），尺寸默认 18。
 * 纯装饰时 `alt` 留空，svg 会被标成 aria-hidden。
 */
export function Glyph({ name, size = 18, alt = "", className, style }: GlyphProps): ReactElement {
  return (
    <svg
      className={["wx-glyph", className].filter(Boolean).join(" ")}
      data-glyph={name}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={alt ? "img" : undefined}
      aria-label={alt || undefined}
      aria-hidden={alt ? undefined : true}
      focusable="false"
      style={style}
    >
      {PATHS[name]}
    </svg>
  );
}
