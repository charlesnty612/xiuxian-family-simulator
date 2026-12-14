import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from "react";
import type { GameConfig } from "../../core/configRuntime.js";
import type { SaveData } from "../../core/index.js";
import { Avatar, EmptyState, Glyph, Progress } from "../components/index.js";
import { uiArt } from "../assets/index.js";
import { layoutFamilyTree, TREE_NODE_H, TREE_SLOT_W } from "./familyTree.js";
import { pinchSfbl, pointerDistance, scaleFromSfbl, wheelSfbl } from "./gestures.js";
import { lifespanInfoOf, lifespanWarnText } from "./lifespan.js";

/**
 * 家谱地图（改造规范 §7.3）：血脉树布局（夫妇并排、子女挂其下），宣纸底图上可拖动/缩放。
 *
 * 节点卡片：头像 + 姓名 + 境界标签 + 年龄/性别 + 状态角标（修炼中 / 受伤 / 已故 / 孕育中）
 * + 修为进度条；已故褪色。空态给出下一步引导按钮；缩放工具条收进角落可展开按钮组，不常驻遮挡。
 *
 * 缩放只有单一事实源：存档 shijiaInfo.sfbl（0–100 整数），节点 scale 由它映射成 0.5..1.0。
 * 拖动平移；缩放四个入口：滑杆、−／＋、手机双指捏合、桌面滚轮；捏合、滚轮进行中只改本地
 * pendingSfbl 即时显示，手势结束（或停止滚动 250ms）一次性 onScaleChange 落盘。
 *
 * V2.1：天骄星标金边（`starredRoleIds`）、「只看在世」开关、「定位族长 / 最强族人」、
 * 寿元预警角标（数据侧有寿元口径时才出，见 lifespan.ts）。
 */

export interface FamilyMapProps {
  data: SaveData;
  onSelectMember: (roleId: number) => void;
  onScaleChange: (sfbl: number) => void;
  /** 注册表配置（用于境界名 / 升境阈值）；缺省时境界回退「—」。 */
  config?: GameConfig;
  /** 空态下一步引导（开局向导）；不传则空态只展示文案。 */
  onEmptyAction?: () => void;
  /** V2.1：天骄星标成员 id（节点金色描边）。 */
  starredRoleIds?: ReadonlySet<number>;
  /** V2.1：只看在世（隐藏已故节点）。 */
  hideDead?: boolean;
  /** V2.1：切换「只看在世」。 */
  onToggleHideDead?: () => void;
  /** V2.1：家谱回中信号（快捷键 R / 浮标用），数值变化即触发一次。 */
  recenterSignal?: number;
}

/**
 * 最强族人（V2.1「定位最强族人」）：在世、非胚胎里境界最高者，并列比修为，再比 id。
 * 找不到返回 null。纯读，不碰结算。
 */
export function strongestMemberId(data: SaveData): number | null {
  let bestId: number | null = null;
  let bestJinjie = -1;
  let bestExp = -1;
  for (const row of Object.values(data.roleInfo1.objs)) {
    if (row.death || Number(row.embryonic) >= 1) continue;
    const jinjie = Number(row.jinjie) || 0;
    const exp = Number(row.exp) || 0;
    if (jinjie > bestJinjie || (jinjie === bestJinjie && exp > bestExp)) {
      bestId = row.id;
      bestJinjie = jinjie;
      bestExp = exp;
    }
  }
  return bestId;
}

const viewportStyle: CSSProperties = {
  position: "relative", flex: 1, overflow: "hidden",
  cursor: "grab", touchAction: "none",
  backgroundSize: "cover", backgroundPosition: "center",
};
const toolbarStyle: CSSProperties = {
  position: "absolute", top: 8, right: 8, zIndex: 5, display: "flex", alignItems: "center", gap: 6,
};
const smallBtnStyle: CSSProperties = {
  minWidth: 44, minHeight: 44, cursor: "pointer", fontFamily: "inherit", fontSize: 18,
};
const locateBtnStyle: CSSProperties = {
  minHeight: 44, padding: "0 12px", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 600,
};
const nodeStyle: CSSProperties = {
  position: "absolute", minHeight: 44, transform: "translate(-50%, -50%)",
  padding: "6px 8px", textAlign: "left", cursor: "pointer", fontFamily: "inherit",
  display: "flex", alignItems: "center", gap: 8,
};
/** 树比容器还宽时不做居中（会把根挤出左边），退回左上贴边。 */
const EDGE_PAD = 16;
const TOP_PAD = 24;

/** 视口变小（尤其旋转）时把平移量收进可视区：树至少留 margin 像素在屏幕内，不被整棵推出画面。 */
export function clampPanToView(
  pan: { x: number; y: number },
  vw: number,
  vh: number,
  treeW: number,
  treeH: number,
  margin = 96,
): { x: number; y: number } {
  const keepX = Math.min(margin, Math.max(treeW, 1));
  const keepY = Math.min(margin, Math.max(treeH, 1));
  const minX = keepX - treeW;
  const maxX = Math.max(minX, vw - keepX);
  const minY = keepY - treeH;
  const maxY = Math.max(minY, vh - keepY);
  return {
    x: Math.min(maxX, Math.max(minX, Math.round(pan.x))),
    y: Math.min(maxY, Math.max(minY, Math.round(pan.y))),
  };
}

export function clampSfbl(v: unknown): number {
  const n = typeof v === "number" && Number.isFinite(v) ? Math.floor(v) : 100;
  return Math.min(100, Math.max(0, n));
}

/** sfbl（0–100）→ 节点缩放 0.5..1.0；换算与手势层同源（gestures.scaleFromSfbl）。 */
export function baseScaleFromSfbl(sfbl: number): number {
  return scaleFromSfbl(sfbl);
}

function realmName(config: GameConfig | undefined, jinjie: number): string {
  if (!config) return "—";
  try {
    const row = config.row("lz_realm", jinjie) as Record<string, unknown> | undefined;
    const name = row && typeof row.name === "string" ? row.name : "";
    return name || "—";
  } catch {
    return "—";
  }
}

/** 升境所需修为：下一层 lz_realm.exp；无下一层返回 0（已至顶境）。 */
function expNeedOf(config: GameConfig | undefined, jinjie: number): number {
  if (!config) return 0;
  try {
    const row = config.row("lz_realm", jinjie + 1) as Record<string, unknown> | undefined;
    const v = Number(row?.exp);
    return Number.isFinite(v) && v > 0 ? v : 0;
  } catch {
    return 0;
  }
}

/** 境界品阶（lz_realm.grade，1–6）：家谱节点竖条按它染色；查不到按 1 品。 */
export function realmGradeOf(config: GameConfig | undefined, jinjie: number): number {
  if (!config) return 1;
  try {
    const row = config.row("lz_realm", jinjie) as Record<string, unknown> | undefined;
    const v = Math.floor(Number(row?.grade));
    return Number.isFinite(v) && v >= 1 && v <= 6 ? v : 1;
  } catch {
    return 1;
  }
}

type NodeTone = "danger" | "muted" | "warn" | "success";

interface NodeStatus {
  text: string;
  tone: NodeTone;
}

function statusOf(row: SaveData["roleInfo1"]["objs"][string]): NodeStatus {
  if (Number(row?.embryonic) >= 1) return { text: "孕育中", tone: "danger" };
  if (row?.death) return { text: "已故", tone: "muted" };
  if (Number(row?.anji) > 0) return { text: "暗疾", tone: "warn" };
  return { text: "修炼中", tone: "success" };
}

/**
 * 节点右上角精简角标（V2 §1.4）：只标异常或高价值状态，普通的「修炼中」不再占一个 Tag。
 * 返回 null 表示不画角标。
 */
function flagOf(row: SaveData["roleInfo1"]["objs"][string], canBreakthrough: boolean): { text: string; tone: NodeTone } | null {
  if (Number(row?.embryonic) >= 1) return { text: "孕育", tone: "danger" };
  if (row?.death) return null;
  if (Number(row?.anji) > 0) return { text: "暗疾", tone: "warn" };
  if (canBreakthrough) return { text: "可破境", tone: "success" };
  return null;
}

function sexText(sex: number): string {
  return sex === 2 ? "女" : sex === 1 ? "男" : "—";
}

/** 境界行（寿元预警要读它的字段；查不到返回 undefined）。 */
function realmRowOf(config: GameConfig | undefined, jinjie: number): Record<string, unknown> | undefined {
  if (!config) return undefined;
  try {
    return config.row("lz_realm", jinjie) as Record<string, unknown> | undefined;
  } catch {
    return undefined;
  }
}

/** 节点标题里的性别年龄摘要（title 用，不占卡片空间）。 */
export function nodeSummaryText(age: number, sex: number): string {
  return age + " 岁 · " + sexText(sex);
}

/** 窄屏（手机竖屏 <470）：布局槽宽与节点卡宽同步收窄，3 张节点卡 450 → 336 一屏放得下；
 * 不靠整体缩放（那会把节点触控压到 44px 以下、文字压到 10px）。≥470 宽（480 基准与横屏）保持原值。 */
const NARROW_BREAKPOINT = 470;
const NARROW_SLOT_W = 112;
const NARROW_NODE_W = 104;
const NODE_W = 140;

export function FamilyMap({ data, onSelectMember, onScaleChange, config, onEmptyAction, starredRoleIds, hideDead = false, onToggleHideDead, recenterSignal = 0 }: FamilyMapProps) {
  /** 视口实测宽度（0＝尚未测量 / SSR）：决定窄屏布局，不写存档。 */
  const [vpWidth, setVpWidth] = useState(0);
  const narrow = vpWidth > 0 && vpWidth < NARROW_BREAKPOINT;
  const slotW = narrow ? NARROW_SLOT_W : TREE_SLOT_W;
  const nodeW = narrow ? NARROW_NODE_W : NODE_W;
  const layout = layoutFamilyTree(data.roleInfo1.objs, data.shijiaInfo.jzId, slotW);
  const sfbl = clampSfbl(data.shijiaInfo.sfbl);
  /** null＝跟随存档 sfbl；数字＝捏合/滚轮进行中的即时档位（手势结束一次性落盘后清空）。 */
  const [pendingSfbl, setPendingSfbl] = useState<number | null>(null);
  const shownSfbl = pendingSfbl ?? sfbl;
  const scale = baseScaleFromSfbl(shownSfbl);
  const treeBaseW = Math.max(layout.width, slotW);
  /** 同一帧内连续事件读不到新 state，用 ref 记住当前即时档位。 */
  const pendingRef = useRef<number | null>(null);
  const wheelTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: EDGE_PAD, y: TOP_PAD });
  const dragRef = useRef<{ startX: number; startY: number; panX: number; panY: number } | null>(null);
  const pinchRef = useRef<{ startDist: number; baseSfbl: number } | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const movedRef = useRef(false);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  /** 工具条是否展开（默认收起，不常驻遮挡家谱）。 */
  const [toolbarOpen, setToolbarOpen] = useState(false);
  /** 是否已经做过首次自动居中：只在挂载后做一次，之后玩家拖动/缩放的位置一律不动。 */
  const centeredRef = useRef(false);
  /** 玩家是否手动定位过（拖动/滑杆/滚轮/定位按钮）：之后尺寸变化只收敛回可视区，不再自动回中。 */
  const userMovedRef = useRef(false);

  /** 按容器实际尺寸把整棵树居中；树比容器宽时退回左上贴边，不把根挤出可视区。 */
  const centerTree = useCallback((): void => {
    const el = viewportRef.current;
    if (!el) return;
    const vw = el.clientWidth;
    const vh = el.clientHeight;
    if (vw <= 0 || vh <= 0) return;
    const treeW = treeBaseW * scale;
    const treeH = Math.max(layout.height, TREE_NODE_H) * scale;
    setPan({
      x: treeW <= vw ? Math.round((vw - treeW) / 2) : EDGE_PAD,
      // 高度装得下整棵树就居中（不再额外扣 TOP_PAD，短横屏 239px 也能完整放下 236px 的树）。
      y: treeH <= vh ? Math.round((vh - treeH) / 2) : TOP_PAD,
    });
  }, [layout.height, treeBaseW, scale]);

  // 首次挂载后自动居中一次（SSR/节点渲染不执行 effect，不影响既有快照口径）。
  useLayoutEffect(() => {
    if (centeredRef.current || layout.persons.length === 0) return;
    centeredRef.current = true;
    centerTree();
  }, [centerTree, layout.persons.length]);

  /** 把某个成员节点移到可视区中央（V2.1「定位族长 / 最强族人」）。 */
  const focusNode = useCallback(
    (roleId: number): void => {
      const el = viewportRef.current;
      if (!el) return;
      const person = layout.persons.find((p) => p.id === roleId);
      if (!person) return;
      const vw = el.clientWidth;
      const vh = el.clientHeight;
      if (vw <= 0 || vh <= 0) return;
      userMovedRef.current = true;
      setPan({ x: Math.round(vw / 2 - person.x * scale), y: Math.round(vh / 2 - person.y * scale) });
    },
    [layout.persons, scale],
  );

  /** 快捷键 R / 浮标触发的回中：信号变化一次执行一次（首次挂载不重复触发）。 */
  /** 旋转或改窗口尺寸后重算平移：没手动定位过回到居中，手动定位过收敛回可视区。 */
  useEffect(() => {
    const el = viewportRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      const vw = el.clientWidth;
      const vh = el.clientHeight;
      if (vw <= 0 || vh <= 0) return;
      setVpWidth((prev) => (prev === vw ? prev : vw));
      if (!userMovedRef.current) {
        centerTree();
        return;
      }
      const treeW = treeBaseW * scale;
      const treeH = Math.max(layout.height, TREE_NODE_H) * scale;
      setPan((prev) => clampPanToView(prev, vw, vh, treeW, treeH));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [centerTree, layout.height, scale, treeBaseW]);

  const recenterSeenRef = useRef(recenterSignal);
  useEffect(() => {
    if (recenterSignal === recenterSeenRef.current) return;
    recenterSeenRef.current = recenterSignal;
    centerTree();
  }, [recenterSignal, centerTree]);

  useEffect(() => () => {
    if (wheelTimerRef.current) clearTimeout(wheelTimerRef.current);
  }, []);

  const markPending = (next: number): void => {
    pendingRef.current = next;
    setPendingSfbl(next);
  };
  const dropPending = (): void => {
    pendingRef.current = null;
    setPendingSfbl(null);
  };
  const clearWheelTimer = (): void => {
    if (wheelTimerRef.current) {
      clearTimeout(wheelTimerRef.current);
      wheelTimerRef.current = null;
    }
  };
  /** 滑杆/−／＋：立刻落盘，并放弃进行中的手势档位。 */
  const commit = (next: number): void => {
    clearWheelTimer();
    dropPending();
    userMovedRef.current = true;
    onScaleChange(clampSfbl(next));
  };

  const isInteractive = (target: EventTarget | null): boolean => {
    const el = target as HTMLElement | null;
    if (!el || typeof el.closest !== "function") return false;
    return Boolean(el.closest("button") || el.closest("input"));
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (isInteractive(e.target)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size === 1) {
      dragRef.current = { startX: e.clientX, startY: e.clientY, panX: pan.x, panY: pan.y };
      movedRef.current = false;
    } else if (pointersRef.current.size === 2) {
      const [a, b] = Array.from(pointersRef.current.values());
      dragRef.current = null;
      clearWheelTimer();
      pinchRef.current = { startDist: pointerDistance(a.x, a.y, b.x, b.y), baseSfbl: pendingRef.current ?? sfbl };
      movedRef.current = true;
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // 某些环境（SSR/旧浏览器）没有 pointer capture，忽略即可，不影响拖动逻辑。
    }
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    const pinch = pinchRef.current;
    if (pinch && pointersRef.current.size >= 2) {
      const [a, b] = Array.from(pointersRef.current.values());
      const dist = pointerDistance(a.x, a.y, b.x, b.y);
      // 过程中只更新即时档位，不写存档。
      markPending(pinchSfbl(pinch.baseSfbl, pinch.startDist, dist));
      return;
    }
    const drag = dragRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) movedRef.current = true;
    if (movedRef.current) {
      userMovedRef.current = true;
      setPan({ x: drag.panX + dx, y: drag.panY + dy });
    }
  };

  const endPointer = (e: ReactPointerEvent<HTMLDivElement>): void => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      // 捏合结束：把过程中的即时档位一次性落盘（过程中一帧都没写过存档）。
      const wasPinching = pinchRef.current !== null;
      pinchRef.current = null;
      if (wasPinching && pendingRef.current !== null) {
        userMovedRef.current = true;
        onScaleChange(clampSfbl(pendingRef.current));
        dropPending();
      }
    }
    if (pointersRef.current.size === 1) {
      const only = Array.from(pointersRef.current.values())[0];
      dragRef.current = { startX: only.x, startY: only.y, panX: pan.x, panY: pan.y };
    } else {
      dragRef.current = null;
    }
  };

  const onWheel = (e: ReactWheelEvent<HTMLDivElement>): void => {
    if (isInteractive(e.target)) return;
    // 捏合进行中不提交滚轮，避免两个手势抢同一个档位。
    if (pinchRef.current || pointersRef.current.size >= 2) return;
    const next = wheelSfbl(pendingRef.current ?? sfbl, e.deltaY);
    markPending(next);
    clearWheelTimer();
    // 停止滚动 250ms 后一次性落盘，滚动过程中不写存档。
    wheelTimerRef.current = setTimeout(() => {
      wheelTimerRef.current = null;
      userMovedRef.current = true;
      onScaleChange(clampSfbl(next));
      dropPending();
    }, 250);
  };

  const handleNodeClick = (id: number): void => {
    if (movedRef.current) {
      movedRef.current = false;
      return;
    }
    onSelectMember(id);
  };

  const bg = uiArt("bg_map");

  /** V2.1「只看在世」：隐藏已故节点，连线只保留两端都还看得见的那些。 */
  const visiblePersons = hideDead
    ? layout.persons.filter((p) => !data.roleInfo1.objs[String(p.id)]?.death)
    : layout.persons;
  const visibleUnits = new Set(visiblePersons.map((p) => p.unitPrimaryId));
  const visibleEdges = hideDead
    ? layout.edges.filter((e) => visibleUnits.has(e.fromUnitPrimaryId) && visibleUnits.has(e.toUnitPrimaryId))
    : layout.edges;

  return (
    <div
      ref={viewportRef}
      style={{ ...viewportStyle, backgroundImage: "url(" + bg.url + ")" }}
      className="wx-shell-map"
      data-testid="family-map"
      data-guide-id="family-map"
      aria-label="家谱地图"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endPointer}
      onPointerCancel={endPointer}
      onWheel={onWheel}
    >
      <div style={toolbarStyle} className="wx-shell-map-toolbar" data-testid="family-scale-toolbar">
        <button
          type="button"
          className="wx-shell-map-toolbar-toggle"
          data-testid="scale-toggle"
          aria-expanded={toolbarOpen}
          aria-label={toolbarOpen ? "收起缩放控件" : "展开缩放控件"}
          title={toolbarOpen ? "收起缩放控件" : "展开缩放控件"}
          onClick={() => setToolbarOpen((v) => !v)}
        >
          <Glyph name="zoom" size={20} />
        </button>
        <div className="wx-shell-map-toolbar-body" data-open={toolbarOpen ? "true" : "false"}>
          <button
            type="button"
            style={smallBtnStyle}
            data-testid="scale-minus"
            aria-label="缩小"
            onClick={() => commit(shownSfbl - 2)}
          >−</button>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={shownSfbl}
            data-testid="scale-slider"
            aria-label="家谱缩放"
            style={{ width: 88, minHeight: 44 }}
            onChange={(e) => commit(Number(e.target.value))}
          />
          <button
            type="button"
            style={smallBtnStyle}
            data-testid="scale-plus"
            aria-label="放大"
            onClick={() => commit(shownSfbl + 2)}
          >+</button>
          <span data-testid="scale-value" className="wx-shell-map-node-sub" style={{ minWidth: 32, textAlign: "center" }}>{String(shownSfbl)}</span>
          <button
            type="button"
            style={locateBtnStyle}
            data-testid="scale-locate"
            aria-label="重置家谱视角"
            title="装得下整棵树时居中显示，装不下时回到左上角"
            onClick={centerTree}
          >复位</button>
          <button
            type="button"
            style={locateBtnStyle}
            data-testid="locate-patriarch"
            aria-label="定位族长"
            title="把族长节点移到可视区中央"
            onClick={() => focusNode(Number(data.shijiaInfo.jzId) || Number(data.shijiaInfo.firstId) || 0)}
          >族长</button>
          <button
            type="button"
            style={locateBtnStyle}
            data-testid="locate-strongest"
            aria-label="定位最强族人"
            title="把境界最高的在世族人移到可视区中央"
            onClick={() => {
              const id = strongestMemberId(data);
              if (id !== null) focusNode(id);
            }}
          >最强</button>
          {onToggleHideDead ? (
            <button
              type="button"
              style={locateBtnStyle}
              data-testid="toggle-hide-dead"
              aria-pressed={hideDead}
              aria-label="只看在世"
              title="隐藏已故成员节点"
              onClick={onToggleHideDead}
            >{hideDead ? "看全部" : "只看在世"}</button>
          ) : null}
        </div>
      </div>

      {layout.persons.length === 0 ? (
        <div className="wx-shell-map-empty" data-testid="family-empty">
          <EmptyState
            title="暂无族谱成员"
            description="完成开局向导，立起家族第一代先祖。"
            icon="empty"
            action={onEmptyAction ? { label: "开始开局", testId: "family-empty-action", onClick: onEmptyAction } : undefined}
          />
        </div>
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
            {visibleEdges.map((edge) => {
              const midY = edge.parentY + (edge.childY - edge.parentY) / 2;
              const d = "M " + edge.parentCenterX + " " + (edge.parentY + TREE_NODE_H / 2) + " L " + edge.parentCenterX + " " + midY + " L " + edge.childCenterX + " " + midY + " L " + edge.childCenterX + " " + (edge.childY - TREE_NODE_H / 2);
              return <path key={edge.fromUnitPrimaryId + "->" + edge.toUnitPrimaryId} d={d} fill="none" style={{ stroke: "var(--wx-line-strong)" }} strokeWidth={2} />;
            })}
          </svg>
          {visiblePersons.map((person) => {
            const row = data.roleInfo1.objs[String(person.id)];
            const name = row ? (row.xing + row.ming) || ("成员 " + person.id) : "成员 " + person.id;
            const embryonic = !!row?.embryonic;
            const dead = !!row?.death;
            const status = statusOf(row);
            const jinjie = Number(row?.jinjie) || 0;
            const realm = realmName(config, jinjie);
            const grade = realmGradeOf(config, jinjie);
            const exp = Number(row?.exp) || 0;
            const need = expNeedOf(config, jinjie);
            const age = Number(row?.age) || 0;
            const canBreakthrough = !dead && !embryonic && need > 0 && exp >= need;
            const flag = row ? flagOf(row, canBreakthrough) : null;
            const starred = starredRoleIds?.has(person.id) === true;
            const life = row ? lifespanInfoOf(row, realmRowOf(config, jinjie)) : null;
            const lifeWarn = life?.warn === true;
            return (
              <button
                key={person.id}
                type="button"
                style={{ ...nodeStyle, left: person.x, top: person.y, width: nodeW, ...(narrow ? { padding: "4px 4px", gap: 5 } : null) }}
                className="wx-shell-map-node"
                data-testid={"family-node-" + person.id}
                data-dead={dead ? "true" : "false"}
                data-status={status.text}
                data-grade={String(grade)}
                data-starred={starred ? "true" : "false"}
                data-lifespan={lifeWarn ? "warn" : undefined}
                disabled={embryonic}
                onClick={() => handleNodeClick(person.id)}
                title={
                  embryonic
                    ? "胚胎尚未出生"
                    : name + " · " + realm + " · " + nodeSummaryText(age, Number(row?.sex) || 0) +
                      (lifeWarn && life ? " · " + lifespanWarnText(life) : "") +
                      " · 点击查看成员详情"
                }
              >
                <span className="wx-shell-map-node-bar" aria-hidden="true" />
                {row ? (
                  <Avatar
                    role={{ id: row.id, sex: row.sex, age: row.age, zhuyan: row.zhuyan ?? 0, embryonic: row.embryonic ?? 0 }}
                    size={32}
                    alt={name}
                    className="wx-shell-map-avatar"
                  />
                ) : null}
                <span className="wx-shell-map-node-main">
                  <span className="wx-shell-map-node-name">{name}</span>
                  <span className="wx-shell-map-node-realm">{realm}</span>
                  {!dead && need > 0 ? (
                    <Progress value={exp} max={need} size="sm" tone="gold" className="wx-shell-map-node-progress" />
                  ) : null}
                </span>
                {flag ? (
                  <span className="wx-shell-map-node-flag" data-tone={flag.tone}>
                    {flag.text}
                  </span>
                ) : null}
                {lifeWarn ? (
                  <span className="wx-shell-map-node-flag wx-shell-map-node-flag-life" data-tone="warn" data-testid={"family-node-life-" + person.id}>
                    寿元
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
