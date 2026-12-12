import { formatCount, type ResourceView, type TotemView } from "./resources.js";

/**
 * 顶部资源条：五种资源取值 + 图腾与评价入口（展示图腾名/等级与评价阶/星数，点击开对应窗口）。
 */

export interface ResourceBarProps {
  resources: ResourceView[];
  totem: TotemView;
  onTotemEntry: () => void;
}

const barStyle: React.CSSProperties = {
  display: "flex", alignItems: "stretch", gap: 8, flexWrap: "wrap",
  padding: "8px 10px", background: "#f7f3e8", borderBottom: "1px solid #d8cdb2",
  fontFamily: "system-ui, sans-serif",
};
const chipStyle: React.CSSProperties = {
  display: "flex", flexDirection: "column", justifyContent: "center",
  minWidth: 76, padding: "4px 10px", border: "1px solid #d8cdb2", borderRadius: 6, background: "#fffdf6",
};
const labelStyle: React.CSSProperties = { fontSize: 11, color: "#8a7a52", lineHeight: 1.2 };
const valueStyle: React.CSSProperties = { fontSize: 16, fontWeight: 600, color: "#3d3220", lineHeight: 1.3 };
const totemStyle: React.CSSProperties = {
  display: "flex", flexDirection: "column", justifyContent: "center", alignItems: "flex-start",
  padding: "4px 12px", border: "1px solid #b8a678", borderRadius: 6, background: "#fff6dd",
  cursor: "pointer", fontFamily: "inherit", textAlign: "left",
};

export function ResourceBar({ resources, totem, onTotemEntry }: ResourceBarProps) {
  const stars = "★".repeat(Math.max(0, Math.min(5, totem.star)));
  return (
    <div style={barStyle} data-testid="resource-bar" aria-label="资源条">
      {resources.map((r) => (
        <div key={r.key} style={chipStyle} data-testid={"resource-" + r.key}>
          <span style={labelStyle}>{r.label}</span>
          <span style={valueStyle}>{formatCount(r.value)}</span>
        </div>
      ))}
      <button type="button" style={totemStyle} data-testid="totem-entry" onClick={onTotemEntry} title="图腾与家族评价">
        <span style={labelStyle}>图腾 · 评价</span>
        <span style={valueStyle}>
          {totem.guardName} Lv.{totem.lv}
          {totem.titleName ? " · " + totem.titleName : ""}
          {stars ? " " + stars : ""}
        </span>
      </button>
    </div>
  );
}
