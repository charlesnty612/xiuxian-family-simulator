import { useSyncExternalStore, type ReactElement } from "react";
import {
  answerConfirm,
  dismissToast,
  getFeedbackVersion,
  getPendingConfirm,
  getToasts,
  subscribeFeedback,
  type ToastKind,
} from "./store.js";

/**
 * 反馈宿主（P3-接口与边界.md §5.4）：toast 栈置顶居中，不遮挡窗口关闭按钮；
 * 确认框用 .wx-popup-frame 九宫格底框，danger 变体红色标题、按钮 ≥44px，
 * role="alertdialog" + aria-label。样式在 src/ui/styles/feedback.css。
 * B 线在 App 挂载一次即可；本组件只吃模块级状态，不碰存档。
 */

const TOAST_GLYPH: Record<ToastKind, string> = { info: "·", success: "✓", error: "!" };

function ToastStack(): ReactElement | null {
  const toasts = getToasts();
  if (toasts.length === 0) return null;
  return (
    <div className="wx-toast-stack" aria-live="polite" aria-atomic="false" data-testid="feedback-toasts">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={"wx-toast wx-toast-" + t.kind}
          role={t.kind === "error" ? "alert" : "status"}
          data-testid="feedback-toast"
          data-kind={t.kind}
        >
          <span className="wx-toast-glyph" aria-hidden="true">{TOAST_GLYPH[t.kind]}</span>
          <span className="wx-toast-text">{t.message}</span>
          <button
            type="button"
            className="wx-toast-close"
            aria-label="关闭提示"
            data-testid="feedback-toast-close"
            onClick={() => dismissToast(t.id)}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}

function ConfirmDialog(): ReactElement | null {
  const opts = getPendingConfirm();
  if (!opts) return null;
  const title = opts.title || "请确认";
  const confirmLabel = opts.confirmLabel || "确定";
  const cancelLabel = opts.cancelLabel || "取消";
  return (
    <div className="wx-confirm-mask" data-testid="feedback-confirm">
      <div
        className={"wx-popup-frame wx-confirm" + (opts.danger ? " wx-confirm-danger" : "")}
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className={"wx-confirm-title" + (opts.danger ? " is-danger" : "")}>{title}</div>
        <div className="wx-confirm-body">{opts.body}</div>
        <div className="wx-confirm-actions">
          <button
            type="button"
            className="wx-btn wx-confirm-btn"
            data-testid="feedback-confirm-cancel"
            onClick={() => answerConfirm(false)}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={"wx-btn wx-confirm-btn " + (opts.danger ? "wx-btn-danger" : "wx-btn-primary")}
            data-testid="feedback-confirm-ok"
            data-danger={opts.danger ? "1" : undefined}
            onClick={() => answerConfirm(true)}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function FeedbackHost(): ReactElement {
  // 版本号当快照：状态一变即重渲染；SSR 读同一快照函数（无 DOM 依赖）。
  useSyncExternalStore(subscribeFeedback, getFeedbackVersion, getFeedbackVersion);
  return (
    <div className="wx-feedback-root" data-testid="feedback-host">
      <ToastStack />
      <ConfirmDialog />
    </div>
  );
}
