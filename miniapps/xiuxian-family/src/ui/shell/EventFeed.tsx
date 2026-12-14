import { useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { Glyph } from "../components/index.js";
import { listFeed, subscribeFeed, type FeedItem } from "./feedStore.js";

/**
 * 主屏家族动态流（V2 §1.3）：浮置在家谱底部，2–3 行水墨条，可点跳对应子系统。
 *
 * - 数据来自 `feedStore`（内存态，不写存档）；
 * - 行数默认 3（横屏由 CSS 只显示前两行）；空态渲染一个隐藏容器（保留 testid 便于测试与实测脚本定位）；
 * - V2.1：星标族人的动态行加金色左边线（`starredRoleIds`）；
 * - V2.2：`extra` 槽（主屏「收菜」浮标）与动态行同处一个纵向流里排版。此前浮标是绝对定位，
 *   3 行动态会把 107×44 的浮标整个盖住（实测重叠 100%，落点最上层是动态行文字），点不到。
 */

export interface EventFeedProps {
  onOpen: (windowId: string, payload?: unknown) => void;
  rows?: number;
  /** V2.1：天骄星标成员 id。 */
  starredRoleIds?: ReadonlySet<number>;
  /** V2.2：动态流上方的附加操作（主屏「收菜」浮标），参与同一纵向排版。 */
  extra?: ReactNode;
}

export function EventFeed({ onOpen, rows = 3, starredRoleIds, extra }: EventFeedProps) {
  const feed = useSyncExternalStore(subscribeFeed, listFeed, listFeed);
  const visible: FeedItem[] = feed.slice(0, rows);
  return (
    <section className="wx-shell-feed" data-testid="event-feed" data-count={String(feed.length)} data-empty={visible.length === 0 ? "true" : "false"} aria-label="家族动态">
      {extra ? <div className="wx-shell-feed-extra">{extra}</div> : null}
      {visible.length === 0 ? null : (
        <ul className="wx-shell-feed-list">
          {visible.map((item) => {
            const starred = item.roleId !== undefined && starredRoleIds?.has(item.roleId) === true;
            const clickable = typeof item.windowId === "string" && item.windowId !== "";
            return (
              <li key={item.id}>
                <button
                  type="button"
                  className="wx-shell-feed-row"
                  data-tone={item.tone}
                  data-kind={item.kind}
                  data-starred={starred ? "true" : "false"}
                  data-testid={"event-feed-row-" + item.id}
                  data-window={item.windowId}
                  disabled={!clickable}
                  onClick={() => {
                    if (!clickable) return;
                    onOpen(item.windowId as string, item.roleId !== undefined ? { roleId: item.roleId } : undefined);
                  }}
                >
                  <span className="wx-shell-feed-dot" aria-hidden="true" />
                  <span className="wx-shell-feed-text">{item.text}</span>
                  {clickable ? <Glyph name="chevron-right" size={12} /> : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
