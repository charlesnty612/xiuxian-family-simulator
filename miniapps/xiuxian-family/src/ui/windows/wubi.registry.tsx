/**
 * 武比窗口注册表（契约 §3）：功能栏「对外」组，openId 100015（lz_open 行 100015「武比」，
 * 原作 SJHomeh.clickAllEvent 的 spr_wb 入口 + getNewOpen(100015)）。
 * 主界面经 import.meta.glob 自动发现 windows 导出；render 在纯 Node 下 renderToString 不抛错。
 */
import type { ReactElement } from "react";
import { defaultGameConfig } from "../../core/configRuntime.js";
import { createSeededRandom } from "../../core/random.js";
import type { SaveData } from "../../core/types.js";
import { WubiWindowView } from "./WubiWindow.js";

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
  entry?: { group: "修炼" | "经营" | "对外" | "装备" | "成员" | "系统"; label: string; order: number; openId?: number };
}

// 与其它线注册表一致的确定性 deps 口径：窗口本身不消耗随机数，rng 只为接口完整。
const deps = { config: defaultGameConfig, rng: createSeededRandom(20261213) };

export const windows: WindowDescriptor[] = [
  {
    id: "wubi.panel",
    title: "武比",
    entry: { group: "对外", label: "武比", order: 21, openId: 100015 },
    render: (ctx) => <WubiWindowView ctx={ctx} deps={deps} />,
  },
];

export default windows;
