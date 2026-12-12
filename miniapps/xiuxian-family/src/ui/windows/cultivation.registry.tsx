import type { ReactElement } from "react";
import type { SaveData } from "../../core/types.js";
import { GongfaWindow } from "./GongfaWindow.js";
import { PeakWindow } from "./PeakWindow.js";

// 窗口契约形状照抄 P1-接口与边界.md §3（各线不从 shell 导入类型）。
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

// 仙峰与功法无解锁门槛（openId 不填＝始终可见）。order 为本线暂定值，集成时由 Bunny 按功能栏总序统一排定。
export const windows: WindowDescriptor[] = [
  { id: "cultivation.gongfa", title: "功法", entry: { group: "修炼", label: "功法", order: 10 }, render: (ctx) => <GongfaWindow ctx={ctx} /> },
  { id: "cultivation.peak", title: "仙峰", entry: { group: "修炼", label: "仙峰", order: 11 }, render: (ctx) => <PeakWindow ctx={ctx} /> },
];
