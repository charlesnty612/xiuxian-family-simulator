/**
 * 排名窗口注册表（契约 §3 形状）：导出 windows。
 * 功能栏「系统」组，openId 100005（原作 SJHomeh.clickAllEvent 的排名入口 + getNewOpen(100005)，
 * lz_open 行 100005「排名」建族 50 月解锁）。
 * 主界面经 import.meta.glob 自动发现 windows 导出；render 在纯 Node 下 renderToString 不抛错。
 */
import type { ReactElement } from "react";
import { PAIMING_OPEN_ID, PAIMING_WINDOW_ID, type PaimingDeps } from "../../core/paiming.js";
import { defaultGameConfig } from "../../core/configRuntime.js";
import { createSeededRandom } from "../../core/random.js";
import type { SaveData } from "../../core/types.js";
import { PaimingWindowView } from "./PaimingWindow.js";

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

// 与其它线注册表一致的确定性 deps 口径（排名只读存档，rng 仅为契约形状）。
const deps: PaimingDeps = { config: defaultGameConfig, rng: createSeededRandom(20261213) };

export const windows: WindowDescriptor[] = [
  {
    id: PAIMING_WINDOW_ID,
    title: "排名",
    entry: { group: "系统", label: "排名", order: 12, openId: PAIMING_OPEN_ID },
    layer: "window",
    modal: true,
    render: (ctx) => <PaimingWindowView ctx={ctx} deps={deps} />,
  },
];

export default windows;
