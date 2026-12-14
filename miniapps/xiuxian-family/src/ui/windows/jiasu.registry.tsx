import type { WindowDescriptor } from "../shell/types.js";
import { JiasuWindow } from "./JiasuWindow.js";

/**
 * 时间加速窗注册（描述符 id shell.jiasu）。
 * 入口进底部功能栏「系统」组，openId 100010 按 lz_open（type=2、num=20）隐藏到总月数 20。
 */
export const windows: WindowDescriptor[] = [
  {
    id: "shell.jiasu",
    title: "时间加速",
    render: (ctx) => <JiasuWindow ctx={ctx} />,
    entry: { group: "系统", label: "加速", order: 90, openId: 100010 },
  },
];

export default windows;
