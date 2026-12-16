import { Tabs, type TabItem } from "../components/index.js";

/**
 * 域内子系统页签条（V2 §1.1）：渲染在窗口标题条之下、正文之上，只出现在窗口层最上层的窗口上。
 *
 * - 页签沿用原功能栏入口的 `data-testid="feature-{windowId}"` 与 `data-guide-id`（引导锚点不变）；
 * - 未解锁的子系统不展示（既不出锁页签，也没有「下一个即将解锁」预告条）。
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

export function DomainTabs({ domainLabel, tabs, currentId, onSelect }: DomainTabsProps) {
  const items: TabItem[] = tabs.filter((tab) => !tab.locked).map((tab) => ({
    key: tab.windowId,
    label: tab.label,
    locked: false,
    badge: tab.badge && tab.badge > 0 ? tab.badge : undefined,
    testId: "feature-" + tab.windowId,
    guideId: tab.anchor,
  }));
  return (
    <div className="wx-domain-tabs" data-testid="domain-tabs" data-domain={domainLabel}>
      <Tabs items={items} value={currentId} onChange={onSelect} ariaLabel={domainLabel + "子系统"} testId="domain-tabs-bar" />
    </div>
  );
}
