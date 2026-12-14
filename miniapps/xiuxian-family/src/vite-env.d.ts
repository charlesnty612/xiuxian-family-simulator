/// <reference types="vite/client" />

/**
 * 宿主注入的 Mini App 页面桥（只声明本项目用到的部分）。
 * 完整契约见 mcode miniapp-creator 的 client-api.md：window.miniapp.window 属于 proposed 命名空间，
 * 旧宿主或独立浏览器里整个命名空间都可能不存在，调用前必须探测。
 */
interface MiniAppWindowPatch {
  mode?: "inline" | "window";
  width?: number;
  height?: number;
  x?: number;
  y?: number;
  visible?: boolean;
  resizable?: boolean;
  alwaysOnTop?: boolean;
  clickThrough?: boolean;
  skipTaskbar?: boolean;
}

interface MiniAppWindowState {
  mode: "inline" | "window";
  window?: { width: number; height: number; resizable?: boolean };
  modeChangeReloadsPage?: boolean;
}

interface MiniAppWindowHandle {
  update(patch: MiniAppWindowPatch): Promise<MiniAppWindowState>;
  getState(): Promise<MiniAppWindowState>;
}

interface MiniAppClientBridge {
  window?: MiniAppWindowHandle;
  capabilities?: { has(name: string): boolean };
}

interface Window {
  miniapp?: MiniAppClientBridge;
}
