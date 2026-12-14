import { useCallback, useEffect, useState } from "react";

/**
 * 屏幕方向（窗口级）：竖屏 = 整个窗口窄而高，横屏 = 整个窗口宽而矮。
 *
 * 只调用宿主的 window.miniapp.window.update({ width, height }) 改自己窗口的尺寸，
 * 游戏直接铺满整个窗口；不再用 iframe 套手机机身，也没有任何分辨率工具条。
 * 页面内的响应式断点（responsive.css 的 1024 / 720 / 360）因此按真实窗口宽度生效。
 *
 * 尺寸口径由实测决定：宿主独立窗口的宽度有 480 的硬下限（请求 320 / 360 / 400 / 460 都被压回 480），
 * 高度不设下限，因此基准竖屏取 480 × 960（1:2 手机比例），横屏就是长短边对调 960 × 480。
 */

export type Orientation = "portrait" | "landscape";

/** 基准竖屏尺寸：480 × 960。横屏只是把长短边对调。 */
export const PORTRAIT_BASE = { width: 480, height: 960 } as const;

/** 宿主窗口宽度的实测硬下限：低于这个值时 update 会被压回 480。 */
export const MIN_WIDTH = 480;
export const MIN_HEIGHT = 360;
/** 长边上限：再宽就没有「手机」观感了，也给桌面留出空位。 */
export const MAX_LONG_SIDE = 1000;

/** 与 xxsj_ 存档分键无关，只记玩家选过的窗口方向。 */
export const ORIENTATION_STORAGE_KEY = "xiuxian_window_orientation_v1";

export interface WindowSize {
  width: number;
  height: number;
}

/** 宿主窗口句柄的形状子集（完整定义见 vite-env.d.ts / 官方 client-api）。 */
export type WindowHandle = NonNullable<NonNullable<Window["miniapp"]>["window"]>;

export function getWindowHandle(): WindowHandle | undefined {
  if (typeof window === "undefined") return undefined;
  const handle = window.miniapp?.window;
  if (!handle || typeof handle.update !== "function" || typeof handle.getState !== "function") return undefined;
  return handle;
}

/**
 * 目标窗口尺寸：保持 1:2 的长宽比，按显示器可用区等比缩放，
 * 并把宽度抬到宿主的 480 下限之上。
 */
export function sizeFor(orientation: Orientation, avail?: WindowSize): WindowSize {
  const availWidth = avail && avail.width > 0 ? avail.width : 1920;
  const availHeight = avail && avail.height > 0 ? avail.height : 1080;
  const maxWidth = Math.max(MIN_WIDTH, Math.round(availWidth - 80));
  const maxHeight = Math.max(MIN_HEIGHT, Math.round(availHeight - 80));
  const ratio = PORTRAIT_BASE.width / PORTRAIT_BASE.height;
  if (orientation === "portrait") {
    const height = Math.min(PORTRAIT_BASE.height, MAX_LONG_SIDE, maxHeight);
    let width = Math.max(MIN_WIDTH, Math.round(height * ratio));
    let nextHeight = height;
    if (width > maxWidth) {
      width = maxWidth;
      nextHeight = Math.max(MIN_HEIGHT, Math.round(width / ratio));
    }
    return { width, height: nextHeight };
  }
  const width = Math.min(PORTRAIT_BASE.height, MAX_LONG_SIDE, maxWidth);
  let height = Math.max(MIN_HEIGHT, Math.round(width * ratio));
  let nextWidth = width;
  if (height > maxHeight) {
    height = maxHeight;
    nextWidth = Math.max(MIN_WIDTH, Math.round(height / ratio));
  }
  return { width: nextWidth, height };
}

function availArea(): WindowSize | undefined {
  try {
    return { width: window.screen.availWidth, height: window.screen.availHeight };
  } catch {
    return undefined;
  }
}

export function readStoredOrientation(): Orientation | null {
  try {
    const raw = window.localStorage.getItem(ORIENTATION_STORAGE_KEY);
    return raw === "portrait" || raw === "landscape" ? raw : null;
  } catch {
    return null;
  }
}

export function storeOrientation(orientation: Orientation): void {
  try {
    window.localStorage.setItem(ORIENTATION_STORAGE_KEY, orientation);
  } catch {
    /* 隐私模式等写不进去时忽略：方向只影响本次窗口尺寸。 */
  }
}

export type OrientationResult = "applied" | "inline" | "unsupported" | "failed";

/** 可注入依赖，便于在 Node 下断言「算出尺寸 → 调 update → 落盘」这条链路。 */
export interface OrientationDeps {
  handle?: WindowHandle | undefined;
  avail?: WindowSize;
  store?: (orientation: Orientation) => void;
}

/**
 * 切换窗口方向。只有「弹出为独立窗口」时才能改尺寸；内嵌在文件面板里时 update 会拒绝，
 * 这里先读 getState 分流，避免每次都吃一个 not_permitted。
 */
export async function applyOrientation(orientation: Orientation, deps: OrientationDeps = {}): Promise<OrientationResult> {
  const handle = deps.handle ?? getWindowHandle();
  if (!handle) return "unsupported";
  try {
    const state = await handle.getState();
    if (state.mode !== "window") return "inline";
    await handle.update(sizeFor(orientation, deps.avail ?? availArea()));
    (deps.store ?? storeOrientation)(orientation);
    return "applied";
  } catch {
    return "failed";
  }
}

/** 上次选过的方向在独立窗口里恢复一次；内嵌或旧宿主下静默跳过。 */
export async function restoreOrientation(): Promise<void> {
  const stored = readStoredOrientation();
  if (!stored) return;
  await applyOrientation(stored);
}

export interface OrientationState {
  supported: boolean;
  mode: "inline" | "window" | "unknown";
  orientation: Orientation | null;
  busy: boolean;
  choose: (orientation: Orientation) => Promise<OrientationResult>;
  refresh: () => void;
}

/** 设置窗用的窗口方向状态：读当前窗口模式与长宽，并暴露切换动作。 */
export function useOrientation(): OrientationState {
  const [mode, setMode] = useState<"inline" | "window" | "unknown">("unknown");
  const [orientation, setOrientation] = useState<Orientation | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback((): void => {
    const handle = getWindowHandle();
    if (!handle) {
      setMode("unknown");
      setOrientation(null);
      return;
    }
    void handle
      .getState()
      .then((state) => {
        if (state.mode === "window" && state.window) {
          setMode("window");
          setOrientation(state.window.width >= state.window.height ? "landscape" : "portrait");
        } else {
          setMode("inline");
          setOrientation(readStoredOrientation());
        }
      })
      .catch(() => {
        setMode("unknown");
        setOrientation(null);
      });
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const choose = useCallback(
    async (next: Orientation): Promise<OrientationResult> => {
      setBusy(true);
      try {
        const result = await applyOrientation(next);
        refresh();
        return result;
      } finally {
        setBusy(false);
      }
    },
    [refresh],
  );

  return { supported: getWindowHandle() !== undefined, mode, orientation, busy, choose, refresh };
}
