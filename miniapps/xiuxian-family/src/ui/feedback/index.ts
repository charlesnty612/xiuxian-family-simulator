/**
 * 通用反馈公开入口（P3-接口与边界.md §5.4；P3-内部接口约定.md §3）。
 * 状态与语义见 ./store.js，组件见 ./host.js；跨线只从这里 import。
 */

export type { ToastKind, ToastItem, ConfirmOptions, CelebrateItem, BreakthroughItem } from "./store.js";
export {
  TOAST_DURATION_MS,
  CELEBRATE_DURATION_MS,
  BREAKTHROUGH_DURATION_MS,
  BREAKTHROUGH_MAX,
  subscribeFeedback,
  getFeedbackVersion,
  getToasts,
  toast,
  dismissToast,
  getCelebrates,
  celebrate,
  dismissCelebrate,
  getBreakthroughs,
  pushBreakthrough,
  dismissBreakthrough,
  getPendingConfirm,
  confirmAction,
  answerConfirm,
  resetFeedback,
} from "./store.js";

export { FeedbackHost } from "./host.js";
