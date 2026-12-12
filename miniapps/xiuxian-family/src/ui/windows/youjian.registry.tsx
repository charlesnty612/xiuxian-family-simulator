/**
 * 邮件窗口注册表（契约 §3）：功能栏「系统」组，label 邮件、order 13，无 openId
 * （原文 WYoujian1 无解锁门槛，见分析报告 §6.2 无门槛项）。
 * 两个窗口 id：youjian.panel（列表）、youjian.detail（详情，payload {tab,id}）。
 * 主界面经 import.meta.glob 自动发现 windows 导出；render 在纯 Node 下 renderToString 不抛错。
 * 各线不从 shell 导入类型，WindowContext / WindowDescriptor 在此照抄 §3 形状。
 */
import type { ReactElement } from "react";
import {
  YOUJIAN_WINDOW_ID,
  YOUJIAN_DETAIL_WINDOW_ID,
  type YoujianDeps,
} from "../../core/youjian.js";
import { defaultGameConfig } from "../../core/configRuntime.js";
import { createSeededRandom } from "../../core/random.js";
import type { SaveData } from "../../core/types.js";
import { YoujianWindow } from "./YoujianWindow.js";
import { YoujianDetailWindow } from "./YoujianDetailWindow.js";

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

// 与其它线注册表一致的确定性 deps 口径。
const deps: YoujianDeps = { config: defaultGameConfig, rng: createSeededRandom(20261213) };

export const windows: WindowDescriptor[] = [
  {
    id: YOUJIAN_WINDOW_ID,
    title: "邮件",
    entry: { group: "系统", label: "邮件", order: 13 },
    layer: "window",
    modal: true,
    render: (ctx) => <YoujianWindow ctx={ctx} />,
  },
  {
    id: YOUJIAN_DETAIL_WINDOW_ID,
    title: "邮件详情",
    layer: "window",
    modal: true,
    render: (ctx) => <YoujianDetailWindow ctx={ctx} deps={deps} />,
  },
];

export default windows;
