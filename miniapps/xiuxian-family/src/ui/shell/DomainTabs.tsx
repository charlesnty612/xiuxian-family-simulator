import { Glyph, Tabs, type TabItem } from "../components/index.js";
import { unlockConditionText } from "./domains.js";

/**
 * 域内子系统页签条（V2 §1.1）：渲染在窗口标题条之下、正文之上，只出现在窗口层最上层的窗口上。
 *
 * - 页签沿用原功能栏入口的 `data-testid="feature-{windowId}"` 与 `data-guide-id`（引导锚点不变）；
 * - 未解锁但剩余 ≤60 个月的子系统灰显可点（宿主给可读条件），更远期的只留预告条（V2 §3.2）。
 */

export interface DomainTabItem {
  windowId: string;
  label: string;
  locked: boolean;
  remain: number;
  anchor?: string;
  badge?: number;
}

export interface DomainTabsProps {
  domainLabel: string;
  tabs: readonly DomainTabItem[];
  currentId: string;
  /** 下一个即将解锁的子系统（远期项只给这一条预告）。 */
  next?: { label: string; remain: number } | null;
  onSelect: (windowId: string) => void;
}

export function DomainTabs({ domainLabel, tabs, currentId, next, onSelect }: DomainTabsProps) {
  const items: TabItem[] = tabs.map((tab) => ({
    key: tab.windowId,
    label: tab.label,
    locked: tab.locked,
    badge: tab.badge && tab.badge > 0 ? tab.badge : undefined,
    testId: "feature-" + tab.windowId,
    guideId: tab.anchor,
  }));
  return (
    <div className="wx-domain-tabs" data-testid="domain-tabs" data-domain={domainLabel}>
      <Tabs items={items} value={currentId} onChange={onSelect} ariaLabel={domainLabel + "子系统"} testId="domain-tabs-bar" />
      {next ? (
        <p className="wx-domain-next" data-testid="domain-next-unlock">
          <Glyph name="lock" size={14} />
          <span>{"下一个即将解锁：" + next.label}</span>
          <span className="wx-domain-next-when">{unlockConditionText(next.remain)}</span>
        </p>
      ) : null}
    </div>
  );
}
