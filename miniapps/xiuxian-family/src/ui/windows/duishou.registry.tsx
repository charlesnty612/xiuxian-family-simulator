/**
 * 对手家族窗口注册表（P1 契约 §3 形状）：导出 windows 与 entry。
 * 入口：功能栏 group「对外」（P2-B 集成时由主控把「对外」并入 shell 的 group 联合类型）、
 * label「对手」、order 20、openId 100003（原作 lz_open.id，按总月数 120 解锁）。
 * render 可在纯 Node 下经 react-dom/server 渲染不抛错（UI 冒烟）。
 */
import type { ReactElement } from "react";
import { defaultGameConfig } from "../../core/configRuntime.js";
import { createSeededRandom } from "../../core/random.js";
import type { SaveData } from "../../core/types.js";
import { DuishouWindowView } from "./DuishouWindow.js";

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
    group: "修炼" | "经营" | "装备" | "成员" | "系统" | "对外";
    label: string;
    order: number;
    openId?: number;
  };
}

// 窗口内随机（四行动掷骰、成员惰性生成）走注入源，保持可测与可复现口径。
const deps = { config: defaultGameConfig, rng: createSeededRandom(20261213) };

export const windows: WindowDescriptor[] = [
  {
    id: "duishou.panel",
    title: "对手家族",
    entry: { group: "对外", label: "对手", order: 20, openId: 100003 },
    render: (ctx) => <DuishouWindowView ctx={ctx} deps={deps} />,
  },
];

/** 功能栏入口表（供主界面按 group/order 渲染）。 */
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
