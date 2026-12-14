import { useEffect, useRef, useState, type ReactElement } from "react";
import { windowHelpFor } from "./windowHelp.js";

/**
 * 标题条右侧的 `?` 帮助气泡（V2 §3.1）。
 *
 * - 由外壳统一渲染在窗口标题条内、关闭钮之前（WindowLayer 的 titleExtra 槽）；
 * - 没有帮助条目的窗口不渲染入口，窗口正文因此不再平铺常驻规则说明；
 * - 点 `?` 展开、再点收起；点气泡外任意处也收起（Esc 由 App 关闭链负责）；切换到别的窗口实例时自动收起，避免把上一个窗口的说明带到下一个。
 * - 样式在 src/ui/styles/win-help.css；本组件不读存档、不改存档。
 */

export interface WindowHelpButtonProps {
  windowId: string;
}

export function WindowHelpButton({ windowId }: WindowHelpButtonProps): ReactElement | null {
  const lines = windowHelpFor(windowId);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);

  // 换窗口（域内页签切换是就地替换实例）时收起，避免文案与当前窗口对不上。
  useEffect(() => {
    setOpen(false);
  }, [windowId]);

  // 气泡打开时，点气泡外任意处收起；capture 相位保证不被内部 onClick 的 stopPropagation 挡住。
  useEffect(() => {
    if (!open || typeof document === "undefined") return;
    const onPointerDown = (e: PointerEvent) => {
      const root = rootRef.current;
      if (root && e.target instanceof Node && root.contains(e.target)) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [open]);

  if (lines.length === 0) return null;

  return (
    <span className="wx-win-help" ref={rootRef}>
      <button
        type="button"
        className="wx-win-help-btn"
        data-testid={"window-help-" + windowId}
        aria-label="玩法说明"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        ?
      </button>
      {open ? (
        <div className="wx-win-help-pop" role="note" data-testid="window-help-pop" aria-label="玩法说明">
          <p className="wx-win-help-title">玩法说明</p>
          <ul className="wx-win-help-list">
            {lines.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
          <button type="button" className="wx-win-help-close" data-testid="window-help-close" onClick={() => setOpen(false)}>
            知道了
          </button>
        </div>
      ) : null}
    </span>
  );
}

export default WindowHelpButton;
