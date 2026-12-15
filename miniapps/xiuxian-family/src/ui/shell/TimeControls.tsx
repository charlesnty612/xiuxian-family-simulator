import type { CSSProperties } from "react";
import type { GameDate } from "../../core/clock.js";
import { accelActive, formatAccelRemaining } from "./hostRules.js";
import type { TotemView } from "./resources.js";

/**
 * 时间条（V2 §1.4）：单行不折行——`X年X月` + 暂停/继续 + 加速 + 紧凑图腾徽标。
 *
 * 480 竖屏下这一行必须一行放得下：日期压成「X年X月」（完整日期写在 title 与设置页），
 * 加速进行中显示「2× mm:ss」，图腾 chip 允许省略号截断。
 *
 * 加速按钮改为打开 shell.jiasu（TimeControls 不直接改 session 的加速状态）。
 */

export interface TimeControlsProps {
  date: GameDate;
  manualPaused: boolean;
  /** 第 60 批：引导停在「让时间流动」的动作步时，按钮按「继续」显示（点击即收口并恢复流动）；不影响 manualPaused 传值语义。 */
  guideResumePending?: boolean;
  /** 加速进行中（qTime 剩余 > 0）。 */
  accelerated: boolean;
  /** 加速剩余毫秒；用于按钮上的 mm:ss。 */
  accelRemainingMs?: number;
  onTogglePause: () => void;
  /** 打开 shell.jiasu。 */
  onAccelerateOpen: () => void;
  /** 图腾·评价视图；不传则该行不渲染图腾 chip。 */
  totem?: TotemView;
  onTotemEntry?: () => void;
  /** V2.1：时间条旁的附加槽（事件静默化开关等）。 */
  extra?: React.ReactNode;
  /** @deprecated 兼容旧调用方：时间流速读数已移入设置页，这里只接收不再渲染。 */
  sec?: number;
  /** @deprecated 兼容旧调用方：存档状态文案已移入设置页，这里只接收不再渲染。 */
  status?: string;
}

const wrapStyle: CSSProperties = {
  display: "flex", alignItems: "center", gap: 6, flexWrap: "nowrap",
  padding: "4px 8px",
};
const btnStyle: CSSProperties = {
  minHeight: 44, minWidth: 44, padding: "4px 10px", cursor: "pointer", fontFamily: "inherit", flexShrink: 0,
};
const totemStyle: CSSProperties = {
  display: "flex", alignItems: "center", gap: 4, flex: "1 1 auto", minWidth: 0, justifyContent: "flex-end",
  minHeight: 44, padding: "4px 8px", cursor: "pointer", fontFamily: "inherit", textAlign: "right",
};

/** 紧凑日期文案：X年X月（完整日期放 title）。 */
export function formatCompactDate(date: GameDate): string {
  return date.year + "年" + date.month + "月";
}

export function TimeControls({
  date,
  manualPaused,
  guideResumePending,
  accelerated,
  accelRemainingMs = 0,
  onTogglePause,
  onAccelerateOpen,
  totem,
  onTotemEntry,
  extra,
}: TimeControlsProps) {
  // 第 60 批：引导动作步里按钮显示「继续」（点击即收口并让时间流动），与第 59 批 timeTogglePlan 的 finish 口径一致。
  const resumeShown = manualPaused || guideResumePending === true;
  const accelOn = accelerated || accelActive(accelRemainingMs);
  const remainText = formatAccelRemaining(accelRemainingMs);
  const fullDate = "第 " + date.year + " 年 · 第 " + date.month + " 月 · 第 " + date.day + " 日";
  return (
    <div style={wrapStyle} className="wx-shell-time-bar" data-testid="time-controls" aria-label="时间控制">
      <button
        type="button"
        style={btnStyle}
        className="wx-shell-btn"
        data-testid="btn-time-pause"
        data-guide-id="time-toggle"
        aria-pressed={resumeShown}
        aria-label={resumeShown ? "继续时间" : "暂停时间"}
        onClick={onTogglePause}
      >
        {resumeShown ? "继续" : "暂停"}
      </button>
      <span className="wx-shell-date" data-testid="date-display" title={fullDate}>
        {formatCompactDate(date)}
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
        {accelOn ? "2× " + remainText : "加速"}
      </button>
      {extra}
      {totem && onTotemEntry ? (
        <button type="button" style={totemStyle} className="wx-shell-totem" data-testid="totem-entry" onClick={onTotemEntry} title="打开家族图腾（奇物祭）">
          <span className="wx-shell-chip-text">
            <span className="wx-shell-chip-label">图腾</span>
            <span className="wx-shell-chip-value wx-shell-totem-value">
              {totem.guardName + " Lv." + totem.lv}
            </span>
          </span>
        </button>
      ) : null}
    </div>
  );
}
