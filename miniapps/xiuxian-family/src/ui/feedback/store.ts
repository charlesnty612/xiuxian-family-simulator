/**
 * 通用反馈的模块级状态（P3-接口与边界.md §5.4；P3-内部接口约定.md §3）。
 *
 * 单独成文件是为了让 FeedbackHost（host.tsx）与公开入口（index.ts）都能引用，
 * 不形成 index ↔ host 的循环 import。
 *
 * 语义：
 * - toast：3 秒自动消失（globalThis.setTimeout），同一时刻多条并存、按入栈顺序渲染；
 * - confirm：同一时刻只保留一个待确认，新调用覆盖旧的并把旧 promise resolve(false)，
 *   答案到达后立即清空，避免 Promise 悬挂。
 */

export type ToastKind = "info" | "success" | "error";

export interface ToastItem {
  id: number;
  message: string;
  kind: ToastKind;
}

export interface ConfirmOptions {
  title: string;
  body: string;
  danger?: boolean;
  confirmLabel?: string;
  cancelLabel?: string;
}

/** toast 自动消失时长（契约 §5.4：3000ms）。 */
export const TOAST_DURATION_MS = 3000;

type Listener = () => void;

const listeners = new Set<Listener>();

/** 版本号快照：useSyncExternalStore 的 getSnapshot 用它，避免返回新数组导致无限重渲染。 */
let version = 0;
let nextToastId = 1;
let toastList: ToastItem[] = [];
const toastTimers = new Map<number, ReturnType<typeof globalThis.setTimeout>>();

interface PendingConfirm {
  options: ConfirmOptions;
  resolve: (value: boolean) => void;
}

let pending: PendingConfirm | null = null;

function notify(): void {
  version += 1;
  for (const fn of listeners) fn();
}

export function subscribeFeedback(listener: Listener): () => void {
  listeners.add(listener);
  return (): void => {
    listeners.delete(listener);
  };
}

export function getFeedbackVersion(): number {
  return version;
}

/** 当前 toast 列表（浅拷贝：调用方改不到内部状态）。 */
export function getToasts(): ToastItem[] {
  return toastList.slice();
}

function clearToastTimer(id: number): void {
  const timer = toastTimers.get(id);
  if (timer !== undefined) {
    globalThis.clearTimeout(timer);
    toastTimers.delete(id);
  }
}

function removeToast(id: number): boolean {
  const next = toastList.filter((t) => t.id !== id);
  if (next.length === toastList.length) return false;
  toastList = next;
  clearToastTimer(id);
  return true;
}

/** 推入一条 toast，3000ms 后自动消失。空文案直接忽略，避免出现空白气泡。 */
export function toast(message: string, kind: ToastKind = "info"): void {
  const text = typeof message === "string" ? message : String(message);
  if (text.trim() === "") return;
  const id = nextToastId;
  nextToastId += 1;
  toastList = toastList.concat({ id, message: text, kind });
  const timer = globalThis.setTimeout(() => {
    toastTimers.delete(id);
    if (removeToast(id)) notify();
  }, TOAST_DURATION_MS);
  // node 环境下未 unref 的定时器会拖住进程：能 unref 就 unref（浏览器无此方法）。
  if (typeof (timer as { unref?: () => void }).unref === "function") {
    (timer as { unref: () => void }).unref();
  }
  toastTimers.set(id, timer);
  notify();
}

/** 手动关闭一条 toast（节点测试与「点一下收起」共用）。 */
export function dismissToast(id: number): void {
  if (removeToast(id)) notify();
}

/** 当前待确认项（副本，外部改不到内部状态；没有时为 null）。 */
export function getPendingConfirm(): ConfirmOptions | null {
  return pending ? { ...pending.options } : null;
}

/** 打开确认框并等待选择。新调用覆盖旧确认：旧 promise 立即 resolve(false)。 */
export function confirmAction(options: ConfirmOptions): Promise<boolean> {
  if (pending) {
    const stale = pending;
    pending = null;
    stale.resolve(false);
  }
  return new Promise<boolean>((resolve) => {
    pending = { options: { ...options }, resolve };
    notify();
  });
}

/** 用户确认/取消后 resolve 并清空；无待确认时为 no-op。 */
export function answerConfirm(value: boolean): void {
  if (!pending) return;
  const current = pending;
  pending = null;
  current.resolve(value === true);
  notify();
}

/** 测试与重置流程用：丢掉全部 toast 与待确认（不发通知以外的副作用）。 */
export function resetFeedback(): void {
  for (const timer of toastTimers.values()) globalThis.clearTimeout(timer);
  toastTimers.clear();
  toastList = [];
  const current = pending;
  pending = null;
  if (current) current.resolve(false);
  notify();
}
