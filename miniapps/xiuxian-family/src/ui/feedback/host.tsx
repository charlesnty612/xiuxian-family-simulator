import { useSyncExternalStore, type ReactElement } from "react";
import { Glyph, WxButton, type GlyphName } from "../components/index.js";
import {
  answerConfirm,
  dismissCelebrate,
  dismissToast,
  getBreakthroughs,
  getCelebrates,
  getFeedbackVersion,
  getPendingConfirm,
  getToasts,
  subscribeFeedback,
  type ToastKind,
} from "./store.js";

/**
 * 反馈宿主（P3-接口与边界.md §5.4 · UI/UX 改造版）
 *
 * 口径：
 * - toast 栈置顶居中，容器不拦截点击（绝不遮挡窗口右上角的关闭钮）；
 * - 确认框用 .wx-popup-frame 九宫格底框，danger 变体单独配色，按钮 ≥44px，
 *   role="alertdialog" + aria-label；
 * - 视觉全部走 --wx-* 令牌与统一组件（图标用 Glyph，按钮用 WxButton），不再自绘色值；
 * - 样式在 src/ui/styles/feedback.css；本组件只吃模块级状态，不碰存档。
 */

const TOAST_GLYPH: Record<ToastKind, GlyphName> = { info: "info", success: "check", error: "error" };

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
          <span className="wx-toast-glyph" aria-hidden="true">
            <Glyph name={TOAST_GLYPH[t.kind]} size={16} />
          </span>
          <span className="wx-toast-text">{t.message}</span>
          <button
            type="button"
            className="wx-toast-close"
            aria-label="关闭提示"
            data-testid="feedback-toast-close"
            onClick={() => dismissToast(t.id)}
          >
            <Glyph name="close" size={16} />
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
          {/* 次操作在左、主操作在右；danger 时主操作换成危险配色，不与普通确认混淆 */}
          <WxButton variant="secondary" testId="feedback-confirm-cancel" onClick={() => answerConfirm(false)}>
            {cancelLabel}
          </WxButton>
          <WxButton variant={opts.danger ? "danger" : "primary"} testId="feedback-confirm-ok" onClick={() => answerConfirm(true)}>
            {confirmLabel}
          </WxButton>
        </div>
      </div>
    </div>
  );
}

/**
 * 高光播报浮层（V2 §3.4）：居中金光印章，1.2 秒自动消失，不阻塞点击。
 * 整层 pointer-events: none，只有印章自身可点一下收起（pointer-events: auto）。
 */
function CelebrateLayer(): ReactElement | null {
  const list = getCelebrates();
  if (list.length === 0) return null;
  return (
    <div className="wx-celebrate-layer" data-testid="feedback-celebrate-layer">
      {list.map((c) => (
        <button
          key={c.id}
          type="button"
          className="wx-celebrate"
          data-testid="feedback-celebrate"
          aria-label={"高光播报：" + c.title}
          onClick={() => dismissCelebrate(c.id)}
        >
          <span className="wx-celebrate-seal" aria-hidden="true">贺</span>
          <span className="wx-celebrate-title">{c.title}</span>
          {c.detail ? <span className="wx-celebrate-detail">{c.detail}</span> : null}
        </button>
      ))}
    </div>
  );
}

/**
 * 小境界破境签浮层（R16）：底部轻提示，最多 3 条、1.8 秒自动消失。
 * 整层与每条都是 pointer-events: none，无按钮/无焦点，绝不拦截家谱与顶栏操作。
 */
function BreakthroughLayer(): ReactElement | null {
  const list = getBreakthroughs();
  if (list.length === 0) return null;
  return (
    <div className="wx-breakthrough-layer" data-testid="feedback-breakthrough-layer" aria-live="polite" aria-atomic="false">
      {list.map((b) => (
        <div key={b.id} className="wx-breakthrough" data-testid="feedback-breakthrough" role="status">
          <span className="wx-breakthrough-seal" aria-hidden="true">破</span>
          <span className="wx-breakthrough-text">{b.text}</span>
        </div>
      ))}
    </div>
  );
}

export function FeedbackHost(): ReactElement {
  // 版本号当快照：状态一变即重渲染；SSR 读同一快照函数（无 DOM 依赖）。
  useSyncExternalStore(subscribeFeedback, getFeedbackVersion, getFeedbackVersion);
  return (
    <div className="wx-feedback-root" data-testid="feedback-host">
      <ToastStack />
      <BreakthroughLayer />
      <CelebrateLayer />
      <ConfirmDialog />
    </div>
  );
}
