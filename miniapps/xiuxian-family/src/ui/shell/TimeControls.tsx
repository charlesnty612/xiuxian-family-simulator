import type { CSSProperties } from "react";
import type { GameDate } from "../../core/clock.js";

/** 时间按钮组：暂停/继续、年月日显示、加速开关（下方小字为存档现值步长 sec）。 */

export interface TimeControlsProps {
  date: GameDate;
  manualPaused: boolean;
  accelerated: boolean;
  sec: number;
  onTogglePause: () => void;
  onToggleAccelerate: () => void;
}

const wrapStyle: CSSProperties = {
  display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap",
  padding: "6px 10px", background: "#efe9d8", borderBottom: "1px solid #d8cdb2",
  fontFamily: "system-ui, sans-serif",
};
const dateStyle: CSSProperties = { fontSize: 16, fontWeight: 600, color: "#3d3220" };
const btnStyle: CSSProperties = {
  padding: "6px 16px", fontSize: 14, borderRadius: 6, border: "1px solid #b8a678",
  background: "#fffdf6", cursor: "pointer", fontFamily: "inherit",
};
const btnOnStyle: CSSProperties = { ...btnStyle, background: "#e8d9ae", fontWeight: 600 };
const secStyle: CSSProperties = { fontSize: 11, color: "#8a7a52" };

export function TimeControls({ date, manualPaused, accelerated, sec, onTogglePause, onToggleAccelerate }: TimeControlsProps) {
  return (
    <div style={wrapStyle} data-testid="time-controls" aria-label="时间控制">
      <button type="button" style={btnStyle} data-testid="btn-time-pause" onClick={onTogglePause}>
        {manualPaused ? "继续" : "暂停"}
      </button>
      <span style={dateStyle} data-testid="date-display">
        {"第 " + date.year + " 年 · 第 " + date.month + " 月 · 第 " + date.day + " 日"}
      </span>
      <button
        type="button"
        style={accelerated ? btnOnStyle : btnStyle}
        data-testid="btn-accelerate"
        aria-pressed={accelerated}
        onClick={onToggleAccelerate}
      >
        {"加速：" + (accelerated ? "开" : "关")}
      </button>
      <span style={secStyle} data-testid="base-sec">{"步长 sec：" + sec}</span>
    </div>
  );
}
