/**
 * 乾坤宝箱窗口注册表（契约 P1 §3 形状，字段在本文件照抄，不从 shell 导入）。
 * entry 不填 openId（91 月门槛由本窗口自身的 locked 态处理；集成期可为功能栏补 minMonths:91）。
 */
import type { ReactElement } from "react";
import { QIANKUN_WINDOW_ID } from "../../core/qiankun.js";
import type { SaveData } from "../../core/types.js";
import { QiankunWindow } from "./QiankunWindow.js";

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
    /** 本地门槛（无 lz_open 行的系统）：未到总月数前功能栏不显示，与原文隐藏图标一致。 */
    minMonths?: number;
  };
}

export const windows: WindowDescriptor[] = [
  {
    id: QIANKUN_WINDOW_ID,
    title: "乾坤宝箱",
    layer: "window",
    modal: true,
    // 集成补登（P2-C）：原作 91 月解锁前隐藏入口图标（PNWLoginl.setGameSet 的 teXing.yuefen=91
    // + SJHomeh.gongnnengHX 的入口图标检查，原文拼写为三个 n）。lz_open 表里没有乾坤宝箱行，
    // 故用功能栏的 minMonths 表达。
    entry: { group: "系统", label: "乾坤宝箱", order: 14, minMonths: 91 },
    render: (ctx) => <QiankunWindow ctx={ctx} />,
  },
];

/** 功能栏入口表（与既有 registry 一致导出；91 月前隐藏）。 */
export const entry = windows
  .filter((w) => w.entry !== undefined)
  .map((w) => ({
    id: w.id,
    label: (w.entry as NonNullable<WindowDescriptor["entry"]>).label,
    group: (w.entry as NonNullable<WindowDescriptor["entry"]>).group,
    order: (w.entry as NonNullable<WindowDescriptor["entry"]>).order,
  }))
  .sort((a, b) => a.order - b.order);

export default windows;
