import { useState, type CSSProperties } from "react";
import type { SaveData } from "../../core/index.js";

/**
 * 设置窗（shell.settings）：音乐/音效/表情音效三开关写 config，显示版本号，
 * 重置入口走二次确认（不照搬原作口令页）；重置执行依赖主界面的 requestReset。
 */

export interface SettingsWindowContext {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
  requestReset?: () => void;
}

const rowStyle: CSSProperties = { display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 0", borderBottom: "1px solid #eee3c8" };
const labelStyle: CSSProperties = { fontSize: 15, color: "#3d3220" };
const descStyle: CSSProperties = { display: "block", fontSize: 12, color: "#8a7a52", marginTop: 2 };
const btnStyle: CSSProperties = { padding: "7px 16px", borderRadius: 6, border: "1px solid #b8a678", background: "#fffdf6", cursor: "pointer", fontFamily: "inherit", fontSize: 14 };
const dangerStyle: CSSProperties = { ...btnStyle, background: "#f6e3dc", borderColor: "#c08a7a" };
const confirmBoxStyle: CSSProperties = { marginTop: 12, padding: 12, border: "1px solid #c08a7a", borderRadius: 8, background: "#fdf3ee" };

type ToggleKey = "isOpenMusic" | "isOpenEffect" | "isOpenEffectEmot";

function ToggleRow(props: { label: string; desc: string; testId: string; checked: boolean; onChange: () => void }) {
  return (
    <div style={rowStyle}>
      <span>
        <span style={labelStyle}>{props.label}</span>
        <span style={descStyle}>{props.desc}</span>
      </span>
      <input type="checkbox" data-testid={props.testId} checked={props.checked} onChange={props.onChange} aria-label={props.label} style={{ width: 20, height: 20 }} />
    </div>
  );
}

export function SettingsWindow({ ctx }: { ctx: SettingsWindowContext }) {
  const [confirming, setConfirming] = useState(false);
  const cfg = ctx.data.config;
  const toggle = (key: ToggleKey) => (): void => {
    ctx.mutate(() => {
      ctx.data.config[key] = ctx.data.config[key] ? 0 : 1;
    });
  };
  return (
    <div data-testid="settings-window">
      <ToggleRow label="背景音乐" desc="控制大厅背景音乐的播放开关（本机版暂无音频文件，仅记录开关）。" testId="settings-music" checked={cfg.isOpenMusic === 1} onChange={toggle("isOpenMusic")} />
      <ToggleRow label="界面音效" desc="控制按钮与提示音效的开关。" testId="settings-effect" checked={cfg.isOpenEffect === 1} onChange={toggle("isOpenEffect")} />
      <ToggleRow label="表情音效" desc="控制成员表情语音的开关。" testId="settings-effect-emot" checked={cfg.isOpenEffectEmot === 1} onChange={toggle("isOpenEffectEmot")} />
      <div style={rowStyle}>
        <span>
          <span style={labelStyle}>版本号</span>
          <span style={descStyle}>当前存档记录的客户端版本。</span>
        </span>
        <span data-testid="settings-version" style={{ fontSize: 14, color: "#3d3220" }}>{String(cfg.versionNumber ?? "-")}</span>
      </div>
      <div style={{ padding: "14px 0 4px" }}>
        <span style={labelStyle}>存档重置</span>
        <span style={descStyle}>清空当前存档并回到开局状态，操作前会再次确认。</span>
        {!confirming ? (
          <div style={{ marginTop: 8 }}>
            <button type="button" style={dangerStyle} data-testid="settings-reset" onClick={() => setConfirming(true)}>重置存档…</button>
          </div>
        ) : (
          <div style={confirmBoxStyle} data-testid="settings-reset-confirm">
            <div style={{ fontSize: 14, color: "#7a3b2e", marginBottom: 10 }}>确定要重置存档吗？当前家族的全部进度将被清空，此操作不可撤销。</div>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                style={dangerStyle}
                data-testid="settings-reset-yes"
                disabled={!ctx.requestReset}
                onClick={() => { ctx.requestReset?.(); }}
              >
                确认重置
              </button>
              <button type="button" style={btnStyle} data-testid="settings-reset-no" onClick={() => setConfirming(false)}>取消</button>
            </div>
            {!ctx.requestReset ? <div style={{ fontSize: 12, color: "#9a5b3c", marginTop: 8 }}>主界面未提供重置回调，暂时无法执行重置。</div> : null}
          </div>
        )}
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 12 }}>
        <button type="button" style={btnStyle} data-testid="settings-close" onClick={() => ctx.close()}>完成</button>
      </div>
    </div>
  );
}
