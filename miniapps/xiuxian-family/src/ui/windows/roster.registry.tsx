
/**
 * 成员线窗口注册表（契约 §3 形状）：导出 windows。
 * - roster.startWizard：开局三页（开局未完成时由主界面打开，判定口径见 src/ui/shell/hostRules.ts）；
 *   不设关闭钮（dismissible:false），对齐原作 WKaishi1 无关闭钮；
 * - roster.memberDetail：成员详情（payload { roleId }），功能栏入口 group「成员」；
 * - roster.rename：改名，功能栏入口 group「成员」；
 * - roster.zhuyan：驻颜询问（infoOt.zyArr 非空时由主界面打开），popup 层。
 * 各线照抄契约形状，不从 shell 导入类型。
 */
import type { ReactElement } from "react";
import type { SaveData } from "../../core/types.js";
import { StartWizardView } from "./StartWizard.js";
import { MemberDetailView } from "./MemberDetail.js";
import { RenameWindowView } from "./RenameWindow.js";
import { ZhuyanWindowView } from "./ZhuyanWindow.js";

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
  dismissible?: boolean;
  entry?: {
    group: "修炼" | "经营" | "装备" | "成员" | "系统";
    label: string;
    order: number;
    openId?: number;
  };
}

export const windows: WindowDescriptor[] = [
  {
    id: "roster.startWizard",
    title: "开局建族",
    // 开局未完成时向导就是主界面（原作 WKaishi1 无关闭钮）：不画 × ，玩家只能走完三页。
    dismissible: false,
    render: (ctx) => <StartWizardView ctx={ctx} />,
  },
  {
    id: "roster.memberDetail",
    title: "成员详情",
    entry: { group: "成员", label: "成员", order: 10 },
    render: (ctx) => <MemberDetailView ctx={ctx} />,
  },
  {
    id: "roster.rename",
    title: "改名",
    entry: { group: "成员", label: "改名", order: 11 },
    render: (ctx) => <RenameWindowView ctx={ctx} />,
  },
  {
    id: "roster.zhuyan",
    title: "驻颜询问",
    layer: "popup",
    render: (ctx) => <ZhuyanWindowView ctx={ctx} />,
  },
];

export default windows;
