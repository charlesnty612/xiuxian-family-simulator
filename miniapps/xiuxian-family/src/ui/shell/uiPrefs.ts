import { useSyncExternalStore } from "react";

/**
 * UI 偏好存储（V2.1）：独立 localStorage 键 `xiuxian_ui_prefs_v1`，**不碰 43 分键存档**。
 *
 * - 读写一律 try/catch 兜底：隐私模式 / Node 测试环境 / 旧 WebView 下读不到就用默认值，绝不抛错；
 * - 只放「界面偏好」，不含任何业务结算数据；
 * - 组件侧用 `useUiPrefs()` 订阅，改动即时生效。
 */

export const UI_PREFS_KEY = "xiuxian_ui_prefs_v1";

export interface UiPrefs {
  /** 天骄星标成员 id（重点培养）：家谱金边 + 选人列表置顶 + 动态流高亮。 */
  starredRoleIds: number[];
  /** 普通事件静默化：无选项的日常/播报型事件自动结算并写入动态流，不弹窗打断。 */
  silentEvents: boolean;
  /**
   * 事件自动选择（V2.2）：需要抉择的事件按规则自动选中并结算，不再弹窗。
   * 结算仍走会话注入的 `payload.onApply`；没写盘 / 无可选项时回退到弹窗。
   */
  autoPickEvents: boolean;
  /** 事件自动选择记住的档位（1 起，按选项列表里「非婉拒档」的顺序；默认 1 = 第一档）。 */
  autoPickTier: number;
  /** 看面板时保持时间流动：打开非强制阻塞窗口不再自动暂停时钟。 */
  keepTimeFlow: boolean;
  /** 家谱隐藏已故成员。 */
  hideDead: boolean;
  /**
   * 战斗「速战」（R18）：非关键战斗档不再切战斗窗，直接按 applier 内自动模拟结算。
   * 关键战（首次猎兽强敌 / 高危除恶 / 兽潮）仍切手操战斗窗，并在选项上标「需手操」。
   */
  battleQuickResolve: boolean;
  /** 待办汇总「可选使用神源」：勾选后三师付费连晋、灵纹升级与灵石/仙晶不足补差才消耗神源（记住选择）。 */
  todoUseShenyuan: boolean;
}

const DEFAULT_PREFS: UiPrefs = {
  starredRoleIds: [],
  silentEvents: false,
  autoPickEvents: false,
  autoPickTier: 1,
  keepTimeFlow: false,
  hideDead: false,
  battleQuickResolve: false,
  todoUseShenyuan: false,
};

function storage(): Storage | null {
  try {
    if (typeof globalThis === "undefined") return null;
    const ls = (globalThis as { localStorage?: Storage }).localStorage;
    return ls ?? null;
  } catch {
    return null;
  }
}

function sanitize(raw: unknown): UiPrefs {
  const out: UiPrefs = { ...DEFAULT_PREFS };
  if (!raw || typeof raw !== "object") return out;
  const r = raw as Record<string, unknown>;
  if (Array.isArray(r.starredRoleIds)) {
    out.starredRoleIds = Array.from(
      new Set(
        r.starredRoleIds
          .map((v) => (typeof v === "number" ? Math.floor(v) : Number.NaN))
          .filter((v) => Number.isFinite(v) && v > 0),
      ),
    );
  }
  for (const key of ["silentEvents", "autoPickEvents", "keepTimeFlow", "hideDead", "battleQuickResolve", "todoUseShenyuan"] as const) {
    if (typeof r[key] === "boolean") out[key] = r[key] as boolean;
  }
  if (typeof r.autoPickTier === "number" && Number.isFinite(r.autoPickTier) && r.autoPickTier >= 1) {
    out.autoPickTier = Math.min(99, Math.floor(r.autoPickTier));
  }
  return out;
}

let cache: UiPrefs | null = null;
let snapshot: UiPrefs = DEFAULT_PREFS;
const listeners = new Set<() => void>();

function emit(): void {
  snapshot = cache ?? DEFAULT_PREFS;
  for (const fn of listeners) fn();
}

/** 读取偏好（带缓存；失败回落默认值）。 */
export function readUiPrefs(): UiPrefs {
  if (cache) return cache;
  let parsed: unknown = null;
  try {
    const raw = storage()?.getItem(UI_PREFS_KEY);
    parsed = raw ? JSON.parse(raw) : null;
  } catch {
    parsed = null;
  }
  cache = sanitize(parsed);
  snapshot = cache;
  return cache;
}

/** 覆盖写入（失败静默忽略，内存态仍然生效）。 */
export function writeUiPrefs(next: UiPrefs): UiPrefs {
  cache = sanitize(next);
  try {
    storage()?.setItem(UI_PREFS_KEY, JSON.stringify(cache));
  } catch {
    // 存不进去不影响本次会话
  }
  emit();
  return cache;
}

/** 局部更新。 */
export function updateUiPrefs(patch: Partial<UiPrefs>): UiPrefs {
  return writeUiPrefs({ ...readUiPrefs(), ...patch });
}

export function isStarred(roleId: number): boolean {
  return readUiPrefs().starredRoleIds.includes(roleId);
}

/** 切换天骄星标，返回最新偏好。 */
export function toggleStar(roleId: number): UiPrefs {
  const prefs = readUiPrefs();
  const has = prefs.starredRoleIds.includes(roleId);
  return writeUiPrefs({
    ...prefs,
    starredRoleIds: has ? prefs.starredRoleIds.filter((id) => id !== roleId) : [...prefs.starredRoleIds, roleId],
  });
}

/** 清掉已不存在 / 已故成员的星标（可选的 housekeeping，由壳层在成员变化时调用）。 */
export function pruneStars(aliveIds: ReadonlySet<number>): UiPrefs {
  const prefs = readUiPrefs();
  const next = prefs.starredRoleIds.filter((id) => aliveIds.has(id));
  if (next.length === prefs.starredRoleIds.length) return prefs;
  return writeUiPrefs({ ...prefs, starredRoleIds: next });
}

export function subscribeUiPrefs(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 测试用：清掉内存缓存与监听（不动 localStorage）。 */
export function resetUiPrefsCacheForTest(): void {
  cache = null;
  snapshot = DEFAULT_PREFS;
  listeners.clear();
}

function getSnapshot(): UiPrefs {
  return cache ? snapshot : readUiPrefs();
}

/** 组件订阅偏好。 */
export function useUiPrefs(): UiPrefs {
  return useSyncExternalStore(subscribeUiPrefs, getSnapshot, getSnapshot);
}

export { DEFAULT_PREFS as DEFAULT_UI_PREFS };
