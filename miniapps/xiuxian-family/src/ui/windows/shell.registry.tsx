import type { WindowDescriptor } from "../shell/types.js";
import { HelpWindow } from "./HelpWindow.js";
import { NewFeatureWindow } from "./NewFeatureWindow.js";
import { OfflineWindow } from "./OfflineWindow.js";
import { SettingsWindow } from "./SettingsWindow.js";
import { TodoWindow } from "./TodoWindow.js";

/** 壳层自带窗口注册表：设置与帮助进底部功能栏「系统」组；离线与新功能由主界面按时机打开。 */

export const windows: WindowDescriptor[] = [
  {
    id: "shell.settings",
    title: "设置",
    render: (ctx) => <SettingsWindow ctx={ctx} />,
    entry: { group: "系统", label: "设置", order: 10 },
  },
  {
    id: "shell.help",
    title: "帮助",
    render: (ctx) => <HelpWindow ctx={ctx} />,
    entry: { group: "系统", label: "帮助", order: 11 },
  },
  {
    // V2.1：主屏「待办汇总 / 一键收菜」浮标点开的聚合清单（不进功能栏）。
    id: "shell.todo",
    title: "待办汇总",
    render: (ctx) => <TodoWindow ctx={ctx} />,
  },
  {
    id: "shell.offline",
    title: "离线结算",
    layer: "popup",
    render: (ctx) => <OfflineWindow ctx={ctx} />,
  },
  {
    id: "shell.newFeature",
    title: "新功能开放",
    layer: "popup",
    render: (ctx) => <NewFeatureWindow ctx={ctx} />,
  },
];
