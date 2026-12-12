import { useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import type { SaveData } from "../../core/index.js";
import { layoutFamilyTree, TREE_NODE_H, TREE_SLOT_W } from "./familyTree.js";

/**
 * 家谱地图：血脉树布局（夫妇并排、子女挂其下），整体可拖动，缩放滑杆写 shijiaInfo.sfbl（0–100）。
 * 节点用文字信息（不做头像美术）；点击非胚胎节点回调打开成员详情。
 */

export interface FamilyMapProps {
  data: SaveData;
  onSelectMember: (roleId: number) => void;
  onScaleChange: (sfbl: number) => void;
}

const viewportStyle: CSSProperties = {
  position: "relative", flex: 1, overflow: "hidden", background: "#f3eedd",
  cursor: "grab", touchAction: "none", fontFamily: "system-ui, sans-serif", minHeight: 220,
};
const toolbarStyle: CSSProperties = {
  position: "absolute", top: 8, right: 8, zIndex: 5, display: "flex", alignItems: "center", gap: 6,
  background: "rgba(255,253,246,0.92)", border: "1px solid #d8cdb2", borderRadius: 6, padding: "4px 8px",
};
const smallBtnStyle: CSSProperties = {
  width: 26, height: 26, borderRadius: 4, border: "1px solid #b8a678", background: "#fffdf6", cursor: "pointer", fontFamily: "inherit",
};
const nodeStyle: CSSProperties = {
  position: "absolute", width: 132, transform: "translate(-50%, -50%)",
  border: "1px solid #b8a678", borderRadius: 8, background: "#fffdf6",
  padding: "6px 4px", textAlign: "center", cursor: "pointer", fontFamily: "inherit",
};
const nodeDeadStyle: CSSProperties = { ...nodeStyle, background: "#e3ddd0", color: "#8a8474" };
const nodeNameStyle: CSSProperties = { display: "block", fontSize: 14, fontWeight: 600, color: "#3d3220", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" };
const nodeSubStyle: CSSProperties = { display: "block", fontSize: 11, color: "#8a7a52" };
const emptyStyle: CSSProperties = { padding: 24, color: "#8a7a52", fontSize: 14 };

export function clampSfbl(v: unknown): number {
  const n = typeof v === "number" && Number.isFinite(v) ? Math.floor(v) : 100;
  return Math.min(100, Math.max(0, n));
}

export function FamilyMap({ data, onSelectMember, onScaleChange }: FamilyMapProps) {
  const layout = layoutFamilyTree(data.roleInfo1.objs, data.shijiaInfo.jzId);
  const sfbl = clampSfbl(data.shijiaInfo.sfbl);
  const scale = 0.5 + (sfbl / 100) * 0.5;
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 16, y: 12 });
  const dragRef = useRef<{ startX: number; startY: number; panX: number; panY: number } | null>(null);
  const movedRef = useRef(false);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const target = e.target as HTMLElement;
    if (typeof target.closest === "function" && (target.closest("button") || target.closest("input"))) return;
    dragRef.current = { startX: e.clientX, startY: e.clientY, panX: pan.x, panY: pan.y };
    movedRef.current = false;
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) movedRef.current = true;
    if (movedRef.current) setPan({ x: drag.panX + dx, y: drag.panY + dy });
  };
  const onPointerUp = (): void => {
    dragRef.current = null;
  };

  const handleNodeClick = (id: number): void => {
    if (movedRef.current) {
      movedRef.current = false;
      return;
    }
    onSelectMember(id);
  };

  return (
    <div
      style={viewportStyle}
      data-testid="family-map"
      aria-label="家谱地图"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
    >
      <div style={toolbarStyle} data-testid="family-scale-toolbar">
        <button type="button" style={smallBtnStyle} data-testid="scale-minus" aria-label="缩小" onClick={() => onScaleChange(clampSfbl(sfbl - 2))}>−</button>
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={sfbl}
          data-testid="scale-slider"
          aria-label="家谱缩放"
          onChange={(e) => onScaleChange(clampSfbl(Number(e.target.value)))}
        />
        <button type="button" style={smallBtnStyle} data-testid="scale-plus" aria-label="放大" onClick={() => onScaleChange(clampSfbl(sfbl + 2))}>+</button>
        <span data-testid="scale-value" style={{ fontSize: 12, color: "#8a7a52", minWidth: 36, textAlign: "center" }}>{String(sfbl)}</span>
      </div>
      {layout.persons.length === 0 ? (
        <div style={emptyStyle} data-testid="family-empty">暂无族谱成员。</div>
      ) : (
        <div
          style={{
            position: "absolute", left: 0, top: 0, width: Math.max(layout.width, TREE_SLOT_W), height: Math.max(layout.height, TREE_NODE_H),
            transform: "translate(" + pan.x + "px, " + pan.y + "px) scale(" + scale + ")",
            transformOrigin: "0 0",
          }}
          data-testid="family-canvas"
        >
          <svg width={Math.max(layout.width, TREE_SLOT_W)} height={Math.max(layout.height, TREE_NODE_H)} style={{ position: "absolute", left: 0, top: 0 }} aria-hidden="true">
            {layout.edges.map((edge) => {
              const midY = edge.parentY + (edge.childY - edge.parentY) / 2;
              const d = "M " + edge.parentCenterX + " " + (edge.parentY + TREE_NODE_H / 2) + " L " + edge.parentCenterX + " " + midY + " L " + edge.childCenterX + " " + midY + " L " + edge.childCenterX + " " + (edge.childY - TREE_NODE_H / 2);
              return <path key={edge.fromUnitPrimaryId + "->" + edge.toUnitPrimaryId} d={d} fill="none" stroke="#b8a678" strokeWidth={2} />;
            })}
          </svg>
          {layout.persons.map((person) => {
            const row = data.roleInfo1.objs[String(person.id)];
            const name = row ? (row.xing + row.ming) || ("成员 " + person.id) : "成员 " + person.id;
            const embryonic = !!row?.embryonic;
            const dead = !!row?.death;
            const sub = embryonic ? "胚胎中" : dead ? "已故 · " + (row?.age ?? 0) + "岁" : (row?.age ?? 0) + "岁";
            return (
              <button
                key={person.id}
                type="button"
                style={{ ...(dead ? nodeDeadStyle : nodeStyle), left: person.x, top: person.y }}
                data-testid={"family-node-" + person.id}
                disabled={embryonic}
                onClick={() => handleNodeClick(person.id)}
                title={embryonic ? "胚胎尚未出生" : "查看成员详情"}
              >
                <span style={nodeNameStyle}>{name}</span>
                <span style={nodeSubStyle}>{sub}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
