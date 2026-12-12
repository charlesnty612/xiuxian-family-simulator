/**
 * 历练窗口注册表（契约 §3 形状）。
 * 功能栏 group「对外」（P2-B 新增分组），label「历练」，order 22，openId 100011
 * （原作 lz_open 行 100011「历练」，num=900 月解锁）。
 * 主界面经 import.meta.glob 自动发现 windows 导出；render 在纯 Node 下 renderToString 不抛错。
 */
import type { ReactElement } from "react";
import { defaultGameConfig } from "../../core/configRuntime.js";
import { createSeededRandom } from "../../core/random.js";
import type { SaveData } from "../../core/types.js";
import { LilianWindowView } from "./LilianWindow.js";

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

// 与其它线注册表一致的确定性 deps 口径：结算掉宝的随机经此注入（不读 Math.random）。
const deps = { config: defaultGameConfig, rng: createSeededRandom(20261213) };

export const windows: WindowDescriptor[] = [
  {
    id: "lilian.panel",
    title: "历练",
    entry: { group: "对外", label: "历练", order: 22, openId: 100011 },
    render: (ctx) => <LilianWindowView ctx={ctx} deps={deps} />,
  },
];

export default windows;
