/**
 * 炼丹线窗口注册表（契约 §3 形状，不从 shell 导入类型）。
 * 入口挂「经营」组 order 20，openId 100004（与 14/15 事件同源的图标门槛）。
 */
import type { ReactElement } from "react";
import type { SaveData } from "../../core/types.js";
import { LiandanWindow } from "./LiandanWindow.js";

export interface WindowContext {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}
export interface WindowDescriptor {
  id: string;
  title: string;
  render: (ctx: WindowContext) => ReactElement;
  layer?: "window" | "popup";
  modal?: boolean;
  entry?: {
    group: "修炼" | "经营" | "装备" | "成员" | "系统";
    label: string;
    order: number;
    openId?: number;
  };
}

export const windows: WindowDescriptor[] = [
  {
    id: "liandan.pool",
    title: "炼丹",
    entry: { group: "经营", label: "炼丹", order: 20, openId: 100004 },
    render: (ctx) => <LiandanWindow ctx={ctx} />,
  },
];

export default windows;
