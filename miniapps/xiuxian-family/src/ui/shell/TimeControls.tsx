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
}

const wrapStyle: CSSProperties = {
  display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap",
  padding: "6px 10px", background: "#efe9d8", borderBottom: "1px solid #d8cdb2",
  fontFamily: "system-ui, sans-serif",
};
const dateStyle: CSSProperties = { fontSize: 16, fontWeight: 600, color: "#3d3220" };
const btnStyle: CSSProperties = {
  minHeight: 44, minWidth: 44, padding: "6px 16px", fontSize: 14, borderRadius: 6,
  border: "1px solid #b8a678", background: "#fffdf6", cursor: "pointer", fontFamily: "inherit",
};
const btnOnStyle: CSSProperties = { ...btnStyle, background: "#e8d9ae", fontWeight: 600 };
const secStyle: CSSProperties = { fontSize: 11, color: "#8a7a52" };

export function TimeControls({
  date,
  manualPaused,
  accelerated,
  accelRemainingMs = 0,
  sec,
  onTogglePause,
  onAccelerateOpen,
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
      <span style={dateStyle} data-testid="date-display">
        {"第 " + date.year + " 年 · 第 " + date.month + " 月 · 第 " + date.day + " 日"}
      </span>
      <button
        type="button"
        style={accelOn ? btnOnStyle : btnStyle}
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
      <span style={secStyle} data-testid="base-sec" data-sec={sec} title="家族时间每天推进所需的真实秒数">
        {"时间流速：每天 " + (sec / 100).toFixed(2) + " 秒"}
      </span>
    </div>
  );
}
