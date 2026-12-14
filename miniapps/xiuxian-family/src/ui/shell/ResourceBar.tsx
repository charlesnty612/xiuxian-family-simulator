import type { CSSProperties } from "react";
import { Icon } from "../components/index.js";
import { iconForResource, iconForTop } from "../assets/index.js";
import { formatCount, resourceTypeOf, type ResourceView, type TotemView } from "./resources.js";
import { accelActive, formatAccelRemaining } from "./hostRules.js";

/**
 * 顶部资源条：五种资源（图标 + 数值）、图腾与评价入口、顶栏图标动作。
 *
 * P3 口径（P3-接口与边界 §4.2 / P3-内部接口约定 §4）：
 * - 资源图标走 A 的 iconForResource(1..5)，顶栏图标走 iconForTop(name)；
 * - 顶栏按钮打开既有注册表窗口（签到/设置/成就/邮件/排名/帮助/加速），暂停走壳层时间控制；
 * - 触控目标 ≥44px（--wx-touch）。
 * 新 props 全部可选，既有调用（资源条纯展示）行为不变。
 */

export interface TopAction {
  /** 稳定 key，同时用作 data-testid 后缀。 */
  key: string;
  /** iconForTop 的 name（top_{name}.webp）。 */
  icon: string;
  label: string;
  /** 打开既有注册表 id；null＝壳层本地动作（暂停/继续）。 */
  windowId: string | null;
}

/** 顶栏动作顺序按原作 SJHomeh 顶部一排：签到、设置、成就、邮件、排名、帮助、加速、暂停/继续。 */
export const TOP_ACTIONS: readonly TopAction[] = [
  { key: "qiandao", icon: "qiandao", label: "签到", windowId: "qiandao.panel" },
  { key: "settings", icon: "shezhi", label: "设置", windowId: "shell.settings" },
  { key: "chengjiu", icon: "chengjiu", label: "成就", windowId: "chengjiu.panel" },
  { key: "youjian", icon: "youjian", label: "邮件", windowId: "youjian.panel" },
  { key: "paiming", icon: "paiming", label: "排名", windowId: "paiming.panel" },
  { key: "help", icon: "bangzhu", label: "帮助", windowId: "shell.help" },
  { key: "jiasu", icon: "jiasu", label: "加速", windowId: "shell.jiasu" },
  { key: "pause", icon: "zanting", label: "暂停", windowId: null },
];

export interface ResourceBarProps {
  resources: ResourceView[];
  totem: TotemView;
  onTotemEntry: () => void;
  /** 顶栏动作打开窗口（App 注入 openWindow）；缺省时顶栏按钮只保留禁用态提示。 */
  onOpenWindow?: (id: string) => void;
  /** 暂停/继续（与时间条同一个 manual 暂停原因）。 */
  onTogglePause?: () => void;
  manualPaused?: boolean;
  /** 加速剩余毫秒：>0 时加速图标带进行中角标。 */
  accelRemainingMs?: number;
}

const barStyle: CSSProperties = {
  display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap",
  padding: "8px 10px", background: "#f7f3e8", borderBottom: "1px solid #d8cdb2",
  fontFamily: "system-ui, sans-serif",
};
const chipsStyle: CSSProperties = { display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", flex: "1 1 auto" };
const chipStyle: CSSProperties = {
  display: "flex", alignItems: "center", gap: 6,
  minHeight: 44, minWidth: 84, padding: "4px 10px",
  border: "1px solid #d8cdb2", borderRadius: 6, background: "#fffdf6",
};
const chipTextStyle: CSSProperties = { display: "flex", flexDirection: "column", justifyContent: "center" };
const labelStyle: CSSProperties = { fontSize: 11, color: "#8a7a52", lineHeight: 1.2 };
const valueStyle: CSSProperties = { fontSize: 16, fontWeight: 600, color: "#3d3220", lineHeight: 1.3 };
const totemStyle: CSSProperties = {
  display: "flex", alignItems: "center", gap: 6,
  minHeight: 44, padding: "4px 12px", border: "1px solid #b8a678", borderRadius: 6,
  background: "#fff6dd", cursor: "pointer", fontFamily: "inherit", textAlign: "left",
};
const actionsStyle: CSSProperties = { display: "flex", alignItems: "center", gap: 4, flexShrink: 0 };
const actionBtnStyle: CSSProperties = {
  position: "relative", display: "inline-flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
  minWidth: 44, minHeight: 44, padding: "2px 4px", gap: 1,
  border: "1px solid transparent", borderRadius: 6, background: "transparent",
  cursor: "pointer", fontFamily: "inherit",
};
const actionLabelStyle: CSSProperties = { fontSize: 10, color: "#6b6045", lineHeight: 1.1 };
const badgeStyle: CSSProperties = {
  position: "absolute", right: 2, top: 0, fontSize: 10, fontWeight: 600,
  color: "#9a3a2c", background: "#fff6dd", borderRadius: 6, padding: "0 3px",
};

export function ResourceBar({
  resources,
  totem,
  onTotemEntry,
  onOpenWindow,
  onTogglePause,
  manualPaused = false,
  accelRemainingMs = 0,
}: ResourceBarProps) {
  const stars = "★".repeat(Math.max(0, Math.min(5, totem.star)));
  const accelOn = accelActive(accelRemainingMs);
  return (
    <div style={barStyle} className="wx-shell-resource-bar" data-testid="resource-bar" aria-label="资源条">
      <div style={chipsStyle}>
        {resources.map((r) => (
          <div key={r.key} style={chipStyle} className="wx-shell-resource-chip" data-testid={"resource-" + r.key}>
            <Icon art={iconForResource(resourceTypeOf(r.key))} size={20} className="wx-shell-resource-icon" />
            <span style={chipTextStyle}>
              <span style={labelStyle}>{r.label}</span>
              <span style={valueStyle}>{formatCount(r.value)}</span>
            </span>
          </div>
        ))}
        <button type="button" style={totemStyle} className="wx-shell-totem" data-testid="totem-entry" onClick={onTotemEntry} title="图腾与家族评价">
          <span style={chipTextStyle}>
            <span style={labelStyle}>图腾 · 评价</span>
            <span style={valueStyle}>
              {totem.guardName} Lv.{totem.lv}
              {totem.titleName ? " · " + totem.titleName : ""}
              {stars ? " " + stars : ""}
            </span>
          </span>
        </button>
      </div>
      <div style={actionsStyle} className="wx-shell-top-actions" role="toolbar" aria-label="顶栏功能">
        {TOP_ACTIONS.map((action) => {
          const isPause = action.windowId === null;
          const disabled = !isPause && !onOpenWindow;
          return (
            <button
              key={action.key}
              type="button"
              style={actionBtnStyle}
              className="wx-shell-top-btn"
              data-testid={"top-" + action.key}
              aria-label={isPause ? (manualPaused ? "继续时间" : "暂停时间") : action.label}
              aria-pressed={isPause ? manualPaused : undefined}
              title={disabled ? "窗口未接入" : action.label}
              disabled={disabled}
              onClick={() => {
                if (isPause) {
                  onTogglePause?.();
                  return;
                }
                if (action.windowId) onOpenWindow?.(action.windowId);
              }}
            >
              <Icon art={iconForTop(isPause && manualPaused ? "jixu" : action.icon)} size={24} />
              {accelOn && action.key === "jiasu" ? (
                <span style={badgeStyle} data-testid="top-jiasu-remaining">{formatAccelRemaining(accelRemainingMs)}</span>
              ) : null}
              <span style={actionLabelStyle}>{isPause && manualPaused ? "继续" : action.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
