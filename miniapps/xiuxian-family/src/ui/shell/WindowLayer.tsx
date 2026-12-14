import { useEffect } from "react";
import { Glyph } from "../components/index.js";
import { closeAnchorFor } from "../guide/closeAnchors.js";
import type { WindowContext, WindowDescriptor, WindowInstance } from "./types.js";

/**
 * 窗口层与弹窗层（基座 · UI/UX 改造版）
 *
 * 口径出处：
 * - `P3-接口与边界.md` §4.2 / §5.6：窗口与弹窗分层渲染（后开在上），正文内部滚动，
 *   关闭钮 ≥44×44 且始终可点；保留 data-testid（window-{id}/window-close-{id}/window-backdrop-{id}）。
 * - `UI-UX改造规范.md` §5：**标题条与关闭钮由外壳统一渲染，窗口内容不得重复**；
 *   竖屏贴底全宽（bottom sheet），横屏居中；正文容器统一提供内边距与滚动。
 *
 * 本轮改造：
 * - 外观全部交给 components.css 的 .wx-win* 类（底框九宫格 / 竖屏 bottom sheet / 标题条 / 关闭钮），
 *   这里不再写任何内联样式，颜色与尺寸只走 --wx-* 令牌；
 * - 标题升级为 h2（读屏可取标题层级），关闭钮用统一线性图标；
 * - 关闭钮按窗口 id / payload 补回引导锚点（见 guide/closeAnchors.ts），
 *   保证窗口内容不再画关闭钮后「关闭窗口」那几步引导仍能圈中；
 * - 桌面 Esc 关闭最上层的可关闭窗口（dismissible !== false），手机端不受影响；
 * - render 抛错只隔离在本窗内，不拖垮主界面。
 */

export interface WindowLayerProps {
  stack: WindowInstance[];
  descriptorsById: ReadonlyMap<string, WindowDescriptor>;
  ctxFor: (instance: WindowInstance) => WindowContext;
}

function renderInstance(_instance: WindowInstance, descriptor: WindowDescriptor, ctx: WindowContext): React.ReactNode {
  try {
    return descriptor.render(ctx);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return (
      <div className="wx-win-error" role="alert" data-testid={"window-error-" + descriptor.id}>
        {"窗口打开失败：" + msg}
      </div>
    );
  }
}

export function WindowLayer({ stack, descriptorsById, ctxFor }: WindowLayerProps) {
  const windowInstances = stack.filter((inst) => {
    const desc = descriptorsById.get(inst.descriptorId);
    return desc ? desc.layer !== "popup" : false;
  });
  const popupInstances = stack.filter((inst) => {
    const desc = descriptorsById.get(inst.descriptorId);
    return desc?.layer === "popup";
  });

  /**
   * Esc 关闭最上层的可关闭窗口：弹窗层优先，其次窗口层；都关不掉（开局向导这类 dismissible=false）就什么都不做。
   * 每次 stack 变化重绑一次监听，保证拿到的永远是当前栈顶。
   */
  useEffect(() => {
    if (stack.length === 0) return;
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const ordered = [...popupInstances, ...windowInstances];
      for (let i = ordered.length - 1; i >= 0; i -= 1) {
        const inst = ordered[i];
        const desc = descriptorsById.get(inst.descriptorId);
        if (!desc || desc.dismissible === false) continue;
        e.preventDefault();
        ctxFor(inst).close();
        return;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // ctxFor 每次渲染都是新函数，这里只依赖「栈里有哪些实例」，不把它列入依赖以免每帧重绑。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stack, descriptorsById]);

  const renderStack = (list: WindowInstance[], popup: boolean) => (
    <div
      className={popup ? "wx-win-layer wx-win-layer--popup" : "wx-win-layer"}
      data-testid={popup ? "popup-layer" : "window-layer"}
    >
      {list.map((instance) => {
        const descriptor = descriptorsById.get(instance.descriptorId);
        if (!descriptor) return null;
        const ctx = ctxFor(instance);
        const closeAnchor = closeAnchorFor(descriptor.id, instance.payload);
        return (
          <div key={instance.instanceId} className="wx-win-backdrop" data-testid={"window-backdrop-" + descriptor.id}>
            <section
              className={popup ? "wx-win wx-win--popup" : "wx-win wx-win--window"}
              data-size={descriptor.size ?? "md"}
              data-layer={popup ? "popup" : "window"}
              data-testid={"window-" + descriptor.id}
              data-instance={String(instance.instanceId)}
              aria-label={descriptor.title}
            >
              {/* 竖屏 bottom sheet 的抓手：纯装饰，横屏不显示 */}
              <span className="wx-win-grab" aria-hidden="true" />
              <header className="wx-win-bar">
                <h2 className="wx-win-title">{descriptor.title}</h2>
                {/* dismissible === false 的窗口不画关闭钮（开局三页向导，对齐原作 WKaishi1 无关闭钮）。 */}
                {descriptor.dismissible === false ? null : (
                  <button
                    type="button"
                    className="wx-win-close"
                    data-testid={"window-close-" + descriptor.id}
                    data-guide-id={closeAnchor}
                    aria-label="关闭窗口"
                    onClick={() => ctx.close()}
                  >
                    <Glyph name="close" size={18} />
                  </button>
                )}
              </header>
              {/* 正文容器统一提供内边距与滚动；窗口根节点只负责内容，不再自带 padding / overflow */}
              <div className="wx-win-body">{renderInstance(instance, descriptor, ctx)}</div>
            </section>
          </div>
        );
      })}
    </div>
  );

  return (
    <>
      {renderStack(windowInstances, false)}
      {renderStack(popupInstances, true)}
    </>
  );
}
