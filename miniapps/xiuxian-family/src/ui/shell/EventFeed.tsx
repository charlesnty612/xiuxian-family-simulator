import { useSyncExternalStore } from "react";
import { Glyph } from "../components/index.js";
import { listFeed, subscribeFeed, type FeedItem } from "./feedStore.js";

/**
 * 主屏家族动态流（V2 §1.3）：浮置在家谱底部，2–3 行半透明水墨条，可点跳对应子系统。
 *
 * - 数据来自 `feedStore`（内存态，不写存档）；
 * - 行数默认 3；空态渲染一个隐藏容器（保留 testid 便于测试与实测脚本定位）；
 * - V2.1：星标族人的动态行加金色左边线（`starredRoleIds`）。
 */

export interface EventFeedProps {
  onOpen: (windowId: string, payload?: unknown) => void;
  rows?: number;
  /** V2.1：天骄星标成员 id。 */
  starredRoleIds?: ReadonlySet<number>;
}

export function EventFeed({ onOpen, rows = 3, starredRoleIds }: EventFeedProps) {
  const feed = useSyncExternalStore(subscribeFeed, listFeed, listFeed);
  const visible: FeedItem[] = feed.slice(0, rows);
  return (
    <section className="wx-shell-feed" data-testid="event-feed" data-count={String(feed.length)} data-empty={visible.length === 0 ? "true" : "false"} aria-label="家族动态">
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
