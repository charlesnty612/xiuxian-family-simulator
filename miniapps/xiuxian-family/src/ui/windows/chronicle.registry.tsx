import type { WindowDescriptor } from "../shell/types.js";
import { ChronicleWindow } from "./ChronicleWindow.js";

/**
 * 编年史窗口注册表（V2.1 §4）：「家族」域下的只读子页签。
 * 不登记功能栏 entry —— 它只通过域内页签进入，始终可见、无解锁门槛。
 */

export const windows: WindowDescriptor[] = [
  {
    id: "family.chronicle",
    title: "家族编年史",
    render: (ctx) => <ChronicleWindow ctx={ctx} />,
  },
];

export default windows;
