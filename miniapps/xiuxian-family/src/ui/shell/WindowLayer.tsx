import type { CSSProperties } from "react";
import type { WindowContext, WindowDescriptor, WindowInstance } from "./types.js";

/**
 * 窗口层与弹窗层：按注册表的 layer 分层渲染窗口栈（后开在上），
 * 每窗自带标题与关闭钮；render 抛错只隔离在本窗内，不拖垮主界面。
 */

export interface WindowLayerProps {
  stack: WindowInstance[];
  descriptorsById: ReadonlyMap<string, WindowDescriptor>;
  ctxFor: (instance: WindowInstance) => WindowContext;
}

const layerStyle: CSSProperties = { position: "fixed", inset: 0, pointerEvents: "none", zIndex: 40, fontFamily: "system-ui, sans-serif" };
const popupLayerStyle: CSSProperties = { ...layerStyle, zIndex: 50 };
const backdropStyle: CSSProperties = {
  position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center",
  pointerEvents: "auto", background: "rgba(40,32,18,0.35)", padding: 12, boxSizing: "border-box",
};
const panelStyle: CSSProperties = {
  background: "#fffdf6", border: "1px solid #b8a678", borderRadius: 10, boxShadow: "0 10px 36px rgba(40,32,18,0.35)",
  width: "min(760px, 96vw)", maxHeight: "88vh", display: "flex", flexDirection: "column", overflow: "hidden",
};
const popupPanelStyle: CSSProperties = { ...panelStyle, width: "min(440px, 96vw)" };
const headerStyle: CSSProperties = {
  display: "flex", alignItems: "center", justifyContent: "space-between",
  padding: "8px 14px", background: "#f7f3e8", borderBottom: "1px solid #d8cdb2",
};
const titleStyle: CSSProperties = { fontSize: 16, fontWeight: 600, color: "#3d3220" };
const closeStyle: CSSProperties = {
  width: 28, height: 28, borderRadius: 4, border: "1px solid #b8a678", background: "#fffdf6", cursor: "pointer", fontFamily: "inherit",
};
const bodyStyle: CSSProperties = { padding: 16, overflowY: "auto" };
const errorStyle: CSSProperties = { color: "#9a3b2e", fontSize: 14, padding: 12 };

function renderInstance(_instance: WindowInstance, descriptor: WindowDescriptor, ctx: WindowContext): React.ReactNode {
  try {
    return descriptor.render(ctx);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return <div style={errorStyle} data-testid={"window-error-" + descriptor.id}>{"窗口打开失败：" + msg}</div>;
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

  const renderStack = (list: WindowInstance[], popup: boolean) => (
    <div style={popup ? popupLayerStyle : layerStyle} data-testid={popup ? "popup-layer" : "window-layer"}>
      {list.map((instance) => {
        const descriptor = descriptorsById.get(instance.descriptorId);
        if (!descriptor) return null;
        const ctx = ctxFor(instance);
        return (
          <div key={instance.instanceId} style={backdropStyle} data-testid={"window-backdrop-" + descriptor.id}>
            <section
              style={popup ? popupPanelStyle : panelStyle}
              data-testid={"window-" + descriptor.id}
              data-instance={String(instance.instanceId)}
              aria-label={descriptor.title}
            >
              <header style={headerStyle}>
                <span style={titleStyle}>{descriptor.title}</span>
                <button type="button" style={closeStyle} data-testid={"window-close-" + descriptor.id} aria-label="关闭窗口" onClick={() => ctx.close()}>×</button>
              </header>
              <div style={bodyStyle}>{renderInstance(instance, descriptor, ctx)}</div>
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
