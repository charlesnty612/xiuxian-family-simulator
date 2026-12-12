/**
 * 天降神物窗口注册表（契约 §3 形状）：导出 windows。
 * 无功能栏 entry：原文 lz_open 100012 是 type=0，不在功能栏上，只由年度事件 33 直开。
 * render 可在纯 Node 下经 react-dom/server 渲染不抛错。
 */
import type { ReactElement } from "react";
import { defaultGameConfig } from "../../core/configRuntime.js";
import { createSeededRandom } from "../../core/random.js";
import { SHENWU_WINDOW_ID } from "../../core/shenwu.js";
import type { SaveData } from "../../core/types.js";
import { ShenwuWindowView } from "./ShenwuWindow.js";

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

// 与其它线注册表一致的确定性 deps 口径；type3 领取的抽人随机由此注入（不走全局随机源）。
const deps = { config: defaultGameConfig, rng: createSeededRandom(20261213) };

export const windows: WindowDescriptor[] = [
  {
    id: SHENWU_WINDOW_ID,
    title: "天降神物",
    layer: "window",
    modal: true,
    render: (ctx) => <ShenwuWindowView ctx={ctx} deps={deps} />,
  },
];

export default windows;
