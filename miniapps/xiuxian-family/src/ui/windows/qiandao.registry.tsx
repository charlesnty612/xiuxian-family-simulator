/**
 * 签到（福利）窗口注册表（契约 §3 形状）。
 * 功能栏 group「系统」，label「福利」，order 11，openId 100002（原作 lz_open 行 100002；
 * timeSettlement.eveDayCz 以 openIcon 含 100002 为签到跨日推进前提）。
 * 主界面经 import.meta.glob 自动发现 windows 导出；render 在纯 Node 下 renderToString 不抛错。
 */
import type { ReactElement } from "react";
import { defaultGameConfig } from "../../core/configRuntime.js";
import { createSeededRandom } from "../../core/random.js";
import type { SaveData } from "../../core/types.js";
import { QiandaoWindowView } from "./QiandaoWindow.js";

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

// 与其它线注册表一致的确定性 deps 口径（签到本身无随机环节，rng 仅保持统一签名）。
const deps = { config: defaultGameConfig, rng: createSeededRandom(20261213) };

export const windows: WindowDescriptor[] = [
  {
    id: "qiandao.panel",
    title: "福利",
    entry: { group: "系统", label: "福利", order: 11, openId: 100002 },
    layer: "window",
    modal: true,
    render: (ctx) => <QiandaoWindowView ctx={ctx} deps={deps} />,
  },
];

export default windows;
