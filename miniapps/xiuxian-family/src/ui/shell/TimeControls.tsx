import type { CSSProperties } from "react";
import type { GameDate } from "../../core/clock.js";
import { accelActive, formatAccelRemaining } from "./hostRules.js";

/**
 * 时间按钮组：暂停/继续、年月日显示、加速入口（下方小字为当前时间流速）。
 *
 * P3 口径（P3-内部接口约定 §4）：加速按钮不再切换免费无限加速，而是打开 shell.jiasu 窗；
 * 按钮显示 qTime 剩余时间，进行中带状态 class，可再次点开窗查看状态。
 *
 * P3 收尾：小字原为「步长 sec：15」——直接把存档 base.sec（厘秒/天）按秒标注，量纲与名字都对不上，
 * 属内部字段泄漏。改为玩家能懂的时间流速（sec 厘秒 → 每天多少秒），数值口径不变。
 */

export interface TimeControlsProps {
  date: GameDate;
  manualPaused: boolean;
  /** 加速进行中（qTime 剩余 > 0）。 */
  accelerated: boolean;
  /** 加速剩余毫秒；用于按钮上的 mm:ss。 */
  accelRemainingMs?: number;
  sec: number;
  onTogglePause: () => void;
  /** 打开 shell.jiasu（TimeControls 不再直接改 session 的加速状态）。 */
  onAccelerateOpen: () => void;
  /**
   * 存档/成员状态小字：并进时间条右端显示，省掉单独一行状态行。
   * 缺省不渲染（既有调用与测试口径不变）。
   */
  status?: string;
}

/** 内联只留布局骨架；外观（纸面底、金线描边、日期字重）统一走 shell.css 的 .wx-shell-* 类。 */
const wrapStyle: CSSProperties = {
  display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap",
  padding: "5px 10px",
};
const btnStyle: CSSProperties = {
  minHeight: 44, minWidth: 44, padding: "6px 16px", cursor: "pointer", fontFamily: "inherit",
};

export function TimeControls({
  date,
  manualPaused,
  accelerated,
  accelRemainingMs = 0,
  sec,
  onTogglePause,
  onAccelerateOpen,
  status,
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
      <span className="wx-shell-flow" data-testid="base-sec" data-sec={sec} title="家族时间每天推进所需的真实秒数">
        {"时间流速：每天 " + (sec / 100).toFixed(2) + " 秒"}
      </span>
      {status ? (
        <span className="wx-shell-status" data-testid="save-status">{status}</span>
      ) : null}
    </div>
  );
}
