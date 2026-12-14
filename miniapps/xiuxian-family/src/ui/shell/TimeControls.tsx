import type { CSSProperties } from "react";
import type { GameDate } from "../../core/clock.js";
import { accelActive, formatAccelRemaining } from "./hostRules.js";
import type { TotemView } from "./resources.js";

/**
 * 时间条（改造规范 §7.1 + 实机验收 P0-2）：日期 + 暂停/继续 + 加速入口，
 * 行尾挂压缩后的图腾·评价 chip（从资源条挪到本行，不再单独占一行）。
 *
 * 加速进行中按钮显示剩余 mm:ss，可再次点开窗查看状态；
 * 时间流速、存档成员数等调试读数不再放在顶栏（移入设置页，由 E 域承接）。
 */

export interface TimeControlsProps {
  date: GameDate;
  manualPaused: boolean;
  /** 加速进行中（qTime 剩余 > 0）。 */
  accelerated: boolean;
  /** 加速剩余毫秒；用于按钮上的 mm:ss。 */
  accelRemainingMs?: number;
  onTogglePause: () => void;
  /** 打开 shell.jiasu（TimeControls 不再直接改 session 的加速状态）。 */
  onAccelerateOpen: () => void;
  /** 图腾·评价视图；不传则该行不渲染图腾 chip。 */
  totem?: TotemView;
  onTotemEntry?: () => void;
  /** @deprecated 兼容旧调用方：时间流速读数已移入设置页，这里只接收不再渲染。 */
  sec?: number;
  /** @deprecated 兼容旧调用方：存档状态文案已移入设置页，这里只接收不再渲染。 */
  status?: string;
}

const wrapStyle: CSSProperties = {
  display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap",
  padding: "4px 10px",
};
const btnStyle: CSSProperties = {
  minHeight: 44, minWidth: 44, padding: "6px 14px", cursor: "pointer", fontFamily: "inherit",
};
const totemStyle: CSSProperties = {
  display: "flex", alignItems: "center", gap: 6, flex: "1 1 auto", minWidth: 0, justifyContent: "flex-end",
  minHeight: 44, padding: "4px 12px", cursor: "pointer", fontFamily: "inherit", textAlign: "right",
};

export function TimeControls({
  date,
  manualPaused,
  accelerated,
  accelRemainingMs = 0,
  onTogglePause,
  onAccelerateOpen,
  totem,
  onTotemEntry,
}: TimeControlsProps) {
  const accelOn = accelerated || accelActive(accelRemainingMs);
  const remainText = formatAccelRemaining(accelRemainingMs);
  return (
    <div style={wrapStyle} className="wx-shell-time-bar" data-testid="time-controls" aria-label="时间控制">
      <button
        type="button"
        style={btnStyle}
        className="wx-shell-btn"
        data-testid="btn-time-pause"
        data-guide-id="time-toggle"
        aria-pressed={manualPaused}
        onClick={onTogglePause}
      >
        {manualPaused ? "继续" : "暂停"}
      </button>
      <span className="wx-shell-date" data-testid="date-display">
        {"第 " + date.year + " 年 · 第 " + date.month + " 月 · 第 " + date.day + " 日"}
      </span>
      <button
        type="button"
        style={btnStyle}
        className={"wx-shell-btn wx-shell-btn-accel" + (accelOn ? " wx-shell-btn-active" : "")}
        data-testid="btn-accelerate"
        data-guide-id="btn-accelerate"
        data-active={accelOn ? "true" : "false"}
        aria-label="打开时间加速"
        title={accelOn ? "加速进行中，点击查看剩余时间" : "打开时间加速（消耗仙晶）"}
        onClick={onAccelerateOpen}
      >
        {accelOn ? "加速中 " + remainText : "加速"}
      </button>
      {totem && onTotemEntry ? (
        <button type="button" style={totemStyle} className="wx-shell-totem" data-testid="totem-entry" onClick={onTotemEntry} title="图腾与家族评价">
          <span className="wx-shell-chip-text">
            <span className="wx-shell-chip-label">图腾 · 评价</span>
            <span className="wx-shell-chip-value wx-shell-totem-value">
              {totem.guardName} Lv.{totem.lv}
              {totem.titleName ? " · " + totem.titleName : ""}
            </span>
          </span>
        </button>
      ) : null}
    </div>
  );
}
