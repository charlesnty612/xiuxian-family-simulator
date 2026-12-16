import { useEffect, useState, type CSSProperties } from "react";
import { Glyph, type GlyphName } from "../components/index.js";

/**
 * 底部一级域的功能选择列表：
 * 点底栏域按钮弹出一张浮动宣纸面板，列出本域已解锁功能（未解锁项不显示）。
 * 面板宽约 320px、功能项两列排布；老版本「贴按钮同宽的窄长单列」已废弃。
 * 面板中心对准触发按钮中心（左右自动夹在视口内），底部小三角指向被点按钮。
 */

export interface DomainMenuItem {
  windowId: string;
  label: string;
  badge?: number;
}

export interface DomainMenuProps {
  title: string;
  items: readonly DomainMenuItem[];
  onSelect: (windowId: string) => void;
  onClose: () => void;
  /** 触发本菜单的底栏域 key；给了就按该域按钮的实时位置居中定位。 */
  anchorKey?: string;
  /** 域徽标（默认星纹）。 */
  glyph?: GlyphName;
}

interface AnchorPos {
  left: number;
  width: number;
  bottom: number;
  maxHeight: number;
  arrowLeft: number;
}

const MENU_WIDTH = 320;
const MENU_WIDTH_COMPACT = 240;

function measureAnchor(anchorKey?: string, itemCount = 0): AnchorPos | null {
  if (!anchorKey || typeof document === "undefined") return null;
  const el = document.querySelector<HTMLElement>('[data-testid="domain-' + anchorKey + '"]');
  if (!el) return null;
  const r = el.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (r.width <= 0 || r.height <= 0) return null;
  const preferred = itemCount <= 2 ? MENU_WIDTH_COMPACT : MENU_WIDTH;
  const width = Math.min(preferred, Math.max(180, vw - 24));
  const center = r.left + r.width / 2;
  const left = Math.max(8, Math.min(center - width / 2, vw - width - 8));
  const arrowLeft = Math.max(24, Math.min(center - left, width - 24));
  const bottom = Math.max(8, vh - r.top + 4);
  const maxHeight = Math.max(140, Math.min(r.top - 16, vh * 0.68));
  return { left, width, bottom, maxHeight, arrowLeft };
}

export function DomainMenu({ title, items, onSelect, onClose, anchorKey, glyph = "star" }: DomainMenuProps) {
  const [anchor, setAnchor] = useState<AnchorPos | null>(() => measureAnchor(anchorKey, items.length));

  useEffect(() => {
    if (!anchorKey) {
      setAnchor(null);
      return;
    }
    const update = (): void => setAnchor(measureAnchor(anchorKey, items.length));
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [anchorKey, items.length]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const style = anchor
    ? ({
        left: anchor.left,
        width: anchor.width,
        bottom: anchor.bottom,
        maxHeight: anchor.maxHeight,
        "--wx-domain-arrow-x": anchor.arrowLeft + "px",
      } as CSSProperties)
    : undefined;

  return (
    <div
      className="wx-domain-menu-backdrop"
      data-testid="domain-menu-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        className={"wx-domain-menu" + (anchorKey && !anchor ? " wx-domain-menu-wait" : "")}
        style={style}
        data-anchored={anchor ? "true" : "false"}
        role="dialog"
        aria-modal="true"
        aria-label={title + "功能列表"}
        data-testid="domain-menu"
      >
        <header className="wx-domain-menu-head">
          <span className="wx-domain-menu-emblem" aria-hidden="true">
            <Glyph name={glyph} size={17} />
          </span>
          <div className="wx-domain-menu-heading">
            <h2 className="wx-domain-menu-title">{title}</h2>
            <span className="wx-domain-menu-sub">功能入口</span>
          </div>
          <button
            type="button"
            className="wx-domain-menu-close"
            data-testid="domain-menu-close"
            aria-label="关闭功能列表"
            onClick={onClose}
          >
            <Glyph name="close" size={14} />
          </button>
        </header>
        <div className="wx-domain-menu-rule" aria-hidden="true" />
        <ul className="wx-domain-menu-list" aria-label={title + "功能"}>
          {items.map((item) => (
            <li key={item.windowId}>
              <button
                type="button"
                className="wx-domain-menu-item"
                data-testid={"domain-menu-item-" + item.windowId}
                onClick={() => onSelect(item.windowId)}
              >
                <span className="wx-domain-menu-item-label">{item.label}</span>
                {item.badge && item.badge > 0 ? (
                  <span className="wx-domain-menu-badge" data-testid={"domain-menu-badge-" + item.windowId}>{item.badge}</span>
                ) : null}
                <span className="wx-domain-menu-chevron" aria-hidden="true">
                  <Glyph name="chevron-right" size={13} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export default DomainMenu;
