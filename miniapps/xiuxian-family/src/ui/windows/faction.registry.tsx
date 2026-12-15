/**
 * 家族志向窗口注册表（第 4 批 R20）：「家族」域下的子页签。
 *
 * 入口用 `minMonths` 本地门槛：第 30 年 1 月（总月数 12×29+1＝349）之前页签完全隐藏，
 * 不出现点不开的空入口；到期后与家族域其它页签并列。已在第 30 年之后的老存档照常显示、可补选。
 */
import { FACTION_OPEN_YEAR } from "../../core/factionRules.js";
import type { WindowDescriptor } from "../shell/types.js";
import { FactionWindow } from "./FactionWindow.js";

export const FACTION_WINDOW_ID = "family.faction";

/** 第 30 年 1 月的总月数（totalMonths(year, month) = 12×(year−1)+month）。 */
export const FACTION_MIN_MONTHS = 12 * (FACTION_OPEN_YEAR - 1) + 1;

export const windows: WindowDescriptor[] = [
  {
    id: FACTION_WINDOW_ID,
    title: "家族志向",
    entry: { group: "成员", label: "志向", order: 12, minMonths: FACTION_MIN_MONTHS },
    render: (ctx) => <FactionWindow ctx={ctx} />,
  },
];

export default windows;
