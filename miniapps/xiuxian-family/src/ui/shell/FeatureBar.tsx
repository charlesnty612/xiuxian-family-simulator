import { useState, type CSSProperties } from "react";
import type { GameConfig } from "../../core/configRuntime.js";
import { Icon } from "../components/index.js";
import { iconForOpen, uiArt } from "../assets/index.js";
import { entryAvailability } from "./unlock.js";
import { WINDOW_GROUPS } from "./registry.js";
import { guideAnchorForWindow } from "./guideAnchors.js";
import type { WindowDescriptor, WindowGroup } from "./types.js";

/**
 * 底部功能栏：由注册表 entry 生成，按组（修炼/经营/装备/成员/系统）与 order 排序，
 * 按 lz_open 总月数解锁——type=1 未解锁显示锁，type=2 未解锁隐藏，type=0 不上栏。
 *
 * P3 表现口径（P3-接口与边界 §4.2）：
 * - 底栏背景用 A 的 bar_bottom；入口图标按 openId 走 iconForOpen（open_{openId}aa）；
 * - entry 没有 openId 时不画图标，只显示文字，避免随便配一张不相关的图；
 * - 横向滚动 + 分组标题，按钮触控 ≥44px；引导锚点由 guideAnchors 映射到 data-guide-id。
 *
 * 布局口径（本轮优化）：已解锁入口按组排在主栏；未解锁入口收进末尾的「未解锁 N」抽屉，
 * 默认收起、点一下展开。原先 14 个未解锁入口和已解锁入口混排，1280 宽下底栏被撑成两行、
 * 吃掉约 200px 高度，家谱区只剩一半；现在主栏只放玩家当下能点的东西。
 * 抽屉始终留在 DOM 里（data-open=false 由 CSS 收起），引导锚点与测试口径不变。
 */

export interface FeatureBarProps {
  descriptors: WindowDescriptor[];
  totalMonths: number;
  config: GameConfig;
  onOpen: (id: string) => void;
  onLocked: (label: string, remain: number) => void;
}

// 桌面端整行可换行：1440 实测总宽超视口时，横向滚动会把末项（福利）切掉半个按钮，
// 与「无整页横向溢出、按钮不裁切」口径冲突；窄屏仍由 responsive.css 覆盖回横滚。
const barStyle: CSSProperties = {
  // flexShrink:0：功能栏是根列布局的 flex 子项，默认会被压缩；压缩后再 overflow:hidden
  // 会把折行出来的末组整行裁掉（768/360 实测）。宁可让地图区收缩，也不裁功能入口。
  // 桌面端整行可换行：主区放不下时折行而不是横滚（1440 实测横滚会把末项切掉半个按钮）；
  // 纵向必须可见：未解锁抽屉是浮在底栏上方的绝对定位面板，nav 自己 overflow:hidden 会把它裁掉。
  display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap", flexShrink: 0, overflow: "visible",
  // 左右各留 60px：底条两端是金色卷草角花（宽约 70px），贴边会把首尾入口和分组标题压在花纹上看不清。
  padding: "8px 60px", WebkitOverflowScrolling: "touch", scrollbarWidth: "thin",
};
const groupStyle: CSSProperties = { display: "flex", flexDirection: "column", gap: 4, flexShrink: 0 };
const rowStyle: CSSProperties = { display: "flex", gap: 6, flexWrap: "nowrap" };
const btnStyle: CSSProperties = {
  display: "inline-flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 2,
  minWidth: 56, minHeight: 46, padding: "5px 10px", fontSize: 13, cursor: "pointer", fontFamily: "inherit",
  whiteSpace: "nowrap", flexShrink: 0,
};
const toggleStyle: CSSProperties = {
  minHeight: 44, padding: "4px 14px", cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap",
};

interface ResolvedEntry {
  descriptor: WindowDescriptor;
  group: WindowGroup;
  label: string;
  order: number;
  locked: boolean;
  remain: number;
}

export function resolveFeatureEntries(props: FeatureBarProps): ResolvedEntry[] {
  const resolved: ResolvedEntry[] = [];
  for (const descriptor of props.descriptors) {
    const entry = descriptor.entry;
    if (!entry) continue;
    const avail = entryAvailability(entry, props.totalMonths, props.config);
    if (!avail.visible) continue;
    resolved.push({
      descriptor,
      group: entry.group,
      label: entry.label,
      order: entry.order,
      locked: avail.locked,
      remain: avail.remain,
    });
  }
  const groupIdx = (g: WindowGroup): number => WINDOW_GROUPS.indexOf(g);
  resolved.sort((a, b) => groupIdx(a.group) - groupIdx(b.group) || a.order - b.order || a.label.localeCompare(b.label, "zh-CN"));
  return resolved;
}

export function FeatureBar(props: FeatureBarProps) {
  const [trayOpen, setTrayOpen] = useState(false);
  const entries = resolveFeatureEntries(props);
  const openEntries = entries.filter((e) => !e.locked);
  const lockedEntries = entries.filter((e) => e.locked);
  const groups = WINDOW_GROUPS.filter((g) => openEntries.some((e) => e.group === g));
  const barBg = uiArt("bar_bottom");

  const renderButton = (e: ResolvedEntry): React.ReactNode => {
    const openId = e.descriptor.entry?.openId;
    const anchor = guideAnchorForWindow(e.descriptor.id);
    return (
      <button
        key={e.descriptor.id}
        type="button"
        style={btnStyle}
        className="wx-shell-feature-btn"
        data-testid={"feature-" + e.descriptor.id}
        data-locked={e.locked ? "true" : "false"}
        data-guide-id={anchor}
        title={e.locked ? e.label + "：还需 " + e.remain + " 月开启" : e.label}
        onClick={() => {
          if (e.locked) props.onLocked(e.label, e.remain);
          else props.onOpen(e.descriptor.id);
        }}
      >
        {typeof openId === "number" ? (
          <Icon
            art={iconForOpen(openId)}
            size={24}
            className={"wx-shell-feature-icon" + (e.locked ? " wx-shell-feature-icon-locked" : "")}
          />
        ) : null}
        <span>{e.locked ? "🔒 " + e.label : e.label}</span>
        {e.locked ? <span className="wx-shell-feature-remain">{"还需 " + e.remain + " 月开启"}</span> : null}
      </button>
    );
  };

  return (
    <nav
      style={{ ...barStyle, backgroundImage: "url(" + barBg.url + ")", backgroundSize: "cover", backgroundPosition: "center" }}
      className="wx-shell-feature-bar"
      data-testid="feature-bar"
      aria-label="底部功能栏"
    >
      <div className="wx-shell-feature-main" data-testid="feature-main">
        {groups.map((group) => (
          <div key={group} style={groupStyle} className="wx-shell-feature-group" data-testid={"feature-group-" + group}>
            <span className="wx-shell-feature-group-label">{group}</span>
            <div style={rowStyle}>
              {openEntries.filter((e) => e.group === group).map(renderButton)}
            </div>
          </div>
        ))}
      </div>
      {lockedEntries.length > 0 ? (
        <div className="wx-shell-feature-locked" data-testid="feature-locked">
          <button
            type="button"
            style={toggleStyle}
            className="wx-shell-feature-toggle"
            data-testid="feature-locked-toggle"
            aria-expanded={trayOpen}
            aria-controls="wx-shell-feature-tray"
            onClick={() => setTrayOpen((v) => !v)}
          >
            {trayOpen ? "收起未解锁" : "🔒 未解锁 " + lockedEntries.length}
          </button>
          <div
            id="wx-shell-feature-tray"
            className="wx-shell-feature-tray"
            data-testid="feature-locked-tray"
            data-open={trayOpen ? "true" : "false"}
            aria-hidden={trayOpen ? undefined : true}
          >
            {lockedEntries.map(renderButton)}
          </div>
        </div>
      ) : null}
    </nav>
  );
}
