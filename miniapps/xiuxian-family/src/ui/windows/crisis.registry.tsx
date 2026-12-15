/**
 * 百年大劫窗口注册表（第 4 批 R19）：「家族」域下的子页签。
 *
 * 入口用 `minMonths` 本地门槛：第 70 年 1 月（总月数 12×69+1＝829）之前页签完全隐藏，
 * 不出现点不开的空入口；到期后与家族域其它页签并列。
 */
import { CRISIS_OPEN_YEAR } from "../../core/crisis.js";
import type { WindowDescriptor } from "../shell/types.js";
import { CrisisWindow } from "./CrisisWindow.js";

export const CRISIS_WINDOW_ID = "family.crisis";

/** 第 70 年 1 月的总月数（totalMonths(year, month) = 12×(year−1)+month）。 */
export const CRISIS_MIN_MONTHS = 12 * (CRISIS_OPEN_YEAR - 1) + 1;

export const windows: WindowDescriptor[] = [
  {
    id: CRISIS_WINDOW_ID,
    title: "百年大劫",
    entry: { group: "成员", label: "大劫", order: 15, minMonths: CRISIS_MIN_MONTHS },
    render: (ctx) => <CrisisWindow ctx={ctx} />,
  },
];

export default windows;
