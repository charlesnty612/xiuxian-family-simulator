import { useState, type CSSProperties } from "react";
import type { SaveData } from "../../core/index.js";
import { playSfx, syncAudioSettings, unlockAudio } from "../audio/index.js";
import { useOrientation, type Orientation, type OrientationResult } from "../shell/orientation.js";

/**
 * 设置窗（shell.settings）：音乐/音效/表情音效三开关写 config 并立即生效，
 * 显示版本号，重置入口走二次确认（不照搬原作口令页）；重置执行依赖主界面的 requestReset。
 *
 * 屏幕方向（窗口级）：竖屏 = 整个窗口窄而高，横屏 = 整个窗口宽而矮。
 * 走宿主 window.miniapp.window.update({ width, height }) 改窗口自身尺寸，不是页面内套 iframe；
 * 只有弹出为独立窗口时可用，内嵌在文件面板里会拒绝改尺寸，因此按钮按窗口模式置灰并给说明。
 *
 * 音频口径（P3-接口与边界.md §5.4；P3-内部接口约定.md §3）：
 * - 字段就是 config.isOpenMusic / isOpenEffect / isOpenEffectEmot（0/1，立即落盘）；
 * - 每次切换后调 syncAudioSettings(data.config)，让 BGM/音效/表情语音即时跟随；
 * - 打开背景音乐的动作发生在用户点击里，顺带调 unlockAudio() 满足浏览器自动播放手势要求；
 * - 不再出现「本机版暂无音频文件」这类与事实不符的说明。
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

const rowStyle: CSSProperties = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "12px 0", borderBottom: "1px solid #eee3c8" };
const labelStyle: CSSProperties = { fontSize: 15, color: "#3d3220" };
const descStyle: CSSProperties = { display: "block", fontSize: 12, lineHeight: 1.6, color: "#8a7a52", marginTop: 3, maxWidth: 420 };
const btnStyle: CSSProperties = { padding: "9px 16px", minHeight: 44, borderRadius: 8, border: "1px solid #b8a678", background: "#fffdf6", cursor: "pointer", fontFamily: "inherit", fontSize: 14, color: "#3d3220" };
const dangerStyle: CSSProperties = { ...btnStyle, background: "#f6e3dc", borderColor: "#c08a7a", color: "#7a3b2e" };
const confirmBoxStyle: CSSProperties = { marginTop: 12, padding: 12, border: "1px solid #c08a7a", borderRadius: 8, background: "#fdf3ee" };
const switchStyle: CSSProperties = { position: "relative", flex: "none", width: 52, height: 44 };

type ToggleKey = "isOpenMusic" | "isOpenEffect" | "isOpenEffectEmot";

/** 版本号显示：存档里是 "0,0,0" 这种逗号分段串，玩家看到点分式更自然；无值时给 "-"。 */
export function versionLabel(v: unknown): string {
  const raw = typeof v === "string" ? v : typeof v === "number" ? String(v) : "";
  const text = raw.trim();
  if (!text) return "-";
  return text.replace(/\s*[,，]\s*/g, ".");
}

function ToggleRow(props: { label: string; desc: string; testId: string; checked: boolean; onChange: () => void }) {
  return (
    <div style={rowStyle}>
      <span>
        <span style={labelStyle}>{props.label}</span>
        <span style={descStyle}>{props.desc}</span>
      </span>
      <span style={switchStyle}>
        <input
          type="checkbox"
          data-testid={props.testId}
          checked={props.checked}
          onChange={props.onChange}
          aria-label={props.label}
          style={{ width: 24, height: 24, cursor: "pointer", accentColor: "#b08b3e" }}
        />
      </span>
    </div>
  );
}

/** 方向切换的提示文案：成功与否都据实说明，不装作已切换。 */
function orientationNotice(result: OrientationResult, next: Orientation): string {
  const label = next === "portrait" ? "竖屏" : "横屏";
  if (result === "applied") return "已切换为" + label + "窗口。";
  if (result === "inline") return "内嵌面板里改不了窗口尺寸：先把 Mini App 弹出为独立窗口，再回来切换。";
  if (result === "unsupported") return "当前宿主不支持调整窗口尺寸，方向切换不可用。";
  return "切换失败：宿主没有接受这次窗口尺寸调整，可稍后重试。";
}

export function SettingsWindow({ ctx }: { ctx: SettingsWindowContext }) {
  const [confirming, setConfirming] = useState(false);
  const [orientationText, setOrientationText] = useState("");
  const orientation = useOrientation();
  const cfg = ctx.data.config;

  /**
   * 切换开关：先落盘（mutate 内部已 flush），再按新存档值同步音频。
   * 打开背景音乐时同时 unlock —— 这里处在用户点击手势里，是浏览器允许播放的时机。
   */
  const toggle = (key: ToggleKey) => (): void => {
    let nextOn = false;
    ctx.mutate(() => {
      const next = ctx.data.config[key] ? 0 : 1;
      ctx.data.config[key] = next;
      nextOn = next === 1;
    });
    syncAudioSettings(ctx.data.config);
    if (key === "isOpenMusic" && nextOn) unlockAudio();
    playSfx("click");
  };

  const orientationDisabled = orientation.busy || !orientation.supported || orientation.mode !== "window";
  const chooseOrientation = (next: Orientation) => (): void => {
    void orientation.choose(next).then((result) => {
      setOrientationText(orientationNotice(result, next));
      playSfx("click");
    });
  };
  const orientationButtonStyle = (active: boolean): CSSProperties => ({
    ...btnStyle,
    borderColor: active ? "#b08b3e" : "#b8a678",
    background: active ? "#f3e7c8" : "#fffdf6",
    fontWeight: active ? 600 : 400,
    opacity: orientationDisabled ? 0.55 : 1,
    cursor: orientationDisabled ? "not-allowed" : "pointer",
  });

  return (
    <div data-testid="settings-window">
      <ToggleRow
        label="背景音乐"
        desc="大厅背景乐。开启后循环播放，切换页面时暂停；浏览器拦截自动播放时，请再点一次即可开始。"
        testId="settings-music"
        checked={cfg.isOpenMusic === 1}
        onChange={toggle("isOpenMusic")}
      />
      <ToggleRow
        label="界面音效"
        desc="按钮点击、确认、提示、奖励、战斗与建造等界面音效。"
        testId="settings-effect"
        checked={cfg.isOpenEffect === 1}
        onChange={toggle("isOpenEffect")}
      />
      <ToggleRow
        label="表情音效"
        desc="成员表情的语音。与界面音效分别开关，关闭后只看表情不出声。"
        testId="settings-effect-emot"
        checked={cfg.isOpenEffectEmot === 1}
        onChange={toggle("isOpenEffectEmot")}
      />
      <div style={rowStyle} data-testid="settings-orientation">
        <span>
          <span style={labelStyle}>屏幕方向</span>
          <span style={descStyle}>
            竖屏时整个窗口窄而高，横屏时整个窗口变宽变矮；游戏铺满窗口，不套外框。需要把 Mini App 弹出为独立窗口才能切换。
          </span>
          <span style={descStyle} data-testid="settings-orientation-state">
            {orientation.mode === "window"
              ? "当前：" + (orientation.orientation === "landscape" ? "横屏" : "竖屏") + "窗口"
              : orientation.mode === "inline"
                ? "当前：内嵌面板（窗口尺寸由面板决定）"
                : orientation.supported
                  ? "当前：读取窗口状态中…"
                  : "当前：宿主未提供窗口接口"}
          </span>
        </span>
        <span style={{ display: "flex", gap: 8, flex: "none" }}>
          <button
            type="button"
            style={orientationButtonStyle(orientation.orientation === "portrait")}
            data-testid="settings-orientation-portrait"
            aria-pressed={orientation.orientation === "portrait"}
            disabled={orientationDisabled}
            onClick={chooseOrientation("portrait")}
          >
            竖屏
          </button>
          <button
            type="button"
            style={orientationButtonStyle(orientation.orientation === "landscape")}
            data-testid="settings-orientation-landscape"
            aria-pressed={orientation.orientation === "landscape"}
            disabled={orientationDisabled}
            onClick={chooseOrientation("landscape")}
          >
            横屏
          </button>
        </span>
      </div>
      {orientationText ? (
        <div style={{ fontSize: 12, lineHeight: 1.6, color: "#8a7a52", paddingTop: 8 }} data-testid="settings-orientation-notice">
          {orientationText}
        </div>
      ) : null}
      <div style={rowStyle}>
        <span>
          <span style={labelStyle}>版本号</span>
          <span style={descStyle}>当前存档记录的客户端版本。</span>
        </span>
        <span data-testid="settings-version" style={{ fontSize: 14, color: "#3d3220" }}>{versionLabel(cfg.versionNumber)}</span>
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
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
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
