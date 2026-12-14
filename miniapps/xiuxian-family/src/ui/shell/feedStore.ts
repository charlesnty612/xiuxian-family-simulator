/**
 * 主屏家族动态流（V2 §1.3）：内存态环形缓冲，**不写存档、不新增存档分键**。
 *
 * - 数据来自两处：存档快照差分（`feedDerive.ts`）与事件总线静默化结果（V2.1）；
 * - 只保留最近 `FEED_MAX` 条，主屏最多浮置 2–3 行（`EventFeed` 自己截断）；
 * - 组件侧用 `useSyncExternalStore` 订阅，快照引用只在内容变化时更换。
 */

export type FeedTone = "jade" | "gold" | "cinnabar" | "ink";

export type FeedKind =
  | "birth"
  | "breakthrough"
  | "death"
  | "marry"
  | "child"
  | "lilian"
  | "month"
  | "chengjiu"
  | "event"
  | "totem"
  | "duishou";

export interface FeedItem {
  id: number;
  kind: FeedKind;
  text: string;
  tone: FeedTone;
  /** 点击跳转的窗口 id；不填则该行不可点。 */
  windowId?: string;
  /** 关联族人 id（V2.1 星标高亮 / 点击看人）。 */
  roleId?: number;
  /** 发生时的家族日期（用于排序与族史碑）。 */
  year: number;
  month: number;
  day: number;
}

export type FeedItemInput = Omit<FeedItem, "id">;

export const FEED_MAX = 40;

let items: FeedItem[] = [];
let snapshot: readonly FeedItem[] = items;
let seq = 1;
const listeners = new Set<() => void>();

function emit(): void {
  snapshot = items;
  for (const fn of listeners) fn();
}

/** 追加一条动态（最新在前）。 */
export function pushFeed(input: FeedItemInput): FeedItem {
  const item: FeedItem = { ...input, id: seq++ };
  items = [item, ...items].slice(0, FEED_MAX);
  emit();
  return item;
}

/** 批量追加：传入顺序即「最新在前」的展示顺序，整批插到现有列表最前面。 */
export function pushFeedAll(inputs: readonly FeedItemInput[]): void {
  if (inputs.length === 0) return;
  const added = inputs.map((input) => ({ ...input, id: seq++ } as FeedItem));
  items = [...added, ...items].slice(0, FEED_MAX);
  emit();
}

/** 当前快照（引用稳定，直到内容变化）。 */
export function listFeed(): readonly FeedItem[] {
  return snapshot;
}

export function subscribeFeed(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function clearFeed(): void {
  if (items.length === 0) return;
  items = [];
  emit();
}
