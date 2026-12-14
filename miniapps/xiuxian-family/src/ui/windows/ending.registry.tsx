/**
 * 家族结局窗注册表：id 固定 shell.ending，不由功能栏进入（由 GameSession 日结算经事件总线
 * 以 payload.openWindow 直开，属二线窗口）。
 */
import type { ReactElement } from "react";
import type { SaveData } from "../../core/types.js";
import { EndingWindow } from "./EndingWindow.js";

export interface WindowContext {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
  requestReset?: () => void;
}
export interface WindowDescriptor {
  id: string;
  title: string;
  render: (ctx: WindowContext) => ReactElement;
  layer?: "window" | "popup";
  modal?: boolean;
}

export const ENDING_WINDOW_ID = "shell.ending";

export const windows: WindowDescriptor[] = [
  {
    id: ENDING_WINDOW_ID,
    title: "家族结局",
    layer: "window",
    modal: true,
    render: (ctx) => <EndingWindow ctx={ctx} />,
  },
];

export default windows;
