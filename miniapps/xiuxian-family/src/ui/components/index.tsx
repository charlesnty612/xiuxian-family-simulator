/**
 * 统一组件库（A 素材与视觉基座 · UI/UX 改造版）
 *
 * 口径出处：
 * - `P3-接口与边界.md` §4.2「组件与样式」：统一按钮、图标、标签、空态、滚动容器；保留 data-testid，
 *   新增 data-guide-id 供引导定位；按钮禁用要有原因；危险操作由上层确认。
 * - `P3-素材清单与规范.md` §2：按钮/窗口底图本身不含文字，文案一律由 DOM 叠加。
 * - `P3-内部接口约定.md` §1：Icon / ArtImg / Avatar / WxButton / Tag / EmptyState / ScrollRegion 签名。
 * - `UI-UX改造规范.md` §4：补齐 Card / Section / DescList / StatGrid / Progress / Tabs / Chip /
 *   ListItem / LockedState / Notice / StickyFooter / CostLabel / Badge / Drawer，并写 USAGE.md。
 *
 * 兼容口径：改造前已有的 7 个导出**签名全部保留**（`normal` 变体映射到 secondary），
 * 新能力一律用可选 props 追加，不改调用方已有写法。
 *
 * 这些组件只吃 props，不读存档、不触发业务；图片 onError 统一兜底到 frame_popup，避免 broken-image。
 * 外观一律走类名（src/ui/styles/components.css）+ --wx-* 令牌；这里的内联样式只有布局骨架。
 */
import { useEffect, useId, useState, type CSSProperties, type MouseEventHandler, type ReactNode, type SyntheticEvent } from "react";
import {
  FALLBACK_ART,
  FALLBACK_ART_URL,
  artRef,
  avatarForRole,
  isFallbackArt,
  type ArtRef,
  type AvatarRoleInput,
} from "../assets/index.js";
import { Glyph, type GlyphName } from "../assets/glyphs.js";

export { Glyph };
export type { GlyphName };

/** 允许传 ArtRef，也允许直接传索引键（"icon/open_100001aa" 这类），方便各线少写样板。 */
export type ArtProp = ArtRef | string | null | undefined;

/** 语义色调：组件按语义取色，窗口不再自造色值。 */
export type Tone = "default" | "muted" | "good" | "warn" | "danger" | "info" | "gold";

function normalizeArt(art: ArtProp): ArtRef {
  if (!art) return FALLBACK_ART;
  if (typeof art === "string") return artRef(art);
  return art;
}

/** 合并类名：只保留字符串真值（`children && "x"` 这类写法不会把 0 / 0n 带进来）。 */
function mergeClass(...names: unknown[]): string {
  return names.filter((name): name is string => typeof name === "string" && name.length > 0).join(" ");
}

function toneClass(prefix: string, tone: Tone | undefined): string | undefined {
  if (!tone || tone === "default") return undefined;
  return prefix + tone;
}

/** 图片加载失败时换成本地 fallback；只换一次，避免 fallback 也失败时死循环。 */
function handleImageError(event: SyntheticEvent<HTMLImageElement>): void {
  const img = event.currentTarget;
  img.onerror = null;
  if (img.dataset.artFallback === "1") return;
  img.dataset.artFallback = "1";
  img.src = FALLBACK_ART_URL;
}

/* ------------------------------------------------------------------ */
/* 图标 / 插图 / 头像                                                  */
/* ------------------------------------------------------------------ */

export interface IconProps {
  art: ArtProp;
  /** 边长（px），默认 24；宽高一致保持图标不被拉花。 */
  size?: number;
  /** 装饰性图标建议留空 alt，由旁边文字表达语义。 */
  alt?: string;
  className?: string;
  style?: CSSProperties;
  /**
   * 缺图时的统一占位：素材索引里查不到该键时，改画这个线性图标（而不是拿窗口底框当图标）。
   * 不传＝保持旧行为（回落 frame_popup 图）。
   */
  fallbackGlyph?: GlyphName;
}

/** 行内小图标：功能栏/顶栏/资源条通用。 */
export function Icon({ art, size = 24, alt = "", className, style, fallbackGlyph }: IconProps) {
  const ref = normalizeArt(art);
  if (fallbackGlyph && isFallbackArt(ref)) {
    return <Glyph name={fallbackGlyph} size={size} alt={alt} className={mergeClass("wx-icon", className)} style={style} />;
  }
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

/* ------------------------------------------------------------------ */
/* 按钮                                                                */
/* ------------------------------------------------------------------ */

export type WxButtonVariant = "normal" | "primary" | "secondary" | "ghost" | "danger";
export type WxButtonSize = "sm" | "md" | "lg";

export interface WxButtonProps {
  /** primary＝主操作（唯一且突出）；secondary/normal＝次操作；ghost＝最轻；danger＝危险操作（单独配色）。 */
  variant?: WxButtonVariant;
  size?: WxButtonSize;
  /** 撑满父容器宽度（竖屏底部操作区常用）。 */
  block?: boolean;
  /** 按钮前置图标（走素材层；缺图时用 iconFallbackGlyph）。 */
  icon?: ArtProp;
  iconSize?: number;
  iconFallbackGlyph?: GlyphName;
  disabled?: boolean;
  /** 禁用原因：禁用时写入 title，并在按钮**下方**显示原因小字（触屏也看得到）。 */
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

const BUTTON_VARIANT_CLASS: Record<WxButtonVariant, string> = {
  primary: "wx-btn-primary",
  secondary: "wx-btn-secondary",
  normal: "wx-btn-secondary",
  ghost: "wx-btn-ghost",
  danger: "wx-btn-danger",
};

/**
 * 统一按钮：底色用按钮图拉伸，文案由 DOM 叠加；禁用时只降级样式，**不换元素**（根节点恒为 button）。
 * 禁用且给了 disabledReason 时，原因作为按钮内的一行小字渲染（触屏看得到，不只靠 title）。
 */
export function WxButton(props: WxButtonProps) {
  const {
    variant = "normal",
    size = "md",
    block = false,
    icon,
    iconSize = 18,
    iconFallbackGlyph,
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
  const sizeClass = size === "sm" ? "wx-btn-sm" : size === "lg" ? "wx-btn-lg" : undefined;
  const showReason = disabled && Boolean(disabledReason);

  return (
    <button
      type={type}
      className={mergeClass(
        "wx-btn",
        BUTTON_VARIANT_CLASS[variant],
        sizeClass,
        block && "wx-btn-block",
        showReason && "wx-btn-has-reason",
        className,
      )}
      disabled={disabled}
      title={disabled ? disabledReason ?? title : title}
      aria-label={ariaLabel}
      aria-disabled={disabled || undefined}
      data-testid={testId}
      data-guide-id={guideId}
      style={style}
      onClick={onClick}
    >
      {icon ? <Icon art={icon} size={iconSize} fallbackGlyph={iconFallbackGlyph} /> : null}
      {children}
      {showReason ? (
        <span className="wx-btn-reason" data-testid={testId ? testId + "-reason" : undefined}>
          {disabledReason}
        </span>
      ) : null}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* 标签 / 角标 / 消耗                                                  */
/* ------------------------------------------------------------------ */

export type TagTone = "ink" | "jade" | "gold" | "danger" | "muted" | "success" | "warn" | "info";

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

export interface BadgeProps {
  /** 数字角标；不传则当纯状态点/文字角标用。 */
  count?: number;
  /** 超过该值显示 `max+`，默认 99。 */
  max?: number;
  /** 只画一个点（表示「有未读」但不报数）。 */
  dot?: boolean;
  tone?: "primary" | "danger" | "gold" | "success" | "muted";
  /** 给了 children 就作为相对定位的宿主，角标浮在右上角；不给就单独渲染。 */
  children?: ReactNode;
  className?: string;
  testId?: string;
}

/** 角标：未读数、状态提示。数字超过 max 显示 `max+`。 */
export function Badge({ count, max = 99, dot = false, tone = "danger", children, className, testId }: BadgeProps) {
  const text = dot ? "" : typeof count === "number" ? (count > max ? max + "+" : String(count)) : "";
  if (text === "" && !dot) return <>{children}</>;
  const mark = (
    <span
      className={mergeClass("wx-badge", "wx-badge-" + tone, dot && "wx-badge-dot", children && "wx-badge-float", className)}
      data-testid={testId}
      aria-label={dot ? "有新内容" : text}
    >
      {text}
    </span>
  );
  if (!children) return mark;
  return (
    <span className="wx-badge-host">
      {children}
      {mark}
    </span>
  );
}

export interface CostLabelProps {
  /** 资源图标（iconForResource(1..5) 之类）。 */
  icon?: ArtProp;
  amount: number;
  /** 当前持有量；给了就会在不足时标红。 */
  have?: number;
  unit?: ReactNode;
  label?: ReactNode;
  className?: string;
  testId?: string;
}

/** 消耗展示：资源图标 + 数量；持有量不足时整行标红并给出「还差 N」。 */
export function CostLabel({ icon, amount, have, unit, label, className, testId }: CostLabelProps) {
  const lack = typeof have === "number" && Number.isFinite(have) && have < amount;
  const lackAmount = lack ? amount - (have as number) : 0;
  return (
    <span className={mergeClass("wx-cost", lack && "wx-cost-lack", className)} data-testid={testId}>
      {icon ? <Icon art={icon} size={16} fallbackGlyph="bag" /> : null}
      {label ? <span className="wx-cost-label">{label}</span> : null}
      <span className="wx-cost-amount">{formatNumber(amount)}</span>
      {unit ? <span className="wx-cost-unit">{unit}</span> : null}
      {lack ? <span className="wx-cost-lacktext">还差 {formatNumber(lackAmount)}</span> : null}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* 数字展示口径（改造规范 §2）                                          */
/* ------------------------------------------------------------------ */

function trimZero(value: number): string {
  const text = value.toFixed(1);
  return text.endsWith(".0") ? text.slice(0, -2) : text;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * 统一数字展示：千分位；≥1 万用「万」、≥1 亿用「亿」、≥1 万亿用「万亿」。
 * 先按 0.1 精度四舍五入再判断是否够到下一档，跨档自动进位（不出现「10000 万 / 10000 亿」）。
 * 非有限数一律显示 0，避免界面出现 NaN / Infinity。
 */
export function formatNumber(value: number): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "0";
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  if (abs >= 1e12) {
    const wanYi = round1(abs / 1e12);
    return sign + trimZero(wanYi) + "万亿";
  }
  if (abs >= 1e8) {
    const yi = round1(abs / 1e8);
    return yi >= 10000 ? sign + trimZero(yi / 10000) + "万亿" : sign + trimZero(yi) + "亿";
  }
  if (abs >= 1e4) {
    const wan = round1(abs / 1e4);
    return wan >= 10000 ? sign + trimZero(wan / 10000) + "亿" : sign + trimZero(wan) + "万";
  }
  return sign + Math.round(abs).toLocaleString("en-US");
}

/** 百分比展示：保留整数；total 非法或为 0 时按 0–1 的比值算，其余显示 0%。 */
export function formatPercent(value: number, total?: number): string {
  const ratio = typeof total === "number" && total > 0 ? value / total : value;
  if (!Number.isFinite(ratio)) return "0%";
  return Math.round(ratio * 100) + "%";
}

/* ------------------------------------------------------------------ */
/* 纸面容器：Card / Section                                             */
/* ------------------------------------------------------------------ */

export interface CardProps {
  title?: ReactNode;
  /** 标题前置图标（素材层）。 */
  icon?: ArtProp;
  /** 标题右侧的操作区（一般放一个 ghost 按钮或 Tag）。 */
  extra?: ReactNode;
  /** 卡片底部操作区。 */
  actions?: ReactNode;
  /** paper＝宣纸卡（默认）；sunken＝下沉底（次要信息）；flat＝无边框无底（纯分组）。 */
  tone?: "paper" | "sunken" | "flat";
  padding?: "sm" | "md" | "lg";
  className?: string;
  style?: CSSProperties;
  testId?: string;
  children?: ReactNode;
}

/** 纸面卡片：标题槽 + 内容区 + 可选操作区。 */
export function Card({ title, icon, extra, actions, tone = "paper", padding = "md", className, style, testId, children }: CardProps) {
  return (
    <section className={mergeClass("wx-card", "wx-card-" + tone, "wx-card-pad-" + padding, className)} style={style} data-testid={testId}>
      {title !== undefined || extra ? (
        <header className="wx-card-head">
          {title !== undefined ? (
            <h3 className="wx-card-title">
              {icon ? <Icon art={icon} size={18} fallbackGlyph="star" /> : null}
              {title}
            </h3>
          ) : null}
          {extra ? <div className="wx-card-extra">{extra}</div> : null}
        </header>
      ) : null}
      <div className="wx-card-body">{children}</div>
      {actions ? <footer className="wx-card-actions">{actions}</footer> : null}
    </section>
  );
}

export interface SectionProps {
  title?: ReactNode;
  /** 标题右侧：计数、Tag 或一个小操作。 */
  extra?: ReactNode;
  /** 可折叠（默认展开）。不可折叠时标题就是普通小标题。 */
  collapsible?: boolean;
  defaultOpen?: boolean;
  /** 受控展开态；给了就走受控。 */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** 折叠态下也显示的一行摘要（展开后隐藏）。 */
  summary?: ReactNode;
  className?: string;
  testId?: string;
  children?: ReactNode;
}

/** 分组：标题 + 可折叠（默认展开）。次要信息用它收起来，不做 20 行平铺。 */
export function Section({
  title,
  extra,
  collapsible = true,
  defaultOpen = true,
  open,
  onOpenChange,
  summary,
  className,
  testId,
  children,
}: SectionProps) {
  const [innerOpen, setInnerOpen] = useState(defaultOpen);
  const controlled = typeof open === "boolean";
  const isOpen = controlled ? (open as boolean) : innerOpen;
  const bodyId = useId();
  const toggle = (): void => {
    const next = !isOpen;
    if (!controlled) setInnerOpen(next);
    onOpenChange?.(next);
  };

  return (
    <section className={mergeClass("wx-section", isOpen && "wx-section-open", className)} data-testid={testId}>
      {title !== undefined ? (
        collapsible ? (
          <button type="button" className="wx-section-head" aria-expanded={isOpen} aria-controls={bodyId} onClick={toggle}>
            <Glyph name={isOpen ? "chevron-down" : "chevron-right"} size={16} className="wx-section-caret" />
            <span className="wx-section-title">{title}</span>
            {extra ? <span className="wx-section-extra">{extra}</span> : null}
          </button>
        ) : (
          <div className="wx-section-head wx-section-head-static">
            <span className="wx-section-title">{title}</span>
            {extra ? <span className="wx-section-extra">{extra}</span> : null}
          </div>
        )
      ) : null}
      {!isOpen && summary ? <p className="wx-section-summary">{summary}</p> : null}
      <div id={bodyId} className="wx-section-body" hidden={!isOpen}>
        {children}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* 描述列表 / 关键指标 / 进度                                           */
/* ------------------------------------------------------------------ */

export interface DescItem {
  label: ReactNode;
  value: ReactNode;
  /** 值下面的一行补充说明（来源、口径、限制）。 */
  hint?: ReactNode;
  tone?: Tone;
}

export interface DescListProps {
  items: readonly DescItem[];
  /** dense＝两列紧凑排布（属性表用），默认单列。 */
  dense?: boolean;
  className?: string;
  testId?: string;
}

/** 描述列表：替代「字段平铺表」。dense 模式两列。 */
export function DescList({ items, dense = false, className, testId }: DescListProps) {
  return (
    <dl className={mergeClass("wx-desc", dense && "wx-desc-dense", className)} data-testid={testId}>
      {items.map((item, i) => (
        <div key={i} className={mergeClass("wx-desc-row", toneClass("wx-desc-", item.tone))}>
          <dt className="wx-desc-label">{item.label}</dt>
          <dd className="wx-desc-value">
            <span className="wx-desc-text">{item.value}</span>
            {item.hint ? <span className="wx-desc-hint">{item.hint}</span> : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export interface StatItem {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  tone?: Tone;
  icon?: ArtProp;
  /** 可选进度（修为、建造进度等）。 */
  progress?: { value: number; max?: number; label?: ReactNode };
}

export interface StatGridProps {
  items: readonly StatItem[];
  /** 每行列数，默认 2。 */
  columns?: 2 | 3 | 4;
  className?: string;
  testId?: string;
}

/** 关键指标：大数字 + 标签 + 可选进度。首屏第一屏的「最关心的 1–3 件事」用它。 */
export function StatGrid({ items, columns = 2, className, testId }: StatGridProps) {
  return (
    <div className={mergeClass("wx-stats", "wx-stats-cols-" + columns, className)} data-testid={testId}>
      {items.map((item, i) => (
        <div key={i} className={mergeClass("wx-stat", toneClass("wx-stat-", item.tone))}>
          <div className="wx-stat-head">
            {item.icon ? <Icon art={item.icon} size={16} fallbackGlyph="star" /> : null}
            <span className="wx-stat-label">{item.label}</span>
          </div>
          <div className="wx-stat-value">{item.value}</div>
          {item.hint ? <div className="wx-stat-hint">{item.hint}</div> : null}
          {item.progress ? <Progress value={item.progress.value} max={item.progress.max} label={item.progress.label} size="sm" /> : null}
        </div>
      ))}
    </div>
  );
}

export interface ProgressProps {
  value: number;
  max?: number;
  /** 左侧文案（如「修为」）。 */
  label?: ReactNode;
  /** 右侧文案；不传时按 showPercent 决定是否显示百分比。 */
  valueText?: ReactNode;
  showPercent?: boolean;
  tone?: "primary" | "success" | "warn" | "danger" | "gold";
  size?: "sm" | "md";
  className?: string;
  testId?: string;
}

/** 进度条：value / max / 文案 / 百分比。越界值自动夹到 0..max。 */
export function Progress({
  value,
  max = 100,
  label,
  valueText,
  showPercent = false,
  tone = "primary",
  size = "md",
  className,
  testId,
}: ProgressProps) {
  const safeMax = Number.isFinite(max) && max > 0 ? max : 100;
  const safeValue = Number.isFinite(value) ? Math.max(0, Math.min(safeMax, value)) : 0;
  const percent = Math.round((safeValue / safeMax) * 100);
  const text = valueText ?? (showPercent ? percent + "%" : undefined);
  return (
    <div className={mergeClass("wx-progress", "wx-progress-" + size, className)} data-testid={testId}>
      {label !== undefined || text !== undefined ? (
        <div className="wx-progress-head">
          {label !== undefined ? <span className="wx-progress-label">{label}</span> : null}
          {text !== undefined ? <span className="wx-progress-text">{text}</span> : null}
        </div>
      ) : null}
      <div
        className="wx-progress-track"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={safeMax}
        aria-valuenow={safeValue}
        aria-label={typeof label === "string" ? label : undefined}
      >
        <div className={mergeClass("wx-progress-fill", "wx-progress-fill-" + tone)} style={{ width: percent + "%" }} />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Tabs / Chip                                                          */
/* ------------------------------------------------------------------ */

export interface TabItem {
  key: string;
  label: ReactNode;
  badge?: ReactNode;
  disabled?: boolean;
  icon?: ArtProp;
  /** 逐项 testid：页签按钮各自要挂锚点时用（容器 testId 仍走 TabsProps.testId）。 */
  testId?: string;
  /** 逐项引导锚点（data-guide-id）：域内子系统页签要承载原功能栏入口的锚点。 */
  guideId?: string;
  /** 未解锁灰显（仍可点，由宿主给可读解锁条件提示）。 */
  locked?: boolean;
}

export interface TabsProps {
  items: readonly TabItem[];
  value: string;
  onChange: (key: string) => void;
  ariaLabel?: string;
  className?: string;
  testId?: string;
}

/** 页签：受控、横向可滚、选中态明确。内容由调用方按 value 渲染。 */
export function Tabs({ items, value, onChange, ariaLabel, className, testId }: TabsProps) {
  return (
    <div
      className={mergeClass("wx-tabs", className)}
      role="tablist"
      aria-label={ariaLabel}
      data-testid={testId}
      onKeyDown={(e) => {
        // 方向键 / Home / End 在页签间移动并切换：跳过禁用页签，锁定页签可达，首尾回绕。
        const key = e.key;
        if (key !== "ArrowLeft" && key !== "ArrowRight" && key !== "Home" && key !== "End") return;
        if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
        const raw = e.target as HTMLElement | null;
        const cur = raw && typeof raw.closest === "function" ? raw.closest<HTMLElement>('[role="tab"]') : null;
        const container = e.currentTarget;
        if (!cur || !container.contains(cur)) return;
        const tabs = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')].filter((el) => !el.disabled);
        const i = tabs.findIndex((el) => el === cur);
        if (tabs.length === 0 || i < 0) return;
        const next =
          key === "ArrowRight"
            ? (i + 1) % tabs.length
            : key === "ArrowLeft"
              ? (i - 1 + tabs.length) % tabs.length
              : key === "Home"
                ? 0
                : tabs.length - 1;
        const target = tabs[next];
        e.preventDefault();
        target.focus();
        if (target !== cur) {
          const tabKey = target.getAttribute("data-tab-key");
          if (tabKey) onChange(tabKey);
        }
      }}
    >
      {items.map((item) => {
        const selected = item.key === value;
        return (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={selected}
            disabled={item.disabled}
            className={mergeClass("wx-tab", selected && "wx-tab-selected", item.locked && "wx-tab-locked")}
            data-tab-key={item.key}
            data-testid={item.testId}
            data-guide-id={item.guideId}
            data-locked={item.locked ? "true" : undefined}
            onClick={() => onChange(item.key)}
          >
            {item.icon ? <Icon art={item.icon} size={16} fallbackGlyph="star" /> : null}
            <span className="wx-tab-label">{item.label}</span>
            {item.badge !== undefined && item.badge !== null ? <span className="wx-tab-badge">{item.badge}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

export interface ChipProps {
  selected?: boolean;
  disabled?: boolean;
  onClick?: MouseEventHandler<HTMLButtonElement>;
  icon?: ArtProp;
  tone?: Tone;
  /** 右侧计数（如「3/8」）。 */
  count?: ReactNode;
  className?: string;
  testId?: string;
  children?: ReactNode;
}

/** 筛选与标签：选中态明确（描边 + 淡金底），可点。 */
export function Chip({ selected = false, disabled = false, onClick, icon, tone, count, className, testId, children }: ChipProps) {
  return (
    <button
      type="button"
      className={mergeClass("wx-chip", selected && "wx-chip-selected", toneClass("wx-chip-", tone), className)}
      aria-pressed={selected}
      disabled={disabled}
      data-testid={testId}
      onClick={onClick}
    >
      {icon ? <Icon art={icon} size={14} fallbackGlyph="star" /> : null}
      <span className="wx-chip-label">{children}</span>
      {count !== undefined && count !== null ? <span className="wx-chip-count">{count}</span> : null}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* 列表行                                                              */
/* ------------------------------------------------------------------ */

export interface ListItemProps {
  /** 成员头像（走 Avatar 的角色口径）。 */
  avatarRole?: AvatarRoleInput;
  /** 或直接给一张图 / 素材键。 */
  avatar?: ArtProp;
  /** 没有头像时给一个线性图标。 */
  icon?: GlyphName;
  title: ReactNode;
  subtitle?: ReactNode;
  /** 标题右侧的小标签区（境界、状态）。 */
  meta?: ReactNode;
  /** 右侧值（数量、等级）。 */
  value?: ReactNode;
  valueHint?: ReactNode;
  /** 右侧操作（一个 ghost 按钮）。给了 onClick 时不要再放可点元素。 */
  action?: ReactNode;
  selected?: boolean;
  disabled?: boolean;
  /** 禁用原因：显示在行内（触屏可见）。 */
  disabledReason?: string;
  onClick?: MouseEventHandler<HTMLButtonElement>;
  className?: string;
  testId?: string;
  guideId?: string;
}

/** 列表行：头像或图标 + 主标题 + 副标题 + 右侧值/操作；可选 selected / disabled。 */
export function ListItem(props: ListItemProps) {
  const {
    avatarRole,
    avatar,
    icon,
    title,
    subtitle,
    meta,
    value,
    valueHint,
    action,
    selected,
    disabled,
    disabledReason,
    onClick,
    className,
    testId,
    guideId,
  } = props;
  const lead = avatarRole ? (
    <Avatar role={avatarRole} size={40} className="wx-listitem-avatar" />
  ) : avatar ? (
    <Icon art={avatar} size={40} className="wx-listitem-avatar" fallbackGlyph="user" />
  ) : icon ? (
    <span className="wx-listitem-icon">
      <Glyph name={icon} size={20} />
    </span>
  ) : null;

  const inner = (
    <>
      {lead}
      <span className="wx-listitem-main">
        <span className="wx-listitem-title">
          {title}
          {meta ? <span className="wx-listitem-meta">{meta}</span> : null}
        </span>
        {subtitle ? <span className="wx-listitem-sub">{subtitle}</span> : null}
        {disabled && disabledReason ? <span className="wx-listitem-reason">{disabledReason}</span> : null}
      </span>
      {value !== undefined || valueHint ? (
        <span className="wx-listitem-value">
          {value !== undefined ? <span className="wx-listitem-value-text">{value}</span> : null}
          {valueHint ? <span className="wx-listitem-value-hint">{valueHint}</span> : null}
        </span>
      ) : null}
      {action ? <span className="wx-listitem-action">{action}</span> : null}
    </>
  );

  const cls = mergeClass("wx-listitem", selected && "wx-listitem-selected", disabled && "wx-listitem-disabled", className);
  if (onClick) {
    return (
      <button
        type="button"
        className={cls}
        disabled={disabled}
        aria-pressed={selected}
        data-testid={testId}
        data-guide-id={guideId}
        title={disabled ? disabledReason : undefined}
        onClick={onClick}
      >
        {inner}
      </button>
    );
  }
  return (
    <div className={cls} data-testid={testId} data-guide-id={guideId}>
      {inner}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 空态 / 锁定态 / 内联提示                                             */
/* ------------------------------------------------------------------ */

export interface EmptyAction {
  label: ReactNode;
  onClick: MouseEventHandler<HTMLButtonElement>;
  variant?: WxButtonVariant;
  testId?: string;
}

export interface EmptyStateProps {
  /** 空态文案由调用方给，图片上不写字。（兼容旧签名） */
  text?: ReactNode;
  /** 新：标题 + 说明分层，空态要给出下一步引导。 */
  title?: ReactNode;
  description?: ReactNode;
  icon?: GlyphName;
  action?: EmptyAction;
  className?: string;
  testId?: string;
}

/** 统一空态：图标 + 标题/文案 + 可选操作按钮（下一步引导）。 */
export function EmptyState({ text, title, description, icon = "empty", action, className, testId }: EmptyStateProps) {
  return (
    <div className={mergeClass("wx-empty", className)} role="status" data-testid={testId}>
      <span className="wx-empty-icon" aria-hidden="true">
        <Glyph name={icon} size={28} />
      </span>
      {title ? <span className="wx-empty-title">{title}</span> : null}
      {text ? <span className="wx-empty-text">{text}</span> : null}
      {description ? <span className="wx-empty-desc">{description}</span> : null}
      {action ? (
        <WxButton variant={action.variant ?? "secondary"} size="sm" onClick={action.onClick} testId={action.testId}>
          {action.label}
        </WxButton>
      ) : null}
    </div>
  );
}

export interface LockedStateProps {
  title: ReactNode;
  /** 锁定原因（为什么现在不能用）。 */
  reason?: ReactNode;
  /** **可读**的解锁条件（不写「还需 N 月」，写「约 N 年后开启」或具体条件）。 */
  condition: ReactNode;
  action?: EmptyAction;
  className?: string;
  testId?: string;
}

/** 锁定态：标题 + 锁定原因 + 可读解锁条件。 */
export function LockedState({ title, reason, condition, action, className, testId }: LockedStateProps) {
  return (
    <div className={mergeClass("wx-locked", className)} role="status" data-testid={testId}>
      <span className="wx-locked-icon" aria-hidden="true">
        <Glyph name="lock" size={24} />
      </span>
      <span className="wx-locked-title">{title}</span>
      {reason ? <span className="wx-locked-reason">{reason}</span> : null}
      <span className="wx-locked-condition">
        <span className="wx-locked-condition-label">解锁条件</span>
        <span className="wx-locked-condition-text">{condition}</span>
      </span>
      {action ? (
        <WxButton variant={action.variant ?? "secondary"} size="sm" onClick={action.onClick} testId={action.testId}>
          {action.label}
        </WxButton>
      ) : null}
    </div>
  );
}

export interface NoticeProps {
  tone?: "info" | "success" | "warn" | "error";
  title?: ReactNode;
  action?: ReactNode;
  icon?: GlyphName;
  className?: string;
  testId?: string;
  /** 兼容写法：与 WxButton 一致，`data-testid` 与 `testId` 任写一个都落到 DOM。 */
  "data-testid"?: string;
  children?: ReactNode;
}

const NOTICE_GLYPH: Record<NonNullable<NoticeProps["tone"]>, GlyphName> = {
  info: "info",
  success: "check",
  warn: "warn",
  error: "error",
};

/** 内联提示：info / success / warn / error。禁用原因、规则说明、结算结果都用它。 */
export function Notice({ tone = "info", title, action, icon, className, testId, "data-testid": dataTestId, children }: NoticeProps) {
  const urgent = tone === "warn" || tone === "error";
  return (
    <div className={mergeClass("wx-notice", "wx-notice-" + tone, className)} role={urgent ? "alert" : "status"} data-testid={testId ?? dataTestId}>
      <span className="wx-notice-icon" aria-hidden="true">
        <Glyph name={icon ?? NOTICE_GLYPH[tone]} size={18} />
      </span>
      <span className="wx-notice-main">
        {title ? <span className="wx-notice-title">{title}</span> : null}
        {children ? <span className="wx-notice-body">{children}</span> : null}
      </span>
      {action ? <span className="wx-notice-action">{action}</span> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 底部操作区 / 抽屉                                                    */
/* ------------------------------------------------------------------ */

export interface StickyFooterProps {
  /** 左侧说明（消耗、风险提示）；主操作仍在右侧。 */
  hint?: ReactNode;
  className?: string;
  testId?: string;
  children?: ReactNode;
}

/**
 * 底部操作区：固定在窗口正文底部（sticky），主操作在右。
 * 约定：children 里**最后一个** primary 按钮是主操作，会被推到最右；其余按顺序排在左侧。
 */
export function StickyFooter({ hint, className, testId, children }: StickyFooterProps) {
  return (
    <div className={mergeClass("wx-sticky-footer", className)} data-testid={testId}>
      {hint ? <div className="wx-sticky-footer-hint">{hint}</div> : null}
      <div className="wx-sticky-footer-actions">{children}</div>
    </div>
  );
}

export interface DrawerProps {
  open: boolean;
  title?: ReactNode;
  onClose: () => void;
  /** auto＝竖屏底部抽屉、横屏右侧面板（默认）；也可强制指定。 */
  side?: "auto" | "bottom" | "right";
  className?: string;
  testId?: string;
  children?: ReactNode;
}

/**
 * 抽屉：竖屏底部抽屉、横屏右侧面板（壳层「更多」与筛选共用）。
 * 打开时 Esc 关闭；点遮罩关闭；关闭时整棵子树不渲染。
 */
export function Drawer({ open, title, onClose, side = "auto", className, testId, children }: DrawerProps) {
  useEffect(() => {
    if (!open || typeof window === "undefined") return;
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="wx-drawer-root" data-testid={testId}>
      <div className="wx-drawer-backdrop" onClick={onClose} aria-hidden="true" />
      <aside
        className={mergeClass("wx-drawer", "wx-drawer-" + side, className)}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === "string" ? title : undefined}
      >
        <header className="wx-drawer-head">
          {title !== undefined ? <h2 className="wx-drawer-title">{title}</h2> : null}
          <button type="button" className="wx-drawer-close" aria-label="关闭" onClick={onClose}>
            <Glyph name="close" size={18} />
          </button>
        </header>
        <div className="wx-drawer-body wx-scroll">{children}</div>
      </aside>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 滚动区                                                              */
/* ------------------------------------------------------------------ */

export interface ScrollRegionProps {
  className?: string;
  children?: ReactNode;
  testId?: string;
  style?: CSSProperties;
}

/** 正文滚动区：窗口正文内部滚动，不把整窗撑出视口；键盘可聚焦滚动。 */
export function ScrollRegion({ className, children, testId, style }: ScrollRegionProps) {
  return (
    <div className={mergeClass("wx-scroll", className)} data-testid={testId} style={style} tabIndex={0} role="group">
      {children}
    </div>
  );
}
