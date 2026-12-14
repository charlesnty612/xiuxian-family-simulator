import { useEffect, useRef } from "react";

/**
 * 桌面快捷键（V2.1 §4）：纯映射 + 一个全局监听 hook。
 *
 * 口径：
 * - 聚焦 `input` / `textarea` / `select` / 可编辑元素时一律忽略，不抢输入；
 * - 空格只在外层（非按钮/链接）生效：焦点在按钮上时浏览器会用空格激活该按钮，
 *   这里不抢这一下，避免「暂停时间」和「再点一次按钮」同时发生；
 * - 带 Ctrl / Meta / Alt 的组合键不拦（留给浏览器与宿主）；
 * - Esc 只做「有抽屉/浮层就关抽屉」，没有浮层时**不** preventDefault，
 *   交给窗口层自己的 Esc 处理去关最上层窗口（逐层关闭）。
 */

export type ShortcutAction =
  | { type: "togglePause" }
  | { type: "openDomain"; index: number }
  | { type: "recenterMap" }
  | { type: "escape" };

/** 1–5 直达底部五大域（顺序与 `domains.DOMAINS` 一致）。 */
export const DOMAIN_SHORTCUT_KEYS = ["1", "2", "3", "4", "5"] as const;

const TYPING_TAGS: ReadonlySet<string> = new Set(["INPUT", "TEXTAREA", "SELECT"]);
const ACTIVATABLE_TAGS: ReadonlySet<string> = new Set(["BUTTON", "A", "SUMMARY"]);
const ACTIVATABLE_ROLES: ReadonlySet<string> = new Set([
  "button",
  "link",
  "menuitem",
  "tab",
  "switch",
  "checkbox",
  "radio",
]);

function elementOf(target: EventTarget | null | undefined): HTMLElement | null {
  if (!target) return null;
  const el = target as HTMLElement;
  return typeof el.tagName === "string" ? el : null;
}

/** 焦点是否在输入类控件上（input / textarea / select / contenteditable）。 */
export function isTypingTarget(target: EventTarget | null | undefined): boolean {
  const el = elementOf(target);
  if (!el) return false;
  if (TYPING_TAGS.has(el.tagName)) return true;
  return el.isContentEditable === true;
}

/** 焦点是否在「空格会激活」的控件上（按钮 / 链接 / 角色按钮）。 */
export function isActivatableTarget(target: EventTarget | null | undefined): boolean {
  const el = elementOf(target);
  if (!el) return false;
  if (ACTIVATABLE_TAGS.has(el.tagName)) return true;
  const role = typeof el.getAttribute === "function" ? el.getAttribute("role") : null;
  return role !== null && ACTIVATABLE_ROLES.has(role);
}

export interface ShortcutKeyLike {
  key: string;
  target?: EventTarget | null;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  defaultPrevented?: boolean;
}

/** 按键 → 动作（纯函数，测试直接喂形状）。不命中返回 null。 */
export function shortcutActionFor(e: ShortcutKeyLike): ShortcutAction | null {
  if (e.defaultPrevented === true) return null;
  if (e.ctrlKey === true || e.metaKey === true || e.altKey === true) return null;
  if (isTypingTarget(e.target)) return null;
  const key = typeof e.key === "string" ? e.key : "";
  if (key === "Escape") return { type: "escape" };
  if (key === " " || key === "Spacebar") {
    if (isActivatableTarget(e.target)) return null;
    return { type: "togglePause" };
  }
  const index = DOMAIN_SHORTCUT_KEYS.indexOf(key as (typeof DOMAIN_SHORTCUT_KEYS)[number]);
  if (index >= 0) return { type: "openDomain", index };
  if (key === "r" || key === "R") return { type: "recenterMap" };
  return null;
}

/** 快捷键说明（设置窗与帮助气泡共用同一份文案）。 */
export const SHORTCUT_HELP: readonly { keys: string; text: string }[] = [
  { keys: "空格", text: "暂停 / 继续时间" },
  { keys: "1 – 5", text: "直达 家族 / 修炼 / 产业 / 宝库 / 外界" },
  { keys: "R", text: "家谱回到可视区中央" },
  { keys: "Esc", text: "逐层关闭：先关抽屉与选人浮层，再关最上层窗口" },
];

export interface ShortcutHandlers {
  onTogglePause: () => void;
  onOpenDomain: (index: number) => void;
  onRecenterMap: () => void;
  /** 返回 true 表示本次 Esc 已由调用方消费（关掉了浮层），宿主会 preventDefault。 */
  onEscape: () => boolean;
}

/**
 * 全局快捷键监听（捕获阶段）：
 * 捕获阶段保证先于窗口层自己的 Esc 监听执行，
 * 这样「有抽屉先关抽屉」能抢在「关掉整个窗口」之前。
 */
export function useGlobalShortcuts(handlers: ShortcutHandlers): void {
  const ref = useRef(handlers);
  ref.current = handlers;
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onKeyDown = (e: KeyboardEvent): void => {
      const action = shortcutActionFor(e);
      if (!action) return;
      const h = ref.current;
      if (action.type === "escape") {
        if (h.onEscape()) e.preventDefault();
        return;
      }
      e.preventDefault();
      if (action.type === "togglePause") h.onTogglePause();
      else if (action.type === "openDomain") h.onOpenDomain(action.index);
      else h.onRecenterMap();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);
}
