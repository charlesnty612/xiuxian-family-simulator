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

/** 高光播报（V2 §3.4）：居中金光印章浮层，1.2 秒自动消失，不阻塞点击。 */
export interface CelebrateItem {
  id: number;
  title: string;
  detail: string;
}

/**
 * 小境界破境签（R16）：轻量、不阻塞点击、最多 3 条并存、每条约 1.8 秒自动消失。
 * 与 celebrate 完全隔离：小境界高频反馈不能顶掉大境界/重宝的居中金光。
 */
export interface BreakthroughItem {
  id: number;
  text: string;
}

/** toast 自动消失时长（契约 §5.4：3000ms）。 */
export const TOAST_DURATION_MS = 3000;
/** 高光播报浮层停留时长（V2 §3.4：1.2 秒）。 */
export const CELEBRATE_DURATION_MS = 1200;
/** 小境界破境签停留时长（1.8 秒）。 */
export const BREAKTHROUGH_DURATION_MS = 1800;
/** 小境界破境签最多同时在屏条数。 */
export const BREAKTHROUGH_MAX = 3;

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

let nextCelebrateId = 1;
let celebrateList: CelebrateItem[] = [];
const celebrateTimers = new Map<number, ReturnType<typeof globalThis.setTimeout>>();

let nextBreakthroughId = 1;
let breakthroughList: BreakthroughItem[] = [];
const breakthroughTimers = new Map<number, ReturnType<typeof globalThis.setTimeout>>();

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

/** 测试与重置流程用：丢掉全部 toast、待确认、破境签与高光播报（不发通知以外的副作用）。 */
export function resetFeedback(): void {
  for (const timer of toastTimers.values()) globalThis.clearTimeout(timer);
  toastTimers.clear();
  toastList = [];
  for (const timer of celebrateTimers.values()) globalThis.clearTimeout(timer);
  celebrateTimers.clear();
  celebrateList = [];
  for (const timer of breakthroughTimers.values()) globalThis.clearTimeout(timer);
  breakthroughTimers.clear();
  breakthroughList = [];
  const current = pending;
  pending = null;
  if (current) current.resolve(false);
  notify();
}

/** 当前高光播报列表（浅拷贝）。 */
export function getCelebrates(): CelebrateItem[] {
  return celebrateList.slice();
}

function removeCelebrate(id: number): boolean {
  const next = celebrateList.filter((c) => c.id !== id);
  if (next.length === celebrateList.length) return false;
  celebrateList = next;
  const timer = celebrateTimers.get(id);
  if (timer !== undefined) {
    globalThis.clearTimeout(timer);
    celebrateTimers.delete(id);
  }
  return true;
}

/**
 * 播报一个高光时刻（大境界突破、4 品以上宝物、家族升阶、剿灭对手家族等）。
 * 同一时刻只保留最新一条：旧的立即清掉，新的一条重新起算 1.2 秒，避免多层金光叠在一起。
 * 标题为空直接忽略；不阻塞点击（样式层 pointer-events: none）。
 */
export function celebrate(title: string, detail = ""): void {
  const text = typeof title === "string" ? title.trim() : "";
  if (text === "") return;
  for (const timer of celebrateTimers.values()) globalThis.clearTimeout(timer);
  celebrateTimers.clear();
  const id = nextCelebrateId;
  nextCelebrateId += 1;
  celebrateList = [{ id, title: text, detail: typeof detail === "string" ? detail : String(detail) }];
  const timer = globalThis.setTimeout(() => {
    celebrateTimers.delete(id);
    if (removeCelebrate(id)) notify();
  }, CELEBRATE_DURATION_MS);
  if (typeof (timer as { unref?: () => void }).unref === "function") {
    (timer as { unref: () => void }).unref();
  }
  celebrateTimers.set(id, timer);
  notify();
}

/** 手动收起高光播报（点一下即收）。 */
export function dismissCelebrate(id: number): void {
  if (removeCelebrate(id)) notify();
}

/** 当前小境界破境签列表（浅拷贝）。 */
export function getBreakthroughs(): BreakthroughItem[] {
  return breakthroughList.slice();
}

function removeBreakthrough(id: number): boolean {
  const next = breakthroughList.filter((b) => b.id !== id);
  if (next.length === breakthroughList.length) return false;
  breakthroughList = next;
  const timer = breakthroughTimers.get(id);
  if (timer !== undefined) {
    globalThis.clearTimeout(timer);
    breakthroughTimers.delete(id);
  }
  return true;
}

/**
 * 推入一条小境界破境签：空文案忽略；同文案已在屏上不重复堆叠；
 * 超过 3 条先淘汰最旧一条并清掉它的定时器；每条独立计时 1.8 秒。
 */
export function pushBreakthrough(text: string): void {
  const t = typeof text === "string" ? text.trim() : "";
  if (t === "") return;
  if (breakthroughList.some((b) => b.text === t)) return;
  while (breakthroughList.length >= BREAKTHROUGH_MAX) {
    const oldest = breakthroughList[0];
    if (!oldest) break;
    removeBreakthrough(oldest.id);
  }
  const id = nextBreakthroughId;
  nextBreakthroughId += 1;
  breakthroughList = breakthroughList.concat({ id, text: t });
  const timer = globalThis.setTimeout(() => {
    breakthroughTimers.delete(id);
    if (removeBreakthrough(id)) notify();
  }, BREAKTHROUGH_DURATION_MS);
  if (typeof (timer as { unref?: () => void }).unref === "function") {
    (timer as { unref: () => void }).unref();
  }
  breakthroughTimers.set(id, timer);
  notify();
}

/** 手动收起一条破境签（测试与重置流程用）。 */
export function dismissBreakthrough(id: number): void {
  if (removeBreakthrough(id)) notify();
}
