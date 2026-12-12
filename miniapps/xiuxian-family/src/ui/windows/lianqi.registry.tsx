import type { ReactElement } from "react";
import type { SaveData } from "../../core/types.js";
import { LianqiWindow } from "./LianqiWindow.js";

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
  entry?: { group: "修炼" | "经营" | "装备" | "成员" | "系统"; label: string; order: number; openId?: number };
}

// 窗口 id 沿用 P2 契约名 baowu.lianqi；openId 100008 = 原作 getNewOpen(100008) 炼器解锁。
export const windows: WindowDescriptor[] = [
  {
    id: "baowu.lianqi",
    title: "炼器",
    entry: { group: "经营", label: "炼器", order: 22, openId: 100008 },
    render: (ctx) => <LianqiWindow ctx={ctx} />,
  },
];
