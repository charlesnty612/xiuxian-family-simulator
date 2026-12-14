import type { CSSProperties } from "react";
import { Badge, Glyph, type GlyphName } from "../components/index.js";
import { uiArt } from "../assets/index.js";
import type { DomainKey } from "./domains.js";

/**
 * 底部一级域导航（V2 §1.1）：固定 5 槽（家族 / 修炼 / 产业 / 宝库 / 外界），没有「更多」、没有全局抽屉。
 *
 * - 每个槽位带待办红点（badges.ts 计算）；
 * - 当前打开的窗口属于哪个域，槽位就高亮；
 * - 整域都未解锁时槽位仍可点，由宿主给「下一个即将解锁」的可读提示（不出现点不开的死入口）。
 */

export interface DomainBarItem {
  key: DomainKey;
  label: string;
  glyph: GlyphName;
  /** 待办数；0 不画角标。 */
  badge: number;
  /** 整域尚无已解锁子系统（点击只给预告）。 */
  locked: boolean;
}

export interface DomainBarProps {
  items: readonly DomainBarItem[];
  activeKey: DomainKey | null;
  onSelect: (key: DomainKey) => void;
}

const barStyle: CSSProperties = {
  position: "relative",
  display: "flex",
  alignItems: "stretch",
  flexWrap: "nowrap",
  flexShrink: 0,
};

export function DomainBar({ items, activeKey, onSelect }: DomainBarProps) {
  const barBg = uiArt("bar_bottom");
  // 底栏是一张深色木石底图：深墨字压在上面会糊成一片。这里在底图之上再压一层深色渐变
  // （素材缺失时也有底色），字色统一走 --wx-nav-* 令牌，见 shell.css 的 .wx-shell-domain-slot。
  return (
    <nav
      style={{
        ...barStyle,
        backgroundColor: "var(--wx-nav-ground, #123028)",
        backgroundImage:
          "linear-gradient(180deg, var(--wx-nav-veil-top, rgba(20, 44, 36, 0.82)) 0%, var(--wx-nav-veil-bottom, rgba(11, 29, 25, 0.93)) 100%), url(" +
          barBg.url +
          ")",
        backgroundSize: "cover",
        backgroundPosition: "center",
      }}
      className="wx-shell-domain-bar"
      data-testid="feature-bar"
      aria-label="底部功能栏"
    >
      <div className="wx-shell-domain-main" data-testid="feature-main">
        {items.map((item) => {
          const active = item.key === activeKey;
          return (
            <button
              key={item.key}
              type="button"
              className={
                "wx-shell-domain-slot" +
                (active ? " wx-shell-domain-slot-active" : "") +
                (item.locked ? " wx-shell-domain-slot-locked" : "")
              }
              data-testid={"domain-" + item.key}
              data-active={active ? "true" : "false"}
              data-locked={item.locked ? "true" : "false"}
              aria-current={active ? "page" : undefined}
              onClick={() => onSelect(item.key)}
            >
              <Badge count={item.badge > 0 ? item.badge : undefined} tone="danger" testId={"domain-badge-" + item.key}>
                <span className="wx-shell-domain-icon">
                  <Glyph name={item.glyph} size={22} />
                </span>
              </Badge>
              <span className="wx-shell-domain-label">{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
