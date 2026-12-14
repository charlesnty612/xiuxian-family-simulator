import { useEffect, type CSSProperties } from "react";
import { uiArt } from "../assets/index.js";
import type { WindowContext, WindowDescriptor, WindowInstance } from "./types.js";

/**
 * 窗口层与弹窗层：按注册表的 layer 分层渲染窗口栈（后开在上），
 * 每窗自带标题与关闭钮；render 抛错只隔离在本窗内，不拖垮主界面。
 *
 * P3 表现口径（P3-接口与边界 §4.2 / §5.6）：
 * - 窗口用 frame_window 九宫格底框，弹窗用 frame_popup；标题条背景 panel_title，文字仍由 DOM 叠加；
 * - 窗口 max-height 100dvh、正文内部滚动，关闭钮 sticky 在标题条右侧始终可点；
 * - 保留 data-testid（window-{id}/window-close-{id}/window-backdrop-{id}）与 stack 语义不变。
 *
 * 本轮优化：
 * - 内联样式只留布局骨架，遮罩、标题条、关闭钮外观统一交给 shell.css；
 * - 窗口与遮罩加进出场动效（prefers-reduced-motion 下关闭）；
 * - 桌面按 Esc 关闭最上层的可关闭窗口（dismissible !== false 的那一个），手机端不受影响。
 */

export interface WindowLayerProps {
  stack: WindowInstance[];
  descriptorsById: ReadonlyMap<string, WindowDescriptor>;
  ctxFor: (instance: WindowInstance) => WindowContext;
}

const layerStyle: CSSProperties = { position: "fixed", inset: 0, pointerEvents: "none", zIndex: 40 };
const popupLayerStyle: CSSProperties = { ...layerStyle, zIndex: 50 };
const backdropStyle: CSSProperties = {
  position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center",
  pointerEvents: "auto", padding: 8, boxSizing: "border-box",
};
const panelStyle: CSSProperties = {
  width: "min(760px, 96vw)", maxWidth: "100%", maxHeight: "100dvh", height: "auto",
  display: "flex", flexDirection: "column", overflow: "hidden",
};
const popupPanelStyle: CSSProperties = { ...panelStyle, width: "min(440px, 96vw)" };
const headerStyle: CSSProperties = {
  position: "sticky", top: 0, zIndex: 2, flexShrink: 0,
  display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8,
  padding: "6px 10px 6px 16px",
};
const titleStyle: CSSProperties = {
  flex: "1 1 auto", minWidth: 0, overflowWrap: "anywhere", lineHeight: 1.35,
};
const closeStyle: CSSProperties = {
  flexShrink: 0, minWidth: 44, minHeight: 44, cursor: "pointer", fontFamily: "inherit", fontSize: 20, lineHeight: 1,
};
/**
 * 正文容器：纵向 flex，让需要「整窗占满 + 正文内滚」的长表窗口
 * （.wx-sys-window-fill）拿到确定高度，底部按钮不再被窗体内沿裁掉；
 * 其余窗口只渲染一个根节点，flex 列布局下与原块级布局一致。
 */
const bodyStyle: CSSProperties = {
  padding: 16, overflowY: "auto", overflowX: "hidden", flex: "1 1 auto", minHeight: 0,
  display: "flex", flexDirection: "column",
  WebkitOverflowScrolling: "touch", overscrollBehavior: "contain",
};

function renderInstance(_instance: WindowInstance, descriptor: WindowDescriptor, ctx: WindowContext): React.ReactNode {
  try {
    return descriptor.render(ctx);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return <div className="wx-shell-window-error" data-testid={"window-error-" + descriptor.id}>{"窗口打开失败：" + msg}</div>;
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

  const frameUrl = uiArt("frame_window").url;
  const popupUrl = uiArt("frame_popup").url;

  const renderStack = (list: WindowInstance[], popup: boolean) => (
    <div style={popup ? popupLayerStyle : layerStyle} data-testid={popup ? "popup-layer" : "window-layer"}>
      {list.map((instance) => {
        const descriptor = descriptorsById.get(instance.descriptorId);
        if (!descriptor) return null;
        const ctx = ctxFor(instance);
        return (
          <div key={instance.instanceId} style={backdropStyle} className="wx-shell-backdrop" data-testid={"window-backdrop-" + descriptor.id}>
            <section
              style={{
                ...(popup ? popupPanelStyle : panelStyle),
                backgroundImage: "url(" + (popup ? popupUrl : frameUrl) + ")",
                backgroundSize: "100% 100%",
                backgroundRepeat: "no-repeat",
                paddingTop: 6,
              }}
              className={popup ? "wx-popup-frame wx-shell-window wx-shell-popup" : "wx-frame wx-shell-window wx-shell-window-main"}
              data-testid={"window-" + descriptor.id}
              data-instance={String(instance.instanceId)}
              aria-label={descriptor.title}
            >
              {/* 标题条禁止整图拉伸：panel_title 边角装饰会裁切首行文字；纯纸面+下边线保证标题完整可读（返工阻断①） */}
              <header style={headerStyle} className="wx-shell-window-titlebar">
                <span style={titleStyle} className="wx-shell-window-title">{descriptor.title}</span>
                {/* dismissible === false 的窗口不画关闭钮（开局三页向导，对齐原作 WKaishi1 无关闭钮）。 */}
                {descriptor.dismissible === false ? null : (
                  <button type="button" style={closeStyle} className="wx-shell-window-close" data-testid={"window-close-" + descriptor.id} aria-label="关闭窗口" onClick={() => ctx.close()}>×</button>
                )}
              </header>
              <div style={bodyStyle} className="wx-shell-window-body">{renderInstance(instance, descriptor, ctx)}</div>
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
