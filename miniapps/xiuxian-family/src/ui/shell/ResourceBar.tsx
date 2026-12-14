import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Icon, formatNumber } from "../components/index.js";
import { iconForResource, iconForTop } from "../assets/index.js";
import { resourceTypeOf, type ResourceView } from "./resources.js";

/**
 * 顶部资源条（改造规范 §7.1 + 实机验收 P0-2）：
 * - 第一行：五种资源（图标 + 缩写数值，竖屏不显示名称标签），点击资源打开 `economy.resource` 说明窗；
 *   行尾靠右放「更多」按钮；
 * - 图腾·评价入口压缩到时间条那一行（见 TimeControls），不再单独占一行。
 *
 * 暂停 / 继续 / 加速只在时间条出现，顶栏不再放重复入口。
 * 触控目标 ≥44px（--wx-touch）；内联样式只留布局骨架，外观走 shell.css。
 */

export interface TopAction {
  /** 稳定 key，同时用作 data-testid 后缀。 */
  key: string;
  /** iconForTop 的 name（top_{name}.webp）。 */
  icon: string;
  label: string;
  /** 打开既有注册表 id。 */
  windowId: string;
}

/** 「更多」菜单顺序：签到 / 成就 / 邮件 / 排名 / 帮助 / 设置。 */
export const TOP_ACTIONS: readonly TopAction[] = [
  { key: "qiandao", icon: "qiandao", label: "签到", windowId: "qiandao.panel" },
  { key: "chengjiu", icon: "chengjiu", label: "成就", windowId: "chengjiu.panel" },
  { key: "youjian", icon: "youjian", label: "邮件", windowId: "youjian.panel" },
  { key: "paiming", icon: "paiming", label: "排名", windowId: "paiming.panel" },
  { key: "help", icon: "bangzhu", label: "帮助", windowId: "shell.help" },
  { key: "settings", icon: "shezhi", label: "设置", windowId: "shell.settings" },
];

export interface ResourceBarProps {
  resources: ResourceView[];
  /** 打开窗口（App 注入 openWindow）；缺省时菜单按钮只保留禁用态提示。 */
  onOpenWindow?: (id: string) => void;
}

const barStyle: CSSProperties = {
  display: "flex", alignItems: "center", gap: 8,
  padding: "4px 10px",
};
const chipsStyle: CSSProperties = { flex: "1 1 auto", minWidth: 0, display: "flex", alignItems: "center", gap: 6 };
const chipStyle: CSSProperties = {
  display: "flex", alignItems: "center", gap: 6,
  minHeight: 44, minWidth: 72, padding: "4px 8px",
};
const chipTextStyle: CSSProperties = { display: "flex", flexDirection: "column", justifyContent: "center", minWidth: 0 };
const moreStyle: CSSProperties = { display: "flex", alignItems: "center", gap: 2, flexShrink: 0 };
const moreBtnStyle: CSSProperties = {
  position: "relative", display: "inline-flex", alignItems: "center", justifyContent: "center",
  minWidth: 44, minHeight: 44, padding: "2px 8px", gap: 4,
  cursor: "pointer", fontFamily: "inherit",
};

export function ResourceBar({ resources, onOpenWindow }: ResourceBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement | null>(null);

  // 点菜单外或按 Esc 收起。
  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (ev: PointerEvent): void => {
      const host = moreRef.current;
      if (host && ev.target instanceof Node && host.contains(ev.target)) return;
      setMenuOpen(false);
    };
    const onKeyDown = (ev: KeyboardEvent): void => {
      if (ev.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  return (
    <div style={barStyle} className="wx-shell-resource-bar" data-testid="resource-bar" aria-label="资源条">
      <div style={chipsStyle} className="wx-shell-resource-chips">
        {resources.map((r) => (
          <button
            key={r.key}
            type="button"
            style={chipStyle}
            className="wx-shell-resource-chip"
            data-testid={"resource-" + r.key}
            onClick={() => onOpenWindow?.("economy.resource")}
            title={r.label}
          >
            <Icon art={iconForResource(resourceTypeOf(r.key))} size={22} className="wx-shell-resource-icon" />
            <span style={chipTextStyle}>
              <span className="wx-shell-chip-label">{r.label}</span>
              <span className="wx-shell-chip-value">{formatNumber(r.value)}</span>
            </span>
          </button>
        ))}
      </div>

      <div ref={moreRef} style={moreStyle} className="wx-shell-more" data-testid="more-menu">
        <button
          type="button"
          style={moreBtnStyle}
          className="wx-shell-more-btn"
          data-testid="more-trigger"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-label="更多功能"
          onClick={() => setMenuOpen((v) => !v)}
        >
          <Icon art={iconForTop("gengduo")} size={26} fallbackGlyph="filter" />
          <span className="wx-shell-more-label">更多</span>
        </button>
        <div
          className="wx-shell-more-menu"
          role="menu"
          aria-label="更多功能"
          data-testid="more-menu-panel"
          data-open={menuOpen ? "true" : "false"}
          hidden={!menuOpen}
        >
          {TOP_ACTIONS.map((action) => (
            <button
              key={action.key}
              type="button"
              role="menuitem"
              className="wx-shell-more-item"
              data-testid={"top-" + action.key}
              disabled={!onOpenWindow}
              onClick={() => {
                setMenuOpen(false);
                if (action.windowId) onOpenWindow?.(action.windowId);
              }}
            >
              <Icon art={iconForTop(action.icon)} size={20} fallbackGlyph="star" />
              <span className="wx-shell-more-item-label">{action.label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
