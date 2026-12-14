import type { CSSProperties } from "react";
import { Badge, Icon, formatNumber } from "../components/index.js";
import { iconForResource, iconForTop } from "../assets/index.js";
import { resourceTypeOf, type ResourceView } from "./resources.js";

/**
 * 顶部资源条（V2 §1.1 / §1.4）：
 * - 第一行：五种资源（图标 + 缩写数值），灵石旁带紧凑月净增率小字（+X/月），点击打开资源明细；
 * - 右上角收敛为两个固定轻按钮：「消息/福利」（带总红点，点开用页签切换 邮件 / 签到 / 成就）与「设置」；
 *   **不再有「更多」下拉菜单**（底部也不再有大抽屉）。
 * - 暂停 / 继续 / 加速只在时间条出现。
 * 触控目标 ≥44px（--wx-touch）；内联样式只留布局骨架，外观走 shell.css。
 */

export interface ResourceBarProps {
  resources: ResourceView[];
  /** 打开窗口（App 注入 openWindow）。 */
  onOpenWindow?: (id: string) => void;
  /** 打开「消息/福利」聚合页签（邮件 / 签到 / 成就）。 */
  onOpenWelfare?: () => void;
  /** 消息/福利总红点数（未读邮件 + 今日可签到 + 可领成就）。 */
  welfareBadge?: number;
  /** 灵石预计月净增（+X/月）；不传或非有限数时不渲染。 */
  goldNetPerMonth?: number;
  /** V2.1：各资源当前正在播放的正向飘字（key → 文案），由宿主按增量注入。 */
  floats?: Partial<Record<string, string>>;
  /** V2.1：飘字批次号——变化时重挂飘字节点，保证同一文案连播两次也会重播动画。 */
  floatSeq?: number;
}

const barStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 6,
  padding: "4px 8px",
};
const chipsStyle: CSSProperties = { flex: "1 1 auto", minWidth: 0, display: "flex", alignItems: "center", gap: 4 };
const chipStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 4,
  minHeight: 44,
  minWidth: 0,
  padding: "2px 6px",
};
const chipTextStyle: CSSProperties = { display: "flex", flexDirection: "column", justifyContent: "center", minWidth: 0 };
const actionsStyle: CSSProperties = { display: "flex", alignItems: "center", gap: 2, flexShrink: 0 };
const actionBtnStyle: CSSProperties = {
  position: "relative",
  display: "inline-flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  minWidth: 44,
  minHeight: 44,
  padding: "2px 4px",
  gap: 1,
  cursor: "pointer",
  fontFamily: "inherit",
};

/** 月净增率文案：正数带 +，负数带 −，0 显示「±0/月」。 */
export function formatNetPerMonth(value: number): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "";
  const rounded = Math.round(value);
  if (rounded === 0) return "±0/月";
  return (rounded > 0 ? "+" : "−") + formatNumber(Math.abs(rounded)) + "/月";
}

export function ResourceBar({ resources, onOpenWindow, onOpenWelfare, welfareBadge = 0, goldNetPerMonth, floats, floatSeq = 0 }: ResourceBarProps) {
  const netText = goldNetPerMonth === undefined ? "" : formatNetPerMonth(goldNetPerMonth);
  return (
    <div style={barStyle} className="wx-shell-resource-bar" data-testid="resource-bar" aria-label="资源条">
      <div style={chipsStyle} className="wx-shell-resource-chips">
        {resources.map((r) => {
          const floatText = floats?.[r.key];
          return (
            <button
              key={r.key}
              type="button"
              style={chipStyle}
              className="wx-shell-resource-chip"
              data-testid={"resource-" + r.key}
              onClick={() => onOpenWindow?.("economy.resource")}
              title={r.label}
            >
              <Icon art={iconForResource(resourceTypeOf(r.key))} size={20} className="wx-shell-resource-icon" />
              <span style={chipTextStyle} className="wx-shell-chip-text">
                <span className="wx-shell-chip-label">{r.label}</span>
                <span className="wx-shell-chip-value">{formatNumber(r.value)}</span>
                {r.key === "gold" && netText ? (
                  <span className="wx-shell-chip-net" data-testid="resource-gold-net">
                    {netText}
                  </span>
                ) : null}
              </span>
              {floatText ? (
                <span
                  key={"float-" + r.key + "-" + floatSeq}
                  className="wx-shell-chip-float"
                  data-testid={"resource-float-" + r.key}
                  aria-hidden="true"
                >
                  {floatText}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      <div style={actionsStyle} className="wx-shell-top-actions" data-testid="top-actions">
        <button
          type="button"
          style={actionBtnStyle}
          className="wx-shell-top-btn"
          data-testid="top-welfare"
          aria-label="消息与福利"
          onClick={() => onOpenWelfare?.()}
        >
          <Badge count={welfareBadge > 0 ? welfareBadge : undefined} tone="danger" testId="top-welfare-badge">
            <Icon art={iconForTop("youjian")} size={22} fallbackGlyph="info" />
          </Badge>
          <span className="wx-shell-top-label">消息</span>
        </button>
        <button
          type="button"
          style={actionBtnStyle}
          className="wx-shell-top-btn"
          data-testid="top-settings"
          aria-label="设置"
          onClick={() => onOpenWindow?.("shell.settings")}
        >
          <Icon art={iconForTop("shezhi")} size={22} fallbackGlyph="settings" />
          <span className="wx-shell-top-label">设置</span>
        </button>
      </div>
    </div>
  );
}
