/**
 * 家族设施窗口注册表（契约 §3）：功能栏「修炼」组，地脉 20 / 灵纹 21 / 大阵 22。
 *
 * 解锁门槛取原文 SJHomeh.clickAllEvent 的 openId（100007 地脉 / 100009 灵纹 / 100013 大阵），
 * 三窗自身在原文（WdmaiPosition / WLingwen / WDazhen）无 lz_open 判定，门槛只在入口层。
 * 主界面经 import.meta.glob 自动发现 windows 导出；render 在纯 Node 下 renderToString 不抛错。
 */
import type { ReactElement } from "react";
import { defaultGameConfig } from "../../core/configRuntime.js";
import type { FacilityDeps } from "../../core/facility.js";
import { createSeededRandom } from "../../core/random.js";
import type { SaveData } from "../../core/types.js";
import { DazhenWindow } from "./DazhenWindow.js";
import { DimaiWindow } from "./DimaiWindow.js";
import { LingwenWindow } from "./LingwenWindow.js";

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

// 与其它线注册表一致的确定性 deps 口径：灵纹取档消耗 deps.rng 序列（每点一次前进一格），
// 单测经 upgradeLingwen(data, deps, roll) 注入 roll 精确命中档位。
const deps: FacilityDeps = { config: defaultGameConfig, rng: createSeededRandom(20261213) };

export const windows: WindowDescriptor[] = [
  {
    id: "facility.dimai",
    title: "地脉",
    entry: { group: "修炼", label: "地脉", order: 20, openId: 100007 },
    render: (ctx) => <DimaiWindow ctx={ctx} deps={deps} />,
  },
  {
    id: "facility.lingwen",
    title: "灵纹",
    entry: { group: "修炼", label: "灵纹", order: 21, openId: 100009 },
    render: (ctx) => <LingwenWindow ctx={ctx} deps={deps} />,
  },
  {
    id: "facility.dazhen",
    title: "大阵",
    entry: { group: "修炼", label: "大阵", order: 22, openId: 100013 },
    render: (ctx) => <DazhenWindow ctx={ctx} deps={deps} />,
  },
];

export default windows;
