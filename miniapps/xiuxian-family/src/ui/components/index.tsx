/**
 * P3 基础组件（A 素材与视觉基座）
 *
 * 口径出处：
 * - `P3-接口与边界.md` §4.2「组件与样式」：统一按钮、图标、标签、空态、滚动容器；保留 data-testid，
 *   新增 data-guide-id 供引导定位；按钮禁用要有原因；危险操作由上层确认。
 * - `P3-素材清单与规范.md` §2：按钮/窗口底图本身不含文字，文案一律由 DOM 叠加。
 * - `P3-内部接口约定.md` §1：Icon / ArtImg / Avatar / WxButton / Tag / EmptyState / ScrollRegion 签名。
 *
 * 这些组件只吃 props，不读存档、不触发业务；图片 onError 统一兜底到 frame_popup，避免 broken-image。
 */
import type { CSSProperties, MouseEventHandler, ReactNode, SyntheticEvent } from "react";
import { FALLBACK_ART, FALLBACK_ART_URL, artRef, avatarForRole, type ArtRef, type AvatarRoleInput } from "../assets/index.js";

/** 允许传 ArtRef，也允许直接传索引键（"icon/open_100001aa" 这类），方便各线少写样板。 */
export type ArtProp = ArtRef | string | null | undefined;

function normalizeArt(art: ArtProp): ArtRef {
  if (!art) return FALLBACK_ART;
  if (typeof art === "string") return artRef(art);
  return art;
}

function mergeClass(...names: Array<string | undefined | false>): string {
  return names.filter(Boolean).join(" ");
}

/** 图片加载失败时换成本地 fallback；只换一次，避免 fallback 也失败时死循环。 */
function handleImageError(event: SyntheticEvent<HTMLImageElement>): void {
  const img = event.currentTarget;
  img.onerror = null;
  if (img.dataset.artFallback === "1") return;
  img.dataset.artFallback = "1";
  img.src = FALLBACK_ART_URL;
}

export interface IconProps {
  art: ArtProp;
  /** 边长（px），默认 24；宽高一致保持图标不被拉花。 */
  size?: number;
  /** 装饰性图标建议留空 alt，由旁边文字表达语义。 */
  alt?: string;
  className?: string;
  style?: CSSProperties;
}

/** 行内小图标：功能栏/顶栏/资源条通用。 */
export function Icon({ art, size = 24, alt = "", className, style }: IconProps) {
  const ref = normalizeArt(art);
  return (
    <img
      className={mergeClass("wx-icon", className)}
      src={ref.url}
      alt={alt}
      width={size}
      height={size}
      draggable={false}
      loading="lazy"
      decoding="async"
      data-art-key={ref.key}
      style={{ width: size, height: size, ...style }}
      onError={handleImageError}
    />
  );
}

export interface ArtImgProps {
  art: ArtProp;
  alt?: string;
  className?: string;
  style?: CSSProperties;
}

/** 普通插图：事件图、图腾、产业、灵兽等，不强制尺寸，由调用方 CSS 控制。 */
export function ArtImg({ art, alt = "", className, style }: ArtImgProps) {
  const ref = normalizeArt(art);
  return (
    <img
      className={mergeClass("wx-art", className)}
      src={ref.url}
      alt={alt}
      draggable={false}
      decoding="async"
      data-art-key={ref.key}
      style={style}
      onError={handleImageError}
    />
  );
}

export interface AvatarProps {
  role: AvatarRoleInput;
  /** 边长（px），默认 48。 */
  size?: number;
  alt?: string;
  className?: string;
  style?: CSSProperties;
}

/** 成员头像：胚胎/驻颜/年龄档/稳定变体全部由 avatarForRole 决定，圆形裁切。 */
export function Avatar({ role, size = 48, alt = "", className, style }: AvatarProps) {
  const ref = avatarForRole(role);
  return (
    <img
      className={mergeClass("wx-avatar", className)}
      src={ref.url}
      alt={alt}
      width={size}
      height={size}
      draggable={false}
      data-art-key={ref.key}
      style={{ width: size, height: size, borderRadius: "50%", objectFit: "cover", ...style }}
      onError={handleImageError}
    />
  );
}

export type WxButtonVariant = "normal" | "primary" | "danger";

export interface WxButtonProps {
  variant?: WxButtonVariant;
  disabled?: boolean;
  /** 禁用原因：禁用时写入 title，按钮本身仍保留（不换成别的元素）。 */
  disabledReason?: string;
  onClick?: MouseEventHandler<HTMLButtonElement>;
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
  title?: string;
  ariaLabel?: string;
  type?: "button" | "submit" | "reset";
  testId?: string;
  guideId?: string;
  /** 兼容直接写 HTML 属性形式的调用。 */
  "data-testid"?: string;
  "data-guide-id"?: string;
}

/** 统一按钮：底色用按钮图拉伸，文案由 DOM 叠加；禁用时只降级样式，不换元素。 */
export function WxButton(props: WxButtonProps) {
  const {
    variant = "normal",
    disabled = false,
    disabledReason,
    onClick,
    children,
    className,
    style,
    title,
    ariaLabel,
    type = "button",
  } = props;
  const testId = props["data-testid"] ?? props.testId;
  const guideId = props["data-guide-id"] ?? props.guideId;
  const variantClass =
    variant === "primary" ? "wx-btn-primary" : variant === "danger" ? "wx-btn-danger" : "wx-btn-normal";

  return (
    <button
      type={type}
      className={mergeClass("wx-btn", variantClass, className)}
      disabled={disabled}
      title={disabled ? disabledReason ?? title : title}
      aria-label={ariaLabel}
      aria-disabled={disabled || undefined}
      data-testid={testId}
      data-guide-id={guideId}
      style={style}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export type TagTone = "ink" | "jade" | "gold" | "danger" | "muted";

export interface TagProps {
  children?: ReactNode;
  tone?: TagTone;
  className?: string;
}

/** 小标签：境界、性别、状态、数量等短文案。 */
export function Tag({ children, tone = "ink", className }: TagProps) {
  return (
    <span className={mergeClass("wx-tag", "wx-tag-" + tone, className)} data-tone={tone}>
      {children}
    </span>
  );
}

export interface EmptyStateProps {
  /** 空态文案由调用方给，图片上不写字。 */
  text: ReactNode;
  className?: string;
}

/** 统一空态：虚线纸框 + 淡墨提示。 */
export function EmptyState({ text, className }: EmptyStateProps) {
  return (
    <div className={mergeClass("wx-empty", className)} role="status">
      <span className="wx-empty-text">{text}</span>
    </div>
  );
}

export interface ScrollRegionProps {
  className?: string;
  children?: ReactNode;
  testId?: string;
  style?: CSSProperties;
}

/** 正文滚动区：窗口正文内部滚动，不把整窗撑出视口；键盘可聚焦滚动。 */
export function ScrollRegion({ className, children, testId, style }: ScrollRegionProps) {
  return (
    <div
      className={mergeClass("wx-scroll", className)}
      data-testid={testId}
      style={style}
      tabIndex={0}
      role="group"
    >
      {children}
    </div>
  );
}
