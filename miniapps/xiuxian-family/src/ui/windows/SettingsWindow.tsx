import { useRef, useState } from "react";
import type { SaveData } from "../../core/index.js";
import { LocalStorageAdapter } from "../../core/storage.js";
import { exportSave, importSave, parseSaveExport, serializeSave } from "../../app/saveTransfer.js";
import { aliveMembersOf } from "../../core/chengjiu.js";
import { playSfx, syncAudioSettings, unlockAudio } from "../audio/index.js";
import { Section, DescList, WxButton, Notice, type DescItem } from "../components/index.js";
import { confirmAction } from "../feedback/index.js";
import { useOrientation, type Orientation, type OrientationResult } from "../shell/orientation.js";
import { SHORTCUT_HELP } from "../shell/shortcuts.js";
import { updateUiPrefs, useUiPrefs, type UiPrefs } from "../shell/uiPrefs.js";

/**
 * 设置窗（shell.settings）：音乐/音效/表情音效三开关写 config 并立即生效；
 * 屏幕方向切换、存档状态读数（承接原顶栏/状态行的调试文案）、版本号与存档重置入口。
 *
 * 音频口径（P3-接口与边界.md §5.4；P3-内部接口约定.md §3）：
 * - 字段就是 config.isOpenMusic / isOpenEffect / isOpenEffectEmot（0/1，立即落盘）；
 * - 每次切换后调 syncAudioSettings(data.config)，让 BGM/音效/表情语音即时跟随；
 * - 打开背景音乐的动作发生在用户点击里，顺带调 unlockAudio() 满足浏览器自动播放手势要求。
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

type ToggleKey = "isOpenMusic" | "isOpenEffect" | "isOpenEffectEmot";

/** 版本号显示：存档里是 "0,0,0" 这种逗号分段串，玩家看到点分式更自然；无值时给 "-"。 */
export function versionLabel(v: unknown): string {
  const raw = typeof v === "string" ? v : typeof v === "number" ? String(v) : "";
  const text = raw.trim();
  if (!text) return "-";
  return text.replace(/\s*[,，]\s*/g, ".");
}

/** 方向切换的提示文案：成功与否都据实说明，不装作已切换。 */
function orientationNotice(result: OrientationResult, next: Orientation): string {
  const label = next === "portrait" ? "竖屏" : "横屏";
  if (result === "applied") return "已切换为" + label + "窗口。";
  if (result === "inline") return "内嵌面板里改不了窗口尺寸：先把 Mini App 弹出为独立窗口，再回来切换。";
  if (result === "unsupported") return "当前宿主不支持调整窗口尺寸，方向切换不可用。";
  return "切换失败：宿主没有接受这次窗口尺寸调整，可稍后重试。";
}

function ToggleRow(props: {
  label: string;
  desc: string;
  testId: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <div className="wx-sys-toggle-row">
      <span className="wx-sys-toggle-label">
        <span className="wx-sys-toggle-title">{props.label}</span>
        <span className="wx-sys-toggle-desc">{props.desc}</span>
      </span>
      <label className="wx-sys-switch" aria-label={props.label}>
        <input
          type="checkbox"
          data-testid={props.testId}
          checked={props.checked}
          onChange={props.onChange}
          aria-label={props.label}
        />
        <span className="wx-sys-switch-track" aria-hidden="true" />
      </label>
    </div>
  );
}

export function SettingsWindow({ ctx }: { ctx: SettingsWindowContext }) {
  const [orientationText, setOrientationText] = useState("");
  const orientation = useOrientation();
  const cfg = ctx.data.config;
  const base = ctx.data.base;
  /** V2.1：界面偏好存 localStorage（xiuxian_ui_prefs_v1），不碰存档。 */
  const prefs = useUiPrefs();

  const togglePref = (key: "silentEvents" | "autoPickEvents" | "keepTimeFlow" | "hideDead" | "battleQuickResolve") => (): void => {
    updateUiPrefs({ [key]: !prefs[key] } as Partial<UiPrefs>);
    playSfx("click");
  };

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

  const onReset = async (): Promise<void> => {
    const ok = await confirmAction({
      title: "重置存档",
      body: "清空当前存档并回到开局状态，当前家族的全部进度将被清空，此操作不可撤销。",
      danger: true,
      confirmLabel: "确认重置",
      cancelLabel: "取消",
    });
    if (!ok) return;
    ctx.requestReset?.();
  };

  /** 存档备份：导出当前 43 分键为 JSON 文件；导入前校验并二次确认，成功后重载页面。 */
  const [backupText, setBackupText] = useState("");
  const fileRef = useRef<HTMLInputElement | null>(null);

  const onExportSave = (): void => {
    if (typeof window === "undefined") return;
    const pack = exportSave(new LocalStorageAdapter(window.localStorage));
    if (!pack) {
      setBackupText("当前还没有可导出的存档。");
      return;
    }
    const blob = new Blob([serializeSave(pack)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const d = new Date(pack.exportedAt);
    const pad = (n: number) => String(n).padStart(2, "0");
    a.href = url;
    a.download = "xxsj-save-" + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + "-" + pad(d.getHours()) + pad(d.getMinutes()) + ".json";
    a.click();
    URL.revokeObjectURL(url);
    setBackupText("已导出存档文件，换设备时用「导入存档」还原。");
    playSfx("click");
  };

  const onImportSave = async (file: File): Promise<void> => {
    const text = await file.text();
    const parsed = parseSaveExport(text);
    if (!parsed.ok) {
      setBackupText("导入失败：" + parsed.reason);
      return;
    }
    const ok = await confirmAction({
      title: "导入存档",
      body: "导入会覆盖当前存档并重新载入页面，当前进度不可撤销。",
      danger: true,
      confirmLabel: "确认导入",
      cancelLabel: "取消",
    });
    if (!ok) return;
    if (typeof window === "undefined") return;
    const r = importSave(new LocalStorageAdapter(window.localStorage), parsed.data);
    if (!r.ok) {
      setBackupText("导入失败：" + (r.reason ?? "未知原因"));
      return;
    }
    setBackupText("已导入 " + r.written + " 个分表，正在重新载入…");
    window.location.reload();
  };

  const memberCount = aliveMembersOf(ctx.data);
  const statusText = memberCount > 0 ? "已载入存档 · 成员 " + memberCount : "已载入存档（暂无成员）";

  const infoItems: DescItem[] = [
    { label: "时间流速", value: "每天 " + (base.sec ?? 0) + " 秒" },
    { label: "存档状态", value: statusText },
    {
      label: "当前日期",
      value: "第 " + base.year + " 年 · 第 " + base.month + " 月 · 第 " + base.day + " 日",
    },
    {
      label: "版本号",
      value: <span data-testid="settings-version">{versionLabel(cfg.versionNumber)}</span>,
    },
  ];

  return (
    <div className="wx-stack" data-testid="settings-window">
      <Section title="音频开关" defaultOpen>
        <div className="wx-stack-sm">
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
        </div>
      </Section>

      <Section title="挂机与显示" defaultOpen>
        <div className="wx-stack-sm" data-testid="settings-prefs">
          <ToggleRow
            label="普通事件静默化"
            desc="无选项的日常播报（出生公告、体能训练、古籍语录等）自动结算并写入主屏动态流，不弹窗打断；重要抉择与印记觉醒照常弹窗。"
            testId="settings-silent-events"
            checked={prefs.silentEvents}
            onChange={togglePref("silentEvents")}
          />
          <ToggleRow
            label="事件自动选择"
            desc="需要抉择的事件按规则自动选中并结算，不再弹窗：会记住你上次手动选择的档位（默认第一档），该档位不可用（如资源不足）时自动降级到下一个可用档位，缘分相遇按正确答案；资源不足等没落定的情况仍会弹窗让你改选。开局引导未走完、以及缘分 / 孕育这两族引导事件仍会弹窗让你自己挑。"
            testId="settings-auto-pick-events"
            checked={prefs.autoPickEvents}
            onChange={togglePref("autoPickEvents")}
          />
          <ToggleRow
            label="战斗速战"
            desc="开启后，寻常战斗不再切战斗窗：点战斗选项即自动模拟并直接出战果卡（胜负与掉落照旧）。首次猎兽强敌、高危除恶与兽潮仍会切战斗窗让你亲手打，并在选项上标出「需手操」；没标的就是点下去直接结算。"
            testId="settings-battle-quick"
            checked={prefs.battleQuickResolve}
            onChange={togglePref("battleQuickResolve")}
          />
          <ToggleRow
            label="看面板时保持时间流动"
            desc="开启后打开普通面板不再自动暂停时间；事件抉择、离线结算、新功能与开局向导照常暂停。"
            testId="settings-keep-time-flow"
            checked={prefs.keepTimeFlow}
            onChange={togglePref("keepTimeFlow")}
          />
          <ToggleRow
            label="家谱只看在世"
            desc="家谱地图隐藏已故成员节点（也可在家谱右上角的工具组里随时切换）。"
            testId="settings-hide-dead"
            checked={prefs.hideDead}
            onChange={togglePref("hideDead")}
          />
        </div>
      </Section>

      <Section title="桌面快捷键" defaultOpen>
        <ul className="wx-sys-shortcut-list" data-testid="settings-shortcuts">
          {SHORTCUT_HELP.map((row) => (
            <li key={row.keys}>
              <kbd className="wx-sys-shortcut-keys">{row.keys}</kbd>
              <span className="wx-sys-shortcut-text">{row.text}</span>
            </li>
          ))}
        </ul>
        <p className="wx-sys-toggle-desc">焦点在输入框或按钮上时不抢按键。</p>
      </Section>

      <Section title="屏幕方向" defaultOpen>
        <div className="wx-stack-sm" data-testid="settings-orientation">
          <p className="wx-sys-toggle-desc">
            竖屏时整个窗口窄而高，横屏时整个窗口变宽变矮；游戏铺满窗口，不套外框。需要把 Mini App
            弹出为独立窗口才能切换。
          </p>
          <p className="wx-sys-toggle-desc" data-testid="settings-orientation-state">
            {orientation.mode === "window"
              ? "当前：" + (orientation.orientation === "landscape" ? "横屏" : "竖屏") + "窗口"
              : orientation.mode === "inline"
                ? "当前：内嵌面板（窗口尺寸由面板决定）"
                : orientation.supported
                  ? "当前：读取窗口状态中…"
                  : "当前：宿主未提供窗口接口"}
          </p>
          <div className="wx-row wx-row-wrap">
            <WxButton
              variant={orientation.orientation === "portrait" ? "primary" : "secondary"}
              testId="settings-orientation-portrait"
              ariaLabel="切换竖屏"
              disabled={orientationDisabled}
              disabledReason={
                orientationDisabled
                  ? orientation.mode === "inline"
                    ? "内嵌面板内不可切换，需弹出为独立窗口"
                    : "当前宿主不支持调整窗口尺寸"
                  : undefined
              }
              onClick={chooseOrientation("portrait")}
            >
              竖屏
            </WxButton>
            <WxButton
              variant={orientation.orientation === "landscape" ? "primary" : "secondary"}
              testId="settings-orientation-landscape"
              ariaLabel="切换横屏"
              disabled={orientationDisabled}
              disabledReason={
                orientationDisabled
                  ? orientation.mode === "inline"
                    ? "内嵌面板内不可切换，需弹出为独立窗口"
                    : "当前宿主不支持调整窗口尺寸"
                  : undefined
              }
              onClick={chooseOrientation("landscape")}
            >
              横屏
            </WxButton>
          </div>
          {orientationText ? (
            <Notice tone="info" testId="settings-orientation-notice">
              {orientationText}
            </Notice>
          ) : null}
        </div>
      </Section>

      <Section title="存档与状态" collapsible defaultOpen={false}>
        <DescList items={infoItems} />
      </Section>

      <Section title="存档备份" collapsible={false}>
        <div className="wx-stack-sm" data-testid="settings-backup">
          <p className="wx-sys-toggle-desc">
            存档只存在这台设备的浏览器里：换手机、清站点数据都会丢。导出成文件可以备份或搬到别的设备；
            导入会覆盖当前存档。
          </p>
          <div className="wx-row wx-row-wrap">
            <WxButton testId="settings-save-export" onClick={onExportSave}>
              导出存档
            </WxButton>
            <WxButton testId="settings-save-import" onClick={() => fileRef.current?.click()}>
              导入存档
            </WxButton>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              data-testid="settings-save-file"
              style={{ display: "none" }}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void onImportSave(file);
              }}
            />
          </div>
          {backupText ? (
            <Notice tone={backupText.startsWith("导入失败") ? "warn" : "info"} testId="settings-backup-notice">
              {backupText}
            </Notice>
          ) : null}
        </div>
      </Section>

      <Section title="帮助" collapsible={false}>
        <div className="wx-stack-sm">
          <p className="wx-sys-toggle-desc">
            玩法说明：开局与家族目标、时间与挂机、事件与手操战斗、家谱与界面、资源 / 离线 / 结局 / 存档备份。
          </p>
          <WxButton
            testId="settings-open-help"
            onClick={() => {
              playSfx("click");
              ctx.open("shell.help");
            }}
          >
            查看玩法说明
          </WxButton>
        </div>
      </Section>

      <Section title="存档重置" collapsible={false}>
        <div className="wx-stack-sm">
          <p className="wx-sys-toggle-desc">清空当前存档并回到开局状态，操作前会再次确认；重置后进度不可撤销。</p>
          {!ctx.requestReset ? (
            <Notice tone="warn">主界面未提供重置回调，暂时无法执行重置。</Notice>
          ) : null}
          <WxButton
            variant="danger"
            testId="settings-reset"
            disabled={!ctx.requestReset}
            disabledReason={ctx.requestReset ? undefined : "主界面未提供重置回调"}
            onClick={() => void onReset()}
          >
            重置存档…
          </WxButton>
        </div>
      </Section>
    </div>
  );
}
