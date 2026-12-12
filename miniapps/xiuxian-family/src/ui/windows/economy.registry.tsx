/**
 * 经营线窗口注册表（契约 §3 形状）：导出 windows 与 entry（功能栏 group「经营」，无解锁门槛）。
 * 五窗 render 均可在纯 Node 下经 react-dom/server 渲染不抛错（UI 冒烟）；真实点击流由集成阶段浏览器验收。
 */
import type { ReactElement } from "react";
import { defaultGameConfig } from "../../core/configRuntime.js";
import { createSeededRandom } from "../../core/random.js";
import type { SaveData } from "../../core/types.js";
import { EstateWindowView } from "./EstateWindow.js";
import { KuFangWindowView } from "./KuFangWindow.js";
import { PrestigeWindowView } from "./PrestigeWindow.js";
import { ResourceWindowView } from "./ResourceWindow.js";
import { TotemWindowView } from "./TotemWindow.js";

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

// P1 集成：注入真实 config 与确定性 rng（此前 rng 为 undefined 占位）。窗口内操作不消耗随机数时 rng 保持不变；
// 需随机时由各窗口经 deps.rng 取值，保持可测口径。
const deps = { config: defaultGameConfig, rng: createSeededRandom(20261212) };

export const windows: WindowDescriptor[] = [
  {
    id: "economy.estate",
    title: "产业",
    entry: { group: "经营", label: "产业", order: 10 },
    render: (ctx) => <EstateWindowView ctx={ctx} deps={deps} />,
  },
  {
    id: "economy.totem",
    title: "图腾（奇物祭）",
    entry: { group: "经营", label: "图腾", order: 11 },
    render: (ctx) => <TotemWindowView ctx={ctx} deps={deps} />,
  },
  {
    id: "economy.prestige",
    title: "家族评价",
    entry: { group: "经营", label: "评价", order: 12 },
    render: (ctx) => <PrestigeWindowView ctx={ctx} deps={deps} />,
  },
  {
    id: "economy.kufang",
    title: "库房",
    entry: { group: "经营", label: "库房", order: 13 },
    render: (ctx) => <KuFangWindowView ctx={ctx} deps={deps} />,
  },
  {
    id: "economy.resource",
    title: "资源说明",
    render: (ctx) => <ResourceWindowView ctx={ctx} />,
  },
];

/** 功能栏入口表（供主界面按 group/order 渲染；resource 为说明窗不进功能栏）。 */
export const entry = windows
  .filter((w) => w.entry !== undefined)
  .map((w) => ({ id: w.id, label: (w.entry as NonNullable<WindowDescriptor["entry"]>).label, group: (w.entry as NonNullable<WindowDescriptor["entry"]>).group, order: (w.entry as NonNullable<WindowDescriptor["entry"]>).order }))
  .sort((a, b) => a.order - b.order);

export default windows;
