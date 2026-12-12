import type { CSSProperties } from "react";
import type { GameConfig } from "../../core/configRuntime.js";
import { entryAvailability } from "./unlock.js";
import { WINDOW_GROUPS } from "./registry.js";
import type { WindowDescriptor, WindowGroup } from "./types.js";

/**
 * 底部功能栏：由注册表 entry 生成，按组（修炼/经营/装备/成员/系统）与 order 排序，
 * 按 lz_open 总月数解锁——type=1 未解锁显示锁，type=2 未解锁隐藏，type=0 不上栏。
 */

export interface FeatureBarProps {
  descriptors: WindowDescriptor[];
  totalMonths: number;
  config: GameConfig;
  onOpen: (id: string) => void;
  onLocked: (label: string, remain: number) => void;
}

const barStyle: CSSProperties = {
  display: "flex", gap: 12, alignItems: "flex-start", overflowX: "auto",
  padding: "8px 10px", background: "#f7f3e8", borderTop: "1px solid #d8cdb2",
  fontFamily: "system-ui, sans-serif",
};
const groupStyle: CSSProperties = { display: "flex", flexDirection: "column", gap: 4, flexShrink: 0 };
const groupLabelStyle: CSSProperties = { fontSize: 11, color: "#8a7a52" };
const rowStyle: CSSProperties = { display: "flex", gap: 6, flexWrap: "nowrap" };
const btnStyle: CSSProperties = {
  padding: "8px 12px", fontSize: 14, borderRadius: 6, border: "1px solid #b8a678",
  background: "#fffdf6", cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap",
};
const lockedStyle: CSSProperties = { ...btnStyle, background: "#e9e2cf", color: "#7a6a45", cursor: "help" };
const remainStyle: CSSProperties = { display: "block", fontSize: 11, color: "#9a5b3c" };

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
  return (
    <nav style={barStyle} data-testid="feature-bar" aria-label="底部功能栏">
      {groups.map((group) => (
        <div key={group} style={groupStyle} data-testid={"feature-group-" + group}>
          <span style={groupLabelStyle}>{group}</span>
          <div style={rowStyle}>
            {entries.filter((e) => e.group === group).map((e) => (
              <button
                key={e.descriptor.id}
                type="button"
                style={e.locked ? lockedStyle : btnStyle}
                data-testid={"feature-" + e.descriptor.id}
                data-locked={e.locked ? "true" : "false"}
                onClick={() => {
                  if (e.locked) props.onLocked(e.label, e.remain);
                  else props.onOpen(e.descriptor.id);
                }}
              >
                {(e.locked ? "🔒 " : "") + e.label}
                {e.locked ? <span style={remainStyle}>{"还需 " + e.remain + " 月开启"}</span> : null}
              </button>
            ))}
          </div>
        </div>
      ))}
    </nav>
  );
}
