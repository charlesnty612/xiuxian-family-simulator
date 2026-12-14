import type { CSSProperties } from "react";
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
  display: "flex", gap: 12, alignItems: "flex-start", flexWrap: "wrap", flexShrink: 0, overflowX: "auto", overflowY: "hidden",
  padding: "8px 10px", background: "#f7f3e8", borderTop: "1px solid #d8cdb2",
  fontFamily: "system-ui, sans-serif", WebkitOverflowScrolling: "touch", scrollbarWidth: "thin",
};
const groupStyle: CSSProperties = { display: "flex", flexDirection: "column", gap: 4, flexShrink: 0 };
const groupLabelStyle: CSSProperties = { fontSize: 11, color: "#5f4f2e", whiteSpace: "nowrap", fontWeight: 600, background: "rgba(247,243,232,0.92)", borderRadius: 4, padding: "1px 6px", alignSelf: "flex-start" };
const rowStyle: CSSProperties = { display: "flex", gap: 6, flexWrap: "nowrap" };
const btnStyle: CSSProperties = {
  display: "inline-flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 2,
  minWidth: 56, minHeight: 44, padding: "6px 10px", fontSize: 13, borderRadius: 6,
  border: "1px solid #b8a678", background: "#fffdf6", cursor: "pointer", fontFamily: "inherit",
  whiteSpace: "nowrap", flexShrink: 0,
};
const lockedStyle: CSSProperties = { ...btnStyle, background: "#e9e2cf", color: "#7a6a45", cursor: "help" };
const remainStyle: CSSProperties = { display: "block", fontSize: 11, color: "#9a5b3c", lineHeight: 1.1 };
const iconLockedStyle: CSSProperties = { opacity: 0.45, filter: "grayscale(1)" };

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
  const entries = resolveFeatureEntries(props);
  const groups = WINDOW_GROUPS.filter((g) => entries.some((e) => e.group === g));
  const barBg = uiArt("bar_bottom");
  return (
    <nav
      style={{ ...barStyle, backgroundImage: "url(" + barBg.url + ")", backgroundSize: "cover", backgroundPosition: "center" }}
      className="wx-shell-feature-bar"
      data-testid="feature-bar"
      aria-label="底部功能栏"
    >
      {groups.map((group) => (
        <div key={group} style={groupStyle} className="wx-shell-feature-group" data-testid={"feature-group-" + group}>
          <span style={groupLabelStyle}>{group}</span>
          <div style={rowStyle}>
            {entries.filter((e) => e.group === group).map((e) => {
              const openId = e.descriptor.entry?.openId;
              const anchor = guideAnchorForWindow(e.descriptor.id);
              return (
                <button
                  key={e.descriptor.id}
                  type="button"
                  style={e.locked ? lockedStyle : btnStyle}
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
                      className="wx-shell-feature-icon"
                      style={e.locked ? iconLockedStyle : undefined}
                    />
                  ) : null}
                  <span>{e.locked ? "🔒 " + e.label : e.label}</span>
                  {e.locked ? <span style={remainStyle}>{"还需 " + e.remain + " 月开启"}</span> : null}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}
