import { eventWindow } from "./EventWindow.js";
import type { WindowDescriptor } from "./EventWindow.js";

/** 事件线窗口注册表（契约 §3）：主界面经 import.meta.glob 发现；本线不进功能栏（无 entry）。 */
export const windows: WindowDescriptor[] = [eventWindow];
