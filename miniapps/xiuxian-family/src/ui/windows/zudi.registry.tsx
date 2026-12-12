/**
 * 神秘祖地窗口注册表（契约 §3 形状）。
 * 功能栏 group「对外」（P2-B 新增分组），label「祖地」，order 23，openId 100014
 * （原作 lz_open 行 100014「神秘祖地」，num=1801 月解锁）。
 * 主界面经 import.meta.glob 自动发现 windows 导出；render 在纯 Node 下 renderToString 不抛错。
 */
import type { ReactElement } from "react";
import { defaultGameConfig } from "../../core/configRuntime.js";
import { createSeededRandom } from "../../core/random.js";
import type { SaveData } from "../../core/types.js";
import { ZudiWindowView } from "./ZudiWindow.js";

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

// 与其它线注册表一致的确定性 deps 口径：祖地抽名单的随机经此注入（不读 Math.random）。
const deps = { config: defaultGameConfig, rng: createSeededRandom(20261213) };

export const windows: WindowDescriptor[] = [
  {
    id: "zudi.panel",
    title: "神秘祖地",
    entry: { group: "对外", label: "祖地", order: 23, openId: 100014 },
    render: (ctx) => <ZudiWindowView ctx={ctx} deps={deps} />,
  },
];

export default windows;
