/**
 * 战斗窗注册表（契约 §3 形状，不从 shell 导入类型）。
 *
 * 窗口 id 固定 `battle.zhandou`（battleContract.ZHANDOU_WINDOW_ID），由发起方
 * `openZhandou(ctx, payload)` 打开；它**不出现在功能栏**，因此没有 entry。
 * 原文同样没有战斗入口图标：WZhandou 由各系统（对手家族 / 武比 / 历练 / 猎兽 / 切磋 / 除恶 /
 * 访敌）在各自流程里直接打开，属于被调用的二线页面。
 * 本 registry 的 entry.group 联合类型照样带「对外」，保持与 P2-B 功能栏新增分组一致。
 */
import type { ReactElement } from "react";
import { defaultGameConfig } from "../../core/configRuntime.js";
import { createSeededRandom } from "../../core/random.js";
import type { SettlementDeps } from "../../core/settlement.js";
import type { SaveData } from "../../core/types.js";
import { ZHANDOU_WINDOW_ID } from "./battleContract.js";
import { ZhandouWindow } from "./ZhandouWindow.js";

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

// 与其它线注册表一致的确定性 deps 口径：战斗的随机只在此处注入，
// 每次开战消耗一段 rng 序列（同进程内连续开战结果不复现，重启后同序列）。
const deps: SettlementDeps = { config: defaultGameConfig, rng: createSeededRandom(20261213) };

export const windows: WindowDescriptor[] = [
  {
    id: ZHANDOU_WINDOW_ID,
    title: "战斗",
    layer: "window",
    modal: true,
    render: (ctx) => <ZhandouWindow ctx={ctx} deps={deps} />,
  },
];

export default windows;
