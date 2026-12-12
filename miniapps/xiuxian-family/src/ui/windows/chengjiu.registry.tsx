/**
 * 成就窗口注册表（契约 §3）：功能栏「系统」组，openId 100001（原作 SJHomeh.clickAllEvent 的
 * \`Layout/spr_cj\` 入口，lz_open 100001 建族 5 月解锁）。
 * 主界面经 import.meta.glob 自动发现 windows 导出；render 在纯 Node 下 renderToString 不抛错。
 */
import type { ReactElement } from "react";
import { CHENGJIU_WINDOW_ID, type ChengjiuDeps } from "../../core/chengjiu.js";
import { defaultGameConfig } from "../../core/configRuntime.js";
import { createSeededRandom } from "../../core/random.js";
import type { SaveData } from "../../core/types.js";
import { ChengjiuWindow } from "./ChengjiuWindow.js";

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

// 与其它线注册表一致的确定性 deps 口径（成就数值面无随机，rng 仅为契约形状）。
const deps: ChengjiuDeps = { config: defaultGameConfig, rng: createSeededRandom(20261213) };

export const windows: WindowDescriptor[] = [
  {
    id: CHENGJIU_WINDOW_ID,
    title: "成就",
    entry: { group: "系统", label: "成就", order: 10, openId: 100001 },
    layer: "window",
    modal: true,
    render: (ctx) => <ChengjiuWindow ctx={ctx} deps={deps} />,
  },
];

export default windows;
