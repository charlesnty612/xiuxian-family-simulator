import { useEffect } from "react";
import { Glyph } from "../components/index.js";
import { closeAnchorFor } from "../guide/closeAnchors.js";
import { DomainTabs, type DomainTabItem } from "./DomainTabs.js";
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
  /**
   * 域内子系统页签条（V2 §1.1）：只渲染在窗口层最上层的窗口上；返回 null 则不渲染。
   * 宿主按「窗口 id → 所属域」给出页签，页签切换由宿主就地替换栈顶实例。
   */
  domainTabsFor?: (descriptorId: string) => { domainLabel: string; tabs: DomainTabItem[]; next?: { label: string; remain: number } | null } | null;
  onSelectDomainTab?: (windowId: string) => void;
  /** 标题条右侧的附加槽（V2 §3.1 的 `?` 帮助气泡等），在关闭钮之前。 */
  titleExtra?: (descriptor: WindowDescriptor, instance: WindowInstance) => React.ReactNode;
  /** 弹窗遮罩空白处被点击：返回 true 表示弹窗自己处理了（如事件窗按最高档结算），否则外壳关窗。 */
  onPopupBackdrop?: (descriptor: WindowDescriptor, instance: WindowInstance, ctx: WindowContext) => boolean;
}

/** 容器内可聚焦元素（DOM 顺序）：跳过禁用、tabindex=-1 与 hidden 子树。 */
const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function focusablesWithin(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.hasAttribute("disabled") && el.closest("[hidden]") === null && el.getAttribute("aria-hidden") !== "true",
  );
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

export function WindowLayer({ stack, descriptorsById, ctxFor, domainTabsFor, onSelectDomainTab, titleExtra, onPopupBackdrop }: WindowLayerProps) {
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

  /**
   * V2.2 焦点管理：弹窗是模态的，键盘焦点不能留在背后的主屏上。
   * - 栈顶变化时把焦点落到窗口容器本身（带 tabIndex=-1 与 aria-label），
   *   不要停在标题条的 `?` / 关闭钮上——空格是全局暂停键，落在按钮上会被激活（误开帮助 / 误关窗）；
   *   已在窗内则不打扰；
   * - Tab 从容器进入第一个控件，Shift+Tab 从容器回到最后一个控件；
   *   窗内其余循环不变：到底就回到第一个，到顶就跳最后一个；
   * - 只在捕获阶段拦 Tab，不碰 Esc 之外的按键（Esc 由上面的 effect 处理）。
   * 关闭后不强行还原焦点：窗口可能被业务链直接替换（见 switchDomainWindow），
   * 还原到已卸载节点会更糟；用户下一次 Tab/点击自然会落到主屏。
   */
  const topInstanceId = stack.length > 0 ? stack[stack.length - 1].instanceId : null;
  useEffect(() => {
    if (topInstanceId === null) return;
    const el = document.querySelector<HTMLElement>('[data-instance="' + topInstanceId + '"]');
    if (!el) return;
    const active = document.activeElement as HTMLElement | null;
    if (!active || !el.contains(active)) el.focus({ preventScroll: true });
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key !== "Tab" || e.defaultPrevented) return;
      const items = focusablesWithin(el);
      if (items.length === 0) return;
      const current = document.activeElement as HTMLElement | null;
      const first = items[0];
      const last = items[items.length - 1];
      if (current === el) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
        return;
      }
      if (!current || !el.contains(current)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
        return;
      }
      if (!e.shiftKey && current === last) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && current === first) {
        e.preventDefault();
        last.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [topInstanceId]);

  const renderStack = (list: WindowInstance[], popup: boolean) => {
    const topInstanceId = list.length > 0 ? list[list.length - 1].instanceId : -1;
    return (
    <div
      className={popup ? "wx-win-layer wx-win-layer--popup" : "wx-win-layer"}
      data-testid={popup ? "popup-layer" : "window-layer"}
    >
      {list.map((instance) => {
        const descriptor = descriptorsById.get(instance.descriptorId);
        if (!descriptor) return null;
        const ctx = ctxFor(instance);
        const closeAnchor = closeAnchorFor(descriptor.id, instance.payload);
        const isTop = instance.instanceId === topInstanceId;
        const domainTabs = !popup && isTop && domainTabsFor ? domainTabsFor(descriptor.id) : null;
        return (
          <div
            key={instance.instanceId}
            className="wx-win-backdrop"
            data-testid={"window-backdrop-" + descriptor.id}
            onClick={popup && descriptor.dismissible !== false
              ? (e) => {
                if (e.target !== e.currentTarget) return;
                if (onPopupBackdrop && onPopupBackdrop(descriptor, instance, ctx)) return;
                ctx.close();
              }
              : undefined}
          >
            <section
              className={popup ? "wx-win wx-win--popup" : "wx-win wx-win--window"}
              data-size={descriptor.size ?? "md"}
              data-layer={popup ? "popup" : "window"}
              data-testid={"window-" + descriptor.id}
              data-instance={String(instance.instanceId)}
              aria-label={descriptor.title}
              tabIndex={-1}
            >
              {/* 竖屏 bottom sheet 的抓手：纯装饰，横屏不显示 */}
              <span className="wx-win-grab" aria-hidden="true" />
              <header className="wx-win-bar">
                <h2 className="wx-win-title">{descriptor.title}</h2>
                {titleExtra ? titleExtra(descriptor, instance) : null}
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
              {domainTabs ? (
                <DomainTabs
                  domainLabel={domainTabs.domainLabel}
                  tabs={domainTabs.tabs}
                  currentId={descriptor.id}
                  next={domainTabs.next ?? null}
                  onSelect={(windowId) => onSelectDomainTab?.(windowId)}
                />
              ) : null}
              {/* 正文容器统一提供内边距与滚动；窗口根节点只负责内容，不再自带 padding / overflow */}
              {/* 域内页签就地换窗复用实例时按 descriptor.id 重建正文、滚动回顶；同窗上弹层开关不换 key、滚动保留 */}
              <div className="wx-win-body" key={descriptor.id}>{renderInstance(instance, descriptor, ctx)}</div>
            </section>
          </div>
        );
      })}
    </div>
    );
  };

  return (
    <>
      {renderStack(windowInstances, false)}
      {renderStack(popupInstances, true)}
    </>
  );
}
